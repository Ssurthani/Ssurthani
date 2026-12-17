#!/usr/bin/env node
'use strict';

// Local synthetic data only. Each process loads one domain and advertises only its tools.
const { createInterface } = require('node:readline');
const { createHash, randomUUID, timingSafeEqual } = require('node:crypto');
const http = require('node:http');
const flags = process.argv.slice(2);
if (flags.some(flag => !['--maintenance', '--http'].includes(flag))) {
  console.error('Usage: node mcp.cjs [--maintenance] [--http]');
  process.exit(1);
}
const maintenance = flags.includes('--maintenance');
const { createSession } = maintenance ? require('../maintenance.cjs') : require('./core.cjs');
const domain = maintenance ? 'maintenance' : 'cutover';
const versions = ['2025-11-25', '2025-06-18'];
const maxBytes = 65536;
const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const identifier = description => ({ type: 'string', description, minLength: 1, maxLength: 128, pattern: '^\\S+$' });
const snapshotId = identifier('Use the exact snapshotId from the inspection in this session.');
const scenarioIds = {
  type: 'array', minItems: 1, maxItems: 4, uniqueItems: true,
  items: { type: 'string', enum: ['overtime', 'transfer-0930', 'transfer-1030', 'donor-minimum'] }
};

function tool(name, description, properties) {
  return {
    name, description,
    inputSchema: { type: 'object', properties, required: Object.keys(properties), additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false }
  };
}
const tools = maintenance ? [
  tool('inspect_backlog', 'Open a synthetic maintenance snapshot. Start with plant A and shift AM-01.', {
    plant: identifier('Plant code'), shiftId: identifier('Shift identifier')
  }),
  tool('optimize_schedule', 'Compute the baseline schedule subject to hard constraints.', { snapshotId }),
  tool('explain_conflict', 'Identify conflicting requirements in the baseline.', { snapshotId }),
  tool('compare_scenarios', 'Test approved hypothetical interventions independently of the baseline.', { snapshotId, scenarioIds }),
  tool('plan_maintenance', 'Recompute the baseline and return planner guidance. No work is dispatched.', { snapshotId })
] : [
  tool('inspect_batch', 'Open a synthetic migration batch. Start with FI-401.', { batchId: identifier('Batch identifier') }),
  tool('reconcile_balances', 'Compare expected and observed balances by posting group and find issue IDs.', { snapshotId }),
  tool('replay_mapping', 'Replay two approved mapping versions against the same source.', {
    snapshotId, priorVersion: identifier('Previous mapping version, e.g. v6')
  }),
  tool('trace_exceptions', 'Retrieve evidence for one issue from reconcile_balances.', {
    snapshotId, issueId: identifier('Issue ID from this snapshot')
  }),
  tool('assess_cutover', 'Recompute status for controller review. This cannot authorize go-live.', { snapshotId })
];

// Validate the two schema shapes advertised above before passing any data to a domain.
function validArguments(schema, args) {
  if (!object(args) || Object.keys(args).length !== schema.required.length) return false;
  return schema.required.every(key => {
    if (!Object.hasOwn(args, key)) return false;
    const spec = schema.properties[key], value = args[key];
    if (spec.type === 'string') {
      return typeof value === 'string' && value.length >= spec.minLength && value.length <= spec.maxLength
        && new RegExp(spec.pattern, 'u').test(value);
    }
    return Array.isArray(value) && value.length >= spec.minItems && value.length <= spec.maxItems
      && new Set(value).size === value.length && value.every(item => spec.items.enum.includes(item));
  });
}

const failure = (id, code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });
const result = (id, value) => ({ jsonrpc: '2.0', id, result: value });
const toolResult = (id, value, isError = false) =>
  result(id, { content: [{ type: 'text', text: JSON.stringify(value) }], isError });

function newClient() {
  const session = createSession();
  let phase = 'new', reset = 0, calls = 0;
  return message => {
    if (!object(message) || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
      return failure(null, -32600, 'Invalid request.');
    }
    const { id, method, params = {} } = message;
    if (id === undefined) {
      if (phase === 'starting' && method === 'notifications/initialized' && object(params)) phase = 'ready';
      return; // Never execute tools or write responses for notifications.
    }
    if (typeof id !== 'string' && !Number.isSafeInteger(id)) return failure(null, -32600, 'Invalid id.');
    if (!object(params)) return failure(id, -32602, 'Expected an object for params.');
    if (method === 'ping') return result(id, {});
    if (method === 'initialize') {
      if (phase !== 'new') return failure(id, -32600, 'Already initialized.');
      if (typeof params.protocolVersion !== 'string' || !object(params.capabilities) ||
          typeof params.clientInfo?.name !== 'string' || typeof params.clientInfo?.version !== 'string') {
        return failure(id, -32602, 'Provide protocolVersion, capabilities and clientInfo.');
      }
      phase = 'starting';
      return result(id, {
        protocolVersion: versions.includes(params.protocolVersion) ? params.protocolVersion : versions[0],
        serverInfo: { name: 'local-' + domain, version: '1.0.0' },
        capabilities: { tools: { listChanged: false } },
        instructions: 'Synthetic data only. Use one snapshot per investigation. Never infer authorization to act.'
      });
    }
    if (phase !== 'ready') return failure(id, -32002, 'Complete initialization first.');
    if (method === 'tools/list') return result(id, { tools });
    if (method !== 'tools/call') return failure(id, -32601, 'Method not found.');
    const spec = tools.find(tool => tool.name === params.name);
    if (!spec) return failure(id, -32602, 'Unknown tool.');
    if (Object.keys(params).some(key => !['name', 'arguments', '_meta'].includes(key)) ||
        (params._meta !== undefined && !object(params._meta)) ||
        (params.arguments !== undefined && !object(params.arguments))) {
      return failure(id, -32602, 'Invalid tools/call parameters.');
    }
    if (!validArguments(spec.inputSchema, params.arguments)) {
      return toolResult(id, { error: 'Supply exactly the required arguments in the tools/list schema.' }, true);
    }
    const now = Date.now();
    if (now >= reset) { reset = now + 60000; calls = 0; }
    if (++calls > 300) return failure(id, -32000, 'Call limit reached. Retry in one minute.');
    try {
      return toolResult(id, session.call(spec.name, params.arguments));
    } catch {
      // Avoid reflecting input, business records or stack traces across the tool boundary.
      return toolResult(id, { error: 'Inspection or evidence unavailable. Check scope and inspect again for a fresh snapshot.' }, true);
    }
  };
}

