#!/usr/bin/env python3
"""RS 交給 P4 的 rubric／判斷包：交件前先用同一份 P4 固定規格擋一次（F6 frame gate）。

用法（repo root）：
  python3 research/scripts/research/check_p4_handoff.py --package <交件目錄> \
      [--p4-repo /Volumes/JCV-Projects/app/jcv-courses] [--json]

結果：exit 0 通過、1 擋下（P4 會拒收或包內不一致）、2 拒用（P4 端 commit／schema
與 pin 不符、P4 repo 讀不到或 schema 用了 gate 不認得的寫法）、64 用法錯誤。

界線（RS-39 §3.3、RS-42 brief）：
- P4 schema 用 `git show <pin commit>:<path>` 唯讀取得，不複製、不 fork；P4 端 commit
  或 schema SHA 跟 pin 不同就拒用，**本程式從不寫回 pin**。
- 擋的是格式與包內一致，不是研究內容對不對；通過不等於可採用，P4 採用仍是本人逐欄批准。
- 只看 RS 交給 P4 的研究內容；P4 的部署包總掃描（JC-89）不在這裡。
"""

import argparse
from collections import OrderedDict
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import subprocess
import sys
from urllib.parse import urlsplit, urlunsplit, parse_qsl, urlencode

sys.path.insert(0, str(Path(__file__).resolve().parent))
from json_schema_subset import SchemaUnsupported, Validator  # noqa: E402

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
DEFAULT_PIN = HERE / "p4_handoff_pin.json"
Q7B_PIN = HERE / "p4_q7b_pin.json"
Q7B_FIELDS = ("companyCategory", "exception", "officialRuleRef", "statutoryDeadlineDate")
# P4's 115-year draft still lacks the year-end capital and extension originals.
Q7B_PENDING_FIELDS = {"exception", "statutoryDeadlineDate"}
OFFICIAL_HOSTS = ("law.moj.gov.tw", "twse.com.tw", "tpex.org.tw")
# 優先讀 RS_P4_REPO；否則依序找 mac-mini 正式開發區與相鄰 checkout（只換讀取位置，pin 不變）。
def default_p4_repo():
    """優先讀 RS_P4_REPO；否則依序找 mac-mini 正式開發區與相鄰 checkout（只換讀取位置，pin 不變）。"""
    env = os.environ.get("RS_P4_REPO")
    if env:
        return Path(os.path.expanduser(env))
    for cand in (Path("/Volumes/JCV-Projects/app/jcv-courses"), ROOT.parent / "jcv-courses"):
        try:
            if (cand / ".git").exists():
                return cand
        except OSError:
            continue
    return Path("/Volumes/JCV-Projects/app/jcv-courses")


DEFAULT_P4_REPO = default_p4_repo()

EXIT_PASS, EXIT_REJECT, EXIT_REFUSED, EXIT_USAGE = 0, 1, 2, 64

FACTORS = ("轉", "缺", "漲", "財")
FIELDS = tuple(f"factors/{f}" for f in FACTORS) + ("valuation", "catalyst")
# 歷史 provenance 原文，P4 規格說不參與計算；不拿現在的格式規則去掃它。
HISTORY_KEYS = {"legacy", "legacyBasis"}
DATE_KEYS = {"observedAt", "validUntil", "date", "periodEnd", "start", "end", "publicationDate", "effectiveFrom", "effectiveTo"}
FINGERPRINT_KEYS = ("sha256", "renderedHtmlSha256", "wrapperSha256", "bodySha256", "rawSha256")
# 前向參照／待補標記：交件 bytes 裡出現就是「懸空」。未知要用 schema 哨兵＋陳述已知事實的
# reason＋到期重查日表達，而不是寫「待補」。
MARKER = re.compile(r"待補|待查|待取|待核|待定|後補查|PENDING|\bpending\b|TBD|TODO|RECHECK_REQUIRED|PLACEHOLDER")
# gapStatus 的 "pending" 是 P4 schema 明定的未知哨兵，不是懸空標記。
SENTINEL_KEYS = {"gapStatus"}
SHA_RE = re.compile(r"^[0-9a-f]{64}$")
# 用 \Z 不用 $：Python 的 $ 會放過結尾多一個換行，P4 的 Ajv（JS RegExp）不會。
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}\Z", re.ASCII)

GROUPS = OrderedDict([
    ("INTEGRITY", "交件 bytes 完整性（manifest／SHA）"),
    ("SCHEMA", "P4 固定 schema 不接受"),
    ("P4RULE", "P4 收件程式在 schema 之外的硬拒收（judgment-validation.mjs）"),
    ("SENTINEL", "未知值的寫法不合法（null／false／0／空字串冒充）"),
    ("VALIDITY", "效期／觀測日缺漏或不合理"),
    ("TRACE", "欄位值回溯不到 RS 端來源"),
    ("G1", "收尾掃描 G1：同包跨欄位口徑衝突"),
    ("G2", "收尾掃描 G2：同一來源被當兩個獨立證據"),
    ("G3", "收尾掃描 G3：懸空的待補項／參照"),
])


class Refused(Exception):
    def __init__(self, code, message):
        super().__init__(message)
        self.code = code
        self.message = message


class Report:
    def __init__(self):
        self.findings = []
        self.notes = []

    def add(self, group, code, file, path, message):
        self.findings.append(dict(group=group, code=code, file=file, path=path, message=message))


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def strict_json(raw):
    """UTF-8 嚴格解碼；重複 key、NaN／Infinity 一律當錯，避免 P4 端解析出不同的值。"""
    def pairs(items):
        seen = {}
        for key, value in items:
            if key in seen:
                raise ValueError(f"duplicate key {key!r}")
            seen[key] = value
        return seen

    def bad_constant(name):
        raise ValueError(f"non-JSON constant {name}")

    return json.loads(raw.decode("utf-8"), object_pairs_hook=pairs, parse_constant=bad_constant)


def obj(value):
    return value if isinstance(value, dict) else {}


def arr(value):
    return value if isinstance(value, list) else []


def real_date(text):
    if not isinstance(text, str) or not DATE_RE.match(text):
        return None
    try:
        return date.fromisoformat(text)
    except ValueError:
        return None


# ---------- P4 固定規格（只讀） ----------

