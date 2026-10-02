#!/usr/bin/env node
// 機械開獎：從凍結契約 ＋ 報酬掃描算出 verdict 與 strip，不經 LLM。
//
// 為什麼要這支：EP42 的開獎判定花了 3h20m 三輪三方 review，而**淨產出是 0 個判定改善**
// （命中數全程 3 檔，命中率上升全部來自分母 7→5）。判定本身是四則運算＋窗內路徑，
// 沒有一段 code 在算它——verdict 一直是 LLM 讀散文填進 scoring-population.json 的。
// 這是「確定性重複流程要進 runner」（CLAUDE.md 鐵律 15）最貴的一個違反。
//
// 判定尺（2026-08-08 主持人裁定「全格一律用期末超額報酬」，取代 2026-08-01 裁定）：
//   全部 → 純期末超額 vs threshold；② 格窗內收紅天數（stage_a）路徑作廢——
//          大盤上漲時它會把所有勸退判成失敗，量錯了東西。
//
// ⚠ 2026-08-21 更正一段長期錯誤的檔頭敘述：
//   舊版這裡寫「法人型 invalidation atom 一律不計分（實查 EP42 七檔從沒觸發過）」，
//   並據此完全不執行 invalidation。兩件事都要更正：
//   (1) 2026-08-08 裁定的範圍全 repo 每一處記載都只寫「② 格 stage_a 路徑作廢」
//       （ep44/definition-lock.json、ep44/scoring-population.json、ep44/rundown.md、ep44/card04-draft.md），
//       **沒有一處說它廢掉 invalidation**。而 2026-07-31 主持人裁定一（價格原子讀 any_window）從未被推翻。
//   (2) 「從沒觸發過」是經驗觀察不是裁定，而且只涵蓋法人型；EP46 八顆 atom 全是價格型，
//       實算之下 EP44-3017／EP44-3081 在 EP46 窗內都觸發了。
//   結果：EP40 起四集的 evaluation_order 都宣告四步，runner 只做三步，沒有任何 gate 發現。
//   （限定：這句講的是 runner 少做一步。各集實際公開的數字是不是因此錯，要逐集另證——
//    EP42 的公開值就不是這支 runner 產的，是人工裁定＋卡面路徑。）
//   ⚠ 範圍限定：這句講的是 **runner 少做一步**。各集實際公開的命中率是不是因此錯，
//   要逐集另證——EP42 的公開值就不是這支 runner 產的（人工裁定＋卡面路徑）。
//   現在 invalidation 已實作，且 evaluation_order 宣告了 runner 沒實作的步驟一律 BLOCK。
//
// 用法：
//   node tools/compute-verdicts.mjs ep42                    # 算，印表
//   node tools/compute-verdicts.mjs ep42 --write            # 寫進 ep42/verdicts.computed.json
//   node tools/compute-verdicts.mjs ep42 --verify           # 比對現有 scoring-population.json
//   node tools/compute-verdicts.mjs ep42 --sync-scoring-population # 由本次結果對齊既有計分母體（保留證據欄）
//   node tools/compute-verdicts.mjs ep42 --daily <json>     # 餵逐日收盤（② 格需要）

import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { parseCmp, cmpHolds, VERDICT_WORDS, atomProblems, invalidationAuthorityProblems, isoDateProblems, invalidationPayloadSha256 } from './lib/threshold-grammar.mjs'
import { strictPositiveInt, describeValue } from './lib/strict-number.mjs'
import { IMPLEMENTED_STEPS, evaluationOrderProblems } from './lib/evaluation-plan.mjs'
import { evaluateQ4ReturnBand, Q4_RETURN_BAND_DIRECTION } from './lib/q4-return-band.mjs'
import {
  validateResearchMainlineIssuance,
  validateResearchMainlinePolicy,
  validateResearchMainlineSettlement,
} from './lib/research-mainline-strategy.mjs'
import { loadResearchMainlinePriceEvidenceResolver } from './lib/research-mainline-price-evidence.mjs'
import { loadResearchMainlineCalendarForIssuance } from './lib/research-mainline-lineage.mjs'
import {
  RESEARCH_MAINLINE_SETTLEMENT_DIRECTION,
  evaluateResearchMainlineSettlementProfile,
  researchMainlineSettlementProfileProblems,
} from './lib/research-mainline-settlement-profile.mjs'

const podcastDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const argv = process.argv.slice(2)
const ep = argv.find((a) => /^ep\d+$/.test(a))
const arg = (f) => { const i = argv.indexOf(f); return i >= 0 ? argv[i + 1] : null }
const doWrite = argv.includes('--write')
const doVerify = argv.includes('--verify')
const doSyncScoringPopulation = argv.includes('--sync-scoring-population')

if (!ep) {
  console.error('用法：node tools/compute-verdicts.mjs ep42 [--write] [--verify] [--sync-scoring-population] [--daily <json>]')
  process.exit(2)
}

const readJson = (rel, required = true) => {
  const p = path.join(podcastDir, rel)
  if (!fs.existsSync(p)) {
    if (!required) return null
    console.error(`❌ 缺 ${rel}`)
    process.exit(1)
  }
  return JSON.parse(fs.readFileSync(p, 'utf8'))
}
const sha256File = (rel) => createHash('sha256').update(fs.readFileSync(path.join(podcastDir, rel))).digest('hex')
const assertLockedSource = (ref, expectedPath, label) => {
  if (!ref || ref.path !== expectedPath || !/^[0-9a-f]{64}$/.test(String(ref.sha256 ?? ''))) {
    console.error(`❌ definition-lock.scoring_population.${label} 必須鎖 ${expectedPath} 的 sha256`)
    process.exit(1)
  }
  const actualSha = sha256File(expectedPath)
  if (actualSha !== ref.sha256) {
    console.error(`❌ ${expectedPath} SHA 漂移：lock=${ref.sha256}，actual=${actualSha}`)
    process.exit(1)
  }
}

// ── 輸入 ───────────────────────────────────────────────────
if (ep === 'ep38') {
  const legacyGaps = ['definition-lock.json', 'forecast-contracts.json', 'reveal-scan-contract.json']
    .filter((file) => !fs.existsSync(path.join(podcastDir, ep, file)))
  if (legacyGaps.length) {
    console.error(`❌ LEGACY_CONTRACT_GAP: ${ep.toUpperCase()} 缺 ${legacyGaps.join('、')}`)
    console.error('   既有 ep38/verdicts.computed.json 是明載 post_hoc_independent_recomputation 的凍結檔；runner 不得假裝由缺件契約重算成功。')
    process.exit(1)
  }
}

const lock = readJson(`${ep}/definition-lock.json`)

// 母體來自 definition-lock 指名的來源集的 issuance snapshot。
// `forecast-contracts.parent_population` 只寫檔名（'published-calls.json'），不含集號，
// 集號的權威是 definition-lock.scoring_population.source_episode（開工第一件事就鎖的那個）。
const srcEp = lock?.scoring_population?.source_episode
if (!srcEp) { console.error('❌ definition-lock.scoring_population.source_episode 缺——母體來源沒鎖'); process.exit(1) }
const targetEpisodeNumber = Number(ep.slice(2))
const sourceContractRel = `${String(srcEp).toLowerCase()}/forecast-contracts.json`

// EP49 起，錄音開獎線與本集新 call 發行線分檔。
// 舊集的 combined forecast-contracts 只是明示的 legacy adapter；新集就算有
// forecast-contracts.json 也不得靜默 fallback，否則新 call 線仍會卡住錄音線。
const revealAdjudicationRel = `${ep}/reveal-adjudication.json`
const legacyCombinedRel = `${ep}/forecast-contracts.json`
const separateRevealExists = fs.existsSync(path.join(podcastDir, revealAdjudicationRel))
if (targetEpisodeNumber >= 49 && !separateRevealExists) {
  console.error(`❌ ${ep.toUpperCase()} 缺 ${revealAdjudicationRel}`)
  console.error(`   EP49+ 禁止 fallback ${legacyCombinedRel}；錄音開獎線與本集新 call 發行線必須分檔。`)
  console.error(`   先跑：node tools/init-reveal-adjudication.mjs ${ep}`)
  process.exit(1)
}
const revealAdjudicationSourceRel = separateRevealExists ? revealAdjudicationRel : legacyCombinedRel
const revealAdjudicationMode = separateRevealExists ? 'separate' : 'legacy_combined'
const revealAdjudication = readJson(revealAdjudicationSourceRel)

if (revealAdjudicationMode === 'separate') {
  const requiredFields = [
    'schema_version',
    'target_episode',
    'source_episode',
    'evaluation_order',
    'reveal_profile_source',
    'reveal_population_source',
    'profile_snapshots',
    'post_result_adjudication',
  ]
  const missing = requiredFields.filter((field) => !Object.hasOwn(revealAdjudication, field))
  if (missing.length) {
    console.error(`❌ ${revealAdjudicationRel} 缺必要欄位：${missing.join('、')}`)
    process.exit(1)
  }
  if (revealAdjudication.schema_version !== 'reveal-adjudication-v1') {
    console.error(`❌ ${revealAdjudicationRel} schema_version 必須是 reveal-adjudication-v1`)
    process.exit(1)
  }
  if (String(revealAdjudication.target_episode).toUpperCase() !== ep.toUpperCase()) {
    console.error(`❌ ${revealAdjudicationRel} target_episode=${revealAdjudication.target_episode}，與 ${ep.toUpperCase()} 不符`)
    process.exit(1)
  }
  if (String(revealAdjudication.source_episode).toUpperCase() !== String(srcEp).toUpperCase()) {
    console.error(`❌ ${revealAdjudicationRel} source_episode=${revealAdjudication.source_episode}，與 definition-lock ${String(srcEp).toUpperCase()} 不符`)
    process.exit(1)
  }
  if (!revealAdjudication.profile_snapshots || Array.isArray(revealAdjudication.profile_snapshots) ||
      typeof revealAdjudication.profile_snapshots !== 'object') {
    console.error(`❌ ${revealAdjudicationRel} profile_snapshots 必須是 object（無事後新 profile 時用 {}）`)
    process.exit(1)
  }
  const postResult = revealAdjudication.post_result_adjudication
  if (postResult !== null && (Array.isArray(postResult) || typeof postResult !== 'object')) {
    console.error(`❌ ${revealAdjudicationRel} post_result_adjudication 必須是 object 或 null`)
    process.exit(1)
  }
  const forbiddenIssuanceFields = ['contracts', 'parent_population', 'window', 'benchmark', 'forecast_role_policy']
    .filter((field) => Object.hasOwn(revealAdjudication, field))
  if (forbiddenIssuanceFields.length) {
    console.error(`❌ ${revealAdjudicationRel} 混入本集新 call 發行欄位：${forbiddenIssuanceFields.join('、')}`)
    console.error('   reveal-adjudication.json 只屬錄音開獎線；新 call contracts 留在 forecast-contracts.json。')
    process.exit(1)
  }
  const allowedFields = new Set(['_note', 'note', ...requiredFields])
  const unexpectedFields = Object.keys(revealAdjudication)
    .filter((field) => !allowedFields.has(field))
  if (unexpectedFields.length) {
    console.error(`❌ ${revealAdjudicationRel} 有 reveal-adjudication-v1 未定義欄位：${unexpectedFields.join('、')}`)
    console.error('   本檔是 closed schema；開獎線外的資料請留在原本 artifact。')
    process.exit(1)
  }
}

