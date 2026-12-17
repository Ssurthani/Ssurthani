'use strict';
const {makeFixtures,clone}=require('./fixtures.cjs');
const {analyze}=require('./engine.cjs');
const {checkArgs,registry}=require('../snapshot.cjs');
function createSession(options={}) {
  const snapshots=registry(options);
  const allowed=options.allowed||makeFixtures().map(b=>b.id);
  return {call(name,args) {
    if(name==='inspect_batch'){
      checkArgs(args,['batchId']);
      const b=makeFixtures().find(x=>x.id===args.batchId&&allowed.includes(x.id));
      if(!b) throw Error('Batch unavailable in this scope.');
      const r=analyze(b);
      return {...snapshots.issue(b),batchId:r.id,mode:r.mode,cutoff:r.cutoff,scope:r.scope,controls:r.controls,
        versions:r.versions,complete:r.checks[0].state==='PASS'};
    }
    const extra=name==='replay_mapping'?['priorVersion']:name==='trace_exceptions'?['issueId']:[];
    checkArgs(args,['snapshotId',...extra]);
    const b=snapshots.read(args.snapshotId);
    if(!allowed.includes(b.id)) throw Error('Batch unavailable in this scope.');
    const r=analyze(b);
    const ref={batchId:r.id,fingerprint:r.fingerprint,engine:r.engine};
    if(name==='reconcile_balances') return {...ref,controls:r.controls,groups:r.groups,issues:r.issues,gaps:r.gaps};
    if(name==='replay_mapping') {
      if(args.priorVersion!==r.versions[0].id || !r.versions[0].approved) throw Error('Prior version unavailable.');
      return {...ref,versions:r.versions,groups:r.groups,priorMatch:r.priorMatch,changes:r.lineage.filter(t=>t.changed).map(t=>({
        sourceId:t.source.id,prior:t.prior,current:t.current
      })),transfers:r.transfers,gaps:r.gaps};
    }
    if(name==='trace_exceptions'){
      const issue=r.issues.find(i=>i.id===args.issueId);
      if(!issue) throw Error('Issue unavailable for this snapshot.');
      const group=r.groups.find(g=>g.id===issue.id);
      const lineage=r.lineage.filter(t=>group.sourceIds.includes(t.source.id));
      const targetIds=new Set([...issue.targetIds,...lineage.flatMap(t=>t.observed.map(o=>o.targetId))]);
      return {...ref,issue,group,lineage,target:b.target.filter(t=>targetIds.has(t.id)).map(({contributors,...t})=>({...t,contributors})),
        loadLog:r.loadLog,logVerified:false};
    }
    if(name==='assess_cutover') {
      const {status,summary,checks,gaps,blockers,owner,nextAction,evidenceIds}=r;
      return clone({...ref,status,summary,checks,gaps,blockers,owner,nextAction,evidenceIds,authorizesCutover:false});
    }
    throw Error('Tool unavailable.');
  }};
}
module.exports={createSession};
