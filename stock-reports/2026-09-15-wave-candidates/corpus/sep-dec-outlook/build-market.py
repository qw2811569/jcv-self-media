import csv
import datetime as dt
import hashlib
import json
import statistics
from pathlib import Path

ROOT = Path(__file__).resolve().parent
RAW = ROOT / 'raw'
ASOF = '2026-09-15'

def read(name):
    return json.loads((RAW / name).read_text())

def series(stock, suffix, field='close'):
    payload = read(f'{stock}-{suffix}.json')
    assert payload['status'] == 200
    rows = payload['data']
    assert len({r['date'] for r in rows}) == len(rows)
    assert all(r['stock_id'] == stock for r in rows)
    return {r['date']: r for r in rows if r['date'] <= ASOF}

def date_label(date):
    return dt.date.fromisoformat(date).strftime('%Y-%m-%d(%a)')

# Identity and the two unadjusted price endpoints come from exchange files.
official = {}
for suffix, expected in read('../refresh-sources.json')['window_endpoints'].items():
    for market in ['twse', 'tpex']:
        payload = read(f'official-{market}-{suffix}.json')
        assert str(payload['date']).replace('/', '') in [expected.replace('-', ''), str(int(expected[:4])-1911)+expected[5:7]+expected[8:]]
        for table in payload['tables']:
            fields = table.get('fields', [])
            code = '證券代號' if market == 'twse' else '代號'
            close = '收盤價' if market == 'twse' else '收盤'
            name = '證券名稱' if market == 'twse' else '名稱'
            if code not in fields or close not in fields:
                continue
            for row in table.get('data', []):
                item = dict(zip(fields, row))
                try:
                    price = float(item[close].replace(',', ''))
                except ValueError:
                    continue
                official[(item[code], suffix)] = {'name': item[name], 'market': market, 'close': price}

calendar = sorted(series('TAIEX', 'price'))
assert calendar[-1] == ASOF and len(calendar) >= 61
windows = {n: calendar[-n-1:] for n in [20, 60]}
benchmarks = {}
for market, code in [('twse', 'TAIEX'), ('tpex', 'TPEx')]:
    rows = series(code, 'totalreturn', 'price')
    benchmarks[market] = {str(n): (rows[w[-1]]['price']/rows[w[0]]['price']-1)*100 for n,w in windows.items()}

universe = json.loads((ROOT/'fixed-universe.json').read_text())['universe']
universe_ids = {stock for group in universe.values() for stock in group}
revenue = {}
for market in ['twse', 'tpex']:
    for r in read(f'official-{market}-monthrev.json'):
        if r['資料年月'] != '11508' or r['公司代號'] not in universe_ids:
            continue
        revenue[r['公司代號']] = {
            'month': '2026-08', 'revenue_thousand_ntd': int(r['營業收入-當月營收'].replace(',', '')),
            'yoy_pct': float(r['營業收入-去年同月增減(%)']),
            'mom_pct': float(r['營業收入-上月比較增減(%)']),
            'ytd_yoy_pct': float(r['累計營業收入-前期比較增減(%)']),
            'note': r['備註'], 'filing_table': f'official-{market}-monthrev.json'
        }

stocks = []
for group, ids in universe.items():
    for stock in ids:
        identity = official[(stock, 'end')]
        prices = series(stock, 'price')
        adjusted = series(stock, 'adjusted')
        for suffix, date in [('end', ASOF), ('start20', windows[20][0]), ('start60',windows[60][0])]:
            assert abs(prices[date]['close']-official[(stock,suffix)]['close']) < 0.0001, (stock,date,'official price mismatch')
        item = {'stock_id':stock,'name':identity['name'],'group':group,'market':identity['market'],'close':prices[ASOF]['close'], 'returns':{}}
        for n, days in windows.items():
            assert len(days)==n+1 and all(d in adjusted and adjusted[d]['close']>0 and prices[d]['close']>0 for d in days), (stock,n,'window missing or no-trade')
            change = (adjusted[days[-1]]['close']/adjusted[days[0]]['close']-1)*100
            item['returns'][str(n)] = {'start':days[0], 'end':days[-1], 'observations':len(days),'adjusted_change_pct':change,'benchmark_change_pct':benchmarks[identity['market']][str(n)],'difference_pp':change-benchmarks[identity['market']][str(n)]}
        recent = [prices[d]['Trading_money'] for d in calendar[-20:]]
        prior = [prices[d]['Trading_money'] for d in calendar[-40:-20]]
        item['activity'] = {'recent_average_ntd':statistics.mean(recent),'prior_average_ntd':statistics.mean(prior),'amount_ratio':sum(recent)/sum(prior),'max_day_share_pct':max(recent)/sum(recent)*100,'interpretation':'Trading activity only; not proof of informed accumulation.'}
        item['august_revenue'] = revenue[stock]
        events=[]
        for d in read(f'{stock}-dividend.json')['data']:
            for kind,key in [('cash','CashExDividendTradingDate'),('stock','StockExDividendTradingDate')]:
                if windows[60][0] < d.get(key,'') <= ASOF:
                    events.append({'kind':kind,'date':d[key],'stock_dividend_per_share':d['StockEarningsDistribution']+d['StockStatutorySurplus'],'cash_dividend_per_share':d['CashEarningsDistribution']+d['CashStatutorySurplus']})
        item['corporate_actions_in_window']=events
        stocks.append(item)

