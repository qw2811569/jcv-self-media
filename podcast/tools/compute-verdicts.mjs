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
//   全部 → 法人型 invalidation atom 一律不計分（實查 EP42 七檔從沒觸發過）
//
// 用法：
//   node tools/compute-verdicts.mjs ep42                    # 算，印表
//   node tools/compute-verdicts.mjs ep42 --write            # 寫進 ep42/verdicts.computed.json
//   node tools/compute-verdicts.mjs ep42 --verify           # 比對現有 scoring-population.json
//   node tools/compute-verdicts.mjs ep42 --legacy-two-stage # 只供回放 2026-08-01 舊尺

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const podcastDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const argv = process.argv.slice(2)
const ep = argv.find((a) => /^ep\d+$/.test(a))
const arg = (f) => { const i = argv.indexOf(f); return i >= 0 ? argv[i + 1] : null }
const doWrite = argv.includes('--write')
const doVerify = argv.includes('--verify')
const legacyTwoStage = argv.includes('--legacy-two-stage')

if (!ep) {
  console.error('用法：node tools/compute-verdicts.mjs ep42 [--write] [--verify] [--daily <json>]')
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

// ── 輸入 ───────────────────────────────────────────────────
const contractTriplet = [
  ep + '/forecast-contracts.json',
  ep + '/reveal-scan-contract.json',
  ep + '/definition-lock.json',
]
const missingContracts = contractTriplet.filter((rel) => !fs.existsSync(path.join(podcastDir, rel)))
if (missingContracts.length) {
  const publishedPath = path.join(podcastDir, ep, 'published-calls.json')
  let legacy = false
  if (fs.existsSync(publishedPath)) {
    const published = JSON.parse(fs.readFileSync(publishedPath, 'utf8'))
    legacy = String(published.forecast_role_policy || '').startsWith('legacy')
  }
  console.error(
    '❌ ' + (legacy ? 'LEGACY_CONTRACT_GAP' : 'CONTRACT_GAP') + ': ' +
    ep.toUpperCase() + ' 缺 ' + missingContracts.join(', '),
  )
  console.error('   compute-verdicts 不會把缺契約降級成 data_pending，也不會覆寫事後凍結的 verdict 檔。')
  process.exit(1)
}
const contracts = readJson(`${ep}/forecast-contracts.json`)
const scan = readJson(`${ep}/reveal-scan-contract.json`)
const lock = readJson(`${ep}/definition-lock.json`)

// 母體來自 definition-lock 指名的來源集的 issuance snapshot。
// `forecast-contracts.parent_population` 只寫檔名（'published-calls.json'），不含集號，
// 集號的權威是 definition-lock.scoring_population.source_episode（開工第一件事就鎖的那個）。
const srcEp = lock?.scoring_population?.source_episode
if (!srcEp) { console.error('❌ definition-lock.scoring_population.source_episode 缺——母體來源沒鎖'); process.exit(1) }
const parentRel = `${String(srcEp).toLowerCase()}/${contracts.parent_population || 'published-calls.json'}`
const parent = readJson(parentRel)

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

// ②格 stage_a（窗內紅天數）已於 2026-08-08 裁定作廢，不再參與現行判定。
// daily 讀入與 redDays() 保留只供歷史回放（EP42 舊尺審計）。
const dailyPath = arg('--daily') || path.join(podcastDir, ep, 'reveal-daily.json')
const dailyDoc = fs.existsSync(dailyPath) ? JSON.parse(fs.readFileSync(dailyPath, 'utf8')) : null
const daily = dailyDoc?.series || null
const baseDay = dailyDoc?.base_day || null
const officialDays = dailyDoc?.official_trading_days || null

// ── 尺：把散文 threshold 解析成可執行判斷 ──────────────────
// 契約裡 threshold 目前是自然語言字串（"excess > +2"），R2/R3 已定案要 typed 化。
// 在 typed 化落地前，這裡只認得下面這組固定樣式，**認不得就 throw**——
// 絕不猜，否則就是把歧義程式化（Codex R2 §Phase2 原話）。
const parseCmp = (s) => {
  // band 必須先試；否則單邊 regex 會先咬到後半段 excess <= +2，
  // 把 q1 的 miss 分支變成不可達，並把失準假報成平手。
  const band = String(s).match(/([+-]?\d+(?:\.\d+)?)\s*<=\s*excess\s*<=\s*([+-]?\d+(?:\.\d+)?)/)
  if (band) return { op: 'band', lo: Number(band[1]), hi: Number(band[2]) }
  const m = String(s).match(/excess\s*(<=|>=|<|>)\s*([+-]?\d+(?:\.\d+)?)/)
  if (m) return { op: m[1], value: Number(m[2]) }
  return null
}
{
  const band = parseCmp('-2 <= excess <= +2')
  if (!band || band.op !== 'band' || band.lo !== -2 || band.hi !== 2) {
    console.error('❌ parseCmp 自我檢查失敗：partial band 沒被解析成 -2..+2')
    process.exit(1)
  }
}
const cmpHolds = (c, x) => {
  if (!c) return false
  if (c.op === 'band') return x >= c.lo && x <= c.hi
  if (c.op === '<') return x < c.value
  if (c.op === '<=') return x <= c.value
  if (c.op === '>') return x > c.value
  if (c.op === '>=') return x >= c.value
  return false
}

const LARGE_HIT_PP = (() => {
  const m = String(contracts.large_hit_rule || '').match(/>=\s*(\d+(?:\.\d+)?)\s*pp/)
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

// ── 主計算 ─────────────────────────────────────────────────
const byCode = new Map(scan.rows.map((r) => [String(r.id), r]))
const snaps = contracts.profile_snapshots || {}
const QUADRANT_PROFILE = {
  1: 'quadrants-v2.q1-latent@1',
  2: 'quadrants-v2.q2-no-chase@2',
  3: 'quadrants-v2.q3-flow-out@1',
  4: 'quadrants-v2.q4-divergence-avoid@1',
}

// 舊 reveal schema 只有 published_return_pct，沒有相對報酬欄位。
// return_status=ok 代表個股報酬已齊，不代表 runner 擁有可判定的 benchmark；
// 這種 shape 必須明確 ABORT，絕不能包裝成 data_pending。
const schemaGapCalls = (parent.calls || []).filter((call) => {
  if (call.scored === false) return false
  const row = byCode.get(String(call.code))
  return row?.return_status === 'ok' &&
    !Number.isFinite(row.excess_pp_vs_taiex_total_return)
})
if (schemaGapCalls.length) {
  const legacyCount = schemaGapCalls.filter((call) => {
    const row = byCode.get(String(call.code))
    return Number.isFinite(row?.published_return_pct)
  }).length
  console.error(
    '❌ RETURN_SCHEMA_GAP: ' + ep.toUpperCase() + ' 有 ' + schemaGapCalls.length +
    ' 筆 return_status=ok，卻缺 excess_pp_vs_taiex_total_return。',
  )
  console.error(
    '   其中 ' + legacyCount +
    ' 筆只有 published_return_pct；runner 無法憑個股報酬猜 benchmark，拒絕假報 data_pending。',
  )
  console.error('   calls: ' + schemaGapCalls.map((call) => call.call_id).join(', '))
  process.exit(1)
}

const results = []
for (const call of parent.calls || []) {
  if (call.scored === false) continue
  const code = String(call.code)
  const row = byCode.get(code)
  const trace = []
  const profileId = QUADRANT_PROFILE[call.quadrant]
  const prof = snaps[profileId]

  // 判定次序第 0 步：data_pending
  if (!row) {
    results.push({ call_id: call.call_id, code, name: call.name, quadrant: call.quadrant,
      verdict: 'data_pending', reason: '報酬掃描沒有這一檔', trace })
    continue
  }
  if (row.return_status !== 'ok') {
    results.push({ call_id: call.call_id, code, name: call.name, quadrant: call.quadrant,
      verdict: 'data_pending', reason: `return_status=${row.return_status}`, trace })
    continue
  }
  if (!Number.isFinite(row.excess_pp_vs_taiex_total_return)) {
    console.error(`❌ ${call.call_id}: return_status=ok 但缺 excess_pp_vs_taiex_total_return`)
    process.exit(1)
  }
  if (!prof) {
    console.error(`❌ ${call.call_id}: 象限 ${call.quadrant} 找不到 profile ${profileId}`)
    process.exit(1)
  }

  const excess = Number(row.excess_pp_vs_taiex_total_return)
  trace.push(`excess = ${excess.toFixed(4)} pp（${row.return_basis}）`)

  let verdict

  if (prof.direction === 'two_stage_no_chase' && !legacyTwoStage) {
    // ② 格：2026-08-08 裁定，窗內收紅天數（stage_a）路徑作廢，
    // 現行尺改成期末超額 <= 0 為中、> 0 為失準；舊 contract 裡的
    // stage_b +2pp 邊界只屬於凍結帳，不得拿來算現行尺。
    trace.push('②格裁定（2026-08-08）：窗內收紅天數路徑作廢，一律期末超額報酬')
    verdict = excess <= 0 ? '中' : '失準'
    trace.push(excess <= 0
      ? '期末超額 <= 0 → 中（沒有跑贏報酬指數）'
      : '期末超額 > 0 → 失準（跑贏報酬指數）')
  } else if (prof.direction === 'two_stage_no_chase') {
    // ② 格：先 stage_a，未觸發才 stage_b
    const series = daily?.[code]
    const rd = redDays(series)
    if (!rd) {
      results.push({ call_id: call.call_id, code, name: call.name, quadrant: call.quadrant, profile: profileId,
        verdict: 'data_pending', reason: '② 格 stage_a 需要窗內逐日收盤／開盤，未提供（--daily）', trace })
      continue
    }
    const need = Number(String(prof.stage_a_red_day_guard.threshold).match(/>=\s*(\d+)/)?.[1] ?? 3)
    // 分母是官方交易日數，不是這一檔實際有幾天報價——契約明定停牌不縮分母
    const denom = officialDays ?? rd.counted
    if (rd.counted < denom) trace.push(`⚠ 本檔只有 ${rd.counted}/${denom} 個觀察日（停牌或缺價），分母仍用官方 ${denom}`)
    trace.push(`stage_a: 對前日收漲 ${rd.upVsPrev} 天 · 紅K ${rd.redK} 天 → max ${rd.max}/${denom}（門檻 >= ${need}）`)
    if (rd.max >= need) {
      verdict = prof.stage_a_red_day_guard.verdict_if_fired || '失準'
      trace.push(`stage_a 觸發 → ${verdict}（不聽勸去追的人沒被傷到，警語沒價值）`)
      results.push({ call_id: call.call_id, code, name: call.name, quadrant: call.quadrant, profile: profileId,
        excess_pp: Number(excess.toFixed(4)), verdict, stage: 'a', trace })
      continue
    }
    trace.push('stage_a 未觸發 → 走 stage_b 勸退尺')
    const sb = prof.stage_b_threshold
    const hit = parseCmp(sb.hit)
    const miss = parseCmp(sb.miss)
    if (!hit || !miss) { console.error(`❌ ${call.call_id}: stage_b threshold 解析不了（${sb.hit} / ${sb.miss}）`); process.exit(1) }
    verdict = cmpHolds(hit, excess) ? '中' : cmpHolds(miss, excess) ? '失準' : null
    if (!verdict) { console.error(`❌ ${call.call_id}: stage_b 兩條都不成立，尺有洞（excess=${excess}）`); process.exit(1) }
    trace.push(`stage_b: ${verdict}（勸退尺無平手帶）`)
  } else {
    // ①③④：純期末超額
    const t = prof.threshold
    const hit = parseCmp(t.hit)
    const partial = parseCmp(t.partial)
    const miss = parseCmp(t.miss)
    if (!hit || !miss) { console.error(`❌ ${call.call_id}: threshold 解析不了`); process.exit(1) }
    verdict = cmpHolds(hit, excess) ? '中'
      : cmpHolds(partial, excess) ? '平手'
        : cmpHolds(miss, excess) ? '失準' : null
    if (!verdict) { console.error(`❌ ${call.call_id}: 三條都不成立，尺有洞（excess=${excess}）`); process.exit(1) }
    trace.push(`threshold（${prof.direction}）→ ${verdict}`)
  }

  // large_hit_upgrade
  if (verdict === '中' && Math.abs(excess) >= LARGE_HIT_PP) {
    verdict = '大中'
    trace.push(`large_hit_upgrade: |excess| ${Math.abs(excess).toFixed(2)} >= ${LARGE_HIT_PP}pp → 大中`)
  }

  results.push({ call_id: call.call_id, code, name: call.name, quadrant: call.quadrant, profile: profileId,
    excess_pp: Number(excess.toFixed(4)), verdict, trace })
}

// ── strip ─────────────────────────────────────────────────
const VERDICTS = ['大中', '中', '失準', '平手']
const strip = Object.fromEntries(VERDICTS.map((v) => [v, results.filter((r) => r.verdict === v).length]))
const pending = results.filter((r) => r.verdict === 'data_pending').length
// 命中率分母不含平手（契約既有口徑）
const denom = strip['大中'] + strip['中'] + strip['失準']
const hitRate = denom ? ((strip['大中'] + strip['中']) / denom) * 100 : null

const out = {
  _purpose: '機械算出的開獎結果。verdict 由契約 ＋ 報酬掃描決定，不經 LLM。',
  _ruling: '2026-08-08 主持人裁定：全格一律用期末超額報酬（total_return_adjusted vs 發行量加權股價報酬指數）。②格原本的「窗內收紅天數」路徑判法作廢——大盤上漲時它會把所有勸退判成失敗，量錯了東西。取代 2026-08-01 裁定。',
  episode: ep,
  computed_at: null,
  parent_population: parentRel,
  strip,
  data_pending: pending,
  hit_rate_pct: hitRate === null ? null : Number(hitRate.toFixed(1)),
  hit_rate_basis: '（大中＋中）÷（大中＋中＋失準）；平手不進分母',
  results,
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

let exitCode = 0

if (doVerify) {
  const popPath = path.join(podcastDir, ep, 'scoring-population.json')
  if (!fs.existsSync(popPath)) {
    console.log('\n--verify：無 scoring-population.json 可比對')
  } else {
    const pop = JSON.parse(fs.readFileSync(popPath, 'utf8'))
    const byCall = new Map((pop.items || []).map((i) => [String(i.stock).split(' ')[0], i]))
    const diffs = []
    for (const r of results) {
      const it = byCall.get(r.code)
      if (!it) { diffs.push(`${r.code} ${r.name}: 現有母體沒有這一檔`); continue }
      if (it.verdict !== r.verdict) diffs.push(`${r.code} ${r.name}: 現有「${it.verdict}」vs 機械「${r.verdict}」`)
    }
    console.log('')
    if (diffs.length) {
      console.error(`❌ --verify：${diffs.length} 筆與現有 scoring-population.json 不一致`)
      diffs.forEach((d) => console.error(`   ${d}`))
      console.error('   不一致不代表機械錯——也可能是現有檔是人工填的舊尺。逐筆看 trace 再定。')
      exitCode = 1
    } else {
      console.log(`PASS --verify：${results.length} 筆與現有 scoring-population.json 完全一致`)
    }
  }
}

if (doWrite) {
  const p = path.join(podcastDir, ep, 'verdicts.computed.json')
  fs.writeFileSync(p, `${JSON.stringify(out, null, 2)}\n`)
  console.log(`\n寫出 ${ep}/verdicts.computed.json`)
}

process.exit(exitCode)
