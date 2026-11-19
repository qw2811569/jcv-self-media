#!/usr/bin/env python3
"""離線保全聊天回流；所有文字均是不可信資料，永不寫入研究規則。"""

import argparse
from contextlib import contextmanager
from datetime import date, datetime, timezone
import fcntl
import hashlib
import ipaddress
import json
import math
import os
from pathlib import Path
import re
import stat
import subprocess
import sys
import unicodedata
from urllib.parse import parse_qsl, unquote, urlsplit
import uuid


ROOT = Path(__file__).resolve().parents[3]
MAX_PARSE_BYTES = 1024 * 1024
MAX_ITEMS = 128
ID = r"[A-Za-z0-9][A-Za-z0-9._:-]{0,127}"
SHA = r"[0-9a-f]{64}"
COMMIT = r"[0-9a-f]{40}"
# 網頁版語意不變；CLI 值只用在「官方 CLI 代跑」，收據與狀態標 cli-proxy-run，不冒充網頁版平台。
WEB_PLATFORMS = ("claude.ai", "ChatGPT")
CLI_PLATFORMS = ("claude-code-cli", "codex-cli")
PLATFORM_FAMILY = {"claude.ai": "claude", "claude-code-cli": "claude", "ChatGPT": "openai", "codex-cli": "openai"}
CATEGORIES = ("當時錯", "之後新資訊", "方法改進", "工程／權限", "風格")
SECRET_PATTERNS = (
    r"sk-[A-Za-z0-9_-]{16,}", r"gh[pousr]_[A-Za-z0-9]{20,}",
    r"github_pat_[A-Za-z0-9_]{20,}", r"AIza[A-Za-z0-9_-]{30,}",
    r"(?<![A-Za-z0-9])(?:AKIA|ASIA)[A-Z0-9]{16}(?![A-Za-z0-9])", r"-----BEGIN [A-Z ]*PRIVATE KEY-----",
    r"(?i)Bearer\s+[A-Za-z0-9_.-]{12,}", r"xox[baprs]-[A-Za-z0-9-]{10,}",
    r"vercel_blob_[A-Za-z0-9_/-]{16,}",
    r"(?<![A-Za-z0-9_-])eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}",
    r'''(?i)(?:token|password|passwd|api[_-]?key|secret|密碼|金鑰)["']?\s*[=:：]\s*["']?[^\s"',}&]{4,}''',
    r"(?i)https?://[^\s/:@]+:[^\s/@]+@",
    r"(?i)[?&](?:access_token|api_key|key|token|password|signature|sig|credential|code)=[^\s&)]+",
)
PII_PATTERNS = (
    r"(?i)(?<![A-Z0-9._%+-])[A-Z0-9._%+-]{1,64}@[A-Z0-9.-]{1,253}\.[A-Z]{2,63}(?![A-Z0-9-])",
    r"(?<!\d)(?:\+?886[- .]?9|09)\d{2}[- .]?\d{3}[- .]?\d{3}(?!\d)",
    r"(?<!\d)0[2-8][- .]?\d{3,4}[- .]?\d{4}(?!\d)",
    r"(?<![A-Za-z0-9])[A-Z][12]\d{8}(?![A-Za-z0-9])",
    r"(?<![A-Za-z0-9])\d{3}-\d{2}-\d{4}(?![A-Za-z0-9])",
    r"(?<!\d)(?:\d[ -]?){15}\d(?!\d)",
)
# 小寫十六進位指紋：獨立的 32～64 位（git commit、SHA-256、收據 ID 雜湊段），或接在「大寫英數-」後、
# 含 a–f 字母的 12～31 位 ID 尾碼（DAILY-…-、PROBE-…）。隨機雜湊約 1～2% 會含「0[2-8]+7～9 位數字」或
# 連續 16 位數字而撞上電話／卡號樣式；只在個資比對前遮掉整段，秘密樣式仍掃原文。
# 前後必須不是英數字或底線，短尾碼另須大寫 ID 前綴與字母，所以「電話0912…」「phone0912…」、純數字照攔。
HEX_FINGERPRINT = re.compile(r"(?<![A-Za-z0-9_])[0-9a-f]{32,64}(?![A-Za-z0-9_])"
                             r"|(?<=[A-Z0-9]-)(?=[0-9]*[a-f])[0-9a-f]{12,31}(?![A-Za-z0-9_])")


