#!/usr/bin/env node
// freeze-published-calls.mjs — 出卡當下凍結公開母體（issuance snapshot）
//
// 為什麼要這支：開獎母體如果每次回頭 grep 可編輯的 HTML，就會每次結果不同（EP40 一晚吵四次的根因）。
// 出卡當下抽一次、連同 PNG 指紋一起凍結；下一集開獎只讀這份 json，永不再碰 HTML。
//
// 用法：node tools/freeze-published-calls.mjs ep40 [--force] [--policy <policy>]
// 產出：ep<N>/published-calls.json
//
// 母體邊界（§2.2.6 · 2026-07-25 R14 收窄）：
//   舊 lane：計分母體＝卡④四象限（data-role="quadrants"／"ranking"）點名的個股。
//   thesis-led lane：計分母體＝public finalization.exact_call_ids；比較股只進 disclosure[]。
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { validatePublicIssuance } from './lib/biaotai-public-issuance.mjs'
import { validateHybridQuadrantSelection } from './lib/hybrid-quadrant-selection.mjs'
import { extractForecastRoleStockCodes } from './lib/forecast-role-stock-codes.mjs'
import {
  installCardFontResourceTracker,
  readCardFontIntegrity,
  validateCardFontIntegrity,
} from './lib/card-font-integrity.mjs'
import {
  installForecastRoleAsyncTracker,
  readForecastRoleRenderedText,
  waitForForecastRoleReady,
} from './lib/forecast-role-rendered-text.mjs'

const epArg = process.argv[2]
const episodeNumber = Number(String(epArg ?? '').replace(/\D/g, '')) || 0
const force = process.argv.includes('--force')
const policyOption = (() => {
  const i = process.argv.indexOf('--policy')
  return {
    explicit: i !== -1,
    value: i !== -1 ? process.argv[i + 1] : 'quadrants-v2',
  }
})()
const policyArg = policyOption.value
const THESIS_LED_POLICY = 'thesis-led-public-issuance-v1'
if (!epArg) {
  console.error('用法：node tools/freeze-published-calls.mjs ep40 [--force] [--policy <policy>]')
  process.exit(2)
}
if (!policyArg || policyArg.startsWith('--')) {
  console.error('BLOCK: --policy 必須帶明確值')
  process.exit(2)
}
const podcastDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const epDir = path.resolve(podcastDir, epArg)
if (!fs.existsSync(epDir)) {
  console.error(`找不到 ${epArg}/`)
  process.exit(2)
}

// 唯一性必須是**整集全域**的，不能只在「第一個命中的目錄」裡成立。
// 第一版用 `.find()` 挑一個目錄、再數該目錄內的 html：兩個候選目錄各放一份有效卡時，
// 檔案系統列舉順序就決定了凍哪一張，而且完全沒有 ambiguity 訊號
// （Codex Round 2 實跑：EXIT 0 FROZEN）。凍結會啟動 append-only 鎖，錯了不可逆。
const candidates = fs
  .readdirSync(epDir, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => path.join(epDir, d.name))
  .flatMap((dir) => fs.readdirSync(dir)
    .filter((f) => f.endsWith('.html') && /風向|表態/.test(f))
    .map((f) => ({ dir, file: f, rel: path.relative(epDir, path.join(dir, f)) })))
  .sort((a, b) => a.rel.localeCompare(b.rel))
if (!candidates.length) {
  console.error(`${epArg}/ 底下找不到族群風向卡`)
  process.exit(2)
}
// 舊版是 `.find(f => f.endsWith('.html'))`——取目錄裡「第一個」html，
// 也就是讓檔名排序決定要凍哪一張卡。目錄裡多一份舊版存檔（`0-archive-舊版.html` 之類）
// 就會凍到錯的來源，連 card_html_sha256 一起錯；而 published_at 一旦回填就被 append-only 鎖住，
// 錯的 snapshot 變成不可逆。這種事不能靠「目錄剛好只有一張」。
// --card 吃的是 episode-relative path（`<目錄>/<檔名>`），不是裸 basename——
// 裸 basename 在跨目錄同名時一樣有歧義。
const cardArg = (() => { const i = process.argv.indexOf('--card'); return i >= 0 ? process.argv[i + 1] : null })()
let picked
if (cardArg) {
  const matches = candidates.filter((c) => c.rel === cardArg || c.file === cardArg)
  if (matches.length !== 1) {
    console.error(`❌ --card ${cardArg} 在 ${epArg}/ 底下命中 ${matches.length} 份（要剛好 1 份）。候選：`)
    for (const c of candidates) console.error(`   ${c.rel}`)
    process.exit(2)
  }
  picked = matches[0]
} else if (candidates.length !== 1) {
  console.error(`❌ ${epArg}/ 底下有 ${candidates.length} 份族群風向卡，凍結來源不唯一：`)
  for (const c of candidates) console.error(`   ${c.rel}`)
  console.error('   凍結是不可逆的（published_at 會啟動 append-only 鎖）。')
  console.error('   把非本次出貨的卡移出，或用 --card <目錄>/<檔名> 明寫要凍哪一份。')
  process.exit(2)
} else {
  picked = candidates[0]
}
const cardDir = picked.dir
const htmlFile = picked.file
const html = fs.readFileSync(path.join(cardDir, htmlFile), 'utf8')

