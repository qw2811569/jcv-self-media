#!/usr/bin/env python3
"""教訓→模式→固定檢查的追溯登記檢查（RS-46）。

`lesson-loops.json` 每一筆是一條教訓的閉環：教訓原文與真實出處、獨立核實、本人裁示、
三處同步（authority＝pattern 文字一處、固定檢查、負件），以及還沒同步的缺口。
程序本身寫在 research/docs/harness-evolution/lesson-to-check-loop.md。

本工具只讀、離線、標準庫：
- check：登記檔格式、每個路徑與定位字串真的在 repo 裡、負件真的登記在 NEGATIVES、
  沒有本人裁示的教訓不能掛固定檢查、可選教訓配額（每領域 ≤10）。
- show：印出一條教訓從出處到檢查與負件的鏈；加 --live 會實際執行負件與 repo 真資料重跑。
不改 frames.py／intake.py／任何規則；不自己升級教訓。
"""

import argparse
from collections import Counter
import glob
import json
from pathlib import Path, PurePosixPath
import re
import sys

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
REGISTRY = HERE / "lesson-loops.json"
SCHEMA = "rs.lesson-loop/v1"

KINDS = {"gate_blind_spot", "rule_without_gate", "optional_to_mandatory"}
STAGES = {"candidate", "verified", "awaiting_owner", "approved", "partially_synced", "synced", "rejected"}
RULINGS = {"not_required", "pending", "approved", "rejected"}
CHECK_STATUS = {"done", "partial", "pending"}
LOOP_KEYS = {"id", "title", "kind", "domain", "stage", "lesson", "independent_check", "owner_ruling",
             "authority", "checks", "negatives", "live_cases", "references", "sync_gaps", "proposal"}
PROPOSAL_KEYS = {"target", "negative", "would_block", "may_misblock"}
LOOP_ID = re.compile(r"LL-\d{3}")
# 本人裁示紀錄只收 Herdr 任務 ID（如 RS-46）或本 repo 的 PR 連結；「TBD」這類字串不算裁示。
RULING_REF = re.compile(r"[A-Z]{2,5}-\d+|https://github\.com/qw2811569/jcv-self-media/pull/\d+")
ACTIVE_LESSON = {"trial", "active"}


def text(value):
    return isinstance(value, str) and value.strip() != ""


def text_list(value):
    return isinstance(value, list) and all(text(v) for v in value)


def repo_file(path, repo):
    """只收 repo 內的相對路徑；回傳實際檔案或 None。"""
    if not text(path):
        return None
    pure = PurePosixPath(path)
    if pure.is_absolute() or ".." in pure.parts or str(pure) != path:
        return None
    target = repo / path
    return target if target.is_file() and not target.is_symlink() else None


def anchored(ref, repo, errors, where):
    """ref＝{path, anchor}：檔案要在、定位字串要逐字出現。"""
    if not (isinstance(ref, dict) and set(ref) == {"path", "anchor"} and text(ref.get("anchor"))):
        errors.append(f"{where}.ref_format")
        return
    target = repo_file(ref["path"], repo)
    if target is None:
        errors.append(f"{where}.path_missing")
    elif ref["anchor"] not in target.read_text(encoding="utf-8"):
        errors.append(f"{where}.anchor_missing")


