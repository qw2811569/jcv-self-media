#!/usr/bin/env node
// check-market-pack.mjs — 大盤數據 gate（P0-1 · R29 三方簽字定案）
//
// 為什麼要這支：EP36 一集同時發生三種錯——廣度母體用 MI_INDEX「全證券」欄（含權證/ETF）、
// 法人 double count、來源 footer 標錯。當時沒有任何機械驗，三個錯都進了口播。
//
// 這支驗**落盤的那一份 pack**，不回 endpoint 重抓。理由（Codex R28 D-1，Qwen R29 concede）：
// 重抓驗的是第二次 response，官方晚間修訂時 hash 會不同，但 gate 分辨不了
// 「生產端抄錯」（該 BLOCK）與「來源事後修訂」（該以原始落盤為準）——兩者行為相反。
//
// 五類檢查：
//   1. schema 契約（欄位、型別、enum、必填）
//   2. 日期覆蓋（as_of === session_dates 末日；rows 的日期集合 === session_dates）
//   3. 廣度逐桶對帳（五桶加總 === universe_count；unmatched ≤ 0.5%）
//   4. 法人 raw identity（net === buy − sell，精確到 1 NTD；合計由成員重算）
//   5. 交叉驗（指數 0.01 點 fail-closed；gross leg 用校準容忍）
//
// 用法：
//   node tools/check-market-pack.mjs ep42
//   node tools/check-market-pack.mjs --pack <path>
import fs from 'node:fs'
import { strictPositive, describeValue } from './lib/strict-number.mjs'
import path from 'node:path'
import crypto from 'node:crypto'
import { createRequire } from 'node:module'
import { colIndex, num, rocToIso } from './lib/market-fetch.mjs'

const podcastDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const packIdx = process.argv.indexOf('--pack')
const profileIdx = process.argv.indexOf('--profile')
const profile = profileIdx !== -1 ? process.argv[profileIdx + 1] : null
if (profile !== null && profile !== 'recording') {
  console.error(`不支援的 --profile「${profile}」；目前只接受 recording`)
  process.exit(2)
}
const recordingProfile = profile === 'recording'
const epArg = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : null
const packPath = packIdx !== -1 ? process.argv[packIdx + 1] : (epArg ? path.join(podcastDir, epArg, 'market-pack.json') : null)
if (!packPath) {
  console.error('用法：node tools/check-market-pack.mjs ep42｜--pack <path> [--profile recording]')
  process.exit(2)
}
if (!fs.existsSync(packPath)) {
  console.error(`找不到 ${packPath}`)
  console.error('  大盤數字必須先由 collect-market-pack.mjs 落盤成結構化 pack，人工抄進 markdown 表格是 P0-1 的根因。')
  process.exit(2)
}
const pack = JSON.parse(fs.readFileSync(packPath, 'utf8'))

const errors = []
// ---- 0. 先驗簽字的 schema，再跑語義 gate ----------------------------------
// Codex R31 §E3：checker 原本從沒載過 market-pack.schema.json，只手動驗 required key
// 是否存在。結果 fixture 一路飄離契約（root 混進 `_note`、rows 混進 schema 禁止的
// `crosscheck`）仍然 PASS。契約沒被機械執行，就只是一份文件。
const schemaPath = path.join(podcastDir, 'tools/market-pack.schema.json')
try {
  const require_ = createRequire(import.meta.url)
  const Ajv = require_('ajv')
  const ajv = new Ajv({ allErrors: true })
  const validate = ajv.compile(JSON.parse(fs.readFileSync(schemaPath, 'utf8')))
  if (!validate(pack)) {
    for (const e of (validate.errors ?? []).slice(0, 12)) {
      // ajv 6 叫 dataPath、8 起改名 instancePath。兩個都收，否則升版之後
      // schema 錯誤會變成沒有位置的訊息，查不出是哪個欄位壞了。
      const at_ = e.instancePath ?? e.dataPath ?? ''
      errors.push(`schema${at_}：${e.message}${e.params?.additionalProperty ? `（多出 ${e.params.additionalProperty}）` : ''}`)
    }
  }
} catch (e) {
  errors.push(`schema 驗證跑不起來：${String(e.message).slice(0, 120)} — 不得因為驗不了就當通過`)
}
// 衝突分兩級（Codex R31 §E2 抓到：原本 adjudicated 是單一布林，
// 把指數衝突也一起放行，跟訊息裡寫的「指數不可 override」自相矛盾）：
//   hard  — 兩源同為官方自己的表，結構性差異應為零。差了就是日期／row／cache 拿錯，
//           自動選一個只會重演年份事故。**不可 override。**
//   soft  — 兩源本來就有結構性差異（BFI 元 vs T86 股數換算）。超容忍＝異常，
//           但可由人裁決並留 audit trail。
const hardConflicts = []
const softConflicts = []
const notes = []
const E = (m) => errors.push(m)
const CH = (m) => hardConflicts.push(m)
const C = (m) => softConflicts.push(m)

// ---- 1. schema 契約 --------------------------------------------------------
const ROOT = ['schema_version', 'episode', 'baseline_date', 'session_dates', 'as_of', 'fetched_at', 'rows', 'source_evidence', 'validation', 'extensions']
const ROW = ['date', 'market', 'index_id', 'index_basis', 'index_close', 'index_change_pts', 'turnover_ntd', 'turnover_scope', 'breadth', 'institutional_flows']
const ACTORS = ['dealer_proprietary', 'dealer_hedge', 'investment_trust', 'foreign_ex_dealer', 'foreign_dealer', 'three_major_total']
const BUCKETS = ['advancing', 'declining', 'unchanged', 'no_comparison', 'not_traded']

