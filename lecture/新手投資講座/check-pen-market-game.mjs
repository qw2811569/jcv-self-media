// Current story-game contract: individual gestures, two teachers, and a live
// settlement price entered by staff after the room shows its choices.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';

const read = p => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const compact = value => String(value).replace(/\s+/g, ' ').trim();

export function validateStoryGame(d) {
  assert.equal(d.version, '2026-09-20-five-rounds');
  assert.match(d.premise, /虛構|教學情境/);
  assert.deepEqual(d.rules.map(x => x.id), ['rule-roles', 'rule-play'], 'exactly two ordered audience rule pages');
  assert.equal(d.rounds.length, 5, 'five news rounds');
  for (const section of [...d.rules, ...d.rounds, d.reveal, d.closing]) {
    assert.ok(section && typeof section.title === 'string' && section.title.trim(), 'every projected section needs a title');
    assert.ok(Array.isArray(section.lines) && section.lines.length > 0 && section.lines.every(Boolean), `${section.title} needs visible lines`);
  }

  const rules = d.rules.flatMap(r => r.lines).join(' ');
  for (const choice of ['買', '賣', '觀望']) assert.ok(rules.includes(choice), `missing audience choice ${choice}`);
  assert.match(rules, /老師甲是主力，老師乙發新聞/);
  assert.match(rules, /每人最多持一單位/);
  assert.match(rules, /四次動作/);
  assert.doesNotMatch(rules, /分組|分桌|四桌|一隊|點數|倒數|最低人數|固定人數/);
  assert.ok(d.rounds.every(x => x.price === '以平板顯示的現場交易價為準'), 'static game guide must not prescribe a settlement price path');
  assert.equal(d.rounds[0].teacher.includes('現場填寫成交價'), true);

  const visible = [...d.rules, ...d.rounds, d.reveal, d.closing].map(s => `${s.title} ${s.lines.join(' ')}`).join(' ');
  assert.doesNotMatch(visible, /互嗆|吐槽|陷害|點數|分組|分桌/, 'facilitation directions stay off projection');
  const notes = d.teacherNotes.join(' ');
  assert.match(notes, /不到20人、人數浮動/);
  assert.match(notes, /紙卡，不用手機/);
  assert.match(notes, /先買才能賣/);
  assert.match(d.reveal.lines.join(' '), /已選與未選/);
  return {rules: 2, news: 5, priceRule: 'live_settlement_entered_by_staff'};
}