const scan = readJson(`${ep}/reveal-scan-contract.json`)

if (targetEpisodeNumber >= 46) {
  assertLockedSource(lock.scoring_population.source_contract_snapshot, sourceContractRel, 'source_contract_snapshot')
}
const sourceContracts = readJson(sourceContractRel)
const parentRel = `${String(srcEp).toLowerCase()}/${sourceContracts.parent_population || 'published-calls.json'}`
if (targetEpisodeNumber >= 46) {
  assertLockedSource(lock.scoring_population.source_published_snapshot, parentRel, 'source_published_snapshot')
}
const parent = readJson(parentRel)

// reveal 端可 pin source issuance snapshot；有 pin 就 fail-closed 驗路徑與 bytes。
// 這讓 post-result ruling 無法悄悄把 EP44 原始契約一起改掉，再假裝是事前規則。
if (targetEpisodeNumber >= 46 && (!revealAdjudication.reveal_profile_source || !revealAdjudication.reveal_population_source)) {
  console.error(`❌ ${revealAdjudicationSourceRel} 缺 reveal_profile_source/reveal_population_source mirrors`)
  process.exit(1)
}
if (targetEpisodeNumber >= 46) {
  const ref = revealAdjudication.reveal_profile_source
  const lockedRef = lock.scoring_population.source_contract_snapshot
  if (ref.path !== lockedRef.path || ref.sha256 !== lockedRef.sha256) {
    console.error('❌ reveal_profile_source 必須 exact mirror definition-lock source_contract_snapshot，reveal 端不是 issuance authority')
    process.exit(1)
  }
}
if (targetEpisodeNumber >= 46) {
  const ref = revealAdjudication.reveal_population_source
  const lockedRef = lock.scoring_population.source_published_snapshot
  if (ref.path !== lockedRef.path || ref.sha256 !== lockedRef.sha256) {
    console.error('❌ reveal_population_source 必須 exact mirror definition-lock source_published_snapshot，reveal 端不是 population authority')
    process.exit(1)
  }
}

// 母體必須與 definition-lock 鎖的清單 exact equality——否則就是「開獎母體被偷改」
{
  const locked = [...(lock.scoring_population.codes || [])].sort()
  const inSnap = (parent.calls || []).filter((c) => c.scored !== false).map((c) => String(c.code)).sort()
  if (locked.join(',') !== inSnap.join(',')) {
    console.error('❌ 母體不符 definition-lock：')
    console.error(`   lock:     ${locked.join(', ')}`)
    console.error(`   snapshot: ${inSnap.join(', ')}`)
    process.exit(1)
  }
}

// ── 判定步驟登記表：evaluation_order 是契約宣告的執行計畫，不是註解 ──────────
// EP40／EP42／EP44／EP46 四集的 evaluation_order 都是
//   ["data_pending", "invalidation", "threshold", "large_hit_upgrade"]
// 而這支 runner 直到 2026-08-21 都沒有 invalidation 這一步——四集的對外命中率
// 全部少做一個判定步驟，而且沒有任何 gate 會發現（宣告在契約、執行在程式，中間沒有對帳）。
// 從此：契約宣告了 runner 沒實作的步驟 → BLOCK。宣告與執行之間不再容許靜默落差。
const assertEvaluationOrder = (contract, label) => {
  const problems = evaluationOrderProblems(contract?.evaluation_order)
  if (problems.length) {
    console.error(`❌ ${label}: evaluation_order 不合格`)
    for (const problem of problems) console.error(`   ${problem}`)
    console.error('   宣告與執行之間不容許任何落差（兩端共用 lib/evaluation-plan.mjs）。')
    process.exit(1)
  }
  return contract.evaluation_order
}
// 尺的權威是 issuance（source）契約；reveal 線的執行次序必須一字不差。
const evaluationOrder = assertEvaluationOrder(sourceContracts, sourceContractRel)
const revealEvaluationOrder = revealAdjudicationMode === 'separate'
  ? assertEvaluationOrder(revealAdjudication, revealAdjudicationSourceRel)
  : revealAdjudication.evaluation_order
if (Array.isArray(revealEvaluationOrder) &&
    revealEvaluationOrder.join('>') !== evaluationOrder.join('>')) {
  console.error('❌ reveal 與 source 的 evaluation_order 不一致——同一次開獎不得有兩套判定計畫')
  console.error(`   source(${sourceContractRel}): ${evaluationOrder.join(' > ')}`)
  console.error(`   reveal(${revealAdjudicationSourceRel}): ${revealEvaluationOrder.join(' > ')}`)
  process.exit(1)
}

// ②格 stage_a（窗內紅天數）已於 2026-08-08 裁定作廢，不再參與判定。
// daily 讀入保留兩個用途：(1) 歷史回放（EP42 舊尺審計）；(2) invalidation 的窗內逐日收盤。
const dailyPath = arg('--daily') || path.join(podcastDir, ep, 'reveal-daily.json')
const dailyDoc = fs.existsSync(dailyPath) ? JSON.parse(fs.readFileSync(dailyPath, 'utf8')) : null
const daily = dailyDoc?.series || null
const baseDay = dailyDoc?.base_day || null
const officialDays = dailyDoc?.official_trading_days || null

// ── 尺：把散文 threshold 解析成可執行判斷 ──────────────────
// 契約裡 threshold 目前是自然語言字串（"excess > +2"），R2/R3 已定案要 typed 化。
// 在 typed 化落地前，這裡只認得下面這組固定樣式，**認不得就 throw**——
// 絕不猜，否則就是把歧義程式化（Codex R2 §Phase2 原話）。
//
// 2026-08-21 改寫的根因：舊版是**無錨點 substring match**，「部分命中」照樣回傳。
// 於是 `"excess > +2 且 法人 confirmation 成立"`（EP40 q2-high-hold@1 的現役 hit 條件）
// 被咬成 `excess > +2`，「且 法人 confirmation 成立」整段靜默消失；
// `"-2 <= excess <= +2，或 excess > +2 但 confirmation 未成立"` 的第二個 disjunct 同樣消失。
// 檔頭寫「認不得就 throw」，實作卻在猜——現在改成：**整串必須被文法吃完，吃不完就 null（呼叫端 BLOCK）**。
// 門檻文法住在 `lib/threshold-grammar.mjs`——發卡 gate（check-forecast-contracts）與這支開獎 runner
// 匯入同一份，兩邊不可能漂。舊版文法只活在這支裡，於是寫錯要等到下一集開獎才會知道。
//
// 自我檢查：這條規則被打穿過兩次（2026-08-08 band 順序、2026-08-21 部分比對），
// 所以自檢表必須同時有**正例與負例**——只測一條會通過的字串，通過它不代表安全，是假保證。
{
  const ok = (s, want) => {
    const got = parseCmp(s)
    const same = got && Object.entries(want).every(([k, v]) => got[k] === v)
    if (!same) {
      console.error(`❌ parseCmp 自我檢查失敗：「${s}」解析成 ${JSON.stringify(got)}，期望含 ${JSON.stringify(want)}`)
      process.exit(1)
    }
  }
  const mustReject = (s) => {
    const got = parseCmp(s)
    if (got !== null) {
      console.error(`❌ parseCmp 自我檢查失敗：「${s}」應該認不得（整串吃不完），卻被解析成 ${JSON.stringify(got)}`)
      process.exit(1)
    }
  }
  // 四種 band 寫法都要認得，而且開閉區間要分得出來
  ok('-2 <= excess <= +2', { op: 'band', lo: -2, hi: 2, loOp: '<=', hiOp: '<=' })
  ok('-2 < excess < +2', { op: 'band', lo: -2, hi: 2, loOp: '<', hiOp: '<' })
  ok('-2 <= excess < +2', { op: 'band', lo: -2, hi: 2, loOp: '<=', hiOp: '<' })
  ok('-2 < excess <= +2', { op: 'band', lo: -2, hi: 2, loOp: '<', hiOp: '<=' })
  ok('-2 ≤ excess ≤ +2', { op: 'band', lo: -2, hi: 2, loOp: '<=', hiOp: '<=' })
  // 四種單邊
  ok('excess > +2', { op: '>', value: 2 })
  ok('excess >= +2', { op: '>=', value: 2 })
  ok('excess < -2', { op: '<', value: -2 })
  ok('excess <= 0', { op: '<=', value: 0 })
  // 負例：帶修飾語的散文必須整條退回，不得靜默截斷成裸比較
  mustReject('excess > +2 且 法人 confirmation 成立')
  mustReject('-2 <= excess <= +2，或 excess > +2 但 confirmation 未成立')
  mustReject('excess <= +2（含貼平大盤）')
  mustReject('（無平手帶）')
  mustReject('-2..+2')
}