# Levels are stock counts, not individual beneficial owners or trading flows.
tiers = ['1-999','1,000-5,000']
official_tdcc = list(csv.DictReader((RAW/'official-tdcc-latest.csv').read_text(encoding='utf-8-sig').splitlines()))
chips=[]
for stock in ['2344','6274','6213','2472','2408','6442','3017','3324','3653']:
    prices=series(stock,'price')
    flow=read(f'{stock}-flow.json')['data']
    categories={'Foreign_Investor','Investment_Trust','Dealer_self','Dealer_Hedging'}
    observed_names={r['name'] for r in flow}
    assert observed_names == categories|{'Foreign_Dealer_Self'}, (stock,'unknown or aggregate duplicate flow category')
    if official[(stock,'end')]['market']=='twse':
        institutional=read('official-twse-institution-end.json')
        official_row=[dict(zip(institutional['fields'],r)) for r in institutional['data'] if r[0].strip()==stock]
        actual=sum(r['buy']-r['sell'] for r in flow if r['date']==ASOF and r['name'] in categories)
        assert len(official_row)==1 and int(official_row[0]['三大法人買賣超股數'].replace(',',''))==actual,(stock,'official institutional mismatch')
    else:
        institutional=read('official-tpex-institution-end.json')
        assert institutional['date']==ASOF.replace('-','')
        table=institutional['tables'][0]
        # TPEx repeats column names for each category; use its unique total field.
        index=table['fields'].index('三大法人買賣超股數合計')
        official_row=[r for r in table['data'] if r[0].strip()==stock]
        actual=sum(r['buy']-r['sell'] for r in flow if r['date']==ASOF and r['name'] in categories)
        assert len(official_row)==1 and int(official_row[0][index].replace(',',''))==actual,(stock,'official TPEx institutional mismatch')
    item={'stock_id':stock,'name':official[(stock,'end')]['name'],'flow':{},'holdings':[]}
    periods={'5':calendar[-5:],'20':calendar[-20:],'matched_holdings':[d for d in calendar if '2026-08-21'<d<='2026-09-11']}
    for label,days in periods.items():
        selected=[r for r in flow if r['date'] in days and r['name'] in categories]
        assert len(selected)==len(days)*4,(stock,label,'flow days missing')
        bycat={c:sum(r['buy']-r['sell'] for r in selected if r['name']==c) for c in sorted(categories)}
        net=sum(bycat.values());volume=sum(prices[d]['Trading_Volume'] for d in days)
        item['flow'][label]={'start':days[0],'end':days[-1],'days':len(days),'net_shares':net,'net_lots':net/1000,'volume_shares':volume,'net_to_volume_pct':net/volume*100,'by_category_shares':bycat,'foreign_dealer_self_separate':sum(r['buy']-r['sell'] for r in flow if r['date'] in days and r['name']=='Foreign_Dealer_Self')}
    holding=read(f'{stock}-holding.json')['data']
    for day in ['2026-08-21','2026-09-11']:
        rows={r['HoldingSharesLevel']:r for r in holding if r['date']==day}
        total=rows['total']['unit']
        big=rows['more than 1,000,001']['unit']
        small=sum(rows[t]['unit'] for t in tiers)
        if day == '2026-09-11':
            o={r['持股分級'].strip():r for r in official_tdcc if r['證券代號'].strip()==stock and r['資料日期']=='20260911'}
            assert int(o['17']['股數'])==total and int(o['15']['股數'])==big and int(o['1']['股數'])+int(o['2']['股數'])==small,(stock,'TDCC latest mismatch')
        history=RAW/f'{stock}-official-tdcc-history.json'
        history_verified=False
        if history.exists():
            o={r['level']:r for r in json.loads(history.read_text())['data'] if r['date']==day.replace('-','')}
            total_rows=[r for r in o.values() if r['label'].replace(' ', '').replace('\u3000','')=='合計']
            assert len(total_rows)==1 and total_rows[0]['shares']==total and o[15]['shares']==big and o[1]['shares']+o[2]['shares']==small,(stock,day,'TDCC history mismatch')
            history_verified=True
        item['holdings'].append({'date':day,'custody_shares':total,'above_1000_lots_shares':big,'above_1000_lots_pct':big/total*100,'up_to_5_lots_shares':small,'up_to_5_lots_pct':small/total*100,'official_history_verified':history_verified})
    before,after=item['holdings']
    item['big_change_pp']=after['above_1000_lots_pct']-before['above_1000_lots_pct']
    item['small_change_pp']=after['up_to_5_lots_pct']-before['up_to_5_lots_pct']
    item['custody_share_change']=after['custody_shares']-before['custody_shares']
    chips.append(item)

