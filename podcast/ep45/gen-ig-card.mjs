// @ts-check
// EP45 IG carousel 共用雜誌骨架。內容與圖形都由各系列的 generator 提供。

export const palette = {
  cream: '#F4EEE1',
  ink: '#23201B',
  orange: '#F0501C',
  micro: '#A99A86',
  gloss: '#6F665B',
  line: '#D8CDBA',
}

export const meta = (topic, page, total = 7) => `<div class="meta">
  <span><b>韭菜之聲 EP.45</b> · ${topic}</span>
  <span class="pg">2026-08-13（星期四） · ${String(page).padStart(2, '0')}/${total}</span>
</div>`

export const foot = (bridge, label) => `<div class="foot">
  <span class="next">${bridge}</span>
  <span>${label}</span>
</div>`

export const watermark = () => '<div class="wm" data-decor>韭菜之聲</div>'
export const spine = (side) => `<div class="spine ${side}" data-decor></div><div class="kick ${side}" data-decor></div>`

export const coverCard = ({ topic, title, subtitle, visual, footer, ariaLabel, kicker = `EP45 · ${topic}`, total = 7 }) => `<section class="card card-cover" data-role="cover" data-subject="macro" aria-label="${ariaLabel}">
  <div class="layer">
    ${meta(topic, 1, total)}
    <div class="cover">
      <div class="cover-kicker">${kicker}</div>
      <h1 class="cover-title">${title}</h1>
      <p class="cover-sub">${subtitle}</p>
      ${visual}
    </div>
    ${watermark()}
    ${foot(footer, '01 / 封面')}
  </div>
</section>`

export const innerCard = ({ topic, page, role, title, lead, visual, bridge, label, pull = '', extraClass = '', total = 7 }) => {
  const side = page % 2 === 0 ? 'left' : 'right'
  return `<section class="card card-${String(page).padStart(2, '0')} ${extraClass}" data-role="${role}" data-subject="macro">
  <div class="layer">
    ${meta(topic, page, total)}
    <div class="stage">
      ${spine(side)}
      <h2 class="h1">${title}</h2>
      <p class="lead">${lead}</p>
      <div class="visual-zone">${visual}</div>
      ${pull ? `<blockquote class="pull">${pull}</blockquote>` : ''}
    </div>
    ${watermark()}
    ${foot(bridge, `${String(page).padStart(2, '0')} / ${label}`)}
  </div>
</section>`
}

export const sourceCard = ({ topic, title, lead, visual, source, cta, label = '結語', page = 7, total = 7 }) => `<section class="card card-${String(page).padStart(2, '0')} dark" data-role="takeaway" data-subject="macro">
  <div class="layer">
    ${meta(topic, page, total)}
    <div class="stage">
      ${spine(page % 2 === 0 ? 'left' : 'right')}
      <h2 class="h1">${title}</h2>
      <p class="lead">${lead}</p>
      <div class="visual-zone">${visual}</div>
      ${cta ? `<blockquote class="pull">${cta}</blockquote>` : ''}
    </div>
    <div class="source-note">${source}</div>
    ${watermark()}
    ${foot('觀念分享 · 非投資建議', `${String(page).padStart(2, '0')} / ${label}`)}
  </div>
</section>`

