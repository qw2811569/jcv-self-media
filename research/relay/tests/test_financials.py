"""官方財報取數、「財」因子與已公布季 EPS 測試。

全部測試財報皆為自編合成 HTML，不把任何真實簡報或外部原件放進 repo。
本機若存在 RS-32 3231 Q3 樣本（或設定 RELAY_REQUIRE_FINANCIAL_SAMPLE=1），另執行真實原件回歸測試。
"""

from __future__ import annotations

import contextlib
from fractions import Fraction
import io
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest

AREA = Path(__file__).resolve().parents[1]
REPO = AREA.parents[1]
if str(AREA) not in sys.path:
    sys.path.insert(0, str(AREA))

from relaylib import financials  # noqa: E402
from relaylib.common import RelayError, sha256  # noqa: E402
import extract_financials  # noqa: E402

RS32_DIR = REPO / "research/docs/imap/2027-renewal/rs32/bytes/2026-11-16-financial-pass1"
DEFAULT_SAMPLE_3231_Q3 = Path(
    os.environ.get(
        "JCV_FINANCIAL_SAMPLE_3231_Q3",
        "/Volumes/JCV-Projects/tools/briefs/jcv-self-media-RAG-4-samples-20261212/3231-2026Q3-t164sb01.html",
    )
)
SAMPLE_3231_Q3_SHA256 = "410b9a0031d85f1c1b61d9e80556e9ca9095538b682b7519e0d7ac4ba61d1730"


def _make_receipt(
    raw_bytes: bytes,
    *,
    code: str = "9901",
    period: str = "2026Q3",
    url: str | None = None,
    captured_at: str = "2026-12-11T23:30:00+08:00",
) -> dict:
    if url is None:
        year, quarter, _, _ = financials.parse_period(period)
        url = (
            f"https://mopsov.twse.com.tw/server-java/t164sb01"
            f"?step=1&CO_ID={code}&SYEAR={year}&SSEASON={quarter}&REPORT_ID=C"
        )
    return {
        "url": url,
        "sha256": sha256(raw_bytes),
        "captured_at": captured_at,
    }


def _period_dates(period: str) -> tuple[str, str]:
    _, _, start_iso, end_iso = financials.parse_period(period)
    return start_iso, end_iso


def build_synthetic_ixbrl(
    *,
    code: str = "9901",
    period: str = "2026Q3",
    company_type: str = "general",
    title: str | None = None,
    scope_line: str | None = None,
    encoding: str = "utf-8",
    meta_charset: str = "big5",
    xml_encoding: str = "UTF-8",
    include_single_quarter: bool = True,
    context_id: str | None = None,
    context_start: str | None = None,
    context_end: str | None = None,
    extra_contexts: list[str] | None = None,
    extra_facts: list[str] | None = None,
    units_xml: str | None = None,
    scale_monetary: str = "3",
    values: dict[str, str | tuple[str, str]] | None = None,
    skip_metrics: set[str] | None = None,
    company_zh_note: str = "合成測試股份有限公司",
) -> bytes:
    start_iso, end_iso = _period_dates(period)
    ctx_id = context_id or f"From{start_iso.replace('-', '')}To{end_iso.replace('-', '')}"
    ctx_start = context_start or start_iso
    ctx_end = context_end or end_iso

    if title is None:
        title = f"{code} {period} Financial report"
    if scope_line is None:
        scope_line = f"{period} Consolidated Financial Report"

    if units_xml is None:
        units_xml = (
            '<xbrli:unit id="TWD"><xbrli:measure>iso4217:TWD</xbrli:measure></xbrli:unit>\n'
            '<xbrli:unit id="EarningsPerShare">'
            '<xbrli:divide>'
            '<xbrli:unitNumerator><xbrli:measure>iso4217:TWD</xbrli:measure></xbrli:unitNumerator>'
            '<xbrli:unitDenominator><xbrli:measure>xbrli:shares</xbrli:measure></xbrli:unitDenominator>'
            '</xbrli:divide></xbrli:unit>'
        )

    contexts = []
    if include_single_quarter:
        contexts.append(
            f'<xbrli:context id="{ctx_id}">'
            f'<xbrli:entity><xbrli:identifier scheme="http://www.twse.com.tw">{code}</xbrli:identifier></xbrli:entity>'
            f'<xbrli:period><xbrli:startDate>{ctx_start}</xbrli:startDate><xbrli:endDate>{ctx_end}</xbrli:endDate></xbrli:period>'
            '</xbrli:context>'
        )
    if extra_contexts:
        contexts.extend(extra_contexts)

    defaults = {
        "operating_profit": "1,234,567",
        "revenue": "10,000,000",
        "basic_eps": "2.50",
        "net_profit_parent": "1,000,000",
        "net_revenue": "5,000,000",
        "net_profit": "2,000,000",
    }
    if values:
        defaults.update(values)
    skip = skip_metrics or set()

    specs = financials.METRIC_SPECS[company_type]
    rows = []
    row_codes = {
        "operating_profit": "6900",
        "revenue": "4000",
        "net_profit_parent": "8610",
        "basic_eps": "9750",
        "net_revenue": "4000",
        "net_profit": "8200",
    }

    if include_single_quarter:
        for metric_key, (xbrl_name, label_zh, kind) in specs.items():
            if metric_key in skip:
                continue
            raw_val = defaults[metric_key]
            sign_attr = ""
            if isinstance(raw_val, tuple):
                display_val, sign = raw_val
                if sign:
                    sign_attr = f' sign="{sign}"'
            else:
                display_val = raw_val
            unit_ref = "EarningsPerShare" if kind == "eps" else "TWD"
            scale = "0" if kind == "eps" else scale_monetary
            rows.append(
                f'<tr><td>{row_codes.get(metric_key, "9999")}</td>'
                f'<td><span class="zh">{label_zh}</span></td>'
                f'<td class="amt"><pre><ix:nonFraction name="{xbrl_name}" contextRef="{ctx_id}" '
                f'format="ixt:numdotdecimal" scale="{scale}"{sign_attr} unitRef="{unit_ref}">'
                f'{display_val}</ix:nonFraction></pre></td></tr>'
            )

    if extra_facts:
        for idx, fact_xml in enumerate(extra_facts):
            rows.append(f'<tr><td>99{idx}</td><td><span class="zh">補充列</span></td><td>{fact_xml}</td></tr>')

    head_meta = f"<META HTTP-EQUIV='Content-Type' CONTENT='text/html; charset={meta_charset}'>\r\n" if meta_charset else ""
    xml_decl = f'<?xml version="1.0" encoding="{xml_encoding}"?>\r\n' if xml_encoding else ""
    title_str = f" {code} {period} Financial report " if title == f"{code} {period} Financial report" else title
    html = (
        "<html>\r\n<head>\r\n"
        f"{head_meta}"
        f"{xml_decl}"
        f"<title>{title_str}</title>\r\n"
        "</head>\r\n<body>\r\n"
        f"<h4>{scope_line}</h4>\r\n"
        f"<p>{company_zh_note}</p>\r\n"
        "<div style='display:none'>\r\n"
        + "\r\n".join(contexts)
        + "\r\n"
        + units_xml
        + "\r\n</div>\r\n"
        "<table>\r\n"
        + "\r\n".join(rows)
        + "\r\n</table>\r\n"
        "<script>window.__ts = 'ignored-in-visible-hash';</script>\r\n"
        "</body>\r\n</html>\r\n"
    )
    return html.encode(encoding)


class EncodingAndReceiptTests(unittest.TestCase):
    def test_cp950_with_eten_char_and_punctuation_and_conflicting_headers(self):
        # 含 CP950/ETen 字「碁」(0xf9 0xd6) 與標點「～」(0xa1 0xe3)、「•」；檔頭同時宣告 big5 與 UTF-8
        raw = build_synthetic_ixbrl(
            code="3231",
            period="2026Q3",
            encoding="cp950",
            meta_charset="big5",
            xml_encoding="UTF-8",
            company_zh_note="配合原宏碁電腦股份有限公司測試～附註‧說明",
        )
        with self.assertRaises(UnicodeDecodeError):
            raw.decode("utf-8")
        with self.assertRaises(UnicodeDecodeError):
            raw.decode("big5")

        report = financials.extract_report(raw, _make_receipt(raw, code="3231", period="2026Q3"), "3231", "2026Q3", "general")
        self.assertEqual(report["status"], "ok")
        self.assertEqual(report["encoding"]["detected_encoding"], "cp950")
        self.assertTrue(report["encoding"]["encoding_mismatch"])
        self.assertEqual(report["metrics"]["operating_profit"]["value"], "1234567000")

        # 只有「～」（無「碁」）：big5 與 cp950 皆可解但相差 1 個標點字，不得被誤判成編碼歧義
        raw_tilde = build_synthetic_ixbrl(
            code="3231",
            period="2026Q3",
            encoding="cp950",
            meta_charset="big5",
            xml_encoding="big5",
            company_zh_note="合併營業利益～測試附註",
        )
        report_tilde = financials.extract_report(raw_tilde, _make_receipt(raw_tilde, code="3231", period="2026Q3"), "3231", "2026Q3")
        self.assertEqual(report_tilde["status"], "ok")
        self.assertEqual(report_tilde["encoding"]["detected_encoding"], "cp950")

    def test_utf8_and_big5_detection(self):
        for enc in ("utf-8", "big5"):
            raw = build_synthetic_ixbrl(code="2330", period="2027Q1", encoding=enc, meta_charset=enc, xml_encoding=enc)
            res = financials.extract_report(raw, _make_receipt(raw, code="2330", period="2027Q1"), "2330", "2027Q1", "general")
            self.assertEqual(res["encoding"]["detected_encoding"], enc)
            self.assertEqual(res["period"], "2027Q1")
            self.assertEqual(res["period_start"], "2027-01-01")
            self.assertEqual(res["period_end"], "2027-03-31")

    def test_unrecognized_or_corrupt_encoding_rejected(self):
        bad_payloads = [
            b"<html>\x00<body>broken</body></html>",
            b"\xff\xfe<\x00h\x00t\x00m\x00l\x00>",
            bytes(range(0x80, 0xFF)) * 4,
            b"<html><head><meta charset=big5></head><body>\x81\x40\xfe\xfd</body></html>",
        ]
        for raw in bad_payloads:
            with self.assertRaises(RelayError) as ctx:
                financials.decode_html_bytes(raw)
            self.assertIn(ctx.exception.code, ("financial_encoding_unrecognized", "financial_encoding_ambiguous"))

    def test_receipt_validation_rejects_bad_sha_url_host_params_and_timestamp(self):
        raw = build_synthetic_ixbrl()
        good = _make_receipt(raw)

        bad_sha = dict(good, sha256="0" * 64)
        with self.assertRaises(RelayError) as ctx:
            financials.validate_receipt(bad_sha, raw)
        self.assertEqual(ctx.exception.code, "financial_sha256_mismatch")

        for bad_url in ("http://mopsov.twse.com.tw/a", "ftp://x", "https://bad host/a", ""):
            with self.assertRaises(RelayError) as ctx:
                financials.validate_receipt(dict(good, url=bad_url), raw)
            self.assertEqual(ctx.exception.code, "financial_url_invalid")

        with self.assertRaises(RelayError) as ctx:
            financials.validate_receipt(dict(good, url="https://example.com/report.html"), raw)
        self.assertEqual(ctx.exception.code, "financial_url_host_not_allowed")

        # 缺 t164sb01 必要查詢參數時拒收
        with self.assertRaises(RelayError) as ctx:
            financials.extract_report(
                raw,
                _make_receipt(raw, url="https://mopsov.twse.com.tw/server-java/t164sb01"),
                "9901",
                "2026Q3",
            )
        self.assertEqual(ctx.exception.code, "financial_url_identity_mismatch")

        for bad_ts in ("2026-12-11T23:30:00", "not-a-date", ""):
            with self.assertRaises(RelayError) as ctx:
                financials.validate_receipt(dict(good, captured_at=bad_ts), raw)
            self.assertEqual(ctx.exception.code, "financial_captured_at_invalid")

        mops_url = "https://mopsov.twse.com.tw/server-java/t164sb01?step=1&CO_ID=2330&SYEAR=2026&SSEASON=3&REPORT_ID=C"
        with self.assertRaises(RelayError) as ctx:
            financials.extract_report(raw, _make_receipt(raw, url=mops_url), "9901", "2026Q3")
        self.assertEqual(ctx.exception.code, "financial_url_identity_mismatch")


