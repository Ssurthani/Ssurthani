'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
test('The single-file build boots with no module loader or network, and switches domains',async()=>{
  const html=readFileSync(join(__dirname,'..','Operations Lab.html'),'utf8');
  assert.ok(html.includes("connect-src 'none'"));
  const source=html.match(/<script>([\s\S]*?)<\/script>/)[1];
  const elements={},events={};
  const document={querySelector:key=>elements[key]??={},addEventListener:(type,fn)=>{events[type]=fn;}};
  await vm.runInNewContext(source,{document,crypto:globalThis.crypto,window:{},TextEncoder,console});
  const root=elements['#app'],visible=()=>root.innerHTML;
  const click=act=>events.click({target:{closest:()=>({dataset:{act}})}});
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
  click('maintenance');assert.match(visible(),/Crew M1/);assert.doesNotMatch(visible(),/MAP-17/);
  click('scenario:transfer-1030');assert.match(visible(),/12:30/);assert.doesNotMatch(visible(),/class="job /);
  click('scenario:donor-minimum');assert.match(visible(),/below its reserve/);
  click('finance');click('expand');assert.match(visible(),/1900000123/);
  click('ask:<img src=x>');assert.doesNotMatch(elements['#assistant'].innerHTML,/<img src=x>/);
});