const LARGE_HIT_PP = (() => {
  const m = String(sourceContracts.large_hit_rule || '').match(/>=\s*(\d+(?:\.\d+)?)\s*pp/)
  return m ? Number(m[1]) : 10
})()

// ── ② 格 stage_a：窗內紅天數 ────────────────────────────────
// 契約明定 max(對前日收漲天數, 紅K天數)，分母是官方交易日數（不因停牌縮小）。
// series[0] 是報酬基準日，只用來當第一個觀察日的「前一日」，本身不計入天數。
const redDays = (series) => {
  if (!Array.isArray(series) || series.length < 2) return null
  let upVsPrev = 0
  let redK = 0
  let counted = 0
  for (let i = 1; i < series.length; i++) {
    const d = series[i]
    if (baseDay && !(d.date > baseDay)) continue
    counted++
    if (Number.isFinite(d.close) && Number.isFinite(series[i - 1].close) && d.close > series[i - 1].close) upVsPrev++
    if (Number.isFinite(d.close) && Number.isFinite(d.open) && d.close > d.open) redK++
  }
  return { upVsPrev, redK, max: Math.max(upVsPrev, redK), counted }
}

// ── invalidation：evaluation_order 的第 1 步 ────────────────
// 語意權威（兩處，互相一致）：
//   1. `ep-planning-checklist.md` EP42 列 · 主持人 2026-07-31 裁定一：
//      「invalidation 價格原子一律讀 any_window（窗內曾觸發即算，不看期末收盤）」
//   2. `forecast-contracts.atom_reducer_required.default_for_invalidation`：
//      「any_window（invalidation 是 kill-switch，論述被證偽後不因站回而復活）」
//
// **三值邏輯，不是二值。** atom 算得出來才給 fired/not_fired，算不出來給 unknown。
// 為什麼要這樣：reveal-scan 沒有法人欄（實查 ep44/ep46 的 row 只有價格與報酬欄），
// 所以 `foreign_lots_window_sum` 這類 atom 現在沒有資料源。把「算不出來」當成「沒觸發」
// 會讓 kill-switch 靜默失效——那正是這支 runner 原本的行為。
// （方向不是固定的：少記一筆失準會讓命中率上升，少記一筆中會讓它下降。
//  問題是分子分母不再對得起來，不是「一定灌高」。）
const OPS = {
  '<': (x, v) => x < v,
  '<=': (x, v) => x <= v,
  '>': (x, v) => x > v,
  '>=': (x, v) => x >= v,
}

// 觀察窗內的逐日收盤。series[0] 是報酬基準日，不屬於觀察窗。
const windowCloses = (code) => {
  const rows = daily?.[String(code)]
  if (!Array.isArray(rows)) return null
  return rows.filter((d) => (baseDay ? d.date > baseDay : true) && Number.isFinite(d.close))
}

const evalInvalidationAtom = (atom, closes) => {
  // schema 由 `lib/threshold-grammar.mjs` 的 atomProblems 定義，發卡 gate 用同一份。
  // 任何 schema 問題（自然語言字串、非價格 metric、缺 value、缺 min_days⋯）一律回 unknown，
  // **不得靜默變成「沒觸發」**——那等於把 kill-switch 關掉。
  // Codex/Qwen Round 2 實跑：給 EP44-9938 加一顆缺 value 的 atom，舊版回 not_fired，百和照樣拿「中」。
  const problems = atomProblems(atom)
  if (problems.length) return { state: 'unknown', why: problems.join('；') }
  if (!Array.isArray(closes)) return { state: 'unknown', why: '缺窗內逐日收盤（reveal-daily.json 沒有這一檔）' }
  // 分母是官方交易日數，不因個股停牌縮小（與 stage_a.denominator 同一條紀律）。
  // **不得 fallback 成 `closes.length`**：那等於讓「抓到幾天」自己當分母，
  // 於是少抓幾天就沒有 missing、sustained 判不成立、kill-switch 靜默失效。
  // Codex R3 C-R3-P0-2 實跑：刪掉 official_trading_days 並讓 9938 只留 1 個觀察日，
  // verdict 由「失準」翻成「中」、命中率 40.0% → 60.0%、EXIT 0。
  // officialDays 缺值在下面的 evaluateInvalidation 就會先 BLOCK，這裡是第二道。
  const missing = Math.max(0, officialDays - closes.length)
  const hits = closes.filter((d) => OPS[atom.op](d.close, atom.value))
  const shown = hits.map((h) => `${h.date}=${h.close}`).join('、')
  if (atom.reducer === 'any_window') {
    if (hits.length) return { state: 'fired', why: `any_window 觸發（${shown}）` }
    if (missing > 0) return { state: 'unknown', why: `any_window 未觸發，但窗內缺 ${missing} 個官方交易日收盤` }
    return { state: 'not_fired', why: `any_window：${closes.length} 日皆未觸發` }
  }
  if (atom.reducer === 'sustained_n_of_window') {
    const n = atom.min_days
    if (!Number.isInteger(n) || n < 1) {
      return { state: 'unknown', why: 'sustained_n_of_window 缺 min_days（契約禁留自然語言讓開獎者猜）' }
    }
    if (hits.length >= n) return { state: 'fired', why: `sustained ${hits.length}/${n} 日觸發（${shown}）` }
    if (hits.length + missing < n) return { state: 'not_fired', why: `sustained ${hits.length} 日（窗內缺 ${missing} 日）< ${n}` }
    return { state: 'unknown', why: `sustained ${hits.length}/${n}，窗內缺 ${missing} 日，補齊後仍可能成立` }
  }
  if (atom.reducer === 'evaluation_end') {
    if (missing > 0) return { state: 'unknown', why: `evaluation_end 需要真正的期末收盤，但窗內缺 ${missing} 日` }
    const last = closes[closes.length - 1]
    if (!last) return { state: 'unknown', why: '缺期末收盤' }
    return { state: OPS[atom.op](last.close, atom.value) ? 'fired' : 'not_fired', why: `evaluation_end ${last.date}=${last.close}` }
  }
  return { state: 'unknown', why: `未知 reducer=${atom.reducer}` }
}

// AND：任一 not_fired → not_fired（可判定）；全 fired → fired；其餘 unknown
// OR ：任一 fired → fired（可判定）；全 not_fired → not_fired；其餘 unknown
const combineInvalidation = (connector, states) => {
  if (connector === 'AND') {
    if (states.includes('not_fired')) return 'not_fired'
    return states.every((s) => s === 'fired') ? 'fired' : 'unknown'
  }
  if (states.includes('fired')) return 'fired'
  return states.every((s) => s === 'not_fired') ? 'not_fired' : 'unknown'
}

// 觸發後的 verdict **必須由契約明寫**，runner 不給預設值。
// 第一版寫死預設「失準」，依據是 2026-07-31 裁定一對緯創／鴻海的兩筆實際 effect。
// Codex Round 2 的反駁成立：兩筆歷史 effect 不能當成「未來所有漏欄」的預設——
// 漏欄時 runner 會替一檔直接判失準（對主持人不利的方向也一樣是憑空發明）。
// 缺欄是契約錯誤，BLOCK；要判什麼由寫契約的人負責寫下來。
const invalidationVerdict = (inv, callId) => {
  const declared = inv.verdict_if_fired
  if (declared === undefined) {
    console.error(`❌ ${callId}: invalidation 觸發了，但契約沒寫 verdict_if_fired`)
    console.error('   runner 不替契約決定觸發後判什麼（舊版預設「失準」已移除）。')
    console.error('   在該 call 的 overrides.invalidation 補 verdict_if_fired（四詞之一）。')
    process.exit(1)
  }
  if (!VERDICT_WORDS.includes(declared)) {
    console.error(`❌ ${callId}: invalidation.verdict_if_fired「${declared}」不是四詞之一`)
    process.exit(1)
  }
  return declared
}

// 回傳 { state, verdict, trace[] }。state==='unknown' 的呼叫端必須走 data_pending。

const evaluateInvalidation = (sourceCall, code, callId) => {
  const inv = (sourceCall.overrides || {}).invalidation
  if (!inv) return { state: 'absent', trace: ['invalidation: 本檔契約沒有 invalidation 原子'] }
  if (invalidationVoid && (voidAll || voidedCalls.has(callId))) {
    return {
      state: 'voided',
      trace: [
        `invalidation: 已由 ${invalidationVoid.void_id} 作廢`
        + `（${invalidationVoid.source_episode} owner 裁定 ${invalidationVoid.decided_at}，範圍 ${invalidationVoid.scope}）`,
        `  原線指紋 ${invalidationPayloadSha256(inv)}——作廢的是這一份內容，之後被改就對不上`,
        `  理由：${invalidationVoid.reason}`,
      ],
    }
  }
  // 官方交易日數是 reducer 的分母，缺它就沒有「窗內少抓了幾天」這個概念。
  // 舊版 fallback 成實際抓到的天數 → 少抓＝沒少抓，kill-switch 靜默失效。
  if (strictPositiveInt(officialDays) === null) {
    console.error(`❌ ${callId}: evaluation_order 有 invalidation，但 ${path.relative(podcastDir, dailyPath)} 的 official_trading_days=${describeValue(officialDays)} 不是正整數`)
    console.error('   那是 reducer 的分母；缺它就無法判斷窗內是不是少抓了交易日，不得用「抓到幾天」代替。')
    process.exit(1)
  }
  if (!['AND', 'OR'].includes(inv.connector)) {
    console.error(`❌ ${callId}: invalidation.connector 必須明寫 AND 或 OR（部分命中不觸發·真值表紀律）`)
    process.exit(1)
  }
  // 授權檢查放在這裡而不是靜默跳過：agent 起草、未經主持人簽核的失效線
  // **不得**被當成他的公開承諾拿去計分，但也不能默默不算——那又是一次「宣告了沒接電」。
  // 要嘛補簽核，要嘛在 target 的 post_result_adjudication 明文作廢並揭露。
  const authorityProblems = invalidationAuthorityProblems(inv)
  if (authorityProblems.length) {
    console.error(`❌ ${callId}: invalidation 授權不完整，不得計分`)
    for (const problem of authorityProblems) console.error(`   ${problem}`)
    console.error('   兩條路：(a) 補 owner_signoff{by,at,reviewed_text}；')
    console.error('           (b) 在 reveal-adjudication 的 post_result_adjudication 明文作廢這批線並揭露。')
    process.exit(1)
  }
  const atoms = Array.isArray(inv.atoms) ? inv.atoms : []
  if (!atoms.length) {
    console.error(`❌ ${callId}: invalidation 有 connector 卻沒有 atoms`)
    process.exit(1)
  }
  const closes = windowCloses(code)
  const results = atoms.map((atom) => evalInvalidationAtom(atom, closes))
  const state = combineInvalidation(inv.connector, results.map((r) => r.state))
  const trace = results.map((r, i) => `invalidation atom[${i}] ${r.state}：${r.why}`)
  trace.push(`invalidation（${inv.connector}）→ ${state}`)
  return { state, verdict: state === 'fired' ? invalidationVerdict(inv, callId) : null, trace }
}