class ExtractionBoundaryTests(unittest.TestCase):
    def test_wrong_company_and_wrong_quarter_rejected(self):
        raw_wrong_co = build_synthetic_ixbrl(code="2330", period="2026Q3")
        with self.assertRaises(RelayError) as ctx:
            financials.extract_report(raw_wrong_co, _make_receipt(raw_wrong_co, code="9901", period="2026Q3"), "9901", "2026Q3")
        self.assertEqual(ctx.exception.code, "financial_company_mismatch")

        raw_wrong_q = build_synthetic_ixbrl(code="9901", period="2026Q2")
        with self.assertRaises(RelayError) as ctx:
            financials.extract_report(raw_wrong_q, _make_receipt(raw_wrong_q, code="9901", period="2026Q3"), "9901", "2026Q3")
        self.assertEqual(ctx.exception.code, "financial_period_mismatch")

    def test_non_consolidated_scope_and_malformed_empty_xbrl_rejected(self):
        raw_parent = build_synthetic_ixbrl(scope_line="2026Q3 Parent Company Only Financial Report")
        with self.assertRaises(RelayError) as ctx:
            financials.extract_report(raw_parent, _make_receipt(raw_parent), "9901", "2026Q3")
        self.assertEqual(ctx.exception.code, "financial_scope_not_consolidated")

        # 標題正常但完全沒有任何 XBRL context 的壞檔，應報錯而非誤判為無單季數字
        raw_no_xbrl = build_synthetic_ixbrl(include_single_quarter=False)
        with self.assertRaises(RelayError) as ctx:
            financials.extract_report(raw_no_xbrl, _make_receipt(raw_no_xbrl), "9901", "2026Q3")
        self.assertEqual(ctx.exception.code, "financial_malformed_xbrl")

    def test_cumulative_column_mixed_in_is_ignored_and_fake_id_rejected(self):
        extra_ctxs = [
            '<xbrli:context id="From20260101To20260930"><xbrli:entity><xbrli:identifier>9901</xbrli:identifier></xbrli:entity><xbrli:period><xbrli:startDate>2026-01-01</xbrli:startDate><xbrli:endDate>2026-09-30</xbrli:endDate></xbrli:period></xbrli:context>',
            '<xbrli:context id="From20250701To20250930"><xbrli:entity><xbrli:identifier>9901</xbrli:identifier></xbrli:entity><xbrli:period><xbrli:startDate>2025-07-01</xbrli:startDate><xbrli:endDate>2025-09-30</xbrli:endDate></xbrli:period></xbrli:context>',
            '<xbrli:context id="From20260701To20260930_Seg"><xbrli:entity><xbrli:identifier>9901</xbrli:identifier><xbrli:segment><xbrldi:explicitMember dimension="d:Sub">d:SubA</xbrldi:explicitMember></xbrli:segment></xbrli:entity><xbrli:period><xbrli:startDate>2026-07-01</xbrli:startDate><xbrli:endDate>2026-09-30</xbrli:endDate></xbrli:period></xbrli:context>',
        ]
        extra_facts = [
            '<ix:nonFraction name="ifrs-full:ProfitLossFromOperatingActivities" contextRef="From20260101To20260930" format="ixt:numdotdecimal" scale="3" unitRef="TWD">9,999,999</ix:nonFraction>',
            '<ix:nonFraction name="ifrs-full:ProfitLossFromOperatingActivities" contextRef="From20250701To20250930" format="ixt:numdotdecimal" scale="3" unitRef="TWD">888,888</ix:nonFraction>',
            '<ix:nonFraction name="ifrs-full:ProfitLossFromOperatingActivities" contextRef="From20260701To20260930_Seg" format="ixt:numdotdecimal" scale="3" unitRef="TWD">777,777</ix:nonFraction>',
        ]
        raw = build_synthetic_ixbrl(extra_contexts=extra_ctxs, extra_facts=extra_facts)
        res = financials.extract_report(raw, _make_receipt(raw), "9901", "2026Q3")
        self.assertEqual(res["metrics"]["operating_profit"]["value"], "1234567000")
        self.assertEqual(res["metrics"]["operating_profit"]["context"]["id"], "From20260701To20260930")

        # 檢查營益率衍生數字也附有完整出處與輸入事實
        margin = res["derived"]["operating_margin"]
        self.assertTrue(margin["raw_field_name"])
        self.assertIn("operating_profit", margin["locator"])
        self.assertIn("raw_sha256", margin["source"])
        self.assertIn("operating_profit", margin["input_facts"])

        fake_raw = build_synthetic_ixbrl(
            context_id="From20260701To20260930",
            context_start="2026-01-01",
            context_end="2026-09-30",
        )
        fake_res = financials.extract_report(fake_raw, _make_receipt(fake_raw), "9901", "2026Q3")
        self.assertEqual(fake_res["status"], "no_single_quarter_data")
        self.assertEqual(fake_res["status_zh"], "無單季數字")
        self.assertEqual(fake_res["metrics"], {})

    def test_q4_annual_only_returns_no_single_quarter_data_without_subtraction(self):
        extra_ctxs = [
            '<xbrli:context id="From20260101To20261231"><xbrli:entity><xbrli:identifier>9901</xbrli:identifier></xbrli:entity><xbrli:period><xbrli:startDate>2026-01-01</xbrli:startDate><xbrli:endDate>2026-12-31</xbrli:endDate></xbrli:period></xbrli:context>',
            '<xbrli:context id="From20260101To20260930"><xbrli:entity><xbrli:identifier>9901</xbrli:identifier></xbrli:entity><xbrli:period><xbrli:startDate>2026-01-01</xbrli:startDate><xbrli:endDate>2026-09-30</xbrli:endDate></xbrli:period></xbrli:context>',
        ]
        extra_facts = [
            '<ix:nonFraction name="ifrs-full:ProfitLossFromOperatingActivities" contextRef="From20260101To20261231" format="ixt:numdotdecimal" scale="3" unitRef="TWD">5,000,000</ix:nonFraction>',
            '<ix:nonFraction name="ifrs-full:ProfitLossFromOperatingActivities" contextRef="From20260101To20260930" format="ixt:numdotdecimal" scale="3" unitRef="TWD">3,500,000</ix:nonFraction>',
        ]
        raw = build_synthetic_ixbrl(
            period="2026Q4",
            include_single_quarter=False,
            extra_contexts=extra_ctxs,
            extra_facts=extra_facts,
        )
        res = financials.extract_report(raw, _make_receipt(raw, period="2026Q4"), "9901", "2026Q4")
        self.assertEqual(res["status"], "no_single_quarter_data")
        self.assertEqual(res["status_zh"], "無單季數字")
        self.assertEqual(res["metrics"], {})
        self.assertEqual(len(res["available_duration_contexts"]), 2)

    def test_ambiguous_multiple_matches_and_missing_field_rejected(self):
        dup_fact = (
            '<ix:nonFraction name="ifrs-full:ProfitLossFromOperatingActivities" contextRef="From20260701To20260930" '
            'format="ixt:numdotdecimal" scale="3" unitRef="TWD">1,234,567</ix:nonFraction>'
        )
        raw_dup = build_synthetic_ixbrl(extra_facts=[dup_fact])
        with self.assertRaises(RelayError) as ctx:
            financials.extract_report(raw_dup, _make_receipt(raw_dup), "9901", "2026Q3")
        self.assertEqual(ctx.exception.code, "financial_ambiguous_fact")

        raw_missing = build_synthetic_ixbrl(skip_metrics={"net_profit_parent"})
        with self.assertRaises(RelayError) as ctx:
            financials.extract_report(raw_missing, _make_receipt(raw_missing), "9901", "2026Q3")
        self.assertEqual(ctx.exception.code, "financial_missing_metric")
        self.assertIn("net_profit_parent", ctx.exception.detail)

        # allow_partial=True 時保留其餘欄位並標 partial
        partial = financials.extract_report(raw_missing, _make_receipt(raw_missing), "9901", "2026Q3", allow_partial=True)
        self.assertEqual(partial["status"], "partial")
        self.assertEqual(partial["missing_metrics"], ["net_profit_parent"])
        self.assertIn("operating_profit", partial["metrics"])

    def test_units_thousands_and_yuan_negatives_and_thousands_separators(self):
        raw_k = build_synthetic_ixbrl(
            scale_monetary="3",
            values={
                "operating_profit": ("1,234,567", "-"),
                "revenue": "9,876,543",
                "basic_eps": ("1.25", "-"),
                "net_profit_parent": ("0", "-"),
            },
        )
        res_k = financials.extract_report(raw_k, _make_receipt(raw_k), "9901", "2026Q3")
        self.assertEqual(res_k["metrics"]["operating_profit"]["value"], "-1234567000")
        self.assertEqual(res_k["metrics"]["operating_profit"]["raw_unit_label"], "仟元")
        self.assertEqual(res_k["metrics"]["basic_eps"]["value"], "-1.25")
        self.assertEqual(res_k["metrics"]["net_profit_parent"]["value"], "0")

        raw_yuan = build_synthetic_ixbrl(
            scale_monetary="0",
            values={
                "operating_profit": "1,234,567",
                "revenue": "10,000,000",
                "basic_eps": "0.12",
                "net_profit_parent": "900,000",
            },
        )
        res_yuan = financials.extract_report(raw_yuan, _make_receipt(raw_yuan), "9901", "2026Q3")
        self.assertEqual(res_yuan["metrics"]["operating_profit"]["value"], "1234567")
        self.assertEqual(res_yuan["metrics"]["operating_profit"]["raw_unit_label"], "元")
        self.assertEqual(res_yuan["metrics"]["operating_profit"]["unit"], "TWD")

        raw_bad_comma = build_synthetic_ixbrl(values={"operating_profit": "1,23"})
        with self.assertRaises(RelayError) as ctx:
            financials.extract_report(raw_bad_comma, _make_receipt(raw_bad_comma), "9901", "2026Q3")
        self.assertEqual(ctx.exception.code, "financial_invalid_number")

    def test_file_not_found_page_and_provenance_fields(self):
        for enc in ("cp950", "utf-8"):
            raw_fnf = "<html><body><h4>檔案不存在!</h4></body></html>".encode(enc)
            res = financials.extract_report(
                raw_fnf,
                _make_receipt(raw_fnf, code="2883", period="2026Q3"),
                "2883",
                "2026Q3",
                "financial_holding",
            )
            self.assertEqual(res["status"], "file_not_found")
            self.assertEqual(res["status_zh"], "檔案不存在")

        raw_fh = build_synthetic_ixbrl(code="2883", period="2027Q2", company_type="financial_holding")
        res_fh = financials.extract_report(
            raw_fh,
            _make_receipt(raw_fh, code="2883", period="2027Q2"),
            "2883",
            "2027Q2",
            "financial_holding",
        )
        self.assertEqual(set(res_fh["metrics"]), {"net_revenue", "net_profit", "basic_eps", "net_profit_parent"})
        for m in res_fh["metrics"].values():
            self.assertEqual(m["period"], "2027Q2")
            self.assertEqual(m["basis"], "consolidated_single_quarter")
            self.assertTrue(m["raw_field_name"])
            self.assertTrue(m["unit"])
            self.assertTrue(m["locator"].startswith("ix:nonfraction["))
            self.assertIn("raw_sha256", m["source"])


