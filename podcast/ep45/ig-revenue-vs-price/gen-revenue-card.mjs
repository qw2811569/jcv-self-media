// @ts-check
import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { coverCard, documentHtml, innerCard, sourceCard } from '../gen-ig-card.mjs'

const DIR = dirname(fileURLToPath(import.meta.url))
const DATA = JSON.parse(readFileSync(join(DIR, 'card-data.json'), 'utf8'))
const SCORECARD = JSON.parse(readFileSync(join(DIR, '../weekly-scorecard-2026-08-11-data.json'), 'utf8'))
const OUTPUT = join(DIR, 'EP45-營收年增股價分化-2026-08-13.html')
const companies = DATA.companies
const companyByTicker = new Map(companies.map((row) => [row.ticker, row]))
const scoreByTicker = new Map(SCORECARD.rows.map((row) => [row.code, row]))
const weeklyUp = companies.filter((row) => row.window_return_pct > 0)
const weeklyDown = companies.filter((row) => row.window_return_pct < 0)
const cumulativePositive = companies
  .filter((row) => row.cumulative_return_pct > 0)
  .sort((a, b) => b.cumulative_return_pct - a.cumulative_return_pct)
const cumulativeNegative = companies
  .filter((row) => row.cumulative_return_pct < 0)
  .sort((a, b) => b.cumulative_return_pct - a.cumulative_return_pct)
const leaders = cumulativePositive.slice(0, 3)
const yoy = companies.map((row) => row.revenue_yoy_pct)
const tracking = DATA.tracking_context
const performance = DATA.cumulative_performance
const valuation = DATA.valuation_snapshot
const valuationByTicker = new Map(valuation.rows.map((row) => [row.ticker, row]))
const watchableValuation = valuation.rows.filter((row) => row.bucket === 'watchable')
const waitValuation = valuation.rows.filter((row) => row.bucket === 'wait')
const pricedAheadValuation = valuation.rows.filter((row) => row.bucket === 'priced_ahead')
const audienceGroups = DATA.audience_groups.map((group) => ({
  ...group,
  names: group.tickers.map((ticker) => companyByTicker.get(ticker)?.name),
}))
const featuredClippings = DATA.news_clippings.filter((item) => item.featured)
const signed = (value) => `${value > 0 ? '+' : ''}${value.toFixed(2)}%`