def encoded(value):
    return (json.dumps(value, ensure_ascii=False, sort_keys=True, indent=2,
                       allow_nan=False) + "\n").encode("utf-8")


def fingerprint(value):
    return hashlib.sha256(encoded(value)).hexdigest()


def scan(text):
    """只回傳樣式類別，不回傳原值、位置、片段或檔名。"""
    text = unicodedata.normalize("NFKC", text)
    # 自由文字也可能含 URL；百分號編碼與 JSON escape 都不能跳過去敏。
    decoded = unicodedata.normalize("NFKC", unquote(text))
    views = [text] if decoded == text else [text, decoded]
    masked = [HEX_FINGERPRINT.sub("HASH", view) for view in views]
    return [name for name, patterns, targets in (("secret_pattern", SECRET_PATTERNS, views),
                                                 ("personal_data_pattern", PII_PATTERNS, masked))
            if any(re.search(pattern, view) for view in targets for pattern in patterns)]


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("duplicate_json_key")
        result[key] = value
    return result


def parse_feedback(raw):
    text = raw.decode("utf-8-sig")
    # 只接受完整 JSON，或一個有明確界線的 JSON fence；不猜測任意大括號。
    if not text.lstrip().startswith("{"):
        block, started, closed = [], False, False
        for line in text.splitlines(keepends=True):
            marker = line.rstrip("\r\n").rstrip(" \t")
            if marker == "```json":
                if started:
                    raise ValueError("ambiguous_json_block")
                started = True
            elif started and not closed:
                if marker == "```":
                    closed = True
                else:
                    block.append(line)
        if not started or not closed:
            raise ValueError("ambiguous_or_missing_json_block")
        text = "".join(block)
    value = json.loads(text, object_pairs_hook=unique_object,
                       parse_constant=lambda _: (_ for _ in ()).throw(ValueError()))
    strings, todo = [], [(value, 0)]
    while todo:
        node, depth = todo.pop()
        if depth > 32:
            raise ValueError("too_deep")
        if isinstance(node, dict):
            strings.extend(node.keys())
            todo.extend((v, depth + 1) for v in node.values())
        elif isinstance(node, list):
            todo.extend((v, depth + 1) for v in node)
        elif isinstance(node, str):
            strings.append(node)
        elif isinstance(node, float) and not math.isfinite(node):
            raise ValueError("non_finite_number")
    for text in strings:
        text.encode("utf-8")  # 拒絕 JSON 中不成對的 surrogate，避免收據編碼時才失敗。
    return value, strings


def is_text(value):
    return isinstance(value, str) and bool(value.strip()) and len(value) <= 16384


def string_list(value):
    return isinstance(value, list) and len(value) <= 256 and all(is_text(v) for v in value)


def matches(pattern, value):
    return isinstance(value, str) and re.fullmatch(pattern, value) is not None


def timestamp(value):
    try:
        return is_text(value) and datetime.fromisoformat(value.replace("Z", "+00:00")).utcoffset() is not None
    except ValueError:
        return False


def period(value):
    if value == "unknown":
        return True
    if not isinstance(value, str):
        return False
    if re.fullmatch(r"\d{4}", value):
        return 1 <= int(value) <= 9999
    if re.fullmatch(r"\d{4}-\d{2}", value):
        try:
            date.fromisoformat(value + "-01")
            return True
        except ValueError:
            return False
    try:
        date.fromisoformat(value)
        return bool(re.fullmatch(r"\d{4}-\d{2}-\d{2}", value))
    except ValueError:
        return False