class FinancialFactorTests(unittest.TestCase):
    def setUp(self):
        self.rubric_bundle = financials.load_rubric(RS32_DIR / "rubric.json")

    def _custom_rubric(self, from_period="2027Q1", to_period="2027Q2", levels=None, financial_factor=None):
        data = json.loads((RS32_DIR / "rubric.json").read_text("utf-8"))
        if financial_factor is not None:
            data["financialFactor"] = financial_factor
        else:
            data["financialFactor"] = {
                "periods": {"from": from_period, "to": to_period},
                "nonFinancial": f"一般公司比較{from_period}與{to_period}單季同口徑營業利益：{to_period}金額高於{from_period}即為本業改善；營益率與EPS須另行揭露，不作為得分必要條件。",
                "financial": f"金融業比較{from_period}與{to_period}單季同口徑淨收益與本期淨利；兩者{to_period}均高於{from_period}才算獲利改善，不套用一般公司的營業利益口徑。",
            }
        if levels is not None:
            data["levels"] = levels
        return financials.load_rubric(json.dumps(data, ensure_ascii=False).encode("utf-8"))

    def _make_period_map(self, code: str, company_type: str, p1: tuple[str, dict], p2: tuple[str, dict]) -> dict:
        out = {}
        for period, vals in (p1, p2):
            raw = build_synthetic_ixbrl(code=code, period=period, company_type=company_type, values=vals)
            out[period] = financials.extract_report(raw, _make_receipt(raw, code=code, period=period), code, period, company_type)
        return out

    def test_rs32_19_companies_and_holdings_regression(self):
        result = financials.regress_rs32(RS32_DIR / "financial-inputs.json", RS32_DIR / "rubric.json")
        self.assertTrue(result["factor_parity_ok"], result["factor_mismatches"])

        by_code = {row["company_code"]: row for row in result["factor_results"]}
        self.assertEqual(len(by_code), 21)
        for code in ("6781", "6446", "3491"):
            self.assertEqual(by_code[code]["status"], "suggested")
            self.assertEqual(by_code[code]["suggested_level"], 0)
        for code in ("2883", "2882"):
            self.assertEqual(by_code[code]["status"], "unknown")
            self.assertIsNone(by_code[code]["suggested_level"])
            self.assertEqual(by_code[code]["reason_code"], "file_not_found")
        for code, row in by_code.items():
            if code not in ("6781", "6446", "3491", "2883", "2882"):
                self.assertEqual(row["status"], "suggested")
                self.assertEqual(row["suggested_level"], 1)
                comp = row["comparisons"][0]
                self.assertTrue(comp["from_raw_field_name"])
                self.assertTrue(comp["to_locator"])
                self.assertIsNotNone(comp["to_source"])

    def test_equal_loss_to_profit_loss_narrowed_and_holding_partial_increase(self):
        rb = self._custom_rubric("2027Q1", "2027Q2")

        eq_map = self._make_period_map(
            "9901", "general",
            ("2027Q1", {"operating_profit": "1,000"}),
            ("2027Q2", {"operating_profit": "1,000"}),
        )
        res_eq = financials.evaluate_financial_factor("9901", "general", eq_map, rb)
        self.assertEqual(res_eq["status"], "suggested")
        self.assertEqual(res_eq["suggested_level"], 0)
        self.assertEqual(res_eq["outcome"], "unchanged")

        ltp_map = self._make_period_map(
            "9902", "general",
            ("2027Q1", {"operating_profit": ("500", "-")}),
            ("2027Q2", {"operating_profit": "200"}),
        )
        res_ltp = financials.evaluate_financial_factor("9902", "general", ltp_map, rb)
        self.assertEqual(res_ltp["suggested_level"], 1)
        self.assertEqual(res_ltp["outcome"], "loss_to_profit")

        ln_map = self._make_period_map(
            "9903", "general",
            ("2027Q1", {"operating_profit": ("500", "-")}),
            ("2027Q2", {"operating_profit": ("200", "-")}),
        )
        res_ln = financials.evaluate_financial_factor("9903", "general", ln_map, rb)
        self.assertEqual(res_ln["suggested_level"], 1)
        self.assertEqual(res_ln["outcome"], "loss_narrowed")
        self.assertTrue(res_ln["comparisons"][0]["still_negative"])

        fh_only_rev = self._make_period_map(
            "2883", "financial_holding",
            ("2027Q1", {"net_revenue": "5,000", "net_profit": "2,000"}),
            ("2027Q2", {"net_revenue": "6,000", "net_profit": "1,900"}),
        )
        res_fh1 = financials.evaluate_financial_factor("2883", "financial_holding", fh_only_rev, rb)
        self.assertEqual(res_fh1["suggested_level"], 0)
        self.assertEqual(res_fh1["outcome"], "partial_increase")

        fh_only_profit = self._make_period_map(
            "2883", "financial_holding",
            ("2027Q1", {"net_revenue": "5,000", "net_profit": "2,000"}),
            ("2027Q2", {"net_revenue": "5,000", "net_profit": "2,500"}),
        )
        res_fh2 = financials.evaluate_financial_factor("2883", "financial_holding", fh_only_profit, rb)
        self.assertEqual(res_fh2["suggested_level"], 0)
        self.assertEqual(res_fh2["outcome"], "partial_increase")

        fh_both = self._make_period_map(
            "2883", "financial_holding",
            ("2027Q1", {"net_revenue": "5,000", "net_profit": "2,000"}),
            ("2027Q2", {"net_revenue": "5,500", "net_profit": "2,200"}),
        )
        res_fh_ok = financials.evaluate_financial_factor("2883", "financial_holding", fh_both, rb)
        self.assertEqual(res_fh_ok["suggested_level"], 1)
        self.assertEqual(res_fh_ok["outcome"], "both_increased")

    def test_missing_data_identity_mismatch_and_unspecified_rubric_return_unknown(self):
        rb = self._custom_rubric("2027Q1", "2027Q2")
        eq_map = self._make_period_map(
            "9901", "general",
            ("2027Q1", {"operating_profit": "1,000"}),
            ("2027Q2", {"operating_profit": "1,500"}),
        )

        # 規則檔文字與 periods 不一致或句尾附加未定義條件／未知欄位，皆須回 unknown
        rb_mismatch_rule = self._custom_rubric(
            financial_factor={
                "periods": {"from": "2027Q1", "to": "2027Q2"},
                "nonFinancial": "一般公司比較2026Q2與2026Q3單季同口徑營業利益：2026Q3金額高於2026Q2即為本業改善。",
            }
        )
        res_rule = financials.evaluate_financial_factor("9901", "general", eq_map, rb_mismatch_rule)
        self.assertEqual(res_rule["status"], "unknown")
        self.assertIsNone(res_rule["suggested_level"])
        self.assertEqual(res_rule["reason_code"], "rubric_rule_unsupported")

        # 一般公司句尾加條件（必須 fullmatch 拒收）
        rb_tail_general = self._custom_rubric(
            financial_factor={
                "periods": {"from": "2027Q1", "to": "2027Q2"},
                "nonFinancial": "一般公司比較2027Q1與2027Q2單季同口徑營業利益：2027Q2金額高於2027Q1即為本業改善，但增幅須達10%才給1。",
            }
        )
        res_tail_g = financials.evaluate_financial_factor("9901", "general", eq_map, rb_tail_general)
        self.assertEqual(res_tail_g["status"], "unknown")
        self.assertEqual(res_tail_g["reason_code"], "rubric_rule_unsupported")

        # 金控句尾加條件（必須 fullmatch 拒收）
        fh_map = self._make_period_map(
            "2883", "financial_holding",
            ("2027Q1", {"net_revenue": "5,000", "net_profit": "2,000"}),
            ("2027Q2", {"net_revenue": "5,500", "net_profit": "2,200"}),
        )
        rb_tail_fh = self._custom_rubric(
            financial_factor={
                "periods": {"from": "2027Q1", "to": "2027Q2"},
                "financial": "金融業比較2027Q1與2027Q2單季同口徑淨收益與本期淨利；兩者2027Q2均高於2027Q1才算獲利改善，但須扣掉股利收入。",
            }
        )
        res_tail_fh = financials.evaluate_financial_factor("2883", "financial_holding", fh_map, rb_tail_fh)
        self.assertEqual(res_tail_fh["status"], "unknown")
        self.assertEqual(res_tail_fh["reason_code"], "rubric_rule_unsupported")

        # financialFactor 含不認得的鍵也須回 unknown
        rb_unknown_key = self._custom_rubric(
            financial_factor={
                "periods": {"from": "2027Q1", "to": "2027Q2"},
                "nonFinancial": "一般公司比較2027Q1與2027Q2單季同口徑營業利益：2027Q2金額高於2027Q1即為本業改善；營益率與EPS須另行揭露，不作為得分必要條件。",
                "minGrowthPct": 10,
            }
        )
        res_uk = financials.evaluate_financial_factor("9901", "general", eq_map, rb_unknown_key)
        self.assertEqual(res_uk["status"], "unknown")
        self.assertEqual(res_uk["reason_code"], "rubric_rule_unsupported")

        # 兩季報告放反或放入別家公司報告，不得算出分數
        swapped = {"2027Q1": eq_map["2027Q2"], "2027Q2": eq_map["2027Q1"]}
        res_swap = financials.evaluate_financial_factor("9901", "general", swapped, rb)
        self.assertEqual(res_swap["status"], "unknown")
        self.assertEqual(res_swap["reason_code"], "report_identity_mismatch")

        res_wrong_co = financials.evaluate_financial_factor("2330", "general", eq_map, rb)
        self.assertEqual(res_wrong_co["status"], "unknown")
        self.assertEqual(res_wrong_co["reason_code"], "report_identity_mismatch")

        rb_missing_level = self._custom_rubric(levels={"0": "零"})
        res_lvl = financials.evaluate_financial_factor("9901", "general", eq_map, rb_missing_level)
        self.assertEqual(res_lvl["status"], "unknown")
        self.assertIsNone(res_lvl["suggested_level"])
        self.assertEqual(res_lvl["reason_code"], "rubric_level_undefined")

        rb_bad_periods = self._custom_rubric(financial_factor={"periods": {"from": "2027Q1", "to": "2027Q1"}, "nonFinancial": "x"})
        res_per = financials.evaluate_financial_factor("9901", "general", eq_map, rb_bad_periods)
        self.assertEqual(res_per["status"], "unknown")
        self.assertEqual(res_per["reason_code"], "rubric_periods_unsupported")

        res_miss = financials.evaluate_financial_factor("9901", "general", {"2027Q1": eq_map["2027Q1"]}, rb)
        self.assertEqual(res_miss["status"], "unknown")
        self.assertIsNone(res_miss["suggested_level"])
        self.assertEqual(res_miss["reason_code"], "missing_period_data")


