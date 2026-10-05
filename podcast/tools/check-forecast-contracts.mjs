#!/usr/bin/env node
import { Q1_TRIAL_PROFILE_ID, isQ1TrialCard, validateQ1TrialProfiles } from './lib/q1-rule-trial.mjs'
// check-forecast-contracts.mjs — 契約覆蓋 gate（Codex R17 C3 · Q3 裁決）
//
// 規則：契約檔的 call_id 集合必須「完全等於」published-calls 的計分母體，不是子集也不是超集。
// 只替部分股寫契約＝其餘檔到開獎才臨場決定判準＝事後改尺。
//
// 用法：node tools/check-forecast-contracts.mjs ep40
//
// BLOCK：
//   (a) 契約缺檔／多檔（exact equality 不成立）
//   (b) 契約檔複製了人口欄位（stock/name/groups/named_constituents）→ 第二母體
//   (c) contract_profile 不在 profile_snapshots 內
//   (d) 缺 window／benchmark／evaluation_order
//   (e) window 與 published-calls 不一致
import fs from 'node:fs'
import path from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { parseCmp, atomProblems, invalidationAuthorityProblems } from './lib/threshold-grammar.mjs'
import { evaluationOrderProblems } from './lib/evaluation-plan.mjs'
import { q4ReturnBandProblems, Q4_RETURN_BAND_DIRECTION } from './lib/q4-return-band.mjs'
import { sha256File, validatePublicIssuance } from './lib/biaotai-public-issuance.mjs'
import { validateHybridQuadrantSelection } from './lib/hybrid-quadrant-selection.mjs'
import {
  RESEARCH_MAINLINE_SETTLEMENT_DIRECTION,
  researchMainlineSettlementProfileProblems,
} from './lib/research-mainline-settlement-profile.mjs'

const epArg = process.argv[2]
if (!epArg) {
  console.error('用法：node tools/check-forecast-contracts.mjs ep40')
  process.exit(2)
}
const podcastDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const contractPath = path.join(podcastDir, epArg, 'forecast-contracts.json')
const popPath = path.join(podcastDir, epArg, 'published-calls.json')
for (const [p, label] of [[contractPath, 'forecast-contracts.json'], [popPath, 'published-calls.json']]) {
  if (!fs.existsSync(p)) {
    console.error(`找不到 ${epArg}/${label}`)
    process.exit(2)
  }
}
const contract = JSON.parse(fs.readFileSync(contractPath, 'utf8'))
const pop = JSON.parse(fs.readFileSync(popPath, 'utf8'))
const frozenPath = path.join(podcastDir, epArg, 'frozen-calls.json')
const frozen = fs.existsSync(frozenPath) ? JSON.parse(fs.readFileSync(frozenPath, 'utf8')) : null
const scanPath = path.join(podcastDir, epArg, 'biaotai-scan.json')
const scan = fs.existsSync(scanPath) ? JSON.parse(fs.readFileSync(scanPath, 'utf8')) : null

