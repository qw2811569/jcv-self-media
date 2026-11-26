#!/usr/bin/env python3
"""RS-25 同源小投影；離線、固定 Git 來源，不升級通用方法包。"""

import argparse
from datetime import date
import importlib
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile

import build
import intake
import pilot


ROOT = build.ROOT
AREA = "research/improvement/pilot-v2/"
PACKAGE = "jcv-pilot-a"
VERSION = "0.1.0"
SOURCE_VERSION = "pilot-a-" + VERSION
PUBLISHED_SOURCES = {
    "0.1.0": ("a5ecb2a327ee882eac588ad30da29fea9db61c80",
              "b94ec2d9297ed49ad995a9bb792f8576e5538916"),
}
HISTORICAL_MAINLINE = "refs/remotes/origin/research/entry-20261112"
SCHEMA = "rs.pilot-checkpoint/v1"
CLAIMS = [f"RS24-A-{i:02d}" for i in range(1, 7)]
SHARE_FIELDS = {"id", "purpose", "companies", "public_question", "public_sources", "minimal_summary"}
CODE = [build.PREFIX + name for name in ("build.py", "intake.py", "pilot.py", "pilot_projection.py")]
STATUS = {
    "snapshot_matches_claim": "既存歷史快照符合；官方原件與首次可用時間仍缺。",
    "calculation_matches": "固定輸入算術符合；來源真值未經官方原件核實。",
    "fixed_input_calculation_matches": "固定顯示值算術符合；原件期間與分母仍未核實。",
    "unverified": "缺官方原件，無法獨立核實。",
    "ineligible_candidate": "預測候選缺正式登錄、採用、期限與基準原件，不能計分。",
    "missing_claim": "帳本缺陳述，停止接手。",
    "snapshot_mismatch": "歷史快照與陳述不符，停止採用。",
    "calculation_mismatch": "算式不符，停止採用。",
}
BLINDSPOTS = {
    "B-OFFICIAL-REV": ("缺官方營收原表與首次可用時間。", "列缺件，不取新資料。"),
    "B-CUSTOMER": ("缺三家原年報頁碼與同年度、同分母證據。", "保留同口徑缺口，不替客戶命名。"),
    "B-FORECAST": ("缺正式登錄見證、採用、公布期限與基準原件。", "保留候選，不造到期結果。"),
    "B-P4-FG": ("歷史 F 有診斷；完整 G、今日正式 F/G 與原生核對仍未證。", "等待原領域收據，不以歷史代今日。"),
    "B-P4-G-SOURCE-EXPIRY": ("已獨立核實來源層級有效期缺件。", "等待必要來源有效期，不代填父層期限。"),
}
NOT_PROVEN = ["官方原件與同口徑", "正式預測登錄與到期結果", "今日正式 F/G 與完整 G",
              "兩網站實際載入與雙向接手", "人工分鐘、閱讀量、token 與費用節省", "整體 pilot 成功"]


def source_snapshot(repo, commit, directory):
    """只讀固定 Git 普通檔案；不讀工作樹 raw，不執行來源附件。"""
    paths = [AREA + name for name in ("policy.json", "sources.json", "contracts.json")]
    events = build.git(repo, "ls-tree", "-r", "--name-only", commit, "--", AREA + "events/").decode().splitlines()
    if not events or any(not re.fullmatch(re.escape(AREA) + r"events/\d{6}-e-[a-f0-9]{32}\.json", p) for p in events):
        raise ValueError("source_events_missing_or_unexpected")
    for path in paths + events:
        target = directory / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(build.read_source(repo, commit, path))
    return paths + events


