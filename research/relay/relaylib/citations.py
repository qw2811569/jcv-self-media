"""逐字引文核對。只容許空白與全半形標點的差異，不做任何語義比對。

除了「逐字出現」，還要求引文頭尾落在標點邊界上：中文沒有空格，截一段子字串就能把
「不會供不應求」變成「會供不應求」、把「5.3%」變成「5」，逐字比對抓不到，所以另外擋。
"""

from __future__ import annotations

# 全形 ASCII 標點（U+FF01–FF5E 中的標點）與半形 CJK 標點；字母、數字不轉，避免把內容也正規化掉。
_PUNCT = {cp: chr(cp - 0xFEE0) for cp in range(0xFF01, 0xFF5F) if not chr(cp - 0xFEE0).isalnum()}
_PUNCT.update({0xFF61: "。", 0xFF62: "「", 0xFF63: "」", 0xFF64: "、", 0xFF65: "・"})
BOUNDARY = set("。！？!?；;，,、：:.（）()「」『』《》〈〉【】[]—…|~／/")
SENTENCE = set("。！？!?；;\n")
MIN_CHARS = 6


def _ascii_word(ch):
    return ch.isascii() and ch.isalnum()


def normalize(text):
    """回 (正規化字元, 每個字元在原文的位置, 每個字元前面是否有換行)。

    空白整段拿掉；只有夾在兩個英數字中間的空白留成一格，所以「1 2」不會變成「12」。
    """
    chars, where, breaks = [], [], []
    pending, newline = False, False
    for i, ch in enumerate(text):
        if ch.isspace():
            pending = True
            newline = newline or ch in "\n\r"
            continue
        ch = _PUNCT.get(ord(ch), ch)
        if pending and chars and _ascii_word(chars[-1]) and _ascii_word(ch):
            chars.append(" ")
            where.append(i)
            breaks.append(newline)
            newline = False
        chars.append(ch)
        where.append(i)
        breaks.append(newline)
        pending = newline = False
    return "".join(chars), where, breaks


def _is_boundary(ch, left, right):
    """數字裡的 . , : / 不算標點（1,234.5、10:30）。"""
    if ch not in BOUNDARY:
        return False
    if ch in ".,:/~" and left.isdigit() and right.isdigit():
        return False
    return True


def _edges_ok(text, breaks, start, end):
    """引文頭尾要在標點或換行邊界；回 (可用, 是否整句)。"""
    before = text[start - 1] if start else ""
    after = text[end] if end < len(text) else ""
    first, last = text[start], text[end - 1]

    def at(i):
        return text[i] if 0 <= i < len(text) else ""

    head = (not before or breaks[start] or _is_boundary(before, at(start - 2), first)
            or _is_boundary(first, before, at(start + 1)))
    tail = (not after or (end < len(breaks) and breaks[end]) or _is_boundary(after, last, at(end + 1))
            or _is_boundary(last, at(end - 2), after))
    full_head = not before or breaks[start] or before in SENTENCE
    full_tail = not after or (end < len(breaks) and breaks[end]) or after in SENTENCE or last in SENTENCE
    return head and tail, full_head and full_tail


def find(quote, text):
    """在一段原文裡找引文。回 dict：ok、code、full_sentence、start／end（原文位置）。"""
    needle, _, _ = normalize(quote)
    if len(needle.strip("".join(BOUNDARY))) < MIN_CHARS:
        return {"ok": False, "code": "quote_too_short"}
    hay, where, breaks = normalize(text)
    at, seen = hay.find(needle), False
    while at != -1:
        seen = True
        good, full = _edges_ok(hay, breaks, at, at + len(needle))
        if good:
            return {"ok": True, "code": "verbatim", "full_sentence": full,
                    "start": where[at], "end": where[at + len(needle) - 1] + 1}
        at = hay.find(needle, at + 1)
    return {"ok": False, "code": "quote_cut_mid_phrase" if seen else "quote_not_found"}


def check(citation, records):
    """核一筆引文。records 是本輪小包的 {編號: record}；只看該筆的 title／text，不跨筆拼湊。"""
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