def check_loop(loop, repo):
    errors = []
    if not (isinstance(loop, dict) and set(loop) == LOOP_KEYS):
        return ["loop.fields"]
    lid = loop["id"]
    if not (isinstance(lid, str) and LOOP_ID.fullmatch(lid)):
        errors.append("loop.id")
    if not (text(loop["title"]) and text(loop["domain"])):
        errors.append("loop.title_or_domain")
    kind, stage = loop["kind"], loop["stage"]
    if kind not in KINDS:
        errors.append("loop.kind")
    if stage not in STAGES:
        errors.append("loop.stage")

    lesson = loop["lesson"]
    if not (isinstance(lesson, dict) and set(lesson) == {"text", "provenance"} and text(lesson["text"])
            and isinstance(lesson["provenance"], list) and lesson["provenance"]):
        errors.append("lesson.fields")
    else:
        # 教訓必須有真實出處：至少一處 repo 內可逐字找到的原紀錄。
        for ref in lesson["provenance"]:
            anchored(ref, repo, errors, "lesson.provenance")

    check = loop["independent_check"]
    if not (isinstance(check, dict) and set(check) == {"status", "note"}
            and check["status"] in CHECK_STATUS and text(check["note"])):
        errors.append("independent_check.fields")

    ruling = loop["owner_ruling"]
    if not (isinstance(ruling, dict) and set(ruling) == {"status", "ref", "note"}
            and ruling["status"] in RULINGS and text(ruling["note"])
            and (ruling["ref"] is None or isinstance(ruling["ref"], str))):
        errors.append("owner_ruling.fields")
        return sorted(set(errors))
    status = ruling["status"]

    # authority 只有一處：單一物件，不是清單。
    authority = loop["authority"]
    if isinstance(authority, list):
        errors.append("authority.not_single")
    else:
        anchored(authority, repo, errors, "authority")
    for ref in loop["references"] if isinstance(loop["references"], list) else [None]:
        anchored(ref, repo, errors, "references")
        if isinstance(ref, dict) and isinstance(authority, dict) and ref.get("path") == authority.get("path"):
            errors.append("references.is_authority")

    checks, negatives = loop["checks"], loop["negatives"]
    if not (isinstance(checks, list) and isinstance(negatives, list)):
        return sorted(set(errors + ["checks_or_negatives.format"]))
    codes = set()
    for item in checks:
        if not (isinstance(item, dict) and set(item) == {"path", "code"} and text(item["code"])):
            errors.append("checks.format")
            continue
        target = repo_file(item["path"], repo)
        if target is None:
            errors.append("checks.path_missing")
        elif not code_in_source(target, item["code"]):
            errors.append("checks.code_missing")
        codes.add(item["code"])
    for item in negatives:
        if not (isinstance(item, dict) and set(item) == {"path", "name", "expected"}
                and text(item["name"]) and text(item["expected"])):
            errors.append("negatives.format")
            continue
        target = repo_file(item["path"], repo)
        # 只認 @negative（真實歷史漏網），不認 @guard（只有規格出處）。
        if target is None:
            errors.append("negatives.path_missing")
        elif f'@negative("{item["name"]}"' not in target.read_text(encoding="utf-8"):
            errors.append("negatives.not_registered")
        if item["expected"] not in codes:
            errors.append("negatives.expected_not_a_check")

    landed = bool(checks or negatives)
    ref_ok = isinstance(ruling["ref"], str) and RULING_REF.fullmatch(ruling["ref"]) is not None
    # 落成固定檢查＝強制：要嘛本人已裁示，要嘛是既有強制規則的 gate 盲點。
    if kind != "gate_blind_spot" and status == "not_required":
        errors.append("owner_ruling.required_for_kind")
    if landed and not ((status == "approved" and ref_ok)
                       or (kind == "gate_blind_spot" and status == "not_required")):
        errors.append("landed_without_owner_ruling")
    if status == "approved" and not ref_ok:
        errors.append("owner_ruling.approved_without_ref")
    if ruling["ref"] is not None and not ref_ok:
        errors.append("owner_ruling.ref_format")
    # 核實沒做完不能落地；gate 盲點的核實＝在 repo 真資料上重跑得出來，所以要有 live_case。
    if landed and isinstance(check, dict) and check.get("status") != "done":
        errors.append("landed_without_independent_check")
    if landed and kind == "gate_blind_spot" and not loop["live_cases"]:
        errors.append("blind_spot_without_live_case")
    if status == "pending" and stage not in ("candidate", "verified", "awaiting_owner"):
        errors.append("stage.ahead_of_ruling")
    if status == "rejected" and (stage != "rejected" or landed):
        errors.append("stage.rejected_but_landed")

    gaps = loop["sync_gaps"]
    if not text_list(gaps):
        errors.append("sync_gaps.format")
    elif stage == "synced" and (gaps or not (checks and negatives)):
        errors.append("stage.synced_incomplete")
    elif stage == "partially_synced" and not (gaps and checks and negatives):
        errors.append("stage.partially_synced_inconsistent")

    proposal = loop["proposal"]
    if status == "pending":
        # 給本人的一頁決策單：教訓原文（lesson.text）、真實失敗（provenance）、會擋什麼、可能誤擋什麼。
        if not (isinstance(proposal, dict) and set(proposal) == PROPOSAL_KEYS
                and text(proposal["target"]) and text(proposal["negative"])
                and text_list(proposal["would_block"]) and proposal["would_block"]
                and text_list(proposal["may_misblock"]) and proposal["may_misblock"]):
            errors.append("decision_sheet_incomplete")
    elif proposal is not None and not (isinstance(proposal, dict) and set(proposal) == PROPOSAL_KEYS):
        errors.append("proposal.format")

    live = loop["live_cases"]
    if not isinstance(live, list) or any(
            not (isinstance(c, dict) and set(c) == {"kind", "topic_dir", "id", "code"} and c["kind"] == "ledger"
                 and text(c["id"]) and c["code"] in codes and repo_file(f'{c["topic_dir"]}/pipeline/sources.jsonl', repo))
            for c in live):
        errors.append("live_cases.format")
    return sorted(set(errors))


