"""官方財報取數、「財」因子與已公布季 EPS 測試。

全部測試財報皆為自編合成 HTML，不把任何真實簡報或外部原件放進 repo。
本機若存在 RS-32 3231 Q3 樣本（或設定 RELAY_REQUIRE_FINANCIAL_SAMPLE=1），另執行真實原件回歸測試。
"""

from __future__ import annotations

import contextlib
from decimal import Decimal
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


def _make_receipt(raw_bytes: bytes, url: str = "https://mopsov.twse.com.tw/server-java/t164sb01", captured_at: str = "2026-12-11T23:30:00+08:00") -> dict:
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
    html = (
        "<html>\r\n<head>\r\n"
        f"{head_meta}"
        f"{xml_decl}"
        f"<title> {code} {period} Financial report </title>\r\n"
        if title == f"{code} {period} Financial report"
        else "<html>\r\n<head>\r\n"
        f"{head_meta}"
        f"{xml_decl}"
        f"<title>{title}</title>\r\n"
    )
    html += (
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
    def test_cp950_with_eten_char_and_conflicting_big5_utf8_headers(self):
        # 檔頭同時宣稱 charset=big5 與 <?xml encoding="UTF-8"?>，內容含 CP950/ETen 字「碁」(0xf9 0xd6)
        raw = build_synthetic_ixbrl(
            code="3231",
            period="2026Q3",
            encoding="cp950",
            meta_charset="big5",
            xml_encoding="UTF-8",
            company_zh_note="配合原宏碁電腦股份有限公司測試",
        )
        # 確認 strict big5 與 strict utf-8 都無法解碼，只有 cp950/big5hkscs 成功
        with self.assertRaises(UnicodeDecodeError):
            raw.decode("utf-8")
        with self.assertRaises(UnicodeDecodeError):
            raw.decode("big5")

        report = financials.extract_report(raw, _make_receipt(raw), "3231", "2026Q3", "general")
        self.assertEqual(report["status"], "ok")
        self.assertEqual(report["encoding"]["detected_encoding"], "cp950")
        self.assertTrue(report["encoding"]["encoding_mismatch"])
        self.assertEqual(report["metrics"]["operating_profit"]["value"], "1234567000")

    def test_utf8_and_big5_detection(self):
        for enc in ("utf-8", "big5"):
            raw = build_synthetic_ixbrl(code="2330", period="2027Q1", encoding=enc, meta_charset=enc, xml_encoding=enc)
            res = financials.extract_report(raw, _make_receipt(raw), "2330", "2027Q1", "general")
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

    def test_receipt_validation_rejects_bad_sha_url_and_timestamp(self):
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
            financials.extract_report(raw_wrong_co, _make_receipt(raw_wrong_co), "9901", "2026Q3")
        self.assertEqual(ctx.exception.code, "financial_company_mismatch")

        raw_wrong_q = build_synthetic_ixbrl(code="9901", period="2026Q2")
        with self.assertRaises(RelayError) as ctx:
            financials.extract_report(raw_wrong_q, _make_receipt(raw_wrong_q), "9901", "2026Q3")
        self.assertEqual(ctx.exception.code, "financial_period_mismatch")

    def test_non_consolidated_scope_rejected(self):
        raw_parent = build_synthetic_ixbrl(scope_line="2026Q3 Parent Company Only Financial Report")
        with self.assertRaises(RelayError) as ctx:
            financials.extract_report(raw_parent, _make_receipt(raw_parent), "9901", "2026Q3")
        self.assertEqual(ctx.exception.code, "financial_scope_not_consolidated")

    def test_cumulative_column_mixed_in_is_ignored_and_fake_id_rejected(self):
        # 同時包含單季、前三季累計、去年同期、帶 dimension 的單季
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

        # 若把 context id 假冒成單季名稱，但起訖日其實是累計 01-01..09-30，不可取數，也不准累計相減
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
        res = financials.extract_report(raw, _make_receipt(raw), "9901", "2026Q4")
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

    def test_units_thousands_and_yuan_negatives_and_thousands_separators(self):
        # 單位為「仟元」（scale=3）與負數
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
        # -0 正規化為 "0"
        self.assertEqual(res_k["metrics"]["net_profit_parent"]["value"], "0")

        # 單位為「元」（scale=0）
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

        # 錯誤千分號格式（例如 1,23）拒收
        raw_bad_comma = build_synthetic_ixbrl(values={"operating_profit": "1,23"})
        with self.assertRaises(RelayError) as ctx:
            financials.extract_report(raw_bad_comma, _make_receipt(raw_bad_comma), "9901", "2026Q3")
        self.assertEqual(ctx.exception.code, "financial_invalid_number")

    def test_file_not_found_page_and_provenance_fields(self):
        for enc in ("cp950", "utf-8"):
            raw_fnf = "<html><body><h4>檔案不存在!</h4></body></html>".encode(enc)
            res = financials.extract_report(raw_fnf, _make_receipt(raw_fnf), "2883", "2026Q3", "financial_holding")
            self.assertEqual(res["status"], "file_not_found")
            self.assertEqual(res["status_zh"], "檔案不存在")

        raw_fh = build_synthetic_ixbrl(code="2883", period="2027Q2", company_type="financial_holding")
        res_fh = financials.extract_report(raw_fh, _make_receipt(raw_fh), "2883", "2027Q2", "financial_holding")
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
            data["financialFactor"]["periods"] = {"from": from_period, "to": to_period}
        if levels is not None:
            data["levels"] = levels
        return financials.load_rubric(json.dumps(data, ensure_ascii=False).encode("utf-8"))

    def _make_period_map(self, code: str, company_type: str, p1: tuple[str, dict], p2: tuple[str, dict]) -> dict:
        out = {}
        for period, vals in (p1, p2):
            raw = build_synthetic_ixbrl(code=code, period=period, company_type=company_type, values=vals)
            out[period] = financials.extract_report(raw, _make_receipt(raw), code, period, company_type)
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

    def test_equal_loss_to_profit_loss_narrowed_and_holding_partial_increase(self):
        rb = self._custom_rubric("2027Q1", "2027Q2")

        # 兩季剛好相等 -> 0
        eq_map = self._make_period_map(
            "9901", "general",
            ("2027Q1", {"operating_profit": "1,000"}),
            ("2027Q2", {"operating_profit": "1,000"}),
        )
        res_eq = financials.evaluate_financial_factor("9901", "general", eq_map, rb)
        self.assertEqual(res_eq["status"], "suggested")
        self.assertEqual(res_eq["suggested_level"], 0)
        self.assertEqual(res_eq["outcome"], "unchanged")

        # 虧轉盈 -> 1
        ltp_map = self._make_period_map(
            "9902", "general",
            ("2027Q1", {"operating_profit": ("500", "-")}),
            ("2027Q2", {"operating_profit": "200"}),
        )
        res_ltp = financials.evaluate_financial_factor("9902", "general", ltp_map, rb)
        self.assertEqual(res_ltp["suggested_level"], 1)
        self.assertEqual(res_ltp["outcome"], "loss_to_profit")

        # 虧損縮小 -> 1（仍負，標記 still_negative=True）
        ln_map = self._make_period_map(
            "9903", "general",
            ("2027Q1", {"operating_profit": ("500", "-")}),
            ("2027Q2", {"operating_profit": ("200", "-")}),
        )
        res_ln = financials.evaluate_financial_factor("9903", "general", ln_map, rb)
        self.assertEqual(res_ln["suggested_level"], 1)
        self.assertEqual(res_ln["outcome"], "loss_narrowed")
        self.assertTrue(res_ln["comparisons"][0]["still_negative"])

        # 金控只有一項增加（兩方向都測）-> 0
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

        # 金控兩項都增加 -> 1
        fh_both = self._make_period_map(
            "2883", "financial_holding",
            ("2027Q1", {"net_revenue": "5,000", "net_profit": "2,000"}),
            ("2027Q2", {"net_revenue": "5,500", "net_profit": "2,200"}),
        )
        res_fh_ok = financials.evaluate_financial_factor("2883", "financial_holding", fh_both, rb)
        self.assertEqual(res_fh_ok["suggested_level"], 1)
        self.assertEqual(res_fh_ok["outcome"], "both_increased")

    def test_missing_data_and_unspecified_rubric_return_unknown_never_zero(self):
        rb_missing_level = self._custom_rubric(levels={"0": "零"})
        eq_map = self._make_period_map(
            "9901", "general",
            ("2027Q1", {"operating_profit": "1,000"}),
            ("2027Q2", {"operating_profit": "1,500"}),
        )
        res_lvl = financials.evaluate_financial_factor("9901", "general", eq_map, rb_missing_level)
        self.assertEqual(res_lvl["status"], "unknown")
        self.assertIsNone(res_lvl["suggested_level"])
        self.assertEqual(res_lvl["reason_code"], "rubric_level_undefined")

        rb_bad_periods = self._custom_rubric(financial_factor={"periods": {"from": "2027Q1", "to": "2027Q1"}, "nonFinancial": "x"})
        res_per = financials.evaluate_financial_factor("9901", "general", eq_map, rb_bad_periods)
        self.assertEqual(res_per["status"], "unknown")
        self.assertEqual(res_per["reason_code"], "rubric_periods_unsupported")

        res_miss = financials.evaluate_financial_factor("9901", "general", {"2027Q1": eq_map["2027Q1"]}, self._custom_rubric("2027Q1", "2027Q2"))
        self.assertEqual(res_miss["status"], "unknown")
        self.assertIsNone(res_miss["suggested_level"])
        self.assertEqual(res_miss["reason_code"], "missing_period_data")


class EpsAndRestatementTests(unittest.TestCase):
    def test_published_quarterly_eps_separates_reported_and_computed_without_causal_text(self):
        # 歸屬母公司淨利 = 18,401,661 仟元 = 18,401,661,000 元；假設股數 = 3,200,000,000 股
        raw = build_synthetic_ixbrl(
            code="3231",
            period="2026Q3",
            values={"basic_eps": "5.74", "net_profit_parent": "18,401,661"},
        )
        report = financials.extract_report(raw, _make_receipt(raw), "3231", "2026Q3", "general")
        eps = financials.compute_published_eps(
            report,
            share_count="3200000000",
            share_source="caller:model-2026-09-17",
        )
        self.assertEqual(eps["period"], "2026Q3")
        self.assertEqual(eps["reported_basic_eps"]["value"], "5.74")
        self.assertEqual(eps["computed_eps"]["share_source"], "caller:model-2026-09-17")
        # 18401661000 / 3200000000 = 5.7505190625
        expected_frac = Fraction(18401661000, 3200000000)
        self.assertEqual(eps["computed_eps"]["exact_fraction"]["numerator"], str(expected_frac.numerator))
        self.assertEqual(eps["computed_eps"]["exact_fraction"]["denominator"], str(expected_frac.denominator))
        self.assertEqual(eps["computed_eps"]["value_4dp"], "5.7505")
        self.assertEqual(eps["computed_eps"]["value_2dp"], "5.75")
        self.assertEqual(eps["difference"]["computed_minus_reported_2dp"], "0.01")
        self.assertFalse(eps["difference"]["matches_at_2dp"])
        # 只照實列數值差，沒有原因推測欄位
        self.assertNotIn("reason", eps["difference"])
        self.assertNotIn("cause", eps["difference"])

        # float 股數或缺少股數來源必須拒收
        with self.assertRaises(RelayError) as ctx:
            financials.compute_published_eps(report, share_count=3200000000.0, share_source="x")
        self.assertEqual(ctx.exception.code, "financial_float_forbidden")

        with self.assertRaises(RelayError) as ctx:
            financials.compute_published_eps(report, share_count="3200000000", share_source="")
        self.assertEqual(ctx.exception.code, "financial_share_source_required")

    def test_eps_requires_period_and_forbids_periodless_4q_sum(self):
        raw = build_synthetic_ixbrl(code="3231", period="2026Q3")
        report = financials.extract_report(raw, _make_receipt(raw), "3231", "2026Q3")
        bad_report = dict(report, period="")
        with self.assertRaises(RelayError) as ctx:
            financials.compute_published_eps(bad_report)
        self.assertEqual(ctx.exception.code, "financial_period_required")

        q1 = financials.compute_published_eps(
            financials.extract_report(build_synthetic_ixbrl(period="2026Q1"), _make_receipt(build_synthetic_ixbrl(period="2026Q1")), "9901", "2026Q1"),
            share_count="1000000000",
            share_source="caller:shares",
        )
        q2 = financials.compute_published_eps(
            financials.extract_report(build_synthetic_ixbrl(period="2026Q2"), _make_receipt(build_synthetic_ixbrl(period="2026Q2")), "9901", "2026Q2"),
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

        # 財因子遇到重編衝突，必須回 unknown，不可自動挑新版
        raw_q2 = build_synthetic_ixbrl(code="9901", period="2026Q2", values={"operating_profit": "900,000"})
        r_q2 = financials.extract_report(raw_q2, _make_receipt(raw_q2), "9901", "2026Q2")
        rb = financials.load_rubric(RS32_DIR / "rubric.json")
        fac = financials.evaluate_financial_factor("9901", "general", {"2026Q2": r_q2, "2026Q3": slot}, rb)
        self.assertEqual(fac["status"], "unknown")
        self.assertIsNone(fac["suggested_level"])
        self.assertEqual(fac["reason_code"], "restated_conflict")

        # EPS 遇到重編衝突，兩份都留且 selected=None
        eps = financials.compute_published_eps(slot, share_count="1000000000", share_source="caller:test")
        self.assertEqual(eps["status"], "restated")
        self.assertTrue(eps["restated"])
        self.assertIsNone(eps["selected"])
        self.assertEqual(len(eps["versions"]), 2)

        # 同一公司同期數字完全一致（例如只是編碼不同），不標 restated
        raw_cp950 = build_synthetic_ixbrl(code="9901", period="2026Q3", encoding="cp950", values={"operating_profit": "1,000,000"})
        r1_cp = financials.extract_report(raw_cp950, _make_receipt(raw_cp950, captured_at="2026-11-11T10:00:00+08:00"), "9901", "2026Q3")
        same_cons = financials.consolidate_reports([r1, r1_cp])
        self.assertEqual(same_cons[("9901", "2026Q3")]["status"], "ok")
        self.assertFalse(same_cons[("9901", "2026Q3")]["restated"])


class CliAndRealSampleTests(unittest.TestCase):
    def test_cli_extract_evaluate_and_error_exit_code(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp_dir = Path(tmp)
            raw_q2 = build_synthetic_ixbrl(code="9901", period="2026Q2", values={"operating_profit": "1,000,000"})
            raw_q3 = build_synthetic_ixbrl(code="9901", period="2026Q3", values={"operating_profit": "1,500,000"})
            p_q2 = tmp_dir / "q2.html"
            p_q3 = tmp_dir / "q3.html"
            p_q2.write_bytes(raw_q2)
            p_q3.write_bytes(raw_q3)
            rec_q3 = tmp_dir / "q3.receipt.json"
            rec_q3.write_text(json.dumps(_make_receipt(raw_q3)), encoding="utf-8")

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

            manifest_path = tmp_dir / "manifest.json"
            manifest_path.write_text(
                json.dumps(
                    {
                        "reports": [
                            {"html_path": "q2.html", "receipt": _make_receipt(raw_q2), "company_code": "9901", "period": "2026Q2", "company_type": "general"},
                            {"html_path": "q3.html", "receipt": _make_receipt(raw_q3), "company_code": "9901", "period": "2026Q3", "company_type": "general"},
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
            self.assertEqual(rc2, 0)
            ev_out = json.loads(stdout2.getvalue())
            self.assertEqual(ev_out["companies"][0]["financial_factor"]["suggested_level"], 1)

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
            self.assertEqual(err_out["code"], "financial_company_mismatch")

    def test_rs32_3231_q3_sample_recomputation_and_fingerprint_diff(self):
        require_sample = os.environ.get("RELAY_REQUIRE_FINANCIAL_SAMPLE") == "1"
        if not DEFAULT_SAMPLE_3231_Q3.is_file():
            if require_sample:
                self.fail(f"missing sample html: {DEFAULT_SAMPLE_3231_Q3}")
            self.skipTest("local 3231 Q3 sample html not present outside dev machine")

        res = financials.regress_rs32(
            RS32_DIR / "financial-inputs.json",
            RS32_DIR / "rubric.json",
            sample_html_path=DEFAULT_SAMPLE_3231_Q3,
        )
        self.assertTrue(res["factor_parity_ok"])
        s3231 = res["sample_3231_q3"]
        self.assertIsNotNone(s3231)
        self.assertTrue(s3231["all_numbers_match"])
        self.assertEqual(s3231["encoding"]["detected_encoding"], "cp950")
        self.assertTrue(s3231["encoding"]["encoding_mismatch"])
        self.assertEqual(s3231["newly_extracted_metrics"]["net_profit_parent"], "18401661000")
        self.assertFalse(s3231["fingerprint_comparison"]["raw_matches_rs32_rendered"])
        # 其他公司原件不在手上，應逐筆標「未重算」
        self.assertEqual(len(res["other_originals"]), 41)
        self.assertTrue(all(row["label_zh"] == "未重算" for row in res["other_originals"]))


if __name__ == "__main__":
    unittest.main()
