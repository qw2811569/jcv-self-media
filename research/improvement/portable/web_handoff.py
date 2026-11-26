#!/usr/bin/env python3
"""RS-57 網頁核件候選。只讀寫沙箱本地檔案，連接器另由聊天端操作。"""

import argparse
import base64
from datetime import datetime, timezone
import io
import json
from pathlib import Path
import re
import sys
import uuid
import zipfile

import build
import intake
import pilot
import pilot_autorun
import pilot_projection as projection


CANDIDATE = "rs57-web-inbox-0.1.0-candidate"
RELEASE = Path(projection.AREA) / "releases" / (projection.VERSION + "-candidate")
PAIR = ("checkpoint.json", "state-receipt.json")
STATE_SCHEMA = "rs.pilot-state-receipt/v1"
PLATFORM = {"claude": "claude.ai", "openai": "ChatGPT"}
RUN_ID = r"rs57-[a-f0-9]{32}"
CHUNK = 960
MAX_HANDOFF = 65536
A03 = projection.CLAIMS[2]


def require(condition, code):
    if not condition:
        raise ValueError(code)


def decoded(raw):
    require(len(raw) <= intake.MAX_PARSE_BYTES and raw.lstrip().startswith(b"{"),
            "json_input_expected")
    # 原 intake 的唯一 key、深度、非有限數及自由文字檢查。
    value, strings = intake.parse_feedback(raw)
    require(not intake.scan(raw.decode()) and not intake.scan("\n".join(strings)), "sensitive_pattern")
    return value


def load_release(root=build.ROOT):
    folder = root / RELEASE
    receipt_raw = (folder / "release-receipt.json").read_bytes()
    receipt = decoded(receipt_raw)
    package = (folder / "package.zip").read_bytes()
    require((receipt["schema"], receipt["package_id"], receipt["package_version"], receipt["release_channel"])
            == ("rs.pilot-release/v1", projection.PACKAGE, projection.VERSION, "candidate"), "release_version")
    require(build.sha(package) == receipt["package_sha256"], "release_package_sha256")
    with zipfile.ZipFile(io.BytesIO(package)) as archive:
        manifest_raw = archive.read("manifest.json")
        require(build.sha(manifest_raw) == receipt["manifest_sha256"], "release_manifest_sha256")
        manifest = decoded(manifest_raw)
        for key in ("package_id", "package_version", "source_commit_sha", "source_tag", "source_tag_object_sha"):
            require(receipt[key] == manifest[key], "release_source_mismatch")
        expected_files = {"projection.json", "pilot.md", "checkpoint-template.json"}
        require(len(manifest["files"]) == len(expected_files)
                and {f["path"] for f in manifest["files"]} == expected_files
                and set(archive.namelist()) == expected_files | {"manifest.json"}
                and len(archive.namelist()) == len(expected_files) + 1, "release_files")
        files = {}
        for item in manifest["files"]:
            raw = archive.read(item["path"])
            require((len(raw), build.sha(raw)) == (item["bytes"], item["sha256"]), "release_attachment_sha256")
            files[item["path"]] = raw
    summary = decoded(files["projection.json"])
    stamp = decoded(files["checkpoint-template.json"])["projection"]
    require(stamp == {"id": summary["id"], "version": summary["version"], "sha256": intake.fingerprint(summary),
                      "source_commit_sha": summary["source_commit_sha"]}
            and (stamp["id"], stamp["version"], stamp["sha256"], stamp["source_commit_sha"])
            == (receipt["package_id"], receipt["package_version"], receipt["projection_sha256"],
                receipt["source_commit_sha"]), "checkpoint_release_mismatch")
    require([row["id"] for row in summary["claims"]] == projection.CLAIMS, "release_coverage")
    ledger = {row["claim_id"]: row for row in summary["ledger_summary"]["checks"]}
    require(ledger[A03]["status"] == "calculation_matches", "release_a03_source")
    gaps = {row["id"]: row for row in summary["blindspots"]}
    a03 = {"claim_id": A03, "observation": ledger[A03]["summary"],
           "limitation": "B-OFFICIAL-REV " + gaps["B-OFFICIAL-REV"]["summary"]}
    return {"stamp": stamp, "pilot_bytes": files["pilot.md"], "gaps": gaps, "a03": a03,
            "release_sha256": build.sha(receipt_raw), "package_sha256": build.sha(package)}


