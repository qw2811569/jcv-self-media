import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

import {
  bothMarketsAdvancingSharePct,
  evaluateHybridCarouselCopy,
  HYBRID_QUADRANT_SELECTION_CONTRACT,
  validateHybridQuadrantSelection,
} from './hybrid-quadrant-selection.mjs'

const PODCAST_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const POLICY_SOURCE = join(PODCAST_DIR, 'data/strategy-evaluation/research-mainline-shadow-policy-v1.json')
const ISSUANCE_SOURCE = join(PODCAST_DIR, 'ep50/research-mainline-shadow-issuance.json')
const UNIVERSE_SOURCE = join(PODCAST_DIR, 'ep50/research-mainline-candidate-universe-2026-08-30.json')

const sha256 = (raw) => createHash('sha256').update(raw).digest('hex')

function writeJson(path, value) {
  const raw = `${JSON.stringify(value, null, 2)}\n`
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, raw)
  return sha256(raw)
}

function fixture() {
  const podcastDir = mkdtempSync(join(tmpdir(), 'hybrid-quadrant-selection-'))
  const episodeDir = join(podcastDir, 'ep50')
  const policyRaw = readFileSync(POLICY_SOURCE)
  const issuanceRaw = readFileSync(ISSUANCE_SOURCE)
  const universeRaw = readFileSync(UNIVERSE_SOURCE)
  const issuance = JSON.parse(issuanceRaw)
  const q1Codes = issuance.calls
    .filter((call) => call.kind === 'STOCK')
    .map((call) => String(call.stock_id))
  assert.deepEqual(q1Codes, ['6223'], 'EP50 pilot fixture 應凍結旺矽一檔')

  const policyPath = join(podcastDir, 'data/strategy-evaluation/research-mainline-shadow-policy-v1.json')
  const issuancePath = join(episodeDir, 'research-mainline-shadow-issuance.json')
  const universePath = join(episodeDir, 'research-mainline-candidate-universe-2026-08-30.json')
  mkdirSync(dirname(policyPath), { recursive: true })
  mkdirSync(episodeDir, { recursive: true })
  writeFileSync(policyPath, policyRaw)
  writeFileSync(issuancePath, issuanceRaw)
  writeFileSync(universePath, universeRaw)

  const finalization = {
    contract_version: 'selected-prefix-finalization-v1',
    episode: 'ep50',
    selection_slot_date: '2026-08-28',
  }
  const finalizationSha = writeJson(join(episodeDir, 'selection-finalization.json'), finalization)
  const marketPackSha = writeJson(join(episodeDir, 'market-pack.json'), {
    schema_version: 'market-pack/v1',
    episode: 50,
    as_of: '2026-08-28',
    session_dates: ['2026-08-24', '2026-08-25', '2026-08-26', '2026-08-27', '2026-08-28'],
    rows: [
      { date: '2026-08-28', market: 'twse', breadth: { scope: 'ordinary_share', advancing: 361, universe_count: 1081 } },
      { date: '2026-08-28', market: 'tpex', breadth: { scope: 'ordinary_share', advancing: 350, universe_count: 887 } },
    ],
  })
  const scan = {
    metadata: { week_end: '2026-08-28(Fri)' },
    // 舊 scanner Q1 即使有名字，也不是新 Q1 的 nomination authority。
    main_ranking: [{ stock_id: '9999' }],
    expressed_ranking: [{ stock_id: '3374' }, { stock_id: '3406' }],
    flow_out_ranking: [{ stock_id: '6435' }, { stock_id: '6291' }],
    divergence_ranking: [{ stock_id: '6515' }, { stock_id: '5274' }],
  }
  const roster = {
    q1: q1Codes,
    q2: ['3374', '3406'],
    q3: ['6435', '6291'],
    q4: ['6515', '5274'],
  }
  const ranking = Object.entries(roster).flatMap(([quadrant, codes]) => (
    codes.map((code) => ({ code, quadrant: Number(quadrant.slice(1)) }))
  ))
  const authority = {
    contract_version: HYBRID_QUADRANT_SELECTION_CONTRACT,
    copy_bindings: {
      cover_kicker: {
        metric: 'both_markets_advancing_share_pct',
        value: 36.1,
      },
      cover_non_q1_count: {
        metric: 'hybrid_roster_non_q1_count',
        value: 6,
      },
      cover_q1_count: {
        metric: 'hybrid_roster_q1_count',
        value: 1,
      },
    },
    q1: {
      lane: 'research_mainline',
      capacity: 2,
      stock_ids: [...roster.q1],
      cash_slots: 1,
      issuance_ref: {
        path: 'ep50/research-mainline-shadow-issuance.json',
        sha256: sha256(issuanceRaw),
      },
      policy_ref: {
        path: 'data/strategy-evaluation/research-mainline-shadow-policy-v1.json',
        version: 'research-mainline-shadow-v1',
        sha256: sha256(policyRaw),
      },
    },
    q2_q4: {
      lane: 'formal_scanner',
      stock_ids_by_quadrant: {
        q2: [...roster.q2],
        q3: [...roster.q3],
        q4: [...roster.q4],
      },
      finalization_ref: {
        path: 'ep50/selection-finalization.json',
        sha256: finalizationSha,
      },
    },
  }
  const cardData = {
    hybrid_selection_authority: authority,
    ranking,
    matrix: ranking.map(({ code }) => ({ code })),
    empty_quadrants: [],
    generated_from: {
      'market-pack.json': marketPackSha,
      'research-mainline-shadow-issuance.json': authority.q1.issuance_ref.sha256,
      'research-mainline-shadow-policy-v1.json': authority.q1.policy_ref.sha256,
      'selection-finalization.json': authority.q2_q4.finalization_ref.sha256,
    },
  }
  return {
    podcastDir,
    episodeDir,
    cardData,
    scan,
    finalization,
    cleanup: () => rmSync(podcastDir, { recursive: true, force: true }),
  }
}

