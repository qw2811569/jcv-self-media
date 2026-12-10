"""逐字引文核對。只容許空白與全半形標點的差異，不做任何語義比對。

引文必須是原文裡**完整的一句**（或連續幾句）。只比子字串不夠：中文截一段就能把「不會供不應求」變成
「會供不應求」、把「若客戶延後，營收將下滑」的條件截掉、把「公司否認『…』」裡的那句單獨拿出來。
"""

from __future__ import annotations

import re

from .common import RelayError, is_iso_date, sha256

# 全形 ASCII 標點（U+FF01–FF5E 中的標點）與半形 CJK 標點；字母、數字不轉，避免把內容也正規化掉。
_PUNCT = {cp: chr(cp - 0xFEE0) for cp in range(0xFF01, 0xFF5F) if not chr(cp - 0xFEE0).isalnum()}
_PUNCT.update({0xFF61: "。", 0xFF62: "「", 0xFF63: "」", 0xFF64: "、", 0xFF65: "・"})
# 英文句點不算句界：縮寫（Mr.、Corp.）分不乾淨，寧可整段當一句。
SENTENCE = set("。!?;")
# 句尾標點只准省略這幾個；問號、驚嘆號省掉會把問句變成肯定句。
OMIT = set("。;.")
PAIRS = {"「": "」", "『": "』", "(": ")", "《": "》", "〈": "〉", "【": "】", "[": "]", "{": "}", "〔": "〕", "〖": "〗", "«": "»", "‹": "›"}
# 這些引號開與關常常打成同一個字，配對會配錯；改成「第一個到最後一個」之間都不准切。
QUOTES = (set('"“”„‟〝〞〟'), set("'‘’‚‛"))
MIN_CHARS, MAX_CHARS = 6, 600


def _ascii_word(ch):
    return ch.isascii() and ch.isalnum()


def normalize(text):
    """回 (正規化字串, 每個字元在原文的位置, 每個字元前面隔了幾個換行)。

    空白整段拿掉；只有夾在兩個英數字中間的空白留成一格，所以「1 2」不會變成「12」。
    """
    chars, where, breaks = [], [], []
    pending, newline = False, 0
    for i, ch in enumerate(text):
        if ch.isspace():
            pending = True
            newline += ch in "\n\u2028\u2029\x85"
            continue
        ch = _PUNCT.get(ord(ch), ch)
        if pending and chars and _ascii_word(chars[-1]) and _ascii_word(ch):
            chars.append(" ")
            where.append(i)
            breaks.append(newline)
            newline = 0
        chars.append(ch)
        where.append(i)
        breaks.append(newline)
        pending, newline = False, 0
    return "".join(chars), where, breaks


def _spans(norm, where, breaks):
    """正規化字串裡每一句的 (起, 迄)。引號、括號裡的句號不算句尾。

    句界只有兩種：句尾標點、空行。換行本身不是（硬換行會把一句切兩半）。引號跨段也不切；
    括號沒關好就整段到底當一句，寧可少幾句能引，不放過截句。
    """
    quoted, spans, start, stack = _quoted(norm, where), [], 0, []
    for i, ch in enumerate(norm):
        if stack and ch == stack[-1]:
            stack.pop()
        elif ch in PAIRS:
            stack.append(PAIRS[ch])
        last = i + 1 == len(norm)
        ends = not last and (breaks[i + 1] >= 2 or (ch in SENTENCE and norm[i + 1] not in SENTENCE))
        if last or (ends and not stack and not any(a <= i < b for a, b in quoted)):
            spans.append((start, i + 1))
            start = i + 1
    out = []
    for a, b in spans:
        while a < b and norm[a] == " ":
            a += 1
        if b > a:
            out.append((a, b))
    return out


def _apostrophe(norm, where, i):
    """it's、don't 這種英文縮寫的撇號：前面緊貼字母、後面緊貼固定字尾。其他一律當引號。"""
    if not 0 < i < len(norm) - 1 or where[i] - where[i - 1] != 1 or not norm[i - 1].isascii() or not norm[i - 1].isalpha():
        return False
    tail, k = "", i + 1
    while k < len(norm) and where[k] - where[k - 1] == 1 and norm[k].isascii() and norm[k].isalpha():
        tail += norm[k].lower()
        k += 1
    return tail in ("s", "t", "re", "ve", "ll", "d", "m")