def git(repo, *args):
    return subprocess.run(["git", "-C", str(repo), *args], capture_output=True, check=False)


def read_pinned_file(repo, commit, entry):
    shown = git(repo, "show", f"{commit}:{entry['path']}")
    if shown.returncode != 0:
        raise Refused("P4_PATH_MISSING", f"P4 {commit[:12]} 沒有 {entry['path']}")
    raw = shown.stdout
    actual_sha = sha(raw)
    if actual_sha != entry["sha256"] or len(raw) != entry["bytes"]:
        raise Refused("P4_SCHEMA_DRIFT",
                      f"{entry['path']} 在 P4 {commit[:12]} 的 SHA {actual_sha}／{len(raw)} bytes 與 pin "
                      f"{entry['sha256']}／{entry['bytes']} 不同；拒用，不自動更新 pin")
    return raw


def load_pin(path):
    try:
        pin = strict_json(Path(path).read_bytes())
    except (OSError, ValueError) as error:
        raise Refused("PIN_UNREADABLE", f"pin 檔讀不到或不是合法 JSON：{error}")
    entries = [pin.get("spec"), pin.get("rules")] + list((pin.get("schemas") or {}).values())
    ok = (isinstance(pin.get("commit"), str) and re.fullmatch(r"[0-9a-f]{40}", pin["commit"])
          and set(pin.get("schemas") or {}) == {"rubric", "judgment"}
          and all(isinstance(e, dict) and isinstance(e.get("path"), str) and SHA_RE.match(str(e.get("sha256")))
                  and isinstance(e.get("bytes"), int) for e in entries))
    if not ok:
        raise Refused("PIN_MALFORMED", "pin 檔缺 commit（40 碼）、spec、rules 或 rubric／judgment schema 的 path／sha256／bytes")
    return pin


def load_p4(repo, pin, requested_commit=None):
    commit = pin["commit"]
    if requested_commit and requested_commit != commit:
        raise Refused("P4_COMMIT_NOT_PINNED",
                      f"要求用 P4 commit {requested_commit}，但 pin 是 {commit}；gate 不自動換 pin，要換須另開任務審查")
    repo = Path(os.path.expanduser(str(repo)))
    try:
        readable = (repo / ".git").exists() or git(repo, "rev-parse", "--git-dir").returncode == 0
    except OSError:  # 例如路徑看得到但沒權限（CI runner 讀開發機家目錄）
        readable = False
    if not readable:
        raise Refused("P4_REPO_UNAVAILABLE", f"讀不到 P4 repo：{repo}（gate 不改用其他來源或快取）")
    resolved = git(repo, "rev-parse", "--verify", "--quiet", f"{commit}^{{commit}}")
    if resolved.returncode != 0 or resolved.stdout.decode().strip() != commit:
        raise Refused("P4_COMMIT_MISSING", f"P4 repo 裡找不到 pin 的 commit {commit}（請在 P4 repo 唯讀 fetch，不要改 pin）")
    out = {"commit": commit, "repo": repo}
    # rules＝P4 收件程式 judgment-validation.mjs：gate 照它補 schema 之外的硬拒收，它變了也要拒用。
    for name, entry in [("spec", pin["spec"]), ("rules", pin["rules"])] + sorted(pin["schemas"].items()):
        raw = read_pinned_file(repo, commit, entry)
        if name in ("spec", "rules"):
            continue
        try:
            out[name] = Validator(strict_json(raw))
        except SchemaUnsupported as error:
            raise Refused("SCHEMA_UNSUPPORTED", f"{entry['path']} 用了 gate 沒實作的 schema 寫法，拒用而不是略過：{error}")
        except ValueError as error:
            raise Refused("SCHEMA_UNREADABLE", f"{entry['path']} 不是合法 JSON：{error}")
    return out


def official_url(url):
    if not isinstance(url, str) or any(c.isspace() or ord(c) < 32 or ord(c) == 127 for c in url):
        return False
    try:
        parsed = urlsplit(url)
        host = parsed.hostname or ""
        return (parsed.scheme == "https" and parsed.username is None and parsed.password is None
                and parsed.port in (None, 443) and any(host == d or host.endswith("." + d) for d in OFFICIAL_HOSTS))
    except ValueError:
        return False


def q7b_rule_ref(ref):
    if not isinstance(ref, dict) or set(ref) != {"url", "article", "retrievedAt", "sha256"}:
        return False
    try:
        return (official_url(ref["url"]) and isinstance(ref["article"], str) and bool(ref["article"].strip())
                and bool(SHA_RE.fullmatch(ref["sha256"]))
                and datetime.fromisoformat(ref["retrievedAt"].replace("Z", "+00:00")).utcoffset() is not None)
    except (AttributeError, TypeError, ValueError):
        return False


