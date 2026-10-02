#!/usr/bin/env node
// ABF substrate（載板）同期估值供料——獨立 scope，不進 canonical valuation.json、不動其他 22 家日期。
// 沿用既有比較快照截點；PE/PB/PS 三尺各自判斷，缺一尺不讓整檔停擺，也不 guess 缺值。
// 官方三表優先複用同截點已封存版本（course-completion-20260908），避免重打 TWSE 官方端點；
// 沒有封存或截點不同才即時 fetch，且失敗即 throw，不做無限重試。
import fs from 'node:fs'
import path from 'node:path'
import { queryFinMindDataset } from '../../../../api/_lib/finmind-governor.js'

const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const weekday = (s) => `${s}(${WEEKDAY[new Date(`${s}T00:00:00Z`).getUTCDay()]})`
const serial = (y, m) => y * 12 + m - 1
const fiscal = (s) => serial(Number(s.slice(0, 4)), Number(s.slice(5, 7)))

const COMPANIES = [
  { ticker: '3037', name: '欣興' },
  { ticker: '8046', name: '南電' },
  { ticker: '3189', name: '景碩' },
]

const START_VALUATION = '2023-09-08'
const START_PRICE = '2023-09-01'
const START_REVENUE = '2022-01-01'
const REUSE_OFFICIAL_DIR = path.resolve('.tmp/course-completion-20260908')

function isValidCalendarDate(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
  if (!m) return false
  const y = Number(m[1])
  const mo = Number(m[2])
  const d = Number(m[3])
  const dt = new Date(Date.UTC(y, mo - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d
}

// Round 2 修正：舊版只認 --x=y、未知參數靜默 continue（吃掉打錯的 --as-of 2026-09-10）、
// regex 只驗格式不驗真日曆（2026-02-31 會通過）。現在 space/= 都收、未知參數與非法日一律 throw。
export function parseArgs(argv) {
  const KNOWN_FLAGS = new Set(['as-of', 'out'])
  const args = { asOf: '2026-09-07', out: '.tmp/curriculum-continuity-20260911/abf' }
  const seen = {}
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    const eq = /^--([a-zA-Z-]+)=(.*)$/.exec(arg)
    let flag
    let value
    if (eq) {
      flag = eq[1]
      value = eq[2]
    } else {
      const bare = /^--([a-zA-Z-]+)$/.exec(arg)
      if (!bare) throw new Error(`Unknown argument "${arg}"`)
      flag = bare[1]
      if (i + 1 >= argv.length) throw new Error(`--${flag} requires a value`)
      value = argv[++i]
    }
    if (!KNOWN_FLAGS.has(flag)) throw new Error(`Unknown argument "--${flag}"`)
    if (flag === 'as-of') seen.asOf = value
    if (flag === 'out') seen.out = value
  }
  if (seen.asOf !== undefined) args.asOf = seen.asOf
  if (seen.out !== undefined) args.out = seen.out

  if (!isValidCalendarDate(args.asOf)) {
    throw new Error(`--as-of must be a valid YYYY-MM-DD calendar date, got "${args.asOf}"`)
  }
  if (args.asOf < START_VALUATION) {
    throw new Error(`--as-of ${args.asOf} is before history start ${START_VALUATION}; no comparison window`)
  }
  return args
}

export function quantile(values, current) {
  const vals = values.filter((v) => Number.isFinite(v)).toSorted((a, b) => a - b)
  const at = (p) => (vals.length ? vals[Math.floor((vals.length - 1) * p)] : null)
  return {
    current,
    p25: at(0.25),
    median: at(0.5),
    p75: at(0.75),
    p90: at(0.9),
    percentile:
      current === null || !vals.length
        ? null
        : Math.round((vals.filter((v) => v <= current).length / vals.length) * 100),
    n: vals.length,
  }
}

async function fetchJson(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(20000) })
  if (!response.ok) {
    throw new Error(`Official fetch HTTP ${response.status} for ${url} (no retry; rerun after checking manually)`)
  }
  // 「不重試」是這支刻意的選擇（見上面的訊息），這裡不改它。
  // 只把 response.json() 換成 text-then-parse：官方站對壞參數會回 200＋text/html，
  // 用 response.json() 的話它跟真的半截 body 拋同一種 SyntaxError，事後分不出是哪一種。
  // 行為不變（一樣 throw、一樣不重試），只是 throw 的時候說得出發生什麼事。
  const text = await response.text()
  try {
    return JSON.parse(text)
  } catch (cause) {
    const contentType = response.headers?.get?.('content-type') ?? 'unknown'
    throw new Error(
      `Official fetch returned non-JSON for ${url} (${Buffer.byteLength(text)} bytes, content-type ${contentType}): ${cause.message}`,
    )
  }
}

