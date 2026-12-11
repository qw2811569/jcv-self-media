"""PDF 取字、圖片辨識、規則分類、逾時清理與比對模式之測試。

全部使用程式合成之假輸出與程式產生之合成 PDF，絕不包含任何真實公司簡報。
非 macOS 環境（例如 Linux CI）會執行所有 Python 規則／解析／比對／逾時測試，
並於標準錯誤明確印出 macOS 實機測試略過件數，不可默默通過。
"""

from __future__ import annotations

import contextlib
import copy
import io
import itertools
import json
import os
from pathlib import Path
import shutil
import stat
import subprocess
import sys
import tempfile
import time
import unittest
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
from helpers import AREA  # noqa: E402
from relaylib import jsjson, pdftext  # noqa: E402
from relaylib.common import RelayError, sha256  # noqa: E402

sys.path.insert(0, str(AREA))
import extract_text  # noqa: E402

SAMPLE_PDF_BYTES = b"%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n"
SAMPLE_SHA = sha256(SAMPLE_PDF_BYTES)


def _make_raw_page(
    page_number,
    *,
    native_text="",
    ocr_lines=(),
    embedded_image_count=0,
    non_white_pixels=None,
    page_size_pt=(612.0, 792.0),
    render_size_px=(1700, 2200),
    rotation=0,
):
    if non_white_pixels is None:
        has_content = bool(native_text.strip() or ocr_lines or embedded_image_count > 0)
        non_white_pixels = 1000 if has_content else 0
    return {
        "page_number": page_number,
        "native_text": native_text,
        "ocr_lines": [
            {
                "text": text,
                "confidence": conf,
                "bbox": {"x": 0.1, "y": 0.8 - i * 0.05, "width": 0.6, "height": 0.04},
            }
            for i, (text, conf) in enumerate(ocr_lines)
        ],
        "embedded_image_count": embedded_image_count,
        "non_white_pixels": non_white_pixels,
        "page_size_pt": {"width": page_size_pt[0], "height": page_size_pt[1]},
        "render_size_px": {"width": render_size_px[0], "height": render_size_px[1]},
        "rotation": rotation,
    }


def _make_raw_output(
    pages,
    *,
    source_sha256=SAMPLE_SHA,
    dpi=200,
    vision_revision=3,
    tool_version="relay-pdftext-swift/1.0.0",
):
    return {
        "ok": True,
        "source_sha256": source_sha256,
        "tool_version": tool_version,
        "macos_version": "26.6.2",
        "macos_build": "25G83",
        "arch": "arm64",
        "vision_revision": vision_revision,
        "vision_languages": ["zh-Hant", "en-US"],
        "dpi": dpi,
        "is_encrypted": False,
        "page_count": len(pages),
        "pages": pages,
    }


def _build_doc(pages, *, pdf_bytes=SAMPLE_PDF_BYTES, filename="synthetic.pdf", dpi=200):
    file_sha = sha256(pdf_bytes)
    source_info = {"filename": filename, "sha256": file_sha, "bytes": len(pdf_bytes)}
    return pdftext.build_document_from_raw(
        _make_raw_output(pages, source_sha256=file_sha, dpi=dpi),
        source_info,
        dpi=dpi,
    )


