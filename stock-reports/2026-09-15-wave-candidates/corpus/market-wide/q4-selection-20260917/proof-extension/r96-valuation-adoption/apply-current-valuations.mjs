// Apply reviewed valuation dispositions only to the observer consumer.
import fs from 'node:fs';
import crypto from 'node:crypto';
const read = name => JSON.parse(fs.readFileSync(new URL(name, import.meta.url), 'utf8'));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function applyCurrentValuationPolicy(input) {
  const policy = read('./adoption.json');
  if (policy.status !== 'APPROVED_FOR_OBSERVER_VALUATION_DISPOSITION') throw Error('R96 disposition not approved');
  for (const [file, expected] of Object.entries(policy.files)) {
    const bytes = fs.readFileSync(new URL(file, import.meta.url));
    if (crypto.createHash('sha256').update(bytes).digest('hex') !== expected) throw Error(`R96 reviewed file changed: ${file}`);
  }
  const proposal = read('./proposal.json');
  if (proposal.status !== 'APPROVED' || proposal.code !== '3491') throw Error('Unexpected R96 proposal');
  if (!Array.isArray(input.directions) || input.directions.length !== 20) throw Error('R96 direction inventory changed');
  const matches = input.directions.filter(x => String(x.representative.code) === proposal.code);
  if (matches.length !== 1 || !same(matches[0], proposal.before)) throw Error('R96 old company baseline changed');
  const { valuation: oldValue, headline: oldHeadline, ...beforeRest } = proposal.before;
  const { valuation: newValue, headline: newHeadline, ...afterRest } = proposal.after;
  if (!same(beforeRest, afterRest)) throw Error('R96 may not change factor or catalyst evidence');
  if (newValue.comparable !== false || newValue.baseUpsidePct !== null) throw Error('R96 cannot introduce a new valuation');
  const result = structuredClone(input);
  result.directions = result.directions.map(x => String(x.representative.code) === proposal.code ? structuredClone(proposal.after) : x);
  for (let i = 0; i < input.directions.length; i++) {
    if (String(input.directions[i].representative.code) !== proposal.code && !same(input.directions[i], result.directions[i])) throw Error('R96 changed another direction');
  }
  return result;
}
