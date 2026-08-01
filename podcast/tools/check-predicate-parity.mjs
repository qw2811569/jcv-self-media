#!/usr/bin/env node
// check-predicate-parity.mjs — 證明 Python 與 JS 的普通股判定等價（R32 三方定案）
//
// 為什麼不是 subprocess：跨語言 runtime 依賴（Python 要在、版本要對、錯誤要跨邊界傳）。
// 為什麼不是各自手刻：會漂。
// 所以：**同讀一份規則宣告，各自實作，機械證明等價。**
//
// 三層的失效模式不重疊，缺一層就有一類 drift 沒人擋：
//   規則檔    抓不到「兩邊各自實作漂了」          ← parity 擋
//   parity   抓不到「兩邊同等地錯」              ← canary 擋
//   canary   抓不到「canary 沒涵蓋的新型證券」    ← 這是已知邊界，靠擴充 canary
//
// canary 為什麼有效：它錨在「9103 是不是 DR」這個不會變的事實，
// 不錨在「代碼是不是 91」這個會變的實作細節。官方若把 91 改成別的，
// parity 會全綠（兩邊一致地錯），canary 會 FAIL。
//
// 用法：node tools/check-predicate-parity.mjs
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { isOrdinaryShare, runCanary, rule } from './lib/ordinary-share.mjs'
import { colIndex, loadOfficialCompanyMaster } from './lib/market-fetch.mjs'

const skippedDirs = []

const podcastDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')

// 找最新的當日行情 cache。舊版寫死 2026-07-24，剛好永遠看不到
// 2026-07-28 首日上市的 7689，parity 因此「全綠但沒測到事故日」。
const findCaches = (pattern) => {
  const roots = [path.join(podcastDir, '.cache'), path.resolve(podcastDir, '../../../.tmp')]
  const out = []
  const walk = (d, depth = 0) => {
    if (depth > 3 || !fs.existsSync(d)) return
    // 掃描樹裡出現一個讀不到的目錄，不該讓整支 gate 掛掉。
    // 2026-07-31 實證：.tmp/pr936-review/perm-probe.* 是別的 session 留下的權限測試目錄，
    // 故意設成不可讀，scandir EACCES 直接讓這支 checker crash、總 gate 報 1/18 未過。
    // 一支驗「普通股判定」的 gate 被一個陌生資料夾弄死，那是可用性 bug 不是判定錯誤。
    let entries
    try {
      entries = fs.readdirSync(d, { withFileTypes: true })
    } catch (e) {
      if (e.code === 'EACCES' || e.code === 'EPERM') {
        skippedDirs.push(`${d}（${e.code}）`)
        return
      }
      throw e
    }
    for (const e of entries) {
      const p = path.join(d, e.name)
      if (e.isDirectory()) walk(p, depth + 1)
      else if (pattern.test(e.name)) out.push(p)
    }
  }
  for (const r of roots) walk(r)
  return out
}

const todayTaipei = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Taipei',
  dateStyle: 'short',
}).format(new Date())
const miCaches = findCaches(/^mi_\d{8}\.json$/)
  .filter((f) => {
    const match = path.basename(f).match(/^mi_(\d{4})(\d{2})(\d{2})\.json$/)
    if (!match || `${match[1]}-${match[2]}-${match[3]}` > todayTaipei) return false
    try {
      const payload = JSON.parse(fs.readFileSync(f, 'utf8'))
      const quoteTable = (payload.tables ?? []).find(
        (table) => Array.isArray(table.fields) && table.fields.includes('證券代號'),
      )
      return payload.stat === 'OK' && (quoteTable?.data?.length ?? 0) > 0
    } catch {
      return false
    }
  })
  .sort((a, b) => path.basename(b).localeCompare(path.basename(a)))
const miCache = miCaches[0]
if (!miCache) {
  console.error('找不到 MI_INDEX cache（mi_YYYYMMDD.json）')
  console.error('  先跑一次 collect-sector-board.mjs 讓當日行情落地')
  process.exit(2)
}

