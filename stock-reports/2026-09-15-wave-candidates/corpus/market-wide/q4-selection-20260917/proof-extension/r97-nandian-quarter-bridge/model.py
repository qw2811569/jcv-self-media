"""8046 南電 quarterly profit bridge, 2026Q3 -> 2027Q2 (window 2026H2-2027H1).

Research sensitivity only. Writes model.json and tables.md next to this file.
Nothing here sets a forward EPS, a fair multiple, a target price, a score or a ranking.

Bridge per quarter (TWD thousand):
  revenue -> gross profit (GM%) -> operating expense (ratio) -> operating profit
  -> nonoperating -> pretax -> tax (rate) -> net income -> parent net income (NCI=0)
  -> parent EPS = parent net income / issued shares.
"""
from __future__ import annotations

import gzip
import hashlib
import json
import statistics
from itertools import product
from pathlib import Path

HERE = Path(__file__).resolve().parent
PE = HERE.parent                      # proof-extension
Q4SEL = PE.parent                     # q4-selection-20260917
MW = Q4SEL.parent                     # market-wide

sha = lambda b: hashlib.sha256(b).hexdigest()
read_json = lambda p: json.loads(Path(p).read_text())


def rel(p: Path) -> str:
    return str(Path(p).resolve().relative_to(MW))


# ---------------------------------------------------------------- official inputs
R94 = PE / "r94-operating-inputs/8046/inputs.json"
r94 = read_json(R94)
assert r94["stock_id"] == "8046" and r94["units"]["financial"] == "TWD thousand"
H1, Q2, Q1 = (r94["periods"][k] for k in ("2026H1", "2026Q2", "2026Q1_calculated_as_H1_minus_Q2"))
for p in (H1, Q2, Q1):
    assert p["gross_profit"] - p["operating_expense"] == p["operating_profit"]
    assert p["operating_profit"] + p["nonoperating"] == p["pretax"]
    assert p["pretax"] - p["tax"] == p["net_income"] == p["parent_net_income"]
    assert p["noncontrolling_interest"] == 0
MOPS_RAW = PE / "r94-operating-inputs/8046/raw/8046-2026q2-mops.html"
assert sha(MOPS_RAW.read_bytes()) == r94["source"]["sha256"]

# Nonoperating breakdown (TWD thousand) read from the same MOPS iXBRL (tifrs-notes tags).
# Values are transcribed here and re-verified against the raw file below.
NONOP_DETAIL = {
    "2026H1": {"interest_income": 81189, "other_income": 186791, "other_gains_losses": 34717,
               "fx_gain_loss_inside_other_gains": 74096, "equity_method": 25435, "finance_costs": 5908},
    "2026Q2": {"interest_income": 44309, "other_income": 99381, "other_gains_losses": -77193,
               "fx_gain_loss_inside_other_gains": -37781, "equity_method": 12638, "finance_costs": 2871},
}
for k, d in NONOP_DETAIL.items():
    total = d["interest_income"] + d["other_income"] + d["other_gains_losses"] + d["equity_method"] - d["finance_costs"]
    assert total == r94["periods"][k]["nonoperating"], (k, total)
# Parser-based extraction: same ix:nonFraction node must carry name, contextRef, unit/scale and sign.
from html.parser import HTMLParser


class _Facts(HTMLParser):
    def __init__(self):
        super().__init__()
        self.cur = None
        self.facts = {}

    def handle_starttag(self, tag, attrs):
        if tag.lower() == "ix:nonfraction":
            self.cur = [dict((k.lower(), v) for k, v in attrs), ""]

    def handle_data(self, data):
        if self.cur is not None:
            self.cur[1] += data

    def handle_endtag(self, tag):
        if tag.lower() == "ix:nonfraction" and self.cur is not None:
            a, txt = self.cur
            self.facts.setdefault((a["name"], a["contextref"]), []).append((a, txt))
            self.cur = None


_fp = _Facts()
_fp.feed(MOPS_RAW.read_text(encoding="big5"))


def ix_value(tag, ctx):
    rows = _fp.facts[(tag, ctx)]
    vals = set()
    for a, txt in rows:
        assert a.get("unitref") == "TWD" and a.get("scale") == "3", (tag, ctx, a)
        v = int(txt.strip().replace(",", ""))
        vals.add(-v if a.get("sign") == "-" else v)
    assert len(vals) == 1, (tag, ctx, vals)
    return vals.pop()


_IX = {"interest_income": "tifrs-notes:InterestIncome_n", "other_income": "tifrs-notes:OtherIncome_n",
       "other_gains_losses": "tifrs-notes:OtherGainsAndLosses_n", "fx_gain_loss_inside_other_gains": "tifrs-notes:ForeignExchangeGainsLosses_n",
       "equity_method": "ifrs-full:ShareOfProfitLossOfAssociatesAndJointVenturesAccountedForUsingEquityMethod",
       "finance_costs": "ifrs-full:FinanceCosts"}
for period, ctx in (("2026H1", "From20260101To20260630"), ("2026Q2", "From20260401To20260630")):
    for field, tag in _IX.items():
        assert ix_value(tag, ctx) == NONOP_DETAIL[period][field], (period, field, ix_value(tag, ctx), NONOP_DETAIL[period][field])
assert ix_value("ifrs-full:EquityAttributableToOwnersOfParent", "AsOf20260630") == 49260894
# Negative-sign regression on the same parser: 2025Q2 nonoperating must come back negative.
assert ix_value("tifrs-bsci-ci:NonoperatingIncomeAndExpenses", "From20250401To20250630") == -592659
NONOP_DETAIL["2026Q1"] = {k: NONOP_DETAIL["2026H1"][k] - NONOP_DETAIL["2026Q2"][k] for k in NONOP_DETAIL["2026H1"]}
PERIOD_KEY = {"2026Q1": "2026Q1_calculated_as_H1_minus_Q2", "2026Q2": "2026Q2"}
nonop_ex_fx = {q: r94["periods"][PERIOD_KEY[q]]["nonoperating"] - NONOP_DETAIL[q]["fx_gain_loss_inside_other_gains"]
               for q in ("2026Q1", "2026Q2")}
assert nonop_ex_fx == {"2026Q1": 134083, "2026Q2": 114045}
EQUITY_PARENT_20260630 = 49260894

