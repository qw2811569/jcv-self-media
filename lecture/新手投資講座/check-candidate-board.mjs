import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const C=path.dirname(fileURLToPath(import.meta.url));
const lesson=JSON.parse(fs.readFileSync(path.join(C,'課堂主稿.json'),'utf8'));
const board=lesson.extensions?.find(x=>x.id==='candidate-board');
if(!board) throw new Error('candidate-board extension missing');
const strip=s=>String(s).replace(/<[^>]*>/g,' ').replace(/&[^;]+;/g,' ').replace(/\s+/g,' ').trim();
const html=String(board.html);
const text=strip(html);
const required=['緯創3231','技嘉2376','英業達2356','勤誠8210','創見2451','雙鴻3324','藥華藥6446','宏捷科8086'];
for(const name of required) if(!text.includes(name)) throw new Error(`candidate-board missing ${name}`);
for(const phrase of ['+47.05%','+23.97%','+64.03%','+15.38%','+24.72%','外部75／60.5','不能因營收大直接升級']) {
 if(!text.includes(phrase)) throw new Error(`candidate-board missing comparison evidence: ${phrase}`);
}
const firstTable=html.match(/<table>[\s\S]*?<\/table>/)?.[0]||'';
const rows=(firstTable.match(/<tr>/g)||[]).length-1;
if(rows!==8) throw new Error(`candidate-board expected 8 comparison rows in the first table, got ${rows}`);
console.log(JSON.stringify({result:'PASS',rows,required_companies:required.length,contract:'original A/B eight share one comparison table; unbridged targets stay labeled'}));