function validate(value) {
  return validateHybridQuadrantSelection({
    podcastDir: value.podcastDir,
    episodeDir: value.episodeDir,
    cardData: value.cardData,
    scan: value.scan,
    finalization: value.finalization,
  })
}

test('研究主線供給 Q1，舊 scanner Q1 有名字也不會滲入公開 roster', (t) => {
  const value = fixture()
  t.after(value.cleanup)
  const result = validate(value)
  assert.deepEqual(result.roster, {
    q1: ['6223'],
    q2: ['3374', '3406'],
    q3: ['6435', '6291'],
    q4: ['6515', '5274'],
  })
  assert.deepEqual(result.ranking_codes, ['6223', '3374', '3406', '6435', '6291', '6515', '5274'])
  assert.equal(result.q1_cash_slots, 1)
  assert.equal(result.candidate_universe_deep_dive_count, 4)
  assert.deepEqual(result.copy_bindings, value.cardData.hybrid_selection_authority.copy_bindings)
})

test('公開 Q1 偷換成 scanner 候選會 fail closed', (t) => {
  const value = fixture()
  t.after(value.cleanup)
  value.cardData.hybrid_selection_authority.q1.stock_ids = ['9999']
  value.cardData.ranking[0].code = '9999'
  value.cardData.matrix[0].code = '9999'
  assert.throws(() => validate(value), /Q1 不是 research issuance exact STOCK roster/u)
})

test('Q2 只要偏離 scanner finalized roster 就 fail closed', (t) => {
  const value = fixture()
  t.after(value.cleanup)
  value.cardData.hybrid_selection_authority.q2_q4.stock_ids_by_quadrant.q2[0] = '8888'
  value.cardData.ranking[1].code = '8888'
  value.cardData.matrix[1].code = '8888'
  assert.throws(() => validate(value), /q2 不是 current scanner finalized roster exact projection/u)
})

test('同一代號跨 Q1 與 Q2 重複會 fail closed', (t) => {
  const value = fixture()
  t.after(value.cleanup)
  value.scan.expressed_ranking[0].stock_id = '6223'
  value.cardData.hybrid_selection_authority.q2_q4.stock_ids_by_quadrant.q2[0] = '6223'
  value.cardData.ranking[1].code = '6223'
  value.cardData.matrix[1].code = '6223'
  assert.throws(() => validate(value), /跨象限重複|重複代號/u)
})

test('cash_slots 沒精確表示 Q1 未用席次會 fail closed', (t) => {
  const value = fixture()
  t.after(value.cleanup)
  value.cardData.hybrid_selection_authority.q1.cash_slots = 0
  assert.throws(() => validate(value), /cash_slots 沒有精確表示未用席次/u)
})

test('封面 numeric binding 不能把兩市廣度或 roster 數改成自洽假數字', (t) => {
  const value = fixture()
  t.after(value.cleanup)
  value.cardData.hybrid_selection_authority.copy_bindings.cover_kicker.value = 9
  assert.throws(() => validate(value), /cover_kicker 數字 binding 不是 current source exact projection/u)

  value.cardData.hybrid_selection_authority.copy_bindings.cover_kicker.value = 36.1
  value.cardData.hybrid_selection_authority.copy_bindings.cover_non_q1_count.value = 9
  assert.throws(() => validate(value), /cover_non_q1_count 數字 binding 不是 current source exact projection/u)

  value.cardData.hybrid_selection_authority.copy_bindings.cover_non_q1_count.value = 6
  value.cardData.hybrid_selection_authority.copy_bindings.cover_q1_count.value = 9
  assert.throws(() => validate(value), /cover_q1_count 數字 binding 不是 current source exact projection/u)
})

test('兩市廣度只接受 canonical market-pack 日期、母體與數字型別', () => {
  const base = {
    schema_version: 'market-pack/v1',
    episode: 50,
    as_of: '2026-08-28',
    session_dates: ['2026-08-28'],
    rows: [
      { date: '2026-08-28', market: 'twse', breadth: { scope: 'ordinary_share', advancing: 361, universe_count: 1081 } },
      { date: '2026-08-28', market: 'tpex', breadth: { scope: 'ordinary_share', advancing: 350, universe_count: 887 } },
    ],
  }
  assert.equal(bothMarketsAdvancingSharePct(base, { episode: 50, asOf: '2026-08-28' }), 36.1)
  for (const [label, mutate, pattern] of [
    ['schema', (value) => { value.schema_version = 'wrong' }, /schema_version/u],
    ['episode', (value) => { value.episode = 49 }, /episode=49/u],
    ['as_of', (value) => { value.as_of = '2026-08-27' }, /as_of=2026-08-27/u],
    ['session tail', (value) => { value.session_dates = ['2026-08-27'] }, /session_dates/u],
    ['duplicate row', (value) => { value.rows.push(structuredClone(value.rows[0])) }, /精確有 twse／tpex 兩列/u],
    ['string advancing', (value) => { value.rows[0].breadth.advancing = '361' }, /廣度數字不合法/u],
    ['invalid universe', (value) => { value.rows[1].breadth.universe_count = 0 }, /廣度數字不合法/u],
  ]) {
    const value = structuredClone(base)
    mutate(value)
    assert.throws(
      () => bothMarketsAdvancingSharePct(value, { episode: 50, asOf: '2026-08-28' }),
      pattern,
      label,
    )
  }
})