def validate_checkpoint(data, release, step, actual, parent=None):
    errors = projection.checkpoint_errors(data)
    require(not errors, errors[0] if errors else "")
    require(data["projection"] == release["stamp"], "checkpoint_release_mismatch")
    origin_platform = data["platform"]
    require(origin_platform in ("unknown", actual), "supplement_platform_conflict")
    require(intake.PLATFORM_FAMILY.get(actual) == step["side"], "checkpoint_direction_platform_conflict")
    actual_step = next(s for s in pilot_autorun.STEPS
                       if (s["direction"], s["state"]) == (data["direction"], data["state"]))
    require(intake.PLATFORM_FAMILY.get(actual) == actual_step["side"], "checkpoint_direction_platform_conflict")
    error = pilot_autorun.contract_error(step, data, parent["checkpoint_id"] if parent else None, set())
    require(not error, "step_contract_mismatch")
    require(bool(parent) == step["parent"], "checkpoint_parent_required")
    claims = projection.CLAIMS if step["parent"] else projection.CLAIMS[:3]
    require(data["read_ids"] == claims and data["unread_ids"] == projection.CLAIMS[len(claims):],
            "checkpoint_coverage")
    require([r["claim_id"] for r in data["findings"]] == claims, "checkpoint_findings_order")
    if parent:
        require(all(data[k] == parent[k] for k in ("run_id", "projection", "direction", "origin"))
                and data["checkpoint_id"] != parent["checkpoint_id"], "checkpoint_parent_mismatch")
        require(data["findings"][:3] == parent["findings"], "checkpoint_parent_findings_changed")
    else:
        require(data["parent_checkpoint_id"] is None, "checkpoint_paused_parent")
        require(data["next_step"]["claim_id"] == projection.CLAIMS[3], "checkpoint_next_step")

    for row in data["findings"]:
        code, sep, text = row["limitation"].partition(" ")
        gap = release["gaps"].get(code)
        require(sep and bool(text) and text == text.lstrip() and gap
                and row["claim_id"] in gap["affected_claims"], "checkpoint_gap_code:" + row["claim_id"])


def validate_a03(data, release, *, historical=False):
    row = data["findings"][2]
    # 舊回件可用當時已核對的算術表述。網站出件仍固定使用同版帳本原句。
    historical_wording = historical and (
        row["observation"], row["limitation"]
    ) == ("摘要記載固定輸入的算術核對結果符合。",
          "B-OFFICIAL-REV 缺官方營收原表與首次可用時間，固定輸入值仍待原件核實。")
    require(row == release["a03"] or historical_wording, "a03_attachment_attribution")


def validate_pair(files, release, step, actual, parent=None, *, historical=False):
    checkpoint, state = (decoded(files[name]) for name in PAIR)
    fields = ("schema checkpoint_id receipt_id checkpoint_sha256 original_sha256 received_at origin "
              "platform_identity projection research_adoption not_proven")
    if historical and isinstance(state, dict) and state.get("platform_identity") == "cli-proxy-run":
        fields += " platform"
        require(state.get("platform") == actual, "state_receipt_platform")
    require(pilot.exact(state, fields) and state["schema"] == STATE_SCHEMA, "state_receipt_fields")
    require(state["platform_identity"] in (("cli-proxy-run", "unverified-self-report") if historical
                                           else ("unverified-self-report",))
            and state["research_adoption"] is False and intake.string_list(state["not_proven"])
            and bool(state["not_proven"]) and intake.timestamp(state["received_at"])
            and intake.matches(r"r-[a-f0-9]{32}", state["receipt_id"])
            and intake.matches(intake.SHA, state["original_sha256"]), "state_receipt_metadata")
    validate_checkpoint(checkpoint, release, step, actual, parent)
    require(state["checkpoint_sha256"] == intake.fingerprint(checkpoint)
            and all(state[key] == checkpoint[key] for key in ("checkpoint_id", "projection", "origin")),
            "state_receipt_checkpoint_mismatch")
    if not historical:
        validate_a03(checkpoint, release)
        require(checkpoint["platform"] == actual and state["original_sha256"] == build.sha(files[PAIR[0]])
                and intake.encoded(checkpoint) == files[PAIR[0]] and intake.encoded(state) == files[PAIR[1]],
                "state_receipt_not_candidate_bytes")
    return checkpoint, state


def attachment_hashes(files):
    return {name: build.sha(raw) for name, raw in files.items()}


def transport(files, parent_witness, release):
    envelope = {"candidate": CANDIDATE, "files": {name: raw.decode() for name, raw in files.items()},
                "attachments": attachment_hashes(files), "parent": parent_witness,
                "release_receipt_sha256": release["release_sha256"]}
    raw = intake.encoded(envelope)
    payload = base64.b64encode(raw).decode()
    chunks = [payload[start:start + CHUNK] for start in range(0, len(payload), CHUNK)]
    header = f"RS57-INBOX {build.sha(raw)} {len(chunks)}"
    lines = [header, *(f"RS57-DATA {i:03d} {part}" for i, part in enumerate(chunks, 1)), "RS57-END"]
    result = ("\n".join(lines) + "\n").encode("ascii")
    require(len(result) <= MAX_HANDOFF, "handoff_size")
    return result


