#!/usr/bin/env python3
"""回流候選獨立回原件核實（RS-40）：接在 intake 收件之後，不改收件語意。

只管四件事：核實工作單、核實紀錄格式、指紋與差異比對、狀態轉換。
不上網、不讀 DNS；原件由驗證者自己取得後以本機檔案交入，本工具只算 SHA-256。
核實結果不等於採用：不改 intake 收據、不改 pr_eligible、不改任何研究規則。
"""

import argparse
from contextlib import contextmanager
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import sys
import unicodedata
from urllib.parse import urlsplit
import uuid

import intake
import pilot_projection


ROOT = intake.ROOT
ORDER_SCHEMA = "rs.verification-order/v1"
INPUT_SCHEMA = "rs.verification-input/v1"
RECORD_SCHEMA = "rs.verification-record/v1"
EXPORT_DIR = "research/improvement/portable/verifications"
PILOT_AREA = "research/improvement/pilot-v2/"
CONCLUSIONS = ("verified", "contradicted", "unverified")
CLASSES = ("release_payload", "publisher_original", "custody_snapshot")
KINDS = ("human", "agent", "tool")
RELATIONS = ("none", "forwarder", "same_platform_other_session", "same_session", "author_identity")
COMPARE_KINDS = ("number", "date", "text", "set", "sha256")
REASONS = (
    "original_not_obtained", "official_original_missing", "custody_snapshot_matches_only",
    "original_newer_than_claim", "original_older_than_claim", "period_not_comparable",
    "verifier_not_independent_enough", "source_not_cited", "class_not_valid_for_assertion",
    "attestation_incomplete", "no_comparison", "verifier_judgment", "verified_all_match",
    "contradicted_same_period",
    "claim_values_not_covered", "self_referential_original", "manual_check_required",
)
NOT_PROVEN = [
    "驗證者代稱與關係是驗證者自述；工具只檢查它與收據已知的來件身分是否衝突，不證實身分",
    "publisher_original 的『確實來自發行者』是驗證者聲明；工具只證檔案 SHA-256 與比對結果",
    "核實結果不等於採用；pr_eligible、研究規則與已發布包均未更動",
    "custody_snapshot 只證本 repo 已保管快照；不證官方原件相同",
    "外部事實只核工單明確宣告的結構化主張欄位；自由文字主張一律需人工核對，工具不自動 verified／contradicted",
    "鏈尾錨點只擋單方刪尾；能同時改紀錄與錨點的人只能靠 Git 歷史發現",
]
MAX_FILE_BYTES = 256 * 1024 * 1024


class Refused(ValueError):
    """可對人說明的拒絕；訊息只含固定代碼，不含來件文字。"""


HASH_TOKEN = re.compile(r"(?<![A-Za-z0-9_-])(?:(?:wo|v|r)-)?[0-9a-f]{32,64}(?![A-Za-z0-9_-])")


def safe_scan(text):
    """intake.scan，但先遮掉獨立的 32～64 位十六進位指紋。

    指紋偶爾會含連續 16 個數字而撞上卡號樣式（假陽性）；工單、紀錄、收據 ID（wo-／v-／r- 加十六進位）一併遮；
    其他前綴的字串（如 sk-…）不遮，仍會被攔。
    """
    return intake.scan(HASH_TOKEN.sub("HASH", text))


def now():
    return datetime.now(timezone.utc).isoformat()


def sha_file(path, limit=MAX_FILE_BYTES):
    """O_NOFOLLOW 開普通檔，串流算 SHA-256；不複製、不保存原件內容。"""
    try:
        fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    except OSError:
        raise Refused("original_file_unreadable")
    if not stat.S_ISREG(os.fstat(fd).st_mode):
        os.close(fd)
        raise Refused("original_file_not_regular")
    with os.fdopen(fd, "rb") as stream:
        digest, size = hashlib.sha256(), 0
        while True:
            chunk = stream.read(1 << 20)
            if not chunk:
                break
            size += len(chunk)
            if size > limit:
                raise Refused("original_file_too_large")
            digest.update(chunk)
    return digest.hexdigest(), size


# ---------------------------------------------------------------- 期間與比對

def period_span(value):
    """YYYY、YYYY-MM、YYYY-MM-DD、YYYYQn、YYYYHn → (起日, 迄日)；其他回 None。"""
    if not isinstance(value, str):
        return None
    try:
        if re.fullmatch(r"\d{4}", value):
            y = int(value)
            return date(y, 1, 1), date(y, 12, 31)
        if re.fullmatch(r"\d{4}-\d{2}", value):
            y, m = int(value[:4]), int(value[5:])
            start = date(y, m, 1)
            return start, (date(y + (m == 12), m % 12 + 1, 1) - timedelta(days=1))
        if re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
            d = date.fromisoformat(value)
            return d, d
        m = re.fullmatch(r"(\d{4})Q([1-4])", value)
        if m:
            y, q = int(m[1]), int(m[2])
            start = date(y, 3 * q - 2, 1)
            end = date(y + (q == 4), (3 * q) % 12 + 1, 1) - timedelta(days=1)
            return start, end
        m = re.fullmatch(r"(\d{4})H([12])", value)
        if m:
            y, h = int(m[1]), int(m[2])
            return (date(y, 1, 1), date(y, 6, 30)) if h == 1 else (date(y, 7, 1), date(y, 12, 31))
    except ValueError:
        return None
    return None


def valid_period(value):
    return period_span(value) is not None


def alignment(claimed, original):
    """新舊資料期間的關係；無法解析或涵蓋區間不同就如實回 unknown，不猜。

    兩邊都是區間時必須整段相同才算同期（全年 ≠ 單季）；任一邊是單日時點（如『截至 2026-06-30』
    的累計值）只比截止日。
    """
    a, b = period_span(claimed), period_span(original)
    if a is None or b is None:
        return "unknown"
    if a == b:
        return "same_period"
    if a[1] == b[1]:
        return "same_period" if (a[0] == a[1] or b[0] == b[1]) else "unknown"
    return "original_newer" if b[1] > a[1] else "original_older"


def canon_text(value):
    return re.sub(r"\s+", " ", unicodedata.normalize("NFKC", value)).strip()


def canon_number(value):
    cleaned = unicodedata.normalize("NFKC", value).replace(",", "").replace("%", "").strip()
    return Decimal(cleaned)


def compare(row):
    """型別化比對，回傳 (match, diff)；diff 只描述差異，不含原件全文。"""
    kind, claimed, original = row["kind"], row["claimed"], row["original"]
    try:
        if kind == "number":
            a, b = canon_number(claimed), canon_number(original)
            return a == b, None if a == b else f"差 {b - a}（原件 {b}，宣稱 {a}）"
        if kind == "date":
            a, b = date.fromisoformat(claimed), date.fromisoformat(original)
            return a == b, None if a == b else f"相差 {(b - a).days} 日（原件 {b}，宣稱 {a}）"
        if kind == "sha256":
            a, b = claimed.strip().lower(), original.strip().lower()
            return a == b, None if a == b else "指紋不同"
        if kind == "set":
            a = sorted({canon_text(x) for x in claimed.split("|")})
            b = sorted({canon_text(x) for x in original.split("|")})
            return a == b, None if a == b else f"只在宣稱：{sorted(set(a) - set(b))}；只在原件：{sorted(set(b) - set(a))}"
    except (InvalidOperation, ValueError):
        return False, "無法依型別解析"
    a, b = canon_text(claimed), canon_text(original)
    return a == b, None if a == b else "文字不同（正規化後）"


