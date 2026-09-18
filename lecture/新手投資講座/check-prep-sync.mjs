// Historical 90-minute coach synchronization only; not the current 9/20 preparation or public curriculum.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';

const lecture=path.dirname(fileURLToPath(import.meta.url));
const map=path.resolve(lecture,'../../podcast/產業地圖');
const read=p=>fs.readFileSync(p,'utf8');
const html=read(path.join(lecture,'archive/舊教案/台股下半年實戰-奎叔私人備課教練.html'));
const course=read(path.join(map,'course-plan.md'));
const game=read(path.join(lecture,'archive/舊教案/一支筆市場遊戲-原90分鐘接續方案.md'));
const index=read(path.join(map,'index.html'));
const rangeRows=s=>[...s.matchAll(/^\| (\d+)–(\d+) \|/gm)].map(m=>[+m[1],+m[2]]);
const schedule=rangeRows(course.split('## 90 分鐘主時程')[1]?.split('\n## ')[0]||'');
function validate(rows) {
  assert.equal(rows.length,9,'nine segments including separate Q&A and closing');
  let end=0;
  for(const [a,b] of rows){assert.equal(a,end,'contiguous');assert(b>a);end=b;}
  assert.equal(end,90);assert.deepEqual(rows[0],[0,15],'approved 15-minute opening');
  assert.deepEqual(rows.at(-1),[85,90],'protect final five minutes');
}
validate(schedule);
// Verify the gate rejects the old route and an overrun without changing live files.
assert.throws(()=>validate([[0,8],[8,18],[18,38],[38,46],[46,58],[58,68],[68,76],[76,85],[85,90]]));
assert.throws(()=>validate([...schedule.slice(0,-1),[85,105]]));
assert.deepEqual(rangeRows(game),schedule,'game and formal course');
const route=[...index.matchAll(/data-lecture-start="(\d+)" data-lecture-end="(\d+)"/g)].map(m=>[+m[1],+m[2]]);
assert.deepEqual(route,schedule,'public course route and formal course');
const overview=html.match(/<table class="overview-table">([\s\S]*?)<\/table>/)?.[1]||'';
const rows=[...overview.matchAll(/<tr>([\s\S]*?)<\/tr>/g)].flatMap(m=>{
 const range=m[1].match(/<td class="num">(\d+)–(\d+)<\/td>/);return range?[[+range[1],+range[2]]]:[];
});
assert.deepEqual(rows,schedule,'private overview and formal course');
const operator=html.match(/<table class="operator-table">([\s\S]*?)<\/table>/)?.[1]||'';
const controls=[...operator.matchAll(/<td class="num">(\d+)–(\d+)<\/td>/g)].map(m=>[+m[1],+m[2]]);
assert.deepEqual(controls,schedule,'private operator and formal course');
for(const phrase of ['15 名學生','兩桌四小隊','股本','市值','流通','巨有','禾伸堂','聯發科','60 個交易日','吸籌','派籌']) assert(html.includes(phrase),`missing teaching context: ${phrase}`);
assert(!/4 桌 35 人|四桌\s*35/u.test(html),'obsolete live seating');
// The archived coach must match its frozen packet, not today's moving latest pointer.
const packet=JSON.parse(read(path.resolve(map,'../data/shared-research/versions/434fa55cf7b7df34b1a5b3b4b9e74cb84d982e2cb7c6cb0c7e8aba71933f8f6a.json')));
assert(/^[a-f0-9]{64}$/.test(packet.source_sha),'research identity exists');
assert(html.includes(packet.source_sha),'prep must identify actual shared research version');
assert(html.includes('PRIVATE-SPEAKER-NOTES: DO-NOT-DEPLOY'));
console.log(JSON.stringify({ok:true,route:schedule,source_sha:packet.source_sha,negative_controls:2,coach:{bytes:Buffer.byteLength(html),sha256:crypto.createHash('sha256').update(html).digest('hex')},scope:'historical 90-minute coach and original industry course only; not current 9/20 preparation, classroom rehearsal or hosted publication'},null,2));
