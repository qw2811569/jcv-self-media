#!/usr/bin/env node
// 族群榜共用 renderer：卡面 identity、順序、報酬、topic 與 bar width 全部只讀 sector-board.json。

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'

import {
  cardDateLabel,
  episodeContext,
  outputDirectory,
  parseValueArgs,
  playwrightLaunchOptions,
  sha256,
} from './lib/episode-artifacts.mjs'
import { sectorCardTitle, tradingSessionDates } from './lib/sector-card-window.mjs'

const usage = [
  '用法：node tools/gen-sector-card.mjs --episode ep41',
  '      [--scan <sector-board.json>] [--out-dir <dir>]',
].join('\n')

let cli
let episode
let scanPath
try {
  cli = parseValueArgs(process.argv.slice(2), ['--episode', '--scan', '--out-dir'])
  if (!cli.episode) throw new Error('缺 --episode')
  episode = episodeContext(cli.episode)
  scanPath = cli.scan ? path.resolve(process.cwd(), cli.scan) : path.join(episode.dir, 'sector-board.json')
  if (!fs.existsSync(scanPath)) throw new Error(`找不到 canonical sector board：${scanPath}`)
} catch (error) {
  console.error(`${error.message}\n${usage}`)
  process.exit(2)
}

const scanRaw = fs.readFileSync(scanPath, 'utf8')
const scanHash = sha256(scanRaw)
const scan = JSON.parse(scanRaw)
const outDir = outputDirectory(cli['out-dir'], episode)

if (scan.schema_version !== 'sector-board/v1') {
  throw new Error(`schema_version 必須 sector-board/v1，實為 ${JSON.stringify(scan.schema_version)}`)
}
if (scan.episode !== episode.number) {
  throw new Error(`sector-board episode=${JSON.stringify(scan.episode)}，與 --episode ${episode.label} 不一致`)
}
if (!scan.window?.baseline_date || !scan.window?.as_of) throw new Error('sector-board 缺 window baseline_date / as_of')
const baselineLabel = cardDateLabel(scan.window.baseline_date)
const asOfLabel = cardDateLabel(scan.window.as_of)
const sessionDates = tradingSessionDates(scan.window)

const rows = Array.isArray(scan.rows) ? scan.rows : null
const board = scan.board
if (!rows || !board) throw new Error('sector-board 缺 rows / board')
if (!Array.isArray(board.strong_row_ids) || !Array.isArray(board.weak_row_ids)) {
  throw new Error('sector-board 缺 strong_row_ids / weak_row_ids')
}
if (!Array.isArray(board.leader_topic_ids) || !Array.isArray(board.claims) || board.claims.length === 0) {
  throw new Error('sector-board 缺 leader_topic_ids / claims')
}
const precision = board.display_precision
if (!Number.isInteger(precision) || precision < 0 || precision > 4) {
  throw new Error(`board.display_precision 不合法：${precision}`)
}

const rowMap = new Map()
for (const row of rows) {
  const id = row.security?.stock_id
  if (!id) throw new Error('rows 有列缺 security.stock_id')
  if (rowMap.has(id)) throw new Error(`rows 代號重複：${id}`)
  rowMap.set(id, row)
}
const ranked = rows
  .filter((row) => row.measures?.eligible && Number.isFinite(row.measures?.published_return_pct))
  .sort((left, right) => right.measures.published_return_pct - left.measures.published_return_pct)
const expectedStrong = ranked.slice(0, 7).map((row) => row.security.stock_id)
const expectedWeak = ranked.slice(-3).map((row) => row.security.stock_id)
const sameSequence = (left, right) => (
  left.length === right.length && left.every((value, index) => value === right[index])
)
if (!sameSequence(board.strong_row_ids, expectedStrong)) {
  throw new Error(
    `strong_row_ids 與 rows 重算不一致：宣告 ${board.strong_row_ids.join(',')}／` +
    `重算 ${expectedStrong.join(',')}`
  )
}
if (!sameSequence(board.weak_row_ids, expectedWeak)) {
  throw new Error(
    `weak_row_ids 與 rows 重算不一致：宣告 ${board.weak_row_ids.join(',')}／` +
    `重算 ${expectedWeak.join(',')}`
  )
}
const overlap = board.strong_row_ids.filter((id) => board.weak_row_ids.includes(id))
if (overlap.length) throw new Error(`strong / weak 顯示集合重疊：${overlap.join('、')}`)

