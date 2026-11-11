import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
BASE = ROOT.parent
OLD = BASE.parent / 'evidence-closure/raw'
stocks = {r['code']: r for r in json.loads((BASE/'derived/stocks.json').read_text())}
official = json.loads((ROOT/'raw-flow/twse-institution-20260915.json').read_text())
assert official['date'] == '20260915'
exchange = {r[0]: int(r[-1].replace(',', '')) for r in official['data']}
rows = []
for file in sorted((ROOT/'raw-flow').glob('????.json')):
    code = file.stem
    flow = json.loads(file.read_text())['data']
    dates = sorted({r['date'] for r in flow})
    assert len(dates) == 20 and dates[0] == '2026-08-19' and dates[-1] == '2026-09-15'
    assert len({(r['date'],r['name']) for r in flow}) == len(flow)
    def net(start, end):
        return sum(r['buy']-r['sell'] for r in flow if start <= r['date'] <= end)
    current_day = net('2026-09-15','2026-09-15')
    checked = code in exchange
    if checked:
        assert current_day == exchange[code], (code, current_day, exchange[code])
    row = {'code': code, 'name': stocks[code]['name'],
           'flow20_net_shares': net(dates[0],dates[-1]),
           'flow5_net_shares': net(dates[-5],dates[-1]),
           'flow_weekly_aligned_net_shares': net('2026-08-24','2026-09-11'),
           'flow20_sessions': len(dates), 'last_day_official_verified': checked,
           'holding_change': None}
    t = ROOT/'raw-flow'/f'{code}-official-tdcc-history.json'
    if not t.exists():
        t = OLD/f'{code}-official-tdcc-history.json'
    if t.exists():
        holding = json.loads(t.read_text())['data']
        totals = {}
        ratios = {}
        holding_gaps = []
        holding_adjustments = []
        for day in ['20260821','20260911']:
            h = [r for r in holding if r['date'] == day]
            assert len(h) >= 15
            total_rows = [r for r in h if ''.join(r['label'].split()) == '合計']
            assert len(total_rows) == 1, (code, day, total_rows)
            total = total_rows[0]['shares']
            assert total > 0
            # TDCC may add a signed "差異數調整" row with blank holder count.
            # It reconciles inventory but is not a holder-size category.
            adjustments = [r for r in h if '調整' in r['label']]
            subtotal = (sum(r['shares'] for r in h if 1 <= r['level'] <= 15)
                        + sum(r['shares'] for r in adjustments))
            holding_adjustments.append({'date': day, 'rows': adjustments})
            if subtotal != total:
                holding_gaps.append({'date': day, 'unreconciled_shares': subtotal-total})
            totals[day] = total
            ratios[day] = {'gt_1000_lots': 100*sum(r['shares'] for r in h if r['level'] == 15)/total,
                           'le_5_lots': 100*sum(r['shares'] for r in h if r['level'] in [1,2])/total}
        row['holding_reconciliation_gaps'] = holding_gaps
        row['holding_adjustments'] = holding_adjustments
        row['holding_change'] = {
            'source': str(t.relative_to(BASE.parent)),
            'from': '2026-08-21(Fri)', 'to': '2026-09-11(Fri)',
            'gt_1000_lots_change_pp': ratios['20260911']['gt_1000_lots']-ratios['20260821']['gt_1000_lots'],
            'le_5_lots_change_pp': ratios['20260911']['le_5_lots']-ratios['20260821']['le_5_lots'],
            'registered_shares_change': totals['20260911']-totals['20260821'],
        } if not holding_gaps else None
    rows.append(row)
out = {'flow20_window': '2026-08-19(Wed) to 2026-09-15(Tue)',
       'flow5_window': '2026-09-09(Wed) to 2026-09-15(Tue)',
       'holding_window': '2026-08-21(Fri) to 2026-09-11(Fri)',
       'matched_flow_window': '2026-08-24(Mon) to 2026-09-11(Fri)',
       'definitions': 'Flows are shares; rendered table divides by 1000. Holding levels are account size, not investor identity. Missing means not obtained, not zero.',
       'rows': rows}
(ROOT/'flow-comparison.json').write_text(json.dumps(out,ensure_ascii=False,indent=2)+'\n')
text = ['# 同窗法人流量與持股分布', '',
        '行情比较日2026-09-15(Tue)。20日流量：2026-08-19(Wed)至2026-09-15(Tue)；5日：2026-09-09(Wed)至2026-09-15(Tue)。',
        '集保：2026-08-21(Fri)至2026-09-11(Fri)；對應流量另計2026-08-24(Mon)至2026-09-11(Fri)。不把不同窗口混稱同窗。', '',
        '|公司|5日法人淨買張|20日法人淨買張|集保同窗法人淨買張|>千張占比變動pp|≤5張占比變動pp|集保總股數變化|',
        '|---|---:|---:|---:|---:|---:|---:|']
for r in rows:
    h = r['holding_change']
    tail = '|'.join(f'{h[k]:+.3f}' for k in ['gt_1000_lots_change_pp','le_5_lots_change_pp'])+'|'+f"{h['registered_shares_change']:+,}" if h else ('未對平|未對平|未對平' if r.get('holding_reconciliation_gaps') else '未取|未取|未取')
    text.append(f"|{r['code']} {r['name']}|{r['flow5_net_shares']/1000:+,.3f}|{r['flow20_net_shares']/1000:+,.3f}|{r['flow_weekly_aligned_net_shares']/1000:+,.3f}|{tail}|")
text += ['', '八家公司法人流量均有完整20交易日、每日五類且無重複。七檔上市股9/15淨買超與TWSE官方總數逐股吻合；台燿上櫃該日尚未第二源核對。',
         '2344、6274、3017已重取兩端官方集保HTML，確認舊擷取漏掉人數空白的負數「差異數調整」列。對平納入有正負號的調整股數；持股級距分子不納調整列，分母仍用官方合計。任何仍未對平者保留缺口，不輸出集中度變化。',
         '通過對平的持股以集保原始股數重算比例。大額戶、小額戶不能直接叫主力、散戶；本表不是CMoney籌碼集中度功能值。緯創集保窗口在GDR發行之前，不能用此表證明增資後承接狀態。',
         '用途：資金確認與基本面估值分開。負流量不自動推翻產業需求，正流量也不能保證未來上漲。',
         '來源：FinMind TaiwanStockInstitutionalInvestorsBuySell、TWSE T86、TDCC qryStock；原件與URL见flow-source-receipts.json、raw-flow及JSON所指既有集保原件。', '']
(ROOT/'flow-comparison.md').write_text('\n'.join(text))
print('\n'.join(text))
