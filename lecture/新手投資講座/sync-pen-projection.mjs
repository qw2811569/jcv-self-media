// The live frontend is canonical. Both lecture and podcast copies must be the
// exact game-live source; no second static projection may be generated.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
const source=path.join(import.meta.dirname,'game-live/projection.html');
const lectureTarget=path.join(import.meta.dirname,'一支筆市場遊戲-投影版.html');
const target=path.resolve(import.meta.dirname,'../../podcast/產業地圖/pen-market-game.html');
const content=fs.readFileSync(source);
assert(!content.toString().includes('PRIVATE-SPEAKER-NOTES'),'never project private teacher notes');
for(const marker of ['/api/pen-game/state','phase===\'revealed\'','五輪消息']) assert(content.toString().includes(marker),`expected live projection marker: ${marker}`);
if(process.argv.includes('--write')){fs.writeFileSync(lectureTarget,content);fs.writeFileSync(target,content);}
for(const file of [lectureTarget,target]){
 assert(fs.existsSync(file),`Run sync-pen-projection.mjs --write to build ${file}`);
 assert(content.equals(fs.readFileSync(file)),`Projection has drifted: ${file}`);
}
console.log(JSON.stringify({ok:true,source,lectureTarget,target,bytes:content.length,sha256:crypto.createHash('sha256').update(content).digest('hex')}));
