'use strict';

const key = r => JSON.stringify([r.glAccount, r.costCenter, r.profitCenter]);
const sameSegment = (a, b) => a.company === b.company && a.category === b.category;
const reasons = {
  NO_HISTORY: 'No eligible history for this supplier and expense category.',
  LIMITED: 'At least two eligible postings are required.',
  SPLIT: 'No account combination has a strict majority.',
  VALUE: 'Amounts over USD 10,000 require manager review.',
  MATCH: 'A majority of eligible postings supports this combination.'
};

function validate(input) {
  for (const [field, size] of [['company',4], ['supplier',40], ['category',32]]) {
    if (typeof input[field] !== 'string' || !input[field].trim() || input[field].length > size)
      throw new RangeError('Enter a valid ' + field + '.');
  }
  if (!/^\d{1,10}(?:\.\d{1,2})?$/.test(String(input.amount)) || Number(input.amount) <= 0)
    throw new RangeError('Enter a positive USD amount with at most two decimal places.');
}

function recommend(input, postings, combinations) {
  validate(input);
  const allowed = new Map(combinations.filter(c => sameSegment(c, input) && c.enabled)
    .map(c => [key(c), c]));
  const rows = postings.filter(p => sameSegment(p, input) && p.supplier === input.supplier);
  const groups = new Map();
  let eligible = 0;
  for (const p of rows) {
    const id = key(p);
    if (!p.approved || !allowed.has(id)) continue;
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(p.ID);
    eligible++;
  }
  const [winner, ids = []] = [...groups].sort((a,b) => b[1].length - a[1].length)[0] || [];
  const code = !eligible ? 'NO_HISTORY' : eligible < 2 ? 'LIMITED' :
    ids.length * 2 <= eligible ? 'SPLIT' : Number(input.amount) > 10000 ? 'VALUE' : 'MATCH';
  // Withhold account fields whenever the policy requires manual review.
  const choice = code === 'MATCH' ? allowed.get(winner) : null;
  return {
    decision: choice ? 'SUGGEST' : 'REVIEW', reason: reasons[code],
    glAccount: choice?.glAccount ?? null, costCenter: choice?.costCenter ?? null,
    profitCenter: choice?.profitCenter ?? null, label: choice?.label ?? null,
    matching: ids.length, eligible, excluded: rows.length - eligible,
    evidence: choice ? ids.slice().sort().join(', ') : '',
    source: 'Policy rules', explanation: ''
  };
}

module.exports = { validate, recommend };
