"""和 JavaScript `JSON.parse`／`JSON.stringify` 對齊的嚴格 JSON。

P1 的 `source_sha` 是 `sha256(JSON.stringify({as_of,sources,records,gaps}))`，Python 端要算出同一個值，
數字寫法與「像整數的鍵」排序都要跟 JS 一樣；做不到的輸入（超過 2^53 的整數）直接拒絕，不猜。
"""

from __future__ import annotations

import json
import math
import re

from .common import RelayError, sha256

SAFE_INT = 2 ** 53 - 1
INDEX_KEY = re.compile(r"^(0|[1-9]\d{0,9})$")


def loads(raw):
    """嚴格解析：UTF-8、不收重複鍵、NaN／Infinity。"""
    if isinstance(raw, bytes):
        try:
            raw = raw.decode("utf-8")
        except UnicodeDecodeError:
            raise RelayError("json_utf8") from None

    def pairs(items):
        out = {}
        for key, value in items:
            if key in out:
                raise RelayError("json_duplicate_key")
            out[key] = value
        return out

    def constant(_):
        raise RelayError("json_constant")

    def number(text):
        # 1e999 在 Python 會變成無限大，之後寫檔才爆；一開始就拒收。
        value = float(text)
        if not math.isfinite(value):
            raise RelayError("json_constant")
        return value

    try:
        return json.loads(raw, object_pairs_hook=pairs, parse_constant=constant, parse_float=number)
    except (ValueError, RecursionError):
        raise RelayError("json_invalid") from None


def _number(value):
    if isinstance(value, int):
        if abs(value) > SAFE_INT:
            raise RelayError("json_number_unsafe")
        return str(value)
    if not math.isfinite(value):
        raise RelayError("json_constant")
    if value == 0:
        return "0"
    if value == int(value) and abs(value) < 1e21:
        if abs(value) > SAFE_INT:
            raise RelayError("json_number_unsafe")
        return str(int(value))
    # repr 與 JS 都用最短可還原位數，差別只在何時換成指數寫法。
    mantissa, _, exponent = repr(abs(value)).partition("e")
    whole, _, fraction = mantissa.partition(".")
    digits = (whole + fraction).lstrip("0")
    point = len(whole) + int(exponent or 0)
    point -= len(whole + fraction) - len((whole + fraction).lstrip("0"))
    digits = digits.rstrip("0")
    if 0 < point <= 21:
        text = digits[:point] + "." + digits[point:] if len(digits) > point else digits + "0" * (point - len(digits))
    elif -6 < point <= 0:
        text = "0." + "0" * -point + digits
    else:
        power = point - 1
        text = digits[0] + ("." + digits[1:] if len(digits) > 1 else "") + "e" + ("+" if power >= 0 else "-") + str(abs(power))
    return ("-" if value < 0 else "") + text


def _key_order(keys):
    index = [k for k in keys if INDEX_KEY.match(k) and int(k) < 2 ** 32 - 1]
    return sorted(index, key=int) + [k for k in keys if k not in set(index)]


def stringify(value):
    if value is None:
        return "null"
    if value is True:
        return "true"
    if value is False:
        return "false"
    if isinstance(value, (int, float)):
        return _number(value)
    if isinstance(value, str):
        return _string(value)
    if isinstance(value, (list, tuple)):
        return "[" + ",".join(stringify(item) for item in value) + "]"
    if isinstance(value, dict):
        return "{" + ",".join(_string(k) + ":" + stringify(value[k]) for k in _key_order(list(value))) + "}"
    raise RelayError("json_type")


def _string(value):
    # well-formed JSON.stringify 會把孤立代理字元寫成 \udXXX 跳脫。
    text = json.dumps(value, ensure_ascii=False)
    return re.sub("[\ud800-\udfff]", lambda m: "\\u%04x" % ord(m.group()), text)


def canonical(value):
    """鍵排序的固定寫法，供本程式自己的指紋使用（不是 P1 的算法）。"""
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False)


def fingerprint(value):
    return sha256(canonical(value))


def pretty(value):
    return json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False) + "\n"
