// lib/errata-corpus.mjs — 錄音待更正清單的 ⚠ 條目解析與裁處對帳（純函式，無 side effect）
//
// 爆炸鏈（Brief 3A）：EP42 上架 17 天、更正清單建立 16 天，一條更正都沒出去；
// EP42-45 累積的 ⚠ 條目零處置、零對外更正，而且**沒有任何 gate 會叫**——
// check-ep-deliverables 只驗結構（它自己註明「不涵蓋語意與數據口徑」），
// review-error-ledger 只管開獎判定錯誤且明文「恆 exit 0、永不 BLOCK」。
//
// 這支 lib 只做三件事，全部語法型、不做語意判斷：
//   1. parseCorrectionsText — 從 recording-corrections.md 抓出含 ⚠ 的 table row
//   2. loadEpisode          — 讀一集的清單檔＋裁處 sidecar，逐條對帳
//   3. adjudicate           — 分兩層裁決：pre-gate 積欠（只報不擋）vs governed（擋下一集出貨）
//
// 裁處 sidecar 格式：`podcast/epNN/corrections-dispositions.json`
//   { "dispositions": [ { "key": "...", "type": "已對外更正", "anchor": "...", "reason": "..." } ] }
//   key = 目標 ⚠ row 的原文 substring（恰好命中一列）；每種 type 都要 anchor（receipt）。

export const SINCE_ERRATA_GATE = 47

export const DISPOSITION_TYPES = ['已對外更正', '已封鎖 Shorts', '判定不對外', '已重錄']

// 「判定不對外」是四種處置裡唯一零外部動作的出口——存在的那一刻就是最省事的逃生門。
// 所以它比其他三種多背兩道負擔：reason ≥ 20 字（強迫把理由寫成句子），
// 且 reason／anchor 不得與同集其他「判定不對外」重複（整批貼同一句理由 = sweep，直接擋）。
// 其他三種處置代表實際做過的事（發更正／封鎖短影音／重錄），receipt 可以合法共用
//（兩句口誤剪在同一支 Short 裡、同一則更正貼文蓋兩條），所以只驗 anchor 格式不驗唯一。
const NO_PUBLISH_TYPE = '判定不對外'
const MIN_REASON_CHARS = 20
const MIN_ANCHOR_CHARS = 8

export const CORRECTIONS_FILE = 'recording-corrections.md'
export const DISPOSITIONS_FILE = 'corrections-dispositions.json'

const WARN_CHAR = '\u26A0' // ⚠（容忍 ⚠️ = U+26A0 U+FE0F，比對前 strip FE0F）
const stripVariants = (s) => s.replace(/\uFE0F/g, '')

const isSeparatorRow = (t) => /^\|(?:\s*:?-{2,}:?\s*\|)+$/.test(t)

// 從 recording-corrections.md 全文抓 ⚠ 條目。
// 口径：**table row 內出現 ⚠ 即列管**——純語法、不看欄位位置，所以四集互不一致的
// 現有格式（EP42「待更正」⚠ 在首欄、EP43/45「待確認」⚠ 在說明／錄音原話欄）全都能吃，
// 未來換格式也不用先改 parser。非 table row 的 ⚠（blockquote 註記、散文提及）不算條目。
export function parseCorrectionsText(text) {
  const lines = stripVariants(text).split('\n')
  const headerIdx = new Set()
  lines.forEach((ln, i) => {
    if (isSeparatorRow(ln.trim())) headerIdx.add(i - 1) // 分隔列上一列是表頭
  })
  const items = []
  lines.forEach((ln, i) => {
    const t = ln.trim()
    if (!t.startsWith('|') || isSeparatorRow(t)) return
    if (headerIdx.has(i)) return
    if (!ln.includes(WARN_CHAR)) return
    const cells = t.replace(/^\|/, '').split('|').map((c) => c.trim()).filter(Boolean)
    const warnCell = cells.find((c) => c.includes(WARN_CHAR)) ?? cells[0] ?? t
    const excerpt = warnCell.replace(new RegExp(WARN_CHAR, 'g'), '').replace(/\s+/g, ' ').trim().slice(0, 60)
    items.push({ line: i + 1, row: ln, excerpt: excerpt || `（第 ${i + 1} 行）` })
  })
  return items
}

