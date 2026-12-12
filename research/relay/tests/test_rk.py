"""研究工具箱入口 `rk`（toolbox.py 與 rk.py）完整離線測試。

全部使用自編合成 PDF、合成法說列表與合成財報 HTML 及本機假伺服器（127.0.0.1），
絕不包含任何真實簡報或財報原文。
"""

from __future__ import annotations

import contextlib
import datetime as dt
import http.server
import io
import json
import os
from pathlib import Path
import shutil
import socketserver
import sys
import tempfile
import threading
import unittest
import unittest.mock
from urllib import parse as urlparse

sys.path.insert(0, str(Path(__file__).resolve().parent))
from helpers import AREA  # noqa: E402
from relaylib import deck, fetch, financials, jsjson, pdftext, search, toolbox  # noqa: E402
from relaylib.common import TAIPEI, RelayError, sha256, taipei_now  # noqa: E402

sys.path.insert(0, str(AREA))
import rk  # noqa: E402


FIXED_TODAY = dt.date(2026, 12, 12)
FIXED_NOW = dt.datetime(2026, 12, 12, 10, 0, 0, tzinfo=TAIPEI)


def make_synthetic_pdf(page_count: int = 2, tag: str = "SYNTHETIC") -> bytes:
    """產生具完整 xref 表與合法頁數樹的最小合成 PDF。"""
    objects: list[bytes] = []
    kids = " ".join(f"{3 + i} 0 R" for i in range(page_count))
    objects.append(b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n")
    objects.append(
        f"2 0 obj\n<< /Type /Pages /Kids [{kids}] /Count {page_count} >>\nendobj\n".encode("ascii")
    )
    for i in range(page_count):
        content_obj = 3 + page_count + i
        objects.append(
            (
                f"{3 + i} 0 obj\n"
                f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents {content_obj} 0 R >>\n"
                f"endobj\n"
            ).encode("ascii")
        )
    for i in range(page_count):
        stream_body = f"% {tag} page {i + 1}\n".encode("ascii")
        objects.append(
            f"{3 + page_count + i} 0 obj\n<< /Length {len(stream_body)} >>\nstream\n".encode("ascii")
            + stream_body
            + b"endstream\nendobj\n"
        )

    header = b"%PDF-1.4\n"
    offsets: list[int] = []
    pos = len(header)
    for obj in objects:
        offsets.append(pos)
        pos += len(obj)

    xref_pos = pos
    total_objs = len(objects) + 1
    xref_lines = [f"xref\n0 {total_objs}\n0000000000 65535 f \n".encode("ascii")]
    for off in offsets:
        xref_lines.append(f"{off:010d} 00000 n \n".encode("ascii"))
    trailer = (
        f"trailer\n<< /Size {total_objs} /Root 1 0 R >>\n"
        f"startxref\n{xref_pos}\n%%EOF\n"
    ).encode("ascii")
    return header + b"".join(objects) + b"".join(xref_lines) + trailer


def make_conference_html(
    co_id: str,
    name: str,
    filenames: list[str],
    *,
    extra_text_cell: str = "&nbsp;",
) -> bytes:
    rows = []
    for fn in filenames:
        anchor = (
            f"<a href='#' onclick='document.fm_fileDownload.fileName.value=\"{fn}\";"
            f"document.fm_fileDownload.submit();'><font color='blue'><u>{fn}</u></font></a>"
        )
        rows.append(
            f"<tr><td>{co_id}</td><td>{name}</td><td>115/11/10</td><td>14:00</td>"
            f"<td>線上</td><td>合成法說測試</td><td>{anchor}</td><td>{extra_text_cell}</td></tr>"
        )
    if not rows:
        rows.append("<tr><td colspan='8'>查無資料</td></tr>")
    return (
        "<html><head><meta charset='utf-8'><title>公開資訊觀測站</title></head>"
        "<body><table id='myTable'>"
        + "".join(rows)
        + "</table></body></html>"
    ).encode("utf-8")


def make_synthetic_ixbrl(
    *,
    code: str,
    period: str,
    revenue: str = "10,000,000",
    operating_profit: str = "1,500,000",
    net_profit_parent: str = "1,200,000",
    basic_eps: str = "3.00",
    company_type: str = "general",
    include_single_quarter: bool = True,
) -> bytes:
    _, _, start_iso, end_iso = financials.parse_period(period)
    ctx_id = f"From{start_iso.replace('-', '')}To{end_iso.replace('-', '')}"
    if include_single_quarter:
        ctx_xml = (
            f'<xbrli:context id="{ctx_id}">'
            f'<xbrli:entity><xbrli:identifier scheme="http://www.twse.com.tw">{code}</xbrli:identifier></xbrli:entity>'
            f'<xbrli:period><xbrli:startDate>{start_iso}</xbrli:startDate><xbrli:endDate>{end_iso}</xbrli:endDate></xbrli:period>'
            "</xbrli:context>"
        )
    else:
        ctx_xml = (
            f'<xbrli:context id="Annual">'
            f'<xbrli:entity><xbrli:identifier scheme="http://www.twse.com.tw">{code}</xbrli:identifier></xbrli:entity>'
            f'<xbrli:period><xbrli:startDate>{period[:4]}-01-01</xbrli:startDate><xbrli:endDate>{period[:4]}-12-31</xbrli:endDate></xbrli:period>'
            "</xbrli:context>"
        )

    if company_type == "financial_holding":
        fact_rows = [
            ("tifrs-bsci-fh:NetIncomeLoss", "淨收益", revenue, "3", "TWD"),
            ("ifrs-full:ProfitLoss", "本期淨利", operating_profit, "3", "TWD"),
            ("ifrs-full:ProfitLossAttributableToOwnersOfParent", "歸屬母公司淨利", net_profit_parent, "3", "TWD"),
            ("ifrs-full:BasicEarningsLossPerShare", "基本每股盈餘", basic_eps, "0", "EarningsPerShare"),
        ]
    else:
        fact_rows = [
            ("ifrs-full:Revenue", "營業收入", revenue, "3", "TWD"),
            ("ifrs-full:ProfitLossFromOperatingActivities", "營業利益", operating_profit, "3", "TWD"),
            ("ifrs-full:ProfitLossAttributableToOwnersOfParent", "歸屬母公司淨利", net_profit_parent, "3", "TWD"),
            ("ifrs-full:BasicEarningsLossPerShare", "基本每股盈餘", basic_eps, "0", "EarningsPerShare"),
        ]

    used_ctx = ctx_id if include_single_quarter else "Annual"
    trs = []
    for tag, zh, val, scale, unit in fact_rows:
        trs.append(
            f"<tr><td>{zh}</td><td>"
            f'<ix:nonFraction name="{tag}" contextRef="{used_ctx}" unitRef="{unit}" '
            f'decimals="0" scale="{scale}" format="ixt:numdotdecimal">{val}</ix:nonFraction>'
            "</td></tr>"
        )

    html = (
        "<html><head><META HTTP-EQUIV='Content-Type' CONTENT='text/html; charset=big5'>"
        '<?xml version="1.0" encoding="UTF-8"?>'
        f"<title>{code} {period} Financial report</title></head><body>"
        f"<div class='header'><div><a href='#'>中文</a></div>"
        f"<div><span>{code} 合成公司</span><span>{period} Consolidated Financial Report</span></div></div>"
        "<xbrli:xbrl>"
        '<xbrli:unit id="TWD"><xbrli:measure>iso4217:TWD</xbrli:measure></xbrli:unit>'
        '<xbrli:unit id="EarningsPerShare"><xbrli:divide>'
        '<xbrli:unitNumerator><xbrli:measure>iso4217:TWD</xbrli:measure></xbrli:unitNumerator>'
        '<xbrli:unitDenominator><xbrli:measure>xbrli:shares</xbrli:measure></xbrli:unitDenominator>'
        "</xbrli:divide></xbrli:unit>"
        f"{ctx_xml}"
        "</xbrli:xbrl>"
        f"<table>{''.join(trs)}</table>"
        "</body></html>"
    )
    return html.encode("utf-8")


class FakeMopsServer:
    """本機假 MOPS 伺服器，支援自訂回應、狀態碼與請求紀錄。"""

    def __init__(self, handler_fn):
        self.handler_fn = handler_fn
        self.requests: list[str] = []
        self._lock = threading.Lock()
        parent = self

        class Handler(http.server.BaseHTTPRequestHandler):
            def do_GET(self):  # noqa: N802
                with parent._lock:
                    parent.requests.append(self.path)
                status, ctype, body = parent.handler_fn(self.path)
                self.send_response(status)
                self.send_header("Content-Type", ctype)
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def log_message(self, format, *args):  # noqa: A002
                return

        class ThreadedServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
            daemon_threads = True

        self.httpd = ThreadedServer(("127.0.0.1", 0), Handler)
        self.host, self.port = self.httpd.server_address
        self._thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)

    def __enter__(self):
        self._thread.start()
        return self

    def __exit__(self, *args):
        self.httpd.shutdown()
        self.httpd.server_close()