def run_q7b_proposal(proposal, p4_repo=DEFAULT_P4_REPO, p4_commit=None):
    """RS-42 F6 for open Q7-B proposals. The original rubric/judgment gate stays on its own pin."""
    report = Report()
    p4_repo = Path(os.path.expanduser(str(p4_repo)))
    try:
        pin = strict_json(Q7B_PIN.read_bytes())
        commit = pin["commit"]
        if p4_commit and p4_commit != commit:
            raise Refused("P4_COMMIT_NOT_PINNED", "Q7-B 提案須用固定 P4 版本")
        resolved = git(p4_repo, "rev-parse", "--verify", f"{commit}^{{commit}}")
        if resolved.returncode != 0 or resolved.stdout.decode().strip() != commit:
            raise Refused("P4_COMMIT_MISSING", "找不到 Q7-B 固定 P4 commit")
        draft = strict_json(read_pinned_file(p4_repo, commit, pin["draft"]))
        validator = Validator(strict_json(read_pinned_file(p4_repo, commit, pin["proposal"])))
    except Refused as error:
        return EXIT_REFUSED, dict(verdict="REFUSED", code=error.code, message=error.message, findings=[], notes=[])
    except (OSError, KeyError, TypeError, ValueError, SchemaUnsupported) as error:
        return EXIT_REFUSED, dict(verdict="REFUSED", code="Q7B_PIN_UNREADABLE", message=type(error).__name__, findings=[], notes=[])

    name = Path(proposal).name
    try:
        data = strict_json(Path(proposal).read_bytes())
    except (OSError, ValueError):
        report.add("INTEGRITY", "PROPOSAL_UNREADABLE", name, "/", "候選不是可讀的嚴格 JSON")
    else:
        for path, keyword, message in validator.errors(data):
            report.add("SCHEMA", f"SCHEMA_{keyword.upper()}", name, path, message)
        if not report.findings:
            expected = {f"/targets/{index}/legalWindow/{field}": (field, target["legalWindow"][field])
                        for index, target in enumerate(draft["targets"]) for field in Q7B_FIELDS}
            fields, ids = set(), set()
            for index, change in enumerate(data["changes"]):
                pointer, value = change["field"], change["to"]
                field, original = expected.get(pointer, (None, None))
                if field == "officialRuleRef":
                    valid_value = isinstance(value, list) and bool(value) and all(q7b_rule_ref(ref) for ref in value)
                else:
                    valid_value = isinstance(value, str) and bool(value.strip()) and not MARKER.search(value)
                if field in Q7B_PENDING_FIELDS:
                    report.add("P4RULE", "Q7B_YEAR_END_ORIGINAL_PENDING", name, f"/changes/{index}",
                               "115 年度的期末股本與當期展延原件尚缺，例外與確定期限留在缺口表")
                elif (not field or change["from"] != original or change["status"] != "open"
                        or change["requiredRole"] != "owner-ruling" or not valid_value
                        or pointer in fields or change["id"] in ids):
                    report.add("P4RULE", "Q7B_CANDIDATE_SCOPE", name, f"/changes/{index}",
                               "必須為草稿四欄之一的唯一待審改動，且有合法候選值")
                fields.add(pointer)
                ids.add(change["id"])
            if not fields:
                report.add("P4RULE", "Q7B_EMPTY_PROPOSAL", name, "/changes", "全空只交缺口表，沒有可提議欄位")
    verdict = "REJECTED" if report.findings else "PASS"
    return (EXIT_REJECT if report.findings else EXIT_PASS), dict(
        verdict=verdict, p4Commit=commit, checked=[name], findings=report.findings, notes=[])


# ---------- 交件包 ----------

def read_package(directory, judgment_name, report):
    directory = Path(directory)
    if not directory.is_dir():
        raise Refused("PACKAGE_MISSING", f"交件目錄不存在：{directory}")
    files = {}
    candidates = {
        "manifest": ["manifest.json"],
        "rubric": ["rubric.json"],
        "judgment": [judgment_name] if judgment_name else ["judgment.json", "judgment-skeleton.json"],
        "evidence": ["field-evidence.json"],
        "financial": ["financial-inputs.json"],
    }
    for role, names in candidates.items():
        present = [n for n in names if (directory / n).is_file()]
        if len(present) > 1:
            report.add("INTEGRITY", "AMBIGUOUS_FILE", present[0], "", f"同時有 {present}，不知道交哪一份；請只留一份或用 --judgment 指定")
            continue
        if not present:
            continue
        name = present[0]
        raw = (directory / name).read_bytes()
        try:
            files[role] = dict(name=name, raw=raw, data=strict_json(raw))
        except (UnicodeDecodeError, ValueError) as error:
            report.add("INTEGRITY", "JSON_INVALID", name, "", f"不是嚴格的 UTF-8 JSON：{error}")
    if "manifest" not in files:
        report.add("INTEGRITY", "MANIFEST_MISSING", "manifest.json", "", "缺 manifest.json；P4 要求各檔 SHA256，沒有 manifest 無法交件")
    if "rubric" not in files and "judgment" not in files:
        report.add("INTEGRITY", "NOTHING_TO_CHECK", "", "", "目錄裡沒有 rubric.json 也沒有判斷包，沒有東西可檢查（不給空綠燈）")
    if "judgment" in files and "evidence" not in files:
        report.add("TRACE", "EVIDENCE_MISSING", "field-evidence.json", "", "有判斷包但沒有 field-evidence.json，欄位值無法回溯 RS 來源")
    return directory, files


def check_integrity(directory, files, pin, report):
    manifest = files.get("manifest", {}).get("data")
    if not isinstance(manifest, dict):
        return
    listed = {}
    for record in manifest.get("files") or []:
        if not isinstance(record, dict) or not isinstance(record.get("path"), str):
            report.add("INTEGRITY", "MANIFEST_RECORD", "manifest.json", "/files", "files 內有缺 path 的紀錄")
            continue
        listed[record["path"]] = record
        target = directory / record["path"]
        if not target.is_file():
            report.add("INTEGRITY", "MANIFEST_FILE_MISSING", "manifest.json", "/files", f"manifest 列了 {record['path']}，目錄裡沒有")
            continue
        raw = target.read_bytes()
        if sha(raw) != record.get("sha256") or len(raw) != record.get("bytes"):
            report.add("INTEGRITY", "BYTES_DRIFT", record["path"], "", "實際 bytes 與 manifest 的 sha256／bytes 不同；改過內容要重新固定 SHA")
    for role, item in files.items():
        if role != "manifest" and item["name"] not in listed:
            report.add("INTEGRITY", "UNLISTED_FILE", item["name"], "", "要交的檔案沒有列進 manifest.files，P4 收不到它的 SHA")
    checked = {item["name"] for item in files.values()}
    for path in listed:
        target = directory / path
        if path in checked or not path.endswith(".json") or not target.is_file():
            continue
        try:
            kind = obj(strict_json(target.read_bytes())).get("schema")
        except (UnicodeDecodeError, ValueError):
            continue
        if kind in ("imap.judgment/v2", "imap.rubric/v1"):
            report.add("INTEGRITY", "UNCHECKED_DELIVERABLE", path, "",
                       f"manifest 列了 {kind} 的檔案卻沒被檢查（檔名不是預設）；用 --judgment 指定或改名，不能只驗其他檔就給綠燈")
    sums = directory / "SHA256SUMS"
    if sums.is_file():
        for line in sums.read_text(encoding="utf-8").splitlines():
            if not line.strip():
                continue
            digest, _, name = line.partition("  ")
            target = directory / name
            if not target.is_file() or sha(target.read_bytes()) != digest:
                report.add("INTEGRITY", "SHA256SUMS_DRIFT", "SHA256SUMS", "", f"{name} 與 SHA256SUMS 不符")
    # 交件宣稱依據的 P4 規格必須就是 pin 的那一份；宣稱別份等於用錯尺。
    declared = {r.get("path"): r for r in manifest.get("sources") or [] if isinstance(r, dict)}
    needed = [pin["spec"]]
    if "rubric" in files:
        needed.append(pin["schemas"]["rubric"])
    if "judgment" in files:
        needed.append(pin["schemas"]["judgment"])
    for entry in needed:
        record = declared.get(entry["path"])
        if record is None:
            report.add("INTEGRITY", "MANIFEST_P4_SOURCE_MISSING", "manifest.json", "/sources",
                       f"manifest.sources 沒宣告依據 P4 {entry['path']}")
        elif record.get("commit") != pin["commit"] or record.get("sha256") != entry["sha256"]:
            report.add("INTEGRITY", "MANIFEST_P4_SOURCE_MISMATCH", "manifest.json", "/sources",
                       f"manifest 宣稱的 {entry['path']} commit／SHA 與 pin 不同（交件是照別份規格做的）")