// 官方三表：優先複用同截點已核過的封存，缺封存才即時抓並做 date gate。
export async function loadOfficialTables(asOf, rawDir) {
  const compactDate = asOf.replaceAll('-', '')
  const canReuse = asOf === '2026-09-07' && fs.existsSync(path.join(REUSE_OFFICIAL_DIR, 'twse-per.json'))

  async function load(name, url, dateCheck) {
    const reusePath = path.join(REUSE_OFFICIAL_DIR, `${name}.json`)
    let data
    let source
    if (canReuse && fs.existsSync(reusePath)) {
      data = JSON.parse(fs.readFileSync(reusePath))
      source = `reused:${reusePath}`
    } else {
      data = await fetchJson(url)
      source = url
    }
    dateCheck(data) // 重跑複用的封存也要重驗，避免陳舊副本靜默通過
    fs.writeFileSync(path.join(rawDir, `${name}.json`), JSON.stringify(data))
    return { data, source }
  }

  const per = await load(
    'twse-per',
    `https://www.twse.com.tw/rwd/zh/afterTrading/BWIBBU_d?date=${compactDate}&selectType=ALL&response=json`,
    (d) => {
      if (d.date !== compactDate) throw new Error(`twse-per date gate failed: got ${d.date}, want ${compactDate}`)
    }
  )
  const shares = await load(
    'twse-shares',
    `https://www.twse.com.tw/fund/MI_QFIIS?date=${compactDate}&selectType=ALLBUT0999&response=json`,
    (d) => {
      if (d.date !== compactDate) throw new Error(`twse-shares date gate failed: got ${d.date}, want ${compactDate}`)
    }
  )
  const basic = await load('twse-basic', 'https://openapi.twse.com.tw/v1/opendata/t187ap03_L', (d) => {
    if (!Array.isArray(d) || !d.length) throw new Error('twse-basic empty')
  })

  // twse-per / twse-shares body 是 {stat,date,fields,data:[...]}；basic 本身就是 array。
  // 命名撞到 JSON 內部也叫 data 的欄位，故這裡明確走 .data.data 取真正的列陣列。
  return {
    per: per.data.data,
    shares: shares.data.data,
    basic: basic.data,
    sources: { twse_per: per.source, twse_shares: shares.source, twse_basic: basic.source },
  }
}

// Round 2 修正：舊版 cache 檔名不含 as_of，換截點會吃到舊截點快取且完全跳過驗證
// （cache hit 直接 return，非陣列/壞值也照樣吃）。現在 cache 依 as_of 隔離命名，
// 且 cache-hit 與 fresh-fetch 走同一條 validate()，舊截點快取不足時會直接 throw
// 逼重抓，不會默默沿用別的截止日。
async function loadDataset(key, ticker, startDate, asOf, rawDir) {
  const cacheFile = path.join(rawDir, `${key}-${ticker}-${asOf}.json`)
  function validate(rows) {
    if (
      !Array.isArray(rows) ||
      !rows.length ||
      rows.some((r) => !r || !isValidCalendarDate(r.date) || r.stock_id !== ticker || r.date > asOf || r.date < startDate)
    ) {
      throw new Error(`Invalid ${key} series for ${ticker} as of ${asOf} (window ${startDate}..${asOf})`)
    }
    return rows
  }
  if (fs.existsSync(cacheFile)) return validate(JSON.parse(fs.readFileSync(cacheFile)))
  const rows = await queryFinMindDataset(key, { code: ticker, startDate, endDate: asOf, timeoutMs: 20000 })
  validate(rows)
  fs.writeFileSync(cacheFile, JSON.stringify(rows))
  return rows
}

