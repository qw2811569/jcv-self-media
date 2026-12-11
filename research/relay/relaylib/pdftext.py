"""PDF 取字與圖片辨識（macOS PDFKit + Vision），每頁保留雙份並標明來源。

只使用 Python 標準函式庫與既有共用模組，不呼叫模型、不連網。
"""

from __future__ import annotations

from collections import Counter
import contextlib
import difflib
import os
from pathlib import Path
import platform
import re
import shutil
import signal
import stat
import subprocess
import sys
import tempfile
import unicodedata

from . import jsjson
from .common import RelayError, sha256, well_formed, write_atomic

SCHEMA = "relay-pdftext/v1"
COMPARE_SCHEMA = "relay-pdftext-compare/v1"
RULE_VERSION = "pdftext-rule/v2"
PYTHON_MODULE_VERSION = "relay-pdftext-py/1.1.0"

# 固定規則門檻常數（不得依個別公司調整）
MIN_TEXT_LAYER_NON_WS_CHARS = 20
MAX_GARBLED_CHARS = 0
MIXED_OCR_ONLY_CHARS = 6
MIN_LINES_FOR_FRAGMENTED_CHECK = 8
MAX_SINGLE_CHAR_LINE_RATIO = 0.70
MIN_OCR_COVERAGE_RATIO = 0.50
MIN_OCR_CORROBORATION_RATIO = 0.70

NUMBER_TOKEN_RE = re.compile(
    r"(?:(?<!\d)-)?(?:(?:\d{1,3}(?:,\d{3})+(?!\d)|\d+)(?:\.\d+)?|\.\d+)%?"
)

DEFAULT_DPI = 200
MIN_DPI = 72
MAX_DPI = 600
MAX_PDF_BYTES = 50 * 1024 * 1024
MAX_PAGES = 300
MAX_PAGE_DIM_PT = 2500.0
MAX_RENDER_PIXELS = 25_000_000
DEFAULT_TIMEOUT_SEC = 120.0
DEFAULT_LANGUAGES = ("zh-Hant", "en-US")

HEX64 = re.compile(r"[a-f0-9]{64}\Z")
TEXT_SOURCES = ("text_layer", "image_ocr")
PAGE_KINDS = ("text_layer", "image_ocr", "mixed", "blank")
CONFIDENCE_NOTE = "僅供記錄，不作為通過或採用依據"

NEGATION_CONDITION_TERMS = ("不", "未", "非", "若", "如", "除", "僅")
DIGIT_RE = re.compile(r"[0-9０-９]")
DECISION_POLICY_NOTE = (
    "本比對只報件數與位置，不做放行決定；"
    "放寬規則須本人裁定，目前任何一處不同一律退回未知。"
)

_SWIFT_DIR = Path(__file__).resolve().parents[1] / "pdftext"
SWIFT_SOURCE_PATH = _SWIFT_DIR / "main.swift"
_REPO_ROOT = Path(__file__).resolve().parents[3]
DEFAULT_CACHE_DIR = _REPO_ROOT / ".tmp" / "relay-pdftext"

_KNOWN_SWIFT_ERRORS = frozenset({
    "pdf_bad_args",
    "pdf_not_found",
    "pdf_empty",
    "pdf_invalid_magic",
    "pdf_corrupt",
    "pdf_encrypted",
    "pdf_zero_pages",
    "pdf_too_many_pages",
    "pdf_page_too_large",
    "pdf_ocr_failed",
    "pdf_json_encode_failed",
})


def rule_thresholds():
    """回傳目前固定規則常數表，隨輸出紀錄以便稽核。"""
    return {
        "rule_version": RULE_VERSION,
        "min_text_layer_non_ws_chars": MIN_TEXT_LAYER_NON_WS_CHARS,
        "max_garbled_chars": MAX_GARBLED_CHARS,
        "mixed_ocr_only_chars": MIXED_OCR_ONLY_CHARS,
        "min_lines_for_fragmented_check": MIN_LINES_FOR_FRAGMENTED_CHECK,
        "max_single_char_line_ratio": MAX_SINGLE_CHAR_LINE_RATIO,
        "min_ocr_coverage_ratio": MIN_OCR_COVERAGE_RATIO,
        "min_ocr_corroboration_ratio": MIN_OCR_CORROBORATION_RATIO,
    }


def extract_number_tokens(text):
    """NFKC 正規化後依出現順序擷取數字記號（含負號、千分位、小數點、百分比）。"""
    norm = unicodedata.normalize("NFKC", text).replace("\u2212", "-")
    return NUMBER_TOKEN_RE.findall(norm)


def normalize_newlines(text):
    if not isinstance(text, str):
        raise RelayError("pdf_text_invalid")
    return text.replace("\r\n", "\n").replace("\r", "\n")


def _non_ws_chars(text):
    return [ch for ch in text if not ch.isspace()]


def garbled_ratio(text):
    """計算非空白字元中屬於亂碼（U+FFFD、控制／未定義／私用／代理字元）之比例。"""
    chars = _non_ws_chars(text)
    if not chars:
        return 0.0, 0, 0
    bad = 0
    for ch in chars:
        if ch == "\ufffd" or unicodedata.category(ch) in ("Cc", "Cn", "Co", "Cs"):
            bad += 1
    return round(bad / len(chars), 6), bad, len(chars)


def _norm_char_bag(text):
    nfkc = unicodedata.normalize("NFKC", text)
    return "".join(ch for ch in nfkc if not ch.isspace())


def ocr_surplus(text_layer, image_ocr):
    """比較圖片辨識比內建文字多出的非空白字元數與比例（對雙欄閱讀順序不敏感）。"""
    tl_norm = _norm_char_bag(text_layer)
    ocr_norm = _norm_char_bag(image_ocr)
    if not ocr_norm:
        return 0, 0.0
    extra = Counter(ocr_norm) - Counter(tl_norm)
    surplus_chars = sum(extra.values())
    surplus_ratio = round(surplus_chars / len(ocr_norm), 6)
    return surplus_chars, surplus_ratio


def single_char_line_ratio(text):
    """計算非空白行中只含單一字元之比例（用來偵測直書拆字錯序）。"""
    non_blank = [line.strip() for line in text.splitlines() if line.strip()]
    if not non_blank:
        return 0.0, 0, 0
    single = sum(1 for line in non_blank if len(line) <= 1)
    return round(single / len(non_blank), 6), single, len(non_blank)


