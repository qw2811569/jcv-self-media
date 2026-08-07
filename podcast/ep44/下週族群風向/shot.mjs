import crypto from 'node:crypto'
import fs from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { GENERIC_QA_FN, evaluateGeneric } from '../../tools/lib/card-qa-base.mjs'

const DIR = dirname(fileURLToPath(import.meta.url))
const EP_DIR = dirname(DIR)
const HTML = join(DIR, 'EP44-下週族群風向.html')
const CARD_DATA = join(DIR, 'card-data.json')
const SCORING_PATH = join(EP_DIR, 'scoring-population.json')
const SCAN_PATH = join(EP_DIR, 'biaotai-scan.json')
const DRAFT_PATH = join(EP_DIR, 'card04-draft.md')

const names = [
  'EP44-下週族群風向-01-封面.png',
  'EP44-下週族群風向-02-上週開獎.png',
  'EP44-下週族群風向-03-籌碼矩陣.png',
  'EP44-下週族群風向-04-排行.png',
]

const ensure = (condition, message) => {
  if (!condition) throw new Error(message)
}
const readJson = (path) => JSON.parse(fs.readFileSync(path, 'utf8'))
const sha256 = (path) => crypto.createHash('sha256').update(fs.readFileSync(path)).digest('hex')
const escapeHtml = (value) => String(value)
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')

const fmtInt = (value) => Math.round(Number(value)).toLocaleString('en-US')
const fmtNumber = (value, digits) => Number(value).toFixed(digits)
const fmtSigned = (value, digits = 1) => `${Number(value) >= 0 ? '+' : '−'}${Math.abs(Number(value)).toFixed(digits)}`
const fmtLots = (value) => `${Number(value) >= 0 ? '+' : '−'}${fmtInt(Math.abs(Number(value)))}`
const dateOnly = (value) => String(value).slice(0, 10)
const addDays = (date, days) => {
  const value = new Date(`${date}T00:00:00Z`)
  value.setUTCDate(value.getUTCDate() + days)
  return value.toISOString().slice(0, 10)
}
const nextMonday = (date) => {
  let cursor = addDays(date, 1)
  while (new Date(`${cursor}T00:00:00Z`).getUTCDay() !== 1) cursor = addDays(cursor, 1)
  return cursor
}
const parseStock = (value) => {
  const match = String(value).match(/^(\d{4})\s+(.+)$/)
  ensure(match, `無法解析個股：${value}`)
  return { code: match[1], name: match[2] }
}

const scoring = readJson(SCORING_PATH)
const scan = readJson(SCAN_PATH)
const draft = fs.readFileSync(DRAFT_PATH, 'utf8')
const episode = Number(String(scoring.episode).replace(/\D/g, ''))

ensure(episode === 44, `scoring episode 應為 EP44，實際 ${scoring.episode}`)
ensure(scan.metadata?.episode === episode, 'biaotai-scan episode 與 scoring 不一致')
ensure(scan.validation?.official_date_gate === 'PASS', 'biaotai-scan official_date_gate 非 PASS')
ensure(scan.validation?.dual_market_price === 'PASS', 'biaotai-scan dual_market_price 非 PASS')
ensure(scan.validation?.dual_market_institutional === 'PASS', 'biaotai-scan dual_market_institutional 非 PASS')

const scoreCounts = (scoring.items ?? []).reduce((out, item) => {
  out[item.verdict] = (out[item.verdict] ?? 0) + 1
  return out
}, { '大中': 0, '中': 0, '失準': 0, '平手': 0 })
for (const verdict of ['大中', '中', '失準', '平手']) {
  ensure(scoreCounts[verdict] === scoring.expected_strip?.[verdict], `${verdict} 計數與 expected_strip 不同`)
}
const scoreDenominator = scoreCounts['大中'] + scoreCounts['中'] + scoreCounts['失準']
const computedHitRate = (scoreCounts['大中'] + scoreCounts['中']) / scoreDenominator * 100
ensure(Math.abs(computedHitRate - scoring.hit_rate_pct) < 0.0001, '命中率與 expected_strip 反算不一致')
ensure(scoring.hit_rate_pct === 12.5, `本集命中率應為 12.5%，實際 ${scoring.hit_rate_pct}%`)
ensure((scoring.items ?? []).length === 8, '卡②母體應為 8 檔')

const quadrantRows = [...draft.matchAll(/^\| ([①②③④]) \| [^|]+ \| ([^|]+) \|/gm)]
const codesByQuadrant = Object.fromEntries(quadrantRows.map((match) => [
  match[1],
  [...match[2].matchAll(/\b\d{4}\b/g)].map((item) => item[0]),
]))
ensure(JSON.stringify(codesByQuadrant['①']) === JSON.stringify(['2603', '2610']), 'card04-draft ① 格不是長榮／華航')
ensure(JSON.stringify(codesByQuadrant['②']) === JSON.stringify(['3017', '3081']), 'card04-draft ② 格不是奇鋐／聯亞')
ensure((codesByQuadrant['③'] ?? []).length === 0 && (codesByQuadrant['④'] ?? []).length === 0, 'card04-draft ③④ 應留空')