if (companies.length !== 9 || companies.some((row) => row.revenue_yoy_pct <= 0)) {
  throw new Error('EP45 營收 carousel authority 不成立：必須是 9 檔且年增率全為正')
}
if (weeklyUp.length !== DATA.price_window.up_count || weeklyDown.length !== DATA.price_window.down_count) {
  throw new Error(`EP45 價格窗漲跌數不符：${weeklyUp.length} 漲 ${weeklyDown.length} 跌`)
}
if (cumulativePositive.length !== performance.positive_count || cumulativeNegative.length !== performance.negative_count) {
  throw new Error(`EP45 累積績效數不符：${cumulativePositive.length} 正 ${cumulativeNegative.length} 負`)
}
for (const row of companies) {
  const authority = scoreByTicker.get(row.ticker)
  if (!authority
    || authority.name !== row.name
    || authority.weekly.display_return_pct !== row.window_return_pct
    || authority.cumulative.display_return_pct !== row.cumulative_return_pct) {
    throw new Error(`${row.ticker} ${row.name} 與 weekly-scorecard 凍結資料不一致`)
  }
}
if (leaders.map((row) => `${row.name}:${row.cumulative_return_pct}`).join('|') !== '緯創:31.44|景碩:27.07|南電:22.55') {
  throw new Error('EP45 累積績效前三名不符凍結資料')
}
if (companies.find((row) => row.name === '南電')?.window_return_pct !== 10.05) {
  throw new Error('南電區間報酬必須是 +10.05%，不得沿用口播 10.5%')
}
if (valuation.rows.length !== 9 || valuation.rows.some((row) => companyByTicker.get(row.ticker)?.name !== row.name)) {
  throw new Error('估值快照必須與固定追蹤九家逐檔對齊')
}
if (watchableValuation.length !== valuation.counts.watchable || waitValuation.length !== valuation.counts.wait || pricedAheadValuation.length !== valuation.counts.priced_ahead) {
  throw new Error(`估值分組數不符：${watchableValuation.length} 可談、${waitValuation.length} 等證明、${pricedAheadValuation.length} 先跑`)
}
if (watchableValuation.map((row) => row.ticker).sort().join('|') !== '2376|3231'
  || waitValuation.map((row) => row.ticker).sort().join('|') !== '2356|6669|8086'
  || pricedAheadValuation.map((row) => row.ticker).sort().join('|') !== '3037|3189|3711|8046') {
  throw new Error('估值分組與 2026-08-13 凍結結論不一致')
}
for (const ticker of ['3037', '3711', '8046', '3189']) {
  const row = valuationByTicker.get(ticker)
  if (!(row.q2_gross_margin_pct > row.q1_gross_margin_pct)) throw new Error(`${ticker} Q2 毛利率改善主張不成立`)
}
const wistronValuation = valuationByTicker.get('3231')
const gigabyteValuation = valuationByTicker.get('2376')
const mactechValuation = valuationByTicker.get('8086')
if (!(wistronValuation.q2_gross_margin_pct > wistronValuation.q1_gross_margin_pct)
  || !(wistronValuation.q2_operating_margin_pct > wistronValuation.q1_operating_margin_pct)
  || !(mactechValuation.q2_gross_margin_pct < mactechValuation.q1_gross_margin_pct)
  || !(mactechValuation.q2_eps < mactechValuation.q1_eps)) {
  throw new Error('緯創／宏捷科財報方向對照不成立')
}
const groupedTickers = audienceGroups.flatMap((group) => group.tickers)
if (groupedTickers.length !== 9 || new Set(groupedTickers).size !== 9 || audienceGroups.some((group) => group.names.some((name) => !name))) {
  throw new Error('九檔觀眾導航分組必須一檔不漏、一檔不重複')
}
const newsCompanies = new Set(DATA.news_clippings.flatMap((item) => item.companies))
if (companies.some((row) => !newsCompanies.has(row.name)) || featuredClippings.length !== 4) {
  throw new Error('新聞研究清單必須涵蓋九檔，卡面精選則固定四則')
}

const clippingDataUri = (item) => {
  const path = join(DIR, item.asset)
  const bytes = readFileSync(path)
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  if (sha256 !== item.asset_sha256) {
    throw new Error(`${item.asset} 截圖 hash drift：${sha256}`)
  }
  return `data:image/png;base64,${bytes.toString('base64')}`
}

const topic = '績效 × 估值'
const range = `+${Math.min(...yoy).toFixed(2)}%～+${Math.max(...yoy).toFixed(2)}%`
const wistron = companyByTicker.get('3231')
const wiwynn = companyByTicker.get('6669')
const cards = []

cards.push(coverCard({
  topic,
  ariaLabel: '五月底固定追蹤九家，截至八月十一日六家累積報酬為正；漲過這一輪，現在還能不能追',
  title: '6 家還在賺，<br><span class="o">現在還能追嗎？</span>',
  subtitle: `我從${tracking.started}固定追這 9 家<br>先看成果，再看現在貴不貴`,
  footer: `績效截至 ${performance.end}｜追蹤清單，不是持股單`,
  visual: `<div class="cover-visual cover-performance" aria-label="固定追蹤九家有六家累積報酬為正；緯創、景碩、南電為前三名">
    <div class="cover-score">
      <div class="score-big">6 / 9</div>
      <div class="score-label">累積報酬為正</div>
    </div>
    <div class="cover-leaders">
      <div class="cover-leader-label">前三名都超過 20%</div>
      ${leaders.map((row) => `<div class="cover-leader"><b>${row.name}</b><span>${signed(row.cumulative_return_pct)}</span></div>`).join('')}
    </div>
  </div>`,
}))