def select_page_source(
    text_layer_text,
    image_ocr_text,
    *,
    embedded_image_count=0,
    non_white_pixels,
    annotation_count=0,
    image_detection_uncertain=False,
):
    """先計算全部訊號再單次判定（無任何提前 return），只有兩份文字互相印證且全部訊號乾淨才標 text_layer。

    任何單一訊號有疑慮或矛盾，對外一律標為 mixed 或 image_ocr（text_source="image_ocr"），
    同時完整保留 text_layer 與 image_ocr 兩份文字；信心分數絕不進入此函式。
    """
    if type(embedded_image_count) is not int or embedded_image_count < 0:
        raise RelayError("pdf_bad_embedded_image_count")
    if type(non_white_pixels) is not int or non_white_pixels < 0:
        raise RelayError("pdf_raw_invalid", "non_white_pixels")
    if type(annotation_count) is not int or annotation_count < 0:
        raise RelayError("pdf_raw_invalid", "annotation_count")
    if type(image_detection_uncertain) is not bool:
        raise RelayError("pdf_raw_invalid", "image_detection_uncertain")

    tl = normalize_newlines(text_layer_text)
    ocr = normalize_newlines(image_ocr_text)
    tl_ratio, tl_bad, tl_non_ws = garbled_ratio(tl)
    ocr_ratio, ocr_bad, ocr_non_ws = garbled_ratio(ocr)
    tl_frag_ratio, _tl_frag_lines, tl_lines = single_char_line_ratio(tl)
    ocr_frag_ratio, _ocr_frag_lines, ocr_lines = single_char_line_ratio(ocr)
    tl_norm = _norm_char_bag(tl)
    ocr_norm = _norm_char_bag(ocr)
    surplus_chars, surplus_ratio = ocr_surplus(tl, ocr)
    ocr_overlap_chars = sum((Counter(tl_norm) & Counter(ocr_norm)).values()) if (tl_norm and ocr_norm) else 0
    ocr_coverage_ratio = round(ocr_non_ws / tl_non_ws, 6) if tl_non_ws > 0 else 0.0
    ocr_corroboration_ratio = round(ocr_overlap_chars / len(tl_norm), 6) if tl_norm else 0.0
    tl_numbers = extract_number_tokens(tl)
    ocr_numbers = extract_number_tokens(ocr)
    numbers_match = (tl_numbers == ocr_numbers)

    # 1. 先一次算完全部訊號，中間絕不 return
    has_text_layer = tl_non_ws > 0
    has_image_ocr = ocr_non_ws > 0
    text_layer_sufficient_length = tl_non_ws >= MIN_TEXT_LAYER_NON_WS_CHARS
    text_layer_garbled = tl_bad > MAX_GARBLED_CHARS
    image_ocr_garbled = ocr_bad > MAX_GARBLED_CHARS
    text_layer_fragmented = (
        tl_lines >= MIN_LINES_FOR_FRAGMENTED_CHECK
        and tl_frag_ratio > MAX_SINGLE_CHAR_LINE_RATIO
    )
    has_embedded_image = (embedded_image_count > 0) or image_detection_uncertain
    has_annotations = annotation_count > 0
    is_visually_non_blank = non_white_pixels > 0
    visual_blank_with_content = (not is_visually_non_blank) and (
        has_text_layer or has_image_ocr or has_embedded_image or has_annotations
    )
    ocr_has_surplus = surplus_chars >= MIXED_OCR_ONLY_CHARS
    ocr_coverage_sufficient = has_image_ocr and (tl_non_ws == 0 or ocr_coverage_ratio >= MIN_OCR_COVERAGE_RATIO)
    ocr_corroboration_sufficient = has_image_ocr and (
        len(tl_norm) == 0 or ocr_corroboration_ratio >= MIN_OCR_CORROBORATION_RATIO
    )
    ocr_non_fragmented = has_image_ocr and (
        ocr_lines < MIN_LINES_FOR_FRAGMENTED_CHECK or ocr_frag_ratio <= MAX_SINGLE_CHAR_LINE_RATIO
    )

    signals = {
        "has_text_layer": has_text_layer,
        "has_image_ocr": has_image_ocr,
        "text_layer_sufficient_length": text_layer_sufficient_length,
        "text_layer_garbled": text_layer_garbled,
        "image_ocr_garbled": image_ocr_garbled,
        "text_layer_fragmented": text_layer_fragmented,
        "has_embedded_image": has_embedded_image,
        "image_detection_uncertain": image_detection_uncertain,
        "has_annotations": has_annotations,
        "is_visually_non_blank": is_visually_non_blank,
        "visual_blank_with_content": visual_blank_with_content,
        "ocr_has_surplus": ocr_has_surplus,
        "ocr_coverage_sufficient": ocr_coverage_sufficient,
        "ocr_corroboration_sufficient": ocr_corroboration_sufficient,
        "ocr_non_fragmented": ocr_non_fragmented,
        "numbers_match": numbers_match,
    }

    suspect_signals = []
    if not has_text_layer and (has_image_ocr or has_embedded_image or has_annotations or is_visually_non_blank):
        suspect_signals.append("text_layer_empty")
    if has_text_layer and not text_layer_sufficient_length:
        suspect_signals.append("text_layer_short")
    if text_layer_garbled:
        suspect_signals.append("text_layer_garbled")
    if image_ocr_garbled:
        suspect_signals.append("image_ocr_garbled")
    if text_layer_fragmented:
        suspect_signals.append("text_layer_fragmented")
    if has_embedded_image:
        suspect_signals.append("embedded_image_present")
    if image_detection_uncertain:
        suspect_signals.append("image_detection_uncertain")
    if has_annotations:
        suspect_signals.append("annotations_present")
    if visual_blank_with_content:
        suspect_signals.append("visual_blank_with_content")
    if ocr_has_surplus:
        suspect_signals.append("ocr_surplus")
    if has_text_layer and not ocr_coverage_sufficient:
        suspect_signals.append("ocr_coverage_insufficient")
    if has_text_layer and not ocr_corroboration_sufficient:
        suspect_signals.append("ocr_corroboration_insufficient")
    if has_image_ocr and not ocr_non_fragmented:
        suspect_signals.append("ocr_fragmented")
    if not has_image_ocr and (has_embedded_image or has_annotations or is_visually_non_blank):
        suspect_signals.append("ocr_empty_on_non_blank")
    if (has_text_layer or has_image_ocr) and not numbers_match:
        suspect_signals.append("numbers_mismatch")

    is_truly_blank = (
        (not has_text_layer)
        and (not has_image_ocr)
        and (not has_embedded_image)
        and (not has_annotations)
        and (not is_visually_non_blank)
    )
    all_signals_clean_text_layer = (
        has_text_layer
        and has_image_ocr
        and text_layer_sufficient_length
        and (not text_layer_garbled)
        and (not image_ocr_garbled)
        and (not text_layer_fragmented)
        and (not has_embedded_image)
        and (not image_detection_uncertain)
        and (not has_annotations)
        and is_visually_non_blank
        and (not visual_blank_with_content)
        and (not ocr_has_surplus)
        and ocr_coverage_sufficient
        and ocr_corroboration_sufficient
        and ocr_non_fragmented
        and numbers_match
        and (not suspect_signals)
    )

    metrics = {
        "text_layer_non_ws_chars": tl_non_ws,
        "text_layer_garbled_chars": tl_bad,
        "text_layer_garbled_ratio": tl_ratio,
        "text_layer_non_blank_lines": tl_lines,
        "text_layer_single_char_line_ratio": tl_frag_ratio,
        "image_ocr_non_ws_chars": ocr_non_ws,
        "image_ocr_garbled_chars": ocr_bad,
        "image_ocr_garbled_ratio": ocr_ratio,
        "ocr_surplus_chars": surplus_chars,
        "ocr_surplus_ratio": surplus_ratio,
        "ocr_coverage_ratio": ocr_coverage_ratio,
        "ocr_corroboration_ratio": ocr_corroboration_ratio,
        "text_layer_number_count": len(tl_numbers),
        "image_ocr_number_count": len(ocr_numbers),
        "numbers_match": numbers_match,
        "embedded_image_count": embedded_image_count,
        "image_detection_uncertain": image_detection_uncertain,
        "annotation_count": annotation_count,
        "non_white_pixels": non_white_pixels,
        "signals": signals,
        "suspect_signals": suspect_signals,
    }

    # 2. 依全部訊號做單一最終判定
    if is_truly_blank:
        page_kind = "blank"
        text_source = "text_layer"
        adopted_layer = "text_layer"
        page_text = ""
        selection_reason = "blank_page_both_empty"
    elif all_signals_clean_text_layer:
        page_kind = "text_layer"
        text_source = "text_layer"
        adopted_layer = "text_layer"
        page_text = tl
        selection_reason = "text_layer_sufficient"
    else:
        # 任何訊號有疑慮或矛盾，對外一律標為不可信的 image_ocr（page_kind 為 mixed 或 image_ocr）。
        text_source = "image_ocr"
        use_ocr_text = (not has_text_layer) or (
            (not image_ocr_garbled)
            and (
                ocr_has_surplus
                or (text_layer_garbled and ocr_coverage_sufficient)
                or (text_layer_fragmented and ocr_non_fragmented and ocr_coverage_sufficient)
            )
        )
        adopted_layer = "image_ocr" if use_ocr_text else "text_layer"
        page_text = ocr if use_ocr_text else tl

        is_mixed_context = has_text_layer and (
            has_embedded_image
            or has_annotations
            or (
                is_visually_non_blank
                and text_layer_sufficient_length
                and (not text_layer_garbled)
                and ((not text_layer_fragmented) or ocr_has_surplus)
            )
        )
        page_kind = "mixed" if is_mixed_context else "image_ocr"

        if not has_text_layer:
            if has_image_ocr:
                selection_reason = "text_layer_empty_use_ocr"
            elif image_detection_uncertain:
                selection_reason = "image_detection_uncertain_ocr_empty"
            elif has_embedded_image:
                selection_reason = "image_present_ocr_empty"
            elif has_annotations:
                selection_reason = "annotation_present_ocr_empty"
            else:
                selection_reason = "non_blank_page_ocr_empty"
        elif visual_blank_with_content:
            selection_reason = "visual_blank_with_content"
        elif text_layer_garbled:
            if use_ocr_text:
                if is_mixed_context and not ocr_coverage_sufficient:
                    selection_reason = "mixed_text_garbled_ocr_partial"
                elif is_mixed_context:
                    selection_reason = "mixed_text_garbled_use_ocr"
                else:
                    selection_reason = "text_layer_garbled_use_ocr"
            elif not has_image_ocr:
                selection_reason = "text_layer_garbled_ocr_empty"
            elif image_ocr_garbled:
                selection_reason = "both_layers_garbled"
            else:
                selection_reason = "text_layer_garbled_ocr_insufficient"
        elif text_layer_fragmented:
            if use_ocr_text:
                if is_mixed_context and not (ocr_non_fragmented and ocr_coverage_sufficient):
                    selection_reason = "mixed_text_fragmented_ocr_partial"
                elif is_mixed_context:
                    selection_reason = "mixed_text_fragmented_use_ocr"
                else:
                    selection_reason = "text_layer_fragmented_use_ocr"
            elif not has_image_ocr:
                selection_reason = "text_layer_fragmented_ocr_empty"
            elif image_ocr_garbled:
                selection_reason = "text_layer_fragmented_ocr_garbled"
            else:
                selection_reason = "text_layer_fragmented_ocr_insufficient"
        elif image_ocr_garbled:
            selection_reason = "mixed_ocr_garbled" if is_mixed_context else "ocr_garbled_untrusted"
        elif ocr_has_surplus:
            if has_embedded_image:
                selection_reason = "mixed_text_and_image_ocr"
            elif is_mixed_context:
                selection_reason = "mixed_text_and_vector_ocr"
            else:
                selection_reason = "text_layer_too_short_use_ocr"
        elif image_detection_uncertain:
            selection_reason = "mixed_image_detection_uncertain" if is_mixed_context else "image_detection_uncertain"
        elif has_embedded_image:
            selection_reason = "mixed_image_present_ocr_empty" if not has_image_ocr else "mixed_image_present_no_ocr_surplus"
        elif has_annotations:
            selection_reason = "mixed_annotations_present"
        elif not text_layer_sufficient_length:
            selection_reason = "text_layer_short_untrusted"
        elif not ocr_coverage_sufficient:
            selection_reason = "mixed_text_ocr_empty" if not has_image_ocr else "mixed_text_ocr_coverage_insufficient"
        elif not ocr_corroboration_sufficient:
            selection_reason = "mixed_ocr_corroboration_insufficient"
        elif not numbers_match:
            selection_reason = "mixed_numbers_mismatch"
        else:
            selection_reason = "mixed_text_ocr_fragmented"

    return {
        "page_kind": page_kind,
        "text_source": text_source,
        "adopted_layer": adopted_layer,
        "selection_reason": selection_reason,
        "page_text": page_text,
        "metrics": metrics,
    }