def code_in_source(path, code):
    """檢查代碼要出現在非註解的程式行裡（帶引號），寫在 # 註解裡不算。"""
    quoted = f'"{code}"'
    return any(quoted in line and not line.lstrip().startswith("#")
               for line in path.read_text(encoding="utf-8").splitlines())


def count_optional_lessons(pattern, repo):
    """每個發佈包各自算：trial／active 的可選教訓每領域筆數。讀不懂的檔回 None。"""
    counts = {}
    for name in sorted(glob.glob(str(repo / pattern))):
        per_domain = Counter()
        try:
            rows = [json.loads(line) for line in Path(name).read_text(encoding="utf-8").splitlines()
                    if line.strip()]
        except (OSError, ValueError):
            counts[str(Path(name).relative_to(repo))] = None
            continue
        for row in rows:
            if isinstance(row, dict) and row.get("status") in ACTIVE_LESSON:
                per_domain[str(row.get("domain"))] += 1
        counts[str(Path(name).relative_to(repo))] = dict(per_domain)
    return counts


def check_registry(data, repo=ROOT):
    """回傳 {loop_id 或 "registry": [錯誤代碼]}；空 dict 表示全過。"""
    problems = {}
    top = {"schema", "procedure", "optional_lesson_quota", "loops"}
    if not (isinstance(data, dict) and set(data) == top and data["schema"] == SCHEMA):
        return {"registry": ["registry.fields"]}
    errors = []
    if repo_file(data["procedure"], repo) is None:
        errors.append("registry.procedure_missing")
    quota = data["optional_lesson_quota"]
    if not (isinstance(quota, dict) and set(quota) == {"per_domain", "authority", "lesson_files"}
            and type(quota["per_domain"]) is int and quota["per_domain"] > 0 and text(quota["lesson_files"])):
        errors.append("quota.fields")
    else:
        anchored(quota["authority"], repo, errors, "quota.authority")
        for counts in count_optional_lessons(quota["lesson_files"], repo).values():
            if counts is None:
                errors.append("quota.lesson_file_unreadable")
            elif any(n > quota["per_domain"] for n in counts.values()):
                errors.append("quota.domain_over_limit")
    loops = data["loops"]
    if not isinstance(loops, list):
        return {"registry": errors + ["registry.loops"]}
    seen, owners = set(), {}
    for loop in loops:
        lid = loop.get("id") if isinstance(loop, dict) else None
        key = lid if isinstance(lid, str) else "(invalid-id)"
        loop_errors = check_loop(loop, repo)
        if key in seen:
            loop_errors.append("loop.duplicate_id")
        seen.add(key)
        # 一個檢查代碼只屬於一條教訓，否則同一條規則就有兩個出處。
        for item in (loop.get("checks") or []) if isinstance(loop, dict) else []:
            code = item.get("code") if isinstance(item, dict) else None
            if code in owners and owners[code] != key:
                loop_errors.append("checks.code_claimed_twice")
            owners.setdefault(code, key)
        if loop_errors:
            problems[key] = sorted(set(loop_errors))
    if errors:
        problems["registry"] = sorted(set(errors))
    return problems


def run_negative(item):
    """實際執行 test_frames 登記的負件，回傳 frames 給的代碼。"""
    sys.path.insert(0, str(HERE))
    import frames
    import test_frames
    for name, _provenance, build, _expected in test_frames.NEGATIVES:
        if name == item["name"]:
            return frames.check_item(build())["codes"]
    return None