// **測試域必須大於 master**：只迭代 master 的話，每個代號都必然有 company 物件，
// 規則裡「不在 master 就不算普通股」那條分支永遠沒被執行過。
// 實測：把 JS 的 master 檢查整條拿掉，parity 照樣全綠——gate 自己有盲點。
// 所以把當日行情表的代號也納入（那裡有 master 沒有的：ETF、權證、剛下市的等等）。
const quoteCodes = new Set()
const mi = JSON.parse(fs.readFileSync(miCache, 'utf8'))
const q = (mi.tables ?? []).find((t) => Array.isArray(t.fields) && t.fields.includes('證券代號'))
if (q) {
  const codeIdx = colIndex(q.fields, '證券代號')
  for (const row of q.data ?? []) quoteCodes.add(String(row[codeIdx]).trim())
}
const cacheDate = path.basename(miCache).match(/^mi_(\d{4})(\d{2})(\d{2})\.json$/)
const quoteAsOf = cacheDate ? `${cacheDate[1]}-${cacheDate[2]}-${cacheDate[3]}` : null
if (!quoteAsOf) {
  console.error(`MI_INDEX cache 檔名不是可驗日期：${miCache}`)
  process.exit(2)
}
const masterBundle = await loadOfficialCompanyMaster(quoteAsOf, {
  twseCandidateCodes: quoteCodes,
})
const master = masterBundle.master
const testDomain = new Set([...master.keys(), ...quoteCodes])
const notInMaster = [...quoteCodes].filter((c) => !master.has(c))

console.log(`=== 普通股判定 parity（規則 ${rule.rule_id}）===\n`)
console.log(`行情日 ${quoteAsOf}｜master ${master.size} 檔｜當日行情 ${quoteCodes.size} 檔｜**測試域 ${testDomain.size} 檔**`)
console.log(`  最近上市 fallback：${masterBundle.fallback_codes.join('、') || '（無）'}`)
console.log(`  其中 ${notInMaster.length} 檔在行情表但不在 master — 這些才測得到「不在 master」那條規則`)
// 真實資料裡「四碼但不在 master」是 0 檔（實測 2026-07-24：行情四碼 1,084 檔全在 master）。
// 那條規則分支因此沒有自然測試案例——**明說並用合成探針補測，不假裝有覆蓋**。
// 六碼權證雖然不在 master，但它們先被 code_pattern 擋掉，走不到 master 那條分支。
// 探針代號**執行時動態挑**，不寫死——寫死的話哪天那個代號真的上市，
// 探針就從「測不在 master」變成「測某家真公司」而且沒人會發現。
// （實測踩過：原本寫死 4999，它是鑫禾。）
const freeCode = (() => {
  for (let n = 1000; n < 10000; n += 1) {
    const c = String(n)
    if (!master.has(c) && !quoteCodes.has(c)) return c
  }
  return null
})()
const SYNTHETIC_PROBES = [
  ...(freeCode ? [{ code: freeCode, why: `四碼但不在任何官方 master（執行時挑的空號）— 測 must_exist_in_official_master 分支`, expect: false }] : []),
  { code: '00878', why: '六碼 ETF — 測 code_pattern 分支', expect: false },
]
if (!freeCode) console.warn('  ⚠ 找不到空號可當探針，must_exist_in_official_master 分支這次沒被測到')
const natural4DigitGap = [...quoteCodes].filter((c) => /^[1-9]\d{3}$/.test(c) && !master.has(c))
if (natural4DigitGap.length) {
  console.error(`  ❌ 行情中仍有四碼代號不在 primary master 或最近上市 fallback：${natural4DigitGap.join('、')}`)
}
if (!natural4DigitGap.length) {
  console.log(`  真實資料裡「四碼但不在 master」是 0 檔 → 用 ${SYNTHETIC_PROBES.length} 個合成探針補測該分支`)
  for (const p of SYNTHETIC_PROBES) testDomain.add(p.code)
}

let fail = 0
if (natural4DigitGap.length) fail += 1

// ---- 1. canary 先跑（規則本身有沒有過期）----------------------------------
const canaryFails = runCanary(master)
console.log(`\ncanary：必排除 ${rule.canary_set.must_exclude.length} 檔｜必納入 ${rule.canary_set.must_include.length} 檔`)
if (canaryFails.length) {
  console.error('❌ canary 失敗：')
  for (const f of canaryFails) console.error(`   ${f}`)
  console.error('   → 規則檔可能過期（官方改了代碼／證券身分變了）。')
  console.error('     這種 drift parity gate 抓不到，因為兩邊會一致地錯。')
  fail += 1
} else {
  console.log('   ✅ 全數符合')
}