def inspect_pdf_file(pdf_path, *, max_bytes=MAX_PDF_BYTES):
    """在呼叫 Swift 前先驗檔：拒絕符號連結、空檔、過大檔、非 PDF 魔術位元組。"""
    if type(max_bytes) is not int or max_bytes < 1:
        raise RelayError("pdf_bad_args", "max_bytes")
    path = Path(pdf_path)
    if path.is_symlink():
        raise RelayError("pdf_symlink", path.name)
    try:
        st = path.lstat()
    except FileNotFoundError:
        raise RelayError("pdf_not_found", path.name) from None
    except OSError:
        raise RelayError("pdf_not_found", path.name) from None

    if stat.S_ISLNK(st.st_mode):
        raise RelayError("pdf_symlink", path.name)
    if not stat.S_ISREG(st.st_mode):
        raise RelayError("pdf_not_file", path.name)
    if st.st_size == 0:
        raise RelayError("pdf_empty", path.name)
    if st.st_size > max_bytes:
        raise RelayError("pdf_too_large", f"bytes={st.st_size}")

    try:
        with path.open("rb") as f:
            raw = f.read(max_bytes + 1)
    except OSError:
        raise RelayError("pdf_not_found", path.name) from None

    if not raw:
        raise RelayError("pdf_empty", path.name)
    if len(raw) > max_bytes:
        raise RelayError("pdf_too_large", f"bytes={len(raw)}")
    if not raw.startswith(b"%PDF-"):
        raise RelayError("pdf_invalid_magic", path.name)

    return {
        "filename": path.name,
        "sha256": sha256(raw),
        "bytes": len(raw),
    }


def run_subprocess_with_timeout(cmd, *, timeout_sec=DEFAULT_TIMEOUT_SEC, env=None):
    """以獨立 process group 執行外部程式；逾時保證整組 SIGTERM → SIGKILL 清乾淨。"""
    if isinstance(timeout_sec, bool) or not isinstance(timeout_sec, (int, float)) or timeout_sec <= 0:
        raise RelayError("pdf_bad_args", "timeout_sec")

    proc = subprocess.Popen(
        list(cmd),
        stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        start_new_session=True,
        env=env,
    )
    try:
        stdout, stderr = proc.communicate(timeout=float(timeout_sec))
        return proc.returncode, stdout, stderr
    except subprocess.TimeoutExpired:
        _terminate_process_group(proc)
        with contextlib.suppress(BaseException):
            proc.communicate(timeout=2.0)
        raise RelayError("pdf_timeout", f"timeout_sec={timeout_sec}") from None
    except BaseException:
        _terminate_process_group(proc)
        with contextlib.suppress(BaseException):
            proc.communicate(timeout=1.0)
        raise