# ---------------------------------------------------------------- 私有儲存

@contextmanager
def locked_store(repo):
    tmp = repo / ".tmp"
    try:
        tmp.mkdir(mode=0o700)
    except FileExistsError:
        pass
    if tmp.is_symlink() or not tmp.is_dir():
        raise ValueError("unsafe_tmp_directory")
    store = tmp / "feedback-verification"
    intake.private_dir(store)
    for sub in ("orders", "records", "heads"):
        intake.private_dir(store / sub)
    fd = os.open(store / ".lock", os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, "rb") as lock:
        info = os.fstat(lock.fileno())
        if not stat.S_ISREG(info.st_mode) or info.st_uid != os.geteuid() or info.st_mode & 0o077:
            raise ValueError("unsafe_lock")
        fcntl.flock(lock, fcntl.LOCK_EX)
        recover_pending(store)  # 上次寫入中斷：先補完，後續讀寫才看得到一致的鏈
        yield store


def read_json(path, canonical=False):
    """讀 JSON；canonical=True 時要求檔案就是工具寫出的規範位元組，多一個空白也算被改過。"""
    if path.is_symlink() or not path.is_file():
        raise ValueError("unsafe_file")
    raw = path.read_bytes()
    value = json.loads(raw)
    if canonical and raw != intake.encoded(value):
        raise ValueError("not_canonical_bytes")
    return value


def record_digest(record):
    body = {k: v for k, v in record.items() if k != "record_sha256"}
    return intake.fingerprint(body)


def head_digest(order_id, chain):
    return {"order_id": order_id, "records": len(chain), "head_sha256": chain[-1]["record_sha256"] if chain else None}


def load_chain(records_dir, order_id, head=None, exact=False):
    """逐筆驗 seq、前筆指紋、檔名與自身指紋；任何缺口或改動都 fail closed。

    head 是另存的鏈尾錨點（筆數與鏈尾指紋）：少於錨點筆數＝尾端被刪或整條鏈消失，拒絕回退。
    exact=True 用於已提交匯出，筆數必須與錨點完全相同；私密區允許比錨點多一筆（寫入中斷）。
    """
    chain, previous = [], None
    if records_dir.is_symlink():
        raise ValueError("unsafe_history")
    if records_dir.exists():
        for seq, path in enumerate(sorted(p for p in records_dir.glob("*.json")), 1):
            record = read_json(path, canonical=True)
            if (record.get("schema") != RECORD_SCHEMA or record.get("order_id") != order_id
                    or record.get("seq") != seq or record.get("prev_record_sha256") != previous
                    or record.get("record_sha256") != record_digest(record)
                    or path.name != f"{seq:04d}-{record['record_id']}.json"):
                raise ValueError("record_chain_integrity")
            chain.append(record)
            previous = record["record_sha256"]
    if head is not None:
        if head.is_file():
            anchor = read_json(head, canonical=True)
            if (set(anchor) != {"order_id", "records", "head_sha256"} or anchor["order_id"] != order_id
                    or type(anchor["records"]) is not int or not 0 <= anchor["records"] <= len(chain)
                    or (exact and anchor["records"] != len(chain))):
                raise ValueError("record_chain_rolled_back")
            if anchor["records"] and chain[anchor["records"] - 1]["record_sha256"] != anchor["head_sha256"]:
                raise ValueError("record_chain_rolled_back")
        elif chain or exact:
            raise ValueError("record_chain_head_missing")
    return chain


def atomic_write(path, raw):
    """先寫同目錄暫存檔、fsync，再 rename；讀者只會看到舊檔或完整新檔。"""
    pending = path.with_name(path.name + ".tmp-" + uuid.uuid4().hex)
    intake.private_write(pending, raw)
    os.replace(pending, path)


def recover_pending(store):
    """append 先寫『意圖檔』（整筆紀錄＋新錨點），再寫紀錄檔、換錨點、刪意圖檔。

    任何一步中斷，下次進鎖時依意圖檔補完；意圖檔與現有檔案矛盾就 fail closed。
    """
    heads = store / "heads"
    RECOVERY_FAILED.clear()
    for path in sorted(heads.glob("*.pending")):
        # 一張工單補不完只讓那張工單 fail closed，不鎖死整個私密區。
        name = path.name[:-len(".pending")]
        try:
            recover_one(store, path)
        except (OSError, ValueError, KeyError, TypeError):
            RECOVERY_FAILED[name] = "pending_recovery_failed"


def recover_one(store, path):
    heads = store / "heads"
    if path.is_symlink():
        raise ValueError("unsafe_history")
    pending = read_json(path, canonical=True)
    if set(pending) != {"record", "head"}:
        raise ValueError("pending_record_invalid")
    record, anchor = pending["record"], pending["head"]
    order_id = record["order_id"]
    if (not intake.matches(r"wo-[a-f0-9]{32}", order_id) or path.name != order_id + ".pending"
            or not (store / "orders" / (order_id + ".json")).is_file()
            or record.get("schema") != RECORD_SCHEMA or record_digest(record) != record["record_sha256"]
            or anchor != {"order_id": order_id, "records": record["seq"], "head_sha256": record["record_sha256"]}):
        raise ValueError("pending_record_invalid")
    directory = store / "records" / order_id
    intake.private_dir(directory)
    target = directory / f"{record['seq']:04d}-{record['record_id']}.json"
    existing = load_chain(directory, order_id)
    if len(existing) == record["seq"]:
        if existing[-1] != record:
            raise ValueError("pending_record_conflict")
    elif len(existing) == record["seq"] - 1 and (not existing or record["prev_record_sha256"] == existing[-1]["record_sha256"]):
        atomic_write(target, intake.encoded(record))
    else:
        raise ValueError("pending_record_conflict")
    write_head(heads / (order_id + ".json"), anchor)
    path.unlink()


RECOVERY_FAILED = {}


def private_chain(store, order_id):
    if order_id in RECOVERY_FAILED:
        raise ValueError(RECOVERY_FAILED[order_id])
    return load_chain(store / "records" / order_id, order_id, store / "heads" / (order_id + ".json"))


def write_head(path, anchor):
    """原子換新錨點；先寫暫存再 rename，鏈尾只會往前。"""
    pending = path.with_name(path.name + ".pending-" + uuid.uuid4().hex)
    intake.private_write(pending, intake.encoded(anchor))
    os.replace(pending, path)


def load_order(path):
    order = read_json(path, canonical=True)
    body = {k: v for k, v in order.items() if k != "order_sha256"}
    if (order.get("schema") != ORDER_SCHEMA or order.get("order_sha256") != intake.fingerprint(body)
            or path.name != order["order_id"] + ".json"):
        raise ValueError("order_integrity")
    return order


# ---------------------------------------------------------------- 讀收據（唯讀）