// ── 主計算 ─────────────────────────────────────────────────
const byCode = new Map(scan.rows.map((r) => [String(r.id), r]))
const sourceSnaps = sourceContracts.profile_snapshots || {}
const revealSnaps = revealAdjudication.profile_snapshots || {}
const adjudication = revealAdjudication.post_result_adjudication || null
const adjudicationSnaps = adjudication?.profile_snapshots || {}

// reveal adjudication 可以明文作廢 source 的整批失效線。
// 為什麼需要這條路：EP46 那八條線是 agent 依 checklist「必填 invalidation」自動編出來的，
// 主持人本人的判斷基準是「跟大盤走勢對比」（＝threshold 的超額報酬），
// 而且那八個數字**沒有任何一個出現在公開卡、口播稿、逐字稿或上架文案**（逐條 grep 全 0）。
// 作廢不動到任何對外承諾，但**必須寫下來並揭露**，不能靜默不算。
const invalidationVoid = adjudication?.invalidation_void || null

if (adjudication && adjudication.source_episode !== String(srcEp).toUpperCase()) {
  console.error(`❌ post_result_adjudication.source_episode=${adjudication.source_episode}，與 definition-lock ${String(srcEp).toUpperCase()} 不符`)
  process.exit(1)
}
if (revealAdjudicationMode === 'separate' && adjudication &&
    String(adjudication.target_episode).toUpperCase() !== ep.toUpperCase()) {
  console.error(`❌ post_result_adjudication.target_episode=${adjudication.target_episode}，與 ${ep.toUpperCase()} 不符`)
  process.exit(1)
}

const sourceByCall = new Map()
for (const c of sourceContracts.contracts || []) {
  if (!c.call_id) { console.error(`❌ ${sourceContractRel}: contract 缺 call_id`); process.exit(1) }
  if (sourceByCall.has(c.call_id)) { console.error(`❌ ${sourceContractRel}: call_id 重複 ${c.call_id}`); process.exit(1) }
  sourceByCall.set(c.call_id, c)
}

// issuance contract 與公開母體 exact equality；profile 一律由逐檔 contract_profile 取，
// 絕不再用 call.quadrant 猜。quadrant 只留給輸出顯示。
const scoredParent = (parent.calls || []).filter((c) => c.scored !== false)
const parentCallIds = new Set(scoredParent.map((c) => c.call_id))
for (const call of scoredParent) {
  const c = sourceByCall.get(call.call_id)
  if (!c) { console.error(`❌ ${call.call_id}: source episode 缺逐檔 issuance contract`); process.exit(1) }
  if (!c.contract_profile || !sourceSnaps[c.contract_profile]) {
    console.error(`❌ ${call.call_id}: source contract_profile「${c.contract_profile || '（缺）'}」找不到 profile snapshot`)
    process.exit(1)
  }
}
for (const callId of sourceByCall.keys()) {
  if (!parentCallIds.has(callId)) { console.error(`❌ ${sourceContractRel}: 多出不在公開計分母體的 contract ${callId}`); process.exit(1) }
}

// 研究主線埋伏股的計分起點依當版 policy（v1 週一、v2/v3 首個交易日），
// 出場則依 v3 的當週最後交易日，不能沿用舊四象限的前週五收盤。
// reveal-scan 仍為全母體提供統一的收盤價與公司行動背景，但這個 typed
// profile 的 verdict 只讀 research-mainline settlement，禁止拿 adj_pct 假裝 Monday open。
const researchSettlementByCallId = new Map()
let researchReturnBasis = null
const researchProfiles = Object.entries(sourceSnaps)
  .filter(([, profile]) => profile?.direction === RESEARCH_MAINLINE_SETTLEMENT_DIRECTION)
if (researchProfiles.length) {
  const firstProfile = researchProfiles[0][1]
  for (const [profileId, profile] of researchProfiles) {
    const problems = researchMainlineSettlementProfileProblems(profile)
    if (problems.length) {
      console.error(`❌ ${sourceContractRel} profile ${profileId} 研究主線開獎尺不合格`)
      for (const problem of problems) console.error(`   ${problem}`)
      process.exit(1)
    }
    if (JSON.stringify(profile.policy_ref) !== JSON.stringify(firstProfile.policy_ref)
        || JSON.stringify(profile.issuance_ref) !== JSON.stringify(firstProfile.issuance_ref)) {
      console.error('❌ 同一 source episode 的 research-mainline profiles 不得指向不同 policy／issuance')
      process.exit(1)
    }
  }
  assertLockedSource(firstProfile.policy_ref, firstProfile.policy_ref.path, 'research_mainline_policy_ref')
  assertLockedSource(firstProfile.issuance_ref, firstProfile.issuance_ref.path, 'research_mainline_issuance_ref')
  const researchPolicy = validateResearchMainlinePolicy(readJson(firstProfile.policy_ref.path))
  const issuanceInput = readJson(firstProfile.issuance_ref.path)
  const researchCalendar = loadResearchMainlineCalendarForIssuance({ podcastDir, issuance: issuanceInput })
  const researchIssuance = validateResearchMainlineIssuance(issuanceInput, {
    policy: researchPolicy,
    calendar: researchCalendar,
  })
  researchReturnBasis = researchIssuance.policy_ref.version === 'research-mainline-shadow-v3'
    ? 'first_trading_day_open_to_last_trading_day_close_total_return'
    : researchIssuance.policy_ref.version === 'research-mainline-shadow-v2'
      ? 'first_trading_day_open_to_friday_close_total_return'
      : 'monday_open_to_friday_close_total_return'
  if (JSON.stringify(researchIssuance.policy_ref) !== JSON.stringify(firstProfile.policy_ref)) {
    console.error('❌ research-mainline issuance.policy_ref 與 forecast profile 不一致')
    process.exit(1)
  }
  const settlementRel = `${String(srcEp).toLowerCase()}/research-mainline-shadow-settlement.json`
  const settlementInput = readJson(settlementRel)
  let priceEvidence = null
  if (settlementInput?.status === 'CLOSED_POSITIONS') {
    try {
      priceEvidence = loadResearchMainlinePriceEvidenceResolver({
        podcastDir,
        artifactRef: settlementInput.price_evidence_ref,
      })
    } catch (error) {
      console.error(`❌ ${settlementRel} 官方價格證據未通過回讀：${error.message}`)
      process.exit(1)
    }
  }
  const settlement = validateResearchMainlineSettlement(settlementInput, {
    issuance: researchIssuance,
    priceEvidence,
    calendar: researchCalendar,
  })
  if (settlement.status !== 'CLOSED_POSITIONS') {
    console.error(`❌ ${settlementRel} status=${settlement.status}，研究主線個股 call 尚未關閉`)
    process.exit(1)
  }
  if (JSON.stringify(settlement.issuance_ref) !== JSON.stringify(firstProfile.issuance_ref)) {
    console.error(`❌ ${settlementRel}.issuance_ref 沒有 exact bind forecast profile`)
    process.exit(1)
  }
  const settlementByCode = new Map(settlement.results.map((result) => [String(result.stock_id), result]))
  const researchCallIds = [...sourceByCall.values()]
    .filter((sourceCall) => sourceSnaps[sourceCall.contract_profile]?.direction === RESEARCH_MAINLINE_SETTLEMENT_DIRECTION)
    .map((sourceCall) => sourceCall.call_id)
  const issuanceCallIds = researchIssuance.calls
    .filter((call) => call.kind === 'STOCK')
    .map((call) => `${String(srcEp).toUpperCase()}-${call.stock_id}`)
  if (JSON.stringify(researchCallIds) !== JSON.stringify(issuanceCallIds)) {
    console.error(`❌ research profile calls 不是 issuance exact roster：contract=${researchCallIds.join(',')} issuance=${issuanceCallIds.join(',')}`)
    process.exit(1)
  }
  for (const callId of researchCallIds) {
    const code = callId.match(/(\d{4,6}[A-Z]?)$/u)?.[1]
    const result = settlementByCode.get(code)
    if (!result) { console.error(`❌ ${callId}: settlement 缺這檔`); process.exit(1) }
    researchSettlementByCallId.set(callId, result)
  }
}