def _terminate_process_group(proc):
    pid = proc.pid
    with contextlib.suppress(ProcessLookupError, OSError):
        os.killpg(pid, signal.SIGTERM)
    with contextlib.suppress(subprocess.TimeoutExpired):
        proc.wait(timeout=0.5)
    # 不論父行程是否已結束，都對整個 process group 送 SIGKILL，避免忽略 SIGTERM 的孫行程殘留。
    with contextlib.suppress(ProcessLookupError, OSError):
        os.killpg(pid, signal.SIGKILL)
    with contextlib.suppress(BaseException):
        proc.wait(timeout=1.0)


def _swiftc_signature(swiftc_path):
    try:
        code, out, _err = run_subprocess_with_timeout([swiftc_path, "--version"], timeout_sec=10.0)
        if code == 0 and out:
            return out.decode("utf-8", "replace").strip()
    except RelayError:
        pass
    return "unknown"


def ensure_swift_binary(
    source_path=SWIFT_SOURCE_PATH,
    cache_dir=None,
    *,
    timeout_sec=120.0,
    binary_name="relay-pdftext",
):
    """在 macOS 上依原始碼與編譯器指紋編譯並快取 Swift 執行檔。"""
    if sys.platform != "darwin":
        raise RelayError("pdf_platform_unsupported", sys.platform)

    src = Path(source_path)
    if src.is_symlink() or not src.is_file():
        raise RelayError("pdf_swift_source_missing", src.name)

    swiftc = shutil.which("swiftc")
    if not swiftc:
        raise RelayError("pdf_compiler_missing")

    base_cache = Path(cache_dir) if cache_dir is not None else DEFAULT_CACHE_DIR
    if base_cache.is_symlink():
        raise RelayError("state_symlink")
    bin_dir = base_cache / "bin"
    mod_cache = base_cache / "module-cache"
    bin_dir.mkdir(parents=True, exist_ok=True, mode=0o700)
    mod_cache.mkdir(parents=True, exist_ok=True, mode=0o700)

    compiler_sig = _swiftc_signature(swiftc)
    src_hash = sha256(src.read_bytes() + b"\0" + compiler_sig.encode("utf-8"))[:16]
    arch = platform.machine() or "unknown"
    target = bin_dir / f"{binary_name}-{src_hash}-{arch}"
    if target.is_file() and not target.is_symlink() and os.access(target, os.X_OK):
        return target

    fd, tmp_name = tempfile.mkstemp(prefix=f".tmp-{binary_name}-", dir=str(bin_dir))
    os.close(fd)
    tmp_path = Path(tmp_name)
    try:
        env = dict(os.environ)
        env["CLANG_MODULE_CACHE_PATH"] = str(mod_cache)
        code, _out, _err = run_subprocess_with_timeout(
            [
                swiftc,
                "-O",
                "-module-cache-path",
                str(mod_cache),
                "-o",
                str(tmp_path),
                str(src),
            ],
            timeout_sec=timeout_sec,
            env=env,
        )
        if code != 0:
            raise RelayError("pdf_compile_failed", f"exit={code}")
        os.chmod(tmp_path, 0o700)
        os.replace(tmp_path, target)
    except BaseException:
        with contextlib.suppress(OSError):
            tmp_path.unlink()
        raise
    return target


def _confidence_stats(ocr_lines):
    if not ocr_lines:
        return None
    vals = [line["confidence"] for line in ocr_lines]
    return {
        "mean": round(sum(vals) / len(vals), 6),
        "min": round(min(vals), 6),
        "max": round(max(vals), 6),
        "line_count": len(vals),
        "note": CONFIDENCE_NOTE,
    }


def _validate_ocr_lines(raw_lines, page_num):
    if not isinstance(raw_lines, list):
        raise RelayError("pdf_raw_invalid", f"page_{page_num}_ocr_lines")
    out = []
    for item in raw_lines:
        if not isinstance(item, dict):
            raise RelayError("pdf_raw_invalid", f"page_{page_num}_ocr_item")
        text = item.get("text")
        conf = item.get("confidence")
        bbox = item.get("bbox")
        if not isinstance(text, str) or not well_formed(text):
            raise RelayError("pdf_raw_invalid", f"page_{page_num}_ocr_text")
        if isinstance(conf, bool) or not isinstance(conf, (int, float)) or not (0.0 <= float(conf) <= 1.0):
            raise RelayError("pdf_raw_invalid", f"page_{page_num}_ocr_conf")
        if not isinstance(bbox, dict):
            raise RelayError("pdf_raw_invalid", f"page_{page_num}_ocr_bbox")
        clean_bbox = {}
        for axis in ("x", "y", "width", "height"):
            v = bbox.get(axis)
            if isinstance(v, bool) or not isinstance(v, (int, float)) or not well_formed(float(v)):
                raise RelayError("pdf_raw_invalid", f"page_{page_num}_ocr_bbox_{axis}")
            clean_bbox[axis] = round(float(v), 6)
        out.append({
            "text": normalize_newlines(text),
            "confidence": round(float(conf), 6),
            "bbox": clean_bbox,
        })
    return out


def _validate_size_pair(raw_size, label, page_num):
    if not isinstance(raw_size, dict):
        raise RelayError("pdf_raw_invalid", f"page_{page_num}_{label}")
    w = raw_size.get("width")
    h = raw_size.get("height")
    if isinstance(w, bool) or isinstance(h, bool) or not isinstance(w, (int, float)) or not isinstance(h, (int, float)):
        raise RelayError("pdf_raw_invalid", f"page_{page_num}_{label}")
    if not well_formed(float(w)) or not well_formed(float(h)) or w <= 0 or h <= 0:
        raise RelayError("pdf_raw_invalid", f"page_{page_num}_{label}")
    return {"width": w, "height": h}


