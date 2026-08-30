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