# Monthly revenue: TWSE open data t187ap05_L (official), stored gz in market-wide/raw.
REV_GZ = MW / "raw/revenue-listed.json.gz"
REV_META = MW / "raw/revenue-listed.meta.json"
rev_bytes = gzip.decompress(REV_GZ.read_bytes())
rev_meta = read_json(REV_META)
assert sha(rev_bytes) == rev_meta["sha256_stored_json"]
row = next(r for r in json.loads(rev_bytes) if r["公司代號"] == "8046")
assert row["資料年月"] == "11508"
JUL = int(row["營業收入-上月營收"])
AUG = int(row["營業收入-當月營收"])
assert H1["revenue"] + JUL + AUG == int(row["累計營業收入-當月累計營收"])

# Issued shares: TWSE company basics t187ap03_L (official), stored by r73.
BASICS = PE / "raw/r73-twse-company-basics-listed-20260918.json"
basics_bytes = BASICS.read_bytes()
brow = next(r for r in json.loads(basics_bytes) if r["公司代號"] == "8046")
ISSUED_SHARES = int(brow["已發行普通股數或TDR原股發行股數"])
assert ISSUED_SHARES == 646165487
assert int(brow["實收資本額"]) == ISSUED_SHARES * 10 and "10.0000" in brow["普通股每股面額"]
assert abs(ISSUED_SHARES * 10 / 1000 - r94["issued_capital_twd_thousand"]) < 1  # 6,461,654.87 vs rounded 6,461,655
# Cross-check: parent NI / reported basic EPS must land inside the EPS rounding band.
for p in (H1, Q2):
    implied = p["parent_net_income"] * 1000 / p["eps"]
    assert abs(implied / ISSUED_SHARES - 1) < 0.002, (p["eps"], implied)
# Root's official PDF (financial report) weighted-average shares, if present, must agree.
ROOT_XCHECK = HERE / "root-primary/inputs-crosscheck.json"
root_weighted = None
DILUTED_H1_REF = None
if ROOT_XCHECK.exists():
    rx = read_json(ROOT_XCHECK)
    root_weighted = rx["shares"]
    assert abs(rx["shares"]["basic_q2_thousand"] * 1000 / ISSUED_SHARES - 1) < 0.0001
    # Official PDF p21: H1 diluted 646,176 thousand > basic 646,166 thousand (employee compensation shares).
    DILUTED_H1_REF = rx["shares"]["diluted_h1_thousand"] * 1000
    assert DILUTED_H1_REF > rx["shares"]["basic_h1_thousand"] * 1000

# Price basis 2026-09-18(Fri): TWSE STOCK_DAY json stored by r89-observer.
PRICE_RAW = PE / "r89-observer/raw/twse-20260918.json"
price_bytes = PRICE_RAW.read_bytes()
assert sha(price_bytes) == "c983f0b81d790ad8f20bf83ce83986d3dd85b9eee3d9ad4dc4b6c6241d48dcd0"
prow = next(r for t in json.loads(price_bytes)["tables"] for r in t.get("data", []) if r and r[0] == "8046")
assert prow[1] == "南電", prow
PRICE = float(prow[8].replace(",", ""))
assert PRICE == 1100.0

# ---------------------------------------------------------------- external relays (media, not originals)
EVID = PE / "r93-external-target-refresh/valuation-followup/evidence.json"
evid = read_json(EVID)
relay_sources = {}
for entry in evid["stocks"]["8046"]["sources"] + evid["stocks"]["8046"]["operations"] + evid["stocks"]["8046"]["background_out_of_window"]:
    f = MW / entry["archived_file"].replace("proof-extension/", "q4-selection-20260917/proof-extension/")
    if not f.exists():
        f = Q4SEL / entry["archived_file"]
    assert f.exists(), entry["archived_file"]
    assert sha(f.read_bytes()) == entry["sha256"], entry["archived_file"]
    relay_sources[entry["archived_file"].split("/")[-1]] = {
        "published": entry["published"], "outlet": entry["outlet"], "attribution": entry["attribution"],
        "url": entry["url"], "sha256": entry["sha256"], "role": entry["role"],
    }

RELAY = {
    # unnamed domestic advisory ("龍頭金控旗下投顧"), Yahoo 2026-09-16(Wed) + FTNN 2026-09-16(Wed)
    "advisory_unnamed_20260916": {
        "q3_eps": 5.34, "q4_eps": 7.36, "q3_gm": 0.296, "q4_gm": 0.33, "fy2026_eps": 18.23, "fy2027_eps": 42.43,
        "multiple_on_2027": 38, "target_12m": 1615, "prior_q3_gm": 0.271, "prior_q3_eps": 4.71,
        "q3_revenue_achieved_share_by_aug": 0.68, "pcb_q4_qoq": 0.30,
        "files": ["8046-yahoo-q4-gm33-222530040.html", "8046-ftnn-579580-1615.html"],
    },
    # Daiwa (named), ctee 2026-09-04(Fri) + FTNN 09-03/09-06
    "daiwa_20260904": {"fy2026_eps": 18.82, "fy2027_eps": 62.05, "fy2028_eps": 114.13, "q3_revenue_qoq": 0.20,
                       "target": 2460, "multiple": None, "horizon": None,
                       "files": ["8046-ctee-20260904-2028eps.html", "8046-ftnn-575856.html", "8046-ftnn-576525-five-brokers.html"]},
    # "亞系外資" (unnamed) via ltn 2026-09-03(Thu): Q3 rev +20% QoQ, Q3 GM ~30%
    "asian_broker_unnamed_20260903": {"q3_revenue_qoq": 0.20, "q3_gm": 0.30, "files": ["8046-ltn-20260903-5561496.html"]},
    # Merrill (named) via CMoney 2026-09-07(Mon)
    "merrill_20260907": {"fy2026_revenue_twd_thousand": 59349000, "fy2026_eps": 19.02, "target": 1700,
                         "files": ["8046-cmoney-20260907.html"]},
    # Factset consensus via cnyes 2026-09-18(Fri)
    "factset_20260918": {"fy2026_eps_median": 17.61, "fy2027_eps_median": 44.11, "fy2027_eps_min": 21.66,
                         "fy2027_eps_max": 65.83, "fy2028_eps_median": 82.62, "target": 1600, "analysts": 15,
                         "files": ["8046-cnyes-factset-6609959.html"]},
}
for k, v in RELAY.items():
    for f in v["files"]:
        assert f in relay_sources, f
# Exact identity in the advisory relay: FY2026 = official H1 + relayed Q3 + relayed Q4.
adv = RELAY["advisory_unnamed_20260916"]
assert round(H1["eps"] + adv["q3_eps"] + adv["q4_eps"], 2) == adv["fy2026_eps"]

