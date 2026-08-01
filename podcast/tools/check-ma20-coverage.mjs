#!/usr/bin/env node
// check-ma20-coverage.mjs — MA20 除權息還原的 runtime 對帳（negative fixture #3）
//
// 為什麼要這支：`audit-price-indicators.mjs` 是用 regex 在 scan_biaotai.py 的**原始碼**裡
// grep `ma20_dividends|ma20_basis` 有沒有出現。原始碼裡當然有（2026-07-25 修的時候加的），
// 所以它對任何輸入都回 PASS。Qwen R26 D-3 的判定：「Gate 的定義是給錯輸入會 FAIL。
// 這支對任何含 ma20_dividends 字串的原始碼都回 PASS，不管邏輯對不對。它是 advisory 不是 gate。」
//
// 這支驗的是**輸出**不是原始碼：拿 scan 產出的 ma20_dates 窗，對照官方除權息日曆，
// 逐檔比「窗內該有的事件」vs「實際還原的事件」。
//
// 兩種 FAIL：
//   (A) 漏還原：窗內有除權息事件，但 ma20_dividends_in_window 沒收，且 verified 還宣稱 true
//   (B) 覆蓋不足卻宣稱已驗：公司行動來源的日期範圍沒蓋滿整個回看窗，verified 仍是 true
//       — `all([])` 是 vacuous truth，空陣列不等於「查過了沒有事件」
//
// 用法：
//   node tools/check-ma20-coverage.mjs ep40
//   node tools/check-ma20-coverage.mjs ep40 --calendar <path>   # 用既有日曆檔，不打 API
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

const podcastDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const epArg = process.argv[2]
const calIdx = process.argv.indexOf('--calendar')
if (!epArg) {
  console.error('用法：node tools/check-ma20-coverage.mjs ep40 [--calendar <path>]')
  process.exit(2)
}
// --scan 指向別的掃描輸出（驗修復用：對照修前／修後同一週的產出）
const scanIdx = process.argv.indexOf('--scan')
// 歷史集數若有更正產出就驗更正版，原始產出保留不動當歷史紀錄（見 <ep>/biaotai-scan.correction-note.md）
const corrected = path.join(podcastDir, epArg, 'biaotai-scan.corrected.json')
const scanPath = scanIdx !== -1
  ? process.argv[scanIdx + 1]
  : (fs.existsSync(corrected) ? corrected : path.join(podcastDir, epArg, 'biaotai-scan.json'))
if (scanIdx === -1 && fs.existsSync(corrected)) {
  console.log(`ℹ 使用更正產出 ${path.basename(corrected)}（原始產出保留為歷史紀錄）`)
}
if (!fs.existsSync(scanPath)) { console.error(`找不到 ${epArg}/biaotai-scan.json`); process.exit(2) }

const scan = JSON.parse(fs.readFileSync(scanPath, 'utf8'))
const nodes = new Map()
;(function walk(o) {
  if (Array.isArray(o)) return o.forEach(walk)
  if (o && typeof o === 'object') {
    if (o.price && typeof o.price === 'object' && 'ma20_adjust_verified' in o.price) {
      const sid = o.stock_id ?? o.code
      if (sid && !nodes.has(sid)) nodes.set(sid, o)
    }
    Object.values(o).forEach(walk)
  }
})(scan)
if (!nodes.size) { console.error('掃描結果裡找不到任何帶 ma20_adjust_verified 的節點'); process.exit(2) }

const allDates = [...new Set([...nodes.values()].flatMap((o) => (o.price.ma20_dates ?? []).map((d) => d.slice(0, 10))))].sort()
const winStart = allDates[0]
const winEnd = allDates[allDates.length - 1]