def template(projection, *, direction="claude-to-chatgpt"):
    return {
        "schema": SCHEMA, "checkpoint_id": "REPLACE-ID", "run_id": "REPLACE-RUN-ID",
        "origin": "platform-self-report", "platform": "unknown", "model_display": "unknown",
        "direction": direction, "state": "paused", "parent_checkpoint_id": None,
        "projection": {"id": PACKAGE, "version": VERSION, "sha256": intake.fingerprint(projection),
                       "source_commit_sha": projection["source_commit_sha"]},
        "read_ids": CLAIMS[:3], "unread_ids": CLAIMS[3:],
        "findings": [{"claim_id": c, "observation": "REPLACE-WITH-OBSERVATION",
                      "limitation": "REPLACE-WITH-MISSING-EVIDENCE"} for c in CLAIMS[:3]],
        "next_step": {"claim_id": CLAIMS[3], "action": "read-summary-and-list-missing-evidence"},
        "usage": {"elapsed_minutes": None, "tokens": "unknown", "cost": "unknown", "source": "unknown"},
        "human_interventions": [],
    }


def assemble(repo, revision):
    commit = build.check_source(repo, revision, SOURCE_VERSION)
    # 與通用 builder 一樣：新匯出程式與模板必須先進 main，再從同一版執行。
    for path in CODE:
        if build.read_source(repo, commit, path) != (ROOT / path).read_bytes():
            raise ValueError("builder_source_version_mismatch")
    with tempfile.TemporaryDirectory() as tmp:
        snapshot = Path(tmp)
        sources = source_snapshot(repo, commit, snapshot)
        policy, _ = pilot.config(snapshot)
        if set(policy["share_fields"]) != SHARE_FIELDS or policy["claim_ids"] != CLAIMS:
            raise ValueError("share_policy_mismatch")
        public = pilot.projection(snapshot)
        events = pilot.read_events(snapshot)
        known = pilot.records(events)
        daily = [e["record"]["payload"] for e in events if e["disposition"] == "received"
                 and e["record"]["kind"] == "daily"]
        if not daily:
            raise ValueError("daily_missing")
        report = daily[-1]
        if (report["coverage"] != {"expected_claims": 6, "observed_claims": 6, "formal_forecasts": 0}
                or [r["claim_id"] for r in report["checks"]] != CLAIMS
                or report["report_status"] != "missing_inputs" or report["timezone"] != "Asia/Taipei"
                or date.fromisoformat(report["as_of_date"]).isoformat() != report["as_of_date"]):
            raise ValueError("daily_coverage_mismatch")
        checks = [{"claim_id": r["claim_id"], "status": r["status"], "summary": STATUS[r["status"]]}
                  for r in report["checks"]]
        blindspots = []
        for identifier, (summary, next_action) in BLINDSPOTS.items():
            obj = known.get(identifier)
            if obj is None or obj["kind"] != "blindspot":
                raise ValueError("blindspot_missing")
            affected = obj["payload"]["affected_claims"]
            if len(affected) != len(set(affected)) or set(affected) - set(CLAIMS):
                raise ValueError("blindspot_claim_ids")
            if obj["payload"]["status"] not in ("missing_inputs", "independently_verified_missing"):
                raise ValueError("blindspot_status")
            if identifier == "B-P4-FG":
                diagnostics = [r for r in known.values() if r["kind"] == "reconciliation"
                               and r["payload"].get("status") == "historical_F_diagnostic_matches"]
                if not diagnostics:
                    summary = "P4 F/G 輸入與原生核對仍缺件，未證今日正式結果。"
            if identifier == "B-P4-G-SOURCE-EXPIRY" and obj["payload"]["status"] != "independently_verified_missing":
                raise ValueError("source_expiry_not_verified")
            blindspots.append({"id": identifier, "affected_claims": affected,
                               "summary": summary, "next_action": next_action})
        projection = {"schema": "rs.pilot-projection/v1", "id": PACKAGE, "version": VERSION,
                      "channel": "candidate", "source_commit_sha": commit,
                      "source_tag": "portable-src/" + SOURCE_VERSION + "-candidate",
                      "topic": public["topic"], "claims": public["records"],
                      "ledger_summary": {"as_of_date": report["as_of_date"], "timezone": "Asia/Taipei",
                                         "report_status": report["report_status"], "checks": checks,
                                         "formal_forecasts": 0, "last_successful_full_run_at": None},
                      "blindspots": blindspots, "checkpoint_schema": SCHEMA,
                      "next_step": "先讀前三筆摘要並列缺件，停下交 checkpoint；另一端接讀後三筆。",
                      "not_proven": NOT_PROVEN}
        # 不轉送 blindspot.reason/correction.reason 或任意來件自由文字。
        generated = build.git(repo, "show", "-s", "--format=%cI", commit).decode().strip()
        source_hashes = [{"path": p, "sha256": build.sha(build.read_source(repo, commit, p))}
                         for p in CODE + sources]
    checkpoint = template(projection)
    instructions = ("# 主題 A 小投影\n\n兩網站都上傳本檔；candidate 只供歷史缺件與接手試點。\n"
                    "只讀本檔，不讀網站、其他聊天、記憶或自行搜尋。公開來源網址只供定位，這輪不要開啟。\n"
                    "先報版本、來源 commit、六個 ID 和第一、第四筆公開問題，漏讀就停止。\n"
                    "只用摘要列缺件，不補數字、不判正式預測、不改研究規則。已查代表已讀本投影摘要，並非已核官方原件。\n"
                    "前三筆完成後停下，照範本交一個 JSON；替換所有 REPLACE 欄位，不加其他欄。\n"
                    "接手端只收本檔與經收件、已提交的 checkpoint 及其 state-receipt；版本有別就停。\n"
                    "父 checkpoint 的 findings 原樣保留並追加未查項；若需更正先停，另留更正紀錄，不能清掉原缺件。\n"
                    "平台、模型或用量無原生資料就保留 unknown；不要推算 tokens 或金額。\n\n")
    knowledge = (instructions + "## 唯讀資料\n\n```json\n" + intake.encoded(projection).decode()
                 + "```\n\n## checkpoint 範本\n\n```json\n" + intake.encoded(checkpoint).decode() + "```\n").encode()
    payload = {"projection.json": intake.encoded(projection), "pilot.md": knowledge,
               "checkpoint-template.json": intake.encoded(checkpoint)}
    for path, raw in payload.items():
        build.check_text(path, raw)
        if intake.scan(raw.decode()):
            raise ValueError("projection_sensitive_pattern")
    manifest = {"schema": "rs.pilot-manifest/v1", "package_id": PACKAGE, "package_version": VERSION,
                "source_commit_sha": commit, "source_tag": projection["source_tag"],
                "source_tag_object_sha": build.git(repo, "rev-parse", "refs/tags/" + projection["source_tag"]).decode().strip(),
                "generated_at": generated, "source_files": source_hashes,
                "files": [{"path": p, "bytes": len(d), "sha256": build.sha(d)} for p, d in sorted(payload.items())]}
    package = build.archive({**payload, "manifest.json": intake.encoded(manifest)})
    receipt = {"schema": "rs.pilot-release/v1", "package_id": PACKAGE, "package_version": VERSION,
               "source_commit_sha": commit, "source_tag": manifest["source_tag"],
               "source_tag_object_sha": manifest["source_tag_object_sha"], "release_channel": "candidate",
               "package_sha256": build.sha(package), "manifest_sha256": intake.fingerprint(manifest),
               "projection_sha256": intake.fingerprint(projection), "platform_payloads_identical": True,
               "upload_file": "payload/pilot.md", "scan": "known-patterns-passed",
               "not_proven": NOT_PROVEN}
    return {**{"payload/" + p: d for p, d in payload.items()}, "payload/manifest.json": intake.encoded(manifest),
            "package.zip": package, "release-receipt.json": intake.encoded(receipt)}


