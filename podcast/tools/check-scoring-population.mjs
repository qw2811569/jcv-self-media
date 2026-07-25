#!/usr/bin/env node
// check-scoring-population.mjs — 公開計分母體 gate（ep-planning-checklist §2.2.6）
// card-first：計分的每一檔都必須在「上一集預測卡的 forecast role（③籌碼矩陣／④四象限排行）」出現。
// 用法：node tools/check-scoring-population.mjs ep40/scoring-population.json
// BLOCK 條件：
//   (a) item 缺必填欄（stock/verdict/card_evidence）
//   (b) card_evidence 檔不存在，或該股名沒出現在 forecast role 區塊內（卡②/cover/footer/註解不算）
//   (c) broadcast-only（只有口播出處、無卡證據）混進 items[] — 揭露層須放 broadcast_disclosure[]
//   (d) verdict 不在四詞（中/大中/失準/未定）
//   (e) 同一股票代號重複計分
//   (f) expected_strip 缺欄，或與 items 實際 verdict 計數不一致
import fs from 'node:fs'
import path from 'node:path'

const target = process.argv[2]
if (!target) {
  console.error('用法：node tools/check-scoring-population.mjs <ep>/scoring-population.json')
  process.exit(2)
}
const baseDir = path.dirname(path.resolve(target))
const podcastDir = path.resolve(baseDir, '..')
const pop = JSON.parse(fs.readFileSync(target, 'utf8'))
const VERDICTS = ['大中', '中', '失準', '未定']
const errors = []
const counts = { 大中: 0, 中: 0, 失準: 0, 未定: 0 }
const seenCodes = new Map()

// forecast role 由 scoring-population.json 的 forecast_role_policy 顯式決定（Codex R14 E：不用集號猜）。
//   legacy-card03-card04：EP40 開 EP38 的獎用——EP38 卡③實物含前瞻語，卡③④聯集才是當時真正的公開承諾。
//   quadrants-v2：EP42 起——卡③清成純回顧後，只有卡④四象限是承諾。
const FORECAST_ROLE_POLICIES = Object.freeze({
  'legacy-card03-card04': ['data-role="matrix"', 'data-role="ranking"', 'data-role="quadrants"'],
  'quadrants-v2': ['data-role="quadrants"', 'data-role="ranking"'],
})
const forecastRolePolicy = pop.forecast_role_policy
const FORECAST_ROLE_MARKERS = FORECAST_ROLE_POLICIES[forecastRolePolicy] ?? []
if (!FORECAST_ROLE_MARKERS.length) {
  errors.push(
    `forecast_role_policy「${forecastRolePolicy ?? 'missing'}」無效；只允許 ${Object.keys(FORECAST_ROLE_POLICIES).join(' / ')}`
  )
}

function resolveCardFile(evidence) {
  for (const dir of [podcastDir, baseDir]) {
    const p = path.resolve(dir, evidence)
    if (fs.existsSync(p)) return p
  }
  const nested = fs.existsSync(path.resolve(baseDir, '..', evidence)) ? path.resolve(baseDir, '..', evidence) : null
  return nested
}

function forecastRoleText(html) {
  const chunks = []
  for (const marker of FORECAST_ROLE_MARKERS) {
    let from = 0
    for (;;) {
      const start = html.indexOf(marker, from)
      if (start === -1) break
      const sectionStart = html.lastIndexOf('<section', start)
      let end = html.indexOf('</section>', start)
      if (end === -1) end = html.length
      chunks.push(html.slice(sectionStart === -1 ? start : sectionStart, end))
      from = end
    }
  }
  return chunks.join('\n')
}

