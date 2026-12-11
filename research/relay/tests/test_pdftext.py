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
    annotation_count=0,
    image_detection_uncertain=False,
    page_size_pt=(612.0, 792.0),
    render_size_px=(1700, 2200),
    rotation=0,
):
    if non_white_pixels is None:
        has_content = bool(native_text.strip() or ocr_lines or embedded_image_count > 0 or annotation_count > 0 or image_detection_uncertain)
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
        "image_detection_uncertain": image_detection_uncertain,
        "annotation_count": annotation_count,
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
        sel = pdftext.select_page_source(tl, ocr, embedded_image_count=0, non_white_pixels=1000)
        self.assertEqual(sel["page_kind"], "text_layer")
        self.assertEqual(sel["text_source"], "text_layer")
        self.assertEqual(sel["selection_reason"], "text_layer_sufficient")
        self.assertEqual(sel["page_text"], tl)

    def test_empty_text_layer_uses_image_ocr(self):
        ocr = "圖片辨識文字：2026 年營收預期成長 18.5%"
        sel = pdftext.select_page_source("   \n  ", ocr, embedded_image_count=1, non_white_pixels=1000)
        self.assertEqual(sel["page_kind"], "image_ocr")
        self.assertEqual(sel["text_source"], "image_ocr")
        self.assertEqual(sel["selection_reason"], "text_layer_empty_use_ocr")
        self.assertEqual(sel["page_text"], ocr)

    def test_short_text_layer_with_ocr_gain_and_short_title_plus_image(self):
        # 無內嵌圖且短內建字：OCR 多出 12 字（>= 6）改採 image_ocr
        tl = "簡報標題第 3 頁"  # 7 non-ws chars (< 20)
        ocr = "簡報標題第 3 頁\n補充說明共十二個字元整喔"
        sel_no_img = pdftext.select_page_source(tl, ocr, embedded_image_count=0, non_white_pixels=1000)
        self.assertEqual(sel_no_img["page_kind"], "image_ocr")
        self.assertEqual(sel_no_img["text_source"], "image_ocr")
        self.assertEqual(sel_no_img["selection_reason"], "text_layer_too_short_use_ocr")

        # 短標題＋內嵌圖片（OCR 多出 >= 6 字）：必須標為 mixed，text_source 取 image_ocr
        ocr_chart = "簡報標題第 3 頁\n毛利率 45%"
        sel_mixed = pdftext.select_page_source(tl, ocr_chart, embedded_image_count=1, non_white_pixels=1000)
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
        tl = "\ufffd\ufffd\ufffd\ufffd\ufffd\ufffd正常字測試用"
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
        sel = pdftext.select_page_source(tl, ocr, embedded_image_count=1, non_white_pixels=1000)
        self.assertEqual(sel["page_kind"], "mixed")
        self.assertEqual(sel["text_source"], "image_ocr")
        self.assertEqual(sel["selection_reason"], "mixed_text_and_image_ocr")
        self.assertEqual(sel["page_text"], ocr)

    def test_mixed_page_with_vector_outlined_text_marks_mixed_and_uses_image_ocr(self):
        tl = "上半部內建文字：2026 年第三季營收表現穩定，毛利率維持在水準以上。"
        ocr = tl + "\n轉曲向量圖文字：出貨量年增百分之二十五點四，營業利益率提升"
        sel = pdftext.select_page_source(tl, ocr, embedded_image_count=0, non_white_pixels=1000)
        self.assertEqual(sel["page_kind"], "mixed")
        self.assertEqual(sel["text_source"], "image_ocr")
        self.assertEqual(sel["selection_reason"], "mixed_text_and_vector_ocr")
        self.assertEqual(sel["page_text"], ocr)

    def test_two_column_reading_order_permutation_without_numbers_stays_text_layer(self):
        col1 = "左欄內容：第一季營收成長百分之十，產能利用率達九成。"
        col2 = "右欄內容：第二季訂單能見度高，毛利率維持四成五以上。"
        tl = col1 + "\n" + col2
        ocr = col2 + "\n" + col1
        sel = pdftext.select_page_source(tl, ocr, embedded_image_count=0, non_white_pixels=1000)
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

        # 只有註解的頁不可標成 blank
        sel_annot = pdftext.select_page_source("", "", embedded_image_count=0, non_white_pixels=0, annotation_count=1)
        self.assertNotEqual(sel_annot["page_kind"], "blank")
        self.assertEqual(sel_annot["text_source"], "image_ocr")
        self.assertIn("annotations_present", sel_annot["metrics"]["suspect_signals"])

    def test_fragmented_vertical_text_layer_rule(self):
        tl = "\n".join(list("營收入年增測試公司法說會報告毛利率預估四成"))
        ocr = "測試公司法說會報告\n毛利率預估四成，營收年增"
        sel_use_ocr = pdftext.select_page_source(tl, ocr, embedded_image_count=0, non_white_pixels=1000)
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

        # 無內嵌圖＋直書 120 字＋向量轉曲圖文字 25 字（>= 6 字）：須標 mixed / image_ocr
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

    def test_b1_three_counterexamples_m1_m2_m4_and_ordered_numbers(self):
        # B1 反例 1：內建文字 100 字中有 15 個 U+FFFD 數字亂碼（剛好 0.15），OCR 讀出正確數字
        tl_b1_1 = ("測試財報內文維持穩定產能利用率達標資本支出計畫說明共八十五個字元無數字" + "甲" * 45)
        tl_b1_1 = tl_b1_1[:85] + ("\ufffd" * 15)
        ocr_b1_1 = tl_b1_1[:85] + "2026毛利率45.8%共計"
        sel1 = pdftext.select_page_source(tl_b1_1, ocr_b1_1, embedded_image_count=0, non_white_pixels=1000)
        self.assertNotEqual(sel1["page_kind"], "text_layer")
        self.assertEqual(sel1["text_source"], "image_ocr")
        self.assertIn("text_layer_garbled", sel1["metrics"]["suspect_signals"])
        self.assertIn("numbers_mismatch", sel1["metrics"]["suspect_signals"])

        # B1 反例 2：內建文字 200 字，另有 40 字轉曲圖表文字（無內嵌圖，0.167 < 舊門檻 0.20）
        tl_b1_2 = "測試科技公司法說會正式營運報告內容說明維持穩健成長態勢產能利用率高檔運作良率穩定" * 5  # ~200 chars
        ocr_b1_2 = tl_b1_2 + "\n轉曲圖表新增說明：先進封裝產能明年大幅擴充並新增產線合計四十個字元整喔"
        sel2 = pdftext.select_page_source(tl_b1_2, ocr_b1_2, embedded_image_count=0, non_white_pixels=1000)
        self.assertEqual(sel2["page_kind"], "mixed")
        self.assertEqual(sel2["text_source"], "image_ocr")
        self.assertIn("ocr_surplus", sel2["metrics"]["suspect_signals"])

        # B1 反例 3：內建文字 24 字，OCR 讀到 14 個完全不同的字（覆蓋率 0.58 >= 0.50）
        tl_b1_3 = "甲方公司第一季營運穩健成長毛利率表現符合預期"  # 22-24 chars
        ocr_b1_3 = "子丑寅卯辰巳午未申酉戌亥戊己"  # 14 totally different chars
        sel3 = pdftext.select_page_source(tl_b1_3, ocr_b1_3, embedded_image_count=0, non_white_pixels=1000)
        self.assertNotEqual(sel3["page_kind"], "text_layer")
        self.assertEqual(sel3["text_source"], "image_ocr")
        self.assertIn("ocr_surplus", sel3["metrics"]["suspect_signals"])
        self.assertIn("ocr_corroboration_insufficient", sel3["metrics"]["suspect_signals"])

        # 數字對調（45.8% vs 54.8%）、負號、百分比、NFKC 雙向比對
        base_tl = "測試科技股份有限公司二零二六年營業毛利率維持 45.8%，營益率為 -12.3%。"
        swap_ocr = "測試科技股份有限公司二零二六年營業毛利率維持 54.8%，營益率為 -12.3%。"
        sel_swap = pdftext.select_page_source(base_tl, swap_ocr, embedded_image_count=0, non_white_pixels=1000)
        self.assertEqual(sel_swap["text_source"], "image_ocr")
        self.assertIn("numbers_mismatch", sel_swap["metrics"]["suspect_signals"])

        # 少負號或少百分比（兩個方向皆須抓出）
        no_minus_ocr = "測試科技股份有限公司二零二六年營業毛利率維持 45.8%，營益率為 12.3%。"
        self.assertEqual(pdftext.select_page_source(base_tl, no_minus_ocr, non_white_pixels=1000)["text_source"], "image_ocr")
        no_pct_ocr = "測試科技股份有限公司二零二六年營業毛利率維持 45.8，營益率為 -12.3。"
        self.assertEqual(pdftext.select_page_source(base_tl, no_pct_ocr, non_white_pixels=1000)["text_source"], "image_ocr")
        extra_num_ocr = base_tl + " 9"
        self.assertEqual(pdftext.select_page_source(base_tl, extra_num_ocr, non_white_pixels=1000)["text_source"], "image_ocr")
        # NFKC 全形數字／減號 U+2212 與 ASCII 對等時應通過互相印證
        fullwidth_ocr = "測試科技股份有限公司二零二六年營業毛利率維持 ４５．８％，營益率為 \u221212.3%。"
        sel_nfkc = pdftext.select_page_source(base_tl, fullwidth_ocr, non_white_pixels=1000)
        self.assertEqual(sel_nfkc["page_kind"], "text_layer")
        self.assertEqual(sel_nfkc["text_source"], "text_layer")

        # M1：non_white_pixels 必填（未傳 raise TypeError），有文字但全白標 image_ocr
        with self.assertRaises(TypeError):
            pdftext.select_page_source(base_tl, base_tl)
        sel_m1 = pdftext.select_page_source(base_tl, base_tl, non_white_pixels=0)
        self.assertEqual(sel_m1["text_source"], "image_ocr")
        self.assertNotEqual(sel_m1["page_kind"], "text_layer")
        self.assertIn("visual_blank_with_content", sel_m1["metrics"]["suspect_signals"])

        # M2：OCR 含 1 個或 14 個 U+FFFD 必須進 signals 與 suspect_signals，不可覆寫乾淨內建字
        clean_20 = "甲乙丙丁戊己庚辛壬癸子丑寅卯辰巳午未申酉"
        sel_m2_one = pdftext.select_page_source(clean_20, clean_20 + "\ufffd", non_white_pixels=1000)
        self.assertTrue(sel_m2_one["metrics"]["signals"]["image_ocr_garbled"])
        self.assertIn("image_ocr_garbled", sel_m2_one["metrics"]["suspect_signals"])
        self.assertEqual(sel_m2_one["text_source"], "image_ocr")
        self.assertEqual(sel_m2_one["adopted_layer"], "text_layer")

        sel_m2_14 = pdftext.select_page_source(clean_20, "\ufffd" * 14 + "測試文字內容", non_white_pixels=1000)
        self.assertIn("image_ocr_garbled", sel_m2_14["metrics"]["suspect_signals"])
        self.assertEqual(sel_m2_14["text_source"], "image_ocr")
        self.assertEqual(sel_m2_14["adopted_layer"], "text_layer")

        # M4：image_detection_uncertain=True 即使 embedded_image_count=0 也當作有圖、標 image_ocr
        sel_m4 = pdftext.select_page_source(clean_20, clean_20, embedded_image_count=0, non_white_pixels=1000, image_detection_uncertain=True)
        self.assertEqual(sel_m4["page_kind"], "mixed")
        self.assertEqual(sel_m4["text_source"], "image_ocr")
        self.assertIn("image_detection_uncertain", sel_m4["metrics"]["suspect_signals"])
        self.assertIn("embedded_image_present", sel_m4["metrics"]["suspect_signals"])

    def test_all_thresholds_exact_boundary_and_off_by_one(self):
        # 1. MIN_TEXT_LAYER_NON_WS_CHARS (20 vs 19)
        s20 = "甲乙丙丁戊己庚辛壬癸子丑寅卯辰巳午未申酉"
        s19 = s20[:19]
        self.assertEqual(pdftext.select_page_source(s20, s20, non_white_pixels=1000)["text_source"], "text_layer")
        sel19 = pdftext.select_page_source(s19, s19, non_white_pixels=1000)
        self.assertEqual(sel19["text_source"], "image_ocr")
        self.assertIn("text_layer_short", sel19["metrics"]["suspect_signals"])

        # 2. MAX_GARBLED_CHARS (0 vs 1, 內建與 OCR 各測一次)
        sel_tl1 = pdftext.select_page_source(s20 + "\ufffd", s20, non_white_pixels=1000)
        self.assertEqual(sel_tl1["text_source"], "image_ocr")
        self.assertIn("text_layer_garbled", sel_tl1["metrics"]["suspect_signals"])

        # 3. MIXED_OCR_ONLY_CHARS (5 vs 6, 無內嵌圖)
        sel_sur5 = pdftext.select_page_source(s20, s20 + "一二三四五", non_white_pixels=1000)
        self.assertEqual(sel_sur5["text_source"], "text_layer")
        sel_sur6 = pdftext.select_page_source(s20, s20 + "一二三四五六", non_white_pixels=1000)
        self.assertEqual(sel_sur6["text_source"], "image_ocr")
        self.assertEqual(sel_sur6["page_kind"], "mixed")
        self.assertIn("ocr_surplus", sel_sur6["metrics"]["suspect_signals"])

        # 4. MIN_LINES_FOR_FRAGMENTED_CHECK (7 vs 8 單字行) & MAX_SINGLE_CHAR_LINE_RATIO (0.70 vs 0.80)
        # 7 行（3 字行 + 4 單字行不夠 8 行，含兩長行湊滿 20 字）
        tl_7lines = "\n".join(["甲乙丙丁戊己庚辛", "壬癸子丑寅卯辰巳"] + list("甲乙丙丁戊"))  # 7 lines, 5/7=0.714 > 0.70 但 lines=7 < 8
        ocr_7lines = tl_7lines
        self.assertEqual(pdftext.select_page_source(tl_7lines, ocr_7lines, non_white_pixels=1000)["text_source"], "text_layer")
        tl_8lines = "\n".join(["甲乙丙丁戊己庚辛壬癸子丑"] + list("一二三四五六七"))  # 8 lines, 7/8=0.875 > 0.70
        sel_8lines = pdftext.select_page_source(tl_8lines, "甲乙丙丁戊己庚辛壬癸子丑一二三四五六七", non_white_pixels=1000)
        self.assertEqual(sel_8lines["text_source"], "image_ocr")
        self.assertIn("text_layer_fragmented", sel_8lines["metrics"]["suspect_signals"])

        # 剛好 10 行 7/10=0.70 (乾淨) vs 8/10=0.80 (疑慮)
        tl_ratio_70 = "\n".join(["甲乙丙丁戊己庚辛", "壬癸子丑寅卯", "辰巳午未"] + list("一二三四五六七"))  # 7/10=0.70
        self.assertEqual(pdftext.select_page_source(tl_ratio_70, tl_ratio_70, non_white_pixels=1000)["text_source"], "text_layer")
        tl_ratio_80 = "\n".join(["甲乙丙丁戊己庚辛壬癸", "子丑寅卯辰巳午未"] + list("一二三四五六七八"))  # 8/10=0.80
        sel_ratio_80 = pdftext.select_page_source(tl_ratio_80, tl_ratio_80.replace("\n", ""), non_white_pixels=1000)
        self.assertEqual(sel_ratio_80["text_source"], "image_ocr")
        self.assertIn("text_layer_fragmented", sel_ratio_80["metrics"]["suspect_signals"])

        # 5. MIN_OCR_COVERAGE_RATIO (10/20=0.50 vs 9/20=0.45)
        sel_cov45 = pdftext.select_page_source(s20, s20[:9], non_white_pixels=1000)
        self.assertIn("ocr_coverage_insufficient", sel_cov45["metrics"]["suspect_signals"])
        sel_cov50 = pdftext.select_page_source(s20, s20[:10], non_white_pixels=1000)
        self.assertNotIn("ocr_coverage_insufficient", sel_cov50["metrics"]["suspect_signals"])

        # 6. MIN_OCR_CORROBORATION_RATIO (0.70 vs 0.69 on 100 chars, coverage=0.69 >= 0.50, surplus=0)
        tl_100 = "甲" * 100
        sel_corr69 = pdftext.select_page_source(tl_100, "甲" * 69, non_white_pixels=1000)
        self.assertEqual(sel_corr69["text_source"], "image_ocr")
        self.assertIn("ocr_corroboration_insufficient", sel_corr69["metrics"]["suspect_signals"])
        sel_corr70 = pdftext.select_page_source(tl_100, "甲" * 70, non_white_pixels=1000)
        self.assertEqual(sel_corr70["text_source"], "text_layer")

    def test_exhaustive_signal_combinations_invariants(self):
        # 獨立標籤決定預期結果（不讀取程式 signals，亦不跳過任何「有文字但全白」組合）：
        # 1) 只有真正全部訊號乾淨且雙層數字/文字互相印證的 1 組才標 text_layer；
        # 2) 只有全部皆空/零的 1 組才標 blank；
        # 3) 其餘所有疑慮／矛盾組合絕不會得到 text_source=="text_layer" 或 page_kind=="text_layer"；
        # 4) 任何組合都不會丟失 text_layer 或 image_ocr 兩份文字。
        clean_458 = "測試股份有限公司二零二六年法說會報告毛利率維持 45.8% 產能利用率達九成以上"
        clean_548 = "測試股份有限公司二零二六年法說會報告毛利率維持 54.8% 產能利用率達九成以上"
        garbled_458 = "\ufffd" + clean_458
        frag_clean = "\n".join(list("測試公司法說會報告毛利率維持高檔水準"))  # 18 lines, 1 char/line
        unrelated_40 = "子丑寅卯辰巳午未申酉戌亥戊己庚辛壬癸一二三四五六七八九十甲乙丙丁上下左右前後"

        tl_variants = [
            ("empty", ""),
            ("short", "封面短標題"),
            ("short_garbled", "\ufffd封面短"),
            ("clean_458", clean_458),
            ("clean_1garbled", garbled_458),
            ("frag_clean", frag_clean),
        ]
        ocr_variants = [
            ("empty", ()),
            ("tiny", [("3", 0.9)]),
            ("match_clean_458", [(clean_458, 0.9)]),
            ("swap_num_548", [(clean_548, 0.9)]),
            ("ocr_1garbled", [(garbled_458, 0.9)]),
            ("surplus_7", [(clean_458 + "\n附圖營收成長佳", 0.9)]),
            ("low_corrob", [(unrelated_40, 0.9)]),
            ("frag_ocr", [(ch, 0.9) for ch in "測試公司法說會報告毛利率維持高檔水準"]),
        ]

        checked = 0
        blank_count = 0
        clean_tl_count = 0
        visual_blank_contradiction_count = 0

        for (tl_tag, tl_text), (ocr_tag, ocr_lines), img_cnt, non_white, annot_cnt, img_uncertain in itertools.product(
            tl_variants,
            ocr_variants,
            (0, 1),
            (0, 1000),
            (0, 1),
            (False, True),
        ):
            ocr_text = "\n".join(t for t, _ in ocr_lines)
            doc = _build_doc([
                _make_raw_page(
                    1,
                    native_text=tl_text,
                    ocr_lines=ocr_lines,
                    embedded_image_count=img_cnt,
                    non_white_pixels=non_white,
                    annotation_count=annot_cnt,
                    image_detection_uncertain=img_uncertain,
                )
            ])
            pdftext.validate_document(doc)
            page = doc["pages"][0]
            suspect = page["selection_metrics"]["suspect_signals"]

            # 不變數 2：任何組合都完整保留 text_layer 與 image_ocr 兩份文字
            self.assertEqual(page["text_layer"]["text"], tl_text)
            self.assertEqual(page["image_ocr"]["text"], ocr_text)

            # 完全由測試標籤獨立決定的預期結果（零依賴實作 signals）
            oracle_blank = (
                tl_tag == "empty"
                and ocr_tag == "empty"
                and img_cnt == 0
                and non_white == 0
                and annot_cnt == 0
                and (not img_uncertain)
            )
            oracle_clean_tl = (
                tl_tag == "clean_458"
                and ocr_tag == "match_clean_458"
                and img_cnt == 0
                and non_white > 0
                and annot_cnt == 0
                and (not img_uncertain)
            )

            if oracle_blank:
                blank_count += 1
                self.assertEqual(page["page_kind"], "blank")
                self.assertEqual(page["text_source"], "text_layer")
                self.assertEqual(suspect, [])
            elif oracle_clean_tl:
                clean_tl_count += 1
                self.assertEqual(page["page_kind"], "text_layer")
                self.assertEqual(page["text_source"], "text_layer")
                self.assertEqual(page["adopted_layer"], "text_layer")
                self.assertEqual(suspect, [])
            else:
                self.assertTrue(len(suspect) > 0, f"missing suspect for {(tl_tag, ocr_tag, img_cnt, non_white, annot_cnt, img_uncertain)}")
                self.assertEqual(page["text_source"], "image_ocr")
                self.assertIn(page["page_kind"], ("mixed", "image_ocr"))
                self.assertNotEqual(page["page_kind"], "text_layer")
                self.assertNotEqual(page["page_kind"], "blank")
                if non_white == 0 and (tl_tag != "empty" or ocr_tag != "empty" or img_cnt > 0 or annot_cnt > 0 or img_uncertain):
                    visual_blank_contradiction_count += 1
                    self.assertIn("visual_blank_with_content", suspect)

            checked += 1

        self.assertEqual(checked, 6 * 8 * 2 * 2 * 2 * 2)
        self.assertEqual(blank_count, 1)
        self.assertEqual(clean_tl_count, 1)
        self.assertGreater(visual_blank_contradiction_count, 300)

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

        # 缺必填欄位（non_white_pixels / embedded_image_count / annotation_count / image_detection_uncertain / rotation）應回 pdf_raw_invalid
        for drop_page_key in (
            "non_white_pixels",
            "embedded_image_count",
            "annotation_count",
            "image_detection_uncertain",
            "rotation",
        ):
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

        # page_kind 與 text_source／adopted_layer 不合或竄改 selection_metrics 均應拒收
        for bad_kind, bad_source, bad_adopted in (
            ("image_ocr", "text_layer", "image_ocr"),
            ("blank", "image_ocr", "text_layer"),
            ("text_layer", "image_ocr", "text_layer"),
            ("mixed", "text_layer", "text_layer"),
        ):
            mismatch_doc = copy.deepcopy(doc_a)
            p0 = mismatch_doc["pages"][0]
            p0["page_kind"] = bad_kind
            p0["text_source"] = bad_source
            p0["adopted_layer"] = bad_adopted
            with self.assertRaises(RelayError) as ctx_inv:
                pdftext.validate_document(mismatch_doc)
            self.assertEqual(ctx_inv.exception.code, "compare_schema_invalid")

        tampered_metrics = copy.deepcopy(doc_a)
        tampered_metrics["pages"][0]["selection_metrics"]["suspect_signals"].append("forged")
        with self.assertRaises(RelayError) as ctx_met:
            pdftext.validate_document(tampered_metrics)
        self.assertEqual(ctx_met.exception.code, "compare_schema_invalid")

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


