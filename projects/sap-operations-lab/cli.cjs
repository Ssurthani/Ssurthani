#!/usr/bin/env node
'use strict';

const { randomUUID } = require('node:crypto');
const { existsSync } = require('node:fs');
const { resolve } = require('node:path');
const { investigate } = require('./agent.cjs');
const { hash } = require('./snapshot.cjs');

const usage = [
  'Local investigations using synthetic data',
  '  node cli.cjs finance FI-401 "Why is this batch on hold?" [--audit audit.db]',
  '  node cli.cjs maintenance AM-01 "Can overtime help?" [--audit audit.db]',
  '  node cli.cjs review <run-id> <acknowledged|needs-evidence|escalated> --audit audit.db',
  'The optional SQLite log requires Node 24. Keep questions free of secrets. Your shell may save command history.',
  'Review entries only record local follow-up. They cannot authorize cutover or dispatch work.'
].join('\n');
const dispositions = ['acknowledged', 'needs-evidence', 'escalated'];
class InputError extends Error {}

// A dedicated file prevents accidental changes to another application's SQLite database.
const appId = 0x4c414431;
const schema = `
  PRAGMA application_id = ${appId};
  CREATE TABLE runs (
    run_id TEXT PRIMARY KEY, recorded_at TEXT NOT NULL, elapsed_ms REAL NOT NULL,
    domain TEXT NOT NULL, case_id TEXT NOT NULL, fingerprint TEXT NOT NULL,
    mode TEXT NOT NULL, engine_version TEXT NOT NULL,
    mapping_versions TEXT, policy_version TEXT, solver_status TEXT, scenario_proofs TEXT,
    outcome TEXT NOT NULL, tool_names TEXT NOT NULL, evidence_refs TEXT NOT NULL
  ) STRICT;
  CREATE TABLE reviews (
    review_id INTEGER PRIMARY KEY,
    run_id TEXT NOT NULL REFERENCES runs(run_id),
    recorded_at TEXT NOT NULL, disposition TEXT NOT NULL
      CHECK(disposition IN ('acknowledged', 'needs-evidence', 'escalated'))
  ) STRICT;`;

function withAudit(file, create, operation) {
  if (!create && !existsSync(file)) throw new InputError('Choose an existing audit database for this review.');
  let db;
  try {
    const { DatabaseSync } = require('node:sqlite');
    db = new DatabaseSync(resolve(file), { enableForeignKeyConstraints: true });
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=3000; BEGIN IMMEDIATE;');
    const marker = db.prepare('PRAGMA application_id').get().application_id;
    if (marker !== appId) {
      if (!create || marker || db.prepare('SELECT 1 FROM sqlite_schema LIMIT 1').get()) {
        throw new InputError('Choose a new file or an existing local agent audit database.');
      }
      db.exec(schema);
    }
    operation(db);
    db.exec('COMMIT');
  } catch (error) {
    if (error instanceof InputError) throw error;
    throw new InputError('Unable to save this audit entry. Check Node 24 and the database path.');
  } finally {
    db?.close(); // Closing also rolls back any uncommitted transaction.
  }
}

// The CLI deliberately whitelists metadata. Never serialize the question, answer or business rows.
function auditRun(file, run, elapsedMs) {
  const finance = run.domain === 'finance';
  const data = finance ? require('./cutover-agent/fixtures.cjs').makeFixtures().find(b => b.id === run.id)
    : require('./maintenance.cjs').loadPlan();
  if (!data || hash(data) !== run.fingerprint) {
    throw new InputError('The case changed before audit. Run the investigation again.');
  }
  const proofs = finance ? null : [data.baseline, ...data.alternatives]
    .filter(s => run.refs.includes(s.id))
    .map(({ id, status, solverStatus, checked }) => ({ id, status, solverStatus, checked }));
  const runId = randomUUID();
  withAudit(file, true, db => {
    db.prepare(`INSERT INTO runs
      (run_id, recorded_at, elapsed_ms, domain, case_id, fingerprint, mode, engine_version,
       mapping_versions, policy_version, solver_status, scenario_proofs, outcome, tool_names, evidence_refs)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      runId, new Date().toISOString(), elapsedMs, run.domain, run.id, run.fingerprint,
      run.mode || 'Local reconciliation',
      finance ? require('./cutover-agent/engine.cjs').VERSION : data.engine + ' ' + data.engineVersion,
      finance ? JSON.stringify(data.versions.map(v => v.id)) : null,
      finance ? null : data.policy, finance ? null : data.baseline.solverStatus,
      proofs && JSON.stringify(proofs), run.status, JSON.stringify(run.trace), JSON.stringify(run.refs)
    );
  });
  return runId;
}

function review(file, runId, disposition) {
  if (!file || !dispositions.includes(disposition)) throw new InputError(usage);
  withAudit(file, false, db => {
    if (!db.prepare('SELECT 1 FROM runs WHERE run_id=?').get(runId)) {
      throw new InputError('No matching run in this audit database.');
    }
    db.prepare('INSERT INTO reviews (run_id, recorded_at, disposition) VALUES (?, ?, ?)')
      .run(runId, new Date().toISOString(), disposition);
  });
  console.log('Recorded local review ' + disposition + ' for run ' + runId + '.');
  console.log('The original assessment is unchanged. No SAP action was taken.');
}

function main(args) {
  if (args.length === 1 && args[0] === '--help') return console.log(usage);
  const [domain, id, input, flag, file] = args;
  if (![3, 5].includes(args.length) || !input.trim() || input === '--audit' ||
      (args.length === 5 && (flag !== '--audit' || !file.trim() || file.startsWith('--') || file === ':memory:'))) {
    throw new InputError(usage);
  }
  if (domain === 'review') return review(file, id, input);
  if (!['finance', 'maintenance'].includes(domain)) throw new InputError(usage);
  const start = performance.now();
  const run = investigate(domain, id, input);
  const elapsedMs = performance.now() - start;
  if (run.status === 'SCOPE') throw new InputError(run.answer);
  const runId = file && auditRun(file, run, elapsedMs);
  console.log([run.id, run.status, run.mode || 'Local reconciliation', 'Synthetic data'].join('  |  '));
  console.log(run.answer);
  console.log('Evidence  ' + run.refs.join(', '));
  console.log('Tools     ' + run.trace.join(' -> '));
  if (runId) console.log('Run ID    ' + runId);
}

try {
  main(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof InputError ? error.message : 'Investigation unavailable. Check the local fixtures and solver setup.');
  process.exitCode = 1;
}