test('validator 拒絕錯星期與被改過但未重綁 hash 的 market-pack', (t) => {
  const wrongWeekday = fixture()
  t.after(wrongWeekday.cleanup)
  wrongWeekday.scan.metadata.week_end = '2026-08-28(Thu)'
  assert.throws(() => validate(wrongWeekday), /日期／星期不一致/u)

  const drifted = fixture()
  t.after(drifted.cleanup)
  const packPath = join(drifted.episodeDir, 'market-pack.json')
  const pack = JSON.parse(readFileSync(packPath, 'utf8'))
  pack.rows[0].breadth.unchanged = 1
  writeJson(packPath, pack)
  assert.throws(() => validate(drifted), /generated_from 沒有 pin current market-pack\.json/u)
})

test('週五雙市場已驗休市才准用前一交易日 market-pack；不得任意提前行情截點', (t) => {
  const value = fixture()
  t.after(value.cleanup)
  const marketPack = {
    schema_version: 'market-pack/v1',
    episode: 50,
    as_of: '2026-09-24',
    session_dates: ['2026-09-21', '2026-09-22', '2026-09-23', '2026-09-24'],
    rows: [
      { date: '2026-09-24', market: 'twse', breadth: { scope: 'ordinary_share', advancing: 361, universe_count: 1081 } },
      { date: '2026-09-24', market: 'tpex', breadth: { scope: 'ordinary_share', advancing: 350, universe_count: 887 } },
    ],
  }
  value.cardData.generated_from['market-pack.json'] = writeJson(join(value.episodeDir, 'market-pack.json'), marketPack)
  value.scan.metadata.week_end = '2026-09-25(Fri)'
  value.scan.metadata.market_as_of_date = '2026-09-24'
  assert.doesNotThrow(() => validate(value))
  value.scan.metadata.market_as_of_date = '2026-09-23'
  assert.throws(() => validate(value), /不是 2026-09-25 已驗雙市場休市的最後完整交易日/u)
  value.scan.metadata.market_as_of_date = '2026-09-24'
  value.scan.metadata.week_end = '2026-09-18(Fri)'
  assert.throws(() => validate(value), /不是 2026-09-18 已驗雙市場休市的最後完整交易日/u)
})

test('封面與四格的公開 roster 數必須等於已驗 source binding', () => {
  const copyBindings = {
    cover_kicker: { metric: 'both_markets_advancing_share_pct', value: 36.1 },
    cover_non_q1_count: { metric: 'hybrid_roster_non_q1_count', value: 6 },
    cover_q1_count: { metric: 'hybrid_roster_q1_count', value: 1 },
  }
  const currentCopy = {
    coverKicker: '兩市僅 36% 上漲之後',
    coverSub: '下週 7 檔，埋伏 1 檔；其餘 6 檔看發動與風險。',
    matrixTitle: '下週 7 檔籌碼',
    matrixNote: '① 1 檔・② 2 檔・③ 2 檔・④ 2 檔',
    matrixFootCountsText: '① 1 · ② 2 · ③ 2 · ④ 2',
    matrixVisibleText: '下週 7 檔籌碼 ① 1 檔・② 2 檔・③ 2 檔・④ 2 檔 ① 1 · ② 2 · ③ 2 · ④ 2',
    rankingTitle: '埋伏格 1 檔',
    rankingVisibleText: '埋伏格 1 檔 ① 埋伏股 ② 法人買＋價已噴 ③ 雙賣 ④ 對做 觀察名單 ① 1 檔・② 2 檔・③ 2 檔・④ 2 檔',
    quadrantCounts: [1, 2, 2, 2],
    quadrantTotal: 7,
    copyBindings,
  }
  assert.deepEqual(evaluateHybridCarouselCopy({
    ...currentCopy,
  }), [])
  assert.match(evaluateHybridCarouselCopy({
    ...currentCopy,
    coverKicker: '兩市僅 35% 上漲之後',
  }).join('\n'), /兩市廣度四捨五入值 36%/u)
  assert.match(evaluateHybridCarouselCopy({
    ...currentCopy,
    coverSub: '下週 7 檔，埋伏 1 檔；其餘 9 檔看發動與風險。',
  }).join('\n'), /其餘 N 檔.*非 Q1 roster 數 6/u)
  assert.match(evaluateHybridCarouselCopy({
    ...currentCopy,
    coverSub: '下週 7 檔，埋伏 9 檔；其餘 6 檔看發動與風險。',
  }).join('\n'), /埋伏 N 檔.*Q1 roster 數 1/u)
  assert.match(evaluateHybridCarouselCopy({
    ...currentCopy,
    matrixNote: '① 9 檔・② 2 檔・③ 2 檔・④ 2 檔',
  }).join('\n'), /卡③.*① N 檔.*Q1 roster 數 1/u)
  assert.match(evaluateHybridCarouselCopy({
    ...currentCopy,
    rankingTitle: '埋伏格 9 檔',
  }).join('\n'), /卡④.*埋伏格 N 檔.*Q1 roster 數 1/u)
  assert.match(evaluateHybridCarouselCopy({
    ...currentCopy,
    matrixTitle: '下週 9 檔籌碼',
  }).join('\n'), /卡③標題.*四格 q-stock 總數 7/u)
  assert.match(evaluateHybridCarouselCopy({
    ...currentCopy,
    matrixVisibleText: currentCopy.matrixVisibleText.replace('② 2 檔', '② 9 檔'),
  }).join('\n'), /卡③象限數字 ② 9.*q-stock 數 2/u)
  assert.match(evaluateHybridCarouselCopy({
    ...currentCopy,
    matrixVisibleText: currentCopy.matrixVisibleText.replace('① 1 ·', '① 9 ·'),
  }).join('\n'), /卡③象限數字 ① 9.*q-stock 數 1/u)
  assert.match(evaluateHybridCarouselCopy({
    ...currentCopy,
    matrixFootCountsText: '① 9 席、② 2 · ③ 2 · ④ 2',
  }).join('\n'), /卡③頁腳數字帶象限數字 ① 9.*q-stock 數 1/u)
  assert.match(evaluateHybridCarouselCopy({
    ...currentCopy,
    matrixFootCountsText: '',
  }).join('\n'), /卡③頁腳數字帶 必須完整且依序宣告 ①②③④/u)
  assert.match(evaluateHybridCarouselCopy({
    ...currentCopy,
    rankingVisibleText: currentCopy.rankingVisibleText.replace('觀察名單 ① 1 檔', '觀察名單 ① 9 檔'),
  }).join('\n'), /卡④象限數字 ① 9.*q-stock 數 1/u)
})

