#!/usr/bin/env python3
"""自媒體正式內容根的初始化／檢查／對照工具（RS-73）。由 HA 在內容根外執行。

子命令：
  plan   列出「釘住的 main SHA + 已追蹤路徑 → live 路徑」，不寫任何檔。
  init   在不存在（或空的）內容根建立獨立 Git（分支 live、單一根提交）。不推任何遠端
         （12/3 HA 裁決：本版只留本機 commit，不做首推／日推）。
         --test-bare-remote 只接受本機 bare repo，給隔離測試用。
  verify 檢查既有內容根：根提交對 HA 指定的 --approved-sha 核（標記與 tree 逐條路徑＋blob），
         結果分開回「local_root_tree」與「remote_live」；遠端只在給 --ops-config 時，
         照 OPS-54 的專用 remote／PRIVATE 前提做唯讀 ls-remote，查不到一律未核（非零退出）。
         本版不推 GitHub，--ops-config 不用、也不是上線條件（PRIVATE 與 ls-remote 目的地未綁定，未修）。
  diff   開發端手動取回用：比對（從內容根 fetch 到開發 repo 的本機 ref）與核准起版 SHA 在映射路徑上的差異。

不變條件：
  - 只讀來源 repo 的 Git 物件（不 checkout、不改 main、不讀未追蹤檔）。
  - 內容根已有任何檔、或（測試）遠端已有 live：拒絕，不覆蓋、不 force。
  - git 全部在隔離設定下跑（不讀系統／全域設定、不吃 replace、關換行轉換與 hooks）。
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
import tempfile
import unicodedata
from pathlib import Path

TOOL_DIR = Path(__file__).resolve().parent
MANIFEST = TOOL_DIR / "manifest.json"
GUIDE_SRC = TOOL_DIR / "LIVE-GUIDE.md"
GUIDE_NAME = "LIVE-GUIDE.md"
DEFAULT_CONTENT_ROOT = "/Volumes/JCV-Projects/runtime/live-edit/content/self-media"
BRANCH = "live"
TRAILER_REPO = "Source-Repo"
TRAILER_MAIN = "Source-Main"
TRAILER_MANIFEST = "Live-Manifest"
TRAILER_GUIDE = "Live-Guide"


class InitError(Exception):
    def __init__(self, code: str, detail: str = ""):
        super().__init__(code)
        self.code = code
        self.detail = detail


_GIT_HOME = tempfile.mkdtemp(prefix="jcv-live-init-home-")


def default_content_root() -> str:
    return os.environ.get("JCV_LIVE_CONTENT_ROOT") or DEFAULT_CONTENT_ROOT


def git(args: list[str], cwd: Path | None = None, input_bytes: bytes | None = None, check: bool = True) -> subprocess.CompletedProcess:
    """隔離的 git：不讀系統／全域設定、HOME 指向空資料夾、不吃 replace 物件與屬性檔，
    關掉換行轉換與 hooks，讓入庫內容只由 blob 決定。"""
    env = {k: os.environ[k] for k in ("PATH", "LANG", "TMPDIR") if k in os.environ}
    env.update(
        HOME=_GIT_HOME,
        XDG_CONFIG_HOME=_GIT_HOME,
        GIT_CONFIG_NOSYSTEM="1",
        GIT_CONFIG_GLOBAL=os.devnull,
        GIT_NO_REPLACE_OBJECTS="1",
        GIT_TERMINAL_PROMPT="0",
        GIT_OPTIONAL_LOCKS="0",
        GIT_AUTHOR_NAME="jcv-live-init",
        GIT_AUTHOR_EMAIL="jcv-live-init@localhost",
        GIT_COMMITTER_NAME="jcv-live-init",
        GIT_COMMITTER_EMAIL="jcv-live-init@localhost",
    )
    cmd = ["git"]
    for kv in ("core.hooksPath=/dev/null", "core.quotepath=false", "core.autocrlf=false", "core.safecrlf=false",
               "core.eol=lf", f"core.attributesFile={os.devnull}", "core.fsmonitor=false", "commit.gpgsign=false"):
        cmd += ["-c", kv]
    if cwd is not None:
        cmd += ["-C", str(cwd)]
    proc = subprocess.run(cmd + args, cwd=_GIT_HOME if cwd is None else None, input=input_bytes, capture_output=True, env=env, check=False)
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


def _real(p: Path) -> Path:
    return Path(os.path.realpath(p))


def _lexical(value: str, code: str) -> Path:
    """取絕對路徑但不解開連結；路徑本身是 symlink、或最近的既有上層含連結就拒絕。"""
    p = Path(os.path.expanduser(value))
    if not p.is_absolute() or "\x00" in value:
        raise InitError(code, "要絕對路徑")
    p = Path(os.path.normpath(p))
    if os.path.islink(p):
        raise InitError(code, f"{p} 是 symlink")
    anc = p.parent
    while not os.path.lexists(anc):
        anc = anc.parent
    if _real(anc) != anc:
        raise InitError(code, f"{anc} 經過 symlink（實際是 {_real(anc)}）")
    return p


def _norm_name(part: str) -> str:
    # 尚未建立的末段沒有 inode 可比：保守地當成「不分大小寫＋Unicode 正規化不分」比較（APFS 預設行為）。
    return unicodedata.normalize("NFC", part).casefold()


def _identity(p: Path) -> tuple[list[tuple[int, int]], tuple[str, ...]]:
    """用檔案系統認得的身分描述一條路徑：既有前綴逐段的 (st_dev, st_ino)，加上不存在的末段（正規化後）。
    同一目錄的大小寫別名、Unicode 別名在既有部分會得到相同 inode。"""
    parts = p.parts
    chain: list[tuple[int, int]] = []
    cur = Path(parts[0])
    st = os.stat(cur)
    chain.append((st.st_dev, st.st_ino))
    for i, part in enumerate(parts[1:], start=1):
        cur = cur / part
        try:
            st = os.stat(cur)
        except FileNotFoundError:
            return chain, tuple(_norm_name(x) for x in parts[i:])
        chain.append((st.st_dev, st.st_ino))
    return chain, ()


def _inside_identity(a: tuple, b: tuple) -> bool:
    """a 在 b 裡面或就是 b。"""
    (ca, ta), (cb, tb) = a, b
    if not tb:
        return cb[-1] in ca
    # b 有尚未建立的末段：a 必須從同一個既有錨點出發，且末段以 b 的末段開頭。
    return ca[-1] == cb[-1] and len(ta) >= len(tb) and ta[: len(tb)] == tb


def _no_overlap(p: Path, others: dict[str, Path], code: str) -> None:
    ip = _identity(p)
    for label, o in others.items():
        io = _identity(o)
        if _inside_identity(ip, io) or _inside_identity(io, ip):
            raise InitError(code, f"{p} 與{label} {o} 重疊")


def guide_blob() -> tuple[bytes, str]:
    data = GUIDE_SRC.read_bytes()
    oid = git(["hash-object", "--no-filters", "--stdin"], input_bytes=data).stdout.decode().strip()
    return data, oid


def expected_tree(repo: Path, sha: str) -> tuple[dict, dict[str, str], str]:
    """由固定來源 SHA＋受信任 manifest＋受信任 guide 算出首版 tree 應有的 {路徑: blob}。"""
    p = plan(repo, sha)
    _, gid = guide_blob()
    want = {f["live_path"]: f["blob"] for f in p["files"]}
    want[GUIDE_NAME] = gid
    return p, want, gid


def tree_map(cwd: Path, rev: str) -> dict[str, str]:
    out = git(["ls-tree", "-r", "-z", "--full-tree", rev], cwd=cwd).stdout
    found: dict[str, str] = {}
    for entry in out.split(b"\0"):
        if not entry:
            continue
        meta, path = entry.split(b"\t", 1)
        mode, otype, oid = meta.decode().split()
        if mode != "100644" or otype != "blob":
            raise InitError("tree_mismatch", f"{path.decode()} mode {mode}")
        found[path.decode("utf-8")] = oid
    return found


def compare_tree(found: dict[str, str], want: dict[str, str]) -> None:
    if found == want:
        return
    extra = sorted(set(found) - set(want))[:3]
    missing = sorted(set(want) - set(found))[:3]
    changed = sorted(k for k in set(found) & set(want) if found[k] != want[k])[:3]
    raise InitError("tree_mismatch", f"extra={extra} missing={missing} changed={changed}")


def is_local_bare(remote: str) -> Path:
    """只接受本機 bare repo 的絕對路徑（隔離測試用）；URL、host:path 一律拒絕。"""
    if "://" in remote or re.match(r"^[^/]+:", remote) or not os.path.isabs(remote):
        raise InitError("test_remote_only", "init 不推正式遠端；正式首推交 Ops 日同步")
    p = Path(remote)
    if not p.is_dir() or git(["rev-parse", "--is-bare-repository"], cwd=p, check=False).stdout.decode().strip() != "true":
        raise InitError("test_remote_only", "不是本機 bare repo")
    return p


def cmd_init(args) -> dict:
    repo = _real(Path(args.source_repo))
    if not repo.is_dir():
        raise InitError("bad_source_repo")
    tool_repo = _real(TOOL_DIR.parent)
    root = _lexical(args.content_root, "bad_content_root")
    _no_overlap(root, {"來源 repo": repo, "工具目錄": tool_repo}, "bad_content_root")
    if os.path.lexists(root) and (not root.is_dir() or any(root.iterdir())):
        raise InitError("content_root_not_empty", f"{root} 已有內容；不覆蓋。要重來請先改名保留（見 HA-OPERATIONS.md）")
    receipt_path = None
    if args.receipt:
        receipt_path = _lexical(args.receipt, "bad_receipt_path")
        _no_overlap(receipt_path, {"來源 repo": repo, "工具目錄": tool_repo, "內容根": root}, "bad_receipt_path")
        if os.path.lexists(receipt_path):
            raise InitError("bad_receipt_path", "收據檔已存在；不覆蓋")

    sha = resolve_source(repo, args.ref, args.main_ref)
    if args.expect_sha and sha != args.expect_sha:
        raise InitError("sha_mismatch", f"{args.ref} = {sha}，不是 {args.expect_sha}")
    test_remote = is_local_bare(args.test_bare_remote) if args.test_bare_remote else None
    if test_remote is not None:
        _no_overlap(test_remote, {"內容根": root}, "test_remote_only")
        if remote_live(str(test_remote)):
            raise InitError("remote_live_exists", "測試遠端已有 live；不覆蓋")
    p, want, gid = expected_tree(repo, sha)
    guide_data, _ = guide_blob()

    root.parent.mkdir(parents=True, exist_ok=True)
    stage = root.parent / f".{root.name}.init-{os.getpid()}"
    if os.path.lexists(stage):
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
        (stage / GUIDE_NAME).write_bytes(guide_data)
        os.chmod(stage / GUIDE_NAME, 0o644)
        # 不用 git add（會套 filter／換行設定）：以 --no-filters 寫入原始 bytes，核對 blob 等於來源，
        # 再用已知 blob 直接組 index／tree，首版內容只由來源 SHA 的 blob 與受信任 guide 決定。
        paths = sorted(want)
        hashed = git(["hash-object", "-w", "--no-filters", "--stdin-paths"], cwd=stage,
                     input_bytes="".join(f"{x}\n" for x in paths).encode()).stdout.decode().split()
        got = dict(zip(paths, hashed))
        compare_tree(got, want)
        index_info = "".join(f"100644 {want[x]}\t{x}\0" for x in paths).encode()
        git(["update-index", "-z", "--add", "--index-info"], cwd=stage, input_bytes=index_info)
        tree = git(["write-tree"], cwd=stage).stdout.decode().strip()
        msg = (
            "live: 自 self-media main 起版\n\n"
            f"{TRAILER_REPO}: self-media\n"
            f"{TRAILER_MAIN}: {sha}\n"
            f"{TRAILER_MANIFEST}: v{p['manifest_version']} sha256:{p['manifest_sha256']}\n"
            f"{TRAILER_GUIDE}: {gid}\n"
            f"Files: {p['file_count']}\n"
        )
        head = git(["commit-tree", tree, "-F", "-"], cwd=stage, input_bytes=msg.encode()).stdout.decode().strip()
        git(["update-ref", f"refs/heads/{BRANCH}", head], cwd=stage)
        git(["update-index", "-q", "--refresh"], cwd=stage, check=False)
        compare_tree(tree_map(stage, head), want)
        if git(["status", "--porcelain", "-z", "--untracked-files=all"], cwd=stage).stdout:
            raise InitError("verify_failed", "工作樹與首版提交不符")
        if os.path.lexists(root):
            root.rmdir()
        os.rename(stage, root)
    except BaseException:
        shutil.rmtree(stage, ignore_errors=True)
        raise

    pushed = None
    if test_remote is not None:
        # 只給隔離測試：本機 bare repo、遠端沒有 live 才建立；普通 push，不 force。
        git(["push", "--porcelain", str(test_remote), f"refs/heads/{BRANCH}:refs/heads/{BRANCH}"], cwd=root)
        pushed = remote_live(str(test_remote))
        if pushed != head:
            raise InitError("push_verify_failed")
    receipt = {
        "ok": True,
        "op": "init",
        "content_root": str(root),
        "branch": BRANCH,
        "initial_commit": head,
        "initial_tree": tree,
        "guide_blob": gid,
        "pushed_test_remote_live": pushed,
        **p,
    }
    if receipt_path:
        receipt_path.parent.mkdir(parents=True, exist_ok=True)
        fd = os.open(receipt_path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0), 0o644)
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            fh.write(json.dumps(receipt, ensure_ascii=False, indent=2) + "\n")
    return receipt


TRAILER_NAMES = (TRAILER_REPO, TRAILER_MAIN, TRAILER_MANIFEST, TRAILER_GUIDE)


def find_root(cwd: Path, ref: str) -> str:
    """根提交 OID 只從 Git 的歷史查（rev-list），不從任何提交訊息取。"""
    roots = git(["rev-list", "--max-parents=0", ref], cwd=cwd).stdout.decode().split()
    if len(roots) != 1 or not re.fullmatch(r"[0-9a-f]{40}", roots[0]):
        raise InitError("bad_history", f"{ref} 有 {len(roots)} 個根提交")
    return roots[0]


def root_trailers(cwd: Path, root_oid: str) -> dict[str, str]:
    """只解析根提交訊息裡明列的四個標記名稱；其他行（含 `root:` 之類同名或無關欄位）一律忽略。
    同一個標記出現兩次視為不明確，拒絕。回傳值不含根 OID。"""
    body = git(["log", "-1", "--format=%B", root_oid], cwd=cwd).stdout.decode()
    found: dict[str, str] = {}
    for line in body.splitlines():
        m = re.match(r"^([A-Za-z-]+): (.+)$", line)
        if not m or m.group(1) not in TRAILER_NAMES:
            continue
        if m.group(1) in found:
            raise InitError("bad_root_commit", f"{m.group(1)} 重複")
        found[m.group(1)] = m.group(2).strip()
    return found


def check_root(root_oid: str, t: dict, cwd: Path, source_repo: Path, approved_sha: str) -> str:
    """根提交對 HA 指定的核准來源 SHA 核：標記的 Source-Main 必須等於核准 SHA，tree 的每條路徑與 blob
    必須等於「核准 SHA＋受信任 manifest＋受信任 guide」重算的結果。期望值不從受驗 trailer 取。
    只核根提交，之後的合法改稿不影響。"""
    if not re.fullmatch(r"[0-9a-f]{40}", approved_sha or ""):
        raise InitError("bad_approved_sha", "--approved-sha 要完整 40 碼")
    if git(["cat-file", "-e", f"{approved_sha}^{{commit}}"], cwd=source_repo, check=False).returncode != 0:
        raise InitError("approved_sha_missing", "來源 repo 沒有這個 commit")
    if t.get(TRAILER_REPO) != "self-media":
        raise InitError("bad_root_commit")
    if t.get(TRAILER_MAIN) != approved_sha:
        raise InitError("source_not_approved", f"根提交標的來源是 {t.get(TRAILER_MAIN, '?')[:12]}，不是核准的 {approved_sha[:12]}")
    _, manifest_hash = load_manifest()
    if t.get(TRAILER_MANIFEST, "") != f"v1 sha256:{manifest_hash}":
        raise InitError("manifest_changed", "起版用的 manifest 與這版工具不同；用起版當時的工具版本核對")
    p, want, gid = expected_tree(source_repo, approved_sha)
    if t.get(TRAILER_GUIDE) != gid:
        raise InitError("guide_changed", "起版用的 LIVE-GUIDE 與這版工具不同；用起版當時的工具版本核對")
    compare_tree(tree_map(cwd, root_oid), want)
    return approved_sha


def _remote_git(root: Path, scheme: str, args: list[str]) -> subprocess.CompletedProcess:
    """唯一碰網路的 git 呼叫：只對內容 git 裡 Ops 設定的專用 remote 名稱做 ls-remote。
    用 HA 平常的 git 環境（憑證由 HA 既有的 credential helper 處理，本工具不讀、不印），
    關互動提示，只允許該 remote 的協定。不 fetch、不寫入、不碰來源 repo。"""
    env = dict(os.environ, GIT_TERMINAL_PROMPT="0", GIT_ASKPASS="/usr/bin/false", SSH_ASKPASS="/usr/bin/false")
    cmd = ["git", "-C", str(root), "-c", "protocol.allow=never", "-c", f"protocol.{scheme}.allow=always",
           "-c", "core.hooksPath=/dev/null"]
    return subprocess.run(cmd + args, capture_output=True, env=env, check=False, timeout=120)


def check_remote(root: Path, head: str, ops_config: Path) -> dict:
    """遠端 live 的專用唯讀查證，和 OPS-54 日同步用同一組設定與前提：
    remote 名稱與 URL 一字不差、沒有 pushurl、協定在允許清單、GitHub repo 可見性是 PRIVATE，
    然後 ls-remote 讀 refs/heads/live，比對它和本地 HEAD 的關係。任何一步查不到都算未核，不算成功。"""
    try:
        cfg = json.loads(ops_config.read_text(encoding="utf-8"))
        sync = cfg["sync"]
        spec = sync["repos"]["self-media"]
    except (OSError, ValueError, KeyError, TypeError):
        return {"status": "unverified", "reason": "ops_config_unreadable"}
    name, url, slug = spec.get("remote_name"), spec.get("remote_url"), spec.get("github_repo")
    if not (isinstance(name, str) and re.fullmatch(r"[A-Za-z0-9_.-]{1,64}", name) and isinstance(url, str) and url
            and isinstance(slug, str) and re.fullmatch(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+", slug)
            and "OWNER/" not in url + slug):
        return {"status": "unverified", "reason": "mapping_unclear"}
    actual = git(["config", "--local", "--get-all", f"remote.{name}.url"], cwd=root, check=False).stdout.decode().split()
    if actual != [url] or git(["config", "--local", "--get-all", f"remote.{name}.pushurl"], cwd=root, check=False).stdout.strip():
        return {"status": "unverified", "reason": "mapping_mismatch"}
    if re.match(r"^[\w.-]+@[\w.-]+:", url):
        scheme = "ssh"
    elif "://" in url:
        scheme = url.split("://", 1)[0]
    elif os.path.isabs(url):
        scheme = "file"
    else:
        scheme = ""
    if scheme not in (sync.get("allowed_protocols") or []):
        return {"status": "unverified", "reason": "mapping_mismatch"}
    cmd = sync.get("visibility_command")
    if not (isinstance(cmd, list) and cmd and all(isinstance(x, str) for x in cmd)):
        return {"status": "unverified", "reason": "visibility_unknown"}
    try:
        vis = subprocess.run([x.replace("{repo}", slug) for x in cmd], capture_output=True, timeout=60, check=False)
    except (OSError, subprocess.TimeoutExpired):
        return {"status": "unverified", "reason": "visibility_unknown"}
    value = vis.stdout.decode("utf-8", "replace").strip().upper()
    if vis.returncode != 0 or not value:
        return {"status": "unverified", "reason": "visibility_unknown"}
    if value != "PRIVATE":
        return {"status": "unverified", "reason": "remote_not_private"}
    try:
        ls = _remote_git(root, scheme, ["ls-remote", "--heads", name, f"refs/heads/{BRANCH}"])
    except subprocess.TimeoutExpired:
        return {"status": "unverified", "reason": "remote_unreachable"}
    if ls.returncode != 0:
        return {"status": "unverified", "reason": "remote_unreachable"}
    line = ls.stdout.decode().strip().split()
    if not line:
        return {"status": "unverified", "reason": "live_missing", "remote": name, "github_repo": slug}
    sha = line[0]
    base = {"remote": name, "github_repo": slug, "visibility": "PRIVATE", "sha": sha}
    if sha == head:
        return {"status": "verified", "relation": "up-to-date", **base}
    # 不 fetch：遠端 commit 必須已在本地（Ops 推過的歷史），且是本地 HEAD 的祖先。
    if git(["cat-file", "-e", f"{sha}^{{commit}}"], cwd=root, check=False).returncode != 0:
        return {"status": "unverified", "reason": "remote_commit_unknown", **base}
    if git(["merge-base", "--is-ancestor", sha, "HEAD"], cwd=root, check=False).returncode != 0:
        return {"status": "unverified", "reason": "diverged", **base}
    return {"status": "verified", "relation": "behind-local（待 Ops 日同步 fast-forward）", **base}


def cmd_verify(args) -> dict:
    root = _lexical(args.content_root, "bad_content_root")
    if not (root / ".git").is_dir() or (root / ".git").is_symlink():
        raise InitError("not_live_repo")
    branch = git(["symbolic-ref", "--short", "HEAD"], cwd=root).stdout.decode().strip()
    if branch != BRANCH:
        raise InitError("wrong_branch", branch)
    root_oid = find_root(root, "HEAD")
    t = root_trailers(root, root_oid)
    sha = check_root(root_oid, t, root, _real(Path(args.source_repo)), args.approved_sha)
    head = git(["rev-parse", "HEAD"], cwd=root).stdout.decode().strip()
    status = git(["status", "--porcelain", "-z"], cwd=root).stdout
    result = {"ok": True, "op": "verify", "head": head, "approved_source_main": sha, "root_commit": root_oid,
              "local_root_tree": "match", "dirty": bool(status), "remote_live": {"status": "not_checked"}}
    if args.ops_config:
        remote = check_remote(root, head, Path(args.ops_config))
        result["remote_live"] = remote
        if remote["status"] != "verified":
            result["ok"] = False
            result["error"] = remote["reason"]
    return result


def cmd_diff(args) -> dict:
    repo = Path(args.source_repo).resolve(strict=True)
    root_oid = find_root(repo, args.live_ref)
    t = root_trailers(repo, root_oid)
    sha = check_root(root_oid, t, repo, repo, args.approved_sha)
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
    b.add_argument("--content-root", default=default_content_root(),
                   help=f"正式內容根絕對路徑（預設 JCV_LIVE_CONTENT_ROOT 或 {DEFAULT_CONTENT_ROOT}）")
    b.add_argument("--receipt")
    b.add_argument("--test-bare-remote", help="只給隔離測試：本機 bare repo 絕對路徑；正式首推一律交 Ops 日同步")
    c = sub.add_parser("verify")
    c.add_argument("--content-root", default=default_content_root(),
                   help=f"正式內容根絕對路徑（預設 JCV_LIVE_CONTENT_ROOT 或 {DEFAULT_CONTENT_ROOT}）")
    c.add_argument("--source-repo", required=True, help="核對根提交用；只讀 Git 物件")
    c.add_argument("--approved-sha", required=True, help="HA 核准的起版來源 SHA（40 碼）；期望值由它重算，不採根提交自己的標記")
    c.add_argument("--ops-config", help="OPS-54 config.json；依其 sync.repos.self-media 做專用唯讀遠端查證（mapping、PRIVATE、ls-remote）")
    d = sub.add_parser("diff")
    d.add_argument("--source-repo", required=True)
    d.add_argument("--live-ref", required=True, help="來源 repo 裡的 live ref，例如 origin/live")
    d.add_argument("--approved-sha", required=True, help="HA 核准的起版來源 SHA（init 收據的 source_main）")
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
            print(json.dumps(result, ensure_ascii=False, indent=2))
            return 0 if result["ok"] else 1
        else:
            result = cmd_diff(args)
    except InitError as err:
        print(json.dumps({"ok": False, "error": err.code, "detail": err.detail}, ensure_ascii=False))
        return 1
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
