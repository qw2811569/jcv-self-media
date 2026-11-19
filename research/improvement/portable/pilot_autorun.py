#!/usr/bin/env python3
"""RS-41 兩平台試用自動重跑：用官方 CLI（claude -p／codex exec）代跑四步，收件、匯出、提交。

不碰 claude.ai／chatgpt.com 網頁，只呼叫本機官方 CLI；結果在收據與狀態檔標 cli-proxy-run，
不能當成網頁版平台載入或本人操作的證據。整個流程在拋棄式 git worktree 與新分支內進行，不 push。
"""

import argparse
from datetime import datetime, timezone
import hashlib
import io
import json
import os
from pathlib import Path
import re
import shlex
import shutil
import subprocess
import sys
import tempfile
import time

import build
import intake
import pilot_projection as projection


AREA = Path(projection.AREA)
RELEASE = AREA / "releases" / (projection.VERSION + "-candidate") / "payload" / "pilot.md"
CARD = AREA / "TWO-PLATFORM.md"
PLATFORM = {"claude": "claude-code-cli", "openai": "codex-cli"}
# 步驟 2／4 需要前一步已提交的狀態檔當附件；其餘只附 pilot.md，與網頁版試用相同。
STEPS = (
    {"n": 1, "title": "正向停點", "side": "claude", "parent": False, "direction": "claude-to-chatgpt", "state": "paused"},
    {"n": 2, "title": "正向接手", "side": "openai", "parent": True, "direction": "claude-to-chatgpt", "state": "complete"},
    {"n": 3, "title": "反向停點", "side": "openai", "parent": False, "direction": "chatgpt-to-claude", "state": "paused"},
    {"n": 4, "title": "反向接手", "side": "claude", "parent": True, "direction": "chatgpt-to-claude", "state": "complete"},
)
SYSTEM_PROMPT = (
    "你代替網頁聊天平台做唯讀接手試點。只根據使用者訊息內嵌的附件作答；不使用工具、不上網、不讀其他檔案、"
    "記憶或先前對話，不輸出思考過程。回答先用幾行白話回報版本與已讀／未讀項目，再附唯一一個以 ```json 開頭、"
    "以 ``` 結尾的 checkpoint JSON 區塊；全文不得出現第二個 ```json 區塊。"
)
CODEX_PREFIX = "【固定指示】" + SYSTEM_PROMPT + "\n\n【任務】\n"


def sha(raw):
    return hashlib.sha256(raw if isinstance(raw, bytes) else raw.encode()).hexdigest()


def git(repo, *args):
    return subprocess.check_output(["git", "-C", str(repo), *args], stderr=subprocess.PIPE).decode().strip()


def card_prompts(card_text):
    """四段原文 prompt 逐字取自操作卡的引用區塊，不在程式裡另抄。"""
    prompts = {}
    for step in STEPS:
        found = re.findall(r"\*\*" + step["title"] + r"（整段貼）：\*\*\n> (.+)", card_text)
        if len(found) != 1:
            raise ValueError("operation_card_prompt_missing:" + step["title"])
        prompts[step["n"]] = found[0]
    return prompts


def embed(files):
    """CLI 沒有上傳功能：附件逐檔內嵌，等同網頁版上傳的同名檔案。"""
    parts = ["以下是本輪附件，逐檔內嵌（等同網頁版上傳的檔案）。"]
    for name, raw in files:
        parts.append(f"\n=== 附件：{name} ===\n{raw.decode()}\n=== 附件結束：{name} ===")
    return "\n".join(parts)


def build_prompt(step, original, tag, files):
    # 父存檔與 pilot.md 都有 paused JSON。把本步要交的狀態寫在附件和操作卡原文之後。
    note = (f"\n\n【自動重跑附註（非原文）】本次重跑代號 {tag}。"
            f"唯一的 JSON 區塊須是步驟 {step['n']}「{step['title']}」的新存檔，"
            f"direction={step['direction']}，state={step['state']}。")
    if step["parent"]:
        note += ("附件的 checkpoint.json 是已提交的父存檔，pilot.md 的 paused 範本也只供讀取。"
                 "請接讀父存檔的 unread_ids。run_id 沿用父存檔，parent_checkpoint_id 填父存檔的 checkpoint_id，"
                 "新 checkpoint_id 要含本次重跑代號，且與父存檔的 checkpoint_id 不同。"
                 "原樣保留父 findings，再追加後三筆。送出前確認 read_ids 六筆、unread_ids=[]、next_step=null。")
    else:
        note += ("新 run_id 和新 checkpoint_id 都要含本次重跑代號。parent_checkpoint_id=null。"
                 "只交前三筆的讀取結果，保留後三筆在 unread_ids，下一步指向第四筆。")
    return embed(files) + "\n\n" + original + note