def check_schema(files, p4, report):
    for role in ("rubric", "judgment"):
        if role in files:
            for path, keyword, message in p4[role].errors(files[role]["data"]):
                report.add("SCHEMA", f"SCHEMA_{keyword.upper()}", files[role]["name"], path, message)


def walk(node, path=()):
    yield path, node
    if isinstance(node, dict):
        for key, value in node.items():
            yield from walk(value, path + (key,))
    elif isinstance(node, list):
        for i, value in enumerate(node):
            yield from walk(value, path + (i,))


def ptr(parts):
    return "/" + "/".join(str(p) for p in parts)


def sweep_strings(name, data, report, exempt=()):
    """G3 懸空標記＋空字串＋不存在的日期；歷史 provenance 不掃。"""
    for path, value in walk(data):
        if any(p in HISTORY_KEYS for p in path) or not isinstance(value, str):
            continue
        if path and path[-1] in SENTINEL_KEYS:
            continue
        where = ptr(path)
        if where in exempt:
            continue
        if not value.strip():
            report.add("SENTINEL", "EMPTY_STRING", name, where, "空字串／只有空白：未知不能用空字串冒充，要寫成 schema 的哨兵並說明已知事實")
        found = MARKER.search(value)
        if found:
            report.add("G3", "DANGLING_MARKER", name, where,
                       f"交件內容仍有待補標記「{found.group(0)}」：未知要寫成 schema 哨兵＋陳述已查到什麼＋重查到期日")
        if path and path[-1] in DATE_KEYS and DATE_RE.match(value) and real_date(value) is None:
            report.add("VALIDITY", "INVALID_DATE", name, where, f"{value} 不是存在的日期")


def norm_url(url):
    parts = urlsplit(url.strip())
    query = urlencode(sorted(parse_qsl(parts.query, keep_blank_values=True)))
    return urlunsplit((parts.scheme.lower(), parts.netloc.lower(), parts.path.rstrip("/"), query, ""))


def source_key(source):
    if isinstance(source.get("url"), str):
        return "url:" + norm_url(source["url"])
    if isinstance(source.get("internalRef"), str):
        return "ref:" + source["internalRef"].strip()
    return None


def resolve_internal_ref(ref):
    path = PurePosixPath(ref.split("#", 1)[0].strip())
    if not str(path) or path.is_absolute() or ".." in path.parts:
        return False
    return (ROOT / path).is_file()


def is_falsy_value(field, value):
    if field.startswith("factors/"):
        return value.get("level") == 0 and not isinstance(value.get("level"), bool)
    if field == "catalyst":
        return any(value.get(k) is False for k in ("event", "dated", "profitLink"))
    if field == "valuation":
        return value.get("comparable") is False
    return False


def classify(field, value):
    """回 'unknown'（schema 允許的未知哨兵）或 'determined'（宣稱已判定）。"""
    if field.startswith("factors/"):
        if value.get("gapStatus") == "pending" and value.get("level") == 0 and not isinstance(value.get("level"), bool):
            return "unknown"
        return "determined"
    if field == "valuation" and value.get("method") == "none":
        return "unknown"
    return "determined"


def check_sentinels(name, i, field, value, report):
    where = f"/directions/{i}/{field}"
    if field.startswith("factors/"):
        level, gap = value.get("level"), value.get("gapStatus")
        if level is None:
            report.add("SENTINEL", "UNKNOWN_AS_NULL", name, where + "/level",
                       "level=null：P4 不收 null；未知要寫 level 0＋gapStatus \"pending\"，已判定才給 0／0.5／1")
        elif level == 0 and not isinstance(level, bool) and "gapStatus" not in value:
            report.add("SENTINEL", "ZERO_WITHOUT_GAPSTATUS", name, where,
                       "level 0 沒帶 gapStatus：P4 規格要求 0 必帶 gapStatus，否則分不出『查過是反作用』還是『沒查』")
        elif level == 0.5 and not isinstance(level, bool) and "gapStatus" not in value:
            report.add("SENTINEL", "HALF_WITHOUT_GAPSTATUS", name, where,
                       "level 0.5 沒帶 gapStatus：P4 規格要求 0／0.5 保留 gapStatus（歷史判斷包一律帶 outlook 或 pending）")
        elif level == 0 and gap in ("opposing", "not_applicable", "outlook") and not value.get("sources"):
            report.add("SENTINEL", "ZERO_WITHOUT_EVIDENCE", name, where,
                       f"level 0／{gap} 是判定，卻沒有任何來源：沒查就寫 0 是冒充，未知請用 gapStatus pending")
        for key in ("observedAt", "validUntil"):
            if value.get(key) is None:
                report.add("VALIDITY", "EMPTY_VALIDITY", name, f"{where}/{key}", f"{key} 是空的（null 或缺）：效期與觀測日必須填真實日期")
    elif field == "catalyst":
        nulls = [k for k in ("event", "dated", "profitLink") if value.get(k) is None]
        if nulls:
            report.add("SENTINEL", "UNKNOWN_AS_NULL", name, where,
                       f"{'／'.join(nulls)}=null：P4 的事件旗標沒有『未知』哨兵，必須查證後填 true／false，false 要附本輪查核來源")
        if value.get("validUntil") is None:
            report.add("VALIDITY", "EMPTY_VALIDITY", name, where + "/validUntil", "validUntil 是空的：效期必須填真實日期")
    elif field == "valuation":
        if value.get("comparable") is None:
            report.add("SENTINEL", "UNKNOWN_AS_NULL", name, where + "/comparable",
                       "comparable=null：估值未知要改 method \"none\"＋comparable false＋reason，不能留 null")
        for key in ("eps", "multiple", "bvps"):
            sub = value.get(key)
            if isinstance(sub, dict) and "value" in sub:
                if sub["value"] is None:
                    report.add("SENTINEL", "UNKNOWN_AS_NULL", name, f"{where}/{key}/value",
                               f"{key}.value=null：數字未知就不能用這個估值分支，改 method \"none\"")
                else:
                    try:
                        if Decimal(str(sub["value"])) == 0:
                            report.add("SENTINEL", "ZERO_AS_UNKNOWN", name, f"{where}/{key}/value",
                                       f"{key}=0：疑似以 0 冒充未知；未知請改 method \"none\"")
                    except InvalidOperation:
                        pass
        if value.get("validUntil") is None:
            report.add("VALIDITY", "EMPTY_VALIDITY", name, where + "/validUntil", "validUntil 是空的：效期必須填真實日期")


