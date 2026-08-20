// 金融數值的嚴格解析：**先驗型別，再談有限性**。
//
// 為什麼要一支共用的：`Number(null) === 0`、`Number('') === 0`、`Number(true) === 1`、
// `Number(' 3 ') === 3`——全部是有限數，於是 `Number.isFinite(Number(v))` 對
// null／空字串／布林一律回 true。缺值就這樣偽裝成一個合法的 0。
//
// 2026-08-21 這個 repo 一天之內被同一個形狀打穿三次：
//   1. check-ep-return-basis 的 `Number(cash) || 0` 讓「配息卻沒還原」與公式抽驗兩道同時失效
//   2. 我修 (1) 時寫的 benchmark 檢查用 `Number.isFinite(Number(b[k]))`，
//      `start_value: null` 照樣過，然後 `s0 > 0` 不成立 → benchmarkReturnPct 留 null
//      → **每一列的 excess 重算整段被跳過**，checker EXIT 0 PASS（Codex R3 C-R3-P0-1）
//   3. 同一天寫的 atomProblems 用 `Number(atom.value)`，`value: null` 被當成有限的 0
//      → 缺門檻的 kill-switch 在發卡 gate 假綠（C-R3-P1-1）
//
// 也就是：**修這個 bug 的人自己又寫了兩次**。所以它必須是一支共用函式，不是每處各寫一遍。

/** 只接受真正的 number 型別且有限；null／''／boolean／numeric string 一律回 null。 */
export const strictFinite = (value) =>
  (typeof value === 'number' && Number.isFinite(value) ? value : null)

/** strictFinite 再加正數限制（價格、指數點位這種不可能 <= 0 的欄位）。 */
export const strictPositive = (value) => {
  const n = strictFinite(value)
  return n !== null && n > 0 ? n : null
}

/** 正整數（交易日數、min_days 這種計數欄位）。 */
export const strictPositiveInt = (value) =>
  (typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : null)

/** 給錯誤訊息用：把值印成看得出型別的樣子（`null` 與 `"null"` 要分得出來）。 */
export const describeValue = (value) =>
  `${JSON.stringify(value) ?? String(value)}（${value === null ? 'null' : typeof value}）`
