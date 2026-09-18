import {chromium} from '../../docs/self-media/node_modules/playwright/index.mjs';
import fs from 'node:fs/promises';import path from 'node:path';import assert from 'node:assert/strict';
const dir='.tmp/course-evidence-closure-20260915',target=process.env.COURSE_HTML||'docs/self-media/lecture/新手投資講座/奎叔完整備課-2026-09-15.html';
const j=JSON.parse(await fs.readFile(dir+'/market-results.json','utf8'));
const browser=await chromium.launch({headless:true,executablePath:'/Users/chenkuichen/Library/Caches/ms-playwright/chromium_headless_shell-1217/chrome-headless-shell-mac-arm64/chrome-headless-shell'});
const p=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[],checks=[];
p.on('pageerror',e=>errors.push(e.message));await p.goto('file://'+path.resolve(target));
await p.locator('nav a[href="#seg-evidence"]').click();
for(const d of await p.locator('#seg-evidence > details').all())await d.evaluate(e=>e.open=true);
const getRows=loc=>loc.evaluateAll(rs=>rs.map(r=>[...r.querySelectorAll('td')].map(e=>e.innerText.trim())));
const rows=await getRows(p.locator('#ev-market-table tbody tr'));assert.equal(rows.length,30);
const near=(txt,v,places=2)=>assert(Math.abs(Number(txt.replaceAll(',','').replaceAll('+',''))-v)<.51*10**(-places),`${txt} != ${v}`);
for(const [i,s] of j.stocks.entries()){
const r=rows[i];assert.equal(r[0],s.group);assert(r[1].includes(s.stock_id));
const vals=[s.close,s.returns['20'].adjusted_change_pct,s.returns['20'].difference_pp,s.returns['60'].adjusted_change_pct,s.returns['60'].difference_pp,s.activity.amount_ratio,s.august_revenue.yoy_pct];assert.equal(r.length,9);vals.forEach((v,k)=>near(r[k+2],v));}
checks.push('30 stocks: all seven price, relative-return, activity and revenue cells match frozen canonical values');
const chipTable=p.locator('#seg-evidence table').filter({has:p.locator('th', {hasText:'5日法人淨買張'})});
const cr=await getRows(chipTable.locator('tbody tr'));assert.equal(cr.length,9);
for(const [i,s] of j.chips.entries()){const r=cr[i];assert(r[0].includes(s.stock_id));const vals=[s.flow['5'].net_lots,s.flow['20'].net_lots,s.flow['20'].net_to_volume_pct,s.flow.matched_holdings.net_lots,s.big_change_pp,s.small_change_pp,s.holdings[0].custody_shares,s.holdings[1].custody_shares];vals.forEach((v,k)=>near(r[k+1],v,k===2?2:k>=6?0:3));}
checks.push('9 stocks: all 72 flow, holding change and denominator cells match canonical values, including five-day selling');
const candidates=await p.locator('#seg-candidates').innerText();for(const name of ['雙鴻 3324','健策 3653'])assert(candidates.includes(name));assert(!candidates.includes('也未取得與奇鋐相同的法人／集保交叉資料'));assert(candidates.includes('497,429'));
for(const group of [...new Set(j.stocks.map(s=>s.group))]){await p.locator('#ev-filter').selectOption({label:group});assert.equal(await p.locator('#ev-market-table tbody tr:visible').count(),j.stocks.filter(s=>s.group===group).length);}
await p.locator('#ev-clear').click();assert.equal(await p.locator('#ev-market-table tbody tr:visible').count(),30);
await p.locator('#ev-filter').evaluate(e=>{const o=new Option('驗證無樣本','__none__');e.add(o);e.value='__none__';e.dispatchEvent(new Event('change',{bubbles:true}));});
assert.equal(await p.locator('#ev-market-table tbody tr:visible').count(),0);assert(await p.getByText('這個類別目前沒有樣本',{exact:false}).isVisible());await p.locator('#ev-clear').click();assert.equal(await p.locator('#ev-market-table tbody tr:visible').count(),30);
checks.push('all category filters, empty state and reset work');
const txt=await p.locator('#seg-evidence').innerText();for(const term of ['2026-09-08','2026-08-21','2026-09-11','CMoney'])assert(txt.includes(term));
const badLinks=await p.locator('a[href]').evaluateAll(as=>as.filter(a=>!a.closest('#archive-root')&&!a.closest('#archive-body')).map(a=>a.getAttribute('href')).filter(h=>h&&!h.startsWith('#')&&!/^https?:|^mailto:|^data:|^blob:/.test(h)));assert.deepEqual(badLinks,[]);
const ids=await p.locator('[id]').evaluateAll(es=>es.map(e=>e.id));assert.equal(ids.length,new Set(ids).size);
const anchors=await p.locator('a[href^="#"]').evaluateAll(as=>as.map(a=>a.getAttribute('href').slice(1)).filter(Boolean));for(const a of anchors)assert(ids.includes(a),'broken #'+a);
checks.push('date labels, source links, duplicate IDs and internal anchors checked');
await p.screenshot({path:dir+'/desktop-evidence.png'});await p.setViewportSize({width:375,height:812});await p.locator('nav a[href="#seg-evidence"]').click();assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await p.screenshot({path:dir+'/mobile-evidence.png'});
for(const table of await p.locator('#seg-evidence table').all()){await table.scrollIntoViewIfNeeded();assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));}
checks.push('375px evidence tables scroll internally without whole-page overflow');assert.deepEqual(errors,[]);
await fs.writeFile(dir+'/evidence-verification.json',JSON.stringify({status:'PASS',target,checks,errors,scope:'actual local browser interaction and source parity; not authenticated native-viewer click testing'},null,2));console.log(JSON.stringify({status:'PASS',checks},null,2));await browser.close();
