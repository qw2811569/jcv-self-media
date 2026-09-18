// Arithmetic gate for the 2026-09-17 rebuild of the pen market game.
// The old version matched four student teams against each other. This version
// has ONE counterparty: the lecturer playing 主力. Every table either trades
// with 主力 or does not trade at all, so what has to hold is different:
// conservation, a FINITE counterparty, "same direction means no trade", and
// the direction of 主力持倉 across the three scripted rounds (吸籌 then 派籌).
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const TABLES=4, CARDS_TOTAL=12;
const START={maker:{cards:4,cash:600},tables:Array.from({length:TABLES},()=>({cards:2,cash:400}))};
const clone=s=>({maker:{...s.maker},tables:s.tables.map(t=>({...t}))});

// One round. `side` is what 主力 does; `gestures` is what each table shows.
// Tables are served in the order given (the doc says "按舉手先後"), and the
// counterparty runs out: that is the whole point of printing its assets.
function round(state,side,price,gestures){
  assert.ok(['buy','sell'].includes(side));
  assert.equal(gestures.length,TABLES);
  const s=clone(state), fills=[];
  const cash0=state.maker.cash+state.tables.reduce((x,t)=>x+t.cash,0);
  const cards0=state.maker.cards+state.tables.reduce((x,t)=>x+t.cards,0);
  gestures.forEach((g,i)=>{
    assert.ok(['B','S','H'].includes(g));
    const t=s.tables[i];
    if(g==='H'){fills.push(null);return;}
    if(g===(side==='buy'?'B':'S')){fills.push(null);return;} // same direction as 主力 → no counterparty
    if(side==='buy'){
      if(t.cards<1||s.maker.cash<price||s.maker.cards>=CARDS_TOTAL){fills.push(null);return;}
      t.cards-=1;t.cash+=price;s.maker.cards+=1;s.maker.cash-=price;
    }else{
      if(s.maker.cards<1||t.cash<price){fills.push(null);return;}
      t.cards+=1;t.cash-=price;s.maker.cards-=1;s.maker.cash+=price;
    }
    fills.push({table:i,price,side:side==='buy'?'table_sold':'table_bought'});
  });
  const cards=s.maker.cards+s.tables.reduce((a,t)=>a+t.cards,0);
  const cash=s.maker.cash+s.tables.reduce((a,t)=>a+t.cash,0);
  assert.equal(cards,cards0,'cards are conserved');
  assert.equal(cash,cash0,'points are conserved');
  assert.ok(s.maker.cash>=0&&s.maker.cards>=0,'the counterparty never goes negative');
  assert.ok(s.tables.every(t=>t.cash>=0&&t.cards>=0),'no table goes negative');
  assert.ok(fills.filter(Boolean).length<=TABLES,'at most one fill per table per round');
  return {state:s,fills};
}
const settle=(t,payout)=>t.cash+t.cards*payout;

// --- same direction as 主力 never trades ---------------------------------
for(const [side,g] of [['buy','B'],['sell','S']])
  assert.equal(round(START,side,80,Array(TABLES).fill(g)).fills.filter(Boolean).length,0,'same direction = no counterparty');
// --- everybody watching is a legal outcome, and the maker does not move ---
const allHold=round(START,'buy',40,Array(TABLES).fill('H'));
assert.equal(allHold.fills.filter(Boolean).length,0);
assert.equal(allHold.state.maker.cards,4,'no fabricated fill when the room watches');
// --- the counterparty is finite: it cannot sell what it does not have ----
let drained=START;
drained=round(drained,'sell',160,['B','B','B','B']).state;
assert.equal(drained.maker.cards,0,'maker sold all four cards');
const afterDry=round(drained,'sell',160,['B','B','B','B']);
assert.equal(afterDry.fills.filter(Boolean).length,0,'"我沒貨了" — no fills once the maker is empty');
// --- and it cannot buy past its cash ------------------------------------
const poor={maker:{cards:4,cash:100},tables:START.tables.map(t=>({...t}))};
assert.equal(round(poor,'buy',80,['S','S','S','S']).fills.filter(Boolean).length,1,'600→100 points only funds one fill at 80');

