#!/usr/bin/env node
// 每週對帳單共用 renderer。資料、集號、截止日與輸出路徑全部由 episode JSON 解出。

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'

import {
  addCalendarDays,
  cardDateLabel,
  dateLabel,
  episodeContext,
  loadScorecardData,
  parseValueArgs,
  playwrightLaunchOptions,
  weeklyScorecardOutputDirectory,
} from './lib/episode-artifacts.mjs'
import {
  assertHeaderFits,
  assertNoInternalTrackingStatusCopy,
  layoutHeadroom,
  statusLabel,
  weekWindowLabel as buildWeekWindowLabel,
} from './lib/scorecard-render.mjs'
import { sourceTag } from './lib/scorecard-sources.mjs'
import {
  correctionSuppressionNotice,
  resolveCorrectionDisplay,
} from './lib/correction-display-decisions.mjs'

const usage = [
  '用法：node tools/gen-weekly-scorecard.mjs --episode ep41',
  '      [--end YYYY-MM-DD] [--data-dir <dir>] [--out-dir <dir>] [--font <ttf>]',
].join('\n')

let cli
let episode
let artifact
try {
  cli = parseValueArgs(
    process.argv.slice(2),
    ['--episode', '--end', '--data-dir', '--out-dir', '--font']
  )
  if (!cli.episode) throw new Error('缺 --episode')
  episode = episodeContext(cli.episode)
  const dataDir = cli['data-dir'] ? path.resolve(process.cwd(), cli['data-dir']) : episode.dir
  if (!fs.existsSync(dataDir)) throw new Error(`找不到 data dir：${dataDir}`)
  artifact = loadScorecardData({ ...episode, dir: dataDir }, cli.end)
} catch (error) {
  console.error(`${error.message}\n${usage}`)
  process.exit(2)
}

const data = artifact.data
const outDir = weeklyScorecardOutputDirectory(cli['out-dir'], episode)
const htmlPath = path.join(outDir, `${episode.label}-每週對帳單-${data.window.end}.html`)
const imagePath = path.join(outDir, `${episode.label}-每週對帳單-${data.window.end}.jpg`)
const localFontPath = path.resolve(cli.font ?? path.join(os.homedir(), 'Library/Fonts/NotoSansTC-VariableFont_wght.ttf'))
if (!fs.existsSync(localFontPath)) throw new Error(`缺本機字型：${localFontPath}`)
const localFontUrl = pathToFileURL(localFontPath).href

if (!data.universe || typeof data.universe.version !== 'string' || data.universe.version.trim() === '') {
  throw new Error('資料沒有釘住 universe.version，不得 render')
}
if (!Number.isInteger(data.universe.count) || data.universe.count <= 0) {
  throw new Error(`資料沒有合法 universe.count：${JSON.stringify(data.universe)}`)
}
if (!Array.isArray(data.rows) || data.rows.length !== data.universe.count) {
  throw new Error(`active rows=${data.rows?.length ?? 'missing'}，與 universe.count=${data.universe.count} 不一致`)
}
if (data.window.end_label !== dateLabel(data.window.end)) {
  throw new Error(`window.end_label 錯誤：${JSON.stringify(data.window.end_label)}，應為 ${dateLabel(data.window.end)}`)
}
if (data.window.week_start_label !== dateLabel(data.window.week_start)) {
  throw new Error(
    `window.week_start_label 錯誤：${JSON.stringify(data.window.week_start_label)}，` +
    `應為 ${dateLabel(data.window.week_start)}`
  )
}

const allRows = data.rows
const exitedRows = data.exited_this_week == null ? [] : data.exited_this_week
if (!Array.isArray(exitedRows)) throw new Error('exited_this_week 必須是 array')
const disclosureCorrections = data.disclosure?.corrections ?? []
const correctionDisplay = resolveCorrectionDisplay({
  artifactDir: path.dirname(artifact.path),
  episodeLabel: episode.label,
  corrections: disclosureCorrections,
})
const visibleDisclosureCorrections = correctionDisplay.visibleCorrections
const suppressedDisclosureCorrections = correctionDisplay.suppressedCorrections
if (
  data.universe.exited_count != null &&
  data.universe.exited_count !== exitedRows.length
) {
  throw new Error(`universe.exited_count=${data.universe.exited_count}，但 exited_this_week=${exitedRows.length}`)
}

