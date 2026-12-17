'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createSession:finance}=require('../cutover-agent/core.cjs');
const {createSession:maintenance,loadPlan,assessment}=require('../maintenance.cjs');
const {investigate}=require('../agent.cjs');
const {evaluate}=require('../evaluate.cjs');
test('All scripted routes, evidence references and curated verdicts',()=>assert.equal(evaluate().selectionPercent,100));
test('Snapshots expire, re-inspection revokes and case scope is rechecked',()=>{
  let tick=1000;
  const allowed=['FI-401','FI-402'];
  const a=finance({allowed,clock:()=>tick,ttl:50});
  const inspect=batchId=>a.call('inspect_batch',{batchId}).snapshotId;
  const read=snapshotId=>a.call('assess_cutover',{snapshotId});
  assert.throws(()=>inspect('FI-403'));
  const first=inspect('FI-401');assert.equal(read(first).status,'HOLD');
  const second=inspect('FI-402');assert.throws(()=>read(first));
  assert.equal(read(second).status,'READY');
  assert.throws(()=>a.call('trace_exceptions',{snapshotId:second,issueId:'FI-401-G1'}));
  allowed.pop();assert.throws(()=>read(second));
  const third=inspect('FI-401');tick=1050;assert.throws(()=>read(third));
});
test('Snapshots cannot cross processes, profiles, mappings or scopes',()=>{
  const a=finance(),b=finance(),p=maintenance();
  const {snapshotId}=a.call('inspect_batch',{batchId:'FI-401'});
  assert.throws(()=>b.call('assess_cutover',{snapshotId}));
  assert.throws(()=>a.call('replay_mapping',{snapshotId,priorVersion:'v9'}));
  assert.throws(()=>p.call('plan_maintenance',{snapshotId}));
  assert.throws(()=>p.call('inspect_backlog',{plant:'B',shiftId:'AM-01'}));
  assert.equal(investigate('finance','','Trace F2').status,'SCOPE');
  assert.equal(investigate('finance','FI-401','Compare FI 402 with the new batch').trace.length,0);
});
test('Only checked options meeting the donor floor at every event are ranked',()=>{
  const p=loadPlan(),s=p.alternatives.find(s=>s.status==='PLAN');
  assert.equal(assessment(p).options.length,1);
  s.checked=false;assert.equal(assessment(p).options.length,0);
  s.checked=true;s.donor.minimum=1;assert.equal(assessment(p).options.length,0);
  p.baseline.solverStatus='UNKNOWN';assert.equal(assessment(p).status,'REVIEW');
});
test('Named records and checks return scoped evidence',()=>{
  const ask=q=>investigate('finance','FI-401',q);
  assert.match(ask('Trace F1').answer,/001.*12,250/);
  assert.match(ask('Trace F3').answer,/62001000/);
  assert.match(ask('Trace F9').answer,/unavailable/);
  assert.match(ask('Which checks ran?').answer,/C7.*BLOCK/);
  assert.doesNotMatch(ask('Why is this on hold?').answer,/ran v6|\$2,500/);
});
test('Scripted recordings remain reproducible',()=>{
  for(const series of require('../demo/walkthroughs.json')) for(const turn of series.turns) {
    const {question,...expected}=turn;
    assert.deepEqual(investigate(series.domain,series.id,question),expected);
  }
});
