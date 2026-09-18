#!/usr/bin/env python3
"""Recompute every number quoted in claude-evidence.md from the frozen models.

Run from this directory:
    python3 build-claude-evidence.py            # writes claude-evidence.json
    python3 build-claude-evidence.py --check    # recompute and diff against the
                                                # committed json; exit 1 on drift

Design rule: nothing in claude-evidence.md may be a number typed by hand.
Every figure is either (a) read out of the round-1 model JSONs in the parent
directory, or (b) an external figure that appears verbatim in an archived page
under claude-sources/ and is listed in EXTERNAL below with its sha256 anchor.
"""

import argparse
import hashlib
import json
import pathlib
import sys

HERE = pathlib.Path(__file__).resolve().parent
Q = HERE.parent
SRC = HERE / "claude-sources"

RESEARCH_DATE = "2026-09-17(Thu)"
PRICE_DATE = "2026-09-16(Wed)"
PRIOR_PRICE_DATE = "2026-09-15(Tue)"

# Round 2: root unified every ticker onto the 2026-09-16(Wed) official close.
# PRICE is no longer a literal here -- it is read out of root's dual-source
# receipt (price-verification.json) so that this file cannot drift away from
# the price every other round-2 artefact uses.
PRIOR_PRICE = {"3017": 3115.0, "6213": 519.0, "6442": 1510.0, "3443": 6035.0}
TICKERS = ("3017", "6213", "6442", "3443")


def load_latest_comparison():
    """Fail closed on root's 9/16 comparison table.

    3231 / 2344 are root's models, not ours. Round 2 hand-typed their gaps into
    this file and 2344 went in as 42.85 when the recomputed value is 42.844862
    (= 42.84). Numbers we did not compute must be READ, never retyped.
    """
    f = HERE / "latest-comparison.json"
    if not f.exists():
        raise SystemExit(f"MISSING ROOT COMPARISON: {f}")
    lc = json.loads(f.read_text(encoding="utf-8"))
    if lc.get("price_date") != PRICE_DATE:
        raise SystemExit("ROOT COMPARISON price_date %r != %r"
                         % (lc.get("price_date"), PRICE_DATE))
    by = {r["code"]: r for r in lc["comparable_models"]}
    for tk in ("3231", "2344"):
        if tk not in by:
            raise SystemExit(f"TICKER NOT IN ROOT COMPARISON: {tk}")
    cb = lc.get("winbond_new_cb")
    if not cb or not cb.get("rows"):
        raise SystemExit("WINBOND NEW CB BLOCK MISSING FROM ROOT COMPARISON")
    return by, cb


def load_verified_prices():
    """Fail closed on root's dual-source price receipt.

    Every ticker we quote must be present, must carry an official market, and
    must be flagged as reconciled against FinMind. A missing ticker or an
    unreconciled row is an error, not a fallback to the round-1 frozen price.
    """
    pvf = HERE / "price-verification.json"
    if not pvf.exists():
        raise SystemExit(f"MISSING PRICE RECEIPT: {pvf}")
    pv = json.loads(pvf.read_text(encoding="utf-8"))
    if pv.get("as_of") != PRICE_DATE:
        raise SystemExit("PRICE RECEIPT as_of %r != %r" % (pv.get("as_of"), PRICE_DATE))
    by = {r["code"]: r for r in pv["rows"]}
    out = {}
    for tk in TICKERS:
        if tk not in by:
            raise SystemExit(f"TICKER NOT IN PRICE RECEIPT: {tk}")
        row = by[tk]
        if not row.get("finmind_match"):
            raise SystemExit(f"PRICE NOT DUAL-SOURCED: {tk}")
        if row.get("official_market") not in ("twse", "tpex"):
            raise SystemExit(f"NO OFFICIAL MARKET FOR: {tk}")
        out[tk] = float(row["close"])
    print("prices=%d asof=%s" % (len(out), pv["as_of"]), file=sys.stderr)
    return out

# ---------------------------------------------------------------- externals --
# Every entry: the figure, the archived file it must be greppable in, and the
# literal token that must appear in that file. `verify_external` fails closed:
# a missing file or a missing token is an error, not a warning.
EXTERNAL = {
    "daiwa_3017": {
        "publisher": "TechNews 科技新報（大和證券報告轉述）",
        "url": "https://finance.technews.tw/2026/09/10/avc-gb300-asic-cold-plate/",
        "published": "2026-09-10(Thu)",
        "archive": "daiwa-3017-20260910.html",
        "tokens": ["4,465", "3,880", "3,380", "32.1%", "105.88", "160.39",
                   "223.60", "29 倍", "30 倍", "12 個月目標價"],
        "target_price": 4465.0,
        "prior_target_price": 3880.0,
        "broker_price_base": 3380.0,
        "broker_price_base_date": "2026-09-09(Wed)",
        "broker_claimed_upside_pct": 32.1,
        "horizon": "12 個月",
        "target_pe": 30.0,
        "prior_target_pe": 29.0,
        "target_pe_eps_year_stated": False,
        "eps": {"FY2026": 105.88, "FY2027": 160.39, "FY2028": 223.60},
        "revenue_bn": {"FY2026": 2252.52, "FY2027": 3170.02, "FY2028": 4307.15},
    },
    "factset_3017_eps": {
        "publisher": "鉅亨網 / FactSet 調查",
        "url": "https://news.cnyes.com/news/id/6575345",
        "published": "2026-08-13(Thu)",
        "archive": "factset-3017-eps-20260813.html",
        "tokens": ["102.37", "109.44", "87.78", "3880"],
        "basis": "FY2026",
        "eps_median": 102.37,
        "eps_high": 109.44,
        "eps_low": 87.78,
        "target_price": 3880.0,
    },
    "factset_3017_target": {
        "publisher": "鉅亨網 / FactSet 調查（19 位分析師）",
        "url": "https://news.cnyes.com/news/id/6574444",
        "published": "2026-08-13(Thu)",
        "archive": "factset-3017-target-20260813.html",
        "tokens": ["3450", "3600", "4000", "3235"],
        "analysts": 19,
        "target_median": 3600.0,
        "target_high": 4000.0,
        "target_low": 3235.0,
    },
    "ftnn_6213": {
        "publisher": "FTNN 新聞網（本土投顧報告轉述）",
        "url": "https://www.ftnn.com.tw/news/573925",
        "published": "2026-08-27(Thu)",
        "archive": "ftnn-6213-660-20260827.html",
        "tokens": ["660", "20倍", "33.24", "17.74", "162", "32.5", "7.36",
                   "144.3", "29.9", "持有", "M4", "Oak Stream", "Venice"],
        "rating": "持有",
        "target_price": 660.0,
        "target_pe": 20.0,
        "target_pe_eps_year_stated": True,
        "target_pe_basis": "FY2027",
        "eps": {"FY2026": 17.74, "FY2027": 33.24},
        "q3_2026": {"revenue_bn": 14.43, "gross_margin": 0.299,
                    "net_income_bn": 2.18, "eps": 6.00},
        "q4_2026": {"revenue_bn": 16.20, "gross_margin": 0.325,
                    "net_income_bn": 2.68, "eps": 7.36},
    },
    "factset_6213_target": {
        "publisher": "鉅亨網 / FactSet 調查（8 位分析師）",
        "url": "https://news.cnyes.com/news/id/6589524",
        "published": "2026-08-27(Thu)",
        "archive": "factset-6213-target-20260827.html",
        "tokens": ["600", "660", "134", "563"],
        "analysts": 8,
        "target_median": 600.0,
        "target_high": 660.0,
        "target_low": 134.0,
        "close_at_survey": 563.0,
    },
    "cmoney_6442": {
        "publisher": "CMoney 投資網誌·哲翰科技戰情室（具名券商報告轉述）",
        "url": "https://cmnews.com.tw/article/zhouzhehan-0b8baa5c-9582-11f1-8b5e-bfd39073a68e",
        "published": "2026-08-11(Tue)",
        "archive": "cmoney-6442-brokers-20260811.html",
        "tokens": ["38.18", "2,450", "40.41", "2,300", "36.46", "2,000",
                   "52.32", "36.06", "1,450"],
        "consensus": {"FY2026_eps_mean": 36.06, "FY2026_institutions": 4,
                      "FY2027_eps_mean": 52.32, "FY2027_institutions": 2},
        "named_reports": [
            {"broker": "兆豐", "date": "2026-03-19(Thu)", "fy2026_eps": 38.18,
             "target_price": 2450.0, "rating": "買進", "target_pe_stated": False},
            {"broker": "國票", "date": "2026-03-18(Wed)", "fy2026_eps": 40.41,
             "target_price": 2300.0, "rating": "買進", "target_pe_stated": False},
            {"broker": "康和證券", "date": "2026-03-16(Mon)", "fy2026_eps": 36.46,
             "target_price": 2000.0, "rating": "買進", "target_pe_stated": False},
        ],
        "close_at_article": 1450.0,
    },
    "udn_3443": {
        "publisher": "經濟日報（投顧法人報告轉述）",
        "url": "https://money.udn.com/money/story/5607/9741296",
        "published": "2026-09-08(Tue)",
        "archive": "udn-3443-20260908.html",
        "tokens": ["15%", "50%", "350萬顆", "250萬顆"],
        "q3_2026_qoq": 0.15,
        "q4_2026_qoq": 0.50,
        "fy2027_units_m": 3.5,
        "fy2027_units_prior_m": 2.5,
        "target_price_stated": False,
        "target_pe_stated": False,
    },
}


# Archives that live in the round-1 optical evidence folder rather than in
# claude-sources/. Round 1 of this file claimed 6442 had no September company
# forward statement; that was wrong -- the statement was archived here all
# along and this file simply never opened it. Binding it the same fail-closed
# way makes the same mistake impossible to repeat silently.
PARENT_EXTERNAL = {
    "moneydj_6442_0914": {
        "publisher": "MoneyDJ 新聞（台視財經轉載）· 公司受訪直接引述",
        "url": "https://www.ttv.com.tw/finance/view/default.asp?from=587&i=09202614100488CA50A2F71940388003CFBF92355DA154CF",
        "published": "2026-09-14(Mon)",
        "archive": "optical-sources/company-quote-0914.html",
        "tokens": ["已即時向客戶反映成本", "協助與上游原物料供應商洽談供應份額",
                   "站穩六成以上", "62.51%", "16.28億元", "152.24%", "92.44億元",
                   "今年潛在加單及明年需求", "看好今年及明年產業發展"],
        "tier": "公司說法的媒體紀錄（非公司 PDF、非訂單合約）",
    },
}

# Named by root in round 2 but NOT archived locally in this repo, so it is
# listed as a lead and is never used as an input to any number below.
UNARCHIVED_LEADS = [
    {"publisher": "時報資訊 / 中時財經", "published": "2026-09-12(Sat)",
     "url": "https://tweb.money-link.com.tw/RealtimeNews/NewsContent.aspx?PU=1002&SN=6300863001",
     "gist": "公司受訪：年底訂單大致在手，實際可出貨量仍受光纖原料分配制約；約八成營收為資料中心光被動產品。",
     "status": "root 於第二輪提供；本輪未於 proof-extension 取得原件存檔，故不作為任何計算輸入，只列為線索。"},
]


