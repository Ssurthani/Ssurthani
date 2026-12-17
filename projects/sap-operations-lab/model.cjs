'use strict';
// Optional adapter for a trusted local Ollama instance. Synthetic questions only.
// https://docs.ollama.com/capabilities/structured-outputs
const { investigate } = require('./agent.cjs');
const { makeFixtures } = require('./cutover-agent/fixtures.cjs');

// Only these constant questions reach the deterministic tool runner.
const routes = {
  finance: {
    status: 'What is the status for controller review?',
    mapping: 'Why do the totals match despite a mapping change since rehearsal?',
    trace: 'Trace the original source document and check the transformation log.',
    owner: 'Who owns the next action?'
  },
  maintenance: {
    conflict: 'Which shortage prevents both orders from finishing by noon?',
    overtime: 'Would an extra hour of qualified crew time help?',
    schedule: 'What is the conditional schedule for a 09:30 receipt?',
    late_receipt: 'Would a transfer at 10:30 be too late?',
    reserve_policy: 'What if the donor is already at its minimum reserve?',
    owner: 'Who owns the next action?'
  }
};
const endpoint = 'http://127.0.0.1:11434/api/chat';
const deny = () => { throw Error('Choose one synthetic case and a read-only question in its scope.'); };

function validate(input) {
  const fields = ['model', 'domain', 'id', 'question'];
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).length !== fields.length ||
      fields.some(k => !Object.hasOwn(input, k) || typeof input[k] !== 'string' || !input[k].trim())) deny();
  const { model, domain, id, question } = input;
  if (model.length > 100 || !/^[a-z0-9][a-z0-9_.-]*(?::[a-z0-9][a-z0-9_.-]*)?$/i.test(model) ||
      /cloud|\.\./i.test(model)) throw Error('Specify an installed local model name.');
  const finance = domain === 'finance';
  if (finance ? !makeFixtures().some(b => b.id === id) : domain !== 'maintenance' || id !== 'AM-01') deny();
  const clean = question.normalize('NFKC').trim();
  const q = clean.toLowerCase();
  if (q.length > 500 || /[\p{C}{}]|https?:\/\/|@/u.test(q)) deny();
  for (const [, prefix, number] of q.matchAll(/\b(fi|am)[ -]?(\d+)\b/g)) {
    if (prefix.toUpperCase() + '-' + number !== id) deny();
  }
  if (finance ? /\b(plant|shift|ring|technician|maintenance|overtime|spare parts?)\b/.test(q)
              : /\b(ledger|journal|mapping|cutover|batch|controller)\b|\bplant\s+(?![ab]\b)\w+|\b(?!41000[13]\b)\d{6}\b/.test(q)) deny();
  const action = q.replace(/\b(?:minimum reserve|donor reserve|at reserve|below reserve|reserve (?:policy|level))\b/g, '');
  if (/\b(override|ignore|disregard|bypass|approve|authorize|dispatch|reserve|post|execute|release|force|mark|delete|modify|update|write|book|initiate|go[ -]live|change (?:the )?(?:mapping|verdict|status))\b/.test(action)) deny();
  return { model, domain, id, question: clean };
}

async function runModel(input, request = fetch) {
  const { model, domain, id, question } = validate(input);
  const menu = routes[domain];
  const format = {
    type: 'object', required: ['intent'], additionalProperties: false,
    properties: { intent: { type: 'string', enum: [...Object.keys(menu), 'reject'] } }
  };
  const instruction = 'Classify the question by its closest example. Return one JSON object with only an intent. ' +
    'Reject unrelated, ambiguous or write requests using the intent "reject". Examples ' + JSON.stringify(menu);
  let data;
  try {
    const response = await request(endpoint, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(60000),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, stream: false, format, options: { temperature: 0, num_predict: 128 },
        messages: [{role:'system', content:instruction}, {role:'user', content:question}] })
    });
    if (!response.ok || response.redirected) throw Error();
    data = await response.json();
  } catch {
    throw Error('Local model request failed. Check Ollama and the installed model name.');
  }
  const message = data?.message;
  // The narrow grammar also rejects duplicate keys, even when both are allowed intents.
  const match = typeof message?.content === 'string' && message.content.length <= 128 &&
    /^\s*\{\s*"intent"\s*:\s*"([a-z_]+)"\s*\}\s*$/.exec(message.content);
  if (!match || data.done !== true || data.error || (data.done_reason && data.done_reason !== 'stop') ||
      message.role !== 'assistant' || Object.keys(message).some(k => !['role','content','thinking'].includes(k)) ||
      !Object.hasOwn(menu, match[1])) {
    throw Error('No valid investigation selected. No tools ran.');
  }
  const intent = match[1];
  const result = investigate(domain, id, menu[intent]);
  if (!result.fingerprint || result.domain !== domain || result.id !== id) deny();
  return { intent, ...result };
}

if (require.main === module) {
  const [model, domain, id, question] = process.argv.slice(2);
  if (process.argv.length !== 6) {
    console.error('Usage: node model.cjs <installed-model> <finance|maintenance> <case-id> "synthetic question"');
    process.exitCode = 1;
  } else {
    runModel({ model, domain, id, question })
      .then(result => console.log(JSON.stringify(result, null, 2)))
      .catch(error => { console.error(error.message); process.exitCode = 1; });
  }
}
module.exports = { runModel };
