'use strict';
const { once } = require('node:events');
const cds = require('@sap/cds');
const { listCases } = require('../cases.cjs');

const profiles = [
  ['finance', 'FinanceReviewer', 'review.Batches', 'review.BatchEvidence'],
  ['maintenance', 'MaintenanceReviewer', 'review.Shifts', 'review.ShiftEvidence']
];

async function loadSnapshots() {
  await cds.db.tx(async tx => {
    for (const [domain, , cases, evidence] of profiles) {
      for (const { id, title, status, summary, owner, nextAction, fingerprint, evidence: entries } of listCases(domain)) {
        const criticality = { HOLD: 1, REVIEW: 2, READY: 3, PLAN: 3 }[status] ?? 0;
        await tx.run(cds.ql.INSERT.into(cases).entries({ id, title, status, criticality, summary, owner, nextAction, fingerprint }));
        if (entries.length) {
          await tx.run(cds.ql.INSERT.into(evidence).entries(entries.map(item => ({
            caseId: id, id: item.id, label: item.label, detail: item.detail
          }))));
        }
      }
    }
  });
}

async function start(port = 4004) {
  if (process.env.NODE_ENV === 'production' || cds.requires.auth.kind !== 'basic' ||
      cds.requires.db.kind !== 'sqlite' || cds.requires.db.credentials.url !== ':memory:') {
    throw new Error('This demonstration requires local mock users and in-memory SQLite.');
  }
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Invalid port');
  cds.once('bootstrap', app => {
    app.disable('x-powered-by');
    app.use((req, res, next) => {
      const expected = '127.0.0.1:' + req.socket.localPort;
      if (req.headers.host !== expected || (req.headers.origin && req.headers.origin !== 'http://' + expected)) {
        return res.sendStatus(403);
      }
      res.set('Cache-Control', 'no-store');
      res.set('X-Content-Type-Options', 'nosniff');
      next();
    });
    // Challenge before loading the browser application. The OData services
    // enforce their own @requires and @readonly rules on every request.
    for (const [domain, role] of profiles) {
      app.use('/' + domain, cds.middlewares.before, (req, res, next) => {
        if (cds.context.user.is(role)) return next();
        if (cds.context.user.is('authenticated-user')) return res.sendStatus(403);
        return res.set('WWW-Authenticate', 'Basic realm="Users"').sendStatus(401);
      });
    }
  });
  cds.once('served', loadSnapshots);
  const server = await cds.server({
    port: { host: '127.0.0.1', port }, in_memory: true, index: false, cors: false
  });
  if (!server.listening) await once(server, 'listening');
  return server;
}

if (require.main === module) {
  start(Number(process.env.PORT || 4004))
    .then(server => console.log('Local review   http://127.0.0.1:' + server.address().port + '/'))
    .catch(error => { console.error(error); process.exitCode = 1; });
}
module.exports = { start };