def check_published_source(repo, receipt):
    version = receipt["package_version"]
    commit, tag_object = PUBLISHED_SOURCES[version]
    tag = f"portable-src/pilot-a-{version}-candidate"
    ref = f"refs/tags/{tag}"
    if (receipt["source_commit_sha"], receipt["source_tag"], receipt["source_tag_object_sha"]) != (commit, tag, tag_object):
        raise ValueError("published_source_mismatch")
    try:
        if (build.git(repo, "cat-file", "-t", ref).strip() != b"tag"
                or build.git(repo, "rev-parse", ref).decode().strip() != tag_object
                or build.source_commit(repo, ref) != commit):
            raise ValueError("published_source_mismatch")
    except subprocess.CalledProcessError:
        raise ValueError("published_source_tag_missing") from None
    try:
        build.git(repo, "merge-base", "--is-ancestor", commit, HISTORICAL_MAINLINE)
    except subprocess.CalledProcessError:
        raise ValueError(f"published_source_not_on_historical_mainline: {HISTORICAL_MAINLINE}") from None
    return commit


def assemble_pinned(repo, revision):
    return _rebuild_from_source(repo, build.check_source(repo, revision, SOURCE_VERSION))


def _rebuild_from_source(repo, commit):
    """工作樹程式已前進（例如收件端新增平台值）時，改用來源 commit 內固定的 builder 重建。

    與 build.verify_delivery 載入歷史 builder 同一作法：先過來源 tag／主線 gate，只從該 Git commit 的
    普通檔案取四個 builder 檔，暫時換掉已載入模組，用完還原；不執行來件或交付物提供的程式。
    """
    names = ("build", "intake", "pilot", "pilot_projection")
    with tempfile.TemporaryDirectory() as tmp:
        base = Path(tmp)
        for path in CODE + [build.PREFIX + "legacy-sources.json"]:  # build.py 匯入時讀同目錄這份固定索引
            target = base / path
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(build.read_source(repo, commit, path))
        folder = str(base / build.PREFIX.rstrip("/"))
        saved = {name: sys.modules.pop(name, None) for name in names}
        sys.path.insert(0, folder)
        try:
            return importlib.import_module("pilot_projection").assemble(repo, commit)
        finally:
            sys.path.remove(folder)
            for name in names:
                sys.modules.pop(name, None)
                if saved[name] is not None:
                    sys.modules[name] = saved[name]


