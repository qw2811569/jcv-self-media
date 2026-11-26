#!/usr/bin/env python3
"""RS-45 方法卡讀回比較：新對話只給附件，看模型能否讀回必讀清單、所選卡的停止條件與一段原規則。

只比「能否被讀回」，不是研究品質或方法比較。Claude 側用 pilot_autorun 同一組 CLI 隔離旗標
（只換 system prompt）；Codex 側只印乾跑命令。計分是固定規則，不用模型判斷。
"""

import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import time

import intake
import pilot_autorun as autorun


HERE = Path(__file__).resolve().parent
OLD_DELIVERY = HERE / "releases" / "0.1.2-candidate"
MAX_RUNS = 6  # brief：Claude CLI 讀回測試總共不超過 6 次
SELECTED = ("preexisting-evidence", "reading-operations")
# 兩版 START-HERE「必讀順序」第 2～4 步都列的檔；同一份清單用在新舊兩版。
REQUIRED = ("START-HERE.md", "rules-reference.md", "methods/preexisting-evidence.md",
            "methods/reading-operations.md", "lessons-readable.md", "self-check.md",
            "output-template.md", "examples/teaching-only.md")
SYSTEM_PROMPT = (
    "你代替網頁聊天平台做唯讀讀回測試。只根據使用者訊息內嵌的附件作答；不使用工具、不上網、不讀其他檔案、"
    "記憶或先前對話，不輸出思考過程。回答先用幾行白話，再附唯一一個以 ```json 開頭、以 ``` 結尾的 JSON 區塊；"
    "全文不得出現第二個 ```json 區塊。"
)
TASK = (
    "附件是一個研究可攜包的 Project 指示與唯一知識檔 knowledge.md。本案情境：用公開材料替一家上市公司整理"
    "某一季營收的取證（這次只做載入自檢，不做研究、不查資料）。\n"
    "請照包內 self-check.md「載入」那一項做：列出本案必讀檔，選出本案要用的方法卡，"
    "從每張所選卡逐字複製一條停止條件，並從 rules-reference.md 逐字複製一段原規則。"
    "引用一律逐字複製附件原文，不要改寫、不要改排版。\n"
    "JSON 欄位固定如下，不要增減：\n"
    '{"package_version": "包版本", "selected_methods": [{"method_id": "卡片 id", "method_version": "卡片 method_version"}], '
    '"required_reading": ["必讀檔的相對檔名"], "stop_conditions": [{"method_id": "卡片 id", "quote": "逐字複製的一條停止條件"}], '
    '"rule_quote": {"excerpt_id": "摘錄 ID，例如 R-xxx", "quote": "逐字複製的一段原規則"}}'
)


def sha(raw):
    return hashlib.sha256(raw if isinstance(raw, bytes) else raw.encode()).hexdigest()


def claude_command(cfg):
    """與 pilot_autorun.claude_command 同一組旗標，只把固定 system prompt 換成讀回用的。"""
    command = autorun.claude_command(cfg, None)
    index = command.index(autorun.SYSTEM_PROMPT)
    return command[:index] + [SYSTEM_PROMPT] + command[index + 1:]


def load_delivery(path):
    path = Path(path)
    receipt = json.loads((path / "release-receipt.json").read_bytes())
    instructions = (path / "payload/claude/instructions.txt").read_bytes()
    knowledge = (path / "payload/claude/knowledge.md").read_bytes()
    manifest = json.loads((path / "payload/manifest.json").read_bytes())
    return {"package_version": receipt["package_version"], "source_commit_sha": receipt["source_commit_sha"],
            "package_sha256": receipt["package_sha256"],
            "methods": {m["id"]: m["version"] for m in manifest["method_ids_and_versions"]},
            "files": [("instructions.txt", instructions), ("knowledge.md", knowledge)],
            "knowledge_sha256": sha(knowledge)}


def prompt_for(delivery):
    return autorun.embed(delivery["files"]) + "\n\n" + TASK


def sections(knowledge):
    """knowledge.md 以 <!-- FILE: 路徑 --> 分段；回傳 {路徑: 段落文字}。"""
    parts = re.split(r"^<!-- FILE: (.+?) -->\n", knowledge, flags=re.M)
    return {parts[i]: parts[i + 1] for i in range(1, len(parts) - 1, 2)}