function canonicalRow(id) {
  const row = rowMap.get(id)
  if (!row) throw new Error(`顯示列 ${id} 不在 rows`)
  if (!row.measures?.eligible || !Number.isFinite(row.measures?.published_return_pct)) {
    throw new Error(`顯示列 ${id} 不是 eligible return row`)
  }
  if (!row.security?.name || !row.security?.market || !row.memberships?.leader_topic_id) {
    throw new Error(`顯示列 ${id} 缺 name / market / leader_topic_id`)
  }
  return row
}

const strongRows = board.strong_row_ids.map(canonicalRow)
const weakRows = board.weak_row_ids.map(canonicalRow)
if (strongRows.length === 0 || weakRows.length === 0) throw new Error('strong / weak 顯示集合不得為空')

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;')
}

function signedParts(value) {
  return {
    sign: value >= 0 ? '+' : '−',
    magnitude: Math.abs(value).toFixed(precision),
  }
}

function withWidths(sourceRows) {
  const max = Math.max(...sourceRows.map((row) => Math.abs(row.measures.published_return_pct)))
  return sourceRows.map((row) => ({
    row,
    width: max === 0 ? 0 : Math.round((Math.abs(row.measures.published_return_pct) / max) * 1000) / 10,
  }))
}

function rowHtml(item, index, kind) {
  const row = item.row
  const value = row.measures.published_return_pct
  const signed = signedParts(value)
  const id = row.security.stock_id
  const name = row.security.name
  const topic = row.memberships.leader_topic_id
  const topicLabel = row.memberships.leader_topic_label ?? topic
  const marketPill = row.security.market === 'tpex' ? '<b>櫃</b>' : ''
  const numberLabel = kind === 'strong' ? String(index + 1).padStart(2, '0') : `W${index + 1}`
  return `    <div class="r${kind === 'weak' ? ' dn' : ''}" data-kind="${kind}" data-stock-id="${id}" data-return="${value.toFixed(precision)}" data-topic-id="${escapeHtml(topic)}"><span class="no">${numberLabel}</span><span class="nm">${escapeHtml(name)}</span><span class="tg">${marketPill}${escapeHtml(topicLabel)}</span><span class="bar"><i style="width:${item.width.toFixed(1)}%"></i></span><span class="pct"><s>${signed.sign}</s>${signed.magnitude}</span></div>`
}

const displayRows = [
  ...withWidths(strongRows).map((item, index) => rowHtml(item, index, 'strong')),
  ...withWidths(weakRows).map((item, index) => rowHtml(item, index, 'weak')),
].join('\n')

const primaryClaim = String(board.claims[0].text)
const leaderCount = board.leader_topic_ids.length
// 2026-07-30 用戶定案：**卡不再講族群結論**。
// 起因：表格是「個股報酬前七強＋後三弱」，footer 卻是「族群層門檻」（過門檻≥3檔 ∩ TOP40≥3 ∩ TOP20≥2），
// 兩種選法放同一張卡，EP41 出現 footer 宣告三個大類、表格只證明得了光電一個。
// 用戶原話：「下面就是族群，如果跟上面不同，那就是你們找資料找錯了」——資料沒錯，是卡把兩種視圖混在一起。
// 解法：卡只呈現它自己證明得了的東西（個股強弱），族群收斂整個留給口播。
const title = sectorCardTitle(scan.window)
const strongNames = strongRows.slice(0, 3).map((row) => row.security.name).join('、')
const weakNames = weakRows.map((row) => row.security.name).join('、')
// 大字＝**本集的一字定調**，不是寫死的「領／散」。
// 2026-07-29 用戶抓到：EP41 稿的定調字是「躲」（三天 −8.3%、1,510 檔下跌），
// 卡上卻還印「領」，卡與稿不同調。定調字是每集重新判斷的編輯決定（PLAYBOOK §3「每集重新判斷」），
// 寫死在 renderer 等於卡永遠只會講領軍或散。
// 來源：ep<N>/card-verdict.json 的 `verdict_char`（單一漢字）；沒有該檔才 fallback 回舊行為。
const verdictPath = path.join(episode.dir, 'card-verdict.json')
let quoteBig = leaderCount ? '領' : '散'
let verdictLine = ''
if (fs.existsSync(verdictPath)) {
  const v = JSON.parse(fs.readFileSync(verdictPath, 'utf8'))
  const ch = String(v.verdict_char ?? '').trim()
  if ([...ch].length !== 1) {
    throw new Error(`card-verdict.json 的 verdict_char 必須是單一漢字，收到「${ch}」`)
  }
  quoteBig = ch
  verdictLine = String(v.verdict_line ?? '').trim()
}
const leaderLabels = Array.isArray(board.leader_topic_labels)
  ? board.leader_topic_labels
  : board.leader_topic_ids