// ── 原子方向 × profile 相容性（2026-07-31 R3 兩方共同要求的根因 gate）─────────
// 事故：EP40 的「跌破 165.5」是 q2-high-hold@1（outperform）下寫的，被沿用進
// q2-no-chase@2（勸退尺）執行。跌破在勸退尺下是「警語應驗」不是「論述失效」，方向整個相反，
// 直接把兩檔說對的判成說錯。當時 checker 完全看不見——它只驗覆蓋、profile 存在、connector。
//
// 通用不變式：**invalidation 原子的方向 ＝ profile hit 方向的否定。**
//   outperform（hit＝漲贏）        → 失效＝breakdown（跌破）
//   underperform（hit＝跌贏）      → 失效＝breakout／recover（突破／站回）
//   two_stage_no_chase（勸退）     → 失效＝breakout，且 reducer 必須 sustained
//     （單日穿刺後反轉＝追高的人被傷＝警語應驗，any_window 會誤判失準）
const EXPECT_DIR = {
  outperform: ['breakdown'],
  underperform: ['breakout', 'recover'],
  two_stage_no_chase: ['breakout'],
  risk_reward_no_position: ['breakout'],
  [Q4_RETURN_BAND_DIRECTION]: ['breakout'],
}
function checkAtomDirection(pack, push) {
  const snaps = pack.profile_snapshots ?? {}
  for (const call of pack.contracts ?? []) {
    const prof = snaps[call.contract_profile]
    if (!prof) continue
    const want = EXPECT_DIR[prof.direction]
    const inv = (call.overrides ?? {}).invalidation
    for (const atom of inv?.atoms ?? []) {
      if (atom?.metric !== 'close') continue
      if (!atom.direction) {
        push(`${call.call_id}: 價格原子沒宣告 direction — 沒有方向就無法機械判斷它跟 profile 相不相容`)
        continue
      }
      if (want && !want.includes(atom.direction)) {
        push(
          `${call.call_id}: 原子方向「${atom.direction}」與 profile ${call.contract_profile}` +
          `（direction=${prof.direction}）不相容，應為 ${want.join(' 或 ')} — ` +
          '這正是 2026-07-31 把緯創／鴻海誤判失準的那個 bug'
        )
      }
      if (prof.direction === 'two_stage_no_chase' && atom.reducer === 'any_window') {
        push(
          `${call.call_id}: 勸退尺的突破型原子不得用 any_window — ` +
          '單日穿刺後反轉代表追高的人被傷、警語應驗，應改 sustained_n_of_window'
        )
      }
    }
  }
}

const errors = []
checkAtomDirection(contract, (m) => errors.push(m))

const trialCardDataPath = path.join(podcastDir, epArg, '下週族群風向', 'card-data.json')
let publicCardData
try {
  publicCardData = fs.existsSync(trialCardDataPath)
    ? JSON.parse(fs.readFileSync(trialCardDataPath, 'utf8'))
    : undefined
} catch (error) {
  errors.push(`下週族群風向 card-data 無法讀取/解析：${error.message}`)
}

let verifiedHybrid = null
if (isQ1TrialCard(publicCardData)) {
  try {
    verifiedHybrid = validateHybridQuadrantSelection({ podcastDir, episodeDir: path.join(podcastDir, epArg),
      cardData: publicCardData, scan,
      finalization: JSON.parse(fs.readFileSync(path.join(podcastDir, epArg, 'selection-finalization.json'), 'utf8')) })
  } catch (error) { errors.push(`trial Q1 權威鏈無法驗證：${error.message}`) }
}

const DECAY_QUALIFIER = 'buy_flow_decay_below_50pct'
const statusCodeForLabel = (value) => String(value ?? '').includes('衰退') ? 'continuation_decay' : null
const publishedByCall = new Map((pop.calls ?? []).map((c) => [c.call_id ?? `${pop.episode}-${c.code}`, c]))
const frozenByCall = new Map((frozen?.calls ?? []).map((c) => [c.call_id, c]))
const scanStatusByCode = new Map((scan?.evidence ?? []).map((row) => [
  String(row.stock_id),
  typeof row.status === 'string' ? row.status : row.status?.label ?? null,
]))
const qualifierInfo = new Map()