# ---------------------------------------------------------------- derived ratios
OPEX_RATIO_H1 = H1["operating_expense"] / H1["revenue"]
OPEX_RATIO_Q2 = Q2["operating_expense"] / Q2["revenue"]
TAX_H1 = H1["tax"] / H1["pretax"]
TAX_Q2 = Q2["tax"] / Q2["pretax"]
NONOP_EXFX_AVG = statistics.mean(nonop_ex_fx.values())  # historical nonop excluding FX; NOT verified as recurring (other income/gains may hold one-offs)
GM_Q2 = Q2["gross_profit"] / Q2["revenue"]
JUL_AUG = JUL + AUG

# 2025Q3/Q4 from the official 2026-08-27 presentation deltas (rounded TWD million; see README).
PRES_2025Q4_REV_M = round(Q1["revenue"] / 1000 / 1.001, 1)
PRES_2025Q3_REV_M = round(PRES_2025Q4_REV_M / 1.018, 1)
PRES_2025Q4_OP_M = round(Q1["operating_profit"] / 1000 - 389.2, 1)
PRES_2025Q3_OP_M = round(PRES_2025Q4_OP_M - 342.7, 1)

# ---------------------------------------------------------------- scenario axes
SEP_SCENARIOS = {
    "sep_minus5_mom": AUG * 0.95,
    "sep_flat_vs_aug": float(AUG),
    "sep_makes_q3_plus20_qoq": Q2["revenue"] * 1.20 - JUL_AUG,
}
Q3_GM = {"q2_actual_held": GM_Q2, "relay_prior_27.1": 0.271, "relay_revised_29.6": 0.296}
Q4_QOQ = {"flat": 0.0, "plus10": 0.10, "plus20": 0.20, "plus30_stress": 0.30, "merrill_fy_residual": None}
Q4_GM = {"q3_held": None, "31.0": 0.31, "relay_33.0": 0.33}
NONOP = {"zero": 0.0, "hist_ex_fx_avg": NONOP_EXFX_AVG}
TAX = {"h1_effective": TAX_H1, "q2_effective": TAX_Q2}
OPEX_RATIO = OPEX_RATIO_H1

H1_2027_SHAPES = {
    # (Q1 rev factor vs 2026Q4, Q2 rev factor vs 2027Q1, Q1 GM delta pp vs 2026Q4, Q2 GM delta pp vs 2027Q1)
    "plateau": (1.0, 1.0, 0.0, 0.0),
    "history_seasonality": (1.001, 1.05, 0.0, 0.0),
    "continued_ramp": (1.08, 1.08, 0.01, 0.01),
    "plateau_margin_up": (1.0, 1.0, 0.02, 0.0),
    "downside": (0.90, 1.0, -0.03, 0.0),
}


def quarter(revenue: float, gm: float, opex_ratio: float, nonop: float, tax: float) -> dict:
    gp = revenue * gm
    opex = revenue * opex_ratio
    op = gp - opex
    pretax = op + nonop
    tax_amt = pretax * tax
    ni = pretax - tax_amt
    parent = ni  # NCI = 0 in both 2026 official periods; held at zero.
    eps = parent * 1000 / ISSUED_SHARES
    assert abs(gp - opex - op) < 1e-6 and abs(op + nonop - pretax) < 1e-6 and abs(pretax - tax_amt - ni) < 1e-6
    return {"revenue": revenue, "gross_margin": gm, "gross_profit": gp, "operating_expense": opex,
            "operating_profit": op, "operating_margin": op / revenue, "nonoperating": nonop, "pretax": pretax,
            "tax": tax_amt, "net_income": ni, "noncontrolling_interest": 0.0, "parent_net_income": parent,
            "parent_eps": eps}


def h2_row(sep_key, q3gm_key, q4qoq_key, q4gm_key, nonop_key, tax_key):
    sep = SEP_SCENARIOS[sep_key]
    rev3 = JUL_AUG + sep
    gm3 = Q3_GM[q3gm_key]
    if q4qoq_key == "merrill_fy_residual":
        rev4 = RELAY["merrill_20260907"]["fy2026_revenue_twd_thousand"] - H1["revenue"] - rev3
    else:
        rev4 = rev3 * (1 + Q4_QOQ[q4qoq_key])
    gm4 = gm3 if q4gm_key == "q3_held" else Q4_GM[q4gm_key]
    q3 = quarter(rev3, gm3, OPEX_RATIO, NONOP[nonop_key], TAX[tax_key])
    q4 = quarter(rev4, gm4, OPEX_RATIO, NONOP[nonop_key], TAX[tax_key])
    return {"axes": {"sep": sep_key, "q3_gm": q3gm_key, "q4_qoq": q4qoq_key, "q4_gm": q4gm_key,
                     "nonop": nonop_key, "tax": tax_key},
            "sep_revenue": sep, "q3_revenue_qoq": rev3 / Q2["revenue"] - 1, "q4_revenue_qoq": rev4 / rev3 - 1,
            "2026Q3": q3, "2026Q4": q4, "h2_parent_eps": q3["parent_eps"] + q4["parent_eps"]}


def h1_2027(row, shape_key):
    f1, f2, d1, d2 = H1_2027_SHAPES[shape_key]
    q4 = row["2026Q4"]
    nonop = NONOP[row["axes"]["nonop"]]
    tax = TAX[row["axes"]["tax"]]
    q1 = quarter(q4["revenue"] * f1, q4["gross_margin"] + d1, OPEX_RATIO, nonop, tax)
    q2 = quarter(q1["revenue"] * f2, q1["gross_margin"] + d2, OPEX_RATIO, nonop, tax)
    return {"shape": shape_key, "2027Q1": q1, "2027Q2": q2, "h1_parent_eps": q1["parent_eps"] + q2["parent_eps"]}


grid = []
for combo in product(SEP_SCENARIOS, Q3_GM, Q4_QOQ, Q4_GM, NONOP, TAX):
    r = h2_row(*combo)
    r["2027H1_shapes"] = {s: h1_2027(r, s) for s in H1_2027_SHAPES}
    r["window_parent_eps_by_shape"] = {s: r["h2_parent_eps"] + v["h1_parent_eps"] for s, v in r["2027H1_shapes"].items()}
    grid.append(r)
assert len(grid) == 3 * 3 * 5 * 3 * 2 * 2