if (pack.schema_version !== 'market-pack/v1') E(`schema_version 必須是 market-pack/v1，實為「${pack.schema_version}」— parser 會用錯算法解讀同名欄`)
for (const k of ROOT) if (!(k in pack)) E(`root 缺 ${k}`)
const rows = Array.isArray(pack.rows) ? pack.rows : []
if (!rows.length) E('rows 是空的 — 只留週摘要就無法逐日重算，單日抄錯也找不到是哪一天')
const pendingValidation = [
  'index_crosscheck',
  'breadth_reconciliation',
  'flow_identities',
  'flow_crosscheck',
].filter((key) => pack.validation?.[key] === 'pending-checker')
if (pack.validation?.overall === 'PASS' && pendingValidation.length) {
  E(`validation.overall=PASS，但 ${pendingValidation.join('、')} 仍是 pending-checker — ` +
    'collector 不得替尚未執行的 checker 自簽 PASS')
}
// 反向也要擋：舊版只在 `overall === 'PASS'` 時檢查，**完全沒有拒絕 'FAIL' 的分支**。
// 而 collector 對 `--provisional` 寫的正是 `'FAIL'`（collect-market-pack.mjs），
// promote-draft 只看 checker 的 exit code，於是一份自稱 FAIL 的 pack 可以被升格成 canonical
// （稽核 #14、Qwen R1 三連實測：checker EXIT 0 PASS、FAIL 提及 0 次、promote 後 canonical overall=FAIL）。
// 「FAIL 旗標實質裝飾品」——那句判語成立，所以這裡要真的讀它。
if (pack.validation?.overall === 'FAIL') {
  E(`validation.overall=FAIL — 這份 pack 自己宣告不合格（provisional／盤中資料），不得定案或升格為 canonical。` +
    `${(pack.validation.errors ?? []).length ? `理由：${pack.validation.errors.join('；')}` : ''}`)
}
if (!['PASS', 'PENDING_CHECKER', 'ADJUDICATED', 'FAIL'].includes(String(pack.validation?.overall ?? ''))) {
  E(`validation.overall「${pack.validation?.overall}」不是已定義的狀態（PASS／PENDING_CHECKER／ADJUDICATED／FAIL）`)
}

// ---- 2. 日期覆蓋 -----------------------------------------------------------
const sessions = pack.session_dates ?? []
let recordingFreshness = null
let recordingFallbackDate = null
if (sessions.length) {
  const sorted = [...sessions].sort()
  if (JSON.stringify(sorted) !== JSON.stringify(sessions)) E('session_dates 未排序')
  if (pack.as_of !== sorted[sorted.length - 1]) {
    E(`as_of「${pack.as_of}」≠ session_dates 末日「${sorted[sorted.length - 1]}」— URL 寫某日卻回另一日時，舊盤會被貼成今日盤`)
  }
  if (pack.baseline_date && pack.baseline_date >= sorted[0]) {
    E(`baseline_date「${pack.baseline_date}」不早於首個交易日「${sorted[0]}」— 週漲跌基期錯一天，2026-07-24 那週會從 +2.30% 變成 +2.84%`)
  }
  const rowDates = [...new Set(rows.map((r) => r.date))].sort()
  const missing = sorted.filter((d) => !rowDates.includes(d))
  const extra = rowDates.filter((d) => !sorted.includes(d))
  if (missing.length) E(`rows 缺這些交易日：${missing.join('、')}— 少抓一天仍會被講成「本週累計」`)
  if (extra.length) E(`rows 有 session_dates 以外的日期：${extra.join('、')}`)

  // 每個交易日必須**兩市各一列**（Codex R30 §2 抓到的漏洞）。
  // 少了這條，只有上市的 pack 也會通過，下游卻拿 breadth.universe_count 當「全市場」錨——
  // 成品漏掉整個上櫃，聽眾照樣聽到假的「全市場」（EP37 雙市場 coverage 事故就是這樣）。
  for (const d of sorted) {
    for (const mk of ['twse', 'tpex']) {
      const n = rows.filter((r) => r.date === d && r.market === mk).length
      if (n === 0) E(`${d} 缺 ${mk} 那一列 — 單市場 pack 不得當「全市場」錨（上櫃漏掉聽眾聽不出來）`)
      else if (n > 1) E(`${d} 的 ${mk} 有 ${n} 列，應唯一 — 重複列會讓下游取到哪一列變成運氣`)
    }
  }
}