const activeCodes = allRows.map((row) => row.code)
const exitedCodes = exitedRows.map((row) => row.code)
if (new Set(activeCodes).size !== activeCodes.length) throw new Error('active rows 代碼重複')
if (new Set(exitedCodes).size !== exitedCodes.length) throw new Error('exited_this_week 代碼重複')
const activeExitOverlap = activeCodes.filter((code) => exitedCodes.includes(code))
if (activeExitOverlap.length) throw new Error(`active / exited_this_week 重疊：${activeExitOverlap.join('、')}`)

const C = {
  cream: '#F4EEE1',
  ink: '#23201B',
  orange: '#F0501C',
  micro: '#A99A86',
  gloss: '#6F665B',
  line: '#D8CDBA',
  down: '#9A8F7E',
}

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;')
}

function visibleDisclosureCorrectionText(correction) {
  const text = correction.display_text ?? correction.text
  return text.replace(/\b20\d{2}-\d{2}-\d{2}\b/g, (date) => dateLabel(date))
}

function pct(value, digits = 2) {
  if (value === 0) return (0).toFixed(digits)
  return `${value >= 0 ? '+' : '−'}${Math.abs(value).toFixed(digits)}`
}

function retHtml(value, type) {
  const direction = value > 0 ? 'up' : value < 0 ? 'down' : 'flat'
  return `<div class="metric ${type}"><span class="mlabel">${type === 'cum' ? '累計' : '本週'}</span><span class="ret ${direction}" data-value="${value.toFixed(2)}">${pct(value)}<small>%</small></span></div>`
}

function statusLabelOf(row) {
  try {
    return statusLabel(row.status_label)
  } catch (error) {
    throw new Error(`${row.code} ${error.message}`)
  }
}

function statusHtml(row) {
  const label = statusLabelOf(row)
  if (!label) return ''
  return `<span class="status ${String(row.status_label).toLowerCase()}">${escapeHtml(label)}</span>`
}

function markerHtml(marker) {
  if (marker === '持倉') return '<span class="marker hold">持倉</span>'
  if (marker === '已下車') return '<span class="marker exit">已下車</span>'
  return ''
}

function sourceTagOf(row) {
  // 舊 snapshot 沒這個 additive 欄位：維持歷史重 render 的原貌，不從 source 字串偷偷推。
  if (row.source_memberships == null) return ''
  return sourceTag(row.source_memberships)
}

function sourceTagHtml(row) {
  const label = sourceTagOf(row)
  return label ? `<span class="source-tag">${escapeHtml(label)}</span>` : ''
}

function eventHtml(row) {
  if (!Array.isArray(row.weekly?.events)) throw new Error(`${row.code} 缺 weekly.events array`)
  for (const event of row.weekly.events) {
    if (event.date_label !== dateLabel(event.date)) {
      throw new Error(`${row.code} event date_label 錯誤：${event.date_label}`)
    }
  }
  // 公司行動仍留在 JSON 與報酬驗證；公開卡統一由抬頭「除權息還原」交代口徑，
  // 不在個股列重複放一行小字。
  return ''
}

function rowHtml(row) {
  const cumulative = row.cumulative?.display_return_pct
  const weekly = row.weekly?.display_return_pct
  if (!Number.isFinite(cumulative) || !Number.isFinite(weekly)) {
    throw new Error(`${row.code} 缺合法 cumulative / weekly display return`)
  }
  const sourceTagLabel = sourceTagOf(row)
  const publicEventHtml = eventHtml(row)
  return `<div class="tr${publicEventHtml ? ' has-event' : ''}" data-code="${row.code}" data-cum="${cumulative.toFixed(2)}" data-week="${weekly.toFixed(2)}" data-source-tag="${escapeHtml(sourceTagLabel)}">
  <div class="stock">
    <div class="stock-main"><span class="name">${escapeHtml(row.name)}</span><span class="code">${row.code}</span>${sourceTagHtml(row)}${statusHtml(row)}${markerHtml(row.discipline_marker)}</div>
    ${publicEventHtml}
  </div>
  <div class="metrics">${retHtml(cumulative, 'cum')}${retHtml(weekly, 'week')}</div>
</div>`
}

