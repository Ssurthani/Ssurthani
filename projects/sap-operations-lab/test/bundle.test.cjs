'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
async function boot(hash=''){
  const html=readFileSync(join(__dirname,'..','Operations Lab.html'),'utf8');
  assert.ok(html.includes("connect-src 'none'"));
  const source=html.match(/<script>([\s\S]*?)<\/script>/)[1];
  const elements={},events={};
  const document={querySelector:key=>elements[key]??={},addEventListener:(type,fn)=>{events[type]=fn;}};
  const pageEvents={};
  const window={location:{hash},addEventListener:(type,fn)=>{pageEvents[type]=fn;}};
  await vm.runInNewContext(source,{document,crypto:globalThis.crypto,window,TextEncoder,console});
  const root=elements['#app'],visible=()=>root.innerHTML;
  const click=act=>events.click({target:{closest:()=>({dataset:{act}})}});
  // Browsers update the fragment before firing hashchange, including on Back.
  const navigate=(fragment=window.location.hash)=>{
    window.location.hash=fragment;
    pageEvents.hashchange();
  };
  return {elements,events,visible,click,document,window,navigate};
}
test('The single-file build boots with no module loader or network, and switches domains',async()=>{
  const {elements,events,visible,click,navigate,window}=await boot();
  assert.match(visible(),/Guided tour · 1 of 9/);
  click('stepNext');assert.match(visible(),/Two differences point to one transfer/);
  click('stepNext');assert.match(visible(),/1900000123/);
  click('stepNext');assert.match(visible(),/\$125,000/);
  click('stepNext');assert.match(visible(),/All seven checks pass/);
  click('stepNext');assert.match(visible(),/extra crew hour/);
  click('stepNext');assert.match(visible(),/12:30/);
  click('stepNext');assert.match(visible(),/below its reserve/);
  click('stepNext');assert.match(visible(),/Crew M1/);
  click('stepBack');assert.match(visible(),/8 of 9/);
  click('startTour');click('leaveTour');
  assert.match(visible(),/Matching totals hide a \$1,250/);
  assert.match(elements['#assistant'].innerHTML,/MAP-17/);
  for(const [batch,pattern] of [['FI-402',/Ready for controller/],['FI-403',/extract is incomplete/],['FI-404',/\$125,000/]]){
    events.change({target:{id:'batch',value:batch}});assert.match(visible(),pattern);
  }
  click('maintenance');assert.equal(window.location.hash,'#maintenance');navigate();
  assert.match(visible(),/Crew M1/);assert.doesNotMatch(visible(),/MAP-17/);
  click('scenario:transfer-1030');assert.match(visible(),/12:30/);assert.doesNotMatch(visible(),/class="job /);
  click('scenario:donor-minimum');assert.match(visible(),/below its reserve/);
  click('finance');assert.equal(window.location.hash,'#cutover');navigate();
  click('expand');assert.match(visible(),/1900000123/);
  click('ask:<img src=x>');assert.doesNotMatch(elements['#assistant'].innerHTML,/<img src=x>/);
  navigate('#maintenance');assert.match(visible(),/Maintenance recovery/);
  assert.doesNotMatch(elements['#assistant'].innerHTML,/MAP-17|img src/);
  navigate('#cutover');assert.match(visible(),/Guided tour · 1 of 9/);
  assert.doesNotMatch(visible(),/Crew M1/);
  navigate('#<img src=x>');assert.doesNotMatch(visible(),/img src/);
  assert.match(visible(),/Cutover reconciliation/);

  const fi=await boot('#cutover');
  assert.match(fi.document.title,/Cutover reconciliation/);
  assert.match(fi.visible(),/FI-401/);
  assert.match(fi.visible(),/Guided tour · 1 of 9/);
  const pm=await boot('#maintenance');
  assert.match(pm.document.title,/Maintenance recovery/);
  assert.match(pm.visible(),/Guided tour · 1 of 5/);
  assert.match(pm.visible(),/baseline is on HOLD/);
  assert.match(pm.visible(),/Transfer by 09:30/);
  assert.match(pm.visible(),/Conditional/);
  assert.match(pm.visible(),/410001.*08:00 – 10:00.*410003.*10:00 – 12:00/);
  assert.doesNotMatch(pm.visible(),/FI-401/);
  assert.match(pm.elements['#assistant'].innerHTML,/Crew M1/i);
  for(const pattern of [/extra crew hour/,/12:30/,/below its reserve/,/Crew M1/]){
    pm.click('stepNext');assert.match(pm.visible(),pattern);
  }
  pm.click('stepNext');assert.match(pm.visible(),/One more RING/);
  pm.click('startTour');assert.match(pm.visible(),/Guided tour · 1 of 5/);
  const modal=pm.elements.dialog;
  modal.open=true;
  modal.close=()=>{modal.open=false;};
  pm.navigate('');assert.equal(modal.open,false);
  assert.match(pm.visible(),/Guided tour · 1 of 9/);
});
