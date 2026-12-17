'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { analyze, allocate } = require('../engine.cjs');
const { base, clone, makeFixtures, refreshControls } = require('../fixtures.cjs');

const corrected = () => makeFixtures()[1];
const check = (result, id) => result.checks.find(c => c.id === id).state;
const gross = (result, side) => result.controls[side].totals;
const travel = '61001000', services = '62001000';

test('FI-401 has equal gross totals, opposite residuals and one $1,250 exposure', () => {
  const batch = base(), before = clone(batch);
  const result = analyze(batch);
  assert.deepEqual(batch, before);
  assert.deepEqual(analyze(batch), result);
  assert.equal(result.status, 'HOLD');
  assert.deepEqual(gross(result, 'source'), gross(result, 'target'));
  assert.deepEqual(Object.values(gross(result, 'target')), [2000000, 2000000]);
  assert.equal(check(result, 'C5'), 'PASS');
  assert.equal(check(result, 'C6'), 'BLOCK');
  assert.equal(check(result, 'C7'), 'BLOCK');
  assert.deepEqual(result.groups.map(g => [g.gl, g.prior, g.current, g.observed, g.effect, g.residual]), [
    [travel,     1225000, 1350000, 1225000,  125000, -125000],
    [services,    775000,  650000,  775000, -125000,  125000],
    ['21100000', 2000000, 2000000, 2000000,       0,       0]
  ]);
  assert.deepEqual(result.transfers, [{
    sourceId: 'F2', ruleId: 'MAP-17', from: services, to: travel, amount: 125000, currency: 'USD'
  }]);
  assert.equal(result.priorMatch, true);
  assert.equal(result.loadLog, null);
  assert.match(result.summary, /\$1,250\b/);
  assert.doesNotMatch(result.summary, /\$2,500\b|confirmed|ran v6|loaded using v6/i);
  assert.match(result.nextAction, /verify.*log/i);
  assert.equal(result.owner, 'FI reconciliation lead');
});

test('both FI-401 issue IDs resolve to MAP-17 and the original source and target records', () => {
  const { issues, lineage, evidenceIds } = analyze(base());
  assert.equal(issues.length, 2);
  assert.equal(new Set(issues.map(issue => issue.id)).size, 2);
  for (const issue of issues) {
    assert.ok(evidenceIds.includes(issue.id));
    assert.deepEqual(issue.sourceIds, ['F2']);
    assert.deepEqual(issue.ruleIds, ['MAP-17']);
  }
  const changed = lineage.filter(t => t.different);
  assert.equal(changed.length, 1);
  const [row] = changed;
  assert.equal(row.source.id, 'F2');
  assert.equal(row.source.document, '1900000123');
  assert.equal(row.source.line, '002');
  assert.equal(row.observed[0].targetId, 'T2');
  assert.equal(row.observed[0].gl, services);
  assert.equal(row.current[0].gl, travel);
  assert.equal(row.matchesPrior, true);
});

test('FI-404 keeps the $20 million demo distinct from FI-401', () => {
  const result = analyze(makeFixtures()[3]);
  assert.equal(result.status, 'HOLD');
  assert.deepEqual(gross(result, 'source'), gross(result, 'target'));
  assert.deepEqual(Object.values(gross(result, 'source')), [2000000000, 2000000000]);
  assert.deepEqual(result.transfers.map(t => t.amount), [12500000]);
  assert.match(result.summary, /\$125,000\b/);
});

test('corrected v7 allocation is READY for controller review with the mapping effect intact', () => {
  const result = analyze(corrected());
  assert.equal(result.status, 'READY');
  assert.equal(result.priorMatch, false);
  assert.equal(result.issues.length, 0);
  assert.ok(result.groups.every(g => g.residual === 0));
  assert.equal(result.groups.find(g => g.gl === travel).effect, 125000);
  assert.ok(result.checks.every(c => c.state === 'PASS'));
  assert.match(result.nextAction, /controller.*review/i);
});

test('FI-405 accepts split and merged postings with different row counts and complete lineage', () => {
  const result = analyze(makeFixtures()[4]);
  assert.equal(result.status, 'READY');
  assert.equal(result.controls.source.count, 4);
  assert.equal(result.controls.target.count, 3);
  const tr = result.lineage.find(t => t.source.id === 'F2');
  assert.deepEqual(tr.current.map(r => [r.gl, r.bps, r.amount]), [[travel, 6000, 75000], [services, 4000, 50000]]);
  assert.deepEqual(tr.observed.map(r => [r.targetId, r.amount]), [['T1', 75000], ['T3', 50000]]);
  assert.ok(result.lineage.every(t => !t.different));
});