const groupMap = new Map()
for (const row of allRows) {
  if (!row.group?.key || !row.group?.title || !row.group?.post_date || !row.group?.source_label) {
    throw new Error(`${row.code} 缺完整 group metadata`)
  }
  if (!groupMap.has(row.group.key)) groupMap.set(row.group.key, { ...row.group, rows: [] })
  const group = groupMap.get(row.group.key)
  if (
    group.title !== row.group.title ||
    group.post_date !== row.group.post_date ||
    group.source_label !== row.group.source_label
  ) {
    throw new Error(`群組 ${row.group.key} metadata 在 rows 間不一致`)
  }
  group.rows.push(row)
}
const preferredGroupOrder = ['a-grade', 'overlap', 'guc-chain']
const groups = [...groupMap.values()].sort((left, right) => {
  const leftIndex = preferredGroupOrder.indexOf(left.key)
  const rightIndex = preferredGroupOrder.indexOf(right.key)
  if (leftIndex === -1 && rightIndex === -1) return 0
  if (leftIndex === -1) return 1
  if (rightIndex === -1) return -1
  return leftIndex - rightIndex
})
if (groups.length === 0) throw new Error('卡面沒有群組')

const cumulativeUp = allRows.filter((row) => row.cumulative.display_return_pct > 0).length
const weeklyUp = allRows.filter((row) => row.weekly.display_return_pct > 0).length
const cumulativeDown = allRows.filter((row) => row.cumulative.display_return_pct < 0).length
const weeklyDown = allRows.filter((row) => row.weekly.display_return_pct < 0).length
const cumulativeFlat = allRows.length - cumulativeUp - cumulativeDown
const weeklyFlat = allRows.length - weeklyUp - weeklyDown
const countLabel = (up, down, flat) => `${up} 紅 ${down} 綠${flat ? ` ${flat} 平` : ''}`
const best = [...allRows].sort((left, right) => right.cumulative.display_return_pct - left.cumulative.display_return_pct)[0]
const worst = [...allRows].sort((left, right) => left.cumulative.display_return_pct - right.cumulative.display_return_pct)[0]

// 本週窗口（抬頭那行）。固定補零成 MM/DD，寬度才不會隨月份跳動——抬頭是 white-space:nowrap，
// 只剩 23px 餘裕（960px 可用、實測 937px），變寬就會被 .card 的 overflow:hidden 靜默裁掉。
// 所以 render QA 的 out-of-bounds 清單一定要含 .eb，別把這行拿掉。
const weekWindowLabel = buildWeekWindowLabel(data.window)
const nextCheckpointLabel = cardDateLabel(addCalendarDays(data.window.end, 7))

const groupsHtml = groups.map((group) => `<section class="grp">
  <div class="gh"><span class="gt">${escapeHtml(group.title)}</span><span class="gp">貼文 ${cardDateLabel(group.post_date)}</span></div>
  <div class="gsrc">${escapeHtml(group.source_label)}</div>
  ${group.rows.map(rowHtml).join('')}
</section>`).join('')

const disclosureCorrectionsHtml = visibleDisclosureCorrections.map((correction) => (
  `<div class="correction" data-disclosure-correction="${escapeHtml(correction.event_id)}">${escapeHtml(visibleDisclosureCorrectionText(correction))}</div>`
)).join('')

const exitedHtml = exitedRows.length ? `<section class="settled">
  <div class="sh"><span>本期結算退出</span><small>不混入 active ${allRows.length} 檔分母</small></div>
  ${exitedRows.map((row) => {
    if (!/^\d{4,5}$/.test(String(row.code)) || !Number.isFinite(row.final_return_pct)) {
      throw new Error(`exited row 不合法：${JSON.stringify(row)}`)
    }
    const storedSettledLabel = row.settled_on_label ?? dateLabel(row.settled_on)
    if (storedSettledLabel !== dateLabel(row.settled_on)) {
      throw new Error(`${row.code} settled_on_label 錯誤：${storedSettledLabel}`)
    }
    const reason = String(row.removal_summary ?? '').trim()
    const reasonHtml = reason ? `<div class="srw">${escapeHtml(reason)}</div>` : ''
    return `<div class="sr" data-exited-code="${row.code}" data-final-return="${row.final_return_pct.toFixed(2)}"><span><b>${escapeHtml(row.name)}</b> ${row.code}</span><span>${cardDateLabel(row.settled_on)} 結算</span><strong class="${row.final_return_pct >= 0 ? 'up' : 'down'}">${pct(row.final_return_pct)}%</strong></div>${reasonHtml}`
  }).join('')}
</section>` : ''