test('封面「兩市 N% 上漲」允許中性措辭（僅字可選），數字仍須 exact 綁定', () => {
  const copyBindings = {
    cover_kicker: { metric: 'both_markets_advancing_share_pct', value: 65.4 },
    cover_non_q1_count: { metric: 'hybrid_roster_non_q1_count', value: 6 },
    cover_q1_count: { metric: 'hybrid_roster_q1_count', value: 1 },
  }
  const currentCopy = {
    coverKicker: '兩市 65% 上漲之後',
    coverSub: '下週 7 檔，埋伏 1 檔；其餘 6 檔看發動與風險。',
    matrixTitle: '下週 7 檔籌碼',
    matrixNote: '① 1 檔・② 2 檔・③ 2 檔・④ 2 檔',
    matrixFootCountsText: '① 1 · ② 2 · ③ 2 · ④ 2',
    matrixVisibleText: '下週 7 檔籌碼 ① 1 檔・② 2 檔・③ 2 檔・④ 2 檔 ① 1 · ② 2 · ③ 2 · ④ 2',
    rankingTitle: '埋伏格 1 檔',
    rankingVisibleText: '埋伏格 1 檔 ① 埋伏股 ② 法人買＋價已噴 ③ 雙賣 ④ 對做 觀察名單 ① 1 檔・② 2 檔・③ 2 檔・④ 2 檔',
    quadrantCounts: [1, 2, 2, 2],
    quadrantTotal: 7,
    copyBindings,
  }
  // 中性措辭（無「僅」）+ 正確數字：通過
  assert.deepEqual(evaluateHybridCarouselCopy({ ...currentCopy }), [])
  // 舊句式（有「僅」）+ 正確數字：仍通過，不回歸
  assert.deepEqual(evaluateHybridCarouselCopy({
    ...currentCopy,
    coverKicker: '兩市僅 65% 上漲之後',
  }), [])
  // 數字錯：不論有無「僅」都要紅
  assert.deepEqual(evaluateHybridCarouselCopy({
    ...currentCopy,
    coverKicker: '兩市僅 65% 個股上漲之後',
  }), [])
  assert.match(evaluateHybridCarouselCopy({
    ...currentCopy,
    coverKicker: '兩市僅 64% 個股上漲之後',
  }).join('\n'), /兩市廣度四捨五入值 65%/u)
  assert.match(evaluateHybridCarouselCopy({
    ...currentCopy,
    coverKicker: '兩市 64% 上漲之後',
  }).join('\n'), /兩市廣度四捨五入值 65%/u)
  assert.match(evaluateHybridCarouselCopy({
    ...currentCopy,
    coverKicker: '兩市僅 64% 上漲之後',
  }).join('\n'), /兩市廣度四捨五入值 65%/u)
  // 數字缺席：紅
  assert.match(evaluateHybridCarouselCopy({
    ...currentCopy,
    coverKicker: '兩市上漲之後',
  }).join('\n'), /兩市廣度四捨五入值 65%/u)
})