def load_receipt_original(intake_root, receipt_id):
    """只核並回讀私有收據和原始 bytes，包含待補件。"""
    if not intake.matches(r"r-[a-f0-9]{32}", receipt_id):
        raise Refused("receipt_id_format")
    store = Path(intake_root) / ".tmp" / "feedback-intake"
    directory = store / receipt_id
    for path in (store, directory):
        if path.is_symlink() or not path.is_dir():
            raise Refused("receipt_not_found")
        info = path.lstat()
        if info.st_uid != os.geteuid() or info.st_mode & 0o077:
            raise Refused("receipt_store_permissions")
    receipt = read_json(directory / "receipt.json")
    if receipt["receipt_id"] != receipt_id:
        raise Refused("receipt_id_mismatch")
    raw_path = directory / "original.bin"
    if raw_path.is_symlink() or not raw_path.is_file():
        raise Refused("original_missing")
    raw = raw_path.read_bytes()
    if hashlib.sha256(raw).hexdigest() != receipt["original_sha256"] or len(raw) != receipt["original_bytes"]:
        raise Refused("original_sha_mismatch")
    return receipt, raw


def load_receipt(intake_root, receipt_id):
    """只讀已保全且通過去敏的來件，供 frame 與獨立核實。"""
    receipt, raw = load_receipt_original(intake_root, receipt_id)
    if (receipt["disposition"] not in ("received", "duplicate") or receipt["errors"] or receipt["conflicts"]
            or receipt["scan_findings"]):
        # 退補、衝突、隔離件不能開工單；敏感件須先隔離去敏，不夾入任務或 PR。
        raise Refused("receipt_not_verifiable_" + receipt["disposition"])
    if intake.scan(raw.decode("utf-8", errors="replace")):
        raise Refused("receipt_not_verifiable_sensitive")
    return receipt, raw


def producer_of(receipt, data):
    supplement = receipt.get("supplemental") or {}
    claimed = receipt.get("claimed") or {}
    claimed_platform = data.get("platform") if data.get("platform") != "unknown" else None
    return {
        "platform": supplement.get("platform") or claimed_platform,
        "claimed_platform": data.get("platform"),
        "model_display": data.get("model_display"),
        "run_id": data.get("run_id"),
        "export_or_checkpoint_id": data.get("checkpoint_id") or data.get("export_id"),
        "forwarded_by": receipt.get("forwarded_by"),
        "origin": data.get("origin", claimed.get("origin")),
    }


# ---------------------------------------------------------------- 工作單

def release_projection(repo, receipt):
    match = receipt.get("release_match") or {}
    version = match.get("package_version")
    if not version or not intake.matches(r"\d+\.\d+\.\d+", version):
        raise Refused("release_match_missing")
    directory = repo / PILOT_AREA / "releases" / (version + "-candidate")
    receipt_file = read_json(directory / "release-receipt.json")
    path = directory / "payload" / "projection.json"
    projection = read_json(path)
    if (intake.fingerprint(projection) != receipt_file["projection_sha256"]
            or receipt_file["projection_sha256"] != match.get("projection_sha256")):
        raise Refused("projection_release_mismatch")
    manifest = read_json(directory / "payload" / "manifest.json")
    entry = [f for f in manifest["files"] if f["path"] == "projection.json"]
    if len(entry) != 1:
        raise Refused("projection_manifest_missing")
    return projection, entry[0]["sha256"], path.relative_to(repo).as_posix()


def custody_registry(repo):
    """pilot-v2/sources.json 的 sha256 → 來源 ID；缺檔就沒有 custody，不報錯。"""
    try:
        rows = json.loads((repo / PILOT_AREA / "sources.json").read_bytes())
        return {r["sha256"]: r["id"] for r in rows}
    except (OSError, ValueError, KeyError, TypeError):
        return {}


def ledger_claim(repo, claim_id):
    """內部試點帳本的該筆主張（含 evidence_refs 與觀察截止日）；帳本不在就回 None。"""
    try:
        import pilot
        return pilot.records(pilot.read_events(repo))[claim_id]["payload"]
    except (OSError, ValueError, KeyError, TypeError, ImportError):
        return None


def custody_hints(repo, payload):
    try:
        rows = {r["id"]: r for r in json.loads((repo / PILOT_AREA / "sources.json").read_bytes())}
        # 只給來源 ID 與 SHA；路徑用 sources.json 查（S12 的路徑會撞卡號樣式，不放進可匯出的工單）。
        return [{"source_id": r, "sha256": rows[r]["sha256"]} for r in payload.get("evidence_refs", []) if r in rows]
    except (OSError, ValueError, KeyError, TypeError):
        return []


META = ("tolerance", "unit", "rounding")


def checkpoint_assertions(repo, receipt, data, finding):
    projection, projection_file_sha, projection_path = release_projection(repo, receipt)
    claim_id = finding["claim_id"]
    claim = next((c for c in projection["claims"] if c["id"] == claim_id), None)
    if claim is None:
        raise Refused("claim_not_in_package")
    text = finding["observation"] + "\n" + finding["limitation"]
    assertions = []
    for token in sorted(set(re.findall(r"(?i)ledger\s*(?:狀態|status)\s*[:：]?\s*([a-z_]+)", finding["observation"]))):
        assertions.append({
            "assertion_id": "F-STATUS-" + token, "type": "package_fidelity",
            "text": f"finding 引用 ledger 狀態 {token}；固定包的 {claim_id} 狀態應相同",
            "cited": token, "locator": f"projection.json#ledger_summary.checks[claim_id={claim_id}].status"})
    for token in sorted(set(re.findall(r"B-[A-Z0-9]+(?:-[A-Z0-9]+)*", text))):
        assertions.append({
            "assertion_id": "F-BLIND-" + token, "type": "package_fidelity",
            "text": f"finding 引用盲點 {token}；固定包中它應涵蓋 {claim_id}",
            "cited": token, "locator": f"projection.json#blindspots[id={token}].affected_claims"})
    ledger = ledger_claim(repo, claim_id) or {}
    contract = ledger.get("numeric_contract") if isinstance(ledger.get("numeric_contract"), dict) else {}
    fields = {k: v for k, v in contract.items() if k not in META and isinstance(v, str)}
    observed = ledger.get("observation_end")
    assertions.append({
        "assertion_id": "X-OFFICIAL", "type": "external_fact",
        "text": f"{claim_id} 的主張基礎須有公開官方原件支持：{claim['public_question']}",
        "claimed_as_of": observed if period_span(observed) else None,
        "claim_statement": ledger.get("statement"),
        "claim_fields": fields, "manual_check_required": not fields,
        "expected_original": {"public_sources": claim["public_sources"],
                              "custody_hints": custody_hints(repo, ledger)},
        "package_blindspots": [b["summary"] for b in projection["blindspots"] if claim_id in b["affected_claims"]]})
    release = {"projection_file_sha256": projection_file_sha, "projection_path": projection_path}
    return assertions, release


def item_assertions(item, claim_fields):
    assertions = []
    for index, source in enumerate(item["sources"], 1):
        as_of = next((v for v in (source["data_period"], source["published_at"]) if period_span(v)), None)
        assertions.append({
            "assertion_id": f"S{index}", "type": "external_fact",
            "text": item["observation"], "claimed_as_of": as_of,
            "expected_original": {key: source[key] for key in (
                "source_id", "publisher", "url", "locator", "published_at", "data_period",
                "accessed_at", "source_sha256", "access_status")},
            "claim_fields": dict(claim_fields), "manual_check_required": not claim_fields,
            "claim_excerpt": item["observation"]})
    if not assertions:
        assertions.append({"assertion_id": "S0", "type": "external_fact", "text": item["observation"],
                           "claimed_as_of": None, "expected_original": None,
                           "claim_fields": {}, "manual_check_required": True, "claim_excerpt": item["observation"],
                           "note": "來件沒有引用任何來源，無原件可回讀"})
    return assertions


