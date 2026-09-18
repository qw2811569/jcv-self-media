import fs from 'node:fs';
import assert from 'node:assert/strict';
const d=JSON.parse(fs.readFileSync(new URL('./課堂主稿.json',import.meta.url),'utf8'));
const sectors=d.sections.find(x=>x.id==='sectors');
assert.ok(sectors,'sectors section missing');
assert.match(sectors.html,/最後30秒/,'產業段正文互動應為30秒');
assert.match(sectors.coach,/選擇問答0\.5分鐘/,'coach 應保留30秒等值的0.5分鐘');
assert.match(sectors.html,/吸籌與派籌看得見|30秒/,'正文須有可執行的短互動標記');
assert.match(sectors.html,/台上13分鐘只講五個畫面/,'產業段要把台上五個畫面與課後細節分開標示');
assert.match(sectors.coach,/台上只講五個畫面/,'產業段 coach 要有13分鐘五畫面控時卡');
assert.ok(sectors.coach.length<=1000,'產業段 coach 控時卡應短於1000字，避免把課後長文誤當台上逐字稿');
const strip=(html='')=>html.replace(/<[^>]+>/g,'').replace(/\s+/g,'');
const spoken=[];
for(const s of d.sections.filter(x=>x.id!=='game')){
  const raw=strip(s.html||'');
  const budget=s.minutes*280;
  if(raw.length>budget) assert.equal(typeof s.stageHtml,'string',`${s.id} 正文超過台上密度上限卻沒有 stageHtml`);
  if(typeof s.stageHtml==='string'){
    const chars=strip(s.stageHtml).length;
    assert.ok(chars<=budget,`${s.id} 台上口條密度過高：${chars}字/${s.minutes}分，必須切回課後細節`);
    spoken.push({id:s.id,chars,budget});
  }
}
assert.ok(spoken.some(x=>x.id==='sectors'),'產業段必須有可量測的台上口條 stageHtml');
assert.ok(spoken.some(x=>x.id==='chips'),'籌碼段必須有可量測的台上口條 stageHtml');
assert.ok(spoken.some(x=>x.id==='val-ps'),'PS段必須有可量測的台上口條 stageHtml');
console.log(JSON.stringify({result:'PASS',section:'timed-spoken-summaries',html_seconds:30,coach_minutes:0.5,spoken,claim:'source-level visible stage-card budget and interaction contract; full research details are intentionally collapsible and this is not a live rehearsal'},null,1));