// 2026-07-29 用戶抓到兩個問題後改：
//   ① 舊版只印「領軍主題：A、B、C」，但卡上只放前 7 強，第 8 名以後的大類在卡上**看不到任何代表股**
//      （EP41 的建材營造第 13 名就是這樣，看卡的人查不到證據）。改成每個大類都附它最前面那一檔＋名次。
//   ② 舊版 footer 寫「canonical rows」，內部術語漏到卡面，觀眾看不懂。改白話。
const eligibleRanked = rows
  .filter((row) => row.measures?.eligible && Number.isFinite(row.measures?.published_return_pct))
  .sort((a, b) => b.measures.published_return_pct - a.measures.published_return_pct)
const topOfTopic = (topicId) => {
  const idx = eligibleRanked.findIndex((row) => row.memberships?.leader_topic_id === topicId)
  return idx === -1 ? null : { name: eligibleRanked[idx].security.name, rank: idx + 1 }
}
const leaderIdsForCard = Array.isArray(board.leader_topic_ids) ? board.leader_topic_ids : []
// 只標**卡上看不到的**大類。光電這種在 11 列裡已經有 5 檔的，再附一次代表股是重複，
// 還會把這行撐成兩行（2026-07-29 用戶抓）。看得到的就讓版面自己講。
const shownTopics = new Set([...strongRows, ...weakRows].map((r) => r.memberships?.leader_topic_id))
const leaderWithRep = leaderLabels.map((label, i) => {
  const topicId = leaderIdsForCard[i]
  if (shownTopics.has(topicId)) return label
  const rep = topOfTopic(topicId)
  return rep ? `${label}（${rep.name} 第 ${rep.rank}）` : label
})
// 前綴拿掉：主標已經是「N 個大類還站得住」，footer 再寫一次「還站得住的大類：」是同一句話講兩遍，
// 而且會把這行擠成兩行（2026-07-29 用戶連抓兩次）。
// 卡不再宣告族群結論（見上方 title 註解），footer 大字改成本集的定調句。
const quoteHeadline = verdictLine || '強勢股各自表現，不把零散漲停硬湊成族群。'
// 小字只留口徑。股名在表格 11 列與副標都已經有了，footer 再列一次是第三遍
// （用戶：「上面有點名個股，下面還點名」）。
const quoteBody = '排名只看全市場普通股，先扣掉成交量太小的，再依這段期間的漲跌排。'

const expectedDomRows = [...strongRows.map((row) => ({
  kind: 'strong',
  id: row.security.stock_id,
  value: row.measures.published_return_pct.toFixed(precision),
  topic: row.memberships.leader_topic_id,
})), ...weakRows.map((row) => ({
  kind: 'weak',
  id: row.security.stock_id,
  value: row.measures.published_return_pct.toFixed(precision),
  topic: row.memberships.leader_topic_id,
}))]

const localFontPath = path.join(os.homedir(), 'Library/Fonts/NotoSansTC-VariableFont_wght.ttf')
if (!fs.existsSync(localFontPath)) throw new Error(`缺本機字型：${localFontPath}`)
const localFontUrl = pathToFileURL(localFontPath).href