// closed schema：Codex R4 §3.3 與 Qwen R4 Q-R4-1 各自實測的四個 fail-open
//   `call_ids: []` 被當成 VOID ALL（省略與顯式空陣列語意相同）
//   `call_ids: "EP44-TYPO"` 字串被 Set 拆成字元集合，零命中且不報錯
//   `call_ids: ["不存在的 id"]` 零命中，靜默什麼都沒作廢
//   `decided_at: "not-a-date"`／未來日 `2030-01-01` 都通過
// 作廢是破壞性裁決，範圍必須是明確且互斥的：要嘛明寫 all，要嘛列出實際存在的 call_id。
const voidBlockers = []
if (invalidationVoid) {
  for (const field of ['source_episode', 'authority', 'reason', 'void_id']) {
    if (!invalidationVoid[field]) voidBlockers.push(`缺 ${field}`)
  }
  voidBlockers.push(...isoDateProblems(invalidationVoid.decided_at, 'decided_at'))
  if (invalidationVoid.authority !== 'owner') {
    voidBlockers.push('authority 必須是 owner——作廢整批失效線是主持人的裁決，不是 runner 的')
  }
  if (String(invalidationVoid.source_episode).toUpperCase() !== String(srcEp).toUpperCase()) {
    voidBlockers.push(`source_episode=${invalidationVoid.source_episode}，與 definition-lock 的 ${srcEp} 不符`)
  }
  const scope = invalidationVoid.scope
  const ids = invalidationVoid.call_ids
  if (scope === 'all_source_invalidations') {
    if (ids !== undefined) voidBlockers.push('scope=all_source_invalidations 就不得同時列 call_ids（範圍要互斥）')
  } else if (scope === 'listed_call_ids') {
    if (!Array.isArray(ids) || ids.length === 0) {
      voidBlockers.push('scope=listed_call_ids 必須列出非空的 call_ids[]（顯式空陣列不代表全部）')
    } else if (new Set(ids).size !== ids.length) {
      voidBlockers.push('call_ids 有重複')
    } else {
      const unknown = ids.filter((id) => !sourceByCall.has(id))
      if (unknown.length) voidBlockers.push(`call_ids 有不存在於 source 契約的 id：${unknown.join('、')}`)
      const noAtoms = ids.filter((id) => sourceByCall.has(id) && !(sourceByCall.get(id).overrides || {}).invalidation)
      if (noAtoms.length) voidBlockers.push(`call_ids 指到本來就沒有 invalidation 的 call：${noAtoms.join('、')}（零命中的作廢＝範圍寫錯）`)
    }
  } else {
    voidBlockers.push(`scope「${scope ?? '（缺）'}」必須是 all_source_invalidations 或 listed_call_ids`)
  }
  if (voidBlockers.length) {
    console.error('❌ post_result_adjudication.invalidation_void 不合格（作廢是破壞性裁決，範圍與授權要明確）')
    for (const problem of voidBlockers) console.error(`   ${problem}`)
    process.exit(1)
  }
}
const voidedCalls = new Set(invalidationVoid?.scope === 'listed_call_ids' ? invalidationVoid.call_ids : [])
const voidAll = invalidationVoid?.scope === 'all_source_invalidations'

const qualifiers = adjudication?.qualifiers || []
const qualifierByCall = new Map()
for (const q of qualifiers) {
  if (!q.call_id || !q.type) { console.error('❌ post_result_adjudication.qualifiers 每筆都要有 call_id/type'); process.exit(1) }
  const key = `${q.call_id}::${q.type}`
  if (qualifierByCall.has(key)) { console.error(`❌ post-result qualifier 重複：${key}`); process.exit(1) }
  qualifierByCall.set(key, q)
}

const sourceParentByCall = new Map((parent.calls || []).map((call) => [call.call_id, call]))
for (const q of qualifiers.filter((item) => item.type === 'buy_flow_decay_below_50pct')) {
  const sourceCall = sourceParentByCall.get(q.call_id)
  if (!sourceCall) { console.error(`❌ ${q.call_id}: 衰退 qualifier 找不到 source published call`); process.exit(1) }
  const expectedSource = `${parentRel}#${q.call_id}.signal`
  if (q.source !== expectedSource) {
    console.error(`❌ ${q.call_id}: qualifier source 必須是 ${expectedSource}`)
    process.exit(1)
  }
  const match = String(sourceCall.signal ?? '').match(/上週\s*([\d,]+)\s*(?:張)?\s*(?:降到|→)\s*本週\s*([\d,]+)/)
  if (!match) {
    console.error(`❌ ${q.call_id}: source published signal 沒有可機械解析的上週→本週買量`)
    process.exit(1)
  }
  const prior = Number(match[1].replaceAll(',', ''))
  const issue = Number(match[2].replaceAll(',', ''))
  const ratio = Number((issue / prior).toFixed(6))
  if (q.prior_week_lots !== prior || q.issue_week_lots !== issue || q.issue_to_prior_ratio !== ratio) {
    console.error(`❌ ${q.call_id}: qualifier 數值與 source signal 不符；source=${prior}→${issue} (${ratio})`)
    process.exit(1)
  }
  if (!(prior > 0 && issue >= 0 && ratio < 0.5)) {
    console.error(`❌ ${q.call_id}: buy_flow_decay_below_50pct 條件不成立`)
    process.exit(1)
  }
}

const rulings = adjudication?.rulings || []
// 驗證段與消費段（rulingsFor）必須用**同一個** predicate。
// 舊版驗證段用 `Array.isArray(x) && x.length > 0`、消費段只用 `Array.isArray(x)`：
// 於是 `call_ids: []` ＋ `source_contract_profile` 的 ruling 通過驗證、卻永遠比不中任何 call，
// 整條 owner 裁定靜默失效而沒有任何輸出提到它。同一支檔案兩處對「空陣列」語意相反。
const appliesByIds = (applies) => Array.isArray(applies.call_ids) && applies.call_ids.length > 0
if (adjudication && (adjudication.authority !== 'owner' || adjudication.timing !== 'post_result')) {
  console.error('❌ post_result_adjudication 必須 authority=owner 且 timing=post_result')
  process.exit(1)
}
for (const ruling of rulings) {
  const applies = ruling.applies_to || {}
  const byIds = appliesByIds(applies)
  const byProfile = typeof applies.source_contract_profile === 'string' && applies.source_contract_profile.length > 0
  if (byIds === byProfile) {
    console.error(`❌ ${ruling.ruling_id || '未命名 ruling'}: applies_to 必須且只能選 call_ids 或 source_contract_profile`)
    process.exit(1)
  }
  if (byProfile && applies.coverage !== 'all_source_calls') {
    console.error(`❌ ${ruling.ruling_id}: profile 範圍 ruling 必須明寫 coverage=all_source_calls`)
    process.exit(1)
  }
  if (!ruling.effective_profile) { console.error(`❌ ${ruling.ruling_id}: 缺 effective_profile`); process.exit(1) }
  if (ruling.timing !== 'post_result') { console.error(`❌ ${ruling.ruling_id}: timing 必須是 post_result`); process.exit(1) }
  if (!adjudicationSnaps[ruling.effective_profile] && !revealSnaps[ruling.effective_profile]) {
    console.error(`❌ ${ruling.ruling_id}: effective_profile「${ruling.effective_profile}」沒有 reveal-side snapshot`)
    process.exit(1)
  }
}

const rulingsFor = (sourceCall) => rulings.filter((ruling) => {
  const applies = ruling.applies_to || {}
  if (appliesByIds(applies)) return applies.call_ids.includes(sourceCall.call_id)
  return applies.source_contract_profile === sourceCall.contract_profile
})

// 「衰退」不是 q1/q4 通則，必須有逐檔 qualifier ＋ 專用 owner ruling/profile。
// 任一邊被刪都 BLOCK，不能偷偷落回 q1 再把華航算失準。
for (const q of qualifiers.filter((item) => item.type === 'buy_flow_decay_below_50pct')) {
  const sourceCall = sourceByCall.get(q.call_id)
  if (!sourceCall) { console.error(`❌ ${q.call_id}: 衰退 qualifier 找不到 source contract`); process.exit(1) }
  const dedicated = rulingsFor(sourceCall).filter((r) => r.requires_qualifier === q.type)
  if (dedicated.length !== 1) {
    console.error(`❌ ${q.call_id}: 衰退 qualifier「${q.type}」必須有且僅有一個專用 post-result owner ruling`)
    process.exit(1)
  }
  const prof = adjudicationSnaps[dedicated[0].effective_profile] || revealSnaps[dedicated[0].effective_profile]
  if (!prof || prof.direction !== 'fixed_verdict') {
    console.error(`❌ ${q.call_id}: 衰退 qualifier 的專用裁定 profile 必須是 fixed_verdict`)
    process.exit(1)
  }
}
for (const ruling of rulings.filter((r) => r.requires_qualifier)) {
  const ids = ruling.applies_to?.call_ids || []
  if (ids.length !== 1 || !qualifierByCall.has(`${ids[0]}::${ruling.requires_qualifier}`)) {
    console.error(`❌ ${ruling.ruling_id}: requires_qualifier=${ruling.requires_qualifier}，但 target 沒有唯一逐檔 qualifier`)
    process.exit(1)
  }
}

