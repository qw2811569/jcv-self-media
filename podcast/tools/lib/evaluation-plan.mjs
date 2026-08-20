// 判定計畫（evaluation_order）的**唯一定義**：runner 實際執行哪幾步、順序如何。
//
// 為什麼要抽出來：2026-08-21 第一版把 exact-equality 檢查只寫在開獎 runner 裡，
// 發卡端 `check-forecast-contracts` 仍只驗 `evaluation_order` truthy。
// Qwen Round 3 §2.1 V5 實跑：把 target 的 order 換序，發卡端 EXIT 0 PASS——
// 「宣告與執行兩套」這個 class 在 issuer 側還活著，只是被 runner 在開獎時接住。
// 回饋環又落回下一集，而那正是本輪要修的東西本身。

/** runner 實際會跑的步驟與順序。改這裡＝改判定計畫，兩端一起動。 */
export const IMPLEMENTED_STEPS = Object.freeze([
  'data_pending',
  'invalidation',
  'threshold',
  'large_hit_upgrade',
])

/**
 * 回傳問題字串陣列（空＝合格）。
 * **exact equality，不是子集也不是超集**：少一步、多一步、換順序、重複，全部算錯。
 * runner 只有一套可執行計畫，所以契約宣告的必須一字不差等於它；
 * 哪天真要支援多套，換成 step dispatcher，而不是放寬這條。
 */
export const evaluationOrderProblems = (order) => {
  if (!Array.isArray(order) || order.length === 0) {
    return ['缺 evaluation_order——判定計畫沒宣告，runner 不得自己假設一套']
  }
  const problems = []
  const dup = order.filter((step, i) => order.indexOf(step) !== i)
  if (dup.length) problems.push(`有重複步驟：${[...new Set(dup)].join('、')}`)
  if (order.join('>') !== IMPLEMENTED_STEPS.join('>')) {
    const missing = IMPLEMENTED_STEPS.filter((step) => !order.includes(step))
    const extra = order.filter((step) => !IMPLEMENTED_STEPS.includes(step))
    problems.push(
      `與 runner 實際執行的計畫不一致；契約宣告 ${order.join(' > ')}、runner 實跑 ${IMPLEMENTED_STEPS.join(' > ')}` +
      (missing.length ? `；契約少了 ${missing.join('、')}（runner 還是會跑，等於契約在說謊）` : '') +
      (extra.length ? `；契約多了 ${extra.join('、')}（runner 不會跑，等於少做一步沒人知道）` : '')
    )
  }
  return problems
}
