'use strict';
const {spawnSync}=require('node:child_process');
const {join}=require('node:path');
const fs=require('node:fs');
const full=process.argv.includes('--full');
const python=process.env.PM_PYTHON||(process.platform==='win32'?'python':'python3');
const env={...process.env,PM_PYTHON:'',PYTHONDONTWRITEBYTECODE:'1'};
const cap=join(__dirname,'cap');
function check(exe,args,cwd=__dirname,extra={}){
  const r=spawnSync(exe,args,{cwd,stdio:'inherit',env:{...env,...extra},windowsHide:true});
  if(r.error)console.error(r.error.message);
  if(r.status!==0)process.exit(r.status||1);
}
const tests=['cutover-agent/test','test'].flatMap(p=>fs.readdirSync(join(__dirname,p)).filter(n=>n.endsWith('.test.cjs')).map(n=>join(p,n)));
check(process.execPath,['--test',...tests]);
if(full) check(python,['-B','-c','from ortools.sat.python import cp_model']);
check(python,['-B','-m','unittest','discover','-s','maintenance','-v']);
let installed=false;
try{require.resolve('@sap/cds',{paths:[cap]});installed=true;}catch{}
if(installed||full) check(process.execPath,['--test','test/service.test.js'],cap);
else console.log('Optional CAP suite omitted. Install cap dependencies for integration tests.');
if(full) check(process.execPath,['-e',[
  "const a=require('./agent.cjs').investigate('maintenance','AM-01','Show the schedule');",
  "if(a.status!=='HOLD'||a.mode!=='Local solver'||!a.answer.includes('410003'))throw Error('Live solver check failed');",
  "console.log('Fresh Python solver integration passed.');"
].join('')],__dirname,{PM_PYTHON:python});
console.log('Requested test suites completed.');
