// EP58 weekly_taiwan_watch 來源抓取：每個來源抓一次，原始 bytes 存 sources/，
// sha256、取得時間、HTTP 狀態與比對字串寫進 sources/receipts.json。
// 比對字串沒全中＝fetch_failed，不得當已驗證據；BLS 會被機器人政策擋，照實記失敗、不繞過。
// 用法：node ep58/每週台股大小事/fetch-sources.mjs（cwd = podcast/）
import fs from 'node:fs'
import crypto from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { playwrightLaunchOptions } from '../../tools/lib/episode-artifacts.mjs'

const dir = path.dirname(fileURLToPath(import.meta.url))
const outDir = path.join(dir, 'sources')
const repoRoot = path.resolve(dir, '../../../../..')
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36'
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex')
const taipeiNow = () => {
  const d = new Date(Date.now() + 8 * 3600e3)
  return d.toISOString().replace(/\.\d{3}Z$/, '+08:00')
}
const decode = (s) => s
  .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/giu, ' ')
  .replace(/<[^>]+>/gu, ' ')
  .replace(/&nbsp;/gu, ' ').replace(/&amp;/gu, '&').replace(/&rsquo;|&#8217;/gu, '’')
  .replace(/&#(\d+);/gu, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/\s+/gu, ' ')

function finmindToken() {
  if (process.env.FINMIND_TOKEN) return process.env.FINMIND_TOKEN
  for (const f of ['.env.local', '.env']) {
    try {
      const m = fs.readFileSync(path.join(repoRoot, f), 'utf8').match(/^FINMIND(?:_API)?_TOKEN=(.+)$/mu)
      if (m) return m[1].trim().replace(/^['"]|['"]$/gu, '')
    } catch {}
  }
  return null
}

const SOURCES = [
  { id: 'twse-holiday-2026', ext: 'html', url: 'https://www.twse.com.tw/holidaySchedule/holidaySchedule?response=html', needles: ['2026-09-25', '中秋節', '2026-09-28', '教師節'] },
  { id: 'ctee-holiday-20260917', ext: 'html', url: 'https://www.ctee.com.tw/news/20260917700877-430201', needles: ['9月25日（周五）為中秋節', '9月28日（周一）為教師節', '共將休市四天'] },
  { id: 'twse-bfi82u-20260924', ext: 'json', url: 'https://www.twse.com.tw/rwd/zh/fund/BFI82U?dayDate=20260924&type=day&response=json', needles: ['"20260924"', '外資及陸資(不含外資自營商)'] },
  { id: 'cna-institutional-20260924', ext: 'html', url: 'https://www.cna.com.tw/news/afe/202609240178.aspx', needles: ['外資及陸資賣超338.02億元', '投信賣超114.09億元'] },
  { id: 'twse-t86-20260924', ext: 'json', url: 'https://www.twse.com.tw/rwd/zh/fund/T86?date=20260924&selectType=ALL&response=json', needles: ['"20260924"', '"3037"', '"8046"', '"3189"'] },
  { id: 'finmind-inst-abf-20260924', ext: 'json', finmind: ['3037', '8046', '3189'], url: 'https://api.finmindtrade.com/api/v4/data?dataset=TaiwanStockInstitutionalInvestorsBuySell&start_date=2026-09-24&end_date=2026-09-24', needles: ['"3037"', '"8046"', '"3189"', 'Investment_Trust'] },
  { id: 'yahoo-foreign-rank-20260924', ext: 'html', url: 'https://tw.stock.yahoo.com/news/9-24%E4%B8%8A%E5%B8%82%E5%A4%96%E8%B3%87%E5%8F%8A%E9%99%B8%E8%B3%87%E8%B2%B7%E8%B6%85%E6%8E%92%E8%A1%8C%E5%89%8D20%E5%90%8D-082100081.html', needles: ['3189 景碩'] },
  { id: 'yahoo-trust-rank-20260924', ext: 'html', url: 'https://tw.stock.yahoo.com/news/9-24%E4%B8%8A%E5%B8%82%E6%8A%95%E4%BF%A1%E8%B2%B7%E8%B6%85%E6%8E%92%E8%A1%8C%E5%89%8D20%E5%90%8D-074400947.html', needles: ['3189 景碩 1,094 110 984'] },
  { id: 'ust-par-yield-2026', ext: 'csv', url: 'https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/2026/all?type=daily_treasury_yield_curve&field_tdr_date_value=2026&page&_format=csv', needles: ['09/24/2026,', '09/23/2026,', '09/22/2026,'] },
  { id: 'stockq-treasury', ext: 'html', url: 'https://m.stockq.org/bond/treasury.php', needles: ['2026/09/24', '2026/09/23'] },
  { id: 'bea-schedule-full', ext: 'html', url: 'https://www.bea.gov/news/schedule/full', needles: ['September 30 8:30 AM', 'Personal Income and Outlays, August 2026', 'GDP (Third Estimate)'] },
  { id: 'bea-pio-july-2026', ext: 'html', url: 'https://www.bea.gov/news/2026/personal-income-and-outlays-july-2026', needles: ['Next release: September 30, 2026, at 8:30 a.m. EDT Personal Income and Outlays, August 2026', 'the PCE price index for July increased 3.7 percent', 'the PCE price index increased 3.3 percent from one year ago', 'will begin on the same day for the first time: September 30, 2026'] },
  { id: 'fed-faq-2pct-pce', ext: 'html', url: 'https://www.federalreserve.gov/faqs/economy_14400.htm', needles: ['inflation of 2 percent over the longer run, as measured by the annual change in the price index for personal consumption expenditures'] },
  { id: 'te-core-pce', ext: 'html', url: 'https://tradingeconomics.com/united-states/core-pce-price-index-annual-change', needles: ['2026-09-30 12:30 PM Core PCE Price Index YoY Aug', '2026-08-26 12:30 PM Core PCE Price Index YoY Jul 3.3%', 'The core PCE is the Fed' + "'" + 's preferred inflation measure'] },
  { id: 'ism-calendar-2026', ext: 'html', browser: true, url: 'https://www.ismworld.org/supply-management-news-and-reports/reports/rob-report-calendar/', needles: ['released on the first business day of the month at 10:00', 'Reports Release Dates Month Manufacturing PMI', 'October 2026 1 5'] },
  { id: 'ism-manufacturing-aug-2026', ext: 'html', browser: true, url: 'https://www.ismworld.org/supply-management-news-and-reports/reports/ism-pmi-reports/pmi/august/', needles: ['August 2026 ISM ® Manufacturing PMI ® Report', 'registered 54.6 percent in August', 'registering 53.7 percent', 'registering 71.1 percent'] },
  { id: 'te-ism-manufacturing', ext: 'html', url: 'https://tradingeconomics.com/united-states/business-confidence', needles: ['2026-10-01 02:00 PM ISM Manufacturing PMI Sep', '2026-09-01 02:00 PM ISM Manufacturing PMI Aug 54.6'] },
  { id: 'kitco-flash-pmi-20260923', ext: 'html', url: 'https://www.kitco.com/news/article/2026-09-23/spot-gold-drops-4280oz-flash-sp-composite-pmi-improves-584-september', needles: ['flash Composite Purchasing Managers Index (PMI) rose to 58.4 in September', 'August’s reading of 56'] },
  { id: 'fxstreet-flash-pmi-20260923', ext: 'html', url: 'https://www.fxstreet.com/news/sp-global-pmis-expected-to-show-resilient-us-economic-growth-in-september-202609230845', needles: ['ticked up to 58.4 from 56.0 in August'] },
  { id: 'te-nonfarm-payrolls', ext: 'html', url: 'https://tradingeconomics.com/united-states/non-farm-payrolls', needles: ['2026-10-02 12:30 PM Non Farm Payrolls Sep'] },
  { id: 'bls-empsit-schedule', ext: 'html', url: 'https://www.bls.gov/schedule/news_release/empsit.htm', needles: ['Schedule of Releases for the Employment Situation', 'September 2026 Oct. 02, 2026 08:30 AM'] },
]

async function plainFetch(src) {
  if (src.finmind) {
    const token = finmindToken()
    const rows = []
    let status = 200
    for (const id of src.finmind) {
      const r = await fetch(`${src.url}&data_id=${id}`, { headers: token ? { Authorization: `Bearer ${token}` } : {}, signal: AbortSignal.timeout(40_000) })
      status = r.status === 200 ? status : r.status
      const j = await r.json()
      rows.push({ data_id: id, status: r.status, msg: j.msg, data: j.data ?? [] })
    }
    return { status, finalUrl: src.url, bytes: Buffer.from(`${JSON.stringify({ dataset: 'TaiwanStockInstitutionalInvestorsBuySell', rows }, null, 2)}\n`) }
  }
  const r = await fetch(src.url, { headers: { 'User-Agent': UA, 'Accept-Language': 'zh-TW,en-US;q=0.8' }, redirect: 'follow', signal: AbortSignal.timeout(60_000) })
  return { status: r.status, finalUrl: r.url, bytes: Buffer.from(await r.arrayBuffer()) }
}

async function browserFetch(browser, src) {
  const ctx = await browser.newContext({ userAgent: UA, locale: 'en-US' })
  try {
    const page = await ctx.newPage()
    const r = await page.goto(src.url, { waitUntil: 'networkidle', timeout: 90_000 })
    await page.waitForTimeout(3_000)
    return { status: r?.status() ?? 0, finalUrl: page.url(), bytes: Buffer.from(await page.content()) }
  } finally { await ctx.close() }
}

fs.mkdirSync(outDir, { recursive: true })
const receipts = []
const browser = await chromium.launch(playwrightLaunchOptions(chromium))
try {
  for (const src of SOURCES) {
    const retrieved_at = taipeiNow()
    let rec
    try {
      const got = src.browser ? await browserFetch(browser, src) : await plainFetch(src)
      const file = `sources/${src.id}.${src.ext}`
      fs.writeFileSync(path.join(dir, file), got.bytes)
      const text = src.ext === 'html' ? decode(got.bytes.toString('utf8')) : got.bytes.toString('utf8')
      const needles = src.needles.map((n) => ({ text: n, found: text.includes(n) }))
      const ok = got.status === 200 && needles.every((n) => n.found)
      rec = { source_id: src.id, url: src.url, final_url: got.finalUrl, method: src.browser ? 'playwright-rendered-dom' : (src.finmind ? 'finmind-api' : 'https-get'), retrieved_at, http_status: got.status, file, bytes: got.bytes.length, sha256: sha(got.bytes), needles, retrieval_status: ok ? 'fetched' : 'fetch_failed', note: ok ? null : `HTTP ${got.status}；比對字串未全中：${needles.filter((n) => !n.found).map((n) => n.text).join('／') || '（全中但狀態非 200）'}` }
    } catch (error) {
      rec = { source_id: src.id, url: src.url, method: src.browser ? 'playwright-rendered-dom' : 'https-get', retrieved_at, http_status: null, file: null, bytes: 0, sha256: null, needles: src.needles.map((n) => ({ text: n, found: false })), retrieval_status: 'fetch_failed', note: `抓取例外：${error.message}` }
    }
    receipts.push(rec)
    console.log(`${rec.retrieval_status.padEnd(12)} ${String(rec.http_status).padEnd(4)} ${rec.source_id}${rec.note ? `｜${rec.note}` : ''}`)
    await new Promise((resolve) => setTimeout(resolve, 800))
  }
} finally { await browser.close() }
fs.writeFileSync(path.join(outDir, 'receipts.json'), `${JSON.stringify({ schema_version: 'ep58-weekly-watch-source-receipts/v1', generated_at: taipeiNow(), receipts }, null, 2)}\n`)
console.log(`RECEIPTS: ${receipts.filter((r) => r.retrieval_status === 'fetched').length}/${receipts.length} fetched → sources/receipts.json`)