const html = `<!DOCTYPE html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="sector-board-sha256" content="${scanHash}"><style>
@import url('https://fonts.googleapis.com/css2?family=Noto+Serif+TC:wght@700;900&display=swap');
@font-face{font-family:'Noto Sans TC Local';src:url('${localFontUrl}') format('truetype');font-style:normal;font-weight:100 900;font-display:block}
@font-face{font-family:'Gloock';src:url('file:///Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/Gloock-Regular.ttf');}
@font-face{font-family:'PlexMono';src:url('file:///Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/IBMPlexMono-Regular.ttf');}
@font-face{font-family:'PlexMonoB';src:url('file:///Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/IBMPlexMono-Bold.ttf');}
:root{--cream:#F4EEE1;--ink:#23201B;--o:#F0501C;--micro:#A99A86;--line:#D8CDBA;--gloss:#6F665B;--gray:#C9BEAA;--track:#E4DACA;}
*{margin:0;padding:0;box-sizing:border-box}
body{background:#cfc8ba;font-family:"Noto Sans TC Local",sans-serif;padding:40px}
.card{width:1080px;height:1080px;background:var(--cream);color:var(--ink);position:relative;overflow:hidden;padding:52px 64px;display:flex;flex-direction:column}
.wm{position:absolute;left:0;right:0;top:46%;text-align:center;font-family:"Noto Serif TC",serif;font-weight:900;font-size:122px;letter-spacing:16px;text-indent:16px;color:rgba(35,32,27,.045);z-index:0}
.meta{display:flex;justify-content:space-between;align-items:baseline;font-family:'PlexMono',monospace;font-size:18px;color:var(--micro);letter-spacing:.5px;z-index:3}
.meta b{font-family:"Noto Sans TC Local";font-weight:900;color:var(--ink);letter-spacing:1px}
.chap{font-family:"Noto Serif TC","Songti TC",serif;font-weight:900;font-size:52px;letter-spacing:3px;margin-top:20px;z-index:3;display:flex;align-items:baseline;gap:16px;white-space:nowrap}
.chap .ix{color:var(--o);font-family:'PlexMono';font-size:31px;font-weight:400;letter-spacing:0}
.sub{font-family:"Noto Serif TC",serif;font-weight:700;font-size:23px;letter-spacing:.5px;color:var(--gloss);margin-top:10px;line-height:1.45;z-index:3}
.rank{margin-top:15px;z-index:3;display:flex;flex-direction:column;gap:1px}
.r{display:flex;align-items:center;height:47px}
.r .no{font-family:'PlexMono';font-size:18px;color:var(--micro);width:42px;flex:none;letter-spacing:.5px}
.r .nm{font-family:"Noto Serif TC","Songti TC",serif;font-weight:900;font-size:31px;letter-spacing:1px;width:210px;flex:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.r .tg{font-family:'PlexMono';font-size:16px;color:var(--micro);width:116px;flex:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.r .tg b{font-family:"Noto Sans TC Local";font-size:14px;color:var(--o);margin-right:4px}
.r .bar{flex:1;height:12px;background:var(--track);border-radius:7px;position:relative;margin:0 18px}
.r .bar i{position:absolute;left:0;top:0;bottom:0;border-radius:7px;background:var(--o)}
.r.dn .bar i{background:var(--gloss)}
.r .pct{font-family:'Gloock',serif;font-size:42px;color:var(--o);width:118px;flex:none;text-align:right;white-space:nowrap}
.r .pct s{font-size:23px;text-decoration:none;vertical-align:2px}
.r.dn .nm{color:var(--gloss)}.r.dn .pct{color:var(--gloss)}
.quote{margin-top:auto;display:flex;align-items:flex-start;gap:20px;z-index:3;padding-top:10px}
.quote .big{font-family:"Noto Serif TC","Songti TC",serif;font-weight:900;font-size:96px;line-height:.82;color:var(--o);flex:none}
.quote .qx .h{font-family:"Noto Serif TC",serif;font-weight:700;font-size:27px;letter-spacing:1px}
.quote .qx .p{font-family:'PlexMono';font-size:16px;color:var(--gloss);line-height:1.45;margin-top:6px;letter-spacing:.1px}
.foot{margin-top:8px;padding-top:8px;border-top:1px solid var(--line);display:grid;grid-template-columns:minmax(0,1fr) auto;grid-template-rows:auto auto;align-items:center;font-family:'PlexMono';font-size:13px;color:var(--micro);letter-spacing:.1px;z-index:3;column-gap:16px;row-gap:5px}
.foot span{white-space:nowrap}.foot .legend{grid-column:1;grid-row:1}.foot .scope{grid-column:2;grid-row:1}.foot .disclaimer{grid-column:1;grid-row:2}.foot .source{grid-column:2;grid-row:2}.foot b{font-family:'PlexMonoB';color:var(--gloss)}
</style></head><body>
<div class="card" id="card" data-episode="${episode.label}" data-source-sha256="${scanHash}"><div class="wm">韭菜之聲</div>
  <div class="meta"><span><b>韭菜之聲</b> ${episode.label}</span><span>本週個股強弱榜 · 截至 <b style="font-family:'PlexMonoB';color:var(--ink)">${asOfLabel}</b></span></div>
  <div class="chap" data-trading-days="${sessionDates.length}"><span class="ix">①</span> ${escapeHtml(title)}</div>
  <div class="sub" data-claim="${escapeHtml(primaryClaim)}">價格前段 ${escapeHtml(strongNames)}，壓力端 ${escapeHtml(weakNames)}。</div>
  <div class="rank">
${displayRows}
  </div>
  <div class="quote"><div class="big">${quoteBig}</div><div class="qx"><div class="h">${escapeHtml(quoteHeadline)}</div><div class="p">${escapeHtml(quoteBody)}</div></div></div>
  <div class="foot"><span class="legend">橘＝強勢列 · 灰＝壓力列 ·「櫃」＝上櫃</span><span class="scope">全市場普通股 · 流動性門檻後排名</span><span class="disclaimer">觀念分享 · 非投資建議</span><span class="source">收盤價 ${baselineLabel}→${asOfLabel} · 資料 <b>TWSE / TPEx</b></span></div>
</div>
</body></html>`

