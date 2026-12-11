"""MOPS 原件抓取器（relaylib.fetch 與 fetch_originals.py）離線測試。

全部使用本機假伺服器（127.0.0.1）與自編合成頁面，絕不連外、絕不抄錄真實簡報或財報原文。
"""

from __future__ import annotations

import contextlib
import datetime as dt
import http.server
import io
import json
import os
from pathlib import Path
import socketserver
import ssl
import subprocess
import sys
import tempfile
import threading
import unittest
from unittest import mock

from helpers import AREA
from relaylib import fetch, jsjson
from relaylib.common import TAIPEI, RelayError, sha256

sys.path.insert(0, str(AREA))
import fetch_originals  # noqa: E402


FIXED_NOW = dt.datetime(2026, 12, 12, 10, 0, 0, tzinfo=TAIPEI)


def make_pdf(tag: bytes = b"synthetic-page-1") -> bytes:
    return b"%PDF-1.4\n1 0 obj\n(" + tag + b")\nendobj\n%%EOF\n"


def make_conference_html(rows_html: str, *, csv_stamp: str = "20261212_090000", script_note: str = "var v=1;") -> bytes:
    return (
        "<html><head><meta charset='utf-8'><title>公開資訊觀測站</title>"
        f"<style>body{{color:#000;}}</style><script>{script_note}</script></head>"
        "<body><div id='div01'>"
        f"<form><input type='hidden' name='filename' value='t100sb02_1_{csv_stamp}.csv'></form>"
        "<table id='myTable'>"
        "<thead><tr><th>公司代號</th><th>公司名稱</th><th>召開法人說明會日期</th><th>時間</th>"
        "<th>地點</th><th>法人說明會擇要訊息</th><th>中文檔案</th><th>英文檔案</th>"
        "<th>公司網站</th><th>影音連結</th></tr></thead>"
        f"{rows_html}"
        "</table></div></body></html>"
    ).encode("utf-8")


def conf_row(
    co_id: str,
    name: str,
    date_str: str,
    summary: str,
    zh_cell_html: str,
    *,
    en_cell_html: str = "&nbsp;",
    site_html: str = "<a href='https://ir.example.invalid/zh'>https://ir.example.invalid/zh</a>",
) -> str:
    return (
        f"<tr><td>{co_id}</td><td>{name}</td><td>{date_str}</td><td>14:00</td>"
        f"<td>線上</td><td>{summary}</td><td>{zh_cell_html}</td><td>{en_cell_html}</td>"
        f"<td>{site_html}</td><td>&nbsp;</td></tr>"
    )


def pdf_anchor(fn: str, *, text_fn: str | None = None) -> str:
    shown = fn if text_fn is None else text_fn
    return f"<a href='#' onclick='document.fm_fileDownload.fileName.value=\"{fn}\";'>{shown}</a>"


def make_financial_html(
    co_id: str = "9901",
    name: str = "測試電子",
    year: int = 2026,
    season: int = 3,
    *,
    consolidated: bool = True,
    encoding: str = "cp950",
    body_note: str = "合成測試財報",
    script_nonce: str = "1",
) -> bytes:
    scope_en = f"{year}Q{season} Consolidated Financial Report" if consolidated else f"{year}Q{season} Individual Financial Report"
    scope_zh = f"{year}年第{season}季合併財務報告" if consolidated else f"{year}年第{season}季個體財務報告"
    outer_charset = "big5" if encoding in ("cp950", "big5hkscs") else "utf-8"
    html = (
        f"<html><head><META HTTP-EQUIV='Content-Type' CONTENT='text/html; charset={outer_charset}'>"
        '<?xml version="1.0" encoding="UTF-8"?>'
        "<html><head><meta http-equiv='Content-Type' content='text/html; charset=utf-8' />"
        f"<title> {co_id} {year}Q{season} Financial report</title>"
        f"<script>var nonce='{script_nonce}';</script>"
        "<style>.zh{color:#111;}</style></head><body>"
        "<div class='header'><div><a href='#'>中文</a></div>"
        f"<div><span class='zh'>{co_id} {name}<br />{scope_zh}</span>"
        f"<span class='en'>{co_id} Test Corp<br />{scope_en}</span></div></div>"
        f"<div class='content'>{body_note}</div></body></html></html>"
    )
    return html.encode(encoding)


def make_material_html(
    co_id: str = "9901",
    subject: str = "公告合成測試事項",
    seq_no: int = 1,
    spoke_date: str = "115/12/12",
    spoke_time: str = "14:30:00",
    body: str = "合成測試內容",
) -> bytes:
    return (
        "<html><head><meta charset='utf-8'><title>公開資訊觀測站</title></head><body>"
        "<table><tr><td class='compName'><b>本資料由　(上市公司) "
        f"{co_id} 測試公司提供</b></td></tr></table>"
        "<table>"
        f"<tr><td class='tblHead'>序號</td><td class='odd'>&nbsp;{seq_no}</td>"
        f"<td class='tblHead'>發言日期</td><td class='odd'>&nbsp;{spoke_date}</td>"
        f"<td class='tblHead'>發言時間</td><td class='odd'>&nbsp;{spoke_time}</td></tr>"
        f"<tr><td class='tblHead'>主旨</td><td colspan='5'>{subject}</td></tr>"
        f"<tr><td class='tblHead'>符合條款</td><td>第51款</td>"
        f"<td class='tblHead'>說明</td><td colspan='3'>{body}</td></tr>"
        "</table></body></html>"
    ).encode("utf-8")


class _MockServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True