def builder_drifted(repo, commit):
    return any(build.read_source(repo, commit, path) != (ROOT / path).read_bytes() for path in CODE)


def verify(directory, repo=ROOT):
    directory = Path(directory)
    if directory.is_symlink() or any(p.is_symlink() for p in directory.rglob("*")):
        raise ValueError("release_symlink")
    receipt = json.loads((directory / "release-receipt.json").read_bytes())
    version = receipt["package_version"]
    if receipt["package_id"] != PACKAGE or (version != VERSION and version not in PUBLISHED_SOURCES):
        raise ValueError("release_version")
    if version in PUBLISHED_SOURCES:
        # 舊包保留原主線檢查；不另外要求該來源已進現在的 main。
        expected = _rebuild_from_source(repo, check_published_source(repo, receipt))
    else:
        commit = build.check_source(repo, receipt["source_commit_sha"], SOURCE_VERSION)
        expected = (_rebuild_from_source if builder_drifted(repo, commit) else assemble)(repo, commit)
    if {p.relative_to(directory).as_posix() for p in directory.rglob("*") if p.is_file()} != set(expected):
        raise ValueError("release_files")
    if any((directory / p).read_bytes() != raw for p, raw in expected.items()):
        raise ValueError("release_bytes")
    return receipt


def checkpoint_errors(data):
    keys = ("schema checkpoint_id run_id origin platform model_display direction state parent_checkpoint_id "
            "projection read_ids unread_ids findings next_step usage human_interventions")
    if not pilot.exact(data, keys) or data["schema"] != SCHEMA:
        return ["checkpoint_fields"]
    if (not all(intake.matches(intake.ID, data[k]) and not data[k].startswith("REPLACE")
                for k in ("checkpoint_id", "run_id"))
            or data["origin"] not in ("platform-self-report", "local-example")
            or data["platform"] not in ("unknown", "claude.ai", "ChatGPT")
            or not intake.is_text(data["model_display"])
            or data["direction"] not in ("claude-to-chatgpt", "chatgpt-to-claude")
            or data["state"] not in ("paused", "complete")
            or not (data["parent_checkpoint_id"] is None or intake.matches(intake.ID, data["parent_checkpoint_id"]))):
        return ["checkpoint_metadata"]
    p = data["projection"]
    if (not pilot.exact(p, "id version sha256 source_commit_sha") or p["id"] != PACKAGE
            or p["version"] != VERSION or not intake.matches(intake.SHA, p["sha256"])
            or not intake.matches(intake.COMMIT, p["source_commit_sha"])):
        return ["checkpoint_projection"]
    read, unread = data["read_ids"], data["unread_ids"]
    if (not all(isinstance(v, list) and all(isinstance(x, str) for x in v) for v in (read, unread))
            or len(set(read + unread)) != 6 or len(read + unread) != 6 or set(read + unread) != set(CLAIMS)
            or not read or (data["state"] == "complete") != (not unread)):
        return ["checkpoint_coverage"]
    next_step = data["next_step"]
    if unread and (not pilot.exact(next_step, "claim_id action") or next_step["claim_id"] not in unread
                   or next_step["action"] != "read-summary-and-list-missing-evidence"):
        return ["checkpoint_next_step"]
    if not unread and next_step is not None:
        return ["checkpoint_next_step"]
    findings = data["findings"]
    if (not isinstance(findings, list) or len(findings) != len(read)
            or any(not pilot.exact(x, "claim_id observation limitation")
                   or not all(intake.is_text(x[k]) and "REPLACE" not in x[k] for k in x) for x in findings)
            or {x["claim_id"] for x in findings} != set(read)):
        return ["checkpoint_findings"]
    u = data["usage"]
    if (not pilot.exact(u, "elapsed_minutes tokens cost source")
            or not (u["elapsed_minutes"] is None or type(u["elapsed_minutes"]) in (int, float) and 0 <= u["elapsed_minutes"] <= 1e7)
            or not (u["tokens"] == "unknown" or type(u["tokens"]) is int and u["tokens"] >= 0)
            or not intake.is_text(u["cost"]) or not intake.is_text(u["source"])
            or not intake.string_list(data["human_interventions"])):
        return ["checkpoint_usage"]
    try:
        build.check_text("checkpoint", intake.encoded(data))
    except ValueError:
        return ["checkpoint_export_boundary"]
    return []