def make_pdftext_runner(page_specs_by_sha: dict[str, list[dict]]):
    """回傳注入 `pdftext.extract_pdf(..., runner=...)` 的假抽字器（無需啟動 Swift）。"""

    def runner(pdf_path: Path, *, dpi: int, timeout_sec: float, max_pages: int, max_page_dim_pt: float, max_render_pixels: int, languages: list[str]):
        raw = pdf_path.read_bytes()
        pdf_sha = sha256(raw)
        if pdf_sha not in page_specs_by_sha:
            raise RelayError("pdf_ocr_failed", f"missing_spec:{pdf_sha[:12]}")
        specs = page_specs_by_sha[pdf_sha]
        pages = []
        for idx, spec in enumerate(specs, 1):
            ocr_text = spec.get("ocr", "")
            ocr_lines = [
                {
                    "text": ln,
                    "confidence": 0.95,
                    "bbox": {"x": 0.1, "y": 0.8 - i * 0.05, "width": 0.7, "height": 0.04},
                }
                for i, ln in enumerate(ocr_text.splitlines())
            ] if ocr_text else []
            native_text = spec.get("native", "")
            has_content = bool(ocr_lines or native_text.strip())
            pages.append(
                {
                    "page_number": idx,
                    "native_text": native_text,
                    "ocr_lines": ocr_lines,
                    "annotation_count": 0,
                    "non_white_pixels": 1000 if has_content else 0,
                    "page_size_pt": {"width": 612.0, "height": 792.0},
                    "render_size_px": {"width": 1700, "height": 2200},
                    "rotation": 0,
                }
            )
        return {
            "ok": True,
            "source_sha256": pdf_sha,
            "tool_version": "synthetic-pdftext/1.0",
            "macos_version": "26.6.2",
            "macos_build": "25G83",
            "arch": "arm64",
            "vision_revision": 3,
            "vision_languages": languages,
            "dpi": dpi,
            "is_encrypted": False,
            "page_count": len(pages),
            "pages": pages,
        }

    return runner


def _make_fetcher_factory(server: FakeMopsServer, ledger_dir: Path, *, daily_limit: int = 120):
    def factory(state_dir: Path):
        return toolbox.ToolboxFetcher(
            state_dir,
            ledger_dir=ledger_dir,
            daily_limit=daily_limit,
            min_interval=0.0,
            transport=fetch.LocalTestTransport(server.host, server.port),
            now_fn=lambda: FIXED_NOW,
            sleep_fn=lambda _s: None,
        )

    return factory


def _run_rk(argv: list[str], **kwargs) -> tuple[int, str, str]:
    out = io.StringIO()
    err = io.StringIO()
    with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
        rc = rk.main(argv, **kwargs)
    return rc, out.getvalue(), err.getvalue()


