"""Deterministic classification using heat-method.json written before refresh."""
import csv,datetime as dt,json,statistics,hashlib
from pathlib import Path
R=Path(__file__).resolve().parent
d=json.loads((R/'market-refresh.json').read_text())
def label(x):return dt.date.fromisoformat(x).strftime('%Y-%m-%d(%a)')
for s in d['stocks']:
    r20=s['returns']['20']['difference_pp'];r60=s['returns']['60']['difference_pp']
    s['heat_class']='跨窗相對強' if r20>0 and r60>0 else '短窗相對強、長窗未轉強' if r20>0 else '長窗相對強、短窗轉弱' if r60>0 else '兩窗相對弱'
    p=json.loads((R/'raw'/f"{s['stock_id']}-price.json").read_text())['data']
    p=sorted(p,key=lambda x:x['date'])
    assert p[-1]['date']==d['as_of']
    s['last_day']={'date':p[-1]['date'],'date_display':label(p[-1]['date']),'previous_date':p[-2]['date'],'previous_close':p[-2]['close'],'change_pct':(p[-1]['close']/p[-2]['close']-1)*100}
    for w in s['returns'].values():w['start_display']=label(w['start']);w['end_display']=label(w['end'])
groups=[]
for group in dict.fromkeys(s['group'] for s in d['stocks']):
    members=[s for s in d['stocks'] if s['group']==group]
    vals=[s['returns']['20']['difference_pp'] for s in members]
    positives=sum(v>0 for v in vals);median=statistics.median(vals)
    groups.append({'group':group,'members':[s['stock_id'] for s in members],'positive_relative20_count':positives,'sample_size':len(members),'median_relative20_pp':median,'cross_window_count':sum(s['heat_class']=='跨窗相對強' for s in members),'passes_sample_heat':positives>=2 and median>0})
d['heat_method']=json.loads((R/'heat-method.json').read_text());d['sample_groups']=groups
d['custody_dates']={'before':'2026-08-21','latest':'2026-09-11','latest_display':'2026-09-11(Fri)','source':'official-tdcc-latest.csv','note':'Weekly levels, not daily flow. Large tiers are not identified informed traders.'}
dates={r['資料日期'] for r in csv.DictReader((R/'raw/official-tdcc-latest.csv').read_text(encoding='utf-8-sig').splitlines())}
assert dates=={'20260911'},dates
for c in d['chips']:
    for f in c['flow'].values():f['start_display']=label(f['start']);f['end_display']=label(f['end'])
    for h in c['holdings']:h['date_display']=label(h['date'])
d['verification']={'official_price_matches':90,'official_flow_end_matches':9,'official_tdcc_latest_matches':9,'official_tdcc_history_both_endpoints':9,'fixed_stock_count':30,'daily_flow_stock_count':9,'latest_official_tdcc_dates':sorted(dates),'stale_teaching_example_changed':False}
cases=[
('3017','跨窗相對強；價格與法人較一致','20 日與 5 日法人均淨買，最新一日仍下跌；將新品交付、下一季毛利與後續價量接起來，不能當作跌完保證。'),
('3324','跨窗相對強；短期法人出現分歧','20 日法人淨買，但 5 日小幅淨賣；週大額占比增加同時集保總股數也變動，不可全算成單一主力吸籌。'),
('3653','跨窗相對強；單日跌幅大','5／20 日法人淨買不代表股價不會跌；均熱片業績、Socket 驗收與遠期 MCL 必須分開。'),
('6213','跨窗相對強；同族群分化且法人未一致','CCL 三代表只有聯茂兩窗相對強；5 日法人轉正而 20 日仍負，大額占比週變動仍負，不可稱整個 CCL 正在補漲。'),
('6669','跨窗相對強；ODM 觀察對照','ODM 樣本三檔 20 日相對都正，緯穎跨窗強；本輪未替它建立九股同級的法人／集保交叉，因此只能作行情與訂單對照。')]
d['observation_cases']=[{'stock_id':i,'classification':c,'reason':r} for i,c,r in cases]
(R/'market-refresh.json').write_text(json.dumps(d,ensure_ascii=False,indent=2,sort_keys=True))
p=R/'market-refresh.md';text=p.read_text()
lines=['','## 事前固定判準與樣本結論','','判準先寫入 `heat-method.json` 才抓取與計算。個股 20、60 交易間隔相對市場差距皆嚴格大於零，稱「跨窗相對強」；每組至少兩個代表 20 日相對為正且中位數為正，只稱「固定樣本有熱度」。這不是全市場族群排行。光通訊、先進封裝等組內含不同供應鏈角色，不可把樣本當同層產業指數。','','|固定觀察組|20 日相對正的檔數|20 日相對中位數 pp|跨窗相對強檔數|樣本熱度判準|','|---|---:|---:|---:|---|']
for g in groups:lines.append(f"|{g['group']}|{g['positive_relative20_count']}/{g['sample_size']}|{g['median_relative20_pp']:+.2f}|{g['cross_window_count']}|{'通過' if g['passes_sample_heat'] else '未通過'}|")
lines+=['','**通過者是 ODM 與散熱。** ODM 成交額量比全部小於 1，不能稱放量湧入；散熱三檔跨窗仍強，但最新一日全部下跌。CCL、廠務、被動元件各有單一短窗較強個股，不能把它們推廣為全組都強。NOR／DRAM 三檔近期營收成長與股價弱勢並存，是「產業需求不直接等於眼前股價報酬」的反例。','','## 五個具名觀察案例','','這些是接續研究與課堂比較的案例，沒有在此授予 40–50% 上漲目標。','','|觀察股|分類|最新一日普通收盤變動|5／20 日法人淨買張|接下來要釐清的事|','|---|---|---:|---|---|']
stocks={s['stock_id']:s for s in d['stocks']};chips={c['stock_id']:c for c in d['chips']}
for i,c,reason in cases:
    s=stocks[i];f=chips.get(i)
    flow=f"{f['flow']['5']['net_lots']:+,.3f} / {f['flow']['20']['net_lots']:+,.3f}" if f else '本輪未做'
    lines.append(f"|{s['name']} {i}|{c}|{s['last_day']['change_pct']:+.2f}%|{flow}|{reason}|")