def release_match(repo, data):
    directory = repo / AREA / "releases" / (VERSION + "-candidate")
    receipt = verify(directory, repo)
    p = data["projection"]
    if (p["sha256"], p["source_commit_sha"]) != (receipt["projection_sha256"], receipt["source_commit_sha"]):
        return ["checkpoint_release_mismatch"], None
    return [], {k: receipt[k] for k in ("package_id", "package_version", "source_commit_sha",
                                        "package_sha256", "release_channel", "projection_sha256")}


def parent_errors(repo, data):
    parent = data["parent_checkpoint_id"]
    if data["state"] == "paused":
        return [] if parent is None else ["checkpoint_paused_parent"]
    if parent is None or parent == data["checkpoint_id"]:
        return ["checkpoint_parent_required"]
    prefix = AREA + "handoffs/" + parent + "/"
    try:
        commit = build.source_commit(repo, "HEAD")
        previous = json.loads(build.read_source(repo, commit, prefix + "checkpoint.json"))
        state = json.loads(build.read_source(repo, commit, prefix + "state-receipt.json"))
        if (checkpoint_errors(previous) or previous["state"] != "paused"
                or state["checkpoint_sha256"] != intake.fingerprint(previous)
                or data["projection"] != previous["projection"] or data["direction"] != previous["direction"]
                or data["run_id"] != previous["run_id"] or data["origin"] != previous["origin"]
                or not set(previous["read_ids"]).issubset(data["read_ids"])
                or previous["next_step"]["claim_id"] not in data["read_ids"]):
            return ["checkpoint_parent_mismatch"]
        current_findings = {row["claim_id"]: row for row in data["findings"]}
        if any(current_findings.get(row["claim_id"]) != row for row in previous["findings"]):
            return ["checkpoint_parent_findings_changed"]
    except (OSError, ValueError, KeyError, TypeError, subprocess.CalledProcessError):
        return ["checkpoint_parent_not_committed"]
    return []