def _quoted(norm, where):
    """每一類引號從第一個到最後一個的範圍；只有單引號那類要排除英文縮寫。"""
    double, single = QUOTES
    out = []
    for at in ([i for i, ch in enumerate(norm) if ch in double],
               [i for i, ch in enumerate(norm) if ch in single and not _apostrophe(norm, where, i)]):
        if len(at) > 1:
            out.append((at[0], at[-1]))
    return out


def _content(norm):
    return sum(1 for ch in norm if ch.isalnum())


def sentences(text):
    """把原文切成可引用的整句（原文 bytes，不改字）；給提示詞用，每一句都保證核得過。"""
    norm, where, breaks = normalize(text)
    out = [text[where[a]:where[b - 1] + 1] for a, b in _spans(norm, where, breaks) if _content(norm[a:b]) >= MIN_CHARS]
    return [sentence for sentence in out if len(sentence) <= MAX_CHARS]


def find(quote, text):
    """在一段原文裡找整句引文。回 dict：ok、code、start／end（原文位置）。"""
    needle, _, _ = normalize(quote)
    if _content(needle) < MIN_CHARS:
        return {"ok": False, "code": "quote_too_short"}
    hay, where, breaks = normalize(text)
    spans = _spans(hay, where, breaks)
    starts = {a for a, _ in spans}
    ends = {}
    for a, b in spans:
        ends[b] = b
        # 句號、分號可省略；導出時一律補回原文的句尾。
        cut = b
        while cut > a and hay[cut - 1] in OMIT:
            cut -= 1
            ends[cut] = b
    at, seen = hay.find(needle), False
    while at != -1:
        seen = True
        if at in starts and at + len(needle) in ends:
            return {"ok": True, "code": "verbatim", "start": where[at], "end": where[ends[at + len(needle)] - 1] + 1}
        at = hay.find(needle, at + 1)
    return {"ok": False, "code": "quote_not_whole_sentence" if seen else "quote_not_found"}


def check(citation, records, mode="article"):
    """核一筆引文。文章模式不跨筆拼湊；簡報模式以整頁為證據並只標出完整行位置。"""
    if mode == "article":
        record = records.get(citation["record"])
        if record is None:
            return {"ok": False, "code": "record_unknown"}
        result = {"ok": False, "code": "quote_not_found"}
        for field in ("text", "title"):
            value = record.get(field)
            if not isinstance(value, str):
                continue
            got = find(citation["quote"], value)
            if got["ok"]:
                # 留原文的那一段，不留模型打的版本；之後導出一律用這段。
                return dict(got, field=field, record_id=record["id"], source_text=value[got["start"]:got["end"]])
            if result["code"] == "quote_not_found":
                result = got
        return result
    if mode == "deck":
        return check_deck(citation, records)
    raise RelayError("citation_mode", str(mode))


_DECK_HEX64 = re.compile(r"[a-f0-9]{64}\Z")
_DECK_TEXT_SOURCES = ("unknown", "text_layer", "image_ocr")
_DECK_ORIGINALS = ("not_on_hand", "verified")
FOOTNOTE_CANDIDATES_DISCLAIMER = (
    "僅依簡單關鍵字提示，可能漏列或多列，請以整頁原文（evidence_text）為準；"
    "候選為空不代表沒有註解。"
)


def line_records(page_text):
    """將整頁文字拆成含起迄字元位置與 1-based 行號的列表（去 Unicode 首尾空白）。"""
    rows = []
    offset = 0
    for line_no, raw in enumerate(page_text.splitlines(keepends=True), 1):
        stripped = raw.strip()
        if stripped:
            lead_ws = len(raw) - len(raw.lstrip())
            trail_ws = len(raw) - len(raw.rstrip())
            c_start = offset + lead_ws
            c_end = offset + len(raw) - trail_ws
        else:
            c_start = offset
            c_end = offset
        rows.append({
            "line_number": line_no,
            "line_start": offset,
            "line_end": offset + len(raw),
            "c_start": c_start,
            "c_end": c_end,
            "stripped": stripped,
            "is_blank": not stripped,
        })
        offset += len(raw)
    return rows


def _line_spans_in_norm(page_text):
    hay, where, _ = normalize(page_text)
    starts = {}
    ends = {}
    k = 0
    n_hay = len(hay)
    for row in line_records(page_text):
        if row["is_blank"]:
            continue
        cs = row["c_start"]
        ce = row["c_end"]
        lno = row["line_number"]
        while k < n_hay and (where[k] < cs or (where[k] == cs and hay[k] == " ")):
            k += 1
        a = k
        while k < n_hay and where[k] < ce:
            k += 1
        b = k
        if a < b:
            starts[a] = (cs, lno)
            ends[b] = (ce, lno)
    return hay, starts, ends


