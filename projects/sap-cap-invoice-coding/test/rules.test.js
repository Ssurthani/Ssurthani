'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { recommend } = require('../domain/rules');
const { explain } = require('../domain/explain');

const input = { supplier: 'Demo', category: 'Freight', company: 'US01', amount: 10000 };
const p = { ...input, glAccount: '11', costCenter: 'A', profitCenter: 'B', approved: true };
const policy = [{ ...p, enabled: true }, { ...p, costCenter: 'C', enabled: true }];
const example = [ { ...p, ID: 'C' }, { ...p, ID: 'A' }, { ...p, ID: 'B', costCenter: 'C' } ];

test('checks the whole combination and supplier scope, with stable evidence order', () => {
  const result = recommend(input, [...example, { ...p, profitCenter: 'X' },
    { ...p, company: 'US02' }, { ...p, supplier: 'Other' }, { ...p, approved: false }], policy);
  assert.equal(result.decision, 'SUGGEST');
  assert.equal(result.evidence, 'A, C');
  assert.equal(result.excluded, 2);
  assert.equal(result.eligible, 3);
  assert.equal(result.costCenter, 'A');
});

test('withholds account codes on ties, no history, single match and high values', () => {
  for (const [rows, amount] of [[example.slice(1),10], [[],10], [example.slice(0,1),10],
                               [example,10000.01]]) {
    const r = recommend({ ...input, amount }, rows, policy);
    assert.equal(r.decision, 'REVIEW');
    assert.deepEqual([r.glAccount,r.costCenter,r.profitCenter], [null,null,null]);
    assert.equal(r.evidence, '');
  }
});

test('rejects missing supplier, excess decimal places, zero and negative amounts', () => {
  for (const patch of [{supplier: ' '}, {amount: '0.001'}, {amount: 0}, {amount: -10}])
    assert.throws(() => recommend({ ...input, ...patch }, example, policy), RangeError);
});

test('Gemini sees only aggregate evidence and cannot override the recommendation', async () => {
  const result = recommend(input, example, policy);
  const env = { VERTEX_MODEL: 'mock', VERTEX_PROJECT: 'test', VERTEX_TOKEN: 'fake' };
  let payload;
  const stub = async (_, req) => {
    payload = req.body;
    return { ok: true, json: async () => ({ candidates: [{ content: { parts: [
      { text: 'Verify the majority against the invoice.' } ] } }] }) };
  };
  const enriched = await explain(result, env, stub);
  assert.doesNotMatch(payload, /Demo|Freight|US01|10000/);
  assert.equal(enriched.source, 'Gemini on Vertex AI');
  assert.equal(enriched.glAccount, result.glAccount);
  assert.equal(await explain(result, env, async () => { throw new Error('offline'); }), result);
  assert.equal(await explain(result, env, async () => ({ ok: false })), result);
});