NAMED = {
    "low": ("sep_minus5_mom", "q2_actual_held", "flat", "q3_held", "zero", "q2_effective"),
    "mid": ("sep_flat_vs_aug", "relay_prior_27.1", "plus10", "31.0", "hist_ex_fx_avg", "h1_effective"),
    "high": ("sep_makes_q3_plus20_qoq", "relay_revised_29.6", "plus20", "relay_33.0", "hist_ex_fx_avg", "h1_effective"),
    "stress_q4_plus30": ("sep_makes_q3_plus20_qoq", "relay_revised_29.6", "plus30_stress", "relay_33.0", "hist_ex_fx_avg", "h1_effective"),
}
named_rows = {k: next(r for r in grid if tuple(r["axes"].values()) == v) for k, v in NAMED.items()}

# ---------------------------------------------------------------- relay consistency (arithmetic on relayed numbers)
def implied_q4_revenue_for_eps(eps, gm, nonop, tax):
    parent = eps * ISSUED_SHARES / 1000
    pretax = parent / (1 - tax)
    op = pretax - nonop
    return op / (gm - OPEX_RATIO)


def constant_growth_h1_share(q4_exit_eps, fy_next_eps):
    # Solve q4_exit * (r + r^2 + r^3 + r^4) = fy_next for r by bisection.
    lo, hi = 0.2, 3.0
    for _ in range(200):
        mid = (lo + hi) / 2
        if q4_exit_eps * sum(mid ** k for k in range(1, 5)) < fy_next_eps:
            lo = mid
        else:
            hi = mid
    r = (lo + hi) / 2
    h1 = q4_exit_eps * (r + r ** 2)
    return {"quarterly_growth_r": r, "h1_eps": h1, "h1_share_of_fy": h1 / fy_next_eps}


adv_q3_rev_from_68pct = JUL_AUG / adv["q3_revenue_achieved_share_by_aug"]
adv_q3_rev_band = [JUL_AUG / 0.685, JUL_AUG / 0.675]
relay_consistency = {
    "advisory_unnamed_20260916": {
        "fy2026_identity": f"official H1 {H1['eps']} + relayed Q3 {adv['q3_eps']} + relayed Q4 {adv['q4_eps']} = {adv['fy2026_eps']} (exact)",
        "q3_revenue_implied_by_68pct_twd_thousand": adv_q3_rev_from_68pct,
        "q3_revenue_band_for_67.5_to_68.5pct": adv_q3_rev_band,
        "q3_eps_reproduced_under_our_cost_structure": {
            tax_key: quarter(adv_q3_rev_from_68pct, adv["q3_gm"], OPEX_RATIO, NONOP_EXFX_AVG, TAX[tax_key])["parent_eps"]
            for tax_key in TAX},
        "q4_revenue_implied_by_eps_7.36_at_gm_33": {
            f"nonop={nk},tax={tk}": implied_q4_revenue_for_eps(adv["q4_eps"], adv["q4_gm"], NONOP[nk], TAX[tk])
            for nk in NONOP for tk in TAX},
        "q4_qoq_implied_vs_68pct_q3": {
            f"nonop={nk},tax={tk}": implied_q4_revenue_for_eps(adv["q4_eps"], adv["q4_gm"], NONOP[nk], TAX[tk]) / adv_q3_rev_from_68pct - 1
            for nk in NONOP for tk in TAX},
        "h2_eps_relayed": adv["q3_eps"] + adv["q4_eps"],
        "fy2027_constant_growth_shape_from_q4_exit": constant_growth_h1_share(adv["q4_eps"], adv["fy2027_eps"]),
        "window_eps_if_2027h1_equals_2x_q4": adv["q3_eps"] + adv["q4_eps"] * 3,
        "window_eps_if_2027h1_constant_growth": adv["q3_eps"] + adv["q4_eps"] + constant_growth_h1_share(adv["q4_eps"], adv["fy2027_eps"])["h1_eps"],
        "note": "Every line is our arithmetic on relayed numbers under our stated cost structure; it is not the advisory's model and the advisory is unnamed.",
    },
    "h2_2026_eps_implied_by_fy2026_minus_official_h1": {
        "daiwa_20260904": RELAY["daiwa_20260904"]["fy2026_eps"] - H1["eps"],
        "merrill_20260907": RELAY["merrill_20260907"]["fy2026_eps"] - H1["eps"],
        "factset_median_20260918": RELAY["factset_20260918"]["fy2026_eps_median"] - H1["eps"],
        "advisory_unnamed_20260916": adv["fy2026_eps"] - H1["eps"],
        "note": "FY2026 relay minus official H1 5.53. Quarter split unknown except the advisory.",
    },
    "h1_2027_share_bound": {
        "argument": "If a forecaster's FY2027 sits above 4x its own 2026Q4 exit, a monotonic path has H2 >= H1, so H1 share <= 50%. A 60% H1 share needs 2027H2 below 2027H1 (decline), contradicting the same source's rising FY2027/FY2028.",
        "advisory_constant_growth_share": constant_growth_h1_share(adv["q4_eps"], adv["fy2027_eps"])["h1_share_of_fy"],
        "advisory_flat_from_q4_share": (2 * adv["q4_eps"]) / adv["fy2027_eps"],
    },
    "merrill_fy2026_revenue_residual_h2_twd_thousand": RELAY["merrill_20260907"]["fy2026_revenue_twd_thousand"] - H1["revenue"],
}

# ---------------------------------------------------------------- multiples table vs 1100 (research selection, not adoption)
MULTIPLES = {
    "20x_research": 20, "25x_research": 25, "30x_research": 30,
    "38x_advisory_on_2027FY_12m_not_same_window": 38,
}


def bucket(upside_pct, research=True):
    if upside_pct < 10:
        return 0
    s = 8 if upside_pct < 20 else 12 if upside_pct < 30 else 16 if upside_pct < 40 else 20
    return max(0, s - 4) if research else s


def price_rows(window_eps):
    out = {}
    for mk, m in MULTIPLES.items():
        price = window_eps * m
        up = (price / PRICE - 1) * 100
        out[mk] = {"model_price": price, "upside_pct_vs_1100": up, "engine_bucket_if_research": bucket(up),
                   "note": "research multiple; comparable:false until a same-window anchored multiple exists"}
    out["implied_pe_at_1100"] = PRICE / window_eps
    return out