cards.push(innerCard({
  topic,
  page: 2,
  role: 'cumulative-score',
  title: '這波震盪，<br><span class="o">6 家還在正報酬</span>',
  lead: `績效算到 ${performance.end}。清單從${tracking.started}固定追；${tracking.exit.name}按原條件退出後，留下這 9 家。`,
  bridge: '7 月營收 9 家全增；但漲過後，現在貴不貴才是下一題。',
  label: '累積成績',
  pull: `緯創這週回檔 2.05%，累積仍有 ${signed(wistron.cumulative_return_pct)}；我看對的是這段趨勢。`,
  visual: `<div class="scoreboard" aria-label="固定追蹤清單六家正報酬、三家負報酬的完整成績">
    <div class="leader-podium">
      ${leaders.map((row, index) => `<div class="leader-card">
        <span class="leader-rank">0${index + 1}</span>
        <b>${row.name}</b>
        <strong>${signed(row.cumulative_return_pct)}</strong>
      </div>`).join('')}
    </div>
    <div class="positive-tail">
      ${cumulativePositive.slice(3).map((row) => `<span><b>${row.name}</b> ${signed(row.cumulative_return_pct)}${row.ticker === '2376' ? '（含息）' : ''}</span>`).join('')}
    </div>
    <div class="negative-disclosure">
      <b>另 3 家為負報酬</b>
      <span>${cumulativeNegative.map((row) => `${row.name} ${signed(row.cumulative_return_pct)}`).join('・')}</span>
    </div>
  </div>`,
}))

cards.push(innerCard({
  topic,
  page: 3,
  role: 'valuation-map',
  title: '我不會把這 9 家<br><span class="o">一起追</span>',
  lead: `股價用 ${valuation.as_of}；技嘉另補 2026-08-14（星期五）盤後 Q2。`,
  bridge: '先看漲最多的三家，價格到底跑到哪裡。',
  label: '估值地圖',
  pull: '6 家目前是正報酬，不等於 6 家現在都便宜。',
  visual: `<div class="valuation-map" aria-label="九家估值分成兩家還能談、三家等財報證明、四家價格先跑">
    <div class="valuation-zone low-zone">
      <div class="zone-count">2</div><div class="zone-label">估值還能談</div>
      <div class="zone-names">${watchableValuation.map((row) => row.name).join('・')}</div>
      <div class="zone-note">緯創財報有撐；技嘉 Q2 後約 ${gigabyteValuation.recomputed_pe.toFixed(1)} 倍</div>
    </div>
    <div class="valuation-zone middle-zone">
      <div class="zone-count">3</div><div class="zone-label">先等答案</div>
      <div class="zone-names">${waitValuation.map((row) => row.name).join('・')}</div>
      <div class="zone-note">緯穎看 P/B；另兩家驗毛利</div>
    </div>
    <div class="valuation-zone high-zone">
      <div class="zone-count">4</div><div class="zone-label">價格先跑</div>
      <div class="zone-names">${pricedAheadValuation.map((row) => row.name).join('・')}</div>
      <div class="zone-note">要等獲利追上</div>
    </div>
  </div>`,
}))

cards.push(innerCard({
  topic,
  page: 4,
  role: 'leaders-valuation',
  extraClass: 'compact-title leader-value-page',
  title: '前三名裡，<br><span class="o">只有緯創估值還低</span>',
  lead: '緯創、景碩、南電累積都超過 20%；但用 P/S 相對河道看，現在已經不是同一個位置。',
  bridge: '再看兩家都在低檔，為什麼答案還是不一樣。',
  label: '前三名估值',
  pull: '景碩、南電的財報有變好；只是股價已經先算進不少期待。',
  visual: `<div class="leader-value-grid" aria-label="累積報酬前三名中，緯創估值低，景碩與南電偏貴">
    ${leaders.map((row) => {
      const value = valuationByTicker.get(row.ticker)
      const label = value.position === 'low' ? '低檔' : '偏貴'
      return `<div class="leader-value-card ${value.position}">
        <div class="leader-value-head"><b>${row.name}</b><span>${signed(row.cumulative_return_pct)}</span></div>
        <div class="value-rank text-rank"><strong>近 3 年</strong><small>${value.position === 'low' ? '低檔' : '高檔'}</small></div>
        <div class="value-method">${value.metric}｜自身近 3 年</div>
        <div class="value-tag">${label}</div>
        <div class="value-finance">毛利率<br><b>Q1 ${value.q1_gross_margin_pct.toFixed(2)}% → Q2 ${value.q2_gross_margin_pct.toFixed(2)}%</b></div>
      </div>`
    }).join('')}
  </div>`,
}))