def claude_command(cfg, clean):
    return [cfg["claude_bin"], "-p", "--model", cfg["claude_model"], "--tools", "",
            "--strict-mcp-config", "--setting-sources", "", "--disable-slash-commands",
            "--no-session-persistence", "--output-format", "text", "--system-prompt", SYSTEM_PROMPT]


def codex_command(cfg, clean, out):
    command = [cfg["codex_bin"], "exec", "--sandbox", "read-only", "--ephemeral", "--ignore-user-config",
               "--ignore-rules", "--skip-git-repo-check", "--color", "never", "-C", str(clean),
               "-c", 'web_search="disabled"', "-o", str(out)]
    if cfg["codex_model"]:
        command += ["-m", cfg["codex_model"]]
    return command + ["-"]  # prompt 走 stdin


def describe(command):
    # 固定 system prompt 很長，只印指紋；其餘參數原樣，讓人核對沙箱與無工具設定。
    shown = ["<SYSTEM_PROMPT sha256:" + sha(SYSTEM_PROMPT)[:12] + ">" if part == SYSTEM_PROMPT else part
             for part in command]
    return " ".join(shlex.quote(part) for part in shown)


def run_engine(step, prompt, cfg):
    """回傳 (回答文字, 秒數)；失敗丟 RuntimeError，訊息不含 prompt 或回答原文。"""
    with tempfile.TemporaryDirectory(prefix="pilot-autorun-") as clean:  # 乾淨空目錄，無專案檔案可讀
        out = Path(clean) / "last-message.txt"
        if step["side"] == "claude":
            command, stdin = claude_command(cfg, clean), prompt
        else:
            command, stdin = codex_command(cfg, clean, out), CODEX_PREFIX + prompt
        started = time.monotonic()
        try:
            done = subprocess.run(command, input=stdin, text=True, capture_output=True, cwd=clean,
                                  timeout=cfg["timeout"])
        except (OSError, subprocess.TimeoutExpired) as error:
            raise RuntimeError("engine_not_run:" + type(error).__name__) from None
        elapsed = time.monotonic() - started
        text = out.read_text() if step["side"] == "openai" and out.exists() else done.stdout
        if done.returncode != 0 or not text.strip():
            raise RuntimeError(f"engine_failed:exit={done.returncode}:stderr_bytes={len(done.stderr)}")
        return text, elapsed


def plan(cfg, prompts, selected):
    lines = [f"乾跑：不執行任何 CLI、不建 worktree、不寫檔。重跑代號 {cfg['tag']}。",
             f"固定 system prompt（{len(SYSTEM_PROMPT)} 字，sha256 {sha(SYSTEM_PROMPT)[:12]}）：{SYSTEM_PROMPT}"]
    for step in selected:
        side = step["side"]
        clean = "<乾淨暫存目錄>"
        command = (claude_command(cfg, clean) if side == "claude"
                   else codex_command(cfg, clean, "<暫存>/last-message.txt"))
        attach = ["pilot.md"] + (["前一步已提交的 checkpoint.json", "前一步已提交的 state-receipt.json"]
                                 if step["parent"] else [])
        lines += ["", f"步驟 {step['n']} {step['title']}（{PLATFORM[side]}）",
                  "  附件：" + "、".join(attach),
                  f"  原文 prompt sha256：{sha(prompts[step['n']])[:12]}",
                  "  命令：" + describe(command) + ("  < prompt(stdin)" if side == "claude"
                                                    else "  < 固定指示＋prompt(stdin)")]
    return "\n".join(lines)


def contract_error(step, data, parent, earlier_runs):
    """通用收件 gate 只看合規與方向／平台；這裡再核「這一步該交什麼」，免得把重新開始報成完成接手。"""
    if (data["direction"], data["state"]) != (step["direction"], step["state"]):
        return f"expected_{step['direction']}_{step['state']}_got_{data['direction']}_{data['state']}"
    if step["parent"] and data["parent_checkpoint_id"] != parent:
        return "parent_is_not_the_attached_checkpoint"
    if not step["parent"] and data["run_id"] in earlier_runs:
        return "fresh_run_id_reused"
    return None


