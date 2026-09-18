// Provenance gate for the sources that were easy to leave pointing at an old
// local page after a rebuild.  It reads the master, not a prose checklist.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const C = path.dirname(fileURLToPath(import.meta.url));
const master = JSON.parse(fs.readFileSync(path.join(C, '課堂主稿.json'), 'utf8'));
const byId = new Map([...master.sections, ...master.extensions].map(x => [x.id, x]));
const failures = [];
const urls = id => (byId.get(id)?.sources ?? []).map(x => x.url).filter(Boolean);
const requireUrl = (id, needle) => {
  if (!urls(id).some(url => url.includes(needle))) failures.push(`${id} 缺少來源錨點 ${needle}`);
};

requireUrl('accton-switch', 'market-observer.html#proof-extension');
requireUrl('quarter-tracking', 'market-observer.html#proof-extension');
requireUrl('dialogue-closure', 'other-dialogue-industry-lessons.md');
for (const needle of ['yuanta.com.tw', 'sinotrade.com.tw', 'firstbank.com.tw', 'cmoney.tw'])
  if (!urls('candidate-board').some(url => url.includes(needle))) failures.push(`candidate-board 缺少外部來源 ${needle}`);

assert.deepEqual(failures, [], failures.join('\n'));
console.log(JSON.stringify({
  result: 'PASS',
  checked: {
    public_proof_extension: ['accton-switch', 'quarter-tracking'],
    local_dialogue_source: ['dialogue-closure'],
    candidate_external_sources: 4,
  },
  claim: 'source provenance anchors in 課堂主稿.json; this does not prove the linked pages remain online',
}, null, 2));
