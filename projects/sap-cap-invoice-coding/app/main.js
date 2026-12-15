'use strict';

const el = id => document.getElementById(id);
const cases = [
  ['Northline Cargo', 'Freight', '1480.00'],
  ['Fairway Transport', 'Freight', '3200.00'],
  ['Lumen Works', 'Software', '18500.00'],
  ['New Vendor', 'Packaging', '190.50']
];

let revision = 0;
function message(title, status, detail, review = false) {
  el('output').classList.toggle('review', review);
  el('headline').textContent = title;
  el('badge').textContent = status;
  el('reason').textContent = detail;
  el('details').hidden = true;
}

function render(result) {
  const suggest = result.decision === 'SUGGEST';
  message(result.label || 'Check manually', suggest ? 'Suggested' : 'Review',
    result.reason, !suggest);
  el('codes').hidden = !suggest;
  el('gl').textContent = result.glAccount;
  el('cc').textContent = result.costCenter;
  el('pc').textContent = result.profitCenter;
  el('count').textContent = result.matching + ' of ' + result.eligible + ' eligible postings match';
  el('excluded').textContent = result.excluded + ' excluded';
  el('progress').max = result.eligible || 1;
  el('progress').value = result.matching;
  el('evidence').textContent = result.evidence ? 'Supporting entries • ' + result.evidence : '';
  el('explanation').hidden = !result.explanation;
  el('explanation').textContent = result.source + ' • ' + result.explanation;
  el('details').hidden = false;
}

async function check() {
  const request = ++revision;
  const data = Object.fromEntries(new FormData(el('invoice')));
  data.supplier = data.supplier.trim();
  data.amount = Number(data.amount);
  message('Checking history…', 'Working', 'Looking for eligible postings.');
  try {
    const response = await fetch('/odata/v4/coding/recommend', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data)
    });
    const result = await response.json();
    if (request !== revision) return;
    if (!response.ok) {
      message('Check invoice details', 'Error', result.error?.message || 'Request failed.', true);
      return;
    }
    render(result);
  } catch {
    if (request === revision)
      message('Service unavailable', 'Error', 'Check the local service and try again.', true);
  }
}
el('invoice').addEventListener('input', () => {
  revision++;
  message('Details changed', 'Ready', 'Check coding to refresh the suggestion.');
});
el('invoice').addEventListener('submit', event => { event.preventDefault(); check(); });
document.querySelectorAll('[data-case]').forEach(button => button.addEventListener('click', () => {
  const [supplier, category, amount] = cases[Number(button.dataset.case)];
  el('company').value = 'US01';
  el('supplier').value = supplier;
  el('category').value = category;
  el('amount').value = amount;
  check();
}));
check();
