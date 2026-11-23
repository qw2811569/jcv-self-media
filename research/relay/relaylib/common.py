"""共用小工具：固定代碼錯誤、台北時間、原子寫檔、文字清洗。"""

from __future__ import annotations

import contextlib
import datetime as dt
import fcntl
import hashlib
import math
import os
from pathlib import Path
import re
import tempfile
import unicodedata

TAIPEI = dt.timezone(dt.timedelta(hours=8))
# 台灣股票代號（四碼，含 00 開頭 ETF 的五六碼）；美股等其他代號只用在觸發器。
TW_CODE = re.compile(r"[0-9]{4,6}[A-Z]?\Z")
ISO_DATE = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}\Z")
SECRET_LIKE = re.compile(
    r"sk-ant-|sk-or-v1-|sk-proj-|gh[pousr]_[A-Za-z0-9]{16}|vercel_blob_|AIza[0-9A-Za-z_\-]{20}|AKIA[0-9A-Z]{12}"
    r"|BEGIN [A-Z ]*PRIVATE KEY|Bearer\s+[A-Za-z0-9._\-]{20}|eyJ[A-Za-z0-9_\-]{20,}\.[A-Za-z0-9_\-]{10,}"
)


class RelayError(Exception):
    """帶固定代碼的錯誤；訊息不含模型原文、金鑰或 stderr。"""

    def __init__(self, code, detail=""):
        super().__init__(code + (":" + detail if detail else ""))
        self.code = code
        self.detail = detail


def sha256(raw):
    return hashlib.sha256(raw if isinstance(raw, bytes) else raw.encode("utf-8")).hexdigest()


def taipei_now():
    return dt.datetime.now(TAIPEI)


def parse_time(text):
    """ISO 8601 含時區；缺時區就拒絕，不猜。"""
    try:
        value = dt.datetime.fromisoformat(text.replace("Z", "+00:00"))
    except (ValueError, AttributeError):
        raise RelayError("bad_timestamp") from None
    if value.tzinfo is None:
        raise RelayError("bad_timestamp", "timezone_required")
    return value.astimezone(TAIPEI)


def is_iso_date(value):
    if not isinstance(value, str) or not ISO_DATE.match(value):
        return False
    try:
        return dt.date.fromisoformat(value).isoformat() == value
    except ValueError:
        return False


def add_days(date, days):
    return (dt.date.fromisoformat(date) + dt.timedelta(days=days)).isoformat()


def day_gap(start, end):
    return (dt.date.fromisoformat(end) - dt.date.fromisoformat(start)).days


def well_formed(value):
    """JSON 值寫得成標準 JSON：沒有孤立代理字元、沒有無限大或 NaN。"""
    if isinstance(value, float):
        return math.isfinite(value)
    if isinstance(value, str):
        return not any(0xD800 <= ord(ch) <= 0xDFFF for ch in value)
    if isinstance(value, dict):
        return all(well_formed(k) and well_formed(v) for k, v in value.items())
    if isinstance(value, (list, tuple)):
        return all(well_formed(item) for item in value)
    return True


def clean_line(value, limit):
    """壓成一行：模型不能靠換行在導出文字裡偽造「對帳：同意」這種欄位。"""
    return " ".join(clean_text(value, limit).split())


def clean_text(value, limit):
    """模型文字當不可信資料：去掉控制字元與雙向覆寫字元，限制長度。"""
    if not isinstance(value, str):
        raise RelayError("text_type")
    kept = "".join(ch for ch in value if ch in "\n\t" or unicodedata.category(ch) not in ("Cc", "Cf", "Cs", "Co"))
    kept = kept.strip()
    if len(kept) > limit:
        raise RelayError("text_too_long")
    if SECRET_LIKE.search(kept):
        raise RelayError("secret_like")
    return kept


def safe_dir(path):
    """建立（或沿用）0700 目錄；拒絕 symlink。"""
    path = Path(path)
    if path.is_symlink():
        raise RelayError("state_symlink")
    path.mkdir(parents=True, exist_ok=True, mode=0o700)
    if not path.is_dir():
        raise RelayError("state_not_directory")
    return path


def write_atomic(path, raw):
    path = Path(path)
    if path.is_symlink():
        raise RelayError("state_symlink")
    data = raw if isinstance(raw, bytes) else raw.encode("utf-8")
    fd, temp = tempfile.mkstemp(prefix=".tmp-", dir=str(path.parent))
    try:
        with os.fdopen(fd, "wb") as stream:
            stream.write(data)
            stream.flush()
            os.fsync(stream.fileno())
        os.chmod(temp, 0o600)
        os.replace(temp, path)
    except BaseException:
        with contextlib.suppress(OSError):
            os.unlink(temp)
        raise
    return sha256(data)


@contextlib.contextmanager
def locked(directory, name):
    """同一台機器上的跨程序鎖；鎖檔本身不放資料。"""
    directory = safe_dir(directory)
    path = directory / (".lock-" + name)
    flags = os.O_RDWR | os.O_CREAT | getattr(os, "O_NOFOLLOW", 0)
    fd = os.open(str(path), flags, 0o600)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX)
        yield
    finally:
        os.close(fd)