const evaluateProfile = (prof, excess, callId, trace, label, row) => {
  if (prof.direction === 'fixed_verdict') {
    if (!['大中', '中', '失準', '平手'].includes(prof.verdict)) {
      console.error(`❌ ${callId}: fixed_verdict profile 的 verdict 非法（${prof.verdict}）`)
      process.exit(1)
    }
    trace.push(`${label}: fixed_verdict → ${prof.verdict}`)
    return prof.verdict
  }

  if (prof.direction === 'two_stage_no_chase') {
    const sb = prof.stage_b_threshold
    const hit = parseCmp(sb?.hit)
    const miss = parseCmp(sb?.miss)
    if (!hit || !miss) {
      console.error(`❌ ${callId}: stage_b threshold 認不得，整串吃不完就不猜（direction=${prof.direction}）`)
      console.error(`   hit:  ${JSON.stringify(sb?.hit)}${hit ? '' : '   ← 認不得'}`)
      console.error(`   miss: ${JSON.stringify(sb?.miss)}${miss ? '' : '   ← 認不得'}`)
      console.error('   只接受 "excess <op> N" 或 "N <op> excess <op> N"；帶修飾語的散文請先 typed 化（改契約要 owner 簽字）。')
      process.exit(1)
    }
    const verdict = cmpHolds(hit, excess) ? '中' : cmpHolds(miss, excess) ? '失準' : null
    if (!verdict) { console.error(`❌ ${callId}: stage_b 兩條都不成立，尺有洞（excess=${excess}）`); process.exit(1) }
    trace.push(`${label}: two_stage_no_chase（2026-08-08 stage_a 作廢）→ ${verdict}`)
    return verdict
  }

  if (prof.direction === Q4_RETURN_BAND_DIRECTION) {
    let verdict
    try {
      verdict = evaluateQ4ReturnBand(prof, row?.adj_pct)
    } catch (error) {
      console.error(`❌ ${callId}: Q4 入場誘因尺不合格：${error.message}`)
      process.exit(1)
    }
    trace.push(`${label}: ${prof.threshold.metric}=${Number(row.adj_pct).toFixed(6)}% → ${verdict}`)
    return verdict
  }

  if (prof.direction === RESEARCH_MAINLINE_SETTLEMENT_DIRECTION) {
    const settlementResult = researchSettlementByCallId.get(callId)
    if (!settlementResult) {
      console.error(`❌ ${callId}: 研究主線 profile 找不到 CLOSED_POSITIONS settlement`)
      process.exit(1)
    }
    let verdict
    try {
      verdict = evaluateResearchMainlineSettlementProfile(prof, settlementResult)
    } catch (error) {
      console.error(`❌ ${callId}: 研究主線 settlement 不合格：${error.message}`)
      process.exit(1)
    }
    trace.push(`${label}: ${prof.threshold.metric}=${Number(settlementResult.return_pct).toFixed(6)}% → ${verdict}`)
    return verdict
  }

  const t = prof.threshold
  const hit = parseCmp(t?.hit)
  const miss = parseCmp(t?.miss)
  const partial = prof.tie_policy === 'none' ? null : parseCmp(t?.partial)
  if (!hit || !miss || (prof.tie_policy !== 'none' && !partial)) {
    console.error(`❌ ${callId}: threshold 認不得，整串吃不完就不猜（direction=${prof.direction}）`)
    console.error(`   hit:     ${JSON.stringify(t?.hit)}${hit ? '' : '   ← 認不得'}`)
    console.error(`   partial: ${JSON.stringify(t?.partial)}${(prof.tie_policy === 'none' || partial) ? '' : '   ← 認不得'}`)
    console.error(`   miss:    ${JSON.stringify(t?.miss)}${miss ? '' : '   ← 認不得'}`)
    console.error('   只接受 "excess <op> N" 或 "N <op> excess <op> N"；帶修飾語的散文請先 typed 化（改契約要 owner 簽字）。')
    process.exit(1)
  }
  const verdict = cmpHolds(hit, excess) ? '中'
    : partial && cmpHolds(partial, excess) ? '平手'
      : cmpHolds(miss, excess) ? '失準' : null
  if (!verdict) { console.error(`❌ ${callId}: threshold 尺有洞（excess=${excess}）`); process.exit(1) }
  trace.push(`${label}: threshold（${prof.direction}${prof.tie_policy === 'none' ? ' · no-tie' : ''}）→ ${verdict}`)
  return verdict
}

const largeHitUpgrade = (verdict, excess, trace, label, profile) => {
  if (profile?.large_hit_policy === 'none') {
    trace.push(`${label}: profile.large_hit_policy=none，不套用超額報酬大中升級`)
    return verdict
  }
  if (verdict !== '中' || Math.abs(excess) < LARGE_HIT_PP) return verdict
  trace.push(`${label}: |excess| ${Math.abs(excess).toFixed(2)} >= ${LARGE_HIT_PP}pp → 大中`)
  return '大中'
}

const expectedEffects = new Map((adjudication?.expected_effects || []).map((effect) => [effect.call_id, effect]))
if (expectedEffects.size !== (adjudication?.expected_effects || []).length) {
  console.error('❌ post_result_adjudication.expected_effects call_id 重複')
  process.exit(1)
}
const VERDICT_RANK = new Map([['失準', 0], ['平手', 1], ['中', 2], ['大中', 3]])
const classifyEffect = (baseline, effective) => {
  const delta = VERDICT_RANK.get(effective) - VERDICT_RANK.get(baseline)
  return delta > 0 ? 'favorable' : delta < 0 ? 'unfavorable' : 'unchanged'
}
const computedEffects = []

const results = []
for (const call of parent.calls || []) {
  if (call.scored === false) continue
  const code = String(call.code)
  const row = byCode.get(code)
  const trace = []
  const sourceCall = sourceByCall.get(call.call_id)
  const issuanceProfileId = sourceCall.contract_profile
  const issuanceProfile = sourceSnaps[issuanceProfileId]
  const matchingRulings = rulingsFor(sourceCall)
  if (matchingRulings.length > 1) {
    console.error(`❌ ${call.call_id}: 同時命中 ${matchingRulings.length} 個 post-result rulings，裁定不唯一`)
    process.exit(1)
  }
  const ruling = matchingRulings[0] || null
  const profileId = ruling?.effective_profile || issuanceProfileId
  const prof = ruling ? (adjudicationSnaps[profileId] || revealSnaps[profileId]) : issuanceProfile

  // 判定次序第 0 步：data_pending
  if (!row) {
    results.push({ call_id: call.call_id, code, name: call.name, quadrant: call.quadrant,
      verdict: 'data_pending', reason: '報酬掃描沒有這一檔', trace })
    continue
  }
  if (row.return_status !== 'ok' || !Number.isFinite(row.excess_pp_vs_taiex_total_return)) {
    results.push({ call_id: call.call_id, code, name: call.name, quadrant: call.quadrant,
      verdict: 'data_pending', reason: `return_status=${row.return_status}`, trace })
    continue
  }
  const excess = Number(row.excess_pp_vs_taiex_total_return)
  trace.push(`excess = ${excess.toFixed(4)} pp（${row.return_basis}）`)
  trace.push(`issuance contract: ${sourceContractRel}#${call.call_id} → ${issuanceProfileId}`)

  // 判定次序第 1 步：invalidation（issuance 端的 kill-switch，排在 threshold 之前）
  const inv = evaluationOrder.includes('invalidation')
    ? evaluateInvalidation(sourceCall, code, call.call_id)
    : { state: 'skipped', trace: [`invalidation: ${sourceContractRel} 的 evaluation_order 沒有這一步`] }
  trace.push(...inv.trace)
  if (inv.state === 'voided') trace.push('（本檔失效線已作廢，判定只走期末超額報酬）')
  if (inv.state === 'unknown') {
    // 「算不出來」不得當成「沒觸發」——那會讓 kill-switch 靜默失效。
    results.push({ call_id: call.call_id, code, name: call.name, quadrant: call.quadrant,
      verdict: 'data_pending', reason: 'invalidation 判不出來（缺逐日收盤或缺資料源的 atom）', trace })
    continue
  }

  const baselineTrace = []
  if (inv.state === 'fired') {
    baselineTrace.push(`baseline: invalidation 觸發 → ${inv.verdict}（不進 threshold）`)
  }
  let baselineVerdict = inv.state === 'fired' ? inv.verdict
    : evaluateProfile(issuanceProfile, excess, call.call_id, baselineTrace, 'baseline', row)
  baselineVerdict = largeHitUpgrade(baselineVerdict, excess, baselineTrace, 'baseline large_hit_upgrade', issuanceProfile)
  trace.push(...baselineTrace)

  let verdict = baselineVerdict
  if (ruling) {
    trace.push(`⚠ post-result owner ruling ${ruling.ruling_id}（${adjudication.decided_at}；非事前 issuance 尺）`)
    // 優先序照契約字面：`post_result_adjudication.baseline_policy` 寫的是
    // 「先用 source episode 每檔 contract_profile 算 baseline，再套本區 ruling」——
    // 沒有替 invalidation 留例外。第一版我自己發明了「invalidation 觸發後非 fixed_verdict 蓋不過」，
    // Codex Round 2 指出那條規則契約裡一個字都沒有，等於程式暗中否決合法的 owner ruling。
    // 要讓 invalidation 優先，得先把 precedence 寫進 typed 契約並簽核；在那之前照契約走。
    verdict = evaluateProfile(prof, excess, call.call_id, trace, `effective ${profileId}`, row)
    verdict = largeHitUpgrade(verdict, excess, trace, 'effective large_hit_upgrade', prof)
    const expected = expectedEffects.get(call.call_id)
    if (!expected) { console.error(`❌ ${call.call_id}: 有 post-result ruling 卻缺 expected_effects 稽核列`); process.exit(1) }
    if (expected.baseline_profile !== issuanceProfileId || expected.effective_profile !== profileId ||
        expected.baseline_verdict !== baselineVerdict || expected.effective_verdict !== verdict) {
      console.error(`❌ ${call.call_id}: owner ruling effect 漂移；宣告 ${expected.baseline_profile}/${expected.baseline_verdict} → ${expected.effective_profile}/${expected.effective_verdict}，實算 ${issuanceProfileId}/${baselineVerdict} → ${profileId}/${verdict}`)
      process.exit(1)
    }
    const computedEffect = classifyEffect(baselineVerdict, verdict)
    if (expected.effect_on_host !== computedEffect) {
      console.error(`❌ ${call.call_id}: effect_on_host 必須由 verdict 機械推導；宣告 ${expected.effect_on_host}，實算 ${computedEffect}`)
      process.exit(1)
    }
    computedEffects.push({ call_id: call.call_id, name: call.name, baseline_verdict: baselineVerdict,
      effective_verdict: verdict, effect_on_host: computedEffect })
    trace.push(`effect disclosure: ${baselineVerdict} → ${verdict}（${computedEffect}）`)
  }

  const researchSettlementResult = researchSettlementByCallId.get(call.call_id) ?? null
  const individualReturnPct = researchSettlementResult?.return_pct ?? Number(row.adj_pct)
  const researchV2 = researchSettlementResult && researchReturnBasis === 'first_trading_day_open_to_friday_close_total_return'
  const researchV3 = researchSettlementResult && researchReturnBasis === 'first_trading_day_open_to_last_trading_day_close_total_return'
  results.push({ call_id: call.call_id, code, name: call.name, quadrant: call.quadrant,
    issuance_profile: issuanceProfileId, profile: profileId, baseline_verdict: baselineVerdict,
    post_result_ruling: ruling?.ruling_id || null,
    excess_pp: Number(excess.toFixed(4)),
    metric_values: {
      excess_return_vs_taiex_total_return_pp: Number(excess.toFixed(4)),
      individual_total_return_adjusted_pct: Number(row.adj_pct),
      monday_open_to_friday_close_return_pct: (researchV2 || researchV3) ? null : researchSettlementResult?.return_pct ?? null,
      ...(researchV2 ? { first_trading_day_open_to_friday_close_return_pct: researchSettlementResult.return_pct } : {}),
      ...(researchV3 ? { first_trading_day_open_to_last_trading_day_close_return_pct: researchSettlementResult.return_pct } : {}),
    },
    individual_return_pct: Number(individualReturnPct),
    return_basis: researchSettlementResult ? researchReturnBasis : 'previous_close_to_friday_close_total_return',
    verdict, trace })
}