// 官方除權息日曆：逐日查（FinMind 的 bulk 查詢不帶 end_date 會靜默截斷，2026-07-26 實測
// 全市場只回 38 筆，逐日查是 695 筆——差 18 倍，用 bulk 會漏掉絕大多數事件）
// 逐日查要打 20 次 API，串進主 gate 後每次出卡都跑會很慢也吃額度。
// 除權息日曆是歷史事實不會變，按窗做內容定址快取。
// FinMind token。舊版把 `/Users/chenkuichen/app/test/.env.local` 硬編進 Python 字串裡，
// 換一台機器、放上 CI 或 VM 都讀不到——而且讀不到會被 `except Exception` 吞成
// 「那天沒有除權息」，靜默放行。改成優先吃環境變數，其次找 repo 相對位置的 .env.local，
// 都沒有就明確報錯，不猜。
function finmindToken() {
  if (process.env.FINMIND_TOKEN) return process.env.FINMIND_TOKEN
  const candidates = [
    path.resolve(podcastDir, '..', '.env.local'),        // CONTENT repo 根
    path.resolve(podcastDir, '..', '..', '..', '.env.local'), // 巢狀在外層 repo 時的外層根
  ]
  for (const p of candidates) {
    if (!fs.existsSync(p)) continue
    const token = fs.readFileSync(p, 'utf8')
      .match(/^\s*FINMIND_TOKEN\s*=\s*['"]?([^'"\r\n]+)['"]?\s*$/m)?.[1]
    if (token) return token
  }
  console.error(
    '找不到 FINMIND_TOKEN。設環境變數，或在下列任一處放 .env.local：\n  ' +
      candidates.join('\n  ') +
      '\n（沒有 token 就查不到除權息日曆，不能當作「那幾天沒有除權息」繼續。）',
  )
  process.exit(1)
}

const cacheDir = path.join(podcastDir, '.cache')
const cachePath = path.join(cacheDir, `exdiv-${winStart}-${winEnd}.json`)
let calendar
if (calIdx !== -1) {
  calendar = JSON.parse(fs.readFileSync(process.argv[calIdx + 1], 'utf8'))
} else if (fs.existsSync(cachePath) && !process.argv.includes('--refresh')) {
  calendar = JSON.parse(fs.readFileSync(cachePath, 'utf8'))
} else {
  // 取數失敗一律 fail-closed。舊版是 `except Exception: rows=[]`——任何一天的網路、
  // HTTP、認證、JSON 失敗都被吞成「那天沒有除權息」，然後那份殘缺日曆還會被寫進
  // 快取當成事實。實測拿 1,932 個 scan node 配一份空日曆跑，這關照樣印 PASS、exit 0。
  // 「查得到但那幾天真的零事件」是合法的 PASS；「查不到」不是。兩者必須分開。
  const py = `
import json,os,sys,urllib.request,urllib.parse
tok=os.environ['FINMIND_TOKEN']
out={}; failed=[]
for dt in ${JSON.stringify(allDates)}:
    u='https://api.finmindtrade.com/api/v4/data?'+urllib.parse.urlencode(
        {'dataset':'TaiwanStockDividendResult','start_date':dt,'end_date':dt,'token':tok})
    try:
        body=json.load(urllib.request.urlopen(u,timeout=90))
    except Exception as e:
        failed.append([dt,type(e).__name__+': '+str(e)[:80]]); continue
    # FinMind 用 body.status 表示應用層錯誤（額度、token 失效），HTTP 仍是 200
    if body.get('status') not in (None,200):
        failed.append([dt,'FinMind status='+str(body.get('status'))+' '+str(body.get('msg'))[:60]]); continue
    rows=body.get('data')
    if rows is None:
        failed.append([dt,'回應沒有 data 欄位']); continue
    for x in rows:
        c=float(x.get('stock_and_cache_dividend') or 0)
        b=float(x.get('before_price') or 0); a=float(x.get('after_price') or 0)
        # 還原倍率用官方 before/after 價比，才涵蓋除權（配股）與減資；
        # 只看現金股利會漏掉除權（信驊 5274 現金 0、配股率 0.1，只看現金等於沒還原）
        if c>0 or (b>0 and a>0 and abs(b-a)>1e-9): out.setdefault(x['stock_id'],[]).append([x['date'],c,(a/b) if b>0 else 1.0])
if failed:
    sys.stderr.write(json.dumps({'failed_dates':failed},ensure_ascii=False))
    sys.exit(1)
print(json.dumps(out))
`
  let raw
  try {
    raw = execFileSync('python3', ['-c', py], {
      encoding: 'utf8',
      timeout: 600000,
      maxBuffer: 64 * 1024 * 1024,
      env: { ...process.env, FINMIND_TOKEN: finmindToken() },
    })
  } catch (e) {
    const detail = `${e.stderr ?? ''}`.trim().slice(0, 300) || String(e.message).slice(0, 200)
    console.error(
      `除權息日曆取數失敗，不得當作「那幾天沒有除權息」繼續：\n  ${detail}\n` +
        '  修好取數再跑，或用 --calendar <檔> 指定一份已驗證的日曆。',
    )
    process.exit(1)
  }
  calendar = JSON.parse(raw)
  // 只有全部日期都查成功才寫快取——殘缺的日曆進了快取，之後每次都用它，
  // 而且不會再重查（快取命中就不打 API）。
  fs.mkdirSync(cacheDir, { recursive: true })
  fs.writeFileSync(cachePath, JSON.stringify(calendar))
}

