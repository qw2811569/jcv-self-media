// 週五「下週族群表態」core4 的共用卡面：封面 → 上週逐檔開獎 → 籌碼矩陣 → 四象限
// （card-format-system §4.1；CSS 與 DOM 自 EP58 已發行卡 derive，§4.5 DESIGN LOCK）。
//
// 只負責把「本集 renderer 要寫出的那份 card-data」畫成草稿 HTML：不選股、不解析交易日曆、
// 不寫檔、不產 caption，也不畫 release 版（升格只由 prepare-friday-release 換根節點 marker）。
// 卡面讀的就是 card-data 本身，外加開獎窗與休市日名稱兩項純顯示輸入，所以畫面與 card-data
// 不會各說各話；正確與否仍由下游獨立重算——prepare-friday-release 用官方日曆重算預測窗並
// 回讀封面「下週＝」，check-card-qa 用 biaotai-scan／verdicts.computed.json 重算卡②③逐列。
// 本檔的檢查只是提早失敗的結構不變式，不是日曆證據：它不知道哪天休市，只知道 sessions
// 與起訖、週次互相矛盾時不能畫。
import { DRAFT_MARKER } from './friday-release-markers.mjs'
import { HYBRID_PROCESS_TERMINAL_STATUSES, HYBRID_QUADRANT_SELECTION_CONTRACT } from './hybrid-quadrant-selection.mjs'
import { researchMainlineWeekday, researchMainlineWeekMonday } from './research-mainline-strategy.mjs'

// 下列文案是下游 gate 的逐字期望值（check-card-qa 的 *_CLOCK_LABEL、FRIDAY_HYBRID_QUADRANT_LABELS、
// positionByQuadrant）。gate 端是模組內常數無法 import，測試會回讀該檔釘住兩邊一致。
export const REVEAL_CLOCK_LABELS = Object.freeze({
  monday_open_to_friday_close_total_return: '週一開盤至週五收盤',
  first_trading_day_open_to_friday_close_total_return: '當週首個交易日開盤至週五收盤',
  first_trading_day_open_to_last_trading_day_close_total_return: '當週首個交易日開盤至最後交易日收盤',
})
// 名稱是 legacy：週五休市時實際尾端是週內最後交易日，卡面日期一律由 revealWindows 算，不看這個字。
export const PREVIOUS_CLOSE_RETURN_BASIS = 'previous_close_to_friday_close_total_return'
export const QUADRANT_LABELS = Object.freeze(['① 埋伏股', '② 法人買＋價已噴', '③ 外資投信雙賣＋股價貼近大盤', '④ 外資投信對做／背離'])
export const MATRIX_POSITIONS = Object.freeze(['① 埋伏股', '② 已發動', '③ 雙賣風險', '④ 法人分歧'])
const QUADRANT_TITLES = ['值得埋伏', '已發動 · 追高別上', '雙賣，流出要避', '看戲別當佈局']
const QUADRANT_CSS = ['', 'gold', 'grey', 'brown']
const GLYPHS = ['①', '②', '③', '④']
const VERDICT_CLASSES = { 大中: 'big', 中: 'hit', 失準: 'miss', 平手: 'tbd' }
// ISSUED／CASH 有正式 issuance，卡面寫 N 檔（CASH＝0）；process terminal 是流程漏發，只能寫未發行。
const COUNTED_Q1_STATES = ['ISSUED', 'CASH', 'OWNER_RULING_SCANNER_Q1']
const densityClass = (count) => count >= 8 ? ' density-8' : count >= 7 ? ' density-7' : ''

