"""Reproducible official 8046 iXBRL extraction and accounting checks.

This script is historical-input only. It writes inputs.json in this directory.
"""
import hashlib
import json
from decimal import Decimal
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parent
RAW = ROOT / "raw/8046-2026q2-mops.html"

class Facts(HTMLParser):
    def __init__(self):
        super().__init__()
        self.current = None
        self.facts = {}
    def handle_starttag(self, tag, attrs):
        if tag.lower() == "ix:nonfraction":
            self.current = [dict((k.lower(), v) for k, v in attrs), ""]
    def handle_data(self, data):
        if self.current is not None:
            self.current[1] += data
    def handle_endtag(self, tag):
        if tag.lower() == "ix:nonfraction" and self.current is not None:
            attrs, text = self.current
            key = (attrs["name"], attrs["contextref"])
            self.facts.setdefault(key, []).append((attrs, text))
            self.current = None

raw_text = RAW.read_text(encoding="big5")
assert '<title> 8046 2026Q2 Financial report</title>' in raw_text
assert 'CompanyEnglishName' in raw_text and 'NAN YA PRINTED CIRCUIT BOARD CORPORATION' in raw_text
assert 'CompanyID' in raw_text and 'CompanyChineseName' in raw_text
assert 'Year' in raw_text and 'Quarter' in raw_text
assert 'Unit: NT$ thousands' in raw_text
parser = Facts(); parser.feed(raw_text)

TAGS = {
    "revenue": "ifrs-full:Revenue",
    "gross_profit": "ifrs-full:GrossProfit",
    "operating_expense": "ifrs-full:OperatingExpense",
    "operating_profit": "ifrs-full:ProfitLossFromOperatingActivities",
    "nonoperating": "tifrs-bsci-ci:NonoperatingIncomeAndExpenses",
    "pretax": "ifrs-full:ProfitLossBeforeTax",
    "tax": "ifrs-full:IncomeTaxExpenseContinuingOperations",
    "net_income": "ifrs-full:ProfitLoss",
    "parent_net_income": "ifrs-full:ProfitLossAttributableToOwnersOfParent",
    "noncontrolling_interest": "ifrs-full:ProfitLossAttributableToNoncontrollingInterests",
    "eps": "ifrs-full:BasicEarningsLossPerShare",
}

def get(tag, context, eps=False):
    rows = parser.facts.get((tag, context), [])
    if not rows and tag == "ifrs-full:ProfitLossAttributableToNoncontrollingInterests":
        return 0
    assert rows, (tag, context)
    values = []
    for attrs, text in rows:
        assert attrs.get("unitref") == ("EarningsPerShare" if eps else "TWD"), (tag, context, attrs)
        assert attrs.get("scale") == ("0" if eps else "3"), (tag, context, attrs)
        value = Decimal(text.strip().replace(",", ""))
        if attrs.get("sign") == "-":
            value = -value
        values.append(value)
    assert len(set(values)) == 1, (tag, context, values)
    return float(values[0]) if eps else int(values[0])

contexts = {
    "2026H1": "From20260101To20260630",
    "2026Q2": "From20260401To20260630",
}
periods = {period: {field: get(tag, ctx, field == "eps") for field, tag in TAGS.items()} for period, ctx in contexts.items()}
periods["2026Q1_calculated_as_H1_minus_Q2"] = {
    field: round(periods["2026H1"][field] - periods["2026Q2"][field], 2) if field == "eps" else periods["2026H1"][field] - periods["2026Q2"][field]
    for field in TAGS
}
for p in periods.values():
    assert p["gross_profit"] - p["operating_expense"] == p["operating_profit"]
    assert p["operating_profit"] + p["nonoperating"] == p["pretax"]
    assert p["pretax"] - p["tax"] == p["net_income"]
    assert p["parent_net_income"] + p["noncontrolling_interest"] == p["net_income"]
    p["gross_margin_pct"] = p["gross_profit"] / p["revenue"] * 100
    p["operating_margin_pct"] = p["operating_profit"] / p["revenue"] * 100

# Regression: the same parser must retain negative signs in prior-year Q2.
regression_context = "From20250401To20250630"
regression = {field: get(tag, regression_context, field == "eps") for field, tag in TAGS.items()}
assert regression["revenue"] == 9582919
assert regression["gross_profit"] == 768811
assert regression["operating_expense"] == 402732
assert regression["operating_profit"] == 366079
assert regression["nonoperating"] == -592659
assert regression["pretax"] == -226580
assert regression["tax"] == -39151
assert regression["net_income"] == -187429
assert regression["parent_net_income"] == -187429
assert regression["noncontrolling_interest"] == 0
assert regression["eps"] == -0.29
assert regression["gross_profit"] - regression["operating_expense"] == regression["operating_profit"]
assert regression["operating_profit"] + regression["nonoperating"] == regression["pretax"]
assert regression["pretax"] - regression["tax"] == regression["net_income"]

issued_capital = get("ifrs-full:IssuedCapital", "AsOf20260630")
assert issued_capital == 6461655

result = {
    "schema": "official-operating-inputs/1",
    "stock_id": "8046",
    "company": "南亞電路板股份有限公司",
    "as_of": "2026-09-18(Fri)",
    "report_period_end": "2026-06-30(Tue)",
    "report_type": "2026Q2 consolidated financial report",
    "units": {"financial": "TWD thousand", "eps": "TWD/share"},
    "source": {
        "url": "https://mopsov.twse.com.tw/server-java/t164sb01?step=1&CO_ID=8046&SYEAR=2026&SSEASON=2&REPORT_ID=C",
        "local_file": "raw/8046-2026q2-mops.html",
        "sha256": hashlib.sha256(RAW.read_bytes()).hexdigest(),
        "provenance": "Fetched from the official MOPS URL on 2026-09-20(Sun); analytical cutoff remains 2026-09-18(Fri).",
        "locations": {"identity": "HTML lines 22, 88-95", "income_statement": "HTML lines 4471-4682", "parent_and_comprehensive": "HTML lines 4789-4794", "eps": "HTML lines 4821-4826", "issued_capital": "HTML lines 4336-4338"}
    },
    "contexts": contexts,
    "taxonomy_fields": TAGS,
    "periods": periods,
    "issued_capital_twd_thousand": issued_capital,
    "issued_shares": None,
    "share_count_note": "Raw provides issued capital but no par-value field or weighted-average-share field. Do not convert issued capital into shares or use it as EPS denominator.",
    "regression_2025Q2": regression,
    "notes": [
        "Q1 is H1 minus Q2; EPS difference uses rounded reported basic EPS.",
        "EPS is BasicEarningsLossPerShare extracted from XBRL, not hard-coded; diluted EPS is outside this input set.",
        "Noncontrolling interest is zero because reported total net income equals parent-attributable net income in both 2026 periods.",
        "No target price, forecast, score or selection claim is approved by this extraction."
    ]
}
(ROOT / "inputs.json").write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n")
print("PASS official_identity=8046 NAN_YA_PRINTED_CIRCUIT_BOARD 2026Q2")
print("PASS unit/sign/scale/context extraction; accounting equations; 2025Q2 negative-sign regression")
print(json.dumps(periods, ensure_ascii=False))
