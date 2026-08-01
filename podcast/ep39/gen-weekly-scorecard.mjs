#!/usr/bin/env node
// EP39 每週對帳單：整檔沿用 EP37 長卡視覺 DNA，內容只讀本期 JSON。

import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { chromium } from 'playwright'

const __dirname = dirname(fileURLToPath(import.meta.url))
const dataPath = resolve(__dirname, 'weekly-scorecard-2026-07-21-data.json')
const htmlPath = resolve(__dirname, 'EP39-每週對帳單-2026-07-21.html')
const imagePath = resolve(__dirname, 'EP39-每週對帳單-2026-07-21.jpg')
const localFontPath = '/Users/chenkuichen/Library/Fonts/NotoSansTC-VariableFont_wght.ttf'
if (!existsSync(localFontPath)) throw new Error(`缺本機字型：${localFontPath}`)
const localFontUrl = pathToFileURL(localFontPath).href
const data = JSON.parse(readFileSync(dataPath, 'utf8'))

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

function pct(value, digits = 2) {
  return `${value >= 0 ? '+' : '−'}${Math.abs(value).toFixed(digits)}`
}

function dateLabel(date) {
  const weekday = new Intl.DateTimeFormat('zh-TW', {
    timeZone: 'Asia/Taipei',
    weekday: 'long',
  }).format(new Date(`${date}T12:00:00+08:00`))
  return `${date}（${weekday}）`
}

function retHtml(value, type) {
  return `<div class="metric ${type}"><span class="mlabel">${type === 'cum' ? '累計' : '本週'}</span><span class="ret ${value >= 0 ? 'up' : 'down'}" data-value="${value.toFixed(2)}">${pct(value)}<small>%</small></span></div>`
}

function markerHtml(marker) {
  if (marker === '持倉') return '<span class="marker hold">持倉</span>'
  if (marker === '已下車') return '<span class="marker exit">已下車</span>'
  return ''
}

function eventHtml(row) {
  if (!row.weekly.events.length) return ''
  return row.weekly.events.map((event) => `<div class="event"><b>${escapeHtml(event.date_label)}</b> ${escapeHtml(event.type_label)} ${event.cash_dividend_per_share.toFixed(2)} 元｜單次殖利率 ${event.event_yield_pct.toFixed(2)}%</div>`).join('')
}

function rowHtml(row) {
  return `<div class="tr${row.weekly.events.length ? ' has-event' : ''}" data-code="${row.code}" data-cum="${row.cumulative.display_return_pct.toFixed(2)}" data-week="${row.weekly.display_return_pct.toFixed(2)}">
  <div class="stock">
    <div class="stock-main"><span class="name">${escapeHtml(row.name)}</span><span class="code">${row.code}</span><span class="status ${row.status_label.toLowerCase()}">${escapeHtml({"主攻":"重點追","Watch":"觀察中","Radar":"候補區"}[row.status_label] || row.status_label)}</span>${markerHtml(row.discipline_marker)}</div>
    ${eventHtml(row)}
  </div>
  <div class="metrics">${retHtml(row.cumulative.display_return_pct, 'cum')}${retHtml(row.weekly.display_return_pct, 'week')}</div>
</div>`
}

const groupOrder = ['a-grade', 'overlap', 'guc-chain']
const groups = groupOrder.map((key) => {
  const rows = data.rows.filter((row) => row.group.key === key)
  if (!rows.length) throw new Error(`資料缺群組 ${key}`)
  return { ...rows[0].group, rows }
})

const allRows = data.rows
if (allRows.length === 0) throw new Error('卡面沒有資料列——資料源可能壞了')
const cumulativeUp = allRows.filter((row) => row.cumulative.display_return_pct > 0).length
const weeklyUp = allRows.filter((row) => row.weekly.display_return_pct > 0).length
const best = [...allRows].sort((a, b) => b.cumulative.display_return_pct - a.cumulative.display_return_pct)[0]
const worst = [...allRows].sort((a, b) => a.cumulative.display_return_pct - b.cumulative.display_return_pct)[0]

const groupsHtml = groups.map((group) => `<section class="grp">
  <div class="gh"><span class="gt">${escapeHtml(group.title)}</span><span class="gp">貼文 ${dateLabel(group.post_date)}</span></div>
  <div class="gsrc">${escapeHtml(group.source_label)}</div>
  ${group.rows.map(rowHtml).join('')}
</section>`).join('')

