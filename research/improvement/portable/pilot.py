#!/usr/bin/env python3
"""RS-24 離線單一 writer；Git 事件是正本，SQLite 僅作可重建查詢。"""

import argparse
from datetime import date, datetime, timezone
from decimal import Decimal, ROUND_HALF_UP
import hashlib
import json
import os
from pathlib import Path
import sqlite3
import stat
import sys
import uuid
from zoneinfo import ZoneInfo

import intake


ROOT = intake.ROOT
AREA = Path("research/improvement/pilot-v2")
KINDS = {"source", "claim", "blindspot", "reconciliation", "daily", "cost", "request", "correction"}


def now():
    return datetime.now(timezone.utc).isoformat()


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def load(path):
    return json.loads(path.read_bytes(), object_pairs_hook=intake.unique_object)


def config(repo):
    return load(repo / AREA / "policy.json"), load(repo / AREA / "sources.json")


def safe_dir(path):
    if path.is_symlink():
        raise ValueError("unsafe_directory")
    if not path.exists():
        path.mkdir()
    if not path.is_dir():
        raise ValueError("unsafe_directory")


def read_events(repo):
    """逐檔驗 hash 鏈；截斷、缺檔、改內容及 symlink 都 fail closed。"""
    directory = repo / AREA / "events"
    if directory.is_symlink():
        raise ValueError("unsafe_history")
    events, previous = [], None
    for seq, path in enumerate(sorted(directory.glob("*.json")), 1):
        if path.is_symlink() or not path.is_file():
            raise ValueError("unsafe_history")
        event = load(path)
        digest = event.pop("event_sha256")
        if (event["sequence"] != seq or event["previous_sha256"] != previous
                or digest != intake.fingerprint(event)
                or path.name != f"{seq:06d}-{event['event_id']}.json"):
            raise ValueError("ledger_integrity")
        event["event_sha256"] = digest
        events.append(event)
        previous = digest
    return events


def records(events):
    result = {}
    for event in events:
        if event["disposition"] == "received":
            item = event["record"]
            if item["id"] in result:
                raise ValueError("duplicate_canonical_id")
            result[item["id"]] = item
    return result


def exact(obj, keys):
    return isinstance(obj, dict) and set(obj) == set(keys.split())


def text_list(value):
    return isinstance(value, list) and all(intake.is_text(v) for v in value)


def scan_input(raw, item, strings, repo):
    findings = intake.scan(raw.decode("utf-8", errors="replace")) + intake.scan("\n".join(strings))
    # S12 的公開 repo 路徑含日期及兩代號，會撞到 intake 的16位卡號樣式。
    # 只對「整個物件等於固定白名單、且原件是純 JSON」排除此一結構路徑；
    # 原文 secret 掃描照留，其他文字／未知欄位／fence 都不適用。
    _, sources = config(repo)
    expected = [{"schema": "rs.pilot/v1", "kind": "source", "id": s["id"],
                 "payload": {k: v for k, v in s.items() if k != "id"}} for s in sources]
    if item in expected and raw.lstrip().startswith(b"{"):
        redacted = {**item, "payload": {**item["payload"], "path": "allowlisted-public-repo-path"}}
        findings = [v for v in findings if v == "secret_pattern"] + intake.scan(intake.encoded(redacted).decode())
    return findings