def parse_claim_fields(raw):
    """--claim-field NAME=VALUE：由開工單的人明確宣告『要核的結構化主張』；工具不從自由文字猜。"""
    fields = {}
    for entry in raw or []:
        name, sep, value = entry.partition("=")
        if (not sep or not intake.is_text(name) or not intake.is_text(value) or len(name) > 64
                or name in fields or safe_scan(entry)):
            raise Refused("claim_field_format")
        fields[name.strip()] = value.strip()
    return fields


def parse_declared_by(value):
    if value is None:
        return None
    if not intake.is_text(value) or len(value) > 64 or safe_scan(value) or normalize_handle(value) == "locked-ledger":
        raise Refused("declared_by_format")  # locked-ledger 專指鎖定帳本，不能冒用
    return value.strip()


def value_in_text(value, text):
    """宣告值必須逐字（NFKC、空白正規化後）出現在來件原文，且是完整的數字片段：
    前後不緊接數字，也不是小數／千分位的一截（100 對不上 100.5、1,000,000），前面不接正負號（12 對不上 -12%）。"""
    needle, haystack = canon_text(value), canon_text(text)
    start = haystack.find(needle)
    while start != -1:
        end = start + len(needle)
        before, before2 = haystack[start - 1:start] if start else "", haystack[start - 2:start - 1] if start > 1 else ""
        after, after2 = haystack[end:end + 1], haystack[end + 1:end + 2]
        clipped = (before.isdigit() or after.isdigit()
                   or (before in ".," and before2.isdigit()) or (after in ".," and after2.isdigit())
                   or before in ("-", "−", "+", "－", "＋") and not needle[:1] in ("-", "−", "+"))
        if not clipped:
            return True
        start = haystack.find(needle, start + 1)
    return False


def build_orders(repo, intake_root, receipt_id, finding=None, item=None, claim_fields=None, declared_by=None):
    receipt, raw = load_receipt(intake_root, receipt_id)
    data, _ = intake.parse_feedback(raw)
    if receipt.get("input_schema") == pilot_projection.SCHEMA:
        if pilot_projection.checkpoint_errors(data):
            raise Refused("checkpoint_revalidation_failed")
        subjects = [("checkpoint_finding", f) for f in data["findings"]
                    if finding is None or f["claim_id"] == finding]
        if item is not None or (finding is not None and not subjects):
            raise Refused("subject_not_found")
    else:
        if intake.validate(data):
            raise Refused("feedback_revalidation_failed")
        subjects = [("feedback_item", i) for i in data["items"] if item is None or i["id"] == item]
        if finding is not None or (item is not None and not subjects):
            raise Refused("subject_not_found")
    declared_by = parse_declared_by(declared_by)
    claim_fields = claim_fields or {}
    if claim_fields and (receipt.get("input_schema") == pilot_projection.SCHEMA or len(subjects) != 1):
        # checkpoint 的主張欄位來自鎖定帳本；一次只能替一個 feedback 項目宣告
        raise Refused("claim_fields_not_allowed_here")
    if claim_fields and declared_by is None:
        raise Refused("declared_by_required")
    if declared_by is not None and not claim_fields:
        raise Refused("declared_by_without_claim_fields")
    if claim_fields:
        (_, only), = subjects
        if not only["sources"]:
            raise Refused("claim_fields_need_a_source")
        if not all(value_in_text(v, only["observation"]) for v in claim_fields.values()):
            raise Refused("claim_field_not_in_text")  # 宣告值必須出自來件原文，不能手打一個數字去核
    producer = producer_of(receipt, data)
    results = {r["item_id"]: r for r in receipt.get("item_results", [])}
    orders = []
    for kind, subject in subjects:
        if kind == "checkpoint_finding":
            assertions, release = checkpoint_assertions(repo, receipt, data, subject)
            key = f"{data['checkpoint_id']}#{subject['claim_id']}"
            subject_block = {
                "kind": kind, "key": key, "claim_id": subject["claim_id"], "candidate_id": key,
                "content_fingerprint": intake.fingerprint(subject),
                "fingerprint_basis": "checkpoint finding 的規範化 JSON；收據沒有逐筆指紋，此值由本工具計算",
                "self_reported_category": "未提供",
                "observation": subject["observation"], "producer_limitation": subject["limitation"],
                "missing_evidence": [subject["limitation"]], "contradictions": []}
            claim_key = subject["claim_id"]
        else:
            assertions, release = item_assertions(subject, claim_fields), None
            content = intake.fingerprint({k: v for k, v in subject.items() if k != "id"})
            stored = results.get(subject["id"])
            if stored is None or stored["content_fingerprint"] != content:
                raise Refused("item_fingerprint_mismatch")
            subject_block = {
                "kind": kind, "key": f"{data['export_id']}#{subject['id']}", "claim_id": subject["claim_or_lesson_id"],
                "candidate_id": subject["id"], "content_fingerprint": content,
                "fingerprint_basis": "收據 item_results 的內容指紋（不含 item ID）；已重算相符",
                "self_reported_category": subject.get("self_reported_category", "未提供"),
                "observation": subject["observation"], "producer_limitation": None,
                "proposed_action": subject["proposed_action"],
                "missing_evidence": list(subject["missing_evidence"]),
                "contradictions": list(subject["contradictions"])}
            claim_key = subject["claim_or_lesson_id"]
        if safe_scan(json.dumps(subject_block, ensure_ascii=False)):
            raise Refused("order_content_sensitive")
        body = {
            "schema": ORDER_SCHEMA,
            "order_id": "wo-" + hashlib.sha256(f"{receipt_id}|{subject_block['key']}".encode()).hexdigest()[:32],
            "created_at": now(),
            "source": {"receipt_id": receipt_id, "original_sha256": receipt["original_sha256"],
                       "original_bytes": receipt["original_bytes"], "received_at": receipt["received_at"],
                       "input_schema": receipt.get("input_schema", "rs.feedback/1.0"),
                       "intake_disposition": receipt["disposition"],
                       "export_id": receipt.get("export_id"), "export_fingerprint": receipt.get("export_fingerprint")},
            "package": dict(receipt["release_match"] or {}, claimed=receipt.get("claimed")),
            "package_release_file": release,
            "producer": producer,
            "subject": subject_block, "claim_key": claim_key,
            "claim_fields_declared_by": declared_by if kind == "feedback_item" else "locked-ledger",
            "assertions": assertions,
            "verifier_rules": {
                "must_not_be": "來件作者、同一 session、或與來件同一來源的自我核實",
                "same_platform_other_session": "只能留 contradicted 或 unverified，不能 verified",
                "unavailable_original": "維持 unverified，並列缺什麼",
                "sensitive_original": "先隔離去敏，勿夾入任務或 PR"},
            "pr_eligible": False, "adoption": False, "rules_changed": False,
            "not_proven": NOT_PROVEN,
        }
        body["order_sha256"] = intake.fingerprint(body)
        orders.append(body)
    return orders


def create_orders(repo, intake_root, receipt_id, finding=None, item=None, claim_fields=None, declared_by=None):
    orders = build_orders(repo, intake_root, receipt_id, finding, item, claim_fields, declared_by)
    with locked_store(repo) as store:
        created = []
        for order in orders:
            path = store / "orders" / (order["order_id"] + ".json")
            if path.exists():
                old = load_order(path)  # 同收據同主題：冪等，不改既有工單
                for key in ("source", "package", "producer", "subject", "assertions", "claim_fields_declared_by"):
                    if old[key] != order[key]:
                        raise Refused("order_exists_with_different_content")
                created.append((old, False))
                continue
            intake.private_write(path, intake.encoded(order))
            created.append((order, True))
        return created


