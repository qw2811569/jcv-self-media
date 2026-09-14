const TPEX_EX_DAILY_Q_DATASET = 'TPEx exDailyQ 股利金額官方抽核'

function numberOrNull(value) {
  if (value === null || value === undefined) return null
  const raw = String(value).replaceAll(',', '').trim()
  if (raw === '') return null
  const parsed = Number(raw)
  return Number.isFinite(parsed) ? parsed : null
}

export function rocSlashToIso(value) {
  const match = String(value ?? '').trim().match(/^(\d{1,3})\/(\d{2})\/(\d{2})$/u)
  if (!match) return null
  const year = Number(match[1]) + 1911
  const month = Number(match[2])
  const day = Number(match[3])
  const date = new Date(Date.UTC(year, month - 1, day))
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() + 1 !== month ||
    date.getUTCDate() !== day
  ) return null
  return `${year}-${match[2]}-${match[3]}`
}

export function tpexExDailyQUrl(date) {
  const match = String(date ?? '').match(/^(\d{4})-(\d{2})-(\d{2})$/u)
  if (!match) throw new Error(`TPEx exDailyQ 日期格式錯誤：${date}`)
  const slashDate = `${match[1]}/${match[2]}/${match[3]}`
  const params = new URLSearchParams({ startDate: slashDate, endDate: slashDate, response: 'json' })
  return `https://www.tpex.org.tw/www/zh-tw/bulletin/exDailyQ?${params}`
}

export function parseTpexExDailyQ(body) {
  const table = body?.tables?.find((candidate) => {
    const fields = candidate?.fields ?? []
    return ['除權息日期', '代號', '權/息', '現金股利'].every((field) => fields.includes(field))
  })
  if (!table || !Array.isArray(table.data)) throw new Error('TPEx exDailyQ 缺必要表格或欄位')

  const index = Object.fromEntries(table.fields.map((field, position) => [field, position]))
  return table.data.flatMap((row) => {
    const code = String(row[index['代號']] ?? '').trim()
    if (!/^\d{4}$/u.test(code)) return []
    const eventDate = rocSlashToIso(row[index['除權息日期']])
    if (!eventDate) throw new Error(`TPEx exDailyQ 除權息日期無法解析：${row[index['除權息日期']]}`)
    const kind = String(row[index['權/息']] ?? '').trim()
    const cashDividend = numberOrNull(row[index['現金股利']])
    if (cashDividend == null || cashDividend < 0) {
      throw new Error(`TPEx exDailyQ ${code} ${eventDate} 現金股利無法解析`)
    }
    return [{
      '公司代號': code,
      _event_date: eventDate,
      _official_kind: kind,
      _cash_dividend: cashDividend,
      _amount_source: TPEX_EX_DAILY_Q_DATASET,
    }]
  })
}

export function isCashDividendLabel(value) {
  return ['息', '除息'].includes(String(value ?? '').trim())
}

export function actualOfficialDividendDatasets(events) {
  return [...new Set(events.map((event) => event?.amount_source).filter(Boolean))]
}

export function officialDividendMetadata(policy) {
  if (policy?._event_date) {
    return {
      official_dividend_progress: null,
      official_dividend_year_roc: null,
      official_event_kind: String(policy._official_kind ?? '').trim() || null,
    }
  }
  return {
    official_dividend_progress: String(policy?.['決議（擬議）進度'] ?? '').trim() || null,
    official_dividend_year_roc: String(policy?.['股利年度'] ?? '').trim() || null,
    official_event_kind: null,
  }
}

export { TPEX_EX_DAILY_Q_DATASET }