def build_document_from_raw(raw, source_info, *, dpi=DEFAULT_DPI):
    """將 Swift（或測試假輸出）組裝成 relay-pdftext/v1 並核驗頁數與完整性。"""
    if not isinstance(raw, dict):
        raise RelayError("pdf_raw_invalid", "not_object")
    if raw.get("ok") is False:
        code = raw.get("code")
        detail = raw.get("detail") if isinstance(raw.get("detail"), str) else ""
        if code in _KNOWN_SWIFT_ERRORS:
            raise RelayError(code, detail)
        raise RelayError("pdf_extractor_failed", str(code or ""))
    if raw.get("ok") is not True:
        raise RelayError("pdf_raw_invalid", "missing_ok")

    raw_sha = raw.get("source_sha256")
    if not isinstance(raw_sha, str) or not HEX64.match(raw_sha):
        raise RelayError("pdf_raw_invalid", "source_sha256")
    if raw_sha != source_info["sha256"]:
        raise RelayError("pdf_source_changed")

    page_count = raw.get("page_count")
    pages_raw = raw.get("pages")
    if type(page_count) is not int or page_count < 1:
        raise RelayError("pdf_zero_pages" if page_count == 0 else "pdf_raw_invalid", "page_count")
    if not isinstance(pages_raw, list) or len(pages_raw) != page_count:
        raise RelayError("pdf_page_count_mismatch", f"declared={page_count},actual={len(pages_raw) if isinstance(pages_raw, list) else 'bad'}")

    nums = []
    for item in pages_raw:
        if not isinstance(item, dict) or type(item.get("page_number")) is not int:
            raise RelayError("pdf_raw_invalid", "page_number")
        nums.append(item["page_number"])
    if nums != list(range(1, page_count + 1)):
        raise RelayError("pdf_page_sequence_invalid")

    pages_out = []
    kind_counts = {k: 0 for k in PAGE_KINDS}
    source_counts = {k: 0 for k in TEXT_SOURCES}
    fp_basis = []

    for item in pages_raw:
        page_num = item["page_number"]
        native_raw = item.get("native_text")
        if not isinstance(native_raw, str) or not well_formed(native_raw):
            raise RelayError("pdf_raw_invalid", f"page_{page_num}_native_text")
        native_text = normalize_newlines(native_raw)

        if "embedded_image_count" not in item:
            raise RelayError("pdf_raw_invalid", f"page_{page_num}_embedded_image_count")
        embedded_images = item["embedded_image_count"]
        if type(embedded_images) is not int or embedded_images < 0:
            raise RelayError("pdf_raw_invalid", f"page_{page_num}_embedded_image_count")

        ocr_lines = _validate_ocr_lines(item.get("ocr_lines"), page_num)
        ocr_text = "\n".join(line["text"] for line in ocr_lines)
        conf_stats = _confidence_stats(ocr_lines)

        page_size_pt = _validate_size_pair(item.get("page_size_pt"), "page_size_pt", page_num)
        render_size_px = _validate_size_pair(item.get("render_size_px"), "render_size_px", page_num)
        if "rotation" not in item:
            raise RelayError("pdf_raw_invalid", f"page_{page_num}_rotation")
        rotation = item["rotation"]
        if type(rotation) is not int:
            raise RelayError("pdf_raw_invalid", f"page_{page_num}_rotation")
        if "non_white_pixels" not in item:
            raise RelayError("pdf_raw_invalid", f"page_{page_num}_non_white_pixels")
        non_white_pixels = item["non_white_pixels"]
        if type(non_white_pixels) is not int or non_white_pixels < 0:
            raise RelayError("pdf_raw_invalid", f"page_{page_num}_non_white_pixels")
        if "annotation_count" not in item:
            raise RelayError("pdf_raw_invalid", f"page_{page_num}_annotation_count")
        annotation_count = item["annotation_count"]
        if type(annotation_count) is not int or annotation_count < 0:
            raise RelayError("pdf_raw_invalid", f"page_{page_num}_annotation_count")
        if "image_detection_uncertain" not in item:
            raise RelayError("pdf_raw_invalid", f"page_{page_num}_image_detection_uncertain")
        image_detection_uncertain = item["image_detection_uncertain"]
        if type(image_detection_uncertain) is not bool:
            raise RelayError("pdf_raw_invalid", f"page_{page_num}_image_detection_uncertain")

        sel = select_page_source(
            native_text,
            ocr_text,
            embedded_image_count=embedded_images,
            non_white_pixels=non_white_pixels,
            annotation_count=annotation_count,
            image_detection_uncertain=image_detection_uncertain,
        )
        page_text = sel["page_text"]
        page_text_sha = sha256(page_text)
        tl_sha = sha256(native_text)
        ocr_sha = sha256(ocr_text)

        page_fp = jsjson.fingerprint({
            "page_number": page_num,
            "page_kind": sel["page_kind"],
            "text_source": sel["text_source"],
            "adopted_layer": sel["adopted_layer"],
            "selection_reason": sel["selection_reason"],
            "page_text_sha256": page_text_sha,
            "text_layer_sha256": tl_sha,
            "image_ocr_sha256": ocr_sha,
            "selection_metrics": sel["metrics"],
        })

        kind_counts[sel["page_kind"]] += 1
        source_counts[sel["text_source"]] += 1
        fp_basis.append(page_fp)

        pages_out.append({
            "page_number": page_num,
            "page_kind": sel["page_kind"],
            "text_source": sel["text_source"],
            "adopted_layer": sel["adopted_layer"],
            "selection_reason": sel["selection_reason"],
            "page_text": page_text,
            "page_text_sha256": page_text_sha,
            "page_fingerprint": page_fp,
            "text_layer": {
                "text": native_text,
                "sha256": tl_sha,
                "char_count": len(native_text),
                "non_ws_char_count": sel["metrics"]["text_layer_non_ws_chars"],
                "garbled_ratio": sel["metrics"]["text_layer_garbled_ratio"],
            },
            "image_ocr": {
                "text": ocr_text,
                "sha256": ocr_sha,
                "char_count": len(ocr_text),
                "non_ws_char_count": sel["metrics"]["image_ocr_non_ws_chars"],
                "garbled_ratio": sel["metrics"]["image_ocr_garbled_ratio"],
                "line_count": len(ocr_lines),
                "confidence": conf_stats,
                "lines": ocr_lines,
            },
            "embedded_image_count": embedded_images,
            "image_detection_uncertain": image_detection_uncertain,
            "annotation_count": annotation_count,
            "page_size_pt": page_size_pt,
            "render_size_px": render_size_px,
            "rotation": rotation,
            "selection_metrics": sel["metrics"],
        })

    doc_fp = jsjson.fingerprint({
        "schema": SCHEMA,
        "source_sha256": source_info["sha256"],
        "page_count": page_count,
        "rule_version": RULE_VERSION,
        "page_fingerprints": fp_basis,
    })

    if "dpi" not in raw:
        raise RelayError("pdf_raw_invalid", "dpi")
    raw_dpi = raw["dpi"]
    if type(raw_dpi) is not int or not (MIN_DPI <= raw_dpi <= MAX_DPI):
        raise RelayError("pdf_raw_invalid", "dpi")
    if raw_dpi != dpi:
        raise RelayError("pdf_raw_invalid", "dpi_mismatch")

    tool_version = raw.get("tool_version")
    if not isinstance(tool_version, str) or not tool_version.strip():
        raise RelayError("pdf_raw_invalid", "tool_version")
    macos_version = raw.get("macos_version")
    if not isinstance(macos_version, str) or not macos_version.strip():
        raise RelayError("pdf_raw_invalid", "macos_version")

    vision_rev = raw.get("vision_revision")
    if type(vision_rev) is not int:
        raise RelayError("pdf_raw_invalid", "vision_revision")

    if "vision_languages" not in raw:
        raise RelayError("pdf_raw_invalid", "vision_languages")
    langs = raw["vision_languages"]
    if not isinstance(langs, list) or not langs or not all(isinstance(x, str) and x for x in langs):
        raise RelayError("pdf_raw_invalid", "vision_languages")

    return {
        "schema": SCHEMA,
        "source": {
            "filename": source_info["filename"],
            "sha256": source_info["sha256"],
            "bytes": source_info["bytes"],
        },
        "page_count": page_count,
        "document_fingerprint": doc_fp,
        "environment": {
            "tool_version": tool_version,
            "python_module_version": PYTHON_MODULE_VERSION,
            "macos_version": macos_version,
            "macos_build": str(raw.get("macos_build") or ""),
            "arch": str(raw.get("arch") or ""),
            "vision_revision": vision_rev,
            "vision_languages": langs,
            "dpi": raw_dpi,
        },
        "rule_version": RULE_VERSION,
        "rule_thresholds": rule_thresholds(),
        "confidence_note": CONFIDENCE_NOTE,
        "summary": {
            "text_layer_pages": kind_counts["text_layer"],
            "image_ocr_pages": kind_counts["image_ocr"],
            "mixed_pages": kind_counts["mixed"],
            "blank_pages": kind_counts["blank"],
            "effective_text_source_counts": source_counts,
        },
        "pages": pages_out,
    }


