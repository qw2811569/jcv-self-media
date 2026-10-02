#!/usr/bin/env node
// 週三頁面只呈現已排出相對機會的季度；從機械課表、Q4 機會判斷與逐週散文同步生成。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const podcast = path.resolve(here, '..')
const curriculum = JSON.parse(fs.readFileSync(path.join(podcast, 'data/industry-map-curriculum.json'), 'utf8'))
const q4 = JSON.parse(fs.readFileSync(path.join(podcast, 'data/q4-2026-opportunities.json'), 'utf8'))
const roadmap = fs.readFileSync(path.join(podcast, 'industry-map-roadmap.md'), 'utf8')
const target = path.join(here, 'weekly-plan.html')
const check = process.argv.includes('--check')
if (process.argv.slice(2).some(arg => arg !== '--check')) throw new Error('Usage: node build-weekly-plan.mjs [--check]')
if (curriculum.weeks.length !== 25 || q4.weeks.length !== 14) throw new Error('週次不完整')
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]))
const sectors = new Map(q4.sectors.map(sector => [sector.id, sector]))
for (const row of q4.weeks) {
  const week = curriculum.weeks[row.week - 1]
  const sector = sectors.get(row.sector)
  if (!week || !sector || week.topic_id !== sector.id || week.topic_label !== sector.name || week.subtitle !== row.angle) throw new Error(`W${row.week} 機會與課表不同步`)
  if (!roadmap.includes(`### W${String(row.week).padStart(2,'0')} · ${week.air_date}(Wed) ｜ ${sector.name}：${row.angle}`)) throw new Error(`W${row.week} 散文標題不同步`)
}
const sourceHtml = q4.source_refs.map(item => `<li>${esc(item)}</li>`).join('')
let q4Pending = true
if (q4.status === 'adopted') {
  if (!q4.recheck?.result_path) throw new Error('adopted 主線缺重算結果')
  const recheckPath = path.resolve(podcast, q4.recheck.result_path)
  if (!recheckPath.startsWith(`${podcast}${path.sep}`)) throw new Error('重算結果路徑越界')
  const result = JSON.parse(fs.readFileSync(recheckPath, 'utf8'))
  if (!/^2026-\d{2}-\d{2}\([A-Za-z]{3}\)$/u.test(result.as_of ?? '') || result.as_of.slice(0, 10) < '2026-09-29'
    || result.decision !== 'adopted' || !Array.isArray(result.ranking) || result.ranking[0] !== q4.weeks[0].sector
    || !result.researcher || result.cross_model_review?.status !== 'PASS'
    || !result.cross_model_review?.reviewer || result.cross_model_review.reviewer === result.researcher) {
    throw new Error('重算結果缺錄音前日期、主線順位或獨立複審')
  }
  q4Pending = false
}
const planLabel = q4Pending ? '週三備課提案 · 9/29 重算' : '週三產業主線 · 已重算'
const planDetail = q4Pending ? 'W04 尚待 2026-09-29(Tue) 收盤重排；' : 'W04 已依當週研究重排；'
const planFooter = q4Pending ? '主持人備課提案 · W04 尚未定案。' : '主持人備課用 · W04 已複審。'
const conditionalHtml = q4.conditional_seats.map(item => `<div class="conditional-row"><strong>${esc(item.name)} <small>${esc(item.score)}</small></strong><span>${esc(item.gap)}</span></div>`).join('')
const sectorHtml = q4.sectors.map((sector, i) => `<article class="sector" id="sector-${esc(sector.id)}">
  <header><span class="sector-no">0${i+1}</span><span class="stance">${esc(sector.stance)}</span></header>
  <h3>${esc(sector.name)}</h3><p class="sector-story">${esc(sector.story)}</p>
  <div class="factor"><b>因子狀態</b><span>${esc(sector.factor)}</span></div>
  <dl><div><dt>具名比較</dt><dd>${esc(sector.names)}</dd></div><div><dt>買價與分數</dt><dd>${esc(sector.price)}</dd></div><div><dt>下一個數字</dt><dd>${esc(sector.next)}</dd></div><div><dt>改判點</dt><dd>${esc(sector.lose)}</dd></div></dl>
</article>`).join('\n')
const weeksHtml = q4.weeks.map(row => {
  const week = curriculum.weeks[row.week - 1]
  const sector = sectors.get(row.sector)
  return `<article class="week${row.week >= 9 ? ' agenda' : ''}" data-date="${week.air_date}" id="w${String(row.week).padStart(2,'0')}">
  <div class="date"><span>W${String(row.week).padStart(2,'0')}</span><time datetime="${week.air_date}">${week.air_date}(Wed)</time></div>
  <div class="episode"><h3>${esc(row.angle)}</h3><p>${esc(row.comparison)}</p></div>
  <div class="episode-proof"><b>這週等什麼</b><p>${esc(row.trigger)}</p>${row.week >= 9 ? '<small>10/28 重估後定案</small>' : ''}</div>
</article>`
}).join('\n')
const html = `<!doctype html>
<html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#efe9dc"><meta name="description" content="韭菜之聲週三產業單元：2026 年第四季相對機會、三個優先研究席與每週催化。"><title>本季看哪條產業線｜韭菜之聲</title>
<style>
:root{--paper:#efe9dc;--white:#fbf8f0;--ink:#1e2926;--muted:#5d6763;--red:#a34e36;--green:#315a4e;--line:#bdb9aa;--serif:"Noto Serif TC","Songti TC",serif;--sans:"Noto Sans TC","PingFang TC",sans-serif}*{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;background:var(--paper);color:var(--ink);font:16px/1.65 var(--sans)}a{color:inherit;text-underline-offset:4px}.wrap{max-width:1320px;margin:auto;padding:0 40px}.mast{border-bottom:1px solid var(--line)}.mast .wrap{display:flex;justify-content:space-between;align-items:center;gap:24px;min-height:68px}.brand{font-weight:900;letter-spacing:.08em;text-decoration:none}.mast nav{display:flex;gap:22px;font-size:14px}.hero{padding:74px 0 54px;border-bottom:2px solid var(--ink);display:grid;grid-template-columns:minmax(0,1.6fr) minmax(250px,.65fr);gap:75px}.eyebrow,.section-kicker{font-size:13px;font-weight:800;letter-spacing:.13em;color:var(--red)}h1,h2,h3,p{margin-top:0}.hero h1{font:700 clamp(43px,5.5vw,76px)/1.19 var(--serif);letter-spacing:-.055em;margin:22px 0 30px}.hero h1 em{font-style:normal;color:var(--red)}.lead{font-size:22px;line-height:1.55;max-width:780px}.jump{display:inline-block;margin-top:2px;padding:7px 0;border-bottom:2px solid var(--red);font-weight:800;color:var(--red);text-decoration:none}.hero-side{border-top:5px solid var(--red);align-self:end;padding-top:22px}.hero-side b{display:block;font:700 26px/1.35 var(--serif)}.hero-side p{color:var(--muted);margin:13px 0 0}.ribbon{display:grid;grid-template-columns:1fr 2fr;gap:36px;background:var(--ink);color:var(--white);padding:23px 30px;margin:38px 0 70px}.ribbon strong{font-size:18px}.ribbon p{margin:0}.section-head{display:flex;align-items:end;justify-content:space-between;gap:25px;border-bottom:2px solid var(--ink);padding-bottom:20px;margin-bottom:28px}.section-head h2{font:700 clamp(30px,3vw,45px)/1.3 var(--serif);margin:5px 0 0}.section-head p{max-width:470px;margin:0;color:var(--muted)}.sector-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:20px;margin-bottom:76px}.sector{background:var(--white);border:1px solid #d6d1c4;border-top:5px solid var(--red);padding:27px 29px;min-width:0}.sector:nth-child(n+4){border-top-color:var(--green)}.sector header{display:flex;justify-content:space-between;align-items:baseline}.sector-no{font:700 23px var(--serif);color:var(--red)}.stance{font-size:13px;font-weight:800;color:var(--green);letter-spacing:.08em}.sector h3{font:700 34px/1.35 var(--serif);margin:12px 0}.sector-story{font-size:18px;line-height:1.75;min-height:5.2em}.factor{display:flex;align-items:baseline;gap:20px;padding:12px 0;border-top:1px solid var(--line);border-bottom:1px solid var(--line);font-size:15px}.factor b{font-size:13px;color:var(--muted)}.factor span{font-weight:800;color:var(--red);font-size:20px}.sector dl{margin:15px 0 0}.sector dl div{display:grid;grid-template-columns:76px 1fr;gap:8px;padding:8px 0}.sector dt{font-size:13px;font-weight:800;color:var(--muted)}.sector dd{margin:0}.sources{margin:-40px 0 62px;border-bottom:1px solid var(--line);padding:0 4px 22px}.sources summary{font-size:14px;font-weight:800;cursor:pointer;color:var(--green)}.sources ol{margin:12px 0 0;padding-left:22px;color:var(--muted);font-size:14px}.sources li{margin:4px 0}.conditional{display:grid;grid-template-columns:180px 1fr;gap:22px;border-top:2px solid var(--ink);padding:22px 0;margin:-40px 0 28px}.conditional h3{font:700 23px var(--serif);margin:0}.conditional-row{display:grid;grid-template-columns:220px 1fr;gap:16px;padding:9px 0;border-bottom:1px solid var(--line)}.conditional-row strong{font-size:15px}.conditional-row small{font-weight:500;color:var(--muted)}.conditional-row span{color:var(--muted);font-size:14px}.watch{border-left:4px solid var(--green);padding:14px 23px;margin:-40px 0 72px;background:#e6e9df}.watch b{font-size:15px}.watch p{margin:3px 0 0;color:var(--muted)}.weeks{margin-bottom:58px}.week{display:grid;grid-template-columns:170px minmax(0,1.4fr) minmax(190px,.75fr);gap:25px;padding:26px 12px;border-bottom:1px solid var(--line)}.week:first-child{border-top:1px solid var(--line)}.week.agenda{background:#e7e5dc}.week.next{background:var(--white);border-left:5px solid var(--red);padding-left:19px}.date span{display:block;color:var(--red);font:700 30px var(--serif)}.date time{font-size:13px;white-space:nowrap}.tag{font-size:12px;font-weight:800;color:var(--green);letter-spacing:.07em}.episode h3{font:700 25px/1.4 var(--serif);margin:7px 0}.episode p{font-size:15px;color:var(--muted);margin:0}.episode-proof{border-left:2px solid var(--red);padding-left:18px}.episode-proof b{font-size:13px;color:var(--red)}.episode-proof p{font-weight:700;margin:6px 0}.episode-proof small{font-size:13px;color:var(--muted)}.next-quarter{border:1px solid var(--line);padding:28px 32px;margin-bottom:70px;background:#e8e5d9;display:grid;grid-template-columns:210px 1fr;gap:25px}.next-quarter h2{font:700 27px var(--serif);margin:0}.next-quarter p{margin:0}.footer{border-top:2px solid var(--ink);padding:27px 0 45px;color:var(--muted);font-size:13px}.footer .wrap{display:flex;justify-content:space-between;gap:20px}
@media(max-width:950px){.wrap{padding:0 22px}.hero{gap:30px}.sector-grid{grid-template-columns:1fr}.sector-story{min-height:0}.week{grid-template-columns:125px 1fr}.episode-proof{grid-column:2}}@media(max-width:640px){.conditional,.conditional-row{grid-template-columns:1fr;gap:4px}.mast .wrap{min-height:62px}.mast nav{gap:12px;font-size:12px}.hero{grid-template-columns:1fr;padding:48px 0 36px}.hero h1{font-size:42px}.lead{font-size:18px}.hero-side b{font-size:21px}.ribbon,.next-quarter{grid-template-columns:1fr;gap:10px}.ribbon{margin:25px 0 50px}.section-head{display:block}.section-head p{margin-top:12px}.sector{padding:22px}.sector h3{font-size:27px}.sector dl div{grid-template-columns:75px 1fr}.week{grid-template-columns:1fr;gap:8px;padding:22px 4px}.date{display:flex;gap:12px;align-items:baseline}.date span{font-size:21px}.episode h3{font-size:22px}.episode-proof{grid-column:1}.footer .wrap{display:block}}
</style></head><body><header class="mast"><div class="wrap"><a class="brand" href="./">韭菜之聲　/　產業地圖</a><nav><a href="./">總覽</a><a href="https://34-80-207-76.sslip.io/invest-class/materials/market-observer.html">全市場觀察器 ↗</a></nav></div></header><main class="wrap"><section class="hero"><div><span class="eyebrow">2026 年第四季 · ${esc(planLabel)}</span><h1>第四季，<br><em>先追哪條生意？</em></h1><p class="lead">${esc(q4.verdict)}</p><a class="jump" id="nextJump" href="#w04">看下一集 W04 ↓</a></div><aside class="hero-side"><b>先看機會，再決定每週講什麼。</b><p>資料截點：${esc(q4.market_cutoff)}。${esc(planDetail)}每次錄音按新價、營收、財報與籌碼修訂未播週次。</p></aside></section><div class="ribbon" id="cashRibbon" data-valid-through="${esc(q4.cash_valid_through)}"><strong>2026-09-25(Fri) 的資金判斷</strong><p>${esc(q4.cash_rule)}</p></div><details class="sources"><summary>看排序與資料截點</summary><ol>${sourceHtml}</ol><p><a href="https://34-80-207-76.sslip.io/invest-class/materials/market-observer.html">打開 20 方向全市場觀察器 ↗</a></p></details><section id="choices"><div class="section-head"><div><span class="section-kicker">本季研究席</span><h2>三個優先研究席</h2></div><p>9/18 全市場同規則篩出的三個優先席。CCL 暫列主線；每次錄音前用新數字重算。</p></div><div class="sector-grid">${sectorHtml}</div><div class="conditional"><h3>條件追蹤席</h3><div>${conditionalHtml}</div></div><div class="watch"><b>資金轉強，尚未入席</b><p>${esc(q4.abf_challenger.story)} ${esc(q4.watchlist)}</p></div></section><section id="episodes"><div class="section-head"><div><span class="section-kicker">逐週追蹤</span><h2>每週三，把主線追深</h2></div><p>同一族群可以連續深挖；若市場證據改變，未播題目會跟著改，不靠月份輪流介紹產業。</p></div><div class="weeks">${weeksHtml}</div></section><aside class="next-quarter"><h2>2027 年第一季</h2><p>播出日期已排到 2027-02-24(Wed)；看好族群尚待 2026 年底重新比較。這裡先不把 CES、財報月份當成已證明會漲的產業。</p></aside></main><footer class="footer"><div class="wrap"><span>${esc(planFooter)}排程編寫 ${esc(q4.schedule_written)} · 研究分數 ${esc(q4.research_cutoff)} · 台股行情 ${esc(q4.market_cutoff)}。</span><span><a href="./#trade-map">產業接棒圖</a></span></div></footer><script>(()=>{const parts=new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()),get=k=>parts.find(p=>p.type===k).value,today=get('year')+'-'+get('month')+'-'+get('day');document.querySelectorAll('.week').forEach(el=>{if(!document.querySelector('.week.next')&&el.dataset.date>=today)el.classList.add('next')});const jump=document.getElementById('nextJump'),next=document.querySelector('.week.next');if(jump&&next){jump.href='#'+next.id;jump.textContent='看下一集 '+next.querySelector('.date span').textContent+' ↓'}const cash=document.getElementById('cashRibbon');if(cash&&today>cash.dataset.validThrough){cash.querySelector('strong').textContent='舊資金判斷已到期';cash.querySelector('p').textContent='請以最新一集與當日市場資料重估。'}})()</script></body></html>
`
if (check) {
  if (!fs.existsSync(target) || fs.readFileSync(target,'utf8') !== html) throw new Error('weekly-plan.html 與課表／本季判斷不同步；請重建')
  console.log(`PASS weekly-plan.html · Q4 ${q4.weeks.length} 週 · ${q4.sectors.length} 產業`)
} else {
  fs.writeFileSync(target, html)
  console.log(`${target} · Q4 ${q4.weeks.length} 週 · ${q4.sectors.length} 產業`)
}