result={'as_of':ASOF,'date_display':date_label(ASOF),'windows':{str(n):{'start':w[0],'end':w[-1],'observations':len(w)} for n,w in windows.items()},'benchmark_returns':benchmarks,'stocks':stocks,'chips':chips,'method':'Fixed representative cases, no sector-average ranking. Corporate-action-adjusted price change compared to corresponding exchange total-return index; descriptive differences, not expected returns. Data as-of is frozen.'}
(ROOT/'market-refresh.json').write_text(json.dumps(result,ensure_ascii=False,indent=2))
lines=['# 同期間市場與籌碼核對', '',f'價格統一 {date_label(ASOF)}。20交易間隔：{date_label(windows[20][0])} → {date_label(ASOF)}；60交易間隔：{date_label(windows[60][0])} → {date_label(ASOF)}。', '', '個股使用還原價，對應市場使用報酬指數；「差距」為百分點，非未來報酬或完整產業指數。成交金額量比只說明活躍程度，不能識別主力。', '', '|功能觀察組|代表股|收盤元|20日還原變動%|20日對市場差距pp|60日還原變動%|60日對市場差距pp|20日成交額/前20日|8月營收年增%|','|---|---|---:|---:|---:|---:|---:|---:|---:|']
for s in stocks:
    lines.append(f"|{s['group']}|{s['name']} {s['stock_id']}|{s['close']:,.2f}|{s['returns']['20']['adjusted_change_pct']:+.2f}|{s['returns']['20']['difference_pp']:+.2f}|{s['returns']['60']['adjusted_change_pct']:+.2f}|{s['returns']['60']['difference_pp']:+.2f}|{s['activity']['amount_ratio']:.2f}|{s['august_revenue']['yoy_pct']:+.2f}|")
lines+=['','## 籌碼交叉核對','','法人20日流量為2026-08-19(Wed)至2026-09-15(Tue)。集保端點為2026-08-21(Fri)及2026-09-11(Fri)；同窗法人另計2026-08-24(Mon)至2026-09-11(Fri)，不把兩個期間當同一件事。股數占比由原始股數除當週集保總股數重算；小額戶不等於散戶，大額戶不等於同一主力。','','|股票|5日法人淨買張|20日法人淨買張|20日淨買/成交%|同集保窗法人淨買張|>1000張持股比變動pp|≤5張持股比變動pp|集保總股數變動|','|---|---:|---:|---:|---:|---:|---:|---:|']
for c in chips:
    lines.append(f"|{c['name']} {c['stock_id']}|{c['flow']['5']['net_lots']:+,.3f}|{c['flow']['20']['net_lots']:+,.3f}|{c['flow']['20']['net_to_volume_pct']:+.2f}|{c['flow']['matched_holdings']['net_lots']:+,.3f}|{c['big_change_pp']:+.3f}|{c['small_change_pp']:+.3f}|{c['custody_share_change']:+,}|")
lines+=['','本文不能回推奎叔當年的入場與出場，也不是CMoney籌碼集中度實際讀值。原始flow、存量、除權息與交易所檔案已保存，可逐項重算。']
(ROOT/'market-refresh.md').write_text('\n'.join(lines)+'\n')
manifest=[{'file':p.name,'sha256':hashlib.sha256(p.read_bytes()).hexdigest(),'bytes':p.stat().st_size} for p in sorted(RAW.glob('*'))]
(ROOT/'market-manifest.json').write_text(json.dumps(manifest,indent=2))
print(json.dumps({'stocks':len(stocks),'chips':len(chips),'official_price_endpoint_matches':len(stocks)*3,'official_tdcc_history_verified':sum(all(h['official_history_verified'] for h in c['holdings']) for c in chips),'raw_files':len(manifest)},ensure_ascii=False))

# Append fixed-rule classifications after constructing the verified base report.
import subprocess, sys
subprocess.run([sys.executable, str(ROOT / "annotate-market.py")], check=True)
