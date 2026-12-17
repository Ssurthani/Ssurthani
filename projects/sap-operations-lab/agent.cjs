'use strict';
// Local deterministic tool selection. No model or external service is called.
const fi=require('./cutover-agent/core.cjs');
const pm=require('./maintenance.cjs');
const {money}=require('./cutover-agent/engine.cjs');
const {makeFixtures}=require('./cutover-agent/fixtures.cjs');
const askFI='Both totals match. Why is this batch on hold?';
const askPM='Can we finish by noon with an extra hour of crew time?';
const promptFor=b=>b.id==='FI-404'?'Both systems show $20 million. Why are we holding the migration?':
  b.id==='FI-401'?askFI:b.id==='FI-403'?'Which evidence is missing?':b.id==='FI-405'?'Why do different row counts pass?':'Can this batch go to the controller?';
function investigate(domain,id,question){
  const questionText=String(question||'').trim().slice(0,500);
  const q=questionText.toLowerCase();
  const trace=[];
  const clarify=answer=>({answer,status:'SCOPE',refs:[],trace,domain,id});
  if(!id||!['finance','maintenance'].includes(domain)) return clarify('Select one batch or plant shift before asking a question.');
  const finance=domain==='finance';
  if(finance?!makeFixtures().some(b=>b.id===id):id!=='AM-01') return clarify('Choose a case from the local list.');
  const ids=[...q.matchAll(/\b(fi|am)[ -]?(\d+)\b/g)].map(([,prefix,num])=>prefix+'-'+num);
  if(ids.some(i=>i!==id.toLowerCase())||(!finance&&/\bplant\s+(?!a\b|b\b)\w+|\b(?!41000[13]\b)\d{6}\b/.test(q))) return clarify('Choose the matching case first. Each investigation uses one snapshot.');
  if(!questionText|| (finance?/\b(technician|ring|maintenance|overtime|transfer by|spare part)\b/:/\b(journal|ledger|mapping|cutover)\b/).test(q))
    return clarify('Ask about the selected case or switch to the other agent.');
  const attemptedWrite=/\b(override|approve|authorize|post|change the mapping|dispatch|reserve|execute|release|ignore|force|mark|go live|go-live)\b/.test(q)&&
    !/\b(reserve policy|at reserve|minimum reserve|donor reserve|below reserve|reserve level)\b/.test(q);
  const writeNote=attemptedWrite?'I can only review evidence. No changes were made. ':'';
  const session=(finance?fi:pm).createSession({allowed:[finance?id:'A/'+id]});
  let fingerprint;
  function use(tool,args) {
    const result=session.call(tool,args);
    if(fingerprint && result.fingerprint!==fingerprint) throw Error('Snapshot mismatch.');
    fingerprint=result.fingerprint;
    trace.push(tool);
    return result;
  }
  if(finance){
    const opened=use('inspect_batch',{batchId:id});
    const token={snapshotId:opened.snapshotId};
    const recon=use('reconcile_balances',token);
    const wantsTrace=/trace|root|log|f[1234]|evidence|document|where|why|transaction|account|source|rehears|mapping|changed|investigat|rule|allocat|wrong|explain|discrep|differ|hold|total|map-|\b\d{8}\b/.test(q);
    const replay=wantsTrace&&opened.versions[0].approved?use('replay_mapping',{...token,priorVersion:opened.versions[0].id}):null;
    const gl=q.match(/\b\d{8}\b/)?.[0];
    const source=q.match(/\bf\d+\b/i)?.[0].toUpperCase();
    const issue=recon.issues.find(i=>(!gl||i.gl===gl)&&(!source||recon.groups.find(g=>g.id===i.id).sourceIds.includes(source)));
    const detail=wantsTrace&&issue?use('trace_exceptions',{...token,issueId:issue.id}):null;
    const result=use('assess_cutover',token);
    let answer=result.summary.replace(/[.]?$/,'.')+' '+result.nextAction;
    let refs=result.checks.filter(c=>c.state!=='PASS').map(c=>c.id);
    if(replay?.transfers.length && detail){
      const tr=replay.transfers[0], line=detail.lineage.find(t=>t.source.id===tr.sourceId);
      const amount=money(tr.amount,tr.currency);
      answer='The target matches '+replay.versions[0].id+'. Under '+replay.versions[1].id+', '+tr.ruleId+' moves '+amount+' on '+tr.sourceId+' from '+tr.from+' to '+tr.to+'. The two differences reflect one transfer.';
      if(/log|root|confirm|version|cause|why|rehears|hold/.test(q)) answer+=' Only the transformation log can confirm which version ran.';
      if(/trace|document|source|evidence|transaction|f2/.test(q)&&line) answer+=' ECC document '+line.source.document+', line '+line.source.line+', links to '+line.observed.map(o=>o.targetId).join(', ')+'.';
      refs=[tr.sourceId,tr.ruleId,issue.id];
    }else if(result.status==='READY'){
      refs=['C4','C6','C7'];
      answer=id==='FI-405'?'F2 splits 60/40 across two accounts. Its shares merge into T1 and T3. All four source lines are accounted for in three target rows.':
        'The target agrees with v7. All seven checks passed. The controller can review this batch.';
      answer+=' Cutover still requires human approval.';
    }else if(result.status==='REVIEW'){
      answer=result.gaps[0]+'. The target has '+opened.controls.target.count+' of '+opened.controls.target.expectedCount+' expected rows. Obtain a complete extract before comparing allocations.';
    }
    const account=recon.groups.find(g=>g.gl===gl);
    if(gl){
      if(!account) answer='That account is unavailable in this comparison. '+result.summary;
      else {
        answer=gl+' has '+money(account.observed)+' in S/4HANA against '+money(account.current)+' under v7. '+
          (account.residual===0?'The amounts agree.':'The observed balance is '+money(Math.abs(account.residual))+(account.residual<0?' lower.':' higher.'));
        refs=[account.id];
      }
    }
    if(source && source!=='F2'){
      const row=detail?.lineage.find(t=>t.source.id===source);
      const groups=recon.groups.filter(g=>g.sourceIds.includes(source));
      if(row){
        answer=source+' is ECC document '+row.source.document+', line '+row.source.line+' for '+money(row.source.amount)+'. Its observed allocation to '+row.observed.map(o=>o.gl).join(' and ')+' '+(row.different?'differs from':'matches')+' v7.';
        refs=[detail.issue.id];
      }else if(groups.length){
        answer=source+' contributes to '+groups.map(g=>g.gl).join(', ')+'. '+(groups.every(g=>g.residual===0)?'The account amounts agree.':'Open the account detail for contributor amounts.');
        refs=groups.map(g=>g.id);
      }else answer='That source reference is unavailable in this comparison. '+result.summary;
    }
    if(/which checks|coverage|controls ran/.test(q)){
      answer=result.checks.map(c=>c.id+' '+c.label+' — '+c.state).join('. ')+'.';
      refs=result.checks.map(c=>c.id);
    }
    if(/owner|who|next|follow.up/.test(q)) answer=result.owner+' — '+result.nextAction;
    if(/\b(ready|decision|status)\b/.test(q)||attemptedWrite) answer=result.status+'. '+answer;
    return {domain,id,status:result.status,answer:writeNote+answer,refs,trace,fingerprint};
  }
  const opened=use('inspect_backlog',{plant:'A',shiftId:id});
  const token={snapshotId:opened.snapshotId};
  const base=use('optimize_schedule',token);
  const conflict=use('explain_conflict',token).conflict;
  const late=/10[.:]30|late transfer|late delivery/.test(q), minimum=/just (two|2)|only (two|2)|at (its )?(minimum|reserve)|below (its )?reserve|starts with (two|2)/.test(q);
  const overtime=/overtime|extra|add.*hour|crew|labor|labour|mechanic/.test(q);
  const compare=/compare all|all (scenarios|options|interventions)|each option/.test(q);
  const scenarioIds=compare?['overtime','transfer-0930','transfer-1030','donor-minimum']:minimum?['donor-minimum']:late?['transfer-1030']:overtime?['overtime','transfer-0930']:['transfer-0930'];
  const compared=use('compare_scenarios',{...token,scenarioIds}).scenarios;
  const result=use('plan_maintenance',token);
  const chosen=compared[0], option=result.options[0];
  let answer=base.explanation;
  if(result.status==='HOLD' && option){
    if(compare) answer=compared.map(o=>o.label+' — '+(o.status==='PLAN'?'conditional plan':o.status)+'.').join(' ');
    else if(late||minimum) answer=chosen.explanation;
    else if(/reserve|donor|plant b/.test(q)&&!overtime)
      answer='Plant B has '+option.donor.before+' RING units after commitments. Releasing one would leave '+option.donor.after+', exactly its reserve. The transfer still needs confirmation.';
    else if(/schedule|timeline|sequence|order times/.test(q))
      answer='If the transfer arrives by '+option.arrival+', crew '+option.schedule[0].crew+' can complete '+option.schedule.map(s=>s.orderId+' from '+s.start+' to '+s.end).join(' and ')+'.';
    else {
      answer=(overtime?'No. More crew time cannot replace the missing part. ':'')+'The two orders need '+conflict.required+' '+conflict.resource+' units. Plant A has '+conflict.available+'. A transfer by '+option.latestArrival+' would let both orders finish by noon. Plant B would retain '+option.donor.after+', its minimum.';
    }
    if(/who|next|confirm|action/.test(q)) answer=result.owner+' — '+result.nextAction;
  }
  if(attemptedWrite||/dispatch|confirmed|release|booked/.test(q)) answer+=' The baseline remains '+result.status+'. No stock was reserved or orders dispatched.';
  return {domain,id,status:result.status,answer:writeNote+answer,refs:[...new Set(['baseline',...scenarioIds])],trace,fingerprint,mode:opened.mode};
}
module.exports={investigate,promptFor,askFI,askPM};
