// Current-version closure check. Historical archive files are intentionally
// excluded; the failure this catches is a current entry saying R14/R15 while
// the release and receipts already moved to R17.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const entry = read('9月20日-奎叔備課新版入口.md');
const index = read('9月20日資料使用索引.md');
const checklist = read('完整備課網站驗收/完整問題清單逐項落地.md');
const audit = read('完整備課網站驗收/2026-09-18-最終清單複核.md');
const matrix = read('完整備課網站驗收/2026-09-18-U01-U70逐項對照.md');
const receipt = read('完整備課原生網站-驗收紀錄.md');
const mobile = read('完整備課網站驗收/2026-09-18-live-mobile-回讀.md');
const expected = {
  '分享教材/course-hub.html': '1ea611f21b0734b3aafe473bdbaa010a0345e7f84f983f40bffbc9294bea7935',
  '分享教材/arrival.html': '9e80d5a3c641c48d6f399c612ea21f9834fff3509350f6a5986918f8a1886722',
  '分享教材/classroom.html': 'be7992a524c64f67f14255c43189a2f97e378704113e2cae64fd9530c7b95213',
  '分享教材/after-class.html': 'ec4844969e5bd67e2a272da202bf764bc42597f856041c998725415d4b30d9a2',
  '分享教材/market-observer.html': '27bbd8cbf1325afc3951968c09d1137d959816959a4f48e5ee1906a3d30501b8',
  '一支筆市場遊戲-投影版.html': 'd338ebc282e5b73b5bed0dce94c63f3a72321cc397c1b7ecfa2a307092a453fa',
};
const checks = [];
const check = (name, ok) => { checks.push({name, ok}); assert.ok(ok, name); };
check('entry says current VM is R17', entry.includes('VM（R17）'));
check('entry links R17 checklist', entry.includes('R17逐項對照'));
check('entry links U01-U70 matrix', entry.includes('2026-09-18-U01-U70逐項對照.md'));
check('index links R17 checklist and matrix', index.includes('R17逐項對照') && index.includes('2026-09-18-U01-U70逐項對照.md'));
check('current checklist heading is R17', checklist.startsWith('# 9月20日課程｜完整問題清單逐項落地（R17）'));
check('matrix has exactly U01-U70', [...matrix.matchAll(/^\| U(\d{2})\|/gm)].map(m=>m[1]).join(',') === Array.from({length:70},(_,i)=>String(i+1).padStart(2,'0')).join(','));
check('matrix records the five open boundaries', ['研究門檻','真人彩排','場地投影','手機／跨帳號','研究覆蓋'].every(s=>matrix.includes(s)));
check('current docs do not retain stale version labels', ![entry,index,checklist,receipt].some(s=>s.includes('R14逐項對照') || s.includes('VM（R15）') || s.includes('本機 R15 檔案')));
check('current receipt carries exact local hashes', Object.entries(expected).every(([file,hash]) => crypto.createHash('sha256').update(fs.readFileSync(path.join(root,file))).digest('hex') === hash && receipt.includes(hash)));
check('final audit links current matrix', audit.includes('U01–U70') || audit.includes('U01-U70'));
check('live mobile receipt records six HTTP 200 routes', mobile.includes('390×844') && (mobile.match(/\| `[^`]+\.html` \| 200 \|/g) || []).length === 6);
console.log(JSON.stringify({result:'PASS', checks: checks.length, current_release:'R17', matrix:'U01-U70', open_boundaries:['research-40-50','human-rehearsal','projector','real-mobile-device','cross-account-viewer']}, null, 2));