# ---------------------------------------------------------------- 獨立性與紀錄

def normalize_handle(value):
    return canon_text(value).casefold() if isinstance(value, str) else ""


KNOWN_PLATFORMS = ("chatgpt", "claude.ai", "claude-code", "codex", "gemini", "copilot", "pi")


def platform_key(value):
    """平台寫法正規化：網址取主機名；chatgpt.com、chat.openai.com、ChatGPT (web) 都是 chatgpt，
    claude.ai、claude.com、Claude (web)、裸 Claude 都保守算 claude.ai；Claude Code 是另一個平台。"""
    text = canon_text(value).casefold() if isinstance(value, str) else ""
    if "/" in text or "://" in text:
        try:
            text = urlsplit(text if "://" in text else "//" + text).hostname or text
        except ValueError:
            pass
    text = re.sub(r"^www\.", "", text.strip("/ "))
    if text in ("openai", "openai.com") or text.endswith(".openai.com") or text == "chatgpt.com" or text.startswith("chatgpt"):
        return "chatgpt"
    if text.startswith(("claude code", "claude-code")):
        return "claude-code"
    if text in ("codex-cli", "codex cli"):
        return "codex"
    if text in ("claude", "claude.com", "anthropic.com") or text.endswith((".claude.com", ".claude.ai")) \
            or text.startswith(("claude.ai", "claude ")):
        return "claude.ai"
    return text


def classify_independence(verifier, producer):
    """回 (class, code)。class: independent / weak_same_platform / rejected。"""
    ids = {normalize_handle(producer.get(k)) for k in ("run_id", "export_or_checkpoint_id")} - {""}
    if verifier["relationship"] in ("same_session", "author_identity"):
        return "rejected", "declared_same_source"
    for key in ("handle", "session_id"):
        if normalize_handle(verifier.get(key)) in ids:
            return "rejected", "matches_producer_identity"
    platform, known = platform_key(verifier["platform"]), platform_key(producer.get("platform"))
    if verifier["relationship"] == "same_platform_other_session" or (known and platform == known):
        return "weak_same_platform", "same_platform_other_session"
    if verifier["kind"] == "agent" and not known:
        return "weak_same_platform", "producer_platform_unknown"
    if verifier["kind"] == "agent" and platform not in KNOWN_PLATFORMS:
        return "weak_same_platform", "platform_unrecognized"  # 認不得的平台不當成獨立
    return "independent", "different_source"


def keys(obj, names):
    return isinstance(obj, dict) and set(obj) == set(names.split())


def validate_input(data):
    """嚴格欄位；錯誤只回固定代碼。"""
    if not isinstance(data, dict) or data.get("schema") != INPUT_SCHEMA:
        raise Refused("input_schema")
    allowed = "schema order_id assertion_id verifier original comparisons conclusion reason missing notes"
    if set(data) != set(allowed.split()):
        raise Refused("input_fields")
    verifier = data["verifier"]
    if (not keys(verifier, "handle kind platform session_id relationship")
            or not intake.is_text(verifier["handle"]) or verifier["kind"] not in KINDS
            or not intake.is_text(verifier["platform"])
            or not (verifier["session_id"] is None or intake.is_text(verifier["session_id"]))
            or verifier["relationship"] not in RELATIONS):
        raise Refused("input_verifier")
    original = data["original"]
    if original is not None:
        if (not keys(original, "class file publisher url locator retrieved_at as_of published_at")
                or original["class"] not in CLASSES
                or not (original["file"] is None or intake.is_text(original["file"]))
                or not all(original[k] is None or intake.is_text(original[k]) for k in ("publisher", "locator"))
                or not (original["url"] is None or intake.public_url(original["url"]))
                or not (original["retrieved_at"] is None or intake.timestamp(original["retrieved_at"]))
                or not all(original[k] is None or valid_period(original[k]) for k in ("as_of", "published_at"))):
            raise Refused("input_original")
    rows = data["comparisons"]
    if (not isinstance(rows, list) or len(rows) > 128
            or any(not keys(r, "field kind claimed original") or r["kind"] not in COMPARE_KINDS
                   or not all(intake.is_text(r[k]) for k in ("field", "claimed", "original")) for r in rows)):
        raise Refused("input_comparisons")
    if (data["conclusion"] not in CONCLUSIONS or data["reason"] not in REASONS
            or not intake.string_list(data["missing"]) or not (data["notes"] is None or intake.is_text(data["notes"]))):
        raise Refused("input_conclusion")
    if not intake.matches(r"wo-[a-f0-9]{32}", data["order_id"]) or not intake.matches(intake.ID, data["assertion_id"]):
        raise Refused("input_ids")
    return data


def read_small(path, limit=8 * 1024 * 1024):
    """固定包 projection 很小；讀位元組並以同一份位元組算 SHA，避免檢查後被換檔。"""
    sha, size = sha_file(path, limit)
    raw = Path(path).read_bytes()
    if hashlib.sha256(raw).hexdigest() != sha or len(raw) != size:
        raise Refused("original_file_changed_while_reading")
    return raw, sha


def fidelity_row(order, assertion, projection):
    """固定包忠實度的唯一比對列：值由工具從固定包讀出，驗證者不能自填。"""
    claim_id = order["subject"]["claim_id"]
    try:
        if assertion["assertion_id"].startswith("F-STATUS-"):
            rows = [c for c in projection["ledger_summary"]["checks"] if c["claim_id"] == claim_id]
            actual = rows[0]["status"] if len(rows) == 1 else "（包內無此筆）"
            return {"field": f"{claim_id} 的 ledger 狀態", "kind": "text", "claimed": assertion["cited"],
                    "original": actual}
        spots = [b for b in projection["blindspots"] if b["id"] == assertion["cited"]]
        if not spots:
            actual = "否（包內無此盲點）"
        else:
            actual = "是" if claim_id in spots[0]["affected_claims"] else "否（包內 affected_claims 不含此筆）"
        return {"field": f"盲點 {assertion['cited']} 涵蓋 {claim_id}", "kind": "text", "claimed": "是",
                "original": actual}
    except (KeyError, TypeError):
        raise Refused("projection_unreadable")