// thesis-led lane 必須由 current card-data 明確宣告 public_issuance_projection；
// 不能只因 episode 目錄裡留有研究用 public-issuance.json，就把 formal 四象限卡
// 誤判成 editorial lane。CLI 明寫 thesis-led 時也必須走完整權威鏈。
const publicIssuancePath = path.join(epDir, 'public-issuance.json')
const publicFinalizationPath = path.join(epDir, 'public-issuance-finalization.json')
const hasPublicIssuance = fs.existsSync(publicIssuancePath)
const hasPublicFinalization = fs.existsSync(publicFinalizationPath)
const publicCardDataPath = path.join(cardDir, 'card-data.json')
let cardDeclaresEditorialLane = false
let publicCardData = null
if (fs.existsSync(publicCardDataPath)) {
  try {
    publicCardData = JSON.parse(fs.readFileSync(publicCardDataPath, 'utf8'))
    cardDeclaresEditorialLane = Object.hasOwn(publicCardData ?? {}, 'public_issuance_projection')
  } catch (error) {
    console.error(`BLOCK: card-data.json 無法解析：${error.message}`)
    process.exit(1)
  }
}
const usePublicIssuance = cardDeclaresEditorialLane || policyArg === THESIS_LED_POLICY
let publicIssuanceContext = null

if (usePublicIssuance && hasPublicIssuance !== hasPublicFinalization) {
  console.error('BLOCK: public-issuance.json 與 public-issuance-finalization.json 必須成對，不得只有一份')
  process.exit(1)
}

if (usePublicIssuance && hasPublicIssuance) {
  if (!policyOption.explicit || policyArg !== THESIS_LED_POLICY) {
    console.error(`BLOCK: 本集已啟用 public issuance，凍結時必須明寫 --policy ${THESIS_LED_POLICY}`)
    process.exit(1)
  }

  if (!fs.existsSync(publicCardDataPath)) {
    console.error('BLOCK: thesis-led public issuance 缺 card-data.json，無法驗證 finalization 是否被 renderer 原樣投影')
    process.exit(1)
  }

  try {
    const issuance = JSON.parse(fs.readFileSync(publicIssuancePath, 'utf8'))
    const finalization = JSON.parse(fs.readFileSync(publicFinalizationPath, 'utf8'))
    const cardData = JSON.parse(fs.readFileSync(publicCardDataPath, 'utf8'))
    const validation = validatePublicIssuance({
      episodeDir: epDir,
      issuance,
      finalization,
      cardData,
    })
    if (!validation.ok) {
      console.error(`BLOCK: thesis-led public issuance 權威鏈有 ${validation.errors.length} 項問題`)
      for (const problem of validation.errors) console.error(`  - ${problem}`)
      process.exit(1)
    }
    if (
      issuance.policy?.id !== 'thesis-led-public-issuance'
      || !/^v1(?:-|$)/.test(String(issuance.policy?.version ?? ''))
      || issuance.policy?.lane !== 'thesis_led_editorial'
    ) {
      console.error(
        'BLOCK: --policy thesis-led-public-issuance-v1 只能綁定 '
        + 'policy.id=thesis-led-public-issuance、version=v1*、lane=thesis_led_editorial，不得冒用名稱',
      )
      process.exit(1)
    }
    publicIssuanceContext = {
      issuance,
      finalization,
      cardData,
      validation,
      issuance_sha256: validation.summary.issuance_sha256,
      finalization_sha256: crypto
        .createHash('sha256')
        .update(fs.readFileSync(publicFinalizationPath))
        .digest('hex'),
    }
  } catch (error) {
    console.error(`BLOCK: thesis-led public issuance artifact 無法讀取／解析：${error.message}`)
    process.exit(1)
  }
} else if (usePublicIssuance) {
  console.error(`BLOCK: thesis-led card／policy 需要 public-issuance.json 與 finalization，不得只靠 projection 或 CLI 文字冒充`)
  process.exit(1)
}

function section(role) {
  const i = html.indexOf(`data-role="${role}"`)
  if (i === -1) return ''
  const start = html.lastIndexOf('<section', i)
  const end = html.indexOf('</section>', i)
  return html.slice(start === -1 ? i : start, end === -1 ? html.length : end)
}

// 從同集 biaotai-scan.json 撈發卡當下的量化特徵（找不到就留 null，不編造）
let scanEvidence = null
let scanRankingStatus = null
let scan = null
try {
  const sp = path.join(epDir, 'biaotai-scan.json')
  if (fs.existsSync(sp)) {
    scan = JSON.parse(fs.readFileSync(sp, 'utf8'))
    scanEvidence = Object.fromEntries((scan.evidence ?? []).map((e) => [e.stock_id, e]))
    scanRankingStatus = new Map()
    for (const key of ['main_ranking', 'expressed_ranking', 'flow_out_ranking', 'divergence_ranking']) {
      for (const row of scan[key] ?? []) {
        const code = String(row.stock_id ?? '')
        if (!code) continue
        if (scanRankingStatus.has(code)) {
          console.error(`BLOCK: biaotai scan 公開四格重複代號 ${code}`)
          process.exit(1)
        }
        scanRankingStatus.set(code, typeof row.status === 'string' ? row.status : row.status?.label ?? null)
      }
    }
  }
} catch { scanEvidence = null }

let hybridSelectionContext = null
if (publicCardData?.hybrid_selection_authority) {
  try {
    const finalization = JSON.parse(fs.readFileSync(path.join(epDir, 'selection-finalization.json'), 'utf8'))
    hybridSelectionContext = validateHybridQuadrantSelection({
      podcastDir,
      episodeDir: epDir,
      cardData: publicCardData,
      scan,
      finalization,
    })
  } catch (error) {
    console.error(`BLOCK: hybrid Q1/Q2–Q4 權威鏈無法驗證：${error.message}`)
    process.exit(1)
  }
}

