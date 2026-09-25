// 錄音日與交易日分開。此筆只允許已由上市、上櫃兩市場官方公告核對的休市日；
// 不用「當日 API 沒資料」推斷休市，避免把資料源故障當成零交易。
// TWSE: https://www.twse.com.tw/holidaySchedule/holidaySchedule?response=html
// TPEx: https://www.tpex.org.tw/storage/eb_data/11509/11503027221.html
const CLOSED_AIR_DATES = Object.freeze({
  '2026-09-25': Object.freeze({ last_complete_session: '2026-09-24', reason: '中秋節' }),
})

export function confirmedDualMarketClosure(airDate) {
  return CLOSED_AIR_DATES[airDate] ?? null
}

export const CLOSED_AIR_DATE_RECHECK = '2026-09-25 上市與上櫃中秋節休市；行情截至 2026-09-24，不存在 2026-09-25 收盤或當日法人資料。'