def unpack(raw, release):
    # 允許連接器加外層標記或空行，資料每行須由原文逐字傳入。
    require(len(raw) <= MAX_HANDOFF, "handoff_size")
    lines = [line.strip() for line in raw.decode("utf-8").splitlines() if line.strip().startswith("RS57-")]
    require(len(lines) >= 3, "handoff_missing")
    header = re.fullmatch(r"RS57-INBOX ([a-f0-9]{64}) ([1-9][0-9]?)", lines[0])
    require(header and len(lines) == int(header[2]) + 2 and lines[-1] == "RS57-END", "handoff_header")
    parts = []
    for i, line in enumerate(lines[1:-1], 1):
        part = re.fullmatch(rf"RS57-DATA {i:03d} ([A-Za-z0-9+/=]{{1,{CHUNK}}})", line)
        require(part, "handoff_chunk_sequence")
        parts.append(part[1])
    body = base64.b64decode("".join(parts), validate=True)
    require(build.sha(body) == header[1], "handoff_sha256")
    # 附件原字串會由 validate_pair 各自檢查。
    envelope = json.loads(body, object_pairs_hook=intake.unique_object)
    require(pilot.exact(envelope, "candidate files attachments parent release_receipt_sha256")
            and envelope["candidate"] == CANDIDATE
            and envelope["release_receipt_sha256"] == release["release_sha256"]
            and isinstance(envelope["files"], dict) and set(envelope["files"]) == set(PAIR)
            and all(isinstance(v, str) for v in envelope["files"].values()), "handoff_candidate_version_or_files")
    files = {name: raw.encode() for name, raw in envelope["files"].items()}
    require(envelope["attachments"] == attachment_hashes(files), "handoff_attachment_sha256")
    return files, envelope["parent"], header[1]


def verify_slot(raw, release, step, run_id, parent=None, *, exact_file=False):
    files, parent_witness, digest = unpack(raw, release)
    require(parent_witness == (parent["witness"] if parent else None), "handoff_parent_fingerprints")
    checkpoint, state = validate_pair(files, release, step, PLATFORM[step["side"]],
                                      parent["checkpoint"] if parent else None)
    require(checkpoint["run_id"] == run_id and checkpoint["checkpoint_id"] == run_id + "-" + step["state"]
            and checkpoint["origin"] == "platform-self-report", "handoff_wrong_run")
    if exact_file:
        require(raw == transport(files, parent_witness, release), "handoff_original_bytes_mismatch")
    witness = {"checkpoint_id": checkpoint["checkpoint_id"], "checkpoint_sha256": state["checkpoint_sha256"],
               "delivery_sha256": digest, "attachments": attachment_hashes(files)}
    return {"checkpoint": checkpoint, "state": state, "witness": witness}


def make_delivery(release, step, run_id, findings, parent):
    checkpoint = projection.template(
        {"id": projection.PACKAGE, "source_commit_sha": release["stamp"]["source_commit_sha"]},
        direction=step["direction"])
    checkpoint.update(run_id=run_id, checkpoint_id=run_id + "-" + step["state"],
                      projection=release["stamp"], state=step["state"], platform=PLATFORM[step["side"]],
                      findings=(parent["checkpoint"]["findings"] if parent else []) + findings)
    if parent:
        checkpoint.update(parent_checkpoint_id=parent["checkpoint"]["checkpoint_id"],
                          read_ids=projection.CLAIMS, unread_ids=[], next_step=None)
    validate_checkpoint(checkpoint, release, step, checkpoint["platform"], parent["checkpoint"] if parent else None)
    validate_a03(checkpoint, release)
    raw = intake.encoded(checkpoint)
    state = {"schema": STATE_SCHEMA, "checkpoint_id": checkpoint["checkpoint_id"],
             "receipt_id": "r-" + uuid.uuid4().hex, "checkpoint_sha256": build.sha(raw),
             "original_sha256": build.sha(raw), "received_at": datetime.now(timezone.utc).isoformat(),
             "origin": checkpoint["origin"], "platform_identity": "unverified-self-report",
             "projection": checkpoint["projection"], "research_adoption": False,
             "not_proven": ["平台與模型身分", "官方原件、內容核實及正式採用", "本件是否已寫入共用收件匣"]}
    files = dict(zip(PAIR, (raw, intake.encoded(state))))
    files["handoff.txt"] = transport(files, parent["witness"] if parent else None, release)
    return files


