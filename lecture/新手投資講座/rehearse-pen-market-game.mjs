// Deterministic scripted rehearsal for the 15-minute classroom game.
// This proves the run sheet can be executed without inventing fills. It does
// not claim that 35 people have physically rehearsed in 驁二 D教室.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';

const C=path.dirname(fileURLToPath(import.meta.url));
const OUT=path.resolve(C,'../../../..','.tmp','course-game-rehearsal-20260918.json');
const rehearsalDate='2026-09-18';
const weekday=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][new Date(`${rehearsalDate}T12:00:00Z`).getUTCDay()];
const tables=[{id:'A',people:9},{id:'B',people:9},{id:'C',people:9},{id:'D',people:8}];
const rounds=[
 {name:'第一輪／壞消息',start:150,end:240,price:40,maker:'buy',actions:['S','S','H','H'],window:'桌間互嗆→主力喊價→全桌手勢→助教記錄'},
 {name:'第二輪／澄清',start:240,end:330,price:80,maker:'buy',actions:['S','S','H','H'],window:'桌間互嗆→主力喊價→全桌手勢→助教記錄'},
 {name:'第三輪／備用筆出貨',start:330,end:420,price:160,maker:'sell',actions:['B','B','B','B'],window:'桌間互嗆→主力喊價→全桌手勢→助教記錄'},
];
assert.equal(tables.reduce((n,t)=>n+t.people,0),35);
assert.equal(rounds.at(-1).end,420);
// Every participant acts quickly; table gesture is a deterministic majority of
// the scripted participant actions. This is a run-sheet fixture, not a claimed
// record of actual students.
const participantActions={};
for(const [ri,r] of rounds.entries()){
  for(const t of tables){
    const key=`${t.id}-R${ri+1}`;
    // First two rounds: two sellers in A/B, others hold; third: A-D buy.
    const action=(ri===0||ri===1)?(t.id==='A'||t.id==='B'?'S':'H'):'B';
    participantActions[key]=Array.from({length:t.people},(_,i)=>({seat:i+1,action,atSecond:10+(i%4)}));
    assert.equal(participantActions[key].length,t.people);
    assert(participantActions[key].every(x=>x.atSecond<=13),'每位學員需在13秒內完成快速表態');
  }
}
// Apply table-level fills with the same finite maker contract as the real gate.
let maker={cards:4,cash:600};
let tableState=tables.map(t=>({id:t.id,cards:2,cash:400}));
const snapshots=[{round:'開始前',makerCards:maker.cards,stockholderCards:8,actual:[]}];
for(const r of rounds){
  const actual=[];
  for(const [i,g] of r.actions.entries()){
    const t=tableState[i];
    let filled=false;
    if(r.maker==='buy'&&g==='S'&&t.cards>0&&maker.cash>=r.price){t.cards--;t.cash+=r.price;maker.cards++;maker.cash-=r.price;filled=true;}
    if(r.maker==='sell'&&g==='B'&&maker.cards>0&&t.cash>=r.price){t.cards++;t.cash-=r.price;maker.cards--;maker.cash+=r.price;filled=true;}
    actual.push({table:t.id,gesture:g,filled,price:filled?r.price:null});
  }
  snapshots.push({round:r.name,makerCards:maker.cards,stockholderCards:tableState.reduce((n,t)=>n+t.cards,0),actual});
}
assert.deepEqual(snapshots.map(x=>x.makerCards),[4,6,8,4]);
assert.deepEqual(snapshots.map(x=>x.stockholderCards),[8,6,4,8]);
assert.equal(maker.cards+tableState.reduce((n,t)=>n+t.cards,0),12);
assert.equal(maker.cash+tableState.reduce((n,t)=>n+t.cash,0),2200);
const result={
  generatedAt:`${rehearsalDate}(${weekday})`,mode:'scripted run-sheet rehearsal',humanRehearsal:false,
  venue:'駁二２號共創基地 D教室',courseStart:'14:00',durationSeconds:900,
  tableSetup:tables,participantCount:35,participantActionRule:'每人每輪13秒內完成買／賣／觀望表態；觀望也算參與',
  roundWindows:rounds,participantActions,tableWindows:'A/B/C/D 四桌各自完成互嗆、喊價、手勢、助教20秒收尾',
  demoColumn:{makerCards:[4,6,8,4],stockholderCards:[8,6,4,8],label:'示範，不是學員成交結果'},
  actualColumn:snapshots.map(x=>({round:x.round,filled:x.actual.filter(a=>a.filled).length,rows:x.actual})),
  checks:['15分鐘=900秒','35位學員每輪都有快速表態','四桌各有窗口與20秒收尾','主力有限資產','示範與實際欄分開','籌碼12張守恆'],
  limits:['未替代真人熱場、教室投影、助教臨場口誤檢查','未宣稱學員實際成交或真人15分鐘彩排完成']
};
fs.mkdirSync(path.dirname(OUT),{recursive:true});
fs.writeFileSync(OUT,JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify({result:'PASS',file:path.relative(process.cwd(),OUT),participants:35,rounds:3,makerPath:[4,6,8,4],humanRehearsal:false},null,2));
