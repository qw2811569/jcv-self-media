import { FAMILY_ID, seriesProfileFromName } from './weekly-taiwan-watch.mjs'

const EVENT_REVIEW_DETAIL_TEXT_STYLE = Object.freeze({
  fontSize: '28px',
  lineHeight: '35.84px',
  fontWeight: '900',
})

const EVENT_CARD_WATCH_LABEL_STYLE = Object.freeze({
  fontSize: '22px',
  fontWeight: '700',
})

const EVENT_CARD_DETAIL_LABEL_STYLE = Object.freeze({
  fontSize: '24px',
  fontWeight: '700',
})

const EVENT_CARD_TIME_STYLE = Object.freeze({
  fontSize: '21px',
  fontWeight: '700',
})

function assertStyles(nodes, expectedStyle, label, cardIndex) {
  for (const [index, actual] of nodes.entries()) {
    for (const [property, expected] of Object.entries(expectedStyle)) {
      if (actual?.[property] !== expected) {
        throw new Error(`card ${cardIndex} ${label} ${index + 1} ${property} 必須 ${expected}，目前 ${actual?.[property] ?? '缺少'}`)
      }
    }
  }
}

export function assertEventCardAccentTypography(measurement, cardIndex = '?') {
  const watchLabels = Array.isArray(measurement?.watchLabels) ? measurement.watchLabels : []
  const detailLabels = Array.isArray(measurement?.detailLabels) ? measurement.detailLabels : []
  const times = Array.isArray(measurement?.times) ? measurement.times : []
  if (watchLabels.length !== 1 || !detailLabels.length || times.length > 1) {
    throw new Error(`card ${cardIndex} 橘色標籤 typography 量測不完整：watch=${watchLabels.length} detail=${detailLabels.length} time=${times.length}`)
  }
  assertStyles(watchLabels, EVENT_CARD_WATCH_LABEL_STYLE, 'watch label', cardIndex)
  assertStyles(detailLabels, EVENT_CARD_DETAIL_LABEL_STYLE, 'detail label', cardIndex)
  assertStyles(times, EVENT_CARD_TIME_STYLE, 'time label', cardIndex)
}

export function assertEventReviewDetailTypography(measurement, cardIndex = '?') {
  const texts = Array.isArray(measurement?.texts) ? measurement.texts : []
  const labels = Array.isArray(measurement?.labels) ? measurement.labels : []
  if (!texts.length || texts.length !== labels.length) {
    throw new Error(`card ${cardIndex} 事件詳情 typography 量測不完整：text=${texts.length} label=${labels.length}`)
  }
  assertStyles(texts, EVENT_REVIEW_DETAIL_TEXT_STYLE, 'detail', cardIndex)
  assertStyles(labels, EVENT_CARD_DETAIL_LABEL_STYLE, 'detail label', cardIndex)
}

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;')
}

function episodeNumber(label) {
  return String(label).replace(/^EP/i, '')
}

function plainLanguageMachineCopy(value) {
  return String(value)
    .replace(/\bFY27 Q2\b\s*/gu, '2027 會計年度第二季')
    .replace(/\bAnalog Devices\b(?!（ADI）)\s*/gu, 'Analog Devices（ADI）')
    .replace(/\s*\bCFO\b\s*/gu, '財務長')
    .replace(/\s*\bEPS\b\s*/gu, '每股盈餘（EPS）')
    .replace(/\s*optical、power\s*/gu, '光通訊與電源')
    .replace(/\s*\bFOMC\b\s*/gu, '聯準會利率會議（FOMC）')
    .replace(/\s*\bCPI\b\s*/gu, '消費者物價（CPI）')
    .replace(/\s*\bWyoming\b\s*/gu, '美國懷俄明州')
}