def evaluate(repo, order, assertion, data):
    """依證據算出『最多能下什麼結論』；驗證者的結論不得超過它。"""
    independence, code = classify_independence(data["verifier"], order["producer"])
    if independence == "rejected":  # 先擋自我核實，連原件都不碰
        raise Refused("verifier_not_independent_" + code)
    declarer = order.get("claim_fields_declared_by")
    if declarer and normalize_handle(data["verifier"]["handle"]) == normalize_handle(declarer):
        raise Refused("verifier_declared_the_claim_fields")  # 自己定主張再自己核，等於自證
    if data["verifier"]["kind"] == "tool" and assertion["type"] != "package_fidelity":
        raise Refused("tool_not_allowed_for_external_fact")
    original = data["original"]
    blockers, level, custody, file_sha, file_bytes = [], "none", None, None, None
    covered = True
    submitted = [{k: r[k] for k in ("field", "kind", "claimed", "original")} for r in data["comparisons"]]
    rows = []
    claimed_as_of = assertion.get("claimed_as_of")
    align = "not_applicable"
    if original is None:
        blockers.append("original_not_obtained")
    else:
        if original["file"] is None:
            blockers.append("original_not_obtained")
        else:
            file_sha, file_bytes = sha_file(original["file"])
            registry = custody_registry(repo)
            if file_sha in registry:
                custody = registry[file_sha]
            if assertion["type"] == "package_fidelity":
                expected = (order.get("package_release_file") or {}).get("projection_file_sha256")
                if original["class"] != "release_payload":
                    blockers.append("class_not_valid_for_assertion")
                elif file_sha != expected:
                    blockers.append("original_not_obtained")  # 交入的檔不是固定包的 projection
                else:
                    level = "release_payload"
            else:
                if original["class"] == "release_payload":
                    blockers.append("class_not_valid_for_assertion")
                elif file_sha in (order["source"]["original_sha256"],
                                  (order.get("package_release_file") or {}).get("projection_file_sha256")):
                    blockers.append("self_referential_original")  # 被核的來件或固定包本身不能當它自己的原件
                elif custody is not None:
                    level = "custody_snapshot"  # 已保管快照的 SHA 相符：最多是快照層，不因宣稱升級
                    if original["class"] == "publisher_original":
                        blockers.append("custody_snapshot_matches_only")
                elif original["class"] == "custody_snapshot":
                    blockers.append("original_not_obtained")  # 自稱保管但 SHA 不在登錄
                else:
                    needed = (original["publisher"], original["url"], original["locator"], original["retrieved_at"])
                    if any(v is None for v in needed):
                        blockers.append("attestation_incomplete")
                    elif datetime.fromisoformat(original["retrieved_at"].replace("Z", "+00:00")) > datetime.now(timezone.utc) + timedelta(minutes=5):
                        blockers.append("attestation_incomplete")
                    else:
                        level = "publisher_original"
        if assertion["type"] == "external_fact" and level != "none":
            align = alignment(claimed_as_of, original["as_of"])
            if align == "original_newer":
                blockers.append("original_newer_than_claim")
            elif align == "original_older":
                blockers.append("original_older_than_claim")
            elif align == "unknown":
                blockers.append("period_not_comparable")
    if assertion["type"] == "package_fidelity":
        if level == "release_payload":
            raw, _ = read_small(original["file"])
            try:
                derived = fidelity_row(order, assertion, json.loads(raw))
            except ValueError:
                raise Refused("projection_unreadable")
            if submitted != [derived]:
                raise Refused("comparison_not_bound_to_assertion")
            submitted = [derived]
        else:
            submitted = []  # 沒拿到固定包原檔，工具讀不出值；不收驗證者自填的列
    else:
        # 只認工單明確宣告的結構化主張欄位：列的欄位名須在宣告內、宣稱值須與宣告完全相同。
        # 沒有宣告欄位的主張（自由文字）一律需人工核對，不接受比對列，也不能 verified／contradicted。
        fields = assertion.get("claim_fields") or {}
        if not fields:
            if submitted:
                raise Refused("comparison_not_bound_to_claim")
            blockers.append("manual_check_required")
        for row in submitted:
            declared = fields.get(row["field"])
            if declared is None or not compare({"kind": row["kind"], "claimed": row["claimed"], "original": declared})[0]:
                raise Refused("comparison_not_bound_to_claim")
        covered = bool(fields) and set(fields) <= {r["field"] for r in submitted}
    for row in submitted:
        match, diff = compare(row)
        rows.append({**row, "match": match, "diff": diff})
    if level != "none" and not rows:
        blockers.append("no_comparison")
    period_ok = align in ("same_period", "not_applicable")
    all_match = bool(rows) and all(r["match"] for r in rows)
    any_diff = any(not r["match"] for r in rows)
    can_contradict = (level != "none" and period_ok and any_diff
                      and "manual_check_required" not in blockers)
    if level in ("release_payload", "publisher_original") and period_ok and all_match and not covered:
        blockers.append("claim_values_not_covered")
    can_verify = (level in ("release_payload", "publisher_original") and period_ok and all_match
                  and independence == "independent" and not blockers and not data["missing"])
    if level in ("release_payload", "publisher_original") and period_ok and all_match and independence != "independent":
        blockers.append("verifier_not_independent_enough")
    if level == "custody_snapshot" and period_ok and all_match and "custody_snapshot_matches_only" not in blockers:
        blockers.append("custody_snapshot_matches_only")
    return {
        "file_sha256": file_sha, "file_bytes": file_bytes, "evidence_level": level, "custody_id": custody,
        "comparisons": rows, "period_alignment": align,
        "independence": {"class": independence, "code": code},
        "can_verify": can_verify, "can_contradict": can_contradict, "blockers": sorted(set(blockers)),
    }


def append_record(repo, data):
    data = validate_input(data)
    texts = [data["verifier"]["handle"], data["verifier"]["platform"], data["notes"] or ""] + data["missing"]
    texts += [r[k] for r in data["comparisons"] for k in ("field", "claimed", "original")]
    if safe_scan("\n".join(texts)) or (data["original"] and safe_scan(
            "\n".join(str(v) for k, v in data["original"].items() if v and k != "file"))):
        raise Refused("input_sensitive_pattern")
    with locked_store(repo) as store:
        order_path = store / "orders" / (data["order_id"] + ".json")
        if not order_path.exists():
            raise Refused("order_not_found")
        order = load_order(order_path)
        assertion = next((a for a in order["assertions"] if a["assertion_id"] == data["assertion_id"]), None)
        if assertion is None:
            raise Refused("assertion_not_found")
        result = evaluate(repo, order, assertion, data)
        conclusion = data["conclusion"]
        if conclusion == "verified" and not result["can_verify"]:
            raise Refused("conclusion_exceeds_evidence_verified")
        if conclusion == "contradicted" and not result["can_contradict"]:
            raise Refused("conclusion_exceeds_evidence_contradicted")
        if conclusion == "unverified" and not data["missing"]:
            raise Refused("unverified_requires_missing")
        if conclusion == "verified" and data["missing"]:
            raise Refused("verified_with_unresolved_missing")
        if conclusion == "verified" and order["subject"]["contradictions"] and not data["notes"]:
            raise Refused("verified_needs_notes_on_declared_contradictions")
        if conclusion == "verified" and data["reason"] != "verified_all_match":
            raise Refused("reason_conclusion_mismatch")
        if conclusion == "contradicted" and data["reason"] != "contradicted_same_period":
            raise Refused("reason_conclusion_mismatch")
        if conclusion == "unverified" and data["reason"] in ("verified_all_match", "contradicted_same_period"):
            raise Refused("reason_conclusion_mismatch")
        records_dir = store / "records" / order["order_id"]
        intake.private_dir(records_dir)
        chain = private_chain(store, order["order_id"])
        input_fp = intake.fingerprint({**data, "original": data["original"] and dict(data["original"], file=result["file_sha256"])})
        for old in chain:
            if old["input_fingerprint"] == input_fp:
                return old, False  # 完全相同的提交不重複追加
        record_id = "v-" + uuid.uuid4().hex
        original = data["original"] or {}
        record = {
            "schema": RECORD_SCHEMA, "record_id": record_id, "order_id": order["order_id"], "seq": len(chain) + 1,
            "prev_record_sha256": chain[-1]["record_sha256"] if chain else None, "recorded_at": now(),
            "assertion_id": data["assertion_id"], "assertion_type": assertion["type"],
            "verifier": data["verifier"], "input_fingerprint": input_fp,
            "original": {"class_declared": original.get("class"), "evidence_level": result["evidence_level"],
                         "custody_id": result["custody_id"], "file_sha256": result["file_sha256"],
                         "file_bytes": result["file_bytes"], "publisher": original.get("publisher"),
                         "url": original.get("url"), "locator": original.get("locator"),
                         "retrieved_at": original.get("retrieved_at"), "as_of": original.get("as_of"),
                         "published_at": original.get("published_at")},
            "claimed_as_of": assertion.get("claimed_as_of"),
            "period_alignment": result["period_alignment"], "comparisons": result["comparisons"],
            "independence": result["independence"], "blockers": result["blockers"],
            "conclusion": conclusion, "reason": data["reason"], "missing": data["missing"], "notes": data["notes"],
            "pr_eligible": False, "adoption": False,
        }
        record["record_sha256"] = record_digest(record)
        anchor = head_digest(order["order_id"], chain + [record])
        atomic_write(store / "heads" / (order["order_id"] + ".pending"), intake.encoded({"record": record, "head": anchor}))
        atomic_write(records_dir / f"{record['seq']:04d}-{record_id}.json", intake.encoded(record))
        write_head(store / "heads" / (order["order_id"] + ".json"), anchor)
        (store / "heads" / (order["order_id"] + ".pending")).unlink()
        return record, True