def check_trace(jname, ename, i, code, field, value, entry, ctx, report):
    where = f"/directions/{i}/{field}"
    kind = classify(field, value)
    if entry is None:
        report.add("TRACE", "NO_EVIDENCE_ENTRY", ename, where, "field-evidence.json 沒有這個欄位的來源定位")
        return
    if not isinstance(entry.get("status"), str) or not entry["status"].strip():
        report.add("TRACE", "EVIDENCE_STATUS_MISSING", ename, where, "來源定位缺 status，看不出這筆查到什麼程度")
    if entry.get("code") != code:
        report.add("G1", "EVIDENCE_CODE_MISMATCH", ename, where,
                   f"來源定位的公司 {entry.get('code')!r} 與判斷包代表股 {code!r} 不同")
    observed, until = real_date(entry.get("observedAt")), real_date(entry.get("validUntil"))
    for key, parsed in (("observedAt", observed), ("validUntil", until)):
        if parsed is None:
            report.add("VALIDITY", "EMPTY_VALIDITY", ename, f"{where}/{key}", f"來源定位的 {key} 是空的或不是日期")
    if observed and until and until < observed:
        report.add("VALIDITY", "VALIDITY_BEFORE_OBSERVED", ename, where, f"validUntil {until} 早於觀測日 {observed}")
    if entry.get("validUntil") != value.get("validUntil"):
        report.add("G1", "VALIDITY_MISMATCH", jname, where + "/validUntil",
                   f"判斷包 validUntil {value.get('validUntil')!r} 與來源定位 {entry.get('validUntil')!r} 不同")
    if field.startswith("factors/") and entry.get("observedAt") != value.get("observedAt"):
        report.add("G1", "OBSERVED_MISMATCH", jname, where + "/observedAt",
                   f"判斷包 observedAt {value.get('observedAt')!r} 與來源定位 {entry.get('observedAt')!r} 不同")

    sources = entry.get("sources") if isinstance(entry.get("sources"), list) else []
    if kind == "determined" and not sources:
        if is_falsy_value(field, value):
            report.add("SENTINEL", "FALSY_WITHOUT_CHECK", jname, where,
                       "填了 false／0 卻沒有任何本輪查核來源：P4 會把它當成『查過確定沒有』，未查不能這樣填")
        else:
            report.add("TRACE", "DETERMINED_WITHOUT_SOURCE", ename, where, "已判定的欄位在來源定位裡沒有任何 RS 來源")
    seen_keys, seen_prints, source_untils = {}, {}, []
    for j, source in enumerate(sources):
        at = f"{where}/sources/{j}"
        if not isinstance(source, dict):
            report.add("TRACE", "SOURCE_MALFORMED", ename, at, "來源不是物件")
            continue
        key = source_key(source)
        if key is None:
            report.add("TRACE", "SOURCE_WITHOUT_LOCATOR", ename, at, "來源沒有 url 也沒有 internalRef")
            continue
        if key.startswith("url:") and not source["url"].startswith("https://"):
            report.add("TRACE", "SOURCE_NOT_HTTPS", ename, at, "P4 只收 https:// 網址")
        if key.startswith("ref:") and not resolve_internal_ref(source["internalRef"]):
            report.add("G3", "DANGLING_INTERNAL_REF", ename, at, f"internalRef {source['internalRef']!r} 在本 repo 找不到檔案")
        if key.startswith("url:"):
            prints = [source[k] for k in FINGERPRINT_KEYS if source.get(k) is not None]
            if not prints:
                report.add("TRACE", "SOURCE_WITHOUT_FINGERPRINT", ename, at,
                           "網址來源沒有原件指紋（sha256／renderedHtmlSha256／wrapperSha256），之後無法核對讀的是哪一版")
            for fp in prints:
                if not (isinstance(fp, str) and SHA_RE.match(fp)):
                    report.add("TRACE", "FINGERPRINT_MALFORMED", ename, at, f"原件指紋 {fp!r} 不是 64 碼 sha256")
                elif fp in seen_prints and seen_prints[fp][0] != key:
                    report.add("G2", "SAME_BYTES_TWO_SOURCES", ename, at,
                               f"與第 {seen_prints[fp][1]} 筆來源是同一份原件 bytes，卻用不同網址算成兩個證據")
                else:
                    seen_prints.setdefault(fp, (key, j))
        if key in seen_keys:
            report.add("G2", "DUPLICATE_SOURCE", ename, at, f"與第 {seen_keys[key]} 筆是同一個來源，重複列算兩個證據")
        seen_keys.setdefault(key, j)
        for k in ("observedAt", "validUntil"):
            if real_date(source.get(k)) is None:
                report.add("VALIDITY", "SOURCE_VALIDITY_EMPTY", ename, f"{at}/{k}", f"來源的 {k} 是空的或不是日期")
        if real_date(source.get("validUntil")):
            source_untils.append(real_date(source["validUntil"]))
    if until and source_untils and until > min(source_untils):
        report.add("G1", "VALIDITY_EXCEEDS_SOURCE", ename, where + "/validUntil",
                   f"欄位效期 {until} 比最早到期的來源 {min(source_untils)} 還長；效期要取來源與最早重驗點")
    # 判斷包裡列的每份來源都要在 RS 端定位得到。
    bundle_keys = []
    for j, source in enumerate(arr(value.get("sources"))):
        key = source_key(source) if isinstance(source, dict) else None
        if key in bundle_keys:
            report.add("G2", "DUPLICATE_SOURCE", jname, f"{where}/sources/{j}", "判斷包同一欄位重複列同一來源")
        bundle_keys.append(key)
        if key is not None and key not in seen_keys:
            report.add("TRACE", "BUNDLE_SOURCE_UNTRACED", jname, f"{where}/sources/{j}",
                       "判斷包列的來源在 field-evidence.json 找不到對應定位")
    claim_ids = entry.get("claimIds")
    if claim_ids is not None and not (isinstance(claim_ids, list) and all(isinstance(c, str) and c.strip() for c in claim_ids)):
        report.add("TRACE", "CLAIM_IDS_MALFORMED", ename, where + "/claimIds", "claimIds 必須是非空字串清單")
    elif ctx["require_claims"] and kind == "determined" and not claim_ids:
        report.add("TRACE", "CLAIM_ID_MISSING", ename, where, "已開啟 claim_id 檢查，但此欄位沒有對應 claim_id")
    if ctx["ledger"] is not None and isinstance(claim_ids, list):
        for cid in claim_ids:
            if isinstance(cid, str) and cid not in ctx["ledger"]:
                report.add("G3", "DANGLING_CLAIM_ID", ename, where, f"claim_id {cid!r} 不在指定的 claim ledger")


