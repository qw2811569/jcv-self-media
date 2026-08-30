// Forecast-role copy is a public stock-picking surface even when a ticker is
// not wrapped in data-stock-code. Start from every normalized four-digit
// candidate, then exempt only spans with an explicit non-ticker reason. Unknown
// shapes therefore fail closed instead of disappearing through a scrub regex.

const EXEMPTION_PATTERNS = [
  ['iso_date', /(?<!\d)\d{4}[-/.]\d{1,2}[-/.]\d{1,2}(?:\([A-Za-z]{3}\))?(?!\d)/gu],
  ['chinese_date', /(?<!\d)\d{4}年\s*\d{1,2}月\s*\d{1,2}日(?!\d)/gu],
  ['episode_number', /\bEP[.\s-]*\d+\b/giu],
  ['formatted_number', /(?<![\d,])[+−-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?%?(?![\d,])/gu],
  // Only a short integer part is unambiguously decimal notation. A visible
  // `3706.6670` must remain two ticker candidates, not one giant exemption.
  ['decimal_number', /(?<![\d.])[+−-]?(?:\d+\.\d+\s*%|\d{1,3}\.\d+)(?![\d.])/gu],
  ['integer_percent', /(?<!\d)[+−-]?\d+\s*%(?!\d)/gu],
  ['measured_integer', /(?<!\d)[+−-]?\d+\s*(?:個百分點|張|億元|億|萬元|萬|元|點|家|人|次|天|位|倍|筆|件|頁)(?!\d)/gu],
  ['year_context', /(?<!\d)(?:19|20)\d{2}\s*(?:年(?!報)|上半年|下半年|全年|Q[1-4]\b|會計年度|財年)(?!\d)/giu],
]

// NFKC is needed to catch full-width tickers such as `３７０６`, but it also
// turns the series' visual quadrant labels `①②③④` into the real ticker 1234.
// Remove enclosed symbols before normalization so typography cannot invent a
// stock code that readers never saw as four Arabic digits.
const normalizeForTickerScan = (value) => String(value ?? '')
  .replace(/\p{Default_Ignorable_Code_Point}/gu, '')
  .replace(/[\u2460-\u24ff\u3200-\u32ff]/gu, ' ')
  .normalize('NFKC')

// `2026 年報` and `1000 股` intentionally remain fail-closed. Their visible
// text is indistinguishable from a real 20xx/1xxx ticker followed by the same
// noun. Do not add another broad regex exemption. If public copy genuinely
// needs one of these shapes, add a declared, reason-bearing non-ticker marker
// and teach both browser QA and the pre-freeze reader to validate that marker.

export function analyzeForecastRoleStockCodes(value) {
  const text = normalizeForTickerScan(value)
  const exemptions = []
  for (const [reason, pattern] of EXEMPTION_PATTERNS) {
    for (const match of text.matchAll(pattern)) {
      exemptions.push({ start: match.index, end: match.index + match[0].length, reason, text: match[0] })
    }
  }

  const codes = []
  const exempted = []
  for (const match of text.matchAll(/(?<!\d)(\d{4})(?!\d)/gu)) {
    const start = match.index
    const end = start + match[1].length
    const exemption = exemptions.find((span) => span.start <= start && span.end >= end)
    if (exemption) {
      exempted.push({ code: match[1], reason: exemption.reason, context: exemption.text })
      continue
    }
    codes.push(match[1])
  }

  return {
    codes: [...new Set(codes)],
    exempted,
  }
}

export function extractForecastRoleStockCodes(value) {
  return analyzeForecastRoleStockCodes(value).codes
}