const html = `<!DOCTYPE html><html lang="zh-Hant"><head><meta charset="utf-8"><style>
@font-face{font-family:"Noto Sans TC Local";src:url('${localFontUrl}') format('truetype');font-style:normal;font-weight:100 900;font-display:block}
*{margin:0;padding:0;box-sizing:border-box}
body{background:#cfc8ba;font-family:"Noto Sans TC Local","PingFang TC",sans-serif;padding:40px}
.card{width:1080px;height:1654px;background:${C.cream};color:${C.ink};position:relative;overflow:hidden}
.layer{padding:52px 60px 46px;height:100%;display:flex;flex-direction:column;position:relative;z-index:2}
.wm{position:absolute;left:0;right:0;top:47%;text-align:center;font-weight:900;font-size:146px;letter-spacing:14px;text-indent:14px;color:rgba(35,32,27,.045);z-index:0}
.eb{font-weight:900;font-size:19px;color:${C.orange};letter-spacing:.35px;line-height:1.45;white-space:nowrap}
.title{font-weight:900;font-size:96px;letter-spacing:2px;line-height:1;margin-top:7px;padding-left:20px;border-left:12px solid ${C.orange}}
.summary{font-weight:900;font-size:25px;color:${C.gloss};letter-spacing:.5px;margin-top:14px;white-space:nowrap}
.summary b{color:${C.orange}}
.hr{height:4px;background:${C.orange};margin:15px 0 2px}
.grp{margin-top:18px}
.gh{display:flex;align-items:baseline;gap:12px;padding-left:13px;border-left:7px solid ${C.orange}}
.gt{font-weight:900;font-size:38px;letter-spacing:.5px}
.gp{font-weight:700;font-size:15px;color:${C.gloss};letter-spacing:.2px}
.gsrc{font-weight:500;font-size:16px;color:${C.micro};letter-spacing:.3px;margin:5px 0 2px 20px}
.tr{min-height:88px;display:flex;align-items:center;justify-content:space-between;gap:14px;padding:7px 3px;border-bottom:1px solid ${C.line}}
.tr.has-event{min-height:111px;padding-top:8px;padding-bottom:8px}
.stock{min-width:0;flex:1}
.stock-main{display:flex;align-items:center;gap:8px;min-width:0}
.name{font-weight:900;font-size:38px;line-height:1.1;letter-spacing:.5px;white-space:nowrap}
.code{font-weight:500;font-size:17px;color:${C.micro};letter-spacing:.4px}
.status,.marker{font-weight:900;font-size:14px;line-height:1;border-radius:6px;padding:5px 8px;letter-spacing:.4px;white-space:nowrap}
.status{color:#fff;background:${C.orange}}
.status.watch{color:${C.gloss};background:transparent;border:1.4px solid ${C.gloss}}
.status.radar{color:${C.micro};background:transparent;border:1.4px dashed ${C.micro}}
.marker.hold{font-weight:700;color:${C.gloss};border:1.4px solid ${C.line}}
.marker.exit{color:${C.orange};border:1.6px solid ${C.orange}}
.event{font-weight:700;font-size:15px;color:${C.gloss};letter-spacing:.1px;margin-top:4px;white-space:nowrap}
.event b{color:${C.orange}}
.metrics{width:390px;display:grid;grid-template-columns:1fr 1fr;gap:18px;align-items:center}
.metric{display:grid;grid-template-columns:42px 1fr;align-items:baseline;column-gap:4px;text-align:right}
.mlabel{font-weight:700;font-size:14px;color:${C.micro};letter-spacing:.5px}
.ret{font-weight:900;font-size:38px;line-height:.95;letter-spacing:-.6px;white-space:nowrap}
.ret small{font-size:21px;margin-left:1px}.ret.up{color:${C.orange}}.ret.down{color:${C.down}}
.metric.week .ret{font-size:32px}.metric.week .ret small{font-size:19px}
.legend{margin-top:auto;padding-top:10px;border-top:1px solid ${C.line};text-align:center}
.discipline{font-weight:900;font-size:17px;color:${C.ink};line-height:1.35}
.discipline b{color:${C.orange}}
.lg1{font-weight:700;font-size:16px;color:${C.gloss};line-height:1.35;margin-top:4px}
.lg2{font-weight:500;font-size:13px;color:${C.micro};letter-spacing:.3px;margin-top:4px;line-height:1.35}
</style></head><body>
<div class="card"><div class="layer">
  <div class="eb">隔日開盤起算 ｜ 重複點名只算最早那次 ｜ 除權息還原 ｜ 截至 ${escapeHtml(data.window.end_label)}</div>
  <div class="title">每週對帳單</div>
  <div class="summary"><b>累計 ${cumulativeUp} 紅 ${allRows.length - cumulativeUp} 綠</b> · 本週 ${weeklyUp} 紅 ${allRows.length - weeklyUp} 綠 · 最強 ${escapeHtml(best.name)} ${pct(best.cumulative.display_return_pct)} / 最弱 ${escapeHtml(worst.name)} ${pct(worst.cumulative.display_return_pct)}</div>
  <div class="hr"></div>
  ${groupsHtml}
  <div class="legend">
    <div class="discipline"><b>紀律回顧</b>｜重點追＝主力追蹤 · 觀察中＝等訊號 · 候補區＝還沒到進場條件；分級直讀權威池，不因單週漲跌改標；持倉／已下車沿用 EP37 已揭露狀態</div>
    <div class="lg1">持倉＝我已自行建倉的部位；已下車＝已揭露出場，利益揭露、非買賣建議</div>
    <div class="lg2">FinMind TaiwanStockPrice＋TaiwanStockDividendResult｜TWSE／TPEx 官方抽核，以官方為準<br>追蹤清單非等權投組 · 未扣成本 · 陪跑非帶單 · 過去績效不代表未來 · 非投資建議</div>
  </div>
  <div class="wm">韭菜之聲</div>
</div></div>
</body></html>`

