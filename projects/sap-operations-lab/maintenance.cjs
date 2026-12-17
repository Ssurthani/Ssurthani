'use strict';
const {hash,registry,checkArgs}=require('./snapshot.cjs');
const {clone}=require('./cutover-agent/fixtures.cjs');
function loadPlan(){
  if(typeof window==='undefined' && process.env.PM_PYTHON) {
    const {execFileSync}=require('node:child_process');
    const script=require('node:path').join(__dirname,'maintenance','solver.py');
    const data=JSON.parse(execFileSync(process.env.PM_PYTHON,['-B',script,'--json'],{encoding:'utf8',timeout:30000,windowsHide:true,stdio:['ignore','pipe','pipe']}));
    return {...data,mode:'Local solver'};
  }
  const saved=require('./demo/maintenance.json');
  if(hash(saved.plan)!==saved.fingerprint) throw Error('Replay integrity check failed.');
  return {...clone(saved.plan),mode:'Solver replay'};
}
function assessment(p) {
  const baseline=p.baseline;
  const candidates=p.alternatives.filter(s=>s.status==='PLAN'&&s.checked===true&&s.solverStatus==='OPTIMAL'&&s.schedule.length===p.orders.length&&s.conditional&&
    (!s.donor||s.donor.after>=s.donor.reserve&&s.donor.minimum>=s.donor.reserve)).sort((a,b)=>a.objective.deferrals-b.objective.deferrals||
      a.objective.tardiness-b.objective.tardiness||a.objective.costCents-b.objective.costCents||a.id.localeCompare(b.id));
  const status=baseline.solverStatus==='INFEASIBLE'&&baseline.status==='HOLD'?'HOLD':
    baseline.solverStatus==='OPTIMAL'&&baseline.status==='PLAN'?'PLAN':'REVIEW';
  return {status,summary:baseline.explanation,owner:p.owner,nextAction:p.nextAction,options:candidates,
    evidenceIds:p.evidenceIds,baseline:baseline.id,reserved:false,dispatched:false};
}
function createSession(options={}) {
  const snapshots=registry(options);
  const allowed=options.allowed||['A/AM-01'];
  return {call(name,args) {
    if(name==='inspect_backlog'){
      checkArgs(args,['plant','shiftId']);
      if(args.plant!=='A'||args.shiftId!=='AM-01'||!allowed.includes('A/AM-01')) throw Error('Shift unavailable in this scope.');
      const p=loadPlan();
      const {plant,shiftId,date,timezone,orders,engine,mode}=p;
      return {...snapshots.issue(p),plant,shiftId,date,timezone,orders,engine,mode,availability:p.availability,available:p.conflict?.available,
        coverageGaps:p.baseline.status==='REVIEW'?[p.baseline.explanation]:[]};
    }
    checkArgs(args,name==='compare_scenarios'?['snapshotId','scenarioIds']:['snapshotId']);
    const p=snapshots.read(args.snapshotId);
    if(!allowed.includes(p.plant+'/'+p.shiftId)) throw Error('Shift unavailable in this scope.');
    const ref={shiftId:p.shiftId,fingerprint:hash(p),engine:p.engine,mode:p.mode};
    if(name==='optimize_schedule') return {...ref,...p.baseline};
    if(name==='explain_conflict') return {...ref,conflict:p.conflict};
    if(name==='compare_scenarios'){
      const scenarios=args.scenarioIds.map(id=>p.alternatives.find(s=>s.id===id));
      if(scenarios.some(s=>!s)) throw Error('Scenario unavailable.');
      return {...ref,scenarios,baselineStatus:p.baseline.status};
    }
    if(name==='plan_maintenance'){
      const verified=loadPlan();
      if(hash(verified)!==ref.fingerprint) throw Error('Shift changed. Inspect the backlog again.');
      return {...ref,...assessment(verified)};
    }
    throw Error('Tool unavailable.');
  }};
}
module.exports={loadPlan,assessment,createSession};