def validate(item, known, repo, received_at):
    """只有固定種類及固定欄位；來件不能執行 expression、SQL 或 fetch。"""
    if (not exact(item, "schema kind id payload") or item["schema"] != "rs.pilot/v1"
            or not isinstance(item["kind"], str) or item["kind"] not in KINDS or not intake.matches(intake.ID, item["id"])
            or not isinstance(item["payload"], dict)):
        return ["envelope_fields_or_format"]
    policy, sources = config(repo)
    p, kind = item["payload"], item["kind"]
    errors = []
    if kind == "source":
        if not exact(p, "path sha256 export_class public_locator"):
            return ["source_fields"]
        expected = next((s for s in sources if s["id"] == item["id"]), None)
        if not expected or p != {k: v for k, v in expected.items() if k != "id"}:
            return ["source_not_allowlisted"]
        path = repo / p["path"]
        if path.is_symlink() or not path.is_file():
            return ["missing_snapshot"]
        if sha(path.read_bytes()) != p["sha256"]:
            return ["source_revision"]
    elif kind == "claim":
        if not exact(p, "purpose companies statement numeric_contract basis observation_end window_start horizon_end due_at settle_by deadline_missing settlement_sources counterevidence baseline_ref difference_reason mechanism evidence_refs rule registered_at registry_ref eligibility_reasons p_internal consensus_ref cluster_key holdout_assignment public_question minimal_summary public_sources"):
            return ["claim_fields"]
        if item["id"] not in policy["claim_ids"] or p["purpose"] not in ("forecast", "fact-check", "calculation-check"):
            errors.append("claim_identity_or_purpose")
        frozen = {c["id"]: c for c in load(repo / AREA / "contracts.json")}
        if item != frozen.get(item["id"]):
            # 不合本票固定契約（含型別錯誤）先退補，不能再遍歷不可信欄位。
            return errors + ["contract_not_frozen_version"]
        if (not all(intake.is_text(p[k]) for k in ("statement", "basis", "counterevidence", "baseline_ref", "difference_reason", "mechanism", "public_question", "minimal_summary"))
                or not all(text_list(p[k]) for k in ("companies", "evidence_refs", "settlement_sources", "eligibility_reasons", "public_sources"))
                or not p["companies"] or not p["evidence_refs"] or not p["settlement_sources"]
                or not isinstance(p["numeric_contract"], dict) or not p["numeric_contract"]):
            errors.append("claim_contract_format")
        if any(s not in known or known[s]["kind"] != "source" for s in p["evidence_refs"]):
            errors.append("unknown_source_id")
        if not all(u.startswith("https://") and intake.public_url(u) for u in p["public_sources"]):
            errors.append("public_locator_format")
        # 本票未授權執行原 registry 的 main 登錄；不接受自填見證。
        if (p["registered_at"] is not None or p["registry_ref"] is not None
                or p["p_internal"] is not None or p["consensus_ref"] is not None):
            errors.append("unsupported_registry_or_confidence")
        if not p["eligibility_reasons"]:
            errors.append("eligibility_reason_required")
        if not exact(p["rule"], "id version parameters sha256"):
            errors.append("rule_format")
        else:
            rule = {k: v for k, v in p["rule"].items() if k != "sha256"}
            allowed = {"rs-h1-revenue-fact", "rs-customer-share-fact", "rs-h1-yoy", "rs-share-difference", "rs-revenue-above", "rs-yoy-difference"}
            if p["rule"]["id"] not in allowed or p["rule"]["version"] != "1" or intake.fingerprint(rule) != p["rule"]["sha256"]:
                errors.append("unsupported_rule")
        if p["purpose"] == "forecast":
            if (not intake.timestamp(p["window_start"]) or not intake.timestamp(p["horizon_end"])
                    or p["due_at"] is not None or p["settle_by"] is not None or not intake.is_text(p["deadline_missing"])):
                errors.append("forecast_window_or_deadline")
            elif datetime.fromisoformat(received_at) >= datetime.fromisoformat(p["window_start"]):
                errors.append("late")
        elif any(p[k] is not None for k in ("window_start", "horizon_end", "due_at", "settle_by")):
            errors.append("non_forecast_window")
    elif kind == "blindspot":
        if (not exact(p, "affected_claims status reason owner next_action expected_sources")
                or not text_list(p["affected_claims"]) or not text_list(p["expected_sources"])
                or not all(intake.is_text(p[k]) for k in ("status", "reason", "owner", "next_action"))):
            errors.append("blindspot_fields")
        elif any(c not in known or known[c]["kind"] != "claim" for c in p["affected_claims"]):
            errors.append("unknown_claim_id")
    elif kind == "correction":
        if (not exact(p, "target_id target_sha256 reason replacement_ref")
                or not intake.matches(intake.ID, p.get("target_id")) or p["target_id"] not in known):
            errors.append("correction_target")
        elif p["target_sha256"] != intake.fingerprint(known[p["target_id"]]):
            errors.append("correction_hash")
        elif not intake.is_text(p["reason"]) or not intake.is_text(p["replacement_ref"]):
            errors.append("correction_fields")
    else:
        # 結算／日報／成本是內部 producer 的產物，不能由任意 receive 來件冒充。
        errors.append("producer_only_kind")
    return errors