const html = `<!DOCTYPE html><html lang="zh-Hant"><head><meta charset="utf-8"><style>
@font-face{font-family:"Noto Sans TC Local";src:url('${localFontUrl}') format('truetype');font-style:normal;font-weight:100 900;font-display:block}
*{margin:0;padding:0;box-sizing:border-box}
body{background:#cfc8ba;font-family:"Noto Sans TC Local","PingFang TC",sans-serif;padding:40px}
.card{width:1080px;height:1920px;background:${C.cream};color:${C.ink};position:relative;overflow:hidden}
.layer{padding:250px 60px;height:100%;display:flex;flex-direction:column;position:relative;z-index:2}
.wm{position:absolute;left:0;right:0;top:47%;text-align:center;font-weight:900;font-size:146px;letter-spacing:14px;text-indent:14px;color:rgba(35,32,27,.045);z-index:0}
.eb{font-weight:900;font-size:19px;color:${C.orange};letter-spacing:.35px;line-height:1.45;white-space:nowrap}
.eb .asof{display:inline-block;font-size:32px;color:${C.ink};line-height:1.3;margin-bottom:6px}
.title{font-weight:900;font-size:96px;letter-spacing:2px;line-height:1;margin-top:7px;padding-left:20px;border-left:12px solid ${C.orange}}
.summary{font-weight:900;font-size:25px;color:${C.gloss};letter-spacing:0;margin-top:14px;line-height:1.25}
.summary-values,.summary-ext{display:block;white-space:nowrap}
.summary b{color:${C.orange}}
.correction{font-weight:800;font-size:15px;color:${C.gloss};line-height:1.35;margin-top:7px;padding:6px 9px;border-left:4px solid ${C.orange};background:rgba(216,205,186,.22)}
.hr{height:4px;background:${C.orange};margin:15px 0 2px}
.grp{margin-top:15px}
.gh{display:flex;align-items:baseline;gap:12px;padding-left:13px;border-left:7px solid ${C.orange}}
.gt{font-weight:900;font-size:38px;letter-spacing:.5px}
.gp{font-weight:700;font-size:15px;color:${C.gloss};letter-spacing:.2px}
.gsrc{font-weight:500;font-size:16px;color:${C.micro};letter-spacing:.3px;margin:5px 0 2px 20px}
.tr{min-height:80px;display:flex;align-items:center;justify-content:space-between;gap:14px;padding:4px 3px;border-bottom:1px solid ${C.line}}
.stock{min-width:0;flex:1}
.stock-main{display:flex;align-items:center;gap:8px;min-width:0}
.name{font-weight:900;font-size:38px;line-height:1.1;letter-spacing:.5px;white-space:nowrap}
.code{font-weight:500;font-size:17px;color:${C.micro};letter-spacing:.4px}
.marker,.source-tag{font-weight:900;font-size:14px;line-height:1;border-radius:6px;padding:5px 8px;letter-spacing:.4px;white-space:nowrap}
.source-tag{color:${C.gloss};background:rgba(216,205,186,.28);border:1.4px solid ${C.line}}
.marker.hold{font-weight:700;color:${C.gloss};border:1.4px solid ${C.line}}
.marker.exit{color:${C.orange};border:1.6px solid ${C.orange}}
.metrics{width:390px;display:grid;grid-template-columns:1fr 1fr;gap:18px;align-items:center}
.metric{display:grid;grid-template-columns:42px 1fr;align-items:baseline;column-gap:4px;text-align:right}
.mlabel{font-weight:700;font-size:14px;color:${C.micro};letter-spacing:.5px}
.ret{font-weight:900;font-size:38px;line-height:.95;letter-spacing:-.6px;white-space:nowrap}
.ret small{font-size:21px;margin-left:1px}.ret.up,.sr strong.up{color:${C.orange}}.ret.down,.sr strong.down{color:${C.down}}.ret.flat{color:${C.gloss}}
.metric.week .ret{font-size:32px}.metric.week .ret small{font-size:19px}
.settled{margin-top:13px;border:1px solid ${C.line};padding:9px 13px}
.sh{display:flex;justify-content:space-between;align-items:baseline;font-weight:900;color:${C.orange};font-size:18px}
.sh small{font-weight:600;color:${C.micro};font-size:12px}
.sr{display:grid;grid-template-columns:1fr auto 115px;gap:12px;align-items:center;margin-top:5px;color:${C.gloss};font-size:13px}
.sr b{color:${C.ink};font-size:17px}.sr strong{text-align:right;font-size:18px}
.srw{color:${C.micro};font-size:13px;line-height:1.35;margin-top:3px}
.se{margin-top:5px;color:${C.micro};font-weight:700;font-size:15px;line-height:1.35}
.legend{margin-top:auto;padding-top:10px;border-top:1px solid ${C.line};text-align:center}
.checkpoint{font-weight:900;font-size:16px;color:${C.orange};line-height:1.35;margin-bottom:4px}
.discipline{font-weight:900;font-size:17px;color:${C.ink};line-height:1.35}
.discipline b{color:${C.orange}}
.lg1{font-weight:700;font-size:16px;color:${C.gloss};line-height:1.35;margin-top:4px}
.lg2{font-weight:500;font-size:13px;color:${C.micro};letter-spacing:.3px;margin-top:4px;line-height:1.35}
</style></head><body>
<div class="card" data-role="weekly_scorecard" data-episode="${episode.label}" data-source="${escapeHtml(artifact.name)}" data-empty-exit-policy="omit"><div class="layer">
  <div class="eb" data-week-window="${data.window.week_start}/${data.window.end}"><strong class="asof">截至 ${cardDateLabel(data.window.end)}</strong><br>隔日開盤起算 ｜ 重複點名只算最早那次 ｜ 除權息還原 ｜ 本週 ${weekWindowLabel}</div>
  <div class="title">每週對帳單</div>
  <div class="summary"><span class="summary-values"><b>累計 ${countLabel(cumulativeUp, cumulativeDown, cumulativeFlat)}</b> · 本週 ${countLabel(weeklyUp, weeklyDown, weeklyFlat)}</span><span class="summary-ext">累計最強 ${escapeHtml(best.name)} ${pct(best.cumulative.display_return_pct)} · 累計最弱 ${escapeHtml(worst.name)} ${pct(worst.cumulative.display_return_pct)}</span></div>
  ${disclosureCorrectionsHtml}
  <div class="hr"></div>
  ${groupsHtml}
  ${exitedHtml}
  <div class="legend">
    <div class="checkpoint">下一次對帳：${nextCheckpointLabel} 收盤後</div>
    <div class="discipline"><b>紀律回顧</b>｜分組依原始貼文來源；持倉／已下車依最新揭露狀態，變更當期更新</div>
    <div class="lg1">持倉＝我已自行建倉的部位；已下車＝已揭露出場；利益揭露、非買賣建議，進出與停損紀律見本集 Podcast</div>
    <div class="lg2">追蹤清單非等權投組 · 未扣成本 · 陪跑非帶單 · 過去績效不代表未來 · 非投資建議</div>
  </div>
  <div class="wm">韭菜之聲</div>
</div></div>
</body></html>`

