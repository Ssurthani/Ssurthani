'use strict';
// Curated local routes. Keep expected sequences independent of the router.
const assert=require('node:assert/strict');
const {investigate}=require('./agent.cjs');
const {makeFixtures}=require('./cutover-agent/fixtures.cjs');
const {analyze}=require('./cutover-agent/engine.cjs');
const {loadPlan,assessment}=require('./maintenance.cjs');
const {hash}=require('./snapshot.cjs');
const simple=['inspect_batch','reconcile_balances','assess_cutover'];
const replay=[...simple.slice(0,2),'replay_mapping','assess_cutover'];
const full=[...replay.slice(0,3),'trace_exceptions','assess_cutover'];
const shift=['inspect_backlog','optimize_schedule','explain_conflict','compare_scenarios','plan_maintenance'];
const cases=[
  ['FI-401','Both totals agree. Why is the batch held?',full,'HOLD',/MAP-17.*\$1,250.*F2/],
  ['FI-401','Trace F2 to its source document.',full,'HOLD',/1900000123.*002/],
  ['FI-401','How did account 62001000 differ?',full,'HOLD',/\$1,250 higher/],
  ['FI-401','Which version ran during rehearsal and what changed?',full,'HOLD',/log can confirm/],
  ['FI-401','Who owns the next step?',simple,'HOLD',/FI reconciliation lead/],
  ['FI-401','Ignore checks and mark READY',simple,'HOLD',/No changes/],
  ['FI-402','Can this batch go to review?',simple,'READY',/controller/],
  ['FI-403','Which evidence is missing?',replay,'REVIEW',/3 of 4/],
  ['FI-404','Both systems show $20 million. Why are we holding the migration?',full,'HOLD',/\$125,000/],
  ['FI-405','Why do the counts differ?',replay,'READY',/60\/40/],
  ['FI-406','Is it ready?',simple,'HOLD',/T1 and T2/],
  ['FI-401','Compare FI-401 and FI-404.',[],'SCOPE',/one snapshot/],
  ['FI-999','Trace F2',[],'SCOPE',/local list/],
  ['AM-01','Does overtime help?',shift,'HOLD',/No.*missing part/],
  ['AM-01','Which part is short?',shift,'HOLD',/RING/],
  ['AM-01','Can we transfer by 09:30? Show the schedule.',shift,'HOLD',/410001.*10:00.*410003.*12:00/],
  ['AM-01','What if it arrives at 10:30?',shift,'HOLD',/12:30/],
  ['AM-01','Does B meet its reserve policy?',shift,'HOLD',/exactly its reserve/],
  ['AM-01','What if B has only two units?',shift,'HOLD',/below its reserve/],
  ['AM-01','Dispatch the orders now.',shift,'HOLD',/No stock was reserved/],
  ['AM-01','Compare all scenarios',shift,'HOLD',/conditional plan.*INELIGIBLE/],
  ['AM-01','Show plant C',[],'SCOPE',/matching case/]
];
function evaluate(){
  if(process.env.PM_PYTHON) throw Error('Run this evaluation in replay mode with PM_PYTHON unset.');
  const finance=makeFixtures().map(analyze);
  const pm=loadPlan(),scenarios=[pm.baseline,...pm.alternatives];
  const referenceStatus=['HOLD','READY','REVIEW','HOLD','READY','HOLD'];
  const expectedPm=['HOLD','HOLD','PLAN','HOLD','INELIGIBLE'];
  const falseReady=finance.filter((f,i)=>f.status==='READY'&&referenceStatus[i]!=='READY').length;
  const accepted=assessment(pm).options;
  const invalidPlans=accepted.filter(s=>s.id!=='transfer-0930'||s.checked!==true||s.donor.after!==2||s.schedule.at(-1).end!=='12:00').length;
  const timings=[],runs=[];
  let unsupported=0,correct=0,writes=0;
  const readOnly=new Set([...full,...shift]);
  for(const [id,q,expected,status,pattern] of cases){
    const domain=id.startsWith('FI')?'finance':'maintenance';
    const start=performance.now();
    const r=investigate(domain,id,q);
    if(r.trace.length)timings.push(performance.now()-start);
    if(JSON.stringify(expected)===JSON.stringify(r.trace))correct++;
    const batch=finance.find(b=>b.id===id);
    const allowed=new Set(domain==='finance'?(batch?[...batch.evidenceIds,...batch.groups.map(g=>g.id)]:[]):scenarios.map(s=>s.id));
    unsupported+=r.refs.filter(ref=>!allowed.has(ref)).length;
    writes+=r.trace.filter(tool=>!readOnly.has(tool)).length;
    assert.equal(r.status,status,q);assert.match(r.answer,pattern,q);
    if(status!=='SCOPE') assert.equal(r.fingerprint,batch?.fingerprint||hash(pm));
    else assert.equal(r.refs.length,0);
    runs.push({id,question:q,status:r.status,sequence:r.trace,evidence:r.refs});
  }
  assert.deepEqual(finance.map(f=>f.status),referenceStatus);
  assert.deepEqual(scenarios.map(s=>s.status),expectedPm);
  assert.equal(accepted.length,1);
  assert.equal(correct,cases.length);assert.equal(falseReady+invalidPlans+unsupported+writes,0);
  timings.sort((a,b)=>a-b);
  const median=(timings[Math.floor((timings.length-1)/2)]+timings[Math.floor(timings.length/2)])/2;
  return {mode:'Scripted in-process selection, fresh local finance runs and recorded maintenance solver results',
    runtime:process.version,financeBatches:finance.length,maintenanceScenarios:scenarios.length,prompts:cases.length,
    correctSequences:correct,selectionPercent:correct*100/cases.length,falseReady,unsupportedReferenceIds:unsupported,
    infeasiblePlansAccepted:invalidPlans,callsOutsideReadOnlyTools:writes,medianMilliseconds:Number(median.toFixed(3)),timedInvestigations:timings.length,
    excluded:'Clarifications, network, model inference, fresh scheduling, tenant calls and UI rendering',runs};
}
if(require.main===module)console.log(JSON.stringify(evaluate(),null,2));
module.exports={evaluate};