def append_event(repo, events, fields):
    directory = repo / AREA / "events"
    safe_dir(directory)
    event = {"schema": "rs.pilot-event/v1", "sequence": len(events) + 1,
             "event_id": "e-" + uuid.uuid4().hex,
             "previous_sha256": events[-1]["event_sha256"] if events else None, **fields}
    event["event_sha256"] = intake.fingerprint(event)
    path = directory / f"{event['sequence']:06d}-{event['event_id']}.json"
    pending = directory / (".pending-" + event["event_id"])
    fd = os.open(pending, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o644)
    with os.fdopen(fd, "wb") as stream:
        stream.write(intake.encoded(event))
        stream.flush()
        os.fsync(stream.fileno())
    # link 為不可覆寫的原子發布；讀者不會看見半份 JSON。
    os.link(pending, path, follow_symlinks=False)
    pending.unlink()
    fd = os.open(directory, os.O_RDONLY | os.O_DIRECTORY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)
    events.append(event)
    return event


def receive(stream, repo=ROOT):
    # 沿 intake 的全域本機鎖，原件保全、掃描、正規化去重、候選語意。
    with intake.locked_store(repo):
        private = repo / ".tmp/pilot-v2-intake"
        intake.private_dir(private)
        receipt_id = "r-" + uuid.uuid4().hex
        pending = private / (".pending-" + receipt_id)
        intake.private_dir(pending)
        digest, size, chunks = hashlib.sha256(), 0, []
        fd = os.open(pending / "original.bin", os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
        with os.fdopen(fd, "wb") as original:
            while True:
                chunk = stream.read(65536)
                if not chunk:
                    break
                original.write(chunk)
                digest.update(chunk)
                size += len(chunk)
                if size <= intake.MAX_PARSE_BYTES:
                    chunks.append(chunk)
            original.flush()
            os.fsync(original.fileno())
        received_at = now()
        events = read_events(repo)
        known = records(events)
        item, errors, findings = None, [], []
        if size > intake.MAX_PARSE_BYTES:
            errors = ["input_too_large"]
        else:
            raw = b"".join(chunks)
            findings = intake.scan(raw.decode("utf-8", errors="replace"))
            try:
                item, strings = intake.parse_feedback(raw)
                findings = scan_input(raw, item, strings, repo)
            except (ValueError, UnicodeError, RecursionError):
                errors.append("invalid_json_or_structure")
        disposition, stored = "needs_supplement", None
        if findings or size > intake.MAX_PARSE_BYTES:
            disposition = "quarantined"
        elif item is not None and not errors:
            errors = validate(item, known, repo, received_at)
            previous = known.get(item.get("id")) if isinstance(item, dict) and isinstance(item.get("id"), str) else None
            if previous and intake.fingerprint(previous) != intake.fingerprint(item):
                disposition = "conflict"
            elif not errors:
                if previous:
                    disposition = "duplicate"
                else:
                    disposition, stored = "received", item
        receipt = append_event(repo, events, {
            "server_received_at": received_at, "receipt_id": receipt_id,
            "actor": "local-offline-writer", "identity_assurance": "local-process-only",
            "original_sha256": digest.hexdigest(), "original_bytes": size,
            "payload_sha256": intake.fingerprint(item) if item is not None and not findings else None,
            "disposition": disposition, "errors": sorted(set(errors + findings)),
            "record": stored, "status": "candidate", "verification": "unverified",
            "pr_eligible": False, "urls_fetched": False,
        })
        intake.private_write(pending / "receipt.json", intake.encoded(receipt))
        pending.rename(private / receipt_id)
        return receipt


def emit(kind, identifier, payload, repo=ROOT):
    """只供固定本機 producer；仍使用同一鎖與 append_event。"""
    with intake.locked_store(repo):
        events = read_events(repo)
        item = {"schema": "rs.pilot/v1", "kind": kind, "id": identifier, "payload": payload}
        previous = records(events).get(identifier)
        if previous:
            if previous != item:
                raise ValueError("producer_id_conflict")
            return previous
        if intake.scan(intake.encoded(item).decode()):
            raise ValueError("producer_sensitive_pattern")
        append_event(repo, events, {"server_received_at": now(), "actor": "local-offline-producer",
                     "identity_assurance": "local-process-only", "disposition": "received",
                     "errors": [], "record": item, "status": "diagnostic", "verification": "scoped-check-only"})
        return item


def index(repo=ROOT):
    events = read_events(repo)
    db = sqlite3.connect(":memory:")
    db.execute("CREATE TABLE objects(id TEXT PRIMARY KEY, kind TEXT, body TEXT, received_at TEXT)")
    for e in events:
        if e["disposition"] == "received":
            obj = e["record"]
            db.execute("INSERT INTO objects VALUES(?,?,?,?)", (obj["id"], obj["kind"], json.dumps(obj, ensure_ascii=False), e["server_received_at"]))
    return db, events


def query(identifier, repo=ROOT):
    if not intake.matches(intake.ID, identifier) or intake.scan(identifier):
        raise ValueError("query_id_format")
    db, events = index(repo)
    try:
        row = db.execute("SELECT body, received_at FROM objects WHERE id=?", (identifier,)).fetchone()
        if row is None:
            return {"id": identifier, "status": "not_found"}
        obj = json.loads(row[0])
        related = [e["record"] for e in events if e["disposition"] == "received"
                   and (e["record"]["payload"].get("claim_id") == identifier
                        or identifier in e["record"]["payload"].get("affected_claims", [])
                        or e["record"]["payload"].get("target_id") == identifier)]
        return {"record": obj, "pilot_registered_at": row[1], "related": related}
    finally:
        db.close()


def projection(repo=ROOT):
    """本票只產離線最小白名單；不包含數值契約或任意來件自由文字。"""
    known = records(read_events(repo))
    policy, _ = config(repo)
    frozen = {c["id"]: c for c in load(repo / AREA / "contracts.json")}
    output = []
    for identifier in policy["claim_ids"]:
        obj = known.get(identifier)
        if obj != frozen.get(identifier):
            raise ValueError("missing_or_changed_contract")
        p = obj["payload"]
        row = {"id": identifier, **{k: p[k] for k in policy["share_fields"] if k != "id"}}
        if intake.scan(intake.encoded(row).decode()):
            raise ValueError("projection_sensitive_pattern")
        output.append(row)
    return {"schema": "rs.pilot-public/v1", "topic": policy["topic"], "records": output,
            "scope": "offline-candidate-only", "uploaded": False}


def p4_check(repo=ROOT):
    import p4_diagnostic
    manifest = load(repo / AREA / "p4-f-input.json")
    try:
        result = p4_diagnostic.verify(manifest)
    except (OSError, ValueError, KeyError, TypeError, StopIteration, ZeroDivisionError):
        result = {"domain": "p4", "family": "F", "phase": "diagnostic", "result": None,
                  "status": "needs_supplement", "reason_codes": ["p4_input_unavailable_or_incompatible"],
                  "input_manifest_sha256": intake.fingerprint(manifest), "export_class": "internal-only"}
    identifier = "P4-F-C6-" + intake.fingerprint(result)[:16]
    return emit("reconciliation", identifier, result, repo)


def source_status(repo, sources):
    results = []
    for s in sources:
        path = repo / s["path"]
        reason = ("missing_snapshot" if path.is_symlink() or not path.is_file() else
                  "source_revision" if sha(path.read_bytes()) != s["sha256"] else None)
        results.append({"id": s["id"], "sha256": s["sha256"], "status": reason or "hash_matched"})
    return results


def historical_checks(repo, sources):
    by_id = {s["id"]: s for s in sources}
    statuses = source_status(repo, sources)
    valid = {s["id"] for s in statuses if s["status"] == "hash_matched"}
    results = {}
    if "S08" in valid:
        rows = load(repo / by_id["S08"]["path"])["data"]
        sums = []
        for year in (2025, 2026):
            selected = [r for r in rows if r["stock_id"] == "6862" and r["revenue_year"] == year and 1 <= r["revenue_month"] <= 6]
            if sorted(r["revenue_month"] for r in selected) != list(range(1, 7)):
                raise ValueError("missing_or_duplicate_revenue_month")
            sums.append(sum(Decimal(str(r["revenue"])) for r in selected) / 1000)
        yoy = ((sums[1] / sums[0] - 1) * 100).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        results["RS24-A-01"] = {"status": "snapshot_matches_claim" if sums == [Decimal("1259410"), Decimal("911645")] else "snapshot_mismatch", "observations": [str(v) for v in sums], "source_ids": ["S08"], "source_truth": "unverified_official_original_missing"}
        results["RS24-A-03"] = {"status": "calculation_matches" if yoy == Decimal("-27.61") else "calculation_mismatch", "observations": [str(yoy)], "source_ids": ["S08"], "source_truth": "unverified_official_original_missing"}
    if "S12" in valid:
        # 只核固定輸入的減法；原摘要與原年報真偽不能由此證明。
        value = Decimal("47.09") - Decimal("15.73")
        results["RS24-A-04"] = {"status": "fixed_input_calculation_matches", "observations": [str(value)], "source_ids": ["S12"], "source_truth": "unverified_originals_and_basis_missing"}
    return results, statuses


def daily(repo=ROOT):
    generated = now()
    day = datetime.fromisoformat(generated).astimezone(ZoneInfo("Asia/Taipei")).date().isoformat()
    policy, sources = config(repo)
    # 先驗全帳本；壞帳本不會被寫成綠色報告。
    known = records(read_events(repo))
    p4 = [r for r in known.values() if r["kind"] == "reconciliation" and r["payload"].get("domain") == "p4"]
    p4_verified = any(r["payload"].get("status") == "historical_F_diagnostic_matches" for r in p4)
    checks, statuses = historical_checks(repo, sources)
    rows = []
    for identifier in policy["claim_ids"]:
        obj = known.get(identifier)
        if obj is None:
            row = {"claim_id": identifier, "phase": "pending", "result": None, "status": "missing_claim", "reason_codes": ["missing_claim"]}
        elif obj["payload"]["purpose"] == "forecast":
            row = {"claim_id": identifier, "phase": "pending", "result": None, "status": "ineligible_candidate", "reason_codes": obj["payload"]["eligibility_reasons"], "registered_at": None}
        else:
            check = checks.get(identifier, {"status": "unverified", "observations": [], "source_ids": [], "source_truth": "missing_official_originals"})
            row = {"claim_id": identifier, "phase": "diagnostic", "result": None, **check,
                   "reason_codes": ["not_forecast", "not_independently_verified"],
                   "source_hashes": [s["sha256"] for s in sources if s["id"] in check["source_ids"]]}
        # 相同日同輸入不重加；同日換輸入另 ID，保留先前結果。
        rid = "CHECK-" + identifier + "-" + day + "-" + intake.fingerprint(row)[:12]
        emit("reconciliation", rid, row, repo)
        rows.append({"id": rid, **row})
    report = {"as_of_date": day, "timezone": "Asia/Taipei", "generated_at": generated,
              "report_status": "missing_inputs", "coverage": {"expected_claims": 6, "observed_claims": sum(c in known for c in policy["claim_ids"]), "formal_forecasts": 0},
              "last_successful_full_run_at": None,
              "p4_status": "historical_F_verified_G_missing_JC44_unproven" if p4_verified else "awaiting_JC46_JC44",
              "p4_diagnostics": [{"id": r["id"], "status": r["payload"]["status"], "data_date": r["payload"].get("data_date"), "formal_today": False} for r in p4],
              "source_status": statuses, "checks": rows,
              "blindspots": [{**obj, "corrections": [r for r in known.values() if r["kind"] == "correction" and r["payload"]["target_id"] == obj["id"]]} for obj in known.values() if obj["kind"] == "blindspot"],
              "external_data_requests": 0, "model_calls": 0,
              "not_proven": ["官方原件真實與同口徑", "正式預測登錄及任何到期結果", "完整G、今日正式F/G及JC-44原生核對", "後兩天日報", "兩網站讀回／接手", "命中率、研究改善及成本節省"]}
    emit("daily", "DAILY-" + day + "-" + intake.fingerprint(report)[:12], report, repo)
    return report


def probe(snapshot, evaluation_date, repo=ROOT):
    """缺件／過時負件入口；固定 source ID，完全不接受任意讀檔路徑。"""
    _, sources = config(repo)
    source = next((s for s in sources if s["id"] == snapshot), None)
    if source is None:
        reasons = ["missing_snapshot"]
    else:
        reasons = [r["status"] for r in source_status(repo, [source]) if r["status"] != "hash_matched"]
        # RS-23 全是歷史研究，只允許歷史診斷，不是任何台北日的 full。
        reasons.append("stale_snapshot")
    payload = {"snapshot_id": snapshot, "evaluation_date": evaluation_date,
               "status": "needs_supplement", "reason_codes": reasons,
               "requested_scope": "same-day-full", "result": None}
    return emit("request", "PROBE-" + intake.fingerprint(payload)[:20], payload, repo)


def main():
    parser = intake.SafeParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    receive_parser = sub.add_parser("receive")
    receive_parser.add_argument("--input", required=True)
    get = sub.add_parser("get")
    get.add_argument("id")
    sub.add_parser("list")
    sub.add_parser("rebuild")
    sub.add_parser("daily")
    sub.add_parser("projection")
    sub.add_parser("p4-f")
    check = sub.add_parser("probe")
    check.add_argument("--snapshot", required=True)
    check.add_argument("--evaluation-date", required=True, type=date.fromisoformat)
    args = parser.parse_args()
    try:
        if args.command == "receive":
            if args.input == "-":
                result = receive(sys.stdin.buffer)
            else:
                fd = os.open(args.input, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
                with os.fdopen(fd, "rb") as stream:
                    if not stat.S_ISREG(os.fstat(stream.fileno()).st_mode):
                        raise ValueError("regular_file_required")
                    result = receive(stream)
            print(json.dumps({k: result[k] for k in ("event_id", "receipt_id", "server_received_at", "disposition", "errors")}, ensure_ascii=False))
            return 0 if result["disposition"] in ("received", "duplicate") else 2
        if args.command == "get":
            result = query(args.id)
        elif args.command in ("list", "rebuild"):
            db, events = index()
            result = {"event_count": len(events), "head_sha256": events[-1]["event_sha256"] if events else None,
                      "objects": db.execute("SELECT id,kind FROM objects ORDER BY id").fetchall(), "sqlite": "rebuilt-in-memory"}
            db.close()
        elif args.command == "daily":
            result = daily()
        elif args.command == "projection":
            result = projection()
        elif args.command == "p4-f":
            result = p4_check()
            print(json.dumps(result, ensure_ascii=False, indent=2))
            return 0 if result["payload"]["status"] == "historical_F_diagnostic_matches" else 2
        else:
            result = probe(args.snapshot, args.evaluation_date.isoformat())
        print(json.dumps(result, ensure_ascii=False, indent=2))
        return 0
    except (OSError, ValueError, KeyError, TypeError, sqlite3.Error, RecursionError):
        if args.command == "daily":
            print(json.dumps({"generated_at": now(), "report_status": "ledger_failed",
                              "reason_codes": ["input_history_or_permission_failure"],
                              "result": None, "canonical_event_written": False}, ensure_ascii=False))
        print("離線帳本操作失敗：輸入／歷史／權限不符；保留原件，不顯示原值。", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