const draftSection = (code) => {
  const heading = new RegExp(`^### [①②] ${code} .+$`, 'm').exec(draft)
  ensure(heading, `card04-draft 找不到 ${code} 段落`)
  const start = heading.index + heading[0].length
  const remainder = draft.slice(start)
  const next = remainder.search(/^### /m)
  return remainder.slice(0, next === -1 ? remainder.length : next)
}
const draftNumber = (section, pattern, label) => {
  const match = section.match(pattern)
  ensure(match, `card04-draft 找不到 ${label}`)
  return Number(match[1])
}
const supplemental = Object.fromEntries(
  [...codesByQuadrant['①'], ...codesByQuadrant['②']].map((code) => {
    const section = draftSection(code)
    const result = {
      beta: draftNumber(section, /Beta\s+([0-9.]+)/, `${code} Beta`),
      annualizedVolatilityPct: draftNumber(section, /年化波動\s+(?:\*\*)?([0-9.]+)%/, `${code} 年化波動`),
    }
    const yieldMatch = section.match(/殖利率\s+\*\*([0-9.]+)%\*\*/)
    const yearMatch = section.match(/一年\s+(?:\*\*)?\+([0-9.]+)%/)
    const pullbackMatch = section.match(/(?:\*\*)?回落\s+([0-9.]+)%/)
    if (yieldMatch) result.dividendYieldPct = Number(yieldMatch[1])
    if (yearMatch) result.oneYearReturnPct = Number(yearMatch[1])
    if (pullbackMatch) result.pullbackFromHighPct = Number(pullbackMatch[1])
    return [code, result]
  }),
)
ensure(supplemental['2603'].dividendYieldPct === 7.71, '長榮殖利率應由 card04-draft 讀到 7.71%')

const guardMatch = draft.match(/收紅\s*≥\s*(\d+)\/(\d+)\s*天/)
ensure(guardMatch, 'card04-draft 找不到 ② 格收紅問責門檻')
const q2Guard = { redDays: Number(guardMatch[1]), tradingDays: Number(guardMatch[2]) }

const evidenceByCode = new Map((scan.evidence ?? []).map((item) => [item.stock_id, item]))
const rankingByCode = new Map([...(scan.main_ranking ?? []), ...(scan.expressed_ranking ?? [])].map((item) => [item.stock_id, item]))
const selectedFor = (symbol) => (codesByQuadrant[symbol] ?? []).map((code) => {
  const evidence = evidenceByCode.get(code)
  const ranking = rankingByCode.get(code)
  ensure(evidence && ranking, `${code} 不在 biaotai-scan 的定案排名與 evidence`)
  return { ...ranking, evidence, supplemental: supplemental[code] }
})
const q1 = selectedFor('①')
const q2 = selectedFor('②')
ensure(q1.length === 2 && q2.length === 2, '卡④必須是 ①兩檔／②兩檔')

for (const stock of q2) {
  const computed = (1 - stock.evidence.price.end_close / stock.evidence.price.week_high) * 100
  ensure(
    computed.toFixed(1) === stock.supplemental.pullbackFromHighPct.toFixed(1),
    `${stock.name} 距週高回落值與 card04-draft 不同`,
  )
  ensure(stock.evidence.status.last_day_fading === true, `${stock.name} last_day_fading 應為 true`)
}

const asOf = dateOnly(scan.metadata.week_end)
const actualStart = dateOnly(scan.metadata.week_start)
const priceStart = dateOnly(scan.metadata.price_start)
const predictionStart = nextMonday(asOf)
const predictionEnd = addDays(predictionStart, 4)
const nextRevealEpisode = episode + 2
const marketTwse = scan.market_summary['上市']
const marketTpex = scan.market_summary['上櫃']
const displayRuleVersion = String(scan.metadata.rule_version).replace(/-\d{4}-\d{2}-\d{2}$/, '')
const exits = scan.exits ?? []
const financialExits = exits.filter((item) => /金$/.test(item.name))
const otherExits = exits.filter((item) => !/金$/.test(item.name))
ensure(exits.length === 20, `退場榜應為 20 檔，實際 ${exits.length}`)
ensure(financialExits.length === 10 && otherExits.length === 10, '退場榜應分為金控 10 檔／其他 10 檔')

const verdictClass = {
  '大中': { key: 'big', pill: 'p-big' },
  '中': { key: 'hit', pill: 'p-hit' },
  '失準': { key: 'miss', pill: 'p-miss' },
  '平手': { key: 'tbd', pill: 'p-keep' },
}
const openingRows = scoring.items.map((item) => {
  const stock = parseStock(item.stock)
  const verdict = verdictClass[item.verdict]
  const returnWord = item.raw_return_pct >= 0 ? `漲 ${fmtNumber(Math.abs(item.raw_return_pct), 1)}%` : `跌 ${fmtNumber(Math.abs(item.raw_return_pct), 1)}%`
  const excessWord = item.excess_pp >= 0
    ? `贏報酬指數 ${fmtNumber(Math.abs(item.excess_pp), 2)} 個百分點`
    : `輸報酬指數 ${fmtNumber(Math.abs(item.excess_pp), 2)} 個百分點`
  const redDays = (item.verdict_trace ?? []).join(' ').match(/對前日收漲 (\d+) 天 · 紅K (\d+) 天/)
  const pathNote = redDays ? `前收漲 ${redDays[1]} 天／紅K ${redDays[2]} 天` : excessWord
  const actualClass = item.raw_return_pct > 0 ? 'up' : item.raw_return_pct < 0 ? 'down' : ''
  return `<tr data-call-count="1" data-verdict="${verdict.key}"><td>${escapeHtml(stock.name)} ${stock.code}<span class="mini"> · ${escapeHtml(item.slot)}</span></td><td class="actual ${actualClass}">${returnWord}<span class="mini"> · ${pathNote}</span></td><td class="verdict"><span class="pill ${verdict.pill}">${item.verdict}</span></td></tr>`
}).join('\n')

const matrixStatus = (stock) => {
  if (stock.evidence.status.buy_decay_below_50pct) return '續訊號・衰退'
  if (stock.evidence.status.trigger_streak_weeks > 1) return `續訊號・第 ${stock.evidence.status.trigger_streak_weeks} 週`
  if (stock.evidence.status.last_day_fading) return '新訊號・最後一日外資翻賣'
  return stock.status
}
const matrixRows = [...q1, ...q2].map((stock) => `<tr><td>${escapeHtml(stock.name)} ${stock.stock_id}<span class="sub">${escapeHtml(stock.industry)}・${escapeHtml(stock.market)}</span></td><td class="up">${fmtLots(stock.foreign_lots)}</td><td class="up">${fmtLots(stock.trust_lots)}</td><td class="up">${fmtSigned(stock.adjusted_return_pct, 2)}%</td><td class="nature">${escapeHtml(matrixStatus(stock))}</td></tr>`).join('\n')

const exitNames = (items) => items.map((item) => `${escapeHtml(item.name)} ${item.stock_id}`).join('・')

const qTag = (stock) => {
  if (stock.evidence.status.buy_decay_below_50pct) return '衰退'
  if (stock.evidence.status.trigger_streak_weeks > 1) return `續 ${stock.evidence.status.trigger_streak_weeks} 週`
  return '新訊號'
}
const stockCard = (stock, lines) => `<div class="q-stock"><div class="q-head"><span><span class="q-name">${escapeHtml(stock.name)}</span> <span class="q-code">${stock.stock_id}</span><span class="q-tag">${qTag(stock)}</span></span><span class="q-price up">${fmtSigned(stock.adjusted_return_pct, 1)}%</span></div><div class="q-sig">${lines.map((line) => `<span class="q-line">${line}</span>`).join('')}</div></div>`

const evergreen = q1[0]
const chinaAir = q1[1]
const chiHong = q2[0]
const landMark = q2[1]
ensure(evergreen.name === '長榮' && chinaAir.name === '華航', '① 格順序與 draft 不同')
ensure(chiHong.name === '奇鋐' && landMark.name === '聯亞', '② 格順序與 draft 不同')

const chinaPrevious = chinaAir.evidence.history.previous_signal.total_buy_lots
const chinaCurrent = chinaAir.evidence.metrics.total_buy_lots
const chinaRatio = chinaCurrent / chinaPrevious * 100
const chinaLastDay = chinaAir.evidence.daily_institutional.at(-1)
const chinaScore = scoring.items.find((item) => parseStock(item.stock).code === chinaAir.stock_id)
ensure(chinaScore?.verdict === '失準', '華航在本集開獎應為失準')

const q1Stocks = [
  stockCard(evergreen, [
    `外資 ${fmtLots(evergreen.foreign_lots)}／投信 ${fmtLots(evergreen.trust_lots)}；週 ${fmtSigned(evergreen.adjusted_return_pct, 2)}%、超額 ${fmtSigned(evergreen.excess_pct_points, 2)}`,
    `Beta ${fmtNumber(evergreen.supplemental.beta, 3)}／波動 ${fmtNumber(evergreen.supplemental.annualizedVolatilityPct, 1)}%；低市場共振但會動`,
    `殖利率 <b>${fmtNumber(evergreen.supplemental.dividendYieldPct, 2)}%</b>，買盤可能含賺息成分`,
  ]),
  stockCard(chinaAir, [
    `外資 ${fmtLots(chinaAir.foreign_lots)}／投信 ${fmtLots(chinaAir.trust_lots)}；週 ${fmtSigned(chinaAir.adjusted_return_pct, 2)}%、超額 ${fmtSigned(chinaAir.excess_pct_points, 2)}`,
    `上週 <b>${fmtInt(chinaPrevious)}</b> → 本週 <b>${fmtInt(chinaCurrent)} 張</b>，只剩 ${fmtNumber(chinaRatio, 0)}%`,
    `<span data-date="${dateOnly(chinaLastDay.date)}"></span> 外 ${fmtLots(chinaLastDay.foreign_lots)}／投 ${fmtLots(chinaLastDay.trust_lots)}；雙買未翻轉`,
    `收 ${fmtNumber(chinaAir.evidence.price.end_close, 1)} &gt; ${fmtNumber(chinaAir.evidence.history.previous_signal.end_close, 1)}，MA20 ${fmtNumber(chinaAir.evidence.price.ma20, 3)}；Beta ${fmtNumber(chinaAir.supplemental.beta, 3)}／波動 ${fmtNumber(chinaAir.supplemental.annualizedVolatilityPct, 1)}%`,
  ]),
].join('\n')

const crackLines = (stock, { includeSellingDays = false, includeMaxDay = false } = {}) => {
  const lastDay = stock.evidence.daily_institutional.at(-1)
  const sellingDays = stock.evidence.daily_institutional.filter((day) => day.foreign_lots < 0).length
  const maxForeignDay = stock.evidence.daily_institutional.reduce((best, day) => day.foreign_lots > best.foreign_lots ? day : best)
  const lines = [
    `外資 ${fmtLots(stock.foreign_lots)}／投信 ${fmtLots(stock.trust_lots)}；週 ${fmtSigned(stock.adjusted_return_pct, 2)}%、超額 ${fmtSigned(stock.excess_pct_points, 2)}`,
    `<span data-date="${dateOnly(lastDay.date)}"></span> 外資 <b>${fmtLots(lastDay.foreign_lots)} 翻賣</b>${includeSellingDays ? `；外資 ${sellingDays}/${stock.evidence.daily_institutional.length} 日賣` : ''}`,
    `收 ${fmtInt(stock.evidence.price.end_close)}、距高 ${fmtInt(stock.evidence.price.week_high)} <b>回落 ${fmtNumber(stock.supplemental.pullbackFromHighPct, 1)}%</b>`,
  ]
  if (includeMaxDay) {
    lines.push(`<span data-date="${dateOnly(maxForeignDay.date)}"></span> 外資 ${fmtLots(maxForeignDay.foreign_lots)}；Beta ${fmtNumber(stock.supplemental.beta, 3)}／波動 ${fmtNumber(stock.supplemental.annualizedVolatilityPct, 1)}%／一年 ${fmtSigned(stock.supplemental.oneYearReturnPct, 1)}%`)
  } else {
    lines.push(`Beta ${fmtNumber(stock.supplemental.beta, 3)}／波動 ${fmtNumber(stock.supplemental.annualizedVolatilityPct, 1)}%／一年 ${fmtSigned(stock.supplemental.oneYearReturnPct, 1)}%`)
  }
  return lines
}

const q2Stocks = [
  stockCard(chiHong, crackLines(chiHong)),
  stockCard(landMark, crackLines(landMark, { includeSellingDays: true, includeMaxDay: true })),
].join('\n')

const cardData = {
  schema_version: 1,
  episode: `EP${episode}`,
  generated_from: {
    'scoring-population.json': sha256(SCORING_PATH),
    'biaotai-scan.json': sha256(SCAN_PATH),
    'card04-draft.md': sha256(DRAFT_PATH),
  },
  dates: { price_start: priceStart, actual_start: actualStart, as_of: asOf, prediction_start: predictionStart, prediction_end: predictionEnd },
  score: { counts: scoreCounts, hit_rate_pct: scoring.hit_rate_pct, items: scoring.items },
  market: {
    listed_count: marketTwse.evidence_count,
    otc_count: marketTpex.evidence_count,
    exits,
  },
  stocks: [...q1, ...q2].map((stock) => ({ code: stock.stock_id, name: stock.name, quadrant: stock.price_state === 'latent' ? 1 : 2 })),
  supplemental,
  source_exception: 'card04-draft.md 是 brief 指定的卡④唯一文字來源；殖利率、Beta、年化波動與一年漲幅不存在 biaotai-scan.json，由 renderer 直接從 draft 擷取。',
}
fs.writeFileSync(CARD_DATA, `${JSON.stringify(cardData, null, 2)}\n`)

const html = `<!doctype html>
<html lang="zh-Hant" data-source-scoring="${cardData.generated_from['scoring-population.json']}" data-source-scan="${cardData.generated_from['biaotai-scan.json']}" data-source-draft="${cardData.generated_from['card04-draft.md']}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>韭菜之聲 EP.${episode} · 下週族群風向</title>
  <style>
@import url('https://fonts.googleapis.com/css2?family=Noto+Serif+TC:wght@700;900&family=Noto+Sans+TC:wght@500;700;900&display=swap');
@font-face{font-family:'Gloock';src:url('file:///Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/Gloock-Regular.ttf');}
@font-face{font-family:'PlexMono';src:url('file:///Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/IBMPlexMono-Regular.ttf');}
@font-face{font-family:'PlexMonoB';src:url('file:///Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/IBMPlexMono-Bold.ttf');}
:root{--cream:#F4EEE1;--ink:#23201B;--orange:#F0501C;--micro:#A99A86;--gloss:#6F665B;--line:#D8CDBA;--gold:#C9A24B;--grey:#8C8478;--brown:#8C4A3B;}
*{margin:0;padding:0;box-sizing:border-box}
html,body{min-width:1080px;background:var(--line)}
body{font-family:"Noto Sans TC",sans-serif;padding:40px;display:flex;flex-wrap:wrap;gap:40px}
.card{width:1080px;height:1080px;overflow:hidden;position:relative}
.cream{background:var(--cream);color:var(--ink)}
.dark{background:var(--ink);color:var(--cream)}
.layer{height:100%;padding:64px 76px;position:relative;display:flex;flex-direction:column}
.top{height:28px;flex:none;display:flex;justify-content:space-between;align-items:baseline;gap:18px;position:relative;z-index:4;font-family:"Noto Sans TC",sans-serif;font-size:20px;font-weight:700;color:var(--gloss);letter-spacing:1.5px;white-space:nowrap}
.top .brand{font-weight:900;color:var(--ink)}
.top .pg{font-family:'PlexMonoB',monospace;font-size:17px;color:var(--orange);letter-spacing:.5px}
.dark .top{color:#B9AE9C}.dark .top .brand{color:var(--cream)}
.wm{position:absolute;z-index:0;right:-4px;bottom:36px;font-family:"Noto Serif TC","Songti TC",serif;font-size:205px;font-weight:900;letter-spacing:16px;color:rgba(35,32,27,.045);pointer-events:none;white-space:nowrap}
.dark .wm{color:rgba(244,238,225,.05)}
.foot{height:42px;flex:none;margin-top:auto;padding-top:15px;border-top:1px solid rgba(169,154,134,.55);display:flex;justify-content:space-between;align-items:flex-start;gap:16px;position:relative;z-index:4;font-family:'PlexMono',monospace;font-size:14px;color:var(--micro);letter-spacing:.35px;white-space:nowrap}
.dark .foot{border-top-color:rgba(216,205,186,.25);color:#8C8273}
.up{color:var(--orange)}.down{color:var(--grey)}

.cover-body{position:relative;z-index:2;flex:1}
.cover-kicker{margin-top:108px;font-family:"Noto Sans TC",sans-serif;font-size:32px;font-weight:900;letter-spacing:5px;color:var(--orange)}
.cover-title{margin-top:22px;font-family:"Noto Serif TC","Songti TC",serif;font-size:140px;font-weight:900;line-height:1.1;letter-spacing:4px;color:var(--ink)}
.cover-week{margin-top:27px;font-family:"Noto Sans TC",sans-serif;font-size:27px;font-weight:900;letter-spacing:2px;color:var(--gloss)}
.cover-week .range{color:var(--orange)}
.cover-sub{margin-top:37px;font-family:"Noto Serif TC","Songti TC",serif;font-size:43px;font-weight:700;line-height:1.52;letter-spacing:3px;color:#3A352D}
.cover-sub .o{color:var(--orange)}

.inner-title{position:relative;z-index:2;margin-top:18px;font-family:"Noto Serif TC","Songti TC",serif;font-size:48px;font-weight:900;line-height:1.22;letter-spacing:8px;color:var(--ink)}
.inner-title .o{color:var(--orange)}
.inner-note{position:relative;z-index:2;margin-top:10px;font-family:"Noto Sans TC",sans-serif;font-size:18px;font-weight:500;line-height:1.45;color:var(--gloss)}
.inner-note b{font-weight:900;color:var(--ink)}

.score{position:relative;z-index:2;display:flex;gap:27px;align-items:baseline;margin-top:12px}
.score-item{display:flex;gap:8px;align-items:baseline;white-space:nowrap;flex:none}.score-item .n{font-family:'Gloock',serif;font-size:48px;line-height:1;color:var(--ink)}.score-item .n.big{color:var(--orange)}.score-item .n.miss{color:var(--grey)}
.score-item .t{font-family:"Noto Sans TC",sans-serif;font-size:19px;font-weight:900;color:var(--gloss)}
.score .strip-note{font-family:"Noto Sans TC",sans-serif;font-size:14px;font-weight:700;line-height:1.4;color:var(--gloss);margin-left:4px;max-width:520px}.score .strip-note b{font-family:'Gloock',serif;font-size:27px;color:var(--orange);font-weight:400}
.open-table{position:relative;z-index:2;width:100%;border-collapse:collapse;margin-top:9px;table-layout:fixed}
.open-table col:nth-child(1){width:35%}.open-table col:nth-child(2){width:48%}.open-table col:nth-child(3){width:17%}
.open-table th{padding:0 5px 12px;border-bottom:2px solid var(--line);font-family:"Noto Sans TC",sans-serif;font-size:16px;font-weight:700;color:var(--gloss);text-align:left}.open-table th:last-child{text-align:right}
.open-table td{padding:13px 5px;border-bottom:1px solid var(--line);vertical-align:middle;font-family:"Noto Sans TC",sans-serif;font-size:16px;font-weight:700;line-height:1.3;color:var(--ink)}
.open-table td.actual{font-weight:900}.open-table td.verdict{text-align:right}
.mini{font-size:13px;font-weight:500;color:var(--gloss)}
.pill{display:inline-block;min-width:66px;padding:4px 10px;border-radius:16px;text-align:center;font-family:"Noto Sans TC",sans-serif;font-size:15px;font-weight:900;letter-spacing:.5px}
.p-big{background:var(--orange);color:var(--cream)}.p-hit{border:2px solid var(--orange);color:var(--orange)}.p-miss{background:var(--grey);color:var(--cream)}.p-keep{border:2px solid var(--line);color:var(--gloss)}

.market-score{position:relative;z-index:2;display:grid;grid-template-columns:1fr 1fr 1fr;gap:14px;margin-top:17px}
.market-stat{padding:13px 15px;border-top:3px solid var(--orange);background:rgba(216,205,186,.23)}
.market-stat .k{font-family:'PlexMonoB',monospace;font-size:13px;color:var(--gloss);letter-spacing:.7px}.market-stat .v{margin-top:4px;font-family:'Gloock',serif;font-size:31px;color:var(--ink);line-height:1}.market-stat .s{margin-top:4px;font-family:"Noto Sans TC",sans-serif;font-size:14px;font-weight:700;color:var(--gloss)}
.matrix{position:relative;z-index:2;width:100%;border-collapse:collapse;margin-top:16px;table-layout:fixed}
.matrix col:nth-child(1){width:28%}.matrix col:nth-child(2){width:17%}.matrix col:nth-child(3){width:17%}.matrix col:nth-child(4){width:16%}.matrix col:nth-child(5){width:22%}
.matrix th{padding:0 4px 10px;border-bottom:2px solid var(--line);font-family:"Noto Sans TC",sans-serif;font-size:17px;font-weight:700;color:var(--gloss);text-align:right}.matrix th:first-child{text-align:left}
.matrix td{padding:9px 4px;border-bottom:1px solid var(--line);font-family:"Noto Sans TC",sans-serif;font-size:18px;font-weight:900;text-align:right;vertical-align:middle;color:var(--ink)}.matrix td:first-child{text-align:left;font-size:19px}.matrix .sub{display:block;margin-top:2px;font-size:13px;font-weight:500;color:var(--gloss)}.matrix .nature{font-size:14px;line-height:1.3}
.exit-board{position:relative;z-index:2;margin-top:14px;display:grid;grid-template-columns:1fr 1fr;gap:18px}
.exit-group{padding:12px 14px;border-left:4px solid var(--orange);background:rgba(216,205,186,.18)}
.exit-group.grey{border-left-color:var(--grey)}
.exit-title{font-family:'PlexMonoB',monospace;font-size:14px;color:var(--ink);letter-spacing:.7px}
.exit-list{margin-top:6px;font-family:"Noto Sans TC",sans-serif;font-size:13px;font-weight:700;line-height:1.48;color:var(--gloss)}

.dark .inner-title{color:var(--cream);font-size:46px;letter-spacing:7px}.dark .inner-note{color:#B0A794}.dark .inner-note b{color:var(--cream)}
.register-note{position:relative;z-index:2;margin-top:7px;font-family:'PlexMono',monospace;font-size:13px;line-height:1.35;color:#8C8273}
.quad-list{position:relative;z-index:2;margin-top:13px;display:grid;grid-template-columns:1fr 1fr;grid-template-rows:300px 300px;gap:16px 28px}
.quad{height:300px;padding-left:18px;border-left:4px solid var(--orange)}.quad.gold{border-left-color:var(--gold)}.quad.grey{border-left-color:#B7AE9F}.quad.brown{border-left-color:var(--brown)}
.quad-label{display:flex;align-items:center;gap:9px;font-family:'PlexMonoB',monospace;font-size:14px;color:#B9AE9C;letter-spacing:.55px}.dot{width:13px;height:13px;border-radius:3px;background:var(--orange)}.gold .dot{background:var(--gold)}.grey .dot{background:#B7AE9F}.brown .dot{background:var(--brown)}
.quad h3{margin-top:8px;font-family:"Noto Serif TC","Songti TC",serif;font-size:27px;font-weight:900;line-height:1.25;letter-spacing:3px;color:var(--cream)}
.quad .rule{margin-top:5px;font-family:'PlexMono',monospace;font-size:12px;color:#8C8273;letter-spacing:.3px}
.q-stock{padding:7px 0 6px;border-bottom:1px solid rgba(216,205,186,.2)}.q-stock:last-of-type{border-bottom:0}.q-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px}.q-name{font-family:"Noto Serif TC","Songti TC",serif;font-size:20px;font-weight:900;letter-spacing:1.5px;color:var(--cream);white-space:nowrap}.q-code{font-family:'PlexMono',monospace;font-size:12px;color:#8C8273}.q-price{font-family:'Gloock',serif;font-size:27px;white-space:nowrap}.q-sig{margin-top:3px;font-family:"Noto Sans TC",sans-serif;font-size:14px;font-weight:500;line-height:1.28;color:#CDC4B2}.q-sig b{font-weight:900;color:var(--cream)}.q-line{display:block;white-space:nowrap}
.q-tag{display:inline-block;margin-left:7px;padding:2px 8px;border:1.5px solid var(--gold);border-radius:12px;font-family:"Noto Sans TC",sans-serif;font-size:12px;font-weight:900;color:var(--gold);vertical-align:2px}
.quad-take{position:relative;z-index:2;margin-top:13px;padding:10px 17px;border-left:4px solid var(--orange);font-family:"Noto Serif TC","Songti TC",serif;font-size:20px;font-weight:700;line-height:1.38;letter-spacing:1.7px;color:#CDC4B2}.quad-take strong{font-weight:900;color:var(--cream)}.quad-take .o{color:var(--orange)}
  </style>
</head>
<body data-subject="macro">
  <section class="card cream" data-role="cover" aria-label="下週族群風向封面">
    <div class="layer">
      <div class="top"><span><span class="brand">韭菜之聲 EP.${episode} · 下週族群風向</span></span><span class="pg">截至 <span data-date="${asOf}"></span> · 1/4</span></div>
      <div class="cover-body">
        <div class="cover-kicker">退場 ${exits.length} 檔之後</div>
        <h1 class="cover-title">下週<br>誰先表態？</h1>
        <div class="cover-week">下週＝<span class="range" data-period-start="${predictionStart}" data-period-end="${predictionEnd}"></span></div>
        <p class="cover-sub">${q1.length + q2.length} 檔進表態格，<br><span class="o">③④ 沒訊號就留白。</span></p>
      </div>
      <div class="wm">風向</div>
      <div class="foot"><span>觀念分享 · 非投資建議</span><span>看籌碼方向，不是買進排序</span></div>
    </div>
  </section>

  <section class="card cream" data-role="opening" aria-label="上週開獎">
    <div class="layer">
      <div class="top"><span><span class="brand">韭菜之聲 EP.${episode} · 下週族群風向</span></span><span class="pg">截至 <span data-date="${asOf}"></span> · 2/4</span></div>
      <h2 class="inner-title">上週五（${escapeHtml(scoring.call_episode)}）的個股預測<span class="o">開獎</span></h2>
      <p class="inner-note"><b>中＝說對，大中＝說對且差距雙位數，失準＝說錯，平手＝差距在 2 個百分點內。</b></p>
      <div class="score" aria-label="開獎計分">
        <div class="score-item"><span class="n big" data-score="big">${scoreCounts['大中']}</span><span class="t">大中</span></div>
        <div class="score-item"><span class="n" data-score="hit">${scoreCounts['中']}</span><span class="t">中</span></div>
        <div class="score-item"><span class="n miss" data-score="miss">${scoreCounts['失準']}</span><span class="t">失準</span></div>
        <div class="score-item"><span class="n" data-score="tbd">${scoreCounts['平手']}</span><span class="t">平手</span></div>
        <div class="strip-note">命中率 <b>${fmtNumber(scoring.hit_rate_pct, 1)}%</b><br>母體＝EP42 卡④ ${scoring.items.length} 檔</div>
      </div>
      <table class="open-table" aria-label="EP42 卡④點名 ${scoring.items.length} 檔逐檔驗證">
        <colgroup><col><col><col></colgroup>
        <thead><tr><th>上週 call</th><th>本週實際</th><th>判定</th></tr></thead>
        <tbody>${openingRows}</tbody>
      </table>
      <div class="wm">開獎</div>
      <div class="foot"><span>計算期間 <span data-date="${actualStart}"></span>→<span data-date="${asOf}"></span> 收盤</span><span>失準不改寫 · 還原總報酬扣加權報酬指數</span></div>
    </div>
  </section>

  <section class="card cream" data-role="matrix" aria-label="籌碼矩陣" data-retrospective="true">
    <div class="layer">
      <div class="top"><span><span class="brand">韭菜之聲 EP.${episode} · 下週族群風向</span></span><span class="pg">截至 <span data-date="${asOf}"></span> · 3/4</span></div>
      <h2 class="inner-title">法人買賣 ${q1.length + q2.length} 檔，<span class="o">退場 ${exits.length} 檔</span></h2>
      <p class="inner-note">法人窗 <span data-date="${actualStart}"></span>–<span data-date="${asOf}"></span>；價格窗 <span data-date="${priceStart}"></span>→<span data-date="${asOf}"></span>。</p>
      <div class="market-score">
        <div class="market-stat"><div class="k">SCAN · 上市＋上櫃</div><div class="v">${fmtInt(marketTwse.evidence_count)}＋${fmtInt(marketTpex.evidence_count)}</div><div class="s">四碼普通股全掃</div></div>
        <div class="market-stat"><div class="k">CARD · ①＋②</div><div class="v">${q1.length}＋${q2.length}</div><div class="s">埋伏 ${q1.length} · 已發動 ${q2.length}</div></div>
        <div class="market-stat"><div class="k">EXITS</div><div class="v">${exits.length}</div><div class="s">金控 ${financialExits.length} · 其他 ${otherExits.length}</div></div>
      </div>
      <table class="matrix" aria-label="本週法人買賣回顧">
        <colgroup><col><col><col><col><col></colgroup>
        <thead><tr><th>代表股</th><th>外資</th><th>投信</th><th>週報酬</th><th>本週狀態</th></tr></thead>
        <tbody>${matrixRows}</tbody>
      </table>
      <div class="exit-board" aria-label="退場榜 ${exits.length} 檔">
        <div class="exit-group"><div class="exit-title">金控 ${financialExits.length} 檔整批退場</div><div class="exit-list">${exitNames(financialExits)}</div></div>
        <div class="exit-group grey"><div class="exit-title">其他 ${otherExits.length} 檔退場</div><div class="exit-list">${exitNames(otherExits)}</div></div>
      </div>
      <div class="wm">籌碼</div>
      <div class="foot"><span>TWSE T86＋TPEx 官方原始 · scan_biaotai ${escapeHtml(displayRuleVersion)}</span><span>本頁回顧本週法人籌碼 · 非投資建議</span></div>
    </div>
  </section>

  <section class="card dark" data-role="quadrants" aria-label="法人買賣與價格四象限">
    <div class="layer">
      <div class="top"><span><span class="brand">韭菜之聲 EP.${episode} · 下週族群風向</span></span><span class="pg">截至 <span data-date="${asOf}"></span> · 4/4</span></div>
      <h2 class="inner-title">下週看哪一格，<span class="o">不是哪一檔</span></h2>
      <p class="inner-note">觀察週 <span data-date="${predictionStart}"></span>–<span data-date="${predictionEnd}"></span>。上市＋上櫃全掃。</p>
      <p class="register-note"><span data-date="${predictionEnd}"></span>（EP${nextRevealEpisode}）逐檔開獎。</p>
      <div class="quad-list">
        <article class="quad" data-quadrant="1">
          <div class="quad-label"><span class="dot"></span>① 法人買＋價沒動</div><h3>偷偷埋伏 · 最值錢</h3><div class="rule">PRICE STILL FLAT ≤ +2%</div>
          ${q1Stocks}
        </article>
        <article class="quad gold" data-quadrant="2">
          <div class="quad-label"><span class="dot"></span>② 法人買＋價已動</div><h3>已發動 · 追高別上</h3><div class="rule">YOU SEE THE RESULT</div>
          ${q2Stocks}
        </article>
        <article class="quad grey" data-quadrant="3">
          <div class="quad-label"><span class="dot"></span>③ 法人賣＋價跌</div><h3>流出要避</h3><div class="rule">SELLING + PRICE DOWN</div>
        </article>
        <article class="quad brown" data-quadrant="4">
          <div class="quad-label"><span class="dot"></span>④ 外資投信對做／背離</div><h3>看戲別當佈局</h3><div class="rule">PROS DISAGREE</div>
        </article>
      </div>
      <div class="quad-take">奇鋐、聯亞發卡日已見外資翻賣與高點回落。<strong>觀察週 ${q2Guard.tradingDays} 天若有 ${q2Guard.redDays} 天收紅，<span class="o">這條勸退語就算我錯。</span></strong>
      </div>
      <div class="wm">表態</div>
      <div class="foot"><span>全市場實掃 · 上市 ${fmtInt(marketTwse.evidence_count)}＋上櫃 ${fmtInt(marketTpex.evidence_count)} · 觀察分格</span><span>觀念分享 · 非投資建議 · 不是買進排序</span></div>
    </div>
  </section>

  <script>
    const weekday = (dateStr) => new Date(dateStr + 'T00:00:00Z').toLocaleDateString('en', {
      weekday: 'short',
      timeZone: 'UTC',
    })
    const stamp = (dateStr) => dateStr + '(' + weekday(dateStr) + ')'
    document.querySelectorAll('[data-date]').forEach((node) => {
      node.textContent = stamp(node.dataset.date)
    })
    document.querySelectorAll('[data-period-start][data-period-end]').forEach((node) => {
      node.textContent = stamp(node.dataset.periodStart) + '–' + stamp(node.dataset.periodEnd)
    })
  </script>
</body>
</html>
`
fs.writeFileSync(HTML, html)

const launchBrowser = async () => {
  const attempts = [{}, { channel: 'chromium' }, { channel: 'chrome' }]
  const errors = []
  for (const options of attempts) {
    try { return await chromium.launch(options) } catch (error) { errors.push(String(error.message).split('\n')[0]) }
  }
  throw new Error(`找不到可用的 Chromium：${errors.join(' | ')}`)
}

const browser = await launchBrowser()
const page = await browser.newPage({ viewport: { width: 1200, height: 1200 }, deviceScaleFactor: 2 })
await page.goto(`file://${HTML}`, { waitUntil: 'networkidle' })
await page.evaluate(async () => {
  await Promise.all([
    document.fonts.load('900 140px "Noto Serif TC"'),
    document.fonts.load('900 48px "Noto Serif TC"'),
    document.fonts.load('700 43px "Noto Serif TC"'),
    document.fonts.load('900 32px "Noto Sans TC"'),
    document.fonts.load('500 18px "Noto Sans TC"'),
    document.fonts.load('48px "Gloock"'),
    document.fonts.load('700 20px "PlexMonoB"'),
    document.fonts.load('18px "PlexMono"'),
  ])
  await document.fonts.ready
})
await page.waitForTimeout(500)

const genericQa = await page.evaluate(GENERIC_QA_FN)
const genericErrors = evaluateGeneric(genericQa, { expectSize: 1080, checkBalance: false })
const customQa = await page.evaluate(() => {
  const cards = [...document.querySelectorAll('.card')]
  const roles = cards.map((card) => card.dataset.role)
  const backgrounds = cards.map((card) => getComputedStyle(card).backgroundColor)
  const openingRows = [...document.querySelectorAll('[data-role="opening"] [data-call-count]')]
  const openingCounts = openingRows.reduce((out, row) => {
    const count = Number(row.dataset.callCount)
    out.total += count
    out[row.dataset.verdict] = (out[row.dataset.verdict] ?? 0) + count
    return out
  }, { total: 0, big: 0, hit: 0, miss: 0, tbd: 0 })
  const renderedScores = Object.fromEntries([...document.querySelectorAll('[data-score]')].map((node) => [node.dataset.score, Number(node.textContent)]))
  const quadCounts = Object.fromEntries([...document.querySelectorAll('[data-role="quadrants"] [data-quadrant]')].map((quad) => [quad.dataset.quadrant, quad.querySelectorAll('.q-stock').length]))
  const blankDecor = ['3', '4'].flatMap((quadrant) => [...document.querySelectorAll(`[data-quadrant="${quadrant}"] .q-empty, [data-quadrant="${quadrant}"] .q-stock`)])
  const quadrantText = document.querySelector('[data-role="quadrants"]')?.innerText ?? ''
  const matrixText = document.querySelector('[data-role="matrix"]')?.innerText ?? ''
  const bodyText = document.body.innerText
  const required = ['12.5%', '123,516', '42,066', '7.71%', '回落 6.1%', '回落 9.8%']
  const requiredStocks = [
    ['長榮', '2603'], ['華航', '2610'], ['奇鋐', '3017'], ['聯亞', '3081'],
  ]
  const forwardPatterns = [/下週看[^，。]/, /下週還/, /續買/, /續抱/, /偷偷埋伏/, /最值錢/, /誰在佈局/, /在佈局/, /先看戲/, /當戲看/, /別追/, /追高別上/, /要避/, /風向計/, /不記分/]
  return {
    roles,
    backgrounds,
    openingCounts,
    renderedScores,
    groupedRows: openingRows.filter((row) => row.dataset.callCount !== '1').length,
    quadCounts,
    blankDecor: blankDecor.length,
    requiredMissing: required.filter((value) => !bodyText.includes(value)),
    stockMissing: requiredStocks.filter(([name, code]) => !(quadrantText.includes(name) && quadrantText.includes(code))).map(([name, code]) => `${name} ${code}`),
    matrixForward: forwardPatterns.filter((pattern) => pattern.test(matrixText)).map((pattern) => pattern.source),
    forbiddenMetaphor: (bodyText.match(/(?<!平)手/g) ?? []).length,
    lowercasePp: (document.documentElement.outerHTML.match(/pp/g) ?? []).length,
    coverTitle: document.querySelector('.cover-title')?.innerText.replace(/\s+/g, ''),
    kicker: document.querySelector('.cover-kicker')?.innerText.trim(),
    exitCodeCount: new Set([...document.querySelectorAll('.exit-list')].flatMap((node) => [...node.innerText.matchAll(/\b\d{4}\b/g)].map((match) => match[0]))).size,
  }
})

const customErrors = []
const expectedRoles = ['cover', 'opening', 'matrix', 'quadrants']
if (JSON.stringify(customQa.roles) !== JSON.stringify(expectedRoles)) customErrors.push(`roles=${customQa.roles.join('>')}`)
if (customQa.backgrounds.slice(0, 3).some((color) => color !== 'rgb(244, 238, 225)') || customQa.backgrounds[3] !== 'rgb(35, 32, 27)') customErrors.push(`color rhythm=${customQa.backgrounds.join('>')}`)
if (customQa.groupedRows) customErrors.push(`卡②合併列 ${customQa.groupedRows}`)
if (JSON.stringify(customQa.openingCounts) !== JSON.stringify({ total: 8, big: 0, hit: 1, miss: 7, tbd: 0 })) customErrors.push(`opening counts=${JSON.stringify(customQa.openingCounts)}`)
if (JSON.stringify(customQa.renderedScores) !== JSON.stringify({ big: 0, hit: 1, miss: 7, tbd: 0 })) customErrors.push(`score strip=${JSON.stringify(customQa.renderedScores)}`)
if (JSON.stringify(customQa.quadCounts) !== JSON.stringify({ 1: 2, 2: 2, 3: 0, 4: 0 })) customErrors.push(`quadrants=${JSON.stringify(customQa.quadCounts)}`)
if (customQa.blankDecor) customErrors.push(`③④ 有 ${customQa.blankDecor} 個補白／股票元素`)
if (customQa.requiredMissing.length) customErrors.push(`必要數字缺 ${customQa.requiredMissing.join('、')}`)
if (customQa.stockMissing.length) customErrors.push(`卡④名稱＋代號缺 ${customQa.stockMissing.join('、')}`)
if (customQa.matrixForward.length) customErrors.push(`卡③出現前瞻語 ${customQa.matrixForward.join('、')}`)
if (customQa.forbiddenMetaphor) customErrors.push(`卡面出現 ${customQa.forbiddenMetaphor} 個非「平手」的手字`)
if (customQa.lowercasePp) customErrors.push(`HTML 出現 ${customQa.lowercasePp} 個 pp`)
if (customQa.coverTitle !== '下週誰先表態？') customErrors.push(`cover title=${customQa.coverTitle}`)
if (!/\d/.test(customQa.kicker) || !customQa.kicker.endsWith('之後') || [...customQa.kicker.replace(/[\s,]/g, '')].length > 14) customErrors.push(`kicker=${customQa.kicker}`)
if (customQa.exitCodeCount !== 20) customErrors.push(`卡③退場代號數=${customQa.exitCodeCount}`)

console.log(`SOURCE scoring-population.json sha256=${cardData.generated_from['scoring-population.json']} · ${scoring.items.length} 檔 · 命中率 ${fmtNumber(scoring.hit_rate_pct, 1)}%`)
console.log(`SOURCE biaotai-scan.json sha256=${cardData.generated_from['biaotai-scan.json']} · 排行 ${q1.length + q2.length} 檔 · 退場 ${exits.length} 檔`)
console.log(`SOURCE card04-draft.md sha256=${cardData.generated_from['card04-draft.md']} · JSON 缺殖利率等欄位的明文來源`)
console.log(`QA canvas: ${genericQa.sizes.map((size) => `${size.width}x${size.height}`).join(', ')}`)
console.log(`QA sequence: ${customErrors.some((error) => error.startsWith('roles=') || error.startsWith('color rhythm=')) ? 'FAIL' : 'PASS (封面 → 上週開獎 → 籌碼矩陣 → 四象限；淺→淺→淺→深)'}`)
console.log(`QA generic: ${genericErrors.length ? genericErrors.join(' | ') : 'PASS (尺寸／溢出／裁字／安全區／星期／字型)'}`)
console.log(`QA opening: ${customQa.openingCounts.total} 檔 = 0大中／1中／7失準／0平手 · 命中率 12.5%`)
console.log(`QA matrix: 退場 ${customQa.exitCodeCount} 檔 = 金控 10／其他 10 · 純回顧`)
console.log(`QA quadrants: ①=${customQa.quadCounts['1']} · ②=${customQa.quadCounts['2']} · ③=${customQa.quadCounts['3']} · ④=${customQa.quadCounts['4']} · 補白元素=${customQa.blankDecor}`)
console.log(`QA required facts: ${customQa.requiredMissing.length ? `FAIL ${customQa.requiredMissing.join('、')}` : 'PASS'}`)
console.log(`QA full names in quadrants: ${customQa.stockMissing.length ? `FAIL ${customQa.stockMissing.join('、')}` : 'PASS (長榮 2603／華航 2610／奇鋐 3017／聯亞 3081)'}`)
console.log(`QA no-pp/no-手: ${customQa.lowercasePp || customQa.forbiddenMetaphor ? 'FAIL' : 'PASS'}`)

if (genericErrors.length || customErrors.length) {
  for (const error of [...genericErrors, ...customErrors]) console.error(`❌ ${error}`)
  await browser.close()
  throw new Error('EP44 下週族群風向 card QA failed')
}

for (let index = 0; index < names.length; index += 1) {
  await page.evaluate((activeIndex) => {
    document.body.style.padding = '0'
    document.body.style.display = 'block'
    document.body.style.minWidth = '1080px'
    document.querySelectorAll('.card').forEach((card, cardIndex) => {
      card.style.display = cardIndex === activeIndex ? 'block' : 'none'
    })
    window.scrollTo(0, 0)
  }, index)
  await page.screenshot({
    path: join(DIR, names[index]),
    clip: { x: 0, y: 0, width: 1080, height: 1080 },
  })
}
await browser.close()
console.log(`SHOT ${names.length} PNG files`)