for (const callId of expectedEffects.keys()) {
  if (!results.some((result) => result.call_id === callId && result.post_result_ruling)) {
    console.error(`❌ ${callId}: expected_effects 有列，但沒有實際套用 post-result ruling`)
    process.exit(1)
  }
}

// ── strip ─────────────────────────────────────────────────
const VERDICTS = ['大中', '中', '失準', '平手']
const strip = Object.fromEntries(VERDICTS.map((v) => [v, results.filter((r) => r.verdict === v).length]))
const pending = results.filter((r) => r.verdict === 'data_pending').length
const baselineVerdict = (result) => result.baseline_verdict ?? result.verdict
const baselineStrip = Object.fromEntries(VERDICTS.map((v) => [
  v,
  results.filter((result) => baselineVerdict(result) === v).length,
]))
const baselinePending = results.filter((result) => baselineVerdict(result) === 'data_pending').length
// 命中率分母不含平手（契約既有口徑）
const denom = strip['大中'] + strip['中'] + strip['失準']
const baselineDenom = baselineStrip['大中'] + baselineStrip['中'] + baselineStrip['失準']
// 發布 kill-switch：只要還有 data_pending，就不產出命中率。
// 半套母體算出來的百分比看起來一樣權威，但分母已經被缺料悄悄縮小。
// **方向不是固定的**：少一筆失準會讓命中率上升，少一筆中會讓它下降
// （calls-stats 的雙向實測：EP44 37.5% → 42.9% vs → 28.6%）。
// 所以理由不是「一定灌高」，是「分子分母不再對得起來，而百分比照樣印得理直氣壯」。
// 寧可印「無法計算」，也不印一個算得出來但不誠實的數字。
const hitRate = pending > 0 || !denom
  ? null
  : ((strip['大中'] + strip['中']) / denom) * 100
const baselineHitRate = baselinePending > 0 || !baselineDenom
  ? null
  : ((baselineStrip['大中'] + baselineStrip['中']) / baselineDenom) * 100
const favorable = computedEffects.filter((effect) => effect.effect_on_host === 'favorable')
const unchanged = computedEffects.filter((effect) => effect.effect_on_host === 'unchanged')
const unfavorable = computedEffects.filter((effect) => effect.effect_on_host === 'unfavorable')
const transitionText = (effects) => effects.map((effect) =>
  `${effect.name} ${effect.baseline_verdict}→${effect.effective_verdict}`).join('、')
const disclosureParts = [
  `本次事後裁定有 ${favorable.length} 筆朝主持人有利方向移動：${transitionText(favorable) || '無'}`,
]
if (unfavorable.length) disclosureParts.push(`另有 ${unfavorable.length} 筆不利移動：${transitionText(unfavorable)}`)
if (unchanged.length) disclosureParts.push(`另有 ${unchanged.length} 筆不變：${transitionText(unchanged)}`)
const computedFavorableDisclosure = `${disclosureParts.join('；')}。不得把 ${hitRate === null ? '無法計算的' : `${hitRate.toFixed(1)}%`} 命中率寫成完全沿用事前尺的自然結果。`
const out = {
  _purpose: '機械算出的開獎結果。verdict 由契約 ＋ 報酬掃描決定，不經 LLM。',
  _ruling: adjudication
    ? `baseline 一律取 source episode 每檔 issuance contract/profile，不用象限猜。${ep.toUpperCase()} 的 post-result adjudication 只從 ${revealAdjudicationSourceRel} 讀取（${revealAdjudicationMode}）；owner rulings=${rulings.map((ruling) => ruling.ruling_id).join('、') || '無'}；invalidation_void=${invalidationVoid?.void_id || '無'}。裁定效果由 baseline/effective verdict 機械重算並與 disclosure 對帳，不反寫 source 事前尺。`
    : `baseline 一律取 source episode 每檔 issuance contract/profile，不用象限猜。${revealAdjudicationSourceRel}（${revealAdjudicationMode}）沒有 post-result adjudication。`,
  episode: ep,
  // deterministic artifact：裁定時間在 reveal post_result_adjudication.decided_at，
  // 這裡不得塞 wall-clock，否則相同輸入每次 --write 都會產生不同 bytes/hash。
  computed_at: null,
  parent_population: parentRel,
  source_contracts: sourceContractRel,
  reveal_adjudication: revealAdjudicationSourceRel,
  reveal_adjudication_mode: revealAdjudicationMode,
  baseline_strip: baselineStrip,
  baseline_data_pending: baselinePending,
  baseline_hit_rate_pct: baselineHitRate === null ? null : Number(baselineHitRate.toFixed(1)),
  baseline_hit_rate_basis: baselinePending > 0
    ? `不計算：原尺仍有 ${baselinePending} 筆 data_pending，母體不完整`
    : '原尺（大中＋中）÷（大中＋中＋失準）；平手不進分母',
  strip,
  data_pending: pending,
  hit_rate_pct: hitRate === null ? null : Number(hitRate.toFixed(1)),
  hit_rate_basis: pending > 0
    ? `不計算：仍有 ${pending} 筆 data_pending，母體不完整（缺料縮分母算出來的百分比不誠實）`
    : '（大中＋中）÷（大中＋中＋失準）；平手不進分母',
  results,
}

function buildCardFirstScoringPopulation() {
  const cardEvidence = parent.card_source
  const cardPath = typeof cardEvidence === 'string' ? path.join(podcastDir, cardEvidence) : null
  if (!cardPath || !fs.existsSync(cardPath)) {
    console.error(`❌ ${parentRel} 缺可讀 card_source；不得憑空建立 scoring-population card_evidence`)
    process.exit(1)
  }
  const proofRank = { absent: -1, local_seal: 0, url_claimed: 1, url_verified: 2 }
  const publicationProofLevel = (parent.published_versions || []).reduce((best, version) => {
    const type = version.proof?.type ?? (version.url ? 'url_claimed' : 'local_seal')
    return (proofRank[type] ?? -1) > proofRank[best] ? type : best
  }, 'absent')
  const callsById = new Map(scoredParent.map((call) => [call.call_id, call]))
  const items = results.map((result) => {
    const call = callsById.get(result.call_id)
    const row = byCode.get(result.code)
    if (!call || !row || String(call.code) !== result.code || call.name !== result.name) {
      console.error(`❌ ${result.call_id}: 無法由 frozen published call ＋ reveal row 建立 scoring item`)
      process.exit(1)
    }
    return {
      id: `卡④-${result.call_id}`,
      stock: `${result.code} ${result.name}`,
      verdict: result.verdict,
      excess_pp: result.excess_pp,
      layer: 'card',
      spoken_in_broadcast: false,
      card_evidence: cardEvidence,
      case_status: 'closed',
      quadrant: `q${call.quadrant}`,
      slot: call.slot,
      raw_return_pct: ['monday_open_to_friday_close_total_return', 'first_trading_day_open_to_friday_close_total_return', 'first_trading_day_open_to_last_trading_day_close_total_return'].includes(result.return_basis)
        ? result.individual_return_pct
        : row.raw_pct,
      published_return_pct: ['monday_open_to_friday_close_total_return', 'first_trading_day_open_to_friday_close_total_return', 'first_trading_day_open_to_last_trading_day_close_total_return'].includes(result.return_basis)
        ? Number(result.individual_return_pct.toFixed(4))
        : row.published_return_pct,
      metric_values: result.metric_values,
      contract_profile: result.issuance_profile,
      verdict_trace: result.trace,
      effective_profile: result.profile,
      baseline_verdict: result.baseline_verdict,
      post_result_ruling: result.post_result_ruling,
      effect_on_host: expectedEffects.get(result.call_id)?.effect_on_host ?? null,
    }
  })
  return {
    episode: ep.toUpperCase(),
    call_episode: String(srcEp).toUpperCase(),
    reveal_date: scan.meta?.resolved_end,
    forecast_role_policy: parent.forecast_role_policy,
    _forecast_role_note: '卡④四象限為計分角色；卡③籌碼具名不計分。',
    scoring_basis: 'total_return_adjusted vs TAIEX 發行量加權股價報酬指數（TWSE MI_INDEX type=IND）',
    verification_status: 'computed',
    publication_proof_level: publicationProofLevel,
    publication_proof_note: publicationProofLevel === 'absent'
      ? `${String(srcEp).toUpperCase()} published-calls.json 沒有發布版本；母體與卡 bytes 可驗，但不得宣稱已公開。`
      : `${String(srcEp).toUpperCase()} publication proof level=${publicationProofLevel}。`,
    note: '本檔由 tools/compute-verdicts.mjs --write 從 frozen published-calls、reveal scan、source issuance contract 與 reveal adjudication 建立；不得手改派生欄。',
    expected_strip: strip,
    hit_rate_pct: out.hit_rate_pct,
    hit_rate_basis: out.hit_rate_basis,
    items,
    withdrawn: [],
    broadcast_disclosure: [],
    legacy_closure: [],
    observation_only: [],
    _verdict_vocab: VERDICTS,
    _ruleset: {
      benchmark: scan.meta?._benchmark_source ?? null,
      evaluation_order: evaluationOrder,
    },
    verdict_provenance: {
      source_contracts: sourceContractRel,
      reveal_adjudication: revealAdjudicationSourceRel,
      reveal_adjudication_mode: revealAdjudicationMode,
      post_result_adjudication: adjudication ? {
        schema_version: adjudication.schema_version ?? null,
        source_episode: adjudication.source_episode,
        target_episode: adjudication.target_episode ?? ep.toUpperCase(),
        decided_at: adjudication.decided_at ?? invalidationVoid?.decided_at ?? null,
        authority: adjudication.authority,
        timing: adjudication.timing,
        authority_provenance: adjudication.authority_provenance ?? null,
        invalidation_void: invalidationVoid,
        favorable_effect_disclosure: computedFavorableDisclosure,
        effects: computedEffects,
      } : null,
    },
  }
}