// ROC(民國) 7 碼出表日期 → ISO；t187ap03_L 是逐筆(每公司)記錄的欄位，不是表格級
// fetch 時間戳，所以要換算成西元後跟 as_of 逐檔比對，不能只驗「有沒有這個欄位」。
function rocDateToISO(s) {
  const m = /^(\d{3})(\d{2})(\d{2})$/.exec(String(s ?? ''))
  if (!m) return null
  return `${Number(m[1]) + 1911}-${m[2]}-${m[3]}`
}

// 單步股數變動 ≥ 此門檻視為疑似資本事件（增資/私募等），歷史月末點若落在事件月
// 且沒有第二來源可核，PS 分位統計要排除該月，見 round-2 修正(6)。
const SHARE_EVENT_THRESHOLD_PCT = 10

export async function collectAndCompute(company, asOf, rawDir, official) {
  const { ticker, name } = company

  // Round 2 修正(4)：valuation/price 是 PE/PB 的硬前提，缺就整檔沒法算，throw 合理；
  // shareholding/revenue 只有 PS 用得到，兩者任一抓取失敗只該讓 PS 停用，
  // 不該連坐整家公司（舊版把四個 loadDataset 塞進同一個 Promise.all，任一失敗全部
  // reject，跟報告聲稱的『三尺獨立、缺一尺不連坐』矛盾）。
  const [valuationRaw, priceRaw] = await Promise.all([
    loadDataset('valuation', ticker, START_VALUATION, asOf, rawDir),
    loadDataset('price', ticker, START_PRICE, asOf, rawDir),
  ])

  let shareholdingRaw = null
  let revenueRaw = null
  let psSourceError = null
  try {
    ;[shareholdingRaw, revenueRaw] = await Promise.all([
      loadDataset('shareholding', ticker, START_PRICE, asOf, rawDir),
      loadDataset('revenue', ticker, START_REVENUE, asOf, rawDir),
    ])
  } catch (err) {
    psSourceError = (err && err.message) || String(err)
  }

  const valuation = valuationRaw.toSorted((a, b) => a.date.localeCompare(b.date))
  const prices = priceRaw.toSorted((a, b) => a.date.localeCompare(b.date))

  const latestValuation = valuation.find((v) => v.date === asOf)
  if (!latestValuation) throw new Error(`No valuation row for ${ticker} on ${asOf}`)
  const latestPriceRow = prices.find((p) => p.date === asOf)
  if (!latestPriceRow) throw new Error(`No price row for ${ticker} on ${asOf}`)
  const price = latestPriceRow.close

  const officialRow = official.per.find((r) => r[0] === ticker)
  if (!officialRow) throw new Error(`No official BWIBBU row for ${ticker} on ${asOf}`)
  const officialPrice = Number(String(officialRow[2]).replaceAll(',', ''))
  const officialPer = Number(officialRow[5])
  const officialPbr = Number(officialRow[6])
  const officialPeriod = officialRow[7]

  if (price !== officialPrice) {
    throw new Error(`Price mismatch ${ticker}: FinMind ${price} vs official BWIBBU ${officialPrice}`)
  }
  if ((latestValuation.PER || null) !== (officialPer || null)) {
    throw new Error(`PER mismatch ${ticker}: FinMind ${latestValuation.PER} vs official ${officialPer}`)
  }
  if ((latestValuation.PBR || null) !== (officialPbr || null)) {
    throw new Error(`PBR mismatch ${ticker}: FinMind ${latestValuation.PBR} vs official ${officialPbr}`)
  }

  const metrics = {}
  for (const [id, key] of [['PE', 'PER'], ['PB', 'PBR']]) {
    const valid = valuation.filter((v) => Number.isFinite(v[key]) && v[key] > 0)
    const current = Number.isFinite(latestValuation[key]) && latestValuation[key] > 0 ? latestValuation[key] : null
    if (current === null) {
      metrics[id] = {
        status: 'non-positive-reference-earnings',
        current: null,
        percentile: null,
        pending_reason: '官方未提供有效正本益比／股價淨值比；不反推 guess。',
      }
      continue
    }
    metrics[id] = {
      status: 'ready',
      ...quantile(valid.map((v) => v[key]), current),
      excluded: valuation.length - valid.length,
      first: valid[0].date,
      last: valid.at(-1).date,
      sample_note: `日頻 ${valid.length} 筆；${weekday(valid[0].date)} → ${weekday(valid.at(-1).date)}；剔除零、負值及缺項 ${
        valuation.length - valid.length
      } 筆。官方財報參考期：${officialPeriod}。`,
    }
  }

  // 官方口徑（不依賴 FinMind 股數/營收抓取，psSourceError 時仍要能記錄）。
  const officialSharesRow = official.shares.find((r) => r[0] === ticker)
  const officialSharesCount = officialSharesRow ? Number(String(officialSharesRow[3]).replaceAll(',', '')) : null
  const basicRow = official.basic.find((r) => r['公司代號'] === ticker)
  const basicShares = basicRow ? Number(basicRow['已發行普通股數或TDR原股發行股數']) : null
  const basicDate = basicRow ? basicRow['出表日期'] : null
  const basicDateISO = rocDateToISO(basicDate)

  let rawShares = null
  let sharesMatched = false

  if (psSourceError) {
    // Round 2 修正(4)：股數或營收其中一個資料源失敗時明標 source-unavailable，
    // 不借用「股數口徑待對帳」這個理由——那個理由暗示三表都拿到了只是不合，
    // 跟『資料根本沒抓到』是不同的失敗模式，混在一起會誤導下一個人。
    metrics.PS = {
      status: 'source-unavailable',
      current: null,
      percentile: null,
      pending_reason: `PS 所需股數或營收資料源不可用：${psSourceError}。P/E 與 P/B 不受影響。`,
    }
  } else {
    // PS 前置：股數三表（FinMind 逐日、TWSE 外資持股表、TWSE 公司基本資料）要對得上，
    // 且公司基本資料的「出表日期」（ROC 民國格式，逐筆記錄，非表格級 fetch 時間戳）
    // 換算成西元後要等於 as_of，才算真的同截點三表驗證，不是巧合對得上。
    const shares = new Map(shareholdingRaw.map((r) => [r.date, r]))
    const revenue = new Map(revenueRaw.map((r) => [serial(r.revenue_year, r.revenue_month), r]))

    const currentShareholding = shares.get(asOf)
    rawShares = currentShareholding ? currentShareholding.NumberOfSharesIssued : null
    sharesMatched =
      Boolean(rawShares) && rawShares === officialSharesCount && rawShares === basicShares && basicDateISO === asOf

    const point = (p) => {
      const end = fiscal(p.date) - 2
      const revRows = Array.from({ length: 12 }, (_, i) => revenue.get(end - 11 + i))
      const s = shares.get(p.date)
      if (
        revRows.some((r) => !r || !Number.isFinite(r.revenue) || r.revenue < 0) ||
        !s ||
        !(s.NumberOfSharesIssued > 0)
      ) {
        return null
      }
      const total = revRows.reduce((n, r) => n + r.revenue, 0)
      if (!(total > 0) || !(p.close > 0)) return null
      // 不把寫入日期晚於價格日的營收版本當作當時可得資料。
      if (revRows.some((r) => typeof r.create_time === 'string' && r.create_time.slice(0, 10) > p.date)) return null
      return {
        date: p.date,
        price: p.close,
        shares: s.NumberOfSharesIssued,
        share_declared_on: s.RecentlyDeclareDate,
        ttm_revenue: total,
        revenue_start: `${revRows[0].revenue_year}-${String(revRows[0].revenue_month).padStart(2, '0')}`,
        revenue_end: `${revRows.at(-1).revenue_year}-${String(revRows.at(-1).revenue_month).padStart(2, '0')}`,
        value: (p.close * s.NumberOfSharesIssued) / total,
      }
    }

    const asOfMonthStart = `${asOf.slice(0, 7)}-01`
    const ends = new Map()
    for (const p of prices) {
      if (p.date >= START_PRICE && p.date < asOfMonthStart) ends.set(p.date.slice(0, 7), p)
    }
    // Round 2 修正(bug 3)：舊版 `.filter(Boolean)` 把缺完整 TTM 的候選月份直接消音丟棄，
    // 樣本 n 只看得到「留下來」的筆數，看不出候選月裡有多少被默默拿掉——不誠實。
    // 現在分開記錄 incompleteMonths，跟事件排除月份一樣可稽核。
    const monthPoints = [...ends.entries()].map(([month, p]) => ({ month, point: point(p) }))
    const incompleteMonths = monthPoints.filter((e) => !e.point).map((e) => e.month)
    const history = monthPoints.filter((e) => e.point).map((e) => e.point)
    const current = point(latestPriceRow)

    if (!sharesMatched) {
      const dateNote =
        basicDateISO && basicDateISO !== asOf
          ? `；公司基本資料出表日期換算 ${basicDateISO}（原始 ROC ${basicDate}）與 as_of ${asOf} 不同，非同截點`
          : ''
      metrics.PS = {
        status: 'share-count-disagreement',
        current: null,
        percentile: null,
        pending_reason: `股數口徑待對帳：FinMind逐日股數 ${rawShares ?? 'n/a'}，TWSE外資持股表(MI_QFIIS) ${
          officialSharesCount ?? 'n/a'
        }，公司基本資料(t187ap03_L，ROC ${basicDate ?? 'n/a'}) ${basicShares ?? 'n/a'}${dateNote}。P/S 暫不畫位置，P/E 與 P/B 原值保留。`,
      }
    } else if (!current) {
      // Round 2 修正(bug 2)：股數三表對齊不代表 as_of 當天有完整 12 個月 TTM 營收——
      // 這是不同的失敗模式。借用「股數口徑待對帳」文案會誤導下一個人去查股數，
      // 查了也查不出問題，因為股數本來就對得上，缺的是營收覆蓋。
      metrics.PS = {
        status: 'current-ttm-unavailable',
        current: null,
        percentile: null,
        pending_reason: `股數三表已對齊（同截點），但 as_of ${asOf} 缺完整 12 個月 TTM 營收（或營收版本寫入日晚於價格日），無法算出目前 P/S。P/E 與 P/B 不受影響。`,
      }
    } else {
      // Round 2 修正(6)：as_of 當天三表一致，不等於歷史每個月末點的股數都經過第二
      // 來源核對——FinMind 逐日股數表是唯一的歷史來源。單步股數變動幅度過大（可能是
      // 增資/私募等資本事件）又沒有第二原件可核對的月份，不計入分位統計，但列在
      // excluded_unverified_months 供人工核對，不是直接消音丟棄。
      const shareholdingSorted = shareholdingRaw.toSorted((a, b) => a.date.localeCompare(b.date))
      const events = []
      let prevShares = null
      for (const r of shareholdingSorted) {
        const n = r.NumberOfSharesIssued
        if (prevShares !== null && Number.isFinite(n) && n !== prevShares) {
          events.push({ date: r.date, from: prevShares, to: n, pct: ((n - prevShares) / prevShares) * 100 })
        }
        if (Number.isFinite(n)) prevShares = n
      }
      const bigEvents = events.filter((e) => Math.abs(e.pct) >= SHARE_EVENT_THRESHOLD_PCT)
      const flaggedMonths = new Set(bigEvents.map((e) => e.date.slice(0, 7)))
      const verifiedHistory = history.filter((h) => !flaggedMonths.has(h.date.slice(0, 7)))
      // canonical 要的排除月份字串清單：事件排除＋缺完整歷史 point 的月份都算，不能只列 bigEvent。
      const excludedMonths = [...new Set([...flaggedMonths, ...incompleteMonths])].toSorted()

      if (!verifiedHistory.length) {
        // Round 2 修正(bug 3)：候選月份全被事件排除或全缺完整 TTM，quantile 對空陣列
        // 算出來是 percentile:null 但舊版仍標 status:'ready'——看起來像「算過了只是沒資料」，
        // 其實是「完全沒算」。用獨立狀態擋住，不能假裝 ready。
        metrics.PS = {
          status: 'insufficient-verified-history',
          current: null,
          percentile: null,
          excluded_months: excludedMonths,
          pending_reason: `月末候選 ${monthPoints.length} 筆，缺完整 TTM ${incompleteMonths.length} 筆、股數事件排除 ${bigEvents.length} 筆，實際可入分位 0 筆，無法計算歷史分位。P/E 與 P/B 不受影響。`,
        }
      } else {
        metrics.PS = {
          status: 'ready',
          ...quantile(verifiedHistory.map((r) => r.value), current.value),
          inputs: current,
          excluded_unverified_months: bigEvents.map((e) => ({
            month: e.date.slice(0, 7),
            event_date: e.date,
            from: e.from,
            to: e.to,
            pct: Number(e.pct.toFixed(2)),
          })),
          excluded_months: excludedMonths,
          sample_note: `月末候選 ${monthPoints.length} 筆（缺完整 TTM ${incompleteMonths.length} 筆、股數事件排除 ${bigEvents.length} 筆後，實際入分位 ${verifiedHistory.length} 筆）；${weekday(
            verifiedHistory[0].date
          )} → ${weekday(verifiedHistory.at(-1).date)}。當前營收分母 ${current.revenue_start} ～ ${current.revenue_end}，固定落後 2 個月；歷史修訂資料僅供描述性比較，非當時可交易回測。`,
        }
      }
    }
  }

  const allBlocked = Object.values(metrics).every((m) => m.status !== 'ready')

  return {
    ticker,
    name,
    chains: ['abf-substrate'],
    status: allBlocked ? 'blocked' : 'ready',
    price,
    pending_reason: null,
    metrics,
    audit: {
      official: { per: officialPer, pbr: officialPbr, price: officialPrice, period: officialPeriod },
      shares: {
        finmind: rawShares,
        twse_shares_table: officialSharesCount,
        twse_basic_table: basicShares,
        basic_date: basicDate,
        basic_date_iso: basicDateISO,
        matched: sharesMatched,
      },
    },
  }
}

