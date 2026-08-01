// ordinary-share.mjs — 普通股判定的 JS 實作（R32 三方定案：規則檔＋parity gate＋canary）
//
// **不 subprocess 呼叫 Python、也不手刻規則。** 兩邊各自實作但同讀
// `data/ordinary-share-rule.json`，等價性由 `check-predicate-parity.mjs` 對當日完整母體機械證明。
//
// 三層的失效模式不重疊：
//   規則檔    → 讓兩邊有同一份宣告；抓不到「兩邊各自實作漂了」
//   parity   → 抓單邊漂移；抓不到「兩邊同等地錯」
//   canary   → 抓規則本身過期（官方改代碼）；抓不到 canary 沒涵蓋的新型證券
import fs from 'node:fs'
import path from 'node:path'

const HERE = path.dirname(new URL(import.meta.url).pathname)
const RULE_PATH = path.resolve(HERE, '../../data/ordinary-share-rule.json')

export const rule = JSON.parse(fs.readFileSync(RULE_PATH, 'utf8'))
const CODE_RE = new RegExp(rule.conditions.code_pattern)
const EXCLUDED = new Set(rule.conditions.excluded_industry_codes)

/**
 * @param {string} stockId
 * @param {{industry_code?: string}|null|undefined} company 官方公司基本資料那筆
 * @returns {{ok: boolean, reason: string}}
 */
export function isOrdinaryShare(stockId, company) {
  const code = String(stockId ?? '').trim()
  if (!CODE_RE.test(code)) return { ok: false, reason: 'code_pattern' }
  if (rule.conditions.must_exist_in_official_master && !company) {
    return { ok: false, reason: 'not_in_master' }
  }
  const ind = String(company?.industry_code ?? '').trim()
  if (EXCLUDED.has(ind)) return { ok: false, reason: `excluded_industry:${ind}` }
  return { ok: true, reason: 'ordinary' }
}

/** canary：錨在已知證券身分，抓「規則本身過期」 */
export function runCanary(masterByCode) {
  const fails = []
  for (const c of rule.canary_set.must_exclude) {
    const v = isOrdinaryShare(c.code, masterByCode.get(c.code))
    if (v.ok) fails.push(`${c.code} ${c.name}（${c.why}）應被排除卻被判為普通股 — 規則可能過期`)
  }
  for (const c of rule.canary_set.must_include) {
    const v = isOrdinaryShare(c.code, masterByCode.get(c.code))
    if (!v.ok) fails.push(`${c.code} ${c.name}（${c.why}）應被納入卻被排除（${v.reason}）`)
  }
  return fails
}
