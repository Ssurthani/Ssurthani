'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { mkdtempSync, existsSync, readFileSync, readdirSync, unlinkSync, rmdirSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const cli = require.resolve('../cli.cjs');

function sandbox(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'local-agent-audit-'));
  const file = join(cwd, 'synthetic audit.db');
  t.after(() => {
    if (existsSync(file)) unlinkSync(file);
    rmdirSync(cwd);
  });
  function execute(...args) {
    return spawnSync(process.execPath, [cli, ...args], {
      cwd, encoding: 'utf8', windowsHide: true, timeout: 12000,
      env: { ...process.env, PM_PYTHON: '', MCP_TOKEN: 'secret-env-test-only' }
    });
  }
  function run(...args) {
    const res = execute(...args);
    assert.equal(res.status, 0, res.stderr);
    return res.stdout;
  }
  function reject(...args) {
    const res = execute(...args);
    assert.equal(res.status, 1, res.stdout);
    assert.equal(res.stdout, '');
    return res.stderr;
  }
  function rows(sql) {
    const db = new DatabaseSync(file, { readOnly: true });
    try { return db.prepare(sql).all().map(r => ({ ...r })); }
    finally { db.close(); }
  }
  return { cwd, file, run, reject, rows };
}

test('CLI prints the decision, references and tools with persistence off by default', t => {
  const { cwd, run } = sandbox(t);
  assert.match(run('--help'), /needs-evidence/);
  const answer = run('finance', 'FI-401', 'Why is it on hold?');
  assert.match(answer, /FI-401.*HOLD/);
  assert.match(answer, /\$1,250/);
  assert.match(answer, /Evidence.*F2.*MAP-17/);
  assert.match(answer, /Tools.*inspect_batch.*assess_cutover/);
  assert.doesNotMatch(answer, /Run ID/);
  assert.match(run('maintenance', 'AM-01', 'What about overtime?'), /AM-01.*HOLD.*Solver replay/);
  assert.deepEqual(readdirSync(cwd), []);
});

test('CLI audit stores finance metadata without prompts, credentials or source documents', t => {
  const { file, run, rows } = sandbox(t);
  const output = run('finance', 'FI-401', 'Trace F2 to the source document. private-question-test', '--audit', file);
  const [entry] = rows('SELECT * FROM runs');
  assert.ok(output.includes(entry.run_id));
  assert.match(output, /1900000123/);
  assert.match(entry.run_id, /^[a-f0-9-]{36}$/);
  assert.equal(entry.domain, 'finance');
  assert.equal(entry.case_id, 'FI-401');
  assert.match(entry.fingerprint, /^[a-f0-9]{64}$/);
  assert.ok(Number.isFinite(Date.parse(entry.recorded_at)));
  assert.ok(entry.elapsed_ms >= 0);
  assert.equal(entry.engine_version, require('../cutover-agent/engine.cjs').VERSION);
  assert.deepEqual(JSON.parse(entry.mapping_versions), ['v6', 'v7']);
  assert.equal(entry.policy_version, null);
  assert.equal(entry.solver_status, null);
  assert.equal(entry.outcome, 'HOLD');
  assert.deepEqual(JSON.parse(entry.tool_names),
    ['inspect_batch', 'reconcile_balances', 'replay_mapping', 'trace_exceptions', 'assess_cutover']);
  assert.deepEqual(JSON.parse(entry.evidence_refs), ['F2', 'MAP-17', 'FI-401-G1']);
  assert.doesNotMatch(readFileSync(file).toString(), /private-question-test|secret-env-test-only|1900000123|Trace F2/);
});

test('maintenance logs solver evidence for the requested alternatives and retains baseline HOLD', t => {
  const { file, run, rows } = sandbox(t);
  run('maintenance', 'AM-01', 'Will overtime help?', '--audit', file);
  run('finance', 'FI-402', 'Can this batch go to review?', '--audit', file);
  const [pm, fi] = rows('SELECT * FROM runs ORDER BY rowid');
  assert.notEqual(pm.run_id, fi.run_id);
  assert.equal(fi.outcome, 'READY');
  assert.equal(pm.domain, 'maintenance');
  assert.equal(pm.case_id, 'AM-01');
  assert.equal(pm.mode, 'Solver replay');
  assert.match(pm.engine_version, /CP-SAT \d/);
  assert.equal(pm.policy_version, 'PM-RESERVE-07');
  assert.equal(pm.mapping_versions, null);
  assert.equal(pm.solver_status, 'INFEASIBLE');
  assert.equal(pm.outcome, 'HOLD');
  assert.deepEqual(JSON.parse(pm.scenario_proofs).map(p => [p.id, p.solverStatus]), [
    ['baseline', 'INFEASIBLE'], ['overtime', 'INFEASIBLE'], ['transfer-0930', 'OPTIMAL']
  ]);
  assert.doesNotMatch(readFileSync(file).toString(), /Will overtime help|410001|410003|RING/);
});

test('reviews append independently and cannot change an assessment or create a fictitious run', t => {
  const { file, run, reject, rows } = sandbox(t);
  run('finance', 'FI-403', 'Which evidence is missing?', '--audit', file);
  const before = rows('SELECT * FROM runs');
  const id = before[0].run_id;
  assert.equal(before[0].outcome, 'REVIEW');
  for (const disposition of ['needs-evidence', 'escalated', 'acknowledged']) {
    assert.match(run('review', id, disposition, '--audit', file), /unchanged/);
  }
  assert.match(reject('review', 'missing', 'escalated', '--audit', file), /No matching run/);
  reject('review', id, 'approved', '--audit', file);
  reject('review', id, 'escalated');
  const reviews = rows('SELECT * FROM reviews ORDER BY review_id');
  assert.deepEqual(reviews.map(r => r.disposition), ['needs-evidence', 'escalated', 'acknowledged']);
  assert.ok(reviews.every(r => r.run_id === id && Number.isFinite(Date.parse(r.recorded_at))));
  assert.deepEqual(rows('SELECT * FROM runs'), before);
  assert.deepEqual(rows('PRAGMA foreign_key_check'), []);
});

test('bad scope, conflicting cases and malformed arguments leave no audit database', t => {
  const { file, reject } = sandbox(t);
  reject('finance', 'FI-999', 'Why?', '--audit', file);
  reject('finance', 'FI-401', 'Can we release FI-402?', '--audit', file);
  reject('maintenance', 'AM-01', 'What is the balance in the ledger?', '--audit', file);
  reject('review', 'unknown', 'escalated', '--audit', file);
  reject('finance', 'FI-401', 'Why?', '--audit');
  reject('finance', 'FI-401', 'Why?', '--unknown', file);
  assert.equal(existsSync(file), false);
});

test('audit refuses to repurpose an unrelated SQLite database', t => {
  const { file, reject } = sandbox(t);
  const other = new DatabaseSync(file);
  other.exec('CREATE TABLE unrelated(id TEXT)');
  other.close();
  const before = readFileSync(file);
  assert.match(reject('finance', 'FI-401', 'Why?', '--audit', file), /new file/);
  assert.deepEqual(readFileSync(file), before);
});