def extract_pdf(
    pdf_path,
    *,
    dpi=DEFAULT_DPI,
    timeout_sec=DEFAULT_TIMEOUT_SEC,
    max_pages=MAX_PAGES,
    max_page_dim_pt=MAX_PAGE_DIM_PT,
    max_render_pixels=MAX_RENDER_PIXELS,
    max_bytes=MAX_PDF_BYTES,
    languages=DEFAULT_LANGUAGES,
    cache_dir=None,
    runner=None,
):
    """擷取單份 PDF，產出 relay-pdftext/v1 結果。"""
    if type(dpi) is not int or not (MIN_DPI <= dpi <= MAX_DPI):
        raise RelayError("pdf_bad_args", "dpi")
    if type(max_pages) is not int or max_pages < 1:
        raise RelayError("pdf_bad_args", "max_pages")
    if isinstance(max_page_dim_pt, bool) or not isinstance(max_page_dim_pt, (int, float)) or max_page_dim_pt <= 0:
        raise RelayError("pdf_bad_args", "max_page_dim_pt")
    if type(max_render_pixels) is not int or max_render_pixels < 1:
        raise RelayError("pdf_bad_args", "max_render_pixels")
    langs = [str(x).strip() for x in languages if str(x).strip()]
    if not langs:
        raise RelayError("pdf_bad_args", "languages")

    source_info = inspect_pdf_file(pdf_path, max_bytes=max_bytes)

    if runner is not None:
        raw = runner(
            Path(pdf_path),
            dpi=dpi,
            timeout_sec=timeout_sec,
            max_pages=max_pages,
            max_page_dim_pt=float(max_page_dim_pt),
            max_render_pixels=max_render_pixels,
            languages=langs,
        )
        if isinstance(raw, (bytes, str)):
            raw = jsjson.loads(raw)
        return build_document_from_raw(raw, source_info, dpi=dpi)

    binary = ensure_swift_binary(cache_dir=cache_dir)
    cmd = [
        str(binary),
        "--input",
        str(Path(pdf_path)),
        "--dpi",
        str(dpi),
        "--max-pages",
        str(max_pages),
        "--max-page-dim-pt",
        str(float(max_page_dim_pt)),
        "--max-render-pixels",
        str(max_render_pixels),
        "--languages",
        ",".join(langs),
    ]
    code, stdout, _stderr = run_subprocess_with_timeout(cmd, timeout_sec=timeout_sec)
    if stdout.strip():
        raw = jsjson.loads(stdout)
        if code != 0 and raw.get("ok") is not False:
            raise RelayError("pdf_extractor_failed", f"exit={code}")
        return build_document_from_raw(raw, source_info, dpi=dpi)
    raise RelayError("pdf_extractor_failed", f"exit={code}")


def swift_info(*, cache_dir=None, timeout_sec=30.0):
    """回傳目前環境資訊；在 macOS 上呼叫 Swift --info。"""
    base = {
        "ok": True,
        "platform": sys.platform,
        "machine": platform.machine(),
        "python_version": platform.python_version(),
        "python_module_version": PYTHON_MODULE_VERSION,
        "rule_version": RULE_VERSION,
        "rule_thresholds": rule_thresholds(),
    }
    if sys.platform != "darwin":
        base["macos_swift_available"] = False
        return base
    binary = ensure_swift_binary(cache_dir=cache_dir, timeout_sec=timeout_sec)
    code, stdout, _stderr = run_subprocess_with_timeout([str(binary), "--info"], timeout_sec=timeout_sec)
    if code != 0 or not stdout.strip():
        raise RelayError("pdf_extractor_failed", f"info_exit={code}")
    info = jsjson.loads(stdout)
    base["macos_swift_available"] = True
    base["swift"] = info
    return base


def redact_document_summary(doc, *, output_path=None):
    """預設終端機輸出：絕不印出任何簡報或 PDF 原文，只印檔名、頁數、來源分類與指紋。"""
    validate_document(doc)
    pages_summary = [
        {
            "page_number": p["page_number"],
            "page_kind": p["page_kind"],
            "text_source": p["text_source"],
            "adopted_layer": p["adopted_layer"],
            "selection_reason": p["selection_reason"],
            "page_text_sha256": p["page_text_sha256"],
            "page_fingerprint": p["page_fingerprint"],
            "text_layer_sha256": p["text_layer"]["sha256"],
            "text_layer_non_ws_chars": p["text_layer"]["non_ws_char_count"],
            "text_layer_garbled_ratio": p["text_layer"]["garbled_ratio"],
            "image_ocr_sha256": p["image_ocr"]["sha256"],
            "image_ocr_non_ws_chars": p["image_ocr"]["non_ws_char_count"],
            "image_ocr_line_count": p["image_ocr"]["line_count"],
            "image_ocr_confidence": p["image_ocr"]["confidence"],
            "embedded_image_count": p["embedded_image_count"],
            "image_detection_uncertain": p.get("image_detection_uncertain", False),
            "annotation_count": p.get("annotation_count", 0),
            "suspect_signals": list(p.get("selection_metrics", {}).get("suspect_signals", [])),
        }
        for p in doc["pages"]
    ]
    out = {
        "ok": True,
        "schema": doc["schema"],
        "source": doc["source"],
        "page_count": doc["page_count"],
        "document_fingerprint": doc["document_fingerprint"],
        "environment": doc["environment"],
        "rule_version": doc["rule_version"],
        "rule_thresholds": doc["rule_thresholds"],
        "confidence_note": doc["confidence_note"],
        "summary": doc["summary"],
        "pages": pages_summary,
    }
    if output_path is not None:
        out["output_path"] = str(output_path)
    return out