class RkToolboxTests(unittest.TestCase):
    def setUp(self):
        holder = tempfile.TemporaryDirectory()
        self.addCleanup(holder.cleanup)
        self.root = Path(holder.name)
        self.home = self.root / "rk-home"
        self.ledger = self.root / "ledger"

    def _company_map_file(self, data: dict) -> None:
        self.home.mkdir(parents=True, exist_ok=True)
        (self.home / "company-names.json").write_text(
            json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8"
        )

    def test_whole_year_list_query_end_to_end_ask_num_status_and_idempotent_rebuild(self):
        self._company_map_file({"9901": "測試科"})
        pdf1 = make_synthetic_pdf(2, "9901-NOV")
        pdf1_sha = sha256(pdf1)
        fn1 = "990120261110M001.pdf"

        fin_q2 = make_synthetic_ixbrl(
            code="9901", period="2026Q2", revenue="8,000,000", operating_profit="1,000,000", net_profit_parent="800,000", basic_eps="2.00"
        )
        fin_q3 = make_synthetic_ixbrl(
            code="9901", period="2026Q3", revenue="10,000,000", operating_profit="1,500,000", net_profit_parent="1,200,000", basic_eps="3.00"
        )
        conf_html = make_conference_html("9901", "測試科", [fn1, "990120261110M002.pdf", "990120260110M001.pdf"])

        def handle(path: str):
            parsed = urlparse.urlsplit(path)
            if parsed.path == "/mops/web/ajax_t100sb02_1":
                return 200, "text/html; charset=utf-8", conf_html
            if parsed.path in (f"/nas/STR/{fn1}", "/nas/STR/990120261110M002.pdf"):
                return 200, "application/pdf", pdf1
            if parsed.path == "/server-java/t164sb01":
                qs = urlparse.parse_qs(parsed.query)
                season = qs["SSEASON"][0]
                return 200, "text/html; charset=utf-8", fin_q2 if season == "2" else fin_q3
            return 404, "text/plain", b"not found"

        runner = make_pdftext_runner(
            {
                pdf1_sha: [
                    {"ocr": "9901 測試科 營運簡介", "native": "9901 測試科 營運簡介"},
                    {
                        "ocr": "新產品轉型放量與產品組合升級，營收成長 25%，毛利率 32.5%",
                        "native": "新產品轉型放量與產品組合升級，營收成長 25%，毛利率 32.5%",
                    },
                ]
            }
        )

        with FakeMopsServer(handle) as srv:
            ff = _make_fetcher_factory(srv, self.ledger)
            rc, out, err = _run_rk(
                ["--home", str(self.home), "get", "測試科", "--months", "6"],
                fetcher_factory=ff,
                pdftext_runner=runner,
                pins_path=None,
                today=FIXED_TODAY,
                ledger_dir=self.ledger,
                platform_name="darwin",
            )
            self.assertEqual(rc, 3, out + err)
            self.assertIn("要你看一眼", out)
            self.assertIn("法說列表", out)

            # 一次查整年（month= 為空），不逐月查（2026-06-12 ~ 2026-12-12 只需 1 次列表請求）
            list_reqs = [r for r in srv.requests if "/mops/web/ajax_t100sb02_1" in r]
            self.assertEqual(len(list_reqs), 1)
            self.assertIn("month=&", list_reqs[0] + "&" if list_reqs[0].endswith("month=") else list_reqs[0])
            # 窗外 2026-01-10 的 PDF 不可被抓取
            self.assertFalse(any("20260110" in r for r in srv.requests))

            # 同 PDF 再抓一次只存一份（blobs 與 verified 各 1 份）
            rc2, _, _ = _run_rk(
                ["--home", str(self.home), "get", "9901", "--months", "6"],
                fetcher_factory=ff,
                pdftext_runner=runner,
                pins_path=None,
                today=FIXED_TODAY,
                ledger_dir=self.ledger,
                platform_name="darwin",
            )
            self.assertEqual(rc2, 3)
            pdf_blobs = list((self.home / "fetch" / "blobs").glob("*.pdf"))
            verified_files = list((self.home / "verified").glob("*.json"))
            self.assertEqual(len(pdf_blobs), 1)
            self.assertEqual(len(verified_files), 1)

            # rk ask 預設今天截止日（台北時區）、第一行必印截止日；指定同一截止日以供重建前後對照
            meta_now = json.loads((self.home / "index" / "rk-index-meta.json").read_text(encoding="utf-8"))
            self.assertEqual(meta_now["mode"], "verified_manifest")
            rc_def, ask_def, _ = _run_rk(
                ["--home", str(self.home), "ask", "測試科", "轉"],
                pins_path=None,
            )
            self.assertEqual(rc_def, 0, ask_def)
            self.assertTrue(ask_def.splitlines()[0].startswith(f"截止日：{taipei_now().date().isoformat()}｜"))

            rc_ask, ask_out, _ = _run_rk(
                ["--home", str(self.home), "ask", "測試科", "轉", "--cutoff", "2026-12-12"],
                pins_path=None,
            )
            self.assertEqual(rc_ask, 0, ask_out)
            first_line = ask_out.splitlines()[0]
            self.assertTrue(first_line.startswith("截止日：2026-12-12｜"))
            self.assertIn(f"## 9901 測試科｜2026-11-10｜第 2 頁｜原件 SHA：{pdf1_sha[:12]}｜https://mopsov.twse.com.tw/nas/STR/{fn1}", ask_out)
            self.assertIn(f"## 9901 測試科｜2026-11-10｜第 1 頁｜原件 SHA：{pdf1_sha[:12]}｜https://mopsov.twse.com.tw/nas/STR/{fn1}", ask_out)
            self.assertIn("2026Q2", ask_out)
            self.assertIn("2026Q3", ask_out)
            self.assertNotIn("支持", ask_out)
            self.assertNotIn("不支持", ask_out)

            # rk num 小表
            rc_num, num_out, _ = _run_rk(["--home", str(self.home), "num", "測試科"], pins_path=None)
            self.assertEqual(rc_num, 0, num_out)
            self.assertIn("營業收入（2026Q3）", num_out)
            self.assertIn("營業利益（2026Q3）", num_out)
            self.assertIn("歸屬母公司淨利（2026Q3）", num_out)
            self.assertIn("基本EPS（2026Q3）", num_out)
            self.assertIn("元", num_out)
            self.assertIn("仟元", num_out)
            self.assertIn("t164sb01", num_out)

            # rk status
            rc_st, st_out, _ = _run_rk(
                ["--home", str(self.home), "status"],
                pins_path=None,
                ledger_dir=self.ledger,
            )
            self.assertEqual(rc_st, 0)
            self.assertIn("9901 測試科", st_out)
            self.assertIn("2026-11-10", st_out)

            # 刪掉重建，索引指紋與 ask/num 結果完全一致（保留 company-names.json 模擬使用者設定）
            meta_before = json.loads((self.home / "index" / "rk-index-meta.json").read_text(encoding="utf-8"))
            shutil.rmtree(self.home)
            self._company_map_file({"9901": "測試科"})
            rc_reb, _, _ = _run_rk(
                ["--home", str(self.home), "get", "測試科", "--months", "6"],
                fetcher_factory=ff,
                pdftext_runner=runner,
                pins_path=None,
                today=FIXED_TODAY,
                ledger_dir=self.ledger,
                platform_name="darwin",
            )
            self.assertEqual(rc_reb, 3)
            meta_after = json.loads((self.home / "index" / "rk-index-meta.json").read_text(encoding="utf-8"))
            self.assertEqual(meta_before["index_sha256"], meta_after["index_sha256"])
            rc_ask2, ask_out2, _ = _run_rk(
                ["--home", str(self.home), "ask", "測試科", "轉", "--cutoff", "2026-12-12"],
                pins_path=None,
            )
            self.assertEqual(rc_ask2, 0)
            self.assertEqual(ask_out2, ask_out)

    def test_one_company_failure_does_not_affect_other_companies(self):
        self._company_map_file({"9901": "好公司", "9902": "壞公司"})
        pdf_good = make_synthetic_pdf(1, "GOOD")
        sha_good = sha256(pdf_good)
        fn_good = "990120261110M001.pdf"
        fn_bad = "990220261110M001.pdf"
        fin_good_q2 = make_synthetic_ixbrl(code="9901", period="2026Q2")
        fin_good_q3 = make_synthetic_ixbrl(code="9901", period="2026Q3")

        def handle(path: str):
            parsed = urlparse.urlsplit(path)
            if parsed.path == "/mops/web/ajax_t100sb02_1":
                qs = urlparse.parse_qs(parsed.query)
                co = qs["co_id"][0]
                if co == "9902":
                    return 200, "text/html; charset=utf-8", make_conference_html("9902", "壞公司", [fn_bad])
                return 200, "text/html; charset=utf-8", make_conference_html("9901", "好公司", [fn_good])
            if parsed.path == f"/nas/STR/{fn_bad}":
                return 500, "text/html", b"server error"
            if parsed.path == f"/nas/STR/{fn_good}":
                return 200, "application/pdf", pdf_good
            if parsed.path == "/server-java/t164sb01":
                qs = urlparse.parse_qs(parsed.query)
                co = qs["CO_ID"][0]
                if co == "9902":
                    return 200, "text/html; charset=utf-8", b"<html>broken</html>"
                return 200, "text/html; charset=utf-8", fin_good_q2 if qs["SSEASON"][0] == "2" else fin_good_q3
            return 404, "text/plain", b"not found"

        runner = make_pdftext_runner({sha_good: [{"ocr": "好公司新產品轉型放量", "native": "好公司新產品轉型放量"}]})
        with FakeMopsServer(handle) as srv:
            ff = _make_fetcher_factory(srv, self.ledger)
            rc, out, _ = _run_rk(
                ["--home", str(self.home), "--json", "get", "9902", "9901"],
                fetcher_factory=ff,
                pdftext_runner=runner,
                pins_path=None,
                today=FIXED_TODAY,
                ledger_dir=self.ledger,
                platform_name="darwin",
            )
            self.assertEqual(rc, 3)
            data = json.loads(out)
            by_code = {c["stock_code"]: c for c in data["companies"]}
            self.assertEqual(by_code["9902"]["status"], "partial")
            self.assertGreater(len(by_code["9902"]["errors"]), 0)
            self.assertEqual(by_code["9901"]["status"], "ok")
            self.assertEqual(by_code["9901"]["pdfs_ingested"], 1)
            self.assertEqual(by_code["9901"]["financials_extracted"], 2)

        rc_ask, ask_out, _ = _run_rk(["--home", str(self.home), "ask", "9901", "轉"], pins_path=None)
        self.assertEqual(rc_ask, 0)
        self.assertIn("好公司新產品轉型放量", ask_out)

    def test_blocked_mid_run_and_daily_cap_list_unfinished_companies(self):
        self._company_map_file({"9901": "甲公司", "9902": "乙公司", "9903": "丙公司"})

        def handle_block(path: str):
            parsed = urlparse.urlsplit(path)
            if parsed.path == "/mops/web/ajax_t100sb02_1":
                qs = urlparse.parse_qs(parsed.query)
                if qs["co_id"][0] == "9902":
                    return 429, "text/plain", b"rate limit"
                return 200, "text/html; charset=utf-8", make_conference_html("9901", "甲公司", [])
            if parsed.path == "/server-java/t164sb01":
                qs = urlparse.parse_qs(parsed.query)
                return 200, "text/html; charset=utf-8", make_synthetic_ixbrl(code=qs["CO_ID"][0], period=f"2026Q{qs['SSEASON'][0]}")
            return 404, "text/plain", b"not found"

        with FakeMopsServer(handle_block) as srv:
            ff = _make_fetcher_factory(srv, self.ledger)
            rc, out, _ = _run_rk(
                ["--home", str(self.home), "get", "9901", "9902", "9903"],
                fetcher_factory=ff,
                pdftext_runner=make_pdftext_runner({}),
                pins_path=None,
                today=FIXED_TODAY,
                ledger_dir=self.ledger,
                platform_name="darwin",
            )
            self.assertEqual(rc, 42)
            self.assertIn("中途停止，尚未處理項目", out)
            self.assertIn("9903 丙公司：未執行", out)
            # 9903 絕不送出任何請求
            self.assertFalse(any("9903" in r for r in srv.requests))

        # 每日額度上限（daily_limit=2）-> exit 43，列出未完成項目
        ledger2 = self.root / "ledger2"
        home2 = self.root / "rk-home-2"
        home2.mkdir()
        (home2 / "company-names.json").write_text(
            json.dumps({"9901": "甲公司", "9902": "乙公司"}, ensure_ascii=False), encoding="utf-8"
        )
        with FakeMopsServer(handle_block) as srv2:
            ff2 = _make_fetcher_factory(srv2, ledger2, daily_limit=2)
            rc_cap, out_cap, _ = _run_rk(
                ["--home", str(home2), "get", "9901", "9902"],
                fetcher_factory=ff2,
                pdftext_runner=make_pdftext_runner({}),
                pins_path=None,
                today=FIXED_TODAY,
                ledger_dir=ledger2,
                platform_name="darwin",
            )
            self.assertEqual(rc_cap, 43)
            self.assertIn("9902 乙公司：未執行", out_cap)
            self.assertEqual(len(srv2.requests), 2)

    def test_company_name_not_found_ambiguous_missing_code_and_filename_learning(self):
        self._company_map_file(
            {
                "9901": "測試電子",
                "9902": "測試半導體",
                "9903": {"name": "重複控", "aliases": ["雙胞股"]},
                "9904": {"name": "另一家", "aliases": ["雙胞股"]},
            }
        )
        # 1. 名稱對不到：停下來列候選、不猜（0 requests）
        rc_nf, _, err_nf = _run_rk(["--home", str(self.home), "ask", "測試", "轉"], pins_path=None)
        self.assertEqual(rc_nf, 2)
        self.assertIn("9901 測試電子", err_nf)
        self.assertIn("9902 測試半導體", err_nf)

        # 2. 名稱對到兩家：停下來列候選、不猜
        rc_amb, _, err_amb = _run_rk(["--home", str(self.home), "num", "雙胞股"], pins_path=None)
        self.assertEqual(rc_amb, 2)
        self.assertIn("9903 重複控", err_amb)
        self.assertIn("9904 另一家", err_amb)

        # 3. 代號不存在於資料夾（ask/num/page）與無效格式代號
        rc_nocode, _, err_nocode = _run_rk(["--home", str(self.home), "num", "9999"], pins_path=None)
        self.assertEqual(rc_nocode, 2)
        self.assertIn("no_financial_data", err_nocode)
        rc_bad, _, err_bad = _run_rk(["--home", str(self.home), "num", "12"], pins_path=None)
        self.assertEqual(rc_bad, 2)
        self.assertIn("invalid_co_id", err_bad)

        # 4. 從收過的簡報檔名學習公司名稱，且優先序為 company-names.json > companies.json > p4-map.json
        learned = toolbox.learn_from_deck_filename(self.home, "8888-學到科-20261110.pdf")
        self.assertEqual(learned, ("8888", "學到科"))
        reg = toolbox.load_company_registry(self.home, pins_path=None)
        resolved = toolbox.resolve_company("學到科", reg)
        self.assertEqual(resolved["stock_code"], "8888")

        # p4-map 已有 3231=緯創，companies.json 應可覆寫 p4-map，而 company-names.json 又覆寫 companies.json
        toolbox.learn_company_name(self.home, "3231", "緯創學名", source="deck_filename")
        reg2 = toolbox.load_company_registry(self.home)
        self.assertEqual(reg2["3231"]["name"], "緯創學名")
        self._company_map_file({"3231": "緯創自訂"})
        reg3 = toolbox.load_company_registry(self.home)
        self.assertEqual(reg3["3231"]["name"], "緯創自訂")

        # 5. 未登記名稱的新代號跑 rk get 應在建立 fetcher 前立刻停下（0 requests），且高優先別名可覆寫低層 p4-map 名稱
        with FakeMopsServer(lambda _p: (404, "text/plain", b"not found")) as srv_unreg:
            rc_unreg, out_unreg, err_unreg = _run_rk(
                ["--home", str(self.home), "--json", "get", "9999"],
                fetcher_factory=_make_fetcher_factory(srv_unreg, self.ledger),
                pdftext_runner=make_pdftext_runner({}),
                pins_path=None,
                today=FIXED_TODAY,
                ledger_dir=self.ledger,
                platform_name="darwin",
            )
            self.assertEqual(rc_unreg, 2)
            self.assertEqual(json.loads(out_unreg)["code"], "company_name_not_found")
            self.assertEqual(err_unreg, "")
            self.assertEqual(srv_unreg.requests, [])

        self._company_map_file({"9988": "緯創"})
        reg_tier = toolbox.load_company_registry(self.home)
        resolved_tier = toolbox.resolve_company("緯創", reg_tier)
        self.assertEqual(resolved_tier["stock_code"], "9988")

    def test_ask_budget_truncation_numeric_mismatch_and_cutoff_isolation(self):
        self._company_map_file({"9901": "測試科"})
        pdf_old = make_synthetic_pdf(3, "9901-NOV")
        sha_old = sha256(pdf_old)
        fn_old = "990120261110M001.pdf"

        pdf_future = make_synthetic_pdf(1, "9901-DEC")
        sha_future = sha256(pdf_future)
        fn_future = "990120261210M001.pdf"

        fin_q2 = make_synthetic_ixbrl(code="9901", period="2026Q2", operating_profit="1,000,000")
        fin_q3 = make_synthetic_ixbrl(code="9901", period="2026Q3", operating_profit="1,500,000")
        fin_q4 = make_synthetic_ixbrl(code="9901", period="2026Q4", operating_profit="2,500,000")
        conf_html = make_conference_html("9901", "測試科", [fn_old, fn_future])

        def handle(path: str):
            parsed = urlparse.urlsplit(path)
            if parsed.path == "/mops/web/ajax_t100sb02_1":
                return 200, "text/html; charset=utf-8", conf_html
            if parsed.path == f"/nas/STR/{fn_old}":
                return 200, "application/pdf", pdf_old
            if parsed.path == f"/nas/STR/{fn_future}":
                return 200, "application/pdf", pdf_future
            if parsed.path == "/server-java/t164sb01":
                qs = urlparse.parse_qs(parsed.query)
                s = qs["SSEASON"][0]
                return 200, "text/html; charset=utf-8", fin_q2 if s == "2" else fin_q3
            return 404, "text/plain", b"not found"

        runner = make_pdftext_runner(
            {
                sha_old: [
                    {
                        "ocr": "新產品轉型放量 63,056 萬元，毛利率 4.476%",
                        "native": "新產品轉型放量 63,066 萬元，毛利率 4,476%",
                    },
                    {
                        "ocr": "產品組合與營收占比持續轉型升級，訂單能見度高 " + ("詳情說明內容 " * 40),
                        "native": "",  # 整頁沒有內建文字
                    },
                    {
                        "ocr": "高階新產品導入量產，帶動成長動能 " + ("補充資料文字 " * 40),
                        "native": "高階新產品導入量產，帶動成長動能 " + ("補充資料文字 " * 40),
                    },
                ],
                sha_future: [
                    {
                        "ocr": "未來十二月簡報：獨家新產品轉型暴衝字樣",
                        "native": "未來十二月簡報：獨家新產品轉型暴衝字樣",
                    }
                ],
            }
        )

        with FakeMopsServer(handle) as srv:
            ff = _make_fetcher_factory(srv, self.ledger)
            rc, _, _ = _run_rk(
                ["--home", str(self.home), "get", "9901"],
                fetcher_factory=ff,
                pdftext_runner=runner,
                pins_path=None,
                today=FIXED_TODAY,
                ledger_dir=self.ledger,
                platform_name="darwin",
            )
            self.assertEqual(rc, 3)

        # 補放一份 2026Q4 財報（period_end=2026-12-31），驗證截止日 2026-11-30 不會讀到未來簡報與未來財報
        fin_q4_rec = {
            "url": "https://mopsov.twse.com.tw/server-java/t164sb01?step=1&CO_ID=9901&SYEAR=2026&SSEASON=4&REPORT_ID=C",
            "sha256": sha256(fin_q4),
            "captured_at": "2026-12-12T10:00:00+08:00",
        }
        rep_q4 = financials.extract_report(fin_q4, fin_q4_rec, "9901", "2026Q4", "general", allow_partial=True)
        (self.home / "financials" / "9901" / f"2026Q4-{sha256(fin_q4)[:12]}.json").write_text(
            jsjson.pretty(rep_q4), encoding="utf-8"
        )

        # 1. 截斷測試（--budget 450）：被略過的 2 頁有數字待核／無內建文字，必須明講且回 exit 3
        rc_bud, out_bud, _ = _run_rk(
            ["--home", str(self.home), "ask", "9901", "轉", "--cutoff", "2026-11-30", "--budget", "450"],
            pins_path=None,
        )
        self.assertEqual(rc_bud, 3, out_bud)
        self.assertTrue(out_bud.splitlines()[0].startswith("截止日：2026-11-30｜"))
        self.assertTrue(out_bud.strip().splitlines()[-1].startswith("還有 2 頁沒列"))
        self.assertIn("其中 2 頁數字待核或無內建文字，要人看", out_bud.strip().splitlines()[-1])
        self.assertIn("加 --budget 看更多", out_bud.strip().splitlines()[-1])
        self.assertNotIn("未來十二月簡報", out_bud)
        self.assertNotIn("2026Q4", out_bud)

        # 1b. 財報公告期限隔離：2026Q3 季末為 09-30，但法定公告期限為 11-14，cutoff 10-15 不可偷看 2026Q3
        rc_pre_q3, out_pre_q3, _ = _run_rk(
            ["--home", str(self.home), "ask", "9901", "轉", "--cutoff", "2026-10-15"],
            pins_path=None,
        )
        self.assertEqual(rc_pre_q3, 0, out_pre_q3)
        self.assertIn("2026Q2", out_pre_q3)
        self.assertNotIn("2026Q3", out_pre_q3)
        self.assertNotIn("2026Q4", out_pre_q3)

        # 2. 放寬預算查看所有 2026-11-10 命中頁：數字對不上 + 無內建文字都有標
        rc_full, out_full, _ = _run_rk(
            ["--home", str(self.home), "ask", "9901", "轉", "--cutoff", "2026-11-30", "--budget", "8000"],
            pins_path=None,
        )
        self.assertEqual(rc_full, 3, out_full)
        self.assertIn("圖片辨識：63056 ｜ PDF 內建文字：63066", out_full)
        self.assertIn("圖片辨識：4.476% ｜ PDF 內建文字：4476%", out_full)
        self.assertIn("整頁沒有 PDF 內建文字", out_full)
        self.assertIn("rk page 9901", out_full)
        self.assertNotIn("未來十二月簡報", out_full)
        self.assertNotIn("2026Q4", out_full)

    def test_pre_t2_legacy_md_mirror_seam_and_restated_financials(self):
        self._company_map_file({"2882": {"name": "合成金", "company_type": "financial_holding"}})
        pdf1 = make_synthetic_pdf(1, "FH")
        sha1 = sha256(pdf1)
        fn1 = "288220261110M001.pdf"

        fin_q2 = make_synthetic_ixbrl(
            code="2882", period="2026Q2", revenue="5,000,000", operating_profit="900,000", net_profit_parent="850,000", basic_eps="1.20", company_type="financial_holding"
        )
        fin_q3 = make_synthetic_ixbrl(
            code="2882", period="2026Q3", revenue="6,000,000", operating_profit="1,100,000", net_profit_parent="1,050,000", basic_eps="1.50", company_type="financial_holding"
        )

        def handle(path: str):
            parsed = urlparse.urlsplit(path)
            if parsed.path == "/mops/web/ajax_t100sb02_1":
                return 200, "text/html; charset=utf-8", make_conference_html("2882", "合成金", [fn1])
            if parsed.path == f"/nas/STR/{fn1}":
                return 200, "application/pdf", pdf1
            if parsed.path == "/server-java/t164sb01":
                qs = urlparse.parse_qs(parsed.query)
                return 200, "text/html; charset=utf-8", fin_q2 if qs["SSEASON"][0] == "2" else fin_q3
            return 404, "text/plain", b"not found"

        # 包裝真實 search，模擬 T2 合併前只收舊格式 .md 資料夾（無 verified_manifest 參數）的介面
        class PreT2SearchAdapter:
            VALID_FIELDS = search.VALID_FIELDS
            MAX_LIMIT = search.MAX_LIMIT

            @staticmethod
            def build_index(corpus_dir, index_dir=search.DEFAULT_INDEX_DIR):
                return search.build_index(corpus_dir, index_dir=index_dir)

            @staticmethod
            def search(index_dir, corpus_dir, *, stock_code, field, cutoff, limit=10, eligible_only=False):
                return search.search(
                    index_dir,
                    corpus_dir,
                    stock_code=stock_code,
                    field=field,
                    cutoff=cutoff,
                    limit=limit,
                    eligible_only=eligible_only,
                )

        runner = make_pdftext_runner({sha1: [{"ocr": "金控新產品轉型策略", "native": "金控新產品轉型策略"}]})
        with FakeMopsServer(handle) as srv:
            ff = _make_fetcher_factory(srv, self.ledger)
            rc, _, _ = _run_rk(
                ["--home", str(self.home), "get", "2882"],
                fetcher_factory=ff,
                pdftext_runner=runner,
                search_mod=PreT2SearchAdapter,
                pins_path=None,
                today=FIXED_TODAY,
                ledger_dir=self.ledger,
                platform_name="darwin",
            )
            self.assertEqual(rc, 3)

        meta = json.loads((self.home / "index" / "rk-index-meta.json").read_text(encoding="utf-8"))
        self.assertEqual(meta["mode"], "legacy_md_mirror")
        md_files = list((self.home / "decks-md").glob("*.md"))
        self.assertEqual(len(md_files), 1)
        md_txt = md_files[0].read_text(encoding="utf-8")
        self.assertIn(sha1, md_txt)
        self.assertIn(f"https://mopsov.twse.com.tw/nas/STR/{fn1}", md_txt)

        rc_ask, out_ask, _ = _run_rk(
            ["--home", str(self.home), "ask", "2882", "轉"],
            search_mod=PreT2SearchAdapter,
            pins_path=None,
        )
        self.assertEqual(rc_ask, 0, out_ask)
        self.assertIn(f"原件 SHA：{sha1[:12]}", out_ask)
        self.assertIn("淨收益（2026Q3）", out_ask)
        self.assertIn("本期淨利（2026Q3）", out_ask)

        # 加入第二份不同數值的 2026Q3 財報驗證 restated 重編衝突必須兩份都列且回 exit 3
        fin_q3_restated = make_synthetic_ixbrl(
            code="2882", period="2026Q3", revenue="6,200,000", operating_profit="1,250,000", net_profit_parent="1,150,000", basic_eps="1.65", company_type="financial_holding"
        )
        r_sha = sha256(fin_q3_restated)
        rep_restated = financials.extract_report(
            fin_q3_restated,
            {
                "url": "https://mopsov.twse.com.tw/server-java/t164sb01?step=1&CO_ID=2882&SYEAR=2026&SSEASON=3&REPORT_ID=C",
                "sha256": r_sha,
                "captured_at": "2026-12-12T12:00:00+08:00",
            },
            "2882",
            "2026Q3",
            "financial_holding",
            allow_partial=True,
        )
        (self.home / "financials" / "2882" / f"2026Q3-{r_sha[:12]}.json").write_text(
            jsjson.pretty(rep_restated), encoding="utf-8"
        )
        rc_num, out_num, _ = _run_rk(["--home", str(self.home), "num", "2882"], pins_path=None)
        self.assertEqual(rc_num, 3)
        self.assertIn("重編衝突", out_num)
        self.assertIn("版本 1", out_num)
        self.assertIn("版本 2", out_num)

    def test_non_macos_platform_errors_fail_clearly_and_page_works(self):
        self._company_map_file({"9901": "測試科"})
        pdf1 = make_synthetic_pdf(2, "PAGE-TEST")
        sha1 = sha256(pdf1)
        fn1 = "990120261110M001.pdf"

        def handle(path: str):
            parsed = urlparse.urlsplit(path)
            if parsed.path == "/mops/web/ajax_t100sb02_1":
                return 200, "text/html; charset=utf-8", make_conference_html("9901", "測試科", [fn1])
            if parsed.path == f"/nas/STR/{fn1}":
                return 200, "application/pdf", pdf1
            if parsed.path == "/server-java/t164sb01":
                qs = urlparse.parse_qs(parsed.query)
                return 200, "text/html; charset=utf-8", make_synthetic_ixbrl(code="9901", period=f"2026Q{qs['SSEASON'][0]}")
            return 404, "text/plain", b"not found"

        # 1. 非 macOS 跑 rk get（不注入 runner）應明確報 pdf_platform_unsupported，不可默默略過
        with FakeMopsServer(handle) as srv:
            ff = _make_fetcher_factory(srv, self.ledger)
            rc_linux_get, _, err_linux_get = _run_rk(
                ["--home", str(self.home), "get", "9901"],
                fetcher_factory=ff,
                pdftext_runner=None,
                pins_path=None,
                today=FIXED_TODAY,
                ledger_dir=self.ledger,
                platform_name="linux",
            )
            self.assertEqual(rc_linux_get, 2)
            self.assertIn("pdf_platform_unsupported", err_linux_get)
            self.assertEqual(srv.requests, [])

            # 用注入 runner 在 darwin 模式建置好資料
            rc_ok, _, _ = _run_rk(
                ["--home", str(self.home), "get", "9901"],
                fetcher_factory=ff,
                pdftext_runner=make_pdftext_runner(
                    {sha1: [{"ocr": "p1", "native": "p1"}, {"ocr": "p2", "native": "p2"}]}
                ),
                pins_path=None,
                today=FIXED_TODAY,
                ledger_dir=self.ledger,
                platform_name="darwin",
            )
            self.assertEqual(rc_ok, 3)

        # 2. 非 macOS 跑 rk page 應明確報 page_platform_unsupported
        rc_linux_page, _, err_linux_page = _run_rk(
            ["--home", str(self.home), "page", "9901", "1"],
            pins_path=None,
            platform_name="linux",
        )
        self.assertEqual(rc_linux_page, 2)
        self.assertIn("page_platform_unsupported", err_linux_page)

        # 3. 模擬 macOS 渲染與開啟
        opened_paths: list[Path] = []

        def fake_renderer(_pdf: Path, _page: int, out_png: Path, *, dpi: int):
            out_png.write_bytes(b"\x89PNG\r\n\x1a\nSYNTHETIC")
            return out_png

        rc_page, out_page, _ = _run_rk(
            ["--home", str(self.home), "page", "9901", "2", "--date", "2026-11-10"],
            pins_path=None,
            platform_name="darwin",
            renderer=fake_renderer,
            opener=lambda p: opened_paths.append(p),
        )
        self.assertEqual(rc_page, 0, out_page)
        self.assertEqual(len(opened_paths), 1)
        self.assertTrue(opened_paths[0].is_file())

    @unittest.skipUnless(sys.platform == "darwin", "macOS PDFKit PNG render test only on darwin")
    def test_macos_real_page_render_png(self):
        self._company_map_file({"9901": "測試科"})
        pdf1 = make_synthetic_pdf(2, "DARWIN-PNG")
        sha1 = sha256(pdf1)
        fn1 = "990120261110M001.pdf"

        def handle(path: str):
            parsed = urlparse.urlsplit(path)
            if parsed.path == "/mops/web/ajax_t100sb02_1":
                return 200, "text/html; charset=utf-8", make_conference_html("9901", "測試科", [fn1])
            if parsed.path == f"/nas/STR/{fn1}":
                return 200, "application/pdf", pdf1
            if parsed.path == "/server-java/t164sb01":
                qs = urlparse.parse_qs(parsed.query)
                return 200, "text/html; charset=utf-8", make_synthetic_ixbrl(code="9901", period=f"2026Q{qs['SSEASON'][0]}")
            return 404, "text/plain", b"not found"

        with FakeMopsServer(handle) as srv:
            ff = _make_fetcher_factory(srv, self.ledger)
            rc_get, _, _ = _run_rk(
                ["--home", str(self.home), "get", "9901"],
                fetcher_factory=ff,
                pdftext_runner=make_pdftext_runner(
                    {sha1: [{"ocr": "p1", "native": "p1"}, {"ocr": "p2", "native": "p2"}]}
                ),
                pins_path=None,
                today=FIXED_TODAY,
                ledger_dir=self.ledger,
                platform_name="darwin",
            )
            self.assertEqual(rc_get, 3)

        rc_page, out_page, err_page = _run_rk(
            ["--home", str(self.home), "--json", "page", "9901", "2", "--no-open"],
            pins_path=None,
        )
        self.assertEqual(rc_page, 0, out_page + err_page)
        info = json.loads(out_page)
        img = Path(info["image_path"])
        self.assertTrue(img.is_file())
        self.assertTrue(img.read_bytes().startswith(b"\x89PNG\r\n\x1a\n"))

    def test_t3_full_receipt_passed_to_financials_and_fetcher_crashed_count(self):
        self._company_map_file({"9901": "測試科"})
        pdf1 = make_synthetic_pdf(2, "T3-RECEIPT")
        sha1 = sha256(pdf1)
        fn1 = "990120261110M001.pdf"

        def handle(path: str):
            parsed = urlparse.urlsplit(path)
            if parsed.path == "/mops/web/ajax_t100sb02_1":
                return 200, "text/html; charset=utf-8", make_conference_html("9901", "測試科", [fn1])
            if parsed.path == f"/nas/STR/{fn1}":
                return 200, "application/pdf", pdf1
            if parsed.path == "/server-java/t164sb01":
                qs = urlparse.parse_qs(parsed.query)
                return 200, "text/html; charset=utf-8", make_synthetic_ixbrl(code="9901", period=f"2026Q{qs['SSEASON'][0]}")
            return 404, "text/plain", b"not found"

        captured_receipts: list[dict] = []
        orig_extract = financials.extract_report

        def wrapped_extract(raw_html, receipt_arg, *args, **kwargs):
            captured_receipts.append(receipt_arg)
            return orig_extract(raw_html, receipt_arg, *args, **kwargs)

        with FakeMopsServer(handle) as srv:
            ff = _make_fetcher_factory(srv, self.ledger)
            with unittest.mock.patch.object(financials, "extract_report", side_effect=wrapped_extract):
                rc_get, out_get, err_get = _run_rk(
                    ["--home", str(self.home), "--json", "get", "9901"],
                    fetcher_factory=ff,
                    pdftext_runner=make_pdftext_runner(
                        {sha1: [{"ocr": "p1", "native": "p1"}, {"ocr": "p2", "native": "p2"}]}
                    ),
                    pins_path=None,
                    today=FIXED_TODAY,
                    ledger_dir=self.ledger,
                    platform_name="darwin",
                )
            self.assertEqual(rc_get, 3, out_get + err_get)
            payload = json.loads(out_get)
            self.assertEqual(payload["companies"][0]["financials_extracted"], 2)
            self.assertEqual(len(captured_receipts), 2)
            for rec in captured_receipts:
                self.assertEqual(rec.get("schema"), "relay-fetch/v1")
                self.assertGreater(len(rec.get("rows", [])), 1)
                self.assertTrue(any(r.get("kind") == "financial_report" for r in rec["rows"]))

            # 驗證失敗列表不計入 lists_fetched_count，且意外例外會把 in_progress 收據標成 crashed
            fetcher = ff(self.home / "fetch")
            with unittest.mock.patch.object(
                fetcher,
                "_fetch_one_url",
                return_value={
                    "ok": False,
                    "halted": True,
                    "halt_reason": "blocked",
                    "row": {"result_code": "blocked_by_mops"},
                    "parsed": None,
                },
            ):
                halt_res = fetcher.fetch_company_bundle(
                    "9901",
                    years=[2026],
                    window_start="2026-06-12",
                    window_end="2026-12-12",
                    periods=["2026Q3"],
                )
            self.assertEqual(halt_res["receipt"]["summary"]["lists_fetched_count"], 0)

            receipts_dir = self.home / "fetch" / "receipts"
            before_files = {p.name for p in receipts_dir.glob("*.json")}
            with unittest.mock.patch.object(fetcher, "_fetch_one_url", side_effect=RuntimeError("boom")):
                with self.assertRaises(RuntimeError):
                    fetcher.fetch_company_bundle(
                        "9901",
                        years=[2026],
                        window_start="2026-06-12",
                        window_end="2026-12-12",
                        periods=["2026Q3"],
                    )
            new_files = [p for p in receipts_dir.glob("*.json") if p.name not in before_files]
            self.assertEqual(len(new_files), 1)
            crashed_data = json.loads(new_files[0].read_text(encoding="utf-8"))
            self.assertEqual(crashed_data["status"], "crashed")
            self.assertEqual(crashed_data["halted_reason"], "RuntimeError")
            self.assertEqual(crashed_data["exit_code"], 2)

    def test_r2_minor_receipt_repair_index_error_and_ask_edge_cases(self):
        self._company_map_file({"9901": "測試科"})
        pdf1 = make_synthetic_pdf(1, "REPAIR-A")
        sha1 = sha256(pdf1)
        fn1 = "990120261110M001.pdf"

        pdf2 = make_synthetic_pdf(1, "REPAIR-B")
        sha2 = sha256(pdf2)
        fn2 = "990120261111M001.pdf"

        def handle(path: str):
            parsed = urlparse.urlsplit(path)
            if parsed.path == "/mops/web/ajax_t100sb02_1":
                return 200, "text/html; charset=utf-8", make_conference_html("9901", "測試科", [fn1, fn2])
            if parsed.path == f"/nas/STR/{fn1}":
                return 200, "application/pdf", pdf1
            if parsed.path == f"/nas/STR/{fn2}":
                return 200, "application/pdf", pdf2
            if parsed.path == "/server-java/t164sb01":
                qs = urlparse.parse_qs(parsed.query)
                return 200, "text/html; charset=utf-8", make_synthetic_ixbrl(code="9901", period=f"2026Q{qs['SSEASON'][0]}")
            return 404, "text/plain", b"not found"

        runner = make_pdftext_runner(
            {
                sha1: [{"ocr": "新產品轉型放量 100 元", "native": "新產品轉型放量 100 元"}],
                sha2: [{"ocr": "另一份轉型簡報 200 元", "native": "另一份轉型簡報 200 元"}],
            }
        )
        with FakeMopsServer(handle) as srv:
            ff = _make_fetcher_factory(srv, self.ledger)
            rc1, _, err1 = _run_rk(
                ["--home", str(self.home), "get", "9901"],
                fetcher_factory=ff,
                pdftext_runner=runner,
                pins_path=None,
                today=FIXED_TODAY,
                ledger_dir=self.ledger,
                platform_name="darwin",
            )
            self.assertEqual(rc1, 3, err1)

            # 1) 刪除 verified-receipts/*.receipt.json 後重跑 rk get，應自動補回單列收據且索引無 verified_receipt_missing
            rec_dir = self.home / "verified-receipts"
            deleted = list(rec_dir.glob("*.receipt.json"))
            self.assertEqual(len(deleted), 2)
            for p in deleted:
                p.unlink()
            rc2, out2, err2 = _run_rk(
                ["--home", str(self.home), "--json", "get", "9901"],
                fetcher_factory=ff,
                pdftext_runner=runner,
                pins_path=None,
                today=FIXED_TODAY,
                ledger_dir=self.ledger,
                platform_name="darwin",
            )
            self.assertEqual(rc2, 3, out2 + err2)
            self.assertEqual(len(list(rec_dir.glob("*.receipt.json"))), 2)
            meta2 = json.loads((self.home / "index" / "rk-index-meta.json").read_text(encoding="utf-8"))
            self.assertEqual(meta2["doc_count"], 2)

            # 2) rebuild_search_index 失敗時，仍寫出 last_get.json 與印出要人看清單，並回 exit 2
            with unittest.mock.patch.object(
                toolbox, "rebuild_search_index", side_effect=RelayError("index_failed", "simulated")
            ):
                rc_idx_err, out_idx_err, err_idx_err = _run_rk(
                    ["--home", str(self.home), "get", "9901"],
                    fetcher_factory=ff,
                    pdftext_runner=runner,
                    pins_path=None,
                    today=FIXED_TODAY,
                    ledger_dir=self.ledger,
                    platform_name="darwin",
                )
            self.assertEqual(rc_idx_err, 2, out_idx_err + err_idx_err)
            self.assertIn("## 要你看一眼", out_idx_err)
            self.assertIn("index_rebuild_failed", out_idx_err)
            last_get = json.loads((self.home / "runs" / "last_get.json").read_text(encoding="utf-8"))
            self.assertEqual(last_get["exit_code"], 2)
            self.assertTrue(any(i.get("kind") == "index_rebuild_failed" for i in last_get["needs_human"]))

        # 重建回正常索引後再測 ask 截斷與缺少 verified JSON
        with FakeMopsServer(handle) as srv2:
            ff2 = _make_fetcher_factory(srv2, self.ledger)
            _run_rk(
                ["--home", str(self.home), "get", "9901"],
                fetcher_factory=ff2,
                pdftext_runner=runner,
                pins_path=None,
                today=FIXED_TODAY,
                ledger_dir=self.ledger,
                platform_name="darwin",
            )

        # 3) search 回 truncated=True（且最後一筆非 none）時，rk ask 須加註並回 exit 3
        orig_search = search.search

        def truncated_search(*args, **kwargs):
            res = orig_search(*args, **kwargs)
            res = dict(res)
            res["truncated"] = True
            return res

        fake_search_mod = unittest.mock.Mock(wraps=search)
        fake_search_mod.MAX_LIMIT = search.MAX_LIMIT
        fake_search_mod.search.side_effect = truncated_search
        fake_search_mod.read_page.side_effect = search.read_page
        trunc_res = toolbox.run_ask(
            "9901", "轉", home=self.home, cutoff="2026-12-12", search_mod=fake_search_mod
        )
        self.assertEqual(trunc_res["exit_code"], 3)
        self.assertTrue(trunc_res["search_truncated"])
        self.assertIn("超過上限被截斷", trunc_res["text"])

        # 4) 索引有命中但對應 verified/*.json 遺失時，rk ask 須警告並回 exit 3
        v_files = sorted((self.home / "verified").glob("9901-2026-11-10-*.json"))
        self.assertEqual(len(v_files), 1)
        v_files[0].unlink()
        rc_miss, out_miss, _ = _run_rk(
            ["--home", str(self.home), "ask", "9901", "轉", "--cutoff", "2026-12-12"],
            pins_path=None,
        )
        self.assertEqual(rc_miss, 3, out_miss)
        self.assertIn("找不到對應的已驗原件 JSON", out_miss)


if __name__ == "__main__":
    unittest.main()