def _valid_footnote_disclaimer(disclaimer):
    return isinstance(disclaimer, str) and disclaimer == FOOTNOTE_CANDIDATES_DISCLAIMER


def _validate_deck_page_metadata(page):
    if not isinstance(page, dict):
        return False, "deck_metadata_missing"
    pnum = page.get("page_number")
    if type(pnum) is not int or pnum < 1:
        return False, "deck_metadata_missing"
    if not isinstance(page.get("page_title"), str):
        return False, "deck_metadata_missing"
    ptext = page.get("page_text")
    if not isinstance(ptext, str):
        return False, "deck_metadata_missing"
    if page.get("text_source") not in _DECK_TEXT_SOURCES:
        return False, "deck_metadata_missing"
    disclaimer = page.get("footnote_candidates_disclaimer")
    if not _valid_footnote_disclaimer(disclaimer):
        return False, "deck_metadata_missing"
    candidates = page.get("footnote_candidates")
    if not isinstance(candidates, list):
        return False, "deck_metadata_missing"
    row_by_no = {r["line_number"]: r for r in line_records(ptext) if not r["is_blank"]}
    for cand in candidates:
        if not isinstance(cand, dict):
            return False, "deck_metadata_missing"
        ln = cand.get("line_number")
        s, e = cand.get("start"), cand.get("end")
        if type(ln) is not int or ln not in row_by_no:
            return False, "deck_metadata_missing"
        row = row_by_no[ln]
        if type(s) is not int or type(e) is not int or s != row["c_start"] or e != row["c_end"]:
            return False, "deck_metadata_missing"
        if cand.get("text") != ptext[s:e]:
            return False, "deck_metadata_missing"
    psha = page.get("page_text_sha256")
    if not isinstance(psha, str) or not _DECK_HEX64.match(psha):
        return False, "deck_metadata_missing"
    if psha != sha256(ptext):
        return False, "deck_page_sha256_mismatch"
    return True, None


def _verify_full_page_contract(result):
    if not isinstance(result, dict) or result.get("ok") is not True:
        return False
    evidence = result.get("evidence_text")
    if result.get("mode") != "deck" or result.get("context_required") is not True:
        return False
    if not isinstance(evidence, str) or not evidence.strip():
        return False
    psha = result.get("page_text_sha256")
    if not isinstance(psha, str) or not _DECK_HEX64.match(psha) or psha != sha256(evidence):
        return False
    highlights = result.get("highlights")
    if not isinstance(highlights, list) or not highlights:
        return False
    for h in highlights:
        if not isinstance(h, dict):
            return False
        s, e = h.get("start"), h.get("end")
        ls, le = h.get("line_start"), h.get("line_end")
        if type(s) is not int or type(e) is not int or not (0 <= s < e <= len(evidence)):
            return False
        if type(ls) is not int or type(le) is not int or not (1 <= ls <= le):
            return False
    checks = (
        type(result.get("page_number")) is int and result["page_number"] >= 1,
        isinstance(result.get("page_title"), str),
        isinstance(result.get("doc_id"), str) and bool(result["doc_id"].strip()),
        isinstance(result.get("stock_code"), str) and bool(result["stock_code"].strip()),
        isinstance(result.get("doc_date"), str) and is_iso_date(result["doc_date"]),
        result.get("original") in _DECK_ORIGINALS,
        type(result.get("eligible")) is bool,
        not (result.get("original") == "not_on_hand" and result.get("eligible") is True),
        result.get("text_source") in _DECK_TEXT_SOURCES,
        isinstance(result.get("footnote_candidates"), list),
        _valid_footnote_disclaimer(result.get("footnote_candidates_disclaimer")),
    )
    return all(checks)


