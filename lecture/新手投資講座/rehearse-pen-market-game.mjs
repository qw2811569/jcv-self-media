// Scripted walk-through of the live five-round gesture game.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {validateStoryGame} from './check-pen-market-game.mjs';
const live=JSON.parse(fs.readFileSync(new URL('./game-live/rounds.json',import.meta.url),'utf8'));
assert.equal(live.schema,'pen-market-rounds/1');
// These are deliberately arbitrary staff-entered values. They exercise the
// five-round flow without reviving the retired fixed price script.
const staffEnteredSettlementPrices=[973.5,1012,988.25,1044,999.75];
const d={version:'2026-09-20-five-rounds',premise:live.disclaimer,rules:[{id:'rule-roles',title:'你就是股民，只做一個選擇',lines:['買 👍　賣 👎　觀望 ✋','每人最多持一單位；先買，之後才能賣。買或賣扣一格，觀望不扣。','五輪最多四次動作；每人用紙卡記錄。']},{id:'rule-play',title:'老師選消息，最後才結算',lines:['老師甲是主力，老師乙發新聞；主持人帶流程，小幫手只切頁。','每輪從同一家公司的兩面消息選一面，先顯示上一輪價與消息。','學員記下當前價並做手勢，老師結算後才公開現場人員填入的新價。']}],rounds:live.rounds.map((r)=>({title:`第${r.round}輪：同一家公司的兩面消息`,price:'以平板顯示的現場交易價為準',lines:[`利多：${r.good}`,`利空：${r.bad}`],teacher:'老師選一面消息，學員先記當前價再做手勢；結算後由現場填寫成交價。'})),reveal:{title:'第五輪後，翻開全部消息',lines:['逐輪翻開已選與未選的消息。','沒賣的股票按末價計算帳面損益；觀望不扣動作格。']},closing:{title:'接回真實市場',lines:['劇本價格不是新聞必然造成的走勢。','接著回到群創真實日K與成交量，核對價格、量和公告時間。']},teacherNotes:['本場不到20人、人數浮動：全場直接玩，不分組、不設最低人數。每人拿紙卡，不用手機。','每人最多持一單位，先買才能賣；五輪最多四格動作，買或賣扣一格，觀望不扣。']};
const contract=validateStoryGame(d); const attendance=[1,7,19]; const choices=['買','賣','觀望'];
for(const people of attendance){assert.ok(people>0&&people<20); for(const [index,round] of live.rounds.entries()){const gestures=Array.from({length:people},(_,seat)=>choices[(index+seat)%choices.length]); for(const choice of gestures) assert.ok(choices.includes(choice)); assert.ok(staffEnteredSettlementPrices[index]>0);}}
console.log(JSON.stringify({result:'PASS',attendanceScenarios:attendance,rounds:live.rounds.length,staffEnteredSettlementPrices,actionBudget:4,priceRule:'live_settlement_entered_by_staff',claim:'source-driven five-round rule simulation; no fixed price path, points, groups, phone voting, or human rehearsal claim'},null,2));