if (recordingProfile) {
  const freshness = pack.extensions?.recording_freshness
  if (!freshness || typeof freshness !== 'object' || Array.isArray(freshness)) {
    E('recording profile 缺 extensions.recording_freshness')
  } else {
    recordingFreshness = freshness
    const isoDate = /^\d{4}-\d{2}-\d{2}$/
    const latestSession = sessions.at(-1)
    if (!isoDate.test(String(freshness.price_as_of ?? ''))) E('recording_freshness.price_as_of 必須是 YYYY-MM-DD')
    if (!isoDate.test(String(freshness.institutional_as_of ?? ''))) E('recording_freshness.institutional_as_of 必須是 YYYY-MM-DD')
    if (typeof freshness.is_fallback !== 'boolean') E('recording_freshness.is_fallback 必須是 boolean')
    if (freshness.price_as_of !== pack.as_of || freshness.price_as_of !== latestSession) {
      E(`recording price_as_of「${freshness.price_as_of}」必須同時等於 root as_of 與最後真實交易日「${latestSession}」— 不得把尚無收盤 row 的星期五寫成 as_of`)
    }

    if (freshness.is_fallback === true) {
      recordingFallbackDate = freshness.price_as_of
      const priceIndex = sessions.indexOf(freshness.price_as_of)
      const expectedInstitutional = priceIndex > 0 ? sessions[priceIndex - 1] : null
      if (!expectedInstitutional || freshness.institutional_as_of !== expectedInstitutional) {
        E(`recording fallback 的 institutional_as_of「${freshness.institutional_as_of}」必須是 price_as_of 前一個完整交易日「${expectedInstitutional ?? '不存在'}」— 不得把 price_as_of 偽裝成法人已發布`)
      }
      if (!String(freshness.fallback_reason ?? '').trim()) E('recording fallback 必須留下 fallback_reason')

      const latestRows = rows.filter((row) => row.date === freshness.price_as_of)
      for (const row of latestRows) {
        for (const actor of ACTORS) {
          const leg = row.institutional_flows?.[actor]
          if (leg?.data_status !== 'not_published') {
            E(`${row.date} ${row.market} ${actor}：錄音 fallback 最新 row 必須明示 data_status=not_published`)
          }
          if (leg?.buy_ntd !== 0 || leg?.sell_ntd !== 0 || leg?.net_ntd !== 0) {
            E(`${row.date} ${row.market} ${actor}：not_published 不得貼前一日法人數字，三腿必須是 0/0/0`)
          }
        }
      }
      const latestFlowEvidence = (pack.source_evidence ?? []).filter((ev) =>
        ev.returned_date === freshness.price_as_of && ['flow_primary', 'flow_cross'].includes(ev.role))
      if (latestFlowEvidence.length) {
        E(`recording fallback 的 ${freshness.price_as_of} 不得宣告 flow evidence；官方尚未發布就不能偽裝成當日法人層`)
      }

      for (const row of rows.filter((item) => item.date === freshness.institutional_as_of)) {
        const incomplete = ACTORS.filter((actor) => row.institutional_flows?.[actor]?.data_status !== 'published')
        if (incomplete.length) {
          E(`${row.date} ${row.market}：institutional_as_of 必須是完整法人日，未 published：${incomplete.join('、')}`)
        }
      }
    } else if (freshness.is_fallback === false) {
      if (freshness.institutional_as_of !== freshness.price_as_of) {
        E(`recording 非 fallback 時 institutional_as_of「${freshness.institutional_as_of}」必須等於 price_as_of「${freshness.price_as_of}」`)
      }
      if (freshness.fallback_reason !== null && String(freshness.fallback_reason ?? '').trim()) {
        E('recording 非 fallback 時 fallback_reason 必須是 null 或空字串')
      }
      for (const row of rows.filter((item) => item.date === freshness.price_as_of)) {
        const incomplete = ACTORS.filter((actor) => row.institutional_flows?.[actor]?.data_status !== 'published')
        if (incomplete.length) E(`${row.date} ${row.market}：is_fallback=false 卻有未 published 法人：${incomplete.join('、')}`)
      }
    }
  }
} else if (pack.extensions?.recording_freshness?.is_fallback === true) {
  E('這是錄音 fallback pack；非 recording profile 維持 all-or-nothing，不得放行價格／法人分層資料')
}

const isRecordingFallbackRow = (row) => recordingProfile
  && recordingFallbackDate !== null
  && row.date === recordingFallbackDate

// ---- 3~5. 逐列 -------------------------------------------------------------
const cal = (() => {
  const p = path.join(podcastDir, 'data/flow-tolerance-calibration.json')
  return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : null
})()
// **必須用 per-actor-leg 的個別 floor，不是全域最大值。**
// 60 日實測：自營避險的 gross-leg 差中位就 19 億、max 84 億，
// 但外資中位 2-5 億、投信 1 億、自營自行 0.1 億——差兩個數量級。
// 用全域 floor（125.79 億）會被自營避險綁架，外資差 100 億照樣放行＝gate 變裝飾品。
const floorOf = (actorLegKey) => cal?.per_actor_leg?.[actorLegKey]?.floor ?? null
const hasCal = Boolean(cal?.per_actor_leg && Object.keys(cal.per_actor_leg).length)

// 從凍結 raw 取交叉驗資料。找不到就是**錯誤不是略過**——
// 「驗不了」跟「驗過了」必須是兩種結果。
// key 必須含日期。只用 market|role 的話，多日 pack 裡同角色的證據會互相覆蓋，
// 結果是拿 A 日的收盤去比 B 日的證據——實測 2026-07-23 被拿去比 07-24，
// 差 1,195.97 點。這正是 gate 要抓的「日期拿錯」，只是 bug 在 checker 自己身上。
const evidenceByRole = new Map()
for (const ev of pack.source_evidence ?? []) {
  const key = `${ev.returned_date ?? '?'}|${ev.market ?? '*'}|${ev.role ?? ''}`
  if (evidenceByRole.has(key)) {
    errors.push(`source_evidence 重複：${key} 有多筆 — 同一天同市場同角色只能一份`)
  }
  evidenceByRole.set(key, ev)
}
const rawCache = new Map()
// raw 是 content-addressed：路徑由 sha256 推導，不存 local_path。
// 這樣「驗的是當時那份」由檔名本身保證——路徑欄位可以被改，內容雜湊不行。
const RAW_DIRS = [path.join(podcastDir, 'data/raw'), path.join(podcastDir, '.tmp-fixtures/raw')]
const loadRaw = (ev) => {
  const sha = ev?.raw_sha256
  if (!sha) return null
  if (rawCache.has(sha)) return rawCache.get(sha)
  let out = null
  const hit = RAW_DIRS.map((d) => path.join(d, `${sha}.json`)).find((f) => fs.existsSync(f))
  if (!hit) {
    errors.push(`source_evidence ${ev.source_id ?? ev.role}：找不到凍結 raw ${sha.slice(0, 12)}….json — 無法重算交叉驗`)
  } else {
    const buf = fs.readFileSync(hit)
    const actual = crypto.createHash('sha256').update(buf).digest('hex')
    if (actual !== sha) {
      errors.push(`source_evidence ${ev.source_id ?? ev.role}：raw 內容與檔名雜湊不符（${actual.slice(0, 12)}…）`)
    } else {
      try { out = JSON.parse(buf.toString('utf8')) } catch { errors.push(`source_evidence ${ev.source_id ?? ev.role}：raw 不是合法 JSON`) }
    }
  }
  rawCache.set(sha, out)
  return out
}
// 每一份宣告 evidence 都必須真的有可重現 raw；舊版只在 checker 剛好會讀到
// index_cross / flow_cross 時才驗檔案，primary 可以掛一個不存在的 hash 仍 PASS。
for (const ev of pack.source_evidence ?? []) loadRaw(ev)

