'use strict';
const fs=require('node:fs');
const path=require('node:path');
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const modules=['cutover-agent/fixtures.cjs','cutover-agent/engine.cjs','cutover-agent/core.cjs','snapshot.cjs','maintenance.cjs','agent.cjs','demo/maintenance.json','demo/walkthroughs.json'];
function bundle(file) {
  const src=file.endsWith('.json')?'module.exports='+read(file):read(file);
  return `${JSON.stringify(file)}:function(module,require){\n${src.replace(/require\('([.][^']+)'\)/g,(_,rel)=>'require('+JSON.stringify(path.posix.join(path.posix.dirname(file),rel))+')')}\n}`;
}
const js=`(async function(){
const modules={${modules.map(bundle).join(',\n')}};
const cache=Object.create(null);
function local(file) {
  if(file.startsWith('./'))file=file.slice(2);
  if(!Object.hasOwn(modules,file))throw Error('Unknown local module');
  if(!cache[file]){const m={exports:{}};cache[file]=m;modules[file](m,local);}
  return cache[file].exports;
}
const samples=local('cutover-agent/fixtures.cjs').makeFixtures();
const recorded=local('demo/maintenance.json');
const values=[...samples.flatMap(b=>[b,b.source,b.target,...b.versions]),recorded.plan,{...recorded.plan,mode:'Solver replay'}];
const digests=new Map();
await Promise.all(values.map(async input=>{
  const text=JSON.stringify(input);
  const data=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
  digests.set(text,Array.from(new Uint8Array(data),x=>x.toString(16).padStart(2,'0')).join(''));
}));
window.digestOf=text=>{if(!digests.has(text))throw Error('Unknown snapshot');return digests.get(text);};
(function(require){
${read('ui/review.js')}
})(local);
})().catch(e=>{console.error(e);document.getElementById('app').textContent='This demo needs a recent browser with Web Crypto. Open the original HTML file in Edge or Chrome. '+e.message;});`;
new Function(js); // Validate the combined script before publishing.
const html=`<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'">
<title>Operations Lab · SAP case review</title><style>${read('ui/review.css')}</style></head>
<body><div id="app">Loading local cases…</div><dialog aria-label="Case evidence"></dialog>
<script>${js.replaceAll('</script','<\\/script')}</script></body></html>`;
fs.writeFileSync(path.join(__dirname,'..','Operations Lab.html'),html);
console.log('Built standalone Operations Lab.html');