def gap_codes(data):
    """可追溯性指標：findings 的缺件是否帶 B- 缺口代碼；只是觀察，不是收件條件。"""
    rows = data.get("findings", [])
    return {"findings": len(rows), "with_gap_code": sum(bool(re.search(r"B-[A-Z0-9-]+", r["limitation"])) for r in rows)}


def run_flow(repo, cfg, selected):
    repo = Path(repo)
    tag, branch = cfg["tag"], cfg["branch"]
    workdir = Path(cfg["workdir"]) if cfg["workdir"] else repo / ".tmp" / "autorun" / tag
    if workdir.exists():
        raise ValueError("workdir_exists")
    git(repo, "worktree", "add", "-b", branch, str(workdir), cfg["base"])
    try:
        return flow(workdir, cfg, selected, tag, branch)
    except BaseException as error:
        # 只拆「還沒產生任何來件」的空 worktree；收據、收件中的 .pending 原件或提交都算有來件，要保留，原件與失敗證據不能被清掉。
        if (git(workdir, "rev-parse", "HEAD") == git(repo, "rev-parse", cfg["base"])
                and not any(p.name != ".lock" for p in workdir.glob(".tmp/feedback-intake/*"))):
            git(repo, "worktree", "remove", "--force", str(workdir))
            git(repo, "branch", "-D", branch)
            raise
        raise ValueError(f"中止（{type(error).__name__}）；已保留工作樹 {workdir}，內有收據可查") from None


def flow(workdir, cfg, selected, tag, branch):
    identity = [] if git_identity(workdir) else ["-c", "user.name=pilot-autorun", "-c", "user.email=pilot-autorun@example.invalid"]
    release = projection.verify(workdir / AREA / "releases" / (projection.VERSION + "-candidate"), workdir)
    pilot_md = (workdir / RELEASE).read_bytes()
    prompts = card_prompts((workdir / CARD).read_text())  # 以分支基準版的操作卡為準
    results, checkpoints, runs = [], {}, set()
    for step in selected:
        files = [("pilot.md", pilot_md)]
        parent = None
        if step["parent"]:
            parent = checkpoints.get(step["n"] - 1, cfg["parent"])
            if parent is None:
                raise ValueError("parent_checkpoint_required")
            base = workdir / AREA / "handoffs" / parent
            files += [(name, (base / name).read_bytes()) for name in ("checkpoint.json", "state-receipt.json")]
        platform = PLATFORM[step["side"]]
        row = {"step": step["n"], "title": step["title"], "platform": platform}
        results.append(row)
        try:
            text, elapsed = run_engine(step, build_prompt(step, prompts[step["n"]], tag, files), cfg)
        except RuntimeError as error:
            row.update(outcome="engine_error", detail=str(error))
            break
        receipt = intake.receive(
            io.BytesIO(text.encode()), cfg["forwarded_by"], repo=workdir, platform=platform,
            package_version=projection.VERSION, checkpoint_only=True)
        row.update(elapsed_seconds=round(elapsed, 1), receipt_id=receipt["receipt_id"],
                   disposition=receipt["disposition"], errors=receipt["errors"] + receipt["scan_findings"],
                   checkpoint_id=receipt.get("checkpoint_id"))
        if receipt["disposition"] not in ("received", "duplicate"):
            row["outcome"] = "intake_rejected"
            break
        data, _ = intake.parse_feedback((workdir / ".tmp/feedback-intake" / receipt["receipt_id"] / "original.bin").read_bytes())
        mismatch = contract_error(step, data, parent, runs)
        if mismatch:
            # 已收件但不是這一步該交的東西：不匯出、不提交，原件留私密收件區供查。
            row.update(outcome="step_contract_mismatch", detail=mismatch)
            break
        runs.add(data["run_id"])
        row["traceability"] = gap_codes(data)
        projection.export_state(receipt["receipt_id"], workdir)
        path = (AREA / "handoffs" / data["checkpoint_id"]).as_posix()
        git(workdir, "add", path)
        git(workdir, *identity, "commit", "-q", "-m",
            f"pilot-autorun {tag}: 步驟{step['n']} {step['title']}（{platform} 代跑，cli-proxy-run）\n\n"
            f"收據 {receipt['receipt_id']}；僅為 CLI 代跑的候選狀態，不是網頁版平台證據，也不是研究採用。",
            "--", path)
        row.update(outcome="committed", commit=git(workdir, "rev-parse", "HEAD"))
        checkpoints[step["n"]] = data["checkpoint_id"]
    return {"tag": tag, "branch": branch, "worktree": str(workdir), "base": cfg["base"],
            "package": release["package_version"], "steps": results,
            "all_committed": len(results) == len(selected) and all(r["outcome"] == "committed" for r in results)}