window_all = [v for r in grid for v in r["window_parent_eps_by_shape"].values()]
window_all.sort()
q = lambda p: window_all[min(len(window_all) - 1, int(round(p * (len(window_all) - 1))))]
percentiles = {"min": window_all[0], "p10": q(.10), "p25": q(.25), "median": statistics.median(window_all),
               "p75": q(.75), "p90": q(.90), "max": window_all[-1], "count": len(window_all)}

named_window = {}
for nk, r in named_rows.items():
    for s, e in r["window_parent_eps_by_shape"].items():
        named_window[f"{nk}/{s}"] = {"window_parent_eps": e, "h2_eps": r["h2_parent_eps"],
                                     "h1_2027_eps": r["2027H1_shapes"][s]["h1_parent_eps"], "prices": price_rows(e)}
percentile_prices = {k: {"window_parent_eps": v, "prices": price_rows(v)} for k, v in percentiles.items() if k != "count"}
# Relay-as-stated rows: advisory Q3+Q4 EPS used verbatim (not reproduced), 2027H1 by two explicit shapes.
_cg = constant_growth_h1_share(adv["q4_eps"], adv["fy2027_eps"])
_w_flat = adv["q3_eps"] + adv["q4_eps"] * 3
_w_growth = adv["q3_eps"] + adv["q4_eps"] + _cg["h1_eps"]
relay_as_stated = {
    "relay_advisory_as_stated/2027H1_flat_at_Q4": {"window_parent_eps": _w_flat,
        "h2_eps": adv["q3_eps"] + adv["q4_eps"], "h1_2027_eps": 2 * adv["q4_eps"], "prices": price_rows(_w_flat),
        "basis": "unnamed advisory relay 2026-09-16; Q3 5.34 / Q4 7.36 taken as stated (our bridge cannot reproduce 7.36 without ~+28-34% Q4 company revenue QoQ)"},
    "relay_advisory_as_stated/2027H1_constant_growth_to_FY42.43": {"window_parent_eps": _w_growth,
        "h2_eps": adv["q3_eps"] + adv["q4_eps"], "h1_2027_eps": _cg["h1_eps"], "prices": price_rows(_w_growth),
        "basis": "same relay; 2027H1 = 43.0% of relayed FY2027 under a constant quarterly growth path from the relayed Q4 exit"},
}
named_window.update(relay_as_stated)

eps_needed_for_40pct = {mk: PRICE * 1.4 / m for mk, m in MULTIPLES.items()}
diluted_sensitivity = None
if DILUTED_H1_REF:
    ratio = ISSUED_SHARES / DILUTED_H1_REF
    diluted_sensitivity = {"diluted_h1_reference_shares": DILUTED_H1_REF, "eps_scale_factor": ratio,
                           "window_eps_median_diluted_ref": percentiles["median"] * ratio,
                           "window_eps_max_diluted_ref": percentiles["max"] * ratio,
                           "pct_change": (ratio - 1) * 100,
                           "note": "2026H1 diluted EPS printed equal to basic only by rounding; official diluted weighted shares exceed basic by 10 thousand. Future CB/ESOP dilution not modeled beyond this reference."}
share_of_grid_reaching_40pct_at = {}
for mk, m in MULTIPLES.items():
    n = sum(1 for e in window_all if e * m >= PRICE * 1.4)
    share_of_grid_reaching_40pct_at[mk] = n / len(window_all)

# ---------------------------------------------------------------- three rulers
bvps = EQUITY_PARENT_20260630 * 1000 / ISSUED_SHARES
three_rulers = {
    "PE": {"applicable": True, "how": "window parent EPS x research multiple; table above", "at_1100": {k: PRICE / v for k, v in percentiles.items() if k != "count"}},
    "PB": {"applicable": False, "bvps_20260630": bvps, "pb_at_1100": PRICE / bvps,
           "reason": "No anchored PB peer or own-history band in this corpus; book grows only by retained earnings (H1 NI 3.57bn on 49.26bn equity), so PB cannot express a margin step from 15.8% to 30%+ gross margin. Reported for completeness only."},
    "PS": {"applicable": False,
           "window_revenue_per_share_named": {k: sum(named_rows[k.split('/')[0]][qq]["revenue"] for qq in ("2026Q3", "2026Q4")) * 1000 / ISSUED_SHARES
                                              + (named_rows[k.split('/')[0]]["2027H1_shapes"][k.split('/')[1]]["2027Q1"]["revenue"] + named_rows[k.split('/')[0]]["2027H1_shapes"][k.split('/')[1]]["2027Q2"]["revenue"]) * 1000 / ISSUED_SHARES
                                              for k in ("low/plateau", "mid/plateau", "high/plateau")},
           "reason": "No anchored PS band in corpus, and PS is blind to the operating-margin swing (12.1% -> 21.4% in two official quarters) that is the whole thesis. Reported for completeness only."},
}
three_rulers["PS"]["ps_at_1100"] = {k: PRICE / v for k, v in three_rulers["PS"]["window_revenue_per_share_named"].items()}

# ---------------------------------------------------------------- root challenge cross-read (if present)
ROOT_CH = HERE / "root-primary/root-window-challenge.json"
root_challenge_view = None
if ROOT_CH.exists():
    rc = read_json(ROOT_CH)
    rows = []
    for x in rc["rows"]:
        # root: same-window EPS = relayed Q3+Q4 (12.70) + FY2027 x share ; price at 38x.
        recomputed = adv["q3_eps"] + adv["q4_eps"] + x["annual_2027_external_eps"] * x["h1_share_assumption"]
        assert abs(recomputed - x["same_window_eps_scenario"]) < 1e-9
        assert abs(recomputed * 38 - x["price_at_38_research_multiple"]) < 1e-6
        fy, sh = x["annual_2027_external_eps"], x["h1_share_assumption"]
        e4 = adv["q4_eps"]
        # Exact existence: a non-decreasing quarterly path Q1<=Q2<=Q3<=Q4 with Q1>=E4 (advisory Q4 exit),
        # Q1+Q2 = sh*FY and sum = FY exists iff sh*FY >= 2*E4 and sh <= 0.5.
        h1_not_above_h2 = sh <= 0.5
        reachable_from_adv_exit = (sh * fy >= 2 * e4) and h1_not_above_h2
        rows.append({**x, "recomputed_ok": True,
                     "h1_not_above_h2": h1_not_above_h2,
                     "nondecreasing_path_from_advisory_q4_exit_exists": reachable_from_adv_exit,
                     "note": ("H1 share > 50% forces 2027H2 < 2027H1" if not h1_not_above_h2 else
                              ("FY x share < 2 x 7.36: cannot start at the advisory Q4 exit without a quarterly decline" if not reachable_from_adv_exit else
                               "a non-decreasing four-quarter path from the advisory Q4 exit exists (only meaningful when this FY is paired with that exit; sources differ)"))})
    root_challenge_view = {"file": rel(ROOT_CH), "sha256": sha(ROOT_CH.read_bytes()), "rows_recomputed": len(rows),
                           "rows": rows, "our_reading": rc["basis"]}

