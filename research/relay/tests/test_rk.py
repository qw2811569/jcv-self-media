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
        self.assertIn("圖片辨識：63,056 ｜ PDF 內建文字：63,066", out_full)
        self.assertIn("圖片辨識：4.476% ｜ PDF 內建文字：4,476%", out_full)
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

    def test_r2_index_error_and_ask_edge_cases(self):
        self._company_map_file({"9901": "測試科"})
        pdf1 = make_synthetic_pdf(1, "INDEX-A")
        sha1 = sha256(pdf1)
        fn1 = "990120261110M001.pdf"

        pdf2 = make_synthetic_pdf(1, "INDEX-B")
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

            # rebuild_search_index 失敗時，仍寫出 last_get.json 與印出要人看清單，並回 exit 2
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

        # search 回 truncated=True（且最後一筆非 none）時，rk ask 須加註並回 exit 3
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
        self.assertIn("上限被截斷，可能有命中頁沒列出", trunc_res["text"])

        # 索引有命中但對應 verified/*.json 遺失時，rk ask 須警告並回 exit 3
        v_files = sorted((self.home / "verified").glob("9901-2026-11-10-*.json"))
        self.assertEqual(len(v_files), 1)
        v_files[0].unlink()
        rc_miss, out_miss, _ = _run_rk(
            ["--home", str(self.home), "ask", "9901", "轉", "--cutoff", "2026-12-12"],
            pins_path=None,
        )
        self.assertEqual(rc_miss, 3, out_miss)
        self.assertIn("找不到對應的已驗原件 JSON", out_miss)



def _search_namespace(**overrides):
    """複製 search 模組的公開屬性成可替換的命名空間（保留 build_index 的參數簽名供模式偵測）。"""
    import types

    ns = types.SimpleNamespace(**{k: getattr(search, k) for k in dir(search) if not k.startswith("__")})
    for key, val in overrides.items():
        setattr(ns, key, val)
    return ns