def git_identity(repo):
    try:
        return git(repo, "config", "user.name") and git(repo, "config", "user.email")
    except subprocess.CalledProcessError:
        return ""


def table(result):
    lines = [f"分支 {result['branch']}（本機，未 push）；工作樹 {result['worktree']}", ""]
    lines.append("步驟 | 平台 | 秒數 | 收件 | 結果 | 缺口代碼 | commit")
    for r in result["steps"]:
        trace = r.get("traceability")
        lines.append(" | ".join([
            f"{r['step']} {r['title']}", r["platform"], str(r.get("elapsed_seconds", "-")),
            r.get("disposition") or "-", r["outcome"] + (":" + r["detail"] if r.get("detail") else ""),
            f"{trace['with_gap_code']}/{trace['findings']}" if trace else "-", (r.get("commit") or "-")[:8]]))
        if r.get("errors"):
            lines.append("   檢查代碼：" + ", ".join(r["errors"]))
    lines.append("")
    lines.append("結果：" + ("全部收件並已提交到上列分支。" if result["all_committed"]
                           else "有步驟未完成；看上表最後一列，收據在工作樹 .tmp/feedback-intake/（不貼原件）。"))
    return "\n".join(lines)


def parse_steps(text):
    wanted = sorted({int(x) for x in text.split(",")})
    if not wanted or any(n not in range(1, 5) for n in wanted):
        raise ValueError("steps_out_of_range")
    return [s for s in STEPS if s["n"] in wanted]


def main(argv=None, repo=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dry-run", action="store_true", help="只印將執行的命令，不呼叫任何 CLI")
    parser.add_argument("--steps", default="1,2,3,4", help="要跑的步驟，逗號分隔；預設四步")
    parser.add_argument("--parent", help="跑 2／4 步而沒有前一步時，指定已提交的父 checkpoint_id")
    parser.add_argument("--branch", help="結果分支（新建，不能已存在）；預設 pilot-autorun/<代號>")
    parser.add_argument("--base", default="HEAD", help="分支基準，預設目前 HEAD")
    parser.add_argument("--workdir", help="拋棄式 worktree 路徑，預設 .tmp/autorun/<代號>")
    parser.add_argument("--forwarded-by", default="Assistant（官方 CLI 自動重跑）")
    parser.add_argument("--claude-bin", default="claude")
    parser.add_argument("--claude-model", default="opus")
    parser.add_argument("--codex-bin", default="codex")
    parser.add_argument("--codex-model", help="不填就用 codex 預設")
    parser.add_argument("--timeout", type=int, default=900, help="每步 CLI 秒數上限")
    parser.add_argument("--tag", help="重跑代號，預設 UTC 時間")
    args = parser.parse_args(argv)
    tag = args.tag or datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    cfg = {"claude_bin": args.claude_bin, "claude_model": args.claude_model, "codex_bin": args.codex_bin,
           "codex_model": args.codex_model, "timeout": args.timeout, "tag": tag, "parent": args.parent,
           "branch": args.branch or "pilot-autorun/" + tag, "base": args.base, "workdir": args.workdir,
           "forwarded_by": args.forwarded_by}
    repo = Path(repo or build.ROOT)
    try:
        selected = parse_steps(args.steps)
        if args.parent is not None and not intake.matches(intake.ID, args.parent):
            raise ValueError("parent_format")
        if args.dry_run:
            print(plan(cfg, card_prompts((repo / CARD).read_text()), selected))
            return 0
        result = run_flow(repo, cfg, selected)
    except (OSError, ValueError, KeyError, TypeError, subprocess.CalledProcessError) as error:
        print("自動重跑未開始或中止：" + (str(error) if isinstance(error, ValueError) else type(error).__name__)
              + "；不顯示來件。", file=sys.stderr)
        return 1
    print(table(result))
    print(json.dumps(result, ensure_ascii=False))
    return 0 if result["all_committed"] else 2


if __name__ == "__main__":
    sys.exit(main())