test('an equal-value transaction swap fails lineage even when every mapped group matches', () => {
  const b = base('SWAP', 'Equal amounts', [1500, 2500, 2500]);
  b.target[1].gl = services;
  b.target[2].gl = travel;
  const result = analyze(b);
  assert.equal(result.status, 'HOLD');
  assert.equal(check(result, 'C5'), 'PASS');
  assert.equal(check(result, 'C6'), 'PASS');
  assert.equal(check(result, 'C7'), 'BLOCK');
  assert.ok(result.groups.every(g => g.residual === 0));
  assert.deepEqual(result.lineage.filter(t => t.different).map(t => t.source.id), ['F2', 'F3']);
  assert.equal(result.priorMatch, false);
});

test('the key union includes observed-only and expected-only accounts', () => {
  const b = corrected();
  b.target[2].gl = '69999999';
  const result = analyze(b);
  assert.equal(result.status, 'HOLD');
  const expected = result.groups.find(g => g.gl === services);
  const observed = result.groups.find(g => g.gl === '69999999');
  assert.deepEqual([expected.observed, expected.residual], [0, -650000]);
  assert.deepEqual([observed.current, observed.residual], [0, 650000]);
  assert.deepEqual(observed.targetIds, ['T3']);
  assert.equal(result.priorMatch, false);
  assert.equal(result.transfers.length, 0);
});

test('opposite EUR and USD residuals on the same accounts cannot cancel', () => {
  const b = base('FX', 'Currency isolation', [1500, 2500, 2500]);
  b.scope.currencies.push('EUR');
  b.precision.EUR = 2;
  for (const side of ['source', 'target']) {
    const euro = clone(b[side]);
    for (const row of euro) {
      row.id += '-E';
      row.currency = 'EUR';
      for (const contributor of row.contributors || []) contributor.sourceId += '-E';
    }
    b[side].push(...euro);
  }
  // The USD target understates travel. In EUR the same amount overstates it.
  b.target[5].gl = travel;
  b.target[6].gl = travel;
  const result = analyze(refreshControls(b));
  assert.equal(result.status, 'HOLD');
  assert.equal(check(result, 'C5'), 'PASS');
  assert.equal(result.issues.length, 4);
  for (const account of [travel, services]) {
    const residuals = result.issues.filter(i => i.gl === account);
    assert.deepEqual(residuals.map(i => i.currency).sort(), ['EUR', 'USD']);
    assert.equal(residuals[0].residual + residuals[1].residual, 0);
  }
});

test('posting side, reversal and profit center are independent grouping dimensions', () => {
  for (const mutate of [
    row => { row.side = row.side === 'D' ? 'C' : 'D'; },
    row => { row.reversal = true; },
    row => { row.profitCenter = 'S20'; }
  ]) {
    const b = corrected();
    b.target.forEach(mutate);
    const result = analyze(refreshControls(b));
    assert.equal(result.status, 'HOLD');
    assert.equal(result.issues.length, 6);
  }
  const reversed = corrected();
  [...reversed.source, ...reversed.target].forEach(row => { row.reversal = true; });
  assert.equal(analyze(refreshControls(reversed)).status, 'READY');
});

test('reused line numbers from distinct systems or clients remain unique', () => {
  for (const field of ['system', 'client']) {
    const b = corrected();
    b.source[1].line = b.source[0].line;
    b.source[1][field] = field === 'system' ? 'ECC2' : '200';
    assert.equal(analyze(b).status, 'READY');
  }
});

test('known duplicate identities stay visible when another check lacks evidence', () => {
  const b = makeFixtures()[5];
  b.controls.source.complete = false;
  const result = analyze(b);
  assert.equal(result.status, 'HOLD');
  assert.equal(check(result, 'C1'), 'REVIEW');
  assert.equal(check(result, 'C2'), 'BLOCK');
  assert.match(result.blockers.join(' '), /duplicate.*T1.*T2/i);
  const c = corrected();
  c.source[1].id = c.source[0].id;
  assert.equal(analyze(c).status, 'HOLD');
});

test('FI-403 names the incomplete target and avoids a speculative allocation', () => {
  const result = analyze(makeFixtures()[2]);
  assert.equal(result.status, 'REVIEW');
  assert.match(result.gaps.join(' '), /target extract/i);
  assert.equal(result.groups.length, 0);
  assert.equal(result.transfers.length, 0);
  assert.equal(result.priorMatch, false);
});

test('missing and ambiguous mappings identify the source line and version', () => {
  for (const index of [0, 1]) {
    for (const ambiguous of [true, false]) {
      const b = corrected();
      const { rules, id } = b.versions[index];
      if (ambiguous) rules.push({ ...rules[1], id: 'MAP-99' });
      else rules.splice(1, 1);
      const result = analyze(b);
      assert.equal(result.status, 'REVIEW');
      assert.equal(check(result, 'C4'), 'REVIEW');
      assert.match(result.gaps.join(' '), new RegExp((ambiguous ? 'Ambiguous' : 'Missing') + '.*F2.*' + id, 'i'));
      assert.equal(result.transfers.length, 0);
    }
  }
});

