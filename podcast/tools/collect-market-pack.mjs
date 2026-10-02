#!/usr/bin/env node
// collect-market-pack.mjs — 大盤數據唯一生產端（P0-1 · R29／R31 三方簽字）
//
// 取代的東西：`ep39/collect-weekly-scorecard-data.mjs` 那種日期寫死、每集複製整支改日期的做法，
// 以及「人工把數字抄進 research.md 的 markdown 表」。
// research.md:74 的 889 與重算的 874 之所以看起來像矛盾，就是因為沒有一份結構化的真相
// （實測兩個都對：889＝掛牌四碼檔數、874＝當日有收盤價的檔數，差的 15 檔是 not_traded 桶）。
//
// 三個必守的細節，全部來自真實事故：
//   1. **廣度只讀「股票」欄，不讀「整體市場」欄**。官方同一張表兩欄並排：
//      2026-07-24 股票欄 333/645/87/0/15＝1,080，整體市場欄 3,061/7,805/508/16,581/2,758。
//      EP36 抄的是後者，聽眾聽到「八千多檔下跌」的假崩盤。
//   2. **指數只取「價格指數」表，不取「報酬指數」表**。同一份 JSON 裡
//      發行量加權股價指數 43,654.84 與發行量加權股價報酬指數 100,574.58 並存。
//   3. **漲停數要取股票欄的括號值**。同一列 `上漲(漲停)` 在整體市場是 `3,061(30)`、
//      股票欄是 `333(7)`——取錯欄連漲停數都會差 4 倍。
//
// 用法：
//   node tools/collect-market-pack.mjs --episode ep42 --sessions 2026-07-21,2026-07-22 --baseline 2026-07-18
//   node tools/collect-market-pack.mjs --episode ep42 --week 2026-07-20   # 自動展開該週交易日
//   node tools/collect-market-pack.mjs --episode ep42 --week 2026-07-20 --recording
//     # 價格已收盤但最新 T86 未發布時，寫 recording-market-pack.draft.json，法人層停在前一完整日
//   node tools/collect-market-pack.mjs --episode ep42 --week 2026-07-20 --recording \
//     --recording-institutional-fallback-date 2026-07-22
//     # 錄音優先：指定日只抓價格／廣度，不請求尚未定稿的 T86／TPEx 法人端點
//   加 --out <dir> 指定輸出（預設 ep<N>/）
import path from 'node:path'
import { podcastDir, fetchOfficial, freezeRaw, colIndex, num, rocToIso, ymd } from './lib/market-fetch.mjs'
import { isOrdinaryShare } from './lib/ordinary-share.mjs'
import {
  buildRecordingFreshness,
  t86PublicationState,
  unpublishedInstitutionalFlows,
  writeMarketPackDraft,
} from './lib/recording-market-pack.mjs'
import { parseEpisodeArg } from './lib/slot-params.mjs'
import { confirmedDualMarketClosure } from './lib/market-closure.mjs'

// 上櫃 master：普通股判定的必要條件（廣度要重算就需要它）
const tpexMaster = new Map()
{
  const { json } = await fetchOfficial('https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap03_O', 'tpex_master')
  for (const r of json) {
    const c = String(r.SecuritiesCompanyCode ?? '').trim()
    if (c) tpexMaster.set(c, { industry_code: String(r.SecuritiesIndustryCode ?? '').trim() })
  }
}

const arg = (n, d = null) => { const i = process.argv.indexOf(n); return i !== -1 ? process.argv[i + 1] : d }
const episode = parseEpisodeArg(arg('--episode'))

const sessionsArg = arg('--sessions')
const weekArg = arg('--week')
if (!sessionsArg && !weekArg) { console.error('缺 --sessions <iso,iso,...> 或 --week <該週任一日>'); process.exit(2) }

const isoAddDays = (iso, n) => {
  const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
const weekdayIndex = (iso) => (new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7

// --week 展開成該 ISO 週的週一到週五（實際有沒有開盤由抓取結果決定）
let candidateDates
if (sessionsArg) candidateDates = sessionsArg.split(',').map((s) => s.trim()).filter(Boolean).sort()
else {
  const mon = isoAddDays(weekArg, -weekdayIndex(weekArg))
  candidateDates = [0, 1, 2, 3, 4].map((i) => isoAddDays(mon, i))
}
// 只排除已由上市、上櫃官方雙重確認的休市日；來源故障不得推成休市。
candidateDates = candidateDates.filter((date) => !confirmedDualMarketClosure(date))

const outDir = arg('--out', path.join(podcastDir, `ep${episode}`))
const provisional = process.argv.includes('--provisional')
const recording = process.argv.includes('--recording')
const recordingInstitutionalFallbackDate = arg('--recording-institutional-fallback-date')
if (recordingInstitutionalFallbackDate !== null) {
  if (!recording) {
    console.error('--recording-institutional-fallback-date 只能與 --recording 併用；full release pack 不得放寬法人資料')
    process.exit(2)
  }
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(recordingInstitutionalFallbackDate)) {
    console.error('--recording-institutional-fallback-date 必須是 YYYY-MM-DD')
    process.exit(2)
  }
  const parsed = new Date(`${recordingInstitutionalFallbackDate}T00:00:00Z`)
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== recordingInstitutionalFallbackDate) {
    console.error(`--recording-institutional-fallback-date 不是有效日期：${recordingInstitutionalFallbackDate}`)
    process.exit(2)
  }
  if (!candidateDates.includes(recordingInstitutionalFallbackDate)) {
    console.error(`--recording-institutional-fallback-date ${recordingInstitutionalFallbackDate} 不在本次請求日期內`)
    process.exit(2)
  }
}