// 掃描端自己回報的公司行動覆蓋起點。用這個而不是日曆的最早日——
// 日曆最早日只代表「剛好有股票那天除息」，不代表來源覆蓋到那天。
const srcFrom =
  scan.metadata?.corporate_action_coverage?.effective_from ??
  [...new Set(Object.values(calendar).flat().map(([d]) => d))].sort()[0]

// 舊格式日曆（只有 [date, cash]）沒有價比，會讓還原量估成 0、翻轉數假性歸零。
const calHasRatio = Object.values(calendar).flat().some((e) => e.length >= 3)
if (!calHasRatio) {
  console.error('⚠ 日曆檔是舊格式（無 before/after 價比），還原量估計會失真——請重建日曆')
}

let missCount = 0
let flipCount = 0
let unreachableCount = 0
let noMa20Count = 0
const misses = []
for (const [sid, o] of nodes) {
  const p = o.price
  const dts = (p.ma20_dates ?? []).map((d) => d.slice(0, 10))
  if (!dts.length) continue
  const lo = dts[0], hi = dts[dts.length - 1]
  const due = (calendar[sid] ?? []).filter(([d]) => d >= lo && d <= hi)
  const got = new Set((p.ma20_dividends_in_window ?? []).map((x) => String(x.date).slice(0, 10)))
  const lost = due.filter(([d]) => !got.has(d))
  if (!lost.length) continue
  // 來源蓋不到的日期，掃描端已誠實標 unknown，不算「說謊」——只算未覆蓋
  const unreachable = p.ma20_adjust_verified === null && lost.every(([d]) => d < (srcFrom ?? '9999'))
  if (unreachable) { unreachableCount += 1; continue }
  // 連 MA20 都算不出來（收盤不足 20 日，例如新上櫃）就沒有「月線被高估」可言，
  // 這種檔本來就不進破月線判定。2026-07-31：欣新網 2949 卡在這裡，
  // gate 自己算出「月線高估 0.00 元」卻仍計為漏還原，那是把不存在的指標當成有偏誤。
  if (p.ma20 == null) { noMa20Count += 1; continue }
  // 用官方 before/after 價比估還原後月線：對每個窗內交易日，套用該日之後所有事件的倍率
  const factorAfter = (day) => due.reduce((f, [d, , r]) => (d > day ? f * (r ?? 1) : f), 1)
  const estMa20 = p.ma20 == null ? null : dts.reduce((s, d) => s + p.ma20 * factorAfter(d), 0) / dts.length
  const shift = p.ma20 == null || estMa20 == null ? 0 : p.ma20 - estMa20
  const flips = p.end_close != null && p.ma20 != null && (p.end_close < p.ma20) !== (p.end_close < p.ma20 - shift)
  missCount += 1
  if (flips) flipCount += 1
  misses.push({ sid, name: o.name ?? '', market: o.market ?? '', lost, shift, flips, verified: p.ma20_adjust_verified })
}