class RkReviewRound3Tests(unittest.TestCase):
    """第 3 輪審查（Codex，64669fc）各條的重現測試：修前紅、修後綠。全部用合成資料。"""

    def setUp(self):
        holder = tempfile.TemporaryDirectory()
        self.addCleanup(holder.cleanup)
        self.root = Path(holder.name)
        self.home = self.root / "rk-home"
        self.ledger = self.root / "ledger"
        self.home.mkdir(parents=True)
        (self.home / "company-names.json").write_text(
            json.dumps({"9901": "測試科"}, ensure_ascii=False), encoding="utf-8"
        )

    def _get(self, pdf_by_fn: dict[str, bytes], specs: dict[str, list[dict]], *, list_fns=None, fin=True, **kwargs):
        names = list(pdf_by_fn) if list_fns is None else list_fns

        def handle(path: str):
            parsed = urlparse.urlsplit(path)
            if parsed.path == "/mops/web/ajax_t100sb02_1":
                return 200, "text/html; charset=utf-8", make_conference_html("9901", "測試科", names)
            fn = parsed.path.rsplit("/", 1)[-1]
            if parsed.path.startswith("/nas/STR/") and fn in pdf_by_fn:
                return 200, "application/pdf", pdf_by_fn[fn]
            if parsed.path == "/server-java/t164sb01" and fin:
                qs = urlparse.parse_qs(parsed.query)
                return 200, "text/html; charset=utf-8", make_synthetic_ixbrl(
                    code="9901", period=f"2026Q{qs['SSEASON'][0]}"
                )
            return 404, "text/plain", b"not found"

        with FakeMopsServer(handle) as srv:
            return _run_rk(
                ["--home", str(self.home), "get", "9901"],
                fetcher_factory=_make_fetcher_factory(srv, self.ledger),
                pdftext_runner=make_pdftext_runner(specs),
                pins_path=None,
                today=FIXED_TODAY,
                ledger_dir=self.ledger,
                platform_name="darwin",
                **kwargs,
            )

    def _one_deck(self, specs_pages: list[dict], tag: str = "R3", fn: str = "990120261110M001.pdf"):
        pdf = make_synthetic_pdf(len(specs_pages), tag)
        rc, out, err = self._get({fn: pdf}, {sha256(pdf): specs_pages})
        self.assertEqual(rc, 3, out + err)
        return pdf, sha256(pdf)

    # Blocker 1
    def test_b1_number_check_keeps_leading_decimal_unicode_minus_and_parentheses(self):
        self._one_deck([{"ocr": "轉型 毛利率 .5% 虧損 −200 費用 (1,000)", "native": "轉型 毛利率 5% 虧損 200 費用 1,000"}])
        rc, out, _ = _run_rk(["--home", str(self.home), "ask", "9901", "轉", "--cutoff", "2026-12-12"], pins_path=None)
        self.assertEqual(rc, 3, out)
        self.assertIn("圖片辨識與 PDF 內建文字數字對不上", out)
        self.assertIn("圖片辨識：.5%", out)
        self.assertIn("圖片辨識：−200 ｜ PDF 內建文字：200", out)
        self.assertIn("圖片辨識：(1,000) ｜ PDF 內建文字：1,000", out)

    def test_number_check_compares_whole_tokens(self):
        mismatches = [
            ("3.5bn", "3.8bn"),
            ("▲1.2ppt", "▲1.5ppt"),
            ("120bps", "150bps"),
            ("1.2x", "1.7x"),
            ("1,234▲5%", "1,234△5%"),
            ("1,234(5.2%)", "1,234 5.2%"),
            ("FY-2026", "FY2026"),
            ("- 5%", "5%"),
            ("YoY▲ 5%", "YoY△ 5%"),
            ("毛利率▲ 1.2ppt", "毛利率△ 1.2ppt"),
            ("(1,000)", "-1,000"),
            (".5%", "0.5%"),
            ("4,476", "4476"),
            ("營收年增12%", "營業年增12%"),
            ("12% 12%", "12%"),
        ]
        for ocr, native in mismatches:
            with self.subTest(ocr=ocr, native=native):
                result = toolbox.compare_page_numbers(ocr, native)
                self.assertTrue(result["needs_human"])
                self.assertEqual(result["reason"], "number_mismatch")

        matches = [
            ("營收 3.5bn", "營收 3.5bn"),
            ("營收 3.5bn", "營收\n  3.5bn"),
            ("營收 3.5bn", "營业 3.5bn"),
            ("１２％", "12%"),
            ("‑ 5%", "‐ 5%"),
            ("2026Q3 12%", "12% 2026Q3"),
        ]
        for ocr, native in matches:
            with self.subTest(ocr=ocr, native=native):
                self.assertFalse(toolbox.compare_page_numbers(ocr, native)["needs_human"])

        result = toolbox.compare_page_numbers("1,234▲5%", "1,234△5%")
        self.assertEqual(result["mismatches"], [{"image_ocr": "1,234▲5%", "text_layer": "1,234△5%"}])
        self.assertEqual(toolbox.compare_page_numbers("3.5bn", " \n")["reason"], "no_text_layer")

    # Blocker 2
    def test_b2_index_oserror_keeps_run_summary_and_needs_human_list(self):
        import errno

        def failing_build(corpus_dir, index_dir=None, *, verified_manifest=None):
            raise OSError(errno.ENOSPC, "No space left on device")

        pdf = make_synthetic_pdf(1, "B2")
        specs = {sha256(pdf): [{"ocr": "轉型 1", "native": "轉型 1"}]}
        rc, out, err = self._get(
            {"990120261110M001.pdf": pdf}, specs, search_mod=_search_namespace(build_index=failing_build)
        )
        self.assertEqual(rc, 2, out + err)
        self.assertIn("## 要你看一眼", out)
        self.assertIn("[法說列表] 9901", out)
        self.assertIn("index_rebuild_failed", out)
        last = json.loads((self.home / "runs" / "last_get.json").read_text(encoding="utf-8"))
        self.assertEqual(last["exit_code"], 2)
        kinds = [i.get("kind") for i in last["needs_human"]]
        self.assertIn("conference_list", kinds)
        self.assertIn("index_rebuild_failed", kinds)

        # 摘要本身寫不進去（磁碟滿）時：CLI 仍印出要人看清單並回 2
        real_write = toolbox.write_atomic

        def write_or_enospc(path, data, *a, **kw):
            if Path(path).name == "last_get.json":
                raise OSError(errno.ENOSPC, "No space left on device")
            return real_write(path, data, *a, **kw)

        with unittest.mock.patch.object(toolbox, "write_atomic", side_effect=write_or_enospc):
            rc2, out2, err2 = self._get({"990120261110M001.pdf": pdf}, specs)
        self.assertEqual(rc2, 2, out2 + err2)
        self.assertIn("[法說列表] 9901", out2)
        self.assertIn("run_summary_save_failed", out2)

    # Blocker 3
    def test_b3_missing_verified_receipt_is_reported_without_repair(self):
        pdf = make_synthetic_pdf(1, "B3")
        sha = sha256(pdf)
        specs = {sha: [{"ocr": "轉型 7", "native": "轉型 7"}]}
        fn_orig = "990120261110M001.pdf"
        rc1, out1, err1 = self._get({fn_orig: pdf}, specs)
        self.assertEqual(rc1, 3, out1 + err1)
        rec_dir = self.home / "verified-receipts"
        rec_files = list(rec_dir.glob("*.receipt.json"))
        self.assertEqual(len(rec_files), 1)
        rec_files[0].unlink()

        # 同份 PDF 換了場次，即使舊抓檔收據仍在，也不重建遺失的簡報收據。
        later = {"990120261110M002.pdf": pdf, "990120261111M001.pdf": pdf}
        rc2, out2, err2 = self._get(later, specs)
        self.assertEqual(rc2, 3, out2 + err2)
        self.assertFalse(rec_files[0].exists())
        last = json.loads((self.home / "runs" / "last_get.json").read_text(encoding="utf-8"))
        self.assertEqual(last["index"]["doc_count"], 0)
        self.assertEqual(last["total_pdfs_ingested"], 0)
        codes = [item.get("code") for item in last["needs_human"]]
        self.assertEqual(codes.count("verified_receipt_missing"), 1)

        ask_args = ["--home", str(self.home), "ask", "9901", "轉", "--cutoff"]
        rc, out, err = _run_rk(ask_args + ["2026-12-12"], pins_path=None)
        self.assertEqual(rc, 3, out + err)
        self.assertIn("有 1 份已驗簡報未納入索引", out)
        self.assertNotIn("無符合此格子的簡報頁", out)

        rc, out, err = _run_rk(ask_args + ["2026-11-09"], pins_path=None)
        self.assertEqual(rc, 0, out + err)
        self.assertNotIn("未納入索引", out)

    def test_initial_ingest_writes_receipt_before_the_verified_deck(self):
        import errno

        pdf = make_synthetic_pdf(1, "RECEIPT-WRITE")
        specs = {sha256(pdf): [{"ocr": "轉型 7", "native": "轉型 7"}]}
        decks = {"990120261110M001.pdf": pdf}
        write_atomic = toolbox.write_atomic

        def fail_receipt_write(path, data):
            if Path(path).parent.name == "verified-receipts":
                raise OSError(errno.ENOSPC, "No space left on device")
            return write_atomic(path, data)

        with unittest.mock.patch.object(toolbox, "write_atomic", side_effect=fail_receipt_write):
            rc, out, err = self._get(decks, specs)
        self.assertEqual(rc, 2, out + err)
        self.assertEqual(list((self.home / "verified").glob("*.json")), [])

        rc, out, err = self._get(decks, specs)
        self.assertEqual(rc, 3, out + err)
        last = json.loads((self.home / "runs" / "last_get.json").read_text(encoding="utf-8"))
        self.assertEqual(last["index"]["doc_count"], 1)
        self.assertEqual(last["total_pdfs_ingested"], 1)

    def test_ask_warns_for_deck_rejected_by_verified_index(self):
        accepted_pdf = make_synthetic_pdf(1, "INDEX-ACCEPTED")
        rejected_pdf = make_synthetic_pdf(1, "INDEX-REJECTED")
        rejected_sha = sha256(rejected_pdf)
        specs = {
            sha256(accepted_pdf): [{"ocr": "轉型 7", "native": "轉型 7"}],
            rejected_sha: [{"ocr": "轉型 8", "native": "轉型 8"}],
        }
        decks = {"990120261109M001.pdf": accepted_pdf, "990120261110M001.pdf": rejected_pdf}
        rc, out, err = self._get(decks, specs)
        self.assertEqual(rc, 3, out + err)

        pdftext_file = self.home / "pdftext" / f"{rejected_sha}.pdftext.json"
        pdftext_file.write_text("{", encoding="utf-8")
        index = toolbox.rebuild_search_index(self.home)
        self.assertEqual(index["meta"]["doc_count"], 1)
        self.assertEqual(index["warnings"][0]["entry_index"], 1)
        self.assertEqual(index["warnings"][0]["code"], "verified_index_rejected")
        rejected_doc_id = next(
            doc_id for doc_id, metadata in index["meta"]["verified_index"].items()
            if metadata["original_sha256"] == rejected_sha
        )

        ask_args = ["--home", str(self.home), "ask", "9901", "轉", "--cutoff"]
        rc, out, err = _run_rk(ask_args + ["2026-12-12"], pins_path=None)
        self.assertEqual(rc, 3, out + err)
        self.assertIn("有 1 份已驗簡報未納入索引", out)
        self.assertIn("轉型 7", out)
        self.assertNotIn(rejected_doc_id, index["meta"]["doc_id_map"].values())

        rc, out, err = _run_rk(ask_args + ["2026-11-09"], pins_path=None)
        self.assertEqual(rc, 0, out + err)
        self.assertNotIn("未納入索引", out)

        # 舊版索引的映射仍包含拒收紀錄。用原有警告辨認缺件即可，不必先重建。
        index["meta"]["doc_id_map"][f"verified:{rejected_doc_id}"] = rejected_doc_id
        meta_path = self.home / "index" / "rk-index-meta.json"
        meta_path.write_text(jsjson.pretty(index["meta"]), encoding="utf-8")
        rc, out, err = _run_rk(ask_args + ["2026-12-12"], pins_path=None)
        self.assertEqual(rc, 3, out + err)
        self.assertIn("有 1 份已驗簡報未納入索引", out)

    def test_ask_does_not_warn_about_duplicate_index_entry(self):
        pages = [{"ocr": "轉型 7", "native": "轉型 7"}]
        self._one_deck(pages, tag="DUPLICATE-A")
        first_deck = next((self.home / "verified").glob("*.json"))
        saved_deck = first_deck.rename(self.root / first_deck.name)
        # 模擬兩份各自驗過的同日簡報被放進同一索引，由 T2 判定為重複送件。
        self._one_deck(pages, tag="DUPLICATE-B", fn="990120261110M002.pdf")
        saved_deck.rename(first_deck)

        index = toolbox.rebuild_search_index(self.home)
        self.assertEqual(index["meta"]["doc_count"], 1)
        self.assertEqual(len(index["warnings"]), 1)
        self.assertEqual(index["warnings"][0]["code"], "verified_index_rejected")
        self.assertIn("deck_duplicate_content", index["warnings"][0]["codes"])
        self.assertTrue(index["warnings"][0]["duplicate_of"])

        rc, out, err = _run_rk(
            ["--home", str(self.home), "ask", "9901", "轉", "--cutoff", "2026-12-12"],
            pins_path=None,
        )
        self.assertEqual(rc, 0, out + err)
        self.assertNotIn("未納入索引", out)
        self.assertIn("轉型 7", out)

    # Major 1
    def test_m1_display_name_follows_source_tier_not_load_order(self):
        pins = self.root / "pins.json"
        pins.write_text(
            json.dumps({"directions": [{"representative": {"code": "9902", "name": "舊名"}, "pool": []}]}, ensure_ascii=False),
            encoding="utf-8",
        )
        (self.home / "decks-md").mkdir()
        (self.home / "decks-md" / "9902-新名-20261110.md").write_text("合成", encoding="utf-8")
        registry = toolbox.load_company_registry(self.home, pins_path=pins)
        self.assertEqual(toolbox.resolve_company("9902", registry)["company_name"], "新名")
        self.assertEqual(toolbox.resolve_company("新名", registry)["company_name"], "新名")

    # Major 2
    def test_m2_ask_warns_when_last_verified_json_lost_and_no_financials(self):
        self._one_deck([{"ocr": "轉型 3", "native": "轉型 3"}])
        for path in (self.home / "verified").glob("*.json"):
            path.unlink()
        shutil.rmtree(self.home / "financials" / "9901")
        rc, out, err = _run_rk(["--home", str(self.home), "ask", "9901", "轉", "--cutoff", "2026-12-12"], pins_path=None)
        self.assertEqual(rc, 3, out + err)
        self.assertIn("找不到對應的已驗原件 JSON", out)

    # Major 3
    def test_m3_t2_truncation_signal_is_kept(self):
        self._one_deck(
            [
                {"ocr": "轉型 1", "native": "轉型 1"},
                {"ocr": "其他 2", "native": "其他 2"},
                {"ocr": "其他 3", "native": "其他 3"},
            ]
        )

        def make_ns(ranking):
            import functools

            @functools.wraps(search.search)
            def truncated(*args, **kwargs):
                res = dict(search.search(*args, **kwargs))
                res["truncated"] = True
                if ranking is not None:
                    res["ranking_version"] = ranking
                return res

            return _search_namespace(search=truncated)

        known = toolbox.run_ask("9901", "轉", home=self.home, cutoff="2026-12-12", search_mod=make_ns(None), pins_path=None)
        self.assertTrue(known["search_truncated"])
        self.assertFalse(known["search_truncated_hits"])
        self.assertIn("被截掉的都是沒命中關鍵字的頁", known["text"])

        unknown = toolbox.run_ask(
            "9901", "轉", home=self.home, cutoff="2026-12-12", search_mod=make_ns("other/v9"), pins_path=None
        )
        self.assertTrue(unknown["search_truncated_hits"])
        self.assertEqual(unknown["exit_code"], 3)
        self.assertIn("可能有命中頁沒列出", unknown["text"])

    # Major 4
    def test_m4_default_budget_caps_long_mismatch_list(self):
        ocr = "轉型 " + " ".join(str(1000 + i * 7) for i in range(100))
        native = "轉型 " + " ".join(str(50000 + i * 13) for i in range(100))
        self._one_deck([{"ocr": ocr, "native": native}])
        res = toolbox.run_ask("9901", "轉", home=self.home, cutoff="2026-12-12", pins_path=None)
        self.assertLessEqual(res["estimated_tokens"], toolbox.DEFAULT_BUDGET_TOKENS, res["text"][-400:])
        self.assertEqual(res["exit_code"], 3)
        self.assertIn("rk page 9901 1 --date 2026-11-10", res["text"])
        self.assertIn("組對不上的數字沒列", res["text"])
        self.assertIn("加 --budget 看更多", res["text"].splitlines()[-1])

    # Major 5
    def test_m5_ctrl_c_does_not_leave_receipt_in_progress(self):
        pdf_fn = "990120261110M001.pdf"

        def handle(path: str):
            if urlparse.urlsplit(path).path == "/mops/web/ajax_t100sb02_1":
                return 200, "text/html; charset=utf-8", make_conference_html("9901", "測試科", [pdf_fn])
            return 404, "text/plain", b"not found"

        class InterruptingFetcher(toolbox.ToolboxFetcher):
            def _fetch_one_url(self, url, **kwargs):
                if "/nas/" in url:
                    raise KeyboardInterrupt
                return super()._fetch_one_url(url, **kwargs)

        state = self.root / "fetch-state"
        with FakeMopsServer(handle) as srv:
            fetcher = InterruptingFetcher(
                state,
                ledger_dir=self.ledger,
                min_interval=0.0,
                transport=fetch.LocalTestTransport(srv.host, srv.port),
                now_fn=lambda: FIXED_NOW,
                sleep_fn=lambda _s: None,
            )
            with self.assertRaises(KeyboardInterrupt):
                fetcher.fetch_company_bundle(
                    "9901", years=[2026], window_start="2026-06-12", window_end="2026-12-12", periods=["2026Q3"]
                )
        receipts = list((state / "receipts").glob("*.json"))
        self.assertEqual(len(receipts), 1)
        data = json.loads(receipts[0].read_text(encoding="utf-8"))
        self.assertEqual(data["status"], "interrupted")
        self.assertEqual(data["halted_reason"], "KeyboardInterrupt")

    # Major 6
    def test_m6_same_day_two_decks_hint_opens_the_right_one(self):
        pdf_a = make_synthetic_pdf(1, "M6-A")
        pdf_b = make_synthetic_pdf(1, "M6-B")
        sha_a, sha_b = sha256(pdf_a), sha256(pdf_b)
        rc, out, err = self._get(
            {"990120261110M001.pdf": pdf_a, "990120261110M002.pdf": pdf_b},
            {
                sha_a: [{"ocr": "轉型 11", "native": "轉型 12"}],
                sha_b: [{"ocr": "轉型 21", "native": "轉型 22"}],
            },
        )
        self.assertEqual(rc, 3, out + err)
        _, ask_out, _ = _run_rk(["--home", str(self.home), "ask", "9901", "轉", "--cutoff", "2026-12-12"], pins_path=None)
        self.assertIn(f"rk page 9901 1 --date 2026-11-10 --sha {sha_a[:12]}", ask_out)
        self.assertIn(f"rk page 9901 1 --date 2026-11-10 --sha {sha_b[:12]}", ask_out)

        rendered: list[Path] = []

        def fake_renderer(pdf_path, page_number, out_png, *, dpi):
            rendered.append(Path(pdf_path))
            out_png.write_bytes(b"\x89PNG synthetic")

        rc_p, out_p, err_p = _run_rk(
            ["--home", str(self.home), "page", "9901", "1", "--date", "2026-11-10", "--sha", sha_b[:12], "--no-open"],
            pins_path=None,
            platform_name="darwin",
            renderer=fake_renderer,
        )
        self.assertEqual(rc_p, 0, out_p + err_p)
        self.assertIn(f"原件 SHA：{sha_b[:12]}", out_p)
        self.assertEqual(rendered[-1].name, f"{sha_b}.pdf")

        rc_amb, _, err_amb = _run_rk(
            ["--home", str(self.home), "page", "9901", "1", "--date", "2026-11-10", "--no-open"],
            pins_path=None,
            platform_name="darwin",
            renderer=fake_renderer,
        )
        self.assertEqual(rc_amb, 2)
        self.assertIn("--sha", err_amb)

    # Major 7
    def test_m7_failed_rebuild_restores_manifest_so_old_index_still_works(self):
        self._one_deck([{"ocr": "轉型 5", "native": "轉型 5"}])
        manifest = self.home / "verified-manifest.json"
        before = manifest.read_bytes()
        # 讓下一輪清單內容不同（已驗簡報的公司名稱改了），再讓建庫失敗
        vfile = next((self.home / "verified").glob("*.json"))
        vdata = json.loads(vfile.read_text(encoding="utf-8"))
        vdata["company_name"] = "測試科改"
        vfile.write_text(json.dumps(vdata, ensure_ascii=False), encoding="utf-8")

        def failing_build(corpus_dir, index_dir=None, *, verified_manifest=None):
            raise OSError(28, "No space left on device")

        with self.assertRaises(OSError):
            toolbox.rebuild_search_index(self.home, search_mod=_search_namespace(build_index=failing_build))
        self.assertEqual(manifest.read_bytes(), before)
        res = search.search(
            self.home / "index",
            self.home / "decks-md",
            stock_code="9901",
            field="轉",
            cutoff="2026-12-12",
            eligible_only=True,
            schema="v2",
        )
        self.assertEqual(res["status"], "ok")

    # Major 8
    def test_m8_status_reports_missing_index_and_corrupt_ledger(self):
        self._one_deck([{"ocr": "轉型 9", "native": "轉型 9"}])
        rc_ok, out_ok, _ = _run_rk(["--home", str(self.home), "status"], pins_path=None, ledger_dir=self.ledger)
        self.assertEqual(rc_ok, 0, out_ok)

        (self.home / "index" / search.INDEX_FILENAME).unlink()
        rc_idx, out_idx, _ = _run_rk(["--home", str(self.home), "status"], pins_path=None, ledger_dir=self.ledger)
        self.assertEqual(rc_idx, 2, out_idx)
        self.assertIn("索引：遺失", out_idx)
        self.assertIn("index_missing", out_idx)

        bad_ledger = self.root / "bad-ledger"
        bad_ledger.mkdir()
        (bad_ledger / f"{taipei_now().date().isoformat()}.json").write_text("{not json", encoding="utf-8")
        rc_led, out_led, _ = _run_rk(["--home", str(self.home), "status"], pins_path=None, ledger_dir=bad_ledger)
        self.assertEqual(rc_led, 2, out_led)
        self.assertIn("fetch_ledger_corrupt", out_led)

    # Minor 1
    def test_minor1_docs_say_back_up_company_names_before_deleting_home(self):
        doc = (AREA / "docs" / "rk.md").read_text(encoding="utf-8")
        self.assertIn("刪整個資料夾前先備份 `company-names.json`", doc)