# ---------------------------------------------------------------- output
inputs_manifest = {
    "official": {
        "r94_inputs_json": {"file": rel(R94), "sha256": sha(R94.read_bytes())},
        "mops_2026q2_ixbrl": {"file": rel(MOPS_RAW), "sha256": r94["source"]["sha256"], "url": r94["source"]["url"]},
        "twse_monthly_revenue": {"file": rel(REV_GZ), "uncompressed_sha256": rev_meta["sha256_stored_json"], "url": rev_meta["url"], "row": row},
        "twse_company_basics": {"file": rel(BASICS), "sha256": sha(basics_bytes), "issued_shares": ISSUED_SHARES, "data_date": brow["出表日期"]},
        "twse_close_20260918": {"file": rel(PRICE_RAW), "sha256": sha(price_bytes), "close": PRICE},
        "root_primary_pdf_crosscheck": ({"file": rel(ROOT_XCHECK), "sha256": sha(ROOT_XCHECK.read_bytes()), "weighted_shares_thousand": root_weighted} if root_weighted else None),
    },
    "relays_media_not_originals": {"evidence_json": {"file": rel(EVID), "sha256": sha(EVID.read_bytes())}, "files": relay_sources},
}

result = {
    "status": "RESEARCH_SENSITIVITY_NOT_ADOPTED_FOR_RANKING",
    "code": "8046",
    "company": "南亞電路板",
    "window": "2026Q3+2026Q4+2027Q1+2027Q2 (2026H2-2027H1)",
    "price_basis": {"date": "2026-09-18(Fri)", "close": PRICE},
    "units": "TWD thousand unless ratio, share or per-share",
    "not_probability_distribution": True,
    "no_target_price_backsolve": "Window EPS is built from revenue forward; no line here divides a target price by a multiple to obtain EPS.",
    "inputs": inputs_manifest,
    "official_history": {
        "2026Q1": Q1, "2026Q2": Q2, "2026H1": H1,
        "monthly_revenue_twd_thousand": {"2026-07": JUL, "2026-08": AUG, "jul_plus_aug": JUL_AUG},
        "nonoperating_detail": NONOP_DETAIL, "nonoperating_ex_fx": nonop_ex_fx,
        "equity_parent_20260630": EQUITY_PARENT_20260630, "bvps_20260630": bvps,
        "presentation_20260827_rounded_twd_million": {
            "2025Q3_revenue": PRES_2025Q3_REV_M, "2025Q4_revenue": PRES_2025Q4_REV_M,
            "2025Q3_operating_profit": PRES_2025Q3_OP_M, "2025Q4_operating_profit": PRES_2025Q4_OP_M,
            "basis": "Derived from official slide deltas (+1.8%, +0.1%, +342.7M, +389.2M) applied to r94 Q1; rounded, background only.",
        },
    },
    "derived_ratios": {"opex_ratio_h1": OPEX_RATIO_H1, "opex_ratio_q2": OPEX_RATIO_Q2, "tax_h1": TAX_H1, "tax_q2": TAX_Q2,
                       "nonop_hist_ex_fx_avg_per_quarter": NONOP_EXFX_AVG, "nonop_label_note": "historical average excluding FX; other income / other gains not itemised, so not asserted recurring", "gm_q2": GM_Q2, "gm_q1": Q1["gross_profit"] / Q1["revenue"]},
    "assumptions": {
        "september_revenue": {k: v for k, v in SEP_SCENARIOS.items()},
        "q3_gross_margin": Q3_GM, "q4_revenue_qoq": Q4_QOQ, "q4_gross_margin": Q4_GM,
        "operating_expense_ratio": OPEX_RATIO, "nonoperating": NONOP, "tax_rate": TAX,
        "shares": {"issued_shares": ISSUED_SHARES, "basis": "Official issued shares held constant as an explicit scenario denominator. 2026H1 official diluted weighted shares (646,176 thousand) exceed basic (646,166 thousand); printed diluted EPS equals basic only by rounding. See price_table_vs_1100.diluted_reference_sensitivity.", "diluted_h1_reference": DILUTED_H1_REF},
        "noncontrolling_interest": "0 (official 2026H1/Q2 show parent == consolidated)",
        "h1_2027_shapes": {k: {"q1_rev_factor_vs_2026q4": v[0], "q2_rev_factor_vs_2027q1": v[1], "q1_gm_delta": v[2], "q2_gm_delta": v[3]} for k, v in H1_2027_SHAPES.items()},
        "pcb_segment": "Company reports no product-segment revenue in the 2026Q2 report or the 2026-08-27 deck; the relayed 'PCB Q4 +30%' is therefore NOT applied company-wide. Q4 company QoQ axes are 0/10/20% and a Merrill FY residual.",
        "what_is_relay_vs_official": "Only 2026Q1/Q2/H1, Jul/Aug revenue, shares, equity and price are official. Every margin above Q2 actual and every revenue beyond August is a research scenario or a media relay.",
    },
    "grid_rows": len(grid),
    "grid": grid,
    "named_scenarios": {k: {"axes": named_rows[k]["axes"], "2026Q3": named_rows[k]["2026Q3"], "2026Q4": named_rows[k]["2026Q4"],
                            "h2_parent_eps": named_rows[k]["h2_parent_eps"], "2027H1_shapes": named_rows[k]["2027H1_shapes"],
                            "window_parent_eps_by_shape": named_rows[k]["window_parent_eps_by_shape"]} for k in NAMED},
    "window_eps_percentiles_over_grid_x_shapes": percentiles,
    "relay_consistency": relay_consistency,
    "price_table_vs_1100": {"multiples": MULTIPLES, "named": named_window, "percentiles": percentile_prices,
                            "window_eps_needed_for_40pct_upside": eps_needed_for_40pct,
                            "share_of_grid_x_shapes_reaching_40pct": share_of_grid_reaching_40pct_at,
                            "share_note": "Within the chosen grid only; not a market-exclusion or probability statement.",
                            "diluted_reference_sensitivity": diluted_sensitivity,
                            "multiple_quality": "research (none anchored to this window); engine bucket shown already nets the -4 research penalty"},
    "three_rulers": three_rulers,
    "root_challenge_cross_read": root_challenge_view,
    "gaps": [
        "No official quarterly guidance for revenue, gross margin or capacity; Q4 100% Kunshan utilisation and Q3 +20% are broker relays.",
        "No product-segment (ABF/BT/PCB) revenue split in official filings inside this corpus; the PCB +30% relay cannot be sized.",
        "September 2026 revenue unpublished at cutoff; Q3 revenue band 15.88-16.29bn depends on it.",
        "2027H1 has no official or relayed quarterly figure; all five shapes are researcher choices.",
        "No same-window multiple from any source; 38x is on 2027 calendar EPS with a 12-month horizon.",
        "Nonoperating FX is unmodeled beyond zero / ex-FX recurring; 2026Q1 alone carried +111.9M FX gain.",
        "Tax: statutory-rate reconciliation not in corpus; H1 21.9% and Q2 24.0% effective rates are held as two scenarios.",
    ],
}
(HERE / "model.json").write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n")