for (const item of pop.items ?? []) {
  const id = item.id ?? item.stock ?? '(no id)'
  for (const field of ['stock', 'verdict', 'card_evidence']) {
    if (!item[field]) errors.push(`${id}: 缺必填欄 ${field}（card-first：計分必附卡證據）`)
  }
  if (item.card_evidence === undefined && item.spoken_in_broadcast === true) {
    errors.push(`${id}: broadcast-only 不得進 items[] — 口播加點屬揭露層，移到 broadcast_disclosure[]`)
  }
  if (!VERDICTS.includes(item.verdict)) {
    errors.push(`${id}: verdict「${item.verdict}」不在四詞（${VERDICTS.join('/')}）`)
  } else {
    counts[item.verdict] += 1
  }

  const raw = String(item.stock ?? '')
  const codeMatch = raw.match(/\d{4,6}[A-Z]?/)
  const code = codeMatch ? codeMatch[0] : null
  const name = raw.replace(/\s*\d{4,6}[A-Z]?\s*/g, '').trim()
  if (!code) {
    errors.push(`${id}: stock「${raw}」缺股票代號 — 身份 key 需 名稱＋代號`)
  } else if (seenCodes.has(code)) {
    errors.push(`${id}: 代號 ${code} 重複計分（已見於 ${seenCodes.get(code)}）— 一檔一票`)
  } else {
    seenCodes.set(code, id)
  }

  if (!item.card_evidence) continue
  const cardFile = resolveCardFile(item.card_evidence)
  if (!cardFile) {
    errors.push(`${id}: 卡出處檔不存在 ${item.card_evidence}`)
    continue
  }
  const html = fs.readFileSync(cardFile, 'utf8')
  const roleText = forecastRoleText(html)
  if (!roleText) {
    errors.push(`${id}: ${item.card_evidence} 找不到 forecast role 區塊（需 data-role="matrix" 或 "ranking"）`)
    continue
  }
  const hitByCode = code ? roleText.includes(code) : false
  const hitByName = name ? roleText.includes(name) : false
  if (!hitByCode || !hitByName) {
    errors.push(
      `${id}: 「${name} ${code}」未同時以名稱＋代號出現在預測卡 forecast role — 卡②/cover/footer/註解不算公開點名（微星孤兒案）`
    )
  }
}

// ---- 反向集合驗證：card ⊆ items（Codex R16 Q2 · P0）------------------------
// 只驗 items ⊆ card 會讓「悄悄刪掉一個失準」照樣 PASS（Codex 實證：刪統一超＋改 strip 仍綠）。
// 母體權威＝上一集的 issuance snapshot（published-calls.json），不是本集可編輯的 HTML。
const callEp = pop.call_episode
if (callEp) {
  const snapPath = path.resolve(podcastDir, callEp.toLowerCase(), 'published-calls.json')
  if (!fs.existsSync(snapPath)) {
    errors.push(
      `找不到上集 issuance snapshot：${callEp.toLowerCase()}/published-calls.json — ` +
        `母體無法反向核對（跑 tools/freeze-published-calls.mjs ${callEp.toLowerCase()}）`
    )
  } else {
    const snap = JSON.parse(fs.readFileSync(snapPath, 'utf8'))
    const expected = new Map((snap.calls ?? []).filter((c) => c.scored !== false).map((c) => [c.code, c.name]))
    const actual = new Set([...seenCodes.keys()])
    const missing = [...expected.entries()].filter(([code]) => !actual.has(code))
    const extra = [...actual].filter((code) => !expected.has(code))
    for (const [code, name] of missing) {
      errors.push(
        `母體缺漏：${name} ${code} 在 ${callEp} 公開卡點名過，但本集 items[] 沒有 — ` +
          `已公開的 call 不得消失（漏輸家防線）`
      )
    }
    for (const code of extra) {
      errors.push(`母體灌水：代號 ${code} 不在 ${callEp} 公開卡的計分母體內`)
    }
    if (snap.forecast_role_policy && pop.forecast_role_policy && snap.forecast_role_policy !== pop.forecast_role_policy) {
      errors.push(
        `policy 不一致：snapshot=${snap.forecast_role_policy}、本集宣告=${pop.forecast_role_policy}`
      )
    }
  }
} else {
  errors.push('缺 call_episode — 無法定位上集 snapshot 做母體反向核對')
}