test('missing contributor evidence yields REVIEW and a proven amount mismatch yields HOLD', () => {
  for (const references of [undefined, [], [{ sourceId: 'UNKNOWN', amount: 125000 }]]) {
    const b = corrected();
    b.target[1].contributors = references;
    const result = analyze(b);
    assert.equal(result.status, 'REVIEW');
    assert.equal(check(result, 'C7'), 'REVIEW');
    assert.match(result.gaps.join(' '), /T2/);
  }
  const b = corrected();
  b.target[1].contributors[0].amount--;
  assert.equal(analyze(b).status, 'HOLD');
});

test('matching totals across systems still fail when debits and credits differ', () => {
  const b = corrected();
  b.source[3].amount--;
  b.target[3].amount--;
  b.target[3].contributors[0].amount--;
  const result = analyze(refreshControls(b));
  assert.deepEqual(gross(result, 'source'), gross(result, 'target'));
  assert.equal(result.status, 'HOLD');
  assert.equal(check(result, 'C5'), 'BLOCK');
});

test('unsupported scope, metadata and integrity gaps require review', () => {
  for (const [label, mutate] of Object.entries({
    openingBalance: b => { b.mode = 'balance'; },
    undated: b => { b.cutoff = '2026-12-17T07:00:00'; },
    wrongLedger: b => { b.target[2].ledger = '2L'; },
    wrongPeriod: b => { b.target[0].period = '011/2026'; },
    missingPrecision: b => { delete b.precision.USD; },
    absentPrecisionTable: b => { delete b.precision; },
    missingControls: b => { delete b.controls; },
    falseComplete: b => { b.controls.source.complete = 'false'; },
    mismatchedHash: b => { b.controls.target.hash = '0'.repeat(64); },
    mismatchedCount: b => { b.controls.target.count++; },
    wrongTotals: b => { b.controls.source.totals = {}; },
    missingPostingSide: b => { delete b.target[0].side; }
  })) {
    const b = corrected();
    mutate(b);
    assert.equal(analyze(b).status, 'REVIEW', label);
  }
});

test('malformed approvals, versions or allocation rules cannot produce READY', () => {
  for (const [label, mutate] of Object.entries({
    unapproved: v => { v[0].approved = false; },
    falseString: v => { v[1].approved = 'false'; },
    absentApproval: v => { v[1].approval = ' '; },
    malformedApproval: v => { v[1].approval = 123; },
    identicalVersions: v => { v[0].id = v[1].id; },
    missingVersion: v => { v[0] = null; },
    extraVersion: v => { v.push({ id: 'v8', approved: false }); },
    ruleId: v => { v[1].rules[0].id = ' '; },
    malformedRule: v => { v[1].rules[0] = null; },
    duplicateRuleId: v => { v[1].rules[0].id = v[1].rules[1].id; },
    unsupportedRounding: v => { v[1].rounding = 'arbitrary'; },
    invalidSplit: v => { v[1].rules[1].allocations[0].bps--; }
  })) {
    const b = corrected();
    mutate(b.versions);
    assert.equal(analyze(b).status, 'REVIEW', label);
  }
});

test('largest-remainder splits conserve minor units, break ties by rule order and avoid floating-point products', () => {
  const legs = (...weights) => weights.map(bps => ({ bps }));
  assert.deepEqual(allocate(1, legs(5000, 5000)), [1, 0]);
  assert.deepEqual(allocate(7, legs(3333, 3333, 3334)), [2, 2, 3]);
  assert.deepEqual(allocate(Number.MAX_SAFE_INTEGER, legs(5000, 5000)), [4503599627370496, 4503599627370495]);
  for (const n of [0, 1, 3, 101, 9999, 10000, 10001, Number.MAX_SAFE_INTEGER]) {
    for (const weights of [[1, 9999], [1234, 4321, 4445], [3333, 3333, 3334]]) {
      const parts = allocate(n, legs(...weights));
      assert.equal(parts.reduce((x, y) => x + y, 0), n);
      parts.forEach((part, i) => {
        const floor = Number(BigInt(n) * BigInt(weights[i]) / 10000n);
        assert.ok(part === floor || part === floor + 1);
      });
    }
  }
});

test('invalid weights, fractional inputs and unsafe aggregates fail closed', () => {
  for (const weights of [[], [0, 10000], [-1, 10001], [5000.5, 4999.5], [9999], [10001]]) {
    assert.throws(() => allocate(200, weights.map(bps => ({ bps }))));
  }
  for (const n of [-1, 0.1, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => allocate(n, [{ bps: 10000 }]));
    const b = corrected();
    b.source[0].amount = n;
    assert.equal(analyze(b).status, 'REVIEW');
  }
  const b = base('UNSAFE', 'Overflow', [2 ** 52, 1, 1]);
  assert.ok(b.source.every(r => Number.isSafeInteger(r.amount)));
  const result = analyze(b);
  assert.equal(result.status, 'REVIEW');
  assert.equal(check(result, 'C3'), 'REVIEW');
});