class RkFindTests(unittest.TestCase):
    def setUp(self):
        holder = tempfile.TemporaryDirectory()
        self.addCleanup(holder.cleanup)
        self.home = Path(holder.name) / "rk-home"
        env = unittest.mock.patch.dict(os.environ, {"RK_HOME": str(self.home)})
        env.start()
        self.addCleanup(env.stop)

    def _collect(self, code, name, date, specs):
        from test_search import make_fetch_receipt

        dirs = toolbox.ensure_rk_layout(self.home)
        raw = make_synthetic_pdf(len(specs), f"{code}-{date}")
        original_sha = sha256(raw)
        original = dirs["fetch"] / "blobs" / f"{original_sha}.pdf"
        original.parent.mkdir(exist_ok=True)
        original.write_bytes(raw)
        extracted = pdftext.extract_pdf(original, runner=make_pdftext_runner({original_sha: specs}))
        text_path = dirs["pdftext"] / f"{original_sha}.pdftext.json"
        pdftext.save_json_atomic(text_path, extracted)
        receipt = make_fetch_receipt(raw, code=code, date=date)
        receipt_path = self.home / toolbox._verified_receipt_relpath(code, date, original_sha)
        receipt_path.write_text(jsjson.pretty(receipt), encoding="utf-8")
        ingested = deck.ingest_verified(original, text_path, receipt, company_name=name, stock_code=code, doc_date=date)
        self.assertTrue(ingested["ok"], ingested.get("codes"))
        doc = ingested["deck"]
        (dirs["verified"] / f"{code}-{date}-{original_sha[:12]}.json").write_text(jsjson.pretty(doc), encoding="utf-8")
        return doc

    def test_find_cross_company_excerpts_provenance_cutoff_and_cap(self):
        line_a = "甲組合成品項漲價 8%"
        line_b = "乙組合成品項缺貨 6%"
        old = self._collect("9901", "合成甲", "2026-12-01", [
            {"ocr": "無關合成內文\n" + line_a, "native": "無關合成內文\n" + line_a},
        ])
        self._collect("9901", "合成甲", "2026-12-02", [
            {"ocr": "第二份合成品項漲價", "native": "第二份合成品項漲價"},
        ])
        other = self._collect("9902", "合成乙", "2026-12-12", [{"ocr": line_b, "native": line_b}])
        self._collect("9903", "合成丙", "2026-12-13", [
            {"ocr": "未來合成資料漲價", "native": "未來合成資料漲價"},
        ])
        toolbox.rebuild_search_index(self.home)

        with unittest.mock.patch.object(toolbox, "taipei_now", return_value=FIXED_NOW):
            rc, out, err = _run_rk(["find", "漲價", "缺貨"])
        self.assertEqual((rc, err), (0, ""), out)
        self.assertTrue(out.startswith("截止日：2026-12-12｜詞：漲價、缺貨｜"))
        for doc, line in [(old, line_a), (other, line_b)]:
            self.assertIn(
                f"## {doc['stock_code']} {doc['company_name']}｜{doc['doc_date']}｜第 1 頁｜"
                f"原件 SHA：{doc['original_sha256'][:12]}｜{doc['source_url']}\n{line}\n",
                out,
            )
        self.assertNotIn("無關合成內文", out)
        self.assertNotIn("未來合成資料", out)
        self.assertEqual(out.count("## 9901 "), 2)

        rc, out, err = _run_rk(["find", "漲價", "缺貨", "--per-company", "1", "--cutoff", "2026-12-12"])
        self.assertEqual((rc, err), (0, ""), out)
        self.assertEqual(out.count("## 9901 "), 1)
        self.assertEqual(out.count("## 9902 "), 1)

        with unittest.mock.patch.object(search, "MAX_LIMIT", 1):
            rc, out, err = _run_rk(["find", "漲價", "缺貨", "--cutoff", "2026-12-12"])
        self.assertEqual((rc, err), (3, ""), out)
        self.assertIn("另有 2 頁未進候選", out)

    def test_find_checks_numbers_and_reports_budget_omissions(self):
        long_hit = "合成缺貨說明 " * 160
        doc = self._collect("9901", "合成甲", "2026-12-01", [
            {"ocr": long_hit + "42%", "native": long_hit + "42%"},
            {"ocr": long_hit + "42%", "native": long_hit + "43%"},
        ])
        toolbox.rebuild_search_index(self.home)

        argv = ["find", "缺貨", "--cutoff", "2026-12-12"]
        rc, out, err = _run_rk(argv)
        self.assertEqual((rc, err), (3, ""), out)
        self.assertLessEqual(toolbox.estimate_tokens(out), toolbox.DEFAULT_BUDGET_TOKENS)
        self.assertEqual(out.count("## 9901 "), 1)
        self.assertIn("第 1 頁｜", out)
        self.assertNotIn("要人看，用 `rk page 9901 ", out)
        self.assertEqual(out.splitlines()[-1], "還有 1 頁沒列（其中 1 頁數字待核或無內建文字，要人看），加 --budget 看更多")

        rc, out, err = _run_rk(argv + ["--budget", "8000"])
        self.assertEqual((rc, err), (3, ""), out)
        self.assertEqual(out.count("## 9901 "), 2)
        self.assertIn("圖片辨識：42% ｜ PDF 內建文字：43%", out)
        self.assertIn(
            f"[要人看，用 `rk page 9901 2 --date 2026-12-01 --sha {doc['original_sha256'][:12]}` 看原頁]",
            out,
        )

    def test_find_empty_index_no_match_and_errors(self):
        argv = ["find", "漲價", "--cutoff", "2026-12-12"]
        for built in (False, True):
            with self.subTest(built=built):
                if built:
                    toolbox.rebuild_search_index(self.home)
                rc, out, err = _run_rk(argv)
                self.assertEqual((rc, err), (3, ""))
                self.assertIn("還沒收過簡報，先跑 `rk get`", out)
                self.assertEqual(self.home.exists(), built)

        text = "僅供測試的合成段落"
        self._collect("9901", "合成甲", "2026-12-13", [{"ocr": text, "native": text}])
        toolbox.rebuild_search_index(self.home)
        for cutoff in ("2026-12-12", "2026-12-13"):
            rc, out, err = _run_rk(["find", "漲價", "--cutoff", cutoff])
            self.assertEqual((rc, err), (3, ""))
            self.assertIn("找不到符合的簡報頁", out)
        for options in (["--budget", "0"], ["--per-company", "0"], ["--cutoff", "2026-13-01"]):
            rc, out, err = _run_rk(argv + options)
            self.assertEqual((rc, out), (2, ""))
            self.assertTrue(err)
        (self.home / "index" / search.INDEX_FILENAME).unlink()
        rc, out, err = _run_rk(argv)
        self.assertEqual((rc, out), (2, ""))
        self.assertIn("index_missing", err)