// 盤後才算 final：13:30 收盤，官方全表約 14:30 後才齊。
// R31 §B3 定案：provisional 不進 canonical，final 蓋過先跑的。
const nowTaipei = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei', dateStyle: 'short', timeStyle: 'medium' }).format(new Date())
const todayTaipei = nowTaipei.slice(0, 10)
const hourTaipei = Number(nowTaipei.slice(11, 13))

// 官方同一交易日會在盤後修訂。2026-07-29(Wed) 實際發生 BFI82U／TPEx
// 法人數值改版，而舊 HTTP cache 因 key 日期相同仍回舊 payload。
// 每次重建 pack 都強制刷新最近 7 個日曆日；更早的歷史 raw 仍由 content hash 重現。
const mutableSessionFloor = isoAddDays(todayTaipei, -7)
const fetchSessionOfficial = (url, cacheKey, iso) => fetchOfficial(url, cacheKey, {
  forceRefresh: iso >= mutableSessionFloor && iso <= todayTaipei,
})

const errors = []
const rows = []
const evidence = []

const addEvidence = (sourceId, role, market, endpoint, returnedDate, rawSha256, metricPaths, extra = {}) => {
  evidence.push({
    source_id: sourceId, role, market,
    metric_paths: metricPaths,
    endpoint, returned_date: returnedDate,
    raw_sha256: rawSha256,
    fetched_at: nowTaipei,
    ...extra,
  })
}

// 括號值：`333(7)` → { value: 333, paren: 7 }
const splitParen = (s) => {
  const m = String(s ?? '').match(/^([\d,]+)\s*(?:\((\d+)\))?/)
  return { value: m ? num(m[1]) : null, paren: m?.[2] ? Number(m[2]) : 0 }
}