cards.push(innerCard({
  topic,
  page: 5,
  role: 'low-zone-fundamentals',
  extraClass: 'compact-title low-zone-page',
  title: '同樣在低檔，<br><span class="o">緯創、宏捷科差很多</span>',
  lead: '估值低，只代表價格沒站在自身高位；能不能追，還要看獲利往哪裡走。',
  bridge: '最後把這週的公司消息，接回下一季獲利。',
  label: '低檔對照',
  pull: '我會續看緯創；宏捷科先等毛利率和 EPS 回穩。',
  visual: `<div class="low-value-compare" aria-label="緯創與宏捷科都在自身估值低檔，但財報方向相反">
    <div class="low-value-card">
      <div class="low-value-name">緯創 <span>3231</span></div>
      <div class="low-value-rank text-rank"><strong>近 3 年</strong><small>低檔</small></div>
      <div class="low-value-method">${wistronValuation.metric}｜自身近 3 年</div>
      <div class="financial-lines"><span>毛利率</span><b>Q1 ${wistronValuation.q1_gross_margin_pct}% → Q2 ${wistronValuation.q2_gross_margin_pct}%</b><span>營益率</span><b>Q1 ${wistronValuation.q1_operating_margin_pct}% → Q2 ${wistronValuation.q2_operating_margin_pct}%</b></div>
      <div class="plain-verdict">估值低檔，財報也往上</div>
    </div>
    <div class="low-value-card caution-card">
      <div class="low-value-name">宏捷科 <span>8086</span></div>
      <div class="low-value-rank text-rank"><strong>近 3 年</strong><small>最低一帶</small></div>
      <div class="low-value-method">${mactechValuation.metric}｜自身近 3 年</div>
      <div class="financial-lines"><span>EPS</span><b>Q1 ${mactechValuation.q1_eps} → Q2 ${mactechValuation.q2_eps}</b><span>毛利率</span><b>Q1 ${mactechValuation.q1_gross_margin_pct}% → Q2 ${mactechValuation.q2_gross_margin_pct}%</b></div>
      <div class="plain-verdict">倍數低，獲利還沒止跌</div>
    </div>
  </div>`,
}))

cards.push(innerCard({
  topic,
  page: 6,
  role: 'news-clippings',
  extraClass: 'compact-title news-page',
  title: '消息很多，<br><span class="o">最後還是看獲利</span>',
  lead: '南電擴產、緯創搶客戶、英業達財報、宏捷科擴廠，最後都要回到毛利率和 EPS。',
  bridge: '這就是我現在不會把 9 家一起追的原因。',
  label: '公司事件',
  pull: '四則代表性事件，是下一季的驗證線索，不直接當成漲跌原因。',
  visual: `<div class="news-collage" aria-label="四則公司事件新聞標題拼貼；事件線索不等於已證實的漲跌原因">
    ${featuredClippings.map((item, index) => `<figure class="news-clip news-clip-${index + 1}">
      <div class="news-company">${item.companies.join('・')}</div>
      <img src="${clippingDataUri(item)}" alt="${item.publisher} 原始標題截圖：${item.headline}">
      <figcaption><b>${item.publisher}</b>｜${item.published_at}</figcaption>
    </figure>`).join('')}
  </div>`,
}))