# ---------------------------------------------------------------- tables.md (generated; docs quote from here)
def f0(x): return f"{x:,.0f}"
def f1(x): return f"{x:,.1f}"
def f2(x): return f"{x:,.2f}"
def pct(x): return f"{x*100:.1f}%"

L = []
L.append("# 8046 quarter bridge — generated tables (do not edit; run `python3 model.py`)\n")
L.append(f"Price basis 2026-09-18(Fri) close {PRICE:,.0f}. Units TWD thousand unless stated. Issued shares {ISSUED_SHARES:,}.\n")
L.append("## Official history\n")
L.append("| period | revenue | GM | opex | op profit | OPM | nonop | pretax | tax | tax rate | parent NI | EPS |")
L.append("|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|")
for k, p in (("2026Q1", Q1), ("2026Q2", Q2), ("2026H1", H1)):
    L.append(f"| {k} | {f0(p['revenue'])} | {pct(p['gross_profit']/p['revenue'])} | {f0(p['operating_expense'])} | {f0(p['operating_profit'])} | {pct(p['operating_profit']/p['revenue'])} | {f0(p['nonoperating'])} | {f0(p['pretax'])} | {f0(p['tax'])} | {pct(p['tax']/p['pretax'])} | {f0(p['parent_net_income'])} | {p['eps']:.2f} |")
L.append(f"\nMonthly revenue (TWSE): 2026-07 {f0(JUL)}; 2026-08 {f0(AUG)}; Jul+Aug {f0(JUL_AUG)} = {pct(JUL_AUG/Q2['revenue'])} of Q2 revenue.\n")
L.append(f"Nonoperating ex-FX: Q1 {f0(nonop_ex_fx['2026Q1'])}, Q2 {f0(nonop_ex_fx['2026Q2'])}, avg {f0(NONOP_EXFX_AVG)}. FX: Q1 +{f0(NONOP_DETAIL['2026Q1']['fx_gain_loss_inside_other_gains'])}, Q2 {f0(NONOP_DETAIL['2026Q2']['fx_gain_loss_inside_other_gains'])}.\n")
L.append(f"Ratios held: opex/revenue H1 {pct(OPEX_RATIO_H1)} (Q2 {pct(OPEX_RATIO_Q2)}); tax H1 {pct(TAX_H1)}, Q2 {pct(TAX_Q2)}; Q2 GM {pct(GM_Q2)}, Q1 GM {pct(Q1['gross_profit']/Q1['revenue'])}.\n")
L.append("## Named H2 scenarios (each axis explicit)\n")
L.append("| name | Sep rev | Q3 rev | Q3 QoQ | Q3 GM | Q3 EPS | Q4 rev | Q4 QoQ | Q4 GM | Q4 EPS | H2 EPS | nonop/qtr | tax |")
L.append("|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|")
for nk, r in named_rows.items():
    q3, q4 = r["2026Q3"], r["2026Q4"]
    L.append(f"| {nk} | {f0(r['sep_revenue'])} | {f0(q3['revenue'])} | {pct(r['q3_revenue_qoq'])} | {pct(q3['gross_margin'])} | {f2(q3['parent_eps'])} | {f0(q4['revenue'])} | {pct(r['q4_revenue_qoq'])} | {pct(q4['gross_margin'])} | {f2(q4['parent_eps'])} | {f2(r['h2_parent_eps'])} | {f0(q4['nonoperating'])} | {pct(TAX[r['axes']['tax']])} |")
L.append("\n## Named scenarios x 2027H1 shapes → window EPS\n")
L.append("| H2 scenario | shape | 2027Q1 rev | 2027Q1 GM | 2027Q2 rev | 2027Q2 GM | 2027H1 EPS | window EPS | PE at 1100 |")
L.append("|---|---|---:|---:|---:|---:|---:|---:|---:|")
for nk, r in named_rows.items():
    for s, v in r["2027H1_shapes"].items():
        w = r["window_parent_eps_by_shape"][s]
        L.append(f"| {nk} | {s} | {f0(v['2027Q1']['revenue'])} | {pct(v['2027Q1']['gross_margin'])} | {f0(v['2027Q2']['revenue'])} | {pct(v['2027Q2']['gross_margin'])} | {f2(v['h1_parent_eps'])} | {f2(w)} | {f1(PRICE/w)}x |")
L.append(f"\n## Window EPS distribution over full grid ({len(grid)} H2 rows x {len(H1_2027_SHAPES)} shapes = {len(window_all)} values; not a probability distribution)\n")
L.append("| stat | window EPS | PE at 1100 | 20x | 25x | 30x | 38x (advisory 2027FY, not same window) |")
L.append("|---|---:|---:|---:|---:|---:|---:|")
for k, v in percentiles.items():
    if k == "count": continue
    pr = price_rows(v)
    cells = " | ".join(f"{f0(pr[mk]['model_price'])} ({pr[mk]['upside_pct_vs_1100']:+.1f}%)" for mk in MULTIPLES)
    L.append(f"| {k} | {f2(v)} | {f1(PRICE/v)}x | {cells} |")