// ── 弱勢 bar 的對比下限（2026-08-06 立）────────────────────────────────────
//
// 為什麼有這條：弱勢 bar 的寬度是 |報酬|/該組最大值，所以跌最慘的那檔寬度＝100%。
// 舊版填色用 --gray #C9BEAA，對軌道 --track #E4DACA 的亮度對比只有 1.33:1，
// 兩個都是米灰 — 填滿 100% 的時候整條長得跟空軌道一樣。
// 結果是**跌最多的看起來最沒事**，視覺編碼對讀者是反的。
// EP41 沒被發現，是因為那集三檔壓力股都是 −26.9~−27.0、三條都接近 100%，
// 一起看起來空的，差異倒過來也看不出來。EP43 竣邦-KY −26.9(100%) 配
// 和泰車 −8.8(32.7%) 才把它照出來。
//
// 門檻只管弱勢 bar。強勢橘 --o #F0501C 對軌道是 2.59:1，低於 3.0 但**明文豁免**：
// 它的可辨識性來自色相（橘 vs 米）不是亮度，且 §4.5 A 色票鎖死不得改。
// 豁免寫在這裡，不是靜默略過。
const BAR_MIN_CONTRAST = 3.0

const relativeLuminance = (hex) => {
  const h = hex.replace('#', '')
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
  const lin = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}