const PROTECTED_CJK_TERMS = Object.freeze([
  '伺服器組裝',
  '長債殖利率',
  '台股傳導',
  '高階載板',
  '高估值',
  '市場集中',
  '市場廣度',
  '下一步',
  '被動換股',
  '營收指引',
  '公允價值',
  'AI 傳導',
  'ABF 載板',
  '毛利率',
  '基本面',
  '需求',
  '物價',
  '跟上',
  '訂單',
  '財測',
  '消失',
  '填息',
  '除息',
])

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
}

const PROTECTED_CJK_SOURCE = [...PROTECTED_CJK_TERMS]
  .sort((left, right) => right.length - left.length)
  .map(escapeRegExp)
  .join('|')

const PROTECTED_TITLE = new RegExp(
  `(?:${PROTECTED_CJK_SOURCE}|[A-Za-z][A-Za-z]*(?:\\s+[A-Za-z][A-Za-z]*)*)`,
  'gu',
)

function titleMarkup(value) {
  const source = String(value)
  let output = ''
  let cursor = 0
  for (const match of source.matchAll(PROTECTED_TITLE)) {
    output += escapeHtml(source.slice(cursor, match.index))
    const className = /^[A-Za-z]/u.test(match[0]) ? 'latin-run' : 'nowrap'
    output += `<span class="${className}">${escapeHtml(match[0])}</span>`
    cursor = match.index + match[0].length
  }
  output += escapeHtml(source.slice(cursor))
  return output
}

const PROTECTED_PROSE = new RegExp(
  `(?:\\d{4}-\\d{2}(?:-\\d{2})?(?:\\([A-Za-z]{3}\\))?|[+−-]?\\d+(?:,\\d{3})*(?:\\.\\d+)?\\s*(?:個百分點|億美元|億元|美元|%|％)|百分點|分歧|條件是|漲跌|第二次|${PROTECTED_CJK_SOURCE})`,
  'gu',
)

function proseMarkup(value) {
  const source = String(value)
  let output = ''
  let cursor = 0
  for (const match of source.matchAll(PROTECTED_PROSE)) {
    output += escapeHtml(source.slice(cursor, match.index))
    output += `<span class="nowrap">${escapeHtml(match[0])}</span>`
    cursor = match.index + match[0].length
  }
  output += escapeHtml(source.slice(cursor))
  return output
}

function eventFooterCopy(card, position, totalEvents, episode) {
  if (episode === 'EP46' && position === totalEvents - 1) {
    const { source_labels: sourceLabels } = card
    return `<span>${sourceLabels.map(escapeHtml).join(' · ')}</span><span>觀念分享 · 非投資建議</span>`
  }
  if (episode === 'EP46') {
    return `<span>${escapeHtml(card.source_labels[0])}</span><span>${escapeHtml(card.source_labels[1])}</span>`
  }
  const note = card.footer_note ? `｜${card.footer_note}` : ''
  const source = `<span class="source-footer">${escapeHtml(card.source_labels.join('｜'))}${escapeHtml(note)}</span>`
  return position === totalEvents - 1
    ? `${source}<span>觀念分享 · 非投資建議</span>`
    : source
}

function renderCover(data, windowLabel) {
  const total = data.cards.length + 1
  const profile = seriesProfileFromName(data.series)
  const dynamicHeadline = profile.coverHeadlineMode === 'episode'
  const headlineClass = dynamicHeadline ? ' dynamic-headline' : ''
  return `<section class="card cover-card${headlineClass}" data-role="cover">
  <header class="top">
    <span><b>韭菜之聲 EP.${episodeNumber(data.episode)}</b> · ${escapeHtml(profile.seriesName)}</span>
    <span>事件窗｜${windowLabel} · 1/${total}</span>
  </header>
  <div class="series-row"><span class="series-tag">${escapeHtml(profile.seriesName)}</span><span class="folio">01</span></div>
  <div class="cover-kicker">${escapeHtml(data.cover.kicker)}</div>
  <div class="cover-scope">${escapeHtml(data.cover.scope)}</div>
  <div class="cover-range">事件窗｜${escapeHtml(data.cover.date_range)}</div>
  <h1 class="cover-title">${escapeHtml(data.cover.headline)}</h1>
  <div class="cover-question">
    <div class="watch-label">${escapeHtml(data.cover.box_label ?? '判讀主軸')}</div>
    <p>${proseMarkup(data.cover.question)}</p>
  </div>
  <div class="cover-watermark" data-decor aria-hidden="true">韭菜之聲</div>
  <footer class="foot"><span>${escapeHtml(data.cover.footer_left ?? `台灣事件 × ${data.cover.events.filter((event) => event.market_label === '台灣').length}`)}</span><span>${escapeHtml(data.cover.footer_right ?? `全球事件 × ${data.cover.events.filter((event) => event.market_label === '全球').length}`)}</span></footer>
</section>`
}