def run(args):
    release = load_release()
    step = pilot_autorun.STEPS[args.step - 1]
    require(args.platform == PLATFORM[step["side"]], "checkpoint_direction_platform_conflict")
    require(intake.matches(RUN_ID, args.run_id), "handoff_run_id")
    require(bool(args.parent) == step["parent"], "checkpoint_parent_required" if step["parent"] else "checkpoint_paused_parent")
    require(intake.matches(intake.SHA, args.parent_expect) if args.parent else args.parent_expect is None,
            "parent_fingerprint_required" if args.parent else "checkpoint_paused_parent")
    parent = verify_slot(args.parent.read_bytes(), release, pilot_autorun.STEPS[args.step - 2],
                         args.run_id) if args.parent else None
    if parent:
        require(parent["witness"]["delivery_sha256"] == args.parent_expect, "handoff_parent_readback_mismatch")
    if args.command == "inspect":
        build.write_delivery({"pilot.md": release["pilot_bytes"]}, args.out)
        return {"status": "inspected", "candidate": CANDIDATE,
                "new_claim_ids": projection.CLAIMS[3:] if parent else projection.CLAIMS[:3],
                "a03": None if parent else release["a03"], "parent": parent["witness"] if parent else None,
                "pilot_sha256": build.sha(release["pilot_bytes"]), "projection": release["stamp"]}
    prior_path = args.original if args.command == "resend" else args.prior
    prior = verify_slot(prior_path.read_bytes(), release, step, args.run_id, parent,
                        exact_file=args.command == "resend") if prior_path else None
    if prior:
        require(prior["witness"]["delivery_sha256"] == args.expect, "handoff_readback_mismatch")
    draft = decoded(args.findings.read_bytes()) if args.findings else None
    if args.findings:
        require(pilot.exact(draft, "findings") and isinstance(draft["findings"], list),
                "checkpoint_findings_list")
    findings = draft["findings"] if args.findings else None
    if findings is not None:
        files = make_delivery(release, step, args.run_id, findings, parent)
        result = verify_slot(files["handoff.txt"], release, step, args.run_id, parent)
        if prior:
            require(result["checkpoint"] == prior["checkpoint"], "same_id_different_content_or_repeated_item_id")
    else:
        require(prior is not None, "checkpoint_findings_required")
    if prior:
        result = prior
        status = "resend_verified" if args.command == "resend" else "duplicate"
    else:
        require(args.out is not None, "new_output_directory_required")
        build.write_delivery(files, args.out)
        status = "prepared"
    return {"status": status, "candidate": CANDIDATE,
            "step": step["n"], "run_id": args.run_id, "platform": args.platform,
            "projection": release["stamp"], "pilot_sha256": build.sha(release["pilot_bytes"]),
            "package_sha256": release["package_sha256"], "release_receipt_sha256": release["release_sha256"],
            "read_ids": result["checkpoint"]["read_ids"], "unread_ids": result["checkpoint"]["unread_ids"],
            "parent": parent["witness"] if parent else None, "output": result["witness"],
            "research_adoption": False}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=("inspect", "prepare", "resend"))
    parser.add_argument("--step", type=int, choices=range(1, 5), required=True)
    parser.add_argument("--platform", choices=intake.WEB_PLATFORMS, required=True)
    parser.add_argument("--run-id", required=True)
    for option in ("parent", "prior", "original", "findings", "out"):
        parser.add_argument("--" + option, type=Path)
    parser.add_argument("--parent-expect")
    parser.add_argument("--expect")
    args = parser.parse_args()
    try:
        if args.command == "inspect":
            require(args.out is not None and not (args.prior or args.findings or args.expect), "inspect_arguments")
        if args.command == "resend":
            require(args.original is not None and not (args.prior or args.findings or args.out),
                    "resend_original_required_without_draft_or_output")
        else:
            require(args.original is None, "original_only_for_resend")
        fingerprint_required = bool(args.prior or args.original)
        require(intake.matches(intake.SHA, args.expect) if fingerprint_required else args.expect is None,
                "readback_fingerprint_required" if fingerprint_required else "readback_arguments")
        print(intake.encoded(run(args)).decode(), end="")
    except ValueError as exc:
        # 錯誤輸出只留穩定代碼，來件文字與本機路徑保留在原處。
        code = str(exc)
        print(json.dumps({"status": "blocked",
                          "reason": code if re.fullmatch(r"[a-z0-9_]+(?::RS24-A-0[1-6])?", code)
                          else "invalid_input_or_output"}), file=sys.stderr)
        return 2
    except (OSError, KeyError, TypeError, OverflowError, RecursionError, zipfile.BadZipFile):
        print('{"status":"blocked","reason":"missing_or_invalid_input_or_output"}', file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
