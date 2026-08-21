// 判定門檻與 invalidation 原子的**唯一文法來源**。
//
// 為什麼要抽出來：2026-08-21 之前，門檻文法只活在 compute-verdicts.mjs 的 regex 裡，
// 而發卡端的 check-forecast-contracts.mjs **完全不驗門檻字串長什麼樣**。
// 於是回饋環落在開獎時（下一集），不是發卡時（本集）——寫錯一個字元要等一週才會知道，
// 而且知道的方式是開獎跑不動。`tools/frozen-calls.template.json` 甚至還在教
// `-3..+3` 這種 runner 永遠拒收的方言（Qwen Round 2 §2 點名）。
//
// 兩個不可妥協的性質：
//   1. **整串消耗才算數**：舊版是無錨點 substring match，
//      `"excess > +2 且 法人 confirmation 成立"` 會被咬成 `excess > +2`，修飾語靜默消失。
//   2. **這裡是唯一定義**：發卡 gate 與開獎 runner 匯入同一支，兩邊不可能漂。

import { createHash } from 'node:crypto'
import { strictFinite, strictPositiveInt, describeValue } from './strict-number.mjs'

const NUM = String.raw`[+-]?\d+(?:\.\d+)?`
const BAND_RE = new RegExp(String.raw`^(${NUM})\s*(<=|<)\s*excess\s*(<=|<)\s*(${NUM})$`)
const SINGLE_RE = new RegExp(String.raw`^excess\s*(<=|>=|<|>)\s*(${NUM})$`)

// 全形符號與空白正規化：契約是人手寫的中文散文，"≤"、"＜"、全形空白都出現過。
export const normalizeCmp = (s) => String(s ?? '')
  .replace(/[＜]/g, '<').replace(/[＞]/g, '>').replace(/[＝]/g, '=')
  .replace(/≤/g, '<=').replace(/≥/g, '>=')
  .replace(/[＋]/g, '+').replace(/[－−]/g, '-')
  .replace(/[\s　]+/g, ' ')
  .trim()

/** 認得就回 typed 條件，認不得回 null（呼叫端必須 BLOCK，不准猜）。 */
export const parseCmp = (s) => {
  const t = normalizeCmp(s)
  if (!t) return null
  // band 先試：單邊 regex 若先跑，會在 "-2 <= excess <= +2" 裡咬到後半段的 "excess <= +2"，
  // band 分支永遠不可達、partial 被靜默放寬，q1 的 miss 變成不可能命中（EP44 富邦金那次事故）。
  const band = t.match(BAND_RE)
  if (band) return { op: 'band', lo: Number(band[1]), loOp: band[2], hi: Number(band[4]), hiOp: band[3] }
  const one = t.match(SINGLE_RE)
  if (one) return { op: one[1], value: Number(one[2]) }
  return null
}

export const cmpHolds = (c, x) => {
  if (!c) return false
  // band 的兩端各自可能是開區間或閉區間，契約寫哪個就是哪個（不再一律當閉區間）
  if (c.op === 'band') {
    const loOk = c.loOp === '<' ? x > c.lo : x >= c.lo
    const hiOk = c.hiOp === '<' ? x < c.hi : x <= c.hi
    return loOk && hiOk
  }
  if (c.op === '<') return x < c.value
  if (c.op === '<=') return x <= c.value
  if (c.op === '>') return x > c.value
  if (c.op === '>=') return x >= c.value
  return false
}

export const VERDICT_WORDS = Object.freeze(['大中', '中', '失準', '平手'])
export const ATOM_REDUCERS = Object.freeze(['any_window', 'sustained_n_of_window', 'evaluation_end'])
export const ATOM_DIRECTIONS = Object.freeze(['breakdown', 'breakout', 'recover'])

/**
 * 價格型 invalidation 原子的 closed schema 檢查。
 * 回傳問題字串陣列（空陣列＝合格）。
 * 缺 value／缺 min_days 這種漏設定，在開獎端會讓 kill-switch 靜默失效或整檔 data_pending，
 * 兩種都應該在**發卡當下**就被擋住。
 */
export const atomProblems = (atom) => {
  if (typeof atom === 'string') return [`原子是自然語言字串「${atom}」，沒有 typed 欄位可判定`]
  if (!atom || typeof atom !== 'object') return ['原子不是物件']
  const problems = []
  if (!atom.metric) problems.push('缺 metric')
  if (atom.metric !== 'close') {
    // 非價格型目前沒有資料源（reveal-scan 不含法人欄），開獎端只能回 unknown → data_pending。
    problems.push(`metric=${atom.metric} 在開獎產物裡沒有資料源（reveal-scan 只有價格與報酬欄）`)
    return problems
  }
  if (!['<', '<=', '>', '>='].includes(atom.op)) problems.push(`op=${JSON.stringify(atom.op)} 不是 < <= > >= 之一`)
  // 先驗型別再談有限性：`Number(null) === 0` 會讓缺門檻的 kill-switch 在發卡 gate 假綠
  // （Codex R3 C-R3-P1-1 實跑：把 value 改 null，check-forecast-contracts EXIT 0 PASS）。
  if (strictFinite(atom.value) === null) problems.push(`value=${describeValue(atom.value)} 不是有限數`)
  if (!ATOM_REDUCERS.includes(atom.reducer)) problems.push(`reducer=${JSON.stringify(atom.reducer)} 不是 ${ATOM_REDUCERS.join('／')}`)
  if (atom.reducer === 'sustained_n_of_window' && strictPositiveInt(atom.min_days) === null) {
    problems.push(`sustained_n_of_window 缺 min_days（禁留自然語言讓開獎者猜）`)
  }
  if (!ATOM_DIRECTIONS.includes(atom.direction)) problems.push(`direction=${JSON.stringify(atom.direction)} 不是 ${ATOM_DIRECTIONS.join('／')}`)
  return problems
}