function renderEventCard(card, position, data, windowLabel) {
  const total = data.cards.length + 1
  const profile = seriesProfileFromName(data.series)
  const dark = (card.tone ?? (card.role.endsWith('-close') ? 'dark' : 'light')) === 'dark' ? ' dark' : ''
  const market = card.market === 'taiwan' ? '台灣事件' : '全球事件'
  const sectionCards = data.cards.filter((item) => item.section === card.section)
  const sectionKinds = new Set(data.cards.map((item) => item.section))
  const mixedSectionLabel = profile.scopeId === 'weekly_event_review'
    ? (card.section === 'review' ? '已發生' : '待驗收')
    : (card.section === 'review' ? '本週回顧' : '本週焦點')
  const sectionLabel = sectionKinds.size > 1
    ? mixedSectionLabel
    : profile.sectionLabel
  const sectionTag = `${sectionLabel} ${sectionCards.findIndex((item) => item.role === card.role) + 1}/${sectionCards.length}`
  const uncertainty = card.uncertainty && !/時間表(?:尚)?未公開/u.test(card.time_label ?? '')
    ? `<div class="known"><b>目前已知</b><span>${escapeHtml(card.uncertainty)}</span></div>`
    : ''
  const details = card.details.map((detail) => {
    const heroClass = detail.hero === true ? ' hero' : ''
    const stanceClass = detail.label === '目前判斷' ? ' stance' : ''
    return `<div class="detail${heroClass}${stanceClass}">
      <div class="detail-label">${escapeHtml(detail.label)}</div>
      <div class="detail-text">${proseMarkup(detail.text)}</div>
    </div>`
  }).join('\n')
  const time = card.time_label ? `<div class="time">${escapeHtml(plainLanguageMachineCopy(card.time_label))}</div>` : ''
  const displayTitle = plainLanguageMachineCopy(card.headline ?? card.title)
  const displayFact = plainLanguageMachineCopy(card.fact)
  const titleClass = /[A-Za-z]/u.test(displayTitle) ? 'event-title has-latin' : 'event-title'
  const rangeClass = card.date_label.includes(' 至 ') ? ' range' : ''
  const visibleCopyLength = [...`${displayTitle}${displayFact}${card.watch}${card.details.map((detail) => detail.text).join('')}`].length
  const denseClass = card.details.length === 4 || card.chapter ||
    visibleCopyLength > 150 || (/[A-Za-z]/u.test(displayTitle) && visibleCopyLength > 140) ? ' dense' : ''
  const chapter = card.chapter ? `<div class="chapter">${escapeHtml(card.chapter)}</div>` : ''
  const detailGridClass = card.details.length === 4 ? 'detail-grid four-details' : 'detail-grid'
  return `<section class="card event-card${dark}${denseClass}" data-role="${escapeHtml(card.role)}" data-event-id="${escapeHtml(card.event_id)}">
  <header class="top">
    <span><b>韭菜之聲 EP.${episodeNumber(data.episode)}</b> · ${escapeHtml(profile.seriesName)}</span>
    <span>${windowLabel} · ${card.index}/${total}</span>
  </header>
  <div class="series-row"><span class="series-tag">${sectionTag}</span><span class="folio">${String(card.index).padStart(2, '0')}</span></div>${chapter ? `\n  ${chapter}` : ''}
  <div class="clock">
    <div class="date${rangeClass}">${escapeHtml(card.date_label)}</div>${time ? `\n    ${time}` : ''}
  </div>
  <h1 class="${titleClass}">${titleMarkup(displayTitle)}</h1>
  <p class="fact" data-fact>${proseMarkup(displayFact)}</p>
  <div class="watch-box">
    <div class="watch-label">${escapeHtml(card.box_label ?? (card.section === 'review' ? profile.reviewBoxLabel : profile.previewBoxLabel))}</div>
    <p class="watch" data-watch>${proseMarkup(card.watch)}</p>
  </div>
  <div class="${detailGridClass}">${details}</div>${uncertainty ? `\n  ${uncertainty}` : ''}
  <footer class="foot">${eventFooterCopy(card, position, data.cards.length, data.episode)}</footer>
</section>`
}

