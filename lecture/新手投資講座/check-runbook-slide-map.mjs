// Verify the actual printed lecturer aid against the actual classroom DOM.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {verifyRunbookSlideEvidence} from './lib/runbook-slide-evidence.mjs';
const C=path.dirname(fileURLToPath(import.meta.url));
const result=verifyRunbookSlideEvidence({
  master:JSON.parse(fs.readFileSync(path.join(C,'課堂主稿.json'),'utf8')),
  deckHtml:fs.readFileSync(path.join(C,'分享教材/classroom.html'),'utf8'),
  printHtml:fs.readFileSync(path.join(C,'完整備課網站驗收/2026-09-20-逐段執行表-列印版.html'),'utf8'),
});
console.log(JSON.stringify(result,null,2));
