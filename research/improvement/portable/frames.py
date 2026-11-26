#!/usr/bin/env python3
"""研究主張 F1～F5 與收尾掃描 G1～G6。只讀、離線、標準庫。

pilot／intake 接在既有驗證之後。report 加驗正文、缺口傳播與覆蓋對帳。
只有指定的本機報告可輸出經敏感樣式檢查的正文片段。
"""

import argparse
from datetime import date, datetime
from fractions import Fraction
from ipaddress import IPv4Address
import json
import math
from pathlib import Path, PurePosixPath
import re
import sys
import unicodedata
from urllib.parse import parse_qsl, urlencode, urlsplit

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[1] / "scripts" / "research"))

import intake  # noqa: E402
import pilot  # noqa: E402
import validate_ledger  # noqa: E402
import check_recompute_parity  # noqa: E402


ROOT = intake.ROOT
SCHEMA = "rs.frame-batch/v1"
REPORT_SCHEMA = "rs.frame-report/v1"
PILOT_AREA = Path("research/improvement/pilot-v2")
DECIMAL = re.compile(r"-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?")
ISO_DATE = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}")
HOST_LABEL = re.compile(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", re.ASCII | re.IGNORECASE)
URL_COMPONENT = re.compile(r"(?:[A-Za-z0-9._~!$&'()*+,;=:@/?-]|%[0-9A-Fa-f]{2}|[^\x00-\x7f])*")
# 會被當成「可執行內容」的欄名：frame 只收字面值，算式由固定 operation 決定。
EXPRESSION_KEYS = {"expression", "expr", "formula", "eval", "code", "script", "sql", "query", "lambda"}
PLACEHOLDERS = {"", "unknown", "未知", "tbd", "todo", "待補", "待查", "?", "？", "-", "—", "null", "none", "n/a?"}
GAP_CODE = re.compile(r"(?<![A-Za-z0-9-])B-[A-Z0-9]+(?:-[A-Z0-9]+)*(?![A-Za-z0-9-])")
STOCK_CODE = re.compile(r"(?<![0-9A-Za-z])\d{4,6}(?![0-9A-Za-z])")

F1_KEYS = ("frame id claim_id statement entity metric unit denominator period methodology "
           "as_of value missing status sources").split()
F2_KEYS = "frame id claim_id statement operation inputs rounding claimed tolerance".split()
F3_KEYS = ("frame id claim_id statement entities metric operator threshold unit window baseline "
           "invalidation due_at settle_by deadline_missing probability registry_ref received_at").split()
F4_KEYS = F1_KEYS + validate_ledger.EVENT_FIELDS
VERIFICATION_STATUSES = {"verified", "unverified", "contradicted"}
GAP_KEYS = "frame id affected_claims status resolved_by".split()
F5_KEYS = GAP_KEYS + "requirement_id reason trigger value".split()
F5_NON_CLAIM = "non-claim"
FINDING_KEYS = "frame id claim_id checkpoint_id gap_refs".split()
OPTIONAL = {"resolves", "correction_ref", "depends_on", "downgrade"}
CLAIM_FRAMES = ("F1", "F2", "F3", "F4")
LEDGER_FRAMES = ("F1", "F4")
DOWNGRADES = {"unverified", "ACCEPTED-PARTIAL", "BLOCKED"}
SOURCE_KEYS = "origin_id source_tier locator sha256 path published_at upstream_origin access_status".split()
INPUT_KEYS = "name value unit refs entity metric period".split()
BASELINE_KEYS = "entity metric period value unit refs".split()
# 固定算式白名單；名字＝輸入欄位，None＝兩個以上同單位的任意名稱。
OPERATIONS = {
    "yoy_pct": ("current", "base"),
    "ratio_pct": ("part", "whole"),
    "difference": ("left", "right"),
    "sum": None,
}
OPERATORS = {">", ">=", "<", "<="}
# G1 才做的單位換算；只收寫死的已知尺度，其他單位文字不同就是口徑衝突。
UNIT_SCALES = {
    "twd": ("TWD", 1), "twd 元": ("TWD", 1), "元": ("TWD", 1), "新台幣元": ("TWD", 1),
    "twd 仟元": ("TWD", 1000), "twd 千元": ("TWD", 1000), "仟元": ("TWD", 1000), "千元": ("TWD", 1000),
    "twd 百萬元": ("TWD", 10 ** 6), "百萬元": ("TWD", 10 ** 6), "twd 億元": ("TWD", 10 ** 8), "億元": ("TWD", 10 ** 8),
    "股": ("shares", 1), "shares": ("shares", 1), "張": ("shares", 1000),
    "%": ("percent", 1), "percent": ("percent", 1),
    "percentage-point": ("pp", 1), "百分點": ("pp", 1), "個百分點": ("pp", 1),
}


def norm(text):
    return re.sub(r"\s+", " ", unicodedata.normalize("NFKC", str(text))).strip().casefold()


def text(value):
    return isinstance(value, str) and bool(value.strip()) and len(value) <= 16384


def stated(value):
    """六元組這類必答欄位：要有字，而且不是佔位詞。"""
    return text(value) and norm(value) not in PLACEHOLDERS


def literal(value):
    return isinstance(value, str) and DECIMAL.fullmatch(value) is not None


def exact(obj, keys):
    return isinstance(obj, dict) and set(keys) <= set(obj) <= set(keys) | OPTIONAL


def member(value, options):
    """只有字串才查成員；list／dict 這類不可雜湊的值直接當不合格，不讓整批崩潰。"""
    return isinstance(value, str) and value in options


def id_list(value):
    return isinstance(value, list) and all(intake.matches(intake.ID, v) for v in value)


def find_expression_keys(node, depth=0):
    if depth > 32:
        return True
    if isinstance(node, dict):
        return any(norm(k) in EXPRESSION_KEYS or find_expression_keys(v, depth + 1) for k, v in node.items())
    if isinstance(node, list):
        return any(find_expression_keys(v, depth + 1) for v in node)
    return False


# ---------- 日期與期間 ----------

def full_date(value):
    """完整日：YYYY-MM-DD，或帶（星期X）時星期要對；沿用 validate_ledger 的日期鐵律。"""
    if not isinstance(value, str):
        return None
    match = validate_ledger.DATE_RE.fullmatch(value)
    raw = match.group(1) if match else value
    if not ISO_DATE.fullmatch(raw):
        return None
    try:
        day = date.fromisoformat(raw)
    except ValueError:
        return None
    if match and validate_ledger.WEEKDAYS[day.weekday()] != match.group(2):
        return None
    return day


def published_date(value):
    """來源發布日：完整日、只有年／月（PLAYBOOK：月／季粒度不得猜日）、「精確日未公告」或 null。"""
    if value is None or value == "精確日未公告" or full_date(value):
        return True
    return isinstance(value, str) and value.isascii() and intake.period(value) and value != "unknown"


def period_end(label):
    """期間標籤 → 截止日；None＝看不懂。YYYY-MM-DD 是單日時點。"""
    if not isinstance(label, str):
        return None
    value = label.strip().upper()
    if not value.isascii():
        return full_date(label)

    def month_end(year, month):
        first = date(year + (month == 12), month % 12 + 1, 1)
        return date.fromordinal(first.toordinal() - 1)

    try:
        if re.fullmatch(r"\d{4}", value):
            return date(int(value), 12, 31)
        match = re.fullmatch(r"(\d{4})Q([1-4])", value)
        if match:
            return month_end(int(match.group(1)), int(match.group(2)) * 3)
        match = re.fullmatch(r"(\d{4})H([12])", value)
        if match:
            return month_end(int(match.group(1)), int(match.group(2)) * 6)
        match = re.fullmatch(r"(\d{4})-(\d{2})", value)
        if match and 1 <= int(match.group(2)) <= 12:
            return month_end(int(match.group(1)), int(match.group(2)))
        return full_date(label)
    except ValueError:
        return None


def aware(value):
    if not intake.timestamp(value):
        return None
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


# ---------- 有理數重算 ----------

def to_fraction(value):
    return Fraction(value)


def round_half_up(value, places):
    """有理數直接整數進位（絕對值四捨五入），不經 float；p4_diagnostic.fixed 的通用版。"""
    scale = 10 ** places
    sign = -1 if value < 0 else 1
    quotient, remainder = divmod(abs(value.numerator) * scale, value.denominator)
    rounded = quotient + (2 * remainder >= value.denominator)
    return Fraction(sign * rounded, scale)


def show(value, places=6):
    """固定精度顯示（只給人看，判定一律用 Fraction）。"""
    rounded = round_half_up(value, places)
    sign = "-" if rounded < 0 else ""
    whole, part = divmod(abs(rounded.numerator) * (10 ** places) // rounded.denominator, 10 ** places)
    digits = f"{part:0{places}d}".rstrip("0")
    return sign + str(whole) + ("." + digits if digits else "")


# ---------- 單筆 frame ----------

def repo_target(repo, relative):
    target = Path(repo) / relative
    try:
        if not target.is_symlink() and target.resolve(strict=True).is_relative_to(Path(repo).resolve()):
            return target
    except (OSError, RuntimeError, ValueError):
        pass
    return None


def valid_web_host(url):
    host = url.hostname
    if not host or "%" in host:
        return False
    if url.netloc.startswith("["):
        # urlsplit 已檢查 IPv6 位址。此處確認右括號後只有選填的埠，沒有多餘字元。
        return re.fullmatch(r"\[[0-9a-f:.]+\](?::[0-9]+)?", url.netloc, re.IGNORECASE) is not None
    try:
        host = host.encode("idna").decode("ascii").removesuffix(".")
        labels = host.split(".")
        if labels[-1].isdigit():
            IPv4Address(host)
        return len(host) <= 253 and all(HOST_LABEL.fullmatch(label) for label in labels)
    except (UnicodeError, ValueError):
        return False


def locator_status(value, repo, *, require_file=False):
    """定位要對得上：公開 http(s) 網址（不帶帳密），或 repo:// 指向 repo 內真實存在的路徑。
    只做語法與本機路徑檢查，不連網；秘密參數掃描屬 intake，這裡不重判。"""
    if not text(value) or any(ord(char) < 32 or char == "\\" for char in value):
        return "locator_format"
    try:
        url = urlsplit(value.strip())
    except ValueError:
        return "locator_format"
    if url.scheme == "repo":
        relative = PurePosixPath((url.netloc + url.path).rstrip("/"))
        if not relative.parts or relative.is_absolute() or ".." in relative.parts:
            return "locator_format"
        target = repo_target(repo, relative)
        if target is None or (require_file and not target.is_file()):
            return "locator_unresolved"
        return "ok"
    if (url.scheme in ("http", "https") and url.username is None and url.password is None
            and valid_web_host(url)
            and not any(c.isspace() or not c.isprintable() for c in value.strip())
            and all(URL_COMPONENT.fullmatch(part) for part in (url.path, url.query, url.fragment))):
        try:
            return "ok" if url.port != 0 else "locator_format"
        except ValueError:
            return "locator_format"
    return "locator_format"


class Origins:
    """origin 等價類：同 origin_id（strip、NFKC、忽略大小寫）、同正規化定位、同內容指紋、宣告的上游 origin。"""

    def __init__(self):
        self.parent = {}

    def find(self, node):
        self.parent.setdefault(node, node)
        while self.parent[node] != node:
            self.parent[node] = self.parent[self.parent[node]]
            node = self.parent[node]
        return node

    def union(self, a, b):
        self.parent[self.find(a)] = self.find(b)

    @staticmethod
    def node(origin_id):
        return "origin:" + norm(origin_id)

    def add(self, source):
        if not isinstance(source, dict) or not validate_ledger._valid_origin(source.get("origin_id")):
            return
        node = self.node(source["origin_id"])
        self.find(node)
        url = normalize_url(source["locator"]) if isinstance(source.get("locator"), str) else None
        if url:
            self.union(node, "url:" + url)
        if isinstance(source.get("sha256"), str) and intake.matches(intake.SHA, source["sha256"]):
            self.union(node, "sha:" + source["sha256"])
        if validate_ledger._valid_origin(source.get("upstream_origin")):
            self.union(node, self.node(source["upstream_origin"]))

    def classes(self, sources):
        return {self.find(self.node(s["origin_id"])) for s in sources}


def check_sources(sources, codes, repo, *, require_locator=False):
    """F1 的來源層：tier enum、定位語法、檔案 hash、日期格式、未知不得填成值。"""
    readable = []
    if not isinstance(sources, list) or not sources:
        codes.append("F1.no_source")
        return readable
    for source in sources:
        if not exact(source, SOURCE_KEYS):
            codes.append("F1.source_fields")
            continue
        if not validate_ledger._valid_origin(source["origin_id"]):
            codes.append("F1.source_origin")
        if source["source_tier"] is not None and not member(source["source_tier"], validate_ledger.TIERS):
            codes.append("F1.source_tier")
        must_locate = require_locator and source["access_status"] == "read"
        if source["locator"] is not None:
            located = locator_status(source["locator"], repo, require_file=must_locate)
            if located != "ok":
                codes.append("F1." + located)
        elif must_locate and source["path"] is None:
            codes.append("F1.locator_missing")
        if not published_date(source["published_at"]):
            codes.append("F1.date_format")
        if source["upstream_origin"] is not None and not validate_ledger._valid_origin(source["upstream_origin"]):
            codes.append("F1.source_origin")
        if not member(source["access_status"], ("read", "unavailable")):
            codes.append("F1.source_fields")
            continue
        sha = source["sha256"]
        if sha is not None and not intake.matches(intake.SHA, sha):
            codes.append("F1.source_hash_format")
        elif source["access_status"] == "unavailable" and sha is not None:
            # 沒讀到原件卻填了指紋＝未知被填成值。
            codes.append("F1.unknown_filled")
        if source["path"] is not None:
            relative = PurePosixPath(source["path"]) if isinstance(source["path"], str) else None
            if (relative is None or relative.is_absolute() or ".." in relative.parts or sha is None
                    or source["access_status"] != "read"):
                codes.append("F1.source_path")
            elif repo_target(repo, relative) is None:
                codes.append("F1.source_missing")
            else:
                status = pilot.source_status(repo, [{"id": source["origin_id"], "path": source["path"], "sha256": sha}])[0]
                if status["status"] == "missing_snapshot":
                    codes.append("F1.source_missing")
                elif status["status"] != "hash_matched":
                    codes.append("F1.source_hash_mismatch")
        if source["access_status"] == "read":
            readable.append(source)
    return readable


def check_f1(item, repo):
    codes, labels = [], []
    keys = F1_KEYS + (["verification_status"] if "verification_status" in item else [])
    if not exact(item, keys):
        return ["F1.fields"], labels
    if "verification_status" in item and not member(item["verification_status"], VERIFICATION_STATUSES):
        codes.append("F1.verification_status")
    if not all(stated(item[k]) for k in ("entity", "metric", "unit", "denominator", "period", "methodology")):
        codes.append("F1.six_tuple_missing")
    end = period_end(item["period"]) if text(item["period"]) else None
    if end is None:
        codes.append("F1.period_format")
    as_of = full_date(item["as_of"])
    if as_of is None:
        codes.append("F1.date_format")
    elif end is not None and end != as_of:
        # 期間值的資料截止日必須是期間末；單日截止配季度原件會被誤判同期（RS-40 已知缺口）。
        codes.append("F1.period_as_of_mismatch")
    if not member(item["status"], validate_ledger.STATUSES):
        codes.append("F1.status")
    if item["status"] == "corrected" and not text(item.get("correction_ref")):
        codes.append("F1.corrected_without_ref")
    readable = check_sources(item["sources"], codes, repo, require_locator=item["status"] == "confirmed")
    value = item["value"]
    if value is None:
        if not (isinstance(item["missing"], list) and item["missing"] and all(text(v) for v in item["missing"])):
            codes.append("F1.unknown_without_reason")
        labels.append("value_unknown")
    else:
        if not literal(value):
            codes.append("F1.value_format")
        if item["missing"] not in (None, []):
            codes.append("F1.value_and_missing")
        if not readable:
            # RS-32：未知不得填成 0／false；值要有讀到的來源撐著。
            codes.append("F1.value_without_readable_source")
    if item["status"] == "confirmed":
        valid = [s for s in readable if validate_ledger._valid_origin(s["origin_id"])]
        origins = {s["origin_id"].strip() for s in valid}
        if len(origins) < 2:
            codes.append("F1.single_source_confirmed")
        else:
            local = Origins()
            for source in valid:
                local.add(source)
            if len(local.classes(valid)) < 2:
                # 兩個 origin_id 指向同一定位或同一內容指紋：分不出是兩份文件（6862 C084 真漏網，RS-44）。
                codes.append("F1.confirmed_sources_not_distinct")
        if not any(s["source_tier"] in validate_ledger.PRIMARY_TIERS for s in valid):
            codes.append("F1.confirmed_without_primary")
    return codes, labels


def check_f2(item):
    codes, labels = [], []
    if find_expression_keys(item):
        return ["F2.expression_not_allowed"], labels
    if not exact(item, F2_KEYS):
        return ["F2.fields"], labels
    operation = item["operation"]
    if not member(operation, OPERATIONS):
        return ["F2.operation_not_allowed"], labels
    inputs = item["inputs"]
    if not isinstance(inputs, list) or not all(exact(i, INPUT_KEYS) for i in inputs):
        return ["F2.fields"], labels
    names = [norm(i["name"]) if isinstance(i["name"], str) else None for i in inputs]
    expected = OPERATIONS[operation]
    # 欄名去空白、NFKC 後比對；「a」與「 a」重複不能後者蓋前者（RS-40 已知缺口）。
    if None in names or len(set(names)) != len(names) or (
            set(names) != set(expected) if expected else len(names) < 2):
        codes.append("F2.inputs_incomplete")
    for row in inputs:
        if not literal(row["value"]):
            codes.append("F2.expression_not_allowed" if isinstance(row["value"], str) and re.search(r"[*/+()^]|\d\s*-\s*\d", row["value"])
                         else "F2.value_format")
        if not (stated(row["unit"]) and id_list(row["refs"]) and row["refs"]
                and all(stated(row[k]) for k in ("entity", "metric", "period"))):
            codes.append("F2.input_provenance")
    units = {norm(r["unit"]) for r in inputs if isinstance(r["unit"], str)}
    if len(units) > 1:
        codes.append("F2.unit_mismatch")
    claimed = item["claimed"]
    if not (exact(claimed, ["value", "unit"]) and literal(claimed["value"]) and stated(claimed["unit"])):
        codes.append("F2.claimed_format")
    rounding = item["rounding"]
    if rounding is not None and not (exact(rounding, ["mode", "places"]) and rounding["mode"] == "ROUND_HALF_UP"
                                     and type(rounding["places"]) is int and 0 <= rounding["places"] <= 12):
        codes.append("F2.rounding_format")
    if not literal(item["tolerance"]) or item["tolerance"].startswith("-"):
        codes.append("F2.tolerance_format")
    if codes:
        return sorted(set(codes)), labels
    unit = units.pop()
    result_unit = {"yoy_pct": "%", "ratio_pct": "%"}.get(operation)
    if operation in ("difference", "sum"):
        result_unit = "percentage-point" if operation == "difference" and unit in ("%", "percent") else unit
    if norm(claimed["unit"]) != norm(result_unit):
        codes.append("F2.result_unit_mismatch")
    values = {norm(r["name"]): to_fraction(r["value"]) for r in inputs}
    try:
        if operation == "yoy_pct":
            result = (values["current"] / values["base"] - 1) * 100
        elif operation == "ratio_pct":
            result = values["part"] / values["whole"] * 100
        elif operation == "difference":
            result = values["left"] - values["right"]
        else:
            result = sum(values.values(), Fraction(0))
    except ZeroDivisionError:
        return codes + ["F2.division_by_zero"], labels
    if rounding is not None:
        result = round_half_up(result, rounding["places"])
    if abs(result - to_fraction(claimed["value"])) > to_fraction(item["tolerance"]):
        codes.append("F2.recompute_mismatch")
        labels.append("recomputed=" + show(result))
    return codes, labels


def check_f3(item):
    codes, labels = [], []
    if find_expression_keys(item):
        return ["F3.expression_not_allowed"], labels
    if not exact(item, F3_KEYS):
        return ["F3.fields"], labels
    if not (isinstance(item["entities"], list) and item["entities"] and all(stated(e) for e in item["entities"])
            and stated(item["metric"]) and stated(item["unit"])):
        codes.append("F3.subject_missing")
    if not member(item["operator"], OPERATORS):
        codes.append("F3.operator")
    if not literal(item["threshold"]):
        codes.append("F3.threshold_format")
    window = item["window"]
    start = end = None
    if exact(window, ["start", "end"]):
        start, end = aware(window["start"]), aware(window["end"])
    if start is None or end is None or start >= end:
        codes.append("F3.window")
    baseline = item["baseline"]
    if not (isinstance(baseline, list) and baseline and all(
            exact(b, BASELINE_KEYS) and literal(b["value"]) and id_list(b["refs"]) and b["refs"]
            and all(stated(b[k]) for k in ("entity", "metric", "period", "unit")) and period_end(b["period"])
            for b in baseline)):
        codes.append("F3.baseline_missing")
    if not stated(item["invalidation"]):
        codes.append("F3.invalidation_missing")
    due, settle = item["due_at"], item["settle_by"]
    if due is None and settle is None:
        # 期限缺件可以收，但標 deadline_missing、不能計分；要寫明缺什麼（RS-24 A-05／A-06）。
        labels.append("deadline_missing")
        if not stated(item["deadline_missing"]):
            codes.append("F3.deadline_missing_unexplained")
    elif due is None or settle is None:
        codes.append("F3.deadline_incomplete")
    else:
        due_at, settle_by = aware(due), aware(settle)
        if due_at is None or settle_by is None or (end is not None and due_at < end) or settle_by < due_at:
            codes.append("F3.deadline_order")
        if item["deadline_missing"] is not None:
            codes.append("F3.deadline_conflict")
    if item["probability"] is not None or item["registry_ref"] is not None:
        # 第一批照 pilot：機率與 registry 登錄都不收自填（正式登錄只從原 registry 投影）。
        codes.append("F3.probability_without_registry")
    received = aware(item["received_at"])
    if received is None:
        codes.append("F3.received_at")
    elif start is not None and received >= start:
        codes.append("F3.late")
    return codes, labels


def check_gap(item):
    if not (exact(item, GAP_KEYS) and id_list(item["affected_claims"]) and member(item["status"], ("open", "closed"))
            and (item["resolved_by"] is None or intake.matches(intake.ID, item["resolved_by"]))):
        return ["GAP.fields"], []
    if item["status"] == "closed" and item["resolved_by"] is None:
        return ["GAP.closed_without_resolution"], []
    return [], []


def check_event(item, repo):
    verification_keys = ["verification_status"] if "verification_status" in item else []
    if not exact(item, F4_KEYS + verification_keys):
        return ["F4.fields"], []
    codes, labels = check_f1({key: item[key] for key in F1_KEYS + verification_keys}, repo)
    if not member(item["stage"], validate_ledger.STAGES):
        codes.append("F4.stage")
    for key in validate_ledger.EVENT_FIELDS:
        value = item[key]
        if key == "amount" and (type(value) is int or (type(value) is float and math.isfinite(value))):
            continue
        if key != "stage" and not stated(value):
            codes.append(f"F4.{key}")
    if (text(item["amount"]) and norm(item["amount"]) == norm(item["unit"])):
        codes.append("F4.amount_unit_only")
    return codes, labels


def check_f5(item):
    fields = F5_KEYS + (["scope"] if "scope" in item else [])
    if not (exact(item, fields) and id_list(item["affected_claims"])
            and safe_id(item["requirement_id"])
            and stated(item["reason"]) and stated(item["trigger"])
            and member(item["status"], ("open", "closed"))
            and (item["resolved_by"] is None or intake.matches(intake.ID, item["resolved_by"]))):
        return ["F5.fields"], []
    if not item["affected_claims"] and item.get("scope") != F5_NON_CLAIM:
        return ["F5.affected_claims_missing"], []
    if "scope" in item and (item["scope"] != F5_NON_CLAIM or item["affected_claims"]):
        return ["F5.fields"], []
    if item["status"] == "open":
        if item["value"] is not None:
            return ["F5.unknown_filled"], []
        if item["resolved_by"] is not None:
            return ["F5.open_with_resolution"], []
    elif item["resolved_by"] is None:
        return ["F5.closed_without_resolution"], []
    return [], []


def check_finding(item):
    if not (exact(item, FINDING_KEYS) and intake.matches(intake.ID, item["claim_id"]) and id_list(item["gap_refs"])):
        return ["FINDING.fields"], []
    return [], []


def check_item(item, repo=ROOT):
    frame = item.get("frame") if isinstance(item, dict) else None
    checks = {"F1": lambda: check_f1(item, repo), "F2": lambda: check_f2(item), "F3": lambda: check_f3(item),
              "F4": lambda: check_event(item, repo), "F5": lambda: check_f5(item),
              "gap": lambda: check_gap(item), "finding": lambda: check_finding(item)}
    if member(frame, checks):
        try:
            codes, labels = checks[frame]()
        except (KeyError, TypeError, AttributeError, ValueError, ZeroDivisionError):
            # 型別怪到單筆規則沒預料的程度：這筆擋下，不讓整批跑不完。
            codes, labels = [frame.upper() + ".fields"], []
    else:
        codes, labels = ["frame_unknown"], []
    if isinstance(item, dict) and "resolves" in item and not id_list(item["resolves"]):
        codes.append("resolves_format")
    if frame in CLAIM_FRAMES and not safe_id(item.get("claim_id")):
        codes.append("claim_id_format")
    if isinstance(item, dict) and "depends_on" in item and not id_list(item["depends_on"]):
        codes.append("depends_on_format")
    if isinstance(item, dict) and "downgrade" in item and not member(item["downgrade"], DOWNGRADES):
        codes.append("downgrade_format")
    identifier = safe_id(item.get("id")) if isinstance(item, dict) else None
    if identifier is None:
        codes.append("id_format")
    return {"id": identifier, "frame": frame if member(frame, checks) else None,
            "verdict": "fail" if codes else "pass", "codes": sorted(set(codes)), "labels": labels}


def safe_id(value):
    return value if intake.matches(intake.ID, value) and not intake.scan(value) else None


# ---------- 收尾全域掃描 ----------

def entity_key(value):
    codes = set(STOCK_CODE.findall(unicodedata.normalize("NFKC", str(value))))
    return "code:" + codes.pop() if len(codes) == 1 else "name:" + norm(value)


def fact_key(entity, metric, period):
    return (entity_key(entity), norm(metric), norm(period).upper())


def scaled(value, unit):
    """(family, Fraction) 或 None（不在已知尺度表）。"""
    key = norm(unit)
    if key not in UNIT_SCALES or not literal(value):
        return None
    family, scale = UNIT_SCALES[key]
    return family, to_fraction(value) * scale


def collect_facts(items):
    facts = []
    for item in items:
        if not isinstance(item, dict):
            continue
        frame = item.get("frame")
        try:
            if frame in LEDGER_FRAMES:
                facts.append({"key": fact_key(item["entity"], item["metric"], item["period"]), "id": item["id"],
                              "value": item["value"], "unit": item["unit"], "denominator": item["denominator"],
                              "methodology": item["methodology"], "frame": frame})
            elif frame == "F2":
                for row in item["inputs"]:
                    facts.append({"key": fact_key(row["entity"], row["metric"], row["period"]),
                                  "id": item["id"] + ":" + str(row["name"]), "value": row["value"], "unit": row["unit"],
                                  "frame": "F2"})
            elif frame == "F3":
                for n, row in enumerate(item["baseline"]):
                    facts.append({"key": fact_key(row["entity"], row["metric"], row["period"]),
                                  "id": f"{item['id']}:baseline{n}", "value": row["value"], "unit": row["unit"],
                                  "frame": "F3"})
        except (KeyError, TypeError):
            continue  # 結構不對的已由單筆 frame 擋下，掃描不猜。
    return facts


def scan_g1(items):
    """同一（entity、metric、period）出現不同值、不同單位、不同分母或不同方法即口徑衝突。
    值只比有字面值的；沒有值的列（例如 claim ledger）只比單位與分母。"""
    findings, groups = [], {}
    for fact in collect_facts(items):
        groups.setdefault(fact["key"], []).append(fact)
    for key, facts in sorted(groups.items()):
        if len(facts) < 2:
            continue
        ids = sorted({f["id"] for f in facts})
        units = {norm(f["unit"]) for f in facts}
        valued = [f for f in facts if literal(f["value"])]
        normalized = [scaled(f["value"], f["unit"]) for f in valued]
        known = [scaled("0", f["unit"]) for f in facts]
        if len(units) > 1 and (any(k is None for k in known) or len({k[0] for k in known}) > 1):
            # 尺度表外的單位文字不同，或已知單位但不同家族（元 vs 股）。
            findings.append({"check": "G1", "code": "G1.unit_conflict", "ids": ids})
        elif len(units) > 1 or any(n is None for n in normalized):
            if all(n is not None for n in normalized) and len({amount for _, amount in normalized}) > 1:
                findings.append({"check": "G1", "code": "G1.value_conflict", "ids": sorted({f["id"] for f in valued})})
            elif any(n is None for n in normalized) and len({to_fraction(f["value"]) for f in valued}) > 1:
                findings.append({"check": "G1", "code": "G1.value_conflict", "ids": sorted({f["id"] for f in valued})})
        elif len({amount for _, amount in normalized}) > 1:
            findings.append({"check": "G1", "code": "G1.value_conflict", "ids": sorted({f["id"] for f in valued})})
        ledger_facts = [f for f in facts if f["frame"] in LEDGER_FRAMES]
        if len({norm(f["denominator"]) for f in ledger_facts}) > 1:
            findings.append({"check": "G1", "code": "G1.denominator_conflict", "ids": sorted({f["id"] for f in ledger_facts})})
        ledger_valued = [f for f in ledger_facts if literal(f["value"])]
        if len({norm(f["methodology"]) for f in ledger_valued}) > 1:
            findings.append({"check": "G1", "code": "G1.methodology_conflict", "ids": sorted({f["id"] for f in ledger_valued})})
    return findings


def normalize_url(value):
    """去 scheme／主機大小寫、www、預設埠、fragment、追蹤參數、結尾斜線；只做語法，不連網。"""
    try:
        url = urlsplit(value.strip())
    except (AttributeError, ValueError):
        return None
    host = (url.hostname or "").lower().rstrip(".")
    if not host:
        return None
    host = host[4:] if host.startswith("www.") else host
    query = sorted((k, v) for k, v in parse_qsl(url.query, keep_blank_values=True)
                   if not k.lower().startswith("utm_") and k.lower() not in ("fbclid", "gclid", "ref", "from"))
    return host + (url.path.rstrip("/") or "/") + ("?" + urlencode(query) if query else "")


def scan_g2(items):
    """跨整批建 origin 等價類；單筆 F1 只看得到自己列的來源，這裡看得到別筆揭露的轉載與同內容。"""
    items = [i for i in items if isinstance(i, dict)]
    graph = Origins()
    for item in items:
        if item.get("frame") in LEDGER_FRAMES and isinstance(item.get("sources"), list):
            for source in item["sources"]:
                graph.add(source)
    findings = []
    for item in items:
        if item.get("frame") not in LEDGER_FRAMES or not isinstance(item.get("sources"), list):
            continue
        valid = [s for s in item["sources"] if isinstance(s, dict) and s.get("access_status") == "read"
                 and validate_ledger._valid_origin(s.get("origin_id"))]
        local = Origins()
        for source in valid:
            local.add(source)
        raw = {s["origin_id"].strip() for s in valid}
        own, merged = len(local.classes(valid)), len(graph.classes(valid))
        if item.get("status") == "confirmed":
            # 單筆 F1 已擋「只有一個 origin」與「自己列的來源同定位／同指紋」；這裡只報整批才看得出的。
            if own >= 2 and merged < 2:
                findings.append({"check": "G2", "code": "G2.confirmed_shared_origin", "ids": [item["id"]]})
        elif len(raw) >= 2 and merged < len(raw):
            # 沒宣稱 confirmed，但把同一來源的轉載列成兩筆；不影響單筆判定，提醒別算成多源。
            findings.append({"check": "G2", "code": "G2.duplicate_sources", "ids": [item["id"]]})
    return findings


def scan_g3(items, external_ids=(), open_gap_ids=(), *, confirmed_fills=(), completed_requirements=()):
    findings = []
    claims = set()
    gaps = {}
    for item in items:
        if not isinstance(item, dict) or not isinstance(item.get("id"), str):
            continue
        if item.get("frame") in CLAIM_FRAMES:
            claims.add(item["id"])
            if isinstance(item.get("claim_id"), str):
                claims.add(item["claim_id"])
        elif item.get("frame") in ("gap", "F5"):
            gaps[item["id"]] = item
    known = claims | set(external_ids)

    def dangling(ref, owner, code="G3.dangling_ref"):
        if ref not in known:
            findings.append({"check": "G3", "code": code, "ids": [owner], "ref": ref})

    for item in items:
        if not isinstance(item, dict) or not isinstance(item.get("id"), str):
            continue
        frame, owner = item.get("frame"), item["id"]
        try:
            if frame == "F2":
                for row in item["inputs"]:
                    for ref in row["refs"]:
                        dangling(ref, owner)
            elif frame == "F3":
                for row in item["baseline"]:
                    for ref in row["refs"]:
                        dangling(ref, owner)
            elif frame in ("gap", "F5"):
                for ref in item["affected_claims"]:
                    dangling(ref, owner)
                if item["resolved_by"] is not None:
                    dangling(item["resolved_by"], owner)
            elif frame == "finding":
                dangling(item["claim_id"], owner)
                for ref in item["gap_refs"]:
                    gap = gaps.get(ref)
                    if gap is None:
                        findings.append({"check": "G3", "code": "G3.dangling_gap_ref", "ids": [owner], "ref": ref})
                    elif gap["status"] == "closed" and ref not in open_gap_ids:
                        findings.append({"check": "G3", "code": "G3.cites_closed_gap", "ids": [owner], "ref": ref})
                    elif item["claim_id"] not in gap["affected_claims"]:
                        findings.append({"check": "G3", "code": "G3.gap_not_covering_claim", "ids": [owner], "ref": ref})
            for ref in item.get("depends_on", []) if id_list(item.get("depends_on", [])) else []:
                dangling(ref, owner)
            for ref in item.get("resolves", []) if frame in CLAIM_FRAMES else []:
                gap = gaps.get(ref)
                if gap is None:
                    findings.append({"check": "G3", "code": "G3.dangling_gap_ref", "ids": [owner], "ref": ref})
                elif gap["frame"] == "gap" and gap["status"] == "open":
                    # 第一批 gap 保留原有的前向參照檢查。
                    findings.append({"check": "G3", "code": "G3.gap_filled_not_closed", "ids": [ref, owner]})
                elif ref in open_gap_ids and owner in confirmed_fills:
                    findings.append({"check": "G3", "code": "G3.gap_filled_not_closed", "ids": [ref, owner],
                                     "action": "請結案或說明"})
        except (KeyError, TypeError):
            continue
    for gap_id in open_gap_ids:
        req = gaps[gap_id].get("requirement_id")
        if req in completed_requirements:
            findings.append({"check": "G3", "code": "G3.gap_filled_not_closed", "ids": [gap_id],
                             "ref": req, "file": "coverage.md", "action": "請結案或說明"})
    return findings


def claim_dependencies(item):
    refs = item.get("depends_on", [])
    refs = set(refs) if id_list(refs) else set()
    if item["frame"] in ("F2", "F3"):
        for operand in item["inputs" if item["frame"] == "F2" else "baseline"]:
            refs.update(operand["refs"])
    return refs


def unknown_claims(items, open_gaps, blocked_refs=(), *, external_ids=()):
    """沿明列的依賴傳播。已降級的中間結論也會把限制繼續往下傳。"""
    claims = [i for i in items if i["frame"] in CLAIM_FRAMES]
    unknown = set(blocked_refs)
    unknown.update(ref for gap in open_gaps for ref in gap["affected_claims"])
    dependencies = [(i, claim_dependencies(i)) for i in claims]
    known = set(external_ids) | {ref for item in claims for ref in (item["id"], item["claim_id"])}
    for item, refs in dependencies:
        if (refs - known or item.get("status") == "unverified" or item.get("downgrade") in DOWNGRADES
                or item.get("verification_status") in ("unverified", "contradicted")):
            unknown.update((item["id"], item["claim_id"]))
    while True:
        size = len(unknown)
        for item, refs in dependencies:
            if unknown.intersection(refs | {item["id"], item["claim_id"]}):
                unknown.update((item["id"], item["claim_id"]))
        if size == len(unknown):
            return unknown


def assess_f5(items, blocked_refs, incomplete_requirements):
    """先視為開啟。只有明確對應缺口、通過確認且不再受未知影響的補件可關閉。

    第三個回傳值是失效補件和它一路依賴、沒能核實的批次內編號，第四個是這條鏈上（主張, 批次內查不到的編號）；G4 拿來要求降級。
    """
    open_gaps = {item["id"]: item for item in items if item["frame"] == "F5"}
    if not open_gaps:
        return open_gaps, [], set(), set()
    claims = [item for item in items if item["frame"] in CLAIM_FRAMES]
    by_id = {item["id"]: item for item in claims
             if item["frame"] in LEDGER_FRAMES and item["status"] == "confirmed"
             and item.get("verification_status") == "verified"}
    blocked = set(blocked_refs)
    blocked.update(ref for item in claims if item.get("status") in ("refuted", "not-adopted")
                   for ref in (item["id"], item["claim_id"]))
    candidates = {}
    for gap in open_gaps.values():
        if gap["status"] != "closed" or gap["requirement_id"] in incomplete_requirements:
            continue
        evidence = by_id.get(gap["resolved_by"])
        if evidence is not None and gap["id"] in evidence.get("resolves", []):
            candidates[gap["id"]] = evidence
    while candidates:
        unknown = unknown_claims(items, open_gaps.values(), blocked)
        resolved = [gap_id for gap_id, evidence in candidates.items()
                    if not {evidence["id"], evidence["claim_id"]} & unknown]
        if not resolved:
            break
        for gap_id in resolved:
            del candidates[gap_id]
            del open_gaps[gap_id]
    issues = [{"check": "F5", "code": "F5.verified_resolution_required", "ids": [gap["id"]],
               "ref": gap["resolved_by"], "effective_status": "open", "action": "需人工核對"}
              for gap in open_gaps.values() if gap["status"] == "closed"]
    # 這裡不認批次外編號（跟結案同一個標準），所以只往失效補件的上游追；別的主張引用同一個批次外編號不受影響。
    strict = unknown_claims(items, open_gaps.values(), blocked)
    by_ref = {ref: item for item in claims for ref in (item["id"], item["claim_id"])}
    # 補件本身站得住、只是沒指回缺口或覆蓋表還沒改，不算失效。
    queue = [issue["ref"] for issue in issues if issue["ref"] not in by_id or issue["ref"] in strict]
    invalid, missing, seen = set(queue), set(), set()
    while queue:
        item = by_ref.get(queue.pop())
        if item is None or item["id"] in seen:
            continue
        seen.add(item["id"])
        invalid.update((item["id"], item["claim_id"]))
        for up in claim_dependencies(item):
            if up not in by_ref:
                missing.add((item["id"], up))
            elif up in strict:
                queue.append(up)
    return open_gaps, issues, invalid, missing


def scan_g4(items, open_gaps, external_ids=(), invalid=(), missing=()):
    unknown = unknown_claims(items, open_gaps, invalid, external_ids=external_ids)
    gaps = {}
    for gap in open_gaps:
        for claim in gap["affected_claims"]:
            gaps.setdefault(claim, set()).add(gap["id"])
    return [{"check": "G4", "code": "G4.undowngraded_conclusion", "ids": [item["id"]], "ref": ref}
            for item in items if item["frame"] in CLAIM_FRAMES and item.get("status") != "unverified"
            and item.get("downgrade") not in DOWNGRADES
            for ref in sorted((claim_dependencies(item) & unknown) | gaps.get(item["id"], set())
                              | gaps.get(item["claim_id"], set()) | {ref for owner, ref in missing if owner == item["id"]})]


def check_batch(items, repo=ROOT, external_ids=(), *, incomplete_requirements=(), completed_requirements=()):
    results = [check_item(item, repo) for item in items]
    seen, duplicate = set(), []
    for row in results:
        if row["id"] is not None and row["id"] in seen:
            duplicate.append(row["id"])
        seen.add(row["id"])
    scan, seen_findings = [], set()

    valid_items = [item for item, row in zip(items, results) if row["verdict"] == "pass"]
    cross_checks = scan_g1(items) + scan_g2(items)
    blocked_refs = set(duplicate) | {i for f in cross_checks for i in f["ids"]}
    blocked_refs.update(row["id"] for row in results if row["verdict"] == "fail")
    open_gaps, gap_issues, invalid_fills, missing_refs = assess_f5(valid_items, blocked_refs, incomplete_requirements)
    # 明列待核或有矛盾的補件還不算補齊。
    confirmed_fills = {item["id"] for item in valid_items
                       if item["frame"] in LEDGER_FRAMES and item["status"] == "confirmed"
                       and item.get("verification_status") not in ("unverified", "contradicted")
                       and item["id"] not in blocked_refs}
    references = scan_g3(items, external_ids, open_gaps, confirmed_fills=confirmed_fills,
                         completed_requirements=completed_requirements)
    raw = []
    for finding in cross_checks + references + gap_issues + scan_g4(
            valid_items, open_gaps.values(), external_ids, invalid_fills, missing_refs):
        finding = dict(finding, ids=sorted({safe_id(i) or "(invalid-id)" for i in finding["ids"]}))
        if "ref" in finding:
            finding["ref"] = safe_id(finding["ref"])
        raw.append(finding)
    for finding in raw:
        marker = json.dumps(finding, sort_keys=True, ensure_ascii=False)
        if marker not in seen_findings:
            seen_findings.add(marker)
            scan.append(finding)
    if duplicate:
        scan.append({"check": "G3", "code": "G3.duplicate_id", "ids": sorted(set(duplicate))})
    failed = [r for r in results if r["verdict"] == "fail"]
    return {"schema": REPORT_SCHEMA, "items": results, "scan": scan, "open_gaps": sorted(open_gaps),
            "invalid_fills": sorted(ref for ref in invalid_fills if safe_id(ref)),
            "summary": {"items": len(results), "frame_failed": len(failed), "scan_findings": len(scan),
                        "all_frames_pass": not failed, "clean": not failed and not scan},
            "boundary": "格式與內部一致；不證研究正確、官方原件或採用"}


# ---------- 既有格式轉 frame（adapter） ----------

# RS-24 六個凍結規則的語意對照：pilot.py 的白名單只有這六個，每個 rule id 對應固定的
# metric／分母／輸入期間。這是把凍結規則寫成 frame，不是新增研究判斷。
RULE_FACTS = {
    "rs-h1-revenue-fact": ("合併月營收累計", "不適用（絕對值）"),
    "rs-customer-share-fact": ("單一最大客戶占銷貨淨額", "當年度銷貨淨額"),
}
META = {"tolerance", "unit", "rounding", "expected", "metric", "operator", "threshold"}


def company_for(code, companies):
    matches = [c for c in companies if code in STOCK_CODE.findall(unicodedata.normalize("NFKC", c))]
    return matches[0] if len(matches) == 1 else None


def registry_source(entry):
    return {"origin_id": entry["id"], "source_tier": None, "locator": entry["public_locator"],
            "sha256": entry["sha256"], "path": entry["path"], "published_at": None, "upstream_origin": None,
            "access_status": "read"}


def from_contract(record, registry, received_at):
    """`rs.pilot/v1` claim → frame items；規則外的 rule id 不轉（照收 frame_unknown）。"""
    p, cid = record["payload"], record["id"]
    rule, contract = p["rule"]["id"], p["numeric_contract"]
    refs = list(p["evidence_refs"])
    sources = [registry_source(registry[r]) for r in refs if r in registry]
    year = p["observation_end"][:4] if isinstance(p["observation_end"], str) else None
    # pilot 契約的數值可離線重算，外部主張仍是未採用候選。
    base = {"claim_id": cid, "statement": p["statement"]}
    items = []
    if rule in RULE_FACTS:
        metric, denominator = RULE_FACTS[rule]
        for key, value in contract.items():
            if key in META:
                continue
            if rule == "rs-h1-revenue-fact":
                entity, period = p["companies"][0], key
            else:
                entity, period = company_for(key, p["companies"]), year
            end = period_end(period)
            items.append({"frame": "F1", "id": f"{cid}:{key}", **base, "entity": entity, "metric": metric,
                          "unit": contract["unit"], "denominator": denominator, "period": period,
                          "methodology": p["basis"], "as_of": end.isoformat() if end else None,
                          "value": value, "missing": [], "status": "unverified", "sources": sources})
    elif rule == "rs-h1-yoy":
        metric = RULE_FACTS["rs-h1-revenue-fact"][0]
        rounding = None
        if "rounding" in contract:
            mode, step = contract["rounding"].split(":")
            rounding = {"mode": mode, "places": len(step.split(".")[1]) if "." in step else 0}
        h1 = int(year)
        items.append({"frame": "F2", "id": cid, **base, "operation": "yoy_pct", "inputs": [
            {"name": "current", "value": contract["numerator"], "unit": "TWD 仟元", "refs": refs,
             "entity": p["companies"][0], "metric": metric, "period": f"{h1}H1"},
            {"name": "base", "value": contract["denominator"], "unit": "TWD 仟元", "refs": refs,
             "entity": p["companies"][0], "metric": metric, "period": f"{h1 - 1}H1"}],
            "rounding": rounding, "claimed": {"value": contract["expected"], "unit": contract["unit"]},
            "tolerance": contract.get("tolerance", "0")})
    elif rule == "rs-share-difference":
        metric = RULE_FACTS["rs-customer-share-fact"][0]
        items.append({"frame": "F2", "id": cid, **base, "operation": "difference", "inputs": [
            {"name": "left", "value": contract["left"], "unit": "%", "refs": refs,
             "entity": p["companies"][0], "metric": metric, "period": year},
            {"name": "right", "value": contract["right"], "unit": "%", "refs": refs,
             "entity": p["companies"][1], "metric": metric, "period": year}],
            "rounding": None, "claimed": {"value": contract["expected"], "unit": contract["unit"]},
            "tolerance": contract.get("tolerance", "0")})
    elif rule in ("rs-revenue-above", "rs-yoy-difference"):
        start = aware(p["window_start"])
        quarter = f"{start.year - 1}Q{(start.month - 1) // 3 + 1}" if start else None
        baseline = []
        for key, value in contract.items():
            if key in META:
                continue
            match = re.fullmatch(r"(\d{4,6})_(\d{4}Q[1-4])_TWD_thousand", key)
            if match:
                baseline.append({"entity": company_for(match.group(1), p["companies"]), "metric": "Revenue",
                                 "period": match.group(2), "value": value, "unit": "TWD 仟元", "refs": refs})
            elif key == "baseline_raw_twd":
                baseline.append({"entity": p["companies"][0], "metric": "Revenue", "period": quarter,
                                 "value": value, "unit": "TWD", "refs": refs})
        if rule == "rs-revenue-above":
            baseline.append({"entity": p["companies"][0], "metric": "Revenue", "period": quarter,
                             "value": contract["threshold"], "unit": contract["unit"], "refs": refs})
        items.append({"frame": "F3", "id": cid, **base, "entities": list(p["companies"]),
                      "metric": contract["metric"], "operator": contract["operator"],
                      "threshold": contract["threshold"], "unit": contract["unit"],
                      "window": {"start": p["window_start"], "end": p["horizon_end"]}, "baseline": baseline,
                      "invalidation": p["counterevidence"], "due_at": p["due_at"], "settle_by": p["settle_by"],
                      "deadline_missing": p["deadline_missing"], "probability": p["p_internal"],
                      "registry_ref": p["registry_ref"], "received_at": received_at})
    else:
        items.append({"frame": "unsupported-rule", "id": cid})
    for item in items:
        if item["frame"] in ("F2", "F3"):
            item["downgrade"] = "unverified"
    return items


OPEN_BLINDSPOT_STATUSES = {"missing_inputs", "independently_verified_missing"}


def from_blindspot(record):
    """pilot 盲點 → F5。pilot 的盲點狀態都還沒補齊（missing_inputs／…_missing），所以都是 open；
    訂正（correction）只是部分補件說明，不當成關閉。"""
    p = record["payload"]
    status = "open" if member(p.get("status"), OPEN_BLINDSPOT_STATUSES) else None
    trigger = p.get("next_action")
    expected = p.get("expected_sources")
    if stated(trigger) and isinstance(expected, list) and expected and all(stated(source) for source in expected):
        trigger = "待取得「" + "、".join(expected) + "」。" + trigger
    item = {"frame": "F5", "id": record["id"], "requirement_id": record["id"],
            "affected_claims": p.get("affected_claims"), "reason": p.get("reason"),
            "trigger": trigger, "status": status, "resolved_by": None, "value": None}
    if p.get("affected_claims") == []:
        item["scope"] = F5_NON_CLAIM  # pilot 的 P4 來源效期缺口沒有指向本試點契約。
    return item


def from_checkpoint(data):
    """checkpoint 的 finding 是自由文字：只抽它引用的 claim_id 與缺口代號給 G3，不從文字猜數字。"""
    return [{"frame": "finding", "id": f"{data['checkpoint_id']}:{f['claim_id']}", "claim_id": f["claim_id"],
             "checkpoint_id": data["checkpoint_id"],
             "gap_refs": sorted(set(GAP_CODE.findall(unicodedata.normalize("NFKC", f["limitation"] + "\n" + f["observation"]))))}
            for f in data["findings"]]


def from_ledger_row(row):
    """claim ledger 列 → F1／F4。自由文字的數值留給 G5 核對。"""
    sources = []
    for source in [row] + [c for c in (row.get("corroborating_origins") or []) if isinstance(c, dict)]:
        sources.append({"origin_id": source.get("origin_id"), "source_tier": source.get("source_tier"),
                        "locator": source.get("url"), "sha256": None, "path": None,
                        "published_at": row.get("published_at") if source is row else None,
                        "upstream_origin": None, "access_status": "read"})
    as_of = row.get("as_of")
    day = full_date(as_of)
    frame = "F4" if row.get("type") == "event" else "F1"
    value = row.get("value")
    item = {"frame": frame, "id": row.get("claim_id"), "claim_id": row.get("claim_id"),
            "statement": row.get("metric"), "entity": row.get("entity"), "metric": row.get("metric"),
            "unit": row.get("unit"), "denominator": row.get("denominator"),
            "period": day.isoformat() if day else as_of, "methodology": row.get("methodology"), "as_of": as_of,
            "value": value, "missing": ["claim ledger 沒有結構化值，見 G5 敘事對表"] if value is None else [],
            "status": row.get("status"), "sources": sources}
    if frame == "F4":
        item.update({key: row.get(key) for key in validate_ledger.EVENT_FIELDS})
    if "verification_status" in row:
        item["verification_status"] = row["verification_status"]
    item.update({key: row[key] for key in ("depends_on", "downgrade", "resolves") if key in row})
    return item


# ---------- 載入既有正本 ----------

def pilot_context(repo=ROOT):
    """讀 pilot 事件正本（pilot.read_events 驗 hash 鏈）、來源登錄與已提交 checkpoint。"""
    events = pilot.read_events(repo)
    known = pilot.records(events)
    received = {e["record"]["id"]: e["server_received_at"] for e in events if e["disposition"] == "received"}
    _, sources = pilot.config(repo)
    registry = {s["id"]: s for s in sources}
    handoffs = []
    directory = repo / PILOT_AREA / "handoffs"
    for path in sorted(directory.glob("*/checkpoint.json")):
        if path.is_symlink() or path.parent.is_symlink():
            raise ValueError("unsafe_handoff")
        state = path.parent / "state-receipt.json"
        handoffs.append((check_recompute_parity._load(path),
                         check_recompute_parity._load(state) if state.is_file() else None))
    return known, received, registry, handoffs


def pilot_batch(repo=ROOT):
    """RS-24 六契約＋全部已提交 checkpoint 的 frame 批次，附與既有 gate 的逐筆對照。"""
    import pilot_projection
    known, received, registry, handoffs = pilot_context(repo)
    items, consistency = [], []
    for record in known.values():
        if record["kind"] == "claim":
            existing = pilot.validate(record, known, repo, received[record["id"]])
            adapted = from_contract(record, registry, received[record["id"]])
            items.extend(adapted)
            consistency.append({"input": record["id"], "kind": "contract", "existing_gate": "pilot.validate",
                                "existing": "received" if not existing else "rejected", "existing_codes": existing,
                                "frame_items": [a["id"] for a in adapted]})
        elif record["kind"] == "blindspot":
            items.append(from_blindspot(record))
    for data, state in handoffs:
        existing = pilot_projection.checkpoint_errors(data)
        adapted = from_checkpoint(data) if not existing else []
        items.extend(adapted)
        consistency.append({"input": data.get("checkpoint_id"), "kind": "checkpoint",
                            "existing_gate": "pilot_projection.checkpoint_errors",
                            "existing": "received" if not existing else "rejected", "existing_codes": existing,
                            "origin": data.get("origin"),
                            "platform": state.get("platform") if state else None,
                            "frame_items": [a["id"] for a in adapted]})
    return items, consistency, sorted(registry)


def pilot_report(repo=ROOT):
    items, consistency, external = pilot_batch(repo)
    report = check_batch(items, repo, external)
    by_id = {r["id"]: r for r in report["items"]}
    scan_ids = {}
    for finding in report["scan"]:
        for identifier in finding["ids"]:
            scan_ids.setdefault(identifier, []).append(finding["code"])
    for row in consistency:
        if row["existing"] != "received":
            # 既有 gate 退件的東西 frames 不跑（流程上只接在已收件之後），不算一致也不算不一致。
            row.update(frame="not_run", frame_codes=[], scan_codes=[], agree=None)
            continue
        rows = [by_id[i] for i in row["frame_items"]]
        frame_fail = sorted({c for r in rows for c in r["codes"]})
        scan_hit = sorted({c for i in row["frame_items"] for c in scan_ids.get(i, [])})
        row["frame"] = "fail" if frame_fail else "pass"
        row["frame_codes"] = frame_fail
        row["scan_codes"] = scan_hit
        # 不無故更嚴：既有收件而 frame 退，就是 frames 的問題，要停下來查。
        row["agree"] = row["frame"] == "pass"
    report["consistency"] = consistency
    report["summary"]["consistent"] = all(r["agree"] is not False for r in consistency)
    return report


def intake_report(receipt_id, intake_root, repo=ROOT):
    """intake 已收（received／duplicate）的來件：checkpoint 走 pilot 契約＋G3，feedback 走來源層＋G2。"""
    import pilot_projection
    import verification
    receipt, raw = verification.load_receipt(intake_root, receipt_id)
    data, _ = intake.parse_feedback(raw)
    known, received, registry, handoffs = pilot_context(repo)
    items = []
    if receipt.get("input_schema") == pilot_projection.SCHEMA:
        if pilot_projection.checkpoint_errors(data):
            raise ValueError("checkpoint_revalidation_failed")
        read = set(data["read_ids"])
        for record in known.values():
            if record["kind"] == "claim" and record["id"] in read:
                items.extend(from_contract(record, registry, received[record["id"]]))
            elif record["kind"] == "blindspot":
                items.append(from_blindspot(record))
        items.extend(from_checkpoint(data))
        kind = "checkpoint"
    else:
        if intake.validate(data):
            raise ValueError("feedback_revalidation_failed")
        kind = "feedback"
        for entry in data["items"]:
            # feedback 的主張是自由文字（VERIFICATION.md：只能人工核對），這裡只驗來源層。
            sources = [{"origin_id": s["source_id"], "source_tier": None,
                        "locator": None if s["url"] == "unknown" else s["url"],
                        "sha256": None if s["source_sha256"] == "unknown" else s["source_sha256"], "path": None,
                        "published_at": None if s["published_at"] == "unknown" else s["published_at"],
                        "upstream_origin": None, "access_status": s["access_status"]} for s in entry["sources"]]
            if sources:
                items.append({"frame": "F1", "id": entry["id"], "claim_id": entry["claim_or_lesson_id"],
                              "statement": "feedback", "entity": "feedback-item", "metric": "source-layer-only",
                              "unit": "n/a", "denominator": "n/a", "period": "2000-01-01",
                              "methodology": "來源層檢查（主張為自由文字，交人工）", "as_of": "2000-01-01",
                              "value": None, "missing": ["自由文字主張，frame 不判值"],
                              "status": "unverified", "sources": sources})
    # 缺口會引用 checkpoint 沒讀到的契約；它們在 pilot 正本裡存在，當已知參照，不當懸空。
    claim_ids = [r["id"] for r in known.values() if r["kind"] == "claim"]
    report = check_batch(items, repo, sorted(registry) + claim_ids)
    report["input"] = {"receipt_id": receipt_id, "kind": kind, "original_sha256": receipt["original_sha256"]}
    return report


def ledger_report(topic_dir, repo=ROOT):
    """原樣執行帳本驗證，再掃 F1／F4 與跨筆關係。"""
    rows, ledger, findings = read_ledger(topic_dir)
    report = check_batch(rows, repo)
    attach_ledger(report, ledger, findings)
    return report


def read_ledger(topic_dir):
    import report_frames
    try:
        ledger_errors = len(validate_ledger.check_ledger(topic_dir))
    except (TypeError, AttributeError):
        ledger_errors = 1  # canonical validator 遇到某些壞列會拋例外，仍留報告與定位。
    rows = []
    parse_findings = []
    path = Path(topic_dir) / "pipeline" / "sources.jsonl"
    count = 0
    if path.is_file():
        for number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
            if line.strip():
                count += 1
                try:
                    row = json.loads(line, object_pairs_hook=check_recompute_parity._reject_duplicate_keys)
                    if isinstance(row, dict) and member(row.get("type"), validate_ledger.TYPES):
                        rows.append(from_ledger_row(row))
                        continue
                except (TypeError, ValueError):
                    pass
                parse_findings.append(report_frames.finding("G6.ledger_row_unreadable", line=number))
    parse_findings.extend(report_frames.ledger_count_findings(path, count))
    return rows, {"validate_ledger_errors": ledger_errors, "rows_checked": len(rows), "rows_observed": count}, parse_findings


def add_findings(report, findings):
    report["scan"].extend(findings)
    report["summary"]["scan_findings"] = len(report["scan"])
    report["summary"]["clean"] = report["summary"]["clean"] and not findings


def attach_ledger(report, ledger, findings):
    report["ledger"] = ledger
    add_findings(report, findings)
    report["summary"]["clean"] = report["summary"]["clean"] and not ledger["validate_ledger_errors"]


def report_scale(value, unit):
    key = re.sub(r"\s+", " ", unicodedata.normalize("NFKC", unit)).strip()
    # 未登錄單位逐字對比，避免把 MW 與 mW 這類寫法當成同一尺度。
    family, scale = UNIT_SCALES.get(key.casefold(), (key, 1))
    return family, value * scale


def research_report(topic_dir, bodies, scope=None, repo=ROOT):
    import report_frames
    repo = Path(repo).resolve()
    topic_dir = (repo / topic_dir).resolve()
    topic_dir.relative_to(repo)
    for relative in ("pipeline/sources.jsonl", "pipeline/sources.md", "pipeline/data-lock.json", "coverage.md"):
        (topic_dir / relative).resolve().relative_to(topic_dir)
    required, gaps, traces = report_frames.load_scope(scope)
    rows, ledger, ledger_findings = read_ledger(topic_dir)
    coverage_path = topic_dir / "coverage.md"
    partial, requirements, completed = set(), set(), set()
    if coverage_path.is_file():
        findings, partial, requirements, completed = report_frames.scan_coverage(
            coverage_path, required, ledger["rows_observed"])
    else:
        findings = [report_frames.finding("G6.coverage_missing")]
    items = rows + gaps
    report = check_batch(items, repo, incomplete_requirements=partial & requirements, completed_requirements=completed)
    attach_ledger(report, ledger, ledger_findings)
    valid = [item for item, row in zip(items, report["items"]) if row["verdict"] == "pass"]
    open_gaps = [item for item in valid if item["frame"] == "F5" and item["id"] in report["open_gaps"]]
    unknown = {ref for ref in unknown_claims(valid, open_gaps, report["invalid_fills"]) if safe_id(ref)}
    unknown.update(item["id"] for item in items if item.get("status") == "unverified" and safe_id(item["id"]))
    unknown.update(partial)
    open_requirements = {item["requirement_id"] for item in open_gaps}
    for req in sorted((partial & requirements) - open_requirements):
        findings.append(report_frames.finding("G4.coverage_gap_unlinked", [req]))
    if coverage_path.is_file():
        for gap in gaps:
            req = safe_id(gap.get("requirement_id"))
            if req and req not in requirements:
                findings.append(report_frames.finding("G6.gap_requirement_missing", [req]))
    values = report_frames.lock_values(topic_dir / "pipeline" / "data-lock.json")
    for item in valid:
        if item["frame"] in LEDGER_FRAMES and item["value"] is not None:
            values["claim:" + item["id"]] = (to_fraction(item["value"]), item["unit"])
    narrative, counts = report_frames.scan_narrative(repo, bodies, traces, unknown, values, report_scale)
    add_findings(report, findings + narrative)
    report["narrative"] = counts
    return report


def load_batch(path):
    data = check_recompute_parity._load(Path(path))
    if not (isinstance(data, dict) and data.get("schema") == SCHEMA and isinstance(data.get("items"), list)
            and set(data) <= {"schema", "batch_id", "items", "external_ids"}):
        raise ValueError("batch_format")
    external = data.get("external_ids", [])
    if not id_list(external):
        raise ValueError("batch_format")
    return data["items"], external


def main(argv=None):
    parser = intake.SafeParser(description=__doc__)
    sub = parser.add_subparsers(dest="command")
    check = sub.add_parser("check", help="驗一個 rs.frame-batch/v1 檔")
    check.add_argument("--input", required=True)
    sub.add_parser("pilot", help="RS-24 六契約＋已提交 checkpoint，附與既有 gate 的逐筆對照")
    receipt = sub.add_parser("intake", help="驗 intake 已收件的來件（checkpoint 或 feedback）")
    receipt.add_argument("--receipt-id", required=True)
    receipt.add_argument("--intake-root", default=str(ROOT))
    ledger = sub.add_parser("ledger", help="帳本模式：validate_ledger、F1／F4 與跨筆關係")
    ledger.add_argument("topic_dir")
    research = sub.add_parser("report", help="交件前掃帳本、覆蓋表、正文與明列的缺口")
    research.add_argument("topic_dir")
    research.add_argument("--body", action="append", required=True, help="報告 Markdown 或匯出純文字，可重複")
    research.add_argument("--scope", help="本案必答項、F5 缺口與正文數字對照 JSON")
    parser.add_argument("--summary", action="store_true", help="只印摘要與有問題的列")
    args = parser.parse_args(argv)
    if args.command is None and not args.summary:
        parser.error("command required")
    try:
        if args.command == "check":
            items, external = load_batch(args.input)
            report = check_batch(items, ROOT, external)
        elif args.command in (None, "pilot"):
            report = pilot_report()
        elif args.command == "intake":
            report = intake_report(args.receipt_id, Path(args.intake_root))
        elif args.command == "ledger":
            report = ledger_report(args.topic_dir)
        else:
            report = research_report(args.topic_dir, args.body, args.scope)
    except Exception as error:  # noqa: BLE001 — 不回顯來件內容，只給類別
        code = error.args[0] if isinstance(error, ValueError) and error.args and isinstance(error.args[0], str) \
            and re.fullmatch(r"[a-z_]+", error.args[0]) else type(error).__name__
        print(f"frame 驗證沒有跑完：{code}", file=sys.stderr)
        return 1
    clean = report["summary"]["clean"] and report["summary"].get("consistent", True)
    if args.summary:
        failed = [r for r in report["items"] if r["verdict"] == "fail"]
        report = {k: v for k, v in report.items() if k != "items"}
        report["failed_items"] = failed
        if "consistency" in report:
            report["consistency"] = [{k: r[k] for k in ("input", "kind", "existing", "frame", "agree", "scan_codes")}
                                     for r in report["consistency"]]
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0 if clean else 2


if __name__ == "__main__":
    sys.exit(main())
