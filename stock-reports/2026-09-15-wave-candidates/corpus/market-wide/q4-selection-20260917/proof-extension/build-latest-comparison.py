"""Reprice frozen operating models; do not change earnings to hit a desired return."""
from pathlib import Path
import json
import hashlib
import math

P = Path(__file__).resolve().parent
Q = P.parent
INPUTS = {}

def read(path):
    data = path.read_bytes()
    INPUTS[str(path.relative_to(Q))] = hashlib.sha256(data).hexdigest()
    return json.loads(data)

prices = {r['code']: r['close'] for r in read(P / 'price-verification.json')['rows']}
rows = []

def add(code, name, eps, pe, value, basis):
    assert math.isclose(eps * pe, value, rel_tol=1e-9)
    rows.append(dict(code=code, name=name, price=prices[code], forward_eps=eps,
                     pe=pe, value=value, gap_pct=(value / prices[code] - 1) * 100,
                     multiple_basis=basis, earnings_window='2026H2–2027H1'))

w = read(Q / 'wistron-forward-model.json')['results']['base']
add('3231', '緯創', w['forward_eps_plus_cb_employee_no_interest_addback'], w['pe'],
    w['fair_price_plus_potential_shares'], '美銀同窗15倍；營運假設部分同借美銀，不能算兩套完全獨立驗證')
b = read(Q / 'winbond-common-window.json')['scenarios']['base']
add('2344', '華邦電', b['forward_eps'], b['pe'], b['price'], '8倍研究定價；未計9/16新國內CB，另列敏感度')
c = read(Q / 'cooling-common-window.json')['results']['base']
add('3017', '奇鋐', c['forward_eps'], c['pe'], c['conditional_price_twd'], '大和報導30倍但未載EPS窗口；4465是12個月目標')
i = read(Q / 'iteq-common-window.json')['scenarios']['base']
add('6213', '聯茂', i['forward_eps'], i['pe'], i['price'], '25倍研究定價；新查匿名投顧採FY2027×20倍')
o = read(Q / 'optical-common-window.json')['cases']['base']
add('6442', '光聖', o['proforma_eps'], o['selected_sensitivity_pe'], o['scenario_value'], '35倍研究定價；9月公司訪談支持訂單與料源，未補出當期倍數')
t = read(Q / 'tuc-forward-model.json')['case_results']['base']
add('6274', '台燿', t['proforma_eps'], t['pe'], t['conditional_value_twd'], '25倍研究定價；外部FY2027×30不能混成同窗')
new = read(P / 'challengers-models.json')['companies']
for code in ['2345', '6781', '1560']:
    r = new[code]['base']
    add(code, new[code]['name'], r['common_window_EPS'], r['pe'], r['valuation'],
        {'2345': '25倍研究折讓，參考5月25→35倍報導；不是9月具名同窗估值',
         '6781': '24倍研究假設；TTM歷史僅参考，尚缺當期forward錨',
         '1560': '30倍研究定價；媒體880用2028獲利，非本窗口'}[code])

# 9/16 domestic CB4/CB5 differs from the pre-existing overseas ECB in the old denominator.
old_shares_bn = 4.72
profit_bn = b['forward_eps'] * old_shares_bn
cb_rows = []
for conversion_price in [150, 169, 190, 220]:
    extra_shares_bn = 18 / conversion_price
    eps = profit_bn / (old_shares_bn + extra_shares_bn)
    cb_rows.append(dict(assumed_conversion_price=conversion_price,
                        extra_shares_bn=extra_shares_bn,
                        proforma_shares_bn=old_shares_bn + extra_shares_bn,
                        eps=eps, value_at_8x=eps * 8,
                        gap_pct=(eps * 8 / prices['2344'] - 1) * 100))
out = dict(research_date='2026-09-17(Thu)', price_date='2026-09-16(Wed)',
           comparable_models=rows,
           winbond_new_cb=dict(principal_cap_bn=18, tenor_years=5, coupon_pct=0,
               conversion_price_published=False, rows=cb_rows,
               status='董事會授權上限；發行日、價格、轉換條件未定',
               treatment='純股數敏感度；假設全額完成且全部轉股，不預測實際轉換。未加併購收益，未扣假造票息。零息不等於零有效利息；募得現金用途及收益未估，非IFRS稀釋EPS。'),
           external_target_comparisons=[
               dict(code='3231', institution='BofA', date='2026-09-10(Thu)', target=265,
                    gap_pct=(265/prices['3231']-1)*100, horizon='原報導未載到價期限'),
               dict(code='3017', institution='Daiwa', date='2026-09-10(Thu)', target=4465,
                    gap_pct=(4465/prices['3017']-1)*100, horizon='12個月，不改稱Q4保證'),
               dict(code='3443', institution='統一投顧媒體轉述', date='2026-09-08(Tue)', target=8600,
                    gap_pct=(8600/prices['3443']-1)*100, horizon='未載；FY2027 EPS另列')],
           input_hashes=INPUTS)
(P/'latest-comparison.json').write_text(json.dumps(out, ensure_ascii=False, indent=2)+'\n')
for r in rows:
    print(r['code'], r['name'], f"{r['value']:.2f}", f"{r['gap_pct']:+.2f}%")
print('Winbond new CB', [(r['assumed_conversion_price'], round(r['gap_pct'], 4)) for r in cb_rows])
