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
assert.match(original,/862→1,180元未還原\+36\.89%/,'主稿缺目前藥華藥官方口徑');
assert.match(original,/877→1,180元為\+34\.55%/,'主稿缺研究基準藥華藥口徑');
assert.match(original,/含現金股利與配股約\+55\.24%/,'主稿缺歷史含息配股快照');
for(const [name,s] of Object.entries(text)){
  if(['entry','index','private','after','podcast'].includes(name)){
    assert.match(s,/\+36\.89%/,`${name} 缺藥華藥目前+36.89%`);
    assert.match(s,/\+34\.55%/,`${name} 缺藥華藥研究基準+34.55%`);
    assert.match(s,/\+55\.24%/,`${name} 缺藥藥華藥歷史含息+55.24%`);
  }
  if(['entry','index','podcast'].includes(name)) assert.match(s,/2026-09-18/,`${name} 缺研究更新日`);
}
for(const value of ['47.05%','39.39%','28.24%','42.84%']){
  assert.match(text.private,new RegExp(value.replace('%','%')),`private 缺${value}`);
  assert.match(text.classroom,new RegExp(value.replace('%','%')),`classroom 缺${value}`);
  assert.match(text.after,new RegExp(value.replace('%','%')),`after 缺${value}`);
}
assert.match(text.hub,/R17 教材/,'hub 不是 R17 教材');
assert.doesNotMatch(text.hub,/第十二輪/,'hub 殘留第十二輪');
assert.doesNotMatch(text.hub,/claude\.ai\//,'公網 hub 不應列出私人 Artifact URL');
assert.match(text.entry,/claude\.ai\/code\/artifact\/145917dc-6c65-412d-a76b-b6b77d9a988a/g,'入口沒有唯一長網址');
assert.doesNotMatch(text.entry,/claude\.ai\/artifact\//,'入口仍殘留短網址');
console.log(JSON.stringify({result:'PASS',facts:['drug-pharma-current-and-history','candidate-benchmarks','research-date','hub-round-and-private-url'],claim:'cross-document reader-facing fact parity; does not prove external market assumptions or live viewer access'},null,1));
