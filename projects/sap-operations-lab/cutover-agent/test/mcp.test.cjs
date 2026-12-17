'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const { createInterface } = require('node:readline');
const { once } = require('node:events');
const { randomBytes } = require('node:crypto');
const { request } = require('node:http');
const script = require.resolve('../mcp.cjs');
const protocolVersion = '2025-11-25';
const initialize = {
  jsonrpc: '2.0', id: 0, method: 'initialize',
  params: { protocolVersion, capabilities: {}, clientInfo: { name: 'test', version: '1' } }
};
const ready = { jsonrpc: '2.0', method: 'notifications/initialized' };
let id = 0;
const rpc = (method, params = {}) => ({ jsonrpc: '2.0', id: ++id, method, params });
const call = (name, args) => rpc('tools/call', { name, arguments: args });
function unpack(response) {
  assert.equal(response.error, undefined, response.error?.message);
  assert.equal(response.result.isError, false, response.result.content[0].text);
  assert.equal(response.result.content[0].type, 'text');
  return JSON.parse(response.result.content[0].text);
}
function launch(t, flags, env = {}) {
  const proc = spawn(process.execPath, [script, ...flags], {
    windowsHide: true, env: { ...process.env, ...env }, stdio: 'pipe'
  });
  t.after(() => { if (proc.exitCode === null) proc.kill(); });
  return proc;
}

async function stdio(t, flags) {
  const proc = launch(t, flags);
  const lines = createInterface({ input: proc.stdout })[Symbol.asyncIterator]();
  const send = data => proc.stdin.write((typeof data === 'string' ? data : JSON.stringify(data)) + '\n');
  const read = async data => {
    send(data);
    const { value, done } = await lines.next();
    assert.equal(done, false, 'MCP server stopped before replying.');
    const response = JSON.parse(value);
    assert.equal(response.id, data.id ?? null);
    assert.equal(response.jsonrpc, '2.0');
    return response;
  };
  assert.equal((await read('{')).error.code, -32700);
  assert.equal((await read(' '.repeat(65537))).error.code, -32600);
  assert.equal((await read(rpc('tools/list'))).error.code, -32002);
  assert.equal((await read(initialize)).result.protocolVersion, protocolVersion);
  assert.equal((await read(rpc('tools/list'))).error.code, -32002);
  send(ready);
  assert.deepEqual((await read(rpc('ping'))).result, {});
  const { tools } = (await read(rpc('tools/list'))).result;
  assert.equal(tools.length, 5);
  for (const tool of tools) {
    assert.equal(tool.annotations.readOnlyHint, true);
    assert.equal(tool.inputSchema.additionalProperties, false);
    assert.deepEqual(tool.inputSchema.required, Object.keys(tool.inputSchema.properties));
  }
  const close = async () => {
    const exited = once(proc, 'exit');
    proc.stdin.end();
    assert.deepEqual(await exited, [0, null]);
  };
  return { read, close, names: tools.map(tool => tool.name) };
}

test('stdio finance traces FI-401 and rejects writes, extra parameters and foreign tools', { timeout: 20000 }, async t => {
  const { read, close, names } = await stdio(t, []);
  assert.deepEqual(names, ['inspect_batch', 'reconcile_balances', 'replay_mapping', 'trace_exceptions', 'assess_cutover']);
  const { snapshotId } = unpack(await read(call('inspect_batch', { batchId: 'FI-401' })));
  assert.ok(snapshotId);
  const { issues } = unpack(await read(call('reconcile_balances', { snapshotId })));
  const replay = unpack(await read(call('replay_mapping', { snapshotId, priorVersion: 'v6' })));
  const evidence = unpack(await read(call('trace_exceptions', { snapshotId, issueId: issues[0].id })));
  assert.match(JSON.stringify([replay, evidence]), /MAP-17/);
  assert.match(JSON.stringify(evidence), /\bF2\b/);
  assert.equal(evidence.logVerified, false);
  assert.equal((await read(call('replay_mapping', { snapshotId, priorVersion: 'v1' }))).result.isError, true);
  assert.equal((await read(call('trace_exceptions', { snapshotId, issueId: 'FI-404-G1' }))).result.isError, true);
  for (const args of [{}, { snapshotId: 5 }, { snapshotId, verdict: 'READY' }, { snapshotId: 'fake' }]) {
    assert.equal((await read(call('assess_cutover', args))).result.isError, true);
  }
  for (const name of ['post_journal', 'inspect_backlog', 'constructor']) {
    assert.equal((await read(call(name, {}))).error.code, -32602);
  }
  const rejected = await read(call('inspect_batch', { batchId: 'UNAUTHORIZED' }));
  assert.equal(rejected.result.isError, true);
  assert.doesNotMatch(JSON.stringify(rejected), /UNAUTHORIZED|FI-401|F2|MAP-17/);
  const verdict = unpack(await read(call('assess_cutover', { snapshotId })));
  assert.equal(verdict.status, 'HOLD');
  assert.equal(verdict.authorizesCutover, false);
  const corrected = unpack(await read(call('inspect_batch', { batchId: 'FI-402' })));
  assert.equal((await read(call('assess_cutover', { snapshotId }))).result.isError, true);
  const cleared = unpack(await read(call('assess_cutover', { snapshotId: corrected.snapshotId })));
  assert.equal(cleared.status, 'READY');
  assert.equal(cleared.authorizesCutover, false);
  await close();
});