// 日期型 flow endpoint 每日都應有自己的 payload。跨日期／跨市場共用 hash，
// 代表 hash 到外框／endpoint 常數，或把 cache 的舊 response 重貼成新日。
// derived flow witness 也內含 date + market，所以同樣不得跨列共用。
for (const role of ['flow_primary', 'flow_cross']) {
  const bySha = new Map()
  for (const ev of (pack.source_evidence ?? []).filter((item) => item.role === role)) {
    const labels = bySha.get(ev.raw_sha256) ?? []
    labels.push(`${ev.returned_date}/${ev.market}`)
    bySha.set(ev.raw_sha256, labels)
  }
  for (const [sha, labels] of bySha) {
    if (new Set(labels).size > 1) {
      E(`${role} 跨列共用 raw_sha256 ${sha.slice(0, 12)}…：${labels.join('、')} — ` +
        'content-addressed 證據沒有綁到逐日 payload')
    }
  }
}

const REQUIRED_ROLES = ['index_primary', 'index_cross', 'flow_primary', 'flow_cross']
const rawDateToIso = (rawDate) => {
  const s = String(rawDate ?? '').trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s
  if (/^\d{8}$/.test(s)) return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`
  return null
}
const flowFromOfficialRaw = (raw, ev) => {
  let fields
  let data
  let actorRules
  if (ev.endpoint === 'TWSE BFI82U') {
    fields = raw?.fields
    data = raw?.data
    actorRules = [
      [/自營商.*自行買賣/, 'dealer_proprietary'],
      [/自營商.*避險/, 'dealer_hedge'],
      [/^投信$/, 'investment_trust'],
      [/外資及陸資.*不含外資自營商/, 'foreign_ex_dealer'],
      [/^外資自營商$/, 'foreign_dealer'],
      [/^合計$/, 'three_major_total'],
    ]
  } else if (ev.endpoint === 'TPEx insti/summary') {
    const table = (raw?.tables ?? []).find((item) =>
      String(item.title ?? '').includes('三大法人買賣金額彙總表'))
    fields = table?.fields
    data = table?.data
    actorRules = [
      [/自營商\(自行買賣\)/, 'dealer_proprietary'],
      [/自營商\(避險\)/, 'dealer_hedge'],
      [/^投信$/, 'investment_trust'],
      [/外資及陸資\(不含自營商\)/, 'foreign_ex_dealer'],
      [/^外資自營商$/, 'foreign_dealer'],
      [/^三大法人合計\*?$/, 'three_major_total'],
    ]
  } else {
    // 舊版在這裡 `return null`，呼叫端 `if (rawFlows)` 就整段對帳靜默跳過——
    // 也就是「artifact 只要宣告一個沒人認得的 endpoint，就完全不用對帳」。
    // 這關存在的意義就是把 row 綁回凍結 payload，繞過它比沒有這關更糟。
    return { unsupportedEndpoint: String(ev.endpoint ?? '(未宣告)') }
  }
  // 已知 endpoint 但 payload 長得不對＝解析不出來，不是「這天沒有法人資料」。
  // 舊版回 `{}`，呼叫端只會對「已標 published」的 actor 報錯；全部標成非 published 就靜默過。
  if (!Array.isArray(fields) || !Array.isArray(data)) {
    return { unparsablePayload: `endpoint=${ev.endpoint} 的 raw 缺 fields／data 陣列` }
  }
  const nameIdx = colIndex(fields, '單位名稱')
  const buyIdx = colIndex(fields, '買進金額', '買進金額(元)')
  const sellIdx = colIndex(fields, '賣出金額', '賣出金額(元)')
  const netIdx = colIndex(fields, '買賣差額', '買賣超(元)')
  const out = {}
  for (const row of data) {
    const name = String(row[nameIdx] ?? '').replace(/\s|　/g, '')
    const actor = actorRules.find(([rule]) => rule.test(name))?.[1]
    if (!actor) continue
    out[actor] = {
      buy_ntd: Math.round(num(row[buyIdx]) ?? 0),
      sell_ntd: Math.round(num(row[sellIdx]) ?? 0),
      net_ntd: Math.round(num(row[netIdx]) ?? 0),
    }
  }
  return out
}
const indexCloseFromRaw = (raw, ev, iso) => {
  if (Number.isFinite(raw?.index_close)) return raw.index_close // legacy normalized fixture
  if (ev.market === 'twse' && Array.isArray(raw?.fields)) {
    const dateIdx = colIndex(raw.fields, '日期')
    const closeIdx = colIndex(raw.fields, '發行量加權股價指數')
    const row = (raw.data ?? []).find((item) => rocToIso(item[dateIdx]) === iso)
    return row ? num(row[closeIdx]) : null
  }
  if (ev.market === 'tpex') {
    const table = (raw?.tables ?? []).find((item) => String(item.title ?? '').includes('日成交量值指數'))
    if (!table) return null
    const dateIdx = colIndex(table.fields ?? [], '日期')
    const closeIdx = colIndex(table.fields ?? [], '櫃買指數')
    const row = (table.data ?? []).find((item) => rocToIso(item[dateIdx]) === iso)
    return row ? num(row[closeIdx]) : null
  }
  return null
}
const crosscheckOf = (r) => {
  const out = {}
  const requiredRoles = isRecordingFallbackRow(r)
    ? ['index_primary', 'index_cross']
    : REQUIRED_ROLES
  const missing = requiredRoles.filter((role) => !evidenceByRole.has(`${r.date}|${r.market}|${role}`))
  if (missing.length) {
    errors.push(`${r.date} ${r.market}：source_evidence 缺交叉驗來源 ${missing.join('、')} — ` +
      `沒有第二來源就不是交叉驗，不得當已驗（60 日校準會完全沒被使用）`)
    return out
  }
  const indexPrimaryEv = evidenceByRole.get(`${r.date}|${r.market}|index_primary`)
  const indexEv = evidenceByRole.get(`${r.date}|${r.market}|index_cross`)
  if (indexPrimaryEv.raw_sha256 === indexEv.raw_sha256) {
    errors.push(`${r.date} ${r.market}：index_primary 與 index_cross 共用 raw_sha256 ` +
      `${indexEv.raw_sha256.slice(0, 12)}… — 這是同一份資料比自己，不是交叉驗`)
  }
  const cross = loadRaw(indexEv)
  const alt = cross && indexCloseFromRaw(cross, indexEv, r.date)
  if (Number.isFinite(alt)) out.index_close_alt = alt
  else errors.push(`${r.date} ${r.market}：index_cross raw 找不到目標日價指數 — 有 hash 不等於真的交叉驗`)

  // 錄音 fallback 的最新 row 只宣告價格層。法人 endpoint 尚未發布時，
  // 不拿前一日 flow raw 冒充本日，也不要求一份不存在的 flow evidence。
  if (isRecordingFallbackRow(r)) return out

  const flowPrimaryEv = evidenceByRole.get(`${r.date}|${r.market}|flow_primary`)
  const flowPrimary = loadRaw(flowPrimaryEv)
  const flowPrimaryDate = rawDateToIso(flowPrimary?.date)
  if (!flowPrimaryDate) {
    errors.push(`${r.date} ${r.market}：flow_primary raw 沒有可判讀的 payload date — ` +
      'returned_date 自己填對，不代表 response 真的是那一天')
  } else if (flowPrimaryDate !== r.date) {
    errors.push(`${r.date} ${r.market}：flow_primary raw 日期 ${flowPrimaryDate} ≠ 該列日期 ${r.date} — ` +
      '疑似把別天 payload／舊 cache 換進本日證據')
  }
  const rawFlows = flowFromOfficialRaw(flowPrimary, flowPrimaryEv)
  if (rawFlows?.unsupportedEndpoint) {
    errors.push(`${r.date} ${r.market}：flow_primary endpoint「${rawFlows.unsupportedEndpoint}」` +
      '沒有官方 parser 契約，無法把 row 綁回凍結 payload — 不得因為看不懂就跳過對帳')
  } else if (rawFlows?.unparsablePayload) {
    errors.push(`${r.date} ${r.market}：${rawFlows.unparsablePayload} — 解析不出來不等於沒有資料`)
  } else if (rawFlows) {
    for (const actor of ACTORS) {
      const rawLeg = rawFlows[actor]
      const rowLeg = r.institutional_flows?.[actor]
      if (!rawLeg) {
        if ((rowLeg?.data_status ?? 'published') === 'published') {
          errors.push(`${r.date} ${r.market}：flow_primary raw 找不到已標 published 的 ${actor}`)
        }
        continue
      }
      for (const key of ['buy_ntd', 'sell_ntd', 'net_ntd']) {
        if (rowLeg?.[key] !== rawLeg[key]) {
          errors.push(`${r.date} ${r.market}：${actor}.${key}=${rowLeg?.[key]}，` +
            `但 flow_primary raw 重算=${rawLeg[key]} — row 沒有綁到凍結 payload`)
        }
      }
    }
  }

  const flowEv = evidenceByRole.get(`${r.date}|${r.market}|flow_cross`)
  const flowCross = loadRaw(flowEv)
  if (flowPrimaryEv.raw_sha256 === flowEv.raw_sha256) {
    errors.push(`${r.date} ${r.market}：flow_primary 與 flow_cross 共用 raw_sha256 — 不是獨立第二源`)
  }
  const flowCrossDate = rawDateToIso(flowCross?.date)
  if (flowCrossDate && flowCrossDate !== r.date) {
    errors.push(`${r.date} ${r.market}：flow_cross witness 日期 ${flowCrossDate} ≠ 該列日期 ${r.date}`)
  }
  if (flowCross?.market && flowCross.market !== r.market) {
    errors.push(`${r.date} ${r.market}：flow_cross witness market=${flowCross.market}，市場綁錯`)
  }
  const vwapKeys = Object.keys(flowCross?.vwap_legs ?? {})
  if (!vwapKeys.length) {
    errors.push(`${r.date} ${r.market}：flow_cross 的 vwap_legs 是空的 — 舊 collector 只凍結空物件，實際沒有抓逐股第二源`)
  } else {
    out.flow_vwap_legs = flowCross.vwap_legs
    out.flow_cross_method = flowCross.method ?? 'legacy_normalized_fixture'
    out.flow_cross_coverage = flowCross.coverage ?? null
  }
  for (const [label, sha] of Object.entries(flowCross?.input_raw_sha256 ?? {})) {
    loadRaw({ source_id: `${flowEv.source_id}:${label}`, raw_sha256: sha })
  }
  return out
}

for (const [i, r] of rows.entries()) {
  const tag = `rows[${i}] ${r.date ?? '?'} ${r.market ?? '?'}`
  for (const k of ROW) if (!(k in r)) E(`${tag}：缺 ${k}`)
  if (r.index_basis !== 'price_index') E(`${tag}：index_basis 必須 price_index（MI_INDEX 同時有報酬指數，混用會讓聽眾手機上的點位對不上）`)
  if (!['all_twse_securities', 'tpex_listed_stocks'].includes(r.turnover_scope)) E(`${tag}：turnover_scope「${r.turnover_scope}」不合法`)
  if (!Number.isSafeInteger(r.turnover_ntd)) E(`${tag}：turnover_ntd 必須是 raw NTD 整數（億／仟元混用會差 1,000 倍）`)
  // 交易日的成交值不可能是 0。collector 抓不到就寫 0（`turnover === null ? 0`／`(turnoverM ?? 0)`），
  // 而 schema 的 `minimum: 0` 讓 0 完全合法、checker 又只驗 isSafeInteger——
  // 於是「沒抓到」與「真的沒成交」在資料裡長得一模一樣（稽核 #12）。
  // 法人三腿有「全 0 且標 published」的偵測，成交值一條都沒有；補上。
  if (strictPositive(r.turnover_ntd) === null) {
    E(`${tag}：turnover_ntd=${describeValue(r.turnover_ntd)} — 交易日成交值不可能 <= 0；` +
      'collector 抓不到時請 fail-closed，不要寫 0 冒充「真的沒成交」')
  }

  // 3. 廣度逐桶對帳（exact，容忍 0 檔 — ±5% 已由 R29 撤除）
  const b = r.breadth
  if (!b) { E(`${tag}：缺 breadth`); continue }
  if (b.scope !== 'ordinary_share') E(`${tag}：breadth.scope 必須 ordinary_share（四碼 + 官方 master + 產業別 ≠ 91）`)
  const sum = BUCKETS.reduce((s, k) => s + (Number(b[k]) || 0), 0)
  if (sum !== b.universe_count) {
    E(`${tag}：五桶加總 ${sum} ≠ universe_count ${b.universe_count}（差 ${sum - b.universe_count}）— ` +
      `EP36 事故就是拿了含權證/ETF 的全證券欄，5,597 vs 實際普通股 1,065`)
  }
  // 漲跌停與五桶必須同一個母體，否則 `scope: 'ordinary_share'` 這個標籤在說謊（稽核 #15）。
  // TPEx 的漲跌停取自 highlight 表（含換股權利證書，891），五桶是 dailyQuotes 逐檔重算（889）。
  // 不強制它們同源（重算漲跌停需要個股漲跌幅上下限，dailyQuotes 沒給），但**必須把差異標出來**，
  // 且不同源時 limit_up ≤ advancing 這種不等式本來就失去意義，改成只警示不當成對帳。
  const LIMIT_SCOPES = ['same_as_breadth', 'tpex_highlight_includes_conversion_certificates']
  if (!LIMIT_SCOPES.includes(b.limit_scope)) {
    E(`${tag}：breadth.limit_scope「${b.limit_scope ?? '（缺）'}」必須是 ${LIMIT_SCOPES.join('／')} ` +
      '之一——漲跌停家數與五桶若不同母體，不得共用一個 scope 標籤')
  } else if (b.limit_scope === 'same_as_breadth') {
    if (b.limit_up > b.advancing) E(`${tag}：limit_up ${b.limit_up} > advancing ${b.advancing}`)
    if (b.limit_down > b.declining) E(`${tag}：limit_down ${b.limit_down} > declining ${b.declining}`)
  } else {
    notes.push(`${tag}：limit_up/limit_down 母體為 ${b.limit_scope}，與五桶（${b.scope}）不同源 — 兩者不做不等式對帳`)
    if (b.limit_up > b.universe_count || b.limit_down > b.universe_count) {
      E(`${tag}：limit_up/limit_down 大於 universe_count，即使跨母體也不可能`)
    }
  }
  // 母體對帳：舊版直接信 producer 自報的 `unmatched_master_codes`，而 producer 兩處都寫死 `[]`
  // （collect-market-pack.mjs 的 TWSE 與 TPEx 分支），於是分子恆為 0、0.5% 上限恆真。
  // schema 對這欄的描述是「逐碼列證」——契約要求列證，實作交白卷（稽核 #13）。
  // 空陣列有兩種完全不同的意思：「真的逐碼比對過且全中」與「根本沒比對」。
  // 所以要求 producer 明寫用了哪種方法；沒宣告就不接受那個 0。
  const RECONCILE_METHODS = ['per_code_diff', 'recomputed_from_quotes', 'not_available']
  const method = b.master_reconciliation_method
  if (!RECONCILE_METHODS.includes(method)) {
    E(`${tag}：breadth.master_reconciliation_method「${method ?? '（缺）'}」必須是 ${RECONCILE_METHODS.join('／')} ` +
      '之一——空的 unmatched_master_codes 不能同時代表「比對過全中」與「沒比對」')
  } else if (method === 'not_available') {
    // 誠實的「做不到」：TWSE 只有聚合表，本來就列舉不出未命中碼。
    // 那就不准宣稱 0.5% 對帳成立，只能記成未驗。
    notes.push(`${tag}：master 對帳 not_available（官方只給聚合表，無法逐碼列證）— 0.5% 上限本列未驗`)
    if ((b.unmatched_master_codes ?? []).length) {
      E(`${tag}：master_reconciliation_method=not_available 卻列了 unmatched_master_codes`)
    }
  } else {
    const unmatched = (b.unmatched_master_codes ?? []).length
    const masterSize = b.universe_count + unmatched
    if (masterSize > 0 && unmatched / masterSize > 0.005) {
      C(`${tag}：master 未命中 ${unmatched}/${masterSize}（${(unmatched / masterSize * 100).toFixed(2)}%）超過 0.5% 上限`)
    }
  }

  // 4. 法人 raw identity（exact，1 NTD）
  const f = r.institutional_flows
  if (!f) { E(`${tag}：缺 institutional_flows`); continue }
  for (const a of ACTORS) {
    const leg = f[a]
    if (!leg) { E(`${tag}：institutional_flows 缺 actor ${a}`); continue }
    for (const k of ['buy_ntd', 'sell_ntd', 'net_ntd']) {
      if (!Number.isSafeInteger(leg[k])) E(`${tag} ${a}.${k} 必須是 raw NTD 整數`)
    }
    if (leg.buy_ntd < 0 || leg.sell_ntd < 0) E(`${tag} ${a}：buy/sell 不得為負`)
    if (leg.net_ntd !== leg.buy_ntd - leg.sell_ntd) {
      E(`${tag} ${a}：net ${leg.net_ntd} ≠ buy ${leg.buy_ntd} − sell ${leg.sell_ntd} = ${leg.buy_ntd - leg.sell_ntd}` +
        `（差 ${leg.net_ntd - (leg.buy_ntd - leg.sell_ntd)}）— buy+sell 冒充淨額就是這樣進稿的`)
    }
    // secondary invariant：不能取代上面那條，但擋得住「net 對不上任何一腿」的離譜值
    if (Math.abs(leg.net_ntd) > Math.max(leg.buy_ntd, leg.sell_ntd)) {
      E(`${tag} ${a}：|net| ${Math.abs(leg.net_ntd)} > max(buy, sell) ${Math.max(leg.buy_ntd, leg.sell_ntd)}`)
    }
    // 「全為 0」不是每個 actor 都異常。實測 60 日 BFI82U：外資自營商有 50% 的交易日
    // buy=sell=0，那是合法常態。對它報 CONFLICT 會讓 gate 每兩天叫一次狼，
    // 操作者學會無腦裁決，gate 就變裝飾品（Codex R31 §E1）。
    const zeroIsNormal = a === 'foreign_dealer'
    const status = leg.data_status ?? 'published'
    if (leg.net_ntd === 0 && leg.buy_ntd === 0 && leg.sell_ntd === 0 && !zeroIsNormal) {
      if (status === 'published') {
        C(`${tag} ${a}：data_status=published 但 buy/sell/net 全為 0 — ` +
          `交易日必有雙向成交，疑似抓不到資料卻填零。真的沒公告請標 data_status=not_published`)
      }
    }
    if (!['published', 'not_published', 'withheld'].includes(status)) {
      E(`${tag} ${a}：data_status「${status}」不合法（published／not_published／withheld）`)
    }
  }
  // 合計由成員重算，不信任來源的「合計」字樣。
  // foreign_dealer 官方註記已含在自營商，再加一次就是 EP36 的 double count。
  // 未公告的 actor 不得計入合計。填 0 的話 identity 仍然成立（0 加進去等於沒加），
  // 裁決放行後合計會少掉該 actor 的真實貢獻——實測自營避險 −114.3 億就這樣消失
  // （Qwen R31 §E1，Claude 重現）。
  const allMembers = ['foreign_ex_dealer', 'investment_trust', 'dealer_proprietary', 'dealer_hedge']
  const unpublished = allMembers.filter((a) => (f[a]?.data_status ?? 'published') !== 'published')
  if (unpublished.length) {
    if (isRecordingFallbackRow(r)) {
      notes.push(`${tag}：法人層 not_published；錄音只能引用 price_as_of 的價格／廣度，法人累計停在 institutional_as_of`)
    } else {
      C(`${tag}：${unpublished.join('、')} 未公告，three_major_total 不含它們的真實貢獻 — ` +
        `合計只代表已公告部分，稿與卡不得稱「三大法人合計」`)
    }
  }
  const members = allMembers.filter((a) => !unpublished.includes(a))
  for (const k of ['buy_ntd', 'sell_ntd', 'net_ntd']) {
    const want = members.reduce((s, a) => s + (f[a]?.[k] ?? 0), 0)
    const got = f.three_major_total?.[k]
    if (got !== want) {
      E(`${tag} three_major_total.${k} ${got} ≠ 成員重算 ${want}（差 ${got - want}）— ` +
        `foreign_dealer 已含在自營商，不得再加一次（EP36 double count）`)
    }
  }

  // 5. 交叉驗：資料來自 source_evidence 的凍結 raw，不是 row 的第 11 個 key。
  // schema 的 row 是 additionalProperties:false 只允許 10 key，所以合法 artifact 不會有
  // r.crosscheck——原本的寫法等於「合規的真 collector 產出永遠跳過交叉驗」，
  // 60 日校準完全沒被使用（Codex R31 §E3）。
  const x = crosscheckOf(r)
  if (x.index_close_alt !== undefined && Math.abs(x.index_close_alt - r.index_close) > 0.01) {
    CH(`${tag}：指數兩源差 ${(x.index_close_alt - r.index_close).toFixed(4)} 點 > 0.01 — ` +
      `兩源同為官方自己的表，結構性差異應為零；最常見是日期／row／cache 拿錯`)
  }
  if (x.flow_vwap_legs) {
    if (r.market === 'tpex' && x.flow_cross_method === 'detail_shares_x_daily_security_vwap') {
      // TPEx summary 金額與 dailyTrade 股數的證券涵蓋範圍不同（ETF／換股權利證書等），
      // 不能偷套 TWSE BFI82U×T86 的 60 日 floor。第二源與 coverage 已凍結，但
      // 金額容忍需另做 TPEx 校準；明說 pending，不假裝成已量化驗過。
      notes.push(`${tag}：TPEx flow 第二源已抓並凍結（matched ${x.flow_cross_coverage?.matched_rows ?? '?'} rows），` +
        `但未套用 TWSE 專用容忍；需另建 TPEx scope 校準`)
    } else if (!hasCal) {
      notes.push(`${tag}：有 gross-leg 交叉資料但尚未校準 — 先跑 tools/calibrate-flow-tolerance.mjs --days 60`)
    } else {
      for (const [key, est] of Object.entries(x.flow_vwap_legs)) {
        const [actor, leg] = key.split('.')
        const bfi = f[actor]?.[`${leg}_ntd`]
        if (bfi === undefined) continue
        const floor = floorOf(key)
        if (floor === null) { notes.push(`${tag} ${key}：校準檔沒有這個 actor×leg，無容忍可用`); continue }
        const tol = Math.max(floor, 0.01 * Math.max(Math.abs(bfi), Math.abs(est)))
        if (Math.abs(bfi - est) > tol) {
          C(`${tag} ${key}：BFI ${(bfi / 1e8).toFixed(2)} 億 vs T86 VWAP ${(est / 1e8).toFixed(2)} 億，` +
            `差 ${(Math.abs(bfi - est) / 1e8).toFixed(2)} 億 > 該 actor×leg 容忍 ${(tol / 1e8).toFixed(2)} 億`)
        }
      }
    }
  }
}

// ---- 輸出 ------------------------------------------------------------------
console.log(`=== 大盤 pack gate（${path.relative(podcastDir, packPath)}${recordingProfile ? '｜profile=recording' : ''}）===\n`)
console.log(`EP${pack.episode}｜${pack.session_dates?.length ?? 0} 個交易日｜${rows.length} 列｜as_of ${pack.as_of}`)
if (hasCal) {
  const fl = Object.entries(cal.per_actor_leg).map(([k, v]) => `${k.split('.')[0].slice(0, 12)}.${k.split('.')[1]} ${(v.floor / 1e8).toFixed(1)}億`)
  console.log(`容忍校準：${cal.sample_days} 個交易日（${cal.window.from}~${cal.window.to}）· 每 actor×leg 各自 floor`)
  console.log(`  ${fl.join('｜')}\n`)
} else {
  console.log('容忍校準：尚未校準（gross-leg 交叉驗會跳過）\n')
}
for (const n of notes) console.log(`  ℹ ${n}`)

const adjudicated = pack.validation?.overall === 'ADJUDICATED' && pack.validation?.adjudication?.by
const conflicts = [...hardConflicts, ...softConflicts]

if (errors.length) {
  console.error(`❌ 契約／算術錯誤 ${errors.length} 項（不可 override）：`)
  for (const e of errors) console.error(`   ${e}`)
}
if (hardConflicts.length) {
  console.error(`\n❌ 硬衝突 ${hardConflicts.length} 項（不可 override）：`)
  for (const c of hardConflicts) console.error(`   ${c}`)
}
if (softConflicts.length) {
  console.error(`\n⚠ 可裁決衝突 ${softConflicts.length} 項：`)
  for (const c of softConflicts) console.error(`   ${c}`)
  if (adjudicated) {
    console.error(`\n   已人工裁決：${pack.validation.adjudication.by} @ ${pack.validation.adjudication.at}`)
    console.error(`   理由：${pack.validation.adjudication.reason}`)
  }
}

if (errors.length) {
  console.error('\nFAIL: 契約或算術不成立 — 這類不可 override，修正後重跑')
  process.exit(1)
}
if (hardConflicts.length) {
  console.error('\nDATA_CONFLICT（硬）：兩源同為官方自己的表，結構性差異應為零。')
  console.error('  **不可 override** — 修正日期／row／cache 後重跑。自動選一個只會重演年份事故。')
  process.exit(2)
}
if (softConflicts.length && !adjudicated) {
  console.error('\nDATA_CONFLICT: 兩源對不上，預設阻擋。')
  console.error('  指數衝突不可 override（修正日期／row／cache 後重跑）。')
  console.error('  gross-leg 超限可人工裁決：填 validation.adjudication{by,at,reason,scope} 並把 overall 改 ADJUDICATED。')
  console.error('  不能讓主持人在已知兩源對不上的狀態錄音。')
  process.exit(2)
}
console.log(conflicts.length
  ? '\nPASS（已裁決）：契約與算術成立，衝突項有 audit trail'
  : notes.some((note) => note.includes('TPEx flow 第二源'))
    ? '\nPASS（有限交叉驗）：契約、日期、廣度、法人 identity、指數雙源與 TWSE flow 成立；TPEx flow 金額容忍待專用校準'
    : '\nPASS: 契約、日期覆蓋、廣度對帳、法人 identity、交叉驗全部成立')
if (recordingProfile && recordingFreshness?.is_fallback === true) {
  console.log(`REVIEW_REQUIRED recording_freshness price_as_of=${recordingFreshness.price_as_of} institutional_as_of=${recordingFreshness.institutional_as_of}；稿內法人累計只能算到 institutional_as_of`)
}
