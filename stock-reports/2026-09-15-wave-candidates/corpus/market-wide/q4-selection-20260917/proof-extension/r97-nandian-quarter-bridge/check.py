"""Bind the numbers quoted in research.md / story.md / README.md to model.json.

Exit 1 on any mismatch. Run after `python3 model.py`.
"""
import json
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
m = json.loads((HERE / "model.json").read_text())
docs = {n: (HERE / n).read_text() for n in ("research.md", "story.md", "README.md")}

pct = m["window_eps_percentiles_over_grid_x_shapes"]
named = m["named_scenarios"]
pt = m["price_table_vs_1100"]
rc = m["relay_consistency"]["advisory_unnamed_20260916"]
q4imp = rc["q4_revenue_implied_by_eps_7.36_at_gm_33"]
q4qoq = rc["q4_qoq_implied_vs_68pct_q3"]
q3rep = rc["q3_eps_reproduced_under_our_cost_structure"]
sep = m["assumptions"]["september_revenue"]
price = m["price_basis"]["close"]

def f1(x): return f"{x:.1f}"
def f2(x): return f"{x:.2f}"

expect = {
    # (label, expected string, docs it must appear in)
    "grid_rows": (str(m["grid_rows"]), ["research.md"]),
    "window_values": (f"{pct['count']:,}", ["research.md", "README.md", "story.md"]),
    "min_eps": (f1(pct["min"]), ["research.md", "README.md", "story.md"]),
    "max_eps": (f1(pct["max"]), ["research.md", "README.md", "story.md"]),
    "median_eps": (f1(pct["median"]), ["research.md", "README.md", "story.md"]),
    "pe_min": (f"{price/pct['max']:.0f}", ["research.md", "README.md", "story.md"]),   # 38
    "pe_max": (f"{price/pct['min']:.0f}", ["research.md", "README.md", "story.md"]),   # 78
    "max_at_38": (f"{pt['percentiles']['max']['prices']['38x_advisory_on_2027FY_12m_not_same_window']['model_price']:,.0f}", ["research.md"]),
    "relay_flat_eps": (f2(pt["named"]["relay_advisory_as_stated/2027H1_flat_at_Q4"]["window_parent_eps"]), ["research.md"]),
    "relay_flat_38": (f"{pt['named']['relay_advisory_as_stated/2027H1_flat_at_Q4']['prices']['38x_advisory_on_2027FY_12m_not_same_window']['model_price']:,.0f}", ["research.md", "story.md"]),
    "relay_growth_38": (f"{pt['named']['relay_advisory_as_stated/2027H1_constant_growth_to_FY42.43']['prices']['38x_advisory_on_2027FY_12m_not_same_window']['model_price']:,.0f}", ["research.md", "story.md"]),
    "relay_growth_eps": (f2(pt["named"]["relay_advisory_as_stated/2027H1_constant_growth_to_FY42.43"]["window_parent_eps"]), ["research.md"]),
    "eps_needed_38": (f2(pt["window_eps_needed_for_40pct_upside"]["38x_advisory_on_2027FY_12m_not_same_window"]), ["research.md"]),
    "eps_needed_30": (f2(pt["window_eps_needed_for_40pct_upside"]["30x_research"]), ["research.md"]),
    "low_h2": (f2(named["low"]["h2_parent_eps"]), ["research.md"]),
    "mid_h2": (f2(named["mid"]["h2_parent_eps"]), ["research.md"]),
    "high_h2": (f2(named["high"]["h2_parent_eps"]), ["research.md"]),
    "low_q3_eps": (f2(named["low"]["2026Q3"]["parent_eps"]), ["research.md", "story.md"]),
    "high_q3_eps": (f2(named["high"]["2026Q3"]["parent_eps"]), ["research.md", "story.md"]),
    "high_q4_eps": (f2(named["high"]["2026Q4"]["parent_eps"]), ["research.md"]),
    "low_window_min": (f2(min(named["low"]["window_parent_eps_by_shape"].values())), ["research.md"]),
    "high_window_max": (f2(max(named["high"]["window_parent_eps_by_shape"].values())), ["research.md"]),
    "q3_rep_h1": (f2(q3rep["h1_effective"]), ["research.md", "README.md"]),
    "q3_rep_q2": (f2(q3rep["q2_effective"]), ["research.md", "README.md"]),
    "q4_qoq_low": (f1(min(q4qoq.values()) * 100), ["research.md"]),
    "q4_qoq_high": (f1(max(q4qoq.values()) * 100), ["research.md"]),
    "q3_68_rev": (f"{rc['q3_revenue_implied_by_68pct_twd_thousand']:,.0f}", ["research.md"]),
    "cg_share": (f1(rc["fy2027_constant_growth_shape_from_q4_exit"]["h1_share_of_fy"] * 100), ["research.md"]),
    "cg_h1": (f2(rc["fy2027_constant_growth_shape_from_q4_exit"]["h1_eps"]), ["research.md"]),
    "sep_low": (f"{sep['sep_minus5_mom']:,.0f}", ["research.md"]),
    "sep_high": (f"{sep['sep_makes_q3_plus20_qoq']:,.0f}", ["research.md"]),
    "jul_aug_share": (f1(m["official_history"]["monthly_revenue_twd_thousand"]["jul_plus_aug"] / m["official_history"]["2026Q2"]["revenue"] * 100), ["research.md", "story.md"]),
    "bvps": (f2(m["official_history"]["bvps_20260630"]), ["research.md"]),
    "pb": (f1(m["three_rulers"]["PB"]["pb_at_1100"]), ["research.md"]),
    "shares": (f"{m['assumptions']['shares']['issued_shares']:,}", ["research.md", "README.md"]),
    "h2_daiwa": (f2(m["relay_consistency"]["h2_2026_eps_implied_by_fy2026_minus_official_h1"]["daiwa_20260904"]), ["research.md"]),
    "h2_merrill": (f2(m["relay_consistency"]["h2_2026_eps_implied_by_fy2026_minus_official_h1"]["merrill_20260907"]), ["research.md"]),
    "h2_factset": (f2(m["relay_consistency"]["h2_2026_eps_implied_by_fy2026_minus_official_h1"]["factset_median_20260918"]), ["research.md"]),
    "merrill_h2_rev": (f"{m['relay_consistency']['merrill_fy2026_revenue_residual_h2_twd_thousand']:,.0f}", ["research.md"]),
    "stress_q4_eps": (f2(named["stress_q4_plus30"]["2026Q4"]["parent_eps"]), ["research.md", "story.md", "README.md"]),
    "stress_h2": (f2(named["stress_q4_plus30"]["h2_parent_eps"]), ["research.md"]),
    "stress_window_min": (f2(min(named["stress_q4_plus30"]["window_parent_eps_by_shape"].values())), ["research.md"]),
    "stress_window_max": (f2(max(named["stress_q4_plus30"]["window_parent_eps_by_shape"].values())), ["research.md"]),
    "diluted_ratio": (f"{pt['diluted_reference_sensitivity']['eps_scale_factor']:.6f}", ["research.md"]),
    "diluted_pct": (f"{pt['diluted_reference_sensitivity']['pct_change']:+.4f}%".replace("+", ""), ["research.md", "README.md"]),
    "diluted_shares": (f"{pt['diluted_reference_sensitivity']['diluted_h1_reference_shares']:,}", ["research.md"]),
    "p25_eps": (f2(pct["p25"]), ["research.md"]),
    "p75_eps": (f2(pct["p75"]), ["research.md"]),
}
assert m["grid_rows"] == 540 and pct["count"] == 2700
for r in m["root_challenge_cross_read"]["rows"]:
    fy, sh = r["annual_2027_external_eps"], r["h1_share_assumption"]
    assert r["h1_not_above_h2"] == (sh <= 0.5)
    assert r["nondecreasing_path_from_advisory_q4_exit_exists"] == (sh <= 0.5 and sh * fy >= 2 * 7.36), r
# every multiple must show 0% of grid reaching +40%
for k, v in pt["share_of_grid_x_shapes_reaching_40pct"].items():
    assert v == 0.0, (k, v)

bad = []
for label, (s, files) in expect.items():
    for fn in files:
        if s not in docs[fn]:
            bad.append((label, s, fn))
# cross-doc consistency: PE band must be quoted identically
for fn in docs:
    assert re.search(r"35[–-]78", docs[fn]), fn
    assert "38–78" not in docs[fn] and "38-78" not in docs[fn], fn  # stale PE band from the 432-row grid
if bad:
    for b in bad:
        print("MISSING", *b)
    sys.exit(1)
print(f"PASS {len(expect)} quoted figures bound to model.json across 3 docs; 40% share == 0 within grid; root rows: H1<=H2 and existence flags verified")
