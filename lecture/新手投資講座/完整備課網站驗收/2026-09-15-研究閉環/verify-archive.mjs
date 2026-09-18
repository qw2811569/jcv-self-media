import {chromium} from '../../docs/self-media/node_modules/playwright/index.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
const dir='.tmp/course-evidence-closure-20260915';
const original=await fs.readFile('.tmp/course-native-artifact-20260915/archive-2026-09-11-90min.html','utf8');
const browser=await chromium.launch({headless:true,executablePath:'/Users/chenkuichen/Library/Caches/ms-playwright/chromium_headless_shell-1217/chrome-headless-shell-mac-arm64/chrome-headless-shell'});
const context=await browser.newContext({viewport:{width:375,height:812}});
const card={c1:'LEGACY_CARD_RETAINED_1303',c2:'My old materials note'}, checklist={'check-0':true,'check-1':false};
await context.addInitScript(({card,checklist})=>{localStorage.setItem('invest-class-coach-card',JSON.stringify(card));localStorage.setItem('invest-class-coach-checklist',JSON.stringify(checklist));},{card,checklist});
const p=await context.newPage(),errors=[],remote=[];p.on('pageerror',e=>errors.push(e.message));p.on('request',r=>{if(/^https?:/.test(r.url()))remote.push(r.url());});
await p.goto('file://'+path.resolve('docs/self-media/lecture/新手投資講座/奎叔完整備課-2026-09-15.html'));
assert.match(await p.locator('#seg-archive').textContent(),/LEGACY_CARD_RETAINED_1303/);
assert.deepEqual(await p.evaluate(()=>JSON.parse(localStorage.getItem('invest-class-coach-card'))),card);
assert.deepEqual(await p.evaluate(()=>JSON.parse(localStorage.getItem('invest-class-coach-checklist'))),checklist);
const strings=[];function walk(v){if(typeof v==='string')strings.push(v);else if(v&&typeof v==='object')Object.values(v).forEach(walk);}
for(const raw of await p.locator('script[type="application/json"]').allTextContents())walk(JSON.parse(raw));
assert(strings.includes(original),'full prior native HTML must survive byte-equivalent UTF-8 round trip');
const d=p.locator('#seg-archive details').first();if(await d.count()){await d.locator('summary').click();assert(await d.getAttribute('open')!==null);}
assert(await p.locator('#seg-archive pre').count()>0);assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
await p.locator('#seg-archive').scrollIntoViewIfNeeded();await p.screenshot({path:dir+'/mobile-archive.png'});
await p.locator('#search').fill('LEGACY_CARD_RETAINED_1303');await p.waitForTimeout(250);assert.match(await p.locator('#searchcount').innerText(),/沒有/);
assert.deepEqual(errors,[]);assert.deepEqual(remote,[]);
await fs.writeFile(dir+'/archive-verification.json',JSON.stringify({status:'PASS',legacy_source_sha256:crypto.createHash('sha256').update(original).digest('hex'),checks:['full original source preserved','old card and checklist keys unchanged','old card content readable','old content excluded from main search','375px no overflow','no legacy script execution or external requests'],scope:'Seeded local browser, not user saved data inspection'},null,2));
console.log('PASS archive preservation and legacy storage');await browser.close();