for (const callId of new Set([...publishedByCall.keys(), ...frozenByCall.keys()])) {
  const publishedCall = publishedByCall.get(callId) ?? {}
  const frozenCall = frozenByCall.get(callId) ?? {}
  const sourceStatus = publishedCall.source_status ?? frozenCall.source_status ?? null
  const sourceStatusCode = publishedCall.source_status_code ?? frozenCall.source_status_code ?? statusCodeForLabel(sourceStatus)
  const code = String(publishedCall.code ?? callId.match(/(\d{4,6}[A-Z]?)$/)?.[1] ?? '')
  // Trial Q1 has its own typed issuance and scoring profile, independent of the legacy signal label.
  const trialQ1 = sourceStatusCode === 'q1_rule_trial' && isQ1TrialCard(publicCardData)
    && Number(publishedCall.quadrant ?? frozenCall.quadrant) === 1
    && verifiedHybrid?.q1_stock_ids.includes(code)
  const scanStatus = trialQ1 ? null : scanStatusByCode.get(code) ?? null
  const scanStatusCode = statusCodeForLabel(scanStatus)
  const qualifiers = new Set([
    ...(publishedCall.issuance_qualifiers ?? []),
    ...(frozenCall.issuance_qualifiers ?? []),
  ])
  const statusSaysDecay = sourceStatusCode === 'continuation_decay'
  if (scanStatusCode === 'continuation_decay' && sourceStatusCode !== 'continuation_decay') {
    errors.push(`${callId}: scan status=「${scanStatus}」，但 issuance snapshot 沒有 typed continuation_decay`)
  }
  if (sourceStatusCode === 'continuation_decay' && scanStatus && scanStatusCode !== 'continuation_decay') {
    errors.push(`${callId}: issuance snapshot 是 continuation_decay，但 scan status=「${scanStatus}」`)
  }
  if (statusSaysDecay && !qualifiers.has(DECAY_QUALIFIER)) {
    errors.push(`${callId}: 卡面 source_status=「${sourceStatus}」但 freeze 沒保留 typed issuance qualifier「${DECAY_QUALIFIER}」`)
  }
  qualifierInfo.set(callId, { sourceStatus, scanStatus, qualifiers,
    isDecay: statusSaysDecay || scanStatusCode === 'continuation_decay' || qualifiers.has(DECAY_QUALIFIER) })
}

for (const field of ['window', 'benchmark', 'evaluation_order', 'profile_snapshots']) {
  if (!contract[field]) errors.push(`缺必填欄 ${field}`)
}

// evaluation_order 的內容也要驗，不是只驗 truthy。
// 第一版把 exact-equality 只寫在開獎 runner 裡，發卡端只看有沒有這個欄位；
// Qwen R3 V5 實跑：把 order 換序，發卡端 EXIT 0 PASS——回饋環又落回開獎時。
// 兩端匯入同一份 lib/evaluation-plan.mjs，不可能漂。
for (const problem of evaluationOrderProblems(contract.evaluation_order)) {
  errors.push(`evaluation_order ${problem}`)
}

// ── 門檻文法（發卡端）─────────────────────────────────────
// 2026-08-21 之前這支**完全不驗門檻字串長什麼樣**：開獎 runner 的 regex 是唯一文法，
// 於是寫錯一個字元要等到下一集開獎才會知道，而且知道的方式是開獎跑不動。
// `tools/frozen-calls.template.json` 甚至還在教 `-3..+3` 這種 runner 永遠拒收的方言。
// 現在發卡端與開獎端匯入同一支 lib/threshold-grammar.mjs，兩邊不可能漂。
for (const [profileId, prof] of Object.entries(contract.profile_snapshots ?? {})) {
  if (prof?.direction === 'fixed_verdict') continue   // 明文判決，沒有門檻可解析
  if (prof?.direction === RESEARCH_MAINLINE_SETTLEMENT_DIRECTION) {
    for (const problem of researchMainlineSettlementProfileProblems(prof)) {
      errors.push(`profile「${profileId}」的研究主線開獎尺不合格：${problem}`)
    }
    continue
  }
  if (prof?.direction === Q4_RETURN_BAND_DIRECTION) {
    for (const problem of q4ReturnBandProblems(prof)) {
      errors.push(`profile「${profileId}」的 Q4 入場誘因尺不合格：${problem}`)
    }
    if (prof.large_hit_policy !== 'none') {
      errors.push(`profile「${profileId}」必須明寫 large_hit_policy=none；絕對報酬入場尺不得再被 |excess| 升級覆寫`)
    }
    continue
  }
  const t = prof?.threshold ?? prof?.stage_b_threshold
  if (!t) { errors.push(`profile「${profileId}」缺 threshold／stage_b_threshold`); continue }
  const slots = [['hit', t.hit], ['miss', t.miss]]
  // tie_policy=none 或明寫「無平手帶」的格沒有 partial，其餘一定要有而且要解析得動
  const noTie = prof.tie_policy === 'none' || /無平手帶/.test(String(t.partial ?? ''))
  if (!noTie) slots.push(['partial', t.partial])
  for (const [slot, raw] of slots) {
    if (raw === undefined || raw === null || String(raw).trim() === '') {
      errors.push(`profile「${profileId}」的 threshold.${slot} 缺值`)
      continue
    }
    if (!parseCmp(raw)) {
      errors.push(
        `profile「${profileId}」的 threshold.${slot}＝${JSON.stringify(raw)} 開獎 runner 解析不了。` +
        '只接受 "excess <op> N" 或 "N <op> excess <op> N"（<、<= 皆可）；' +
        '帶修飾語的散文與 "-3..+3" 這種方言一律拒收——寫在這裡不會被執行，只會在開獎時炸掉。'
      )
    }
  }
}