def check_judgment(files, ctx, report):
    j = files.get("judgment")
    if not j or not isinstance(j["data"], dict):
        return
    data, jname = j["data"], j["name"]
    sweep_strings(jname, data, report)
    evidence = files.get("evidence")
    ename = evidence["name"] if evidence else "field-evidence.json"
    entries = {}
    if evidence and isinstance(evidence["data"], dict):
        sweep_strings(ename, evidence["data"], report)
        if evidence["data"].get("bundleId") != data.get("bundleId"):
            report.add("G1", "BUNDLE_ID_MISMATCH", ename, "/bundleId", "來源定位的 bundleId 與判斷包不同")
        for k, entry in enumerate(arr(evidence["data"].get("entries"))):
            if not isinstance(entry, dict):
                report.add("TRACE", "EVIDENCE_MALFORMED", ename, f"/entries/{k}", "來源定位不是物件")
                continue
            pointer = entry.get("pointer")
            if pointer in entries:
                report.add("G1", "DUPLICATE_POINTER", ename, f"/entries/{k}", f"{pointer} 有兩筆來源定位，不知道哪筆算數")
            entries.setdefault(pointer, entry)
    manifest = files.get("manifest", {}).get("data")
    if isinstance(manifest, dict) and "bundleId" in manifest and manifest["bundleId"] != data.get("bundleId"):
        report.add("G1", "BUNDLE_ID_MISMATCH", "manifest.json", "/bundleId", "manifest 的 bundleId 與判斷包不同")
    rubric = files.get("rubric", {}).get("data")
    if isinstance(rubric, dict) and rubric.get("version") != data.get("rubricVersion"):
        report.add("G1", "RUBRIC_VERSION_MISMATCH", jname, "/rubricVersion",
                   f"判斷包綁 {data.get('rubricVersion')!r}，同包 rubric 是 {rubric.get('version')!r}")
    expected = set()
    directions = data.get("directions") if isinstance(data.get("directions"), list) else []
    check_p4_rules(jname, data, report)
    for i, direction in enumerate(directions):
        if not isinstance(direction, dict):
            continue
        code = obj(direction.get("representative")).get("code")
        for field in FIELDS:
            node = obj(direction.get("factors")).get(field.split("/")[1]) if field.startswith("factors/") else direction.get(field)
            if not isinstance(node, dict):
                continue
            pointer = f"/directions/{i}/{field}"
            expected.add(pointer)
            check_sentinels(jname, i, field, node, report)
            check_trace(jname, ename, i, code, field, node, entries.get(pointer), ctx, report)
    for pointer in entries:
        if pointer not in expected:
            report.add("G3", "ORPHAN_EVIDENCE", ename, str(pointer), "來源定位指向判斷包裡不存在的欄位")
    check_based_on(data, jname, ctx, report)
    check_financial(files, directions, report)


P4_DATE_KEYS = ("observedAt", "validUntil", "periodEnd", "date", "start", "end", "effectiveFrom", "effectiveTo")


def check_p4_rules(name, data, report):
    """照 P4 pin commit 的 judgment-validation.mjs，補 schema 之外的硬拒收（P4 收件時丟 TypeError／RangeError）。"""
    for path, node in walk(data):
        if not isinstance(node, dict):
            continue
        where = ptr(path) if path else ""
        for key in P4_DATE_KEYS:
            value = node.get(key)
            if isinstance(value, str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}", value, re.ASCII) and real_date(value) is None:
                report.add("P4RULE", "P4_INVALID_CALENDAR_DATE", name, f"{where}/{key}", f"{value} 不是存在的日期，P4 會丟 invalid calendar date")
        pairs = (("observedAt", "validUntil", "observedAt 晚於 validUntil"), ("start", "end", "window start 晚於 end"),
                 ("effectiveFrom", "effectiveTo", "effectiveFrom 晚於 effectiveTo"))
        for a, b, message in pairs:
            if node.get(a) and node.get(b) and isinstance(node[a], str) and isinstance(node[b], str) and node[a] > node[b]:
                report.add("P4RULE", "P4_DATE_ORDER", name, where, message)
        if isinstance(node.get("validUntil"), str) and node["validUntil"]:
            for j, source in enumerate(arr(node.get("sources"))):
                until = obj(source).get("validUntil")
                if isinstance(until, str) and until and node["validUntil"] > until:
                    report.add("P4RULE", "P4_PARENT_EXCEEDS_SOURCE", name, f"{where}/validUntil",
                               f"欄位效期 {node['validUntil']} 晚於判斷包第 {j} 筆來源自己的效期 {until}，P4 會丟 parent validUntil exceeds source validity")
    if not isinstance(data, dict) or data.get("schema") != "imap.judgment/v2":
        return
    seen = set()
    for i, direction in enumerate(arr(data.get("directions"))):
        direction = obj(direction)
        ident = direction.get("id")
        if ident in seen:
            report.add("P4RULE", "P4_DUPLICATE_DIRECTION_ID", name, f"/directions/{i}/id", f"direction id {ident!r} 重複，P4 會拒收")
        seen.add(ident)
        code = obj(direction.get("representative")).get("code")
        if code not in arr(direction.get("members")):
            report.add("P4RULE", "P4_REPRESENTATIVE_NOT_MEMBER", name, f"/directions/{i}/representative",
                       f"代表股 {code!r} 不在 members，P4 會拒收")


