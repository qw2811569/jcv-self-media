"""Reproduce the comparison population and observed facts; no investment scoring."""
import hashlib
import json
from datetime import date
from pathlib import Path

OUT = Path(__file__).resolve().parent
BASE = OUT.parent
OLD = ['2376', '3231', '8086', '2356', '3324', '8210', '2451', '6446']
stocks = json.loads((BASE / 'derived/stocks.json').read_text())
industries = json.loads((BASE / 'derived/industries.json').read_text())
themes = json.loads((BASE / 'theme-cases.json').read_text())
lookup = {r['code']: r for r in stocks}
codes = sorted(set(OLD).union(*(t['codes'] for t in themes)))
rows = []
for code in codes:
    s = lookup[code]
    q = s.get('quarterly_financials') or {}
    rows.append({
        'code': code, 'name': s['name'], 'market': s['market'],
        'original_list': 'A' if code in OLD[:3] else 'B' if code in OLD else None,
        'existing_themes': [t['title'] for t in themes if code in t['codes']],
        'price_as_of': '2026-09-15(Tue)', 'close': s['close'],
        'observed_windows': {w: s['windows'][w] for w in ['5', '20', '60']},
        'revenue_period': s.get('revenue_period'),
        'revenue_aug_yoy_pct': s.get('revenue_aug_yoy_pct'),
        'financial_revenue_not_comparable': s.get('financial_revenue_not_comparable'),
        'quarterly_financials': q,
        'evidence_status': 'historical_financial_and_price_comparison_only',
        'q4_catalyst_validated': None,
        'base_case_upside_pct': None,
        'qualified_2_3_months_40pct': None,
        'null_meaning': 'not decided by this factual extraction; not a negative investment verdict',
    })
payload = {
    'produced_on': date.today().isoformat(),
    'price_as_of': '2026-09-15(Tue)',
    'market_universe_n': len(stocks), 'market_industry_groups_n': len(industries),
    'distinct_industry_names_n': len({r['industry_name'] for r in industries}),
    'original_theme_n': len(themes),
    'original_theme_unique_companies_n': len({c for t in themes for c in t['codes']}),
    'comparison_union_n': len(codes),
    'source_hashes': {n: hashlib.sha256((BASE / n).read_bytes()).hexdigest()
                      for n in ['derived/stocks.json', 'derived/industries.json', 'theme-cases.json']},
    'companies': rows,
}
(OUT / 'comparison-facts.json').write_text(json.dumps(payload, ensure_ascii=False, indent=2) + '\n')

def fmt(x):
    return '—' if x is None else f'{x:,.2f}'

lines = ['# 相同資料日的候選事實表', '',
         '行情：2026-09-15(Tue)；營收：2026年8月；財務：2026 Q1／Q2。',
         '本表只把52檔放回相同起點。價格變化不是未来報酬；財務改善不直接代表股價便宜。',
         '5／20／60日為交易間隔，詳見JSON端點與缺漏；還原價格變動不是獨立重建的股利再投資總報酬。',
         '單季EPS按當期官方揭露列示；跨股數異動的每股倍數模型須另外統一股本。金融財務不可用製造業營益率模板判斷。', '',
         '|代號／公司|原名單|9/15收盤|20日還原變動%|60日還原變動%|8月營收YoY%|Q1→Q2 EPS|Q1→Q2營益率%|',
         '|---|---|---:|---:|---:|---:|---|---|']
for r in rows:
    q1 = r['quarterly_financials'].get('q1') or {}
    q2 = r['quarterly_financials'].get('q2') or {}
    rev = '金融另評' if r['financial_revenue_not_comparable'] else fmt(r['revenue_aug_yoy_pct'])
    lines.append(f"|{r['code']} {r['name']}|{r['original_list'] or '—'}|{fmt(r['close'])}|"
                 f"{fmt(r['observed_windows']['20'].get('provider_adjusted_change_pct'))}|"
                 f"{fmt(r['observed_windows']['60'].get('provider_adjusted_change_pct'))}|{rev}|"
                 f"{fmt(q1.get('basic_eps'))} → {fmt(q2.get('basic_eps'))}|"
                 f"{fmt(q1.get('operating_margin_pct'))} → {fmt(q2.get('operating_margin_pct'))}|")
lines += ['', '原件：上層 derived/stocks.json、data-inventory.md 與其官方財報／營收封包。',
          '產生方式：python3 build-comparison.py。每筆未決的催化與估值在JSON保留null，不用0假裝已落敗。', '']
(OUT / 'comparison-facts.md').write_text('\n'.join(lines))
assert len(codes) == 52 and set(OLD).issubset(codes)
assert all(r['observed_windows']['20']['end'] == '2026-09-15' for r in rows)
print(json.dumps({k: v for k, v in payload.items() if k not in ['companies', 'source_hashes']}, ensure_ascii=False))