export const css = `@font-face{font-family:'Noto Serif TC';src:url('file:///Users/chenkuichen/Downloads/noto-cjk-main/android/NotoSerifCJK-wght-400-900.ttf.woff2') format('woff2');font-style:normal;font-weight:400 900;}
@font-face{font-family:'Noto Sans TC';src:url('file:///Users/chenkuichen/Library/Fonts/NotoSansTC-VariableFont_wght.ttf') format('truetype');font-style:normal;font-weight:100 900;}
@font-face{font-family:'Gloock';src:url('file:///Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/Gloock-Regular.ttf');}
@font-face{font-family:'PlexMono';src:url('file:///Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/IBMPlexMono-Regular.ttf');}
@font-face{font-family:'PlexMonoB';src:url('file:///Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/IBMPlexMono-Bold.ttf');}
:root{--cream:#F4EEE1;--ink:#23201B;--orange:#F0501C;--micro:#A99A86;--gloss:#6F665B;--line:#D8CDBA;}
*{margin:0;padding:0;box-sizing:border-box}
html,body{min-width:1080px;background:var(--line)}
body{font-family:'Noto Sans TC',sans-serif;padding:40px;display:flex;flex-wrap:wrap;gap:40px}
.card{width:1080px;height:1080px;background:var(--cream);color:var(--ink);position:relative;overflow:hidden}
.card.dark{background:var(--ink);color:var(--cream)}
.card.dark .meta{color:var(--micro)}
.card.dark .meta b,.card.dark .h1,.card.dark .lead,.card.dark .pull,.card.dark .source-note b,.card.dark .summary-label,.card.dark .summary-copy,.card.dark .check-text{color:var(--cream)}
.card.dark .lead,.card.dark .source-note,.card.dark .foot,.card.dark .foot .next{color:#D8CDBA}
.card.dark .foot,.card.dark .source-note{border-color:#6F665B}
.card.dark .wm{color:var(--cream);opacity:.045}
.card.dark .spine,.card.dark .kick{background:var(--orange)}
.card.dark .svg-illo .ink{stroke:var(--cream)}
.card.dark .svg-illo text{fill:var(--cream)}
.card.dark .svg-illo .note,.card.dark .svg-illo .mono{fill:#D8CDBA}
.card.dark .svg-illo .hot{fill:var(--orange)}
.card.dark .summary-band,.card.dark .summary-roster{border-color:#6F665B}
.card.dark .summary-rule{background:#6F665B}
.layer{height:100%;padding:58px 66px;display:flex;flex-direction:column;position:relative;z-index:2}
.meta{height:28px;flex:none;display:flex;justify-content:space-between;align-items:baseline;gap:18px;position:relative;z-index:4;font-family:'PlexMono',monospace;font-size:20px;color:var(--micro);letter-spacing:1px;white-space:nowrap}
.meta b{font-family:'Noto Sans TC',sans-serif;font-weight:900;color:var(--ink);letter-spacing:2px}
.pg{font-family:'PlexMonoB',monospace;font-size:18px;color:var(--orange);letter-spacing:.5px}
.foot{height:46px;flex:none;padding-top:17px;border-top:1px solid var(--line);display:flex;justify-content:space-between;align-items:flex-start;gap:16px;position:relative;z-index:4;font-family:'PlexMono',monospace;font-size:18px;color:var(--micro);letter-spacing:.15px;white-space:nowrap}
.foot .next{font-family:'Noto Sans TC',sans-serif;font-weight:700;color:var(--gloss);letter-spacing:.25px}
.wm{position:absolute;z-index:0;right:-4px;bottom:34px;font-family:'Noto Serif TC','Songti TC',serif;font-size:180px;font-weight:900;letter-spacing:16px;color:var(--ink);opacity:.04;pointer-events:none;white-space:nowrap}
.o{color:var(--orange)}
.cover{flex:1;min-height:0;position:relative;z-index:2}
.cover-kicker{position:absolute;top:65px;left:0;font-family:'PlexMonoB',monospace;font-size:29px;letter-spacing:3px;color:var(--orange)}
.cover-title{position:absolute;top:122px;left:0;width:880px;font-family:'Noto Serif TC','Songti TC',serif;font-size:92px;font-weight:900;line-height:1.08;letter-spacing:5px;color:var(--ink)}
.cover-title .o{white-space:nowrap}
.cover-sub{position:absolute;top:365px;left:0;width:860px;font-family:'Noto Serif TC','Songti TC',serif;font-size:34px;font-weight:700;line-height:1.52;letter-spacing:2px;color:var(--gloss)}
.cover-visual{position:absolute;left:0;right:0;bottom:12px;height:300px;border-top:4px solid var(--orange);padding-top:22px}
.cover-visual svg{width:100%;height:100%}
.stage{flex:1;min-height:0;position:relative;z-index:2}
.kick{position:absolute;top:14px;width:76px;height:4px;background:var(--orange);z-index:1}.kick.left{left:0}.kick.right{right:0}
.spine{position:absolute;top:225px;bottom:20px;width:4px;background:var(--orange);z-index:0}.spine.left{left:-28px}.spine.right{right:-28px}
.h1{position:absolute;top:52px;left:0;width:930px;font-family:'Noto Serif TC','Songti TC',serif;font-weight:900;font-size:58px;line-height:1.18;letter-spacing:4px;color:var(--ink)}
.lead{position:absolute;top:200px;left:0;width:900px;font-family:'Noto Serif TC','Songti TC',serif;font-weight:700;font-size:26px;line-height:1.55;letter-spacing:1.5px;color:var(--gloss)}
.visual-zone{position:absolute;top:325px;left:0;width:948px;height:385px}
.visual-zone>svg{width:100%;height:100%;display:block;overflow:visible;shape-rendering:geometricPrecision}
.pull{position:absolute;left:0;bottom:8px;width:900px;border-left:4px solid var(--orange);padding:7px 0 7px 22px;font-family:'Noto Serif TC','Songti TC',serif;font-size:27px;font-weight:700;line-height:1.42;letter-spacing:1px;color:var(--ink)}
.source-note{flex:none;position:relative;z-index:4;margin-top:12px;padding-top:10px;border-top:1px solid var(--line);font-size:18px;font-weight:500;line-height:1.4;color:var(--gloss)}
.source-note b{font-weight:900;color:var(--ink)}
.svg-illo .ink,.svg-illo .accent{fill:none;stroke-width:1.9px;vector-effect:non-scaling-stroke;stroke-linecap:round;stroke-linejoin:round}
.svg-illo .w-contour{stroke-width:3.4px}.svg-illo .w-hair{stroke-width:1.1px}
.svg-illo .ink{stroke:var(--ink)}.svg-illo .accent{stroke:var(--orange)}
.svg-illo text{stroke:none;fill:var(--ink)}
.svg-illo .label{font-family:'Noto Serif TC','Songti TC',serif;font-size:28px;font-weight:900;letter-spacing:1px;text-anchor:middle}
.svg-illo .note{font-family:'Noto Sans TC',sans-serif;font-size:20px;font-weight:700;fill:var(--gloss);text-anchor:middle}
.svg-illo .mono{font-family:'PlexMonoB',monospace;font-size:18px;fill:var(--gloss);text-anchor:middle}
.svg-illo .number{font-family:'Gloock',serif;font-size:56px;fill:var(--ink);text-anchor:middle}
.svg-illo .hot{fill:var(--orange)}
.check-grid{display:grid;grid-template-columns:1fr 1fr;gap:0;border-top:4px solid var(--orange);height:100%}
.check-item{padding:22px 24px;border-bottom:1px solid var(--line);display:flex;gap:18px;align-items:flex-start}
.check-item:nth-child(odd){border-right:1px solid var(--line)}
.check-no{font-family:'Gloock',serif;font-size:50px;line-height:1;color:var(--orange)}
.check-text{font-family:'Noto Serif TC','Songti TC',serif;font-size:27px;font-weight:900;line-height:1.35;letter-spacing:1px}
.summary-band{height:100%;display:grid;grid-template-columns:1.2fr 1px 1fr;gap:32px;align-items:center;border-top:4px solid var(--orange);border-bottom:1px solid var(--line)}
.summary-rule{height:230px;background:var(--line)}
.summary-big{font-family:'Gloock',serif;font-size:104px;line-height:1;color:var(--orange)}
.summary-label{margin-top:16px;font-family:'Noto Serif TC','Songti TC',serif;font-size:30px;font-weight:900;line-height:1.35}
.summary-copy{font-family:'Noto Serif TC','Songti TC',serif;font-size:31px;font-weight:900;line-height:1.5}
`

export const documentHtml = ({ title, cards, extraCss = '' }) => `<!doctype html>
<html lang="zh-Hant">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title}</title>
  <style>${css}\n${extraCss}</style>
</head>
<body data-subject="macro">
${cards.join('\n')}
</body>
</html>`