/**
 * invalidation 區塊的授權檢查（不是 atom 層，是整個區塊）。
 * 回傳問題字串陣列（空＝合格）。
 *
 * 為什麼要這個：`EPISODE-PLAYBOOK.md:442` 明寫 invalidation 的
 * 「**誰產：Claude**（register 是承諾層，**裁決權在主持人側**）」——
 * 也就是 agent 起草、主持人裁決。但契約 schema 裡**沒有任何一格記誰定的、誰簽的**，
 * 也沒有任何 gate 在驗主持人那一側有沒有真的簽過。
 * 於是 2026-08-21 出現：EP46 八條失效線全是 agent 寫的措辭，
 * 而主持人本人說「我每檔沒有寫一條線」——一批他沒寫過的東西正在被當成他的公開承諾計分。
 *
 * 這跟本輪其餘缺陷同一族：宣告了誰有裁決權，但沒有人接電。
 */
export const invalidationAuthorityProblems = (inv) => {
  if (!inv) return []
  const problems = []
  const AUTHORS = ['owner', 'agent_draft']
  if (!AUTHORS.includes(inv.authored_by)) {
    problems.push(`缺 authored_by（必須是 ${AUTHORS.join('／')}）— 契約要記得住這條線是誰定的`)
  }
  if (inv.authored_by === 'agent_draft') {
    const sig = inv.owner_signoff
    if (!sig || typeof sig !== 'object') {
      problems.push('authored_by=agent_draft 但缺 owner_signoff — agent 起草的失效線未經主持人簽核，不得當成公開承諾計分')
      return problems
    }
    if (typeof sig.by !== 'string' || !sig.by.trim()) problems.push('owner_signoff.by 缺（誰簽的）')
    problems.push(...isoDateProblems(sig.at, 'owner_signoff.at'))
    if (typeof sig.reviewed_text !== 'string' || !sig.reviewed_text.trim()) {
      problems.push('owner_signoff.reviewed_text 缺 — 要記下主持人簽的當下看到的是哪一句，否則措辭改了沒人發現')
    }
    // 簽核必須綁住**當下的內容**，不然先簽一段舊文、再把 atom 的 value 或 verdict_if_fired 改掉，
    // 檢查照樣過（Codex R4 §4.3 實測、Qwen R4 代碼層複核成立）。
    const expected = invalidationPayloadSha256(inv)
    if (typeof sig.signed_payload_sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(sig.signed_payload_sha256)) {
      problems.push(`owner_signoff.signed_payload_sha256 缺或格式錯 — 應為 ${expected}（connector＋atoms＋verdict_if_fired 的 canonical SHA-256）`)
    } else if (sig.signed_payload_sha256 !== expected) {
      problems.push(`owner_signoff.signed_payload_sha256 與現況內容不符：簽的是 ${sig.signed_payload_sha256}、現在是 ${expected} — 簽核之後有人改過 atom／verdict_if_fired`)
    }
  }
  return problems
}

/** 嚴格 ISO 日期：`'not-a-date'`、`'2026-99-99garbage'`、未來日一律不接受。 */
export const isoDateProblems = (value, label, { allowFuture = false, today = null } = {}) => {
  const raw = String(value ?? '')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return [`${label}=${JSON.stringify(value)} 必須是 YYYY-MM-DD`]
  const parsed = new Date(`${raw}T00:00:00Z`)
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== raw) {
    return [`${label}=${raw} 不是有效日期（例如 2026-99-99）`]
  }
  if (!allowFuture) {
    const ref = today ?? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(new Date())
    if (raw > ref) return [`${label}=${raw} 是未來日期（今天 ${ref}）——裁決不能標在還沒到的日子`]
  }
  return []
}

/** invalidation 的 canonical payload SHA-256：只含會影響判定的三件事。 */
export const invalidationPayloadSha256 = (inv) => {
  const canonical = JSON.stringify({
    connector: inv.connector ?? null,
    verdict_if_fired: inv.verdict_if_fired ?? null,
    atoms: (inv.atoms ?? []).map((a) => (typeof a === 'string' ? a : {
      metric: a.metric ?? null, reducer: a.reducer ?? null, op: a.op ?? null,
      value: a.value ?? null, min_days: a.min_days ?? null, direction: a.direction ?? null,
    })),
  })
  return createHash('sha256').update(canonical).digest('hex')
}