class RkCheckTests(unittest.TestCase):
    def setUp(self):
        holder = tempfile.TemporaryDirectory()
        self.addCleanup(holder.cleanup)
        self.root = Path(holder.name)
        self.home = self.root / "rk-home"

    def _ingest(self, specs, date="2026-12-01", code="9901"):
        from test_search import make_fetch_receipt

        dirs = toolbox.ensure_rk_layout(self.home)
        raw = make_synthetic_pdf(len(specs), tag=f"{code}-{date}")
        original_sha = sha256(raw)
        original = dirs["fetch"] / "blobs" / f"{original_sha}.pdf"
        original.parent.mkdir(exist_ok=True)
        original.write_bytes(raw)
        extracted = pdftext.extract_pdf(original, runner=make_pdftext_runner({original_sha: specs}))
        text_path = dirs["pdftext"] / f"{original_sha}.pdftext.json"
        pdftext.save_json_atomic(text_path, extracted)
        receipt = make_fetch_receipt(raw, code=code, date=date)
        ingested = deck.ingest_verified(original, text_path, receipt, company_name="合成公司", stock_code=code, doc_date=date)
        self.assertTrue(ingested["ok"], ingested.get("codes"))
        doc = ingested["deck"]
        (dirs["verified"] / f"{code}-{date}-{original_sha[:12]}.json").write_text(jsjson.pretty(doc), encoding="utf-8")
        return doc

    def _item(self, quote, doc=None, page=1, *, row_id="測試", code="9901"):
        value = {"id": row_id, "stock_code": code, "quote": quote}
        if doc is not None:
            value["page"] = {"original_sha256": doc["original_sha256"], "page_number": page}
        return value

    def _json_cli(self, items):
        path = self.root / "input.json"
        path.write_text(jsjson.pretty({"schema": "rk-check-input/v1", "items": items}), encoding="utf-8")
        return _run_rk(["--home", str(self.home), "check", "--json", "--input", str(path)])

    def test_ask_compares_numeric_tokens_and_adjacent_symbols(self):
        mismatches = [
            ("YoY↑ 5%", "YoY↓ 5%"), ("5% ↑", "5% ↓"), ("▲ 5%", "△ 5%"),
            ("▴3%", "▾3%"), ("±5%", "+5%"), ("▲５％", "△５％"),
        ]
        for image, layer in mismatches:
            with self.subTest(image=image, layer=layer):
                self.assertEqual(toolbox.compare_page_numbers(image, layer)["reason"], "number_mismatch")

    def test_ask_ignores_punctuation_away_from_numbers(self):
        matches = [
            ("需求強勁、 出貨 成長 5%", "需求強勁， 出貨 成長 5%"),
            ("AI-server 出貨 5%", "AI–server 出貨 5%"),
            ("合成資料、 出貨", "合成資料， 出貨"),
            ("（５．２％）", "(5.2%)"),
        ]
        for image, layer in matches:
            with self.subTest(image=image, layer=layer):
                self.assertEqual(toolbox.compare_page_numbers(image, layer)["reason"], "ok")

    def test_ask_lists_symbol_only_mismatches_separately(self):
        result = toolbox.compare_page_numbers("AI-server 5%", "YoY△ 5%")
        self.assertEqual(result["mismatches"], [
            {"image_ocr": "AI-server", "text_layer": None},
            {"image_ocr": None, "text_layer": "YoY△"},
        ])
        lines = toolbox._build_page_footer_lines("9901", 1, "2026-12-01", result)
        self.assertEqual(lines[1:], [
            "- 圖片辨識：AI-server ｜ PDF 內建文字：（無）",
            "- 圖片辨識：（無） ｜ PDF 內建文字：YoY△",
        ])

    def test_json_and_python_report_same_evidence_and_require_each_occurrence(self):
        doc = self._ingest([{
            "ocr": "合成營收變化 YoY↑ 5% 5%\n另一組合成數字 22%\n這是合成文字段落",
            "native": "合成營收變化 YoY↓ 5%\n另一組合成數字 22%\n這是合成文字段落",
        }])
        matched = self._item("另一組合成數字 22%", doc, row_id="相符")
        mismatch = self._item("合成營收變化 YoY↑ 5% 5%", doc, row_id="不符")
        plain = self._item("這是合成文字段落", doc, row_id="純文字")
        before = {p.relative_to(self.home): sha256(p.read_bytes()) for p in self.home.rglob("*") if p.is_file()}
        rc, out, err = self._json_cli([matched, mismatch, plain])
        self.assertEqual((rc, err), (3, ""))
        report = jsjson.loads(out)
        with unittest.mock.patch.dict(os.environ, {"RK_HOME": str(self.home)}):
            self.assertEqual(report, toolbox.check_items([matched, mismatch, plain]))
        self.assertEqual(report["schema"], "rk-check/v1")
        self.assertEqual(report["summary"], {"ok": 2, "failed": 1, "needs_human": 1})
        aligned, bad, good = report["items"]
        self.assertEqual(aligned, {
            "id": "相符", "ok": True, "code": "verbatim", "original_sha256": doc["original_sha256"],
            "url": doc["source_url"], "doc_date": doc["doc_date"], "page_number": 1,
            "page_text_sha256": doc["pages"][0]["page_text_sha256"], "needs_human": False,
            "numbers": [{"text": "22%", "in_image_ocr": True, "in_text_layer": True}],
        })
        self.assertEqual(bad["code"], "number_mismatch")
        self.assertEqual(bad["numbers"], [
            {"text": "YoY↑", "in_image_ocr": True, "in_text_layer": False},
            {"text": "5%", "in_image_ocr": True, "in_text_layer": True},
            {"text": "5%", "in_image_ocr": True, "in_text_layer": False},
        ])
        self.assertEqual((good["ok"], good["code"], good["needs_human"], good["numbers"]), (True, "verbatim", False, []))
        self.assertEqual(self._json_cli([matched, plain])[0], 0)
        after = {p.relative_to(self.home): sha256(p.read_bytes()) for p in self.home.rglob("*") if p.is_file()}
        self.assertEqual(after, before)

    def test_check_uses_same_unicode_rules_without_allowing_missing_text(self):
        forms = [
            ("▴3%", "▾3%"), ("±5%", "+5%"), ("▲５％", "△５％"), ("（５．２％）", "(5.2%)"),
            ("純中文字", ""),
        ]
        quotes = [f"這是合成資料 {ocr}" for ocr, _ in forms]
        doc = self._ingest([
            {"ocr": quote, "native": f"這是合成資料 {native}" if native else ""}
            for quote, (_, native) in zip(quotes, forms)
        ])
        items = [self._item(quote, doc, n) for n, quote in enumerate(quotes, 1)]
        result = toolbox.check_items(items, self.home)["items"]
        self.assertEqual([row["code"] for row in result], ["number_mismatch"] * 3 + ["verbatim", "number_mismatch"])
        self.assertEqual(result[3]["numbers"], [{"text": "(5.2%)", "in_image_ocr": True, "in_text_layer": True}])
        _, note = toolbox.check_note(f"> {quotes[3]}〔9901 第4頁〕\n", self.home)
        self.assertIn("ok｜筆記第 1 行｜引文與內建文字核對通過", note)
        self.assertEqual(result[4]["numbers"], [])
        self.assertTrue(result[4]["needs_human"])

    def test_check_requires_numeric_quote_at_one_place_in_native_text(self):
        quote = "本季營收成長 5%"
        doc = self._ingest([
            {"ocr": quote, "native": "本季營收成長 3%／本季毛利率 5%"},
            {"ocr": quote, "native": "本季營收\n成長 5%"},
        ])
        report = toolbox.check_items([self._item(quote, doc, 1), self._item(quote, doc, 2)], self.home)
        misplaced, wrapped = report["items"]
        self.assertEqual((misplaced["ok"], misplaced["code"], misplaced["needs_human"]), (False, "number_mismatch", True))
        self.assertEqual(misplaced["numbers"], [{"text": "5%", "in_image_ocr": True, "in_text_layer": True}])
        self.assertEqual((wrapped["ok"], wrapped["code"], wrapped["needs_human"]), (False, "number_mismatch", True))
        _, note = toolbox.check_note(f"> {quote}〔9901 第2頁〕\n", self.home)
        self.assertIn("要人看｜筆記第 1 行｜PDF 內建文字找不到含「5%」的原句", note)

    def test_check_ignores_distant_punctuation_in_numeric_quote(self):
        quote = "需求強勁、 出貨 成長 5%"
        doc = self._ingest([{"ocr": quote, "native": "需求強勁， 出貨 成長 5%"}])
        result = toolbox.check_items([self._item(quote, doc)], self.home)["items"][0]
        self.assertEqual((result["ok"], result["code"], result["needs_human"]), (True, "verbatim", False))
        self.assertEqual(result["numbers"], [{"text": "5%", "in_image_ocr": True, "in_text_layer": True}])
        _, note = toolbox.check_note(f"> {quote}〔9901 第1頁〕\n", self.home)
        self.assertIn("ok｜筆記第 1 行｜引文與內建文字核對通過", note)

    def test_check_counts_one_marker_between_two_numbers_once(self):
        quote = "合成數字更新 5% ↑ 6%"
        doc = self._ingest([{"ocr": quote, "native": quote}])
        result = toolbox.check_items([self._item(quote, doc)], self.home)["items"][0]
        self.assertEqual(result["code"], "verbatim")
        self.assertEqual([entry["text"] for entry in result["numbers"]], ["5%", "↑", "6%"])

    def test_check_keeps_numeric_token_boundaries_at_the_matched_location(self):
        cases = [
            ("本季營收成長 5", "本季營收成長 51%\n第 5 頁", "number_mismatch"),
            ("5% 為本季成長", "15% 為本季成長\n合成毛利率 5%", "number_mismatch"),
            ("本季營收成長 5", "本季營收成長 51%\n本季營收成長 5\n51% 為其他數字", "verbatim"),
        ]
        doc = self._ingest([{"ocr": quote, "native": native} for quote, native, _ in cases])
        items = [self._item(quote, doc, i) for i, (quote, _, _) in enumerate(cases, 1)]
        report = toolbox.check_items(items, self.home)
        self.assertEqual([row["code"] for row in report["items"]], [code for _, _, code in cases])
        _, note = toolbox.check_note("".join(f"> {quote}〔9901 第{i}頁〕\n" for i, (quote, _, _) in enumerate(cases, 1)), self.home)
        self.assertEqual(note.count("PDF 內建文字找不到含"), 2)
        self.assertIn("ok｜筆記第 3 行｜引文與內建文字核對通過", note)

    def test_check_does_not_start_numeric_quote_inside_native_token(self):
        quote = "本季營收成長 5%"
        doc = self._ingest([{
            "ocr": f"{quote}\n子公司本季營收成長 5%",
            "native": "本季營收成長 3%\n子公司本季營收成長 5%",
        }])
        result = toolbox.check_items([self._item(quote, doc)], self.home)["items"][0]
        self.assertEqual((result["ok"], result["code"], result["needs_human"]), (False, "number_mismatch", True))

    def test_check_does_not_end_numeric_quote_inside_native_token(self):
        quote = "5% 為本季成長"
        doc = self._ingest([{
            "ocr": f"{quote}\n5% 為本季成長率",
            "native": "3% 為本季成長\n5% 為本季成長率",
        }])
        result = toolbox.check_items([self._item(quote, doc)], self.home)["items"][0]
        self.assertEqual((result["ok"], result["code"], result["needs_human"]), (False, "number_mismatch", True))

    def test_check_rejects_numeric_quotes_with_other_line_matches(self):
        cases = [
            ("本季營收成長 5%", "本季營收成長 5%\n子公司 本季營收成長 5%", "本季營收成長 3%\n子公司 本季營收成長 5%"),
            ("營收 成長 5%", "營收 成長 5% 目標\n營收 成長 5%", "營收 成長\n5% 目標\n營收 成長 3%"),
            # 加長的案例也要擋。它可通過 citations 的最低字數門檻，會走到數字核對。
            ("本季營收 成長 5%", "本季營收 成長 5% 目標\n本季營收 成長 5%", "本季營收 成長\n5% 目標\n本季營收 成長 3%"),
        ]
        doc = self._ingest([{"ocr": ocr, "native": native} for _, ocr, native in cases])
        items = [self._item(quote, doc, page) for page, (quote, _, _) in enumerate(cases, 1)]
        report = toolbox.check_items(items, self.home)
        for row, code in zip(report["items"], ("number_mismatch", "quote_not_found", "number_mismatch")):
            with self.subTest(page=row["page_number"]):
                self.assertEqual((row["ok"], row["code"]), (False, code))
        # 短例未達 citations 的六字門檻，直接驗證它的數字對位。
        self.assertFalse(toolbox._native_contains_numeric_quote(cases[1][0], cases[1][2]))

    def test_check_requires_same_contiguous_lines_for_multiline_numeric_quote(self):
        quote = "本季營收成長\n5% 為預估"
        cases = [
            (f"合成標題\n{quote}\n合成備註", "verbatim"),
            ("本季營收\n成長 5% 為預估", "number_mismatch"),
            ("本季營收成長\n合成備註\n5% 為預估", "number_mismatch"),
        ]
        doc = self._ingest([{"ocr": quote, "native": native} for native, _ in cases])
        items = [self._item(quote, doc, page) for page in range(1, len(cases) + 1)]
        report = toolbox.check_items(items, self.home)
        self.assertEqual([row["code"] for row in report["items"]], [code for _, code in cases])
        for row, (_, code) in zip(report["items"], cases):
            self.assertEqual((row["ok"], row["needs_human"]), (code == "verbatim", code != "verbatim"))

    def test_check_compares_markers_adjacent_to_numbers_across_lines(self):
        quote = "• 本季毛利率、 預估 為 30%"
        native = "合成營收 63,066\n• 本季毛利率， 預估 為 30%"
        cases = [
            (quote, native, "verbatim"),
            (quote, native.replace("•", "▼"), "number_mismatch"),
            (quote.removeprefix("• "), native, "number_mismatch"),
            ("本季毛利率 30% 不變 。", "本季毛利率 30% 不變 。\n2027 年展望", "verbatim"),
            ("本季毛利率 ↑\n30% 為預估", "本季毛利率 ↓\n30% 為預估\n另組數字 ↑ 9%", "number_mismatch"),
        ]
        doc = self._ingest([{"ocr": ocr, "native": text} for ocr, text, _ in cases])
        items = [self._item(ocr, doc, page) for page, (ocr, _, _) in enumerate(cases, 1)]
        report = toolbox.check_items(items, self.home)
        self.assertEqual([row["code"] for row in report["items"]], [code for _, _, code in cases])

    def test_markdown_passes_when_numeric_quote_matches_a_whole_line(self):
        numeric = "本季營收成長 5%"
        plain = "本季營收維持成長"
        text = f"{numeric}\n{plain}"
        self._ingest([{"ocr": text, "native": text}])
        note = self.root / "樣本筆記.md"
        note.write_text(f"> {numeric}〔9901 第1頁〕\n> {plain}〔9901 第1頁〕\n", encoding="utf-8")
        rc, out, err = _run_rk(["--home", str(self.home), "check", str(note)])
        self.assertEqual((rc, err), (0, ""))
        self.assertIn("ok｜筆記第 1 行｜引文與內建文字核對通過", out)
        self.assertIn("ok｜筆記第 2 行", out)

    def test_check_limits_scope_and_reports_citation_failures(self):
        shared = "這是一段合成共用引文"
        first = "這是跨頁引文的前半"
        second = "這是跨頁引文的後半"
        old = self._ingest([{"ocr": f"{shared}\n{first}", "native": f"{shared}\n{first}"},
                            {"ocr": f"{second}\n另有合成內容可引用", "native": f"{second}\n另有合成內容可引用"}])
        new = self._ingest([{"ocr": shared, "native": shared}], date="2026-12-02")
        items = [
            self._item(shared), self._item(shared, new), self._item(shared, old, 2),
            self._item("另有合成內容可引用", old, 3), self._item("一段合成共用引文", new),
            self._item(f"{first} {second}"), self._item(f"{first} {second}", old),
            self._item(shared, new, code="9903"),
        ]
        report = toolbox.check_items(items, self.home)
        self.assertEqual([row["code"] for row in report["items"]], [
            "quote_ambiguous", "verbatim", "quote_not_found", "page_unknown",
            "quote_not_whole_sentence", "quote_cross_page", "quote_not_found", "original_missing",
        ])
        self.assertEqual(report["data_dir_fingerprint"], toolbox.check_items([], self.home)["data_dir_fingerprint"])
        (self.home / "fetch" / "blobs" / f"{new['original_sha256']}.pdf").unlink()
        after = toolbox.check_items([self._item(shared, new)], self.home)
        self.assertEqual(after["items"][0]["code"], "original_missing")
        self.assertNotEqual(after["data_dir_fingerprint"], report["data_dir_fingerprint"])

    def test_check_marks_repeated_unpinned_quote_within_one_page_ambiguous(self):
        quote = "一段重複出現的假引文"
        text = f"{quote}\n{quote}"
        doc = self._ingest([{"ocr": text, "native": text}])
        items = [self._item(quote), self._item(quote, doc)]
        report = toolbox.check_items(items, self.home)
        self.assertEqual([row["code"] for row in report["items"]], ["quote_ambiguous", "verbatim"])

    def test_check_rejects_invalid_input_before_reading_home(self):
        item = self._item("測試輸入格式")
        with unittest.mock.patch.object(toolbox, "load_verified_decks", side_effect=AssertionError("read home")):
            for items in [None, [dict(item, id="")], [dict(item, quote=" ")], [dict(item, stock_code="公司")], [dict(item, page=None)],
                          [dict(item, page={"original_sha256": "f" * 64, "page_number": True})]]:
                with self.subTest(items=items):
                    rc, out, err = self._json_cli(items)
                    self.assertEqual((rc, out), (2, ""))
                    self.assertIn("check_input_invalid", err)
            invalid = self.root / "invalid.json"
            invalid.write_text('{"schema":"wrong/v1","items":[]}', encoding="utf-8")
            rc, out, err = _run_rk(["check", "--json", "--input", str(invalid)])
            self.assertEqual((rc, out), (2, ""))
            self.assertIn("rk-check-input/v1", err)

    def test_markdown_uses_latest_deck_with_page_lists_skips_and_caps_output(self):
        quote = "這是一段舊版第二頁合成引文"
        new_text = "這是一段新版第一頁合成引文"
        older = self._ingest([{"ocr": "舊版封面合成資料", "native": "舊版封面合成資料"},
                              {"ocr": quote, "native": quote}])
        self._ingest([{"ocr": new_text, "native": new_text}], date="2026-12-02")
        note = self.root / "樣本筆記.md"
        content = f"> {quote}〔9901 第2頁〕\n> {new_text}〔9901〕\n> 無代號\n> {quote}〔9901 第3頁〕\n"
        note.write_text(content, encoding="utf-8")
        args = ["--home", str(self.home), "check", str(note)]
        rc, out, err = _run_rk(args)
        self.assertEqual((rc, err), (3, ""))
        self.assertIn(f"2026-12-01｜第 2 頁｜{older['original_sha256'][:12]}｜{older['source_url']}", out)
        self.assertIn("不符｜筆記第 4 行｜找不到指定頁碼", out)
        self.assertTrue(out.endswith("略過：沒標代號\n- 筆記第 3 行\n"))
        self.assertEqual(note.read_text(encoding="utf-8"), content)

        note.write_text(f"> {new_text}〔9901〕\n" * 100 + "> 未標代號\n", encoding="utf-8")
        rc, out, _ = _run_rk(args)
        self.assertEqual(rc, 0)
        self.assertLessEqual(toolbox.estimate_tokens(out), 2000)
        shown = sum(line.startswith(("ok｜", "- 筆記第")) for line in out.splitlines())
        self.assertIn(f"還有 {101 - shown} 筆沒列", out)

    def test_markdown_accepts_page_marker_without_space_and_skips_blank_quotes(self):
        quote = "合成筆記可核對的引文"
        self._ingest([{"ocr": quote, "native": quote}])
        note = self.root / "樣本筆記.md"
        note.write_text(f"前言\n> 〔9901〕\n> {quote}〔9901第1頁〕\n> \n> 沒有代號的引文\n", encoding="utf-8")
        rc, out, err = _run_rk(["--home", str(self.home), "check", str(note)])
        self.assertEqual((rc, err), (0, ""))
        self.assertIn("略過：引文是空的｜筆記第 2 行", out)
        self.assertIn("ok｜筆記第 3 行", out)
        self.assertIn("略過：引文是空的｜筆記第 4 行", out)
        self.assertTrue(out.endswith("略過：沒標代號\n- 筆記第 5 行\n"))

    def test_markdown_explains_missing_text_layer_tokens_and_full_quote(self):
        quote = "本季營收成長 5%"
        self._ingest([
            {"ocr": quote, "native": ""},
            {"ocr": quote, "native": "本季營收成長 3%"},
            {"ocr": quote, "native": "本季營收成長 3%／本季毛利率 5%"},
        ])
        note = self.root / "樣本筆記.md"
        note.write_text("".join(f"> {quote}〔9901 第{n}頁〕\n" for n in (1, 2, 3)), encoding="utf-8")
        rc, out, err = _run_rk(["--home", str(self.home), "check", str(note)])
        self.assertEqual((rc, err), (3, ""))
        self.assertIn("要人看｜筆記第 1 行｜整頁沒有 PDF 內建文字", out)
        self.assertIn("要人看｜筆記第 2 行｜PDF 內建文字找不到足夠次數的「5%」（少 1 次）", out)
        self.assertIn("要人看｜筆記第 3 行｜PDF 內建文字找不到含「5%」的原句", out)