// ---- quadrants-v2 生效前提：卡③禁個股級前瞻語（Codex R14/R16 P1）------------
// v2 說「卡③是回顧不計分」，但如果卡③還在寫「下週看它／續抱／埋伏」，
// 就是一面前瞻一面宣告免責。policy 自稱 v2 不夠，要機械驗。
if (forecastRolePolicy === 'quadrants-v2') {
  const FORWARD_PATTERNS = [
    // 對未來的指示／建議＝前瞻語
    /下週看[^，。]/, /下週還/, /續買/, /續抱/, /偷偷埋伏/, /最值錢/,
    /誰在佈局/, /在佈局/, /先看戲/, /當戲看/, /別追/, /追高別上/, /要避/,
    /風向計/, /不記分/, /不當發動題/, /不是預測題/,
  ]
  const cardRel = (pop.items ?? []).find((i) => i.card_evidence)?.card_evidence
  if (cardRel) {
    const cf = resolveCardFile(cardRel)
    if (cf) {
      const h = fs.readFileSync(cf, 'utf8')
      const mi = h.indexOf('data-role="matrix"')
      if (mi !== -1) {
        const ms = h.lastIndexOf('<section', mi)
        const me = h.indexOf('</section>', mi)
        const mtxt = h.slice(ms === -1 ? mi : ms, me === -1 ? h.length : me).replace(/<[^>]+>/g, ' ')
        const hit = FORWARD_PATTERNS.filter((re) => re.test(mtxt)).map((re) => re.source)
        if (hit.length) {
          errors.push(
            `卡③出現前瞻／行動詞「${hit.join('、')}」— quadrants-v2 的前提是卡③純回顧；` +
              `要嘛清乾淨，要嘛該檔進卡④接受計分（不能一面前瞻一面宣告免責）`
          )
        }
      }
    }
  }
}

// ---- case_status 生命週期（Codex R16 Q1：未定不得無限延期）------------------
for (const item of pop.items ?? []) {
  const id = item.id ?? item.stock ?? '(no id)'
  if (item.verdict === '未定') {
    if (item.case_status !== 'open') {
      errors.push(`${id}: 未定必須標 case_status="open"（沒結案就要掛著，不能默默消失）`)
    }
    for (const f of ['pending_since', 'resolve_by', 'pending_reason']) {
      if (!item[f]) errors.push(`${id}: 未定缺 ${f} — 未定要有 deadline，否則會被拿來無限稀釋分母`)
    }
  } else if (item.case_status && item.case_status !== 'closed') {
    errors.push(`${id}: verdict=${item.verdict} 已判定，case_status 應為 "closed"`)
  }
}

for (const row of pop.broadcast_disclosure ?? []) {
  if (row.scored === true) {
    errors.push(`${row.stock ?? '(no stock)'}: broadcast_disclosure[] 內不得標 scored=true`)
  }
}

if (!pop.expected_strip) {
  errors.push('缺 expected_strip 加總宣告')
} else {
  for (const verdict of VERDICTS) {
    if (!(verdict in pop.expected_strip)) {
      errors.push(`expected_strip 缺 key「${verdict}」— 四詞須齊全（零也要寫 0）`)
    } else if (counts[verdict] !== pop.expected_strip[verdict]) {
      errors.push(`strip 不一致：${verdict} 宣告 ${pop.expected_strip[verdict]}、items 實際 ${counts[verdict]}`)
    }
  }
}

if (errors.length) {
  console.error(`BLOCK: ${errors.length} 項計分母體問題`)
  for (const e of errors) console.error(`  - ${e}`)
  process.exit(1)
}
console.log(
  `PASS: ${pop.items.length} items verified（${counts['大中']} 大中／${counts['中']} 中／${counts['失準']} 失準／${counts['未定']} 未定）`
)
