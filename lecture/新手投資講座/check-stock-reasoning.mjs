import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const C=path.dirname(fileURLToPath(import.meta.url));
const lesson=JSON.parse(fs.readFileSync(path.join(C,'課堂主稿.json'),'utf8'));
const card=lesson.extensions?.find(x=>x.id==='stock-reasoning');
if(!card) throw new Error('stock-reasoning extension missing');
const strip=s=>String(s).replace(/<[^>]*>/g,' ').replace(/&[^;]+;/g,' ').replace(/\s+/g,' ').trim();
const names=['緯創 3231','智邦 2345','奇鋐 3017','華邦電 2344','AES-KY 6781','聯茂 6213','光聖 6442'];
const blocks=String(card.html).split(/(?=<h4>)/).filter(x=>/<h4>/.test(x));
const headings=blocks.map(x=>strip(x.match(/<h4>[^<]*/)?.[0]||''));
if(blocks.length!==names.length) throw new Error(`stock reasoning blocks ${blocks.length} != ${names.length}`);
for(let i=0;i<names.length;i++){
 if(!headings[i].startsWith(names[i])) throw new Error(`block ${i+1} expected ${names[i]}, got ${headings[i]}`);
 const text=strip(blocks[i]);
 if(text.length<200) throw new Error(`${names[i]} long card is only ${text.length} chars; add the actual product/need/evidence/chip explanation`);
 for(const label of ['客戶：','產品：','需求：','籌碼：','失效條件：']) if(!text.includes(label)) throw new Error(`${names[i]} missing ${label}`);
 if(!/(獲利|價格)：/.test(text)) throw new Error(`${names[i]} missing 獲利／價格 checkpoint`);
}
if(!/長版/.test(strip(card.html))) throw new Error('card must identify itself as the long preparation/after-class version');
console.log(JSON.stringify({result:'PASS',blocks:blocks.length,minimum_chars:Math.min(...blocks.map(x=>strip(x).length)),maximum_chars:Math.max(...blocks.map(x=>strip(x).length)),contract:'7 named stocks; each >=200 chars; customer/product/need/profit-or-price/chips/failure-condition labels'}));
