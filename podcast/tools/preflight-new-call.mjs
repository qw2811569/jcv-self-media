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

// 門檻：用戶已裁定「防禦股不拿來賭發動」。Beta 與波動度是股性的結構性證據。
const BETA_LOW = 0.3
const VOL_LOW = 20
console.log('\n=== 新標的 pre-flight 體檢（進卡前必跑）===\n')
let flagged = 0
for (const r of rows) {
  if (r.error) { console.log(`${r.code}  ⚠ ${r.error}\n`); continue }
  const flags = []
  if (r.beta < BETA_LOW) flags.push(`Beta ${r.beta} < ${BETA_LOW}（股性不跟大盤動）`)
  if (r.vol < VOL_LOW) flags.push(`年化波動 ${r.vol}% < ${VOL_LOW}%（本來就不太動）`)
  if (r.yield >= 4) flags.push(`殖利率 ${r.yield}%（買盤可能是賺息不是等發動）`)
  if (r.yr < -10) flags.push(`一年 ${r.yr}%（長期趨勢向下）`)
  console.log(`${r.name} ${r.code}`)
  console.log(`   Beta ${r.beta}｜年化波動 ${r.vol}%｜一年報酬 ${r.yr}%｜殖利率 ${r.yield}%｜股本 ${r.lots ? r.lots.toLocaleString() + ' 張' : '—'}`)
  if (flags.length) {
    flagged += 1
    console.log(`   🚩 FLAGGED：${flags.join('；')}`)
    console.log('      → 放進①格前要有書面理由，否則比照中華電／遠東新處理（籌碼留卡③、不入計分）')
  } else {
    console.log('   ✅ 無防禦股特徵')
  }
  console.log('')
}
console.log(flagged ? `${flagged}/${rows.length} 檔被標記，動卡前先決定怎麼處理` : '全部通過')