function attributionOf(code) {
  const e = scanEvidence?.[code]
  if (!e) return null
  const m = e.metrics ?? {}
  const q12 = e.gates?.quadrant_1_2 ?? {}
  return {
    q: m.q_weaker_side_over_adv ?? null,
    foreign_lots: m.foreign_lots ?? null,
    trust_lots: m.trust_lots ?? null,
    recent2_foreign: m.recent2_foreign_lots ?? null,
    recent2_trust: m.recent2_trust_lots ?? null,
    price_state: m.price_state ?? null,
    raw_return_pct: m.raw_return_pct ?? null,
    excess_pct_points: m.excess_pct_points ?? null,
    avg_daily_volume_lots: m.avg_daily_volume_lots ?? null,
    industry: e.industry ?? null,
    q2_entry_class: q12.raw_price_stage === 'q2' ? q12.entry_class ?? null : null,
    q2_entry_rule_id: q12.raw_price_stage === 'q2' ? q12.q2_entry_gate?.rule_id ?? null : null,
    q2_entry_gate_pass: q12.raw_price_stage === 'q2' ? q12.q2_entry_gate_pass ?? null : null,
  }
}

function stripTags(s) {
  return s
    .replace(/<[^>]+>/g, ' ')
    .replaceAll('&gt;', '>')
    .replaceAll('&lt;', '<')
    .replaceAll('&amp;', '&')
    .replaceAll('&quot;', '"')
    .replace(/\s+/g, ' ')
    .trim()
}