class SelectionRuleTests(unittest.TestCase):
    def test_pure_text_layer_sufficient(self):
        tl = "測試科技 2026 年第四季法說會摘要：毛利率 45.8%，產能利用率維持高檔。"
        ocr = "測試科技 2026 年第四季法說會摘要：毛利率 45.8%，產能利用率維持高檔。"
        sel = pdftext.select_page_source(tl, ocr, embedded_image_count=0)
        self.assertEqual(sel["page_kind"], "text_layer")
        self.assertEqual(sel["text_source"], "text_layer")
        self.assertEqual(sel["selection_reason"], "text_layer_sufficient")
        self.assertEqual(sel["page_text"], tl)

    def test_empty_text_layer_uses_image_ocr(self):
        ocr = "圖片辨識文字：2026 年營收預期成長 18.5%"
        sel = pdftext.select_page_source("   \n  ", ocr, embedded_image_count=1)
        self.assertEqual(sel["page_kind"], "image_ocr")
        self.assertEqual(sel["text_source"], "image_ocr")
        self.assertEqual(sel["selection_reason"], "text_layer_empty_use_ocr")
        self.assertEqual(sel["page_text"], ocr)

    def test_short_text_layer_with_ocr_gain_and_short_title_plus_image(self):
        # 無內嵌圖且短內建字：OCR 多出 10–14 字改採 image_ocr（text_layer_too_short_use_ocr）
        tl = "簡報標題第 3 頁"  # 7 non-ws chars (< 20)
        ocr = "簡報標題第 3 頁\n補充說明共十二個字元整喔"  # surplus = 12 chars (< 15)
        sel_no_img = pdftext.select_page_source(tl, ocr, embedded_image_count=0)
        self.assertEqual(sel_no_img["page_kind"], "image_ocr")
        self.assertEqual(sel_no_img["text_source"], "image_ocr")
        self.assertEqual(sel_no_img["selection_reason"], "text_layer_too_short_use_ocr")

        # 短標題＋內嵌圖片（即使 OCR 只多 6-9 字）：必須標為 mixed，text_source 取 image_ocr
        ocr_chart = "簡報標題第 3 頁\n毛利率 45%"
        sel_mixed = pdftext.select_page_source(tl, ocr_chart, embedded_image_count=1)
        self.assertEqual(sel_mixed["page_kind"], "mixed")
        self.assertEqual(sel_mixed["text_source"], "image_ocr")
        self.assertEqual(sel_mixed["selection_reason"], "mixed_text_and_image_ocr")
        self.assertIn("45%", sel_mixed["page_text"])

    def test_sparse_cover_without_ocr_gain_marks_image_ocr_preserving_text(self):
        tl = "法說會封面頁"  # 6 non-ws chars (< 20)
        ocr = "法說會封面頁"
        sel = pdftext.select_page_source(tl, ocr, embedded_image_count=0, non_white_pixels=100)
        self.assertEqual(sel["page_kind"], "image_ocr")
        self.assertEqual(sel["text_source"], "image_ocr")
        self.assertEqual(sel["adopted_layer"], "text_layer")
        self.assertEqual(sel["selection_reason"], "text_layer_short_untrusted")
        self.assertEqual(sel["page_text"], tl)

    def test_garbled_text_layer_switches_to_ocr_and_rejects_tiny_ocr(self):
        tl = "\ufffd\ufffd\ufffd\ufffd\ufffd\ufffd正常字測試用"  # 6/12 garbled (> 0.15)
        ocr = "正常辨識文字：毛利率 48.2% 維持穩定"
        sel = pdftext.select_page_source(tl, ocr, embedded_image_count=0, non_white_pixels=500)
        self.assertEqual(sel["page_kind"], "image_ocr")
        self.assertEqual(sel["text_source"], "image_ocr")
        self.assertEqual(sel["adopted_layer"], "image_ocr")
        self.assertEqual(sel["selection_reason"], "text_layer_garbled_use_ocr")

        # 亂碼長頁若 OCR 只讀到單一頁碼（覆蓋率不足），對外標 image_ocr 但不丟失原內建文字
        tl_long = ("\ufffd" * 10) + "正常財報內文測試字元三十個以上保留結構用"
        sel_insuff = pdftext.select_page_source(tl_long, "3", embedded_image_count=0, non_white_pixels=500)
        self.assertEqual(sel_insuff["page_kind"], "image_ocr")
        self.assertEqual(sel_insuff["text_source"], "image_ocr")
        self.assertEqual(sel_insuff["adopted_layer"], "text_layer")
        self.assertEqual(sel_insuff["page_text"], tl_long)
        self.assertEqual(sel_insuff["selection_reason"], "text_layer_garbled_ocr_insufficient")

        # 亂碼長頁若同時含內嵌圖片且 OCR 多出圖中文字（>= 6 字），即使覆蓋率不足仍須標為 mixed / image_ocr
        sel_garbled_mixed = pdftext.select_page_source(tl_long, "圖表毛利率四十五點八趴", embedded_image_count=1, non_white_pixels=500)
        self.assertEqual(sel_garbled_mixed["page_kind"], "mixed")
        self.assertEqual(sel_garbled_mixed["text_source"], "image_ocr")
        self.assertEqual(sel_garbled_mixed["adopted_layer"], "image_ocr")
        self.assertEqual(sel_garbled_mixed["selection_reason"], "mixed_text_garbled_ocr_partial")

    def test_garbled_text_layer_when_ocr_empty_keeps_text_layer_content_as_image_ocr(self):
        tl = "\ufffd\ufffd\ufffd\ufffd\ufffd\ufffd正常字"
        sel = pdftext.select_page_source(tl, "", embedded_image_count=0, non_white_pixels=500)
        self.assertEqual(sel["page_kind"], "image_ocr")
        self.assertEqual(sel["text_source"], "image_ocr")
        self.assertEqual(sel["adopted_layer"], "text_layer")
        self.assertEqual(sel["page_text"], tl)
        self.assertEqual(sel["selection_reason"], "text_layer_garbled_ocr_empty")

    def test_mixed_page_with_embedded_image_marks_mixed_and_uses_image_ocr(self):
        tl = "上半部內建文字：公司維持全年資本支出目標不變，產能利用率高。"
        ocr = tl + "\n附圖文字：先進封裝產能擴增 30%"
        sel = pdftext.select_page_source(tl, ocr, embedded_image_count=1)
        self.assertEqual(sel["page_kind"], "mixed")
        self.assertEqual(sel["text_source"], "image_ocr")
        self.assertEqual(sel["selection_reason"], "mixed_text_and_image_ocr")
        self.assertEqual(sel["page_text"], ocr)

    def test_mixed_page_with_vector_outlined_text_marks_mixed_and_uses_image_ocr(self):
        tl = "上半部內建文字：2026 年第三季營收表現穩定，毛利率維持在水準以上。"
        ocr = tl + "\n轉曲向量圖文字：出貨量年增百分之二十五點四，營業利益率提升"
        sel = pdftext.select_page_source(tl, ocr, embedded_image_count=0)
        self.assertEqual(sel["page_kind"], "mixed")
        self.assertEqual(sel["text_source"], "image_ocr")
        self.assertEqual(sel["selection_reason"], "mixed_text_and_vector_ocr")
        self.assertEqual(sel["page_text"], ocr)

    def test_two_column_reading_order_permutation_stays_text_layer(self):
        col1 = "左欄內容：第一季營收成長百分之十，產能利用率達九成。"
        col2 = "右欄內容：第二季訂單能見度高，毛利率維持四成五以上。"
        tl = col1 + "\n" + col2
        ocr = col2 + "\n" + col1
        sel = pdftext.select_page_source(tl, ocr, embedded_image_count=0)
        self.assertEqual(sel["page_kind"], "text_layer")
        self.assertEqual(sel["text_source"], "text_layer")
        self.assertEqual(sel["metrics"]["ocr_surplus_chars"], 0)

    def test_blank_and_non_blank_ocr_empty_classification(self):
        sel0 = pdftext.select_page_source("", "   \n", embedded_image_count=0, non_white_pixels=0)
        self.assertEqual(sel0["page_kind"], "blank")
        self.assertEqual(sel0["text_source"], "text_layer")
        self.assertEqual(sel0["selection_reason"], "blank_page_both_empty")

        # 頁內有圖片但 OCR 回 0 行：不可標成 blank
        sel_img = pdftext.select_page_source("", "", embedded_image_count=1, non_white_pixels=5000)
        self.assertEqual(sel_img["page_kind"], "image_ocr")
        self.assertEqual(sel_img["text_source"], "image_ocr")
        self.assertEqual(sel_img["selection_reason"], "image_present_ocr_empty")

        # 無內嵌圖但頁面有實際繪圖（非全白）且 OCR 回 0 行：不可標成 blank
        sel_vec = pdftext.select_page_source("", "", embedded_image_count=0, non_white_pixels=3200)
        self.assertEqual(sel_vec["page_kind"], "image_ocr")
        self.assertEqual(sel_vec["text_source"], "image_ocr")
        self.assertEqual(sel_vec["selection_reason"], "non_blank_page_ocr_empty")

    def test_fragmented_vertical_text_layer_rule(self):
        tl = "\n".join(list("營收入年增測試公司法說會報告毛利率預估四成"))
        ocr = "測試公司法說會報告\n毛利率預估四成，營收年增"
        sel_use_ocr = pdftext.select_page_source(tl, ocr, embedded_image_count=0)
        self.assertEqual(sel_use_ocr["page_kind"], "image_ocr")
        self.assertEqual(sel_use_ocr["text_source"], "image_ocr")
        self.assertEqual(sel_use_ocr["selection_reason"], "text_layer_fragmented_use_ocr")

        sel_empty_ocr = pdftext.select_page_source(tl, "", embedded_image_count=0, non_white_pixels=1000)
        self.assertEqual(sel_empty_ocr["page_kind"], "image_ocr")
        self.assertEqual(sel_empty_ocr["text_source"], "image_ocr")
        self.assertEqual(sel_empty_ocr["adopted_layer"], "text_layer")
        self.assertEqual(sel_empty_ocr["page_text"], tl)
        self.assertEqual(sel_empty_ocr["selection_reason"], "text_layer_fragmented_ocr_empty")

        # 直書 20 行以上但 OCR 只讀到橫排頁碼 "3"：不信任（標 image_ocr），但不拿 "3" 蓋掉整頁內建文字
        sel_page_num_only = pdftext.select_page_source(tl, "3", embedded_image_count=0, non_white_pixels=1000)
        self.assertEqual(sel_page_num_only["page_kind"], "image_ocr")
        self.assertEqual(sel_page_num_only["text_source"], "image_ocr")
        self.assertEqual(sel_page_num_only["adopted_layer"], "text_layer")
        self.assertEqual(sel_page_num_only["selection_reason"], "text_layer_fragmented_ocr_insufficient")
        self.assertEqual(sel_page_num_only["page_text"], tl)

        # 有內嵌圖＋直書 20 行但 OCR 只多出很少字（低於 6 字混合門檻）：標 mixed / text_source=image_ocr，保留內建文字
        sel_img_insuff = pdftext.select_page_source(tl, "附圖3", embedded_image_count=1, non_white_pixels=1000)
        self.assertEqual(sel_img_insuff["page_kind"], "mixed")
        self.assertEqual(sel_img_insuff["text_source"], "image_ocr")
        self.assertEqual(sel_img_insuff["adopted_layer"], "text_layer")
        self.assertEqual(sel_img_insuff["page_text"], tl)
        self.assertEqual(sel_img_insuff["selection_reason"], "text_layer_fragmented_ocr_insufficient")

        # 直書 120 字＋內嵌圖片 40 字橫排文字（覆蓋率 ~0.33 < 0.50，但多出遠超 6 字）：須標 mixed / image_ocr
        tl_120 = "\n".join(list("測試股份有限公司二零二六年第四季法人說明會營運重點報告毛利率維持穩定成長動能強勁產能利用率高" * 2 + "備註說明完整資訊內容共計百餘字"))
        ocr_chart_40 = "附圖橫排說明：二六年資本支出金額達兩百四十億元，年增百分之三十點五。"
        sel_frag_img_mixed = pdftext.select_page_source(tl_120, ocr_chart_40, embedded_image_count=1, non_white_pixels=1000)
        self.assertEqual(sel_frag_img_mixed["page_kind"], "mixed")
        self.assertEqual(sel_frag_img_mixed["text_source"], "image_ocr")
        self.assertEqual(sel_frag_img_mixed["adopted_layer"], "image_ocr")
        self.assertEqual(sel_frag_img_mixed["selection_reason"], "mixed_text_fragmented_ocr_partial")

        # 無內嵌圖＋直書 120 字＋向量轉曲圖文字 25 字（>= 15 字且 ratio >= 0.20）：須標 mixed / image_ocr
        ocr_vec_25 = "向量圖表：先進封裝產能擴增百分之三十，毛利率提升。"
        sel_frag_vec_mixed = pdftext.select_page_source(tl_120, ocr_vec_25, embedded_image_count=0, non_white_pixels=1000)
        self.assertEqual(sel_frag_vec_mixed["page_kind"], "mixed")
        self.assertEqual(sel_frag_vec_mixed["text_source"], "image_ocr")
        self.assertEqual(sel_frag_vec_mixed["adopted_layer"], "image_ocr")
        self.assertEqual(sel_frag_vec_mixed["selection_reason"], "mixed_text_fragmented_ocr_partial")

    def test_text_layer_with_image_and_empty_ocr_explicitly_labeled(self):
        sel = pdftext.select_page_source("簡報短標題", "", embedded_image_count=1, non_white_pixels=1000)
        self.assertEqual(sel["page_kind"], "mixed")
        self.assertEqual(sel["text_source"], "image_ocr")
        self.assertEqual(sel["adopted_layer"], "text_layer")
        self.assertEqual(sel["page_text"], "簡報短標題")
        self.assertEqual(sel["selection_reason"], "mixed_image_present_ocr_empty")

    def test_both_layers_retained_confidence_is_metadata_only(self):
        tl = "這是足夠長的內建文字內容，超過二十個字元以上，供測試規則使用。"
        low_conf_doc = _build_doc([_make_raw_page(1, native_text=tl, ocr_lines=[(tl, 0.01)])])
        high_conf_doc = _build_doc([_make_raw_page(1, native_text=tl, ocr_lines=[(tl, 0.99)])])
        p_low = low_conf_doc["pages"][0]
        p_high = high_conf_doc["pages"][0]
        self.assertEqual(p_low["text_source"], "text_layer")
        self.assertEqual(p_high["text_source"], "text_layer")
        self.assertEqual(p_low["text_layer"]["text"], tl)
        self.assertEqual(p_low["image_ocr"]["text"], tl)
        self.assertEqual(p_low["image_ocr"]["confidence"]["mean"], 0.01)
        self.assertEqual(p_low["image_ocr"]["confidence"]["note"], pdftext.CONFIDENCE_NOTE)
        self.assertEqual(low_conf_doc["rule_version"], pdftext.RULE_VERSION)
        self.assertEqual(low_conf_doc["rule_thresholds"], pdftext.rule_thresholds())

        # 低覆蓋率疑慮頁也不因信心高低改動採用結果
        suspect_low = _build_doc([_make_raw_page(1, native_text=tl, ocr_lines=[("低信心辨識", 0.01)])])
        suspect_high = _build_doc([_make_raw_page(1, native_text=tl, ocr_lines=[("低信心辨識", 0.99)])])
        self.assertEqual(suspect_low["pages"][0]["text_source"], "image_ocr")
        self.assertEqual(suspect_high["pages"][0]["text_source"], "image_ocr")
        self.assertEqual(suspect_low["pages"][0]["page_text"], tl)

    def test_exhaustive_signal_combinations_invariants(self):
        # 列舉所有訊號組合：
        # 1) 不乾淨或互相矛盾的組合絕不會得到 text_source == "text_layer" 或 page_kind == "text_layer"
        # 2) 任何組合都完整保留 text_layer 與 image_ocr 兩份文字，絕不丟失
        clean_long = "測試股份有限公司二六年第四季法說會報告毛利率維持四十五點八趴產能利用率達九成以上"
        garbled_long = ("\ufffd" * 10) + "正常財報內文測試字元三十個以上保留結構用正常中文補充字"
        frag_long = "\n".join(list("測試股份有限公司二零二六年法說會營運報告毛利率預估四成五"))
        frag_garbled_long = "\n".join(["\ufffd"] * 8 + list("測試公司法說會報告毛利率預估四成五"))

        tl_variants = {
            ("empty", False, False): "",
            ("short", False, False): "封面短標題",
            ("short", True, False): "\ufffd\ufffd\ufffd封面",
            ("sufficient", False, False): clean_long,
            ("sufficient", True, False): garbled_long,
            ("sufficient", False, True): frag_long,
            ("sufficient", True, True): frag_garbled_long,
        }
        ocr_variants = {
            "empty": (),
            "tiny": [("3", 0.9)],
            "match_clean": [(clean_long, 0.9)],
            "match_short": [("封面短標題", 0.9)],
            "surplus_img": [("附圖毛利率四十八趴", 0.9)],
            "surplus_vec": [("向量圖表：先進封裝產能擴增百分之三十點五毛利率提升", 0.9)],
            "frag_ocr": [(ch, 0.9) for ch in "測試公司法說會報告毛利率維持四十五點八趴"],
        }

        checked = 0
        for (tl_kind, is_garbled, is_frag), ocr_kind, img_cnt, non_white in itertools.product(
            tl_variants,
            ocr_variants,
            (0, 1),
            (0, 1000),
        ):
            tl_text = tl_variants[(tl_kind, is_garbled, is_frag)]
            ocr_lines = ocr_variants[ocr_kind]
            ocr_text = "\n".join(t for t, _ in ocr_lines)
            if non_white == 0 and (tl_text or ocr_lines or img_cnt > 0):
                # 頁上有文字／OCR／圖片時，實體渲染不可能只有 0 個非白像素
                continue

            doc = _build_doc([
                _make_raw_page(
                    1,
                    native_text=tl_text,
                    ocr_lines=ocr_lines,
                    embedded_image_count=img_cnt,
                    non_white_pixels=non_white,
                )
            ])
            pdftext.validate_document(doc)
            page = doc["pages"][0]
            metrics = page["selection_metrics"]
            signals = metrics["signals"]
            suspect = metrics["suspect_signals"]

            # 不變數 2：兩份文字永遠完整保留，絕不遺失
            self.assertEqual(page["text_layer"]["text"], tl_text)
            self.assertEqual(page["image_ocr"]["text"], ocr_text)

            is_blank = (
                tl_kind == "empty"
                and ocr_kind == "empty"
                and img_cnt == 0
                and non_white == 0
            )
            if is_blank:
                self.assertEqual(page["page_kind"], "blank")
                self.assertEqual(page["text_source"], "text_layer")
                self.assertEqual(suspect, [])
            else:
                expected_clean = (
                    signals["has_text_layer"]
                    and signals["text_layer_sufficient_length"]
                    and not signals["text_layer_garbled"]
                    and not signals["text_layer_fragmented"]
                    and not signals["has_embedded_image"]
                    and not signals["ocr_has_image_surplus"]
                    and not signals["ocr_has_vector_surplus"]
                    and not signals["ocr_has_short_gain"]
                    and signals["ocr_coverage_sufficient"]
                    and signals["ocr_non_fragmented"]
                )
                # 不變數 1：凡有任何疑慮訊號或矛盾，絕不標 text_layer
                if not expected_clean:
                    self.assertTrue(len(suspect) > 0, f"missing suspect for {(tl_kind, is_garbled, is_frag, ocr_kind, img_cnt, non_white)}")
                    self.assertEqual(page["text_source"], "image_ocr")
                    self.assertIn(page["page_kind"], ("mixed", "image_ocr"))
                    self.assertNotEqual(page["page_kind"], "text_layer")
                else:
                    self.assertEqual(suspect, [])
                    self.assertEqual(page["text_source"], "text_layer")
                    self.assertEqual(page["page_kind"], "text_layer")
                    self.assertEqual(page["adopted_layer"], "text_layer")
            checked += 1

        self.assertGreaterEqual(checked, 90)