test('已驗 MISSED_ISSUANCE 的空 Q1 只能明寫未發行，Q2–Q4 數量仍逐格核對', () => {
  const copy = {
    coverKicker: '兩市 39% 上漲之後',
    coverSub: '下週 5 檔看發動與風險；埋伏格本週未發行。',
    matrixTitle: '下週 5 檔籌碼',
    matrixNote: '① 未發行・② 1 檔・③ 2 檔・④ 2 檔',
    matrixFootCountsText: '① 未發行 · ② 1 · ③ 2 · ④ 2',
    matrixVisibleText: '① 未發行・② 1 檔・③ 2 檔・④ 2 檔',
    rankingTitle: '埋伏格 本週未發行',
    rankingVisibleText: '埋伏格 本週未發行 ② 1 檔 ③ 2 檔 ④ 2 檔',
    forwardRenderedText: '下週 5 檔看發動與風險；埋伏格本週未發行。① 未發行・② 1 檔',
    q1QuadrantText: '① 埋伏股 值得埋伏',
    quadrantCounts: [0, 1, 2, 2],
    quadrantTotal: 5,
    copyBindings: {
      cover_kicker: { metric: 'both_markets_advancing_share_pct', value: 39.3 },
      cover_non_q1_count: { metric: 'hybrid_roster_non_q1_count', value: 5 },
      cover_q1_count: { metric: 'hybrid_roster_q1_count', value: 0 },
    },
    q1ProcessState: 'MISSED_ISSUANCE',
  }
  assert.deepEqual(evaluateHybridCarouselCopy(copy), [])
  assert.match(evaluateHybridCarouselCopy({ ...copy, coverSub: '下週 5 檔，埋伏 0 檔' }).join('\n'), /埋伏 N 檔/u)
  assert.match(evaluateHybridCarouselCopy({ ...copy, matrixNote: '① 0 檔・② 1 檔・③ 2 檔・④ 2 檔' }).join('\n'), /Q1 漏發只能寫/u)
  assert.match(evaluateHybridCarouselCopy({ ...copy, matrixFootCountsText: '① 未發行 · ② 1 · ③ 3 · ④ 2' }).join('\n'), /象限數字 ③ 3/u)
  assert.match(evaluateHybridCarouselCopy({ ...copy, rankingTitle: '埋伏格 0 檔' }).join('\n'), /埋伏格 N 檔/u)
  assert.match(evaluateHybridCarouselCopy({ ...copy,
    forwardRenderedText: `${copy.forwardRenderedText} 另一角落寫埋伏 0 檔`,
  }).join('\n'), /前瞻卡面不得在其他位置改稱 0 檔/u)
  assert.match(evaluateHybridCarouselCopy({ ...copy,
    q1QuadrantText: '① 埋伏股 值得埋伏 0 檔',
  }).join('\n'), /前瞻卡面不得在其他位置改稱 0 檔/u)
  for (const state of ['VOID_CALENDAR', 'VOID_SOURCE']) {
    assert.deepEqual(evaluateHybridCarouselCopy({ ...copy, q1ProcessState: state }), [])
    assert.match(evaluateHybridCarouselCopy({ ...copy, q1ProcessState: state,
      coverSub: '下週 5 檔，埋伏 0 檔',
    }).join('\n'), /埋伏 N 檔/u)
  }
  for (const state of ['MISSED_ISSUANCE', 'VOID_CALENDAR', 'VOID_SOURCE']) {
    for (const extra of ['① 0 檔', '①０檔', '埋伏格零檔', '埋伏 0 支', '埋伏格 0 支',
      '埋伏格：０席', '埋伏格：無', '兩席留現金', '空手', 'CASH']) {
      assert.match(evaluateHybridCarouselCopy({ ...copy, q1ProcessState: state,
        forwardRenderedText: `${copy.forwardRenderedText} ${extra}`,
      }).join('\n'), /前瞻卡面不得在其他位置改稱 0 檔/u)
    }
  }
  assert.match(evaluateHybridCarouselCopy({ ...copy,
    matrixVisibleText: `${copy.matrixVisibleText} 代表股（① 0 檔）`,
  }).join('\n'), /Q1 沒有 issuance/u)
})

// ---- 無 issuance 的 process terminal（MISSED_ISSUANCE）空 Q1 ----
// 這不是 CASH：CASH 是有 issuance 的主動決策；漏發只能由 index 已登記的 settlement 授權，Q1 必空。

const PROCESS_POLICY_REF = {
  path: 'data/strategy-evaluation/research-mainline-shadow-policy-v1.json',
  version: 'research-mainline-shadow-v1',
  sha256: sha256(readFileSync(POLICY_SOURCE)),
}

function processSettlementDoc(overrides = {}) {
  return {
    contract_version: 'research-mainline-shadow-settlement-v1',
    strategy_id: 'research-mainline-shadow-v1',
    episode: 'ep56',
    cohort_kind: 'WEEKLY',
    sequence: 1,
    settled_at: '2026-09-19T09:10:00.000Z',
    issuance_ref: null,
    price_evidence_ref: null,
    status: 'MISSED_ISSUANCE',
    window: null,
    results: [],
    reason: '2026-09-18(Fri) 未執行 research-mainline 發行 lane；2026-09-19(Sat) 依 policy v1 登記漏發，不補造 issuance。',
    source_refs: [],
    ...overrides,
  }
}