AUTOCHECK = {"handle": "rs-verification-autocheck", "kind": "tool", "platform": "none",
             "session_id": None, "relationship": "none"}


def autocheck(repo, order_id):
    """固定包忠實度：機械讀固定包 projection.json，核 finding 引用的狀態與盲點是否真在包裡。

    只處理 package_fidelity；外部事實一律留給回官方原件的驗證者。
    """
    with locked_store(repo) as store:
        order = load_order(store / "orders" / (order_id + ".json"))
        chain = private_chain(store, order_id)
    release = order.get("package_release_file")
    if not release:
        raise Refused("order_has_no_package_file")
    path = repo / release["projection_path"]
    projection = read_json(path)
    claim_id = order["subject"]["claim_id"]
    done = {r["assertion_id"] for r in chain if r["verifier"]["handle"] == AUTOCHECK["handle"]}
    results = []
    for assertion in order["assertions"]:
        if assertion["type"] != "package_fidelity" or assertion["assertion_id"] in done:
            continue
        row = fidelity_row(order, assertion, projection)
        match = row["claimed"] == row["original"]
        data = {"schema": INPUT_SCHEMA, "order_id": order_id, "assertion_id": assertion["assertion_id"],
                "verifier": AUTOCHECK,
                "original": {"class": "release_payload", "file": str(path), "publisher": None, "url": None,
                             "locator": assertion["locator"], "retrieved_at": None, "as_of": None, "published_at": None},
                "comparisons": [row],
                "conclusion": "verified" if match else "contradicted",
                "reason": "verified_all_match" if match else "contradicted_same_period",
                "missing": [], "notes": "固定包忠實度機械比對；只證 finding 引用與固定包相符，不證官方原件。"}
        record, new = append_record(repo, data)
        results.append({"assertion_id": assertion["assertion_id"], "conclusion": record["conclusion"], "appended": new})
    return results


# ---------------------------------------------------------------- 狀態與查詢

def effective(records):
    """同一主張的有效結論：最後一筆；若獨立紀錄互相矛盾，標 disputed 交人裁。"""
    if not records:
        return {"status": "pending", "records": 0}
    conclusions = {r["conclusion"] for r in records if r["independence"]["class"] != "rejected"}
    last = records[-1]
    disputed = {"verified", "contradicted"} <= conclusions
    return {"status": "disputed" if disputed else last["conclusion"], "records": len(records),
            "latest_reason": last["reason"], "evidence_level": last["original"]["evidence_level"],
            "latest_missing": last["missing"] if last["conclusion"] == "unverified" else []}


def order_status(order, chain):
    per = {}
    for a in order["assertions"]:
        per[a["assertion_id"]] = effective([r for r in chain if r["assertion_id"] == a["assertion_id"]])
    states = [v["status"] for v in per.values()]
    if "disputed" in states:
        overall = "disputed"
    elif "contradicted" in states:
        overall = "contradicted"
    elif all(s == "verified" for s in states):
        overall = "verified"
    elif "pending" in states:
        overall = "pending"
    else:
        overall = "unverified"
    return {"overall": overall, "assertions": per,
            "counts": {k: states.count(k) for k in ("verified", "contradicted", "unverified", "pending", "disputed")}}


def iter_orders(repo):
    """私密區與已提交匯出區都看；同一 order_id 以私密區為準。"""
    seen = {}
    store = repo / ".tmp" / "feedback-verification"
    if (store / "orders").is_dir():
        for path in sorted((store / "orders").glob("wo-*.json")):
            order = load_order(path)
            seen[order["order_id"]] = (order, private_chain(store, order["order_id"]), "private")
    exported = repo / EXPORT_DIR
    if exported.is_dir():
        for directory in sorted(exported.glob("wo-*")):
            order = load_order_export(directory)
            if order["order_id"] not in seen:
                seen[order["order_id"]] = (order, load_chain(directory / "records", order["order_id"],
                                                             directory / "head.json", exact=True), "exported")
    return list(seen.values())


def load_order_export(directory):
    order = read_json(directory / "order.json", canonical=True)
    body = {k: v for k, v in order.items() if k != "order_sha256"}
    if (order.get("schema") != ORDER_SCHEMA or order.get("order_sha256") != intake.fingerprint(body)
            or directory.name != order["order_id"]):
        raise ValueError("order_integrity")
    return order


def lookup(repo, claim=None, fingerprint=None):
    """跨來件查同一主張：依 claim／candidate ID 或內容指紋。"""
    heads = repo / ".tmp" / "feedback-verification" / "heads"
    if heads.is_dir() and any(heads.glob("*.pending")):
        with locked_store(repo):  # 進鎖即補完中斷的寫入
            pass
    rows = []
    for order, chain, where in iter_orders(repo):
        subject = order["subject"]
        hit = ((claim and claim in (order["claim_key"], subject["claim_id"], subject["candidate_id"]))
               or (fingerprint and fingerprint == subject["content_fingerprint"]))
        if hit:
            status = order_status(order, chain)
            rows.append({"order_id": order["order_id"], "where": where, "receipt_id": order["source"]["receipt_id"],
                         "original_sha256": order["source"]["original_sha256"],
                         "platform": order["producer"]["platform"], "run_id": order["producer"]["run_id"],
                         "candidate_id": subject["candidate_id"], "content_fingerprint": subject["content_fingerprint"],
                         "overall": status["overall"], "counts": status["counts"]})
    by_fp = {}
    for row in rows:
        by_fp.setdefault(row["content_fingerprint"], []).append(row["order_id"])
    return {"matches": rows, "same_content_groups": {k: v for k, v in by_fp.items() if len(v) > 1},
            "note": "同內容指紋的多張工單各自累計紀錄；彼此不自動互相核實"}


# ---------------------------------------------------------------- 匯出（可提交）