// ── invalidation 原子的 closed schema（發卡端）────────────
// 缺 value／缺 min_days 這種漏設定，在開獎端會讓 kill-switch 靜默失效或整檔 data_pending，
// 兩種都該在發卡當下就擋住，而不是下一集才發現。
for (const c of contract.contracts ?? []) {
  const inv = (c.overrides ?? {}).invalidation
  if (!inv) continue
  if (!Array.isArray(inv.atoms) || inv.atoms.length === 0) {
    errors.push(`${c.call_id}: invalidation 有 connector 卻沒有 atoms`)
    continue
  }
  // 有失效線就必須寫「觸發了要判什麼」。開獎 runner 不替契約發明這個答案（舊版硬編預設「失準」已移除），
  // 所以缺欄會在開獎當下 BLOCK——那時窗已經滿了，改判準就是事後改尺。
  // 這條 gate 把同一個問題移到發卡當下：那時改還來得及，而且是事前規則。
  if (inv.verdict_if_fired === undefined) {
    errors.push(
      `${c.call_id}: 有 invalidation 原子卻沒寫 verdict_if_fired。` +
      '開獎時 runner 不會替契約決定「觸發＝判什麼」，缺欄會直接 BLOCK；' +
      '在發卡當下補才是事前規則，開獎後才補就是事後改尺。'
    )
  } else if (!['大中', '中', '失準', '平手'].includes(inv.verdict_if_fired)) {
    errors.push(`${c.call_id}: invalidation.verdict_if_fired「${inv.verdict_if_fired}」不是四詞之一`)
  }
  // 誰定的、誰簽的（PLAYBOOK:442「誰產：Claude⋯裁決權在主持人側」）
  for (const problem of invalidationAuthorityProblems(inv)) {
    errors.push(`${c.call_id}: invalidation ${problem}`)
  }
  inv.atoms.forEach((atom, i) => {
    for (const problem of atomProblems(atom)) {
      errors.push(`${c.call_id}: invalidation.atoms[${i}] ${problem}`)
    }
  })
}