class EpsAndRestatementTests(unittest.TestCase):
    def test_published_quarterly_eps_separates_reported_and_computed_without_causal_text(self):
        raw = build_synthetic_ixbrl(
            code="3231",
            period="2026Q3",
            values={"basic_eps": "5.74", "net_profit_parent": "18,401,661"},
        )
        report = financials.extract_report(raw, _make_receipt(raw, code="3231", period="2026Q3"), "3231", "2026Q3", "general")
        eps = financials.compute_published_eps(
            report,
            share_count="3200000000",
            share_source="caller:model-2026-09-17",
        )
        self.assertEqual(eps["period"], "2026Q3")
        self.assertEqual(eps["reported_basic_eps"]["value"], "5.74")
        self.assertEqual(eps["reported_basic_eps"]["raw_display_value"], "5.74")
        self.assertEqual(eps["reported_basic_eps"]["raw_sign"], "")
        self.assertEqual(eps["computed_eps"]["share_source"], "caller:model-2026-09-17")
        expected_frac = Fraction(18401661000, 3200000000)
        self.assertEqual(eps["computed_eps"]["exact_fraction"]["numerator"], str(expected_frac.numerator))
        self.assertEqual(eps["computed_eps"]["exact_fraction"]["denominator"], str(expected_frac.denominator))
        self.assertEqual(eps["computed_eps"]["value_4dp"], "5.7505")
        self.assertEqual(eps["computed_eps"]["value_2dp"], "5.75")
        self.assertEqual(eps["difference"]["computed_minus_reported_2dp"], "0.01")
        self.assertFalse(eps["difference"]["matches_at_2dp"])
        self.assertNotIn("reason", eps["difference"])
        self.assertNotIn("cause", eps["difference"])

        with self.assertRaises(RelayError) as ctx:
            financials.compute_published_eps(report, share_count=3200000000.0, share_source="x")
        self.assertEqual(ctx.exception.code, "financial_float_forbidden")

        with self.assertRaises(RelayError) as ctx:
            financials.compute_published_eps(report, share_count="3200000000", share_source="")
        self.assertEqual(ctx.exception.code, "financial_share_source_required")

    def test_eps_requires_period_same_company_and_forbids_periodless_4q_sum(self):
        raw = build_synthetic_ixbrl(code="3231", period="2026Q3")
        report = financials.extract_report(raw, _make_receipt(raw, code="3231", period="2026Q3"), "3231", "2026Q3")
        with self.assertRaises(RelayError) as ctx:
            financials.compute_published_eps(dict(report, period=""))
        self.assertEqual(ctx.exception.code, "financial_period_required")

        raw_q1 = build_synthetic_ixbrl(code="9901", period="2026Q1")
        raw_q2 = build_synthetic_ixbrl(code="9901", period="2026Q2")
        q1 = financials.compute_published_eps(
            financials.extract_report(raw_q1, _make_receipt(raw_q1, code="9901", period="2026Q1"), "9901", "2026Q1"),
            share_count="1000000000",
            share_source="caller:shares",
        )
        q2 = financials.compute_published_eps(
            financials.extract_report(raw_q2, _make_receipt(raw_q2, code="9901", period="2026Q2"), "9901", "2026Q2"),
            share_count="1000000000",
            share_source="caller:shares",
        )
        summary_no_sum = financials.summarize_published_eps_quarters([q2, q1])
        self.assertEqual(summary_no_sum["periods"], ["2026Q1", "2026Q2"])
        self.assertNotIn("sum", summary_no_sum)

        summary_with_sum = financials.summarize_published_eps_quarters([q2, q1], include_sum=True)
        self.assertEqual(summary_with_sum["sum"]["periods"], ["2026Q1", "2026Q2"])
        self.assertEqual(summary_with_sum["sum"]["reported_basic_eps_sum"], "5.00")

        with self.assertRaises(RelayError) as ctx:
            financials.summarize_published_eps_quarters([dict(q1, period=None)])
        self.assertEqual(ctx.exception.code, "financial_period_required")

        # 混入不同公司 EPS 或指標公司代號不符必須拒收
        raw_other = build_synthetic_ixbrl(code="2330", period="2026Q3")
        q_other = financials.compute_published_eps(
            financials.extract_report(raw_other, _make_receipt(raw_other, code="2330", period="2026Q3"), "2330", "2026Q3")
        )
        with self.assertRaises(RelayError) as ctx:
            financials.summarize_published_eps_quarters([q1, q_other])
        self.assertEqual(ctx.exception.code, "financial_company_mismatch")

        bad_metric_co = json.loads(json.dumps(report))
        bad_metric_co["metrics"]["basic_eps"]["company_code"] = "2330"
        with self.assertRaises(RelayError) as ctx:
            financials.compute_published_eps(bad_metric_co)
        self.assertEqual(ctx.exception.code, "financial_company_mismatch")

    def test_restated_same_company_same_period_keeps_both_and_never_auto_picks(self):
        raw_v1 = build_synthetic_ixbrl(code="9901", period="2026Q3", values={"operating_profit": "1,000,000"})
        raw_v2 = build_synthetic_ixbrl(code="9901", period="2026Q3", values={"operating_profit": "1,200,000"})
        r1 = financials.extract_report(raw_v1, _make_receipt(raw_v1, captured_at="2026-11-10T10:00:00+08:00"), "9901", "2026Q3")
        r2 = financials.extract_report(raw_v2, _make_receipt(raw_v2, captured_at="2026-11-20T10:00:00+08:00"), "9901", "2026Q3")

        consolidated = financials.consolidate_reports([r1, r2])
        slot = consolidated[("9901", "2026Q3")]
        self.assertEqual(slot["status"], "restated")
        self.assertTrue(slot["restated"])
        self.assertIsNone(slot["selected"])
        self.assertEqual(len(slot["versions"]), 2)
        self.assertEqual(slot["differing_metrics"][0]["metric"], "operating_profit")

        raw_q2 = build_synthetic_ixbrl(code="9901", period="2026Q2", values={"operating_profit": "900,000"})
        r_q2 = financials.extract_report(raw_q2, _make_receipt(raw_q2, code="9901", period="2026Q2"), "9901", "2026Q2")
        rb = financials.load_rubric(RS32_DIR / "rubric.json")
        fac = financials.evaluate_financial_factor("9901", "general", {"2026Q2": r_q2, "2026Q3": slot}, rb)
        self.assertEqual(fac["status"], "unknown")
        self.assertIsNone(fac["suggested_level"])
        self.assertEqual(fac["reason_code"], "restated_conflict")

        eps = financials.compute_published_eps(slot, share_count="1000000000", share_source="caller:test")
        self.assertEqual(eps["status"], "restated")
        self.assertTrue(eps["restated"])
        self.assertIsNone(eps["selected"])
        self.assertEqual(len(eps["versions"]), 2)

        # 數值等價但字串尾零不同（2.5 vs 2.50），不得誤判為 restated
        raw_eps_25 = build_synthetic_ixbrl(code="9901", period="2026Q3", values={"operating_profit": "1,000,000", "basic_eps": "2.5"})
        r1_25 = financials.extract_report(raw_eps_25, _make_receipt(raw_eps_25, captured_at="2026-11-11T10:00:00+08:00"), "9901", "2026Q3")
        same_cons = financials.consolidate_reports([r1, r1_25])
        self.assertEqual(same_cons[("9901", "2026Q3")]["status"], "ok")
        self.assertFalse(same_cons[("9901", "2026Q3")]["restated"])

        # 一份有值、另一份缺欄位（partial）：標 report_conflict 而非誤標 restated
        raw_partial_missing = build_synthetic_ixbrl(
            code="9901",
            period="2026Q3",
            values={"operating_profit": "1,000,000"},
            skip_metrics={"net_profit_parent"},
        )
        r_partial = financials.extract_report(
            raw_partial_missing,
            _make_receipt(raw_partial_missing, captured_at="2026-11-12T10:00:00+08:00"),
            "9901",
            "2026Q3",
            allow_partial=True,
        )
        inc_cons = financials.consolidate_reports([r1, r_partial])
        self.assertEqual(inc_cons[("9901", "2026Q3")]["status"], "report_conflict")
        self.assertFalse(inc_cons[("9901", "2026Q3")]["restated"])
        self.assertEqual(inc_cons[("9901", "2026Q3")]["conflict_reason"], "incomplete_version_mismatch")

        # 一份有單季欄、另一份無單季欄：標 report_conflict 而非空 differing_metrics 的 restated
        raw_no_sq = build_synthetic_ixbrl(
            code="9901",
            period="2026Q3",
            include_single_quarter=False,
            extra_contexts=['<xbrli:context id="From20260101To20260930"><xbrli:entity><xbrli:identifier>9901</xbrli:identifier></xbrli:entity><xbrli:period><xbrli:startDate>2026-01-01</xbrli:startDate><xbrli:endDate>2026-09-30</xbrli:endDate></xbrli:period></xbrli:context>'],
        )
        r_no_sq = financials.extract_report(raw_no_sq, _make_receipt(raw_no_sq), "9901", "2026Q3")
        mixed = financials.consolidate_reports([r1, r_no_sq])
        self.assertEqual(mixed[("9901", "2026Q3")]["status"], "report_conflict")
        self.assertFalse(mixed[("9901", "2026Q3")]["restated"])