async function main() {
  const { asOf, out } = parseArgs(process.argv.slice(2))
  const rawDir = path.resolve(out, 'raw')
  const computedDir = path.resolve(out, 'computed')
  fs.mkdirSync(rawDir, { recursive: true })
  fs.mkdirSync(computedDir, { recursive: true })

  const official = await loadOfficialTables(asOf, rawDir)

  const companies = []
  const errors = []
  for (const company of COMPANIES) {
    try {
      const result = await collectAndCompute(company, asOf, rawDir, official)
      companies.push(result)
      console.log(
        `${weekday(asOf)} ${company.ticker} ${company.name} PE=${result.metrics.PE.current ?? 'n/a'} PB=${
          result.metrics.PB.current ?? 'n/a'
        } PS=${result.metrics.PS.current ?? 'n/a'} status=${result.status}`
      )
    } catch (err) {
      errors.push({ ticker: company.ticker, name: company.name, error: String((err && err.message) || err) })
      console.error(`${weekday(asOf)} ${company.ticker} ${company.name} FAILED: ${(err && err.message) || err}`)
    }
  }

  const manifest = {
    schema_version: 'abf-substrate-1',
    scope: 'abf-substrate',
    as_of: asOf,
    retrieved_at: new Date().toISOString(),
    window_start: { PE_PB: START_VALUATION, PS: START_PRICE },
    official_sources: official.sources,
    companies,
    errors,
  }
  fs.writeFileSync(path.join(computedDir, 'abf-companies.json'), `${JSON.stringify(manifest, null, 2)}\n`)
  console.log(`Wrote ${companies.length} companies, ${errors.length} errors -> ${path.join(computedDir, 'abf-companies.json')}`)
  if (errors.length) process.exitCode = 1
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)
if (isMain) {
  main().catch((err) => {
    console.error(err)
    process.exitCode = 1
  })
}