def _build_raw_pdf(objects):
    buf = bytearray(b"%PDF-1.4\n")
    offs = [0]
    for idx, obj in enumerate(objects, 1):
        offs.append(len(buf))
        buf += f"{idx} 0 obj\n".encode("ascii") + obj + b"\nendobj\n"
    xref_off = len(buf)
    buf += f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode("ascii")
    for off in offs[1:]:
        buf += f"{off:010d} 00000 n \n".encode("ascii")
    buf += (
        f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\n"
        f"startxref\n{xref_off}\n%%EOF\n"
    ).encode("ascii")
    return bytes(buf)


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

        # Python 產生之異常檔與特殊影像測試檔（0 頁 xref、壞檔、假 PDF、inline/pattern/深層巢狀圖片）
        (cls.fixtures_dir / "zero_pages.pdf").write_bytes(_build_raw_pdf([
            b"<< /Type /Catalog /Pages 2 0 R >>",
            b"<< /Type /Pages /Kids [] /Count 0 >>",
        ]))
        (cls.fixtures_dir / "corrupt.pdf").write_bytes(b"%PDF-1.4\n%corrupted-body-without-xref-or-catalog\n")
        (cls.fixtures_dir / "fake.pdf").write_bytes(b"<html><body>Not a real PDF</body></html>")

        # 含足夠長英文文字 + inline image (BI ... ID ... EI)
        inline_stream = (
            b"BT /F1 16 Tf 48 700 Td (Testing synthetic inline image detection 2026 Q4) Tj ET\n"
            b"q 80 0 0 80 72 520 cm BI /W 2 /H 2 /BPC 8 /CS /G ID \x00\xff\xff\x00 EI Q\n"
        )
        (cls.fixtures_dir / "inline_image.pdf").write_bytes(_build_raw_pdf([
            b"<< /Type /Catalog /Pages 2 0 R >>",
            b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
            b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
            b"<< /Length %d >>\nstream\n%b\nendstream" % (len(inline_stream), inline_stream),
            b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        ]))

        # 含足夠長英文文字 + Pattern (PatternType 1 Tiling) 內含 Image XObject
        pat_page_stream = (
            b"BT /F1 16 Tf 48 700 Td (Testing synthetic tiling pattern image detection 2026) Tj ET\n"
            b"q /Pattern cs /P1 scn 72 520 80 80 re f Q\n"
        )
        pat_stream = b"q 20 0 0 20 0 0 cm /Im1 Do Q\n"
        (cls.fixtures_dir / "pattern_image.pdf").write_bytes(_build_raw_pdf([
            b"<< /Type /Catalog /Pages 2 0 R >>",
            b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
            b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> /Pattern << /P1 6 0 R >> >> /Contents 4 0 R >>",
            b"<< /Length %d >>\nstream\n%b\nendstream" % (len(pat_page_stream), pat_page_stream),
            b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
            (
                b"<< /Type /Pattern /PatternType 1 /PaintType 1 /TilingType 1 "
                b"/BBox [0 0 20 20] /XStep 20 /YStep 20 "
                b"/Resources << /XObject << /Im1 7 0 R >> >> "
                b"/Length %d >>\nstream\n%b\nendstream" % (len(pat_stream), pat_stream)
            ),
            b"<< /Type /XObject /Subtype /Image /Width 2 /Height 2 /BitsPerComponent 8 /ColorSpace /DeviceGray /Length 4 >>\nstream\n\x00\xff\xff\x00\nendstream",
        ]))

        # 巢狀 Form XObject 超過 8 層（共 10 層）且不含可見影像：必須觸發 image_detection_uncertain=True（不可回 0）
        nested_objs = [
            b"<< /Type /Catalog /Pages 2 0 R >>",
            b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
            b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> /XObject << /Fm0 6 0 R >> >> /Contents 4 0 R >>",
            (
                b"<< /Length %d >>\nstream\n%b\nendstream"
                % (
                    len(b"BT /F1 16 Tf 48 700 Td (Testing deep nested form XObject fallback check 2026) Tj ET\n/Fm0 Do\n"),
                    b"BT /F1 16 Tf 48 700 Td (Testing deep nested form XObject fallback check 2026) Tj ET\n/Fm0 Do\n",
                )
            ),
            b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        ]
        # Obj 6..15: 10 nested Form XObjects
        for idx in range(10):
            obj_num = 6 + idx
            if idx < 9:
                next_ref = f"/Fm{idx + 1} {obj_num + 1} 0 R".encode("ascii")
                body = f"/Fm{idx + 1} Do\n".encode("ascii")
                nested_objs.append(
                    b"<< /Type /XObject /Subtype /Form /BBox [0 0 100 100] /Resources << /XObject << "
                    + next_ref
                    + b" >> >> /Length %d >>\nstream\n%b\nendstream" % (len(body), body)
                )
            else:
                body = b""
                nested_objs.append(
                    b"<< /Type /XObject /Subtype /Form /BBox [0 0 100 100] /Length 0 >>\nstream\n\nendstream"
                )
        (cls.fixtures_dir / "deep_nested_form.pdf").write_bytes(_build_raw_pdf(nested_objs))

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

    def test_inline_pattern_deep_nested_and_annotation_pdfs_on_macos(self):
        # M4：inline image
        doc_inline = self._extract("inline_image.pdf")
        p_in = doc_inline["pages"][0]
        self.assertGreaterEqual(p_in["embedded_image_count"], 1)
        self.assertEqual(p_in["text_source"], "image_ocr")
        self.assertIn("embedded_image_present", p_in["selection_metrics"]["suspect_signals"])

        # M4：Pattern (PatternType 1 Tiling) 內嵌圖
        doc_pat = self._extract("pattern_image.pdf")
        p_pat = doc_pat["pages"][0]
        self.assertGreaterEqual(p_pat["embedded_image_count"], 1)
        self.assertEqual(p_pat["text_source"], "image_ocr")
        self.assertIn("embedded_image_present", p_pat["selection_metrics"]["suspect_signals"])

        # M4：Form 巢狀超過 8 層必須回報 image_detection_uncertain=True 且當作有圖，不可回 0
        doc_deep = self._extract("deep_nested_form.pdf")
        p_deep = doc_deep["pages"][0]
        self.assertTrue(p_deep["image_detection_uncertain"])
        self.assertGreaterEqual(p_deep["embedded_image_count"], 1)
        self.assertEqual(p_deep["text_source"], "image_ocr")
        self.assertIn("image_detection_uncertain", p_deep["selection_metrics"]["suspect_signals"])

        # m1：只有註解的頁不可標成 blank，且應納入視覺像素與 OCR
        doc_annot = self._extract("annotation_only.pdf")
        p_ann = doc_annot["pages"][0]
        self.assertGreaterEqual(p_ann["annotation_count"], 1)
        self.assertNotEqual(p_ann["page_kind"], "blank")
        self.assertEqual(p_ann["text_source"], "image_ocr")
        self.assertGreater(p_ann["selection_metrics"]["non_white_pixels"], 0)
        self.assertIn("45.8%", p_ann["image_ocr"]["text"])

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
            "selection_metrics": target_page["selection_metrics"],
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