cards.push(sourceCard({
  topic,
  title: '方向看對後，<br><span class="o">更要看價格</span>',
  lead: `9 家裡 ${cumulativePositive.length} 家累積報酬為正；用 ${valuation.as_of}搭最新財報，${watchableValuation.length} 家估值還能談、${waitValuation.length} 家先等答案、${pricedAheadValuation.length} 家價格先跑。`,
  visual: `<div class="final-score final-valuation" aria-label="固定追蹤九家有六家累積報酬為正；兩家估值還能談、三家等財報證明、四家價格先跑">
    <div class="final-count">
      <strong>6 / 9</strong>
      <b>累積報酬為正</b>
      <small>另 3 家為負報酬</small>
    </div>
    <div class="final-value-groups">
      <div class="final-value-row"><b>2 家還能談</b><span>${watchableValuation.map((row) => row.name).join('・')}</span></div>
      <div class="final-value-row"><b>3 家先等答案</b><span>${waitValuation.map((row) => row.name).join('・')}</span></div>
      <div class="final-value-row"><b>4 家價格先跑</b><span>${pricedAheadValuation.map((row) => row.name).join('・')}</span></div>
    </div>
  </div>`,
  cta: `${tracking.next_checkpoint}先看 8 月營收；Q3 財報再看毛利率和 EPS。`,
  source: `<b>績效</b>｜${performance.start_rule}至 ${performance.end}；${performance.basis}。${performance.boundary}。<br><b>估值</b>｜股價截至 ${valuation.as_of}；技嘉補 2026-08-14（星期五）Q2，約 ${gigabyteValuation.recomputed_pe.toFixed(1)} 倍；GDR 靜態稀釋約 ${gigabyteValuation.gdr_static_diluted_pe_range}。三組是研究排序，不是買賣建議。`,
}))