// (a) 同序 exact equality。Set 會吞掉重複、換序與來路錯誤，不足以保護開獎母體。
const publishedIds = (pop.calls ?? []).filter((c) => c.scored !== false).map((c) => c.call_id)
for (const [index, call] of (pop.calls ?? []).filter((c) => c.scored !== false).entries()) {
  const rebuilt = `${pop.episode}-${call.code}`
  if (call.call_id !== rebuilt) errors.push(`published calls[${index}].call_id=${call.call_id} 與 episode+code=${rebuilt} 不一致`)
}
const frozenIds = (frozen?.calls ?? []).map((c) => c.call_id)
const contractIds = (contract.contracts ?? []).map((c) => c.call_id)
for (const [label, ids] of [['published', publishedIds], ['frozen', frozenIds], ['contracts', contractIds]]) {
  if (new Set(ids).size !== ids.length) errors.push(`${label} call_id 有重複：${ids.join(',')}`)
}
if (!isDeepStrictEqual(frozenIds, publishedIds)) {
  errors.push(`frozen calls 與 published calls 不同序 exact：frozen=${frozenIds.join(',')} published=${publishedIds.join(',')}`)
}
if (!isDeepStrictEqual(contractIds, publishedIds)) {
  errors.push(`forecast contracts 與 published calls 不同序 exact：contracts=${contractIds.join(',')} published=${publishedIds.join(',')}`)
}

// (b) 不得複製人口
const POPULATION_FIELDS = ['stock', 'name', 'code', 'groups', 'group', 'named_constituents', 'observation_only']
for (const c of contract.contracts ?? []) {
  for (const f of POPULATION_FIELDS) {
    if (f in c) errors.push(`${c.call_id}: 契約不得含人口欄位「${f}」— 股名/代號一律由 published-calls 管（第二母體防線）`)
  }
  // (c) profile 必須存在
  if (!c.contract_profile) {
    errors.push(`${c.call_id}: 缺 contract_profile`)
  } else if (!contract.profile_snapshots?.[c.contract_profile]) {
    errors.push(`${c.call_id}: contract_profile「${c.contract_profile}」不在 profile_snapshots 內`)
  }
  const qInfo = qualifierInfo.get(c.call_id)
  if (qInfo?.isDecay) {
    const callQualifiers = new Set(c.issuance_qualifiers ?? [])
    const profileQualifiers = new Set(contract.profile_snapshots?.[c.contract_profile]?.issuance_qualifiers ?? [])
    if (!callQualifiers.has(DECAY_QUALIFIER)) {
      errors.push(`${c.call_id}: 衰退 call 的逐檔 contract 缺 typed issuance qualifier「${DECAY_QUALIFIER}」`)
    }
    if (!profileQualifiers.has(DECAY_QUALIFIER)) {
      errors.push(`${c.call_id}: 衰退 call 不得沿用純 ${c.contract_profile}；profile snapshot 必須明列 issuance_qualifiers=["${DECAY_QUALIFIER}"]`)
    }
  }
  const ov = c.overrides ?? {}
  if (ov.invalidation && !['AND', 'OR'].includes(ov.invalidation.connector)) {
    errors.push(`${c.call_id}: invalidation.connector 必須明寫 AND 或 OR（部分命中不觸發·真值表紀律）`)
  }
}


// qualifier profile 必須專用，不能把 q1/q2 共用 profile 偷改成「也支援衰退」，
// 讓同 profile 的普通 call 在沒有 qualifier 的情況下一起換尺。
for (const c of contract.contracts ?? []) {
  if (!qualifierInfo.get(c.call_id)?.isDecay) continue
  const nonDecayUsers = (contract.contracts ?? [])
    .filter((other) => other.contract_profile === c.contract_profile && !qualifierInfo.get(other.call_id)?.isDecay)
    .map((other) => other.call_id)
  if (nonDecayUsers.length) {
    errors.push(`${c.call_id}: 衰退 qualifier profile「${c.contract_profile}」仍被非衰退 call 共用（${nonDecayUsers.join(', ')}），必須拆成專用 versioned profile`)
  }
}
for (const f of POPULATION_FIELDS) {
  if (f in contract) errors.push(`契約檔頂層不得含人口欄位「${f}」`)
}

