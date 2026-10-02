// Cross-document fact gate: the master facts must survive every reader-facing handoff.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
const C=path.dirname(fileURLToPath(import.meta.url));
const read=p=>fs.readFileSync(path.join(C,p),'utf8');
const main=JSON.parse(read('課堂主稿.json'));
const text={
 entry:read('9月20日-奎叔備課新版入口.md'),
 index:read('9月20日資料使用索引.md'),
 private:read('奎叔完整備課-2026-09-15.html'),
 classroom:read('分享教材/classroom.html'),
 after:read('分享教材/after-class.html'),
 hub:read('分享教材/course-hub.html'),
 podcast:fs.readFileSync(path.resolve(C,'../../podcast/course-transfer-current.md'),'utf8'),
};
const original=main.extensions.find(x=>x.id==='original-eight')?.html||'';
const clean=original.replace(/<[^>]*>/g,' ').replace(/\s+/g,' ');
assert.match(clean,/研究基準877元→1,180元，\+34\.55%/,'主稿缺研究起點與期末價差');
assert.match(clean,/發布日862元起算，則是\+36\.89%/,'主稿缺發布起點與期末價差');
assert.equal(((1180/877-1)*100).toFixed(2),'34.55');
assert.equal(((1180/862-1)*100).toFixed(2),'36.89');
assert.match(clean,/未計現金股利、配股、稅費與交易成本/,'價差不能當含息總報酬');
for(const [name,s] of Object.entries(text)){
  if(['entry','index','private','after','podcast'].includes(name)){
    assert.match(s,/\+36\.89%/,`${name} 缺藥華藥目前+36.89%`);
    assert.match(s,/\+34\.55%/,`${name} 缺藥華藥研究基準+34.55%`);
    // The old +55.24% snapshot has a different end date and distribution basis.
    // Its historical presence in navigation is not a requirement for today's table.
  }
  if(['entry','index','podcast'].includes(name)) assert.match(s,/2026-09-18/,`${name} 缺研究更新日`);
}
for(const value of ['47.05%','39.39%','28.24%','42.84%']){
  assert.match(text.private,new RegExp(value.replace('%','%')),`private 缺${value}`);
  assert.match(text.classroom,new RegExp(value.replace('%','%')),`classroom 缺${value}`);
  assert.match(text.after,new RegExp(value.replace('%','%')),`after 缺${value}`);
}
const manifest=JSON.parse(read('current-materials-manifest.json'));
assert.match(text.hub,new RegExp(`當天教材 ${manifest.local_content_release}`),`hub 缺當天教材 ${manifest.local_content_release} 標示`);
assert.match(text.hub,/上半場 95 分鐘（含兩次休息）/,'hub 缺上半場 95 分鐘');
assert.match(text.hub,/下半場 55 分鐘/,'hub 缺下半場 55 分鐘');
assert.match(text.hub,/claude\.ai\/code\/artifact\/145917dc-6c65-412d-a76b-b6b77d9a988a/,'hub 缺私人 Claude 原生講稿網址');
assert.doesNotMatch(text.hub,/你的私人講稿網址/,'hub 仍有私人講稿佔位文字');
assert.doesNotMatch(text.hub,/秘密卡分隊發放/,'hub 殘留舊遊戲說法');
assert.doesNotMatch(text.hub,/第十二輪/,'hub 殘留第十二輪');
assert.match(text.entry,/claude\.ai\/code\/artifact\/145917dc-6c65-412d-a76b-b6b77d9a988a/g,'入口沒有唯一長網址');
assert.doesNotMatch(text.entry,/claude\.ai\/artifact\//,'入口仍殘留短網址');
console.log(JSON.stringify({result:'PASS',facts:['drug-pharma-current-and-history','candidate-benchmarks','research-date','hub-round-and-private-url'],claim:'cross-document reader-facing fact parity; does not prove external market assumptions or live viewer access'},null,1));