// --- the scripted three rounds: 吸籌 then 派籌 ---------------------------
// Two tables follow the maker each round; this is the printed 示範 column.
// Printed demo: two tables sell to 主力 in each of the first two rounds,
// then all four buy from it on the good-news round.
const script=[['buy',40,['S','S','H','H']],['buy',80,['S','S','H','H']],['sell',160,['B','B','B','B']]];
let st=START; const path=[st.maker.cards];
for(const [side,price,g] of script){st=round(st,side,price,g).state;path.push(st.maker.cards);}
assert.deepEqual(path,[4,6,8,4],'printed demo column: maker position 4 → 6 → 8 → 4');
assert.deepEqual(st.tables.map(t=>t.cards).concat(st.maker.cards).reduce((a,b)=>a+b,0),CARDS_TOTAL);
assert.ok(path[1]>path[0]&&path[2]>path[1],'吸籌: maker position rises while the news is bad and the price is low');
assert.ok(path[3]<path[2],'派籌: maker position falls on the round with the best news');
const holdOnly=settle({cards:2,cash:400},40);
assert.equal(holdOnly,480,'the do-nothing benchmark is 2 cards × 40 + 400 points');
// Selling at 40/80 and buying back at 160 loses under BOTH settlements: that is
// sell-low-buy-high, not bad luck, and the debrief should say so.
assert.ok(settle(st.tables[0],40)<holdOnly&&settle(st.tables[0],160)<settle({cards:2,cash:400},160),'sell low then buy high loses under either settlement');
// Scenario luck is a separate claim and needs its own witness: one table sells
// twice and never buys back. Identical decisions, opposite verdict.
let alt=START;
for(const [side,price,g] of [['buy',40,['S','H','H','H']],['buy',80,['S','H','H','H']]]) alt=round(alt,side,price,g).state;
assert.deepEqual(alt.tables[0],{cards:0,cash:520});
assert.ok(settle(alt.tables[0],40)>holdOnly,'sold out before the drop: wins under the 40 settlement');
assert.ok(settle(alt.tables[0],160)<settle({cards:2,cash:400},160),'the SAME two decisions lose under the 160 settlement — the scoreboard is the scenario, not the player');
const bothPayouts=[40,160].map(p=>({payout:p,tables:st.tables.map(t=>settle(t,p)),maker:settle(st.maker,p)}));
for(const row of bothPayouts) assert.equal(row.tables.reduce((a,b)=>a+b,0)+row.maker,2200+CARDS_TOTAL*row.payout);

// --- the document must still say what this gate assumes ------------------
const document=process.argv[2] ?? new URL('./一支筆市場遊戲-15分鐘教案.md',import.meta.url);
const doc=readFileSync(document,'utf8');
for(const phrase of [
  '學員只有一個身份：股民',
  '取消 A 庫存商／B 經紀人／C 供應商／D 消息轉傳者這四種學員角色',
  '全場唯一的對手方',
  '9／9／9／8人',
  '不增加交易隊、卡數、現金或每輪成交上限',
  '吸籌，就是主力持倉增加',
  '派籌，就是主力持倉減少',
  '三輪的增減，不等於長期意圖的證明',
  '不編造成交',
  '觀望也是參與',
  '最佳查證',
  '不能倒推任何大戶賣出都是詐騙',
]) assert(doc.includes(phrase),`教案必須保留：${phrase}`);
// The retired merchant roles may only survive in the changelog section (§一).
// Everything from §二 onwards is the game as it will actually be run.
const afterChangelog=doc.slice(doc.indexOf('## 二、'));
assert(afterChangelog.length>1000,'§二 onwards must exist');
for(const gone of ['庫存商','經紀人','消息轉傳者','同價優先'])
  assert(!afterChangelog.includes(gone),`現行教案不得殘留舊機制：${gone}`);
// The retired props may only appear as things the lecturer must NOT print.
for(const prop of ['場控總帳','角色牌','秘密消息卡'])
  for(const m of afterChangelog.matchAll(new RegExp(`.{0,6}${prop}`,'g')))
    assert(/沒有|取消|不印|不用/.test(m[0]),`${prop} 只能以「沒有／取消」出現，實際出現於：${m[0]}`);