def public_url(value):
    if value == "unknown":
        return True
    if not is_text(value) or any(c.isspace() or ord(c) < 32 for c in value) or "\\" in value:
        return False
    try:
        url = urlsplit(value)
        host = (url.hostname or "").lower().rstrip(".")
        if url.scheme not in ("https", "http") or url.username is not None or url.password is not None:
            return False
        if url.port not in (None, 80, 443) or not host or "%" in host:
            return False
        if any(k.lower() in {"token", "api_key", "key", "password", "signature", "sig", "credential", "access_token", "code"}
               for k, _ in parse_qsl(url.query, keep_blank_values=True)):
            return False
        try:
            return ipaddress.ip_address(host).is_global
        except ValueError:
            # 不做 DNS；拒絕數字主機、單段主機與常見私網名稱。
            return ("." in host and not all(re.fullmatch(r"[0-9]+|0x[0-9a-f]+", p) for p in host.split("."))
                    and not host.endswith((".local", ".internal", ".localhost", ".home", ".lan"))
                    and all(re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", p)
                            for p in host.split(".")))
    except ValueError:
        return False


def validate(data):
    """錯誤只記固定欄位群，未知欄名與來件文字不進診斷。"""
    errors = []

    def fields(obj, rules, optional=()):
        if not isinstance(obj, dict):
            return False
        return (not (set(obj) - set(rules) - set(optional))
                and all(key in obj and check(obj[key]) for key, check in rules.items()))

    top = {
        "schema_version": lambda v: v == "1.0", "export_id": lambda v: matches(ID, v),
        "run_id": lambda v: matches(ID, v), "package": lambda v: fields(v, {
            "id": lambda x: matches(ID, x), "version": lambda x: matches(r"\d+\.\d+\.\d+", x),
            "sha256": lambda x: x == "unknown" or matches(SHA, x)}, ("source_commit_sha",)),
        # 平台另列錯誤，讓非聊天平台的舊件也能留下包與時間的核對結果。
        "method_versions": string_list, "platform": lambda v: True,
        "model_display": is_text, "backend_version": is_text, "data_as_of": period,
        "exported_at": lambda v: v == "unknown" or timestamp(v),
        "tools_used": string_list, "human_interventions": string_list,
        "usage": lambda v: fields(v, {
            "elapsed_minutes": lambda x: x is None or type(x) in (int, float) and 0 <= x <= 1e7,
            "tokens": lambda x: x == "unknown" or type(x) is int and x >= 0,
            "cost": lambda x: is_text(x) or type(x) in (int, float) and x >= 0,
            "source": is_text}),
        "items": lambda v: isinstance(v, list) and len(v) <= MAX_ITEMS,
    }
    if not fields(data, top, ("source_commit_sha", "empty_reason")):
        return ["feedback_fields_or_format"]
    if data["platform"] not in ("claude.ai", "ChatGPT", "unknown"):
        errors.append("platform_format")
    for place in (data, data["package"]):
        if "source_commit_sha" in place and not matches(COMMIT, place["source_commit_sha"]):
            errors.append("source_commit_format")
    if "empty_reason" in data and not is_text(data["empty_reason"]):
        errors.append("empty_reason_format")
    item_rules = {key: is_text for key in (
        "claim_or_lesson_id", "observation", "proposed_action", "applies_when",
        "not_applicable", "expected_effect_and_risk", "action_evidence")}
    source_rules = {key: is_text for key in ("source_id", "publisher", "data_period", "locator")}
    source_rules.update({"url": public_url, "published_at": period,
                         "accessed_at": lambda v: v == "unknown" or timestamp(v),
                         "source_sha256": lambda v: v == "unknown" or matches(SHA, v),
                         "access_status": lambda v: v in ("read", "unavailable")})
    item_rules.update({
        "id": lambda v: matches(ID, v),
        "kind": lambda v: v in ("lesson_candidate", "error_report", "new_information"),
        "status": lambda v: v in ("candidate", "unverified"),
        "domain": lambda v: v in ("research", "imap-engineering"),
        "sources": lambda v: isinstance(v, list) and len(v) <= 128 and all(fields(x, source_rules) for x in v),
        "contradictions": string_list, "missing_evidence": string_list, "reproduce_steps": string_list,
        "export_class": lambda v: v == "approved-public-or-redacted",
        "requires_dev_recheck": lambda v: v is True,
    })
    for item in data["items"]:
        if not fields(item, item_rules, ("self_reported_category",)):
            errors.append("item_fields_or_format")
        elif "self_reported_category" in item and item["self_reported_category"] not in (*CATEGORIES, "工程權限"):
            errors.append("self_reported_category_format")
    return sorted(set(errors))


