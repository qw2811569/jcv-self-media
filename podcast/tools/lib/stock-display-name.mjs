// stock-display-name.mjs — 官方簡稱結尾的「*」是面額標記，不是名字的一部分。
//
// 為什麼要有這支：TWSE／TPEx 官方簡稱在「每股面額非新台幣十元」的公司後面加一個 `*`
// （查證源 https://openapi.twse.com.tw/v1/opendata/t187ap03_L 的 `普通股每股面額`：
//  8422 可寧衛* = 1.0000 元、2327 國巨* = 2.5000 元、9910 豐泰（無星）= 10.0000 元）。
// 2026-08-21 那週的掃描 universe 有 24 檔帶星。
//
// 它對聽眾沒有任何投資意義，直接印在對外卡面上會被當成錯字或沒交代的註腳，
// 正是 `audience-and-tone.md` §9「整組自足；第一次內梗前補背景」要擋的東西。
//
// 但也**不能靜默 strip**——星號正好標出 `scan_biaotai.py:347` 說的
// 「不得以實收資本額÷面額或 0 代替」那批地雷股（memory project_biaotai_v2_signal_purity
// 記的「實收÷面額錯 38 檔」）。靜默拿掉會讓下次有人以為掃描器壞了。
//
// 所以規則是：卡面顯示名去星，同一張卡只要有任何一檔帶星，就補一行固定註腳。

/** 官方簡稱是否帶面額標記。KY／創 等後綴在星號之後，故不能只看結尾字元。 */
export function hasParValueMarker(name) {
  return typeof name === 'string' && name.includes('*')
}

/** 卡面顯示用名稱：拿掉面額標記，其餘（-KY／-創…）原樣保留。 */
export function displayStockName(name) {
  if (typeof name !== 'string') return name
  return name.replace(/\*/g, '')
}

/** 這張卡的固定註腳；沒有任何一檔帶星就回 null（不要印空註腳）。 */
export function parValueFootnote(names) {
  const marked = (names ?? []).filter((name) => hasParValueMarker(name))
  if (!marked.length) return null
  const shown = marked.map((name) => displayStockName(name)).join('、')
  return `${shown}的官方簡稱帶「*」，代表每股面額不是 10 元，跟這次的訊號無關。`
}