async function renderedForecastRoleText(sourcePath) {
  let chromium
  try {
    ;({ chromium } = await import('playwright'))
  } catch (error) {
    throw new Error(`無法載入 playwright：${error.message}`)
  }

  const attempts = [{}, { channel: 'chromium' }, { channel: 'chrome' }]
  const launchErrors = []
  let browser = null
  for (const option of attempts) {
    try {
      browser = await chromium.launch(option)
      break
    } catch (error) {
      launchErrors.push(`${JSON.stringify(option)}: ${String(error.message).split('\n')[0]}`)
    }
  }
  if (!browser) {
    throw new Error(`找不到可用瀏覽器（${launchErrors.join('；')}）`)
  }

  let context = null
  let page = null
  let fontResourceTracker = null
  let disposeAsyncTracker = null
  try {
    // Card HTML may build visible copy in an inline script. Keep JavaScript on
    // so the freeze sees what readers see, but block outbound HTTP(S) requests:
    // a local snapshot audit must not depend on or contact the network.
    context = await browser.newContext({ serviceWorkers: 'block' })
    page = await context.newPage()
    fontResourceTracker = await installCardFontResourceTracker(page)
    disposeAsyncTracker = await installForecastRoleAsyncTracker(page)
    await page.route(/^https?:\/\//u, (route) => route.abort())
    // Load the real file instead of setContent so relative stylesheets affect
    // innerText layout exactly as they do for the rendered card.
    await page.goto(pathToFileURL(sourcePath).href, { waitUntil: 'domcontentloaded' })
    await waitForForecastRoleReady(page)
    const fontIntegrity = await readCardFontIntegrity(page, fontResourceTracker)
    const dynamicFontErrors = validateCardFontIntegrity(fontIntegrity, {
      declarations: fontIntegrity.hashes.declarations,
      localFonts: fontIntegrity.hashes.localFonts,
    }, {
      requireRemoteResources: false,
      requirePlatformFonts: false,
    }).filter((error) => error.startsWith('動態 FontFace API 不允許'))
    if (dynamicFontErrors.length) throw new Error(dynamicFontErrors.join('；'))

    const qaConfigPath = path.join(epDir, 'card-qa.config.json')
    let fontPolicy = null
    if (fs.existsSync(qaConfigPath)) {
      let qaConfig
      try {
        qaConfig = JSON.parse(fs.readFileSync(qaConfigPath, 'utf8'))
      } catch (error) {
        throw new Error(`card-qa.config.json 無法解析：${error.message}`)
      }
      fontPolicy = qaConfig.scopes?.friday_carousel?.font_integrity
    }
    if (episodeNumber >= 50) {
      if (!fs.existsSync(qaConfigPath)) throw new Error('EP50+ 缺 card-qa.config.json')
      if (!fontPolicy || typeof fontPolicy !== 'object' || Array.isArray(fontPolicy)) {
        throw new Error('EP50+ 缺 scopes.friday_carousel.font_integrity object')
      }
      const hashKeys = ['declarations', 'localFonts', 'platformFonts', 'remoteResources']
      const invalidKeys = hashKeys.filter((key) => !/^[a-f0-9]{64}$/u.test(String(fontPolicy[key] ?? '')))
      if (invalidKeys.length || !Array.isArray(fontPolicy.systemFontFiles)) {
        throw new Error(`EP50+ font_integrity 不完整或格式錯誤：${[
          ...invalidKeys,
          ...(!Array.isArray(fontPolicy.systemFontFiles) ? ['systemFontFiles'] : []),
        ].join(',')}`)
      }
    }
    if (fontPolicy) {
      const fontErrors = validateCardFontIntegrity(fontIntegrity, fontPolicy, {
        requireRemoteResources: false,
        requirePlatformFonts: false,
      })
      if (fontErrors.length) throw new Error(fontErrors.join('；'))
    }
    return await readForecastRoleRenderedText(page)
  } finally {
    fontResourceTracker?.dispose?.()
    disposeAsyncTracker?.()
    if (page) await page.close().catch(() => {})
    if (context) await context.close().catch(() => {})
    await browser.close()
  }
}

const DECAY_QUALIFIER = 'buy_flow_decay_below_50pct'

function statusCodeForLabel(sourceStatus) {
  const value = String(sourceStatus ?? '')
  if (value === '試行') return 'q1_rule_trial'
  if (value.includes('研究埋伏') || value === '埋伏') return 'research_mainline_ambush'
  if (value.includes('衰退')) return 'continuation_decay'
  if (value.includes('流出要避')) return 'flow_out_avoid'
  if (value.includes('看戲別當佈局')) return 'divergence_watch_only'
  if (value.includes('新訊號')) return 'new_signal'
  if (value.includes('續訊號')) return 'continuation'
  if (value.includes('退場')) return 'exit'
  if (value.includes('未觸發')) return 'not_triggered'
  return null
}

function issuanceQualifiersForStatusCode(statusCode) {
  return statusCode === 'continuation_decay' ? [DECAY_QUALIFIER] : []
}

function scanStatusForCode(code, quadrant) {
  if (quadrant === 1 && hybridSelectionContext?.q1_stock_ids.includes(String(code))) return null
  const ranked = scanRankingStatus?.get(code) ?? null
  const evidenceStatus = scanEvidence?.[code]?.status
  const evidenceLabel = typeof evidenceStatus === 'string' ? evidenceStatus : evidenceStatus?.label ?? null
  if (ranked && (quadrant === 1 || quadrant === 2)) {
    const rankedCode = statusCodeForLabel(ranked)
    const evidenceCode = statusCodeForLabel(evidenceLabel)
    if (evidenceCode && rankedCode !== evidenceCode) {
      console.error(`BLOCK: ${code} Q${quadrant} ranking/evidence status 不同源（ranking=${ranked}；evidence=${evidenceLabel}）`)
      process.exit(1)
    }
  }
  return ranked ?? ((quadrant === 1 || quadrant === 2) ? evidenceLabel : null)
}

// core4_plus_evidence：證據頁只補充同一批 call 的可讀依據，不擴大計分母體。
// 先建 code→signal，再由四象限頁決定 calls；兩頁集合稍後做 fail-closed parity。
const evidenceSection = section('evidence')
const evidenceSignals = new Map()
const evidenceCodes = []
if (evidenceSection) {
  const evidenceRe = /<article class="evidence-stock"[^>]*data-stock-code="(\d{4})"[^>]*>([\s\S]*?)<\/article>/g
  let em
  while ((em = evidenceRe.exec(evidenceSection)) !== null) {
    const code = em[1]
    if (evidenceSignals.has(code)) {
      console.error(`BLOCK: 證據頁重複個股 ${code}`)
      process.exit(1)
    }
    evidenceCodes.push(code)
    evidenceSignals.set(code, stripTags(em[2]))
  }
}

let thesisLedFrozenQualifiers = new Map()
if (publicIssuanceContext) {
  const frozenCallsPath = path.join(epDir, 'frozen-calls.json')
  const expectedFrozenIds = publicIssuanceContext.finalization.exact_call_ids
  if (!fs.existsSync(frozenCallsPath) && expectedFrozenIds.length > 0) {
    console.error('BLOCK: thesis-led 正式 call 缺 frozen-calls.json，無法保留 issuance_qualifiers')
    process.exit(1)
  }
  if (fs.existsSync(frozenCallsPath)) {
    try {
      const frozen = JSON.parse(fs.readFileSync(frozenCallsPath, 'utf8'))
      const frozenRows = Array.isArray(frozen.calls) ? frozen.calls : []
      const frozenIds = frozenRows.map((row) => row?.call_id)
      if (JSON.stringify(frozenIds) !== JSON.stringify(expectedFrozenIds)) {
        console.error(
          'BLOCK: frozen-calls 與 public finalization 的正式 call 不是同一母體同一順序'
          + `（frozen=${JSON.stringify(frozenIds)}；finalized=${JSON.stringify(expectedFrozenIds)}）`,
        )
        process.exit(1)
      }
      thesisLedFrozenQualifiers = new Map(frozenRows.map((row) => {
        const qualifiers = row.issuance_qualifiers ?? []
        if (
          !Array.isArray(qualifiers)
          || qualifiers.some((value) => typeof value !== 'string' || value.trim() === '')
          || new Set(qualifiers).size !== qualifiers.length
        ) {
          throw new Error(`${row.call_id} issuance_qualifiers 必須是不重複的非空字串 array`)
        }
        return [row.call_id, [...qualifiers]]
      }))
    } catch (error) {
      console.error(`BLOCK: frozen-calls.json 無法作為 qualifier snapshot：${error.message}`)
      process.exit(1)
    }
  }
}

// ---- 卡④：計分母體 -------------------------------------------------------
const calls = []
const SCORED_ROLES = policyArg === 'legacy-card03-card04' ? ['quadrants', 'ranking', 'matrix'] : ['quadrants', 'ranking']
for (const role of SCORED_ROLES) {
  const sec = section(role)
  if (!sec) continue
  const quadRe = /<article class="quad[^"]*" data-quadrant="(\d)">([\s\S]*?)(?=<article class="quad|<p class="m-note|$)/g
  let qm
  while ((qm = quadRe.exec(sec)) !== null) {
    const quadrant = Number(qm[1])
    const body = qm[2]
    const h3 = body.match(/<h3>([\s\S]*?)<\/h3>/)
    const slot = h3 ? stripTags(h3[1]) : ''
    const stockRe = /<div class="q-stock"([^>]*)>([\s\S]*?)<\/div>\s*<\/div>/g
    let sm
    while ((sm = stockRe.exec(body)) !== null) {
      const attrs = sm[1]
      const b = sm[2]
      const name = b.match(/q-name">([^<]+)/)
      const code = b.match(/q-code">(\d{4})/)
      if (!name || !code) continue
      const price = b.match(/class="q-price[^"]*">([^<]+)/)
      const sig = b.match(/q-sig">([\s\S]*)/)
      const statusAttr = attrs.match(/\bdata-source-status="([^"]*)"/)
      const visibleTag = b.match(/class="q-tag">([^<]*)/)
      const htmlStatus = stripTags(statusAttr?.[1] ?? visibleTag?.[1] ?? '') || null
      const scanStatus = scanStatusForCode(code[1], quadrant)
      const htmlStatusCode = statusCodeForLabel(htmlStatus)
      const scanStatusCode = statusCodeForLabel(scanStatus)
      if (scanStatusCode && !htmlStatusCode) {
        console.error(`BLOCK: ${code[1]} scan status=「${scanStatus}」，但卡面沒有可對齊的 typed status`)
        process.exit(1)
      }
      if (scanStatusCode && htmlStatusCode !== scanStatusCode) {
        console.error(`BLOCK: ${code[1]} status 不同源（scan=${scanStatus}/${scanStatusCode}；card=${htmlStatus}/${htmlStatusCode}）`)
        process.exit(1)
      }
      const sourceStatus = scanStatus ?? htmlStatus
      const sourceStatusCode = scanStatusCode ?? htmlStatusCode
      calls.push({
        call_id: `${epArg.toUpperCase()}-${code[1]}`,
        code: code[1],
        name: name[1].trim(),
        card_role: role,
        quadrant,
        slot,
        price_at_issue: price ? price[1].trim() : null,
        signal: evidenceSignals.get(code[1]) ?? (sig ? stripTags(sig[1]) : ''),
        // 卡面 q-tag/status 是 issuance 語意的一部分。特別是「衰退」不能在 freeze 時掉字，
        // 否則 forecast checker 只看見 q1/q2，會把混合 call 靜默當成純方向 call。
        source_status: sourceStatus,
        source_status_code: sourceStatusCode,
        evaluation_basis: quadrant === 1 && hybridSelectionContext?.q1_authority === 'rule_trial'
          ? 'previous selection session close → observation last session close; individual total return minus TAIEX total return'
          : quadrant === 1 && hybridSelectionContext?.q1_stock_ids.includes(code[1])
          ? `research_mainline_settlement: ${hybridSelectionContext.policy?.policy_version === 'research-mainline-shadow-v3'
            ? 'first trading day open → last trading day close'
            : hybridSelectionContext.policy?.policy_version === 'research-mainline-shadow-v2'
              ? 'first trading day open → Friday close'
              : 'Monday open → Friday close'} absolute total return band`
          : 'quadrants-v2 profile-specific benchmark/return band',
        issuance_qualifiers: publicIssuanceContext
          ? [...(thesisLedFrozenQualifiers.get(`${epArg.toUpperCase()}-${code[1]}`) ?? [])]
          : issuanceQualifiersForStatusCode(sourceStatusCode),
        scored: true,
        // 歸因快照（R24 A 裁決）：月底要回答「什麼特徵的 call 比較準」，
        // 這些值在開獎時 scan 已被覆蓋，必須在發卡當下凍住。
        attribution: attributionOf(code[1]),
      })
    }
  }
}

if (hybridSelectionContext) {
  const actualByQuadrant = Object.fromEntries([1, 2, 3, 4].map((quadrant) => [
    `q${quadrant}`,
    calls.filter((call) => call.quadrant === quadrant).map((call) => String(call.code)),
  ]))
  if (JSON.stringify(actualByQuadrant) !== JSON.stringify(hybridSelectionContext.roster)) {
    console.error(
      'BLOCK: HTML 四格不是 hybrid 權威 exact roster'
      + `（html=${JSON.stringify(actualByQuadrant)}；authority=${JSON.stringify(hybridSelectionContext.roster)}）`,
    )
    process.exit(1)
  }
  const expectedQ1Status = hybridSelectionContext.q1_authority === 'rule_trial' ? 'q1_rule_trial' : 'research_mainline_ambush'
  const wrongResearchStatus = calls
    .filter((call) => call.quadrant === 1)
    .filter((call) => call.source_status_code !== expectedQ1Status)
  if (wrongResearchStatus.length) {
    console.error(`BLOCK: hybrid Q1 必須全部是 typed ${expectedQ1Status}：${wrongResearchStatus.map((call) => call.call_id).join(',')}`)
    process.exit(1)
  }
}

if (evidenceSection) {
  const callCodes = calls.map((call) => call.code)
  if (JSON.stringify(evidenceCodes) !== JSON.stringify(callCodes)) {
    console.error(`BLOCK: 證據頁與四象限點名不同源同序（evidence=${evidenceCodes.join(',')}；calls=${callCodes.join(',')}）`)
    process.exit(1)
  }
  const emptySignals = calls.filter((call) => !call.signal).map((call) => call.code)
  if (emptySignals.length) {
    console.error(`BLOCK: 證據頁無法為四象限 call 提供 signal：${emptySignals.join(',')}`)
    process.exit(1)
  }
}

// legacy policy：卡③是表格式，calls 需另抽（v2 不走這段）
if (SCORED_ROLES.includes('matrix')) {
  const sec = section('matrix')
  const rowRe = /<tr[^>]*>([\s\S]*?)<\/tr>/g
  let rm
  while ((rm = rowRe.exec(sec)) !== null) {
    const rowText = stripTags(rm[1])
    // 性質欄＝最後一個 <td>。原本用 rowText.slice(-12) 盲切字元，
    // 一列兩檔時（「玉山金 2884／第一金 2892 … +1.0／+1.5% 真沒動」）
    // 會把價格欄一起切進來還被截頭，產出 ".0／+1.5% 真沒動" 這種髒字串。
    const cells = [...rm[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/g)].map((c) => stripTags(c[1]).trim())
    const nature = cells.length ? cells[cells.length - 1] : rowText.slice(-12)
    const codes = [...rowText.matchAll(/(\d{4})\b/g)].map((m) => m[1]).filter((c) => c !== '2026')
    for (const code of new Set(codes)) {
      if (calls.some((c) => c.code === code)) continue
      const nameMatch = rowText.match(new RegExp(`([\\u4e00-\\u9fa5]{2,8}(?:-KY)?)[*＊†\\s]*${code}`))
      if (!nameMatch) continue
      calls.push({
        call_id: `${epArg.toUpperCase()}-${code}`,
        code,
        name: nameMatch[1],
        card_role: 'matrix',
        quadrant: null,
        slot: nature,
        price_at_issue: null,
        signal: rowText.slice(0, 120),
        scored: true,
      })
    }
  }
}

if (publicIssuanceContext) {
  const expectedCallIds = publicIssuanceContext.finalization.exact_call_ids
  const actualCallIds = calls.map((call) => call.call_id)
  if (JSON.stringify(actualCallIds) !== JSON.stringify(expectedCallIds)) {
    console.error(
      'BLOCK: HTML q-stock 必須 exact 等於 finalization.exact_call_ids，不得增刪、換序或把比較股偷進 calls'
      + `（html=${JSON.stringify(actualCallIds)}；finalized=${JSON.stringify(expectedCallIds)}）`,
    )
    process.exit(1)
  }

  const quadrantSection = section('quadrants') || section('ranking')
  const htmlComparisonIds = [...quadrantSection.matchAll(
    /<div\b(?=[^>]*\bclass="[^"]*\bq-peer\b[^"]*")(?=[^>]*\bdata-stock-code="(\d{4,6}[A-Z]?)")[^>]*>/g,
  )].map((match) => match[1])
  const expectedComparisonIds = publicIssuanceContext.finalization.exact_comparison_stock_ids.map(String)
  if (JSON.stringify(htmlComparisonIds) !== JSON.stringify(expectedComparisonIds)) {
    console.error(
      'BLOCK: HTML q-peer 必須 exact 等於 finalization 的 comparison 順序'
      + `（html=${JSON.stringify(htmlComparisonIds)}；finalized=${JSON.stringify(expectedComparisonIds)}）`,
    )
    process.exit(1)
  }

  const matrixCodes = [...section('matrix').matchAll(/<tr\b[^>]*\bdata-stock-code="(\d{4,6}[A-Z]?)"[^>]*>/g)]
    .map((match) => match[1])
  const expectedProjectionCodes = publicIssuanceContext.finalization.exact_projection_order.map((item) => (
    item.kind === 'ambush' ? String(item.id).match(/(\d{4,6}[A-Z]?)$/)?.[1] : String(item.id)
  ))
  if (JSON.stringify(matrixCodes) !== JSON.stringify(expectedProjectionCodes)) {
    console.error(
      'BLOCK: 卡③ comparison context 與 finalized projection 不是同一順序'
      + `（matrix=${JSON.stringify(matrixCodes)}；finalized=${JSON.stringify(expectedProjectionCodes)}）`,
    )
    process.exit(1)
  }
}

// ---- 卡③：非計分說明層 ----------------------------------------------------
const disclosure = []
const matrix = SCORED_ROLES.includes('matrix') ? '' : section('matrix')
if (matrix) {
  const rowRe = /<tr[^>]*>([\s\S]*?)<\/tr>/g
  let rm
  while ((rm = rowRe.exec(matrix)) !== null) {
    const cells = [...rm[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/g)].map((m) => stripTags(m[1]))
    if (!cells.length) continue
    // 先 strip tags 再抓「股名＋代號」，否則會抓到 class="..." 這類屬性字串當股名
    const rowText = stripTags(rm[1])
    const codes = [...rowText.matchAll(/(\d{4})\b/g)].map((m) => m[1]).filter((c) => c !== '2026')
    for (const code of new Set(codes)) {
      const nameMatch = rowText.match(new RegExp(`([\\u4e00-\\u9fa5]{2,8}(?:-KY)?)[*＊†\\s]*${code}`))
      const thesisRole = publicIssuanceContext
        ? [
            ...publicIssuanceContext.issuance.roles.ambush_candidates,
            ...publicIssuanceContext.issuance.roles.comparisons,
          ].find((row) => String(row.stock_id) === code)
        : null
      disclosure.push({
        code,
        name: thesisRole?.name ?? (nameMatch ? nameMatch[1] : null),
        card_role: 'matrix',
        layer: publicIssuanceContext ? 'comparison_context' : 'retrospective',
        nature: thesisRole?.card_signal ?? cells[cells.length - 1] ?? '',
        scored: false,
        is_recommendation: thesisRole?.is_recommendation ?? false,
        note: publicIssuanceContext
          ? '卡③是同一 thesis 的比較脈絡；只有 finalization.exact_call_ids 才是正式預判，這列本身不重複計分。'
          : '卡③籌碼矩陣＝回顧已發生法人籌碼，不是下週承諾（§2.2.6 R14）',
      })
    }
  }
}

// A visible ticker in a forecast-role section is a public call even when it is
// hidden from the structured q-stock/table parsers. Block before snapshot write.
if (episodeNumber >= 48) {
  let forecastRoleText
  try {
    // Freeze must inspect the same rendered text readers see. Raw tag stripping
    // inserts spaces between adjacent inline spans and lets a visible ticker
    // such as `<span>66</span><span>70</span>` escape the snapshot boundary.
    forecastRoleText = await renderedForecastRoleText(path.join(cardDir, htmlFile))
  } catch (error) {
    console.error(`BLOCK: freeze 前無法讀取 forecast role 的 rendered text：${error.message}`)
    process.exit(1)
  }
  const allowedForecastRoleCodes = new Set(calls.map((call) => String(call.code)))
  if (publicIssuanceContext) {
    for (const code of publicIssuanceContext.finalization.exact_comparison_stock_ids) {
      allowedForecastRoleCodes.add(String(code))
    }
  }
  const undeclaredForecastRoleCodes = extractForecastRoleStockCodes(forecastRoleText)
    .filter((code) => !allowedForecastRoleCodes.has(code))
  if (undeclaredForecastRoleCodes.length) {
    console.error(
      'BLOCK: forecast role 出現未列入正式 calls／明列 comparison 的可見四碼代號：'
      + undeclaredForecastRoleCodes.join(','),
    )
    process.exit(1)
  }
}

// ---- publication proof：PNG 指紋 ----------------------------------------
const cardHtmlSha = crypto.createHash('sha256').update(fs.readFileSync(path.join(cardDir, htmlFile))).digest('hex')
const assets = fs
  .readdirSync(cardDir)
  .filter((f) => f.endsWith('.png'))
  .sort()
  .map((f) => ({
    file: f,
    sha256: crypto.createHash('sha256').update(fs.readFileSync(path.join(cardDir, f))).digest('hex'),
    bytes: fs.statSync(path.join(cardDir, f)).size,
  }))

let priorVersions = []
const asOf = (html.match(/data-date="(\d{4}-\d{2}-\d{2})"/) ?? [])[1] ?? null
const htmlIssuedAt = (html.match(/data-issued-at="(\d{4}-\d{2}-\d{2})"/) ?? [])[1] ?? asOf
// 評估窗＝卡④「觀察週 <start>–<end>」，不是卡頭的截至日（Codex R16 P0：window 分叉）
const quadSec = section('quadrants') || section('ranking')
const windowDates = [...quadSec.matchAll(/觀察週[^<]*<span data-date="(\d{4}-\d{2}-\d{2})"><\/span>[^<]*<span data-date="(\d{4}-\d{2}-\d{2})"><\/span>/g)][0]
let issuedAt = htmlIssuedAt
let evalWindow = windowDates
  ? { start: windowDates[1], end: windowDates[2], source: '卡④觀察週' }
  : { start: null, end: null, source: 'PARSE_FAILED' }
if (publicIssuanceContext) {
  const expectedIssuedAt = publicIssuanceContext.issuance.issued_at
  const expectedWindow = {
    start: publicIssuanceContext.issuance.window.evaluation_start,
    end: publicIssuanceContext.issuance.window.evaluation_end,
  }
  if (htmlIssuedAt !== expectedIssuedAt) {
    console.error(`BLOCK: HTML data-issued-at=${htmlIssuedAt} 與 public issuance issued_at=${expectedIssuedAt} 不一致`)
    process.exit(1)
  }
  if (evalWindow.start !== expectedWindow.start || evalWindow.end !== expectedWindow.end) {
    console.error(
      `BLOCK: HTML 觀察週 ${evalWindow.start}→${evalWindow.end} 與 public issuance `
      + `${expectedWindow.start}→${expectedWindow.end} 不一致`,
    )
    process.exit(1)
  }
  issuedAt = expectedIssuedAt
  evalWindow = { ...expectedWindow, source: 'public-issuance.window／卡④觀察週 exact bind' }
}
const outPath = path.join(epDir, 'published-calls.json')
if (fs.existsSync(outPath)) {
  const prev = JSON.parse(fs.readFileSync(outPath, 'utf8'))
  // published_at 一旦有值＝已對外承諾，--force 也不得覆寫（Codex R16 D5：force 曾是 append-only 的後門）
  if (prev.published_at) {
    console.error(`BLOCK: ${epArg}/published-calls.json 已標 published_at=${prev.published_at}`)
    console.error('  首次公開後只能 append 更正版，不得覆寫（§2.2.6 append-only）。--force 不能繞過此鎖。')
    process.exit(1)
  }
  if (!force) {
    console.error(`BLOCK: ${epArg}/published-calls.json 已存在（尚未公開）。確認要重凍再加 --force。`)
    process.exit(1)
  }
  priorVersions = prev.published_versions ?? []
}

const snapshot = {
  episode: epArg.toUpperCase(),
  issued_at: issuedAt,
  card_source: path.relative(podcastDir, path.join(cardDir, htmlFile)),
  card_html_sha256: cardHtmlSha,
  forecast_role_policy: policyArg,
  scoring_basis: publicIssuanceContext
    ? '計分只算 public finalization 明列的正式預判；卡上的比較尺與脈絡只幫助判斷，不算推薦、也不進命中率。'
    : policyArg === 'legacy-card03-card04'
      ? '這是 legacy 口徑：卡③與卡④點名的股票都算公開預測。'
      : '計分只算卡④點名的正式預測；證據頁只補理由，卡③只回顧已發生的籌碼，都不會多算一檔。',
  benchmark: hybridSelectionContext?.q1_authority === 'rule_trial'
    ? '①試行採選股週最後交易日收盤→觀察週最後交易日收盤，含息報酬減 TAIEX 報酬指數；②③④依各自 contract profile'
    : hybridSelectionContext
    ? `profile-specific：①研究主線採${hybridSelectionContext.policy?.policy_version === 'research-mainline-shadow-v3'
      ? '首個交易日開盤→最後交易日收盤'
      : hybridSelectionContext.policy?.policy_version === 'research-mainline-shadow-v2'
        ? '首個交易日開盤→週五收盤'
        : '週一開盤→週五收盤'}絕對總報酬；②③④依各自 contract profile`
    : '個股除權息還原總報酬，扣同窗 TAIEX 發行量加權股價報酬指數（TWSE MI_INDEX type=IND）',
  window: evalWindow,
  reveal_episode: null,
  published_at: null,
  published_urls: [],
  // append-only 版本鏈：首次公開後每次更正 append 一筆，母體＝所有已公開版本的聯集
  // （Codex R16 D5：last-publish-wins 允許看到行情後刪輸家，已廢止）
  published_versions: priorVersions,
  assets,
  calls,
  disclosure,
  ...(publicIssuanceContext ? {
    public_issuance: {
      issuance_sha256: publicIssuanceContext.issuance_sha256,
      finalization_sha256: publicIssuanceContext.finalization_sha256,
      policy: {
        cli: THESIS_LED_POLICY,
        id: publicIssuanceContext.issuance.policy.id,
        version: publicIssuanceContext.issuance.policy.version,
        lane: publicIssuanceContext.issuance.policy.lane,
      },
      exact_call_ids: [...publicIssuanceContext.finalization.exact_call_ids],
      exact_comparison_stock_ids: [...publicIssuanceContext.finalization.exact_comparison_stock_ids],
      exact_projection: structuredClone(publicIssuanceContext.finalization.exact_projection_order),
    },
  } : {}),
}
// v2 生效前提：本集卡③必須是純回顧，不得有個股級前瞻／行動詞
if (policyArg === 'quadrants-v2') {
  const FORWARD_PATTERNS = [
    // 對未來的指示／建議＝前瞻語
    /下週看[^，。]/, /下週還/, /續買/, /續抱/, /偷偷埋伏/, /最值錢/,
    /誰在佈局/, /在佈局/, /先看戲/, /當戲看/, /別追/, /追高別上/, /要避/,
    /風向計/, /不記分/, /不當發動題/, /不是預測題/,
  ]
  const mtxt = stripTags(section('matrix'))
  const hit = FORWARD_PATTERNS.filter((re) => re.test(mtxt)).map((re) => re.source)
  if (hit.length) {
    console.error(`BLOCK: 卡③出現前瞻／行動詞「${hit.join('、')}」，不夠格宣告 quadrants-v2`)
    console.error('  v2 的前提是卡③純回顧。要嘛把這些詞清掉，要嘛該檔進卡④接受計分。')
    console.error('  （legacy 集請加 --policy legacy-card03-card04）')
    process.exit(1)
  }
}

const finalizedNoCall = Boolean(
  (publicIssuanceContext && publicIssuanceContext.finalization.exact_call_ids.length === 0)
  || (hybridSelectionContext?.q1_authority === 'rule_trial'
    && hybridSelectionContext.ranking_codes.length === 0),
)
if (!calls.length && !finalizedNoCall) {
  console.error('BLOCK: forecast role 抽不到任何個股 — DOM 結構可能已變，不寫出空 snapshot（fail-closed）')
  process.exit(1)
}
if (evalWindow.source === 'PARSE_FAILED') {
  console.error('BLOCK: 抽不到卡④觀察週日期 — 評估窗不明不得凍結')
  process.exit(1)
}
// 新 shadow 需要原始契約，先驗來源與既存決策，再寫公開 snapshot。
// 缺件/漂移不能留下「公開檔已被覆寫，但 shadow 失敗」的半成品。
const SELECTION_VALIDATION_FIRST_EPISODE = 54
let freezeSelectionValidation
if (episodeNumber >= SELECTION_VALIDATION_FIRST_EPISODE) {
  try {
    ;({ freezeSelectionValidation } = createRequire(import.meta.url)('./selection-validation.mjs'))
    if (typeof freezeSelectionValidation !== 'function') throw new Error('未匯出 freezeSelectionValidation')
    freezeSelectionValidation({ podcastDir, episodeArg: epArg, previewCalls: snapshot })
  } catch (error) {
    console.error(`BLOCK: EP${episodeNumber} 需要 selection validation freeze，但 tools/selection-validation.mjs 載入或來源預驗失敗：${error.message}`)
    console.error('  公開 snapshot 尚未寫入；先依最終名單建立 forecast-contracts.json 並備妥 scan，再重跑。不得手造 issuance 或回填時間。')
    process.exit(1)
  }
}
// tmp + rename：寫到一半崩潰不能留下截斷的公開 snapshot（下游 producer 會把它當來路不明而擋住）。
const tmpOut = `${outPath}.${process.pid}.tmp`
fs.writeFileSync(tmpOut, `${JSON.stringify(snapshot, null, 2)}\n`)
fs.renameSync(tmpOut, outPath)
console.log(`FROZEN: ${path.relative(podcastDir, outPath)}`)
console.log(`  計分母體 ${calls.length} 檔${calls.length ? `：${calls.map((c) => `${c.name} ${c.code}`).join('、')}` : '（finalized no-call）'}`)
console.log(
  `  ${publicIssuanceContext ? '比較脈絡' : '回顧層'} ${disclosure.length} 筆（不重複計分）· PNG ${assets.length} 張已存指紋`,
)
console.log('  ⚠ 卡實際發佈後，回填 published_at／published_urls 才算 freeze 完成')

// EP54 起，snapshot 寫成功之後才凍 selection validation issuance：先有實際卡面母體，
// 才有東西可以 pin。這不是另一支排程，是同一條 freeze 路徑上的第二個動作。
// 過窗第一次 freeze 由 root 的工具判成 MISSED 並明寫，這裡不回填時間、不重寫已凍結的決策。
if (episodeNumber >= SELECTION_VALIDATION_FIRST_EPISODE) {
  let freezeResult
  try {
    freezeResult = freezeSelectionValidation({ podcastDir, episodeArg: epArg })
  } catch (error) {
    // policy／source drift 走這條：凍結是不可逆的，寧可停在這裡也不留一份對不上來源的 issuance。
    console.error(`BLOCK: selection validation freeze 失敗：${error.message}`)
    console.error(`  公開 snapshot 已保留；修正後只跑 node tools/selection-validation.mjs --episode ${epArg} --freeze，不使用 --force 重凍公開檔。`)
    process.exit(1)
  }
  const status = freezeResult?.status
  if (typeof status !== 'string' || !status.trim()) {
    console.error('BLOCK: freezeSelectionValidation 必須回傳 { status: <非空字串> }')
    process.exit(1)
  }
  console.log(`  selection validation freeze：${status}`)
}