class MockMopsServer:
    """本機 HTTP 假 MOPS 伺服器，記錄所有請求路徑與標頭。"""

    def __init__(self, handler_fn):
        self.requests: list[dict] = []
        self._lock = threading.Lock()
        self._handler_fn = handler_fn
        parent = self

        class Handler(http.server.BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"

            def log_message(self, format, *args):  # noqa: A002
                return

            def do_GET(self):  # noqa: N802
                with parent._lock:
                    parent.requests.append({
                        "path": self.path,
                        "headers": {k.lower(): v for k, v in self.headers.items()},
                    })
                spec = parent._handler_fn(self.path, len(parent.requests))
                if spec.get("action") == "timeout":
                    import time as _t
                    _t.sleep(spec.get("delay", 0.5))
                    return
                if spec.get("action") == "truncate_body":
                    declared = spec["declared_length"]
                    body = spec["body"]
                    self.send_response(200)
                    self.send_header("Content-Type", spec.get("content_type", "application/octet-stream"))
                    self.send_header("Content-Length", str(declared))
                    self.send_header("Connection", "close")
                    self.end_headers()
                    self.wfile.write(body)
                    self.wfile.flush()
                    return
                if spec.get("action") == "raw_http":
                    self.wfile.write(spec["raw_http"])
                    self.wfile.flush()
                    return

                status = spec.get("status", 200)
                body = spec.get("body", b"")
                self.send_response(status)
                for hk, hv in spec.get("headers", {}).items():
                    self.send_header(hk, hv)
                if not spec.get("omit_content_length") and "Content-Length" not in spec.get("headers", {}):
                    self.send_header("Content-Length", str(len(body)))
                self.send_header("Connection", "close")
                self.end_headers()
                if body:
                    self.wfile.write(body)
                self.wfile.flush()

        self._server = _MockServer(("127.0.0.1", 0), Handler)
        self.port = self._server.server_address[1]
        self._thread = threading.Thread(target=self._server.serve_forever, daemon=True)
        self._thread.start()

    def close(self):
        self._server.shutdown()
        self._server.server_close()
        self._thread.join(timeout=2)


class FetchTestCase(unittest.TestCase):
    def setUp(self):
        holder = tempfile.TemporaryDirectory()
        self.addCleanup(holder.cleanup)
        self.tmp = Path(holder.name)
        self.state = self.tmp / "state"
        self.ledger = self.tmp / "ledger"
        self._clock = 1000.0
        self.sleeps: list[float] = []

    def fake_clock(self) -> float:
        return self._clock

    def fake_sleep(self, seconds: float) -> None:
        self.sleeps.append(seconds)
        self._clock += seconds

    def make_fetcher(self, server: MockMopsServer, **kwargs) -> fetch.Fetcher:
        defaults = {
            "ledger_dir": self.ledger,
            "transport": fetch.LocalTestTransport("127.0.0.1", server.port, timeout=kwargs.pop("timeout", 2.0)),
            "now_fn": lambda: FIXED_NOW,
            "clock_fn": self.fake_clock,
            "sleep_fn": self.fake_sleep,
            "min_interval": 5.0,
            "daily_limit": 120,
        }
        defaults.update(kwargs)
        return fetch.Fetcher(self.state, **defaults)


class UrlAndCalendarTests(unittest.TestCase):
    def test_roc_year_conversion_and_cross_year_months(self):
        self.assertEqual(fetch.gregorian_to_roc(2025), 114)
        self.assertEqual(fetch.gregorian_to_roc(2026), 115)
        self.assertEqual(fetch.roc_to_gregorian(115), 2026)
        with self.assertRaises(RelayError):
            fetch.gregorian_to_roc(1911)
        with self.assertRaises(RelayError):
            fetch.roc_to_gregorian(0)

        months = fetch.iter_year_months("2025-11", "2026-02")
        self.assertEqual(
            months,
            [(2025, 114, 11), (2025, 114, 12), (2026, 115, 1), (2026, 115, 2)],
        )
        with self.assertRaises(RelayError):
            fetch.iter_year_months("2026-03", "2026-01")

    def test_single_and_cross_year_multiday_conference_dates(self):
        d1 = fetch.parse_conference_date("115/11/10")
        self.assertEqual(
            d1,
            {"raw": "115/11/10", "start": "2026-11-10", "end": "2026-11-10", "is_multi_day": False, "date_status": "parsed"},
        )

        d2 = fetch.parse_conference_date("115/11/17 至 115/11/18")
        self.assertEqual(d2["start"], "2026-11-17")
        self.assertEqual(d2["end"], "2026-11-18")
        self.assertTrue(d2["is_multi_day"])

        d3 = fetch.parse_conference_date("114/12/31 至 115/01/02")
        self.assertEqual(d3["start"], "2025-12-31")
        self.assertEqual(d3["end"], "2026-01-02")
        self.assertTrue(d3["is_multi_day"])

        with self.assertRaises(RelayError):
            fetch.parse_conference_date("115/11/18 至 115/11/17")

    def test_strict_url_builder_and_whitelist_validation(self):
        u_list = fetch.build_conference_list_url("9901", 2026, 11)
        self.assertEqual(
            u_list,
            "https://mopsov.twse.com.tw/mops/web/ajax_t100sb02_1?encodeURIComponent=1&firstin=true&step=1&TYPEK=all&co_id=9901&year=115&month=11",
        )
        self.assertEqual(fetch.validate_mops_url(u_list)["kind"], "conference_list")

        u_pdf = fetch.build_deck_pdf_url("9901", "990120261110M001.pdf")
        self.assertEqual(u_pdf, "https://mopsov.twse.com.tw/nas/STR/990120261110M001.pdf")
        self.assertEqual(fetch.validate_mops_url(u_pdf)["kind"], "deck_pdf")

        u_fin = fetch.build_financial_report_url("9901", 2026, 3)
        self.assertEqual(
            u_fin,
            "https://mopsov.twse.com.tw/server-java/t164sb01?step=1&CO_ID=9901&SYEAR=2026&SSEASON=3&REPORT_ID=C",
        )
        self.assertEqual(fetch.validate_mops_url(u_fin)["kind"], "financial_report")

        u_mat = fetch.build_material_info_url("9901", "2026-12-11", "14:30:05", 3, "sii")
        self.assertEqual(
            u_mat,
            "https://mopsov.twse.com.tw/mops/web/ajax_t05st01?encodeURIComponent=1&firstin=true&step=2&off=1&year=115&month=12&seq_no=3&spoke_time=143005&spoke_date=20261211&co_id=9901&TYPEK=sii",
        )
        self.assertEqual(fetch.validate_mops_url(u_mat)["kind"], "material_info")

        bad_urls = [
            "http://mopsov.twse.com.tw/nas/STR/990120261110M001.pdf",
            "https://evil.example.com/nas/STR/990120261110M001.pdf",
            "https://mopsov.twse.com.tw:8443/nas/STR/990120261110M001.pdf",
            "https://user:pass@mopsov.twse.com.tw/nas/STR/990120261110M001.pdf",
            "https://mopsov.twse.com.tw/nas/STR/990120261110E001.pdf",  # 英文版不抓
            "https://mopsov.twse.com.tw/nas/STR/../990120261110M001.pdf",
            "https://mopsov.twse.com.tw/nas/STR/990120261110M001.pdf#frag",
            "https://mopsov.twse.com.tw/server-java/t164sb01?step=1&CO_ID=9901&SYEAR=2026&SSEASON=3&REPORT_ID=A",
            "https://mopsov.twse.com.tw/other/path",
        ]
        for bad in bad_urls:
            with self.assertRaises(RelayError):
                fetch.validate_mops_url(bad)


class ConferenceAndContentTests(FetchTestCase):
    def test_conference_list_rejects_traversal_wrong_company_and_english_and_lists_company_sites(self):
        rows = (
            conf_row("9902", "別家公司", "115/11/09", "他家法說", pdf_anchor("990220261109M001.pdf"))
            + conf_row(
                "9901",
                "測試甲",
                "115/11/10",
                "第一場",
                pdf_anchor("../990220261110M001.pdf")
                + pdf_anchor("990220261110M001.pdf")
                + pdf_anchor("990120261110E001.pdf")
                + pdf_anchor("%2e%2e/bad.pdf")
                + pdf_anchor("990120261110M001.pdf"),
                site_html="<a href='https://ir.test-co.invalid/decks'>官網</a>",
            )
            + conf_row(
                "9901",
                "測試甲",
                "115/11/17 至 115/11/18",
                "海外多日場次",
                pdf_anchor("990120261110M001.pdf") + pdf_anchor("990120261110M002.pdf"),
                site_html="<a href='https://ir.test-co.invalid/decks'>官網</a>",
            )
        )
        list_html = make_conference_html(rows)
        pdf1 = make_pdf(b"deck-m001")
        pdf2 = make_pdf(b"deck-m002")

        def handler(path, _idx):
            if path.startswith("/mops/web/ajax_t100sb02_1"):
                return {"status": 200, "body": list_html, "headers": {"Content-Type": "text/html; charset=utf-8"}}
            if path == "/nas/STR/990120261110M001.pdf":
                return {"status": 200, "body": pdf1, "headers": {"Content-Type": "application/pdf"}}
            if path == "/nas/STR/990120261110M002.pdf":
                return {"status": 200, "body": pdf2, "headers": {"Content-Type": "application/pdf"}}
            return {"status": 404, "body": b"unexpected"}

        srv = MockMopsServer(handler)
        self.addCleanup(srv.close)
        fetcher = self.make_fetcher(srv)
        receipt = fetcher.fetch_decks(["9901"], "2026-11", "2026-11")

        # 雖已抓回 2 份合格 PDF，但因列表同時含非英文版無效檔名，整體回傳 EXIT_FAILED
        self.assertEqual(receipt["exit_code"], fetch.EXIT_FAILED)
        self.assertEqual(receipt["summary"]["sessions_found_count"], 2)
        self.assertEqual(receipt["summary"]["pdfs_discovered_count"], 2)
        # 絕不向伺服器請求 ../、別家代號、英文版或公司官網
        requested_paths = [r["path"] for r in srv.requests]
        self.assertEqual(len(requested_paths), 3)
        self.assertNotIn("9902", "".join(p for p in requested_paths if "/nas/STR/" in p))
        # 不論檔案或路徑絕不出現英文 E 版
        self.assertFalse(any("E001" in p for p in requested_paths))
        # 無效檔名紀錄
        bad_codes = {item["code"] for item in receipt["invalid_deck_filenames"]}
        self.assertIn("deck_filename_invalid", bad_codes)
        self.assertIn("deck_filename_company_mismatch", bad_codes)
        self.assertIn("deck_filename_english_skipped", bad_codes)
        # 公司官網只列出不抓取
        self.assertEqual(
            receipt["company_websites"],
            [{"co_id": "9901", "url": "https://ir.test-co.invalid/decks", "status": "not_fetched_company_site"}],
        )
        # 檔名日期是法說日，不是上傳日
        pdf_rows = [r for r in receipt["rows"] if r["kind"] == "deck_pdf"]
        self.assertEqual(len(pdf_rows), 2)
        for row in pdf_rows:
            self.assertEqual(row["filename_date"], "2026-11-10")
            self.assertEqual(row["filename_date_meaning"], "conference_date_not_upload_date")
            self.assertIsNone(row["upload_date"])
            self.assertEqual(row["upload_date_status"], "unknown")
            self.assertTrue(row["captured_at"])

    def test_blank_file_cell_vs_no_sessions_vs_list_fetch_failed(self):
        rows_blank = (
            conf_row("9901", "測試甲", "115/11/10", "無簡報場次1", "&nbsp;")
            + conf_row("9901", "測試甲", "115/11/12", "無簡報場次2", "無")
        )
        html_blank = make_conference_html(rows_blank)
        html_empty = make_conference_html("")

        def handler(path, _idx):
            if "co_id=9901" in path:
                return {"status": 200, "body": html_blank}
            if "co_id=9902" in path:
                return {"status": 200, "body": html_empty}
            return {"status": 500, "body": b"server error"}

        srv = MockMopsServer(handler)
        self.addCleanup(srv.close)
        fetcher = self.make_fetcher(srv)

        r1 = fetcher.fetch_decks(["9901"], "2026-11", "2026-11")
        r2 = fetcher.fetch_decks(["9902"], "2026-11", "2026-11")
        r3 = fetcher.fetch_decks(["9903"], "2026-11", "2026-11")

        self.assertEqual(r1["exit_code"], fetch.EXIT_FAILED)
        self.assertEqual(r1["rows"][0]["result_code"], "list_needs_human")
        self.assertEqual(len(r1["needs_human"]), 2)
        self.assertEqual(r2["exit_code"], fetch.EXIT_FAILED)
        self.assertEqual(r2["rows"][0]["result_code"], "list_needs_human")
        self.assertEqual(len(r2["needs_human"]), 1)
        self.assertEqual(r3["rows"][0]["result_code"], "http_error")
        self.assertEqual(len({r1["rows"][0]["result_code"], r3["rows"][0]["result_code"]}), 2)

    def test_financial_report_cp950_and_mismatches(self):
        ok_cp950 = make_financial_html("9901", "測試電子", 2026, 3, consolidated=True, encoding="cp950")
        wrong_co = make_financial_html("9999", "他家電子", 2026, 3, consolidated=True, encoding="utf-8")
        wrong_q = make_financial_html("9903", "測試三", 2026, 2, consolidated=True, encoding="utf-8")
        individual = make_financial_html("9904", "測試四", 2026, 3, consolidated=False, encoding="utf-8")
        not_found = "<html><head><title>公開資訊觀測站</title></head><body>檔案不存在</body></html>".encode("utf-8")

        def handler(path, _idx):
            if "CO_ID=9901" in path and "SSEASON=3" in path:
                return {"status": 200, "body": ok_cp950}
            if "CO_ID=9902" in path:
                return {"status": 200, "body": wrong_co}
            if "CO_ID=9903" in path:
                return {"status": 200, "body": wrong_q}
            if "CO_ID=9904" in path:
                return {"status": 200, "body": individual}
            return {"status": 200, "body": not_found}

        srv = MockMopsServer(handler)
        self.addCleanup(srv.close)
        fetcher = self.make_fetcher(srv)

        r_ok = fetcher.fetch_financials(["9901"], ["2026Q3"])
        self.assertEqual(r_ok["exit_code"], fetch.EXIT_OK)
        self.assertEqual(r_ok["rows"][0]["result_code"], "ok")

        r_bad = fetcher.fetch_financials(["9902", "9903", "9904", "9905"], ["2026Q3"])
        self.assertEqual(r_bad["exit_code"], fetch.EXIT_FAILED)
        codes = [r["result_code"] for r in r_bad["rows"]]
        self.assertEqual(
            codes,
            [
                "financial_company_mismatch",
                "financial_period_mismatch",
                "financial_scope_mismatch",
                "soft_not_found",
            ],
        )

    def test_material_info_verification(self):
        ok_mat = make_material_html("9901", "董事會通過合成議案", 7)
        wrong_mat = make_material_html("9902", "別家公告", 7)

        def handler(path, _idx):
            if "co_id=9901" in path:
                return {"status": 200, "body": ok_mat}
            return {"status": 200, "body": wrong_mat}

        srv = MockMopsServer(handler)
        self.addCleanup(srv.close)
        fetcher = self.make_fetcher(srv)

        res = fetcher.fetch_material_info([
            {"co_id": "9901", "spoke_date": "2026-12-12", "spoke_time": "143000", "seq_no": 7, "typek": "sii"},
        ])
        self.assertEqual(res["exit_code"], fetch.EXIT_OK)
        self.assertEqual(res["rows"][0]["result_code"], "ok")

        res2 = fetcher.fetch_material_info([
            {"co_id": "9903", "spoke_date": "2026-12-12", "spoke_time": "143000", "seq_no": 7, "typek": "sii"},
        ])
        self.assertEqual(res2["exit_code"], fetch.EXIT_FAILED)
        self.assertEqual(res2["rows"][0]["result_code"], "material_info_company_mismatch")


class TransportSecurityAndLimitsTests(FetchTestCase):
    def test_redirect_to_other_host_is_never_followed(self):
        srv = MockMopsServer(
            lambda _path, _idx: {
                "status": 302,
                "headers": {"Location": "https://evil.example.com/steal.pdf"},
            }
        )
        self.addCleanup(srv.close)
        fetcher = self.make_fetcher(srv)
        res = fetcher.fetch_financials(["9901"], ["2026Q3"])
        self.assertEqual(res["exit_code"], fetch.EXIT_FAILED)
        self.assertEqual(res["rows"][0]["result_code"], "redirect_disallowed")
        self.assertEqual(res["rows"][0]["http_status"], 302)
        self.assertEqual(len(srv.requests), 1)

    def test_200_security_block_page_halts_whole_run_and_persists_cooldown(self):
        block_html = (
            "<html><head><title>Security</title></head>"
            "<body><h1>THE PAGE CANNOT BE ACCESSED</h1><p>基於資安考量暫時阻擋您的請求</p></body></html>"
        ).encode("utf-8")

        srv = MockMopsServer(lambda _path, _idx: {"status": 200, "body": block_html})
        self.addCleanup(srv.close)
        fetcher = self.make_fetcher(srv)

        res = fetcher.fetch_financials(["9901", "9902", "9903"], ["2026Q3"])
        self.assertEqual(res["exit_code"], fetch.EXIT_BLOCKED)
        self.assertEqual(res["status"], "halted_blocked")
        self.assertEqual(res["rows"][0]["result_code"], "blocked_security_page")
        # 收到擋頁後立刻停掉整輪，不打第二、三家
        self.assertEqual(len(srv.requests), 1)

        # 同一天再跑直接擋掉，連線數為 0
        res2 = fetcher.fetch_financials(["9902"], ["2026Q3"])
        self.assertEqual(res2["exit_code"], fetch.EXIT_BLOCKED)
        self.assertEqual(res2["rows"][0]["result_code"], "blocked_cooldown_active")
        self.assertEqual(len(srv.requests), 1)

    def test_429_halts_whole_run_immediately_and_blocks_rest_of_day(self):
        srv = MockMopsServer(lambda _path, _idx: {"status": 429, "body": b"Too Many Requests"})
        self.addCleanup(srv.close)
        fetcher = self.make_fetcher(srv)

        res = fetcher.fetch_financials(["9901", "9902"], ["2026Q3"])
        self.assertEqual(res["exit_code"], fetch.EXIT_BLOCKED)
        self.assertEqual(res["rows"][0]["result_code"], "http_429_rate_limited")
        self.assertEqual(len(srv.requests), 1)
        # 固定一般 User-Agent，無個人或專案名稱
        ua = srv.requests[0]["headers"]["user-agent"]
        self.assertEqual(ua, fetch.USER_AGENT)
        self.assertNotIn("jcv", ua.lower())
        self.assertNotIn("@", ua)

        res2 = fetcher.fetch_financials(["9902"], ["2026Q3"])
        self.assertEqual(res2["exit_code"], fetch.EXIT_BLOCKED)
        self.assertEqual(len(srv.requests), 1)

    def test_truncated_pdf_oversized_file_and_content_length_mismatch(self):
        html_list = make_conference_html(
            conf_row("9901", "測試甲", "115/11/10", "截斷", pdf_anchor("990120261110M001.pdf"))
        )
        truncated_pdf = b"%PDF-1.4\n1 0 obj\n(truncated)"

        def handler(path, _idx):
            if path.startswith("/mops/web/ajax_t100sb02_1"):
                return {"status": 200, "body": html_list}
            if path == "/nas/STR/990120261110M001.pdf":
                return {"status": 200, "body": truncated_pdf}
            if "CO_ID=9902" in path:
                return {"status": 200, "body": b"X" * 500}
            if "CO_ID=9903" in path:
                # 不送 Content-Length，改 chunked/close 但超過 max_html_bytes=200
                return {"status": 200, "body": b"Y" * 500, "omit_content_length": True}
            if "CO_ID=9904" in path:
                return {"action": "truncate_body", "declared_length": 200, "body": b"short"}
            return {"status": 404}

        srv = MockMopsServer(handler)
        self.addCleanup(srv.close)
        fetcher = self.make_fetcher(srv, max_pdf_bytes=4096, max_html_bytes=4096)

        r_trunc = fetcher.fetch_decks(["9901"], "2026-11", "2026-11")
        self.assertEqual(r_trunc["exit_code"], fetch.EXIT_FAILED)
        self.assertEqual(r_trunc["rows"][1]["result_code"], "pdf_truncated_no_eof")
        self.assertIsNone(r_trunc["rows"][1]["blob_path"])

        small_fetcher = self.make_fetcher(srv, max_html_bytes=200)
        r_big1 = small_fetcher.fetch_financials(["9902"], ["2026Q3"])
        self.assertEqual(r_big1["rows"][0]["result_code"], "body_too_large")
        r_big2 = small_fetcher.fetch_financials(["9903"], ["2026Q3"])
        self.assertEqual(r_big2["rows"][0]["result_code"], "body_too_large")
        r_mismatch = small_fetcher.fetch_financials(["9904"], ["2026Q3"])
        self.assertEqual(r_mismatch["rows"][0]["result_code"], "content_length_mismatch")

    def test_retry_once_on_502_and_timeout(self):
        ok_fin = make_financial_html("9901", "測試甲", 2026, 3)

        def handler(path, idx):
            if "CO_ID=9901" in path:
                if idx == 1:
                    return {"status": 502, "body": b"bad gateway"}
                return {"status": 200, "body": ok_fin}
            if "CO_ID=9902" in path:
                return {"action": "timeout", "delay": 0.4}
            return {"status": 503, "body": b"unavailable"}

        srv = MockMopsServer(handler)
        self.addCleanup(srv.close)
        fetcher = self.make_fetcher(srv, timeout=0.15)

        r1 = fetcher.fetch_financials(["9901"], ["2026Q3"])
        self.assertEqual(r1["exit_code"], fetch.EXIT_OK)
        self.assertEqual([r["result_code"] for r in r1["rows"]], ["http_502", "ok"])

        r2 = fetcher.fetch_financials(["9902"], ["2026Q3"])
        self.assertEqual(r2["exit_code"], fetch.EXIT_FAILED)
        self.assertEqual([r["result_code"] for r in r2["rows"]], ["timeout", "timeout"])

        r3 = fetcher.fetch_financials(["9903"], ["2026Q3"])
        self.assertEqual(r3["exit_code"], fetch.EXIT_FAILED)
        self.assertEqual([r["result_code"] for r in r3["rows"]], ["http_503", "http_503"])

    def test_min_5s_pacing_and_corrupt_ledger_fail_closed(self):
        ok1 = make_financial_html("9901", "測試甲", 2026, 3)
        ok2 = make_financial_html("9902", "測試乙", 2026, 3)

        def handler(path, _idx):
            return {"status": 200, "body": ok1 if "9901" in path else ok2}

        srv = MockMopsServer(handler)
        self.addCleanup(srv.close)

        f1 = self.make_fetcher(srv)
        f1.fetch_financials(["9901"], ["2026Q3"])
        self.assertEqual(self.sleeps, [])

        # 換第二個 Fetcher 實例模擬第二支程序接續跑，只過 2 秒應再睡 3 秒
        self._clock += 2.0
        f2 = self.make_fetcher(srv)
        f2.fetch_financials(["9902"], ["2026Q3"])
        self.assertEqual(self.sleeps, [3.0])

        # 帳本毀損時立即拒絕對外連線
        ledger_path = self.ledger / f"{FIXED_NOW.date().isoformat()}.json"
        ledger_path.write_text("{corrupt", encoding="utf-8")
        with self.assertRaises(RelayError) as ctx:
            f2.fetch_financials(["9901"], ["2026Q3"])
        self.assertEqual(ctx.exception.code, "fetch_ledger_corrupt")
        self.assertEqual(len(srv.requests), 2)

    def test_daily_cap_enforced_across_two_os_processes(self):
        ok_html = make_financial_html("9901", "測試甲", 2026, 3)
        srv = MockMopsServer(lambda _path, _idx: {"status": 200, "body": ok_html})
        self.addCleanup(srv.close)

        script = (
            "import datetime as dt, sys\n"
            "from pathlib import Path\n"
            f"sys.path.insert(0, {str(AREA)!r})\n"
            "from relaylib import fetch\n"
            "from relaylib.common import TAIPEI\n"
            "fixed = dt.datetime(2026, 12, 12, 10, 0, 0, tzinfo=TAIPEI)\n"
            "f = fetch.Fetcher(sys.argv[1], ledger_dir=sys.argv[2], daily_limit=3, min_interval=0.0,\n"
            f"  transport=fetch.LocalTestTransport('127.0.0.1', {srv.port}),\n"
            "  now_fn=lambda: fixed)\n"
            "res = f.fetch_financials(['9901', '9901'], ['2026Q3'])\n"
            "sys.exit(res['exit_code'])\n"
        )
        # 程式 1 跑 2 次請求（上限 3）
        p1 = subprocess.run([sys.executable, "-c", script, str(self.state), str(self.ledger)], capture_output=True, text=True)
        self.assertEqual(p1.returncode, fetch.EXIT_OK)
        self.assertEqual(len(srv.requests), 2)

        # 程式 2 換不同的 state_dir 但共用同一帳本，第 3 次成功、第 4 次觸發日上限停止
        p2 = subprocess.run([sys.executable, "-c", script, str(self.tmp / "state2"), str(self.ledger)], capture_output=True, text=True)
        self.assertEqual(p2.returncode, fetch.EXIT_DAILY_CAP)
        self.assertEqual(len(srv.requests), 3)

        snap = fetch.FetchLedger(self.ledger, "2026-12-12").snapshot()
        self.assertEqual(snap["count"], 3)


class StorageResumeAndRecheckTests(FetchTestCase):
    def test_same_file_no_overwrite_and_content_changed_stores_both(self):
        v1 = make_financial_html("9901", "測試甲", 2026, 3, body_note="版本一")
        v2 = make_financial_html("9901", "測試甲", 2026, 3, body_note="版本二")
        version = {"n": 1}

        srv = MockMopsServer(lambda _path, _idx: {"status": 200, "body": v1 if version["n"] == 1 else v2})
        self.addCleanup(srv.close)
        fetcher = self.make_fetcher(srv)

        r1 = fetcher.fetch_financials(["9901"], ["2026Q3"])
        blob1 = self.state / r1["rows"][0]["blob_path"]
        stat1 = blob1.stat()
        sha1 = r1["rows"][0]["sha256"]

        # 同檔重抓不覆寫
        r2 = fetcher.fetch_financials(["9901"], ["2026Q3"])
        self.assertFalse(r2["rows"][0]["content_changed"])
        self.assertEqual(r2["rows"][0]["storage_status"], "unchanged")
        self.assertEqual(blob1.stat().st_ino, stat1.st_ino)
        self.assertEqual(blob1.read_bytes(), v1)

        # 內容變更：多存第二份且標記 content_changed，舊檔完好保留
        version["n"] = 2
        r3 = fetcher.fetch_financials(["9901"], ["2026Q3"])
        self.assertTrue(r3["rows"][0]["content_changed"])
        self.assertEqual(r3["rows"][0]["result_code"], "ok_content_changed")
        self.assertEqual(r3["rows"][0]["previous_sha256"], sha1)
        blob2 = self.state / r3["rows"][0]["blob_path"]
        self.assertNotEqual(blob1, blob2)
        self.assertEqual(blob1.read_bytes(), v1)
        self.assertEqual(blob2.read_bytes(), v2)

    def test_crash_mid_batch_resumes_without_refetching_succeeded_items(self):
        fin1 = make_financial_html("9901", "測試甲", 2026, 3)
        fin2 = make_financial_html("9902", "測試乙", 2026, 3)
        fin3 = make_financial_html("9903", "測試丙", 2026, 3)

        def handler(path, _idx):
            if "9901" in path:
                return {"status": 200, "body": fin1}
            if "9902" in path:
                return {"status": 200, "body": fin2}
            return {"status": 200, "body": fin3}

        srv = MockMopsServer(handler)
        self.addCleanup(srv.close)

        base_transport = fetch.LocalTestTransport("127.0.0.1", srv.port)

        class CrashingTransport:
            def get(self, url, *, max_bytes):
                if "CO_ID=9902" in url:
                    raise RuntimeError("simulated crash")
                return base_transport.get(url, max_bytes=max_bytes)

        f_crash = self.make_fetcher(srv, transport=CrashingTransport())
        with self.assertRaises(RuntimeError):
            f_crash.fetch_financials(["9901", "9902", "9903"], ["2026Q3"], job_id="job-resume-1")
        # 9901 成功、9902 在 transport.get 拋錯：收據必須兩列皆留，且收據狀態標為 crashed / EXIT_ERROR
        receipts = list((self.state / "receipts").glob("*.json"))
        self.assertEqual(len(receipts), 1)
        crash_receipt = jsjson.loads(receipts[0].read_bytes())
        self.assertEqual(crash_receipt["status"], "crashed")
        self.assertEqual(crash_receipt["exit_code"], fetch.EXIT_ERROR)
        self.assertEqual(len(crash_receipt["rows"]), 2)
        self.assertEqual([r["result_code"] for r in crash_receipt["rows"]], ["ok", "transport_error"])
        self.assertEqual(len(srv.requests), 1)

        # 用同一個 job_id 重跑：9901 不重抓，直接抓 9902 與 9903
        f_ok = self.make_fetcher(srv)
        res = f_ok.fetch_financials(["9901", "9902", "9903"], ["2026Q3"], job_id="job-resume-1")
        self.assertEqual(res["exit_code"], fetch.EXIT_OK)
        self.assertEqual(len(res["skipped_resumed"]), 1)
        self.assertEqual(len(res["rows"]), 2)
        self.assertEqual(len(srv.requests), 3)  # 原本 1 次 + 續跑 2 次 = 3 次

    def test_recheck_four_outcomes_and_pdf_pending_text_compare(self):
        fin_same = make_financial_html("9901", "測試甲", 2026, 3, script_nonce="1")
        fin_script_changed_old = make_financial_html("9902", "測試乙", 2026, 3, script_nonce="1")
        fin_script_changed_new = make_financial_html("9902", "測試乙", 2026, 3, script_nonce="999")
        fin_text_changed_old = make_financial_html("9903", "測試丙", 2026, 3, body_note="舊數字 100")
        fin_text_changed_new = make_financial_html("9903", "測試丙", 2026, 3, body_note="新數字 200")
        pdf_old = make_pdf(b"pdf-old")
        pdf_new = make_pdf(b"pdf-new")

        def handler(path, _idx):
            if "CO_ID=9901" in path:
                return {"status": 200, "body": fin_same}
            if "CO_ID=9902" in path:
                return {"status": 200, "body": fin_script_changed_new}
            if "CO_ID=9903" in path:
                return {"status": 200, "body": fin_text_changed_new}
            if "CO_ID=9904" in path:
                return {"status": 500, "body": b"err"}
            if path == "/nas/STR/990120261110M001.pdf":
                return {"status": 200, "body": pdf_old}
            if path == "/nas/STR/990120261110M002.pdf":
                return {"status": 200, "body": pdf_new}
            return {"status": 404}

        srv = MockMopsServer(handler)
        self.addCleanup(srv.close)
        fetcher = self.make_fetcher(srv)

        old_vsha_9902 = fetch.visible_text_sha256(fetch.decode_html(fin_script_changed_old)[0])
        old_vsha_9903 = fetch.visible_text_sha256(fetch.decode_html(fin_text_changed_old)[0])

        items = [
            {
                "url": fetch.build_financial_report_url("9901", 2026, 3),
                "expected_sha256": sha256(fin_same),
            },
            {
                "url": fetch.build_financial_report_url("9902", 2026, 3),
                "expected_sha256": sha256(fin_script_changed_old),
                "expected_visible_text_sha256": old_vsha_9902,
            },
            {
                "url": fetch.build_financial_report_url("9903", 2026, 3),
                "expected_sha256": sha256(fin_text_changed_old),
                "expected_visible_text_sha256": old_vsha_9903,
            },
            {
                "url": fetch.build_financial_report_url("9904", 2026, 3),
                "expected_sha256": "a" * 64,
            },
            {
                "url": fetch.build_deck_pdf_url("9901", "990120261110M001.pdf"),
                "expected_sha256": sha256(pdf_old),
            },
            {
                "url": fetch.build_deck_pdf_url("9901", "990120261110M002.pdf"),
                "expected_sha256": sha256(pdf_old),
            },
        ]
        res = fetcher.recheck(items)
        self.assertEqual(res["exit_code"], fetch.EXIT_FAILED)
        statuses = [r["recheck_status"] for r in res["recheck_results"]]
        self.assertEqual(
            statuses,
            [
                "same",
                "bytes_changed_text_same",
                "content_changed",
                "fetch_failed",
                "same",
                "pending_text_compare",
            ],
        )
        # 兩種指紋皆有留存；PDF 差異不判文字而交給 4b
        self.assertIsNotNone(res["recheck_results"][1]["expected_visible_text_sha256"])
        self.assertIsNotNone(res["recheck_results"][1]["actual_visible_text_sha256"])
        self.assertTrue(res["recheck_results"][5]["text_compare_pending"])
        self.assertEqual(res["recheck_results"][5]["handoff"], "4b_pdf_extract")

    def test_403_and_pdf_security_block_halt_immediately_and_recheck_rejects_bad_url(self):
        block_html = b"<html><body>Request Rejected - Web Application Firewall</body></html>"
        list_html = make_conference_html(
            conf_row("9901", "測試甲", "115/11/10", "場次", pdf_anchor("990120261110M001.pdf"))
        )

        def handler(path, _idx):
            if path.startswith("/mops/web/ajax_t100sb02_1"):
                return {"status": 200, "body": list_html}
            if path == "/nas/STR/990120261110M001.pdf":
                return {"status": 200, "body": block_html}
            return {"status": 403, "body": b"Forbidden"}

        srv = MockMopsServer(handler)
        self.addCleanup(srv.close)
        fetcher = self.make_fetcher(srv)

        # PDF 網址回 200 擋頁時立刻停掉整輪並記為 blocked
        res_pdf_block = fetcher.fetch_decks(["9901"], "2026-11", "2026-11")
        self.assertEqual(res_pdf_block["exit_code"], fetch.EXIT_BLOCKED)
        self.assertEqual(res_pdf_block["rows"][1]["result_code"], "blocked_security_page")

        # 換一天測 403 立即停掉整輪
        day2 = dt.datetime(2026, 12, 13, 10, 0, 0, tzinfo=TAIPEI)
        fetcher_d2 = self.make_fetcher(srv, now_fn=lambda: day2)
        res_403 = fetcher_d2.fetch_financials(["9901", "9902"], ["2026Q3"])
        self.assertEqual(res_403["exit_code"], fetch.EXIT_BLOCKED)
        self.assertEqual(res_403["rows"][0]["result_code"], "http_403_blocked")
        self.assertEqual(len(res_403["rows"]), 1)

        # recheck 帶不允許的主機網址，連線前直接拒絕
        with self.assertRaises(RelayError) as ctx:
            fetcher_d2.recheck([{"url": "https://evil.example.com/a.pdf", "expected_sha256": "a" * 64}])
        self.assertEqual(ctx.exception.code, "url_not_allowed")

    def test_recheck_reads_visible_text_from_local_blob_and_batch_mode(self):
        old_fin = make_financial_html("9901", "測試甲", 2026, 3, script_nonce="1")
        new_fin = make_financial_html("9901", "測試甲", 2026, 3, script_nonce="2")
        mat_html = make_material_html("9901", "合成測試主旨", 5, spoke_time="09:00:00")
        state_flag = {"phase": 1}

        def handler(path, _idx):
            if "t164sb01" in path:
                return {"status": 200, "body": old_fin if state_flag["phase"] == 1 else new_fin}
            return {"status": 200, "body": mat_html}

        srv = MockMopsServer(handler)
        self.addCleanup(srv.close)
        fetcher = self.make_fetcher(srv)

        r_batch = fetcher.fetch_batch(
            codes=["9901"],
            periods=["2026Q3"],
            material_specs=[{"co_id": "9901", "spoke_date": "2026-12-12", "spoke_time": "090000", "seq_no": 5, "typek": "sii"}],
        )
        self.assertEqual(r_batch["exit_code"], fetch.EXIT_OK)
        self.assertEqual(r_batch["summary"]["succeeded"], 2)

        # 不傳 expected_visible_text_sha256，應自動從本機已存 blob 補算並判為 bytes_changed_text_same
        state_flag["phase"] = 2
        r_recheck = fetcher.recheck([
            {"url": fetch.build_financial_report_url("9901", 2026, 3), "expected_sha256": sha256(old_fin)}
        ])
        self.assertEqual(r_recheck["exit_code"], fetch.EXIT_OK)
        self.assertEqual(r_recheck["recheck_results"][0]["recheck_status"], "bytes_changed_text_same")


class CliTests(FetchTestCase):
    def test_cli_subcommands_codes_file_and_status(self):
        fin_html = make_financial_html("9901", "測試甲", 2026, 3)
        srv = MockMopsServer(lambda _path, _idx: {"status": 200, "body": fin_html})
        self.addCleanup(srv.close)

        codes_txt = self.tmp / "codes.txt"
        codes_txt.write_text("# 測試清單\n9901\n", encoding="utf-8")

        p4_json = self.tmp / "p4.json"
        p4_json.write_text(
            json.dumps({"directions": [{"representative": {"code": "9901"}}]}),
            encoding="utf-8",
        )

        # --min-interval < 5 必擋
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            rc_bad = fetch_originals.main(
                ["--state", str(self.state), "--min-interval", "1", "status"],
                now_fn=lambda: FIXED_NOW,
            )
        self.assertEqual(rc_bad, fetch.EXIT_ERROR)

        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            rc = fetch_originals.main(
                [
                    "--state", str(self.state),
                    "financials",
                    "--codes-file", str(p4_json),
                    "--periods", "2026Q3",
                ],
                transport=fetch.LocalTestTransport("127.0.0.1", srv.port),
                ledger_dir=self.ledger,
                now_fn=lambda: FIXED_NOW,
                clock_fn=self.fake_clock,
                sleep_fn=self.fake_sleep,
            )
        self.assertEqual(rc, fetch.EXIT_OK)
        out = json.loads(buf.getvalue())
        self.assertEqual(out["summary"]["succeeded"], 1)

        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            rc_status = fetch_originals.main(
                ["--state", str(self.state), "status"],
                ledger_dir=self.ledger,
                now_fn=lambda: FIXED_NOW,
            )
        self.assertEqual(rc_status, fetch.EXIT_OK)
        st = json.loads(buf.getvalue())
        self.assertEqual(st["ledger"]["count"], 1)

        self.assertEqual(fetch_originals.load_codes_file(codes_txt), ["9901"])


class Round1ReviewRegressionTests(FetchTestCase):
    def test_malformed_row_and_fullwidth_url_and_store_error_keep_receipt_valid(self):
        # 1. 混合一列壞日期（但檔案欄有合格 PDF）、一列正常（且官網含全形冒號）、後續還有一家公司
        rows_9901 = (
            conf_row("9901", "測試甲", "", "壞日期但有檔", pdf_anchor("990120261110M002.pdf"), site_html="&nbsp;")
            + conf_row(
                "9901",
                "測試甲",
                "115/11/10",
                "正常場次",
                pdf_anchor("990120261110M001.pdf"),
                site_html="<a href='http://ir.example.invalid：8080/zh'>官網</a>",
            )
        )
        list_9901 = make_conference_html(rows_9901)
        list_9902 = make_conference_html(conf_row("9902", "測試乙", "115/11/11", "場次", "&nbsp;"))
        pdf1 = make_pdf(b"ok-pdf-1")
        pdf2 = make_pdf(b"ok-pdf-2")
        fin1 = make_financial_html("9901", "測試甲", 2026, 3)

        def handler(path, _idx):
            if "co_id=9901" in path:
                return {"status": 200, "body": list_9901}
            if "co_id=9902" in path:
                return {"status": 200, "body": list_9902}
            if "t164sb01" in path:
                return {"status": 200, "body": fin1}
            if "M002.pdf" in path:
                return {"status": 200, "body": pdf2}
            return {"status": 200, "body": pdf1}

        srv = MockMopsServer(handler)
        self.addCleanup(srv.close)
        fetcher = self.make_fetcher(srv)

        res = fetcher.fetch_decks(["9901", "9902"], "2026-11", "2026-11", job_id="job-bad-row")
        # 有壞列必算失敗（exit 3），但壞列裡的合格 PDF 仍應下載，且不標為完成
        self.assertEqual(res["exit_code"], fetch.EXIT_FAILED)
        self.assertEqual(len(res["invalid_rows"]), 1)
        self.assertEqual(res["summary"]["sessions_found_count"], 3)
        self.assertEqual(res["summary"]["pdfs_discovered_count"], 2)
        self.assertEqual(res["company_websites"][0]["status"], "not_fetched_company_site")

        # 2. url_index.json 事前已毀損：連線前即拒絕
        (self.state / "url_index.json").write_text("{corrupt", encoding="utf-8")
        reqs_before = len(srv.requests)
        with self.assertRaises(RelayError) as ctx:
            fetcher.fetch_financials(["9901"], ["2026Q3"])
        self.assertEqual(ctx.exception.code, "url_index_corrupt")
        self.assertEqual(len(srv.requests), reqs_before)

        # 3. 執行中途寫檔／索引失敗：必須寫下失敗列並立刻停掉整輪，不浪費額度繼續抓下一家
        (self.state / "url_index.json").unlink()
        orig_store = fetcher.store.store

        def failing_store(*args, **kwargs):
            raise OSError("disk full")

        fetcher.store.store = failing_store
        try:
            res_err = fetcher.fetch_financials(["9901", "9902"], ["2026Q3"])
        finally:
            fetcher.store.store = orig_store
        self.assertEqual(res_err["exit_code"], fetch.EXIT_ERROR)
        self.assertEqual(res_err["status"], "halted_storage_error")
        self.assertEqual(len(res_err["rows"]), 1)
        self.assertEqual(res_err["rows"][0]["result_code"], "storage_error")

    def test_security_incident_announcement_not_misclassified_as_block_page(self):
        # 正常公司資安事件重訊內文含「基於資安考量」「偵測到異常」「安全性考量」不可誤判為擋頁
        mat = make_material_html(
            "9901",
            "說明本公司偵測到異常網路連線",
            seq_no=3,
            spoke_date="115/12/12",
            spoke_time="10:00:00",
            body="本公司基於資安考量與安全性考量啟動應變，營運未受影響。1.第一項 2.第二項",
        )
        srv = MockMopsServer(lambda _path, _idx: {"status": 200, "body": mat})
        self.addCleanup(srv.close)
        fetcher = self.make_fetcher(srv)

        res = fetcher.fetch_material_info([
            {"co_id": "9901", "spoke_date": "2026-12-12", "spoke_time": "100000", "seq_no": 3, "typek": "sii"},
        ])
        self.assertEqual(res["exit_code"], fetch.EXIT_OK)
        self.assertEqual(res["rows"][0]["result_code"], "ok")
        self.assertIsNone(fetcher.ledger_status()["blocked"])

        # 同公司同日但序號（即便內文有 1. / 2.）或發言時間不同，皆必須拒收
        res_bad = fetcher.fetch_material_info([
            {"co_id": "9901", "spoke_date": "2026-12-12", "spoke_time": "100000", "seq_no": 1, "typek": "sii"},
            {"co_id": "9901", "spoke_date": "2026-12-12", "spoke_time": "100001", "seq_no": 3, "typek": "sii"},
            {"co_id": "9901", "spoke_date": "2026-12-13", "spoke_time": "100000", "seq_no": 3, "typek": "sii"},
        ])
        self.assertEqual(res_bad["exit_code"], fetch.EXIT_FAILED)
        self.assertEqual(
            [r["result_code"] for r in res_bad["rows"]],
            ["material_info_seq_mismatch", "material_info_time_mismatch", "material_info_date_mismatch"],
        )

    def test_individual_financial_mentioning_consolidated_in_footnote_is_rejected(self):
        indiv_with_footnote = make_financial_html(
            "9901",
            "測試甲",
            2026,
            3,
            consolidated=False,
            body_note="附註：子公司資訊請另參閱合併財務報告。",
        )
        srv = MockMopsServer(lambda _path, _idx: {"status": 200, "body": indiv_with_footnote})
        self.addCleanup(srv.close)
        fetcher = self.make_fetcher(srv)
        res = fetcher.fetch_financials(["9901"], ["2026Q3"])
        self.assertEqual(res["exit_code"], fetch.EXIT_FAILED)
        self.assertEqual(res["rows"][0]["result_code"], "financial_scope_mismatch")

    def test_list_script_not_found_short_columns_and_all_invalid_filenames(self):
        script_fake = "<html><body><script>var msg='查無資料';</script><div>改版錯誤</div></body></html>".encode("utf-8")
        file_missing = "<html><body>檔案不存在</body></html>".encode("utf-8")
        short_row = make_conference_html("<tr><td>9903</td><td>測試丙</td><td>115/11/10</td></tr>")
        all_bad_fn = make_conference_html(
            conf_row("9904", "測試丁", "115/11/10", "壞檔名", pdf_anchor("../evil.pdf"))
        )

        def handler(path, _idx):
            if "co_id=9901" in path:
                return {"status": 200, "body": script_fake}
            if "co_id=9902" in path:
                return {"status": 200, "body": file_missing}
            if "co_id=9903" in path:
                return {"status": 200, "body": short_row}
            return {"status": 200, "body": all_bad_fn}

        srv = MockMopsServer(handler)
        self.addCleanup(srv.close)
        fetcher = self.make_fetcher(srv)

        r1 = fetcher.fetch_decks(["9901"], "2026-11", "2026-11")
        r2 = fetcher.fetch_decks(["9902"], "2026-11", "2026-11")
        r3 = fetcher.fetch_decks(["9903"], "2026-11", "2026-11")
        r4 = fetcher.fetch_decks(["9904"], "2026-11", "2026-11")

        self.assertEqual(r1["exit_code"], fetch.EXIT_FAILED)
        self.assertEqual(r1["rows"][0]["result_code"], "list_invalid_format")
        self.assertEqual(r2["exit_code"], fetch.EXIT_FAILED)
        self.assertEqual(r2["rows"][0]["result_code"], "soft_not_found")
        self.assertEqual(r3["exit_code"], fetch.EXIT_FAILED)
        self.assertEqual(r3["rows"][0]["result_code"], "list_invalid_format")
        self.assertEqual(r4["exit_code"], fetch.EXIT_FAILED)
        self.assertEqual(r4["rows"][0]["result_code"], "list_needs_human")
        self.assertEqual(r4["needs_human"][0]["reason_code"], "deck_filename_invalid")

    def test_non_200_block_page_halts_without_retry(self):
        waf_503 = b"<html><body><h1>Request Rejected</h1><p>Web Application Firewall</p></body></html>"
        srv = MockMopsServer(lambda _path, _idx: {"status": 503, "body": waf_503})
        self.addCleanup(srv.close)
        fetcher = self.make_fetcher(srv)

        res = fetcher.fetch_financials(["9901", "9902"], ["2026Q3"])
        self.assertEqual(res["exit_code"], fetch.EXIT_BLOCKED)
        self.assertEqual(res["rows"][0]["result_code"], "blocked_security_page")
        self.assertEqual(res["rows"][0]["http_status"], 503)
        self.assertEqual(len(srv.requests), 1)

    def test_cross_worktree_default_ledger_and_cross_midnight_pacing_and_early_validation(self):
        ok_html = make_financial_html("9901", "測試甲", 2026, 3)
        srv = MockMopsServer(lambda _path, _idx: {"status": 200, "body": ok_html})
        self.addCleanup(srv.close)

        fake_home = self.tmp / "fake_home"
        fake_home.mkdir()
        day1 = dt.datetime(2026, 12, 12, 23, 59, 58, tzinfo=TAIPEI)
        day2 = dt.datetime(2026, 12, 13, 0, 0, 0, tzinfo=TAIPEI)

        with mock.patch("pathlib.Path.home", return_value=fake_home):
            f_a = fetch.Fetcher(
                self.tmp / "wt_a",
                daily_limit=2,
                min_interval=5.0,
                transport=fetch.LocalTestTransport("127.0.0.1", srv.port),
                now_fn=lambda: day1,
                clock_fn=self.fake_clock,
                sleep_fn=self.fake_sleep,
            )
            f_b = fetch.Fetcher(
                self.tmp / "wt_b",
                daily_limit=2,
                min_interval=5.0,
                transport=fetch.LocalTestTransport("127.0.0.1", srv.port),
                now_fn=lambda: day1,
                clock_fn=self.fake_clock,
                sleep_fn=self.fake_sleep,
            )
            # 跨 worktree 共用同一份每日上限（2 次）
            self.assertEqual(f_a.fetch_financials(["9901"], ["2026Q3"])["exit_code"], fetch.EXIT_OK)
            self._clock += 1.0
            r_b = f_b.fetch_financials(["9901", "9901"], ["2026Q3"])
            self.assertEqual(r_b["exit_code"], fetch.EXIT_DAILY_CAP)
            self.assertEqual(self.sleeps, [4.0])
            self.assertEqual(r_b["summary"]["total_requests"], 1)
            self.assertEqual(r_b["summary"]["skipped_blocked_or_capped"], 1)

            # 跨午夜換日，仍應遵守 5 秒間隔（只過 2 秒需補睡 3 秒）
            self._clock += 2.0
            f_midnight = fetch.Fetcher(
                self.tmp / "wt_a",
                daily_limit=2,
                min_interval=5.0,
                transport=fetch.LocalTestTransport("127.0.0.1", srv.port),
                now_fn=lambda: day2,
                clock_fn=self.fake_clock,
                sleep_fn=self.fake_sleep,
            )
            self.assertEqual(f_midnight.fetch_financials(["9901"], ["2026Q3"])["exit_code"], fetch.EXIT_OK)
            self.assertEqual(self.sleeps, [4.0, 3.0])

        # 重大訊息規格與 job_id 必須在任何連線或建收據前就檢查
        receipts_before = len(list((self.state / "receipts").glob("*.json")))
        f_val = self.make_fetcher(srv)
        with self.assertRaises(RelayError):
            f_val.fetch_batch(
                codes=["9901"],
                periods=["2026Q3"],
                material_specs=[{"co_id": "9901", "spoke_date": "bad-date", "spoke_time": "100000", "seq_no": 1}],
            )
        with self.assertRaises(RelayError):
            f_val.fetch_financials(["9901"], ["2026Q3"], job_id="bad/job")
        self.assertEqual(len(list((self.state / "receipts").glob("*.json"))), receipts_before)

    def test_tls_error_classification_and_invalid_port_and_lossy_decode(self):
        class FakeTlsConn:
            def request(self, *args, **kwargs):
                raise ssl.SSLCertVerificationError("certificate verify failed")

            def close(self):
                pass

        got = fetch._execute_http(FakeTlsConn(), fetch.build_financial_report_url("9901", 2026, 3), max_bytes=1024)
        self.assertEqual(got["code"], "tls_cert_error")
        self.assertEqual(got["error_detail"], "SSLCertVerificationError")

        # 非數字 port 應回 url_not_allowed 而非 ValueError
        with self.assertRaises(RelayError) as ctx:
            fetch.validate_mops_url("https://mopsov.twse.com.tw:abc/nas/STR/990120261110M001.pdf")
        self.assertEqual(ctx.exception.code, "url_not_allowed")

        # 無法純淨解碼（utf-8-replace）不得判為 bytes_changed_text_same
        bad_bytes = make_financial_html("9901", "測試甲", 2026, 3, encoding="utf-8") + b"\xff\xfe"
        srv = MockMopsServer(lambda _path, _idx: {"status": 200, "body": bad_bytes})
        self.addCleanup(srv.close)
        fetcher = self.make_fetcher(srv)
        _, enc = fetch.decode_html(bad_bytes)
        self.assertEqual(enc, "utf-8-replace")
        vsha = fetch.visible_text_sha256(fetch.decode_html(bad_bytes)[0])
        res = fetcher.recheck([{
            "url": fetch.build_financial_report_url("9901", 2026, 3),
            "expected_sha256": "b" * 64,
            "expected_visible_text_sha256": vsha,
        }])
        self.assertEqual(res["recheck_results"][0]["recheck_status"], "content_changed")
        self.assertEqual(res["recheck_results"][0]["text_compare_status"], "decode_lossy")


class Round2ReviewRegressionTests(FetchTestCase):
    def test_canonical_url_strictness_limits_and_table_header_and_financial_title_year(self):
        # 1. 非標準寫法（大寫主機、:443、month=7）一律拒收，防止索引分裂
        for bad in (
            "https://MOPSOV.TWSE.COM.TW/nas/STR/990120261110M001.pdf",
            "https://mopsov.twse.com.tw:443/nas/STR/990120261110M001.pdf",
            "https://mopsov.twse.com.tw/mops/web/ajax_t100sb02_1?encodeURIComponent=1&firstin=true&step=1&TYPEK=all&co_id=9901&year=115&month=7",
        ):
            with self.assertRaises(RelayError) as ctx:
                fetch.validate_mops_url(bad)
            self.assertEqual(ctx.exception.code, "url_not_allowed")

        # 2. daily_limit > 120 與正式連線 min_interval < 5 必擋
        with self.assertRaises(RelayError):
            fetch.Fetcher(self.state, ledger_dir=self.ledger, daily_limit=121)
        with self.assertRaises(RelayError):
            fetch.Fetcher(self.state, ledger_dir=self.ledger, min_interval=1.0)
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            rc = fetch_originals.main(
                ["--state", str(self.state), "--daily-limit", "121", "status"],
                ledger_dir=self.ledger,
            )
        self.assertEqual(rc, fetch.EXIT_ERROR)

        # 3. pacing.json 若是陣列也必須回報 fetch_ledger_corrupt 而非 AttributeError
        self.ledger.mkdir(parents=True, exist_ok=True)
        (self.ledger / "pacing.json").write_text("[]", encoding="utf-8")
        with self.assertRaises(RelayError) as ctx2:
            fetch.FetchLedger(self.ledger, "2026-12-12").snapshot()
        self.assertEqual(ctx2.exception.code, "fetch_ledger_corrupt")

        # 4. 財報標題含「2026 年第3季」不應誤把 2026 當成另一家公司代號
        html_year_space = (
            "<html><head><meta charset='utf-8'>"
            "<title>9901 2026 年第3季合併財務報告</title></head>"
            "<body><div class='header'><div>9901 測試甲 2026年第3季合併財務報告</div></div></body></html>"
        ).encode("utf-8")
        v_fin = fetch.verify_financial_report(html_year_space, "9901", 2026, 3)
        self.assertTrue(v_fin["ok"])

        # 5. 法說列表表頭欄位順序改變時，必回 list_invalid_format
        bad_header = (
            "<html><body><table id='myTable'><thead><tr>"
            "<th>公司名稱</th><th>公司代號</th><th>召開法人說明會日期</th><th>時間</th><th>地點</th><th>說明</th><th>中文檔案</th>"
            "</tr></thead><tr><td>測試甲</td><td>9901</td><td>115/11/10</td><td>14:00</td><td>線上</td><td>說明</td><td>無</td></tr>"
            "</table></body></html>"
        ).encode("utf-8")
        v_list = fetch.parse_conference_list(bad_header, "9901")
        self.assertFalse(v_list["ok"])
        self.assertEqual(v_list["code"], "list_invalid_format")

    def test_midnight_wait_credits_post_sleep_date(self):
        ok1 = make_financial_html("9901", "測試甲", 2026, 3)
        ok2 = make_financial_html("9902", "測試乙", 2026, 3)
        srv = MockMopsServer(lambda path, _idx: {"status": 200, "body": ok1 if "9901" in path else ok2})
        self.addCleanup(srv.close)

        # 模擬 23:59:58 送第 1 筆，等 5 秒後變成隔日 00:00:03，應記在 12/13 而非 12/12
        wall = {"now": dt.datetime(2026, 12, 12, 23, 59, 58, tzinfo=TAIPEI)}

        def adv_sleep(sec: float) -> None:
            self.sleeps.append(sec)
            self._clock += sec
            wall["now"] = wall["now"] + dt.timedelta(seconds=sec)

        fetcher = self.make_fetcher(srv, now_fn=lambda: wall["now"], sleep_fn=adv_sleep)
        res = fetcher.fetch_financials(["9901", "9902"], ["2026Q3"])
        self.assertEqual(res["exit_code"], fetch.EXIT_OK)
        self.assertEqual(fetch.FetchLedger(self.ledger, "2026-12-12").snapshot()["count"], 1)
        self.assertEqual(fetch.FetchLedger(self.ledger, "2026-12-13").snapshot()["count"], 1)


class Round3ReviewRegressionTests(FetchTestCase):
    def test_unrecognized_link_and_company_mismatch_and_missing_header(self):
        # 1. 無文字亦無檔名之圖片連結應進 invalid_files (deck_link_unrecognized) 且 file_status 為 needs_human
        rows_img_link = conf_row("9901", "測試甲", "115/11/15", "圖片連結", "<a href='#'><img src='icon.gif'></a>")
        # 2. 只有別家公司列應回 list_company_mismatch；無表頭表格應回 list_invalid_format
        rows_other = make_conference_html(conf_row("9902", "測試乙", "115/11/10", "他家", "&nbsp;"))
        no_header = b"<html><body><table id='myTable'><tr><td>9901</td><td>a</td><td>115/11/10</td><td>14:00</td><td>x</td><td>y</td><td>z</td></tr></table></body></html>"

        p_img = fetch.parse_conference_list(make_conference_html(rows_img_link), "9901")
        self.assertTrue(p_img["ok"])
        self.assertEqual(p_img["code"], "list_needs_human")
        self.assertEqual(p_img["sessions"][0]["file_status"], "needs_human")
        self.assertEqual(p_img["invalid_files"][0]["code"], "deck_link_unrecognized")
        self.assertEqual(p_img["needs_human"][0]["reason_code"], "deck_link_unrecognized")

        p_other = fetch.parse_conference_list(rows_other, "9901")
        self.assertFalse(p_other["ok"])
        self.assertEqual(p_other["code"], "list_company_mismatch")
        self.assertEqual(p_other["skipped_other_company_rows"], 1)

        p_no_hdr = fetch.parse_conference_list(no_header, "9901")
        self.assertFalse(p_no_hdr["ok"])
        self.assertEqual(p_no_hdr["code"], "list_invalid_format")

    def test_url_index_nested_schema_validation_and_resume_self_heal(self):
        # 1. url_index.json 單筆條目缺 history 欄位時，check_ready 連線前即攔下
        self.state.mkdir(parents=True, exist_ok=True)
        bad_idx = {
            "schema": fetch.INDEX_SCHEMA,
            "urls": {"https://mopsov.twse.com.tw/nas/STR/990120261110M001.pdf": {"latest_sha256": "a" * 64}},
        }
        (self.state / "url_index.json").write_text(json.dumps(bad_idx), encoding="utf-8")
        ok_html = make_conference_html(
            conf_row("9901", "測試甲", "115/11/10", "場次", pdf_anchor("990120261110M001.pdf"))
        )
        ok_pdf = make_pdf(b"heal-pdf")
        srv = MockMopsServer(
            lambda p, _i: {"status": 200, "body": ok_pdf if p.endswith(".pdf") else ok_html}
        )
        self.addCleanup(srv.close)
        fetcher = self.make_fetcher(srv)
        with self.assertRaises(RelayError) as ctx:
            fetcher.fetch_decks(["9901"], "2026-11", "2026-11")
        self.assertEqual(ctx.exception.code, "url_index_corrupt")
        self.assertEqual(len(srv.requests), 0)

        # 2. 續跑點指向無效或含 needs_human 舊列表時，應自動清掉失效續跑點並重抓
        (self.state / "url_index.json").unlink()
        list_url = fetch.build_conference_list_url("9901", 2026, 11)
        bad_raw = b"<html><body>corrupt list</body></html>"
        bad_sha = sha256(bad_raw)
        blobs_dir = self.state / "blobs"
        blobs_dir.mkdir(parents=True, exist_ok=True)
        (blobs_dir / f"{bad_sha}.html").write_bytes(bad_raw)
        ckpt_dir = self.state / "checkpoints"
        ckpt_dir.mkdir(parents=True, exist_ok=True)
        (ckpt_dir / "job-heal.json").write_text(
            json.dumps({
                "schema": fetch.CHECKPOINT_SCHEMA,
                "job_id": "job-heal",
                "status": "in_progress",
                "completed": {
                    f"list:{list_url}": {
                        "url": list_url,
                        "sha256": bad_sha,
                        "blob_path": f"blobs/{bad_sha}.html",
                        "result_code": "list_ok_all_pdf",
                    }
                },
            }),
            encoding="utf-8",
        )
        res = fetcher.fetch_decks(["9901"], "2026-11", "2026-11", job_id="job-heal")
        self.assertEqual(res["exit_code"], fetch.EXIT_OK)
        self.assertEqual(len(srv.requests), 2)
        self.assertEqual(len(res["skipped_resumed"]), 0)


class NeedsHumanFallbackTests(FetchTestCase):
    def test_round5_five_gaps_all_route_to_needs_human_without_leakage(self):
        """驗證第 5 輪審查列出的 5 個缺口全數落入 needs_human 且不外漏或靜默成功。"""
        pdf_m001 = make_pdf(b"gap-m001")
        pdf_m002 = make_pdf(b"gap-m002")

        # 缺口 1~3：允許清單舊漏網文字；缺口 4：未閉合 <a>（含網站欄未閉合）；缺口 5：正常列混未知列
        cases = [
            ("r5_gap1_multi_sentence", conf_row("9901", "測試甲", "115/11/10", "場1", "簡報已上傳本公司投資人專區。影音檔會後公告"), "non_link_cell_text", 0),
            ("r5_gap2_br_split", conf_row("9901", "測試甲", "115/11/11", "場2", "簡報置於投資人專區<br>會後公告"), "non_link_cell_text", 0),
            ("r5_gap3_already_uploaded", conf_row("9901", "測試甲", "115/11/12", "場3", "簡報已於會後上傳"), "non_link_cell_text", 0),
            (
                "r5_gap4_unclosed_anchor_isolated",
                conf_row("9901", "測試甲", "115/11/13", "未閉合a", "<a href='#'>990120261110M001.pdf", site_html="<a href='https://ir.example.invalid'>官網")
                + conf_row("9901", "測試甲", "115/11/14", "下一列正常", pdf_anchor("990120261110M002.pdf")),
                "unclosed_anchor",
                1,
            ),
            (
                "r5_gap5_mixed_normal_and_unknown_row",
                conf_row("9901", "測試甲", "115/11/15", "正常", pdf_anchor("990120261110M001.pdf"))
                + "<tr><td colspan='7'>待補充說明列</td></tr>",
                "unrecognized_table_row",
                1,
            ),
        ]

        current = {"html": b""}

        def handler(path, _idx):
            if path.startswith("/mops/web/ajax_t100sb02_1"):
                return {"status": 200, "body": current["html"]}
            if path == "/nas/STR/990120261110M001.pdf":
                return {"status": 200, "body": pdf_m001}
            if path == "/nas/STR/990120261110M002.pdf":
                return {"status": 200, "body": pdf_m002}
            return {"status": 404, "body": b"unexpected"}

        srv = MockMopsServer(handler)
        self.addCleanup(srv.close)

        for idx, (name, rows_html, exp_reason, exp_pdfs) in enumerate(cases):
            with self.subTest(case=name):
                current["html"] = make_conference_html(rows_html)
                reqs_before = len(srv.requests)
                fetcher = fetch.Fetcher(
                    self.tmp / f"gap-state-{idx}",
                    ledger_dir=self.tmp / f"gap-ledger-{idx}",
                    transport=fetch.LocalTestTransport("127.0.0.1", srv.port),
                    now_fn=lambda: FIXED_NOW,
                    clock_fn=self.fake_clock,
                    sleep_fn=self.fake_sleep,
                )
                res = fetcher.fetch_decks(["9901"], "2026-11", "2026-11", job_id=f"job-gap-{idx}")
                self.assertEqual(res["exit_code"], fetch.EXIT_FAILED)
                self.assertEqual(res["rows"][0]["result_code"], "list_needs_human")
                self.assertEqual(len(srv.requests) - reqs_before, 1 + exp_pdfs)
                self.assertGreaterEqual(len(res["needs_human"]), 1)
                self.assertIn(exp_reason, [item["reason_code"] for item in res["needs_human"]])
                # 未閉合 <a> 不應外漏影響下一列
                if name == "r5_gap4_unclosed_anchor_isolated":
                    self.assertEqual([s["file_status"] for s in res["sessions"]], ["needs_human", "has_pdf"])
                # 有 needs_human 的列表不得標為續跑完成
                ckpt_path = self.tmp / f"gap-state-{idx}" / "checkpoints" / f"job-gap-{idx}.json"
                if exp_pdfs == 0:
                    self.assertFalse(ckpt_path.exists())
                else:
                    ckpt = jsjson.loads(ckpt_path.read_bytes())
                    self.assertTrue(all(not k.startswith("list:") for k in ckpt["completed"]))

    def test_only_pure_has_pdf_exits_zero_and_all_other_inputs_need_human(self):
        """核心不變式：除了全部場次皆純 has_pdf 並成功下載，任何其他輸入都不會 exit 0。"""
        pdf_a = make_pdf(b"pure-pdf-a")
        pdf_b = make_pdf(b"pure-pdf-b")
        current = {"html": b""}

        def handler(path, _idx):
            if path.startswith("/mops/web/ajax_t100sb02_1"):
                return {"status": 200, "body": current["html"]}
            if path == "/nas/STR/990120261110M001.pdf":
                return {"status": 200, "body": pdf_a}
            if path == "/nas/STR/990120261110M002.pdf":
                return {"status": 200, "body": pdf_b}
            return {"status": 404, "body": b"unexpected"}

        srv = MockMopsServer(handler)
        self.addCleanup(srv.close)

        # A. 純 has_pdf 才可 exit 0
        pure_html_cases = [
            ("onclick_pdf", make_conference_html(conf_row("9901", "測試甲", "115/11/10", "場次", pdf_anchor("990120261110M001.pdf"))), 1),
            ("relative_nas_href", make_conference_html(conf_row("9901", "測試甲", "115/11/10", "場次", "<a href='/nas/STR/990120261110M001.pdf'>990120261110M001.pdf</a>")), 1),
            ("canonical_mops_href", make_conference_html(conf_row("9901", "測試甲", "115/11/10", "場次", "<a href='https://mopsov.twse.com.tw/nas/STR/990120261110M001.pdf'>990120261110M001.pdf</a>")), 1),
            ("anchor_hash_text_pdf", make_conference_html(conf_row("9901", "測試甲", "115/11/10", "場次", "<a href='#'>990120261110M001.pdf</a>")), 1),
            ("two_pdfs_one_cell", make_conference_html(conf_row("9901", "測試甲", "115/11/10", "場次", pdf_anchor("990120261110M001.pdf") + "&nbsp;" + pdf_anchor("990120261110M002.pdf"))), 2),
        ]
        for idx, (name, html_bytes, exp_pdfs) in enumerate(pure_html_cases):
            with self.subTest(pure=name):
                current["html"] = html_bytes
                reqs_before = len(srv.requests)
                fetcher = fetch.Fetcher(
                    self.tmp / f"pure-state-{idx}",
                    ledger_dir=self.tmp / f"pure-ledger-{idx}",
                    transport=fetch.LocalTestTransport("127.0.0.1", srv.port),
                    now_fn=lambda: FIXED_NOW,
                    clock_fn=self.fake_clock,
                    sleep_fn=self.fake_sleep,
                )
                res = fetcher.fetch_decks(["9901"], "2026-11", "2026-11", job_id=f"job-pure-{idx}")
                self.assertEqual(res["exit_code"], fetch.EXIT_OK)
                self.assertEqual(res["rows"][0]["result_code"], "list_ok_all_pdf")
                self.assertEqual(res["needs_human"], [])
                self.assertTrue(all(s["file_status"] == "has_pdf" for s in res["sessions"]))
                self.assertEqual(len(srv.requests) - reqs_before, 1 + exp_pdfs)

        # B. 其餘任何輸入都不會 exit 0，必入 needs_human 且具完整 6 欄
        fallback_cases = [
            ("blank_nbsp", make_conference_html(conf_row("9901", "測試甲", "115/11/10", "s", "&nbsp;")), 0),
            ("blank_wu", make_conference_html(conf_row("9901", "測試甲", "115/11/10", "s", "無")), 0),
            ("blank_wu_period", make_conference_html(conf_row("9901", "測試甲", "115/11/10", "s", "無。")), 0),
            ("blank_dash", make_conference_html(conf_row("9901", "測試甲", "115/11/10", "s", "-")), 0),
            ("notice_post_conf", make_conference_html(conf_row("9901", "測試甲", "115/11/10", "s", "內容檔案於當日會後公告於公開資訊觀測站")), 0),
            ("notice_with_dot_date", make_conference_html(conf_row("9901", "測試甲", "115/11/10", "s", "內容檔案於115.11.10會後公告")), 0),
            ("notice_multi_clause", make_conference_html(conf_row("9901", "測試甲", "115/11/10", "s", "詳公司網站，會後公告")), 0),
            ("notice_site_only", make_conference_html(conf_row("9901", "測試甲", "115/11/10", "s", "詳公司網站")), 0),
            ("pptx_anchor", make_conference_html(conf_row("9901", "測試甲", "115/11/10", "s", pdf_anchor("990120261110M001.pptx"))), 0),
            ("docx_anchor", make_conference_html(conf_row("9901", "測試甲", "115/11/10", "s", pdf_anchor("990120261110M001.docx"))), 0),
            ("english_pdf", make_conference_html(conf_row("9901", "測試甲", "115/11/10", "s", pdf_anchor("990120261110E001.pdf"))), 0),
            ("external_url_text", make_conference_html(conf_row("9901", "測試甲", "115/11/10", "s", "相關資料請見 https://ir.example.invalid/ir/")), 0),
            ("external_url_anchor", make_conference_html(conf_row("9901", "測試甲", "115/11/10", "s", "<a href='https://ir.example.invalid/deck.pdf'>公司簡報</a>")), 0),
            ("plain_text_pdf_name", make_conference_html(conf_row("9901", "測試甲", "115/11/10", "s", "990120261110M001.pdf（中文版）")), 0),
            ("plain_text_stem", make_conference_html(conf_row("9901", "測試甲", "115/11/10", "s", "990120261110M001")), 0),
            ("traversal_pdf", make_conference_html(conf_row("9901", "測試甲", "115/11/10", "s", pdf_anchor("../evil.pdf"))), 0),
            ("other_company_pdf", make_conference_html(conf_row("9901", "測試甲", "115/11/10", "s", pdf_anchor("990220261110M001.pdf"))), 0),
            ("mismatched_anchor_attr", make_conference_html(conf_row("9901", "測試甲", "115/11/10", "s", "<a href='#' onclick=\"fileName.value='990120261110M001.pdf'\">下載簡報</a>")), 0),
            ("img_only_anchor", make_conference_html(conf_row("9901", "測試甲", "115/11/10", "s", "<a href='#'><img src='icon.gif'></a>")), 0),
            ("unclosed_anchor", make_conference_html(conf_row("9901", "測試甲", "115/11/10", "s", "<a href='#'>990120261110M001.pdf")), 0),
            ("pdf_plus_extra_text", make_conference_html(conf_row("9901", "測試甲", "115/11/10", "s", pdf_anchor("990120261110M001.pdf") + " 另見 https://ir.example.invalid/x")), 1),
            ("pdf_plus_pptx", make_conference_html(conf_row("9901", "測試甲", "115/11/10", "s", pdf_anchor("990120261110M001.pdf") + pdf_anchor("990120261110M002.pptx"))), 1),
            ("pdf_plus_english", make_conference_html(conf_row("9901", "測試甲", "115/11/10", "s", pdf_anchor("990120261110M001.pdf") + pdf_anchor("990120261110E001.pdf"))), 1),
            ("pdf_plus_unclosed_anchor", make_conference_html(conf_row("9901", "測試甲", "115/11/10", "s", pdf_anchor("990120261110M001.pdf") + "<a href='#'>未關")), 1),
            ("in_table_no_data_row", make_conference_html("<tr><td colspan='7'>查無符合條件之資料</td></tr>"), 0),
            ("standalone_no_data_page", "<html><body>查無符合條件之資料</body></html>".encode("utf-8"), 0),
            ("zero_rows_empty_table", make_conference_html(""), 0),
        ]

        for idx, (name, html_bytes, exp_pdfs) in enumerate(fallback_cases):
            with self.subTest(fallback=name):
                current["html"] = html_bytes
                reqs_before = len(srv.requests)
                state_dir = self.tmp / f"fb-state-{idx}"
                fetcher = fetch.Fetcher(
                    state_dir,
                    ledger_dir=self.tmp / f"fb-ledger-{idx}",
                    transport=fetch.LocalTestTransport("127.0.0.1", srv.port),
                    now_fn=lambda: FIXED_NOW,
                    clock_fn=self.fake_clock,
                    sleep_fn=self.fake_sleep,
                )
                res = fetcher.fetch_decks(["9901"], "2026-11", "2026-11", job_id=f"job-fb-{idx}")
                self.assertEqual(res["exit_code"], fetch.EXIT_FAILED)
                self.assertNotEqual(res["exit_code"], fetch.EXIT_OK)
                self.assertEqual(res["rows"][0]["result_code"], "list_needs_human")
                self.assertEqual(len(srv.requests) - reqs_before, 1 + exp_pdfs)
                self.assertTrue(all(s["file_status"] in ("has_pdf", "needs_human") for s in res["sessions"]))
                self.assertGreaterEqual(len(res["needs_human"]), 1)
                for nh in res["needs_human"]:
                    self.assertEqual(
                        set(nh.keys()),
                        {"co_id", "year_month", "session_date", "reason_code", "raw_cell_text", "list_receipt_id"},
                    )
                    self.assertEqual(nh["co_id"], "9901")
                    self.assertEqual(nh["year_month"], "2026-11")
                    self.assertEqual(nh["list_receipt_id"], res["run_id"])
                ckpt_path = state_dir / "checkpoints" / f"job-fb-{idx}.json"
                if ckpt_path.exists():
                    ckpt = jsjson.loads(ckpt_path.read_bytes())
                    self.assertTrue(all(not k.startswith("list:") for k in ckpt["completed"]))

    def test_cli_prints_needs_human_count_and_try_finally_block_cooldown(self):
        # 1. CLI 含 needs_human 時必印出件數到 stderr 且回傳 exit 3；純 has_pdf 回傳 exit 0
        pdf_a = make_pdf(b"cli-pdf-a")
        html_nh = make_conference_html(
            conf_row("9901", "測試甲", "115/11/10", "s1", pdf_anchor("990120261110M001.pdf"))
            + conf_row("9901", "測試甲", "115/11/11", "s2", "無。")
            + conf_row("9901", "測試甲", "115/11/12", "s3", "會後公告")
        )
        srv = MockMopsServer(
            lambda p, _i: {"status": 200, "body": pdf_a if p.endswith(".pdf") else html_nh}
        )
        self.addCleanup(srv.close)

        out_buf = io.StringIO()
        err_buf = io.StringIO()
        with contextlib.redirect_stdout(out_buf), contextlib.redirect_stderr(err_buf):
            rc = fetch_originals.main(
                ["--state", str(self.state), "decks", "--codes", "9901", "--start", "2026-11", "--end", "2026-11"],
                transport=fetch.LocalTestTransport("127.0.0.1", srv.port),
                ledger_dir=self.ledger,
                now_fn=lambda: FIXED_NOW,
                clock_fn=self.fake_clock,
                sleep_fn=self.fake_sleep,
            )
        self.assertEqual(rc, fetch.EXIT_FAILED)
        payload = json.loads(out_buf.getvalue())
        self.assertEqual(payload["summary"]["needs_human_count"], 2)
        self.assertIn("needs_human: 2", err_buf.getvalue())

        # 2. HTTP 429 與 HTTP 200 擋頁即使寫收據時磁碟滿拋 OSError，帳本冷卻仍必須透過 try/finally 寫入
        for idx, resp_payload in enumerate([
            {"status": 429, "body": b"rate limited"},
            {"status": 200, "body": b"<html><body>Request Rejected. Your support ID is 12345.</body></html>"},
        ]):
            state_dir = self.tmp / f"blk-err-state-{idx}"
            ledger_dir = self.tmp / f"blk-err-ledger-{idx}"
            srv_blk = MockMopsServer(lambda _p, _i, pl=resp_payload: pl)
            self.addCleanup(srv_blk.close)
            fetcher_blk = fetch.Fetcher(
                state_dir,
                ledger_dir=ledger_dir,
                transport=fetch.LocalTestTransport("127.0.0.1", srv_blk.port),
                now_fn=lambda: FIXED_NOW,
                clock_fn=self.fake_clock,
                sleep_fn=self.fake_sleep,
            )

            def fail_record(*_args, **_kwargs):
                raise OSError("disk full on receipt")

            fetcher_blk._record_row = fail_record  # type: ignore[method-assign]
            with self.assertRaises(OSError):
                fetcher_blk.fetch_financials(["9901"], ["2026Q3"])
            snap = fetch.FetchLedger(ledger_dir, "2026-12-12").snapshot()
            self.assertIsNotNone(snap["blocked"])
            self.assertEqual(
                snap["blocked"]["reason"],
                "http_429_rate_limited" if idx == 0 else "blocked_security_page",
            )


if __name__ == "__main__":
    unittest.main()