def validate_document(doc):
    """驗證輸入文件符合 relay-pdftext/v1 格式、兩層文字與所有指紋一致性。"""
    if not isinstance(doc, dict) or doc.get("schema") != SCHEMA:
        raise RelayError("compare_schema_invalid", "schema")
    src = doc.get("source")
    if not isinstance(src, dict) or not isinstance(src.get("sha256"), str) or not HEX64.match(src["sha256"]):
        raise RelayError("compare_schema_invalid", "source_sha256")
    rule_ver = doc.get("rule_version")
    if not isinstance(rule_ver, str) or not rule_ver:
        raise RelayError("compare_schema_invalid", "rule_version")
    if not isinstance(doc.get("rule_thresholds"), dict):
        raise RelayError("compare_schema_invalid", "rule_thresholds")
    env = doc.get("environment")
    if not isinstance(env, dict):
        raise RelayError("compare_schema_invalid", "environment")
    if not isinstance(env.get("tool_version"), str) or not env["tool_version"].strip():
        raise RelayError("compare_schema_invalid", "environment_tool_version")
    if not isinstance(env.get("macos_version"), str) or not env["macos_version"].strip():
        raise RelayError("compare_schema_invalid", "environment_macos_version")
    if type(env.get("dpi")) is not int or not (MIN_DPI <= env["dpi"] <= MAX_DPI):
        raise RelayError("compare_schema_invalid", "environment_dpi")
    if type(env.get("vision_revision")) is not int:
        raise RelayError("compare_schema_invalid", "environment_vision_revision")
    env_langs = env.get("vision_languages")
    if not isinstance(env_langs, list) or not env_langs or not all(isinstance(x, str) and x for x in env_langs):
        raise RelayError("compare_schema_invalid", "environment_vision_languages")
    page_count = doc.get("page_count")
    pages = doc.get("pages")
    if type(page_count) is not int or page_count < 1:
        raise RelayError("compare_schema_invalid", "page_count")
    if not isinstance(pages, list) or len(pages) != page_count:
        raise RelayError("compare_schema_invalid", "pages_length")

    fp_basis = []
    for expected_num, page in enumerate(pages, 1):
        if not isinstance(page, dict) or page.get("page_number") != expected_num:
            raise RelayError("compare_schema_invalid", f"page_number_{expected_num}")
        text_source = page.get("text_source")
        adopted_layer = page.get("adopted_layer")
        page_kind = page.get("page_kind")
        sel_reason = page.get("selection_reason")
        if text_source not in TEXT_SOURCES:
            raise RelayError("compare_schema_invalid", f"text_source_{expected_num}")
        if adopted_layer not in TEXT_SOURCES:
            raise RelayError("compare_schema_invalid", f"adopted_layer_{expected_num}")
        if page_kind not in PAGE_KINDS:
            raise RelayError("compare_schema_invalid", f"page_kind_{expected_num}")
        if page_kind == "text_layer" and (text_source != "text_layer" or adopted_layer != "text_layer"):
            raise RelayError("compare_schema_invalid", f"text_layer_invariant_{expected_num}")
        if page_kind == "mixed" and text_source != "image_ocr":
            raise RelayError("compare_schema_invalid", f"mixed_invariant_{expected_num}")
        if page_kind == "image_ocr" and text_source != "image_ocr":
            raise RelayError("compare_schema_invalid", f"image_ocr_invariant_{expected_num}")
        if page_kind == "blank" and (
            text_source != "text_layer"
            or adopted_layer != "text_layer"
            or sel_reason != "blank_page_both_empty"
        ):
            raise RelayError("compare_schema_invalid", f"blank_invariant_{expected_num}")
        sel_metrics = page.get("selection_metrics")
        if not isinstance(sel_metrics, dict):
            raise RelayError("compare_schema_invalid", f"selection_metrics_{expected_num}")
        if not isinstance(sel_reason, str) or not sel_reason:
            raise RelayError("compare_schema_invalid", f"selection_reason_{expected_num}")
        pt = page.get("page_text")
        pt_sha = page.get("page_text_sha256")
        if not isinstance(pt, str) or not isinstance(pt_sha, str) or pt_sha != sha256(pt):
            raise RelayError("compare_schema_invalid", f"page_text_sha256_{expected_num}")
        tl = page.get("text_layer")
        ocr = page.get("image_ocr")
        if not isinstance(tl, dict) or not isinstance(tl.get("text"), str) or tl.get("sha256") != sha256(tl["text"]):
            raise RelayError("compare_schema_invalid", f"text_layer_{expected_num}")
        if not isinstance(ocr, dict) or not isinstance(ocr.get("text"), str) or ocr.get("sha256") != sha256(ocr["text"]):
            raise RelayError("compare_schema_invalid", f"image_ocr_{expected_num}")

        if sel_reason == "blank_page_both_empty":
            if pt != "" or page_kind != "blank" or tl["text"].strip() or ocr["text"].strip():
                raise RelayError("compare_schema_invalid", f"page_text_blank_mismatch_{expected_num}")
        else:
            expected_layer_text = tl["text"] if adopted_layer == "text_layer" else ocr["text"]
            if pt != expected_layer_text:
                raise RelayError("compare_schema_invalid", f"page_text_layer_mismatch_{expected_num}")

        expected_page_fp = jsjson.fingerprint({
            "page_number": expected_num,
            "page_kind": page_kind,
            "text_source": text_source,
            "adopted_layer": adopted_layer,
            "selection_reason": sel_reason,
            "page_text_sha256": pt_sha,
            "text_layer_sha256": tl["sha256"],
            "image_ocr_sha256": ocr["sha256"],
            "selection_metrics": sel_metrics,
        })
        if page.get("page_fingerprint") != expected_page_fp:
            raise RelayError("compare_schema_invalid", f"page_fingerprint_{expected_num}")
        fp_basis.append(expected_page_fp)

    expected_doc_fp = jsjson.fingerprint({
        "schema": SCHEMA,
        "source_sha256": src["sha256"],
        "page_count": page_count,
        "rule_version": rule_ver,
        "page_fingerprints": fp_basis,
    })
    if doc.get("document_fingerprint") != expected_doc_fp:
        raise RelayError("compare_schema_invalid", "document_fingerprint")


def parse_cite_arg(spec):
    """解析命令列引文位置字串：'PAGE:LINE' 或 'PAGE:START-END'（1-based）。"""
    if not isinstance(spec, str) or ":" not in spec:
        raise RelayError("compare_citation_invalid", "format")
    p_str, span = spec.split(":", 1)
    if not p_str.isdigit():
        raise RelayError("compare_citation_invalid", "page")
    page_num = int(p_str)
    if page_num < 1:
        raise RelayError("compare_citation_invalid", "page")
    if "-" in span:
        a_str, b_str = span.split("-", 1)
        if not a_str.isdigit() or not b_str.isdigit():
            raise RelayError("compare_citation_invalid", "line_range")
        start, end = int(a_str), int(b_str)
        if start < 1 or end < start:
            raise RelayError("compare_citation_invalid", "line_range")
        return {"page_number": page_num, "line_start": start, "line_end": end}
    if not span.isdigit():
        raise RelayError("compare_citation_invalid", "line")
    line_num = int(span)
    if line_num < 1:
        raise RelayError("compare_citation_invalid", "line")
    return {"page_number": page_num, "lines": [line_num]}


def _normalize_citations(citations, pages_a):
    if citations is None:
        return None
    if not isinstance(citations, list):
        raise RelayError("compare_citation_invalid", "not_list")
    page_count = len(pages_a)
    # 引文行號一律以 left 文件的 page_text（1-based）為準。
    left_lines_by_page = {
        idx: len(pages_a[idx - 1]["page_text"].splitlines())
        for idx in range(1, page_count + 1)
    }
    by_page = {}
    for entry in citations:
        if not isinstance(entry, dict):
            raise RelayError("compare_citation_invalid", "item_not_object")
        p = entry.get("page_number")
        if type(p) is not int or not (1 <= p <= page_count):
            raise RelayError("compare_citation_invalid", "page_out_of_range")
        max_ln = left_lines_by_page[p]
        bucket = by_page.setdefault(p, set())
        if "lines" in entry:
            lines = entry["lines"]
            if not isinstance(lines, list) or not lines:
                raise RelayError("compare_citation_invalid", "empty_lines")
            for ln in lines:
                if type(ln) is not int or ln < 1:
                    raise RelayError("compare_citation_invalid", "line_number")
                if ln > max_ln:
                    raise RelayError("compare_citation_invalid", "line_out_of_range")
                bucket.add(ln)
        elif "line_start" in entry and "line_end" in entry:
            a, b = entry["line_start"], entry["line_end"]
            if type(a) is not int or type(b) is not int or a < 1 or b < a:
                raise RelayError("compare_citation_invalid", "line_range")
            if b > max_ln:
                raise RelayError("compare_citation_invalid", "line_out_of_range")
            bucket.update(range(a, b + 1))
        else:
            raise RelayError("compare_citation_invalid", "missing_lines")
    return {p: sorted(v) for p, v in sorted(by_page.items())}