def release_check(repo, data, source_commit, package_version=None):
    # 路徑只由本機固定發佈目錄決定，來件不能指定收據或讀取檔案。
    for path in sorted((repo / "research/improvement/portable/releases").glob("*/release-receipt.json")):
        receipt = json.loads(path.read_bytes())
        package = data["package"]
        if (receipt["package_id"], receipt["package_version"]) != (package["id"], package["version"]):
            continue
        manifest_raw = (path.parent / "payload/manifest.json").read_bytes()
        manifest = json.loads(manifest_raw)
        if (hashlib.sha256(manifest_raw).hexdigest() != receipt["manifest_sha256"]
                or hashlib.sha256((path.parent / "package.zip").read_bytes()).hexdigest() != receipt["package_sha256"]
                or any(manifest[key] != receipt[key] for key in ("package_id", "package_version", "source_commit_sha"))):
            return ["local_release_integrity_failed"], None
        errors = []
        if (package["sha256"] != receipt["package_sha256"]
                and not (package["sha256"] == "unknown" and package_version == package["version"])):
            errors.append("package_sha_unknown_or_mismatch")
        claims = [v for v in (source_commit, data.get("source_commit_sha"), package.get("source_commit_sha")) if v]
        if not claims or any(v != receipt["source_commit_sha"] for v in claims):
            errors.append("source_commit_missing_or_mismatch")
        return errors, {key: receipt[key] for key in (
            "package_id", "package_version", "source_commit_sha", "package_sha256", "release_channel")}
    return ["package_id_or_version_not_released"], None


def private_dir(path):
    try:
        path.mkdir(mode=0o700)
    except FileExistsError:
        pass
    info = path.lstat()
    if not stat.S_ISDIR(info.st_mode) or info.st_uid != os.geteuid() or info.st_mode & 0o077:
        raise ValueError("private_directory_required")


def private_write(path, data):
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, "wb") as stream:
        stream.write(data)
        stream.flush()
        os.fsync(stream.fileno())


@contextmanager
def locked_store(repo):
    # .tmp 已在 repo .gitignore 排除；不接受輸出路徑參數，無法寫到規則目錄。
    tmp = repo / ".tmp"
    try:
        tmp.mkdir(mode=0o700)
    except FileExistsError:
        pass  # 首次並行收件也要繼續走安全檢查與同一把鎖。
    if tmp.is_symlink() or not tmp.is_dir():
        raise ValueError("unsafe_tmp_directory")
    store = tmp / "feedback-intake"
    private_dir(store)
    fd = os.open(store / ".lock", os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, "rb") as lock:
        info = os.fstat(lock.fileno())
        if not stat.S_ISREG(info.st_mode) or info.st_uid != os.geteuid() or info.st_mode & 0o077:
            raise ValueError("unsafe_lock")
        fcntl.flock(lock, fcntl.LOCK_EX)
        yield store


def accepted_history(store):
    exports, contents = {}, {}
    for path in sorted(store.glob("r-*/receipt.json")):
        if path.parent.is_symlink() or path.is_symlink():
            raise ValueError("unsafe_history")
        receipt = json.loads(path.read_bytes())
        if receipt["disposition"] in ("received", "duplicate"):
            exports[receipt["export_id"]] = (receipt["export_fingerprint"], receipt["receipt_id"])
            for item in receipt["item_results"]:
                contents.setdefault(item["content_fingerprint"], {
                    "receipt_id": receipt["receipt_id"], "item_id": item["item_id"]})
    return exports, contents


