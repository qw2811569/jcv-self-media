#!/usr/bin/env python3
"""R73 國巨／零壹同窗模型重算（可重跑）。

所有輸入都是官方原件的精確仟元／股數欄位，**不使用任何四捨五入後的中間值**：
價格與百分比一律用未捨入的 EPS 計算，只在最後輸出時格式化。

用法：
    python3 r73-recompute-models.py            # 印出九格＋六格
    python3 r73-recompute-models.py --json     # 輸出可貼進 canonical 的片段
"""
import argparse, json, hashlib, io, os
from decimal import Decimal as D, getcontext
getcontext().prec = 28

HERE = os.path.dirname(os.path.abspath(__file__))
MANIFEST = os.path.join(HERE, 'raw', 'r73-yageo-zerone-official-source-manifest.json')

# ---- 官方精確輸入（單位：仟元／股）。來源見 manifest。 ----
YAGEO = dict(
    h1_revenue_k=D('82621975'), h1_operating_k=D('21361624'),
    h1_profit_total_k=D('17493881'), h1_attributable_k=D('17419139'),
    h1_minority_k=D('74742'), h1_eps=D('8.48'),
    q2_revenue_k=D('44456327'), q2_operating_k=D('11748714'),
    basic_wavg_shares=D('2053641000'), diluted_wavg_shares=D('2054991000'),
    shares_issued_period_end=D('2058730688'), treasury_shares_period_end=D('3833324'),
    par_value=D('2.5'), share_capital=D('5146826720'),
    jul_revenue_k=D('16131370'), aug_revenue_k=D('16332000'),   # 7月=1–8月累計−H1−8月
    price=D('550'))
ZERONE = dict(
    h1_revenue_k=D('14119278'), h1_gross_k=D('1741847'), h1_opex_k=D('849091'),
    h1_operating_k=D('892756'), h1_attributable_k=D('604049'),
    h1_2025_revenue_k=D('12904760'), h1_2025_gross_k=D('1463376'), fy2025_revenue_k=D('24892372'),
    basic_wavg_shares=D('166181000'), diluted_wavg_shares=D('166451000'),
    shares_issued_period_end=D('167005212'),
    price=D('125'))

def pct(x): return (x * 100).quantize(D('0.01'))

def yageo_rows():
    Y = YAGEO
    q1_rev = Y['h1_revenue_k'] - Y['q2_revenue_k']
    q1_op  = Y['h1_operating_k'] - Y['q2_operating_k']
    margins = [('Q1', q1_op / q1_rev),
               ('H1', Y['h1_operating_k'] / Y['h1_revenue_k']),
               ('Q2', Y['q2_operating_k'] / Y['q2_revenue_k'])]
    a2o = Y['h1_attributable_k'] / Y['h1_operating_k']
    jul_aug = Y['jul_revenue_k'] + Y['aug_revenue_k']
    out = []
    for g in (D('-0.10'), D('0'), D('0.10')):
        # 同窗 = 7、8月實際 + 9–12月(以7+8月均速×(1+g)) + 2026H1×(1+g)
        rev = jul_aug + 4 * (jul_aug / 2) * (1 + g) + Y['h1_revenue_k'] * (1 + g)
        for label, m in margins:
            eps = rev * m * a2o * 1000 / Y['basic_wavg_shares']
            out.append(dict(g=g, margin_label=label, margin=m,
                            revenue_k=rev, eps=eps, pe=Y['price'] / eps))
    return out, a2o, margins

def zerone_rows():
    Z = ZERONE
    h2_2025 = Z['fy2025_revenue_k'] - Z['h1_2025_revenue_k']
    base = h2_2025 + Z['h1_revenue_k']
    opex_ratio = Z['h1_opex_k'] / Z['h1_revenue_k']
    a2o = Z['h1_attributable_k'] / Z['h1_operating_k']
    gms = [('2025H1', Z['h1_2025_gross_k'] / Z['h1_2025_revenue_k']),
           ('2026H1', Z['h1_gross_k'] / Z['h1_revenue_k'])]
    out = []
    for g in (D('0'), D('0.094'), D('0.2013')):
        rev = base * (1 + g)
        for label, gm in gms:
            eps = rev * (gm - opex_ratio) * a2o * 1000 / Z['basic_wavg_shares']
            out.append(dict(g=g, gm_label=label, gm=gm,
                            revenue_k=rev, eps=eps, pe=Z['price'] / eps))
    return out, a2o, opex_ratio, base

def verify_manifest():
    if not os.path.exists(MANIFEST):
        return [('MANIFEST', 'MISSING')]
    m = json.load(io.open(MANIFEST, encoding='utf-8'))
    root = os.path.abspath(os.path.join(HERE, *(['..'] * 8)))
    res = []
    for f in m['files']:
        p = os.path.join(root, f['path'])
        if not os.path.exists(p):
            res.append((os.path.basename(f['path']), 'MISSING')); continue
        h = hashlib.sha256(io.open(p, 'rb').read()).hexdigest()
        res.append((os.path.basename(f['path']), 'OK' if h == f.get('sha256') else 'MISMATCH'))
    return res

