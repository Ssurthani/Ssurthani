'use strict';
const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const cds = require('@sap/cds');
const { start } = require('../serve');
const { listCases } = require('../../cases.cjs');

let server, base;
const profiles = [
  { domain: 'finance', auth: 'controller:demo-fi', id: 'FI-401' },
  { domain: 'maintenance', auth: 'planner:demo-pm', id: 'AM-01' }
];

before(async () => {
  cds.log('odata', 'silent');
  server = await start(0);
  assert.equal(server.address().address, '127.0.0.1');
  base = 'http://127.0.0.1:' + server.address().port;
});

after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
  if (cds.db) await cds.db.disconnect();
});

function request(path, auth, init = {}) {
  const headers = new Headers(init.headers);
  if (auth) headers.set('Authorization', 'Basic ' + Buffer.from(auth).toString('base64'));
  return fetch(base + path, { ...init, headers });
}

async function read(path, auth) {
  const result = await request(path, auth);
  const body = await result.text();
  assert.equal(result.status, 200, path + ' ' + body.slice(0, 300));
  return body;
}

test('Local home page and cross-origin denial', async () => {
  const page = await read('/');
  for (const { domain, auth } of profiles) {
    assert.ok(page.includes('href="/' + domain + '/"'));
    const foreign = await request('/odata/v4/' + domain + '/Cases', auth, {headers: {Origin: 'https://example.org'}});
    assert.equal(foreign.status, 403);
    assert.ok(!foreign.headers.get('access-control-allow-origin'));
  }
});

for (const { domain, auth, id } of profiles) {
  const other = profiles.find(p => p.domain !== domain);
  const prefix = '/odata/v4/' + domain + '/';
  const single = prefix + "Cases('" + id + "')";

  test(domain + ' · service and evidence match engine output', async () => {
    const expected = listCases(domain);
    const data = JSON.parse(await read(prefix + 'Cases?$count=true&$expand=evidence', auth));
    assert.equal(Number(data['@odata.count']), expected.length);
    for (const row of expected) {
      const got = data.value.find(entry => entry.id === row.id);
      assert.ok(got, row.id);
      for (const field of ['title', 'status', 'owner', 'summary', 'nextAction', 'fingerprint']) {
        assert.equal(got[field], row[field], field);
      }
      assert.ok(got.evidence.length > 0, row.id + ' needs evidence');
      assert.equal(got.evidence.length, row.evidence.length);
      for (const { id, label, detail } of row.evidence) {
        const returned = got.evidence.find(entry => entry.id === id);
        assert.deepEqual(returned, { id, label, detail, caseId: row.id });
      }
    }
    const related = JSON.parse(await read(single + '/evidence', auth));
    assert.ok(related.value.length > 0);
    assert.ok(related.value.every(e => e.caseId === id));
    const filtered = JSON.parse(await read(prefix + "Cases?$select=id,status&$filter=status%20eq%20'HOLD'", auth));
    assert.ok(filtered.value.some(row => row.id === id));
    assert.ok(filtered.value.every(row => row.status === 'HOLD'));
    const missing = await request(prefix + "Cases('" + other.id + "')", auth);
    assert.equal(missing.status, 404);
  });

  test(domain + ' · reject anonymous, wrong roles and bad passwords', async () => {
    for (const route of [prefix + 'Cases', single + '/evidence', prefix + 'Evidence', '/' + domain + '/']) {
      for (const [user, code] of [[null,401], [other.auth,403], ['unknown:demo',401], [auth + 'x',401]]) {
        const result = await request(route, user);
        assert.equal(result.status, code, route + ' must reject invalid access');
        assert.equal((await result.text()).includes('"evidence":'), false);
      }
    }
  });

  test(domain + ' · reject creates, updates, deletes and direct evidence writes', async () => {
    for (const [method, path, payload] of [
      ['POST', prefix + 'Cases', { id: 'X', status: 'READY' }],
      ['PATCH', single, { status: 'READY' }],
      ['DELETE', single],
      ['POST', prefix + 'Evidence', { id: 'X', caseId: id, label: 'X', detail: 'X' }]
    ]) {
      const response = await request(path, auth, {method, headers: {'Content-Type':'application/json'}, body:JSON.stringify(payload)});
      assert.ok([403,405].includes(response.status), method + ' returned ' + response.status);
      await response.text();
    }
    assert.equal(JSON.parse(await read(single, auth)).status, 'HOLD');
  });

  test(domain + ' · serve Fiori component, routing and annotated metadata', async () => {
    const app = '/' + domain + '/';
    const html = await read(app, auth);
    const manifest = JSON.parse(await read(app + 'manifest.json', auth));
    const component = await read(app + 'Component.js', auth);
    const appId = manifest['sap.app'].id;
    assert.ok(html.includes('data-name="' + appId + '"'));
    assert.ok(html.includes('id="reviewRoot"') && html.includes('#reviewRoot,'), 'Component host needs an explicit height');
    assert.ok(component.includes(appId + '.Component'));
    assert.equal(manifest['sap.app'].dataSources.mainService.uri, prefix);
    const { targets } = manifest['sap.ui5'].routing;
    assert.equal(targets.CasesList.name, 'sap.fe.templates.ListReport');
    assert.equal(targets.CaseObjectPage.name, 'sap.fe.templates.ObjectPage');
    const metadata = await read(prefix + '$metadata', auth);
    for (const fragment of ['Version="4.0"', 'Term="UI.LineItem"', 'Term="UI.Facets"',
      'AnnotationPath="evidence/@UI.LineItem"', 'Property="Updatable" Bool="false"',
      'Property="Deletable" Bool="false"', 'Property="Insertable" Bool="false"']) {
      assert.ok(metadata.includes(fragment), fragment);
    }
  });

  test(domain + ' · OData multipart read used by the UI5 model', async () => {
    const body = ['--batch_demo', 'Content-Type: application/http', 'Content-Transfer-Encoding: binary',
      '', 'GET Cases?$select=id,status&$top=20 HTTP/1.1', 'Accept: application/json', '', '', '--batch_demo--', ''].join('\r\n');
    const response = await request(prefix + '$batch', auth, {method: 'POST', headers: {
      'Content-Type':'multipart/mixed; boundary=batch_demo', 'OData-Version':'4.0'
    }, body});
    const result = await response.text();
    assert.ok([200,202].includes(response.status), result);
    assert.ok(result.includes('200 OK'), result);
    assert.ok(result.includes(id) && !result.includes(other.id), result);
  });
}
