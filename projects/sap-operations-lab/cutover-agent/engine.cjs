'use strict';
const {key,identity,totals,pick,names}=require('./fixtures.cjs');
const {hash}=require('../snapshot.cjs');
const VERSION='fi-1.0';
const money=(n,c='USD',digits=2)=> new Intl.NumberFormat('en-US',{style:'currency',currency:c,minimumFractionDigits:n%(10**digits)?digits:0,maximumFractionDigits:digits}).format(n/(10**digits));
const add=(table,k,n)=>table.set(k,(table.get(k)||0)+n);
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const unique=list=>[...new Set(list)];
function allocate(amount,legs) {
  if(!Number.isSafeInteger(amount)||amount<0||!Array.isArray(legs)||legs.length===0||
     legs.some(l=>!Number.isSafeInteger(l.bps)||l.bps<=0||l.bps>10000)||legs.reduce((s,l)=>s+l.bps,0)!==10000) throw Error('Invalid allocation');
  const parts=legs.map((l,i)=>{const scaled=BigInt(amount)*BigInt(l.bps); return {i,amount:Number(scaled/10000n),remainder:Number(scaled%10000n)};});
  const left=amount-parts.reduce((s,p)=>s+p.amount,0);
  parts.sort((a,b)=>b.remainder-a.remainder||a.i-b.i);
  for(let i=0;i<left;i++) parts[i].amount++;
  return parts.sort((a,b)=>a.i-b.i).map(p=>p.amount);
}
function mapping(source,version) {
  if (version?.approved!==true || typeof version.approval!=='string'||!version.approval.trim() || typeof version.id!=='string'||!version.id.trim() || version.rounding!=='largest-remainder' || !Array.isArray(version.rules)||
      version.rules.some(r=>!r||typeof r.id!=='string'||!r.id.trim()))
    return {gaps:['Missing approval or allocation policy for '+(version?.id||'mapping')],rows:[]};
  const rows=[],gaps=[];
  if(unique(version.rules.map(r=>r.id)).length!==version.rules.length) gaps.push('Repeated rule ID in '+version.id);
  for(const r of source){
    const matches=version.rules.filter(m=>m.sourceGL===r.gl&&m.fromCompany===r.company&&m.fromProfitCenter===r.profitCenter);
    if(matches.length!==1) { gaps.push((matches.length?'Ambiguous':'Missing')+' mapping for '+r.id+' in '+version.id);continue; }
    const m=matches[0];
    try{
      const amounts=allocate(r.amount,m.allocations);
      m.allocations.forEach((l,i)=>{
        if(![l.gl,l.profitCenter,l.company].every(v=>typeof v==='string' && v.trim())) throw Error();
        rows.push({...pick(r),gl:l.gl,company:l.company,profitCenter:l.profitCenter,amount:amounts[i],ruleId:m.id,sourceId:r.id,bps:l.bps});
      });
    }catch { gaps.push('Invalid allocation for '+r.id+' in '+version.id); }
  }
  return {rows,gaps};
}
function analyze(b) {
  const checks=[],issues=[],gaps=[],blockers=[],transfers=[];
  function check(id,label,review=[],block=[]){
    const detail=unique([...block,...review]);
    checks.push({id,label,state:block.length?'BLOCK':review.length?'REVIEW':'PASS',detail:detail.join(' · ')||'Passed'});
    gaps.push(...review);blockers.push(...block);
  }
  const versions=Array.isArray(b.versions)?b.versions:[];
  const [prior,current]=versions;
  const source=b.source,target=b.target;
  const scopeGaps=[],identityProblems=[],dataGaps=[],exact=v=>typeof v==='string'&&v.trim().length>0;
  if(b.mode!=='history') scopeGaps.push('Only historical detail is enabled. Opening balances need a key-date extract.');
  if(!b.cutoff||!/(Z|[+-]\d\d:\d\d)$/.test(b.cutoff)||!Number.isFinite(Date.parse(b.cutoff))) scopeGaps.push('Missing dated cut-off');
  const controls={};
  for(const side of ['source','target']) {
    const rows=b[side], expected=b.controls?.[side], ids=new Set(),identities=new Map();
    let volume=0;
    const readable=rows.every(r=>Number.isSafeInteger(r.amount)&&r.amount>=0);
    if(!readable || !Number.isSafeInteger(volume=rows.reduce((n,r)=>n+r.amount,0))) dataGaps.push('Invalid '+side+' minor units or unsafe aggregate');
    const sums=readable&&Number.isSafeInteger(volume)?totals(rows):{};
    controls[side]={count:rows.length,totals:sums,expectedCount:expected?.count,hash:hash(rows)};
    if(!rows.length||expected?.complete!==true||expected.count!==rows.length||!eq(expected.totals,sums)||
       (expected.hash && expected.hash!==controls[side].hash)) scopeGaps.push('Incomplete or inconsistent '+side+' extract');
    for(const r of rows){
      if(!['system','client','company','ledger','period','document','line','currencyType','currency','id','gl','profitCenter'].every(k=>exact(r[k])) ||
        !['D','C'].includes(r.side)||typeof r.reversal!=='boolean'||!Number.isInteger(b.precision?.[r.currency])||
        b.precision[r.currency]<0||b.precision[r.currency]>4||!/^[A-Z]{3}$/.test(r.currency)) dataGaps.push('Missing dimensions, posting side or currency precision on '+r.id);
      if(['company','ledger','period','currencyType'].some(k=>r[k]!==b.scope[k]) || !b.scope.currencies.includes(r.currency))
        scopeGaps.push('Out-of-scope record '+r.id);
      if(ids.has(r.id)) identityProblems.push('Duplicate '+side+' reference '+r.id);
      const ident=identity(r);
      if(identities.has(ident)) identityProblems.push('Duplicate '+side+' identity on '+identities.get(ident)+' and '+r.id);
      identities.set(ident,r.id); ids.add(r.id);
    }
  }
  check('C1','Snapshot scope and completeness',scopeGaps);
  check('C2','Unique record identities',[],identityProblems);
  check('C3','Currency and posting precision',dataGaps);
  const old=mapping(source,prior),now=mapping(source,current);
  const mapGaps=[...old.gaps,...now.gaps];
  if(versions.length!==2||prior?.id===current?.id) mapGaps.push('Two distinct mapping versions are required');
  check('C4','Approved mapping coverage',mapGaps);
  const canControl=!scopeGaps.length&&!dataGaps.length;
  const controlsBad=[];
  if(canControl) {
    for(const side of ['source','target']){
      const s=controls[side].totals;
      for(const k of Object.keys(s)) if(s[k] !== (s[k.slice(0,-1)+(k.endsWith('D')?'C':'D')]||0)) controlsBad.push('Unbalanced '+side+' in '+k.slice(0,-2));
    }
    if(!eq(controls.source.totals,controls.target.totals)) controlsBad.push('Gross controls differ by currency or posting side');
  }
  check('C5','Gross debit and credit totals',canControl?[]:['Gross comparison is incomplete'],controlsBad);
  const canCompare=canControl&&!mapGaps.length&&!identityProblems.length;
  const groups=[],incorrect=[],lineErrors=[],missing=[],lineage=[];
  let matchesPrior=false;
  if(canCompare){
    const table=new Map(),bySource=new Map(source.map(r=>[r.id,{source:r,prior:[],current:[],observed:[]}]));
    for(const [phase,rows] of [['prior',old.rows],['current',now.rows],['observed',target]]){
      for(const r of rows) {
        const k=key(r);
        if(!table.has(k)) table.set(k,{...pick(r),name:names[r.gl]||'Other account',prior:0,current:0,observed:0,sourceIds:[],targetIds:[],ruleIds:[]});
        const g=table.get(k); g[phase]+=r.amount;
        if(phase!=='observed') {
          g.sourceIds.push(r.sourceId);g.ruleIds.push(r.ruleId);bySource.get(r.sourceId)[phase].push(r);
        }else{
          g.targetIds.push(r.id);
          if(!Array.isArray(r.contributors)||!r.contributors.length){missing.push('Missing source references on '+r.id);continue;}
          let sum=0,incomplete=false;
          for(const c of r.contributors) {
            if(!c||!bySource.has(c.sourceId)||!Number.isSafeInteger(c.amount)||c.amount<0){
              missing.push('Invalid source reference or amount on '+r.id); incomplete=true; continue;
            }
            sum+=c.amount;
            g.sourceIds.push(c.sourceId);bySource.get(c.sourceId).observed.push({...pick(r),targetId:r.id,amount:c.amount});
          }
          if(!incomplete&&(!Number.isSafeInteger(sum)||sum!==r.amount)) lineErrors.push('Contributions do not equal '+r.id);
        }
      }
    }
    for(const g of [...table.values()].sort((a,b)=>b.side.localeCompare(a.side)||key(a).localeCompare(key(b)))){
      for(const f of ['sourceIds','targetIds','ruleIds']) g[f]=unique(g[f]);
      g.effect=g.current-g.prior;g.residual=g.observed-g.current;
      g.id=b.id+'-G'+(groups.length+1);groups.push(g);
      if(g.residual) incorrect.push(g.gl+' '+g.currency+' '+g.side+' differs from '+current.id);
    }
    matchesPrior=groups.every(g=>g.prior===g.observed);
    function dist(rows){
      const sums=new Map();
      for(const r of rows) add(sums,key(r),r.amount);
      return [...sums].filter(([,v])=>v!==0).sort(([a],[b])=>a.localeCompare(b));
    }
    for(const tr of bySource.values()){
      tr.changed=!eq(dist(tr.prior),dist(tr.current));
      tr.matchesPrior=eq(dist(tr.observed),dist(tr.prior));
      tr.different=!eq(dist(tr.observed),dist(tr.current));
      if(tr.different&&!missing.length) lineErrors.push('Amount or allocation differs for '+tr.source.id);
      if(!missing.length&&!tr.observed.length) lineErrors.push('Missing target contributor for '+tr.source.id);
      if(tr.changed&&tr.different&&tr.matchesPrior&&tr.current.length===1&&tr.prior.length===1&&
         tr.current[0].gl!==tr.prior[0].gl&&!missing.length) {
        transfers.push({sourceId:tr.source.id,ruleId:tr.current[0].ruleId,from:tr.prior[0].gl,to:tr.current[0].gl,
          amount:tr.source.amount,currency:tr.source.currency});
      }
      lineage.push(tr);
    }
    for(const g of groups){
      const affected=lineage.filter(t=>t.different && g.sourceIds.includes(t.source.id));
      g.affected=affected.map(t=>t.source.id);
      if(g.residual || (g.affected.length&&!missing.length)) issues.push({id:g.id,gl:g.gl,residual:g.residual,currency:g.currency,
        side:g.side,sourceIds:g.affected,targetIds:g.targetIds,ruleIds:unique(affected.flatMap(t=>t.current.map(r=>r.ruleId)))});
    }
  }
  check('C6','Mapped account allocation',canCompare?[]:['Allocation comparison could not run'],incorrect);
  check('C7','Transaction lineage',canCompare?missing:['Lineage comparison could not run'],lineErrors);
  const status=blockers.length?'HOLD':gaps.length?'REVIEW':'READY';
  const trace=transfers[0];
  const priorMatch=matchesPrior&&lineage.every(t=>t.matchesPrior)&&!missing.length;
  let summary=blockers[0]||gaps[0]||'All checks passed. The batch is ready for controller review.';
  let nextAction=status==='READY'?'Send the evidence to the controller for review.':status==='REVIEW'?'Obtain the missing evidence and rerun the comparison.':'Resolve the blocking check and rerun reconciliation.';
  if(trace && priorMatch && transfers.length===1 && lineage.filter(t=>t.different).length===1 && !controlsBad.length) {
    summary=money(trace.amount,trace.currency,b.precision[trace.currency])+' on '+trace.sourceId+' remains in '+trace.from+'. '+trace.ruleId+' assigns it to '+trace.to+' under '+current.id+'.';
    nextAction='Verify the mapping version in the transformation log before changing any posting.';
  }
  return {id:b.id,title:b.title,engine:VERSION,fingerprint:hash(b),mode:b.mode,cutoff:b.cutoff,scope:b.scope,precision:b.precision,
    versions:versions.filter(Boolean).map(v=>({id:v.id,approval:v.approval,approved:v.approved===true,hash:hash(v)})),
    controls,groups,issues,lineage,checks,blockers:unique(blockers),gaps:unique(gaps),status,summary,nextAction,owner:b.owner,
    transfers,priorMatch,loadLog:b.loadLog?{id:b.loadLog.id,version:b.loadLog.version}:null,
    evidenceIds:[...checks.map(c=>c.id),...issues.map(i=>i.id),...transfers.flatMap(t=>[t.sourceId,t.ruleId])]};
}
module.exports={analyze,allocate,money,VERSION};