def receive_checkpoint(data, receipt, supplement, source_commit, repo, store):
    """獨立 schema；共用原件保全、掃描、鎖與去重，不進教訓候選。"""
    import pilot_projection
    receipt["input_schema"] = pilot_projection.SCHEMA
    errors = pilot_projection.checkpoint_errors(data)
    receipt["errors"].extend(errors)
    if errors:
        return
    p = data["projection"]
    receipt["claimed"] = {"platform": data["platform"], "projection": p, "origin": data["origin"]}
    receipt["checkpoint_id"] = data["checkpoint_id"]
    if data["platform"] == "unknown" and supplement["platform"] is None:
        receipt["errors"].append("platform_unknown_without_supplement")
    if (data["platform"] != "unknown" and supplement["platform"] is not None
            and data["platform"] != supplement["platform"]):
        receipt["conflicts"].append("supplement_platform_conflict")
    if supplement["package_version"] is not None and supplement["package_version"] != p["version"]:
        receipt["conflicts"].append("supplement_package_version_conflict")
    if source_commit is not None and source_commit != p["source_commit_sha"]:
        receipt["conflicts"].append("source_commit_conflict")
    actual = data["platform"] if data["platform"] != "unknown" else supplement["platform"]
    # 方向只看平台家族：claude.ai／claude-code-cli 同屬 Anthropic 側，ChatGPT／codex-cli 同屬 OpenAI 側。
    expected = "claude" if data["direction"] == "claude-to-chatgpt" else "openai"
    if data["state"] == "complete":
        expected = "openai" if expected == "claude" else "claude"
    if actual is not None and PLATFORM_FAMILY.get(actual) != expected:
        receipt["conflicts"].append("checkpoint_direction_platform_conflict")
    receipt["actual_platform"] = actual
    if receipt["conflicts"]:
        receipt["disposition"] = "conflict"
        receipt["errors"].extend(receipt["conflicts"])
    if receipt["errors"]:
        return
    try:
        errors, release = pilot_projection.release_match(repo, data)
        receipt["errors"].extend(errors)
        receipt["release_match"] = release
        receipt["errors"].extend(pilot_projection.parent_errors(repo, data))
    except (OSError, ValueError, KeyError, TypeError, subprocess.CalledProcessError):
        receipt["errors"].append("local_pilot_release_unavailable")
    if receipt["errors"]:
        return
    supplement["package_sha256"] = receipt["release_match"]["package_sha256"]
    exports, _ = accepted_history(store)
    identity = {"checkpoint": data, "supplemented_platform": actual}
    export_hash = fingerprint(identity)
    previous = exports.get(data["checkpoint_id"])
    receipt.update(export_id=data["checkpoint_id"], export_fingerprint=export_hash,
                   checkpoint_sha256=fingerprint(data), checkpoint_origin=data["origin"])
    if previous and previous[0] != export_hash:
        receipt["disposition"] = "conflict"
        receipt["errors"] = ["same_id_different_content_or_repeated_item_id"]
        receipt["conflicts_with"] = previous[1]
    else:
        receipt["disposition"] = "duplicate" if previous else "received"
    receipt["not_proven"].append("checkpoint 的已查為投影摘要自述，不證官方原件已核實")