// 用 sidecar 對一集的 ⚠ 條目做裁處對帳。回傳：
//   disposed   — [{ item, entry }] 已裁處
//   undisposed — [item] 未裁處（沒被任何合格 entry 命中）
//   errors     — [string] sidecar 本身不合格（格式錯／孤兒 key／key 太寬／重複／理由偷工）
// errors 非空時，該集所有條目視同未裁處——receipt 不可驗就等於沒有 receipt。
export function evaluateEpisode(items, sidecar) {
  const disposed = []
  const errors = []
  if (sidecar === null) return { disposed, undisposed: [...items], errors }

  const entries = Array.isArray(sidecar?.dispositions)
    ? sidecar.dispositions
    : (errors.push('corrections-dispositions.json 缺 dispositions 陣列（或不是陣列）'), [])
  const claimed = new Map() // item.line → entry
  const seenReasons = new Map() // reason → 第一次出現的 key（sweep 偵測）
  const seenAnchors = new Map() // anchor → 第一次出現的 key（限「判定不對外」）

  entries.forEach((entry, idx) => {
    const where = `dispositions[${idx}]`
    if (entry === null || typeof entry !== 'object') { errors.push(`${where} 不是物件`); return }
    const key = typeof entry.key === 'string' ? entry.key.trim() : ''
    const type = typeof entry.type === 'string' ? entry.type.trim() : ''
    const anchor = typeof entry.anchor === 'string' ? entry.anchor.trim() : ''
    const reason = typeof entry.reason === 'string' ? entry.reason.trim() : ''
    if (!key) { errors.push(`${where} 缺 key（⚠ row 原文 substring）`); return }
    if (!DISPOSITION_TYPES.includes(type)) {
      errors.push(`${where} type「${type}」不在處置 enum：${DISPOSITION_TYPES.join('／')}`)
      return
    }
    if (anchor.length < MIN_ANCHOR_CHARS) {
      errors.push(`${where}（key「${key}」）anchor 空或少於 ${MIN_ANCHOR_CHARS} 字——每種處置都要可查證的 receipt，不能只勾 enum`)
      return
    }
    if (type === NO_PUBLISH_TYPE) {
      if (reason.length < MIN_REASON_CHARS) {
        errors.push(`${where}（key「${key}」）選「${NO_PUBLISH_TYPE}」但 reason 空或少於 ${MIN_REASON_CHARS} 字——這是零外部動作的出口，理由必須寫成可反駁的句子`)
        return
      }
      if (seenReasons.has(reason)) {
        errors.push(`${where}（key「${key}」）的 reason 與「${seenReasons.get(reason)}」的處置重複——整批貼同一句理由＝sweep，逐條寫`)
        return
      }
      if (seenAnchors.has(anchor)) {
        errors.push(`${where}（key「${key}」）的 anchor 與「${seenAnchors.get(anchor)}」的處置重複——整批貼同一個 receipt＝sweep，逐條寫`)
        return
      }
      seenReasons.set(reason, key)
      seenAnchors.set(anchor, key)
    }
    const hits = items.filter((it) => it.row.includes(key))
    if (hits.length === 0) {
      errors.push(`${where} key「${key}」沒命中任何 ⚠ row（錯字？row 已被改寫？）——孤兒處置不生效`)
      return
    }
    if (hits.length > 1) {
      errors.push(`${where} key「${key}」命中 ${hits.length} 條 ⚠（第 ${hits.map((h) => h.line).join('、')} 行）——一 key 一標的，逐條裁處，不准一把掃`)
      return
    }
    const item = hits[0]
    if (claimed.has(item.line)) {
      errors.push(`${where} 與前一筆處置重複裁處同一條 ⚠（第 ${item.line} 行）`)
      return
    }
    claimed.set(item.line, entry)
    disposed.push({ item, entry })
  })

  const undisposed = items.filter((it) => !claimed.has(it.line))
  return { disposed, undisposed, errors }
}

// 兩層裁決。episodes: [{ ep, items, sidecar }]（sidecar 可為 null 或 { __error }）。
// shipEp：正在出貨的集數（backlog 模式傳 null）。
// 回傳 { blockers, debt, sweepTally }：
//   blockers — governed 層（ep ≥ sinceEp）未裁處條目＋sidecar 錯誤；shipEp ≥ sinceEp 時擋出貨
//   debt     — pre-gate 層（ep < sinceEp）未裁處條目；只報不擋，逐條裁處才會消失
export function adjudicate({ episodes, shipEp, sinceEp = SINCE_ERRATA_GATE }) {
  const blockers = []
  const debt = []
  const sweepTally = {}
  for (const { ep, items, sidecar } of episodes) {
    // brief 口径：出貨 ep<N> 只查 ep<N-1> 與更早。正在出的這集（與更晚的）不本次受檢。
    if (shipEp !== null && ep >= shipEp) continue
    const layer = ep < sinceEp ? 'debt' : 'governed'
    if (sidecar?.__error) {
      const msg = `EP${ep} corrections-dispositions.json 讀不了：${sidecar.__error}`
      if (layer === 'governed') blockers.push({ ep, kind: 'sidecar-error', message: msg })
      else debt.push({ ep, kind: 'sidecar-error', message: msg })
      continue
    }
    const { disposed, undisposed, errors } = evaluateEpisode(items, sidecar)
    for (const { entry } of disposed) {
      sweepTally[entry.type.trim()] = (sweepTally[entry.type.trim()] ?? 0) + 1
    }
    const sink = layer === 'governed' ? blockers : debt
    // sidecar 格式錯（整支讀不了）＝全部裁處不可驗；單筆 entry 不合格只影響它自己，
    // 合格的 entry 照常生效——未裁處 = 沒被任何合格 entry 命中的條目。
    for (const e of errors) sink.push({ ep, kind: 'receipt-error', message: e })
    for (const it of undisposed) sink.push({ ep, kind: 'undisposed', item: it })
  }
  const governs = shipEp !== null && shipEp >= sinceEp
  return { blockers, debt, sweepTally, blocks: governs && blockers.length > 0, governs }
}