def export_state(receipt_id, repo=ROOT):
    """人工核對後呼叫；輸出是收件的可提交投影，原 bytes 仍留私密區。"""
    if not intake.matches(r"r-[a-f0-9]{32}", receipt_id):
        raise ValueError("receipt_id")
    with intake.locked_store(repo) as store:
        directory = store / receipt_id
        raw = (directory / "original.bin").read_bytes()
        receipt = json.loads((directory / "receipt.json").read_bytes())
        if (receipt["disposition"] not in ("received", "duplicate") or receipt.get("input_schema") != SCHEMA
                or build.sha(raw) != receipt["original_sha256"]):
            raise ValueError("checkpoint_not_received")
        data, strings = intake.parse_feedback(raw)
        if intake.scan(raw.decode()) or intake.scan("\n".join(strings)) or checkpoint_errors(data):
            raise ValueError("checkpoint_export_rejected")
        errors, _ = release_match(repo, data)
        if errors:
            raise ValueError("checkpoint_release_mismatch")
        state = {"schema": "rs.pilot-state-receipt/v1", "checkpoint_id": data["checkpoint_id"],
                 "receipt_id": receipt_id, "checkpoint_sha256": intake.fingerprint(data),
                 "original_sha256": receipt["original_sha256"], "received_at": receipt["received_at"],
                 "origin": data["origin"], "platform_identity": "unverified-self-report",
                 "projection": data["projection"], "research_adoption": False,
                 "not_proven": ["平台真載入", "內容正確", "已提交狀態；須由包外 Git commit 證明"]}
        if receipt.get("platform_identity") == "cli-proxy-run":
            # 官方 CLI 代跑：明標，不得讀成網頁版 claude.ai／ChatGPT 的真載入或本人操作。
            state["platform_identity"] = "cli-proxy-run"
            state["platform"] = receipt["actual_platform"]
            state["not_proven"].append("非網頁版 claude.ai／ChatGPT；網頁平台載入與接手另證")
        destination = repo / AREA / "handoffs" / data["checkpoint_id"]
        build.write_delivery({"checkpoint.json": intake.encoded(data), "state-receipt.json": intake.encoded(state)}, destination)
        return {"checkpoint_id": data["checkpoint_id"], "checkpoint_sha256": state["checkpoint_sha256"],
                "status": "exported-awaiting-human-review-and-git-commit", "origin": data["origin"]}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    make = sub.add_parser("build")
    make.add_argument("--source-commit", required=True)
    make.add_argument("--output", type=Path, required=True)
    check = sub.add_parser("verify")
    check.add_argument("--output", type=Path, required=True)
    export = sub.add_parser("export-state")
    export.add_argument("--receipt-id", required=True)
    args = parser.parse_args()
    try:
        if args.command == "build":
            delivery = assemble(ROOT, args.source_commit)
            build.write_delivery(delivery, args.output)
            result = json.loads(delivery["release-receipt.json"])
        elif args.command == "verify":
            result = verify(args.output)
        else:
            result = export_state(args.receipt_id)
        print(json.dumps(result, ensure_ascii=False))
        return 0
    except (OSError, ValueError, KeyError, TypeError, subprocess.CalledProcessError):
        print("小投影操作失敗：來源、白名單、收據或版本未通過；不顯示來件。", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