L.append("\n## Named scenario prices vs 1100 (research multiples; engine bucket already nets -4 research penalty)\n")
L.append("| scenario/shape | window EPS | 20x | 25x | 30x | 38x | bucket@20x/25x/30x/38x |")
L.append("|---|---:|---:|---:|---:|---:|---|")
for k, v in named_window.items():
    pr = v["prices"]
    cells = " | ".join(f"{f0(pr[mk]['model_price'])} ({pr[mk]['upside_pct_vs_1100']:+.1f}%)" for mk in MULTIPLES)
    b = "/".join(str(pr[mk]["engine_bucket_if_research"]) for mk in MULTIPLES)
    L.append(f"| {k} | {f2(v['window_parent_eps'])} | {cells} | {b} |")
L.append("\nRows prefixed `relay_advisory_as_stated` use the unnamed advisory's Q3/Q4 EPS verbatim; they are relay scenarios, not bridge output.")
L.append("\nWindow EPS needed for +40% (1,540): " + "; ".join(f"{mk.split('_')[0]} → {f2(v)}" for mk, v in eps_needed_for_40pct.items()) + ".")
L.append("Share of grid×shapes reaching +40% (within this grid only; not a market-exclusion or probability statement): " + "; ".join(f"{mk.split('_')[0]} → {pct(v)}" for mk, v in share_of_grid_reaching_40pct_at.items()) + ".")
if diluted_sensitivity:
    L.append(f"Diluted-reference denominator {diluted_sensitivity['diluted_h1_reference_shares']:,} (official 2026H1 diluted weighted shares) scales every EPS by {diluted_sensitivity['eps_scale_factor']:.6f} ({diluted_sensitivity['pct_change']:+.4f}%); median window EPS {f2(diluted_sensitivity['window_eps_median_diluted_ref'])}.\n")
else:
    L.append("")
L.append("## Relay consistency (our arithmetic on relayed numbers)\n")
rc_ = relay_consistency["advisory_unnamed_20260916"]
L.append(f"- Advisory FY2026 identity: {rc_['fy2026_identity']}.")
L.append(f"- Advisory '68% of Q3 by August' → Q3 revenue {f0(rc_['q3_revenue_implied_by_68pct_twd_thousand'])} (band {f0(rc_['q3_revenue_band_for_67.5_to_68.5pct'][0])}–{f0(rc_['q3_revenue_band_for_67.5_to_68.5pct'][1])}); QoQ {pct(rc_['q3_revenue_implied_by_68pct_twd_thousand']/Q2['revenue']-1)}.")
L.append("- Q3 EPS reproduced at that revenue, GM 29.6%, our opex/nonop: " + "; ".join(f"tax {k} → {f2(v)}" for k, v in rc_['q3_eps_reproduced_under_our_cost_structure'].items()) + f" (relay says {adv['q3_eps']}).")
L.append("- Q4 revenue implied by relayed Q4 EPS 7.36 at GM 33% under our cost structure: " + "; ".join(f"{k} → {f0(v)} ({pct(rc_['q4_qoq_implied_vs_68pct_q3'][k])} QoQ)" for k, v in rc_['q4_revenue_implied_by_eps_7.36_at_gm_33'].items()) + ".")
cg = rc_["fy2027_constant_growth_shape_from_q4_exit"]
L.append(f"- Constant-growth path from Q4 exit 7.36 to FY2027 42.43: r = {cg['quarterly_growth_r']:.4f}/qtr, 2027H1 EPS {f2(cg['h1_eps'])} = {pct(cg['h1_share_of_fy'])} of FY; window EPS {f2(rc_['window_eps_if_2027h1_constant_growth'])}. Flat-from-Q4 path: 2027H1 {f2(2*adv['q4_eps'])} = {pct(relay_consistency['h1_2027_share_bound']['advisory_flat_from_q4_share'])} of FY; window EPS {f2(rc_['window_eps_if_2027h1_equals_2x_q4'])}.")
h2i = relay_consistency["h2_2026_eps_implied_by_fy2026_minus_official_h1"]
L.append("- H2-2026 EPS implied by FY2026 relays minus official H1 5.53: " + "; ".join(f"{k} {f2(v)}" for k, v in h2i.items() if k != "note") + ".")
L.append(f"- Merrill FY2026 revenue 59,349,000 → H2 residual {f0(relay_consistency['merrill_fy2026_revenue_residual_h2_twd_thousand'])}.\n")
L.append("## Three rulers at 1,100\n")
L.append(f"- PE: see tables above (window EPS median {f2(percentiles['median'])} → {f1(PRICE/percentiles['median'])}x; min {f1(PRICE/percentiles['min'])}x; max {f1(PRICE/percentiles['max'])}x).")
L.append(f"- PB: BVPS 2026-06-30 {f2(bvps)} → PB {f1(PRICE/bvps)}x. Not applicable as an anchor (see model.json three_rulers.PB.reason).")
L.append("- PS: window revenue/share " + "; ".join(f"{k} {f1(v)} → PS {three_rulers['PS']['ps_at_1100'][k]:.2f}x" for k, v in three_rulers["PS"]["window_revenue_per_share_named"].items()) + ". Not applicable as an anchor (see model.json).\n")
if root_challenge_view:
    L.append("## Root window-challenge rows (recomputed; consistency flag added)\n")
    L.append("| FY2027 relay | H1 share | window EPS (root) | price@38 | upside | H1 ≤ H2? | non-decreasing path from advisory Q4 exit 7.36 exists? |")
    L.append("|---:|---:|---:|---:|---:|---|---|")
    for x in root_challenge_view["rows"]:
        L.append(f"| {x['annual_2027_external_eps']} | {x['h1_share_assumption']:.0%} | {f2(x['same_window_eps_scenario'])} | {f0(x['price_at_38_research_multiple'])} | {x['upside_pct']:+.1f}% | {'yes' if x['h1_not_above_h2'] else 'no'} | {'yes' if x['nondecreasing_path_from_advisory_q4_exit_exists'] else 'no'} |")
    L.append("\nExistence rule: with Q1 ≥ 7.36 and Q1 ≤ Q2 ≤ Q3 ≤ Q4, a path with H1 = share×FY exists iff share×FY ≥ 14.72 and share ≤ 50%. Pairing another forecaster's FY with the advisory's Q4 exit mixes sources; the flag only says whether the arithmetic shape is possible.")
(HERE / "tables.md").write_text("\n".join(L) + "\n")
print(f"PASS grid={len(grid)} window_values={len(window_all)} median_window_eps={percentiles['median']:.3f} min={percentiles['min']:.3f} max={percentiles['max']:.3f}")
print("PASS official identities, sha bindings, share cross-checks, advisory FY identity")
