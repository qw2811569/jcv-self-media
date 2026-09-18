// The lecture projection is canonical. The course copy is a generated static asset.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
const source=path.join(import.meta.dirname,'一支筆市場遊戲-投影版.html');
const target=path.resolve(import.meta.dirname,'../../podcast/產業地圖/pen-market-game.html');
const content=fs.readFileSync(source);
assert(!content.toString().includes('PRIVATE-SPEAKER-NOTES'),'never project private teacher notes');
for(const id of ['rule-roles','title-flow']) assert(content.toString().includes(`id="${id}"`),`expected public projection (missing ${id})`);
if(process.argv.includes('--write'))fs.writeFileSync(target,content);
assert(fs.existsSync(target),'Run sync-pen-projection.mjs --write to build public projection');
assert(content.equals(fs.readFileSync(target)),'Projection has drifted; edit the lecture source and rebuild');
console.log(JSON.stringify({ok:true,source,target,bytes:content.length,sha256:crypto.createHash('sha256').update(content).digest('hex')}));