const vwapLegWitness = ({
  iso,
  market,
  quoteJson,
  quoteRawSha256,
  detailJson,
  detailRawSha256,
}) => {
  const quoteTable = market === 'twse'
    ? (quoteJson.tables ?? []).find((t) =>
        Array.isArray(t.fields)
        && t.fields.includes('證券代號')
        && t.fields.includes('成交股數')
        && t.fields.includes('成交金額'))
    : detailJson && quoteJson.tables?.[0]
  if (!quoteTable?.data?.length) throw new Error(`${iso} ${market} 缺逐檔行情，無法做法人 VWAP witness`)
  const qi = {
    code: colIndex(quoteTable.fields, '證券代號', '股票代號', '代號'),
    shares: colIndex(quoteTable.fields, '成交股數', '成交量'),
    value: colIndex(quoteTable.fields, '成交金額(元)', '成交金額'),
  }
  const vwap = new Map()
  for (const row of quoteTable.data) {
    const shares = num(row[qi.shares])
    const value = num(row[qi.value])
    if (shares > 0 && value > 0) vwap.set(String(row[qi.code]).trim(), value / shares)
  }

  let detailRows
  let detailFields
  let legs
  if (market === 'twse') {
    detailRows = detailJson.data ?? []
    detailFields = detailJson.fields ?? []
    const idx = (name) => colIndex(detailFields, name)
    legs = {
      foreign_ex_dealer: [idx('外陸資買進股數(不含外資自營商)'), idx('外陸資賣出股數(不含外資自營商)')],
      foreign_dealer: [idx('外資自營商買進股數'), idx('外資自營商賣出股數')],
      investment_trust: [idx('投信買進股數'), idx('投信賣出股數')],
      dealer_proprietary: [idx('自營商買進股數(自行買賣)'), idx('自營商賣出股數(自行買賣)')],
      dealer_hedge: [idx('自營商買進股數(避險)'), idx('自營商賣出股數(避險)')],
    }
  } else {
    const table = (detailJson.tables ?? []).find((t) => String(t.title ?? '').includes('三大法人買賣明細'))
    if (!table?.data?.length || table.fields?.length !== 24) {
      throw new Error(`${iso} TPEx 三大法人明細欄位數不是已驗的 24 欄`)
    }
    detailRows = table.data
    detailFields = table.fields
    // ── 為什麼這裡不能「欄名定位」（稽核 #11 的正確版本）─────────────────
    // `market-fetch.mjs` 檔頭的鐵則是「欄名定位，禁位置 fallback」，而這一段用位置索引。
    // 但**這個端點的欄名本身無法定位**：實查 tpex_detail 的 24 欄裡
    // `買進股數` 出現 7 次、`賣出股數` 7 次、`買賣超股數` 7 次——
    // 真正區分法人別的是官方 HTML 的**雙層表頭**，而 JSON 的 fields 把它攤平掉了。
    // 所以正解不是改成 colIndex（做不到），是換一個**結構見證**：
    //   (a) 凍結已驗的欄名序列，官方改版就大聲；
    //   (b) 用官方自己的加總恆等式驗位置對不對——欄序一旦被換，恆等式立刻不成立。
    // 這比欄名定位更強：欄名重複時它還能分辨，而且抓得到「換序後仍是合法欄名」的情況。
    const EXPECTED_TPEX_DETAIL_FIELDS = [
      '代號', '名稱',
      '買進股數', '賣出股數', '買賣超股數',   // 外資及陸資(不含外資自營商)
      '買進股數', '賣出股數', '買賣超股數',   // 外資自營商
      '買進股數', '賣出股數', '買賣超股數',   // 外資及陸資合計
      '買進股數', '賣出股數', '買賣超股數',   // 投信
      '買進股數', '賣出股數', '買賣超股數',   // 自營商(自行買賣)
      '買進股數', '賣出股數', '買賣超股數',   // 自營商(避險)
      '買進股數', '賣出股數', '買賣超股數',   // 自營商合計
      '三大法人買賣超股數合計',
    ]
    if (table.fields.join('|') !== EXPECTED_TPEX_DETAIL_FIELDS.join('|')) {
      throw new Error(
        `${iso} TPEx 三大法人明細欄名序列與已驗版本不符——官方可能改版，位置索引不再可信。\n` +
        `  expected: ${EXPECTED_TPEX_DETAIL_FIELDS.join(', ')}\n` +
        `  actual:   ${table.fields.join(', ')}`,
      )
    }
    // 官方 HTML 的雙層表頭順序：外資不含自營商、外資自營商、外資合計、
    // 投信、自營自行、自營避險、自營合計；每組 buy/sell/net 三欄。
    legs = {
      foreign_ex_dealer: [2, 3],
      foreign_dealer: [5, 6],
      investment_trust: [11, 12],
      dealer_proprietary: [14, 15],
      dealer_hedge: [17, 18],
    }
    // 算術見證（**逐列，不准跳過任何一列**）：
    //   每組 buy − sell = net                       ← 抓「同組 buy/sell 對調」
    //   外資合計(10) = 外資不含自營(4) + 外資自營(7)
    //   自營合計(22) = 自營自行(16) + 自營避險(19)
    //   三大法人合計(23) = 外資合計(10) + 投信(13) + 自營合計(22)
    //
    // ⚠ **已知未關的洞，寫在這裡不假裝已解**（Codex Round 4 反例，我實測確認）：
    //   這組算術抓不到 **sibling 整組對調**——加法交換律讓
    //   「外資不含自營 ↔ 外資自營」與「自營自行 ↔ 自營避險」整組互換後三式全部照樣成立。
    //
    //   試過但**行不通**的路（實測記錄，避免下一個人重走）：
    //   拿欄名唯一的彙總表（tpex_insti「單位名稱」）比逐法人淨額符號——**無效**。
    //   明細是「股數」、彙總是「金額」，兩者可以合法反號：
    //     2026-08-18 投信       明細 +2,347,757 股  vs 彙總 −957,978,811 元
    //     2026-08-18 自營商自行  明細 −1,012,531 股  vs 彙總 +592,460,272 元
    //   買便宜的、賣貴的就會這樣。用符號當 gate 會對正確資料誤報，比沒有更糟。
    //
    //   真正的解是拿官方雙層表頭（rowspan/colspan）的 leaf path 還原法人別，
    //   那要另一個端點（HTML／CSV 版），列為 follow-up。在那之前 sibling 身份**沒有見證**。
    {
      const cell = (row, i) => {
        const v = num(row[i])
        return Number.isFinite(v) ? v : null
      }
      const GROUPS = [[2, 3, 4], [5, 6, 7], [8, 9, 10], [11, 12, 13], [14, 15, 16], [17, 18, 19], [20, 21, 22]]
      for (const row of detailRows) {
        const idx = [...GROUPS.flat(), 23]
        const v = idx.map((i) => cell(row, i))
        // 舊版對非數字列 `continue`，於是「915 列壞掉 ＋ 1 列好的」也能過。逐列硬驗。
        if (v.some((x) => x === null)) {
          throw new Error(`${iso} TPEx 三大法人明細有非數值欄（代號 ${row[0]}）——不得跳過，位置索引沒有見證就不能採用`)
        }
        for (const [bi, si, ni] of GROUPS) {
          if (cell(row, bi) - cell(row, si) !== cell(row, ni)) {
            throw new Error(`${iso} TPEx 明細 buy−sell≠net（代號 ${row[0]}，欄 ${bi}/${si}/${ni}）——同組買賣欄位可能被對調`)
          }
        }
        const [nFxD, nFD, nFAll, nIT, nDP, nDH, nDAll, nTotal] =
          [4, 7, 10, 13, 16, 19, 22, 23].map((i) => cell(row, i))
        if (nFAll !== nFxD + nFD || nDAll !== nDP + nDH || nTotal !== nFAll + nIT + nDAll) {
          throw new Error(
            `${iso} TPEx 三大法人明細加總恆等式不成立（代號 ${row[0]}）——欄位位置與實際法人別對不上。\n` +
            `  外資合計 ${nFAll} vs 不含自營 ${nFxD} + 外資自營 ${nFD}\n` +
            `  自營合計 ${nDAll} vs 自行 ${nDP} + 避險 ${nDH}\n` +
            `  三大法人 ${nTotal} vs ${nFAll} + 投信 ${nIT} + ${nDAll}`,
          )
        }
      }
      if (!detailRows.length) {
        throw new Error(`${iso} TPEx 三大法人明細零列——位置索引無見證，不得採用`)
      }
    }
  }

  const estimates = Object.fromEntries(
    Object.keys(legs).flatMap((actor) => [[`${actor}.buy`, 0], [`${actor}.sell`, 0]]),
  )
  let matchedRows = 0
  let unmatchedRows = 0
  for (const row of detailRows) {
    const price = vwap.get(String(row[0]).trim())
    if (!Number.isFinite(price)) { unmatchedRows += 1; continue }
    matchedRows += 1
    for (const [actor, [buyIdx, sellIdx]] of Object.entries(legs)) {
      estimates[`${actor}.buy`] += (num(row[buyIdx]) ?? 0) * price
      estimates[`${actor}.sell`] += (num(row[sellIdx]) ?? 0) * price
    }
  }
  const witness = {
    date: iso,
    market,
    method: 'detail_shares_x_daily_security_vwap',
    input_raw_sha256: {
      quotes: quoteRawSha256,
      institutional_detail: detailRawSha256,
    },
    coverage: { matched_rows: matchedRows, unmatched_rows: unmatchedRows },
    vwap_legs: Object.fromEntries(
      Object.entries(estimates).map(([key, value]) => [key, Math.round(value)]),
    ),
  }
  return { witness, raw_sha256: freezeRaw(witness) }
}