def receive(stream, forwarder, source_commit=None, repo=ROOT, *,
            platform=None, package_version=None, received_at=None, checkpoint_only=False):
    with locked_store(repo) as store:
        receipt_id = "r-" + uuid.uuid4().hex
        pending = store / (".pending-" + receipt_id)
        private_dir(pending)
        raw_path = pending / "original.bin"
        digest, size, chunks = hashlib.sha256(), 0, []
        fd = os.open(raw_path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
        with os.fdopen(fd, "wb") as raw_file:
            while True:
                chunk = stream.read(65536)
                if not chunk:
                    break
                raw_file.write(chunk)
                digest.update(chunk)
                size += len(chunk)
                if size <= MAX_PARSE_BYTES:
                    chunks.append(chunk)
            raw_file.flush()
            os.fsync(raw_file.fileno())
        receipt = {"schema_version": "1.0", "receipt_id": receipt_id,
                   "received_at": datetime.now(timezone.utc).isoformat(),
                   "original_sha256": digest.hexdigest(), "original_bytes": size,
                   "status": "candidate", "verification": "unverified", "verification_label": "未經核實",
                   "disposition": "needs_supplement", "errors": [], "scan_findings": [],
                   "claimed": None, "forwarded_by": None, "source_commit_claim": None,
                   "supplemental": {"label": "轉交者／收件者補述", "platform": None,
                                    "received_at": None, "package_version": None, "package_sha256": None,
                                    "sources": {"platform": "轉交者告知，收件者記錄",
                                                "received_at": "收件者提供" if received_at is not None else "收件者本機時鐘",
                                                "package_version": "轉交者告知，收件者記錄",
                                                "package_sha256": "本機已保管 release-receipt.json，已核 manifest 與 ZIP"}},
                   "conflicts": [], "release_match": None, "export_id": None, "export_fingerprint": None,
                   "item_results": [], "candidate_count": 0,
                   "urls_fetched": False, "rules_changed": False, "pr_eligible": False,
                   "not_proven": ["來源內容與主張", "實際平台與轉交者身分", "平台安裝副本完整性",
                                  "分類正確性、教訓效果及正式採用", "任意秘密或個資不存在"]}
        metadata = [forwarder, source_commit or "", platform or "", package_version or "", received_at or ""]
        supplement = receipt["supplemental"]
        supplement_errors = []
        for key, value, valid in (("platform", platform, lambda v: v in WEB_PLATFORMS + CLI_PLATFORMS),
                                  ("package_version", package_version, lambda v: matches(r"\d+\.\d+\.\d+", v)),
                                  ("received_at", received_at, timestamp)):
            if value is not None:
                if valid(value) and not scan(value):
                    supplement[key] = value
                else:
                    supplement_errors.append("supplement_" + key + "_format")
        if received_at is None:
            supplement["received_at"] = receipt["received_at"]
        if supplement["platform"] in CLI_PLATFORMS:
            receipt["platform_identity"] = "cli-proxy-run"
            receipt["not_proven"].append("CLI 代跑不是網頁版 claude.ai／ChatGPT；網頁平台載入與接手仍未證明")
        if is_text(forwarder) and not scan(forwarder):
            receipt["forwarded_by"] = forwarder
        if matches(COMMIT, source_commit) and not scan(source_commit):
            receipt["source_commit_claim"] = source_commit
        findings = scan("\n".join(metadata))
        data = None
        if size > MAX_PARSE_BYTES:
            receipt["errors"] = ["input_too_large"]
            receipt["scan_status"] = "not_scanned_oversized"
            receipt["disposition"] = "quarantined"
        else:
            raw = b"".join(chunks)
            findings.extend(scan(raw.decode("utf-8", errors="replace")))
            try:
                data, strings = parse_feedback(raw)
                # 同時掃解碼後的欄位，避免 JSON Unicode escape 藏起敏感樣式。
                findings.extend(scan("\n".join(strings)))
            except (ValueError, UnicodeError, RecursionError, OverflowError):
                receipt["errors"].append("invalid_json_or_structure")
            receipt["scan_status"] = "known_patterns_scanned"
        receipt["scan_findings"] = sorted(set(findings))
        if findings:
            receipt["disposition"] = "quarantined"
        # 即使缺欄位或隔離，也記可安全保留的宣稱；不把敏感值複製到收據。
        if isinstance(data, dict):
            package = data.get("package")
            if (is_text(data.get("platform")) and not scan(data["platform"]) and isinstance(package, dict)
                    and matches(ID, package.get("id"))
                    and matches(r"\d+\.\d+\.\d+", package.get("version"))):
                claim = {"platform": data["platform"], "package": {
                    key: package[key] for key in ("id", "version")}}
                for key in ("sha256", "source_commit_sha"):
                    if key in package and is_text(package[key]) and not scan(package[key]):
                        claim["package"][key] = package[key]
                if is_text(data.get("exported_at")) and not scan(data["exported_at"]):
                    claim["exported_at"] = data["exported_at"]
                if not scan(encoded(claim).decode()):
                    receipt["claimed"] = claim
        candidates = []
        if isinstance(data, dict) and data.get("schema") == "rs.pilot-checkpoint/v1" and not findings:
            receipt["errors"].extend(supplement_errors)
            if not is_text(forwarder):
                receipt["errors"].append("forwarder_required")
            receive_checkpoint(data, receipt, supplement, source_commit, repo, store)
        elif checkpoint_only and not findings and not receipt["errors"]:
            receipt["errors"].append("checkpoint_schema_required")
        elif data is not None and not findings:
            receipt["errors"].extend(validate(data))
            receipt["errors"].extend(supplement_errors)
            if not is_text(forwarder):
                receipt["errors"].append("forwarder_required")
            if source_commit and not matches(COMMIT, source_commit):
                receipt["errors"].append("source_commit_format")
            # 即使研究欄位另有缺件，也不隱藏可安全判定的補述矛盾。
            if isinstance(data, dict):
                # 接收時間與模型匯出時間是兩個事件，不能互填或要求相等。
                if data.get("platform") == "unknown" and supplement["platform"] is None:
                    receipt["errors"].append("platform_unknown_without_supplement")
                if (data.get("platform") in ("claude.ai", "ChatGPT") and supplement["platform"] is not None
                        and data["platform"] != supplement["platform"]):
                    receipt["conflicts"].append("supplement_platform_conflict")
                if (isinstance(data.get("package"), dict) and matches(r"\d+\.\d+\.\d+", data["package"].get("version"))
                        and supplement["package_version"] is not None
                        and data["package"]["version"] != supplement["package_version"]):
                    receipt["conflicts"].append("supplement_package_version_conflict")
                if (timestamp(data.get("exported_at")) and supplement["received_at"] is not None
                        and datetime.fromisoformat(data["exported_at"].replace("Z", "+00:00"))
                        > datetime.fromisoformat(supplement["received_at"].replace("Z", "+00:00"))):
                    receipt["conflicts"].append("exported_after_received_at")
            if not (set(receipt["errors"]) - {"platform_format", "platform_unknown_without_supplement"}):
                try:
                    errors, release = release_check(repo, data, source_commit, supplement["package_version"])
                except (OSError, ValueError, KeyError, TypeError):
                    errors, release = ["local_release_unavailable"], None
                receipt["errors"].extend(errors)
                receipt["release_match"] = release
                if release and supplement["package_version"] == release["package_version"]:
                    supplement["package_sha256"] = release["package_sha256"]
                    if (matches(SHA, data["package"]["sha256"])
                            and data["package"]["sha256"] != supplement["package_sha256"]):
                        receipt["conflicts"].append("supplement_package_sha_conflict")
            if receipt["conflicts"]:
                receipt["disposition"] = "conflict"
                receipt["errors"].extend(receipt["conflicts"])
            if not receipt["errors"]:
                exports, contents = accepted_history(store)
                identity = {"feedback": data, "source_commit": receipt["release_match"]["source_commit_sha"]}
                # 舊版已知平台維持原去重指紋；unknown 的平台補述也屬身分，時間則不屬內容。
                if data["platform"] == "unknown":
                    identity["supplemented_platform"] = supplement["platform"]
                export_hash = fingerprint(identity)
                receipt.update(export_id=data["export_id"], export_fingerprint=export_hash)
                previous = exports.get(data["export_id"])
                ids = [item["id"] for item in data["items"]]
                if len(set(ids)) != len(ids) or previous and previous[0] != export_hash:
                    receipt["disposition"] = "conflict"
                    receipt["errors"] = ["same_id_different_content_or_repeated_item_id"]
                    receipt["conflicts_with"] = previous[1] if previous else None
                else:
                    receipt["disposition"] = "duplicate" if previous else "received"
                    for item in data["items"]:
                        # fingerprint 不含 ID，換 ID 也不會把相同內容再升成新候選。
                        content_hash = fingerprint({k: v for k, v in item.items() if k != "id"})
                        duplicate = contents.get(content_hash)
                        result = {"item_id": item["id"], "content_fingerprint": content_hash,
                                  "status": "candidate", "verification": "unverified",
                                  "self_reported_category": item.get("self_reported_category", "未提供"),
                                  "category_verification": "未經核實",
                                  "duplicate_of": duplicate}
                        receipt["item_results"].append(result)
                        if not duplicate and not previous:
                            candidates.append({**result, "receipt_id": receipt_id,
                                               "export_id": data["export_id"], "untrusted_item": item})
                        contents.setdefault(content_hash, {"receipt_id": receipt_id, "item_id": item["id"]})
                    if data["items"] and not candidates:
                        receipt["disposition"] = "duplicate"
        receipt["candidate_count"] = len(candidates)
        private_write(pending / "candidates.jsonl", b"".join(encoded(c).replace(b"\n", b"") + b"\n" for c in candidates))
        private_write(pending / "receipt.json", encoded(receipt))
        readable = ("收件完成；所有候選未經核實，原規則未變更。\n"
                    f"收據：{receipt_id}\n處置：{receipt['disposition']}\n"
                    f"原件 SHA-256：{digest.hexdigest()}\n原件 bytes：{size}\n"
                    f"候選：{len(candidates)}；網址抓取：無；可直接進 PR：否。\n"
                    f"檢查代碼：{', '.join(receipt['errors'] + receipt['scan_findings']) or '無'}\n"
                    "模型自填值見 claimed；轉交者／收件者補述見 supplemental，不覆寫原文。\n"
                    "原件及候選只留私密收件區；命中敏感樣式或超大來件隔離，勿開啟或貼入 PR。\n"
                    "分類僅為來件自稱，未經核實；請看 receipt.json 的 item_results。\n"
                    "下一步：另開獨立回原件核實任務，不得直接採用候選。\n")
        private_write(pending / "receipt.txt", readable.encode())
        pending.rename(store / receipt_id)
        return receipt


class SafeParser(argparse.ArgumentParser):
    def error(self, message):
        self.exit(2, "參數不完整或不合法；請用 --help 查看格式，不顯示原值。\n")


def main():
    parser = SafeParser(description=__doc__)
    parser.add_argument("--input", required=True, help="本機普通檔案；- 從 stdin 接收")
    parser.add_argument("--forwarded-by", required=True, help="轉交者代稱，勿填 email／電話")
    parser.add_argument("--source-commit", help="來件報告所宣稱的來源完整 commit；不能代填期望值")
    parser.add_argument("--platform", help="轉交者告知的平台：claude.ai／ChatGPT；官方 CLI 代跑填 claude-code-cli／codex-cli")
    parser.add_argument("--package-version", help="轉交者告知的包版號，例如 0.1.2；指紋由本機收據帶出")
    parser.add_argument("--received-at", help="收到貼回的含時區時間；預設用本機收件當下時間，不是模型匯出時間")
    args = parser.parse_args()
    supplement = {"platform": args.platform, "package_version": args.package_version, "received_at": args.received_at}
    try:
        if args.input == "-":
            receipt = receive(sys.stdin.buffer, args.forwarded_by, args.source_commit, **supplement)
        else:
            fd = os.open(args.input, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
            with os.fdopen(fd, "rb") as stream:
                if not stat.S_ISREG(os.fstat(stream.fileno()).st_mode):
                    raise ValueError("regular_file_required")
                receipt = receive(stream, args.forwarded_by, args.source_commit, **supplement)
    except (OSError, ValueError, KeyError, TypeError, RecursionError):
        print("收件未完成：本機輸入、私密收件區或歷史索引不可用；不顯示原值。", file=sys.stderr)
        return 1
    print(json.dumps({key: receipt[key] for key in (
        "receipt_id", "disposition", "candidate_count", "status", "verification")}, ensure_ascii=False))
    return 0 if receipt["disposition"] in ("received", "duplicate") else 2


if __name__ == "__main__":
    sys.exit(main())