class ErrorAndCompletenessTests(unittest.TestCase):
    def test_file_validation_errors(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            missing = root / "missing.pdf"
            with self.assertRaises(RelayError) as ctx:
                pdftext.inspect_pdf_file(missing)
            self.assertEqual(ctx.exception.code, "pdf_not_found")

            empty = root / "empty.pdf"
            empty.write_bytes(b"")
            with self.assertRaises(RelayError) as ctx:
                pdftext.inspect_pdf_file(empty)
            self.assertEqual(ctx.exception.code, "pdf_empty")

            for name, payload in (
                ("fake.html", b"<html><body>Not a PDF</body></html>"),
                ("fake.txt", b"Plain text masquerading as PDF"),
                ("fake.png", b"\x89PNG\r\n\x1a\n"),
            ):
                p = root / name
                p.write_bytes(payload)
                with self.assertRaises(RelayError) as ctx:
                    pdftext.inspect_pdf_file(p)
                self.assertEqual(ctx.exception.code, "pdf_invalid_magic")

            big = root / "big.pdf"
            big.write_bytes(b"%PDF-1.4\n" + b"0" * 100)
            with self.assertRaises(RelayError) as ctx:
                pdftext.inspect_pdf_file(big, max_bytes=32)
            self.assertEqual(ctx.exception.code, "pdf_too_large")

            subdir = root / "dir.pdf"
            subdir.mkdir()
            with self.assertRaises(RelayError) as ctx:
                pdftext.inspect_pdf_file(subdir)
            self.assertEqual(ctx.exception.code, "pdf_not_file")

            real = root / "real.pdf"
            real.write_bytes(SAMPLE_PDF_BYTES)
            link = root / "link.pdf"
            link.symlink_to(real)
            with self.assertRaises(RelayError) as ctx:
                pdftext.inspect_pdf_file(link)
            self.assertEqual(ctx.exception.code, "pdf_symlink")

    def test_swift_error_codes_mapped(self):
        source_info = {"filename": "x.pdf", "sha256": SAMPLE_SHA, "bytes": len(SAMPLE_PDF_BYTES)}
        for code in ("pdf_encrypted", "pdf_corrupt", "pdf_zero_pages", "pdf_too_many_pages", "pdf_page_too_large", "pdf_ocr_failed"):
            with self.assertRaises(RelayError) as ctx:
                pdftext.build_document_from_raw({"ok": False, "code": code, "detail": "synthetic"}, source_info)
            self.assertEqual(ctx.exception.code, code)

    def test_missing_extra_duplicate_or_out_of_order_pages_fail_whole_document(self):
        source_info = {"filename": "x.pdf", "sha256": SAMPLE_SHA, "bytes": len(SAMPLE_PDF_BYTES)}
        p1 = _make_raw_page(1, native_text="第一頁足夠長的測試內建文字內容超過二十字")
        p2 = _make_raw_page(2, native_text="第二頁足夠長的測試內建文字內容超過二十字")
        p3 = _make_raw_page(3, native_text="第三頁足夠長的測試內建文字內容超過二十字")

        # 缺頁：宣告 3 頁只回 2 頁
        raw_missing = _make_raw_output([p1, p2])
        raw_missing["page_count"] = 3
        with self.assertRaises(RelayError) as ctx:
            pdftext.build_document_from_raw(raw_missing, source_info)
        self.assertEqual(ctx.exception.code, "pdf_page_count_mismatch")

        # 重複頁碼：1, 1
        with self.assertRaises(RelayError) as ctx:
            pdftext.build_document_from_raw(_make_raw_output([p1, copy.deepcopy(p1)]), source_info)
        self.assertEqual(ctx.exception.code, "pdf_page_sequence_invalid")

        # 跳號：1, 3
        with self.assertRaises(RelayError) as ctx:
            pdftext.build_document_from_raw(_make_raw_output([p1, p3]), source_info)
        self.assertEqual(ctx.exception.code, "pdf_page_sequence_invalid")

        # 零頁
        raw_zero = _make_raw_output([])
        raw_zero["page_count"] = 0
        with self.assertRaises(RelayError) as ctx:
            pdftext.build_document_from_raw(raw_zero, source_info)
        self.assertEqual(ctx.exception.code, "pdf_zero_pages")

    def test_invalid_confidence_or_nan_rejected(self):
        source_info = {"filename": "x.pdf", "sha256": SAMPLE_SHA, "bytes": len(SAMPLE_PDF_BYTES)}
        bad_conf = _make_raw_output([_make_raw_page(1, native_text="text", ocr_lines=[("ocr", 1.5)])])
        with self.assertRaises(RelayError) as ctx:
            pdftext.build_document_from_raw(bad_conf, source_info)
        self.assertEqual(ctx.exception.code, "pdf_raw_invalid")

        with self.assertRaises(RelayError) as ctx:
            jsjson.loads('{"ok": true, "x": NaN}')
        self.assertEqual(ctx.exception.code, "json_constant")

    def test_non_macos_platform_rejected_cleanly(self):
        with mock.patch.object(pdftext.sys, "platform", "linux"):
            with self.assertRaises(RelayError) as ctx:
                pdftext.ensure_swift_binary()
            self.assertEqual(ctx.exception.code, "pdf_platform_unsupported")

    def test_extract_pdf_with_injected_runner_offline(self):
        with tempfile.TemporaryDirectory() as tmp:
            pdf = Path(tmp) / "fake_valid_header.pdf"
            pdf.write_bytes(SAMPLE_PDF_BYTES)

            def fake_runner(_path, **kwargs):
                p1_text = "測試科技 2026 Q4 法說會摘要：毛利率 45.8% 持平。"
                return _make_raw_output(
                    [
                        _make_raw_page(1, native_text=p1_text, ocr_lines=[(p1_text, 0.96)]),
                        _make_raw_page(2, native_text="", ocr_lines=[("附圖辨識文字 2026 營收成長 12%", 0.92)], embedded_image_count=1),
                    ],
                    dpi=kwargs["dpi"],
                )

            doc = pdftext.extract_pdf(pdf, dpi=200, runner=fake_runner)
            self.assertEqual(doc["schema"], pdftext.SCHEMA)
            self.assertEqual(doc["source"]["sha256"], SAMPLE_SHA)
            self.assertEqual(doc["page_count"], 2)
            self.assertEqual(doc["pages"][0]["text_source"], "text_layer")
            self.assertEqual(doc["pages"][1]["text_source"], "image_ocr")
            self.assertEqual(doc["summary"]["text_layer_pages"], 1)
            self.assertEqual(doc["summary"]["image_ocr_pages"], 1)

    def test_source_sha_mismatch_and_nonzero_exit_rejected(self):
        source_info = {"filename": "x.pdf", "sha256": SAMPLE_SHA, "bytes": len(SAMPLE_PDF_BYTES)}
        raw_swapped = _make_raw_output(
            [_make_raw_page(1, native_text="足夠長的測試內建文字內容超過二十字以上。")],
            source_sha256="b" * 64,
        )
        with self.assertRaises(RelayError) as ctx:
            pdftext.build_document_from_raw(raw_swapped, source_info)
        self.assertEqual(ctx.exception.code, "pdf_source_changed")

        # 缺必填欄位（non_white_pixels / embedded_image_count / dpi / vision_languages）應回 pdf_raw_invalid
        for drop_page_key in ("non_white_pixels", "embedded_image_count", "rotation"):
            raw_missing_page_field = _make_raw_output([_make_raw_page(1, native_text="text")])
            del raw_missing_page_field["pages"][0][drop_page_key]
            with self.assertRaises(RelayError) as ctx_p:
                pdftext.build_document_from_raw(raw_missing_page_field, source_info)
            self.assertEqual(ctx_p.exception.code, "pdf_raw_invalid")

        for drop_top_key in ("dpi", "vision_languages", "tool_version", "macos_version"):
            raw_missing_top = _make_raw_output([_make_raw_page(1, native_text="text")])
            del raw_missing_top[drop_top_key]
            with self.assertRaises(RelayError) as ctx_t:
                pdftext.build_document_from_raw(raw_missing_top, source_info)
            self.assertEqual(ctx_t.exception.code, "pdf_raw_invalid")

        raw_dpi_mismatch = _make_raw_output([_make_raw_page(1, native_text="text")], dpi=300)
        with self.assertRaises(RelayError) as ctx_dpi:
            pdftext.build_document_from_raw(raw_dpi_mismatch, source_info, dpi=200)
        self.assertEqual(ctx_dpi.exception.code, "pdf_raw_invalid")

        with tempfile.TemporaryDirectory() as tmp:
            pdf = Path(tmp) / "sample.pdf"
            pdf.write_bytes(SAMPLE_PDF_BYTES)
            fake_ok_json = jsjson.canonical(
                _make_raw_output([_make_raw_page(1, native_text="足夠長的測試內建文字內容超過二十字以上。")])
            ).encode("utf-8")
            with mock.patch.object(pdftext, "ensure_swift_binary", return_value=Path("/usr/bin/true")), \
                 mock.patch.object(pdftext, "run_subprocess_with_timeout", return_value=(1, fake_ok_json, b"err")):
                with self.assertRaises(RelayError) as ctx2:
                    pdftext.extract_pdf(pdf)
                self.assertEqual(ctx2.exception.code, "pdf_extractor_failed")

    def test_timeout_kills_entire_process_group_even_if_grandchild_ignores_sigterm(self):
        with tempfile.TemporaryDirectory() as tmp:
            pid_file = Path(tmp) / "child.pid"
            script = Path(tmp) / "spawn_child.py"
            # 孫行程刻意忽略 SIGTERM，驗證父行程結束後 _terminate_process_group 仍送 SIGKILL 清乾淨。
            script.write_text(
                "import os, signal, subprocess, sys, time\n"
                "p = subprocess.Popen([sys.executable, '-c', "
                "'import signal, time; signal.signal(signal.SIGTERM, signal.SIG_IGN); time.sleep(60)'])\n"
                f"open({str(pid_file)!r}, 'w').write(str(p.pid))\n"
                "time.sleep(60)\n",
                encoding="utf-8",
            )
            with self.assertRaises(RelayError) as ctx:
                pdftext.run_subprocess_with_timeout([sys.executable, str(script)], timeout_sec=0.8)
            self.assertEqual(ctx.exception.code, "pdf_timeout")

            child_pid = int(pid_file.read_text(encoding="utf-8").strip())
            alive = True
            for _ in range(30):
                try:
                    os.kill(child_pid, 0)
                    time.sleep(0.05)
                except ProcessLookupError:
                    alive = False
                    break
            if alive:
                with contextlib.suppress(OSError):
                    os.kill(child_pid, 9)
            self.assertFalse(alive, "逾時後忽略 SIGTERM 的孫行程仍殘留")


class CompareModeTests(unittest.TestCase):
    def _sample_doc(self, page_specs, *, macos_version="26.6.2", machine_note="mac-mini"):
        pages = [
            _make_raw_page(
                idx + 1,
                native_text=tl,
                ocr_lines=[(line, 0.91) for line in ocr.splitlines()] if ocr else (),
                embedded_image_count=img,
            )
            for idx, (tl, ocr, img) in enumerate(page_specs)
        ]
        raw = _make_raw_output(pages)
        raw["macos_version"] = macos_version
        raw["macos_build"] = machine_note
        return pdftext.build_document_from_raw(raw, {"filename": "deck.pdf", "sha256": SAMPLE_SHA, "bytes": len(SAMPLE_PDF_BYTES)})

    def test_identical_documents_report_zero_differences(self):
        specs = [
            ("測試科技 2026 Q4 法說會摘要，毛利率維持 45.8% 水準。", "", 0),
            ("", "圖表辨識：2026 年產能年增 20%\n未見異常波動", 1),
        ]
        left = self._sample_doc(specs, macos_version="15.4.1", machine_note="macbook")
        right = self._sample_doc(specs, macos_version="26.6.2", machine_note="mac-mini")
        cmp_res = pdftext.compare_documents(left, right)
        self.assertEqual(cmp_res["schema"], pdftext.COMPARE_SCHEMA)
        self.assertEqual(cmp_res["identical_pages_count"], 2)
        self.assertEqual(cmp_res["different_pages_count"], 0)
        self.assertEqual(cmp_res["identical_pages"], [1, 2])
        self.assertEqual(cmp_res["different_pages"], [])
        self.assertFalse(cmp_res["citations_provided"])
        self.assertNotIn("allow", cmp_res)
        self.assertNotIn("pass", cmp_res)
        self.assertNotIn("verdict", cmp_res)
        serialized = jsjson.canonical(cmp_res)
        self.assertNotIn("測試科技", serialized)
        self.assertNotIn("圖表辨識", serialized)

    def test_sha_and_page_count_mismatch_rejected(self):
        doc_a = self._sample_doc([("測試內建文字內容超過二十字以上供測試", "", 0)])
        doc_b = _build_doc(
            [_make_raw_page(1, native_text="測試內建文字內容超過二十字以上供測試")],
            pdf_bytes=b"%PDF-1.4\n2 0 obj\n<<>>\nendobj\n%%EOF\n",
        )
        with self.assertRaises(RelayError) as ctx:
            pdftext.compare_documents(doc_a, doc_b)
        self.assertEqual(ctx.exception.code, "compare_source_sha_mismatch")

        doc_c = self._sample_doc([
            ("第一頁內建文字內容超過二十字以上供測試", "", 0),
            ("第二頁內建文字內容超過二十字以上供測試", "", 0),
        ])
        with self.assertRaises(RelayError) as ctx:
            pdftext.compare_documents(doc_a, doc_c)
        self.assertEqual(ctx.exception.code, "compare_page_count_mismatch")

    def test_citations_split_and_digit_negation_condition_flags(self):
        left = self._sample_doc([
            ("第一頁相同內容超過二十個字元供測試使用。", "", 0),
            ("", "第 2 頁標題\n產能不會擴張\n備註：僅供參考", 1),
            ("", "第 3 頁標題\n若客戶延後拉貨\n頁尾附註文字", 1),
        ])
        right = self._sample_doc([
            ("第一頁相同內容超過二十個字元供測試使用。", "", 0),
            ("", "第 2 頁標題\n產能會擴張 15%\n備註：僅供參考", 1),
            ("", "第 3 頁標題\n若客戶延後拉貨\n頁尾附註文字改版", 1),
        ])
        cmp_res = pdftext.compare_documents(
            left,
            right,
            citations=[
                {"page_number": 2, "lines": [2]},
                {"page_number": 3, "line_start": 1, "line_end": 2},
            ],
        )
        self.assertTrue(cmp_res["citations_provided"])
        self.assertEqual(cmp_res["identical_pages_count"], 1)
        self.assertEqual(cmp_res["different_pages_count"], 2)
        self.assertEqual(cmp_res["cited_lines_different_count"], 1)
        self.assertEqual(cmp_res["other_lines_only_different_count"], 1)
        self.assertEqual(cmp_res["cited_lines_different_pages"], [2])
        self.assertEqual(cmp_res["other_lines_only_different_pages"], [3])
        self.assertEqual(cmp_res["pages_with_digits_in_diff"], [2])
        self.assertEqual(cmp_res["pages_with_negation_or_condition_in_diff"], [2])
        self.assertIn("不", cmp_res["matched_terms_in_diff"])
        serialized = jsjson.canonical(cmp_res)
        self.assertNotIn("產能", serialized)
        self.assertNotIn("頁尾附註", serialized)

    def test_all_negation_and_condition_terms_detected_across_both_sides(self):
        for term in pdftext.NEGATION_CONDITION_TERMS:
            left = self._sample_doc([("", f"標題行\n基準條件：{term}符合規定", 1)])
            right = self._sample_doc([("", "標題行\n基準條件：符合規定", 1)])
            cmp_res = pdftext.compare_documents(left, right)
            self.assertTrue(cmp_res["page_diffs"][0]["has_negation_or_condition"], f"未偵測詞：{term}")
            self.assertIn(term, cmp_res["matched_terms_in_diff"])

        # 全形數字也要偵測到
        left_num = self._sample_doc([("", "標題行\n成長百分之１２", 1)])
        right_num = self._sample_doc([("", "標題行\n成長百分之十", 1)])
        cmp_num = pdftext.compare_documents(left_num, right_num)
        self.assertEqual(cmp_num["has_digits_in_diff_count"], 1)

        # 沒有數字也沒有否定／條件詞的純文字差異
        left_plain = self._sample_doc([("", "標題行\n測試文字甲乙丙", 1)])
        right_plain = self._sample_doc([("", "標題行\n測試文字甲乙丁", 1)])
        cmp_plain = pdftext.compare_documents(left_plain, right_plain)
        self.assertEqual(cmp_plain["has_digits_in_diff_count"], 0)
        self.assertEqual(cmp_plain["has_negation_or_condition_in_diff_count"], 0)

    def test_citation_insertion_inside_cited_span_and_shifted_citation_mapping(self):
        # 引文兩行之間插入新行：引文受到影響
        left = self._sample_doc([("", "L1\nL2\nL3", 1)])
        right = self._sample_doc([("", "L1\nINSERTED\nL2\nL3", 1)])
        cmp_res = pdftext.compare_documents(left, right, citations=[{"page_number": 1, "line_start": 1, "line_end": 2}])
        self.assertEqual(cmp_res["cited_lines_different_pages"], [1])

        # 在引文之前插入一行：引文第 2 行「毛利率 45%」只是位移到第 3 行，沒有實質變動，
        # 且差異行只有「新行」，has_digits_in_diff_count 必須保持 0。
        left_shift = self._sample_doc([("", "標題\n毛利率 45%", 1)])
        right_shift = self._sample_doc([("", "新行\n標題\n毛利率 45%", 1)])
        cmp_no_cite = pdftext.compare_documents(left_shift, right_shift)
        cmp_with_cite = pdftext.compare_documents(left_shift, right_shift, citations=[{"page_number": 1, "lines": [2]}])
        self.assertEqual(cmp_no_cite["has_digits_in_diff_count"], 0)
        self.assertEqual(cmp_with_cite["has_digits_in_diff_count"], 0)
        self.assertEqual(cmp_with_cite["cited_lines_different_pages"], [])
        self.assertEqual(cmp_with_cite["other_lines_only_different_pages"], [1])
        self.assertEqual(cmp_with_cite["page_diffs"][0]["shifted_cited_lines"], {"2": 3})

        # 引文行號超出 left 頁行數（即使 right 頁有第 3 行）應明確拒收 compare_citation_invalid
        left_short = self._sample_doc([("", "A\nB", 1)])
        right_longer = self._sample_doc([("", "A\nB\n毛利率 45%", 1)])
        with self.assertRaises(RelayError) as ctx_left:
            pdftext.compare_documents(left_short, right_longer, citations=[{"page_number": 1, "lines": [3]}])
        self.assertEqual(ctx_left.exception.code, "compare_citation_invalid")

        # 引文行號超出頁行數應明確拒收
        with self.assertRaises(RelayError) as ctx:
            pdftext.compare_documents(left_shift, right_shift, citations=[{"page_number": 1, "lines": [999]}])
        self.assertEqual(ctx.exception.code, "compare_citation_invalid")

    def test_rule_version_mismatch_env_mismatches_and_tampered_fingerprint(self):
        doc_a = self._sample_doc([("測試內建文字內容超過二十字以上供測試", "OCR 不相關", 0)])
        doc_b = copy.deepcopy(doc_a)
        doc_b["rule_version"] = "pdftext-rule/v999"
        doc_b["document_fingerprint"] = jsjson.fingerprint({
            "schema": doc_b["schema"],
            "source_sha256": doc_b["source"]["sha256"],
            "page_count": doc_b["page_count"],
            "rule_version": doc_b["rule_version"],
            "page_fingerprints": [p["page_fingerprint"] for p in doc_b["pages"]],
        })
        with self.assertRaises(RelayError) as ctx:
            pdftext.compare_documents(doc_a, doc_b)
        self.assertEqual(ctx.exception.code, "compare_rule_version_mismatch")

        doc_diff_thresh = copy.deepcopy(doc_a)
        doc_diff_thresh["rule_thresholds"]["min_ocr_coverage_ratio"] = 0.99
        with self.assertRaises(RelayError) as ctx_th:
            pdftext.compare_documents(doc_a, doc_diff_thresh)
        self.assertEqual(ctx_th.exception.code, "compare_rule_version_mismatch")

        bad_env_doc = copy.deepcopy(doc_a)
        bad_env_doc["environment"] = "corrupt"
        with self.assertRaises(RelayError) as ctx_env:
            pdftext.validate_document(bad_env_doc)
        self.assertEqual(ctx_env.exception.code, "compare_schema_invalid")

        doc_dpi = self._sample_doc([("測試內建文字內容超過二十字以上供測試", "OCR 不相關", 0)])
        doc_dpi["environment"]["dpi"] = 300
        doc_dpi["environment"]["vision_languages"] = ["en-US"]
        cmp_env = pdftext.compare_documents(doc_a, doc_dpi)
        self.assertTrue(cmp_env["environment_mismatches"]["dpi_mismatch"])
        self.assertTrue(cmp_env["environment_mismatches"]["vision_languages_mismatch"])
        self.assertFalse(cmp_env["environment_mismatches"]["vision_revision_mismatch"])

        tampered = copy.deepcopy(doc_a)
        tampered["pages"][0]["image_ocr"]["sha256"] = "0" * 64
        with self.assertRaises(RelayError) as ctx2:
            pdftext.validate_document(tampered)
        self.assertEqual(ctx2.exception.code, "compare_schema_invalid")

    def test_parse_cite_arg_validation(self):
        self.assertEqual(pdftext.parse_cite_arg("3:5"), {"page_number": 3, "lines": [5]})
        self.assertEqual(pdftext.parse_cite_arg("2:4-7"), {"page_number": 2, "line_start": 4, "line_end": 7})
        for bad in ("bad", "0:1", "1:0", "1:5-3", "1:a"):
            with self.assertRaises(RelayError) as ctx:
                pdftext.parse_cite_arg(bad)
            self.assertEqual(ctx.exception.code, "compare_citation_invalid")


class CliTests(unittest.TestCase):
    def test_extract_default_does_not_print_original_text_and_writes_0600(self):
        secret_like_phrase = "機密合成測試原文九九八一"
        full_text = secret_like_phrase + "，超過二十個字元以上供測試使用。"
        doc = _build_doc([_make_raw_page(1, native_text=full_text, ocr_lines=[(full_text, 0.95)])])

        with tempfile.TemporaryDirectory() as tmp:
            pdf = Path(tmp) / "sample.pdf"
            pdf.write_bytes(SAMPLE_PDF_BYTES)
            out_json = Path(tmp) / "out.json"

            with mock.patch.object(pdftext, "extract_pdf", return_value=doc):
                buf = io.StringIO()
                with contextlib.redirect_stdout(buf):
                    rc = extract_text.main(["extract", "--pdf", str(pdf), "--out", str(out_json)])
            self.assertEqual(rc, 0)
            stdout_text = buf.getvalue()
            self.assertNotIn(secret_like_phrase, stdout_text)
            payload = json.loads(stdout_text)
            self.assertTrue(payload["ok"])
            self.assertEqual(payload["pages"][0]["text_source"], "text_layer")
            self.assertNotIn("page_text", payload["pages"][0])
            self.assertEqual(stat.S_IMODE(out_json.stat().st_mode), 0o600)
            saved = json.loads(out_json.read_text(encoding="utf-8"))
            self.assertIn(secret_like_phrase, saved["pages"][0]["page_text"])

            # 明示 --print-text 才會印出原文
            with mock.patch.object(pdftext, "extract_pdf", return_value=doc):
                buf2 = io.StringIO()
                with contextlib.redirect_stdout(buf2):
                    rc2 = extract_text.main(["extract", "--pdf", str(pdf), "--print-text"])
            self.assertEqual(rc2, 0)
            self.assertIn(secret_like_phrase, buf2.getvalue())

    def test_compare_cli_and_error_exit_code(self):
        doc_a = _build_doc([_make_raw_page(1, native_text="", ocr_lines=[("首行", 0.9), ("產能不擴張", 0.9)], embedded_image_count=1)])
        doc_b = _build_doc([_make_raw_page(1, native_text="", ocr_lines=[("首行", 0.9), ("產能擴張 10%", 0.9)], embedded_image_count=1)])

        with tempfile.TemporaryDirectory() as tmp:
            p_a = Path(tmp) / "a.json"
            p_b = Path(tmp) / "b.json"
            p_a.write_text(jsjson.pretty(doc_a), encoding="utf-8")
            p_b.write_text(jsjson.pretty(doc_b), encoding="utf-8")

            buf = io.StringIO()
            with contextlib.redirect_stdout(buf):
                rc = extract_text.main(["compare", "--left", str(p_a), "--right", str(p_b), "--cite", "1:2"])
            self.assertEqual(rc, 0)
            res = json.loads(buf.getvalue())
            self.assertEqual(res["cited_lines_different_pages"], [1])
            self.assertNotIn("產能", buf.getvalue())

            # 錯誤回傳固定代碼與 exit code 2
            err_buf = io.StringIO()
            with contextlib.redirect_stdout(err_buf):
                err_rc = extract_text.main(["extract", "--pdf", str(Path(tmp) / "missing.pdf")])
            self.assertEqual(err_rc, 2)
            err_obj = json.loads(err_buf.getvalue())
            self.assertFalse(err_obj["ok"])
            self.assertEqual(err_obj["code"], "pdf_not_found")

            # --out 不得覆蓋輸入 PDF（含大小寫不敏感檔系統同檔檢測），且輸出目錄不存在須事前拒收
            same_buf = io.StringIO()
            with contextlib.redirect_stdout(same_buf):
                same_rc = extract_text.main(["extract", "--pdf", str(p_a), "--out", str(p_a)])
            self.assertEqual(same_rc, 2)
            self.assertEqual(json.loads(same_buf.getvalue())["code"], "file_same_path")

            upper_p_a = Path(tmp) / "A.JSON"
            if upper_p_a.exists() and os.path.samefile(upper_p_a, p_a):
                case_buf = io.StringIO()
                with contextlib.redirect_stdout(case_buf):
                    case_rc = extract_text.main(["extract", "--pdf", str(p_a), "--out", str(upper_p_a)])
                self.assertEqual(case_rc, 2)
                self.assertEqual(json.loads(case_buf.getvalue())["code"], "file_same_path")

            missing_dir_buf = io.StringIO()
            with contextlib.redirect_stdout(missing_dir_buf):
                md_rc = extract_text.main(["extract", "--pdf", str(p_a), "--out", str(Path(tmp) / "no_such_dir" / "out.json")])
            self.assertEqual(md_rc, 2)
            self.assertEqual(json.loads(missing_dir_buf.getvalue())["code"], "output_dir_missing")


def _mac_only_test_count():
    return sum(1 for name in dir(MacOSPdfTextTests) if name.startswith("test_"))


@unittest.skipUnless(sys.platform == "darwin", "需要 macOS PDFKit 與 Vision，非 macOS 環境略過")
class MacOSPdfTextTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        if sys.platform != "darwin":
            return
        cls._tmpdir = tempfile.TemporaryDirectory()
        cls.work = Path(cls._tmpdir.name)
        cls.cache_dir = cls.work / "cache"
        cls.fixtures_dir = cls.work / "fixtures"
        cls.fixtures_dir.mkdir()

        maker_src = AREA / "pdftext" / "make_fixtures.swift"
        maker_bin = pdftext.ensure_swift_binary(
            source_path=maker_src,
            cache_dir=cls.cache_dir,
            binary_name="make-fixtures",
        )
        code, _out, err = pdftext.run_subprocess_with_timeout(
            [str(maker_bin), "--out-dir", str(cls.fixtures_dir)],
            timeout_sec=120.0,
        )
        if code != 0:
            raise RuntimeError(f"make_fixtures failed ({code}): {err.decode('utf-8', 'replace')}")

        # Python 產生之異常檔（依實際位元組位置計算 0 頁 xref、壞檔、假 PDF）
        zero_objs = [
            b"<< /Type /Catalog /Pages 2 0 R >>",
            b"<< /Type /Pages /Kids [] /Count 0 >>",
        ]
        zero_buf = bytearray(b"%PDF-1.4\n")
        zero_offs = [0]
        for idx, obj in enumerate(zero_objs, 1):
            zero_offs.append(len(zero_buf))
            zero_buf += f"{idx} 0 obj\n".encode("ascii") + obj + b"\nendobj\n"
        xref_off = len(zero_buf)
        zero_buf += f"xref\n0 {len(zero_objs) + 1}\n0000000000 65535 f \n".encode("ascii")
        for off in zero_offs[1:]:
            zero_buf += f"{off:010d} 00000 n \n".encode("ascii")
        zero_buf += (
            f"trailer\n<< /Size {len(zero_objs) + 1} /Root 1 0 R >>\n"
            f"startxref\n{xref_off}\n%%EOF\n"
        ).encode("ascii")
        (cls.fixtures_dir / "zero_pages.pdf").write_bytes(bytes(zero_buf))
        (cls.fixtures_dir / "corrupt.pdf").write_bytes(b"%PDF-1.4\n%corrupted-body-without-xref-or-catalog\n")
        (cls.fixtures_dir / "fake.pdf").write_bytes(b"<html><body>Not a real PDF</body></html>")

    @classmethod
    def tearDownClass(cls):
        if hasattr(cls, "_tmpdir"):
            cls._tmpdir.cleanup()

    def _extract(self, name):
        return pdftext.extract_pdf(self.fixtures_dir / name, cache_dir=self.cache_dir)

    def test_pure_text_pdf_on_macos(self):
        doc = self._extract("pure_text.pdf")
        self.assertEqual(doc["page_count"], 1)
        p = doc["pages"][0]
        self.assertEqual(p["page_kind"], "text_layer")
        self.assertEqual(p["text_source"], "text_layer")
        self.assertIn("45.8%", p["text_layer"]["text"])
        self.assertIn("45.8%", p["page_text"])
        self.assertGreater(p["image_ocr"]["non_ws_char_count"], 0)
        self.assertTrue(doc["environment"]["macos_version"])
        self.assertIsInstance(doc["environment"]["vision_revision"], int)

    def test_full_image_pdf_on_macos(self):
        doc = self._extract("full_image.pdf")
        self.assertEqual(doc["page_count"], 1)
        p = doc["pages"][0]
        self.assertEqual(p["page_kind"], "image_ocr")
        self.assertEqual(p["text_source"], "image_ocr")
        self.assertEqual(p["selection_reason"], "text_layer_empty_use_ocr")
        self.assertEqual(p["text_layer"]["non_ws_char_count"], 0)
        self.assertIn("18.5", p["page_text"])
        self.assertIn("240", p["page_text"])
        # 確認確實以指定 DPI 鋪滿畫布渲染，而非 72 DPI 置中縮小（x=48/612 ≈ 0.078）
        first_x = p["image_ocr"]["lines"][0]["bbox"]["x"]
        self.assertGreater(first_x, 0.05)
        self.assertLess(first_x, 0.14)

    def test_mixed_pdf_on_macos(self):
        doc = self._extract("mixed.pdf")
        self.assertEqual(doc["page_count"], 1)
        p = doc["pages"][0]
        self.assertEqual(p["page_kind"], "mixed")
        self.assertEqual(p["text_source"], "image_ocr")
        self.assertGreater(p["embedded_image_count"], 0)
        self.assertIn("資本支出", p["text_layer"]["text"])
        self.assertIn("30%", p["image_ocr"]["text"])
        self.assertIn("30%", p["page_text"])

    def test_blank_pdf_on_macos(self):
        doc = self._extract("blank.pdf")
        self.assertEqual(doc["page_count"], 1)
        p = doc["pages"][0]
        self.assertEqual(p["page_kind"], "blank")
        self.assertEqual(p["page_text"], "")

    def test_vertical_cjk_pdf_on_macos(self):
        doc = self._extract("vertical.pdf")
        self.assertEqual(doc["page_count"], 2)
        p1, p2 = doc["pages"]
        if p1["image_ocr"]["non_ws_char_count"] == 0:
            self.assertEqual(p1["page_kind"], "image_ocr")
            self.assertEqual(p1["text_source"], "image_ocr")
            self.assertEqual(p1["adopted_layer"], "text_layer")
            self.assertEqual(p1["selection_reason"], "text_layer_fragmented_ocr_empty")
            compact_p1 = "".join(p1["page_text"].split())
            for token in ("測試", "法說會", "毛利率"):
                self.assertIn(token, compact_p1)
        elif p1["selection_metrics"]["ocr_coverage_ratio"] < pdftext.MIN_OCR_COVERAGE_RATIO:
            self.assertEqual(p1["page_kind"], "image_ocr")
            self.assertEqual(p1["text_source"], "image_ocr")
            self.assertEqual(p1["adopted_layer"], "text_layer")
            self.assertEqual(p1["selection_reason"], "text_layer_fragmented_ocr_insufficient")
        else:
            self.assertEqual(p1["text_source"], "image_ocr")

        # 有內嵌圖的純直書影像頁：不論 Vision 是否讀得出字，皆不可標成 blank。
        self.assertEqual(p2["page_kind"], "image_ocr")
        self.assertEqual(p2["text_source"], "image_ocr")
        self.assertGreaterEqual(p2["embedded_image_count"], 1)
        self.assertEqual(p2["text_layer"]["non_ws_char_count"], 0)
        expected_p2_reason = "image_present_ocr_empty" if p2["image_ocr"]["non_ws_char_count"] == 0 else "text_layer_empty_use_ocr"
        self.assertEqual(p2["selection_reason"], expected_p2_reason)

    def test_zh_en_num_mixed_pdf_on_macos(self):
        doc = self._extract("zh_en_num.pdf")
        p = doc["pages"][0]
        self.assertEqual(p["text_source"], "text_layer")
        for token in ("2026H2", "25.4%", "USD", "1,280", "CoWoS-L", "53.2%", "97.5%", "800V"):
            self.assertIn(token, p["page_text"])

    def test_error_pdfs_on_macos(self):
        for filename, expected_code in (
            ("encrypted.pdf", "pdf_encrypted"),
            ("zero_pages.pdf", "pdf_zero_pages"),
            ("oversized.pdf", "pdf_page_too_large"),
            ("corrupt.pdf", "pdf_corrupt"),
            ("fake.pdf", "pdf_invalid_magic"),
        ):
            with self.assertRaises(RelayError) as ctx:
                self._extract(filename)
            self.assertEqual(ctx.exception.code, expected_code, f"filename={filename}")

    def test_three_consecutive_runs_fingerprint_determinism_on_macos(self):
        runs = [self._extract("determinism_combo.pdf") for _ in range(3)]
        fps = [r["document_fingerprint"] for r in runs]
        self.assertEqual(len(set(fps)), 1, f"連續 3 次輸出指紋不一致：{fps}")

        cmp_12 = pdftext.compare_documents(runs[0], runs[1])
        self.assertEqual(cmp_12["identical_pages_count"], runs[0]["page_count"])
        self.assertEqual(cmp_12["different_pages_count"], 0)

        # 合成對照變異（如兩台機器某一頁差一行含數字與否定詞，並同步更新該層與頁／文件指紋）
        perturbed = copy.deepcopy(runs[1])
        target_page = perturbed["pages"][1]
        new_text = target_page["page_text"] + "\n修正：不擴產 10%"
        target_page["page_text"] = new_text
        target_page["page_text_sha256"] = sha256(new_text)
        target_page["image_ocr"]["text"] = new_text
        target_page["image_ocr"]["sha256"] = sha256(new_text)
        target_page["page_fingerprint"] = jsjson.fingerprint({
            "page_number": target_page["page_number"],
            "page_kind": target_page["page_kind"],
            "text_source": target_page["text_source"],
            "adopted_layer": target_page["adopted_layer"],
            "selection_reason": target_page["selection_reason"],
            "page_text_sha256": target_page["page_text_sha256"],
            "text_layer_sha256": target_page["text_layer"]["sha256"],
            "image_ocr_sha256": target_page["image_ocr"]["sha256"],
        })
        perturbed["document_fingerprint"] = jsjson.fingerprint({
            "schema": perturbed["schema"],
            "source_sha256": perturbed["source"]["sha256"],
            "page_count": perturbed["page_count"],
            "rule_version": perturbed["rule_version"],
            "page_fingerprints": [pg["page_fingerprint"] for pg in perturbed["pages"]],
        })
        cmp_diff = pdftext.compare_documents(
            runs[0],
            perturbed,
            citations=[{"page_number": 2, "lines": [1]}],
        )
        self.assertEqual(cmp_diff["different_pages_count"], 1)
        self.assertEqual(cmp_diff["other_lines_only_different_pages"], [2])
        self.assertEqual(cmp_diff["pages_with_digits_in_diff"], [2])
        self.assertEqual(cmp_diff["pages_with_negation_or_condition_in_diff"], [2])


if sys.platform != "darwin":
    _SKIP_MSG = (
        f"[test_pdftext] 略過 macOS PDFKit/Vision 實機測試 {_mac_only_test_count()} 件"
        f"（目前平台：{sys.platform}）"
    )
    print(_SKIP_MSG, file=sys.stderr, flush=True)