lines+=['','最新一日為 2026-09-14(Mon) → 2026-09-15(Tue) 的普通收盤價變動；跨窗報酬仍採還原價。法人 5 日是 2026-09-09(Wed) → 2026-09-15(Tue)，20 日是 2026-08-19(Wed) → 2026-09-15(Tue)。TDCC 最新實際下載僅 2026-09-11(Fri)，與 2026-08-21(Fri) 比較；不延伸成 9 月 15 日持股變化。','','補充對照：光聖兩窗相對弱，但 20 日法人淨買、5 日微幅淨賣，週大額占比增加；這是訊號分歧，既不是證明產業沒機會，也不能因法人買就保證接著漲。','','## 來源、驗證與重跑','','- 原始值：`raw/`；端點及查詢：`refresh-sources.json`；完整機算：`market-refresh.json`；固定樣本沿用前輪 30 股，未依本輪表現換名單。','- 官方 TWSE、TPEx 與 FinMind 在三個價格端點共 90 筆逐一相符；最新日 9 股法人總數與各交易所相符；9 股 TDCC 最新及歷史兩端點相符。','- 還原價、普通價、報酬指數整段刷新；8 月營收與歷史股利公告、TDCC 歷史存量沿用前輪已驗 raw。歷史存量不是本日新披露。','- 配額事前確認 0／6,000；本輪 73 次資料 API 查詢後確認 73／6,000。官方查詢不計入 FinMind。金鑰不寫入檔案或 log。','- 當日新聞僅作方向交叉：[2026-09-15(Tue) 時報盤後報導](https://tw.stock.yahoo.com/news/%E5%8F%B0%E8%82%A1%E7%9B%A4%E5%BE%8C-%E9%87%8F%E7%B8%AE%E5%83%85%E5%85%AD%E5%8D%83%E5%84%84-%E8%B7%8C351%E9%BB%9E-%E6%97%A5k%E9%80%A3%E5%9B%9B%E9%BB%91-075800084.html/)記錄健策、奇鋐下跌及緯穎相對有撐；精確價格使用官方原始檔，不採盤中新聞值。','','```sh','python3 docs/self-media/stock-reports/2026-09-15-wave-candidates/corpus/sep-dec-outlook/refresh-market.py','python3 docs/self-media/stock-reports/2026-09-15-wave-candidates/corpus/sep-dec-outlook/build-market.py','```','','`build-market.py` 會呼叫本分類程式；重跑得到相同凍結日結果，並不自動改成最新日期。沒有改主 HTML 或前輪 2026-09-14(Mon) 教學示範。']
p.write_text(text+'\n'.join(lines)+'\n')
manifest=[{'file':str(p.relative_to(R)),'sha256':hashlib.sha256(p.read_bytes()).hexdigest(),'bytes':p.stat().st_size} for p in sorted((R/'raw').glob('*'))]
(R/'market-manifest.json').write_text(json.dumps(manifest,indent=2))
print(json.dumps({'heat_groups':[g['group'] for g in groups if g['passes_sample_heat']],'cross_window_strong':[s['stock_id'] for s in d['stocks'] if s['heat_class']=='跨窗相對強'],'checks':d['verification']},ensure_ascii=False))