if __name__ == '__main__':
    ap = argparse.ArgumentParser(); ap.add_argument('--json', action='store_true')
    a = ap.parse_args()
    print('=== 官方原件 manifest 核對 ===')
    for n, s in verify_manifest(): print(f'  {s:<9}{n}')
    yr, y_a2o, y_margins = yageo_rows()
    print(f"\n=== 國巨 2327（基本加權平均股數 {YAGEO['basic_wavg_shares']:,}，收盤 {YAGEO['price']}）===")
    print(f"  歸母÷營益 = {y_a2o}")
    for lab, m in y_margins: print(f"  {lab} 營益率 = {pct(m)}%")
    print(f"  {'g':>6}{'口徑':>6}{'同窗營收(億)':>14}{'EPS':>9}{'隱含PE':>9}")
    for r in yr:
        print(f"  {pct(r['g']):>5}%{r['margin_label']:>6}{r['revenue_k']/100000:>13.1f}{r['eps']:>9.2f}{r['pe']:>8.2f}x")
    print(f"  EPS range = [{min(r['eps'] for r in yr):.2f}, {max(r['eps'] for r in yr):.2f}]")
    print(f"  PE  range = [{min(r['pe'] for r in yr):.2f}x, {max(r['pe'] for r in yr):.2f}x]")
    zr, z_a2o, z_oer, z_base = zerone_rows()
    print(f"\n=== 零壹 3029（基本加權平均股數 {ZERONE['basic_wavg_shares']:,}，收盤 {ZERONE['price']}）===")
    print(f"  歸母÷營益 = {z_a2o}   費用率 = {pct(z_oer)}%   同窗基數 = {z_base:,} 仟元")
    print(f"  {'g':>7}{'毛利率口徑':>10}{'同窗營收(億)':>14}{'EPS':>9}{'隱含PE':>9}")
    for r in zr:
        print(f"  {pct(r['g']):>6}%{r['gm_label']:>10}{r['revenue_k']/100000:>13.1f}{r['eps']:>9.2f}{r['pe']:>8.2f}x")
    print(f"  EPS range = [{min(r['eps'] for r in zr):.2f}, {max(r['eps'] for r in zr):.2f}]")
    print(f"  PE  range = [{min(r['pe'] for r in zr):.2f}x, {max(r['pe'] for r in zr):.2f}x]")
    # ---- 研究估值三情境：一律用未捨入 EPS 乘倍數 ----
    print('\n=== 研究估值（未捨入 EPS × 倍數）===')
    ycases=[('low',D('-0.10'),'Q1',D('22')),('base',D('0'),'H1',D('26')),('high',D('0.10'),'Q2',D('30'))]
    for name,g,ml,mult in ycases:
        r=[x for x in yr if x['g']==g and x['margin_label']==ml][0]
        price=r['eps']*mult; up=(price/YAGEO['price']-1)*100
        print(f"  國巨 {name:<5} EPS {r['eps']:.6f}(未捨入) × {mult} = {price:>8.2f} 元   對 {YAGEO['price']} = {up:+6.2f}%"
              f"   [若用四捨五入EPS {r['eps'].quantize(D('0.01'))} → {r['eps'].quantize(D('0.01'))*mult:.2f} 元，差 {abs(price-r['eps'].quantize(D('0.01'))*mult):.2f} 元]")
    zcases=[('low',D('0'),'2025H1',D('14.86')),('base',D('0.094'),'2026H1',D('16.90')),('high',D('0.2013'),'2026H1',D('19.00'))]
    for name,g,gl,mult in zcases:
        r=[x for x in zr if x['g']==g and x['gm_label']==gl][0]
        price=r['eps']*mult; up=(price/ZERONE['price']-1)*100
        print(f"  零壹 {name:<5} EPS {r['eps']:.6f}(未捨入) × {mult} = {price:>8.2f} 元   對 {ZERONE['price']} = {up:+6.2f}%"
              f"   [若用四捨五入EPS {r['eps'].quantize(D('0.01'))} → {r['eps'].quantize(D('0.01'))*mult:.2f} 元，差 {abs(price-r['eps'].quantize(D('0.01'))*mult):.2f} 元]")
    if a.json:
        print('\n' + json.dumps({
            'yageo': [{'g_pct': float(pct(r['g'])), 'margin': r['margin_label'],
                       'eps': float(r['eps'].quantize(D('0.01'))),
                       'implied_pe': float(r['pe'].quantize(D('0.01')))} for r in yr],
            'zerone': [{'g_pct': float(pct(r['g'])), 'gross_margin': r['gm_label'],
                        'eps': float(r['eps'].quantize(D('0.01'))),
                        'implied_pe': float(r['pe'].quantize(D('0.01')))} for r in zr]},
            ensure_ascii=False, indent=1))