const extraCss = `
.compact-title .h1{font-size:51px;line-height:1.16}
.compact-title .lead{top:205px;font-size:24px;width:925px}
.compact-title .visual-zone{top:320px;height:380px}
.card-cover .cover-title{font-size:86px;line-height:1.1;width:940px;top:112px}
.card-cover .cover-sub{top:330px;font-size:32px}
.cover-performance{height:310px;display:grid;grid-template-columns:400px 1fr;gap:44px;align-items:stretch;padding-top:18px}
.cover-score{border-right:1px solid var(--line);display:flex;flex-direction:column;justify-content:center}
.score-big{font-family:'Gloock',serif;font-size:142px;line-height:.92;color:var(--orange);letter-spacing:-5px}
.score-label{margin-top:18px;font-family:'Noto Serif TC','Songti TC',serif;font-size:31px;font-weight:900;letter-spacing:1px}
.cover-leaders{display:flex;flex-direction:column;justify-content:center;gap:12px}
.cover-leader-label{font-size:25px;font-weight:900;color:var(--gloss);padding-bottom:8px;border-bottom:1px solid var(--line)}
.cover-leader{display:flex;justify-content:space-between;align-items:baseline;font-family:'Noto Serif TC','Songti TC',serif;font-size:31px;font-weight:900}
.cover-leader span{font-family:'Gloock',serif;font-size:36px;color:var(--orange)}
.card-02 .h1{font-size:58px}
.card-02 .lead{top:190px;font-size:24px}
.card-02 .visual-zone{top:292px;height:410px}
.card-02 .pull{bottom:24px;font-size:24px}
.scoreboard{height:100%;border-top:4px solid var(--orange);padding-top:16px}
.leader-podium{display:grid;grid-template-columns:repeat(3,1fr);gap:18px;height:210px}
.leader-card{position:relative;border:1px solid var(--line);padding:20px 20px 16px;display:flex;flex-direction:column;justify-content:flex-end}
.leader-rank{position:absolute;top:14px;right:16px;font-family:'Gloock',serif;font-size:34px;color:var(--micro)}
.leader-card b{font-family:'Noto Serif TC','Songti TC',serif;font-size:31px;font-weight:900}
.leader-card strong{font-family:'Gloock',serif;font-size:51px;line-height:1.1;color:var(--orange);font-weight:400}
.positive-tail{height:78px;display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid var(--line);font-family:'Noto Serif TC','Songti TC',serif;font-size:25px;font-weight:700}
.positive-tail b{font-weight:900}
.negative-disclosure{height:84px;padding-top:15px;display:grid;grid-template-columns:215px 1fr;gap:16px;align-items:start;color:var(--gloss);font-size:24px;font-weight:700}
.negative-disclosure b{font-family:'Noto Serif TC','Songti TC',serif;color:var(--ink);font-size:25px}
.card-03 .visual-zone{top:322px;height:365px}
.card-03 .pull{bottom:22px}
.resilience-grid{height:100%;display:grid;grid-template-columns:1fr 1fr;gap:28px;border-top:4px solid var(--orange);padding-top:18px}
.resilience-card{border:1px solid var(--line);padding:24px 26px}
.resilience-name{font-family:'Noto Serif TC','Songti TC',serif;font-size:34px;font-weight:900;padding-bottom:18px;border-bottom:1px solid var(--line)}
.resilience-name span{font-family:'PlexMono',monospace;font-size:24px;color:var(--micro)}
.resilience-stats{height:235px;display:grid;grid-template-columns:1fr 1fr;align-items:center;gap:20px}
.resilience-stats>div{display:flex;flex-direction:column;gap:12px}
.resilience-stats small{font-size:24px;font-weight:900;color:var(--gloss)}
.resilience-stats strong{font-family:'Gloock',serif;font-size:50px;line-height:1;font-weight:400}
.weekly-return{color:var(--gloss)}
.cumulative-return{color:var(--orange)}
.card-04 .visual-zone{top:320px;height:386px}
.card-04 .pull{bottom:32px;font-size:25px}
.group-result{height:100%;display:grid;grid-template-columns:1fr 1fr;gap:24px;border-top:4px solid var(--orange);padding-top:18px}
.result-column{border:1px solid var(--line);padding:22px 24px;background:rgba(255,255,255,.13)}
.result-head{display:flex;justify-content:space-between;align-items:baseline;padding-bottom:16px;border-bottom:1px solid var(--line)}
.result-head b{font-family:'Noto Serif TC','Songti TC',serif;font-size:30px;font-weight:900}
.result-head span{font-family:'PlexMonoB',monospace;font-size:25px;color:var(--gloss)}
.hot-result .result-head span{color:var(--orange)}
.result-list{padding-top:30px;font-family:'Noto Serif TC','Songti TC',serif;font-size:27px;font-weight:700;line-height:1.8;letter-spacing:.5px}
.result-list b{color:var(--orange)}
.result-list em{font-style:normal;color:var(--gloss)}
.news-page .h1{font-size:48px}
.card-05 .visual-zone{top:315px;height:390px}
.card-05 .lead{top:205px}
.card-05 .pull{bottom:20px;font-size:24px}
.news-collage{position:absolute;inset:0}
.news-clip{position:absolute;margin:0;background:#fffaf0;border:1px solid #b9ae9d;padding:8px 9px 7px;box-shadow:0 8px 18px rgba(35,32,27,.16)}
.news-clip img{display:block;width:100%;height:auto;background:#fff}
.news-company{display:inline-block;margin:0 0 6px;padding:4px 12px;background:var(--orange);color:#fff;font-size:26px;font-weight:900;letter-spacing:1px;line-height:1.2}
.news-clip figcaption{margin-top:6px;font-size:24px;font-weight:700;line-height:1.25;color:var(--gloss);white-space:nowrap}
.news-clip figcaption b{color:var(--ink);font-weight:900}
.news-clip-1{left:8px;top:8px;width:470px;transform:rotate(-1.2deg);z-index:1}
.news-clip-2{right:8px;top:4px;width:470px;transform:rotate(1deg);z-index:2}
.news-clip-3{left:10px;top:210px;width:460px;transform:rotate(.7deg);z-index:3}
.news-clip-4{right:10px;top:210px;width:460px;transform:rotate(-1deg);z-index:4}
.card-06 .h1{font-size:51px}
.card-06 .lead{top:200px;font-size:24px}
.card-06 .visual-zone{top:310px;height:401px}
.card-06 .pull{bottom:32px}
.company-contrast{height:100%;display:grid;grid-template-columns:1fr 1fr;gap:28px;border-top:4px solid var(--orange);padding-top:18px}
.contrast-card{border:1px solid var(--line);padding:18px 25px;position:relative}
.contrast-name{font-family:'Noto Serif TC','Songti TC',serif;font-size:31px;font-weight:900}
.contrast-name span{font-family:'PlexMono',monospace;font-size:24px;color:var(--micro)}
.contrast-return{font-family:'Gloock',serif;font-size:74px;line-height:1.1;margin:17px 0 12px}
.up-return{color:var(--orange)}
.down-return{color:var(--gloss)}
.contrast-facts{border-top:1px solid var(--line);padding-top:14px;font-size:24px;font-weight:700;line-height:1.55;color:var(--gloss)}
.contrast-facts b{color:var(--ink)}
.card-07 .lead{top:198px}
.card-07 .visual-zone{top:300px;height:395px}
.card-07 .pull{bottom:0}
.final-score{height:100%;display:grid;grid-template-columns:390px 1fr;gap:36px;border-top:4px solid var(--orange);border-bottom:1px solid #6F665B;padding:18px 0}
.final-count{border-right:1px solid #6F665B;display:flex;flex-direction:column;justify-content:center}
.final-count strong{font-family:'Gloock',serif;font-size:112px;line-height:.95;color:var(--orange);font-weight:400}
.final-count b{margin-top:14px;font-family:'Noto Serif TC','Songti TC',serif;font-size:29px;color:var(--cream)}
.final-count small{margin-top:8px;font-size:24px;color:#D8CDBA}
.final-leaders{display:flex;flex-direction:column;justify-content:center;gap:12px;padding-right:4px}
.final-label{font-size:24px;font-weight:900;color:#D8CDBA;padding-bottom:8px;border-bottom:1px solid #6F665B}
.final-row{display:flex;justify-content:space-between;align-items:baseline;font-family:'Noto Serif TC','Songti TC',serif;font-size:27px;font-weight:900;color:var(--cream)}
.final-row b{font-family:'Gloock',serif;font-size:31px;color:var(--orange);font-weight:400}
.final-revenue{margin-top:6px;padding-top:12px;border-top:1px solid #6F665B;font-size:24px;font-weight:900;color:#D8CDBA}
.card-cover .cover-title{font-size:78px;line-height:1.12;top:112px;letter-spacing:3px}
.card-cover .cover-sub{top:318px;font-size:31px}
.card-03 .h1{font-size:61px}
.card-03 .lead{top:202px;font-size:25px}
.card-03 .visual-zone{top:315px;height:390px}
.card-03 .pull{bottom:25px}
.valuation-map{height:100%;display:grid;grid-template-columns:repeat(3,1fr);gap:18px;border-top:4px solid var(--orange);padding-top:18px}
.valuation-zone{border:1px solid var(--line);padding:20px 20px 18px;display:flex;flex-direction:column;position:relative;background:rgba(255,255,255,.12)}
.valuation-zone.low-zone{border-top:7px solid var(--orange)}
.valuation-zone.middle-zone{border-top:7px solid var(--ink)}
.valuation-zone.high-zone{border-top:7px solid var(--gloss)}
.zone-count{font-family:'Gloock',serif;font-size:76px;line-height:1;color:var(--orange)}
.middle-zone .zone-count,.high-zone .zone-count{color:var(--ink)}
.zone-label{margin-top:7px;font-family:'Noto Serif TC','Songti TC',serif;font-size:29px;font-weight:900;line-height:1.25}
.zone-names{margin-top:23px;padding-top:17px;border-top:1px solid var(--line);font-family:'Noto Serif TC','Songti TC',serif;font-size:25px;font-weight:900;line-height:1.65}
.zone-note{margin-top:auto;padding-top:13px;color:var(--gloss);font-size:24px;font-weight:700;line-height:1.35}
.leader-value-page .visual-zone{top:315px;height:395px}
.leader-value-page .pull{bottom:24px;font-size:24px}
.leader-value-grid{height:100%;display:grid;grid-template-columns:repeat(3,1fr);gap:18px;border-top:4px solid var(--orange);padding-top:18px}
.leader-value-card{border:1px solid var(--line);padding:17px 18px 15px;position:relative}
.leader-value-card.low{border-top:7px solid var(--orange)}
.leader-value-card.high{border-top:7px solid var(--gloss)}
.leader-value-head{display:flex;justify-content:space-between;align-items:baseline;padding-bottom:13px;border-bottom:1px solid var(--line)}
.leader-value-head b{font-family:'Noto Serif TC','Songti TC',serif;font-size:30px;font-weight:900}
.leader-value-head span{font-family:'Gloock',serif;font-size:29px;color:var(--orange)}
.value-rank{margin-top:14px;display:flex;align-items:baseline;gap:7px}
.value-rank strong{font-family:'Gloock',serif;font-size:46px;font-weight:400;line-height:1;color:var(--ink)}
.value-rank small{font-size:24px;font-weight:900;color:var(--gloss)}
.text-rank strong{font-family:'Noto Serif TC','Songti TC',serif;font-size:29px;font-weight:900}
.text-rank small{font-family:'Noto Serif TC','Songti TC',serif;color:var(--orange)}
.value-method{margin-top:9px;font-size:24px;font-weight:800;color:var(--gloss);line-height:1.25}
.value-tag{position:absolute;right:18px;top:87px;padding:5px 11px;background:var(--ink);color:var(--cream);font-size:24px;font-weight:900}
.leader-value-card.low .value-tag{background:var(--orange)}
.value-finance{position:absolute;left:18px;right:18px;bottom:16px;padding-top:13px;border-top:1px solid var(--line);font-size:24px;font-weight:700;line-height:1.4;color:var(--gloss)}
.value-finance b{color:var(--ink);font-size:25px}
.low-zone-page .visual-zone{top:315px;height:395px}
.low-zone-page .pull{bottom:22px;font-size:25px}
.low-value-compare{height:100%;display:grid;grid-template-columns:1fr 1fr;gap:26px;border-top:4px solid var(--orange);padding-top:18px}
.low-value-card{border:1px solid var(--line);border-top:7px solid var(--orange);padding:18px 24px;position:relative}
.low-value-card.caution-card{border-top-color:var(--gloss)}
.low-value-name{font-family:'Noto Serif TC','Songti TC',serif;font-size:32px;font-weight:900;padding-bottom:12px;border-bottom:1px solid var(--line)}
.low-value-name span{font-family:'PlexMono',monospace;font-size:24px;color:var(--micro)}
.low-value-rank{margin-top:13px;display:flex;align-items:baseline;gap:9px}
.low-value-rank strong{font-family:'Gloock',serif;font-size:47px;font-weight:400;line-height:1}
.low-value-rank small{font-size:24px;font-weight:900;color:var(--orange)}
.low-value-rank.text-rank strong{font-family:'Noto Serif TC','Songti TC',serif;font-size:29px;font-weight:900}
.low-value-method{margin-top:8px;font-size:24px;font-weight:800;color:var(--gloss)}
.financial-lines{margin-top:14px;padding-top:12px;border-top:1px solid var(--line);display:grid;grid-template-columns:90px 1fr;gap:7px 12px;font-size:24px;line-height:1.25}
.financial-lines span{color:var(--gloss);font-weight:800}
.financial-lines b{font-weight:900}
.plain-verdict{position:absolute;left:24px;right:24px;bottom:16px;padding:8px 10px;background:var(--ink);color:var(--cream);font-family:'Noto Serif TC','Songti TC',serif;font-size:25px;font-weight:900;text-align:center}
.caution-card .plain-verdict{background:var(--gloss)}
.card-06.news-page .visual-zone{top:310px;height:401px}
.card-06.news-page .pull{bottom:28px;font-size:24px}
.final-value-groups{display:flex;flex-direction:column;justify-content:center;gap:13px;padding-right:4px}
.final-value-row{padding:11px 0 12px;border-bottom:1px solid #6F665B;display:flex;flex-direction:column;gap:5px}
.final-value-row:last-child{border-bottom:0}
.final-value-row b{font-family:'Noto Serif TC','Songti TC',serif;font-size:28px;color:var(--orange)}
.final-value-row span{font-family:'Noto Serif TC','Songti TC',serif;font-size:24px;font-weight:800;color:var(--cream);line-height:1.35}
`

writeFileSync(OUTPUT, documentHtml({
  title: '韭菜之聲 EP45｜固定追蹤清單績效與估值',
  cards,
  extraCss,
}))

console.log(`GENERATED ${OUTPUT}`)
console.log(`ASSERT ${cumulativePositive.length} positive ${cumulativeNegative.length} negative cumulative | 9/9 revenue YoY positive | ${weeklyUp.length} up ${weeklyDown.length} down weekly | range ${range}`)