async function renderCard() {
  writeFileSync(htmlPath, html)
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ deviceScaleFactor: 2, viewport: { width: 1280, height: 1900 } })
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

    // expectedRows 必須「傳進」closure：page.evaluate 的函式在瀏覽器端執行，
    // 抓不到 Node 端的 allRows（原本寫死的 10 之所以能跑，是因為字面量會被序列化）。
    const check = await page.evaluate((expectedRows) => {
      const card = document.querySelector('.card')
      const layer = document.querySelector('.layer')
      const legend = document.querySelector('.legend')
      const rows = [...document.querySelectorAll('.tr')]
      if (!card || !layer || !legend) throw new Error('missing card/layer/legend')
      if (rows.length !== expectedRows) throw new Error(`row count ${rows.length} != ${expectedRows}（與資料源不一致）`)
      const cardRect = card.getBoundingClientRect()
      const outOfBounds = [...document.querySelectorAll('.title,.summary,.grp,.tr,.legend')]
        .filter((element) => {
          const rect = element.getBoundingClientRect()
          return rect.left < cardRect.left || rect.right > cardRect.right || rect.top < cardRect.top || rect.bottom > cardRect.bottom
        })
        .map((element) => element.className)
      if (outOfBounds.length) throw new Error(`out of bounds: ${outOfBounds.join(',')}`)

      const zhWeekday = ['日', '一', '二', '三', '四', '五', '六']
      const datePairs = [...document.body.innerText.matchAll(/(20\d{2}-\d{2}-\d{2})（星期([日一二三四五六])）/g)]
      for (const [, date, shown] of datePairs) {
        const actual = zhWeekday[new Date(`${date}T12:00:00+08:00`).getDay()]
        if (shown !== actual) throw new Error(`weekday mismatch ${date}: 星期${shown} != 星期${actual}`)
      }
      if (!datePairs.length) throw new Error('no full date weekday label found')

      for (const row of rows) {
        const cum = row.querySelector('.metric.cum .ret')?.getAttribute('data-value')
        const week = row.querySelector('.metric.week .ret')?.getAttribute('data-value')
        if (cum !== row.getAttribute('data-cum')) throw new Error(`${row.getAttribute('data-code')} cumulative mismatch`)
        if (week !== row.getAttribute('data-week')) throw new Error(`${row.getAttribute('data-code')} weekly mismatch`)
        if (!row.querySelector('.status')) throw new Error(`${row.getAttribute('data-code')} missing status`)
      }

      return {
        row_count: rows.length,
        date_labels_checked: datePairs.length,
        layer_overflow: layer.scrollHeight - layer.clientHeight,
        legend_bottom_gap: cardRect.bottom - legend.getBoundingClientRect().bottom,
        out_of_bounds: outOfBounds,
      }
    }, allRows.length)
    if (check.layer_overflow > 0 || check.legend_bottom_gap < 30) {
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
console.log(JSON.stringify({
  wrote: [htmlPath, imagePath],
  cumulative: { up: cumulativeUp, down: allRows.length - cumulativeUp, best: `${best.name} ${pct(best.cumulative.display_return_pct)}`, worst: `${worst.name} ${pct(worst.cumulative.display_return_pct)}` },
  weekly: { up: weeklyUp, down: allRows.length - weeklyUp },
  check,
}, null, 2))