function assertLiveProjection(html, file) {
  assert.match(html, /fetch\(\s*['"]\/api\/pen-game\/state/);
  assert.match(html, /phase==='ready'/);
  assert.match(html, /phase==='revealed'/);
  for (const marker of ['五輪消息','四次機會','api/pen-game/state','revealedRounds','settlementPrice','chosen.factors','unchosen.factors','買 👍','賣 👎','觀望 ✋'])
    assert.ok(html.includes(marker), `${file} missing live game marker: ${marker}`);
  assert.doesNotMatch(html, /四桌各一隊|9／9／9／8人|計算點數|三則新聞|初始：甲 3/);
}

function assertTabletController(html, file) {
  for (const marker of [
    'data-choice="good"',
    'data-choice="bad"',
    'choice-factor',
    'right:14px',
    'top:10px',
    "o[k+'Factors']",
    'openingPrice',
    'settlementPrice',
    "act('setOpeningPrice'",
    "act('settle'",
  ]) assert.ok(html.includes(marker), `${file} missing tablet-control marker: ${marker}`);
  assert.doesNotMatch(html, /password|passcode|control code|bearer|authorization/i, 'the two teachers share the tablet without a control code');
}

export function checkCurrentGame() {
  const live = JSON.parse(read('./game-live/rounds.json'));
  assert.equal(live.schema, 'pen-market-rounds/1');
  assert.equal(live.rounds.length, 5);
  const d = {
    version: '2026-09-20-five-rounds',
    premise: live.disclaimer,
    rules: [
      {id:'rule-roles', title:'你就是股民，只做一個選擇', lines:['買 👍　賣 👎　觀望 ✋','每人最多持一單位；先買，之後才能賣。買或賣扣一格，觀望不扣。','五輪最多四次動作；每人用紙卡記錄。']},
      {id:'rule-play', title:'老師選消息，最後才結算', lines:['老師甲是主力，老師乙發新聞；主持人帶流程，小幫手只切頁。','每輪從同一家公司的兩面消息選一面，先顯示上一輪價與消息。','學員記下當前價並做手勢；老師甲依買賣手勢決定報價，現場人員在平板填入成交價，確認後同步投影。']},
    ],
    rounds: live.rounds.map((r, i) => ({
      title: `第${r.round}輪：同一家公司的兩面消息`,
      price: '以平板顯示的現場交易價為準',
      lines: [`利多：${r.good}`, `利空：${r.bad}`],
      teacher: `老師選一面消息，學員先記當前價再做手勢；結算後由現場填寫成交價。`,
    })),
    reveal: {title:'第五輪後，翻開全部消息', lines:['逐輪翻開已選與未選的消息。','沒賣的股票按末價計算帳面損益；觀望不扣動作格。']},
    closing: {title:'接回真實市場', lines:['劇本價格不是新聞必然造成的走勢。','接著回到群創真實日K與成交量，核對價格、量和公告時間。']},
    teacherNotes: ['本場不到20人、人數浮動：全場直接玩，不分組、不設最低人數。每人拿紙卡，不用手機。','每人最多持一單位，先買才能賣；五輪最多四格動作，買或賣扣一格，觀望不扣。'],
  };
  const result = validateStoryGame(d);
  const liveProjection = read('./game-live/projection.html');
  assertLiveProjection(liveProjection, './game-live/projection.html');
  for (const file of ['./一支筆市場遊戲-投影版.html', './分享教材/pen-market-game.html']) {
    assert.equal(read(file), liveProjection, `${file} must be an exact copy of game-live/projection.html`);
  }
  const controller = read('./game-live/controller.html');
  assertTabletController(controller, './game-live/controller.html');
  assert.equal(read('./分享教材/pen-game-control.html'), controller, './分享教材/pen-game-control.html must be an exact copy of game-live/controller.html');
  const m = JSON.parse(read('./課堂主稿.json'));
  const gameSection = m.sections.find(section => section.id === 'game');
  const contract = gameSection?.gameContract;
  assert.equal(contract?.rounds, 5, 'machine-readable game contract must keep five rounds');
  assert.equal(contract?.maxActionsPerPlayer, 4, 'machine-readable game contract must keep four actions');
  assert.equal(contract?.initialPrice, 1000, 'machine-readable game contract must keep opening price 1000');
  assert.equal(contract?.priceRule, 'live_settlement_entered_by_staff', 'machine-readable game contract must use staff-entered settlement prices');
  assert.equal('pricePath' in (contract || {}), false, 'machine-readable game contract must not retain the retired fixed price path');
  assert.match(gameSection?.answer || '', /平板填入成交價/);
  assert.doesNotMatch(compact(`${gameSection?.answer || ''} ${gameSection?.stageHtml || ''} ${gameSection?.publicStageHtml || ''}`), /固定(?:結果|的新價|價格路徑)/, 'speaker and student copy must not resurrect a fixed price path');
  assert.equal(gameSection?.reviewSlide?.figure?.asset, 'game-four-stages-r74.png', 'game must hand off to the real Innolux candlestick chart');
  assert.match(compact(gameSection?.reviewSlide?.figure?.alt || ''), /群創.*真實日K.*低檔整理.*跌破收回.*突破上漲.*高檔換手.*5月11日.*財報公告/);
  assert.match(compact(gameSection?.reviewSlide?.figure?.caption || ''), /價格、成交量與公告時間可直接核對/);
  const classroom = read('./分享教材/classroom.html');
  const gameFrameAt = classroom.indexOf('title="股市小劇場：五輪即時遊戲"');
  const reviewTitleAt = classroom.indexOf('玩完了，回到一張真實的股票圖');
  const reviewAssetAt = classroom.indexOf('game-four-stages-r74.png');
  const nextTopicAt = classroom.indexOf('機器接手了其中一段工作');
  assert.ok(gameFrameAt >= 0 && reviewTitleAt > gameFrameAt && reviewAssetAt > reviewTitleAt && nextTopicAt > reviewAssetAt, 'classroom order must be game → real K-line review → AI topic');
  assert.equal(classroom.indexOf('玩完了，回到一張真實的股票圖', reviewTitleAt + 1), -1, 'real K-line review slide must appear exactly once');
  assert.equal(m.timing.reduce((n, t) => n + t.minutes, 0), 95);
  const minutes = s => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
  let end = 14 * 60;
  for (const row of m.timing) {
    const [a, b] = row.time.split('–').map(minutes);
    assert.equal(a, end);
    assert.equal(b - a, row.minutes);
    end = b;
  }
  assert.equal(end, 15 * 60 + 35);
  return {...result, frontend: 'live API projection', elapsedMinutes: 95, claim: 'current five-round rules, exact live-projection parity and printed reference schedule; no human rehearsal claim'};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify({result: 'PASS', ...checkCurrentGame()}, null, 2));
}
