#!/usr/bin/env node
// preflight-new-call.mjs — 新標的進卡前的體檢（R22 §E：防「一晚進出兩次」）
//
// EP40 教訓：遠東新因 MA20 bug 修正被放進①格，改了卡、補了契約、封面數字從七改八，
// 用戶指出 Beta 0.09 是防禦股後又全部改回來。**該在動卡前查的東西拖到動完卡才查。**
//
// 用法：node tools/preflight-new-call.mjs 1402 [2412 ...]
// 對每檔輸出 Beta／波動度／股本吸收率／殖利率／一年報酬，並標示是否 flagged。
import { execFileSync } from 'node:child_process'

const codes = process.argv.slice(2)
if (!codes.length) {
  console.error('用法：node tools/preflight-new-call.mjs <代號> [代號...]')
  process.exit(2)
}

const py = `
import json,urllib.request,urllib.parse,statistics as st,sys
tok=[l.split('=',1)[1].strip().strip('"').strip("'") for l in open('/Users/chenkuichen/app/test/.env.local') if 'FINMIND' in l.upper() and '=' in l][0]
def q(ds,sid,**kw):
    p={'dataset':ds,'data_id':sid,'token':tok}; p.update(kw)
    try:
        return json.load(urllib.request.urlopen('https://api.finmindtrade.com/api/v4/data?'+urllib.parse.urlencode(p),timeout=60)).get('data') or []
    except Exception: return []
def rets(d):
    c=[r['close'] for r in d]
    return [(c[i]/c[i-1]-1) for i in range(1,len(c))] if len(c)>1 else []
bench=q('TaiwanStockPrice','0050',start_date='2025-07-01')
m=rets(bench)
out=[]
for sid in ${JSON.stringify(codes)}:
    d=q('TaiwanStockPrice',sid,start_date='2025-07-01')
    if not d: out.append({'code':sid,'error':'no price'}); continue
    r=rets(d); n=min(len(r),len(m))
    if n<30: out.append({'code':sid,'error':'sample<30'}); continue
    r2,m2=r[-n:],m[-n:]
    vol=st.pstdev(r2)*(252**0.5)*100
    mr,mm=sum(r2)/n,sum(m2)/n
    cov=sum((a-mr)*(b-mm) for a,b in zip(r2,m2))/n
    var=st.pvariance(m2)
    beta=cov/var if var else 0
    yr=(d[-1]['close']/d[0]['close']-1)*100
    sh=q('TaiwanStockShareholding',sid,start_date='2026-07-01')
    lots=(sh[-1]['NumberOfSharesIssued']/1000) if sh else None
    dv=q('TaiwanStockDividend',sid,start_date='2025-01-01')
    cash=sum(float(x.get('CashEarningsDistribution') or 0) for x in dv[-1:]) if dv else 0
    yld=(cash/d[-1]['close']*100) if cash else 0
    out.append({'code':sid,'name':d[-1].get('stock_name',''),'beta':round(beta,3),'vol':round(vol,1),
                'yr':round(yr,1),'lots':lots,'close':d[-1]['close'],'yield':round(yld,2)})
print(json.dumps(out,ensure_ascii=False))
`
let rows
try {
  rows = JSON.parse(execFileSync('python3', ['-c', py], { encoding: 'utf8', timeout: 300000 }))
} catch (e) {
  console.error('資料抓取失敗：', String(e.message).slice(0, 200))
  process.exit(1)
}

// 門檻：用戶已裁定「防禦股不拿來賭發動」。但 2026-07-31 三方複核（Codex R1 §8／Qwen R1 §8）
// 一致認定舊的 OR 邏輯是壞 gate：華碩只因殖利率 5.19% 被 flag（Beta .647／波動 38.4%，明明會動），
// 東和鋼鐵只因 Beta .179 被 flag（波動 23.4% 過門檻）。每集都要人工豁免的門檻＝沒有門檻。
//
// 分軸：
//   振幅（年化波動）才是「會不會動」的否決軸 → hard block
//   Beta 量的是「跟大盤一起動多少」，不是「會不會動」 → 低 Beta 高波動只標註，不擋
//   殖利率／長期趨勢是不同風險軸 → 背景資訊或複查，不冒充防禦股 veto
const VOL_HARD = 20
const BETA_LOW = 0.3
console.log('\n=== 新標的 pre-flight 體檢（進卡前必跑）===\n')
let hardBlocked = 0
for (const r of rows) {
  if (r.error) { console.log(`${r.code}  ⚠ ${r.error}\n`); continue }
  const hard = []
  const review = []
  const info = []
  if (r.vol < VOL_HARD) hard.push(`年化波動 ${r.vol}% < ${VOL_HARD}%（振幅不足，拿它賭發動先天不合）`)
  if (r.beta < BETA_LOW && r.vol >= VOL_HARD) {
    review.push(`低市場共振：Beta ${r.beta} < ${BETA_LOW}，但波動 ${r.vol}% 已過門檻（會動，只是不跟大盤動）`)
  }
  if (r.yr < -10) review.push(`一年 ${r.yr}%（長期趨勢向下）`)
  if (r.yield >= 4) info.push(`殖利率 ${r.yield}%（買盤可能含賺息成分）`)

  console.log(`${r.name} ${r.code}`)
  console.log(`   Beta ${r.beta}｜年化波動 ${r.vol}%｜一年報酬 ${r.yr}%｜殖利率 ${r.yield}%｜股本 ${r.lots ? r.lots.toLocaleString() + ' 張' : '—'}`)
  if (hard.length) {
    hardBlocked += 1
    console.log(`   ⛔ HARD_BLOCK：${hard.join('；')}`)
    console.log('      → 不得進卡④計分格。籌碼事實可留卡③具名（EP40 遠東新／EP42 遠東銀前例）。')
    console.log('      → 真要 override：在 issuance snapshot 寫 override_reason ＋ owner，不接受口頭「這次例外」。')
  } else if (review.length) {
    console.log(`   🔎 REVIEW：${review.join('；')}`)
    console.log('      → 可進卡，但把這行寫進 call 的 signals 當背景，不要當成不會動。')
  } else {
    console.log('   ✅ 無防禦股特徵')
  }
  if (info.length) console.log(`   ℹ️  ${info.join('；')}`)
  console.log('')
}
if (hardBlocked) {
  console.error(`${hardBlocked}/${rows.length} 檔 HARD_BLOCK — 不得進計分格`)
  process.exitCode = 1
} else {
  console.log(`全部 ${rows.length} 檔通過 hard gate`)
}