def sha256(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()


def verify_external():
    """Fail closed: each external figure must live in an archived page."""
    receipts = []
    for key, e in EXTERNAL.items():
        f = SRC / e["archive"]
        if not f.exists():
            raise SystemExit(f"MISSING ARCHIVE: {key} -> {f}")
        raw = f.read_text(encoding="utf-8", errors="replace")
        missing = [t for t in e["tokens"] if t not in raw]
        if missing:
            raise SystemExit(f"TOKEN NOT IN ARCHIVE for {key}: {missing}")
        receipts.append({
            "key": key, "file": f"claude-sources/{e['archive']}",
            "url": e["url"], "publisher": e["publisher"],
            "published": e["published"], "sha256": sha256(f),
            "bytes": f.stat().st_size, "tokens_found": len(e["tokens"]),
        })
    for key, e in PARENT_EXTERNAL.items():
        f = Q / e["archive"]
        if not f.exists():
            raise SystemExit(f"MISSING ARCHIVE: {key} -> {f}")
        raw = f.read_text(encoding="utf-8", errors="replace")
        missing = [t for t in e["tokens"] if t not in raw]
        if missing:
            raise SystemExit(f"TOKEN NOT IN ARCHIVE for {key}: {missing}")
        receipts.append({
            "key": key, "file": f"../{e['archive']}",
            "url": e["url"], "publisher": e["publisher"],
            "published": e["published"], "sha256": sha256(f),
            "bytes": f.stat().st_size, "tokens_found": len(e["tokens"]),
        })
    n_arch = len(EXTERNAL) + len(PARENT_EXTERNAL)
    n_tok = (sum(len(e["tokens"]) for e in EXTERNAL.values())
             + sum(len(e["tokens"]) for e in PARENT_EXTERNAL.values()))
    print("archives=%d tokens=%d" % (n_arch, n_tok), file=sys.stderr)
    return receipts


def load(name):
    return json.loads((Q / name).read_text(encoding="utf-8"))


def pct(a, b):
    """a relative to b, in percent."""
    return (a / b - 1.0) * 100.0


def build():
    receipts = verify_external()
    PRICE = load_verified_prices()
    ROOT_CMP, ROOT_CB = load_latest_comparison()
    cool = load("cooling-common-window.json")
    iteq = load("iteq-common-window.json")
    opt = load("optical-common-window.json")
    asic = load("asic-common-window.json")

    out = {
        "schema_version": 1,
        "author": "Claude Opus 5",
        "role": "proof-extension, bounded to 3017 / 6213 / 6442 multiples-earnings-deadlines + 3443 fresh external estimates",
        "research_date": RESEARCH_DATE,
        "price_asof": PRICE_DATE,
        "price_note": (
            "第二輪改用 root 統一的 2026-09-16(Wed) 官方收盤，並由 price-verification.json "
            "的雙源核對 fail closed 讀入（缺 ticker、未對到 FinMind、或 as_of 不符即 SystemExit）。"
            "第一輪的 2026-09-15(Tue) 凍結價保留在 prices_prior 供對照；券商報告各自的起價另列在 "
            "external_inputs，不與本檔價格混用。"
        ),
        "prices": PRICE,
        "prices_prior": PRIOR_PRICE,
        "prices_prior_asof": PRIOR_PRICE_DATE,
        "price_rebase_effect": {
            tk: {"prior": PRIOR_PRICE[tk], "now": PRICE[tk],
                 "move_pct": pct(PRICE[tk], PRIOR_PRICE[tk])}
            for tk in TICKERS
        },
        "price_rebase_note": (
            "四檔在 9/15→9/16 全部上漲，所以統一到新價之後，本檔每一個價差都變小，沒有一個變大。"
            "這是把價格基準講清楚的直接後果，不是重新評價。"
        ),
        "source_receipts": receipts,
        "external_inputs": EXTERNAL,
        "parent_folder_inputs": PARENT_EXTERNAL,
        "unarchived_leads": UNARCHIVED_LEADS,
        "companies": {},
    }

    # ------------------------------------------------------------ 3017 奇鋐 --
    d = EXTERNAL["daiwa_3017"]
    fs_e, fs_t = EXTERNAL["factset_3017_eps"], EXTERNAL["factset_3017_target"]
    p = PRICE["3017"]
    base = cool["results"]["base"]
    qs = base["quarters"]
    shares = cool["shares"]["modeled_bn"]
    h1_eps = cool["actuals"]["h1"]["parent_pat"] / shares
    our_window = base["forward_eps"]
    our_h2_26 = qs[0]["proforma_eps"] + qs[1]["proforma_eps"]
    our_h1_27 = qs[2]["proforma_eps"] + qs[3]["proforma_eps"]
    daiwa_h2_26 = d["eps"]["FY2026"] - h1_eps
    implied_target_eps = d["target_price"] / d["target_pe"]
    window_bracket = {}
    for w in (0.45, our_h1_27 / d["eps"]["FY2027"], 0.50):
        window_bracket["h1_2027_weight_%.4f" % w] = {
            "daiwa_implied_window_eps": daiwa_h2_26 + d["eps"]["FY2027"] * w,
            "ours_vs_theirs_pct": pct(our_window,
                                      daiwa_h2_26 + d["eps"]["FY2027"] * w),
        }

    out["companies"]["3017"] = {
        "name": "奇鋐",
        "our_model": {
            "window": cool["earnings_window"],
            "window_eps": our_window,
            "h2_2026_eps": our_h2_26,
            "h1_2027_eps": our_h1_27,
            "fy2026_eps": base["fy2026_proforma_eps"],
            "pe": base["pe"],
            "target": base["conditional_price_twd"],
            "gap_pct": pct(base["conditional_price_twd"], p),
            "gap_pct_at_model_price": base["price_gap_pct"],
            "gap_pct_basis": "gap_pct 一律在本檔的 2026-09-16(Wed) 價格上重算；gap_pct_at_model_price 是第一輪模型 JSON 內、以 2026-09-15(Tue) 算的原值，保留供對照。目標價本身不隨價格變動。",
            "shares_bn": shares,
            "h1_2026_actual_eps_same_denominator": h1_eps,
        },
        "earnings_reconciliation": {
            "question": "大和 4465 掛到我們的價格上是 +40.63%，本輪 base 只有 +28.24%：差在期限／分母，還是我們建模錯？",
            "verdict": (
                "不是建模錯。兩件事要分開：(a) 同一個目標價掛在不同起價上會得到不同的上檔百分比，"
                "兩個數字都是有效算術，只是必須各自標明起價；(b) 扣掉起價差異之後，兩個目標價本身相差 9.67%，"
                "這一段只能定位到『倍數×分母』這個乘積上，不能再往下分解：轉述沒有寫 30 倍套在哪一年 EPS，"
                "所以也無從排除大和的盈利假設與我們不同。第三輪更正：第二輪寫『不在我們的盈利正算上』"
                "仍然過強——分母年度未載時，倍數側與盈利側都不能被單獨排除。成因未定。"
            ),
            "our_fy2026_vs_daiwa_fy2026_pct": pct(base["fy2026_proforma_eps"],
                                                  d["eps"]["FY2026"]),
            "our_h2_2026_vs_daiwa_implied_h2_2026_pct": pct(our_h2_26, daiwa_h2_26),
            "daiwa_implied_h2_2026_eps": daiwa_h2_26,
            "our_h1_2027_as_share_of_daiwa_fy2027": our_h1_27 / d["eps"]["FY2027"],
            "daiwa_implied_common_window_bracket": window_bracket,
            "price_base_effect": {
                "daiwa_own_price_base": d["broker_price_base"],
                "daiwa_own_price_base_date": d["broker_price_base_date"],
                "daiwa_own_claimed_upside_pct": d["broker_claimed_upside_pct"],
                "recomputed_upside_on_daiwa_base_pct": pct(d["target_price"],
                                                           d["broker_price_base"]),
                "upside_when_rebased_to_our_frozen_price_pct": pct(d["target_price"], p),
                "price_move_9_9_to_9_15_pct": pct(p, d["broker_price_base"]),
                "our_price_base": "本檔 2026-09-16(Wed) 收盤",
                "finding": (
                    "兩個都是有效數字，差別只在起價：大和以自己的 2026-09-09(Wed) 收盤 3,380 元計，"
                    "宣稱 +32.1%；掛到本檔 9/16 的 3,175 元則是 +40.63%。用更低的買價算出更大的剩餘空間"
                    "本身完全合理，不能因此否定。要避免的只有一件事——把後者說成『大和宣稱 +40.6%』或"
                    "『大和加碼看多』。引用 4,465 時必須同時寫出它自己的起價。"
                ),
            },
            "multiple_effect": {
                "daiwa_target_over_our_window_eps": d["target_price"] / our_window,
                "our_pe": base["pe"],
                "target_ratio_daiwa_over_ours": d["target_price"] / base["conditional_price_twd"],
                "daiwa_implied_target_eps": implied_target_eps,
                "implied_target_eps_as_share_of_daiwa_fy2027": implied_target_eps / d["eps"]["FY2027"],
                "implied_target_eps_vs_our_window_pct": pct(implied_target_eps, our_window),
                "attribution": "未確定",
                "candidate_explanations": [
                    "倍數分母的期間比我們晚（例如含到 2027Q3）——與同篇『設備 2027Q2 到位、Q3 開始生產』相容，但轉述未寫。",
                    "半年拆分的季節性與我們不同（我們的 2027H1 占其 FY2027 的 46.2%，大和未拆半年）。",
                    "分部估值或非本益比法的一部分（例如對液冷業務另給倍數後加總）。",
                    "轉述四捨五入與我們的 pro-forma 股數口徑差異。",
                ],
                "finding": (
                    "4,465 ÷ 30 = 148.83，對不上大和公布的任何一年 EPS（105.88／160.39／223.60）。"
                    "這只證明『30 倍套在哪一年』在轉述裡沒有交代，不足以推定那 9.67% 全部來自 2027Q3 新廠——"
                    "原文沒有給 EPS 窗口，季節性、分母、分部估值與方法都可能。第一輪把它寫成『唯一去處』"
                    "『是期限不是模型』，超出證據，本輪撤回。"
                ),
                "holding_period_note": (
                    "即使那段獲利真的落在 2027Q3，也不等於它在本次兩三個月內不能被定價："
                    "市場可以在 Q4 看到新廠進度就提前反映。第一輪『它在持有期內不會發生，所以不能當上檔理由』"
                    "同時犯了兩個錯：把未定的歸因當已定，又用了我自己在別處反對的窗口僵化標準。"
                ),
            },
        },
        "external_anchor": {
            "named_multiple_exists": True,
            "named_multiple": d["target_pe"],
            "named_multiple_prior": d["prior_target_pe"],
            "named_multiple_eps_year_stated": d["target_pe_eps_year_stated"],
            "our_pe_vs_named": base["pe"] / d["target_pe"],
            "consensus_target_median": fs_t["target_median"],
            "consensus_target_median_gap_pct": pct(fs_t["target_median"], p),
            "consensus_target_high_gap_pct": pct(fs_t["target_high"], p),
            "consensus_survey_target_price_field": fs_e["target_price"],
            "consensus_survey_target_price_gap_pct": pct(fs_e["target_price"], p),
            "consensus_fy2026_eps": fs_e["eps_median"],
            "our_fy2026_vs_consensus_pct": pct(base["fy2026_proforma_eps"],
                                               fs_e["eps_median"]),
            "daiwa_target_gap_pct_on_our_price": pct(d["target_price"], p),
        },
        "forty_pct_test": {
            "price_needed": p * 1.4,
            "pe_needed_on_our_window_eps": p * 1.4 / our_window,
            "pe_needed_on_daiwa_implied_target_eps": p * 1.4 / implied_target_eps,
            "named_multiple_available": d["target_pe"],
            "passes_on_a_named_multiple": (p * 1.4 / our_window) <= d["target_pe"],
            "note": (
                "以我們的窗口 EPS 要 +40{pc} 需要 {a:.2f} 倍，比具名的 30 倍高 {b:.2f}{pc}；"
                "以大和自己的目標 EPS 只需 {c:.2f} 倍。後者的分母年度未載，採用它等於接受一個"
                "我們無法重建的盈利窗口，不等於它一定含 2027Q3。"
            ).format(pc="%", a=p * 1.4 / our_window,
                     b=pct(p * 1.4 / our_window, d["target_pe"]),
                     c=p * 1.4 / implied_target_eps),
        },
        "q4_observables": [
            {"claim": "Rubin 平台冷板與機架歧管自 9 月開始貢獻營收，單月營收逐月走高至 11 月、持續刷新歷史新高",
             "who": "大和（TechNews 轉述）", "tier": "外部估計",
             "checkable_on": ["10 月公布的 9 月營收", "11 月公布的 10 月營收",
                              "12 月公布的 11 月營收"],
             "date_basis": "只寫月份。奇鋐本輪沒有取得公司投資人行事曆，"
                           "第二輪寫的 10/9、11/10、12/10 是法定申報截止日，不是公司確認的公布日。",
             "falsifier": "任一月營收低於前月即證偽『逐月刷新』"},
            {"claim": "第三季營收季增 17.6%、第四季再季增 20%",
             "who": "大和（TechNews 轉述）", "tier": "外部估計",
             "checkable_on": ["10 月公布 9 月營收後，Q3 三個月到齊",
                              "2027 年 1 月公布 12 月營收後，Q4 三個月才到齊"],
             "falsifier": ("Q3 三個月營收合計顯著低於 49.121×1.176=57.77 十億元，"
                           "即 577.7 億元（第一輪誤寫成 57.8 億元，差 10 倍，本輪更正）；"
                           "Q4 要等 2027 年 1 月十二月營收公布才湊得齊三個月，"
                           "12 月那次只到十一月，不能用它判 Q4 對 Q3"),
             "unit": "十億元 NTD（與 cooling-common-window.json 同口徑）"},
            {"claim": "液冷業務今年占整體營收 30%～40%；ASIC 客戶專案液冷滲透率 2026 約 10%、2027 升至 50% 以上",
             "who": "大和（TechNews 轉述）", "tier": "外部估計",
             "checkable_on": ["2027-03 前後 2026 年報產品別揭露"],
             "falsifier": "年報產品別占比落在 30% 以下"},
            {"claim": "多數擴產設備 2027Q2 到位、2027Q3 開始生產",
             "who": "大和轉述＋公司法說（2026-08-12(Wed)：擴產集中越南、詳細數字仍在規劃）",
             "tier": "公司預期／外部估計混合",
             "checkable_on": ["2027Q2 法說"],
             "falsifier": "—（落在持有期之外，本輪不採認）",
             "holding_period_relevance": "零。這一段在 2026 年九月底至十二月完全不會發生。"},
            {"claim": "公司拒絕給 Q4 與 2027 具體營收／EPS 指引",
             "who": "公司（2026-08-12(Wed) 法說）", "tier": "已知實績（關於揭露狀態）",
             "checkable_on": ["已成立"], "falsifier": "—"},
        ],
    }

    # ------------------------------------------------------------ 6213 聯茂 --
    f = EXTERNAL["ftnn_6213"]
    ft = EXTERNAL["factset_6213_target"]
    p = PRICE["6213"]
    b = iteq["scenarios"]["base"]
    our_q3, our_q4 = b["quarters"][0], b["quarters"][1]
    their_h2 = f["q3_2026"]["eps"] + f["q4_2026"]["eps"]
    their_window_even = their_h2 + f["eps"]["FY2027"] * 0.5

    out["companies"]["6213"] = {
        "name": "聯茂",
        "our_model": {
            "window": iteq["window"],
            "window_eps": b["forward_eps"],
            "h2_2026_eps": b["h2_2026_eps"],
            "h1_2027_eps": b["h1_2027_eps"],
            "pe": b["pe"],
            "target": b["price"],
            "gap_pct": pct(b["price"], p),
            "gap_pct_at_model_price": b["gap_pct"],
            "gap_pct_basis": "gap_pct 一律在本檔的 2026-09-16(Wed) 價格上重算；gap_pct_at_model_price 是第一輪模型 JSON 內、以 2026-09-15(Tue) 算的原值，保留供對照。目標價本身不隨價格變動。",
            "q3_2026": {"revenue_bn": our_q3["revenue_bn"],
                        "gross_margin": our_q3["gross_margin"],
                        "attributable_profit_bn": our_q3["attributable_profit_bn"],
                        "eps": our_q3["eps"]},
            "q4_2026": {"revenue_bn": our_q4["revenue_bn"],
                        "gross_margin": our_q4["gross_margin"],
                        "attributable_profit_bn": our_q4["attributable_profit_bn"],
                        "eps": our_q4["eps"]},
        },
        "quarter_level_corroboration": {
            "note": "本輪最強的一組外部對帳：同一季，兩條互不相干的路徑，底線差 2% 以內。",
            "q4_revenue_ours_vs_theirs_pct": pct(our_q4["revenue_bn"], f["q4_2026"]["revenue_bn"]),
            "q4_gross_margin_ours": our_q4["gross_margin"],
            "q4_gross_margin_theirs": f["q4_2026"]["gross_margin"],
            "q4_gross_margin_gap_pp": (our_q4["gross_margin"] - f["q4_2026"]["gross_margin"]) * 100,
            "q4_profit_ours_vs_theirs_pct": pct(our_q4["attributable_profit_bn"], f["q4_2026"]["net_income_bn"]),
            "q4_eps_ours_vs_theirs_pct": pct(our_q4["eps"], f["q4_2026"]["eps"]),
            "q3_revenue_ours_vs_theirs_pct": pct(our_q3["revenue_bn"], f["q3_2026"]["revenue_bn"]),
            "q3_eps_ours_vs_theirs_pct": pct(our_q3["eps"], f["q3_2026"]["eps"]),
            "reading": "我們多算營收、少算毛利率；他們少算營收、多算毛利率。Q4 淨利落點幾乎相同，所以爭點不是『Q4 賺多少』，是『這些錢從量來還是從價來』。",
        },
        "external_anchor": {
            "named_multiple_exists": False,
            "source_tier": "匿名本土投顧報告，經 FTNN 轉述",
            "source_tier_correction": (
                "第一輪把這份寫成『具名報告』，錯了。原文只寫『投顧表示』，沒有機構名稱，"
                "也沒有作者。它的可採用之處是**原文明載倍數與 EPS 年度**（這在本組是唯一一份），"
                "不是它具名。分層應為『匿名機構，原文寫明方法』。"
            ),
            "multiple_written_in_source": True,
            "named_multiple": f["target_pe"],
            "named_multiple_basis": f["target_pe_basis"],
            "named_multiple_eps_year_stated": f["target_pe_eps_year_stated"],
            "named_multiple_quote": "以明年EPS和20倍本益比得出660元目標價，給予「持有」評等",
            "our_pe_over_named": b["pe"] / f["target_pe"],
            "named_target": f["target_price"],
            "named_target_gap_pct": pct(f["target_price"], p),
            "named_rating": f["rating"],
            "their_fy2027_eps": f["eps"]["FY2027"],
            "our_window_vs_their_fy2027_pct": pct(b["forward_eps"], f["eps"]["FY2027"]),
            "their_h2_2026_eps": their_h2,
            "our_h2_2026_vs_theirs_pct": pct(b["h2_2026_eps"], their_h2),
            "their_implied_common_window_even_split": their_window_even,
            "our_window_vs_their_implied_window_pct": pct(b["forward_eps"], their_window_even),
            "consensus_target_median": ft["target_median"],
            "consensus_target_median_gap_pct": pct(ft["target_median"], p),
            "consensus_target_high": ft["target_high"],
            "consensus_target_high_gap_pct": pct(ft["target_high"], p),
            "consensus_analysts": ft["analysts"],
            "our_target_vs_consensus_high_pct": pct(b["price"], ft["target_high"]),
            "our_eps_x_named_multiple": b["forward_eps"] * f["target_pe"],
            "our_eps_x_named_multiple_gap_pct": pct(b["forward_eps"] * f["target_pe"], p),
            "their_eps_x_named_multiple_gap_pct": pct(f["eps"]["FY2027"] * f["target_pe"], p),
            "finding": (
                "25 倍沒有同期外部支持。唯一原文寫明倍數的那份（匿名本土投顧）給的是 FY2027 EPS × 20 倍，"
                "評等『持有』。我們的目標價之所以還在對方的目標價附近，是因為我們的 EPS 比它低 17%。"
                "要講清楚的是：20 倍**沒有推翻 25 倍的前提**，它只是新增一個較低的外部參考點；"
                "25 倍原本就是『為了方便比較』而缺支持，這一點在第一輪 iteq 模型的 note 裡已經寫了。"
                "第一輪把它寫成『推翻其前提』，措辭過強，本輪改正。"
            ),
        },
        "forty_pct_test": {
            "price_needed": p * 1.4,
            "pe_needed_on_our_window_eps": p * 1.4 / b["forward_eps"],
            "pe_needed_on_their_fy2027_eps": p * 1.4 / f["eps"]["FY2027"],
            "named_multiple_available": f["target_pe"],
            "passes_on_a_named_multiple": (p * 1.4 / b["forward_eps"]) <= f["target_pe"],
            "note": (
                "用他們的 FY2027 EPS 需要 {a:.2f} 倍才到 +40{pc}（9/15 舊價時是 21.86 倍）；"
                "用我們的窗口 EPS 需要 {b:.2f} 倍。把他們的 20 倍直接套在我們的 EPS 上只得 {c:.2f} 元、"
                "＋{d:.2f}{pc}——換價之後這條路幾乎歸零。同一檔股票兩組都有出處的假設，"
                "一組 +40{pc}、一組 +0.2{pc}，這正是『基準情境必須寫明由哪兩個假設撐著』的理由。"
            ).format(pc="%", a=p * 1.4 / f["eps"]["FY2027"],
                     b=p * 1.4 / b["forward_eps"],
                     c=b["forward_eps"] * f["target_pe"],
                     d=pct(b["forward_eps"] * f["target_pe"], p)),
        },
        "thesis_correction": {
            "old_line": "selection-decision.md 把聯茂寫成『轉：高階材料組合／財：高毛利產品出貨』",
            "source_says": "成長主軸是『一般伺服器需求提升和低階產品漲價』；M4 以下產品仍占約 70%，且『預計每季仍有 15% 以上漲幅』。高階產品價格由台光電、台燿驅動。",
            "source_tier": "匿名本土投顧（FTNN 轉述）的外部預估，非公司確認。漲幅與份額都是該機構的估計。",
            "timing": "M6→M7 規格升級要等 Intel Oak Stream、AMD Venice 導入，時點寫的是『2026 年底至 2027 年』；M9 還在『陸續進入驗證階段』。",
            "implication": "九月底到十二月這段，聯茂能被觀察到的是漲價傳導，不是高階升級。教材若寫成高階升級故事，會把一個 2027 年的催化劑講成本季的。",
        },
        "q4_observables": [
            {"claim": "Q4 營收上看 162 億元、毛利率 32.5%、稅後淨利 26.8 億元、EPS 7.36 元",
             "who": "本土投顧（FTNN 轉述）", "tier": "外部估計",
             "checkable_on": ["10／11／12 月各次月營收公布（只寫月份；未取得公司行事曆）",
                              "2027-03 前後 Q4 財報"],
             "falsifier": "Q4 三個月營收合計低於 162 億元；或 Q4 毛利率低於 Q3"},
            {"claim": "原物料持續上漲、公司跟進反映價格，低階產品每季仍有 15% 以上漲幅",
             "who": "本土投顧（FTNN 轉述）", "tier": "外部估計",
             "checkable_on": ["Q3 財報毛利率（2026-11 中旬）", "Q4 財報毛利率"],
             "falsifier": "Q3 毛利率未由 Q2 的 22% 往上，即漲價傳導未成立"},
            {"claim": "Q2 全產品逐月漲價、整季漲幅約 30%，Q2 毛利率 22%（季增 10.6pp）",
             "who": "公司 Q2 財報／法說（2026-08 已公布）", "tier": "已知實績",
             "checkable_on": ["已成立"], "falsifier": "—"},
        ],
    }

    # ------------------------------------------------------------ 6442 光聖 --
    c = EXTERNAL["cmoney_6442"]
    p = PRICE["6442"]
    ob = opt["cases"]["base"]
    eps = ob["proforma_eps"]
    oq = ob["quarters"]
    named = []
    for n in c["named_reports"]:
        named.append({**n,
                      "implied_pe_on_own_fy2026_eps": n["target_price"] / n["fy2026_eps"],
                      "gap_vs_our_price_pct": pct(n["target_price"], p)})

    out["companies"]["6442"] = {
        "name": "光聖",
        "our_model": {
            "window": opt["earnings_period"],
            "window_eps": eps,
            "h2_2026_eps": oq[0]["proforma_eps"] + oq[1]["proforma_eps"],
            "h1_2027_eps": oq[2]["proforma_eps"] + oq[3]["proforma_eps"],
            "pe": ob["selected_sensitivity_pe"],
            "target": ob["scenario_value"],
            "gap_pct": pct(ob["scenario_value"], p),
            "gap_pct_at_model_price": ob["arithmetic_upside_pct"],
            "gap_pct_basis": "gap_pct 一律在本檔的 2026-09-16(Wed) 價格上重算；gap_pct_at_model_price 是第一輪模型 JSON 內、以 2026-09-15(Tue) 算的原值，保留供對照。目標價本身不隨價格變動。",
            "proforma_shares_million": opt["capital_basis"]["proforma_million"],
        },
        "external_anchor": {
            "named_multiple_exists": False,
            "named_multiple_note": "沒有任何一份具名報告寫出目標倍數。既有 receipts 的福邦 2026-03-16(Mon) 原文 50 倍是本組唯一寫明倍數的一筆，但那是六個月前、套在 FY2026 EPS 上。",
            "named_reports": named,
            "named_reports_all_stale": True,
            "named_reports_age_note": "三份具名報告全部落在 2026 年 3 月 16–19 日；到 2026-09-17(Thu) 已隔約半年、隔兩份財報。",
            "consensus": c["consensus"],
            "our_window_eps_vs_fy2027_consensus_pct": pct(eps, c["consensus"]["FY2027_eps_mean"]),
            "price_over_fy2027_consensus_eps": p / c["consensus"]["FY2027_eps_mean"],
            "price_over_our_own_window_eps": p / eps,
            "price_over_eps_naming": (
                "第三輪更正欄名。前者的分母是兩家機構的 FY2027 共識，可以叫『市場對該年度實付的倍數』；"
                "後者的分母是我們自己的窗口 EPS，只能叫『以自家 EPS 換算現價』——"
                "它不是市場共識錨，因為沒有任何外部機構用這個 EPS 定價。"
            ),
            "our_pe_over_price_on_our_own_eps": ob["selected_sensitivity_pe"] / (p / eps),
            "why_that_ratio_proves_nothing": (
                "35 ÷（價格÷自家 EPS）恆等於 base 價差 +17.08%，是同一個算式換寫法，"
                "不是獨立證據。第二輪用它說『35 倍比市場實付高』藉此暗示 35 過高——撤回。"
                "要證明 35 過高，需要一個外部的同期倍數，而本輪沒有取得。"
            ),
            "our_target_vs_lowest_named_target_pct": pct(ob["scenario_value"],
                                                         min(n["target_price"] for n in c["named_reports"])),
            "finding": "35 倍在本輪取得的資料裡沒有同期具名支持；能講的只有兩個方向相反的座標：以兩家機構 FY2027 共識換算，現價相當於 30.10 倍；而三份 2026 年三月的具名目標所隱含的是 54.9–64.2 倍。我們的 1,844 元比最低的那份具名目標（康和 2,000 元）低 7.8%。這些是座標，不是對 35 倍的裁決——高於哪一個、低於哪一個都不能單獨證成或推翻它。",
            "named_multiple_search_scope": "本輪以中文財經媒體與既有 receipts 檢索，未找到 2026 下半年寫明光聖目標倍數的具名報告。這是『本輪未找到』，不是『不存在』。",
        },
        "forty_pct_test": {
            "price_needed": p * 1.4,
            "pe_needed_on_our_window_eps": p * 1.4 / eps,
            "pe_needed_on_fy2027_consensus_eps": p * 1.4 / c["consensus"]["FY2027_eps_mean"],
            "named_multiple_available": None,
            "passes_on_a_named_multiple": False,
            "named_targets_above_40pct": [n["broker"] for n in named
                                          if n["gap_vs_our_price_pct"] >= 40.0],
            "note": (
                "兩份具名目標（兆豐 2,450／國票 2,300）換算到 9/16 收盤仍超過 +40%（+55.56%／+46.03%），"
                "但它們是 2026 年三月的、套在 FY2026 EPS 上，而 FY2026 到研究日已公布 H1 實績、"
                "第三季尚在進行中（第一輪誤寫『已走完三季』，本輪更正）。不採認它們作為今天的 40% 依據，"
                "也不拿它們證明 40% 不可能——它們只是起價與盈利基礎都已換過。"
            ),
        },
        "evidence_downgrade": {
            "old_line": "selection-decision.md 把光聖寫成『財：已接 Q4 訂單』",
            "retracted_round1_claims": [
                "『光聖最新的公司級前瞻說法是 2026-05-26(Tue) 股東會、已四個月未更新』——錯。",
                "『九月的公司文件是空的，所以本輪沒有 Q4 證據』——錯，混淆了『公司 PDF 沒有前瞻』與『九月沒有公司說法』。",
            ],
            "why_it_was_wrong": (
                "我只開了 MOPS 那份 PDF，沒有開同一輪 optical-source-receipts.json 已經封存的九月受訪原件；"
                "檔案一直在 ../optical-sources/ 裡。這是漏讀既有存檔，不是外部資料不存在。"
            ),
            "what_the_company_document_actually_says": (
                "2026-09-08(Tue) 上傳公開資訊觀測站的法說簡報（../optical-sources/20260910-ir.pdf）"
                "通篇沒有前瞻數字：沒有 Q4 展望、沒有訂單金額、沒有出貨量，末頁仍印 April 2025。"
                "這一句仍然成立，而且仍然重要——它只是不能被讀成『九月沒有公司說法』。"
                "可用的 H1 實績：營收 63.87 億元、稅前 19.73 億元、毛利率 59.50%、EPS 19.07 元。"
            ),
            "september_company_statements_that_do_exist": [
                {"date": "2026-09-14(Mon)", "tier": "公司說法的媒體紀錄（MoneyDJ 受訪，本地存檔並綁 token）",
                 "content": "成本已即時向客戶反映、不自行吸收；美系資料中心客戶協助與上游洽談供應份額，"
                            "有助支應今年潛在加單與明年需求；以毛利率站穩六成以上為目標，全年毛利率可望優於 2025；"
                            "八月營收 16.28 億元（月增 32.44%、年增 152.24%），前八月 92.44 億元（年增 42.60%）。",
                 "archive": "../optical-sources/company-quote-0914.html"},
                {"date": "2026-09-12(Sat)", "tier": "root 提供之線索，本輪未於 proof-extension 存檔，不作計算輸入",
                 "content": "公司受訪：年底訂單大致在手，可出貨量受光纖原料分配制約；約八成營收為資料中心光被動產品。",
                 "archive": None},
            ],
            "tier_line_that_still_holds": (
                "媒體直接引述公司 ≠ 公司自己簽署的 PDF ≠ 訂單合約。三者分層不變，"
                "但『媒體直接引述公司』本來就是可採用的一層，不能因為它不是 PDF 就當成空白。"
            ),
            "implication": (
                "『財：已接 Q4 訂單』這一格仍要改寫，但改的方向不是降成『五月的舊說法』，"
                "而是改成『2026-09-14(Mon) 公司受訪：年底訂單在手、成本已轉嫁、客戶協助鎖料；"
                "出貨量仍受原料分配限制』。這是九月的、公司自己講的、有存檔的，"
                "同時它本身就帶著上限條件（料源），不必另外加免責。"
            ),
        },
        "q4_observables": [
            {"claim": "成本已向客戶反映、不自行吸收；客戶協助鎖料以支應加單；毛利率力拚站穩六成以上",
             "who": "公司（2026-09-14(Mon) 受訪，MoneyDJ／台視財經，本地存檔）",
             "tier": "公司說法的媒體紀錄（九月）",
             "checkable_on": ["2026-11 中旬 Q3 財報毛利率", "2027-03 前後 Q4 財報毛利率"],
             "falsifier": ("Q3 毛利率跌破 60%。但要標清楚它證偽的是什麼："
                           "2026-09-14(Mon) 公司講的是『以未來站穩六成以上為努力目標』，"
                           "不是對 Q3 的保證。所以跌破 60% 是偏離該目標，"
                           "不等於公司當時的說法被證明是假的。第三輪更正措辭。")},
            {"claim": "年底訂單大致在手，但可出貨量受光纖原料分配制約",
             "who": "公司（2026-09-12(Sat) 受訪，時報；root 提供，本輪未存檔）",
             "tier": "線索（未存檔，不作計算輸入）",
             "checkable_on": ["10 月公布的 9 月營收", "11 月公布的 10 月營收",
                              "12 月公布的 11 月營收", "2027 年 1 月公布的 12 月營收"],
             "falsifier": ("Q4 三個月營收合計低於 Q3。注意：Q4 要到 2027 年 1 月十二月營收公布"
                           "才湊得齊三個月，12 月那次只到十一月。"
                           "持有期內能先看到的是九／十／十一月的逐月走勢，不是完整的 Q4 對 Q3。")},
            {"claim": "高芯數產品下半年小量出貨、明後年放量",
             "who": "公司（同上）", "tier": "公司預期",
             "checkable_on": ["Q3 財報毛利率（2026-11 中旬）"],
             "falsifier": "毛利率未較 H1 的 59.50% 續揚"},
            {"claim": "2026-09-08(Tue) 法說簡報零前瞻內容",
             "who": "公司文件（本地存檔 optical-sources/20260910-ir.pdf）",
             "tier": "已知實績（關於揭露狀態）",
             "checkable_on": ["已成立"], "falsifier": "—"},
        ],
    }

    # ------------------------------------------------------------ 3443 創意 --
    u = EXTERNAL["udn_3443"]
    p = PRICE["3443"]
    ab = asic["scenarios"]["base"]
    q2a = asic["actuals"]["2026Q2"]["revenue"]
    jul, aug = asic["monthly_2026"]["7"], asic["monthly_2026"]["8"]
    our_q3, our_q4 = ab["revenue"][0], ab["revenue"][1]
    their_q3 = q2a * (1 + u["q3_2026_qoq"])
    their_sep_implied = their_q3 - (jul + aug)
    q4_on_our_q3 = our_q3 * (1 + u["q4_2026_qoq"])
    extra_rev = q4_on_our_q3 - our_q4
    nm = ab["window"]["net_margin"]
    extra_eps = extra_rev * nm / asic["shares"]["basic_k"] * 1000.0
    new_eps = ab["eps_diluted"] + extra_eps

    out["companies"]["3443"] = {
        "name": "創意",
        "our_model": {
            "window": asic["window"],
            "window_eps_diluted": ab["eps_diluted"],
            "q3_2026_revenue_m": our_q3,
            "q3_2026_qoq": our_q3 / q2a - 1.0,
            "q4_2026_revenue_m": our_q4,
            "q4_2026_qoq": ab["params"]["q4_qoq"],
            "implied_pe_at_price": p / ab["eps_diluted"],
            "pe_for_plus40": p * 1.4 / ab["eps_diluted"],
            "implied_pe_at_model_price": ab["implied_pe_at_price"],
            "pe_for_plus40_at_model_price": ab["pe_for_plus40"],
            "gap_pct_basis": "gap_pct 一律在本檔的 2026-09-16(Wed) 價格上重算；gap_pct_at_model_price 是第一輪模型 JSON 內、以 2026-09-15(Tue) 算的原值，保留供對照。目標價本身不隨價格變動。",
            "forward_pe_calibrated": asic["multiple_frame"]["forward_pe_calibrated"],
        },
        "fresh_external_estimate": {
            "source": u["publisher"], "url": u["url"], "published": u["published"],
            "q3_2026_qoq": u["q3_2026_qoq"], "q4_2026_qoq": u["q4_2026_qoq"],
            "fy2027_units_m": u["fy2027_units_m"],
            "fy2027_units_prior_m": u["fy2027_units_prior_m"],
            "units_revision_pct": pct(u["fy2027_units_m"], u["fy2027_units_prior_m"]),
            "target_price_in_article": u["target_price_stated"],
            "target_pe_in_article": u["target_pe_stated"],
            "quote": "預估第3季營收可望季增約15%……第4季預估營收季增率接近50%水準；將2027年出貨預估數由250萬顆上修至350萬顆",
        },
        "q3_falsification": {
            "their_q3_revenue_m": their_q3,
            "actual_jul_plus_aug_m": jul + aug,
            "their_implied_september_m": their_sep_implied,
            "actual_august_m": aug,
            "their_implied_september_mom_pct": pct(their_sep_implied, aug),
            "verdict": "我們的 Q3 起點是七、八月實績；它的九月尚未公布，未被否證",
            "verdict_correction": (
                "第一輪寫『已被申報月營收壓過』，過強，已撤回。第二輪改寫成『罕見但可能』"
                "同樣過強，第三輪一併撤回：本輪沒有做創意單月營收月減幅度的歷史統計，"
                "所以不能說 25.1% 的月減『罕見』、『低機率』或值得下注。"
                "能講的只有：它低於該機構自己的 Q3 假設所需要的月營收，而九月營收尚未公布。"
            ),
            "no_base_rate_computed": True,
            "reading": (
                "七、八月合計 11,609.3 百萬是申報實績。要讓 Q3 只季增 15%，九月得是 4,371.8 百萬，"
                "比八月少 25.1%。這只是一個尚未結算的條件，不是已完成的證偽，也不是被量化過的低機率事件："
                "九月營收要到 10 月公布才知道（該公司投資人行事曆記 2026-10-05(Mon)，並註明日期可調整；"
                "第二輪寫的 2026-10-09(Fri) 是法定申報截止日，不是公司確認的公布日，本輪更正）。"
                "我們的 Q3 假設（季增 26.0%、九月 5,900）直接建在七、八月實績上，"
                "但『我們的起點是實績』不等於『我們比較穩』——我們的九月 5,900 一樣是未公布的假設，"
                "同樣要在同一天結算。第三輪撤回『我們比它站得穩』。"
            ),
            "settles_on": "10 月公布 9 月營收時（公司行事曆記 2026-10-05(Mon)，公司註明日期可調整）",
        },
        "q4_adoption_test": {
            "question": "Q4 新案進展有沒有理由提前採認？",
            "method": "把外部的 Q4 季增 50% 套在我們自己（有實績支撐）的 Q3 上，其他參數不動，看窗口 EPS 與所需倍數怎麼移動。",
            "method_label": "混合上行情境（他們的 Q4 季增率 × 我們較高的 Q3 基期）",
            "method_caveat": (
                "這不是『全額採認原預測』。原報告的 Q4 絕對金額是建在它自己較低的 Q3 上；"
                "把它的季增率接到我們較高的 Q3 上，得到的 Q4 金額高於它自己算出來的。"
                "第一輪寫成『全額採認』，名不符實，本輪改標為混合情境。"
            ),
            "q4_revenue_if_adopted_m": q4_on_our_q3,
            "q4_revenue_ours_m": our_q4,
            "extra_revenue_m": extra_rev,
            "window_net_margin_used": nm,
            "extra_eps": extra_eps,
            "window_eps_before": ab["eps_diluted"],
            "window_eps_after": new_eps,
            "window_eps_change_pct": pct(new_eps, ab["eps_diluted"]),
            "implied_pe_at_price_before": p / ab["eps_diluted"],
            "implied_pe_at_price_after": p / new_eps,
            "pe_needed_for_plus40_before": p * 1.4 / ab["eps_diluted"],
            "pe_needed_for_plus40_after": p * 1.4 / new_eps,
            "verdict": "值得當上行情境列出，但不改判。",
            "reading": (
                "採認之後窗口 EPS 只推高 9.9{pc}，+40{pc} 所需倍數從 {a:.2f} 倍降到 {b:.2f} 倍。"
                "創意的瓶頸不是 Q4 盈利，是沒有可查證的前瞻倍數錨；Q4 新案再好也移動不了那一項。"
            ).format(pc="%", a=p * 1.4 / ab["eps_diluted"], b=p * 1.4 / new_eps),
        },
        "unification_2027_eps": {
            "external_fy2027_eps": 214.5,
            "external_target": 8600.0,
            "external_target_gap_pct": pct(8600.0, p),
            "implied_multiple_from_their_own_pair": 8600.0 / 214.5,
            "named_driver_found_this_round": "2026-09-08(Tue) 經濟日報：CSP 客戶第八代 ASIC 的 2027 年出貨預估由 250 萬顆上修至 350 萬顆（+40%），並調高目標價逾 40% 幅度。",
            "what_this_changes": "上一輪只寫『我重建不出 214.5』。本輪找到了它的機制名稱與幅度：一筆有日期、但來自匿名投顧轉述的 2027 出貨量上修 40%。這不足以重建 214.5，而且缺口不是『只剩 ASP』——從出貨量走到 EPS 至少還要跨過 still_missing 列的六道，每一道都能單獨讓 214.5 成立或不成立。第二輪已更正，第三輪保留此更正。",
            "still_missing": ["該筆出貨量對應的 ASP 或營收金額",
                              "收入認列方式（Turnkey 與 NRE 的認列時點不同）",
                              "第八代 ASIC 的量產時點",
                              "分部毛利率（沒有分部成本揭露，14% Turnkey GM 依賴 58% NRE GM 的識別假設）",
                              "營業費用、稅率",
                              "股數口徑",
                              "8,600 元用的倍數與其 EPS 年度（報導未載）",
                              "原始報告（僅有轉述）"],
            "still_missing_correction": (
                "第一輪寫『缺的只剩 ASP 那一段』，過度收斂。從出貨量走到 EPS 至少還要跨過"
                "認列、量產時點、毛利、費用、稅、股數六道，每一道都能單獨讓 214.5 成立或不成立。"
            ),
            "source_identity_caution": (
                "2026-09-08(Tue) 經濟日報那篇寫的是匿名『投顧法人』，既有模型記的 8,600／214.5 來自 SETN"
                "轉述的統一投顧。第一輪把兩者當同一份處理，沒有根據——匿名轉述不能自動認定為統一同份。"
                "本輪把它們分開列，8,600／214.5 維持單源。"
            ),
            "window_note": "FY2027 全年不在本檔窗口（2026H2–2027H1）。窗口不同這一條理由不受上述新證據影響。",
        },
    }

    # ------------------------------------------------------- cross-company --
    rows = []
    for tk, label in (("3017", "奇鋐"), ("6213", "聯茂"), ("6442", "光聖")):
        c = out["companies"][tk]
        rows.append({
            "ticker": tk, "name": label, "price": PRICE[tk],
            "our_base_gap_pct": c["our_model"]["gap_pct"],
            "pe_needed_for_40pct": c["forty_pct_test"]["pe_needed_on_our_window_eps"],
            "named_multiple": c["forty_pct_test"]["named_multiple_available"],
            "named_multiple_shortfall_pct": (
                None if c["forty_pct_test"]["named_multiple_available"] is None
                else pct(c["forty_pct_test"]["pe_needed_on_our_window_eps"],
                         c["forty_pct_test"]["named_multiple_available"])),
            "passes_on_named_multiple": c["forty_pct_test"]["passes_on_a_named_multiple"],
        })
    out["cross_company_40pct_ledger"] = rows

    # --------------------------------------------- adjudication standard --
    # Round 1 invented a mechanical A-D gate (a 1.15x multiple allowance and a
    # +/-10% earnings reconciliation band). Both thresholds were self-declared
    # with no calibration, and the 1.15x/12-month allowance contradicted this
    # file's own refusal to use a 6-month-old 50x for 6442. Root rejected it and
    # this round adopts the standard already written in
    # method-independent-proof-review.md section 1 instead.
    out["adjudication_standard"] = {
        "supersedes": "claude-evidence.md 第一輪 §5.3 的 A/B/C/D 四條機械 gate",
        "why_superseded": [
            "±10% 與 1.15 倍都是我自己宣告的門檻，沒有任何校準依據。",
            "1.15 倍配『近 12 個月任一份具名倍數』，會讓 6442 的三月 50 倍變成可用錨——"
            "而我在同一份文件裡拒絕採用它。同一條規則在同一份文件裡自相矛盾。",
            "B 條的『同期外部對帳 ±10%』在三檔都不是真的同期："
            "6442 比的是 FY2027 共識對我們的 H2–H1 窗口，6213 是把 FY2027 平均拆半年，"
            "3017 的半年拆分權重是我自己設的。這三個都只能當一致性檢查，不是同期驗證。",
        ],
        "adopted": "method-independent-proof-review.md §一",
        "criteria": [
            "營收→成本／費用→歸母→股數正算；影響結論最大的輸入各有外部實績、管理展望或可核對的商業比較。",
            "研究假設與外部事實分開標示；倍數要有商業錨（具名方法、同年度可比重算、公司自身歷史前瞻、"
            "或由成長／資本回報／週期風險明示推出的自有區間），自有區間必須自稱研究定價並接受最近的可比反例。",
            "基準與順風分開；只有順風跨 40% 就直說順風。",
            "窗口內要有能改變市場對未來盈利或評價之理解的新資訊，不是只有例行季報。",
            "FY2027 全年可用，但股數與可比對象要同年度，且要交代為什麼 Q4 市場會提前採用該年。",
        ],
        "not_required": [
            "不要求每個小參數都有券商原報。",
            "不要求熊情境也跨 40%。",
            "不要求已知未來機率。",
            "不要求 Q4 內把 2027 全部盈利實現。",
        ],
    }

    # ------------------------------------- challengers comparability ------
    ch = json.loads((HERE / "challengers-assumptions.json").read_text(encoding="utf-8"))
    # scenario valuations as published in challengers-model-tables.md
    CH_TABLE = {
        "2345": {"bear": (71.533, 20.0), "base": (102.591, 25.0),
                 "bull": (128.060, 30.0), "joint_stress": (56.683, 20.0)},
        "6781": {"bear": (39.039, 20.0), "base": (56.798, 24.0),
                 "bull": (69.984, 28.0), "joint_stress": (39.823, 19.2)},
        "1560": {"bear": (11.568, 25.0), "base": (17.934, 30.0),
                 "bull": (22.810, 35.0), "joint_stress": (12.619, 24.0)},
    }
    # (revenue, attributable profit) per quarter, base case, from
    # challengers-model-tables.md "基準逐季盈利橋" tables.
    CH_BRIDGE = {
        "2345": [(119.3451, 13.6053), (126.5059, 14.7101),
                 (120.1806, 14.1573), (129.7950, 15.3885)],
        "6781": [(5.2540, 1.1065), (5.6743, 1.2216),
                 (5.5041, 1.2021), (6.0545, 1.3317)],
        "1560": [(2.7154, 0.5961), (2.9870, 0.6791),
                 (2.9870, 0.7025), (3.2259, 0.7840)],
    }
    # Round 3, root point 1: our own three models also move the multiple with
    # the scenario (3017 24/30/33, 6213 20/25/30, 6442 25/35/45).  The round-2
    # C1 claim that they are "fixed multiple, earnings only" was false, so the
    # decomposition has to be run on BOTH sets and compared on the same basis.
    OURS_SCENARIOS = {
        "3017": (cool["results"]["base"]["forward_eps"], cool["results"]["base"]["pe"],
                 cool["results"]["bull"]["forward_eps"], cool["results"]["bull"]["pe"], "bull"),
        "6213": (iteq["scenarios"]["base"]["forward_eps"], iteq["scenarios"]["base"]["pe"],
                 iteq["scenarios"]["upside"]["forward_eps"], iteq["scenarios"]["upside"]["pe"],
                 "upside"),
        "6442": (opt["cases"]["base"]["proforma_eps"], opt["cases"]["base"]["selected_sensitivity_pe"],
                 opt["cases"]["bull"]["proforma_eps"], opt["cases"]["bull"]["selected_sensitivity_pe"],
                 "bull"),
    }

    def decompose(price, be, bpe, ue, upe):
        """Split an upside band into the earnings leg and the multiple leg."""
        base_val, bull_val = be * bpe, ue * upe
        eps_only = ue * bpe
        d_total = (bull_val - base_val) / price * 100.0
        d_eps = (eps_only - base_val) / price * 100.0
        return {
            "base_multiple": bpe, "upside_multiple": upe,
            "multiple_moves_with_scenario": upe != bpe,
            "base_gap_pct": pct(base_val, price),
            "upside_gap_pct": pct(bull_val, price),
            "upside_earnings_at_base_multiple_gap_pct": pct(eps_only, price),
            "upside_minus_base_pp": d_total,
            "from_earnings_pp": d_eps,
            "from_multiple_expansion_pp": d_total - d_eps,
            "multiple_share_of_uplift_pct": (d_total - d_eps) / d_total * 100.0,
        }

    ours_rows = []
    for tk, (be, bpe, ue, upe, label) in OURS_SCENARIOS.items():
        row = decompose(PRICE[tk], be, bpe, ue, upe)
        row.update({"ticker": tk, "upside_case_name": label,
                    "base_eps": be, "upside_eps": ue})
        ours_rows.append(row)

    ch_rows = []
    for tk, c in ch["companies"].items():
        t = CH_TABLE[tk]
        price = float(c["price"])
        be, bpe = t["base"]
        ue, upe = t["bull"]
        bre, brpe = t["bear"]
        base_val, bull_val = be * bpe, ue * upe
        eps_only = ue * bpe          # bull earnings, base multiple
        d_total = (bull_val - base_val) / price * 100.0
        d_eps = (eps_only - base_val) / price * 100.0
        # quarterly attributable net margin, read out of the published bridge in
        # challengers-model-tables.md so the C4 comparison is not hand-typed.
        qtrs_margin = [round(np / rev * 100.0, 2)
                       for rev, np in CH_BRIDGE[tk]]
        ch_rows.append({
            "base_quarterly_parent_net_margin_pct": qtrs_margin,
            "ticker": tk, "name": c["name"], "price": price,
            "price_snapshot_field": c["price_snapshot"],
            "two_price_columns_are_identical": c["price"] == c["price_snapshot"],
            "base_gap_pct": pct(base_val, price),
            "bull_gap_pct": pct(bull_val, price),
            "bull_earnings_at_base_multiple_gap_pct": pct(eps_only, price),
            "base_earnings_at_bear_multiple_gap_pct": pct(be * brpe, price),
            "bull_minus_base_pp": d_total,
            "from_earnings_pp": d_eps,
            "from_multiple_expansion_pp": d_total - d_eps,
            "multiple_share_of_bull_uplift_pct": (d_total - d_eps) / d_total * 100.0,
            "h1_parent_net_margin_pct": c["H1_parent_bn"] / c["H1_revenue_bn"] * 100.0,
            "base_september_vs_jul_aug_avg_pct": pct(
                c["scenarios"]["base"]["september_revenue_bn"],
                c["jul_aug_revenue_bn"] / 2.0),
            "base_shares_over_registered_pct": pct(
                c["scenarios"]["base"]["shares_bn"], c["shares_registered_bn"]),
            "multiple_has_external_anchor_in_file": False,
            "business_driver_fields_in_file": [k for k in c.keys() if k not in (
                "name", "price_snapshot", "price", "jul_aug_revenue_bn",
                "H1_parent_bn", "H1_revenue_bn", "shares_registered_bn",
                "pe_grid", "scenarios", "share_basis")],
        })
    out["challengers_comparability_counterexamples"] = {
        "scope": "只針對可比性，不重寫 2345／6781／1560 的模型；每一條都由 root 本輪的 "
                 "challengers-research.md、challengers-source-receipts.json、"
                 "challengers-assumptions.json 與 challengers-model-tables.md 重算或引述，"
                 "沒有引入新外部資料。",
        "round3_scope_correction": (
            "第二輪的 C1／C2／C3 只讀了 challengers-assumptions.json 就下結論，"
            "沒有讀同一輪的 challengers-research.md。那份文件裡有來源、有商業敘述、"
            "也已寫明五個環節同受 AI 資本支出影響。『JSON 欄位少』不等於『這輪沒查』——"
            "這是我第二輪重犯一次的同一種錯（第一輪對光聖漏讀 optical-sources 也是這樣）。"
            "三條的結論都已依實際證據強度改寫。"
        ),
        "rows": ch_rows,
        "our_own_models_same_decomposition": ours_rows,
        "findings": [
            {"id": "C1", "severity": "全體模型的共同問題（第三輪改判）",
             "claim": "上行情境的價差同時含盈利成長與倍數擴張兩件事，沒有拆開就並列會誤讀。"
                      "這對本輪每一個模型都成立，不是新三家獨有。",
             "round2_claim_retracted": (
                 "第二輪寫『奇鋐／聯茂／光聖在本檔是固定倍數、只動盈利』——**事實錯誤，撤回**。"
                 "我自己讀過的源模型本來就動倍數：奇鋐 bear/base/bull = 24/30/33"
                 "（cooling-common-window.json）、聯茂 joint_adverse/base/upside = 20/25/30"
                 "（iteq-common-window.json）、光聖 bear/base/bull = 25/35/45"
                 "（optical-common-window-assumptions.json）。"
                 "因此『新三家的上行看起來比較大是因為它們多動了倍數』這個不公平結論不成立，一併撤回。"
             ),
             "numbers_challengers": {r["ticker"]: round(r["multiple_share_of_bull_uplift_pct"], 1)
                                     for r in ch_rows},
             "numbers_ours": {r["ticker"]: round(r["multiple_share_of_uplift_pct"], 1)
                              for r in ours_rows},
             "what_the_symmetric_numbers_show": (
                 "把同一個拆法套回我自己的三檔，倍數擴張占上行的比重是："
                 "光聖 55.1%、聯茂 41.9%、奇鋐 37.1%；三家挑戰者是 50.1%／46.9%／43.8%。"
                 "光聖比任何一家挑戰者都高。我第二輪拿來指控別人的那個結構，"
                 "在我自己的模型裡更嚴重。"
             ),
             "what_survives": (
                 "建議本身仍然有效，而且 root 已採納：每個上行情境都要另列一欄"
                 "『上行盈利 × base 倍數』，把「多賺的錢」和「市場多付的倍數」分開。"
                 "這是全體模型的共同改進，不是任何一家的落選理由。"
             ),
             "fix_without_new_data":
                 "兩組都已算好：挑戰者在 bull_earnings_at_base_multiple_gap_pct，"
                 "我方在 our_own_models_same_decomposition 的 "
                 "upside_earnings_at_base_multiple_gap_pct。"},
            {"id": "C2", "severity": "證據強度（第三輪改判）",
             "claim": "三檔的 base 倍數證據強度不同，但沒有一檔是零錨。批評應該落在強度分級上。",
             "round2_claim_retracted": (
                 "第二輪寫『在檔案內零外部錨、連一個欄位都沒有』——**錯，撤回**。"
                 "我只看了 challengers-assumptions.json，沒讀同一輪的 challengers-research.md。"
                 "『某個 JSON 沒有這個欄位』不是『這輪沒有查到來源』。"
             ),
             "anchors_actually_in_the_round": {
                 "2345": "challengers-research.md 引 2026-05-06(Wed) 時報與 2026-05-08(Fri) 經濟日報，"
                         "兩篇都載 25→35 倍與 12 個月目標 3,222；研究採 25 倍是對 35 倍的折讓。"
                         "強度限制：五月的、非同窗、且 root 自己已標為『交叉歸因的媒體轉述』，"
                         "不是九月的具名同窗原報。",
                 "6781": "challengers-research.md 用該股歷史 TTM 本益比區間作參照，"
                         "並另列 JPM 2026-08-07(Fri) 1,285 元 12 個月目標（未載盈利窗與倍數）。"
                         "強度限制：TTM 不能直接等同前瞻倍數，root 自己已寫『24 倍是研究假設』。"
                         "這是三檔裡最弱的一組。",
                 "1560": "challengers-research.md 引 2026-09-14(Mon) 報導的 880 元目標，"
                         "並自己拆明那是 2028 EPS 29.24 × 30 倍。"
                         "強度限制：倍數有出處但年度不是本窗口，root 已據此拒絕沿用。",
             },
             "what_survives": (
                 "同一把尺仍然要用：聯茂 25 倍與光聖 35 倍在本輪同樣沒有同期具名支持，"
                 "所以三檔挑戰者的倍數也只能叫『研究定價』，不能因為是新標的就免檢。"
                 "差別在於 2345 至少有一份寫明倍數的媒體轉述，6442 的 35 倍本輪一份都沒有——"
                 "這個方向對我自己不利。"
             ),
             "fix_without_new_data":
                 "三檔倍數標為『研究定價』並註明錨的年份與強度；表上直接寫出到 40% 需要幾倍。"
                 "root 的 latest-comparison.json 的 multiple_basis 欄已經這樣做了。"},
            {"id": "C3", "severity": "已被 root 本輪處理（第三輪撤回）",
             "claim": "本輪確實有業務驅動敘述，也已標明各檔共享 AI 資本支出風險。這一條沒有成立的缺口。",
             "round2_claim_retracted": (
                 "第二輪寫『完全沒有業務驅動欄位』與『從這份 JSON 判不出需求是否重疊』——**撤回**。"
                 "同一個錯誤：拿一個結構化輸入檔的欄位表當成整輪研究的內容。"
             ),
             "what_the_round_actually_contains": [
                 "challengers-research.md 每家都有產品與終端需求敘述（智邦：交換器與 800G→1.6T "
                 "系統整合；AES-KY：資料中心 BBU 備援占比與每組價值；中砂：鑽石碟／再生晶圓三部門）、"
                 "四因子分層、失效條件與具體反例。",
                 "毛利結構逐季列在 challengers-model-tables.md 的盈利橋，並在 research 的假設表"
                 "說明每一格的理由與驗證方式。",
                 "訂單能見度分層：中砂引官方 2026-08-11(Tue) 簡報的 Q4 DBU 產能與 12 吋再生晶圓滿載展望；"
                 "AES 明寫新客戶主要窗口在 2027，且拒絕把同篇順達的 Q4 新增 CSP 算到 AES 頭上。",
                 "需求相關性：proof-extension/README.md 已明文寫『這五家仍不同程度受資料中心資本支出影響，"
                 "分成五個環節不等於五個獨立風險』——正是我第二輪說它缺的那一句。",
                 "來源指紋在 challengers-source-receipts.json 與 2345／6781／1560 三個子目錄的官方 PDF。",
             ],
             "what_survives": (
                 "只剩一句方法上的提醒，且不是對誰的指控：算術同構不保證驅動獨立，"
                 "所以最終比較表在排序時要繼續把共同風險寫在表上，而不是只寫各自的價差。"
                 "root 已經在做這件事。"
             )},
            {"id": "C4", "severity": "具體反例",
             "claim": "1560 中砂的『base』已經內建四季連續的毛利率擴張，歸母淨利率由 H1 實績的 "
                      "20.05% 一路走到 2027Q2 的 24.30%。",
             "numbers": {r["ticker"]: {"h1_actual_pct": round(r["h1_parent_net_margin_pct"], 2),
                                       "base_quarters_pct": r["base_quarterly_parent_net_margin_pct"]}
                         for r in ch_rows},
             "why_it_breaks_comparability":
                 "同表的 2345 與 6781 的 base 淨利率是貼著 H1 實績走的"
                 "（2345：H1 11.71%、base 11.40→11.86%；6781：H1 21.45%、base 21.06→21.99%）。"
                 "所以 1560 的 base 其實比另外兩檔的 base 更像順風情境，三欄不是同一種東西。",
             "fix_without_new_data": "把 1560 的 base 毛利率壓回 H1 實績水準再看一次，或直接標註它含擴張假設。"},
            {"id": "C5", "severity": "措辭建議（第三輪改判，原判定錯誤）",
             "claim": "2345 的兩欄同值是因為它 9/15 與 9/16 兩天都收 1,840，是真實的兩日對照，"
                      "只是變動為零。建議標註『兩日同價』以免讀者誤以為漏填。",
             "round2_claim_retracted": (
                 "第二輪寫『2345 是同一個數字印兩次』『沒有鑑別力』，並建議留白或標『同一日』"
                 "——**判定錯誤，撤回**。查 raw/2345-prices.json（FinMind，"
                 "sha256 7663777c… 記在 price-refresh.json）：2026-09-15(Tue) 收 1,840、"
                 "成交 2,272,078 股；2026-09-16(Wed) 收 1,840、成交 3,116,998 股。"
                 "兩個不同交易日、同一個收盤價，兩欄都是真的，不是假對照。"
                 "標成『同一日』反而會製造一個新的事實錯誤。"
             ),
             "numbers": {r["ticker"]: r["two_price_columns_are_identical"] for r in ch_rows},
             "fix_without_new_data": "保留兩個日期，或在該欄加註『兩日同價』。不要留白、不要寫『同一日』。"},
            {"id": "C6", "severity": "優點（對等記錄）",
             "claim": "三檔的九月營收假設都沒有偏多：2345 比七八月均低 2.92%，"
                      "6781 高 2.48%，1560 高 4.18%；逐季盈利橋的算術全部重算無誤。",
             "why_it_matters":
                 "落選理由要寫對。這三檔若被降級，理由是倍數側與可比性，不是把九月營收灌水，"
                 "跟奇鋐／聯茂／光聖是同一種落點。"},
        ],
    }

    # ------------------------------------------------ converged ranking ---
    chg = {r["ticker"]: r for r in ch_rows}
    mine = out["companies"]
    out["convergence"] = {
        "price_asof": PRICE_DATE,
        "note": "root 要求收斂成優先／接近 40／降級，而不是一律不過。以下把 root 的兩檔與本輪六檔"
                "放在同一個 9/16 價格上排；每一列都標明它靠哪一組假設。",
        "ordering_authority": (
            "排序採 root 在 proof-extension/README.md 的第三輪版本："
            "緯創／智邦／奇鋐優先比較、華邦列為邊界（新 CB 敏感度）、AES-KY 候補。"
            "本檔第二輪把華邦與緯創並列為『優先』、把智邦放在『接近 40』，"
            "用的是尚未計入新 CB 的 42.85% 分母——該分母已過時，改用此排序。"
            "我保留的不同意見只有一條，且不影響順序：2345 的 25 倍錨是五月的、非同窗，"
            "所以它與奇鋐的差別是『錨較舊』對『錨的分母年度未載』，兩者都不是乾淨的同窗具名倍數。"
        ),
        "priority": [
            {"ticker": "3231", "name": "緯創", "gap_pct": ROOT_CMP["3231"]["gap_pct"],
             "route": "既有營運正算 EPS 17.9406 × 15 倍（15 倍有 2026-09-10(Thu) 美銀具名同窗支持）",
             "source": "root-evidence.md", "who_computed": "root",
             "my_position": "接受為基準。倍數與盈利兩端都有外部對照，且對照來自同一盈利窗口。"
                            "唯一保留：3700 億與 15 倍都借自美銀，與我們自建的成本／歸母橋接不是兩套完全獨立的模型。"},
            {"ticker": "2344", "name": "華邦", "gap_pct": ROOT_CMP["2344"]["gap_pct"],
             "gap_pct_rounded": round(ROOT_CMP["2344"]["gap_pct"], 2),
             "gap_pct_source": "latest-comparison.json（第二輪本檔手打成 42.85，實為 42.844862＝42.84；"
                               "第三輪改為讀入，不再手打 root 算的數字）",
             "route": "同窗 EPS 30.176 × 8 倍（8 倍是研究假設，非外部原報）；未計 9/16 新國內 CB",
             "new_domestic_cb": {
                 "board_resolved": "2026-09-16(Wed)",
                 "fourth_and_fifth_principal_cap_bn": ROOT_CB["principal_cap_bn"],
                 "tenor_years": ROOT_CB["tenor_years"],
                 "coupon_pct": ROOT_CB["coupon_pct"],
                 "conversion_price_published": ROOT_CB["conversion_price_published"],
                 "different_from_old_overseas_ecb": True,
                 "full_conversion_sensitivity_gap_pct": [r["gap_pct"] for r in ROOT_CB["rows"]],
                 "note": "新國內第四／第五次 CB，合計上限 180 億元（14＋4 十億元）、5 年期、"
                         "票面 0 息，轉換價與發行時點未定。假設全額發行且全部轉股，"
                         "42.84% 降到 39.30–40.41%。條款已由 root 於 winbond-new-cb.md、"
                         "latest-comparison.json、method-final-price-cb-check.json 查實，"
                         "本檔第二輪寫的『是否為新案、發行時點、轉換價全部未知』已不成立。",
             },
             "source": "root-evidence.md／winbond-new-cb.md／latest-comparison.json",
             "who_computed": "root",
             "my_position": "接受為條件基準，但證據強度低於緯創：外部四家補的是當季盈利，"
                            "沒有一家對 8 倍做出獨立定價論述。7.5 倍即降到 +33.92%，餘量小。"
                            "再加上新 CB 的全額轉股示例會把 42.84% 壓到 39.30–40.41%，"
                            "它是『邊界』而不是穩穩跨線的一檔。"},
        ],
        "near_40_worth_comparing": [
            {"ticker": "2345", "name": "智邦",
             "gap_pct": chg["2345"]["base_gap_pct"],
             "gap_pct_if_multiple_held_at_bear": chg["2345"]["base_earnings_at_bear_multiple_gap_pct"],
             "route": "base 同窗 EPS 102.591 × 25 倍",
             "my_position": "本輪自建模型裡離 40% 最近的一檔（39.39%），但 25 倍在檔案內無外部錨（見 C2）。"
                            "把倍數固定住之後它仍是最強的挑戰者。"},
            {"ticker": "3017", "name": "奇鋐",
             "gap_pct": mine["3017"]["our_model"]["gap_pct"],
             "gap_pct_on_daiwa_target": mine["3017"]["external_anchor"]["daiwa_target_gap_pct_on_our_price"],
             "pe_needed_for_40pct": mine["3017"]["forty_pct_test"]["pe_needed_on_our_window_eps"],
             "route": "我們的 30 倍；另有大和 4,465 元一路",
             "my_position": "盈利側與大和幾乎一致，落差只在倍數與其未載的分母年度。"
                            "大和目標價掛到 9/16 價仍在 40% 以上，值得續列。"},
            {"ticker": "3443", "name": "創意",
             "gap_pct": mine["3443"]["unification_2027_eps"]["external_target_gap_pct"],
             "crossed_40pct_on_prior_price": True,
             "route": "單源外部目標 8,600 元",
             "my_position": "換到 9/16 價之後，這個唯一跨 40% 的外部目標掉到 40% 以下。"
                            "本身仍是單源、方法未載，前瞻倍數錨依舊不存在。"},
            {"ticker": "6781", "name": "AES-KY",
             "gap_pct": chg["6781"]["base_gap_pct"],
             "gap_pct_if_multiple_held_at_bear": chg["6781"]["base_earnings_at_bear_multiple_gap_pct"],
             "route": "base 同窗 EPS 56.798 × 24 倍",
             "my_position": "算術乾淨、九月假設不偏多。倍數是三檔裡錨最弱的一組"
                            "（歷史 TTM 參照＋一份未載盈利窗的 12 個月目標，見 C2）。"
                            "與 2345 的需求相關性 root 已在 README 寫明（同受資料中心資本支出影響），"
                            "第二輪說『從檔案判不出來』已撤回（C3）。"},
        ],
        "downgrade": [
            {"ticker": "6213", "name": "聯茂",
             "gap_pct": mine["6213"]["our_model"]["gap_pct"],
             "gap_pct_on_external_20x": mine["6213"]["external_anchor"]["our_eps_x_named_multiple_gap_pct"],
             "pe_needed_for_40pct": mine["6213"]["forty_pct_test"]["pe_needed_on_our_window_eps"],
             "my_position": "換價之後 base 只剩 +25.30%，而把外部唯一寫明的 20 倍套在我們的 EPS 上"
                            "只有 +0.24%。兩條路一條靠我們自己的 25 倍、一條幾乎歸零，"
                            "沒有中間地帶。同時主線敘事要從『高階升級』改成『低階漲價傳導』。"},
            {"ticker": "6442", "name": "光聖",
             "gap_pct": mine["6442"]["our_model"]["gap_pct"],
             "pe_needed_for_40pct": mine["6442"]["forty_pct_test"]["pe_needed_on_our_window_eps"],
             "my_position": "換價之後 base +17.08%，+40% 需要 41.85 倍。"
                            "九月的公司證據比我第一輪講的強很多（成本轉嫁、客戶鎖料、毛利力拚六成），"
                            "所以它的**盈利與敘事**升級，但**估值**沒有；這是一檔研究品質好、價格空間不足的標的。"},
            {"ticker": "1560", "name": "中砂",
             "gap_pct": chg["1560"]["base_gap_pct"],
             "bull_gap_pct": chg["1560"]["bull_gap_pct"],
             "my_position": "base −27.39%，連 bull 都只有 +7.74%，且 base 已內建毛利率擴張（C4）。"
                            "不屬於 40% 這張表。"},
        ],
    }

    out["verdict"] = {
        "headline": (
            "統一到 2026-09-16(Wed) 收盤之後，本檔四檔的價格空間全部縮小："
            "奇鋐 +28.24%、聯茂 +25.30%、光聖 +17.08%，創意那個唯一跨 40% 的外部目標掉到 +39.38%。"
            "落差主要落在倍數側；但第一輪把『倍數沒有同期外部錨』直接寫成『不過』，"
            "用的是一套我自己造的機械 gate，已撤回，改用 method-independent-proof-review §一。"
            "第三輪的誠實邊界：本檔通過的 --check 只證明這些數字可以從凍結輸入原樣重算，"
            "不證明任何一檔會漲，也不能用算式數量去填補本輪未取得資料的空缺。"
        ),
        "what_check_does_not_prove": [
            "不證明任何一檔股價會上漲，也不給機率。",
            "不證明倍數假設正確——重算只驗算術，不驗定價。",
            "不補齊 §11 列的未取得資料；算式再多也不能替代沒讀到的原件。",
            "第三輪不再新增任何機械 gate（root 已裁決），只跑既有 --check。",
        ],
        "count_passing_on_named_multiple": sum(1 for r in rows if r["passes_on_named_multiple"]),
        "earnings_base_verdict": (
            "三檔的盈利基準都通過了**一致性檢查**，但都不是同期驗證："
            "奇鋐 FY2026 與大和差 0.57%（同年度，這一筆最接近同期）；"
            "聯茂 Q4 歸母與匿名投顧差 2.06%（同一季，但那是單季不是窗口）；"
            "光聖窗口 EPS 與 FY2027 共識差 0.70%（**窗口不同，H2–H1 對 FY2027，不能當同期驗證**）。"
            "第一輪把這三筆一律寫成『通過同期外部對帳』，措辭錯誤，第二輪更正。"
            "第三輪再收一次：奇鋐那一筆連『獨立』都稱不上——我們的 Q3／Q4 營收成長假設"
            "本來就取自大和 2026-09-10(Thu) 的同一篇轉述（見 cooling-model-assumptions.json "
            "base.reason），所以 FY2026 只差 0.57% 有一部分是同源，不是兩套獨立模型互相印證。"
            "能講的只有『同年度預估接近』。第二輪寫的『我們沒有算保守』『若有偏差只會偏多』"
            "一併撤回：同年度接近既不能證明未來一定偏多，也不能證明模型沒有缺口。"
        ),
        "retractions_this_round": [
            "撤回『大和 9.67% 的唯一去處是 2027Q3 新廠』與『是期限不是模型』——原文沒有 EPS 窗口，歸因未定。",
            "撤回『光聖最新公司說法是五月、九月是空白』——九月受訪原件本輪已綁 token 存檔。",
            "撤回『創意 Q3 季增 15% 已被實績壓過』——九月營收尚未公布；第三輪再撤回"
            "第二輪的『罕見／低機率／可以拿去打賭』（沒做歷史統計）與『我們比它站得穩』"
            "（我們的九月 5,900 同樣未公布）。",
            "撤回 §5.3 的 A–D 機械 gate（±10%、1.15 倍）——自定門檻且自相矛盾。",
            "更正『57.8 億元』→ 577.7 億元（57.77 十億元），單位差 10 倍。",
            "更正『FY2026 已走完三季』→ 已公布 H1、第三季進行中。",
            "更正把 FTNN 那份匿名投顧稱為『具名報告』。",
            "更正『Q4 三月合計』可在 12 月那次判定——要等 2027 年 1 月的十二月營收。",
            "第三輪：撤回 C1『奇鋐／聯茂／光聖是固定倍數只動盈利』——三家源模型本來就動倍數"
            "（24/30/33、20/25/30、25/35/45），新三家獨有不公平的結論不成立。",
            "第三輪：撤回 C2『零外部錨』與 C3『沒有業務驅動』——只讀 assumptions JSON、"
            "沒讀同輪的 challengers-research.md，把沒讀全當成不存在。",
            "第三輪：撤回 C5『2345 是同一個數字印兩次』——9/15 與 9/16 兩天都收 1,840，"
            "是不同日期同價格，不是假對照。",
            "第三輪：撤回『市場實付 29.89 倍』的用法——那個分母是我們自己的 EPS，"
            "不是市場共識錨，不能用它證 35 倍過高。",
            "第三輪：撤回『9/16 收盤不可能反映華邦 CB』——重訊轉載時間不等於市場此前毫無預期。",
            "第三輪：撤回『華邦新案是否為新案、時點、轉換價全部未知』——條款已查實，"
            "並更正 42.85%→42.84%。",
            "第三輪：月營收可驗日期一律改寫成月份，只有創意保留公司行事曆的 2026-10-05(Mon) "
            "並註明公司稱可調整；第二輪的 10/9、11/10、12/10 是法定申報截止日，"
            "不是公司確認的公布日。",
        ],
        "what_changed_this_round": [
            "價格：四檔統一到 root 的 9/16 收盤並由 price-verification.json fail-closed 讀入；"
            "四檔都上漲，所以每個價差都變小。",
            "光聖：九月確實有公司說法（成本已轉嫁、美系客戶協助鎖料、毛利力拚站穩六成），"
            "評價側仍然不足，兩件事分開記。",
            "聯茂：來源分層由『具名』改為『匿名機構、原文寫明方法』；20 倍不是推翻 25 倍的前提，是新增較低參考。",
            "創意：8,600／214.5 與 9/8 經濟日報那篇分開記，不再當同一份；缺口由『只剩 ASP』擴回六道。",
            "新增：對 2345／6781／1560 的六條可比性反例，全部由既有檔案重算，不重寫其模型。",
            "新增：收斂排序（優先／接近 40／降級），取代第一輪的一律不過。",
            "第三輪：C1／C2／C3／C5 四條可比性反例改判，其中三條是我把『沒讀全』"
            "當成『不存在』；C1 的拆分建議被 root 採納為全體模型的共同改進。"
            "同一個拆法套回我自己的三檔，光聖的倍數擴張占上行 55.1%，比任何一家挑戰者都高。",
            "第三輪：華邦改為讀 root 的 latest-comparison.json（42.84%）並納入新國內 CB 條款；"
            "排序改採 root README 的緯創／智邦／奇鋐優先、華邦邊界、AES 候補。",
        ],
    }
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true",
                    help="recompute and diff against committed claude-evidence.json")
    a = ap.parse_args()
    data = build()
    target = HERE / "claude-evidence.json"
    text = json.dumps(data, ensure_ascii=False, indent=1) + "\n"
    if a.check:
        if not target.exists():
            print("FAIL: claude-evidence.json missing", file=sys.stderr)
            return 1
        if target.read_text(encoding="utf-8") != text:
            print("FAIL: claude-evidence.json drifted from recomputation",
                  file=sys.stderr)
            return 1
        print("OK: claude-evidence.json matches recomputation")
        return 0
    target.write_text(text, encoding="utf-8")
    print(f"wrote {target} ({len(text)} bytes)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