def check_based_on(data, jname, ctx, report):
    based = data.get("basedOn")
    if not isinstance(based, dict) or not isinstance(based.get("path"), str):
        return
    shown = git(ctx["p4"]["repo"], "show", f"{ctx['p4']['commit']}:{based['path']}")
    if shown.returncode != 0:
        report.add("TRACE", "BASED_ON_MISSING", jname, "/basedOn/path", f"P4 固定 commit 裡沒有 basedOn 指的 {based['path']}")
    elif sha(shown.stdout) != based.get("sha256"):
        report.add("G1", "BASED_ON_SHA_MISMATCH", jname, "/basedOn/sha256", "basedOn 的 sha256 與 P4 固定 commit 的原件不同")


def check_financial(files, directions, report):
    """財因子級別 vs 同包財務輸入：依同包 rubric 的期間與口徑機械比對。"""
    fin, rubric = files.get("financial"), files.get("rubric", {}).get("data")
    if not fin or not isinstance(fin["data"], dict):
        return
    fname = fin["name"]
    sweep_strings(fname, fin["data"], report)
    periods = (((rubric or {}).get("financialFactor") or {}).get("periods") or {}) if isinstance(rubric, dict) else {}
    values = {}
    for c, company in enumerate(arr(fin["data"].get("companies"))):
        company = obj(company)
        code = company.get("code")
        for k, field in enumerate(arr(company.get("fields"))):
            field = obj(field)
            at = f"/companies/{c}/fields/{k}"
            if field.get("entity", code) != code:
                report.add("G1", "ENTITY_MISMATCH", fname, at, f"欄位 entity {field.get('entity')!r} 與公司 {code!r} 不同")
            key = (code, field.get("metric"), field.get("period"))
            item = (field.get("value"), field.get("unit"))
            if key in values and values[key][0] != item:
                report.add("G1", "METRIC_CONFLICT", fname, at,
                           f"{key[0]} {key[1]} {key[2]} 出現兩個不同的值或單位：{values[key][0]} vs {item}")
                values[key] = (None, "CONFLICT", at)
            values.setdefault(key, (item, None, at))
    if not periods.get("from") or not periods.get("to"):
        return
    p_from, p_to = periods["from"], periods["to"]

    def number(code, metric, period):
        found = values.get((code, metric, period))
        if not found or found[1] == "CONFLICT" or found[0][0] is None:
            return None, None
        try:
            return Decimal(str(found[0][0])), found[0][1]
        except InvalidOperation:
            return None, None

    for i, direction in enumerate(directions):
        direction = obj(direction)
        code = obj(direction.get("representative")).get("code")
        factor = obj(direction.get("factors")).get("財")
        if not isinstance(factor, dict) or not any(k[0] == code for k in values):
            continue
        metrics = ("netRevenue", "netProfit") if (code, "netRevenue", p_from) in values else ("operatingProfit",)
        pairs = [(number(code, m, p_from), number(code, m, p_to)) for m in metrics]
        where = f"/directions/{i}/factors/財"
        if any(a[0] is None or b[0] is None for a, b in pairs):
            expect = "unknown"
        elif any(a[1] != b[1] for a, b in pairs):
            report.add("G1", "UNIT_MISMATCH", fname, where, f"{code} {p_from}／{p_to} 單位不同，不能直接比較")
            continue
        else:
            expect = "improved" if all(b[0] > a[0] for a, b in pairs) else "not-improved"
        level, gap = factor.get("level"), factor.get("gapStatus")
        if level is None or isinstance(level, bool):
            continue  # null／bool 已由 schema 與哨兵檢查報過，不重複算成口徑衝突
        ok = ((expect == "unknown" and level == 0 and gap == "pending")
              or (expect == "improved" and level == 1)
              or (expect == "not-improved" and level == 0 and gap not in (None, "pending")))
        if not ok:
            wanted = {"unknown": "缺輸入，應為 level 0＋gapStatus pending",
                      "improved": f"{p_to} 高於 {p_from}，應為 level 1",
                      "not-improved": f"{p_to} 未高於 {p_from}，應為 level 0（gapStatus opposing 等，不是 pending）"}[expect]
            report.add("G1", "FINANCIAL_FACTOR_CONFLICT", files["judgment"]["name"], where,
                       f"{code} 財因子 level={level!r}、gapStatus={gap!r}，但同包財務輸入（{'＋'.join(metrics)}）{wanted}")


def check_rubric(files, report):
    r = files.get("rubric")
    if not r or not isinstance(r["data"], dict):
        return
    # P4 規格：ownerRuling 由本人真實裁示填入，候選可留待件標記；所以只有這一欄豁免。
    changes = r["data"].get("changesFromPrevious")
    exempt = {f"/{k}/to" for k, c in enumerate(changes) if isinstance(c, dict) and c.get("field") == "ownerRuling"} \
        if isinstance(changes, list) else set()
    sweep_strings(r["name"], changes, report, exempt=exempt)
    ruling = r["data"].get("ownerRuling")
    if isinstance(ruling, str) and not ruling.strip():
        report.add("SENTINEL", "EMPTY_STRING", r["name"], "/ownerRuling", "ownerRuling 只有空白：P4 只允許本人裁示或待件標記")
    check_p4_rules(r["name"], r["data"], report)
    if isinstance(ruling, str) and MARKER.search(ruling):
        report.notes.append(f"rubric.ownerRuling={ruling!r}：P4 規格允許候選留待件標記，由本人填入，不算懸空")