def run_live_case(case, repo=ROOT):
    sys.path.insert(0, str(HERE))
    import frames
    report = frames.ledger_report(repo / case["topic_dir"], repo)
    for row in report["items"]:
        if row["id"] == case["id"] and row["verdict"] == "fail":
            return row["codes"]
    return []


def show(loop, live=False, repo=ROOT):
    lines = [f'{loop["id"]}｜{loop["title"]}',
             f'類型：{loop["kind"]}　階段：{loop["stage"]}　本人裁示：{loop["owner_ruling"]["status"]}',
             f'教訓：{loop["lesson"]["text"]}']
    lines += [f'  出處：{r["path"]}（「{r["anchor"]}」）' for r in loop["lesson"]["provenance"]]
    lines.append(f'獨立核實：{loop["independent_check"]["status"]}｜{loop["independent_check"]["note"]}')
    lines.append(f'① pattern 文字（authority）：{loop["authority"]["path"]}（「{loop["authority"]["anchor"]}」）')
    if not loop["checks"]:
        lines.append("② 固定檢查：無（未經本人裁示不掛）")
    for item in loop["checks"]:
        lines.append(f'② 固定檢查：{item["path"]} → {item["code"]}')
    if not loop["negatives"]:
        lines.append("③ 負件：無")
    for item in loop["negatives"]:
        line = f'③ 負件：{item["path"]}「{item["name"]}」期望 {item["expected"]}'
        if live:
            got = run_negative(item)
            line += f'｜實跑：{"擋下" if got and item["expected"] in got else "沒擋下"} {got}'
        lines.append(line)
    for case in loop["live_cases"]:
        line = f'真資料：{case["topic_dir"]} 的 {case["id"]} 期望 {case["code"]}'
        if live:
            got = run_live_case(case, repo)
            line += f'｜實跑：{"擋下" if case["code"] in got else "沒擋下"} {got}'
        lines.append(line)
    lines += [f'引用（不另定義）：{r["path"]}（「{r["anchor"]}」）' for r in loop["references"]]
    lines += [f'未同步：{gap}' for gap in loop["sync_gaps"]]
    if loop["proposal"]:
        p = loop["proposal"]
        lines.append(f'提案檢查（待本人裁示，未實作）：{p["target"]}')
        lines.append(f'提案負件：{p["negative"]}')
        lines += [f'  會擋：{v}' for v in p["would_block"]]
        lines += [f'  可能誤擋／漏擋：{v}' for v in p["may_misblock"]]
    return "\n".join(lines)


def load(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def main(argv=None):
    parser = argparse.ArgumentParser(description="教訓→模式→固定檢查的追溯登記（RS-46）。只讀、離線。")
    parser.add_argument("--registry", default=str(REGISTRY))
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("check", help="驗登記檔")
    one = sub.add_parser("show", help="印一條教訓的追溯鏈")
    one.add_argument("loop_id")
    one.add_argument("--live", action="store_true", help="實際執行負件與真資料重跑")
    sub.add_parser("list", help="列出全部教訓與階段")
    args = parser.parse_args(argv)
    try:
        data = load(args.registry)
    except (OSError, ValueError):
        print("registry_unreadable", file=sys.stderr)
        return 1
    problems = check_registry(data)
    if args.command == "check":
        print(json.dumps({"loops": len(data.get("loops", [])) if isinstance(data, dict) else 0,
                          "problems": problems, "clean": not problems}, ensure_ascii=False, indent=2))
        return 2 if problems else 0
    if problems:
        print(json.dumps({"problems": problems}, ensure_ascii=False), file=sys.stderr)
        return 2
    if args.command == "list":
        for loop in data["loops"]:
            print(f'{loop["id"]}\t{loop["stage"]}\t本人裁示={loop["owner_ruling"]["status"]}\t{loop["title"]}')
        return 0
    for loop in data["loops"]:
        if loop["id"] == args.loop_id:
            print(show(loop, args.live))
            if args.live:
                broken = [n for n in loop["negatives"] if n["expected"] not in (run_negative(n) or [])]
                broken += [c for c in loop["live_cases"] if c["code"] not in run_live_case(c)]
                return 2 if broken else 0
            return 0
    print("loop_not_found", file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main())
