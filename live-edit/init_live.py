#!/usr/bin/env python3
"""自媒體正式內容根的初始化／檢查／對照工具（RS-73）。由 HA 在內容根外執行。

子命令：
  plan   列出「釘住的 main SHA + 已追蹤路徑 → live 路徑」，不寫任何檔。
  init   在不存在（或空的）內容根建立獨立 Git（分支 live、單一根提交），
         可選 --push-remote 在遠端「沒有 live 時」首推建立 refs/heads/live。
  verify 檢查既有內容根：分支、根提交標記、遠端 live 是否為本地祖先（可普通 push）。
  diff   開發端收回用：比對 live 與起版 SHA 在映射路徑上的差異。

不變條件：
  - 只讀來源 repo 的 Git 物件（不 checkout、不改 main、不讀未追蹤檔）。
  - 內容根已有任何檔、或遠端已有 live：拒絕，不覆蓋、不 force。
  - 先在旁邊的暫存資料夾組好，全部成功才改名成內容根。
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

TOOL_DIR = Path(__file__).resolve().parent
MANIFEST = TOOL_DIR / "manifest.json"
GUIDE_SRC = TOOL_DIR / "LIVE-GUIDE.md"
GUIDE_NAME = "LIVE-GUIDE.md"
BRANCH = "live"
TRAILER_REPO = "Source-Repo"
TRAILER_MAIN = "Source-Main"
TRAILER_MANIFEST = "Live-Manifest"
GIT_ENV_KEEP = ("PATH", "HOME", "LANG", "TMPDIR")


class InitError(Exception):
    def __init__(self, code: str, detail: str = ""):
        super().__init__(code)
        self.code = code
        self.detail = detail


def git(args: list[str], cwd: Path | None = None, input_bytes: bytes | None = None, check: bool = True) -> subprocess.CompletedProcess:
    env = {k: os.environ[k] for k in GIT_ENV_KEEP if k in os.environ}
    env.update(
        GIT_CONFIG_NOSYSTEM="1",
        GIT_TERMINAL_PROMPT="0",
        GIT_AUTHOR_NAME="jcv-live-init",
        GIT_AUTHOR_EMAIL="jcv-live-init@localhost",
        GIT_COMMITTER_NAME="jcv-live-init",
        GIT_COMMITTER_EMAIL="jcv-live-init@localhost",
    )
    cmd = ["git", "-c", "core.hooksPath=/dev/null", "-c", "core.quotepath=false"]
    if cwd is not None:
        cmd += ["-C", str(cwd)]
    proc = subprocess.run(cmd + args, input=input_bytes, capture_output=True, env=env, check=False)
    if check and proc.returncode != 0:
        raise InitError("git_failed", f"git {args[0]}: {proc.stderr.decode('utf-8', 'replace').strip()[:300]}")
    return proc


def glob_regex(pattern: str) -> re.Pattern:
    out = []
    i = 0
    while i < len(pattern):
        if pattern.startswith("**/", i):
            out.append("(?:.*/)?")
            i += 3
        elif pattern.startswith("**", i):
            out.append(".*")
            i += 2
        elif pattern[i] == "*":
            out.append("[^/]*")
            i += 1
        elif pattern[i] == "?":
            out.append("[^/]")
            i += 1
        else:
            out.append(re.escape(pattern[i]))
            i += 1
    return re.compile("^" + "".join(out) + "$")


def load_manifest() -> tuple[dict, str]:
    raw = MANIFEST.read_bytes()
    data = json.loads(raw)
    if data.get("version") != 1 or data.get("repo") != "self-media":
        raise InitError("bad_manifest")
    for rule in data["rules"]:
        rule["_re"] = [glob_regex(p) for p in rule["patterns"]]
    return data, hashlib.sha256(raw).hexdigest()


def classify(path: str, manifest: dict) -> tuple[str, str]:
    for rule in manifest["rules"]:
        if any(rx.match(path) for rx in rule["_re"]):
            return rule["action"], rule["reason"]
    return "exclude", "not-listed"


def resolve_source(repo: Path, ref: str, main_ref: str) -> str:
    sha = git(["rev-parse", "--verify", "--end-of-options", f"{ref}^{{commit}}"], cwd=repo).stdout.decode().strip()
    if git(["merge-base", "--is-ancestor", sha, main_ref], cwd=repo, check=False).returncode != 0:
        raise InitError("source_not_in_main", f"{sha} 不在 {main_ref} 的歷史裡")
    return sha


def plan(repo: Path, sha: str) -> dict:
    manifest, manifest_hash = load_manifest()
    out = git(["ls-tree", "-r", "-z", "--full-tree", "-l", sha, "--", manifest["scope"]], cwd=repo).stdout
    included, excluded = [], {}
    seen_lower: dict[str, str] = {}
    for entry in out.split(b"\0"):
        if not entry:
            continue
        meta, path_b = entry.split(b"\t", 1)
        mode, otype, oid, size = meta.decode().split()
        path = path_b.decode("utf-8")
        if mode not in ("100644", "100755") or otype != "blob":
            excluded.setdefault("not-regular-file", []).append(path)
            continue
        parts = path.split("/")
        if any(p in ("", ".", "..", ".git") for p in parts):
            excluded.setdefault("unsafe-path", []).append(path)
            continue
        action, reason = classify(path, manifest)
        if action != "include":
            excluded.setdefault(reason, []).append(path)
            continue
        low = path.casefold()
        if low in seen_lower:
            raise InitError("case_collision", f"{seen_lower[low]} / {path}")
        seen_lower[low] = path
        included.append({"source_path": path, "live_path": path, "blob": oid, "bytes": int(size), "reason": reason})
    if not any(i["live_path"].endswith("/report.html") for i in included):
        raise InitError("empty_plan")
    return {
        "repo": manifest["repo"],
        "source_main": sha,
        "manifest_version": manifest["version"],
        "manifest_sha256": manifest_hash,
        "files": included,
        "file_count": len(included),
        "total_bytes": sum(i["bytes"] for i in included),
        "excluded": {k: {"count": len(v), "paths": sorted(v)} for k, v in sorted(excluded.items())},
    }


def remote_live(remote: str) -> str | None:
    proc = git(["ls-remote", "--heads", remote, f"refs/heads/{BRANCH}"], check=False)
    if proc.returncode != 0:
        raise InitError("remote_unreachable", proc.stderr.decode("utf-8", "replace").strip()[:200])
    line = proc.stdout.decode().strip()
    return line.split()[0] if line else None


def _inside(child: Path, parent: Path) -> bool:
    try:
        child.relative_to(parent)
        return True
    except ValueError:
        return False


def cmd_init(args) -> dict:
    repo = Path(args.source_repo).resolve(strict=True)
    root = Path(args.content_root).expanduser()
    if not root.is_absolute():
        raise InitError("bad_content_root", "要絕對路徑")
    root = root.resolve()
    if _inside(root, repo) or _inside(repo, root) or _inside(root, TOOL_DIR.parent) or _inside(TOOL_DIR.parent, root):
        raise InitError("bad_content_root", "內容根不得與來源 repo／工具目錄重疊")
    if root.is_symlink() or (root.exists() and (not root.is_dir() or any(root.iterdir()))):
        raise InitError("content_root_not_empty", f"{root} 已有內容；不覆蓋。要重來請先改名保留（見 HA-OPERATIONS.md）")
    receipt_path = Path(args.receipt).resolve() if args.receipt else None
    if receipt_path and _inside(receipt_path, root):
        raise InitError("bad_receipt_path", "收據不得寫進內容根")

    sha = resolve_source(repo, args.ref, args.main_ref)
    if args.expect_sha and sha != args.expect_sha:
        raise InitError("sha_mismatch", f"{args.ref} = {sha}，不是 {args.expect_sha}")
    if args.push_remote:
        existing = remote_live(args.push_remote)
        if existing:
            raise InitError("remote_live_exists", f"遠端已有 live（{existing[:12]}）；不覆蓋、不假定可重建，交 HA 處理")
    p = plan(repo, sha)

    root.parent.mkdir(parents=True, exist_ok=True)
    stage = root.parent / f".{root.name}.init-{os.getpid()}"
    if stage.exists():
        raise InitError("stage_exists", str(stage))
    try:
        stage.mkdir()
        git(["init", "-q", "-b", BRANCH, str(stage)])
        for sample in (stage / ".git" / "hooks").glob("*"):
            sample.unlink()
        batch = "".join(f"{f['blob']}\n" for f in p["files"]).encode()
        blob_out = git(["cat-file", "--batch"], cwd=repo, input_bytes=batch).stdout
        pos = 0
        for f in p["files"]:
            nl = blob_out.index(b"\n", pos)
            oid, otype, size = blob_out[pos:nl].decode().split()
            if oid != f["blob"] or otype != "blob":
                raise InitError("git_failed", f"blob mismatch {f['source_path']}")
            size = int(size)
            data = blob_out[nl + 1 : nl + 1 + size]
            pos = nl + 1 + size + 1
            dest = stage / f["live_path"]
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(data)
            os.chmod(dest, 0o644)
        shutil.copyfile(GUIDE_SRC, stage / GUIDE_NAME)
        os.chmod(stage / GUIDE_NAME, 0o644)
        git(["add", "-A", "--", "."], cwd=stage)
        msg = (
            "live: 自 self-media main 起版\n\n"
            f"{TRAILER_REPO}: self-media\n"
            f"{TRAILER_MAIN}: {sha}\n"
            f"{TRAILER_MANIFEST}: v{p['manifest_version']} sha256:{p['manifest_sha256']}\n"
            f"Files: {p['file_count']}\n"
        )
        git(["commit", "-q", "--no-verify", "-m", msg], cwd=stage)
        head = git(["rev-parse", "HEAD"], cwd=stage).stdout.decode().strip()
        tracked = git(["ls-files", "-z"], cwd=stage).stdout.decode().split("\0")
        tracked = sorted(t for t in tracked if t)
        expected = sorted([f["live_path"] for f in p["files"]] + [GUIDE_NAME])
        if tracked != expected:
            raise InitError("verify_failed", "提交內容與清單不符")
        if root.exists():
            root.rmdir()
        os.rename(stage, root)
    except BaseException:
        shutil.rmtree(stage, ignore_errors=True)
        raise

    pushed = None
    if args.push_remote:
        # 首推只建立 live；遠端若在這段時間被別人建了，普通 push 會被拒，不 force。
        git(["push", "--porcelain", args.push_remote, f"refs/heads/{BRANCH}:refs/heads/{BRANCH}"], cwd=root)
        pushed = remote_live(args.push_remote)
        if pushed != head:
            raise InitError("push_verify_failed")
    receipt = {
        "ok": True,
        "op": "init",
        "content_root": str(root),
        "branch": BRANCH,
        "initial_commit": head,
        "pushed_remote_live": pushed,
        **{k: v for k, v in p.items()},
    }
    if receipt_path:
        receipt_path.parent.mkdir(parents=True, exist_ok=True)
        receipt_path.write_text(json.dumps(receipt, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return receipt


def root_trailers(cwd: Path, ref: str) -> dict:
    roots = git(["rev-list", "--max-parents=0", ref], cwd=cwd).stdout.decode().split()
    if len(roots) != 1:
        raise InitError("bad_history", f"{ref} 有 {len(roots)} 個根提交")
    body = git(["log", "-1", "--format=%B", roots[0]], cwd=cwd).stdout.decode()
    found = {}
    for line in body.splitlines():
        m = re.match(r"^([A-Za-z-]+): (.+)$", line)
        if m:
            found[m.group(1)] = m.group(2).strip()
    return {"root": roots[0], **found}


def cmd_verify(args) -> dict:
    root = Path(args.content_root).resolve(strict=True)
    if not (root / ".git").is_dir():
        raise InitError("not_live_repo")
    branch = git(["symbolic-ref", "--short", "HEAD"], cwd=root).stdout.decode().strip()
    if branch != BRANCH:
        raise InitError("wrong_branch", branch)
    t = root_trailers(root, "HEAD")
    if t.get(TRAILER_REPO) != "self-media" or not re.fullmatch(r"[0-9a-f]{40}", t.get(TRAILER_MAIN, "")):
        raise InitError("bad_root_commit")
    head = git(["rev-parse", "HEAD"], cwd=root).stdout.decode().strip()
    status = git(["status", "--porcelain", "-z"], cwd=root).stdout
    result = {"ok": True, "op": "verify", "head": head, "source_main": t[TRAILER_MAIN], "root_commit": t["root"], "dirty": bool(status)}
    if args.remote:
        remote = remote_live(args.remote)
        result["remote_live"] = remote
        if remote is None:
            result["push"] = "create"  # 遠端沒有 live：首推會建立分支
        elif remote == head:
            result["push"] = "up-to-date"
        else:
            git(["fetch", "-q", "--no-tags", args.remote, f"+refs/heads/{BRANCH}:refs/jcv-live-check/remote"], cwd=root)
            if git(["merge-base", "--is-ancestor", "refs/jcv-live-check/remote", "HEAD"], cwd=root, check=False).returncode == 0:
                result["push"] = "fast-forward"
            else:
                git(["update-ref", "-d", "refs/jcv-live-check/remote"], cwd=root, check=False)
                raise InitError("remote_diverged", "遠端 live 不是本地祖先；保留本地提交，交 HA 處理")
            git(["update-ref", "-d", "refs/jcv-live-check/remote"], cwd=root, check=False)
    return result


def cmd_diff(args) -> dict:
    repo = Path(args.source_repo).resolve(strict=True)
    t = root_trailers(repo, args.live_ref)
    sha = t.get(TRAILER_MAIN)
    if t.get(TRAILER_REPO) != "self-media" or not sha:
        raise InitError("bad_root_commit")
    manifest, manifest_hash = load_manifest()
    if not t.get(TRAILER_MANIFEST, "").endswith(manifest_hash):
        raise InitError("manifest_changed", "起版用的 manifest 與現在的不同；用起版當時的 live-edit/manifest.json 重跑")
    mapped = {f["live_path"]: f for f in plan(repo, sha)["files"]}
    out = git(["ls-tree", "-r", "-z", "--full-tree", args.live_ref], cwd=repo).stdout
    live = {}
    for entry in out.split(b"\0"):
        if entry:
            meta, path = entry.split(b"\t", 1)
            live[path.decode()] = meta.decode().split()[2]
    modified = sorted(p for p, f in mapped.items() if p in live and live[p] != f["blob"])
    deleted = sorted(p for p in mapped if p not in live)
    added = sorted(p for p in live if p not in mapped and p != GUIDE_NAME)
    return {"ok": True, "op": "diff", "source_main": sha, "live_ref": args.live_ref, "modified": modified, "deleted_in_live": deleted, "added_in_live": added}


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    a = sub.add_parser("plan")
    a.add_argument("--source-repo", required=True)
    a.add_argument("--ref", default="origin/main")
    a.add_argument("--main-ref", default="origin/main")
    a.add_argument("--full", action="store_true", help="連同排除清單一起印")
    b = sub.add_parser("init")
    b.add_argument("--source-repo", required=True)
    b.add_argument("--ref", default="origin/main")
    b.add_argument("--main-ref", default="origin/main")
    b.add_argument("--expect-sha", help="HA 釘住的 SHA；跟 --ref 解出來的不同就停")
    b.add_argument("--content-root", required=True)
    b.add_argument("--receipt")
    b.add_argument("--push-remote", help="遠端（URL 或本機 bare repo 路徑）；只在遠端沒有 live 時首推建立")
    c = sub.add_parser("verify")
    c.add_argument("--content-root", required=True)
    c.add_argument("--remote")
    d = sub.add_parser("diff")
    d.add_argument("--source-repo", required=True)
    d.add_argument("--live-ref", required=True, help="來源 repo 裡的 live ref，例如 origin/live")
    args = ap.parse_args(argv[1:])
    try:
        if args.cmd == "plan":
            repo = Path(args.source_repo).resolve(strict=True)
            p = plan(repo, resolve_source(repo, args.ref, args.main_ref))
            if not args.full:
                p["excluded"] = {k: v["count"] for k, v in p["excluded"].items()}
            result = {"ok": True, "op": "plan", **p}
        elif args.cmd == "init":
            result = cmd_init(args)
            result = {k: v for k, v in result.items() if k not in ("files", "excluded")}
        elif args.cmd == "verify":
            result = cmd_verify(args)
        else:
            result = cmd_diff(args)
    except InitError as err:
        print(json.dumps({"ok": False, "error": err.code, "detail": err.detail}, ensure_ascii=False))
        return 1
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
