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
import { strictFinite, describeValue } from './lib/strict-number.mjs'

const target = process.argv[2]
if (!target) {
  console.error('用法：node tools/check-scoring-population.mjs <ep>/scoring-population.json')
  process.exit(2)
}
const baseDir = path.dirname(path.resolve(target))
const podcastDir = path.resolve(baseDir, '..')
const pop = JSON.parse(fs.readFileSync(target, 'utf8'))
// 2026-07-31 起第四詞由「未定」改「平手」；歷史卡已公開不追改，兩詞都收（見 card-format-system §4.1）
const normVerdict = (v) => (v === '未定' ? '平手' : v)
const VERDICTS = ['大中', '中', '失準', '平手', '未定']
const errors = []
// warnings 不擋 exit code：真的發過但沒留網址是常見情況，擋掉會讓開獎做不下去；
// 但月底報績效時這批不能算進「公開承諾命中率」。分開記，不要用 error 假裝嚴重度。
const warnings = []
const counts = { 大中: 0, 中: 0, 失準: 0, 平手: 0 }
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
    counts[normVerdict(item.verdict)] += 1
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
    // 發布證明等級（R26 D-2 · R27 三方簽字）：開獎只認 proof.type != local_seal 的版本。
    // local_seal 只證明「我們有一份完整的卡」，不證明「這張卡公開過」。
    // 這是 WARNING 不是 ERROR——真的發過但沒留網址是常見情況，擋掉會讓開獎做不下去；
    // 但月底報績效時這批不能算進「公開承諾命中率」（monthly-performance 的①區）。
    const RANK = { local_seal: 0, url_claimed: 1, url_verified: 2 }
    const proofLevel = (snap.published_versions ?? []).reduce((best, v) => {
      const t = v.proof?.type ?? (v.url ? 'url_claimed' : 'local_seal')
      return RANK[t] > RANK[best] ? t : best
    }, 'local_seal')
    if (!snap.published_versions?.length) {
      warnings.push(`${callEp} 還沒蓋章（published_versions 空）— 開獎母體無發布紀錄`)
    } else if (proofLevel === 'local_seal') {
      warnings.push(
        `${callEp} 發布證明只有 local_seal（無公開網址）— 母體完整性可驗、公開狀態不可驗。` +
          `月底不得列入「公開承諾命中率」；補法：mark-published --url <網址> 後跑 verify-publication.mjs`
      )
    } else if (proofLevel === 'url_claimed') {
      warnings.push(`${callEp} 發布證明是 url_claimed（有網址未 readback）— 跑 verify-publication.mjs 升級`)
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
  if (normVerdict(item.verdict) === '平手') {
    // 2026-07-31 用戶裁定：判平手就是終局，不掛續案。
    // 舊制允許 case_status=open ＋ resolve_by 掛著等下集，那讓同一筆 call 跨兩個窗被算兩次。
    if (item.case_status && item.case_status !== 'closed') {
      errors.push(`${id}: 平手是終局判決，case_status 必須是 "closed"（不得掛續案 — 2026-07-31 裁定）`)
    }
    for (const f of ['pending_since', 'resolve_by', 'pending_reason', 'resolved_in', 'resolved_verdict']) {
      if (item[f]) errors.push(`${id}: 平手不得帶 ${f} — 續案機制已廢除`)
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

// 歷史檔的 expected_strip 用「未定」當 key，新檔用「平手」。讀取時正規化，
// 否則改詞會讓所有既有集的 gate 一起變紅（新增鍵不該讓既有檔失效）。
const declaredStrip = {}
for (const [k, v] of Object.entries(pop.expected_strip ?? {})) {
  const key = normVerdict(k)
  declaredStrip[key] = (declaredStrip[key] ?? 0) + v
}
if (!pop.expected_strip) {
  errors.push('缺 expected_strip 加總宣告')
} else {
  for (const verdict of ['大中', '中', '失準', '平手']) {
    if (!(verdict in declaredStrip)) {
      errors.push(`expected_strip 缺 key「${verdict}」— 四詞須齊全（零也要寫 0）`)
    } else if (counts[verdict] !== declaredStrip[verdict]) {
      errors.push(`strip 不一致：${verdict} 宣告 ${declaredStrip[verdict]}、items 實際 ${counts[verdict]}`)
    }
  }
}

// hit_rate_pct 是**真正印給聽眾看的那個數字**，而在 2026-08-21 之前全 repo 沒有任何 gate 讀它：
// 實測把它從 60 改成 99.9，這支與 compute-verdicts --verify 都照樣 PASS、EXIT=0。
// 這裡由 items 自行重算再比對；口徑與 compute-verdicts 一致（平手不進分母），
// 且只要有 data_pending 就不接受任何數字（缺料縮分母算出來的百分比不誠實）。
{
  const pendingItems = (pop.items ?? []).filter((item) => !VERDICTS.includes(normVerdict(item.verdict)))
  const decided = counts['大中'] + counts['中'] + counts['失準']
  const recomputed = pendingItems.length > 0 || decided === 0
    ? null
    : Number((((counts['大中'] + counts['中']) / decided) * 100).toFixed(1))
  const BASIS = '（口徑：（大中＋中）÷（大中＋中＋失準）；平手不進分母）'
  if (!('hit_rate_pct' in pop)) {
    // 第一版把「缺欄」只當 warning，最後仍印 PASS、EXIT 0，理由是「牙齒長在 --verify」。
    // Qwen Round 1 對 #14 的判語正好打中它：「FAIL 旗標實質裝飾品」——
    // 公開命中率**根本不存在**時母 gate 還宣告成功，那是另一個假誠實訊號。
    // 現在：缺欄一律 ERROR；真的是舊格式就必須明文宣告 legacy_as_published 並指到播出證據，
    // 讓「這集的對外數字只有 as-published 記錄、不可由 runner 重現」變成寫下來的事實。
    // legacy escape hatch 自己也要有牙：第一版只驗兩欄 truthy，
    // `{hit_rate_pct:"garbage", evidence:"does-not-exist.md"}` 照樣 PASS（Codex R3 C-R3-P1-2）。
    // 而且 truthy 檢查會把**合法的 0%** 判成缺欄。
    const legacy = pop.legacy_as_published
    const legacyRate = legacy ? strictFinite(legacy.hit_rate_pct) : null
    const legacyEvidence = legacy && typeof legacy.evidence === 'string' ? legacy.evidence.trim() : ''
    if (legacy) {
      if (legacyRate === null || legacyRate < 0 || legacyRate > 100) {
        errors.push(`legacy_as_published.hit_rate_pct=${describeValue(legacy.hit_rate_pct)} 必須是 0–100 的數字`)
      }
      if (!legacyEvidence) {
        errors.push('legacy_as_published.evidence 缺——必須指向當集播出成品（逐字稿／SRT／公開卡）')
      } else {
        const evidencePath = path.resolve(baseDir, legacyEvidence)
        if (!evidencePath.startsWith(`${path.resolve(baseDir)}${path.sep}`)) {
          errors.push(`legacy_as_published.evidence「${legacyEvidence}」必須在本集目錄內`)
        } else if (!fs.existsSync(evidencePath)) {
          errors.push(`legacy_as_published.evidence「${legacyEvidence}」檔案不存在——不得指向不存在的 witness`)
        }
      }
    }
    if (!legacy || legacyRate === null || !legacyEvidence) {
      errors.push(
        `缺 hit_rate_pct 欄。由 items 重算是 ${recomputed === null ? '無法計算' : recomputed}${BASIS}。` +
        '舊格式請補 legacy_as_published: { hit_rate_pct, evidence }（evidence 指向當集播出成品：' +
        '逐字稿／SRT／公開卡），並確認它與播出數字一致；不得只留空欄。'
      )
    } else if (recomputed !== null && legacyRate !== recomputed) {
      warnings.push(
        `legacy_as_published.hit_rate_pct=${legacy.hit_rate_pct} 與 items 重算 ${recomputed}${BASIS} 不同。` +
        `這是已知的 as-published vs 現存 items 落差，證據：${legacy.evidence}。不追改播出值。`
      )
    }
  } else if (pop.hit_rate_pct !== recomputed) {
    errors.push(
      `hit_rate_pct 宣告 ${pop.hit_rate_pct === null ? 'null' : pop.hit_rate_pct}，由 items 重算是 ` +
      `${recomputed === null ? '無法計算（有未判定列或分母為 0）' : recomputed}${BASIS}`
    )
  }
}

for (const w of warnings) console.warn(`  ⚠ ${w}`)
if (errors.length) {
  console.error(`BLOCK: ${errors.length} 項計分母體問題`)
  for (const e of errors) console.error(`  - ${e}`)
  process.exit(1)
}
console.log(
  `PASS: ${pop.items.length} items verified（${counts['大中']} 大中／${counts['中']} 中／${counts['失準']} 失準／${counts['平手']} 平手）`
)
