#!/usr/bin/env python3
"""驗證四本 DCF workbook + comps：
1) 獨立 Python 重算（不經 Excel 公式）三情境隱含股價
2) formulas 套件全公式重算：零 Excel 錯誤、B90 對齊 Python、敏感度中心格、Checks 全 TRUE
3) case selector 切 1/3 重算對齊
4) 官方 validate_dcf.py（跑在 formulas 回寫的含值檔上）
"""

# Legacy fixture：預設拒絕執行；這段必須在任何 import-time I/O 前。
import os as _os  # noqa: E402
import sys as _sys  # noqa: E402

_sys.path.insert(0, _os.path.dirname(_os.path.abspath(__file__)))
import _archived  # noqa: E402

_archived.refuse_unless_opted_in(_os.path.basename(__file__))
import glob, json, os, subprocess, sys
import formulas
import openpyxl

ROOT = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(ROOT, 'out')
sys.path.insert(0, ROOT)
from build_models import CFG, RF, ERP, R_IMP, S1_HDR, S2_HDR, S3_HDR  # noqa: E402

A = json.load(open(os.path.join(ROOT, 'analysis.json')))
SIDS = ['6488', '5483', '3532', '6182']
CASES = {1: 'Bear', 2: 'Base', 3: 'Bull'}
EXCEL_ERRS = ['#REF!', '#DIV/0!', '#VALUE!', '#NAME?', '#NUM!', '#NULL!', '#N/A']
VALIDATE = os.environ.get('DCF_VALIDATE_SCRIPT')
if not VALIDATE:
    raise SystemExit('legacy fixture：重跑 verify_models.py 需設 DCF_VALIDATE_SCRIPT')


def py_dcf(sid, case_name):
    """獨立重算：必須與 workbook 內公式使用完全相同的輸入（含四捨五入）"""
    d = A['stocks'][sid]
    s = CFG[sid]['scen'][case_name]
    price = d['price_asof']['close']
    sh = d['shares_mm']                      # B9（1位小數）
    nd = round(d['balance_mm']['2026-03-31']['net_debt'], 0)  # B11
    nci = CFG[sid]['nci_pct']
    rev0 = round(d['income_mm']['Revenue']['2025'], 0)        # F56
    mktcap = price * sh
    ke = RF + d['beta'] * ERP
    kd_at = CFG[sid]['kd'] * (1 - s['tax'])  # WACC!B11 連 DCF!G51（隨情境）
    we, wd = mktcap / (mktcap + nd), nd / (mktcap + nd)
    wacc = we * ke + wd * kd_at
    rev, fcf = rev0, []
    prev = rev0
    for t in range(5):
        rev = prev * (1 + s['g'][t])
        ebit = rev * s['m'][t]
        tax_amt = max(ebit * s['tax'], 0)
        nopat = ebit - tax_amt
        da = rev * s['da']
        cx = rev * s['cx'][t]
        dnwc = (rev - prev) * s['nwc']
        fcf.append(nopat + da - cx - dnwc)
        prev = rev
    pv = sum(f / (1 + wacc) ** (t + 0.5) for t, f in enumerate(fcf))
    tv = fcf[-1] * (1 + s['tg']) / (wacc - s['tg']) / (1 + wacc) ** 4.5
    ev = pv + tv
    eq = ev - nd
    par = eq * (1 - nci)
    return {'wacc': wacc, 'ev': ev, 'tv_pct': tv / ev, 'px': par / sh,
            'upside': par / sh / price - 1}


def sol_get(sol, sheet, cell):
    want = (f"]{sheet}'!{cell}").upper()
    for k, v in sol.items():
        if k.upper().endswith(want):
            try:
                val = v.value
            except Exception:
                continue
            try:
                return val[0][0]
            except Exception:
                return val
    return None


def scan_errors(sol):
    errs = []
    for k, v in sol.items():
        try:
            s = str(v.value)
        except Exception:
            continue
        for e in EXCEL_ERRS:
            if e in s:
                errs.append((k.split(']')[-1], e))
    return errs