const fail = (message) => { throw new Error(`friday carousel presentation: ${message}`) }
const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const isoDate = (value, label) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/u.test(value)
    || new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) !== value) fail(`${label} 必須是 YYYY-MM-DD：${value}`)
  return value
}
const addDays = (iso, days) => {
  const date = new Date(`${iso}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}
const finite = (value, label) => {
  if (typeof value !== 'number' || !Number.isFinite(value)) fail(`${label} 必須是有限數字：${value}`)
  return value
}
const text = (value, label) => {
  if (typeof value !== 'string' || !value.trim()) fail(`${label} 必須是非空字串`)
  return value
}
// 星期一律由日期算（§4.5 E.1），不接受外部傳入的星期字串。
const dateStamp = (iso) => `${iso}(${researchMainlineWeekday(iso)})`
const monthDay = (iso) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`
const zhWeekday = (iso) => '日一二三四五六'[new Date(`${iso}T00:00:00Z`).getUTCDay()]
// 以下格式與 check-card-qa 的 fmtSignedLots／fmtSignedPct／fmtReturnPct／fmtExcess 逐字相同。
const signedLots = (value) => `${value >= 0 ? '+' : '−'}${Math.round(Math.abs(value)).toLocaleString('en-US')}`
const signedPct = (value) => `${value >= 0 ? '+' : '−'}${Math.abs(value).toFixed(1)}%`
const revealReturn = (value) => `${value >= 0 ? '漲' : '跌'} ${Math.abs(value).toFixed(1)}%`
const excessCopy = (value) => `${value >= 0 ? '領先' : '落後'}大盤 ${Math.abs(value).toFixed(1)} 個百分點`

function forecastWeek(dates) {
  const asOf = isoDate(dates?.as_of, 'dates.as_of')
  const selection = isoDate(dates?.selection_slot_date, 'dates.selection_slot_date')
  const start = isoDate(dates?.prediction_start, 'dates.prediction_start')
  const end = isoDate(dates?.prediction_end, 'dates.prediction_end')
  const sessions = dates?.prediction_sessions
  if (!Array.isArray(sessions) || !sessions.length) fail('dates.prediction_sessions 必須是非空陣列；整週休市沒有可執行價格，不畫卡')
  sessions.forEach((day, index) => isoDate(day, `dates.prediction_sessions[${index}]`))
  if (sessions.some((day, index) => index && day <= sessions[index - 1])) fail('dates.prediction_sessions 必須嚴格遞增且不重複')
  if (sessions[0] !== start || sessions.at(-1) !== end) {
    fail(`預測窗 ${start}–${end} 與 prediction_sessions 首尾 ${sessions[0]}–${sessions.at(-1)} 不同`)
  }
  if (asOf > selection) fail(`dates.as_of ${asOf} 晚於選股日 ${selection}`)
  // 與 resolveResearchMainlineExecutionWindow 同一個週次定義：選股日之後的下一個週一那週。
  const monday = addDays(researchMainlineWeekMonday(selection), 7)
  const weekdays = [0, 1, 2, 3, 4].map((offset) => addDays(monday, offset))
  const stray = sessions.filter((day) => !weekdays.includes(day))
  if (stray.length) fail(`prediction_sessions ${stray.join('、')} 不在選股日 ${selection} 的下一週（${monday}–${weekdays[4]}）週一至週五`)
  return { asOf, start, end, sessions, skipped: weekdays.filter((day) => !sessions.includes(day)) }
}

function revealView(cardData, windows, asOf) {
  const score = cardData.score
  const sourceEpisode = score?.source_episode
  if (typeof sourceEpisode !== 'string' || !/^EP\d+$/u.test(sourceEpisode)) fail(`score.source_episode 必須是 EP<N>：${sourceEpisode}`)
  const evaluation = {
    start: isoDate(windows?.evaluation?.start, 'revealWindows.evaluation.start'),
    end: isoDate(windows?.evaluation?.end, 'revealWindows.evaluation.end'),
  }
  const price = {
    start: isoDate(windows?.price?.start, 'revealWindows.price.start'),
    end: isoDate(windows?.price?.end, 'revealWindows.price.end'),
  }
  // 開獎窗尾端就是本集資料截止日；週五休市時兩者同為週內最後交易日，不得寫成週五。
  if (evaluation.end !== asOf || price.end !== asOf) fail(`開獎窗尾端 ${evaluation.end}／${price.end} 必須等於 dates.as_of ${asOf}`)
  if (!(price.start < evaluation.start && evaluation.start <= evaluation.end)) {
    fail(`開獎窗順序不合：計價起點 ${price.start} 須早於觀察起點 ${evaluation.start}，且不晚於 ${evaluation.end}`)
  }
  const items = score?.items
  if (!Array.isArray(items) || !items.length) fail('score.items 為空；開獎頁每集必配，上週公開點名要全數攤開')
  const seen = new Set()
  const rows = items.map((item, index) => {
    const stock = String(item?.stock ?? '').match(/^(\d{4,6}[A-Z]?)\s+(.+)$/u)
    if (!stock) fail(`score.items[${index}].stock 必須是「代號 名稱」：${item?.stock}`)
    const [, code, name] = stock
    if (seen.has(code)) fail(`score.items 重複代號 ${code}`)
    seen.add(code)
    if (!Object.hasOwn(VERDICT_CLASSES, item.verdict)) fail(`${code} 判定「${item.verdict}」不是四詞（大中／中／失準／平手）之一；資料待補先補齊再出卡`)
    const basis = item.return_basis
    let detail
    if (basis === PREVIOUS_CLOSE_RETURN_BASIS) detail = excessCopy(finite(item.excess_pp, `${code} excess_pp`))
    else if (Object.hasOwn(REVEAL_CLOCK_LABELS, basis)) detail = REVEAL_CLOCK_LABELS[basis]
    else fail(`${code} return_basis=${basis ?? '(missing)'} 不在白名單，不猜卡面時計`)
    return { code, name, slot: text(item.slot, `${code} slot`), verdict: item.verdict, basis, detail,
      returnPct: finite(item.published_return_pct, `${code} published_return_pct`) }
  })
  return { sourceEpisode, evaluation, price, rows }
}

function rosterView(cardData) {
  const ranking = cardData.ranking
  if (!Array.isArray(ranking)) fail('card-data.ranking 必須是陣列')
  const seen = new Set()
  const rows = ranking.map((row, index) => {
    const code = String(row?.code ?? '')
    // freeze-published-calls 只認四碼 q-code；名單本來就只收四碼普通股。
    if (!/^\d{4}$/u.test(code)) fail(`ranking[${index}].code 必須是四碼普通股代號：${code}`)
    if (seen.has(code)) fail(`ranking 重複代號 ${code}`)
    seen.add(code)
    if (![1, 2, 3, 4].includes(row.quadrant)) fail(`${code} quadrant 必須是 1–4`)
    if (index && row.quadrant < ranking[index - 1].quadrant) fail(`ranking 必須依象限 1→4 排序（hybrid authority 的 exact 順序），${code} 倒序`)
    return {
      code, quadrant: row.quadrant,
      name: text(row.name, `${code} name`), status: text(row.status, `${code} status`),
      market: text(row.market, `${code} market`), industry: text(row.industry, `${code} industry`),
      foreignLots: finite(row.foreign_lots, `${code} foreign_lots`), trustLots: finite(row.trust_lots, `${code} trust_lots`),
      returnPct: finite(row.adjusted_return_pct, `${code} adjusted_return_pct`),
    }
  })
  const counts = [1, 2, 3, 4].map((quadrant) => rows.filter((row) => row.quadrant === quadrant).length)
  return { rows, counts }
}

function q1View(cardData, counts, rowTotal) {
  const state = cardData.q1_research_issuance?.state
  const counted = COUNTED_Q1_STATES.includes(state)
  if (!counted && !HYBRID_PROCESS_TERMINAL_STATUSES.includes(state)) {
    fail(`q1_research_issuance.state=${state ?? '(missing)'}；只畫已發行（ISSUED／CASH）或已登記 terminal（${HYBRID_PROCESS_TERMINAL_STATUSES.join('／')}），未發行不是空手`)
  }
  const q1Listed = state === 'ISSUED' || state === 'OWNER_RULING_SCANNER_Q1'
  if (q1Listed && !counts[0]) fail(`Q1 ${state} 卻沒有第一象限個股`)
  if (!q1Listed && counts[0]) fail(`Q1 ${state} 不得有第一象限個股`)
  const authority = cardData.hybrid_selection_authority
  if (authority?.contract_version !== HYBRID_QUADRANT_SELECTION_CONTRACT) {
    fail(`hybrid_selection_authority.contract_version 必須是 ${HYBRID_QUADRANT_SELECTION_CONTRACT}`)
  }
  const bindings = authority.copy_bindings
  if (bindings?.cover_q1_count?.value !== counts[0] || bindings?.cover_non_q1_count?.value !== rowTotal - counts[0]) {
    fail(`copy_bindings 的 Q1／非 Q1 檔數 ${bindings?.cover_q1_count?.value}／${bindings?.cover_non_q1_count?.value} 與 ranking ${counts[0]}／${rowTotal - counts[0]} 不同`)
  }
  const advanceShare = finite(bindings?.cover_kicker?.value, 'copy_bindings.cover_kicker.value')
  if (advanceShare < 0 || advanceShare > 100) fail(`兩市上漲占比 ${advanceShare} 不在 0–100`)
  return { state, counted, advanceShare }
}

const top = (episodeNumber, asOf, page) => `<div class="top"><span class="brand">韭菜之聲 EP.${episodeNumber} · 下週族群表態</span><span class="pg">截至 ${dateStamp(asOf)} · ${page}/4</span></div>`

// cardData：本集 renderer 將寫出的 card-data 物件（draft）。
// revealWindows：上一集觀察窗與計價窗（同 definition-lock.evaluation_window／price_window），只供卡②顯示。
// closedDayNames：{ 'YYYY-MM-DD': '國慶日' } 只加休市名稱；休市日本身由 prediction_sessions 推得。
// revealCorrection：卡②頁腳的公開更正句（例：前集寫錯的更正），沒有就傳 null。
export function renderFridayCarouselHtml(cardData, { revealWindows, closedDayNames = {}, revealCorrection = null } = {}) {
  const episode = cardData?.episode
  if (typeof episode !== 'string' || !/^EP\d+$/u.test(episode)) fail(`card-data.episode 必須是 EP<N>：${episode}`)
  if (cardData.draft !== true || cardData.canonical_frozen_calls_sha256 !== null) {
    fail('只畫未升格草稿（draft=true、canonical_frozen_calls_sha256=null）；release 版由 prepare-friday-release 換 marker')
  }
  const draftedAt = cardData.dates?.drafted_at
  if (typeof draftedAt !== 'string' || Number.isNaN(Date.parse(draftedAt))) fail('dates.drafted_at 必須是出卡時間 ISO 字串')
  if (!Object.hasOwn(cardData, 'q4_disclosure')) fail('card-data 必須明寫 q4_disclosure（不揭露就寫 null），不靠漏欄位省略')
  const q4Copy = cardData.q4_disclosure === null ? null : text(cardData.q4_disclosure?.card_copy, 'q4_disclosure.card_copy')
  if (revealCorrection !== null) text(revealCorrection, 'revealCorrection')

  const week = forecastWeek(cardData.dates)
  const chipStart = isoDate(cardData.dates.actual_start, 'dates.actual_start')
  const priceStart = isoDate(cardData.dates.price_start, 'dates.price_start')
  // 晚發（EP60 補發）：觀察週開盤後才公開，本週只追蹤不計分；卡②依前週公開證明決定是正式回看還是留存名單試算。
  const late = cardData.late_issuance ?? null
  if (late) {
    isoDate(late.published_on, 'late_issuance.published_on')
    isoDate(late.original_on, 'late_issuance.original_on')
    if (!['owner_confirmed', 'retained_trial'].includes(late.reveal_mode)) fail('late_issuance.reveal_mode 只能是 owner_confirmed 或 retained_trial')
  }
  if (!(priceStart < chipStart && chipStart <= week.asOf)) fail(`已發生資料窗順序不合：週報酬基期 ${priceStart}、籌碼起點 ${chipStart}、截至 ${week.asOf}`)
  for (const [day, name] of Object.entries(closedDayNames ?? {})) {
    isoDate(day, 'closedDayNames key')
    text(name, `closedDayNames[${day}]`)
    if (!week.skipped.includes(day)) fail(`closedDayNames 標 ${day} 休市，但它在 prediction_sessions 內或不在預測週`)
  }
  const reveal = revealView(cardData, revealWindows, week.asOf)
  const roster = rosterView(cardData)
  const total = roster.rows.length
  const q1 = q1View(cardData, roster.counts, total)
  const episodeNumber = episode.slice(2)

  // ── 卡① 封面 ──
  const kicker = `週${zhWeekday(week.asOf)}兩市普通股${q1.advanceShare < 50 ? '僅' : ''} ${Number.isInteger(q1.advanceShare) ? q1.advanceShare : q1.advanceShare.toFixed(1)}% 上漲之後`
  const coverSub = q1.counted
    ? `下週 ${total} 檔，<span class="o">埋伏 ${roster.counts[0]} 檔</span>；<br>其餘 ${total - roster.counts[0]} 檔看發動與風險。`
    : `下週 ${total} 檔看發動與風險；<br><span class="o">埋伏格本週未發行</span>。`

  // ── 卡② 上週逐檔開獎 ──
  const counts = Object.fromEntries(Object.keys(VERDICT_CLASSES).map((label) => [label, reveal.rows.filter((row) => row.verdict === label).length]))
  const scoreStrip = Object.entries(counts).map(([label, count]) => `<div class="score-item"><span class="n ${VERDICT_CLASSES[label]}">${count}</span><span class="t">${label}</span></div>`).join('')
  const revealRows = reveal.rows.map((row) => `<tr data-call-count="1" data-stock-code="${row.code}" data-verdict="${VERDICT_CLASSES[row.verdict]}"><td>${escapeHtml(row.name)} ${row.code}<span class="mini">${escapeHtml(row.slot)}</span></td><td class="actual">${revealReturn(row.returnPct)}<span class="mini">${row.detail}</span></td><td class="verdict"><span class="pill p-${VERDICT_CLASSES[row.verdict]}">${row.verdict}</span></td></tr>`).join('\n')
  const clockGroups = [...new Set(reveal.rows.map((row) => row.basis))].map((basis) => ({ basis, rows: reveal.rows.filter((row) => row.basis === basis) }))
  const clockLines = clockGroups.map(({ basis, rows }) => basis === PREVIOUS_CLOSE_RETURN_BASIS
    ? `${clockGroups.length > 1 ? `其餘 ${rows.length} 檔` : `${rows.length} 檔`}：${dateStamp(reveal.price.start)} 收盤 → ${dateStamp(reveal.price.end)} 收盤`
    : `${rows.map((row) => escapeHtml(row.name)).join('、')}：${dateStamp(reveal.evaluation.start)} 開盤 → ${dateStamp(reveal.evaluation.end)} 收盤`)
  const correction = revealCorrection === null ? '' : `<span class="correction-note">${escapeHtml(revealCorrection)}</span>`

  // ── 卡③ 籌碼矩陣 ──
  const countNote = roster.counts.map((count, index) => `${GLYPHS[index]} ${index === 0 && !q1.counted ? '未發行' : `${count} 檔`}`).join('・')
  const countBand = roster.counts.map((count, index) => `${GLYPHS[index]} ${index === 0 && !q1.counted ? '未發行' : count}`).join(' · ')
  const tone = (value) => (value > 0 ? 'var(--orange)' : 'var(--gloss)')
  const matrixRows = roster.rows.map((row) => `<tr data-stock-code="${row.code}" data-scored="false"><td>${escapeHtml(row.name)} ${row.code}<span class="sub">${escapeHtml(row.industry)}・${escapeHtml(row.market)}</span></td><td style="color:${tone(row.foreignLots)}">${signedLots(row.foreignLots)}</td><td style="color:${tone(row.trustLots)}">${signedLots(row.trustLots)}</td><td style="color:${tone(row.returnPct)}">${signedPct(row.returnPct)}</td><td class="nature">${MATRIX_POSITIONS[row.quadrant - 1]}</td></tr>`).join('')

  // ── 卡④ 四象限（hybrid 公開順序：quad-label → h3 → q-stock；不渲染 .rule／.q-cash／.q-sig／.quad-take）──
  const quadrants = QUADRANT_LABELS.map((label, index) => {
    const stocks = roster.rows.filter((row) => row.quadrant === index + 1)
    // q-stock 內只放一層 q-head：freeze-published-calls 以 `</div></div>` 切出每一檔。
    const stockRows = stocks.map((row) => `<div class="q-stock" data-stock-code="${row.code}" data-source-status="${escapeHtml(row.status)}"><div class="q-head"><span><span class="q-name">${escapeHtml(row.name)}</span> <span class="q-code">${row.code}</span><span class="q-tag">${escapeHtml(row.status)}</span></span><span class="q-price" style="color:${row.returnPct >= 0 ? 'var(--orange)' : '#B9AE9C'}">${signedPct(row.returnPct)}</span></div></div>`).join('')
    const disclosure = index === 3 && stocks.length && q4Copy ? `<div class="q-disclosure">${escapeHtml(q4Copy)}</div>` : ''
    return `<article class="quad ${QUADRANT_CSS[index]}" data-quadrant="${index + 1}"><div class="quad-label"><span class="dot"></span>${label}</div><h3>${QUADRANT_TITLES[index]}</h3>${stockRows}${disclosure}</article>`
  }).join('')
  const rankingTitle = q1.counted ? `埋伏格 <span class="o">${roster.counts[0]} 檔</span>` : '埋伏格 <span class="o">本週未發行</span>'
  // 休市名稱可能很長（例：臺灣光復暨金門古寧頭大捷紀念日），每一項與結尾句各自不斷行，折行只落在項目之間。
  const closedLine = week.skipped.map((day) => `<span class="nowrap">${dateStamp(day)} ${closedDayNames?.[day] ? escapeHtml(closedDayNames[day]) : ''}休市</span>`).join('、')

  return `<!doctype html>
<html lang="zh-Hant" data-carousel-variant="core4" data-drafted-at="${draftedAt.slice(0, 10)}" ${DRAFT_MARKER}>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${episode} 下週族群表態</title>
<style>
@import url('https://fonts.googleapis.com/css2?family=Noto+Serif+TC:wght@700;900&family=Noto+Sans+TC:wght@500;700;900&display=swap');
@font-face{font-family:'Gloock';src:url('file:///home/chenkuichen/.claude/skills/canvas-design/canvas-fonts/Gloock-Regular.ttf')}
@font-face{font-family:'PlexMono';src:url('file:///home/chenkuichen/.claude/skills/canvas-design/canvas-fonts/IBMPlexMono-Regular.ttf')}
@font-face{font-family:'PlexMonoB';src:url('file:///home/chenkuichen/.claude/skills/canvas-design/canvas-fonts/IBMPlexMono-Bold.ttf')}
:root{--cream:#F4EEE1;--ink:#23201B;--orange:#F0501C;--micro:#A99A86;--gloss:#6F665B;--line:#D8CDBA;--grey:#8C8478}
*{margin:0;padding:0;box-sizing:border-box}html,body{min-width:1080px;background:var(--line)}body{font-family:'Noto Sans TC',sans-serif;padding:40px;display:flex;flex-wrap:wrap;gap:40px}
.card{width:1080px;height:1080px;overflow:hidden;position:relative;background:var(--cream);color:var(--ink)}.layer{height:100%;padding:64px 76px;position:relative;display:flex;flex-direction:column}
.top{height:30px;flex:none;display:flex;justify-content:space-between;align-items:baseline;gap:18px;position:relative;z-index:4;font-size:20px;font-weight:700;color:var(--gloss);letter-spacing:1.5px;white-space:nowrap}.top .brand{font-weight:900;color:var(--ink)}.top .pg{font-family:'PlexMonoB',monospace;font-size:20px;color:var(--orange);letter-spacing:.5px}
.wm{position:absolute;z-index:0;right:-4px;bottom:36px;font-family:'Noto Serif TC','Songti TC',serif;font-size:205px;font-weight:900;letter-spacing:16px;color:rgba(35,32,27,.045);pointer-events:none;white-space:nowrap}
.reveal-window{margin-top:6px;font-size:22px;font-weight:700;letter-spacing:1px;color:var(--gloss)}.cover-late{position:relative;z-index:3;flex:none;margin-bottom:14px;font-size:20px;font-weight:700;line-height:1.4;letter-spacing:1px;color:var(--gloss)}
.foot{height:50px;flex:none;margin-top:auto;padding-top:15px;border-top:1px solid rgba(169,154,134,.55);display:flex;justify-content:space-between;align-items:flex-start;gap:14px;position:relative;z-index:4;font-family:'PlexMono',monospace;font-size:18px;color:var(--micro);letter-spacing:.3px;white-space:nowrap}
.cover-body{position:relative;z-index:2;flex:1}.cover-kicker{margin-top:108px;font-size:34px;font-weight:900;letter-spacing:5px;color:var(--orange)}.cover-title{margin-top:22px;font-family:'Noto Serif TC','Songti TC',serif;font-size:140px;font-weight:900;line-height:1.1;letter-spacing:4px;color:var(--ink)}.cover-week{margin-top:27px;font-size:31px;font-weight:900;letter-spacing:2px;color:var(--gloss)}.cover-week .range{color:var(--orange)}.cover-sub{margin-top:37px;font-family:'Noto Serif TC','Songti TC',serif;font-size:43px;font-weight:700;line-height:1.52;letter-spacing:3px;color:#3A352D}.o{color:var(--orange)}
.inner-title{position:relative;z-index:2;margin-top:18px;font-family:'Noto Serif TC','Songti TC',serif;font-size:48px;font-weight:900;line-height:1.22;letter-spacing:8px}
.score{position:relative;z-index:2;display:flex;gap:24px;align-items:baseline;margin-top:20px}.score-item{display:flex;gap:7px;align-items:baseline;white-space:nowrap}.score-item .n{font-family:'Gloock',serif;font-size:48px;line-height:1}.score-item .n.big{color:var(--orange)}.score-item .n.miss{color:var(--grey)}.score-item .t{font-size:20px;font-weight:900;color:var(--gloss)}.strip-note{font-family:'Gloock',serif;font-size:27px;color:var(--orange)}
.open-table{position:relative;z-index:2;width:100%;border-collapse:collapse;margin-top:16px;table-layout:fixed}.open-table col:nth-child(1){width:44%}.open-table col:nth-child(2){width:56%}.open-table th{padding:0 5px 9px;border-bottom:2px solid var(--line);font-size:20px;font-weight:700;color:var(--gloss);text-align:left}.open-table th:last-child{text-align:right}.open-table td{padding:14px 5px;border-bottom:1px solid var(--line);vertical-align:middle;font-size:25px;font-weight:700;line-height:1.2}.open-table td.actual{font-weight:900}.open-table td.verdict{text-align:right}.mini{display:block;margin-top:4px;font-size:20px;font-weight:500;color:var(--gloss)}.pill{display:inline-block;min-width:76px;padding:5px 10px;border-radius:18px;text-align:center;font-size:22px;font-weight:900;letter-spacing:.5px}.p-big{background:var(--orange);color:var(--cream)}.p-hit{border:2px solid var(--orange);color:var(--orange)}.p-miss{background:var(--grey);color:var(--cream)}.p-tbd{border:2px solid var(--line);color:var(--gloss)}
.correction-note{font-size:19px;line-height:1.35;font-weight:700;color:#8C4A3B}
.open-table col:nth-child(1){width:34%}.open-table col:nth-child(2){width:47%}.open-table col:nth-child(3){width:19%}.reveal-foot{height:auto;display:block;white-space:normal;line-height:1.6;font-size:17px}.reveal-foot span{display:block}.open-table td{padding-top:18px;padding-bottom:18px}
.dark{background:var(--ink);color:var(--cream)}.dark .top .brand,.dark .inner-title{color:var(--cream)}.dark .wm{color:rgba(244,238,225,.05)}.inner-note{position:relative;z-index:2;margin-top:12px;font-size:20px;line-height:1.5;color:var(--gloss)}
.matrix{position:relative;z-index:2;width:100%;border-collapse:collapse;margin-top:26px;table-layout:fixed}.matrix col:nth-child(1){width:28%}.matrix col:nth-child(2),.matrix col:nth-child(3){width:17%}.matrix col:nth-child(4){width:16%}.matrix col:nth-child(5){width:22%}.matrix th{padding:0 4px 14px;border-bottom:2px solid var(--line);font-size:20px;color:var(--gloss);text-align:right}.matrix td{padding:19px 4px;border-bottom:1px solid var(--line);font-size:23px;font-weight:900;text-align:right}.matrix td:first-child,.matrix th:first-child{text-align:left}.matrix .sub{display:block;margin-top:6px;font-size:18px;font-weight:500;color:var(--gloss)}.matrix .nature{font-size:18px;line-height:1.3}
.dark .inner-title{font-size:46px;letter-spacing:7px}.register-note{position:relative;z-index:2;margin-top:12px;font-family:'PlexMono',monospace;font-size:20px;line-height:1.4;color:#B9AE9C}.quad-list{position:relative;z-index:2;margin-top:30px;display:grid;grid-template-columns:1fr 1fr;grid-template-rows:280px 280px;gap:26px 28px}.quad{height:280px;padding-left:18px;border-left:4px solid var(--orange)}.quad.gold{border-left-color:#C9A24B}.quad.grey{border-left-color:#B7AE9F}.quad.brown{border-left-color:#8C4A3B}.quad-label{display:flex;align-items:center;gap:8px;font-family:'PlexMonoB',monospace;font-size:15px;color:#B9AE9C;letter-spacing:.2px}.dot{width:10px;height:10px;flex:none;background:var(--orange)}.gold .dot{background:#C9A24B}.grey .dot{background:#B7AE9F}.brown .dot{background:#8C4A3B}.quad h3{margin-top:12px;font-family:'Noto Serif TC',serif;font-size:27px;line-height:1.3;letter-spacing:2px}.q-stock{padding:18px 0 13px;border-bottom:1px solid rgba(216,205,186,.2)}.q-stock:last-of-type{border-bottom:0}.q-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px}.q-name{font-family:'Noto Serif TC',serif;font-size:28px;font-weight:900;white-space:nowrap}.q-code{font-family:'PlexMono',monospace;font-size:13px;color:#B9AE9C}.q-price{font-family:'Gloock',serif;font-size:27px;white-space:nowrap;color:var(--cream)}.q-tag{display:inline-block;margin-left:6px;padding:2px 7px;border:1.5px solid #C9A24B;border-radius:12px;font-size:12px;font-weight:900;color:#C9A24B;white-space:nowrap}.q-disclosure{margin-top:14px;font-size:15px;font-weight:700;line-height:1.4;color:#B9AE9C}.dark .foot{border-top-color:rgba(216,205,186,.25)}.nowrap{white-space:nowrap}
/* 七、八檔保留四頁版型與字級，只收緊逐列留白，避免表格蓋住 footer。 */
.density-7 .open-table td{padding-top:14px;padding-bottom:14px}.density-8 .open-table td{padding-top:6px;padding-bottom:6px}
.density-7 .matrix td{padding-top:12px;padding-bottom:12px}.density-8 .matrix td{padding-top:4px;padding-bottom:4px}
</style></head><body data-subject="macro">
<section class="card" data-role="cover"><div class="layer">${top(episodeNumber, week.asOf, 1)}<div class="cover-body"><div class="cover-kicker">${kicker}</div><h1 class="cover-title">下週<br>誰先表態？</h1><div class="cover-week">下週＝<span class="range">${dateStamp(week.start)}–${dateStamp(week.end)}</span></div><p class="cover-sub">${coverSub}</p></div><div class="wm">表態</div>${late?.scoring === 'SCORED' ? `<p class="cover-late">名單依 ${dateStamp(week.asOf)} 收盤資料決定，照 ${dateStamp(week.start)}–${dateStamp(week.end)} 計分。</p>` : late ? `<p class="cover-late">EP${episodeNumber} 補發：原定 ${dateStamp(late.original_on)}，實際 ${dateStamp(late.published_on)} 公開。<br>沿用截至 ${dateStamp(week.asOf)} 的原始快照；觀察週已開始，本週僅追蹤、不計分。</p>` : cardData.cover_late_note ? `<p class="cover-late">${escapeHtml(text(cardData.cover_late_note, 'cover_late_note'))}</p>` : ''}<div class="foot"><span>觀念分享 · 非投資建議</span><span>四象限看位置，不是買進排序</span></div></div></section>
<section class="card${densityClass(reveal.rows.length)}" data-role="opening"><div class="layer">${top(episodeNumber, week.asOf, 2)}${late ? `<h2 class="inner-title">${reveal.sourceEpisode} ${late.reveal_mode === 'retained_trial' ? '留存名單' : `${reveal.rows.length} 檔，`}<span class="o">回看結果</span></h2><p class="reveal-window">觀察窗：${dateStamp(reveal.evaluation.start)}–${dateStamp(reveal.evaluation.end)}${late.reveal_mode === 'retained_trial' ? '｜依留存名單試算；公開紀錄未核，不列公開預測績效。' : ''}</p>` : `<h2 class="inner-title">上週 ${reveal.rows.length} 檔，<span class="o">這週對答案</span></h2>`}<div class="score">${late?.reveal_mode === 'retained_trial' ? '<div class="score-item"><span class="t">試算</span></div>' : ''}${scoreStrip}</div><table class="open-table"><colgroup><col><col><col></colgroup><thead><tr><th>${reveal.sourceEpisode} ${late ? '' : '上週'}判斷</th><th>${late ? '實際結果' : `${monthDay(reveal.evaluation.start)}–${monthDay(reveal.evaluation.end)} 本週實際`}</th><th>判定</th></tr></thead><tbody>${revealRows}</tbody></table><div class="wm">開獎</div><div class="foot reveal-foot">${correction}${clockLines.map((line) => `<span>${line}</span>`).join('')}<span>依原卡判定 · 漲跌幅已納入除權息</span></div></div></section>
<section class="card${densityClass(total)}" data-role="matrix"><div class="layer">${top(episodeNumber, week.asOf, 3)}<h2 class="inner-title">下週 <span class="o">${total} 檔</span>｜本週籌碼</h2><p class="inner-note">${countNote}｜以下為已發生資料<br>籌碼：${dateStamp(chipStart)}–${dateStamp(week.asOf)}<br>週報酬：${dateStamp(priceStart)}收盤–${dateStamp(week.asOf)}收盤</p><table class="matrix"><colgroup><col><col><col><col><col></colgroup><thead><tr><th>代表股</th><th>外資</th><th>投信</th><th>週報酬</th><th>位置</th></tr></thead><tbody>${matrixRows}</tbody></table><div class="wm">籌碼</div><div class="foot"><span>上市／上櫃普通股 · 單位：張</span><span>${countBand}</span></div></div></section>
<section class="card dark" data-role="quadrants"><div class="layer">${top(episodeNumber, week.asOf, 4)}<h2 class="inner-title">${rankingTitle}</h2>${late?.scoring === 'SCORED' ? `<p class="register-note">觀察週 ${dateStamp(week.start)}–${dateStamp(week.end)}，共 ${week.sessions.length} 個交易日｜下集逐檔回看。<br>${closedLine ? `${closedLine}｜` : ''}<span class="nowrap">格內漲跌：${dateStamp(priceStart)}收盤→${dateStamp(week.asOf)}收盤。</span></p>` : late ? `<p class="register-note">原觀察週 ${dateStamp(week.start)}–${dateStamp(week.end)}，${week.sessions.length} 個交易日；本次晚發僅追蹤。<br>${closedLine ? `${closedLine}｜` : ''}<span class="nowrap">格內漲跌：${dateStamp(priceStart)}收盤→${dateStamp(week.asOf)}收盤。</span></p>` : `<p class="register-note">觀察週 ${dateStamp(week.start)}–${dateStamp(week.end)}，共 ${week.sessions.length} 個交易日｜下集逐檔回看。<br>${closedLine ? `${closedLine}｜` : ''}<span class="nowrap">格內百分比為本週已發生報酬。</span></p>`}<div class="quad-list" id="quadrant-ranking">${quadrants}</div><div class="wm">表態</div><div class="foot"><span>下週 ${total} 檔 · 四象限觀察</span><span>觀念分享 · 非投資建議</span></div></div></section>
</body></html>
`
}