function processFixture({ settlement = processSettlementDoc(), indexEntry = null, writeIssuanceFile = false } = {}) {
  const podcastDir = mkdtempSync(join(tmpdir(), 'hybrid-process-terminal-'))
  const episodeDir = join(podcastDir, 'ep56')
  mkdirSync(episodeDir, { recursive: true })
  const policyPath = join(podcastDir, PROCESS_POLICY_REF.path)
  mkdirSync(dirname(policyPath), { recursive: true })
  writeFileSync(policyPath, readFileSync(POLICY_SOURCE))
  const settlementSha = writeJson(join(episodeDir, 'research-mainline-shadow-settlement.json'), settlement)
  const settlementRef = { path: 'ep56/research-mainline-shadow-settlement.json', sha256: settlementSha }
  if (writeIssuanceFile) writeJson(join(episodeDir, 'research-mainline-shadow-issuance.json'), { stub: true })
  writeJson(join(podcastDir, 'data/strategy-evaluation/research-mainline-shadow-index.json'), {
    contract_version: 'research-mainline-shadow-index-v1',
    strategy_id: 'research-mainline-shadow-v1',
    active_policy_ref: PROCESS_POLICY_REF,
    entries: [indexEntry ?? {
      episode: 'ep56',
      cohort_kind: 'WEEKLY',
      sequence: 1,
      selection_date: '2026-09-18',
      issuance_ref: null,
      settlement_ref: settlementRef,
    }],
    reviews: [],
  })
  const finalization = {
    contract_version: 'selected-prefix-finalization-v1',
    episode: 'ep56',
    selection_slot_date: '2026-09-18',
  }
  const finalizationSha = writeJson(join(episodeDir, 'selection-finalization.json'), finalization)
  const marketPackSha = writeJson(join(episodeDir, 'market-pack.json'), {
    schema_version: 'market-pack/v1',
    episode: 56,
    as_of: '2026-09-18',
    session_dates: ['2026-09-14', '2026-09-15', '2026-09-16', '2026-09-17', '2026-09-18'],
    rows: [
      { date: '2026-09-18', market: 'twse', breadth: { scope: 'ordinary_share', advancing: 800, universe_count: 1081 } },
      { date: '2026-09-18', market: 'tpex', breadth: { scope: 'ordinary_share', advancing: 700, universe_count: 887 } },
    ],
  })
  const scan = {
    metadata: { week_end: '2026-09-18(Fri)' },
    // scanner 仍有 Q1 名字，漏發週也不得滲入。
    main_ranking: [{ stock_id: '2454' }, { stock_id: '2330' }],
    expressed_ranking: [{ stock_id: '6147' }, { stock_id: '6620' }],
    flow_out_ranking: [{ stock_id: '3227' }, { stock_id: '3533' }],
    divergence_ranking: [{ stock_id: '2472' }, { stock_id: '6274' }],
  }
  const roster = { q1: [], q2: ['6147', '6620'], q3: ['3227', '3533'], q4: ['2472', '6274'] }
  const ranking = Object.entries(roster).flatMap(([quadrant, codes]) => (
    codes.map((code) => ({ code, quadrant: Number(quadrant.slice(1)) }))
  ))
  const authority = {
    contract_version: HYBRID_QUADRANT_SELECTION_CONTRACT,
    copy_bindings: {
      cover_kicker: { metric: 'both_markets_advancing_share_pct', value: 76.2 },
      cover_non_q1_count: { metric: 'hybrid_roster_non_q1_count', value: 6 },
      cover_q1_count: { metric: 'hybrid_roster_q1_count', value: 0 },
    },
    q1: {
      lane: 'research_mainline',
      capacity: 2,
      stock_ids: [],
      cash_slots: 2,
      issuance_ref: null,
      policy_ref: { ...PROCESS_POLICY_REF },
      process_settlement_ref: { ...settlementRef },
    },
    q2_q4: {
      lane: 'formal_scanner',
      stock_ids_by_quadrant: { q2: [...roster.q2], q3: [...roster.q3], q4: [...roster.q4] },
      finalization_ref: { path: 'ep56/selection-finalization.json', sha256: finalizationSha },
    },
  }
  const cardData = {
    hybrid_selection_authority: authority,
    ranking,
    matrix: ranking.map(({ code }) => ({ code })),
    empty_quadrants: [1],
    generated_from: {
      'market-pack.json': marketPackSha,
      'research-mainline-shadow-settlement.json': settlementSha,
      'research-mainline-shadow-policy-v1.json': PROCESS_POLICY_REF.sha256,
      'selection-finalization.json': finalizationSha,
    },
  }
  return {
    podcastDir,
    episodeDir,
    cardData,
    scan,
    finalization,
    settlementRef,
    cleanup: () => rmSync(podcastDir, { recursive: true, force: true }),
  }
}

test('index 已登記的 MISSED_ISSUANCE settlement 授權空 Q1，Q2–Q4 仍是 scanner exact roster', (t) => {
  const value = processFixture()
  t.after(value.cleanup)
  const result = validate(value)
  assert.equal(result.q1_authority, 'process_settlement')
  assert.equal(result.issuance, null)
  assert.equal(result.process_settlement.status, 'MISSED_ISSUANCE')
  assert.deepEqual(result.roster, { q1: [], q2: ['6147', '6620'], q3: ['3227', '3533'], q4: ['2472', '6274'] })
  assert.deepEqual(result.q1_stock_ids, [])
  assert.equal(result.q1_cash_slots, 2)
  assert.equal(result.candidate_universe_ref, null)
  assert.equal(result.copy_bindings.cover_q1_count.value, 0)
})

