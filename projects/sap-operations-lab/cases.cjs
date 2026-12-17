'use strict';
const {makeFixtures}=require('./cutover-agent/fixtures.cjs');
const {analyze,money}=require('./cutover-agent/engine.cjs');
const {loadPlan,assessment}=require('./maintenance.cjs');
const {hash}=require('./snapshot.cjs');
function financeCase(b) {
  const r=analyze(b);
  const {id,title,status,summary,owner,nextAction,fingerprint}=r;
  const evidence=r.checks.map(c=>({id:c.id,label:c.label,detail:c.state+' · '+c.detail}));
  for(const g of r.groups) evidence.push({id:g.id,label:g.gl+' · '+g.name,
    detail:'v6 '+money(g.prior,g.currency)+' · v7 '+money(g.current,g.currency)+' · S/4 '+money(g.observed,g.currency)+' · Difference '+money(g.residual,g.currency)});
  for(const t of r.transfers) evidence.push({id:t.sourceId,label:t.ruleId+' · '+money(t.amount,t.currency),
    detail:'Original account '+t.from+' · Approved account '+t.to+' · Load log unverified'});
  return {id,title,status,summary,owner,nextAction,fingerprint,evidence};
}
function maintenanceCase(){
  const p=loadPlan();
  const {status,summary,owner,nextAction}=assessment(p);
  const evidence=[p.baseline,...p.alternatives].map(s=>({id:s.id,label:s.label,
    detail:[s.conditional&&s.status==='PLAN'?'CONDITIONAL PLAN':s.status,s.explanation,...s.schedule.map(a=>a.orderId+' '+a.start+'–'+a.end)].join(' · ')}));
  return {id:p.shiftId,title:'Plant '+p.plant+' · Morning shift',status,summary,owner,nextAction,fingerprint:hash(p),evidence};
}
function listCases(domain){
  if(domain==='finance') return makeFixtures().map(financeCase);
  if(domain==='maintenance') return [maintenanceCase()];
  throw Error('Domain unavailable.');
}
function getCase(domain,id){return listCases(domain).find(c=>c.id===id);}
module.exports={listCases,getCase};