def load_ledger(path):
    ids = set()
    for n, line in enumerate(Path(path).read_text(encoding="utf-8").splitlines(), 1):
        if line.strip():
            try:
                record = json.loads(line)
            except ValueError as error:
                raise Refused("LEDGER_UNREADABLE", f"claim ledger 第 {n} 行不是 JSON：{error}")
            if isinstance(record, dict) and isinstance(record.get("claim_id"), str):
                ids.add(record["claim_id"])
    if not ids:
        raise Refused("LEDGER_EMPTY", "claim ledger 沒有任何 claim_id；空帳本不能拿來宣稱可回溯")
    return ids


def run(package, p4_repo=DEFAULT_P4_REPO, pin_path=DEFAULT_PIN, p4_commit=None, judgment_name=None,
        require_claim_ids=False, claim_ledger=None):
    """回 (exit_code, result_dict)。Refused 也轉成結果，讓 CLI 與測試同一條路。"""
    report = Report()
    try:
        pin = load_pin(pin_path)
        p4 = load_p4(p4_repo, pin, p4_commit)
        ledger = load_ledger(claim_ledger) if claim_ledger else None
        directory, files = read_package(package, judgment_name, report)
        check_integrity(directory, files, pin, report)
        check_schema(files, p4, report)
        check_rubric(files, report)
        check_judgment(files, dict(p4=p4, require_claims=require_claim_ids, ledger=ledger), report)
    except Refused as refused:
        return EXIT_REFUSED, dict(verdict="REFUSED", code=refused.code, message=refused.message, findings=[], notes=[])
    except Exception as error:  # noqa: BLE001 — 出錯不能被讀成「擋下」或「通過」
        return EXIT_REFUSED, dict(verdict="REFUSED", code="GATE_INTERNAL_ERROR", findings=[], notes=[],
                                  message=f"gate 處理交件時出錯（{type(error).__name__}: {error}）；沒有完成檢查，"
                                          "先把交件結構修到 P4 schema 的形狀，仍出錯就回報 gate 問題")
    verdict = "REJECTED" if report.findings else "PASS"
    result = dict(verdict=verdict, p4Commit=pin["commit"], package=str(package),
                  checked=sorted(item["name"] for role, item in files.items() if role != "manifest"),
                  findings=report.findings, notes=report.notes)
    return (EXIT_REJECT if report.findings else EXIT_PASS), result


def pattern(path):
    return re.sub(r"/(\d+)(?=/|$)", "/*", path)


def render(result):
    lines = []
    if result["verdict"] == "REFUSED":
        lines.append(f"拒用（exit 2）：{result['code']}")
        lines.append(f"  {result['message']}")
        lines.append("  gate 沒有檢查交件內容；先處理上面這件事，不要改 pin 來讓它過。")
        return "\n".join(lines)
    findings = result["findings"]
    if result["verdict"] == "PASS":
        lines.append(f"通過（exit 0）：{', '.join(result['checked'])} 符合 P4 固定規格 {result['p4Commit'][:12]} 的格式與包內一致性。")
        lines.append("  這只代表格式與內部一致，不代表研究內容正確，也不代表可採用；P4 採用仍要本人逐欄批准。")
    else:
        kinds = len({(f["group"], f["code"]) for f in findings})
        lines.append(f"擋下（exit 1）：P4 會拒收或包內不一致，共 {len(findings)} 處、{kinds} 種問題。依類別列出缺什麼：")
        for group, title in GROUPS.items():
            items = [f for f in findings if f["group"] == group]
            if not items:
                continue
            lines.append(f"\n[{group}] {title}：{len(items)} 處")
            buckets = OrderedDict()
            for f in items:
                buckets.setdefault((f["code"], f["file"], pattern(f["path"])), []).append(f)
            for (code, file, path), rows in buckets.items():
                lines.append(f"  - {code} ×{len(rows)}  {file}{path}")
                lines.append(f"      例：{rows[0]['path'] or '(整檔)'} → {rows[0]['message']}")
    for note in result["notes"]:
        lines.append(f"\n註：{note}")
    return "\n".join(lines)


def main(argv=None):
    parser = argparse.ArgumentParser(description="RS→P4 交件前置 gate（F6）")
    inputs = parser.add_mutually_exclusive_group(required=True)
    inputs.add_argument("--package", help="交件目錄（含 manifest.json、rubric.json、判斷包、field-evidence.json）")
    inputs.add_argument("--q7b-proposal", help="Q7-B 逐股期限 imap.proposal/v1 候選")
    parser.add_argument("--p4-repo", default=str(DEFAULT_P4_REPO))
    parser.add_argument("--pin", default=str(DEFAULT_PIN))
    parser.add_argument("--p4-commit", help="只用來確認；與 pin 不同即拒用，不會換 pin")
    parser.add_argument("--judgment", help="判斷包檔名（預設 judgment.json 或 judgment-skeleton.json）")
    parser.add_argument("--require-claim-ids", action="store_true",
                        help="frame 帳本（RS-39 F1～F4）出現後再開：已判定欄位必須有 claimIds")
    parser.add_argument("--claim-ledger", help="claim ledger（PLAYBOOK sources.jsonl 格式）；給了就核 claimIds 存在")
    parser.add_argument("--json", action="store_true", help="輸出完整 JSON 結果")
    try:
        args = parser.parse_args(argv)
    except SystemExit as error:
        return EXIT_USAGE if error.code else EXIT_PASS
    if args.q7b_proposal is not None:
        if args.pin != str(DEFAULT_PIN) or args.judgment or args.require_claim_ids or args.claim_ledger:
            return EXIT_USAGE
        code, result = run_q7b_proposal(args.q7b_proposal, args.p4_repo, args.p4_commit)
        print(json.dumps(result, ensure_ascii=False, indent=2) if args.json else
              f"Q7-B F6 {result['verdict']} · P4 {result.get('p4Commit', '')} · {len(result['findings'])} findings")
        return code
    code, result = run(args.package, args.p4_repo, args.pin, args.p4_commit, args.judgment,
                       args.require_claim_ids, args.claim_ledger)
    print(json.dumps(result, ensure_ascii=False, indent=2) if args.json else render(result))
    return code


if __name__ == "__main__":
    sys.exit(main())