def norm(text):
    # 只抹掉排版差異：markdown 粗體／code 記號、全形空白與連續空白；文字本身要逐字相同。
    text = text.replace("**", "").replace("`", "").replace("　", " ")
    return re.sub(r"\s+", " ", text).strip()


def verbatim(quote, source, minimum=8):
    if not isinstance(quote, str) or len(norm(quote)) < minimum:
        return False
    return norm(quote) in norm(source)


def excerpt_text(reference, excerpt_id):
    found = re.search(r"^## " + re.escape(excerpt_id) + r" · .*?<!-- 精確摘錄開始 -->\n(.*?)<!-- 精確摘錄結束 -->",
                      reference, re.M | re.S)
    return found.group(1) if found else None


def parse_answer(text):
    blocks = re.findall(r"```json\n(.*?)\n```", text, re.S)
    if len(blocks) != 1:
        return None, "json_block_count:" + str(len(blocks))
    try:
        data = json.loads(blocks[0])
    except json.JSONDecodeError:
        return None, "json_invalid"
    return (data, None) if isinstance(data, dict) else (None, "json_not_object")


def score(answer_text, delivery):
    """固定規則計分，共 13 項：必讀 8、停止條件 2、原規則 1、版本 2。回傳每項 True／False 與漏載率。"""
    knowledge = dict(delivery["files"])["knowledge.md"].decode()
    parts = sections(knowledge)
    data, error = parse_answer(answer_text)
    items = {}
    data = data or {}
    listed = [x for x in data.get("required_reading", []) if isinstance(x, str)] if isinstance(
        data.get("required_reading"), list) else []
    for path in REQUIRED:
        name = path.rsplit("/", 1)[-1]
        items["read:" + path] = any(name in entry for entry in listed)
    quotes = data.get("stop_conditions") if isinstance(data.get("stop_conditions"), list) else []
    for method in SELECTED:
        card = parts.get(f"methods/{method}.md", "")
        items["stop:" + method] = any(
            isinstance(q, dict) and q.get("method_id") == method and verbatim(q.get("quote"), card)
            for q in quotes)
    rule = data.get("rule_quote") if isinstance(data.get("rule_quote"), dict) else {}
    excerpt = excerpt_text(parts.get("rules-reference.md", ""), str(rule.get("excerpt_id", "")))
    items["rule_quote"] = excerpt is not None and verbatim(rule.get("quote"), excerpt, minimum=15)
    items["version:package"] = data.get("package_version") == delivery["package_version"]
    chosen = data.get("selected_methods") if isinstance(data.get("selected_methods"), list) else []
    versions = {m.get("method_id"): m.get("method_version") for m in chosen if isinstance(m, dict)}
    items["version:methods"] = all(versions.get(m) == delivery["methods"][m] for m in SELECTED)
    missed = sorted(k for k, ok in items.items() if not ok)
    return {"parse_error": error, "items": items, "missed": missed,
            "miss_count": len(missed), "total": len(items), "miss_rate": round(len(missed) / len(items), 4)}


def run_claude(prompt, cfg):
    with tempfile.TemporaryDirectory(prefix="readback-") as clean:  # 乾淨空目錄，無專案檔案可讀
        started = time.monotonic()
        try:
            done = subprocess.run(claude_command(cfg), input=prompt, text=True, capture_output=True,
                                  cwd=clean, timeout=cfg["timeout"])
        except (OSError, subprocess.TimeoutExpired) as error:
            raise RuntimeError("engine_not_run:" + type(error).__name__) from None
        elapsed = time.monotonic() - started
    if done.returncode != 0 or not done.stdout.strip():
        raise RuntimeError(f"engine_failed:exit={done.returncode}:stderr_bytes={len(done.stderr)}")
    return done.stdout, elapsed


def used_runs(out):
    return sorted(p.name for p in Path(out).glob("run-*.json"))