// (e) window 一致
if (contract.window && pop.window) {
  for (const k of ['start', 'end']) {
    if (contract.window[k] !== pop.window[k]) {
      errors.push(`window.${k} 不一致：契約=${contract.window[k]}、published=${pop.window[k]}`)
    }
  }
}

// ── thesis-led public issuance（由 current card／snapshot 明確宣告）──────
// 研究檔可以與 formal 四象限卡共存；不能只因目錄存在 public-issuance.json
// 就把正式榜單切到另一條 lane。真正的 thesis-led 卡必須由 card-data projection
// 或 published snapshot policy 明確宣告，然後兩份 issuance artifact 成對閉合。
const episodeDir = path.join(podcastDir, epArg)
const publicIssuancePath = path.join(episodeDir, 'public-issuance.json')
const publicFinalizationPath = path.join(episodeDir, 'public-issuance-finalization.json')
const publicCardDataPath = path.join(episodeDir, '下週族群風向', 'card-data.json')
const hasPublicIssuance = fs.existsSync(publicIssuancePath)
const hasPublicFinalization = fs.existsSync(publicFinalizationPath)
const researchMainlineIssuancePath = path.join(episodeDir, 'research-mainline-shadow-issuance.json')
if (fs.existsSync(researchMainlineIssuancePath) && !publicCardData?.hybrid_selection_authority) {
  errors.push('episode 已有 research-mainline issuance，card-data 卻漏了 hybrid_selection_authority；禁止研究選股與公開卡斷線')
}
if (publicCardData?.hybrid_selection_authority) {
  try {
    const finalizationPath = path.join(episodeDir, 'selection-finalization.json')
    const finalization = JSON.parse(fs.readFileSync(finalizationPath, 'utf8'))
    const hybrid = verifiedHybrid ?? validateHybridQuadrantSelection({
      podcastDir,
      episodeDir,
      cardData: publicCardData,
      scan,
      finalization,
    })
    if (!isDeepStrictEqual(contract.selection_policy?.hybrid_selection_authority, publicCardData.hybrid_selection_authority)) {
      errors.push('forecast selection_policy.hybrid_selection_authority 必須 exact mirror card-data 權威')
    }
    if (isQ1TrialCard(publicCardData)) validateQ1TrialProfiles(contract, hybrid.q1_stock_ids)
    const researchProfileIds = new Set(Object.entries(contract.profile_snapshots ?? {})
      .filter(([, profile]) => profile?.direction === RESEARCH_MAINLINE_SETTLEMENT_DIRECTION)
      .map(([profileId]) => profileId))
    const researchCallIds = (contract.contracts ?? [])
      .filter((row) => researchProfileIds.has(row.contract_profile))
      .map((row) => row.call_id)
    const expectedResearchCallIds = (isQ1TrialCard(publicCardData) ? [] : hybrid.q1_stock_ids).map((code) => `${String(contract.episode).toUpperCase()}-${code}`)
    if (!isDeepStrictEqual(researchCallIds, expectedResearchCallIds)) {
      errors.push(`研究主線 profile calls 必須 exact 等於 hybrid Q1：actual=${researchCallIds.join(',')} expected=${expectedResearchCallIds.join(',')}`)
    }
    const cardRankingIds = (publicCardData.ranking ?? []).map((row) => `${String(contract.episode).toUpperCase()}-${row.code}`)
    if (!isDeepStrictEqual(cardRankingIds, frozenIds)
        || !isDeepStrictEqual(cardRankingIds, publishedIds)
        || !isDeepStrictEqual(cardRankingIds, contractIds)) {
      errors.push(
        `card ranking／frozen／published／contracts 必須四條同序 exact：`
        + `card=${cardRankingIds.join(',')} frozen=${frozenIds.join(',')} published=${publishedIds.join(',')} contracts=${contractIds.join(',')}`,
      )
    }
    for (const profileId of researchProfileIds) {
      const profile = contract.profile_snapshots[profileId]
      if (!isDeepStrictEqual(profile.policy_ref, publicCardData.hybrid_selection_authority.q1.policy_ref)
          || !isDeepStrictEqual(profile.issuance_ref, publicCardData.hybrid_selection_authority.q1.issuance_ref)) {
        errors.push(`profile「${profileId}」沒有 exact bind hybrid Q1 policy／issuance refs`)
      }
    }
  } catch (error) {
    errors.push(`hybrid Q1/Q2–Q4 權威鏈無法驗證：${error.message}`)
  }
}
const declaresPublicIssuance = Object.hasOwn(publicCardData ?? {}, 'public_issuance_projection')
  || pop.forecast_role_policy === 'thesis-led-public-issuance-v1'