export function renderWeeklyTaiwanWatchHtml(data, { reviewStatus = 'pending' } = {}) {
  const profile = seriesProfileFromName(data.series)
  const dynamicCoverHeadingStyle = profile.coverHeadlineMode === 'episode'
    ? `\n    .cover-card.dynamic-headline h1{font-size:100px;line-height:1.08;letter-spacing:4px;text-wrap:wrap;word-break:keep-all;overflow-wrap:normal}`
    : ''
  const windowLabel = data.cover.date_range
  const cards = [
    renderCover(data, windowLabel),
    ...data.cards.map((card, position) => renderEventCard(card, position, data, windowLabel)),
  ].join('\n')

  return `<!DOCTYPE html>
<html lang="zh-Hant" data-series="${escapeHtml(profile.htmlDataSeries)}" data-card-family="${FAMILY_ID}" data-review-status="${escapeHtml(reviewStatus)}" data-subject="macro">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="calendar-feed-sha256" content="${data.built_from.feed_sha256}">
  <meta name="calendar-sha256" content="${data.built_from.calendar_sha256}">
  <meta name="editorial-sha256" content="${data.built_from.editorial_sha256}">
  <title>${data.episode} ${escapeHtml(profile.seriesName)}</title>
  <style>
    @import url('https://fonts.googleapis.com/css2?family=Noto+Serif+TC:wght@700;900&display=swap');
    @font-face{font-family:'Noto Sans TC Local';src:url('file:///Users/chenkuichen/Library/Fonts/NotoSansTC-VariableFont_wght.ttf') format('truetype');font-style:normal;font-weight:100 900;font-display:block}
    @font-face{font-family:'Gloock';src:url('file:///Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/Gloock-Regular.ttf') format('truetype');font-style:normal;font-weight:400;font-display:block}
    @font-face{font-family:'PlexMono';src:url('file:///Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/IBMPlexMono-Regular.ttf') format('truetype');font-style:normal;font-weight:400;font-display:block}
    @font-face{font-family:'PlexMonoB';src:url('file:///Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/IBMPlexMono-Bold.ttf') format('truetype');font-style:normal;font-weight:700;font-display:block}
    :root{--cream:#F4EEE1;--ink:#23201B;--orange:#F0501C;--micro:#A99A86;--gloss:#6F665B;--line:#D8CDBA}
    *{box-sizing:border-box;margin:0;padding:0}
    .nowrap{white-space:nowrap}
    body{background:var(--line);padding:40px;font-family:'Noto Sans TC Local',sans-serif}
    .card{width:1080px;height:1080px;position:relative;overflow:hidden;background:var(--cream);color:var(--ink);padding:52px 64px 48px;display:flex;flex-direction:column}
    .card+.card{margin-top:40px}
    .card.dark{background:var(--ink);color:var(--cream)}
    .top{position:relative;z-index:2;display:flex;justify-content:space-between;align-items:baseline;font-family:'PlexMono',monospace;font-size:16px;letter-spacing:.2px;color:var(--micro)}
    .top b{font-family:'Noto Sans TC Local';font-weight:900;color:var(--ink);letter-spacing:1px}
    .dark .top b{color:var(--cream)}
    .series-row{position:relative;z-index:2;margin-top:22px;display:flex;justify-content:space-between;align-items:center}
    .series-tag{display:inline-flex;align-items:center;min-height:42px;padding:7px 15px 8px;background:var(--orange);color:var(--cream);font-size:19px;font-weight:900;letter-spacing:2px}
    .folio{font-family:'Gloock',serif;font-size:42px;color:var(--micro)}
    .chapter{position:relative;z-index:2;margin-top:13px;font-family:'Noto Serif TC','Songti TC',serif;font-size:30px;line-height:1.25;font-weight:900;color:var(--orange);letter-spacing:2px}
    .clock{position:relative;z-index:2;margin-top:20px;display:flex;align-items:baseline;gap:28px;padding-bottom:18px;border-bottom:2px solid var(--line)}
    .dark .clock{border-color:var(--gloss)}
    .date{font-family:'Gloock',serif;font-size:52px;letter-spacing:.5px;white-space:nowrap}
    .date.range{font-size:36px;letter-spacing:0}
    .date.range + .time{font-size:21px;white-space:nowrap}
    .time{font-family:'PlexMonoB',monospace;font-size:21px;font-weight:700;color:var(--orange);letter-spacing:.3px}
    .event-card h1{position:relative;z-index:2;margin-top:22px;font-family:'Noto Serif TC','Songti TC',serif;font-size:64px;line-height:1.18;letter-spacing:8px;font-weight:900;max-width:930px}
    .event-card h1.has-latin{text-wrap:balance}
    .latin-run{letter-spacing:.5px;white-space:nowrap}
    .fact{position:relative;z-index:2;margin-top:12px;font-family:'Noto Serif TC','Songti TC',serif;font-size:27px;line-height:1.5;color:var(--gloss);max-width:930px;text-wrap:balance}
    .dark .fact{color:var(--micro)}
    .event-card.dense h1{font-size:58px}
    .event-card.dense .fact{font-size:24px;line-height:1.42}
    .event-card.dense .watch{font-size:32px;line-height:1.34}
    .event-card.dense .detail-text{font-size:22px;line-height:1.28}
    .event-card.dense .watch-box{min-height:140px}
    .event-card.dense .detail-grid{grid-template-rows:repeat(3,minmax(72px,1fr));min-height:220px}
    .event-card.dense .detail-grid.four-details{grid-template-rows:1.2fr repeat(3,minmax(64px,1fr));min-height:244px}
    .event-card.dense .detail{padding:10px 16px 11px}
    .watch-box{position:relative;z-index:2;margin-top:20px;border-left:10px solid var(--orange);padding:18px 26px 20px;background:var(--line);min-height:156px;display:flex;flex-direction:column;justify-content:center}
    .dark .watch-box{background:var(--cream);color:var(--ink)}
    .watch-label{font-family:'PlexMonoB',monospace;font-size:22px;font-weight:700;color:var(--orange);letter-spacing:2px}
    .watch{margin-top:9px;font-family:'Noto Serif TC','Songti TC',serif;font-size:37px;line-height:1.42;font-weight:900;letter-spacing:1px}
    .detail-grid{position:relative;z-index:2;margin-top:17px;margin-bottom:16px;display:grid;grid-template-columns:1fr;grid-template-rows:repeat(3,minmax(88px,1fr));gap:10px;min-height:286px;flex:1}
    .detail-grid.four-details{grid-template-rows:1.3fr repeat(3,1fr);gap:8px;min-height:300px}
    .detail{padding:15px 19px 16px;border:1px solid var(--line);background:var(--cream);display:grid;grid-template-columns:150px 1fr;align-items:center;column-gap:18px}
    .four-details .detail{padding:10px 16px 11px}
    .event-card[data-role="forward-4-close"] .detail{grid-template-columns:180px 1fr}
    .dark .detail{border-color:var(--gloss);background:var(--ink)}
    .detail-label{font-family:'PlexMonoB',monospace;font-size:24px;line-height:1.2;font-weight:700;letter-spacing:1px;color:var(--orange)}
    .detail-text{font-family:'Noto Serif TC','Songti TC',serif;font-size:25px;line-height:1.32;font-weight:900}
    html[data-series="weekly-event-review"] .event-card .detail-text{font-size:28px;line-height:1.28}
    html[data-series="weekly-event-review"] .detail.stance{box-shadow:inset 8px 0 0 var(--orange)}
    .detail.hero .detail-text{font-family:'Gloock','Noto Serif TC','Songti TC',serif;font-size:42px;line-height:1.08;color:var(--orange);letter-spacing:1px}
    .known{position:relative;z-index:2;min-height:38px;margin-top:10px;display:flex;align-items:center;gap:16px;color:var(--gloss);font-size:19px}
    .known b{color:var(--orange);font-family:'PlexMonoB';font-size:16px;letter-spacing:1px}
    .dark .known{color:var(--micro)}
    .cover-kicker{position:relative;z-index:2;margin-top:16px;font-family:'Noto Serif TC','Songti TC',serif;font-size:27px;line-height:1.3;font-weight:900;letter-spacing:1px;color:var(--orange)}
    .cover-scope{position:relative;z-index:2;margin-top:8px;font-family:'Noto Serif TC','Songti TC',serif;font-size:34px;line-height:1.2;font-weight:900;color:var(--ink)}
    .cover-range{position:relative;z-index:2;margin-top:4px;font-family:'Gloock',serif;font-size:24px;color:var(--gloss)}
    .cover-card h1{position:relative;z-index:2;flex:1 1 auto;display:flex;align-items:center;margin-top:13px;font-family:'Noto Serif TC','Songti TC',serif;font-size:168px;line-height:1.02;letter-spacing:8px;font-weight:900;max-width:940px;text-wrap:balance}${dynamicCoverHeadingStyle}
    .cover-question{position:relative;z-index:2;margin-top:26px;border-left:10px solid var(--orange);padding:18px 24px 20px;background:var(--line)}
    .cover-question p{margin-top:6px;font-family:'Noto Serif TC','Songti TC',serif;font-size:31px;line-height:1.34;font-weight:900}
    .cover-events{position:relative;z-index:2;margin-top:11px;margin-bottom:4px;display:grid;grid-template-columns:1fr 1fr;grid-template-rows:1fr 1fr;gap:7px 13px;min-height:240px;flex:none}
    .cover-event{min-height:115px;padding:9px 14px 10px;border-top:5px solid var(--orange);background:var(--cream)}
    .cover-event-meta{font-family:'PlexMonoB',monospace;font-size:14px;letter-spacing:.35px;color:var(--orange)}
    .cover-event-title{margin-top:4px;font-family:'Noto Serif TC','Songti TC',serif;font-size:18px;line-height:1.2;font-weight:900;letter-spacing:1px}
    .cover-event-lens{margin-top:5px;font-family:'Noto Sans TC Local',sans-serif;font-size:14px;line-height:1.28;color:var(--gloss)}
    .cover-event-lens b{font-weight:900;color:var(--ink)}
    .cover-watermark{position:relative;z-index:1;height:100px;flex:none;overflow:hidden;display:flex;align-items:center;justify-content:flex-end;color:var(--ink);opacity:.045;font-family:'Noto Serif TC','Songti TC',serif;font-size:150px;line-height:.68;font-weight:900;letter-spacing:16px;white-space:nowrap;pointer-events:none}
    .foot{position:relative;z-index:2;margin-top:auto;padding-top:15px;border-top:1px solid var(--line);display:flex;justify-content:space-between;gap:24px;color:var(--micro);font-family:'PlexMono',monospace;font-size:13px;line-height:1.35}
    .foot span:last-child{text-align:right}
    .foot .source-footer{flex:1;text-align:left;font-size:12px;overflow-wrap:anywhere}
    .dark .foot{border-color:var(--gloss)}
  </style>
</head>
<body>
${cards}
</body>
</html>
`
}