class RkDiffTests(unittest.TestCase):
    def setUp(self):
        holder = tempfile.TemporaryDirectory()
        self.addCleanup(holder.cleanup)
        self.home = Path(holder.name) / "rk-home"

    def _ingest(self, specs, date, *, code="9901", tag=""):
        from test_search import make_fetch_receipt

        dirs = toolbox.ensure_rk_layout(self.home)
        raw = make_synthetic_pdf(len(specs), tag=f"{code}-{date}-{tag}")
        original_sha = sha256(raw)
        blob = dirs["fetch"] / "blobs" / f"{original_sha}.pdf"
        blob.parent.mkdir(exist_ok=True)
        blob.write_bytes(raw)
        extracted = pdftext.extract_pdf(blob, runner=make_pdftext_runner({original_sha: specs}))
        text_path = dirs["pdftext"] / f"{original_sha}.pdftext.json"
        pdftext.save_json_atomic(text_path, extracted)
        receipt = make_fetch_receipt(raw, code=code, date=date)
        result = deck.ingest_verified(blob, text_path, receipt, company_name="合成公司", stock_code=code, doc_date=date)
        self.assertTrue(result["ok"], result.get("codes"))
        doc_path = dirs["verified"] / f"{code}-{date}-{original_sha[:12]}.json"
        doc_path.write_text(jsjson.pretty(result["deck"]), encoding="utf-8")
        return result["deck"]

    def _diff(self, *args, company="9901", json_output=False):
        flags = ["--json"] if json_output else []
        return _run_rk(["--home", str(self.home), *flags, "diff", company, *args], pins_path=None)

    def test_diff_aligns_pages_uses_native_lines_and_reports_numeric_evidence(self):
        common = "每月依照驗收記錄更新各區倉庫的備料與配送流程"
        old = self._ingest([
            {"ocr": "合成營運\n營收 ▲ 5%\n這行從未變動", "native": "合成營運\n營收 ▲ 5%\n這行從未變動"},
            {"ocr": "舊版獨有的橘子頁", "native": "舊版獨有的橘子頁"},
            {"ocr": f"流程草案\n{common}", "native": f"流程草案\n{common}"},
            {"ocr": "影像章節\n舊版影像說明", "native": ""},
        ], "2026-12-01")
        new = self._ingest([
            {"ocr": "新版獨有的火車頁", "native": "新版獨有的火車頁"},
            {"ocr": "合成營運\n營收 ▲ 6%\n影像獨有雜訊", "native": "合成營運\n營收 ▼ 6%\n這行從未變動"},
            {"ocr": "影像章節\n新版影像說明", "native": ""},
            {"ocr": f"改名後的新流程\n{common}", "native": f"改名後的新流程\n{common}"},
        ], "2026-12-02")

        rc, out, err = self._diff("--cutoff", "2026-12-02", company="合成公司")
        self.assertEqual((rc, err), (3, ""))
        self.assertIn(f"舊 2026-12-01｜第 1 頁｜SHA {old['original_sha256'][:12]}｜{old['source_url']}", out)
        self.assertIn(f"新 2026-12-02｜第 2 頁｜SHA {new['original_sha256'][:12]}｜{new['source_url']}", out)
        self.assertIn("【含數字】舊：營收 ▲ 5% ｜ 新：營收 ▼ 6%", out)
        self.assertIn("[要人看：圖片辨識與內建文字數字不同]", out)
        self.assertIn("圖片辨識：▲ ｜ PDF 內建文字：", out)
        self.assertIn("PDF 內建文字：▼", out)
        self.assertIn("舊：流程草案 ｜ 新：改名後的新流程", out)
        self.assertIn("舊：舊版影像說明 ｜ 新：新版影像說明", out)
        self.assertIn("[要人看：圖片辨識]", out)
        self.assertEqual(out.count("｜新增頁｜"), 1)
        self.assertEqual(out.count("｜刪除頁｜"), 1)
        self.assertNotIn("這行從未變動", out)
        self.assertNotIn("影像獨有雜訊", out)
        self.assertNotIn(common, out)

    def test_diff_cutoff_and_exact_dates_do_not_create_an_index(self):
        for date, content in (
            ("2026-11-01", "秋季"),
            ("2026-11-15", "秋末"),
            ("2026-12-01", "冬季"),
            ("2026-12-02", "未來"),
        ):
            body = f"合成圖表\n{content}說明"
            self._ingest([{"ocr": body, "native": body}], date)
        before = {path.relative_to(self.home): path.read_bytes() for path in self.home.rglob("*") if path.is_file()}
        rc, out, err = self._diff("--cutoff", "2026-12-01", json_output=True)
        self.assertEqual((rc, err), (0, ""))
        result = json.loads(out)
        self.assertEqual((result["from_date"], result["to_date"]), ("2026-11-15", "2026-12-01"))
        self.assertNotIn("未來", result["text"])
        rc, out, _ = self._diff("--from", "2026-11-01", "--to", "2026-11-15", "--cutoff", "2026-12-01")
        self.assertEqual(rc, 0)
        self.assertIn("舊：秋季說明 ｜ 新：秋末說明", out)
        rc, out, _ = self._diff("--to", "2026-11-15", "--cutoff", "2026-12-01")
        self.assertEqual(rc, 0)
        self.assertIn("舊：秋季說明 ｜ 新：秋末說明", out)
        rc, out, _ = self._diff("--from", "2026-11-01", "--cutoff", "2026-12-01")
        self.assertEqual(rc, 0)
        self.assertIn("舊：秋季說明 ｜ 新：冬季說明", out)
        after = {path.relative_to(self.home): path.read_bytes() for path in self.home.rglob("*") if path.is_file()}
        self.assertEqual(after, before)
        self.assertEqual(list((self.home / "index").iterdir()), [])

    def test_diff_handles_identical_text_insufficient_data_and_bad_selection(self):
        body = "合成頁標題\n重複原文"
        rc, out, err = self._diff("--cutoff", "2026-12-01")
        self.assertEqual((rc, err), (3, ""))
        self.assertIn("沒有已收簡報", out)
        self.assertFalse(self.home.exists())
        same_pages = [{"ocr": body, "native": body}, {"ocr": "合成圖片內容", "native": ""}]
        self._ingest(same_pages, "2026-11-01")
        self._ingest([{"ocr": body, "native": body}], "2026-11-02", code="9902")
        rc, out, err = self._diff("--cutoff", "2026-12-01")
        self.assertEqual((rc, err), (3, ""))
        self.assertIn("只收過一份，無從比較", out)
        rc, out, err = self._diff("--to", "2026-11-15", "--cutoff", "2026-12-01")
        self.assertEqual((rc, out), (2, ""))
        self.assertIn("deck_not_found_for_date", err)
        self._ingest(same_pages, "2026-11-30")
        rc, out, err = self._diff("--cutoff", "2026-12-01")
        self.assertEqual((rc, err), (0, ""))
        self.assertIn("比對文字一樣", out)
        for args, code in (
            (("--budget", "0"), "budget_invalid"),
            (("--cutoff", "2026-02-30"), "date_invalid"),
            (("--to", "2026-12-02"), "date_after_cutoff"),
            (("--from", "2026-11-30", "--to", "2026-11-01"), "date_order_invalid"),
            (("--from", "2026-11-30"), "date_order_invalid"),
            (("--from", "2026-11-03"), "deck_not_found_for_date"),
        ):
            with self.subTest(args=args):
                rc, out, err = self._diff("--cutoff", "2026-12-01", *args)
                self.assertEqual((rc, out), (2, ""))
                self.assertIn(code, err)
        self._ingest([{"ocr": body, "native": body}], "2026-11-30", tag="other")
        rc, out, err = self._diff("--cutoff", "2026-12-01")
        self.assertEqual((rc, out), (2, ""))
        self.assertIn("multiple_decks_on_date", err)

    def test_diff_budget_counts_whole_rows_and_preserves_omitted_warnings(self):
        total = 13
        old_lines = ["合成大表"] + [f"原先列值 1,000 項目甲乙丙 {i}" for i in range(total)]
        new_lines = ["合成大表"] + [f"更新列值 2,000 項目甲乙丙 {i}" for i in range(total)]
        older, newer = "\n".join(old_lines), "\n".join(new_lines)
        self._ingest([{"ocr": older, "native": older}, {"ocr": "合成圖表\n100", "native": "合成圖表"}], "2026-11-01")
        self._ingest([{"ocr": newer, "native": newer}, {"ocr": "合成圖表\n150", "native": "合成圖表"}], "2026-12-01")

        rc, out, err = self._diff("--cutoff", "2026-12-01", "--budget", "360", json_output=True)
        self.assertEqual((rc, err), (3, ""))
        result = json.loads(out)
        included = result["changes_included"]
        self.assertGreater(included, 0)
        self.assertLess(included, total)
        self.assertEqual(result["changes_omitted"], total - included)
        self.assertLessEqual(result["estimated_tokens"], 360)
        self.assertIn(f"還有 {total - included} 處改動沒列", result["text"])
        self.assertIn("還有 4 筆待確認資訊沒列", result["text"])
        self.assertEqual(result["text"].count(" ｜ 新："), included)
        rc, out, _ = self._diff("--cutoff", "2026-12-01", "--budget", "1")
        self.assertEqual(rc, 3)
        self.assertTrue(out.startswith("截止日：2026-12-01｜公司：9901 合成公司｜舊：2026-11-01｜新：2026-12-01\n"))
        self.assertIn(f"還有 {total} 處改動沒列", out)
        rc, out, _ = self._diff("--cutoff", "2026-12-01", "--budget", "12000")
        self.assertEqual(rc, 3)
        self.assertIn("待確認頁", out)
        self.assertNotIn("舊：合成圖表", out)

    def test_diff_checks_numbers_in_unchanged_native_pages_and_lists_changes_first(self):
        def specs(chart_number, label):
            return [
                {"ocr": f"合成營收圖\n營收 {chart_number} 億", "native": "合成營收圖"},
                {"ocr": f"合成標籤\n{label}", "native": f"合成標籤\n{label}"},
            ]

        self._ingest(specs(100, "舊標記"), "2026-11-01")
        self._ingest(specs(150, "舊標記"), "2026-11-30")
        rc, out, err = self._diff("--cutoff", "2026-11-30")
        self.assertEqual((rc, err), (3, ""))
        self.assertIn("待確認頁", out)
        self.assertIn("[要人看：圖片辨識與內建文字數字不同]", out)
        self.assertIn("舊版數字核對｜圖片辨識：100", out)
        self.assertIn("新版數字核對｜圖片辨識：150", out)
        self.assertNotIn("比對文字一樣", out)
        self.assertNotIn("舊：合成營收圖", out)

        self._ingest(specs(200, "新標記"), "2026-12-01")
        rc, out, err = self._diff("--cutoff", "2026-12-01")
        self.assertEqual((rc, err), (3, ""))
        self.assertLess(out.index("舊：舊標記 ｜ 新：新標記"), out.index("待確認頁"))

    def test_diff_rejects_missing_extraction_and_tampered_original(self):
        specs = [{"ocr": "合成核對頁", "native": "合成核對頁"}]
        old = self._ingest(specs, "2026-11-01")
        new = self._ingest(specs, "2026-12-01")
        (self.home / "pdftext" / f"{new['original_sha256']}.pdftext.json").unlink()
        rc, out, err = self._diff("--cutoff", "2026-12-01")
        self.assertEqual((rc, out), (2, ""))
        self.assertIn("diff_pdftext_invalid", err)
        (self.home / "fetch" / "blobs" / f"{old['original_sha256']}.pdf").write_bytes(b"synthetic tamper")
        rc, out, err = self._diff("--cutoff", "2026-12-01")
        self.assertEqual((rc, out), (2, ""))
        self.assertIn("verified_original_tampered", err)


if __name__ == "__main__":
    unittest.main()