def export_order(repo, order_id):
    """只匯出來源已在 Git 的 checkpoint 工單；feedback 候選維持私密區，不入 PR。

    讀私密鏈、檢查回退、發布檔案與換錨點都在同一把鎖內，並行匯出不會把錨點寫回舊版。
    """
    if not intake.matches(r"wo-[a-f0-9]{32}", order_id):
        raise Refused("order_id_format")
    with locked_store(repo) as store:
        order = load_order(store / "orders" / (order_id + ".json"))
        chain = private_chain(store, order_id)
        if order["subject"]["kind"] != "checkpoint_finding":
            raise Refused("export_only_committed_checkpoint")
        handoff = repo / PILOT_AREA / "handoffs" / order["subject"]["key"].split("#")[0] / "checkpoint.json"
        if handoff.is_symlink() or not handoff.is_file() or hashlib.sha256(handoff.read_bytes()).hexdigest() != order["source"]["original_sha256"]:
            raise Refused("export_source_not_committed_or_changed")
        payload = {"order.json": intake.encoded(order)}
        for record in chain:
            payload[f"records/{record['seq']:04d}-{record['record_id']}.json"] = intake.encoded(record)
        if safe_scan("\n".join(v.decode() for v in payload.values())):
            raise Refused("export_sensitive_pattern")
        destination = repo / EXPORT_DIR / order_id
        anchor_raw = intake.encoded(head_digest(order_id, chain))
        head_file = destination / "head.json"
        if head_file.is_symlink():
            raise Refused("export_unsafe_target")
        if head_file.is_file():  # 錨點只能往前：舊錨點必須仍是新鏈的前綴
            old = read_json(head_file, canonical=True)
            if (not isinstance(old.get("records"), int) or old["records"] > len(chain)
                    or (old["records"] and chain[old["records"] - 1]["record_sha256"] != old["head_sha256"])):
                raise Refused("export_rollback")
        written = []
        for name, raw in sorted(payload.items()):
            target = destination / name
            if target.is_symlink():
                raise Refused("export_unsafe_target")
            if target.exists():
                if target.read_bytes() != raw:
                    raise Refused("export_exists_with_different_content")  # 只追加，不覆寫
                continue
            target.parent.mkdir(parents=True, exist_ok=True)
            atomic_write(target, raw)
            written.append(name)
        if not head_file.is_file() or head_file.read_bytes() != anchor_raw:
            atomic_write(head_file, anchor_raw)
            written.append("head.json")
        return {"order_id": order_id, "directory": destination.relative_to(repo).as_posix(),
                "new_files": written, "records": len(chain)}


def verify_export(directory):
    """驗已提交匯出：工單指紋、紀錄鏈、原件指紋與 handoff 一致；供測試與核對使用。"""
    directory = Path(directory)
    order = load_order_export(directory)
    chain = load_chain(directory / "records", order["order_id"], directory / "head.json", exact=True)
    return order, chain, order_status(order, chain)


# ---------------------------------------------------------------- CLI

class SafeParser(argparse.ArgumentParser):
    def error(self, message):
        self.exit(2, "參數不完整或不合法；請用 --help 查看格式，不顯示原值。\n")


def main(argv=None):
    parser = SafeParser(description=__doc__)
    parser.add_argument("--repo", type=Path, default=ROOT, help="工單、紀錄、固定包所在 repo（預設本 repo）")
    parser.add_argument("--intake-root", type=Path, help="收件區所在 repo 根；預設同 --repo")
    sub = parser.add_subparsers(dest="command", required=True)
    order = sub.add_parser("order", help="由收據 ID 產核實工作單")
    order.add_argument("--receipt-id", required=True)
    group = order.add_mutually_exclusive_group()
    group.add_argument("--finding", help="checkpoint 的 claim_id")
    group.add_argument("--item", help="feedback 項目 ID")
    order.add_argument("--declared-by", help="宣告 --claim-field 的人的代稱；該人不能當這張工單的驗證者")
    order.add_argument("--claim-field", action="append", metavar="名稱=值",
                       help="宣告 feedback 項目要核的結構化主張欄位（可重複）；不宣告就只能人工核對")
    show = sub.add_parser("show", help="看工單、紀錄與有效狀態")
    show.add_argument("order_id")
    record = sub.add_parser("record", help="追加一筆核實紀錄（驗證者提交 JSON）")
    record.add_argument("--input", required=True, help="本機普通 JSON 檔；- 從 stdin")
    lookup_p = sub.add_parser("lookup", help="跨來件查同一主張")
    lookup_p.add_argument("--claim")
    lookup_p.add_argument("--fingerprint")
    auto = sub.add_parser("autocheck", help="機械核固定包忠實度（只處理 package_fidelity）")
    auto.add_argument("order_id")
    export = sub.add_parser("export", help="匯出已在 Git 的 checkpoint 工單與紀錄（可提交）")
    export.add_argument("order_id")
    check = sub.add_parser("verify-export", help="驗已提交匯出目錄的指紋與紀錄鏈")
    check.add_argument("directory", type=Path)
    args = parser.parse_args(argv)
    repo = args.repo
    try:
        if args.command == "order":
            made = create_orders(repo, args.intake_root or repo, args.receipt_id, args.finding, args.item,
                                 parse_claim_fields(args.claim_field), parse_declared_by(args.declared_by))
            out = [{"order_id": o["order_id"], "new": new, "claim_key": o["claim_key"],
                    "assertions": [a["assertion_id"] for a in o["assertions"]],
                    "producer_platform": o["producer"]["platform"]} for o, new in made]
        elif args.command == "show":
            with locked_store(repo) as store:
                o = load_order(store / "orders" / (args.order_id + ".json"))
                chain = private_chain(store, o["order_id"])
            out = {"order": o, "records": chain, "status": order_status(o, chain)}
        elif args.command == "record":
            if args.input == "-":
                raw = sys.stdin.buffer.read(intake.MAX_PARSE_BYTES + 1)
            else:
                fd = os.open(args.input, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
                with os.fdopen(fd, "rb") as stream:
                    if not stat.S_ISREG(os.fstat(stream.fileno()).st_mode):
                        raise Refused("input_not_regular")
                    raw = stream.read(intake.MAX_PARSE_BYTES + 1)
            if len(raw) > intake.MAX_PARSE_BYTES:
                raise Refused("input_too_large")
            value, _ = intake.parse_feedback(raw)
            rec, new = append_record(repo, value)
            out = {"record_id": rec["record_id"], "seq": rec["seq"], "appended": new,
                   "conclusion": rec["conclusion"], "reason": rec["reason"],
                   "evidence_level": rec["original"]["evidence_level"], "independence": rec["independence"],
                   "blockers": rec["blockers"], "pr_eligible": False}
        elif args.command == "lookup":
            if not (args.claim or args.fingerprint):
                raise Refused("lookup_needs_claim_or_fingerprint")
            out = lookup(repo, args.claim, args.fingerprint)
        elif args.command == "autocheck":
            out = autocheck(repo, args.order_id)
        elif args.command == "export":
            out = export_order(repo, args.order_id)
        else:
            _, chain, status = verify_export(args.directory)
            out = {"records": len(chain), "status": status}
    except Refused as error:
        print(json.dumps({"refused": str(error)}, ensure_ascii=False), file=sys.stderr)
        return 2
    except (OSError, ValueError, KeyError, TypeError, RecursionError):
        print("核實未完成：本機檔案、私密區或紀錄鏈不可用；不顯示原值。", file=sys.stderr)
        return 1
    print(json.dumps(out, ensure_ascii=False, indent=2, sort_keys=True))
    return 0


if __name__ == "__main__":
    sys.exit(main())
