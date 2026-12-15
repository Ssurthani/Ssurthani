'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const cds = require('@sap/cds');
let server, url;

before(async () => {
  delete process.env.VERTEX_TOKEN;
  server = await cds.server({port: 0, in_memory: true});
  url = 'http://localhost:' + server.address().port + '/odata/v4/coding';
});

after(async () => {
  server?.close();
  if (cds.db) await cds.db.disconnect();
});

const call = overrides => fetch(url + '/recommend', {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ company:'US01', supplier:'Northline Cargo', category:'Freight',
    amount:1480, ...overrides })
});

test('CAP returns the majority from SQLite and excludes retired and unapproved codes', async () => {
  const response = await call({});
  const r = await response.json();
  assert.equal(response.status, 200);
  assert.equal(r.decision, 'SUGGEST');
  assert.equal(r.glAccount, '610100');
  assert.deepEqual([r.matching, r.eligible, r.excluded], [3,4,2]);
  assert.equal(r.evidence, 'AP-001, AP-002, AP-003');
  assert.equal((await (await call({company: 'US02'})).json()).glAccount, '610300');
});

test('CAP enforces review and rejects malformed input', async () => {
  for (const patch of [{supplier:'Fairway Transport'}, {amount:10001}, {supplier:'Unknown'}]) {
    const r = await (await call(patch)).json();
    assert.equal(r.decision,'REVIEW');
    assert.equal(r.glAccount,null);
  }
  assert.equal((await call({amount: -1})).status, 400);
});

test('CAP blocks writes to the approved posting history', async () => {
  const response = await fetch(url + '/Postings', { method:'POST',
    headers: { 'content-type':'application/json' }, body: JSON.stringify({ ID: 'NEW' }) });
  assert.ok([403,405].includes(response.status), 'unexpected status ' + response.status);
});
