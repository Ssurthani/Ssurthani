'use strict';
const {clone}=require('./cutover-agent/fixtures.cjs');
function hash(value) {
  const text=JSON.stringify(value);
  if (typeof window==='undefined') return require('node:crypto').createHash('sha256').update(text).digest('hex');
  return window.digestOf(text);
}
function checkArgs(args,keys) {
  if (!args || typeof args!=='object' || Array.isArray(args) || Object.keys(args).length!==keys.length ||
      keys.some(k=>!Object.hasOwn(args,k) || (k==='scenarioIds'
        ? (!Array.isArray(args[k])||!args[k].length||args[k].length>4||args[k].some(v=>typeof v!=='string')||new Set(args[k]).size!==args[k].length)
        : typeof args[k]!=='string'||!args[k]||args[k].length>128))) throw Error('Invalid tool arguments.');
}
// One active case per session. Re-inspecting revokes earlier tokens, including for the same case.
function registry({clock=Date.now,ttl=900000}={}) {
  let active=null;
  return {
    issue(snapshot) {
      const snapshotId=globalThis.crypto.randomUUID();
      active={snapshotId,until:clock()+ttl,data:clone(snapshot),fingerprint:hash(snapshot)};
      return {snapshotId,fingerprint:active.fingerprint,expiresAt:new Date(active.until).toISOString()};
    },
    read(id) {
      if (!active || active.snapshotId!==id || clock()>=active.until || hash(active.data)!==active.fingerprint)
        throw Error('Invalid or expired snapshot. Inspect the case again.');
      return clone(active.data);
    }
  };
}
module.exports={hash,checkArgs,registry};
