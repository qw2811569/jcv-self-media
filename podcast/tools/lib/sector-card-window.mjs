const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

export function tradingSessionDates(window) {
  if (!window || !ISO_DATE.test(String(window.baseline_date ?? ''))) {
    throw new Error('sector-board.window 缺合法 baseline_date')
  }
  if (!ISO_DATE.test(String(window.as_of ?? ''))) {
    throw new Error('sector-board.window 缺合法 as_of')
  }
  if (!Array.isArray(window.session_dates) || window.session_dates.length === 0) {
    throw new Error('sector-board.window.session_dates 必須是非空陣列')
  }

  const dates = window.session_dates.map(String)
  if (dates.some((date) => !ISO_DATE.test(date))) {
    throw new Error('sector-board.window.session_dates 含非法日期')
  }
  if (new Set(dates).size !== dates.length) {
    throw new Error('sector-board.window.session_dates 不得重複')
  }
  if (dates.some((date) => date <= window.baseline_date || date > window.as_of)) {
    throw new Error('sector-board.window.session_dates 必須落在 baseline_date（不含）到 as_of（含）之間')
  }
  const sorted = [...dates].sort()
  if (dates.some((date, index) => date !== sorted[index])) {
    throw new Error('sector-board.window.session_dates 必須依日期遞增')
  }
  if (dates.at(-1) !== window.as_of) {
    throw new Error('sector-board.window.session_dates 最後一日必須等於 as_of')
  }
  return dates
}

export function chineseDayCount(count) {
  if (!Number.isInteger(count) || count < 1 || count > 99) {
    throw new Error(`交易日數只支援 1–99，收到 ${count}`)
  }
  const digit = ['', '一', '兩', '三', '四', '五', '六', '七', '八', '九']
  if (count < 10) return digit[count]
  const tens = Math.floor(count / 10)
  const ones = count % 10
  return `${tens === 1 ? '' : digit[tens]}十${ones ? digit[ones] : ''}`
}

export function sectorCardTitle(window) {
  const count = tradingSessionDates(window).length
  return `這${chineseDayCount(count)}天還站著的是誰`
}

export function evaluateSectorCardDayTitle(body, window) {
  const dates = tradingSessionDates(window)
  const expected = `這${chineseDayCount(dates.length)}天`
  const errors = []
  if (/\d+\s*天/.test(body)) {
    errors.push('交易日天數必須用中文（兩天／三天／五天），不得用「3 天」混排')
  }
  const stated = String(body).match(/這([一二兩三四五六七八九十]+)天/)
  if (!stated) {
    errors.push(`卡面找不到交易日天數「${expected}」`)
  } else if (stated[0] !== expected) {
    errors.push(`卡面寫「${stated[0]}」，sector-board.window 重算是「${expected}」（${dates.join('、')}）`)
  }
  return errors
}
