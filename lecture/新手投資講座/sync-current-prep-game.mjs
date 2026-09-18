// Keep the current private coach's game handout and projection tied to their sources.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {parse} from '../../node_modules/parse5/dist/index.js';

const dir=import.meta.dirname;
const target=path.join(dir,'assets/pen-game-resources.json');
const resources=JSON.parse(fs.readFileSync(target,'utf8'));
const markdown=fs.readFileSync(path.join(dir,'一支筆市場遊戲-15分鐘教案.md'),'utf8');
const projection=fs.readFileSync(path.join(dir,'一支筆市場遊戲-投影版.html'),'utf8');
const source=resources.game;
assert(projection.includes('四桌各一隊')&&projection.includes('9／9／9／8人'),'current projection must match the 35-person four-team plan');
const sha=crypto.createHash('sha256').update(markdown).digest('hex');
const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
function inline(s){
  return escape(s).replace(/\*\*([^*]+)\*\*/g,'<strong>$1</strong>').replace(/`([^`]+)`/g,'<code>$1</code>').replace(/\[([^\]]+)\]\(([^)]+)\)/g,(_,label,href)=>{
    if(/^https:\/\//.test(href))return `<a href="${href}" target="_blank" rel="noopener">${label}</a>`;
    if(href.includes('備課新版入口'))return `<a href="#overview">${label}</a>`;
    if(href.includes('投影版.html'))return `<a href="#seg-game">${label}</a>`;
    return label; // Historical local source names remain readable in the private handout.
  });
}
function render(md){
  const lines=md.trim().split('\n'),out=[];
  for(let i=0;i<lines.length;i++){
    const s=lines[i].trim();if(!s)continue;
    if(s.startsWith('|')){
      const rows=[];while(i<lines.length&&lines[i].trim().startsWith('|'))rows.push(lines[i++].trim());i--;
      out.push('<div class="tblscroll"><table>'+rows.filter(r=>!/^\|[\s:|\-]+\|$/.test(r)).map((r,n)=>'<tr>'+r.slice(1,-1).split('|').map(c=>`<${n?'td':'th'}>${inline(c.trim())}</${n?'td':'th'}>`).join('')+'</tr>').join('')+'</table></div>');continue;
    }
    if(/^#{1,4} /.test(s)){out.push('<h4>'+inline(s.replace(/^#+ /,''))+'</h4>');continue;}
    out.push('<p'+(s.startsWith('>')?' class="pen-handout-line"':'')+'>'+inline(s.replace(/^> ?/,'').replace(/^- /,'• '))+'</p>');
  }
  return out.join('\n');
}
const walk=n=>[n,...(n.childNodes||[]).flatMap(walk)];
const nodes=walk(parse(source,{sourceCodeLocationInfo:true}));
const byId=id=>{const n=nodes.find(n=>n.attrs?.some(a=>a.name==='id'&&a.value===id));assert(n?.sourceCodeLocation,`missing ${id}`);return n.sourceCodeLocation;};
const handout=`<details class="qa" id="pen-game-ops"><summary>完整遊戲教案與列印資料（講師／助教專用）</summary><div class="qa-body"><p>以下保留完整遊戲規則、台詞與印件。秘密卡分隊發放，結局由講師保管；投影請用上方「開啟遊戲投影」切換學員畫面。原90分鐘方案已移至歷史檔，本場依上方40＋35分鐘授課。</p><p class="note" style="overflow-wrap:anywhere">原教案 SHA-256：${sha}</p>${render(markdown)}</div></details>`;
const json=`<script type="application/json" id="pen-projection-html">${JSON.stringify(projection).replaceAll('<','\\u003c')}</script>`;
const edits=[{...byId('pen-game-ops'),value:handout}];
let next=source;for(const e of edits)next=next.slice(0,e.startOffset)+e.value+next.slice(e.endOffset);
next=next.replace(/此遊戲按15人、兩桌四小隊[\s\S]*?少於四隊」調整。/, '原始配置為15人兩桌四隊；35人四桌採A／B／C／D各9／9／9／8人，兩名助教各巡兩桌，仍只有四隊資產與報價。完整操作見下方教案的四桌擴充版。');
const projectionNodes=walk(parse(resources.projection,{sourceCodeLocationInfo:true}));
const island=projectionNodes.find(n=>n.attrs?.some(a=>a.name==='id'&&a.value==='pen-projection-html'));
assert(island?.sourceCodeLocation,'projection JSON island missing');
const loc=island.sourceCodeLocation;
const projectionNext=resources.projection.slice(0,loc.startOffset)+json+resources.projection.slice(loc.endOffset);
if(process.argv.includes('--write')){resources.game=next;resources.projection=projectionNext;fs.writeFileSync(target,JSON.stringify(resources,null,2)+'\n');}
else {assert.equal(source,next,'game resources differ from source; run sync-current-prep-game.mjs --write then build-course-materials.mjs');assert.equal(resources.projection,projectionNext,'projection differs from source');}
console.log(JSON.stringify({ok:true,mode:process.argv.includes('--write')?'write':'check',handout_sha256:sha,projection_sha256:crypto.createHash('sha256').update(projection).digest('hex'),scope:'current private coach source parity; not native publication or classroom rehearsal'}));