def _locate_deck_page_matches(quote, page, expected_page_sha256=None):
    """只在指定簡報頁找完整行定位，回傳 (highlights, err_code)；不單獨建構成功回傳包。"""
    ok_meta, err_code = _validate_deck_page_metadata(page)
    if not ok_meta:
        return None, err_code
    if expected_page_sha256 is not None:
        if not isinstance(expected_page_sha256, str) or expected_page_sha256 != page["page_text_sha256"]:
            return None, "deck_page_sha256_mismatch"
    if not isinstance(quote, str):
        return None, "quote_too_short"
    needle, _, _ = normalize(quote)
    if _content(needle) < MIN_CHARS:
        return None, "quote_too_short"

    page_text = page["page_text"]
    if not page_text.strip():
        return None, "quote_not_found"

    hay, starts, ends = _line_spans_in_norm(page_text)
    highlights = []
    at, seen = hay.find(needle), False
    while at != -1:
        seen = True
        end_at = at + len(needle)
        if at in starts and end_at in ends:
            s_char, l_start = starts[at]
            e_char, l_end = ends[end_at]
            highlights.append({
                "start": s_char,
                "end": e_char,
                "line_start": l_start,
                "line_end": l_end,
            })
        at = hay.find(needle, at + 1)

    if highlights:
        return highlights, None
    return None, ("quote_not_whole_line" if seen else "quote_not_found")


def find_in_deck(quote, deck, page_number=None, *, expected_page_sha256=None):
    """在簡報指定頁定位完整行或連續完整行；結果一律帶整頁 evidence_text，絕不單給引文。"""
    if (
        not isinstance(deck, dict)
        or not isinstance(deck.get("doc_id"), str)
        or not deck["doc_id"].strip()
        or not isinstance(deck.get("stock_code"), str)
        or not deck["stock_code"].strip()
        or not isinstance(deck.get("doc_date"), str)
        or not is_iso_date(deck["doc_date"])
        or deck.get("original") not in _DECK_ORIGINALS
        or type(deck.get("eligible")) is not bool
        or (deck.get("original") == "not_on_hand" and deck.get("eligible") is True)
    ):
        return {"ok": False, "code": "deck_metadata_missing"}
    pages = deck.get("pages")
    if not isinstance(pages, list) or not pages:
        return {"ok": False, "code": "deck_metadata_missing"}

    if page_number is None:
        return {"ok": False, "code": "deck_page_number_required"}
    if type(page_number) is not int or page_number < 1:
        return {"ok": False, "code": "page_unknown"}
    target = next((p for p in pages if isinstance(p, dict) and p.get("page_number") == page_number), None)
    if target is None:
        return {"ok": False, "code": "page_unknown"}

    highlights, err_code = _locate_deck_page_matches(
        quote, target, expected_page_sha256=expected_page_sha256
    )
    if highlights:
        out = {
            "ok": True,
            "code": "verbatim",
            "mode": "deck",
            "context_required": True,
            "evidence_text": target["page_text"],
            "highlights": highlights,
            "doc_id": deck["doc_id"],
            "stock_code": deck["stock_code"],
            "doc_date": deck["doc_date"],
            "original": deck["original"],
            "eligible": deck["eligible"],
            "page_number": target["page_number"],
            "page_title": target["page_title"],
            "page_text_sha256": target["page_text_sha256"],
            "text_source": target["text_source"],
            "footnote_candidates": [dict(c) for c in target["footnote_candidates"]],
            "footnote_candidates_disclaimer": target["footnote_candidates_disclaimer"],
        }
        if not _verify_full_page_contract(out):
            return {"ok": False, "code": "deck_metadata_missing"}
        return out

    if err_code == "quote_not_found" and isinstance(quote, str):
        needle, _, _ = normalize(quote)
        if _content(needle) >= MIN_CHARS and all(
            isinstance(p, dict) and isinstance(p.get("page_text"), str) for p in pages
        ):
            if not any(needle in normalize(p["page_text"])[0] for p in pages) and needle in normalize(
                "\n".join(p["page_text"] for p in pages)
            )[0]:
                return {"ok": False, "code": "quote_cross_page"}
    return {"ok": False, "code": err_code}


def check_deck(citation, decks):
    """簡報模式核對：必填 page_number，必須回傳整頁 evidence_text、highlights 與全部中繼資料。"""
    if not isinstance(citation, dict) or not isinstance(decks, dict):
        return {"ok": False, "code": "record_unknown"}
    rec_key = citation.get("record")
    if not isinstance(rec_key, str):
        return {"ok": False, "code": "record_unknown"}
    deck = decks.get(rec_key)
    if deck is None:
        return {"ok": False, "code": "record_unknown"}
    got = find_in_deck(
        citation.get("quote"),
        deck,
        page_number=citation.get("page_number"),
        expected_page_sha256=citation.get("page_text_sha256"),
    )
    if got["ok"]:
        if not _verify_full_page_contract(got):
            return {"ok": False, "code": "deck_metadata_missing"}
        return dict(got, record_id=deck["doc_id"])
    return got
