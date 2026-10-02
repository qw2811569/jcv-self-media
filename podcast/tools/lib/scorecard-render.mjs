// 對帳單卡面的標籤與字串映射（純函式，不碰 DOM、不碰檔案）
//
// 為什麼獨立：這些映射原本內嵌在 gen-weekly-scorecard.mjs 的樣板字串裡，只能靠
// 改 production 檔做 mutation 才驗得到。內嵌 = 每次驗都要動 production，沒人會常做。

// tracking-universe 的 status 是內部研究欄位。公開對帳單只呈現來源分組、報酬與
// 持倉／已下車揭露；三種 status 都必須驗為已知值後省略，不能把 Watch／Radar
// 翻成另一套公開分級。
const STATUS_LABELS = { 主攻: '', Watch: '', Radar: '' }

const INTERNAL_TRACKING_STATUS_TERMS = [
  '主攻',
  'Watch',
  'Radar',
  '觀察中',
  '候補區',
  '主力追蹤中',
  '分級直讀權威池',
  '等訊號',
  '還沒到進場條件',
]

export function statusLabel(statusLabelKey) {
  const label = STATUS_LABELS[statusLabelKey]
  if (label === undefined) throw new Error(`未知 status_label：${statusLabelKey}`)
  return label
}

export function assertNoInternalTrackingStatusCopy(html) {
  const leaked = INTERNAL_TRACKING_STATUS_TERMS.filter((term) => String(html).includes(term))
  if (leaked.length) {
    throw new Error(`公開對帳單洩漏內部追蹤分類：${leaked.join('、')}`)
  }
  return true
}

export function assertWeeklyEventPublicDisplay({ html, hasWeeklyCapitalAction }) {
  const text = String(html)
  if (hasWeeklyCapitalAction && !text.includes('除權息還原')) {
    throw new Error('本週有公司行動，但 HTML 抬頭缺「除權息還原」口徑')
  }
  if (/<div class="event">/.test(text) || text.includes('本週報酬已含息') || text.includes('單次殖利率')) {
    throw new Error('公開卡不得在個股列重複顯示公司行動小字；口徑統一放抬頭')
  }
  return true
}

// 抬頭是 white-space:nowrap，卡片 overflow:hidden——超寬不會換行，會被靜默裁掉。
// 只在「已經被裁」才擋等於永遠慢一步，所以留一個字寬的緩衝先叫。
// 19px 的中文字約 19px 寬，抓 15px 當門檻＝剩不到一個字就要重新量。
export const HEADER_MIN_SLACK_PX = 15

// 量測提醒：textWidth 要用 Range 量文字實際寬度。不要用 scrollWidth——它永遠 >= clientWidth，
// 沒溢出時恆等於容器寬，餘裕會被算成 0，這個 gate 就永遠紅。

export function assertHeaderFits({ textWidth, availableWidth, text = '' }) {
  const slack = availableWidth - textWidth
  if (slack < 0) {
    throw new Error(`抬頭橫向溢出 ${-slack}px（會被裁掉）：${text}`)
  }
  if (slack < HEADER_MIN_SLACK_PX) {
    throw new Error(
      `抬頭餘裕只剩 ${slack}px（門檻 ${HEADER_MIN_SLACK_PX}px），再加字就會被裁：${text}`
    )
  }
  return slack
}

// 版面剩餘容量：legend 用 margin-top:auto 貼底，它的 computed margin 就是還沒被吃掉的垂直餘裕。
// 追蹤池加一檔就多一列，餘裕不夠就把 legend 推出卡外，gen 會 throw ——
// 也就是換股當天才會發現卡產不出來。把「還吃得下幾檔」算出來印在 QA 輸出，
// 換股前就看得到，不用等它爆。
export function layoutHeadroom({ slackPx, rowHeightPx }) {
  if (!Number.isFinite(slackPx) || !Number.isFinite(rowHeightPx) || rowHeightPx <= 0) {
    throw new Error(`layoutHeadroom 參數不合法：${JSON.stringify({ slackPx, rowHeightPx })}`)
  }
  return Math.max(0, Math.floor(slackPx / rowHeightPx))
}

export function weekWindowLabel(window) {
  const monthDay = (iso) => `${iso.slice(5, 7)}/${iso.slice(8, 10)}`
  return `${monthDay(window.week_start)}–${monthDay(window.end)}`
}