async function collectTwse(iso) {
  const { json, raw_sha256: miRawSha256 } = await fetchSessionOfficial(
    `https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=${ymd(iso)}&type=ALL&response=json`,
    `mi_${ymd(iso)}`,
    iso,
  )
  if (json.stat !== 'OK' || !json.tables?.length) return null   // 非交易日

  const tables = json.tables
  // (2) 只取「價格指數」表——同檔還有「報酬指數」表，數值大一倍看起來也很合理
  const priceTable = tables.find((t) => /價格指數\(臺灣證券交易所\)/.test(String(t.title ?? '')))
  if (!priceTable) { errors.push(`${iso} TWSE 找不到「價格指數(臺灣證券交易所)」表`); return null }
  const taiex = priceTable.data.find((r) => String(r[0]).includes('發行量加權股價指數'))
  if (!taiex) { errors.push(`${iso} TWSE 價格指數表裡找不到發行量加權股價指數`); return null }
  const pf = priceTable.fields
  const close = num(taiex[colIndex(pf, '收盤指數')])
  const pts = num(taiex[colIndex(pf, '漲跌點數')])
  const signCell = String(taiex[colIndex(pf, '漲跌(+/-)')] ?? '')
  const signed = /green|-/.test(signCell) && !/red/.test(signCell) ? -Math.abs(pts) : Math.abs(pts)

  // (1)(3) 廣度只讀「股票」欄，漲停取該欄括號值
  const breadthTable = tables.find((t) => String(t.title ?? '') === '漲跌證券數合計')
  if (!breadthTable) { errors.push(`${iso} TWSE 找不到「漲跌證券數合計」表`); return null }
  const bi = colIndex(breadthTable.fields, '股票')
  const pick = (label) => {
    const row = breadthTable.data.find((r) => String(r[0]).startsWith(label))
    if (!row) throw new Error(`漲跌證券數合計缺「${label}」列`)
    return splitParen(row[bi])
  }
  const up = pick('上漲'), down = pick('下跌'), flat = pick('持平')
  const notTraded = pick('未成交'), noComp = pick('無比價')
  const universe = up.value + down.value + flat.value + notTraded.value + noComp.value

  // FMTQIK 才是 `all_twse_securities` 的成交值口徑。舊版從 MI_INDEX
  // 大盤統計資訊先命中「證券合計」，卻標成全市場，2026-07-29 因而把
  // 956,109,851,638 說成 1~15 類總計 1,141,825,426,766。
  const { json: fmt, raw_sha256: fmtRawSha256 } = await fetchSessionOfficial(
    `https://www.twse.com.tw/exchangeReport/FMTQIK?response=json&date=${ymd(iso)}`,
    `fmtqik_${ymd(iso)}`,
    iso,
  )
  const fmtFields = fmt.fields ?? []
  const fmtDateIdx = colIndex(fmtFields, '日期')
  const fmtTurnoverIdx = colIndex(fmtFields, '成交金額')
  const fmtIndexIdx = colIndex(fmtFields, '發行量加權股價指數')
  const fmtRow = (fmt.data ?? []).find((row) => rocToIso(row[fmtDateIdx]) === iso)
  if (!fmtRow) throw new Error(`${iso} TWSE FMTQIK 月表找不到目標交易日`)
  const turnover = num(fmtRow[fmtTurnoverIdx])
  const fmtClose = num(fmtRow[fmtIndexIdx])
  if (!Number.isFinite(fmtClose) || Math.abs(fmtClose - close) > 0.01) {
    throw new Error(`${iso} TWSE MI_INDEX ${close} 與 FMTQIK ${fmtClose} 不一致`)
  }

  // 法人三腿。late-start 的優先順序是「當日價格／廣度先給研究，
  // 法人停在最新完整日」；指定 fallback date 時根本不請求 T86／BFI82U，
  // TPEx 法人端點也會因 institutionalComplete=false 不請求。這不是把前日數字
  // 貼成當日：當日 row 仍是 not_published，recording_freshness 會分別寫兩個 as-of。
  const forceRecordingFallback = recordingInstitutionalFallbackDate === iso
  let bfi = null
  let bfiRawSha256 = null
  let t86 = null
  let t86RawSha256 = null
  if (!forceRecordingFallback) {
    const bfiResult = await fetchSessionOfficial(
      `https://www.twse.com.tw/rwd/zh/fund/BFI82U?dayDate=${ymd(iso)}&type=day&response=json`,
      `bfi_${ymd(iso)}`,
      iso,
    )
    bfi = bfiResult.json
    bfiRawSha256 = bfiResult.raw_sha256
    const t86Result = await fetchSessionOfficial(
      `https://www.twse.com.tw/rwd/zh/fund/T86?date=${ymd(iso)}&selectType=ALLBUT0999&response=json`,
      `t86_${ymd(iso)}`,
      iso,
    )
    t86 = t86Result.json
    t86RawSha256 = t86Result.raw_sha256
  }
  // MI_INDEX（收盤行情）15:00 就有，T86（個股法人）要晚得多。
  // 舊版直接把空 fields 餵進 colIndex，錯誤變成「欄名找不到：外陸資買進股數(不含外資自營商)」，
  // 上層再包成「TWSE 抓取失敗」——把「官方還沒發」講成「我抓不到」，診斷方向整個被帶偏。
  //
  // ⚠ 訊息只陳述**這段程式真的檢查過的東西**（stat 原文、fields 長度、是不是走 cache）。
  //   「屬預期」這種對時點的斷言，只在確實是今天、且確實早於實測發布時點時才附加；
  //   否則重建舊集或走 cache 時，真故障會被貼上「屬預期」的標籤。
  const observed = forceRecordingFallback
    ? `${iso} 為錄音優先 fallback date；未請求當日 TWSE T86／BFI82U 與 TPEx 法人端點`
    : `官方回 stat「${t86?.stat ?? '無 stat'}」、fields ${(t86?.fields ?? []).length} 欄、data ${(t86?.data ?? []).length} 列`
  // 實測 2026-08-19：15:42 與 16:08 兩次抓當日 T86 皆未發布，17:00 後才取得 1,332 列。
  // EPISODE-PLAYBOOK §7.1 寫「約 18:00 才定稿」，本檔不再自創「約 16:00」與它打架。
  const expectedLate = iso === todayTaipei && hourTaipei < 18
    ? `；${iso} 是今天且現在未滿 18:00，官方法人尚未定稿屬預期（見 EPISODE-PLAYBOOK §7.1）`
    : ''
  const t86State = forceRecordingFallback
    ? {
        published: false,
        fallback_reason: `${observed}；價格層保留，法人層停在最新完整交易日`,
      }
    : t86PublicationState(t86, { recording, observed: `${observed}${expectedLate}` })
  const ACTOR = [
    [/自營商.*自行/, 'dealer_proprietary'], [/自營商.*避險/, 'dealer_hedge'],
    [/投信/, 'investment_trust'],
    [/外資及陸資.*不含外資自營商|外資及陸資\(不含/, 'foreign_ex_dealer'],
    [/外資自營商/, 'foreign_dealer'],
  ]
  let flows = unpublishedInstitutionalFlows()
  let flowCross = null
  if (t86State.published) {
    flows = {}
    for (const r of bfi.data ?? []) {
      const a = ACTOR.find(([re]) => re.test(String(r[0])))?.[1]
      if (!a) continue
      const buy = num(r[1]) ?? 0, sell = num(r[2]) ?? 0
      flows[a] = { buy_ntd: Math.round(buy), sell_ntd: Math.round(sell), net_ntd: Math.round(buy - sell), data_status: 'published' }
    }
    for (const a of ['dealer_proprietary', 'dealer_hedge', 'investment_trust', 'foreign_ex_dealer', 'foreign_dealer']) {
      if (!flows[a]) flows[a] = { buy_ntd: 0, sell_ntd: 0, net_ntd: 0, data_status: 'not_published' }
    }
    // 合計由成員重算，未公告的排除（R31 Qwen §E1）
    const members = ['foreign_ex_dealer', 'investment_trust', 'dealer_proprietary', 'dealer_hedge']
      .filter((a) => flows[a].data_status === 'published')
    flows.three_major_total = {
      buy_ntd: members.reduce((s, a) => s + flows[a].buy_ntd, 0),
      sell_ntd: members.reduce((s, a) => s + flows[a].sell_ntd, 0),
      net_ntd: members.reduce((s, a) => s + flows[a].net_ntd, 0),
      data_status: 'published',
    }

    flowCross = vwapLegWitness({
      iso,
      market: 'twse',
      quoteJson: json,
      quoteRawSha256: miRawSha256,
      detailJson: t86,
      detailRawSha256: t86RawSha256,
    })
  }
  addEvidence(`twse_index_${iso}`, 'index_primary', 'twse', 'TWSE MI_INDEX 價格指數',
    iso, miRawSha256, [`rows[date=${iso},market=twse].index_close`, `rows[date=${iso},market=twse].breadth`])
  addEvidence(`twse_index_cross_${iso}`, 'index_cross', 'twse', 'TWSE FMTQIK',
    iso, fmtRawSha256, [`rows[date=${iso},market=twse].index_close`, `rows[date=${iso},market=twse].turnover_ntd`])
  if (t86State.published) {
    addEvidence(`twse_flow_${iso}`, 'flow_primary', 'twse', 'TWSE BFI82U',
      iso, bfiRawSha256, [`rows[date=${iso},market=twse].institutional_flows`])
    addEvidence(`twse_flow_cross_${iso}`, 'flow_cross', 'twse', 'derived: TWSE T86 shares × MI_INDEX security VWAP',
      iso, flowCross.raw_sha256, [`rows[date=${iso},market=twse].institutional_flows`],
      { selector: { method: flowCross.witness.method, input_raw_sha256: flowCross.witness.input_raw_sha256 } })
  }

  return {
    row: {
      date: iso, market: 'twse', index_id: 'TAIEX', index_basis: 'price_index',
      index_close: close, index_change_pts: signed,
      turnover_ntd: turnover === null ? 0 : Math.round(turnover),
      turnover_scope: 'all_twse_securities',
      breadth: {
        scope: 'ordinary_share', universe_count: universe,
        advancing: up.value, declining: down.value, unchanged: flat.value,
        no_comparison: noComp.value, not_traded: notTraded.value,
        limit_up: up.paren, limit_down: down.paren,
        // TWSE 的漲跌停與五桶同源（都出自 MI_INDEX 的漲跌家數統計），母體一致。
        limit_scope: 'same_as_breadth',
        // TWSE 這邊拿的是**聚合表**（漲跌家數統計），官方根本不給逐碼清單，
        // 所以列不出未命中碼。舊版寫死 `[]`，checker 就把它當「逐碼比對過且全中」，
        // 0.5% 母體對帳於是恆真（稽核 #13）。做不到就誠實標做不到。
        master_reconciliation_method: 'not_available',
        unmatched_master_codes: [],
      },
      institutional_flows: flows,
    },
    institutionalComplete: t86State.published,
    fallbackReason: t86State.fallback_reason,
  }
}

async function collectTpex(iso, { includeInstitutional = true } = {}) {
  const roc = (() => { const [y, m, d] = iso.split('-'); return `${Number(y) - 1911}/${m}/${d}` })()
  const { json: hl, raw_sha256: hlRawSha256 } = await fetchSessionOfficial(
    `https://www.tpex.org.tw/www/zh-tw/afterTrading/highlight?date=${roc}&response=json`,
    `tpex_hl_${ymd(iso)}`,
    iso,
  )
  const t = hl.tables?.[0]
  if (!t?.data?.length) return null   // 非交易日
  const f = t.fields
  const row = t.data[0]
  const g = (...names) => num(row[colIndex(f, ...names)])
  // **highlight 的「上櫃家數」不是普通股母體**：官方註記寫「標的物：等價與鉅額成交之股票、
  // 換股權利證書」——含換股權利證書。schema 的 breadth.scope 宣告是 ordinary_share，
  // 直接拿 891 等於在說謊（實測套普通股規則的 dailyQuotes 是 889，差 2 檔）。
  // 所以廣度改從 dailyQuotes 逐檔重算，highlight 只用來取指數與成交值。
  const listedRaw = g('上櫃家數')
  const upRaw = g('上漲家數'), downRaw = g('下跌家數'), flatRaw = g('平盤家數')
  const notTradedRaw = g('未成交(含暫停交易)家數', '未成交')
  const { json: dq, raw_sha256: dqRawSha256 } = await fetchSessionOfficial(
    `https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes?date=${roc}&response=json`,
    `tpex_q_${ymd(iso)}`,
    iso,
  )
  const qt = dq.tables?.[0]
  if (!qt?.data?.length) { errors.push(`${iso} TPEx 缺 dailyQuotes，無法算普通股廣度`); return null }
  const qi = {
    code: colIndex(qt.fields, '代號', '股票代號'),
    close: colIndex(qt.fields, '收盤', '收盤價'),
    chg: colIndex(qt.fields, '漲跌', '漲跌價差'),
    vol: colIndex(qt.fields, '成交股數', '成交量'),
  }
  let up = 0, down = 0, flat = 0, notTraded = 0
  for (const r of qt.data) {
    const code = String(r[qi.code]).trim()
    if (!isOrdinaryShare(code, tpexMaster.get(code)).ok) continue
    const vol = num(r[qi.vol]) ?? 0
    if (vol <= 0) { notTraded += 1; continue }
    const chg = num(r[qi.chg])
    if (chg === null) { notTraded += 1; continue }
    if (chg > 0) up += 1; else if (chg < 0) down += 1; else flat += 1
  }
  const listed = up + down + flat + notTraded
  // 上櫃官方只發四桶（漲/跌/平/未成交），沒有「無比價」那一格；
  // 實測 2026-07-24：223+577+63+28＝891＝上櫃家數，四桶是窮盡的。
  // 所以 no_comparison 填 0 不是「我們假設沒有」，是「官方的分類裡不存在這一桶」。
  const noComp = 0
  // 跟 highlight 的官方數字對照，差太多代表普通股規則或欄名解讀有問題
  if (Math.abs(listed - listedRaw) > 10) {
    errors.push(`${iso} TPEx 普通股重算 ${listed} 檔 vs highlight 上櫃家數 ${listedRaw}，差 ${listed - listedRaw} 檔超過合理範圍（換股權利證書等應只差個位數）`)
  }

  const { json: tradingIndex, raw_sha256: tradingIndexRawSha256 } = await fetchSessionOfficial(
    `https://www.tpex.org.tw/www/zh-tw/afterTrading/tradingIndex?date=${encodeURIComponent(roc)}&response=json`,
    `tpex_index_${ymd(iso)}`,
    iso,
  )
  let ins = null
  let insRawSha256 = null
  let detail = null
  let detailRawSha256 = null
  if (includeInstitutional) {
    const insResult = await fetchSessionOfficial(
      `https://www.tpex.org.tw/www/zh-tw/insti/summary?type=Daily&date=${roc}&response=json`,
      `tpex_insti_${ymd(iso)}`,
      iso,
    )
    ins = insResult.json
    insRawSha256 = insResult.raw_sha256
    const detailResult = await fetchSessionOfficial(
      `https://www.tpex.org.tw/www/zh-tw/insti/dailyTrade?date=${encodeURIComponent(roc)}&type=Daily&response=json`,
      `tpex_detail_${ymd(iso)}`,
      iso,
    )
    detail = detailResult.json
    detailRawSha256 = detailResult.raw_sha256
  }
  const it = ins?.tables?.[0]
  const ACTOR_TP = [
    [/自營商\(自行買賣\)/, 'dealer_proprietary'], [/自營商\(避險\)/, 'dealer_hedge'],
    [/^　?投信$/, 'investment_trust'],
    [/外資及陸資\(不含自營商\)/, 'foreign_ex_dealer'], [/外資自營商/, 'foreign_dealer'],
  ]
  let flows = unpublishedInstitutionalFlows()
  if (includeInstitutional) {
    flows = {}
    for (const r of it?.data ?? []) {
      const name = String(r[0]).replace(/\s|　/g, '')
      const a = ACTOR_TP.find(([re]) => re.test(name))?.[1]
      if (!a) continue
      const buy = num(r[1]) ?? 0, sell = num(r[2]) ?? 0
      flows[a] = { buy_ntd: Math.round(buy), sell_ntd: Math.round(sell), net_ntd: Math.round(buy - sell), data_status: 'published' }
    }
    for (const a of ['dealer_proprietary', 'dealer_hedge', 'investment_trust', 'foreign_ex_dealer', 'foreign_dealer']) {
      if (!flows[a]) flows[a] = { buy_ntd: 0, sell_ntd: 0, net_ntd: 0, data_status: 'not_published' }
    }
    const mem = ['foreign_ex_dealer', 'investment_trust', 'dealer_proprietary', 'dealer_hedge']
      .filter((a) => flows[a].data_status === 'published')
    flows.three_major_total = {
      buy_ntd: mem.reduce((s, a) => s + flows[a].buy_ntd, 0),
      sell_ntd: mem.reduce((s, a) => s + flows[a].sell_ntd, 0),
      net_ntd: mem.reduce((s, a) => s + flows[a].net_ntd, 0),
      data_status: 'published',
    }
  }

  const close = g('收市指數'), chg = g('指數漲跌')
  // 成交值單位是佰萬元，要換成 raw NTD 元（億／仟元／佰萬元混用會差 1,000 倍）
  const turnoverM = g('本日總成交值(佰萬元)')

  const indexTable = (tradingIndex.tables ?? []).find((table) => String(table.title ?? '').includes('日成交量值指數'))
  const indexDateIdx = colIndex(indexTable?.fields ?? [], '日期')
  const indexCloseIdx = colIndex(indexTable?.fields ?? [], '櫃買指數')
  const indexRow = (indexTable?.data ?? []).find((item) => rocToIso(item[indexDateIdx]) === iso)
  if (!indexRow) throw new Error(`${iso} TPEx tradingIndex 月表找不到目標交易日`)
  const tradingIndexClose = num(indexRow[indexCloseIdx])
  if (!Number.isFinite(tradingIndexClose) || Math.abs(tradingIndexClose - close) > 0.01) {
    throw new Error(`${iso} TPEx highlight ${close} 與 tradingIndex ${tradingIndexClose} 不一致`)
  }
  const flowCross = includeInstitutional ? vwapLegWitness({
    iso,
    market: 'tpex',
    quoteJson: dq,
    quoteRawSha256: dqRawSha256,
    detailJson: detail,
    detailRawSha256,
  }) : null
  addEvidence(`tpex_index_${iso}`, 'index_primary', 'tpex', 'TPEx highlight',
    iso, hlRawSha256, [`rows[date=${iso},market=tpex].index_close`, `rows[date=${iso},market=tpex].turnover_ntd`])
  addEvidence(`tpex_index_cross_${iso}`, 'index_cross', 'tpex', 'TPEx tradingIndex',
    iso, tradingIndexRawSha256, [`rows[date=${iso},market=tpex].index_close`])
  if (includeInstitutional) {
    addEvidence(`tpex_flow_${iso}`, 'flow_primary', 'tpex', 'TPEx insti/summary',
      iso, insRawSha256, [`rows[date=${iso},market=tpex].institutional_flows`])
    addEvidence(`tpex_flow_cross_${iso}`, 'flow_cross', 'tpex', 'derived: TPEx insti/dailyTrade shares × dailyQuotes security VWAP',
      iso, flowCross.raw_sha256, [`rows[date=${iso},market=tpex].institutional_flows`],
      { selector: { method: flowCross.witness.method, input_raw_sha256: flowCross.witness.input_raw_sha256 } })
  }

  return {
    date: iso, market: 'tpex', index_id: 'TPEX_WEIGHTED', index_basis: 'price_index',
    index_close: close, index_change_pts: chg,
    turnover_ntd: Math.round((turnoverM ?? 0) * 1_000_000),
    turnover_scope: 'tpex_listed_stocks',
    breadth: {
      scope: 'ordinary_share', universe_count: listed,
      advancing: up, declining: down, unchanged: flat,
      no_comparison: noComp, not_traded: notTraded,
      limit_up: g('漲停家數'), limit_down: g('跌停家數'),
      // ⚠ 母體不一致，實話寫在資料裡（稽核 #15）：
      // 五桶（advancing/declining/…）是從 dailyQuotes **逐檔重算**的普通股母體（889），
      // 而 `漲停家數`／`跌停家數` 取自 highlight 表——官方註記寫「標的物：等價與鉅額成交之股票、
      // **換股權利證書**」，母體是 891。同一個 `scope: 'ordinary_share'` 標籤下裝了兩個母體。
      // 這一段的註解（見上方 :339-345）自己就解釋過為什麼廣度要改用 dailyQuotes，
      // 下一個 return 卻從含權利證書的表取漲跌停。重算漲跌停需要個股漲跌幅上下限，
      // dailyQuotes 沒直接給，所以這裡不假裝算得出來——改成把真實母體標出來，
      // 讓 checker 與下游知道這兩欄不是 ordinary_share。
      limit_scope: 'tpex_highlight_includes_conversion_certificates',
      // TPEx 五桶是逐檔重算，所以「未命中碼」有意義；但重算迴圈目前把被排除的代碼丟掉沒收集，
      // 還無法逐碼列證 → 先誠實標重算法。
      master_reconciliation_method: 'recomputed_from_quotes',
      unmatched_master_codes: [],
    },
    institutional_flows: flows,
  }
}

const sessions = []
const fallbackSessions = []
for (const iso of candidateDates) {
  if (iso === todayTaipei && hourTaipei < 15 && !provisional) {
    errors.push(`${iso} 是今天且未到 15:00（Asia/Taipei）— 盤後全表未齊，加 --provisional 才產出，但 provisional 不進 canonical`)
    continue
  }
  try {
    const twResult = await collectTwse(iso)
    if (!twResult) continue          // 非交易日
    const tp = await collectTpex(iso, { includeInstitutional: twResult.institutionalComplete })
    if (!tp) { errors.push(`${iso} 上市有資料但上櫃沒有 — 兩市必須成對，單市場 pack 不得當全市場錨`); continue }
    rows.push(twResult.row, tp)
    sessions.push(iso)
    if (!twResult.institutionalComplete) {
      fallbackSessions.push({ date: iso, reason: twResult.fallbackReason })
    }
  } catch (e) {
    // 這個 try 同時包著 collectTwse 與 collectTpex，所以錯誤歸屬不能一律寫死 TWSE：
    //   1. 上櫃掛掉時掛「TWSE 抓取失敗」是把錯誤記到另一個市場頭上；
    //   2. 「T86 個股法人尚未發布」被重包成「抓取失敗：…尚未發布」，
    //      同一行同時說「我抓不到」和「官方還沒發」，兩個語意互相抵銷。
    const msg = String(e.message)
    const selfExplained = /尚未發布|沒有符合條件|無資料/.test(msg)
    const market = e.market ?? (/TPEx|tpex|上櫃/.test(msg) ? 'TPEx' : 'TWSE')
    errors.push(selfExplained ? `${iso} ${msg.slice(0, 160)}` : `${iso} ${market} 抓取失敗：${msg.slice(0, 160)}`)
  }
}

let recordingFreshness = null
if (recording && rows.length) {
  try {
    recordingFreshness = buildRecordingFreshness(sessions, fallbackSessions)
  } catch (e) {
    errors.push(String(e.message))
  }
}

// R31 §B2 定案：部分成功不 publish。四天的 pack 會被講成「本週」。
if (errors.length) {
  console.error(`❌ 收集未完成（${errors.length} 項）：`)
  for (const e of errors) console.error(`   ${e}`)
  console.error('\nINCOMPLETE：不產出 pack。部分成功的 pack 會被下游當「本週」講，')
  console.error('  少一天的法人累計聽眾聽不出來。修正後重跑。')
  process.exit(1)
}
if (!rows.length) { console.error('沒有任何交易日資料'); process.exit(1) }

const pack = {
  schema_version: 'market-pack/v1',
  episode,
  baseline_date: arg('--baseline') ?? isoAddDays(sessions[0], -3),
  session_dates: sessions,
  as_of: sessions[sessions.length - 1],
  fetched_at: nowTaipei,
  rows,
  source_evidence: evidence,
  validation: {
    // collector 只負責落盤；下列四維要到 check-market-pack 才真的執行。
    // 在這裡先寫 PASS 會讓只讀 artifact 的下游把「待驗」誤認成「已驗」。
    overall: provisional ? 'FAIL' : 'PENDING_CHECKER',
    date_coverage: `${sessions.length} 個交易日`,
    index_crosscheck: 'pending-checker',
    breadth_reconciliation: 'pending-checker',
    flow_identities: 'pending-checker',
    flow_crosscheck: 'pending-checker',
    errors: provisional ? ['provisional：盤中資料不得進 canonical'] : [],
  },
  extensions: recording ? { recording_freshness: recordingFreshness } : {},
}

// R31 §B1：先寫 draft，checker PASS 才升格。不留可被下游誤吃的 PASS artifact。
const draft = writeMarketPackDraft({ outDir, pack, recording })
console.log(`草稿：${path.relative(podcastDir, draft)}`)
console.log(`  ${sessions.length} 個交易日 ${sessions.join('、')}｜${rows.length} 列`)
for (const r of rows) {
  const b = r.breadth
  console.log(`  ${r.date} ${r.market}：指數 ${r.index_close}（${r.index_change_pts > 0 ? '+' : ''}${r.index_change_pts}）` +
    `｜漲 ${b.advancing}(${b.limit_up}) 跌 ${b.declining}(${b.limit_down}) 平 ${b.unchanged} 無比價 ${b.no_comparison} 未成交 ${b.not_traded}＝${b.universe_count}`)
}
console.log(recording
  ? '\n下一步：node tools/check-market-pack.mjs --pack <draft> --profile recording 通過後，再 promote recording-market-pack'
  : '\n下一步：node tools/check-market-pack.mjs --pack <draft> 通過後才 rename 成 market-pack.json')