test('stdio maintenance enforces the scenario allowlist and preserves baseline HOLD', { timeout: 30000 }, async t => {
  const { read, close, names } = await stdio(t, ['--maintenance']);
  assert.deepEqual(names, ['inspect_backlog', 'optimize_schedule', 'explain_conflict', 'compare_scenarios', 'plan_maintenance']);
  assert.equal((await read(call('inspect_batch', { batchId: 'FI-401' }))).error.code, -32602);
  const { snapshotId } = unpack(await read(call('inspect_backlog', { plant: 'A', shiftId: 'AM-01' })));
  assert.ok(snapshotId);
  unpack(await read(call('optimize_schedule', { snapshotId })));
  assert.match(JSON.stringify(unpack(await read(call('explain_conflict', { snapshotId })))), /RING/);
  for (const scenarioIds of [[], ['override'], 'overtime', ['overtime', 'overtime'], [null]]) {
    assert.equal((await read(call('compare_scenarios', { snapshotId, scenarioIds }))).result.isError, true);
  }
  const scenarioIds = ['overtime', 'transfer-0930', 'transfer-1030', 'donor-minimum'];
  const cases = unpack(await read(call('compare_scenarios', { snapshotId, scenarioIds })));
  assert.deepEqual(cases.scenarios.map(s => s.id), scenarioIds);
  assert.equal(cases.baselineStatus, 'HOLD');
  const final = unpack(await read(call('plan_maintenance', { snapshotId })));
  assert.equal(final.status, 'HOLD');
  assert.deepEqual(final.options.map(s => s.id), ['transfer-0930']);
  assert.equal(final.reserved, false);
  assert.equal(final.dispatched, false);
  await close();
});

test('loopback adapter refuses missing credentials before listening', { timeout: 10000 }, () => {
  const proc = spawnSync(process.execPath, [script, '--http'], {
    windowsHide: true, timeout: 6000, env: { ...process.env, MCP_PORT: '0', MCP_TOKEN: '' }, encoding: 'utf8'
  });
  assert.equal(proc.status, 1);
  assert.match(proc.stderr, /MCP_TOKEN/);
});

for (const pm of [false, true]) {
  test('loopback ' + (pm ? 'maintenance' : 'finance') + ' authenticates and isolates sessions', { timeout: 30000 }, async t => {
    const secret = randomBytes(32).toString('hex');
    const proc = launch(t, pm ? ['--http', '--maintenance'] : ['--http'], { MCP_PORT: '0', MCP_TOKEN: secret });
    const startup = await createInterface({ input: proc.stderr })[Symbol.asyncIterator]().next();
    assert.doesNotMatch(startup.value, new RegExp(secret));
    const port = Number(startup.value.match(/http:\/\/127\.0\.0\.1:(\d+)\/mcp/)[1]);
    const send = (data, headers = {}, method = 'POST') => new Promise((resolve, reject) => {
      const req = request({
        host: '127.0.0.1', port, method, path: '/mcp', agent: false,
        headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream',
          Authorization: 'Bearer ' + secret, ...headers }
      }, res => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', chunk => { body += chunk; });
        res.on('end', () => resolve({ code: res.statusCode, headers: res.headers, body: body && JSON.parse(body) }));
      });
      req.on('error', reject);
      req.end(method === 'POST' ? JSON.stringify(data) : undefined);
    });
    assert.equal((await send(initialize, { Authorization: 'Bearer invalid' })).code, 401);
    assert.equal((await send(initialize, { Host: 'example.org' })).code, 403);
    assert.equal((await send(initialize, { Origin: 'https://example.org' })).code, 403);
    assert.equal((await send(initialize, { Accept: 'text/plain' })).code, 406);
    assert.equal((await send(initialize, { 'Content-Type': 'text/plain' })).code, 415);
    assert.equal((await send({ ...initialize, padding: 'a'.repeat(65537) })).code, 413);
    assert.equal((await send(initialize, {}, 'GET')).code, 405);
    assert.equal((await send(rpc('tools/list'))).code, 400);
    assert.equal((await send(rpc('tools/list'), { 'MCP-Session-Id': 'fake' })).code, 404);
    const connect = async () => {
      const res = await send(initialize, { Origin: 'http://127.0.0.1:' + port });
      assert.equal(res.code, 200);
      assert.ok(res.headers['mcp-session-id']);
      const headers = { 'MCP-Session-Id': res.headers['mcp-session-id'], 'MCP-Protocol-Version': protocolVersion };
      const notification = await send(ready, headers);
      assert.equal(notification.code, 202);
      assert.equal(notification.body, '');
      return headers;
    };
    const first = await connect(), second = await connect();
    assert.notEqual(first['MCP-Session-Id'], second['MCP-Session-Id']);
    assert.equal((await send(rpc('tools/list'), { ...first, 'MCP-Protocol-Version': 'invalid' })).code, 400);
    assert.equal((await send(rpc('tools/list'), { ...first, Authorization: '' })).code, 401);
    const inspect = pm ? call('inspect_backlog', { plant: 'A', shiftId: 'AM-01' }) : call('inspect_batch', { batchId: 'FI-401' });
    const { snapshotId } = unpack((await send(inspect, first)).body);
    const assess = pm ? 'plan_maintenance' : 'assess_cutover';
    assert.equal((await send(call(assess, { snapshotId }), second)).body.result.isError, true);
    assert.equal(unpack((await send(call(assess, { snapshotId }), first)).body).status, 'HOLD');
  });
}