test('MISSED 週 Q1 塞任何代號（含 scanner main_ranking）都 fail closed', (t) => {
  const value = processFixture()
  t.after(value.cleanup)
  value.cardData.hybrid_selection_authority.q1.stock_ids = ['2454']
  value.cardData.hybrid_selection_authority.q1.cash_slots = 1
  value.cardData.hybrid_selection_authority.copy_bindings.cover_q1_count.value = 1
  value.cardData.ranking.unshift({ code: '2454', quadrant: 1 })
  value.cardData.matrix.unshift({ code: '2454' })
  value.cardData.empty_quadrants = []
  assert.throws(() => validate(value), /Q1 MISSED_ISSUANCE 不得有任何 stock_ids：card=2454/u)
})

test('settlement 檔不存在或 SHA 漂移都 fail closed', (t) => {
  const missing = processFixture()
  t.after(missing.cleanup)
  rmSync(join(missing.episodeDir, 'research-mainline-shadow-settlement.json'))
  assert.throws(() => validate(missing), /process_settlement_ref\.path 不存在/u)

  const drift = processFixture()
  t.after(drift.cleanup)
  writeFileSync(join(drift.episodeDir, 'research-mainline-shadow-settlement.json'), `${JSON.stringify(processSettlementDoc({ reason: '改過的理由' }), null, 2)}\n`)
  assert.throws(() => validate(drift), /process_settlement_ref\.sha256 與 current bytes 不一致/u)

  const forged = processFixture()
  t.after(forged.cleanup)
  forged.cardData.hybrid_selection_authority.q1.process_settlement_ref.sha256 = 'a'.repeat(64)
  assert.throws(() => validate(forged), /process_settlement_ref\.sha256 與 current bytes 不一致/u)
})

test('非 process terminal（CLOSED_CASH／CLOSED_POSITIONS）不得當漏發投影', (t) => {
  for (const status of ['CLOSED_CASH', 'CLOSED_POSITIONS']) {
    const value = processFixture({ settlement: processSettlementDoc({ status }) })
    t.after(value.cleanup)
    assert.throws(() => validate(value), /只接受 MISSED_ISSUANCE／VOID_CALENDAR／VOID_SOURCE，實際 CLOSED_/u)
  }
})

test('settlement 帶 issuance_ref 就不是漏發', (t) => {
  const value = processFixture({
    settlement: processSettlementDoc({ issuance_ref: { path: 'ep56/research-mainline-shadow-issuance.json', sha256: 'b'.repeat(64) } }),
  })
  t.after(value.cleanup)
  assert.throws(() => validate(value), /settlement\.issuance_ref 必須是 null/u)
})