def _analyze_line_diff(text_a, text_b, cited_lines=None):
    lines_a = text_a.splitlines()
    lines_b = text_b.splitlines()
    sm = difflib.SequenceMatcher(None, lines_a, lines_b, autojunk=False)

    diff_lines_a = set()
    diff_lines_b = set()
    changed_texts = []
    insert_inside_cited = False
    cited_set = set(cited_lines) if cited_lines else set()
    equal_map = {}

    for tag, i1, i2, j1, j2 in sm.get_opcodes():
        if tag == "equal":
            for offset in range(i2 - i1):
                equal_map[i1 + 1 + offset] = j1 + 1 + offset
            continue
        if tag in ("replace", "delete"):
            diff_lines_a.update(range(i1 + 1, i2 + 1))
            changed_texts.extend(lines_a[i1:i2])
        if tag in ("replace", "insert"):
            diff_lines_b.update(range(j1 + 1, j2 + 1))
            changed_texts.extend(lines_b[j1:j2])
        if tag == "insert" and cited_set:
            # 只有當新行插在「兩個連續被引用的行之間」時，才影響該段引文；
            # 若插在引文區塊之前或之後，引文本身內容未變，只記錄位移。
            ins_pos_1based = i1 + 1
            if any((ln < ins_pos_1based) and ((ln + 1) in cited_set) and (ins_pos_1based == ln + 1) for ln in cited_set):
                insert_inside_cited = True

    combined = "\n".join(changed_texts)
    has_digits = bool(DIGIT_RE.search(combined))
    matched_terms = [term for term in NEGATION_CONDITION_TERMS if term in combined]

    cited_differ = False
    shifted_cited = {}
    if cited_set:
        for ln in sorted(cited_set):
            if ln in equal_map and equal_map[ln] != ln:
                shifted_cited[str(ln)] = equal_map[ln]
        cited_differ = bool((cited_set & diff_lines_a) or insert_inside_cited)

    return {
        "diff_lines_left": sorted(diff_lines_a),
        "diff_lines_right": sorted(diff_lines_b),
        "has_digits": has_digits,
        "has_negation_or_condition": bool(matched_terms),
        "matched_terms": matched_terms,
        "cited_lines_differ": cited_differ,
        "shifted_cited_lines": shifted_cited,
    }


def compare_documents(doc_a, doc_b, *, citations=None):
    """比對兩份 relay-pdftext/v1 輸出。只報數字與位置，不做放行決定，絕不印原文。"""
    validate_document(doc_a)
    validate_document(doc_b)

    if doc_a["source"]["sha256"] != doc_b["source"]["sha256"]:
        raise RelayError("compare_source_sha_mismatch")
    if doc_a["page_count"] != doc_b["page_count"]:
        raise RelayError("compare_page_count_mismatch")
    if doc_a.get("rule_version") != doc_b.get("rule_version") or doc_a.get("rule_thresholds") != doc_b.get("rule_thresholds"):
        raise RelayError("compare_rule_version_mismatch")

    page_count = doc_a["page_count"]
    cited_map = _normalize_citations(citations, doc_a["pages"])

    identical_pages = []
    different_pages = []
    cited_diff_pages = []
    other_diff_pages = []
    pages_with_digits = []
    pages_with_negation = []
    text_layer_diff_pages = []
    image_ocr_diff_pages = []
    page_kind_diff_pages = []
    all_matched_terms = set()
    page_diffs = []

    for pa, pb in zip(doc_a["pages"], doc_b["pages"]):
        pnum = pa["page_number"]
        same_effective = (
            pa["page_text"] == pb["page_text"]
            and pa["text_source"] == pb["text_source"]
        )
        same_text_layer = pa["text_layer"]["text"] == pb["text_layer"]["text"]
        same_image_ocr = pa["image_ocr"]["text"] == pb["image_ocr"]["text"]
        same_page_kind = pa["page_kind"] == pb["page_kind"]

        if not same_text_layer:
            text_layer_diff_pages.append(pnum)
        if not same_image_ocr:
            image_ocr_diff_pages.append(pnum)
        if not same_page_kind:
            page_kind_diff_pages.append(pnum)

        if same_effective:
            identical_pages.append(pnum)
            continue

        different_pages.append(pnum)
        cited_lines = cited_map.get(pnum) if cited_map is not None else None
        diff_info = _analyze_line_diff(pa["page_text"], pb["page_text"], cited_lines=cited_lines)

        if diff_info["has_digits"]:
            pages_with_digits.append(pnum)
        if diff_info["has_negation_or_condition"]:
            pages_with_negation.append(pnum)
            all_matched_terms.update(diff_info["matched_terms"])

        entry = {
            "page_number": pnum,
            "left_text_source": pa["text_source"],
            "right_text_source": pb["text_source"],
            "left_page_kind": pa["page_kind"],
            "right_page_kind": pb["page_kind"],
            "page_text_identical": pa["page_text"] == pb["page_text"],
            "text_source_mismatch": pa["text_source"] != pb["text_source"],
            "text_layer_identical": same_text_layer,
            "image_ocr_identical": same_image_ocr,
            "left_diff_lines": diff_info["diff_lines_left"],
            "right_diff_lines": diff_info["diff_lines_right"],
            "has_digits": diff_info["has_digits"],
            "has_negation_or_condition": diff_info["has_negation_or_condition"],
            "matched_terms": diff_info["matched_terms"],
        }

        if cited_map is not None:
            if cited_lines is not None and diff_info["cited_lines_differ"]:
                scope = "cited_lines"
                cited_diff_pages.append(pnum)
            else:
                scope = "other_lines_only"
                other_diff_pages.append(pnum)
            entry["cited_lines"] = cited_lines or []
            entry["citation_diff_scope"] = scope
            if diff_info["shifted_cited_lines"]:
                entry["shifted_cited_lines"] = diff_info["shifted_cited_lines"]

        page_diffs.append(entry)

    env_a = doc_a.get("environment", {})
    env_b = doc_b.get("environment", {})
    env_mismatches = {
        "dpi_mismatch": env_a.get("dpi") != env_b.get("dpi"),
        "vision_languages_mismatch": env_a.get("vision_languages") != env_b.get("vision_languages"),
        "vision_revision_mismatch": env_a.get("vision_revision") != env_b.get("vision_revision"),
    }

    out = {
        "schema": COMPARE_SCHEMA,
        "source_sha256": doc_a["source"]["sha256"],
        "rule_version": doc_a["rule_version"],
        "page_count": page_count,
        "identical_pages_count": len(identical_pages),
        "different_pages_count": len(different_pages),
        "different_page_ratio": round(len(different_pages) / page_count, 6),
        "identical_pages": identical_pages,
        "different_pages": different_pages,
        "text_layer_different_pages_count": len(text_layer_diff_pages),
        "image_ocr_different_pages_count": len(image_ocr_diff_pages),
        "page_kind_different_pages_count": len(page_kind_diff_pages),
        "has_digits_in_diff_count": len(pages_with_digits),
        "has_negation_or_condition_in_diff_count": len(pages_with_negation),
        "pages_with_digits_in_diff": pages_with_digits,
        "pages_with_negation_or_condition_in_diff": pages_with_negation,
        "matched_terms_in_diff": [t for t in NEGATION_CONDITION_TERMS if t in all_matched_terms],
        "left_environment": env_a,
        "right_environment": env_b,
        "environment_mismatches": env_mismatches,
        "left_document_fingerprint": doc_a.get("document_fingerprint", ""),
        "right_document_fingerprint": doc_b.get("document_fingerprint", ""),
        "decision_policy_note": DECISION_POLICY_NOTE,
        "page_diffs": page_diffs,
    }

    if cited_map is not None:
        out["citations_provided"] = True
        out["citation_line_reference"] = "left"
        out["cited_lines_different_count"] = len(cited_diff_pages)
        out["other_lines_only_different_count"] = len(other_diff_pages)
        out["cited_lines_different_pages"] = cited_diff_pages
        out["other_lines_only_different_pages"] = other_diff_pages
    else:
        out["citations_provided"] = False

    return out


def save_json_atomic(path, obj):
    return write_atomic(path, jsjson.pretty(obj))