// ── 輸出 ───────────────────────────────────────────────────
console.log(`=== ${ep.toUpperCase()} 機械開獎（母體 ${parentRel}）===`)
for (const r of results) {
  const ex = r.excess_pp === undefined ? '—' : `${r.excess_pp > 0 ? '+' : ''}${r.excess_pp.toFixed(2)}pp`
  console.log(`  ${r.code} ${String(r.name).padEnd(4)} q${r.quadrant}  ${String(r.verdict).padEnd(5)} ${ex.padStart(10)}`)
  for (const t of r.trace) console.log(`      ${t}`)
  if (r.reason) console.log(`      ⚠ ${r.reason}`)
}
console.log(`\nstrip: ${VERDICTS.map((v) => `${strip[v]} ${v}`).join(' / ')}` +
  (pending ? ` / ${pending} data_pending` : '') +
  (hitRate === null ? '' : ` ＝ 命中率 ${hitRate.toFixed(1)}%`))
if (pending > 0) {
  console.log(`⚠ 命中率不計算：${pending} 筆 data_pending，母體不完整。`)
  console.log('  半套母體的百分比看起來一樣權威，但分母已被缺料悄悄縮小；補齊資料再算。')
}

// 揭露句的驗證刻意排在輸出之後：這兩條一旦 BLOCK 就什麼都不印，
// 診斷資訊反而看不到——2026-08-21 加測試時實際被這個順序絆到一次。
if (adjudication && pending > 0) {
  // 揭露句裡含命中率；母體不完整時它本來就無從驗起。
  // 明說「無法驗證」而不是報成「不一致」——後者會讓人去改揭露句，那是修錯地方。
  console.error(`❌ 母體不完整（${pending} 筆 data_pending），無法驗證 post_result_adjudication._favorable_effect_disclosure`)
  console.error('   先把 data_pending 補齊（逐日收盤／invalidation 資料源），再驗揭露句。')
  process.exit(1)
}
if (adjudication && adjudication._favorable_effect_disclosure !== computedFavorableDisclosure) {
  console.error('❌ post_result_adjudication._favorable_effect_disclosure 與機械重算不一致')
  console.error(`   declared: ${adjudication._favorable_effect_disclosure || '（缺）'}`)
  console.error(`   computed: ${computedFavorableDisclosure}`)
  process.exit(1)
}

let exitCode = 0

if (doVerify) {
  const popPath = path.join(podcastDir, ep, 'scoring-population.json')
  if (!fs.existsSync(popPath)) {
    console.log('\n--verify：無 scoring-population.json 可比對')
  } else {
    const pop = JSON.parse(fs.readFileSync(popPath, 'utf8'))
    const byCall = new Map((pop.items || []).map((i) => [String(i.stock).split(' ')[0], i]))
    const diffs = []
    // 舊版只單向掃 results ⊆ pop，而且只比 verdict。於是
    //   (a) pop 多出來的列沒人管，(b) excess_pp 可以跟 verdict 對不上，
    //   (c) 對外真正印出去的 `hit_rate_pct` **完全沒有驗證者**
    //       （實測改成 99.9，這支與 check-scoring-population 都 PASS）。
    //       註：`expected_strip` 本來就有人驗——check-scoring-population 會比它與 items 計數；
    //       零驗證的只有 hit_rate_pct 這一個欄位，別把兩者混講。
    for (const r of results) {
      const it = byCall.get(r.code)
      if (!it) { diffs.push(`${r.code} ${r.name}: 現有母體沒有這一檔`); continue }
      if (it.verdict !== r.verdict) diffs.push(`${r.code} ${r.name}: verdict 現有「${it.verdict}」vs 機械「${r.verdict}」`)
      if (r.excess_pp !== undefined && it.excess_pp !== undefined &&
          Number(it.excess_pp) !== Number(r.excess_pp)) {
        diffs.push(`${r.code} ${r.name}: excess_pp 現有 ${it.excess_pp} vs 機械 ${r.excess_pp}`)
      }
    }
    // 反向：現有母體多出來的列（機械算不到）也是不一致
    const computedCodes = new Set(results.map((r) => r.code))
    for (const code of byCall.keys()) {
      if (!computedCodes.has(code)) diffs.push(`${code}: 現有母體有這一檔，機械算不到（母體多列）`)
    }
    // 對外印出去的兩個數字：逐項比對，不再只比逐檔 verdict
    for (const verdict of VERDICTS) {
      const declared = pop.expected_strip?.[verdict]
      if (declared === undefined) { diffs.push(`expected_strip 缺「${verdict}」`); continue }
      if (Number(declared) !== strip[verdict]) {
        diffs.push(`expected_strip.${verdict}: 現有 ${declared} vs 機械 ${strip[verdict]}`)
      }
    }
    const declaredRate = pop.hit_rate_pct === undefined ? null : pop.hit_rate_pct
    const computedRate = hitRate === null ? null : Number(hitRate.toFixed(1))
    if (declaredRate !== computedRate) {
      diffs.push(`hit_rate_pct: 現有 ${declaredRate === null ? '（缺／null）' : declaredRate} vs 機械 ${computedRate === null ? '無法計算' : computedRate}`)
    }
    console.log('')
    if (diffs.length) {
      console.error(`❌ --verify：${diffs.length} 項與現有 scoring-population.json 不一致`)
      diffs.forEach((d) => console.error(`   ${d}`))
      console.error('   不一致不代表機械錯——也可能是現有檔是人工填的舊尺。逐筆看 trace 再定。')
      exitCode = 1
    } else {
      console.log(`PASS --verify：${results.length} 筆逐檔 verdict/excess ＋ expected_strip ＋ hit_rate_pct 全部一致`)
    }
  }
}

if (doWrite) {
  const p = path.join(podcastDir, ep, 'verdicts.computed.json')
  fs.writeFileSync(p, `${JSON.stringify(out, null, 2)}\n`)
  console.log(`\n寫出 ${ep}/verdicts.computed.json`)
  const populationPath = path.join(podcastDir, ep, 'scoring-population.json')
  if (!fs.existsSync(populationPath)) {
    fs.writeFileSync(populationPath, `${JSON.stringify(buildCardFirstScoringPopulation(), null, 2)}\n`)
    console.log(`建立 ${ep}/scoring-population.json（frozen card-first 母體）`)
  }
}

if (doSyncScoringPopulation) {
  const rel = `${ep}/scoring-population.json`
  const p = path.join(podcastDir, rel)
  if (!fs.existsSync(p)) {
    console.error(`❌ --sync-scoring-population：缺 ${rel}；本 producer 只對齊既有 card-first 母體，不自行發明證據列`)
    process.exit(1)
  }
  if (pending) {
    console.error(`❌ --sync-scoring-population：仍有 ${pending} 筆 data_pending，不寫半套終局`)
    process.exit(1)
  }
  const pop = JSON.parse(fs.readFileSync(p, 'utf8'))
  const resultByCode = new Map(results.map((result) => [result.code, result]))
  const itemCodes = (pop.items || []).map((item) => String(item.stock || '').match(/\d{4,6}[A-Z]?/)?.[0] ?? null)
  const missing = [...resultByCode.keys()].filter((code) => !itemCodes.includes(code))
  const extra = itemCodes.filter((code) => !resultByCode.has(code))
  if (missing.length || extra.length || itemCodes.some((code) => !code)) {
    console.error(`❌ --sync-scoring-population：母體不相等（missing=${missing.join(',') || 'none'}；extra=${extra.join(',') || 'none'}）`)
    process.exit(1)
  }
  pop.verification_status = 'computed'
  pop.note = 'items 由 tools/compute-verdicts.mjs --sync-scoring-population 對齊；verdict/excess/profile/trace 不得手改，改判定要回到 source issuance contract 與 reveal adjudication。'
  pop.expected_strip = strip
  pop.hit_rate_pct = out.hit_rate_pct
  pop.hit_rate_basis = out.hit_rate_basis
  pop.verdict_provenance = {
    source_contracts: sourceContractRel,
    reveal_adjudication: revealAdjudicationSourceRel,
    reveal_adjudication_mode: revealAdjudicationMode,
    post_result_adjudication: adjudication ? {
      schema_version: adjudication.schema_version,
      source_episode: adjudication.source_episode,
      target_episode: adjudication.target_episode,
      decided_at: adjudication.decided_at,
      authority: adjudication.authority,
      timing: adjudication.timing,
      authority_provenance: adjudication.authority_provenance,
      invalidation_void: invalidationVoid,
      favorable_effect_disclosure: computedFavorableDisclosure,
      effects: computedEffects,
    } : null,
  }
  pop.items = pop.items.map((item) => {
    const code = String(item.stock).match(/\d{4,6}[A-Z]?/)[0]
    const result = resultByCode.get(code)
    return {
      ...item,
      verdict: result.verdict,
      excess_pp: result.excess_pp,
      metric_values: result.metric_values,
      contract_profile: result.issuance_profile,
      effective_profile: result.profile,
      baseline_verdict: result.baseline_verdict,
      post_result_ruling: result.post_result_ruling,
      effect_on_host: expectedEffects.get(result.call_id)?.effect_on_host ?? null,
      verdict_trace: result.trace,
    }
  })
  fs.writeFileSync(p, `${JSON.stringify(pop, null, 2)}\n`)
  console.log(`\nSYNCED: ${rel}（保留 ${pop.items.length} 筆 card/evidence 欄，只覆寫機械 verdict 派生欄）`)
}

process.exit(exitCode)