test('settlement episode 或 sequence 與本集／index 不一致都 fail closed', (t) => {
  const wrongEpisode = processFixture({ settlement: processSettlementDoc({ episode: 'ep54' }) })
  t.after(wrongEpisode.cleanup)
  assert.throws(() => validate(wrongEpisode), /process settlement episode=ep54 不是 ep56/u)

  const wrongSequence = processFixture({ settlement: processSettlementDoc({ sequence: 3 }) })
  t.after(wrongSequence.cleanup)
  assert.throws(() => validate(wrongSequence), /sequence\/cohort 與 settlement 不一致：index=WEEKLY#1 settlement=WEEKLY#3/u)
})

test('index 未登記、登記成別的 settlement、或登記了 issuance 都 fail closed', (t) => {
  const unindexed = processFixture({
    indexEntry: {
      episode: 'ep54',
      cohort_kind: 'WEEKLY',
      sequence: 1,
      selection_date: '2026-09-11',
      issuance_ref: null,
      settlement_ref: { path: 'ep54/research-mainline-shadow-settlement.json', sha256: 'c'.repeat(64) },
    },
  })
  t.after(unindexed.cleanup)
  assert.throws(() => validate(unindexed), /index 未登記 ep56/u)

  const otherRef = processFixture({
    indexEntry: {
      episode: 'ep56',
      cohort_kind: 'WEEKLY',
      sequence: 1,
      selection_date: '2026-09-18',
      issuance_ref: null,
      settlement_ref: { path: 'ep56/research-mainline-shadow-settlement.json', sha256: 'd'.repeat(64) },
    },
  })
  t.after(otherRef.cleanup)
  assert.throws(() => validate(otherRef), /不是 index ep56 登記的 exact settlement_ref/u)

  const indexedIssuance = processFixture({
    indexEntry: {
      episode: 'ep56',
      cohort_kind: 'WEEKLY',
      sequence: 1,
      selection_date: '2026-09-18',
      issuance_ref: { path: 'ep56/research-mainline-shadow-issuance.json', sha256: 'e'.repeat(64) },
      settlement_ref: null,
    },
  })
  t.after(indexedIssuance.cleanup)
  assert.throws(() => validate(indexedIssuance), /index ep56 已登記 issuance，不得投影成 MISSED_ISSUANCE/u)
})

test('磁碟上已有 issuance 檔就不得投影成漏發', (t) => {
  const value = processFixture({ writeIssuanceFile: true })
  t.after(value.cleanup)
  assert.throws(() => validate(value), /ep56 已有 research-mainline-shadow-issuance\.json，不得再投影成 MISSED_ISSUANCE/u)
})

test('null issuance_ref 不帶 process_settlement_ref 不放行；兩者同時有也不放行', (t) => {
  const bare = processFixture()
  t.after(bare.cleanup)
  delete bare.cardData.hybrid_selection_authority.q1.process_settlement_ref
  assert.throws(() => validate(bare), /null issuance 不是已驗證空手/u)

  const both = processFixture()
  t.after(both.cleanup)
  both.cardData.hybrid_selection_authority.q1.issuance_ref = { path: 'ep56/research-mainline-shadow-issuance.json', sha256: 'f'.repeat(64) }
  assert.throws(() => validate(both), /process_settlement_ref 與 issuance_ref 不得同時存在/u)
})

test('漏發週 cash_slots 必須是 2、policy_ref 必須是 index active_policy_ref、generated_from 綁 settlement 不綁 issuance', (t) => {
  const slots = processFixture()
  t.after(slots.cleanup)
  slots.cardData.hybrid_selection_authority.q1.cash_slots = 0
  assert.throws(() => validate(slots), /cash_slots 沒有精確表示未用席次/u)

  const policy = processFixture()
  t.after(policy.cleanup)
  writeFileSync(join(policy.podcastDir, 'data/strategy-evaluation/other-policy.json'), readFileSync(POLICY_SOURCE))
  policy.cardData.hybrid_selection_authority.q1.policy_ref.path = 'data/strategy-evaluation/other-policy.json'
  assert.throws(() => validate(policy), /policy_ref 不是 index active_policy_ref 鏈上 ep56 當時生效的 exact ref/u)

  const generated = processFixture()
  t.after(generated.cleanup)
  generated.cardData.generated_from['research-mainline-shadow-settlement.json'] = 'a'.repeat(64)
  assert.throws(() => validate(generated), /沒有 pin current research-mainline-shadow-settlement\.json/u)

  const stale = processFixture()
  t.after(stale.cleanup)
  stale.cardData.generated_from['research-mainline-shadow-issuance.json'] = 'a'.repeat(64)
  assert.throws(() => validate(stale), /不得在無 issuance 的 process terminal 週宣稱 pin 了 research-mainline-shadow-issuance\.json/u)
})

test('漏發週 settlement path 必須位於本集目錄', (t) => {
  const value = processFixture()
  t.after(value.cleanup)
  const outsidePath = join(value.podcastDir, 'ep54/research-mainline-shadow-settlement.json')
  const outsideSha = writeJson(outsidePath, processSettlementDoc())
  const index = JSON.parse(readFileSync(join(value.podcastDir, 'data/strategy-evaluation/research-mainline-shadow-index.json'), 'utf8'))
  index.entries[0].settlement_ref = { path: 'ep54/research-mainline-shadow-settlement.json', sha256: outsideSha }
  writeJson(join(value.podcastDir, 'data/strategy-evaluation/research-mainline-shadow-index.json'), index)
  value.cardData.hybrid_selection_authority.q1.process_settlement_ref = { path: 'ep54/research-mainline-shadow-settlement.json', sha256: outsideSha }
  value.cardData.generated_from['research-mainline-shadow-settlement.json'] = outsideSha
  assert.throws(() => validate(value), /process_settlement_ref\.path 必須位於 ep56\//u)
})

// v2（首個交易日開盤）換成 active 後，已發布的 EP56 漏發卡仍綁它當時的 v1；
// 把 EP56 改綁 v2 反而要拒絕——每一集只認 selection 當時生效的版本。
test('active policy 換成 v2 後，EP56 漏發卡仍以 v1 通過；EP56 改綁 v2 拒絕', (t) => {
  const V2_REL = 'data/strategy-evaluation/research-mainline-shadow-policy-v2.json'
  const AUTHORITY_REL = 'data/strategy-evaluation/research-mainline-shadow-v2-amendment-authority-2026-09-25.json'
  const flipped = processFixture()
  t.after(flipped.cleanup)
  for (const rel of [V2_REL, AUTHORITY_REL]) writeFileSync(join(flipped.podcastDir, rel), readFileSync(join(PODCAST_DIR, rel)))
  const indexPath = join(flipped.podcastDir, 'data/strategy-evaluation/research-mainline-shadow-index.json')
  const index = JSON.parse(readFileSync(indexPath, 'utf8'))
  const v2Ref = { path: V2_REL, version: 'research-mainline-shadow-v2', sha256: sha256(readFileSync(join(PODCAST_DIR, V2_REL))) }
  index.active_policy_ref = v2Ref
  writeJson(indexPath, index)
  assert.doesNotThrow(() => validate(flipped))

  const rebound = processFixture()
  t.after(rebound.cleanup)
  for (const rel of [V2_REL, AUTHORITY_REL]) writeFileSync(join(rebound.podcastDir, rel), readFileSync(join(PODCAST_DIR, rel)))
  const reboundIndexPath = join(rebound.podcastDir, 'data/strategy-evaluation/research-mainline-shadow-index.json')
  const reboundIndex = JSON.parse(readFileSync(reboundIndexPath, 'utf8'))
  reboundIndex.active_policy_ref = v2Ref
  writeJson(reboundIndexPath, reboundIndex)
  rebound.cardData.hybrid_selection_authority.q1.policy_ref = v2Ref
  rebound.cardData.generated_from['research-mainline-shadow-policy-v2.json'] = v2Ref.sha256
  assert.throws(() => validate(rebound), /鏈上 ep56 當時生效的 exact ref.*research-mainline-shadow-v1/u)
})