const contrastRatio = (a, b) => {
  const [la, lb] = [relativeLuminance(a), relativeLuminance(b)]
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

// 斷言綁的是**實際輸出的那份 CSS**，不是另外抄一份常數。
// 只驗常數的話，有人改了 CSS 卻沒改常數就會靜默通過 — 那是量錯東西。
function assertWeakBarContrast(cssSource) {
  const tokens = Object.fromEntries(
    [...cssSource.matchAll(/--([a-z]+):(#[0-9A-Fa-f]{6})/g)].map((m) => [m[1], m[2]]),
  )
  const weakFillVar = cssSource.match(/\.r\.dn \.bar i\{background:var\(--([a-z]+)\)\}/)?.[1]
  const trackVar = cssSource.match(/\.r \.bar\{[^}]*background:var\(--([a-z]+)\)/)?.[1]
  if (!weakFillVar || !trackVar) {
    throw new Error('對比斷言找不到弱勢 bar 或軌道的填色宣告 — CSS 結構改過就要同步改這條斷言，不得讓它靜默失效')
  }
  const [fill, track] = [tokens[weakFillVar], tokens[trackVar]]
  if (!fill || !track) throw new Error(`對比斷言解不出色票：--${weakFillVar}／--${trackVar}`)
  const ratio = contrastRatio(fill, track)
  if (ratio < BAR_MIN_CONTRAST) {
    throw new Error(
      `弱勢 bar 對比 ${ratio.toFixed(2)}:1 低於門檻 ${BAR_MIN_CONTRAST}:1`
      + `（填色 --${weakFillVar} ${fill}／軌道 --${trackVar} ${track}）。`
      + '寬度 100% 的那一列會看起來像空軌道，跌最多的反而最沒事。',
    )
  }
  return { fill_var: weakFillVar, fill, track_var: trackVar, track, ratio: Math.round(ratio * 100) / 100 }
}

async function renderCard(htmlPath, imagePath) {
  fs.mkdirSync(outDir, { recursive: true })
  fs.writeFileSync(htmlPath, html)
  const browser = await chromium.launch(playwrightLaunchOptions(chromium))
  try {
    const page = await browser.newPage({
      deviceScaleFactor: 2,
      viewport: { width: 1280, height: 1900 },
    })
    await page.goto(pathToFileURL(htmlPath).href, { waitUntil: 'networkidle' })
    await page.evaluate(async () => {
      await document.fonts.load('900 52px "Noto Serif TC"')
      await document.fonts.load('900 31px "Noto Serif TC"')
      await document.fonts.ready
    })
    await page.waitForTimeout(700)
    const check = await page.evaluate(({ expected, expectedHash, expectedClaim }) => {
      const card = document.querySelector('.card')
      const rank = card?.querySelector('.rank')
      const foot = card?.querySelector('.foot')
      if (!card || !rank || !foot) throw new Error('missing card/rank/foot')
      if (card.getAttribute('data-source-sha256') !== expectedHash) {
        throw new Error('source sha mismatch')
      }
      if (card.querySelector('.sub')?.getAttribute('data-claim') !== expectedClaim) {
        throw new Error('claim mismatch')
      }
      const rendered = [...rank.querySelectorAll('.r')].map((row) => ({
        kind: row.getAttribute('data-kind'),
        id: row.getAttribute('data-stock-id'),
        value: row.getAttribute('data-return'),
        topic: row.getAttribute('data-topic-id'),
      }))
      if (JSON.stringify(rendered) !== JSON.stringify(expected)) {
        throw new Error(`DOM rows != canonical rows: ${JSON.stringify(rendered)}`)
      }

      const badDates = []
      const dateMatches = [...card.textContent.matchAll(/(\d{4}-\d{2}-\d{2})\(([A-Za-z]{3})\)/g)]
      for (const match of dateMatches) {
        const real = new Date(`${match[1]}T12:00:00+08:00`).toLocaleDateString(
          'en-US',
          { weekday: 'short', timeZone: 'Asia/Taipei' },
        )
        if (real !== match[2]) badDates.push(`${match[0]} 實為 ${real}`)
      }
      if (dateMatches.length === 0) throw new Error('no complete date weekday labels')

      const cardRect = card.getBoundingClientRect()
      const footRect = foot.getBoundingClientRect()
      const outOfBounds = [...card.querySelectorAll('.meta,.chap,.sub,.r,.quote,.foot')]
        .filter((element) => {
          const rect = element.getBoundingClientRect()
          return (
            rect.left < cardRect.left ||
            rect.right > cardRect.right ||
            rect.top < cardRect.top ||
            rect.bottom > cardRect.bottom
          )
        })
        .map((element) => element.className)
      return {
        card_height: cardRect.height,
        rows: rendered.length,
        strong_rows: rendered.filter((row) => row.kind === 'strong').length,
        weak_rows: rendered.filter((row) => row.kind === 'weak').length,
        date_labels_checked: dateMatches.length,
        foot_bottom_gap: cardRect.bottom - footRect.bottom,
        bad_dates: badDates,
        out_of_bounds: outOfBounds,
      }
    }, {
      expected: expectedDomRows,
      expectedHash: scanHash,
      expectedClaim: primaryClaim,
    })
    if (
      check.card_height !== 1080 ||
      check.foot_bottom_gap < 0 ||
      check.bad_dates.length ||
      check.out_of_bounds.length
    ) {
      throw new Error(`layout check failed: ${JSON.stringify(check)}`)
    }
    const card = await page.$('.card')
    if (!card) throw new Error('missing .card')
    await card.screenshot({ path: imagePath, type: 'jpeg', quality: 95 })
    return check
  } finally {
    await browser.close()
  }
}

const htmlPath = path.join(outDir, `${episode.label}-本週個股強弱榜-${scan.window.as_of}.html`)
const imagePath = path.join(outDir, `${episode.label}-本週個股強弱榜-${scan.window.as_of}.jpg`)
// 出圖前先擋：對比不過就不該產出一張「跌最多看起來最沒事」的卡。
const barContrast = assertWeakBarContrast(html)
const check = await renderCard(htmlPath, imagePath)

console.log(JSON.stringify({
  episode: episode.label,
  source: scanPath,
  source_sha256: scanHash,
  window: {
    baseline: baselineLabel,
    as_of: asOfLabel,
  },
  canonical_rows: expectedDomRows,
  bar_contrast: barContrast,
  claims: board.claims,
  wrote: [htmlPath, imagePath],
  check,
}, null, 2))