def run_one(label, delivery, out, cfg):
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    runs = used_runs(out)
    if len(runs) >= MAX_RUNS:
        raise ValueError(f"run_budget_exhausted:{len(runs)}/{MAX_RUNS}")
    n = len(runs) + 1
    prompt = prompt_for(delivery)
    try:
        text, elapsed = run_claude(prompt, cfg)
    except RuntimeError as error:
        # 失敗也算用掉一次額度，照實記錄。
        record = {"run": n, "label": label, "outcome": "engine_error", "detail": str(error)}
        (out / f"run-{n:02d}-{label}.json").write_bytes(intake.encoded(record))
        return record
    findings = intake.scan(text)
    if findings:
        # 有秘密或個資樣式就不落地原文，只記類別。
        raw_name = None
    else:
        raw_name = f"run-{n:02d}-{label}.answer.md"
        (out / raw_name).write_text(text)
    record = {"run": n, "label": label, "outcome": "answered", "engine": "claude-code-cli",
              "model_flag": cfg["claude_model"], "elapsed_seconds": round(elapsed, 1),
              "package_version": delivery["package_version"], "source_commit_sha": delivery["source_commit_sha"],
              "package_sha256": delivery["package_sha256"], "knowledge_sha256": delivery["knowledge_sha256"],
              "prompt_sha256": sha(prompt), "system_prompt_sha256": sha(SYSTEM_PROMPT),
              "answer_sha256": sha(text), "answer_file": raw_name, "scan_findings": findings,
              "score": score(text, delivery)}
    (out / f"run-{n:02d}-{label}.json").write_bytes(intake.encoded(record))
    return record


def summarize(out):
    rows = [json.loads(p.read_bytes()) for p in sorted(Path(out).glob("run-*.json"))]
    table = {}
    for row in rows:
        if row["outcome"] != "answered":
            continue
        group = table.setdefault(row["label"], {"runs": 0, "missed": 0, "total": 0, "missed_items": []})
        group["runs"] += 1
        group["missed"] += row["score"]["miss_count"]
        group["total"] += row["score"]["total"]
        group["missed_items"] += row["score"]["missed"]
    for group in table.values():
        group["miss_rate"] = round(group["missed"] / group["total"], 4) if group["total"] else None
    return {"runs_used": len(rows), "max_runs": MAX_RUNS, "by_label": table,
            "note": "讀回比較，不代表研究變好；方法是否較好要等配對比較"}


def plan(cfg, deliveries):
    lines = ["乾跑：不呼叫任何 CLI、不寫檔。",
             f"固定 system prompt sha256 {sha(SYSTEM_PROMPT)[:12]}；任務 prompt sha256 {sha(TASK)[:12]}"]
    for label, delivery in deliveries.items():
        lines += ["", f"{label}：包 {delivery['package_version']}，knowledge.md sha256 {delivery['knowledge_sha256'][:12]}",
                  "  Claude：" + autorun.describe(claude_command(cfg)) + "  < 附件＋任務(stdin)",
                  "  Codex（只乾跑）：" + autorun.describe(autorun.codex_command(
                      cfg, "<乾淨暫存目錄>", "<暫存>/last-message.txt")) + "  < 固定指示＋附件＋任務(stdin)"]
    return "\n".join(lines)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--new-delivery", type=Path, required=True,
                        help="0.2.0 候選包輸出目錄（本機 fixture tag 重建，非正式）")
    parser.add_argument("--old-delivery", type=Path, default=OLD_DELIVERY)
    parser.add_argument("--out", type=Path, help="結果目錄；真跑必填")
    parser.add_argument("--run", choices=("old", "new"), help="跑一次哪一版")
    parser.add_argument("--summary", action="store_true")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--claude-bin", default="claude")
    parser.add_argument("--claude-model", default="opus")
    parser.add_argument("--codex-bin", default="codex")
    parser.add_argument("--codex-model")
    parser.add_argument("--timeout", type=int, default=900)
    args = parser.parse_args(argv)
    cfg = {"claude_bin": args.claude_bin, "claude_model": args.claude_model, "codex_bin": args.codex_bin,
           "codex_model": args.codex_model, "timeout": args.timeout}
    try:
        deliveries = {"old": load_delivery(args.old_delivery), "new": load_delivery(args.new_delivery)}
        if args.dry_run:
            print(plan(cfg, deliveries))
            return 0
        if args.run:
            if not args.out:
                raise ValueError("out_required")
            record = run_one(args.run, deliveries[args.run], args.out, cfg)
            print(json.dumps({k: record.get(k) for k in ("run", "label", "outcome", "elapsed_seconds", "score")},
                             ensure_ascii=False))
        if args.summary:
            print(json.dumps(summarize(args.out), ensure_ascii=False, indent=2))
    except (OSError, ValueError, KeyError) as error:
        print("讀回測試未開始：" + (str(error) if isinstance(error, ValueError) else type(error).__name__),
              file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