assertNoInternalTrackingStatusCopy(html)

async function renderCard() {
  fs.mkdirSync(outDir, { recursive: true })
  fs.writeFileSync(htmlPath, html)
  const browser = await chromium.launch(playwrightLaunchOptions(chromium))
  try {
    const page = await browser.newPage({
      deviceScaleFactor: 1,
      viewport: { width: 1280, height: 1900 },
    })
    await page.goto(pathToFileURL(htmlPath).href, { waitUntil: 'networkidle' })
    await page.evaluate(async () => {
      await Promise.all([
        document.fonts.load('900 96px "Noto Sans TC Local"'),
        document.fonts.load('900 38px "Noto Sans TC Local"'),
        document.fonts.load('700 17px "Noto Sans TC Local"'),
      ])
      await document.fonts.ready
    })
    await page.waitForTimeout(700)

    const check = await page.evaluate(({
      expectedRows, expectedExited, expectedWeekWindow, expectedNextCheckpoint, expectedMarkers, expectedStatuses, expectedExitReasons,
      expectedSourceTags, expectedDisclosureCorrections,
    }) => {
      const card = document.querySelector('.card')
      const layer = document.querySelector('.layer')
      const legend = document.querySelector('.legend')
      const rows = [...document.querySelectorAll('.tr')]
      const exited = [...document.querySelectorAll('.sr')]
      const exitedSections = document.querySelectorAll('.settled')
      const emptyExitState = document.querySelectorAll('.settled-empty .se')
      const disclosureCorrectionNodes = [...document.querySelectorAll('[data-disclosure-correction]')]
      if (!card || !layer || !legend) throw new Error('missing card/layer/legend')
      if (card.getAttribute('data-role') !== 'weekly_scorecard') {
        throw new Error(`weekly scorecard data-role 錯誤：${card.getAttribute('data-role')}`)
      }
      if (rows.length !== expectedRows) throw new Error(`row count ${rows.length} != ${expectedRows}`)
      if (exited.length !== expectedExited) {
        throw new Error(`exited row count ${exited.length} != ${expectedExited}`)
      }
      if (exitedSections.length !== (expectedExited > 0 ? 1 : 0)) {
        throw new Error(`exited section ${exitedSections.length} != ${expectedExited > 0 ? 1 : 0}`)
      }
      if (emptyExitState.length !== 0) {
        throw new Error(`空的結算退出區塊不應顯示，實際 ${emptyExitState.length}`)
      }
      const shownCheckpoint = document.querySelector('.checkpoint')?.textContent.trim() ?? ''
      if (shownCheckpoint !== `下一次對帳：${expectedNextCheckpoint} 收盤後`) {
        throw new Error(`下一次對帳 checkpoint 不符：${shownCheckpoint}`)
      }
      const shownDisclosureCorrections = Object.fromEntries(disclosureCorrectionNodes.map((node) => [
        node.getAttribute('data-disclosure-correction'), node.textContent.trim(),
      ]))
      if (JSON.stringify(shownDisclosureCorrections) !== JSON.stringify(expectedDisclosureCorrections)) {
        throw new Error(
          `揭露更正不符：卡面=${JSON.stringify(shownDisclosureCorrections)}／資料=${JSON.stringify(expectedDisclosureCorrections)}`
        )
      }
      const cardRect = card.getBoundingClientRect()
      const summary = document.querySelector('.summary')
      if (!summary) throw new Error('missing .summary')
      const summaryTextWidth = Math.ceil(Math.max(...[...summary.children].map(element => {
        const range = document.createRange()
        range.selectNodeContents(element)
        return range.getBoundingClientRect().width
      })))
      const summaryAvailableWidth = summary.clientWidth
      if (summaryTextWidth > summaryAvailableWidth - 16) {
        throw new Error(`彙總列寬度餘裕只剩 ${summaryAvailableWidth - summaryTextWidth}px（需至少 16px）`)
      }
      const footerTextNodes = [...document.querySelectorAll('.checkpoint,.discipline,.lg1,.lg2')]
      if (!footerTextNodes.length) throw new Error('missing footer text')
      const footerTextBottomPx = Math.ceil(Math.max(...footerTextNodes.map(
        element => element.getBoundingClientRect().bottom - cardRect.top
      )))
      const bottomSafeZoneTopPx = Math.floor(cardRect.height - 250)
      // .eb 是 white-space:nowrap 且卡片 overflow:hidden——不列進來的話，抬頭加字會被
      // 靜默裁掉而 QA 照樣綠。2026-07-28 加「本週窗口」時發現它一直不在清單裡。
      const outOfBounds = [...document.querySelectorAll('.eb,.title,.summary,.correction,.grp,.tr,.settled,.checkpoint,.legend')]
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
      if (outOfBounds.length) throw new Error(`out of bounds: ${outOfBounds.join(',')}`)

      // 抬頭是 nowrap block：文字再長，它的 rect 還是等於容器寬，上面那個出界檢查抓不到。
      // 橫向溢出只能用 scrollWidth 對 clientWidth 量。
      const eb = document.querySelector('.eb')
      if (!eb) throw new Error('missing .eb')
      // 只在瀏覽器裡「量」，門檻判斷拉回 Node 用 assertHeaderFits（那支有測試）。
      // 判斷寫在這裡的話等於一份沒人測的副本。
      const ebRange = document.createRange()
      ebRange.selectNodeContents(eb)
      const ebTextWidth = Math.ceil(ebRange.getBoundingClientRect().width)
      if (!eb.textContent.includes(`本週 ${expectedWeekWindow}`)) {
        throw new Error(`抬頭缺本週窗口「本週 ${expectedWeekWindow}」：${eb.textContent.trim()}`)
      }

      // 退出理由：有寫就必須一字不差印出來，沒寫就不准憑空出現。
      for (const exitedRow of exited) {
        const exitedCode = exitedRow.getAttribute('data-exited-code')
        const shownReason = exitedRow.nextElementSibling?.classList.contains('srw')
          ? exitedRow.nextElementSibling.textContent.trim()
          : ''
        const wantReason = expectedExitReasons[exitedCode] ?? ''
        if (shownReason !== wantReason) {
          throw new Error(
            `${exitedCode} 退出理由不符：卡面「${shownReason || '無'}」≠ 資料「${wantReason || '無'}」`
          )
        }
      }

      const datePairs = [...document.body.innerText.matchAll(/(20\d{2}-\d{2}-\d{2})\(([A-Za-z]{3})\)/g)]
      for (const [, date, shown] of datePairs) {
        const actual = new Date(`${date}T12:00:00+08:00`).toLocaleDateString(
          'en-US',
          { weekday: 'short', timeZone: 'Asia/Taipei' },
        )
        if (shown !== actual) throw new Error(`weekday mismatch ${date}: ${shown} != ${actual}`)
      }
      if (!datePairs.length) throw new Error('no full date weekday label found')

      for (const row of rows) {
        const cum = row.querySelector('.metric.cum .ret')?.getAttribute('data-value')
        const week = row.querySelector('.metric.week .ret')?.getAttribute('data-value')
        if (cum !== row.getAttribute('data-cum')) {
          throw new Error(`${row.getAttribute('data-code')} cumulative mismatch`)
        }
        if (week !== row.getAttribute('data-week')) {
          throw new Error(`${row.getAttribute('data-code')} weekly mismatch`)
        }
        const code = row.getAttribute('data-code')
        // tracking-universe status 是內部欄位；公開卡逐列都必須沒有 status 文案。
        const shownStatus = row.querySelector('.status')?.textContent.trim() ?? ''
        const wantStatus = expectedStatuses[code] ?? ''
        if (shownStatus !== wantStatus) {
          throw new Error(
            `${code} 分級標籤不符：卡面「${shownStatus || '無'}」≠ 預期「${wantStatus || '無'}」`
          )
        }
        // 利益揭露標籤：卡面印的必須等於資料層算出來的。少印、多印、印錯都要擋——
        // 在此之前沒有任何 gate 碰過 marker，標錯會一路綠燈出街。
        const shownMarker = row.querySelector('.marker')?.textContent.trim() ?? ''
        const wantMarker = expectedMarkers[code] ?? ''
        if (shownMarker !== wantMarker) {
          throw new Error(
            `${code} 揭露標籤不符：卡面「${shownMarker || '無'}」≠ 資料「${wantMarker || '無'}」`
          )
        }
        const shownSourceTag = row.querySelector('.source-tag')?.textContent.trim() ?? ''
        const wantSourceTag = expectedSourceTags[code] ?? ''
        if (shownSourceTag !== wantSourceTag) {
          throw new Error(
            `${code} 來源 tag 不符：卡面「${shownSourceTag || '無'}」≠ 資料「${wantSourceTag || '無'}」`
          )
        }
      }

      return {
        row_count: rows.length,
        exited_row_count: exited.length,
        date_labels_checked: datePairs.length,
        layer_overflow: layer.scrollHeight - layer.clientHeight,
        legend_bottom_gap: cardRect.bottom - legend.getBoundingClientRect().bottom,
        footer_text_bottom_px: footerTextBottomPx,
        bottom_safe_zone_top_px: bottomSafeZoneTopPx,
        summary_text_width: summaryTextWidth,
        summary_available_width: summaryAvailableWidth,
        summary_width_slack_px: summaryAvailableWidth - summaryTextWidth,
        out_of_bounds: outOfBounds,
        // scrollWidth 永遠 ≥ clientWidth，不溢出時差值恆為 0，看不出還剩多少餘裕。
        // 用 Range 量真實文字寬，數字才有意義（例：937/960 = 只剩 23px，下次加字前要先看這個）。
        eb_text_width: ebTextWidth,
        eb_available_width: eb.clientWidth,
        eb_text: eb.textContent.trim(),
        // legend 用 margin-top:auto 貼底，它的 computed margin 就是還沒被吃掉的垂直餘裕。
        // 只量，換算成「還吃得下幾檔」在 Node 端做（那支有測試）。
        vertical_slack_px: parseFloat(getComputedStyle(legend).marginTop),
        min_row_height_px: Math.min(...rows.map((row) => row.getBoundingClientRect().height)),
        markers_checked: Object.keys(expectedMarkers).length,
        source_tags_checked: Object.values(expectedSourceTags).filter(Boolean).length,
        empty_exit_state: false,
        disclosure_corrections_checked: disclosureCorrectionNodes.length,
      }
    }, {
      expectedRows: allRows.length,
      expectedExited: exitedRows.length,
      expectedWeekWindow: weekWindowLabel,
      expectedNextCheckpoint: nextCheckpointLabel,
      expectedMarkers: Object.fromEntries(
        allRows.map((row) => [row.code, row.discipline_marker === '追蹤' ? '' : row.discipline_marker])
      ),
      expectedSourceTags: Object.fromEntries(allRows.map((row) => [row.code, sourceTagOf(row)])),
      expectedDisclosureCorrections: Object.fromEntries(
        visibleDisclosureCorrections.map((correction) => [correction.event_id, visibleDisclosureCorrectionText(correction)])
      ),
      // 不共用 STATUS_LABELS：只在這裡獨立驗 internal enum，公開預期一律空字串。
      expectedStatuses: Object.fromEntries(allRows.map((row) => {
        if (!new Set(['主攻', 'Watch', 'Radar']).has(row.status_label)) {
          throw new Error(`${row.code} 未知 status_label：${row.status_label}`)
        }
        return [row.code, '']
      })),
      expectedExitReasons: Object.fromEntries(
        exitedRows.map((row) => [String(row.code), String(row.removal_summary ?? '').trim()])
      ),
    })
    assertHeaderFits({
      textWidth: check.eb_text_width,
      availableWidth: check.eb_available_width,
      text: check.eb_text,
    })
    check.rows_headroom = layoutHeadroom({
      slackPx: check.vertical_slack_px,
      rowHeightPx: check.min_row_height_px,
    })
    if (check.layer_overflow > 0 || check.footer_text_bottom_px > check.bottom_safe_zone_top_px) {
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

const check = await renderCard()
const suppressionNotice = correctionSuppressionNotice(suppressedDisclosureCorrections)
if (suppressionNotice) console.log(suppressionNotice)
console.log(JSON.stringify({
  episode: episode.label,
  source: artifact.path,
  wrote: [htmlPath, imagePath],
  cumulative: {
    up: cumulativeUp,
    down: cumulativeDown,
    best: `${best.name} ${pct(best.cumulative.display_return_pct)}`,
    worst: `${worst.name} ${pct(worst.cumulative.display_return_pct)}`,
  },
  weekly: { up: weeklyUp, down: weeklyDown, flat: weeklyFlat },
  exited: exitedRows.length,
  suppressed_disclosure_corrections: suppressedDisclosureCorrections.map((item) => item.event_id),
  check,
}, null, 2))
