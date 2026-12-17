'use strict';
// Amounts are positive posting-side minor units. No external files are consumed.
const clone = x => JSON.parse(JSON.stringify(x));
const accounts = { travel:'61001000', services:'62001000', payable:'21100000' };
const names = {'61001000':'Travel expenses', '62001000':'External services', '21100000':'Trade payables'};
const dimensions = ['company','ledger','period','gl','profitCenter','currencyType','currency','side','reversal'];
const key = r => JSON.stringify(dimensions.map(k=>r[k]));
const identity = r => JSON.stringify(['system','client','company','ledger','period','document','line','currencyType','currency'].map(k=>r[k]));
const pick = row => Object.fromEntries(dimensions.map(k=>[k,row[k]]));
function totals(rows) {
  const t={};
  for(const r of rows) {
    const k=[r.ledger,r.currencyType,r.currency,r.reversal?'reversal':'regular',r.side].join('/');
    t[k]=(t[k]||0)+r.amount;
  }
  return Object.fromEntries(Object.entries(t).sort(([a],[b])=>a.localeCompare(b)));
}
function refreshControls(b) {
  for(const name of ['source','target']) b.controls[name]={count:b[name].length,totals:totals(b[name]),complete:true};
  return b;
}
function base(id='FI-401',title='Mapping change',values=[1225000,125000,650000]) {
  const sum=values.reduce((a,b)=>a+b,0);
  const scope={company:'1000',ledger:'0L',period:'012/2026',currencyType:'10',currencies:['USD']};
  const common={company:scope.company,ledger:scope.ledger,period:scope.period,profitCenter:'N10',currencyType:'10',currency:'USD',reversal:false,client:'100'};
  const source=[...values,sum].map((amount,i)=>({...common,system:'ECC',document:'1900000123',line:String(i+1).padStart(3,'0'),
    id:'F'+(i+1),gl:['6010','6020','6030','2010'][i],side:i===3?'C':'D',amount}));
  const classes=['travel','services','services','payable'];
  const target=source.map((r,i)=>({...r,system:'S4',document:'5100000812',id:'T'+(i+1),gl:accounts[classes[i]],contributors:[{sourceId:r.id,amount:r.amount}]}));
  function version(v){
    return {id:'v'+v,approval:'FIN-APR-2026-0'+v,approved:true,rounding:'largest-remainder',rules:source.map((r,i)=>({
      id:'MAP-'+(16+i),sourceGL:r.gl,fromProfitCenter:'N10',fromCompany:'1000',
      allocations:[{gl:i===1&&v===7?accounts.travel:accounts[classes[i]],profitCenter:'N10',company:'1000',bps:10000}]
    }))};
  }
  return refreshControls({id,title,mode:'history',owner:'FI reconciliation lead',cutoff:'2026-12-17T07:00:00Z',scope,precision:{USD:2},
    versions:[version(6),version(7)],source,target,controls:{},loadLog:null});
}
function makeFixtures(){
  const standard=base();
  const corrected=base('FI-402','Corrected allocation');
  corrected.target[1].gl=accounts.travel;
  const incomplete=base('FI-403','Incomplete extract');
  incomplete.target.pop(); incomplete.controls.target.complete=false;
  const large=base('FI-404','Large migration',[1225000000,12500000,762500000]);
  const merged=base('FI-405','Split and merge');
  for(const v of merged.versions) {
    const rule=v.rules[1];
    rule.allocations=[{...rule.allocations[0],gl:accounts.travel,bps:6000},{...rule.allocations[0],gl:accounts.services,bps:4000}];
  }
  for (const [i,n] of [[0,75000],[2,50000]]) {
    merged.target[i].amount+=n;
    merged.target[i].contributors.push({sourceId:'F2',amount:n});
  }
  merged.target.splice(1,1); refreshControls(merged);
  const duplicate=base('FI-406','Duplicate identity');
  duplicate.target[1].gl=accounts.travel;
  duplicate.target[1].line=duplicate.target[0].line;
  return [standard,corrected,incomplete,large,merged,duplicate];
}
module.exports={clone,names,dimensions,key,identity,pick,totals,refreshControls,base,makeFixtures};