report = {}
for sid in SIDS:
    name = A['stocks'][sid]['name']
    path = glob.glob(os.path.join(OUT, f'{sid}_*_DCF_Model_*.xlsx'))[0]
    print(f'===== {sid} {name} — formulas 全公式重算中…', flush=True)
    xl = formulas.ExcelModel().loads(path).finish()
    sol = xl.calculate()
    errs = scan_errors(sol)
    imp = sol_get(sol, 'DCF', f'B{R_IMP}')
    c1 = sol_get(sol, 'DCF', f'E{S1_HDR + 3}')
    c2 = sol_get(sol, 'DCF', f'E{S2_HDR + 3}')
    c3 = sol_get(sol, 'DCF', f'E{S3_HDR + 3}')
    allpass = sol_get(sol, 'Checks', 'B14')
    tvpct = sol_get(sol, 'Checks', 'B12')
    py = {c: py_dcf(sid, n) for c, n in CASES.items()}
    row = {
        'file': os.path.basename(path),
        'excel_errors': errs,
        'implied_px_excel': round(float(imp), 2) if imp is not None else None,
        'py_base_px': round(py[2]['px'], 2),
        'diff_base': round(abs(float(imp) - py[2]['px']), 4) if imp is not None else None,
        'sens1_center_diff': round(abs(float(c1) - float(imp)), 4) if c1 is not None else None,
        'sens3_center_diff': round(abs(float(c3) - float(imp)), 4) if c3 is not None else None,
        'sens2_center_diff': round(abs(float(c2) - float(imp)), 4) if c2 is not None else None,
        'checks_all_pass': bool(allpass),
        'tv_pct_of_ev': round(float(tvpct), 3) if tvpct is not None else None,
        'wacc': round(py[2]['wacc'], 4),
        'py_px': {CASES[c]: round(py[c]['px'], 1) for c in CASES},
        'py_upside': {CASES[c]: round(py[c]['upside'], 3) for c in CASES},
    }

    # case selector 切換驗證（改 B4 → 重算 → 對齊 python）
    case_check = {}
    for case in [1, 3]:
        wb = openpyxl.load_workbook(path)
        wb['DCF']['B4'] = case
        vpath = os.path.join(OUT, f'_tmp_{sid}_case{case}.xlsx')
        wb.save(vpath)
        xv = formulas.ExcelModel().loads(vpath).finish()
        sv = xv.calculate()
        impv = sol_get(sv, 'DCF', f'B{R_IMP}')
        case_check[CASES[case]] = {
            'excel': round(float(impv), 2) if impv is not None else None,
            'python': round(py[case]['px'], 2),
            'match': impv is not None and abs(float(impv) - py[case]['px']) < 0.05,
        }
        os.remove(vpath)
    row['case_switch'] = case_check

    # formulas 回寫含值檔 → 官方 validate_dcf.py
    calc_dir = os.path.join(OUT, f'_calc_{sid}')
    os.makedirs(calc_dir, exist_ok=True)
    row['validate_dcf'] = {'status': 'NO_OUTPUT'}
    try:
        xl.write(dirpath=calc_dir)
        written = [p for p in glob.glob(os.path.join(calc_dir, '*'))
                   if p.lower().endswith('.xlsx')]
        if written:
            r = subprocess.run([sys.executable, VALIDATE, written[0]],
                               capture_output=True, text=True, timeout=120)
            v = json.loads(r.stdout)
            row['validate_dcf'] = {'status': v['status'], 'errors': v['error_count'],
                                   'warnings': v['warning_count'],
                                   'warn_detail': v.get('warnings', [])}
    except Exception as e:
        row['validate_dcf'] = {'status': f'SKIP({type(e).__name__})'}
    report[sid] = row
    print(json.dumps(row, ensure_ascii=False, indent=1))

# ---- comps ----
cpath = glob.glob(os.path.join(OUT, '*Comps*.xlsx'))[0]
print('===== Comps — formulas 重算中…', flush=True)
try:
    xc = formulas.ExcelModel().loads(cpath).finish()
    sc = xc.calculate()
    cerrs = scan_errors(sc)
    # 獨立核對：EV/EBITDA 與 median
    ev_ebitda = {}
    for i, sid in enumerate(SIDS):
        d = A['stocks'][sid]
        ebitda = (d['income_mm']['OperatingIncome']['TTM']
                  + (d['cashflow_mm']['Depreciation']['TTM'] or 0)
                  + (d['cashflow_mm']['AmortizationExpense']['TTM'] or 0))
        mkt = d['price_asof']['close'] * d['shares_mm']
        ev = mkt + round(d['balance_mm']['2026-03-31']['net_debt'], 0) + round(d['balance_mm']['2026-03-31']['nci'], 0)
        py_val = ev / (round(d['income_mm']['OperatingIncome']['TTM'], 0)
                       + round((d['cashflow_mm']['Depreciation']['TTM'] or 0)
                               + (d['cashflow_mm']['AmortizationExpense']['TTM'] or 0), 0))
        xl_val = sol_get(sc, 'Comps', f'I{20 + i}')
        ev_ebitda[sid] = {'excel': round(float(xl_val), 2) if xl_val is not None else None,
                          'python': round(py_val, 2),
                          'match': xl_val is not None and abs(float(xl_val) - py_val) < 0.05}
    report['comps'] = {'file': os.path.basename(cpath), 'excel_errors': cerrs, 'ev_ebitda': ev_ebitda}
except Exception as e:
    report['comps'] = {'file': os.path.basename(cpath), 'status': f'LIB_FAIL({type(e).__name__}: {e})'}
print(json.dumps(report.get('comps'), ensure_ascii=False, indent=1))

with open(os.path.join(ROOT, 'verify_report.json'), 'w') as f:
    json.dump(report, f, ensure_ascii=False, indent=1)
print('WROTE verify_report.json')