assert(doc.includes('主力（講師） | 4 張 | 600 點')||doc.includes('| 主力（講師） | 4 張 | 600 點 |'),'starting positions must match this gate');

const timeRows=[...doc.matchAll(/^\| (\d{2}):(\d{2})–(\d{2}):(\d{2}) \|/gm)];
assert(timeRows.length>0,'必須從實際教案讀到時程');
let end=0;
for(const [,h1,m1,h2,m2] of timeRows){
  const start=Number(h1)*60+Number(m1), next=Number(h2)*60+Number(m2);
  assert.equal(start,end,'時程應連續無重疊'); assert(next>start); end=next;
}
assert.equal(end,900,'教案時程應為 15 分鐘');

// --- the projection deck must carry the new frame ------------------------
const deck=readFileSync(new URL('./一支筆市場遊戲-投影版.html',import.meta.url),'utf8');
assert.equal((deck.match(/<section class="slide/g)||[]).length,15,'15 frames');
for(const id of ['rule-shares','rule-roles','rule-action','rule-payout','title-flow','title-chipchart','title-honest'])
  assert(deck.includes(`id="${id}"`),`投影缺少 ${id}`);
assert(deck.includes('吸籌＝主力持倉增加；派籌＝主力持倉減少'),'投影必須有籌碼流向標題');
assert(deck.includes('不是他們的成交結果'),'示範欄必須標示不是學員的成交結果');
const makerPrinted=path.join(' → ');
const crowdPrinted=path.map(n=>CARDS_TOTAL-n).join(' → ');
assert(deck.includes(makerPrinted),`投影示範欄的主力持倉必須是本 gate 算出的 ${makerPrinted}`);
// The 吸籌／派籌 picture is a picture of THESE numbers, not a hand-drawn shape:
// derive the polyline the chart must carry from the same simulated path. A
// chart that keeps its own coordinates would drift from the table beside it.
const chart=deck.slice(deck.indexOf('id="title-chipchart"'),deck.indexOf('id="title-honest"'));
const X=[100,290,480,660], Y=v=>360-v*25;
const makerPoly=path.map((v,i)=>`${X[i]},${Y(v)}`).join(' ');
const crowdPoly=path.map((v,i)=>`${X[i]},${Y(CARDS_TOTAL-v)}`).join(' ');
assert(chart.includes(makerPoly),`籌碼流向圖的主力折線必須是 ${makerPoly}`);
assert(chart.includes(crowdPoly),`籌碼流向圖的股民折線必須是 ${crowdPoly}`);
assert(chart.includes('吸籌：我的持倉一直增加')&&chart.includes('派籌：我的持倉減少'),'圖上要直接標吸籌與派籌，不要求學員先背名詞');
assert(chart.includes('不是他們的成交結果'),'折線圖同樣要標示範，不是他們的成交結果');
assert(deck.includes(crowdPrinted),`投影示範欄的股民持倉必須是 ${crowdPrinted}`);
assert(doc.includes(makerPrinted)&&doc.includes(crowdPrinted),'教案示範欄必須與投影、與本 gate 的算術一致');
assert(!/庫存商|經紀人|消息轉傳者|同價優先/.test(deck),'投影不得殘留四身分或同價優先序');
// 第十輪：本人要的「一句話干擾／陷害」原本只活在規則圖第 3 幕與教案的設計說明裡。
// check-shipped-materials 用 includes() 對整份投影比對那句話，所以那一張規則圖就
// 讓它通過了——三個真正在跑的輪次（title-3/4/5）與教案 §六 的主持腳本一個字都沒有。
// 字串在、體驗不在。所以改成位置型：每一輪自己的畫面與自己的腳本都要帶著那一拍。
{
 const frames=['title-3','title-4','title-5'];
 for(const id of frames){
  const start=deck.indexOf(`id="${id}"`);
  assert(start>0,`投影缺少輪次 ${id}`);
  const frame=deck.slice(start,deck.indexOf('</section>',start));
  assert(/20\s*秒互嗆/.test(frame),`${id} 這一輪的畫面上沒有 20 秒互嗆那一拍：規則圖寫過不算，主持人跑這一輪的時候看不到`);
  assert(/不改我的價|不改價/.test(frame)&&frame.includes('不進帳'),
   `${id} 的互嗆沒有寫明「不改價、不進帳」：干擾一旦被當成報價，單一對手方的守恆就不成立`);
  // 第十一輪：只寫「A點B」＝主持人指定、被點的桌閉嘴，那是排練不是互嗆。
  // 每一輪的畫面都要寫著「點名只是起手、被點的可以立刻回一句」。
  assert(/起手/.test(frame)&&/回一句/.test(frame),
   `${id} 的互嗆只寫了點名、沒寫「起手／被點的回一句」：那 20 秒會變成單向宣判，不是互嗆`);
 }
 // 教案 §六 三輪各自的腳本，同樣要帶。整份 doc 的 includes() 會被 §一、§二 的
 // 設計說明滿足，那兩節是「為什麼這樣設計」，不是「這一輪怎麼帶」。
 const six=doc.slice(doc.indexOf('## 六、'),doc.indexOf('## 七、'));
 assert(six.length>800,'§六 必須存在');
 const rounds=six.split(/^### /m).slice(1);
 assert.equal(rounds.length,3,'§六 應該剛好三輪');
 for(const r of rounds){
  assert(/20 秒桌間互嗆/.test(r),`§六 有一輪的主持腳本沒有 20 秒桌間互嗆：${r.slice(0,24)}`);
  // 第十一輪（Codex 第 2 點）：即興必須寫在每一輪自己的腳本裡。
  assert(/立刻回一句/.test(r),`§六 有一輪沒寫「被點的桌立刻回一句」：只有點名＝排練台詞，不是互相吐槽：${r.slice(0,24)}`);
  assert(/例句/.test(r),`§六 有一輪把示範句寫成台詞、沒標明是例句：${r.slice(0,24)}`);
  // 第十一輪（Codex 第 6 點）：20 秒收不掉就會吃掉喊價與成交的時間，
  // 而收尾的人是分桌老師，不是主持人——每一輪都要指名。
  assert(/分桌老師在 20 秒到點時一句話收尾/.test(r),`§六 有一輪沒寫「分桌老師在 20 秒到點時一句話收尾」：${r.slice(0,24)}`);
 }
 assert.equal((six.match(/20 秒桌間互嗆/g)||[]).length,3,'§六 三輪各一次');
 // 只數三輪自己的腳本：§六 開頭那行五拍也寫著同一句，整段 match 會數到 4，
 // 那等於允許『開頭寫了、某一輪沒寫』通過。
 assert.equal((rounds.join('').match(/分桌老師在 20 秒到點時一句話收尾/g)||[]).length,3,'§六 三輪各要有一次分桌老師收尾');
 // 五拍那一行也要寫著即興，否則主持人只會照各輪的例句念。
 assert(six.includes('點名只是起手，不是台詞'),'§六 開頭五拍沒有寫「點名只是起手，不是台詞」');
}
// W 底 must be the last frame, i.e. the extension, not the main course.
assert(deck.lastIndexOf('id="title-8"')>deck.lastIndexOf('id="title-9"'),'W 底必須排在產業銜接之後');
assert(deck.includes('30 秒延伸・時間不夠可跳過'),'W 底必須標示為延伸');

// --- the historical 90-minute course is unchanged ------------------------
const historicalDoc=readFileSync(new URL('./archive/舊教案/一支筆市場遊戲-原90分鐘接續方案.md',import.meta.url),'utf8');
const courseRows=[...historicalDoc.matchAll(/^\| (\d{2})–(\d{2}) \| [^\n]+ \| (\d+) \|$/gm)];
let courseEnd=0;
for(const [,start,finish,duration] of courseRows){
  assert.equal(Number(start),courseEnd); assert.equal(Number(finish)-Number(start),Number(duration)); courseEnd=Number(finish);
}
assert.equal(courseEnd,90);
const current=JSON.parse(readFileSync(new URL('./課堂主稿.json',import.meta.url),'utf8'));
assert.equal(current.sections.reduce((sum,s)=>sum+s.minutes,0),75);
assert.equal(current.timing.reduce((sum,t)=>sum+t.minutes,0),95);
assert.equal(current.sections.find(s=>s.id==='game').minutes,15);
// 第十一輪（Codex 第 4 點）：coach 編的是「兩格互動30秒」（那 45 秒就是從這裡借的），
// 主稿那一格卻還印著「1分鐘互動」。主持人照念的是主稿，所以那 45 秒其實沒有借到。
// 把兩邊綁起來：coach 一旦編了互動秒數，主稿的標籤就得是同一個數字。
for(const sec of current.sections){
  if(!sec.coach||!sec.html) continue;
  const budget=sec.coach.match(/互動(\d+)\s*(秒|分鐘)/);
  if(!budget) continue;
  const labels=[...sec.html.matchAll(/<b>(\d+)\s*(秒|分鐘)互動：<\/b>/g)];
  assert(labels.length>0,`section「${sec.id}」的 coach 編了互動預算（${budget[0]}），主稿卻沒有任何「N秒／N分鐘互動：」的標籤`);
  for(const l of labels)
    assert.equal(l[1]+l[2],budget[1]+budget[2],
      `section「${sec.id}」：coach 編的是${budget[1]}${budget[2]}，主稿那一格卻印「${l[1]}${l[2]}互動」——主持人照念的是主稿，不是 coach`);
}
// 第十一輪（Codex 第 7 點）：這裡原本是 `assert.equal(-12+3,-9); assert(-12<=-10 && -9>-10);`。
// 三個字面常數自己跟自己比，不讀任何檔案，改壞主稿的任何一個字都不會紅——
// 恆真的斷言不只是沒用，它還讓這一段看起來「算術有被檢查過」。刪掉，換成
// 全樹唯一一條真的在驗 timing[].time 的檢查（其他地方只 sum minutes，
// 時鐘字串漂掉沒有任何東西會響）。
{
 const hhmm=s=>{const [h,m]=s.split(':').map(Number); return h*60+m;};
 const fmt=v=>String(Math.floor(v/60)).padStart(2,'0')+':'+String(v%60).padStart(2,'0');
 let clock=null;
 for(const row of current.timing){
  const [a,b]=row.time.split('–');
  const start=hhmm(a), finish=hhmm(b);
  if(clock!==null) assert.equal(start,clock,`timing 時鐘不連續：「${row.title}」從 ${a} 起算，但前一列結束在 ${fmt(clock)}`);
  assert.equal(finish-start,row.minutes,`timing「${row.title}」的 ${row.time} 實際是 ${finish-start} 分鐘，minutes 卻寫 ${row.minutes}`);
  clock=finish;
 }
 assert.equal(hhmm(current.timing[0].time.split('–')[0]),14*60,'課程必須從 14:00 開始');
 assert.equal(clock,15*60+35,'奎叔這一段必須在 15:35 交接給分桌老師');
 const slots=new Set(current.timing.map(t=>t.time));
 for(const s of current.sections)
  assert(slots.has(s.time),`section「${s.id}」的時間 ${s.time} 不在 timing 表裡：投影頁眉與時程表會對不起來`);
}

console.log(JSON.stringify({
  result:'PASS',
  model:'single counterparty (lecturer as 主力); students are all 股民',
  conservation:{cards:CARDS_TOTAL,points:2200},
  maker_position_path:path,
  do_nothing_benchmark:holdOnly,
  settlements:bothPayouts,
  negative_controls:['same direction = no fill','maker out of cards = no fill','maker out of cash = one fill only','all hold = maker unchanged'],
  game_seconds_from_doc:end,
  interference_beat_in_each_round:{deck:['title-3','title-4','title-5'],lesson_plan:'§六 ×3'},
  historical_course_minutes:courseEnd,
  current_teaching_minutes:75,
  current_elapsed_minutes:95,
  document:String(document),
  claim:'arithmetic, documented schedule and deck contract only; no live playtest',
},null,1));
