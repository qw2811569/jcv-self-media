"""逐字引文核對。只容許空白與全半形標點的差異，不做任何語義比對。

引文必須是原文裡**完整的一句**（或連續幾句）。只比子字串不夠：中文截一段就能把「不會供不應求」變成
「會供不應求」、把「若客戶延後，營收將下滑」的條件截掉、把「公司否認『…』」裡的那句單獨拿出來。
"""

from __future__ import annotations

# 全形 ASCII 標點（U+FF01–FF5E 中的標點）與半形 CJK 標點；字母、數字不轉，避免把內容也正規化掉。
_PUNCT = {cp: chr(cp - 0xFEE0) for cp in range(0xFF01, 0xFF5F) if not chr(cp - 0xFEE0).isalnum()}
_PUNCT.update({0xFF61: "。", 0xFF62: "「", 0xFF63: "」", 0xFF64: "、", 0xFF65: "・"})
SENTENCE = set("。!?;")
# 句尾標點只准省略這幾個；問號、驚嘆號省掉會把問句變成肯定句。
OMIT = set("。;.")
PAIRS = {"「": "」", "『": "』", "(": ")", "《": "》", "〈": "〉", "【": "】", "[": "]", "“": "”", "‘": "’", '"': '"'}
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

    換行本身不是句界（硬換行會把一句切兩半），要前一行已經收尾、或隔了空行才切。
    """
    spans, start, stack = [], 0, []
    for i, ch in enumerate(norm):
        if i > start and (breaks[i] >= 2 or (breaks[i] and not stack and norm[i - 1] in SENTENCE | {"."})):
            spans.append((start, i))
            start, stack = i, []
        if stack and ch == stack[-1]:
            stack.pop()
        elif ch in PAIRS:
            stack.append(PAIRS[ch])
        last = i + 1 == len(norm)
        # 英文句號：後面真的有空白、而且下一個字是大寫才算，小數點與縮寫不算。
        period = ch == "." and not last and where[i + 1] - where[i] > 1 and norm[i + 1].isupper()
        if last or ((ch in SENTENCE or period) and not stack and norm[i + 1] not in SENTENCE):
            spans.append((start, i + 1))
            start = i + 1
    out = []
    for a, b in spans:
        while a < b and norm[a] == " ":
            a += 1
        if b > a:
            out.append((a, b))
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


def check(citation, records):
    """核一筆引文。records 是本輪小包的 {編號: record}；只看該筆的 text／title，不跨筆拼湊。"""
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