class CliAndRealSampleTests(unittest.TestCase):
    def test_cli_extract_evaluate_partial_and_error_exit_code(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp_dir = Path(tmp)
            raw_q2 = build_synthetic_ixbrl(code="9901", period="2026Q2", values={"operating_profit": "1,000,000"})
            raw_q3 = build_synthetic_ixbrl(code="9901", period="2026Q3", values={"operating_profit": "1,500,000"})
            raw_fnf_q3 = "<html><body><h4>檔案不存在</h4></body></html>".encode("utf-8")
            # 第二家公司 9902 的 Q3 缺 operating_profit，第三家 9903 有 Q2 但 Q3 是壞檔（重複 fact），都不應拖垮 9901
            raw_9902_q2 = build_synthetic_ixbrl(code="9902", period="2026Q2", values={"operating_profit": "500,000"})
            raw_9902_q3_partial = build_synthetic_ixbrl(code="9902", period="2026Q3", skip_metrics={"operating_profit"})
            raw_9903_q2 = build_synthetic_ixbrl(code="9903", period="2026Q2", values={"operating_profit": "300,000"})
            dup_9903 = (
                '<ix:nonFraction name="ifrs-full:ProfitLossFromOperatingActivities" contextRef="From20260701To20260930" '
                'format="ixt:numdotdecimal" scale="3" unitRef="TWD">1,234,567</ix:nonFraction>'
            )
            raw_9903_bad = build_synthetic_ixbrl(code="9903", period="2026Q3", extra_facts=[dup_9903])

            p_q2 = tmp_dir / "q2.html"
            p_q3 = tmp_dir / "q3.html"
            p_fnf_q3 = tmp_dir / "fnf_q3.html"
            p_9902_q2 = tmp_dir / "9902_q2.html"
            p_9902_q3 = tmp_dir / "9902_q3.html"
            p_9903_q2 = tmp_dir / "9903_q2.html"
            p_9903_q3 = tmp_dir / "9903_q3.html"
            p_q2.write_bytes(raw_q2)
            p_q3.write_bytes(raw_q3)
            p_fnf_q3.write_bytes(raw_fnf_q3)
            p_9902_q2.write_bytes(raw_9902_q2)
            p_9902_q3.write_bytes(raw_9902_q3_partial)
            p_9903_q2.write_bytes(raw_9903_q2)
            p_9903_q3.write_bytes(raw_9903_bad)

            rec_q3 = tmp_dir / "q3.receipt.json"
            rec_q3.write_text(json.dumps(_make_receipt(raw_q3, code="9901", period="2026Q3")), encoding="utf-8")

            stdout = io.StringIO()
            with contextlib.redirect_stdout(stdout):
                rc = extract_financials.main([
                    "extract",
                    "--html", str(p_q3),
                    "--code", "9901",
                    "--period", "2026Q3",
                    "--receipt", str(rec_q3),
                    "--shares", "1000000000",
                    "--share-source", "caller:test",
                ])
            self.assertEqual(rc, 0)
            ext_out = json.loads(stdout.getvalue())
            self.assertEqual(ext_out["metrics"]["operating_profit"]["value"], "1500000000")
            self.assertEqual(ext_out["published_eps"]["computed_eps"]["value_2dp"], "1.00")

            clean_manifest = tmp_dir / "clean_manifest.json"
            clean_manifest.write_text(
                json.dumps(
                    {
                        "reports": [
                            {"html_path": "q2.html", "receipt": _make_receipt(raw_q2, code="9901", period="2026Q2"), "company_code": "9901", "period": "2026Q2", "company_type": "general"},
                            {"html_path": "q3.html", "receipt": _make_receipt(raw_q3, code="9901", period="2026Q3"), "company_code": "9901", "period": "2026Q3", "company_type": "general"},
                        ],
                        "share_counts": {
                            "9901": {"share_count": "1000000000", "share_source": "caller:fallback"},
                        },
                    }
                ),
                encoding="utf-8",
            )
            stdout_clean = io.StringIO()
            with contextlib.redirect_stdout(stdout_clean):
                rc_clean = extract_financials.main([
                    "evaluate",
                    "--manifest", str(clean_manifest),
                    "--rubric", str(RS32_DIR / "rubric.json"),
                ])
            self.assertEqual(rc_clean, 0)
            clean_ev = json.loads(stdout_clean.getvalue())
            self.assertEqual(clean_ev["companies"][0]["published_eps"]["quarters"][0]["computed_eps"]["value_2dp"], "1.00")

            manifest_path = tmp_dir / "manifest.json"
            manifest_path.write_text(
                json.dumps(
                    {
                        "reports": [
                            {"html_path": "q2.html", "receipt": _make_receipt(raw_q2, code="9901", period="2026Q2"), "company_code": "9901", "period": "2026Q2", "company_type": "general"},
                            {"html_path": "q3.html", "receipt": _make_receipt(raw_q3, code="9901", period="2026Q3"), "company_code": "9901", "period": "2026Q3", "company_type": "general"},
                            {"html_path": "fnf_q3.html", "receipt": _make_receipt(raw_fnf_q3, code="9901", period="2026Q3"), "company_code": "9901", "period": "2026Q3", "company_type": "general"},
                            {"html_path": "9902_q2.html", "receipt": _make_receipt(raw_9902_q2, code="9902", period="2026Q2"), "company_code": "9902", "period": "2026Q2", "company_type": "general"},
                            {"html_path": "9902_q3.html", "receipt": _make_receipt(raw_9902_q3_partial, code="9902", period="2026Q3"), "company_code": "9902", "period": "2026Q3", "company_type": "general"},
                            {"html_path": "9903_q2.html", "receipt": _make_receipt(raw_9903_q2, code="9903", period="2026Q2"), "company_code": "9903", "period": "2026Q2", "company_type": "general"},
                            {"html_path": "9903_q3.html", "receipt": _make_receipt(raw_9903_bad, code="9903", period="2026Q3"), "company_code": "9903", "period": "2026Q3", "company_type": "general"},
                        ],
                        "share_counts": {
                            "9901:2026Q3": {"share_count": "1000000000", "share_source": "caller:test"},
                        },
                    }
                ),
                encoding="utf-8",
            )
            stdout2 = io.StringIO()
            with contextlib.redirect_stdout(stdout2):
                rc2 = extract_financials.main([
                    "evaluate",
                    "--manifest", str(manifest_path),
                    "--rubric", str(RS32_DIR / "rubric.json"),
                ])
            self.assertEqual(rc2, 3)
            ev_out = json.loads(stdout2.getvalue())
            by_co = {c["company_code"]: c for c in ev_out["companies"]}
            self.assertEqual(by_co["9901"]["financial_factor"]["suggested_level"], 1)
            self.assertEqual(len(by_co["9901"]["periods"]["2026Q3"]["other_attempts"]), 1)
            self.assertEqual(by_co["9901"]["periods"]["2026Q3"]["other_attempts"][0]["status"], "file_not_found")
            self.assertEqual(by_co["9902"]["financial_factor"]["status"], "unknown")
            self.assertEqual(by_co["9902"]["financial_factor"]["reason_code"], "missing_required_metric")
            self.assertEqual(by_co["9903"]["periods"]["2026Q3"]["status"], "extraction_error")
            self.assertEqual(by_co["9903"]["financial_factor"]["status"], "unknown")
            self.assertEqual(by_co["9903"]["financial_factor"]["reason_code"], "extraction_error")
            self.assertEqual(by_co["9903"]["financial_factor"]["detail"], "2026Q3")

            # share_counts 打錯鍵名或漏填欄位時不可靜默忽略
            for bad_sc, expected_err_code in (
                ({"9901:2026Q3": {"share_source": "missing_count"}}, "financial_invalid_share_count"),
                ({"9901:2026Q3": {"share_count": "1000000000"}}, "financial_share_source_required"),
                ({"9901:2026Q9": {"share_count": "1000000000", "share_source": "typo_period"}}, "financial_share_counts_invalid_key"),
                ({"9999": {"share_count": "1000000000", "share_source": "unknown_co"}}, "financial_share_counts_invalid_key"),
            ):
                bad_manifest = tmp_dir / "bad_manifest.json"
                bad_manifest.write_text(
                    json.dumps(
                        {
                            "reports": [
                                {"html_path": "q3.html", "receipt": _make_receipt(raw_q3, code="9901", period="2026Q3"), "company_code": "9901", "period": "2026Q3"},
                            ],
                            "share_counts": bad_sc,
                        }
                    ),
                    encoding="utf-8",
                )
                stdout_bad_sc = io.StringIO()
                with contextlib.redirect_stdout(stdout_bad_sc):
                    rc_bad_sc = extract_financials.main([
                        "evaluate",
                        "--manifest", str(bad_manifest),
                        "--rubric", str(RS32_DIR / "rubric.json"),
                    ])
                self.assertEqual(rc_bad_sc, 2)
                self.assertEqual(json.loads(stdout_bad_sc.getvalue())["code"], expected_err_code)

            stdout3 = io.StringIO()
            with contextlib.redirect_stdout(stdout3):
                rc3 = extract_financials.main([
                    "extract",
                    "--html", str(p_q3),
                    "--code", "2330",
                    "--period", "2026Q3",
                    "--receipt", str(rec_q3),
                ])
            self.assertEqual(rc3, 2)
            err_out = json.loads(stdout3.getvalue())
            self.assertEqual(err_out["code"], "financial_url_identity_mismatch")

            # regress-rs32 空清單不可回通過（須 exit 2）
            empty_inputs = tmp_dir / "empty-inputs.json"
            empty_inputs.write_text(json.dumps({"companies": []}), encoding="utf-8")
            stdout_empty = io.StringIO()
            with contextlib.redirect_stdout(stdout_empty):
                rc_empty = extract_financials.main([
                    "regress-rs32",
                    "--rs32-inputs", str(empty_inputs),
                    "--rubric", str(RS32_DIR / "rubric.json"),
                ])
            self.assertEqual(rc_empty, 2)
            self.assertFalse(json.loads(stdout_empty.getvalue())["factor_parity_ok"])

    def test_rs32_3231_q3_sample_recomputation_and_fingerprint_diff(self):
        require_sample = os.environ.get("RELAY_REQUIRE_FINANCIAL_SAMPLE") == "1"
        if not DEFAULT_SAMPLE_3231_Q3.is_file():
            if require_sample:
                self.fail(f"missing sample html: {DEFAULT_SAMPLE_3231_Q3}")
            self.skipTest("local 3231 Q3 sample html not present outside dev machine")

        receipt = {
            "url": "https://mopsov.twse.com.tw/server-java/t164sb01?step=1&CO_ID=3231&SYEAR=2026&SSEASON=3&REPORT_ID=C",
            "sha256": SAMPLE_3231_Q3_SHA256,
            "captured_at": "2026-12-11T23:33:00+08:00",
        }
        res = financials.regress_rs32(
            RS32_DIR / "financial-inputs.json",
            RS32_DIR / "rubric.json",
            sample_html_path=DEFAULT_SAMPLE_3231_Q3,
            sample_receipt=receipt,
        )
        self.assertTrue(res["factor_parity_ok"])
        s3231 = res["sample_3231_q3"]
        self.assertIsNotNone(s3231)
        self.assertTrue(s3231["all_numbers_match"])
        self.assertEqual(s3231["encoding"]["detected_encoding"], "cp950")
        self.assertTrue(s3231["encoding"]["encoding_mismatch"])
        self.assertEqual(s3231["newly_extracted_metrics"]["net_profit_parent"], "18401661000")
        self.assertFalse(s3231["fingerprint_comparison"]["raw_matches_rs32_rendered"])
        self.assertEqual(len(res["other_originals"]), 41)
        self.assertTrue(all(row["label_zh"] == "未重算" for row in res["other_originals"]))


class T3FinancialsFixesTests(unittest.TestCase):
    def test_evaluate_isolates_missing_receipt_bad_port_and_whitespace_code_with_nonzero_exit(self):
        raw_ok = build_synthetic_ixbrl(code="9901", period="2026Q3")
        with self.assertRaises(RelayError) as port_ctx:
            financials.validate_receipt(
                _make_receipt(raw_ok, url="https://mopsov.twse.com.tw:abc/server-java/t164sb01?step=1&CO_ID=9901&SYEAR=2026&SSEASON=3&REPORT_ID=C"),
                raw_ok,
            )
        self.assertEqual(port_ctx.exception.code, "financial_url_invalid")

        with tempfile.TemporaryDirectory() as tmp:
            tmp_dir = Path(tmp)
            raw_q2 = build_synthetic_ixbrl(code="9901", period="2026Q2", values={"operating_profit": "1,000,000"})
            raw_q3 = build_synthetic_ixbrl(code="9901", period="2026Q3", values={"operating_profit": "1,500,000"})
            raw_9902 = build_synthetic_ixbrl(code="9902", period="2026Q3")
            raw_9903 = build_synthetic_ixbrl(code="9903", period="2026Q3")
            raw_9904 = build_synthetic_ixbrl(code="9904", period="2026Q3")

            (tmp_dir / "9901_q2.html").write_bytes(raw_q2)
            (tmp_dir / "9901_q3.html").write_bytes(raw_q3)
            (tmp_dir / "9902_q3.html").write_bytes(raw_9902)
            (tmp_dir / "9903_q3.html").write_bytes(raw_9903)
            (tmp_dir / "9904_q3.html").write_bytes(raw_9904)

            manifest_path = tmp_dir / "manifest.json"
            manifest_path.write_text(
                json.dumps(
                    {
                        "reports": [
                            {"html_path": "9901_q2.html", "receipt": _make_receipt(raw_q2, code="9901", period="2026Q2"), "company_code": "9901", "period": "2026Q2", "company_type": "general"},
                            {"html_path": "9901_q3.html", "receipt": _make_receipt(raw_q3, code="9901", period="2026Q3"), "company_code": "9901", "period": "2026Q3", "company_type": "general"},
                            # 9902: 缺 receipt
                            {"html_path": "9902_q3.html", "company_code": "9902", "period": "2026Q3", "company_type": "general"},
                            # 9903: 網址埠號非數字
                            {
                                "html_path": "9903_q3.html",
                                "receipt": _make_receipt(
                                    raw_9903,
                                    url="https://mopsov.twse.com.tw:abc/server-java/t164sb01?step=1&CO_ID=9903&SYEAR=2026&SSEASON=3&REPORT_ID=C",
                                ),
                                "company_code": "9903",
                                "period": "2026Q3",
                                "company_type": "general",
                            },
                            # 9904: 公司代號前後有空白且 company_type 不同於後續正常 9904，不得拖垮整批或污染正常 9904 的類型
                            {"html_path": "9904_q3.html", "receipt": _make_receipt(raw_9904, code="9904", period="2026Q3"), "company_code": " 9904 ", "period": "2026Q3", "company_type": "financial_holding"},
                            {"html_path": "9904_q3.html", "receipt": _make_receipt(raw_9904, code="9904", period="2026Q3"), "company_code": "9904", "period": "2026Q3", "company_type": "general"},
                            # 無效鍵值筆也不可中斷 9901
                            {"html_path": "9904_q3.html", "receipt": _make_receipt(raw_9904, code="9904", period="2026Q3"), "company_code": "BAD!", "period": "2026Q3", "company_type": "general"},
                        ]
                    }
                ),
                encoding="utf-8",
            )

            stdout = io.StringIO()
            with contextlib.redirect_stdout(stdout):
                rc = extract_financials.main([
                    "evaluate",
                    "--manifest", str(manifest_path),
                    "--rubric", str(RS32_DIR / "rubric.json"),
                ])
            self.assertEqual(rc, 3)
            ev_out = json.loads(stdout.getvalue())
            by_co = {c["company_code"]: c for c in ev_out["companies"]}
            self.assertEqual(by_co["9901"]["financial_factor"]["status"], "suggested")
            self.assertEqual(by_co["9901"]["financial_factor"]["suggested_level"], 1)

            self.assertEqual(by_co["9902"]["periods"]["2026Q3"]["status"], "extraction_error")
            self.assertEqual(by_co["9902"]["periods"]["2026Q3"]["versions"][0]["reason_code"], "financial_receipt_invalid")
            self.assertEqual(by_co["9903"]["periods"]["2026Q3"]["status"], "extraction_error")
            self.assertEqual(by_co["9903"]["periods"]["2026Q3"]["versions"][0]["reason_code"], "financial_url_invalid")
            self.assertEqual(by_co["9904"]["periods"]["2026Q3"]["status"], "report_conflict")
            self.assertEqual(
                {v["status"] for v in by_co["9904"]["periods"]["2026Q3"]["versions"]},
                {"ok", "extraction_error"},
            )
            err_9904 = next(v for v in by_co["9904"]["periods"]["2026Q3"]["versions"] if v["status"] == "extraction_error")
            self.assertEqual(err_9904["reason_code"], "financial_invalid_company_code")
            self.assertEqual(len(ev_out["entry_errors"]), 1)
            self.assertEqual(ev_out["entry_errors"][0]["reason_code"], "financial_invalid_company_code")

    def test_consolidate_keeps_both_extraction_error_and_no_single_quarter_data(self):
        raw_no_sq = build_synthetic_ixbrl(
            code="9901",
            period="2026Q3",
            include_single_quarter=False,
            extra_contexts=[
                '<xbrli:context id="From20260101To20260930"><xbrli:entity><xbrli:identifier>9901</xbrli:identifier></xbrli:entity><xbrli:period><xbrli:startDate>2026-01-01</xbrli:startDate><xbrli:endDate>2026-09-30</xbrli:endDate></xbrli:period></xbrli:context>'
            ],
        )
        r_no_sq = financials.extract_report(raw_no_sq, _make_receipt(raw_no_sq, code="9901", period="2026Q3"), "9901", "2026Q3")
        r_err = {
            "schema": financials.EXTRACTION_SCHEMA,
            "status": "extraction_error",
            "reason_code": "financial_malformed_xbrl",
            "detail": "corrupt",
            "company_code": "9901",
            "company_type": "general",
            "period": "2026Q3",
            "basis": "consolidated_single_quarter",
            "metrics": {},
            "derived": {},
        }
        r_fnf = {
            "schema": financials.EXTRACTION_SCHEMA,
            "status": "file_not_found",
            "company_code": "9901",
            "company_type": "general",
            "period": "2026Q3",
            "basis": "consolidated_single_quarter",
            "metrics": {},
            "derived": {},
        }

        cons = financials.consolidate_reports([r_no_sq, r_err, r_fnf])
        slot = cons[("9901", "2026Q3")]
        self.assertEqual(slot["status"], "report_conflict")
        self.assertFalse(slot["restated"])
        self.assertEqual(slot["conflict_reason"], "mixed_no_single_quarter_data_and_extraction_error")
        self.assertEqual(len(slot["versions"]), 2)
        self.assertEqual({v["status"] for v in slot["versions"]}, {"no_single_quarter_data", "extraction_error"})
        self.assertEqual(len(slot["other_attempts"]), 1)

        raw_q2 = build_synthetic_ixbrl(code="9901", period="2026Q2", values={"operating_profit": "1,000,000"})
        r_q2 = financials.extract_report(raw_q2, _make_receipt(raw_q2, code="9901", period="2026Q2"), "9901", "2026Q2")
        rb = financials.load_rubric(RS32_DIR / "rubric.json")
        fac = financials.evaluate_financial_factor("9901", "general", {"2026Q2": r_q2, "2026Q3": slot}, rb)
        self.assertEqual(fac["status"], "unknown")
        self.assertEqual(fac["reason_code"], "report_conflict")

        eps = financials.compute_published_eps(slot)
        self.assertEqual(eps["status"], "report_conflict")

        with tempfile.TemporaryDirectory() as tmp:
            tmp_dir = Path(tmp)
            p_no_sq = tmp_dir / "no_sq.html"
            p_bad = tmp_dir / "bad.html"
            p_no_sq.write_bytes(raw_no_sq)
            p_bad.write_bytes(b"<html><body>broken</body></html>")
            m_path = tmp_dir / "manifest.json"
            m_path.write_text(
                json.dumps(
                    {
                        "reports": [
                            {"html_path": "no_sq.html", "receipt": _make_receipt(raw_no_sq, code="9901", period="2026Q3"), "company_code": "9901", "period": "2026Q3"},
                            {"html_path": "bad.html", "receipt": _make_receipt(b"<html><body>broken</body></html>", code="9901", period="2026Q3"), "company_code": "9901", "period": "2026Q3"},
                        ]
                    }
                ),
                encoding="utf-8",
            )
            stdout = io.StringIO()
            with contextlib.redirect_stdout(stdout):
                rc = extract_financials.main(["evaluate", "--manifest", str(m_path), "--rubric", str(RS32_DIR / "rubric.json")])
            self.assertEqual(rc, 3)
            ev_out = json.loads(stdout.getvalue())
            p_slot = ev_out["companies"][0]["periods"]["2026Q3"]
            self.assertEqual(p_slot["status"], "report_conflict")
            self.assertEqual({v["status"] for v in p_slot["versions"]}, {"no_single_quarter_data", "extraction_error"})

    def test_compute_published_eps_rejects_missing_company_code_in_all_branches(self):
        raw = build_synthetic_ixbrl(code="3231", period="2026Q3")
        report = financials.extract_report(raw, _make_receipt(raw, code="3231", period="2026Q3"), "3231", "2026Q3")

        bad_inputs = [
            {"status": "file_not_found", "period": "2026Q3", "basis": "consolidated_single_quarter"},
            {"status": "no_single_quarter_data", "company_code": "", "period": "2026Q3", "basis": "consolidated_single_quarter"},
            {"status": "no_single_quarter_data", "company_code": " 3231 ", "period": "2026Q3", "basis": "consolidated_single_quarter"},
            {"status": "extraction_error", "period": "2026Q3", "basis": "consolidated_single_quarter"},
            {"status": "report_conflict", "versions": [], "restated": False, "period": "2026Q3"},
            {"status": "restated", "restated": True, "period": "2026Q3", "versions": [report]},
            {"status": "restated", "company_code": "3231", "restated": True, "period": "2026Q3", "versions": [{"status": "file_not_found", "period": "2026Q3"}]},
            {"status": "ok", "restated": False, "selected": report, "versions": [report], "period": "2026Q3"},
        ]
        for payload in bad_inputs:
            with self.assertRaises(RelayError) as ctx:
                financials.compute_published_eps(payload)
            self.assertEqual(ctx.exception.code, "financial_invalid_company_code")

        bad_eps_metric = json.loads(json.dumps(report))
        del bad_eps_metric["metrics"]["basic_eps"]["company_code"]
        with self.assertRaises(RelayError) as ctx_eps:
            financials.compute_published_eps(bad_eps_metric)
        self.assertEqual(ctx_eps.exception.code, "financial_invalid_company_code")

        bad_npp_metric = json.loads(json.dumps(report))
        bad_npp_metric["metrics"]["net_profit_parent"]["company_code"] = ""
        with self.assertRaises(RelayError) as ctx_npp:
            financials.compute_published_eps(bad_npp_metric, share_count="1000000000", share_source="caller:test")
        self.assertEqual(ctx_npp.exception.code, "financial_invalid_company_code")

    def test_relay_fetch_v1_receipt_resolution_and_error_codes(self):
        raw_other = build_synthetic_ixbrl(code="2330", period="2026Q3")
        raw_target = build_synthetic_ixbrl(code="3231", period="2026Q3", values={"operating_profit": "2,000,000"})
        target_sha = sha256(raw_target)
        target_url = "https://mopsov.twse.com.tw/server-java/t164sb01?step=1&CO_ID=3231&SYEAR=2026&SSEASON=3&REPORT_ID=C"
        captured_at = "2026-12-12T01:00:00+08:00"

        single_receipt = {
            "url": target_url,
            "sha256": target_sha,
            "captured_at": captured_at,
        }
        full_receipt = {
            "schema": "relay-fetch/v1",
            "run_id": "20261212T010000-financials-1",
            "mode": "financials",
            "status": "complete",
            "rows": [
                {
                    "url": "https://mopsov.twse.com.tw/server-java/t164sb01?step=1&CO_ID=2330&SYEAR=2026&SSEASON=3&REPORT_ID=C",
                    "kind": "financial_report",
                    "co_id": "2330",
                    "captured_at": "2026-12-12T00:59:50+08:00",
                    "sha256": sha256(raw_other),
                    "result_code": "ok",
                },
                {
                    "url": target_url,
                    "kind": "financial_report",
                    "co_id": "3231",
                    "captured_at": captured_at,
                    "sha256": target_sha,
                    "result_code": "ok",
                },
            ],
        }

        with tempfile.TemporaryDirectory() as tmp:
            tmp_dir = Path(tmp)
            p_html = tmp_dir / "3231.html"
            p_single = tmp_dir / "single.json"
            p_full = tmp_dir / "full.json"
            p_html.write_bytes(raw_target)
            p_single.write_text(json.dumps(single_receipt), encoding="utf-8")
            p_full.write_text(json.dumps(full_receipt), encoding="utf-8")

            out_single = io.StringIO()
            with contextlib.redirect_stdout(out_single):
                rc1 = extract_financials.main(["extract", "--html", str(p_html), "--code", "3231", "--period", "2026Q3", "--receipt", str(p_single)])
            out_full = io.StringIO()
            with contextlib.redirect_stdout(out_full):
                rc2 = extract_financials.main(["extract", "--html", str(p_html), "--code", "3231", "--period", "2026Q3", "--receipt", str(p_full)])
            self.assertEqual(rc1, 0)
            self.assertEqual(rc2, 0)
            self.assertEqual(out_single.getvalue(), out_full.getvalue())

        # 重複完全相同列仍可通過
        dup_same = dict(full_receipt, rows=[full_receipt["rows"][1], dict(full_receipt["rows"][1])])
        norm = financials.validate_receipt(dup_same, raw_target)
        self.assertEqual(norm["sha256"], target_sha)

        # 找不到對應 SHA-256
        missing_row = dict(full_receipt, rows=[full_receipt["rows"][0]])
        with self.assertRaises(RelayError) as ctx_nf:
            financials.validate_receipt(missing_row, raw_target)
        self.assertEqual(ctx_nf.exception.code, "financial_receipt_row_not_found")

        # 找到多列但網址不一致
        diff_url = dict(
            full_receipt,
            rows=[
                full_receipt["rows"][1],
                dict(full_receipt["rows"][1], co_id="9999", url="https://mopsov.twse.com.tw/server-java/t164sb01?step=1&CO_ID=9999&SYEAR=2026&SSEASON=3&REPORT_ID=C"),
            ],
        )
        with self.assertRaises(RelayError) as ctx_du:
            financials.validate_receipt(diff_url, raw_target)
        self.assertEqual(ctx_du.exception.code, "financial_receipt_ambiguous_rows")
        self.assertEqual(ctx_du.exception.detail, "url_mismatch")

        # 找到多列但抓取時間不一致
        diff_ts = dict(
            full_receipt,
            rows=[
                full_receipt["rows"][1],
                dict(full_receipt["rows"][1], captured_at="2026-12-12T02:00:00+08:00"),
            ],
        )
        with self.assertRaises(RelayError) as ctx_dt:
            financials.validate_receipt(diff_ts, raw_target)
        self.assertEqual(ctx_dt.exception.code, "financial_receipt_ambiguous_rows")
        self.assertEqual(ctx_dt.exception.detail, "captured_at_mismatch")

        # 對應列為失敗列
        failed_row = dict(full_receipt, rows=[dict(full_receipt["rows"][1], result_code="blocked_security_page")])
        with self.assertRaises(RelayError) as ctx_fail:
            financials.validate_receipt(failed_row, raw_target)
        self.assertEqual(ctx_fail.exception.code, "financial_receipt_row_failed")

        # 對應列為非財報 kind 或缺 kind／缺 result_code
        wrong_kind = dict(full_receipt, rows=[dict(full_receipt["rows"][1], kind="conference_list")])
        with self.assertRaises(RelayError) as ctx_kind:
            financials.validate_receipt(wrong_kind, raw_target)
        self.assertEqual(ctx_kind.exception.code, "financial_receipt_invalid")

        row_no_kind = dict(full_receipt["rows"][1])
        del row_no_kind["kind"]
        with self.assertRaises(RelayError) as ctx_no_kind:
            financials.validate_receipt(dict(full_receipt, rows=[row_no_kind]), raw_target)
        self.assertEqual(ctx_no_kind.exception.code, "financial_receipt_invalid")

        row_no_rc = dict(full_receipt["rows"][1])
        del row_no_rc["result_code"]
        with self.assertRaises(RelayError) as ctx_no_rc:
            financials.validate_receipt(dict(full_receipt, rows=[row_no_rc]), raw_target)
        self.assertEqual(ctx_no_rc.exception.code, "financial_receipt_invalid")

        row_bad_coid = dict(full_receipt["rows"][1], co_id="2330")
        with self.assertRaises(RelayError) as ctx_coid:
            financials.validate_receipt(dict(full_receipt, rows=[row_bad_coid]), raw_target)
        self.assertEqual(ctx_coid.exception.code, "financial_receipt_invalid")
        self.assertEqual(ctx_coid.exception.detail, "row_co_id_url_mismatch")

        # 不支援的 relay-fetch schema 版本
        bad_schema = dict(full_receipt, schema="relay-fetch/v2")
        with self.assertRaises(RelayError) as ctx_sch:
            financials.validate_receipt(bad_schema, raw_target)
        self.assertEqual(ctx_sch.exception.code, "financial_receipt_schema_unsupported")

    def test_previously_uncovered_jsm21_branches_fail_if_removed(self):
        rb = financials.load_rubric(RS32_DIR / "rubric.json")
        raw_q2 = build_synthetic_ixbrl(code="9901", period="2026Q2", values={"operating_profit": "1,000,000"})
        r_q2 = financials.extract_report(raw_q2, _make_receipt(raw_q2, code="9901", period="2026Q2"), "9901", "2026Q2")

        # 1. evaluate_financial_factor 遇到 report_conflict / no_single_quarter_data / extraction_error / metric_identity_mismatch
        raw_no_sq = build_synthetic_ixbrl(
            code="9901",
            period="2026Q3",
            include_single_quarter=False,
            extra_contexts=['<xbrli:context id="From20260101To20260930"><xbrli:entity><xbrli:identifier>9901</xbrli:identifier></xbrli:entity><xbrli:period><xbrli:startDate>2026-01-01</xbrli:startDate><xbrli:endDate>2026-09-30</xbrli:endDate></xbrli:period></xbrli:context>'],
        )
        r_no_sq = financials.extract_report(raw_no_sq, _make_receipt(raw_no_sq, code="9901", period="2026Q3"), "9901", "2026Q3")
        r_err = {"status": "extraction_error", "company_code": "9901", "period": "2026Q3", "company_type": "general"}
        r_conflict = {"status": "report_conflict", "restated": False, "versions": [r_no_sq], "company_code": "9901", "period": "2026Q3"}

        self.assertEqual(financials.evaluate_financial_factor("9901", "general", {"2026Q2": r_q2, "2026Q3": r_no_sq}, rb)["reason_code"], "no_single_quarter_data")
        self.assertEqual(financials.evaluate_financial_factor("9901", "general", {"2026Q2": r_q2, "2026Q3": r_err}, rb)["reason_code"], "extraction_error")
        self.assertEqual(financials.evaluate_financial_factor("9901", "general", {"2026Q2": r_q2, "2026Q3": r_conflict}, rb)["reason_code"], "report_conflict")

        raw_q3 = build_synthetic_ixbrl(code="9901", period="2026Q3", values={"operating_profit": "1,500,000"})
        r_q3_bad_metric = financials.extract_report(raw_q3, _make_receipt(raw_q3, code="9901", period="2026Q3"), "9901", "2026Q3")
        r_q3_bad_metric["metrics"]["operating_profit"]["company_code"] = "2330"
        self.assertEqual(
            financials.evaluate_financial_factor("9901", "general", {"2026Q2": r_q2, "2026Q3": r_q3_bad_metric}, rb)["reason_code"],
            "metric_identity_mismatch",
        )

        # 2. net_profit_parent 公司代號不符 -> financial_company_mismatch
        r_q3_bad_npp = financials.extract_report(raw_q3, _make_receipt(raw_q3, code="9901", period="2026Q3"), "9901", "2026Q3")
        r_q3_bad_npp["metrics"]["net_profit_parent"]["company_code"] = "2330"
        with self.assertRaises(RelayError) as ctx_npp:
            financials.compute_published_eps(r_q3_bad_npp, share_count="1000000000", share_source="caller:test")
        self.assertEqual(ctx_npp.exception.code, "financial_company_mismatch")

        # 3. UTF-8 與 CP950 皆可合法解碼時的歧義拒收與關鍵字消歧分支
        # 選用 3-byte UTF-8 序列 (\xe8\xa6\xaa = 親, 沒有 \x00..控制字元):
        # 在 CP950 中 0xe8 0xa6 -> 趮，0xaa... 找能完全合法解碼且兩邊都通過 _is_plausible_decoded_text 的雙語意位元組：
        # "親親" UTF-8: e8 a6 aa e8 a6 aa -> CP950: e8a6='趮', aae8='芺', a6aa='扂' (6 bytes -> 3 chars)
        polyglot_tie = "<html><body>親親</body></html>".encode("utf-8")
        # 先確認這組位元組真的同時能用 utf-8 與 cp950 嚴格解開且無任何關鍵詞
        self.assertNotEqual(polyglot_tie.decode("utf-8"), polyglot_tie.decode("cp950"))
        with self.assertRaises(RelayError) as ctx_amb:
            financials.decode_html_bytes(polyglot_tie)
        self.assertEqual(ctx_amb.exception.code, "financial_encoding_ambiguous")

        # 加上只對其中一方有意義的財報關鍵詞（UTF-8 的「淨利」在 big5hkscs 也可嚴格解碼為「瘛典⏚」），確保真的進入關鍵詞消歧分支
        polyglot_zh = "<html><body>淨利</body></html>".encode("utf-8")
        self.assertNotEqual(polyglot_zh.decode("utf-8"), polyglot_zh.decode("big5hkscs"))
        self.assertTrue(financials._is_plausible_decoded_text(polyglot_zh.decode("big5hkscs"), True))
        dec = financials.decode_html_bytes(polyglot_zh)
        self.assertEqual(dec["detected_encoding"], "utf-8")

        # 4. regress-rs32 --sample-html 數字不符時回 exit 2 且 all_numbers_match=False
        tampered = build_synthetic_ixbrl(
            code="3231",
            period="2026Q3",
            values={
                "operating_profit": "999,999",
                "revenue": "1,149,090,429",
                "basic_eps": "5.74",
                "net_profit_parent": "18,401,661",
            },
        )
        with tempfile.TemporaryDirectory() as tmp:
            p_tampered = Path(tmp) / "tampered_3231.html"
            p_tampered.write_bytes(tampered)
            stdout_reg = io.StringIO()
            with contextlib.redirect_stdout(stdout_reg):
                rc_reg = extract_financials.main([
                    "regress-rs32",
                    "--sample-html", str(p_tampered),
                    "--sample-url", "https://mopsov.twse.com.tw/server-java/t164sb01?step=1&CO_ID=3231&SYEAR=2026&SSEASON=3&REPORT_ID=C",
                    "--sample-sha256", sha256(tampered),
                    "--sample-captured-at", "2026-12-12T01:00:00+08:00",
                ])
            self.assertEqual(rc_reg, 2)
            reg_out = json.loads(stdout_reg.getvalue())
            self.assertFalse(reg_out["sample_3231_q3"]["all_numbers_match"])


if __name__ == "__main__":
    unittest.main()