function serveStdio() {
  const dispatch = newClient();
  const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
  lines.on('line', line => {
    let response;
    if (Buffer.byteLength(line) > maxBytes) response = failure(null, -32600, 'Request too large.');
    else {
      try { response = dispatch(JSON.parse(line)); }
      catch { response = failure(null, -32700, 'Parse error.'); }
    }
    if (response) process.stdout.write(JSON.stringify(response) + '\n');
  });
}

// Streamable HTTP with JSON responses only. Sessions and snapshots stay in this process.
function serveHttp() {
  const port = Number(process.env.MCP_PORT ?? (maintenance ? 4318 : 4317));
  const token = process.env.MCP_TOKEN || '';
  // Keep the HTTP credential out of the optional child solver's environment.
  delete process.env.MCP_TOKEN;
  if (!/^[A-Za-z0-9._~+/-]{32,512}={0,2}$/.test(token) || !Number.isInteger(port) || port < 0 || port > 65535) {
    console.error('Provide a random MCP_TOKEN (at least 32 bearer-token characters) and a valid port.');
    process.exit(1);
  }
  const digest = value => createHash('sha256').update(value).digest();
  const expected = digest('Bearer ' + token);
  const clients = new Map();
  const server = http.createServer({ requestTimeout: 10000, headersTimeout: 5000 }, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const send = (status, body) => {
      if (body !== undefined) res.setHeader('Content-Type', 'application/json');
      res.writeHead(status);
      res.end(JSON.stringify(body));
    };
    const h = req.headers, host = '127.0.0.1:' + server.address().port;
    if (h.host !== host || (h.origin !== undefined && h.origin !== 'http://' + host)) return send(403);
    if (req.url !== '/mcp') return send(404);
    if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return send(405); }
    if (!timingSafeEqual(expected, digest(h.authorization || ''))) {
      res.setHeader('WWW-Authenticate', 'Bearer realm="local-' + domain + '"');
      return send(401);
    }
    const mediaType = item => item.split(';')[0].trim().toLowerCase();
    if (mediaType(h['content-type'] || '') !== 'application/json') return send(415);
    const accept = (h.accept || '').split(',').map(mediaType);
    if (!accept.includes('application/json') || !accept.includes('text/event-stream')) return send(406);
    const version = h['mcp-protocol-version'];
    if (version !== undefined && !versions.includes(version)) return send(400);
    if (Number(h['content-length']) > maxBytes) return send(413);
    let message;
    try {
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > maxBytes) return send(413);
        chunks.push(chunk);
      }
      message = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
    } catch { return send(400, failure(null, -32700, 'Parse error.')); }

    const now = Date.now(), key = h['mcp-session-id'];
    for (const [id, client] of clients) if (client.expires <= now) clients.delete(id);
    if (key === undefined) {
      if (message?.method !== 'initialize' || message?.id === undefined) return send(400);
      if (clients.size >= 64) return send(429);
      const dispatch = newClient();
      const reply = dispatch(message);
      if (!reply?.result) return send(400, reply);
      const sessionId = randomUUID();
      clients.set(sessionId, { dispatch, version: reply.result.protocolVersion, expires: now + 900000 });
      res.setHeader('MCP-Session-Id', sessionId);
      return send(200, reply);
    }
    const client = clients.get(key);
    if (!client) return send(404);
    if (version !== undefined && version !== client.version) return send(400);
    const reply = client.dispatch(message);
    return reply ? send(200, reply) : send(202);
  });
  server.on('error', error => { console.error('Loopback server failed.', error.code); process.exitCode = 1; });
  server.listen(port, '127.0.0.1', () => {
    console.error(domain + ' MCP listening on http://127.0.0.1:' + server.address().port + '/mcp');
  });
}

if (flags.includes('--http')) serveHttp();
else serveStdio();