if (declaresPublicIssuance && hasPublicIssuance !== hasPublicFinalization) {
  errors.push(
    'thesis-led public issuance 必須成對：public-issuance.json 與 '
    + 'public-issuance-finalization.json 不得只存在其中一份',
  )
} else if (declaresPublicIssuance && hasPublicIssuance) {
  try {
    const publicIssuance = JSON.parse(fs.readFileSync(publicIssuancePath, 'utf8'))
    const publicFinalization = JSON.parse(fs.readFileSync(publicFinalizationPath, 'utf8'))
    const publicResult = validatePublicIssuance({
      episodeDir,
      issuance: publicIssuance,
      finalization: publicFinalization,
      cardData: publicCardData,
    })
    for (const problem of publicResult.errors) errors.push(`public issuance: ${problem}`)

    // forecast-contracts 不能自己另創第三種 lane 名稱，也不能指向另一版
    // issuance。否則 public issuance 雖然通過，開獎契約仍可能悄悄漂到不同權威鏈。
    const selectionPolicy = contract.selection_policy
    if (selectionPolicy?.lane !== publicIssuance.policy?.lane) {
      errors.push(
        `forecast selection_policy.lane 必須 exact 等於 public issuance lane：`
        + `契約=${selectionPolicy?.lane ?? '缺失'}、issuance=${publicIssuance.policy?.lane ?? '缺失'}`,
      )
    }
    for (const [field, expectedPath, absolutePath] of [
      ['public_issuance', `${epArg}/public-issuance.json`, publicIssuancePath],
      ['public_issuance_finalization', `${epArg}/public-issuance-finalization.json`, publicFinalizationPath],
    ]) {
      const ref = selectionPolicy?.[field]
      if (ref?.path !== expectedPath) {
        errors.push(`forecast selection_policy.${field}.path 必須是 ${expectedPath}，目前=${ref?.path ?? '缺失'}`)
      }
      const currentSha = sha256File(absolutePath)
      if (ref?.sha256 !== currentSha) {
        errors.push(
          `forecast selection_policy.${field}.sha256 漂移：`
          + `契約=${ref?.sha256 ?? '缺失'}、current=${currentSha}`,
        )
      }
    }
  } catch (error) {
    errors.push(`public issuance artifact 無法讀取/解析：${error.message}`)
  }
} else if (declaresPublicIssuance) {
  errors.push('thesis-led card／snapshot 缺 public-issuance.json 與 public-issuance-finalization.json')
}

if (errors.length) {
  console.error(`BLOCK: ${errors.length} 項契約覆蓋問題`)
  for (const e of errors) console.error(`  - ${e}`)
  process.exit(1)
}
const byProfile = {}
for (const c of contract.contracts) byProfile[c.contract_profile] = (byProfile[c.contract_profile] ?? 0) + 1
console.log(`PASS: ${epArg.toUpperCase()} 契約覆蓋完整（${contractIds.length} 檔 === 計分母體 ${publishedIds.length} 檔）`)
for (const [p, n] of Object.entries(byProfile)) console.log(`  ${p}：${n} 檔`)
console.log(`  窗口 ${contract.window.start} → ${contract.window.end}｜${contract.benchmark}`)