// ---- 2. parity：JS vs Python 對完整母體逐檔比對 ----------------------------
const jsVerdict = new Map()
for (const code of testDomain) jsVerdict.set(code, isOrdinaryShare(code, master.get(code)).ok)

const py = `
import json,re,sys
rule=json.load(open(${JSON.stringify(path.join(podcastDir, 'data/ordinary-share-rule.json'))},encoding='utf-8'))
CODE=re.compile(rule['conditions']['code_pattern'])
EXC=set(rule['conditions']['excluded_industry_codes'])
need_master=rule['conditions'].get('must_exist_in_official_master')
master=json.load(open('/dev/stdin',encoding='utf-8'))
out={}
for code,c in master.items():
    if not CODE.fullmatch(code): out[code]=False; continue
    if need_master and not c: out[code]=False; continue
    out[code]= str(c.get('industry_code','')).strip() not in EXC
print(json.dumps(out))
`
let pyVerdict
try {
  const stdin = JSON.stringify(Object.fromEntries([...testDomain].map((c) => [c, master.get(c) ?? null])))
  pyVerdict = JSON.parse(execFileSync('python3', ['-c', py], { input: stdin, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }))
} catch (e) {
  console.error(`\n❌ Python 端跑不起來：${String(e.message).slice(0, 160)}`)
  console.error('   不得因為驗不了就當等價')
  process.exit(1)
}

const diffs = []
for (const [code, jsOk] of jsVerdict) {
  const pyOk = pyVerdict[code]
  if (jsOk !== pyOk) diffs.push({ code, js: jsOk, py: pyOk, industry: master.get(code)?.industry_code })
}
console.log(`\nparity：JS ${[...jsVerdict.values()].filter(Boolean).length} 檔判為普通股｜Python ${Object.values(pyVerdict).filter(Boolean).length} 檔`)
if (diffs.length) {
  console.error(`❌ 兩邊判定不一致 ${diffs.length} 檔：`)
  for (const d of diffs.slice(0, 15)) {
    console.error(`   ${d.code}（產業別 ${d.industry || '—'}）JS=${d.js ? '普通股' : '排除'}／Python=${d.py ? '普通股' : '排除'}`)
  }
  if (diffs.length > 15) console.error(`   …另 ${diffs.length - 15} 檔`)
  console.error('   → 單邊漂移。改了一邊沒改另一邊，或規則解讀不同。')
  fail += 1
} else {
  console.log('   ✅ 逐檔一致，零差異')
}

// ---- 2b. 合成探針：確認沒有自然案例的規則分支真的被兩邊一致執行 --------------
if (!natural4DigitGap.length) {
  const probeFails = []
  for (const p of SYNTHETIC_PROBES) {
    const js = isOrdinaryShare(p.code, master.get(p.code)).ok
    const pyv = pyVerdict[p.code]
    if (js !== p.expect) probeFails.push(`${p.code} JS 判 ${js ? '普通股' : '排除'}，應為 ${p.expect ? '普通股' : '排除'}（${p.why}）`)
    if (pyv !== p.expect) probeFails.push(`${p.code} Python 判 ${pyv ? '普通股' : '排除'}，應為 ${p.expect ? '普通股' : '排除'}（${p.why}）`)
  }
  console.log(`\n合成探針：${SYNTHETIC_PROBES.length} 個`)
  if (probeFails.length) {
    console.error('❌ 探針失敗：')
    for (const f of probeFails) console.error(`   ${f}`)
    fail += 1
  } else console.log('   ✅ 兩邊一致且符合預期')
}

// ---- 3. 排除紀錄（宣稱全市場就要說清楚排除了什麼）--------------------------
const byReason = {}
for (const c of testDomain) {
  const v = isOrdinaryShare(c, master.get(c))
  if (!v.ok) (byReason[v.reason] ??= []).push(c)
}
console.log('\n排除明細：')
for (const [r, codes] of Object.entries(byReason)) {
  console.log(`   ${r}：${codes.length} 檔${codes.length <= 12 ? `（${codes.join('、')}）` : ''}`)
}

if (fail) { console.error(`\nFAIL: ${fail} 項`); process.exit(1) }
if (skippedDirs.length) {
  console.log(`⚠ 跳過 ${skippedDirs.length} 個讀不到的目錄（不影響判定，但列出來免得靜默漏掃）：`)
  for (const d of skippedDirs) console.log('   ' + d)
}
console.log('\nPASS: canary 符合、兩邊判定逐檔一致')
