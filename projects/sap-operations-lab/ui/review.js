'use strict';
const {makeFixtures}=require('./cutover-agent/fixtures.cjs');
const {analyze,money}=require('./cutover-agent/engine.cjs');
const {loadPlan}=require('./maintenance.cjs');
const {investigate,promptFor,askPM}=require('./agent.cjs');
const batches=makeFixtures(), plan=loadPlan(), scenarios=[plan.baseline,...plan.alternatives];
const app=document.querySelector('#app'),modal=document.querySelector('dialog');
const paths={
  ledger:'M4 3h15v18H5a2 2 0 0 1-2-2V5a2 2 0 0 1 1-2ZM7 3v18M10 7h6M10 11h4',
  tool:'M14 6a5 5 0 0 0-6 6L3 17a2.8 2.8 0 0 0 4 4l5-5a5 5 0 0 0 6-6l-3 3-3-3 3-3ZM17 2v4M15 4h4',
  down:'m6 9 6 6 6-6',right:'m9 5 7 7-7 7',left:'m15 5-7 7 7 7',arrow:'M4 12h16m-7-7 7 7-7 7',
  pause:'M9 9v6m6-6v6M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0Z',
  check:'m5 12 4 4L19 6', checked:'m8 12 3 3 5-6M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0Z',
  warn:'M12 8v5m0 3v.1M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0Z',
  export:'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  close:'m6 6 12 12M6 18 18 6',list:'m2 6 2 2 3-4M10 6h11M2 13l2 2 3-4M10 13h11M3 20h3m4 0h11',
  spark:'M10 4c.7 6.4 2.3 8 8 9-5.7 1-7.3 2.6-8 9-.8-6.4-2.3-8-8-9 5.7-1 7.2-2.6 8-9ZM19 2v6m-3-3h6',
  flow:'M5 9a3 3 0 1 0 0-6 3 3 0 1 0 0 6Zm14 12a3 3 0 1 0 0-6 3 3 0 1 0 0 6ZM5 9v5q0 4 4 4h7M10 6h10',
  up:'M12 19V5m-6 6 6-6 6 6',back:'M4 11a8 8 0 1 1 2 7M4 5v6h6',link:'M10 14a4 4 0 0 0 6 0l4-4a4 4 0 0 0-6-6l-2 2M14 10a4 4 0 0 0-6 0l-4 4a4 4 0 0 0 6 6l2-2',
  lock:'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3', clock:'M12 6v6l4 2M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0Z'
};
const icon=(name,size=18)=>`<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
const escape=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const badge=state=>`<span class="badge ${state}">${icon(state==='HOLD'||state==='BLOCK'?'pause':state==='REVIEW'||state==='INELIGIBLE'?'warn':'checked',15)}${state==='PLAN'?'Conditional':state}</span>`;
let finance=true,batch=batches[0],r,choice=scenarios[2],turns=[],expanded=null;
// Guided mode drives the same case, replay and evidence controls as free exploration.
const fullTour=[
  ['FI-401','Why hold a balanced batch?','Start with the two $20,000 debit totals. The difference is zero. Now compare the blue approved amounts with the green S/4HANA amounts for each account.','Compare accounts'],
  ['FI-401','Two differences point to one transfer','Account 61001000 is $1,250 short. Account 62001000 is $1,250 over. The same posting explains both differences, so the amount at issue is $1,250.','Trace F2','How did account 62001000 differ?'],
  ['FI-401','Follow F2 back to the original posting','Look at ECC line 002 below. MAP-17 moved it to 61001000 in v7, but T2 still shows 62001000. The FI lead must check the transformation log to confirm which version ran.','Try $20 million','Trace F2 to its source document.'],
  ['FI-404','The same problem at a larger scale','This is a separate batch. Both systems show $20 million, yet $125,000 sits in the wrong account under v7. The gross totals alone would miss it.','See corrected load'],
  ['FI-402','What does a passing result mean?','Here the target follows v7. All seven checks pass. READY means the controller can review the batch. Only an authorized person can approve cutover.','Start maintenance'],
  ['overtime','Would another crew hour help?','Plant A has one usable RING. The two orders each need one. Adding an hour of labor leaves the second order without a part. The alternatives below come from a recorded solver run.','Try a late receipt'],
  ['transfer-1030','When does a transfer arrive too late?','The last two-hour job must start by 10:00 to finish by noon. A RING arriving at 10:30 would push completion to 12:30.','Check plant B','What if it arrives at 10:30?'],
  ['donor-minimum','Can the donor spare a unit?','If plant B starts with two units, releasing one would leave just one. The reserve policy requires two, so even an early transfer is ineligible in this scenario.','See a feasible plan','What if B has only two units?'],
  ['transfer-0930','A conditional plan gets both orders done','With three units at B, one can arrive at A by 09:30. Crew M1 finishes both orders by noon and B keeps two units. The baseline stays on HOLD until planning confirms release and timing. No stock was reserved.','Explore dashboard','Show the conditional schedule.']
];
// A direct maintenance link shows the proposed schedule alongside the baseline
// immediately. The comparison steps reuse the same solver results as the full tour.
const maintenanceTour=[
  ['transfer-0930','Can two urgent repairs finish by noon?','Each job needs one RING. Plant A has only one available, so the baseline is on HOLD. The schedule below shows what a 09:30 transfer could change. First, try adding an hour of crew time.','Test overtime','Show the conditional schedule.'],
  ...fullTour.filter(([caseId])=>!caseId.startsWith('FI-'))
];
let tour=fullTour,step=0;
function openDemo(hash){
  if(modal.open)modal.close();
  tour=hash==='#maintenance'?maintenanceTour:fullTour;
  visit(0);
}
function tourPanel(){
  const [,title,detail,next]=tour[step];
  return `<section class="tour" aria-label="Guided tour" aria-live="polite">
    <div class="tourProgress"><b>Guided tour · ${step+1} of ${tour.length}</b><div>${tour.map((_,i)=>'<i class="'+(i<=step?'done':'')+'"></i>').join('')}</div>${button(finance?'View checks':'View conflict','checks','link')}</div>
    <div class="lesson"><div><h2>${title}</h2>${badge(finance?r.status:plan.baseline.status)}</div><p>${detail}</p></div>
    <div class="tourActions">${button(next+icon('arrow',16),'stepNext','nextStep')}<div>${step?button('Back','stepBack','link'):''}${button('Exit tour','leaveTour','link')}</div></div></section>`;
}
function visit(index){
  step=index>=0&&index<tour.length?index:-1;
  if(step===-1){paint();return;}
  const [caseId,,,,question]=tour[step];
  finance=caseId.startsWith('FI-');
  if(finance)batch=batches.find(b=>b.id===caseId);
  else choice=scenarios.find(s=>s.id===caseId);
  r=analyze(batch);turns=[];expanded=finance&&step===2?r.groups[0].id:null;
  ask(question||(finance?promptFor(batch):askPM));paint();window.scrollTo?.(0,0);
}
const id=()=>finance?batch.id:plan.shiftId;
const usd=n=>money(n);
const signed=n=>n===0?'$0':(n>0?'+':'−')+usd(Math.abs(n));
const button=(label,act,cls='link')=>`<button class="${cls}" data-act="${act}">${label}</button>`;
const selectable=(x,label)=>`<option value="${x.id}" ${x.id===id()?'selected':''}>${label}</option>`;
function ask(q){
  const result=investigate(finance?'finance':'maintenance',id(),q);
  turns.push({q,...result});
}
function reset(){
  turns=[]; expanded=null;
  r=analyze(batch);
  ask(finance?promptFor(batch):askPM);
  paint();
}
function paint(){
  const title=finance?'Cutover reconciliation':'Maintenance recovery';
  document.title=title+' · Operations Lab';
  const subtitle=finance?'Company 1000 &nbsp; / &nbsp; Ledger 0L &nbsp; / &nbsp; Period 012/2026 &nbsp; / &nbsp; USD':
    'Plant A &nbsp; / &nbsp; Shift AM-01 &nbsp; / &nbsp; 17 Dec 2026 &nbsp; / &nbsp; 08:00–12:00 CET';
  app.innerHTML=`<header><div class="shell top"><div class="brand"><svg width="33" height="33" viewBox="0 0 36 36" aria-hidden="true"><path fill="#5de2ce" d="m2 10 15-8 16 8-16 8Z"/><path fill="#8cafff" d="m2 17 5-2.5 10 5 11-5 5 2.5-16 8Z"/><path fill="white" d="m2 24 5-2.5 10 5 11-5 5 2.5-16 8Z"/></svg>Operations Lab</div>
    <nav>${button(icon('ledger')+'Cutover','finance',finance?'active':'')}${button(icon('tool')+'Maintenance','maintenance',!finance?'active':'')}</nav>
    <div class="spacer"></div>${step===-1?button('Start tour','startTour','export'):'<span class="demo"><i></i>Local demo</span>'}${button(icon('export',16)+'Export evidence','export','export')}</div></header>
    <main class="shell"><div class="intro"><div><h1>${title}</h1><div class="meta">${subtitle}</div></div>
    ${finance?`<label class="switch"><select aria-label="Choose batch" id="batch">${batches.map(x=>selectable(x,x.id+'  ·  '+x.title)).join('')}</select>${icon('down',16)}</label>`:button(icon('list')+'Shift evidence','checks','secondary')}</div>
    ${step>=0?tourPanel():summary()}
    <div class="layout"><div class="maincol">${finance?([1,2].includes(step)?table()+balance():balance()+table()):schedule()+alternatives()}</div><aside class="card" id="assistant"></aside></div>
    <footer><span>${icon('lock',14)}Synthetic data only &nbsp;·&nbsp; Read-only demonstration</span>${button(icon('clock',14)+(finance?'FI-401 walkthrough':'AM-01 walkthrough'),'walkthrough')}</footer></main>`;
  chat();
}
function summary(){
  const state=finance?r.status:plan.baseline.status;
  const tr=r.transfers[0];
  const head=finance?(tr?'Matching totals hide a '+usd(tr.amount)+' allocation difference':r.status==='READY'?'Ready for controller review':r.status==='REVIEW'?'The target extract is incomplete':r.summary):'One more RING is needed to finish both orders by noon';
  const sub=finance?(r.status==='READY'?'All seven checks passed. Cutover still needs controller approval.':tr?'Verify the mapping version in the transformation log before changing any posting.':r.nextAction):'Confirm the transfer with materials planning. The receiving plant needs the part by '+plan.baseline.latestArrival+'.';
  return `<section class="verdict ${state}">${badge(state)}<div><h2>${head}</h2><p>${sub}</p></div>
    <div class="spacer"></div>${button((finance?'View checks':'View conflict')+icon('right',15),'checks','see')}</section>`;
}
function balance(){
  const val=(field,side)=>r.controls[field].totals['0L/10/USD/regular/'+side]||0;
  const metrics=[['ECC debits',usd(val('source','D'))],['S/4HANA debits',usd(val('target','D'))],['Net debit difference',r.checks[0].state==='PASS'?signed(val('target','D')-val('source','D')):'Pending']];
  const gls=r.groups.filter(g=>g.side==='D');
  const max=Math.max(1,...gls.flatMap(g=>[g.current,g.observed]));
  const chart=gls.map(g=>`<button class="bars" data-act="evidence:${g.id}" title="View ${g.gl} evidence">
    <span><b>${g.gl}</b><small>${g.name}</small></span>
    <span class="tracks">${['current','observed'].map(k=>`<span class="track"><i class="${k}" style="width:${g[k]*100/max}%"></i><b>${usd(g[k])}</b></span>`).join('')}</span></button>`).join('');
  return `<section class="card overview">
    <div class="metrics">${metrics.map(([label,num],i)=>`<div><small>${label}</small><strong class="${i===2&&num==='$0'?'green':''}">${num} ${i===2&&num==='$0'?icon('checked',20):''}</strong></div>`).join('')}</div>
    <div class="chart"><div class="sectionhead"><h2>Debit allocation</h2><div class="legend"><span><i class="current"></i>Approved v7</span><span><i class="observed"></i>S/4HANA</span></div></div>
    ${chart||`<div class="empty">${icon('warn')}<div>${r.summary}. Review the source and target checks before comparing accounts.</div></div>`}</div></section>`;
}
function table(){
  if(!r.groups.length) return `<section class="card block"><h2>Control results</h2>${checklist()}</section>`;
  return `<section class="card tablecard"><div class="sectionhead"><h2>Account detail</h2>${button((expanded==='all'?'Collapse all':'Expand all')+icon('down',14),'expand')}</div>
  <div class="overflow"><table><thead><tr><th>G/L account</th><th>Rehearsal v6</th><th>Approved v7</th><th>S/4HANA</th><th>Difference</th></tr></thead><tbody>
    ${r.groups.map(g=>{
      const open=expanded==='all'||expanded===g.id;
      return `<tr class="group ${open?'open':''}" data-act="toggle:${g.id}"><td><button class="cellbtn" aria-expanded="${open}">${icon(open?'down':'right',14)}${g.gl}<small>${g.side==='C'?'Cr':'Dr'}</small></button></td><td>${usd(g.prior)}</td><td>${usd(g.current)}</td><td>${usd(g.observed)}</td><td class="${g.residual?'alert':'muted'}">${signed(g.residual)}</td></tr>${open?`<tr><td class="expanded" colspan="5">${groupDetail(g)}</td></tr>`:''}`;
    }).join('')}</tbody></table></div></section>`;
}
function groupDetail(g){
  const rows=r.lineage.filter(t=>g.sourceIds.includes(t.source.id));
  return `<div class="evidence"><div class="sectionhead"><b>${g.name} · ${g.profitCenter}</b><span>Mapping effect &nbsp; <b>${signed(g.effect)}</b></span></div>
    ${rows.map(t=>`<div class="lineitem"><b>${t.source.id}</b><div>ECC ${t.source.document} / ${t.source.line} · ${usd(t.source.amount)}
      <small>${t.current[0].ruleId} &nbsp; v6 ${t.prior.map(l=>l.gl).join(' + ')} → v7 ${t.current.map(l=>l.gl+' ('+usd(l.amount)+')').join(' + ')}</small>
      <small>${t.observed.map(l=>{const dest=batch.target.find(j=>j.id===l.targetId);return `${l.targetId} · S/4 ${dest.document} / ${dest.line} · ${l.gl} · ${usd(l.amount)}`;}).join(' + ')}</small></div></div>`).join('')}
    ${r.transfers.length?'<small>Transformation log unavailable. The version used during the load is unverified.</small>':''}</div>`;
}
function schedule(){
  const s=choice;
  const percent=time=>{const [h,m]=time.split(':').map(Number);return ((h-8)*60+m)/2.4;};
  const blocks=s.schedule.map((a,i)=>`<div class="job ${i?'observed':'current'}" style="left:${percent(a.start)}%;width:calc(${percent(a.end)-percent(a.start)}% - 3px)"><b>${a.orderId} · ${a.equipment}</b><small>${a.start} – ${a.end}</small></div>`).join('');
  const donor=s.donor;
  return `<section class="card block schedule"><div class="sectionhead"><h2>${s.label}</h2>${badge(s.status)}</div>
    <p>${s.explanation}</p>
    ${blocks?`<div class="sectionhead"><b>Crew M1 · Mechanic</b><small>2 orders &nbsp;·&nbsp; 4 hours</small></div>
    <div class="time"><div class="ticks">${[8,9,10,11,12].map(h=>'<span>'+String(h).padStart(2,'0')+':00</span>').join('')}</div><div class="jobs">${blocks}</div>
    <div class="arrival" style="margin-left:${percent(s.arrival)}%">${icon('down',14)} ${s.arrival} · RING arrives</div></div>`:
    `<div class="empty">${icon('warn',22)}${s.status==='INELIGIBLE'?'Reserve policy prevents this transfer.':'No valid schedule for both mandatory orders.'}</div>`}
    <div class="parts"><div><b>Plant A · RING</b><small>${s.stock.map(k=>k.time+' / '+k.units).join(' &nbsp;→&nbsp; ')||'No receipt'}</small></div><div><b>Plant B · Donor</b><small>${donor?donor.before+' → '+donor.after+' units &nbsp;·&nbsp; Minimum '+donor.reserve:'No proposed release'}</small></div></div>
    ${button('Stock movements & orders '+icon('right',14),'stock')}</section>`;
}
function alternatives(){
  return `<section class="card tablecard"><div class="sectionhead"><h2>Recovery options</h2><small>${plan.engine} · replay</small></div>
    <div class="overflow"><table class="options"><thead><tr><th>Scenario</th><th>Receipt</th><th>Donor left</th><th>Outcome</th></tr></thead><tbody>
    ${scenarios.map(s=>`<tr class="group ${s.id===choice.id?'selected':''}" data-act="scenario:${s.id}"><td><button class="cellbtn" aria-pressed="${choice.id===s.id}"><i class="radio"></i>${s.label}</button></td><td>${s.arrival||'—'}</td><td>${s.donor?s.donor.after+(s.donor.after===1?' unit':' units'):'—'}</td><td>${badge(s.status)}</td></tr>`).join('')}</tbody></table></div></section>`;
}
function chat(){
  const sidebar=document.querySelector('#assistant'),last=turns.at(-1);
  const prompts=finance?(r.transfers.length?['Trace F2 to the source document','Who owns the next step?']:['Which checks ran?','Who owns the next step?']):['Show the schedule','What if it arrives at 10:30?','What if B has only two units?'];
  sidebar.innerHTML=`<div class="assistanthead"><span class="spark">${icon('spark',21)}</span><h2>Case assistant</h2><div class="spacer"></div><button class="reset" aria-label="Reset conversation" title="Reset conversation" data-act="reset">${icon('back')}</button></div>
    <div id="history" aria-live="polite">${turns.map(t=>`<article><div class="bubble">${escape(t.q)}</div><div class="speaker">${icon('spark',16)} ${finance?'Reconciliation':'Maintenance'} agent</div>
      <div class="answer">${escape(t.answer)}</div><div class="refs">${t.refs.slice(0,3).map(ref=>button(icon('link',13)+escape(scenarios.find(s=>s.id===ref)?.label||ref),'evidence:'+ref,'ref')).join('')}</div></article>`).join('')}</div>
    <div class="chatfoot">${last.trace.length?button(icon('flow',16)+last.trace.length+' tool calls '+icon('right',14),'trace','trace'):''}
      <div class="suggestions">${prompts.filter(v=>v!==last.q).map(v=>button(v+icon('arrow',14),'ask:'+v,'suggest')).join('')}</div>
      <form id="chatbox"><input aria-label="Ask about this case" maxlength="500" placeholder="Ask about ${id()}…" required autocomplete="off"><button aria-label="Send question">${icon('up',20)}</button></form>
      <small class="note">Local rules ${finance?'· No SAP connection':'· Recorded solver results'}</small></div>`;
  const history=document.querySelector('#history');history.scrollTop=history.scrollHeight;
  document.querySelector('#chatbox').onsubmit=e=>{e.preventDefault();const q=e.target.elements[0].value.trim();if(q){ask(q);chat();document.querySelector('#chatbox input').focus();}};
}
function checklist(){
  return r.checks.map(c=>`<div class="checkrow"><span>${c.id}</span><div><b>${c.label}</b>${c.state!=='PASS'?'<small>'+c.detail+'</small>':''}</div>${badge(c.state)}</div>`).join('');
}
function show(title,content){
  modal.innerHTML=`<div class="sectionhead"><h2>${title}</h2><button aria-label="Close" data-act="close">${icon('close',20)}</button></div><div class="inside">${content}</div>`;
  if(!modal.open)modal.showModal();
  modal.scrollTop=0;
}
function walkthrough(){
  const series=require('./demo/walkthroughs.json').find(t=>t.domain===(finance?'finance':'maintenance'));
  const script=series.turns.map(t=>`<h3>${escape(t.question)}</h3><p>${escape(t.answer)}</p><small>${t.refs.map(escape).join(' · ')}</small>`).join('');
  show('Recorded demo · '+series.id,'<small>Scripted local replay · Synthetic data</small>'+script);
}
function shiftDetail(){
  return `<p>${plan.conflict.explanation}</p><h3>Irreducible conflict</h3><p>Both orders are mandatory. Removing either order or the RING stock limit in a test copy makes the remaining requirements feasible.</p>
    <h3>Mandatory work</h3>${plan.orders.map(o=>`<div class="checkrow"><b>${o.id}</b><div>${o.equipment} · ${o.skill} · ${o.duration} min<small>${o.units} ${o.part} · Due ${o.deadline} · No predecessors</small></div></div>`).join('')}
    <h3>Transfer policy</h3><p>${plan.policy} requires plant B to keep at least ${plan.availability.donor.reserve} units. Travel takes ${plan.availability.leadMinutes} minutes. Confirm release and arrival before scheduling.</p><small>${plan.engine} · ${plan.mode} · ${plan.captured}</small><code>${plan.fingerprint}</code>`;
}
function checks(){
  if(!finance) return show('Shift AM-01 · Baseline HOLD',shiftDetail());
  show(r.id+' · Evidence checks',checklist()+`<h3>Snapshot</h3><p>${r.owner} · ${r.cutoff}<br>ECC ${r.controls.source.count} lines · S/4HANA ${r.controls.target.count} lines</p>${r.versions.map(v=>`<p>${v.id} · ${v.approval}</p>`).join('')}<small>SHA-256</small><code>${r.fingerprint}</code>`);
}
function evidence(ref){
  if(!finance){
    choice=scenarios.find(s=>s.id===ref)||choice;
    paint();return show(choice.label,`<p>${badge(choice.status)}</p><p>${choice.explanation}</p>`+stock());
  }
  const g=r.groups.find(g=>g.id===ref||g.affected.includes(ref)||g.ruleIds.includes(ref));
  if(!g)return checks();
  show('Account '+g.gl+' · '+signed(g.residual),groupDetail(g));
}
function stock(){
  return [choice.stock,choice.donor?.timeline].map((series,i)=>!series?.length?'':`<h3>Plant ${i?'B':'A'} · RING</h3>${series.map(x=>`<div class="checkrow"><b>${x.time}</b><div>${x.event}</div><b>${x.units} left</b></div>`).join('')}`).join('')+`<p>${choice.solverStatus} · ${choice.evidenceIds.join(' · ')}</p><p>No stock was reserved and no orders were dispatched.</p>`;
}
function download(){
  const record={mode:finance?'Local calculation':'Solver replay',caseId:id(),synthetic:true,result:finance?r:plan,selectedScenario:finance?null:choice.id,tools:turns.at(-1).trace};
  const url=URL.createObjectURL(new Blob([JSON.stringify(record,null,2)],{type:'application/json'}));
  const a=document.createElement('a');a.href=url;a.download=id()+'-evidence.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
document.addEventListener('change',e=>{if(e.target.id==='batch'){step=-1;batch=batches.find(b=>b.id===e.target.value);reset();}});
document.addEventListener('click',e=>{
  const item=e.target.closest('[data-act]');if(!item)return;
  const [name,...rest]=item.dataset.act.split(':'),v=rest.join(':');
  if(name==='startTour')return visit(0);
  if(name==='stepNext')return visit(step+1);
  if(name==='stepBack')return visit(step-1);
  if(name==='leaveTour')return visit(-1);
  if(name==='finance'||name==='maintenance'){
    const hash=name==='finance'?'#cutover':'#maintenance';
    if(window.location&&window.location.hash!==hash)window.location.hash=hash;
    else openDemo(hash);
    return;
  }
  if(name==='scenario'||(!finance&&name==='evidence'))step=-1;
  if(name==='reset'){turns=[];ask(finance?promptFor(batch):askPM);chat();}
  if(name==='scenario'){choice=scenarios.find(s=>s.id===v);paint();}
  if(name==='toggle'||name==='expand'){expanded=name==='expand'?(expanded==='all'?null:'all'):(v===expanded?null:v);paint();}
  if(name==='trace')show('Tool calls · '+id(),`<p>Local rule-based selection. Each call used the same case snapshot.</p>`+turns.at(-1).trace.map((t,i)=>`<div class="checkrow"><span>${i+1}</span><div><b>${t}</b></div>${icon('checked')}</div>`).join('')+`<code>${turns.at(-1).fingerprint}</code>`);
  if(name==='checks')checks();
  if(name==='walkthrough')walkthrough();
  if(name==='evidence')evidence(v);
  if(name==='stock')show(choice.label,stock()+shiftDetail());
  if(name==='ask'){ask(v);chat();}
  if(name==='close')modal.close();
  if(name==='export')download();
});
window.addEventListener?.('hashchange',()=>openDemo(window.location.hash));
openDemo(window.location?.hash);