console.log(`=== MA20 除權息還原 runtime 對帳（${epArg.toUpperCase()}）===\n`)
console.log(`回看窗：${winStart} ~ ${winEnd}（${allDates.length} 交易日）`)
console.log(`掃描節點：${nodes.size} 檔｜日曆事件：${Object.keys(calendar).length} 檔`)
if (noMa20Count) console.log(`跳過 ${noMa20Count} 檔：有除息事件但算不出 MA20（收盤不足 20 日），無月線可偏誤`)
console.log('')

let fail = 0

// FAIL (B)：來源覆蓋不足卻宣稱已驗。
// 覆蓋不足本身不是 FAIL——來源就是回溯有限；FAIL 的是「蓋不到卻還宣稱 verified=true」。
if (srcFrom && srcFrom > winStart) {
  const uncovered = allDates.filter((d) => d < srcFrom)
  // 只有上櫃受 TPEx 滾動視窗限制。上市走 MI_INDEX 的逐日 X 旗標，
  // 覆蓋範圍跟 price_history 一樣長，本來就蓋滿回看窗——把上市算進來是誤報。
  const otc = [...nodes.values()].filter((o) => o.market !== '上市')
  const claiming = otc.filter((o) => o.price.ma20_adjust_verified === true).length
  console.error(`❌ 覆蓋不足：公司行動來源最早只到 ${srcFrom}，回看窗從 ${winStart} 起`)
  console.error(`   未被任何來源覆蓋的交易日 ${uncovered.length} 天：${uncovered.join('、')}`)
  const honest = otc.filter((o) => o.price.ma20_adjust_verified === null).length
  console.log(`   受影響的上櫃 ${otc.length} 檔｜誠實標為 unknown ${honest} 檔`)
  console.log(`   （上市 ${nodes.size - otc.length} 檔走 MI_INDEX 逐日 X 旗標，不受此來源限制）`)
  if (claiming) {
    console.error(`   ❌ 但仍有 ${claiming} 檔宣稱 ma20_adjust_verified=true`)
    console.error('   → all([]) 是 vacuous truth：空陣列不等於「查過了沒有事件」，應輸出 unknown')
    fail += 1
  } else {
    console.log('   ✅ 沒有任何一檔在覆蓋不足時宣稱 verified=true')
  }
  console.log('')
}

// FAIL (A)：窗內有事件卻沒還原
if (missCount) {
  console.error(`❌ 漏還原 ${missCount} 檔（其中 ${flipCount} 檔會讓「破月線 ↔ 站上月線」判定翻轉）`)
  const liars = misses.filter((m) => m.verified === true).length
  console.error(`   其中 ${liars} 檔的 ma20_adjust_verified 仍宣稱 true — 假的誠實訊號比沒有訊號更危險`)
  for (const m of misses.sort((a, b) => b.shift - a.shift).slice(0, 10)) {
    const ev = m.lost.map(([d, c]) => `${d} 息${c}`).join('、')
    console.error(`   ${m.sid} ${m.name}（${m.market}）漏 ${ev}｜月線高估 ${m.shift.toFixed(2)} 元${m.flips ? '  ⚠判定翻轉' : ''}`)
  }
  if (misses.length > 10) console.error(`   …另 ${misses.length - 10} 檔`)
  fail += 1
  console.log('')
}
if (unreachableCount) {
  console.log(`ℹ ${unreachableCount} 檔的事件早於來源覆蓋起點，掃描端已誠實標 unknown（不計為漏還原）\n`)
}

if (fail) {
  console.error('FAIL: MA20 除權息還原未覆蓋整個回看窗')
  console.error('通則：任何回看窗 > 觀察窗的價格衍生指標，公司行動的取數範圍必須覆蓋整個回看窗，')
  console.error('      且來源覆蓋不足時必須輸出 unknown 而不是 verified=true。')
  process.exit(1)
}
console.log('PASS: 回看窗內所有除權息事件皆已還原，且來源覆蓋完整')
