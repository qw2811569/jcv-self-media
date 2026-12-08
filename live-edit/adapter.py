#!/usr/bin/env python3
"""自媒體 live-edit adapter（RS-73，Ops 契約 v1）。

Ops 以固定 interpreter + 本檔固定安裝路徑呼叫，不經 shell：
    stdin : {"version":1,"op":"build","target":"<ID>","content_root":"<絕對路徑>"}
    成功  : exit 0，stdout {"ok":true,"artifacts":[<內容根相對路徑>...],"public_paths":[]}
    失敗  : exit 非零，stdout {"ok":false,"error":"<固定短碼>"}

自媒體只有 build；publish／qr 一律拒絕（所有產物都是私有的）。
build 只跑本目錄的受信任 renderer（render.mjs），內容根只當資料讀，
不執行內容根裡的 render.mjs／build_*.py／套件 hooks。

另有給 HA 用的唯讀命令：`adapter.py --list-targets` 印出支援表。
"""

from __future__ import annotations

import json
import os
import secrets
import stat
import struct
import subprocess
import sys
import tempfile
from pathlib import Path

TOOL_DIR = Path(__file__).resolve().parent
TOOL_REPO = TOOL_DIR.parent
RENDERER = TOOL_DIR / "render.mjs"
VENDOR_FONTS = TOOL_DIR / "fonts"
GUIDE_NAME = "LIVE-GUIDE.md"
TMP_PREFIX = ".live-edit-tmp-"  # 與 OPS-54 拒絕清單一致，萬一殘留也不會被提交
MAX_STDIN = 64 * 1024
RENDER_TIMEOUT_S = 240

REPORT_VIEWPORT = {"width": 1080, "height": 1527}
REPORT_PNG = (2160, 3054)
REPORT_FONTS = ['40px "Gloock"']
REPORT_FACES = {"Gloock": {"single": True}}

# 固定 target。路徑與檔名照各案原 render.mjs 的實際輸出（見 HA-OPERATIONS.md 對照表）。
TARGETS: dict[str, dict] = {
    "wafer-report": {
        "label": "矽晶圓四雄 族群完整研究（2026-07-19）",
        "kind": "族群",
        "case": "stock-reports/2026-07-19-wafer-silicon-sector",
        "html": "report.html",
        "out": "exports",
        "selector": ".page",
        "expected": 12,
        "png_prefix": "page-",
        "png_naming": "zero-prefix",  # 原 render.mjs：`page-0${i+1}` → page-01…page-09、page-010…page-012
        "png_size": REPORT_PNG,
        "pdf": "矽晶圓四雄-族群完整研究.pdf",
        "viewport": REPORT_VIEWPORT,
        # 原 render.mjs 不查跑版；現行封面／第 2 頁本來就超出 5–7px（overflow 被裁、版面正常），
        # 開檢查會讓未改過的稿也失敗，所以照原產生器不查。
        "checks": [],
        "font_loads": REPORT_FONTS,
        "font_required": REPORT_FONTS,
        "font_faces": REPORT_FACES,
        "origin": "render.mjs",
    },
    "wafer-social": {
        "label": "矽晶圓四雄 社群圖卡 5 張（2026-07-19）",
        "kind": "圖卡",
        "case": "stock-reports/2026-07-19-wafer-silicon-sector",
        "html": "social/post.html",
        "out": "social",
        "selector": ".card",
        "expected": 5,
        "png_prefix": "post-",
        "png_naming": "zero-prefix",
        "png_size": (2160, 2160),
        "pdf": None,
        "viewport": {"width": 1220, "height": 1220},
        "checks": ["weekday", "card_overflow"],
        "font_loads": [
            '900 104px "Noto Serif TC"',
            '700 46px "Noto Serif TC"',
            '500 25px "Noto Sans TC"',
            '900 26px "Noto Sans TC"',
            '40px "Gloock"',
            '20px "PlexMono"',
            '700 20px "PlexMonoB"',
        ],
        "font_required": [
            '900 104px "Noto Serif TC"',
            '500 25px "Noto Sans TC"',
            '40px "Gloock"',
            '20px "PlexMono"',
            '20px "PlexMonoB"',  # 卡片用 PlexMonoB 時沒有另設字重（400），原 load 清單的 700 只是預載
            '700 46px "Noto Serif TC"',  # 封面副標 .cv .sub
        ],
        # 受信任的字型 face 清單：render.mjs 依此核「每個有文字的元素實際用到的 family＋字重」。
        "font_faces": {
            "Noto Serif TC": {"weights": [700, 900]},
            "Noto Sans TC": {"range": [100, 900]},
            "Gloock": {"single": True},
            "PlexMono": {"single": True},  # 單一 face；.pn small 繼承 900 時本來就由這個 face 合成粗體
            "PlexMonoB": {"single": True},
        },
        "google_fonts": True,
        "vendor_rewrite": True,
        "origin": "social/render-post.mjs",
    },
    "ase-3711-report": {
        "label": "日月光投控 3711 個股完整研究（2026-07-20）",
        "kind": "個股",
        "case": "stock-reports/2026-07-20-ase-3711",
        "html": "report.html",
        "out": "exports",
        "selector": ".page",
        "expected": 12,
        "png_prefix": "page-",
        "png_naming": "pad2",
        "png_size": REPORT_PNG,
        "pdf": "日月光投控-3711-個股完整研究.pdf",
        "pdf_mode": "raster",  # 原 render.mjs：pdfkit 把 PNG 疊成 PDF
        "viewport": REPORT_VIEWPORT,
        "checks": ["page_overflow"],
        "font_loads": REPORT_FONTS,
        "font_required": REPORT_FONTS,
        "font_faces": REPORT_FACES,
        "origin": "render.mjs",
    },
    "innolux-3481-report": {
        "label": "群創 3481 個股完整研究（2026-07-22）",
        "kind": "個股",
        "case": "stock-reports/2026-07-22-innolux-3481",
        "html": "report.html",
        "out": "exports",
        "selector": ".page",
        "expected": 12,
        "png_prefix": "page-",
        "png_naming": "pad2",
        "png_size": REPORT_PNG,
        "pdf": "群創-3481-個股完整研究.pdf",
        "pdf_mode": "raster",  # 原 render.mjs：pdfkit 把 PNG 疊成 PDF
        "viewport": REPORT_VIEWPORT,
        "checks": ["page_overflow"],
        "font_loads": REPORT_FONTS,
        "font_required": REPORT_FONTS,
        "font_faces": REPORT_FACES,
        "origin": "render.mjs",
    },
    "sanjirui-6862-report": {
        "label": "三集瑞-KY 6862 個股深度（高功率電感）（2026-08-09）",
        "kind": "個股",
        "case": "stock-reports/2026-08-09-6862-ai-server-power-inductor-analysis",
        "html": "report.html",
        "out": "exports",
        "selector": ".page",
        "expected": 12,
        "png_prefix": "page-",
        "png_naming": "pad2",
        "png_size": REPORT_PNG,
        "pdf": "三集瑞-KY-6862-高功率電感族群完整研究.pdf",
        "viewport": REPORT_VIEWPORT,
        "checks": ["page_overflow"],
        "font_loads": REPORT_FONTS,
        "font_required": REPORT_FONTS,
        "font_faces": REPORT_FACES,
        "origin": "render.mjs",
    },
    "power-inductor-sector-report": {
        "label": "高功率電感／AI 伺服器供電 族群完整研究（2026-08-10）",
        "kind": "族群",
        "case": "stock-reports/2026-08-10-6862-3357-power-inductor",
        "html": "report.html",
        "out": "exports",
        "selector": ".page",
        "expected": 12,
        "png_prefix": "page-",
        "png_naming": "pad2",
        "png_size": REPORT_PNG,
        "pdf": "高功率電感-AI伺服器供電-族群完整研究.pdf",
        "viewport": REPORT_VIEWPORT,
        "checks": ["page_overflow"],
        "font_loads": REPORT_FONTS,
        "font_required": REPORT_FONTS,
        "font_faces": REPORT_FACES,
        "origin": "render.mjs",
    },
}

# post.html 用 Google Fonts 的 Noto Serif TC／Noto Sans TC；正式環境不取外部內容，
# 改由本機已安裝的同設計字型頂替（Noto Serif CJK 與思源宋體是同一套字）。找不到就 font_missing。
SYSTEM_FONT_DIRS = [
    Path("/Library/Fonts"),
    Path.home() / "Library/Fonts",
    Path("/System/Library/Fonts"),
    Path("/System/Library/Fonts/Supplemental"),
    Path("/usr/share/fonts"),
    Path("/usr/local/share/fonts"),
]
GOOGLE_FACES = [
    # (family, weight css, 候選檔名)
    ("Noto Serif TC", "700", ["NotoSerifTC-Bold.otf", "NotoSerifTC-Bold.ttf", "SourceHanSerifTC-Bold.otf", "SourceHanSerifTW-Bold.otf"]),
    ("Noto Serif TC", "900", ["NotoSerifTC-Black.otf", "NotoSerifTC-Black.ttf", "SourceHanSerifTC-Heavy.otf", "SourceHanSerifTW-Heavy.otf"]),
    ("Noto Sans TC", "100 900", ["NotoSansTC-VariableFont_wght.ttf", "NotoSansTC[wght].ttf"]),
]
VENDOR_FILES = {"Gloock-Regular.ttf", "IBMPlexMono-Regular.ttf", "IBMPlexMono-Bold.ttf"}
VENDOR_REWRITE = r"file:///[^'\")\s]*/canvas-fonts/(Gloock-Regular\.ttf|IBMPlexMono-Regular\.ttf|IBMPlexMono-Bold\.ttf)"

DEFAULT_RUNTIME_NODE = "/Volumes/JCV-Projects/runtime/_toolchains/node-v24.13.1/bin/node"
NODE_CANDIDATES = [
    DEFAULT_RUNTIME_NODE,
    "/opt/homebrew/opt/node@24/bin/node",
    "/opt/homebrew/bin/node",
    "/usr/bin/node",
]


class AdapterError(Exception):
    def __init__(self, code: str, exit_code: int = 1, detail: str = ""):
        super().__init__(code)
        self.code = code
        self.exit_code = exit_code
        self.detail = detail


def _inside(child: Path, parent: Path) -> bool:
    try:
        child.relative_to(parent)
        return True
    except ValueError:
        return False


def parse_request(raw: bytes) -> dict:
    if len(raw) > MAX_STDIN:
        raise AdapterError("bad_request", 2)
    try:
        req = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        raise AdapterError("bad_request", 2)
    if not isinstance(req, dict) or set(req) != {"version", "op", "target", "content_root"}:
        raise AdapterError("bad_request", 2)
    if req["version"] != 1 or isinstance(req["version"], bool):
        raise AdapterError("unsupported_version", 2)
    if req["op"] in ("publish", "qr"):
        raise AdapterError("op_not_supported", 2)
    if req["op"] != "build":
        raise AdapterError("bad_request", 2)
    if not isinstance(req["target"], str) or req["target"] not in TARGETS:
        raise AdapterError("unknown_target", 2)
    if not isinstance(req["content_root"], str):
        raise AdapterError("bad_content_root", 2)
    return req


def resolve_content_root(value: str) -> Path:
    if not value or "\x00" in value or not os.path.isabs(value):
        raise AdapterError("bad_content_root", 2)
    # Ops 傳的是 realpath；路徑中任何一段是 symlink（或含 ..）就和 realpath 不同，直接拒絕。
    if os.path.realpath(value) != os.path.normpath(value) or os.path.normpath(value) != value.rstrip("/"):
        raise AdapterError("bad_content_root", 2)
    root = Path(value)
    try:
        st = os.lstat(root)
    except OSError:
        raise AdapterError("bad_content_root", 2)
    if not stat.S_ISDIR(st.st_mode):
        raise AdapterError("bad_content_root", 2)
    # 受信任工具與可寫內容根不得重疊（任一方在另一方裡面都拒絕）。
    if _inside(root, TOOL_REPO) or _inside(TOOL_REPO, root):
        raise AdapterError("bad_content_root", 2)
    try:
        gst = os.lstat(root / GUIDE_NAME)
    except OSError:
        raise AdapterError("bad_content_root", 2)
    if not stat.S_ISREG(gst.st_mode):
        raise AdapterError("bad_content_root", 2)
    return root


def walk(base: Path, rel: str, *, want: str) -> Path | None:
    """從 base 逐段 lstat 走到 rel；任何一段是 symlink 就拒絕，不靠 resolve 的結果判斷。

    want: "dir"／"file" 必須存在；"dir-or-missing" 最後一段可不存在（回 None）。
    """
    parts = rel.split("/")
    if any(p in ("", ".", "..") for p in parts):
        raise AdapterError("path_outside_root", 2)
    cur = base
    for i, part in enumerate(parts):
        cur = cur / part
        last = i == len(parts) - 1
        try:
            st = os.lstat(cur)
        except FileNotFoundError:
            if last and want == "dir-or-missing":
                return None
            raise AdapterError("missing_input")
        except OSError:
            raise AdapterError("missing_input")
        if stat.S_ISLNK(st.st_mode):
            raise AdapterError("path_outside_root", 2)
        if not last and not stat.S_ISDIR(st.st_mode):
            raise AdapterError("missing_input")
        if last:
            if want == "file" and not stat.S_ISREG(st.st_mode):
                raise AdapterError("missing_input")
            if want in ("dir", "dir-or-missing") and not stat.S_ISDIR(st.st_mode):
                raise AdapterError("output_blocked" if want == "dir-or-missing" else "missing_input")
    return cur


def find_node() -> str:
    env = os.environ.get("LIVE_EDIT_NODE") or os.environ.get("JCV_LIVE_NODE")
    candidates = [env] if env else NODE_CANDIDATES
    for cand in candidates:
        if cand and "\x00" not in cand and os.path.isabs(cand) and os.path.isfile(cand) and os.access(cand, os.X_OK):
            return cand
    raise AdapterError("toolchain_missing")


def find_system_font(names: list[str]) -> Path | None:
    for base in SYSTEM_FONT_DIRS:
        if not base.is_dir():
            continue
        for name in names:
            p = base / name
            if p.is_file():
                return p.resolve()
        if str(base).startswith("/usr/"):
            for name in names:
                hits = sorted(base.rglob(name))
                if hits:
                    return hits[0].resolve()
    return None


def font_plan(spec: dict) -> tuple[dict, str | None, list]:
    files: dict[str, str] = {}
    for name in VENDOR_FILES:
        p = VENDOR_FONTS / name
        if p.is_file():
            files[f"vendor/{name}"] = str(p)
    rewrites = []
    if spec.get("vendor_rewrite"):
        rewrites.append([VENDOR_REWRITE, "/__jcv_fonts__/vendor/$1"])
    css = None
    if spec.get("google_fonts"):
        rules = []
        for idx, (family, weight, names) in enumerate(GOOGLE_FACES):
            p = find_system_font(names)
            if p is None:
                continue  # 缺字型：@font-face 不出現，renderer 的 font_required 會回 font_missing
            fid = f"sys/{idx}{p.suffix.lower()}"
            files[fid] = str(p)
            rules.append(
                "@font-face{font-family:'%s';font-style:normal;font-weight:%s;src:url('http://jcv-live.invalid/__jcv_fonts__/%s');}"
                % (family, weight, fid)
            )
        css = "\n".join(rules) + "\n"
    return files, css, rewrites


def png_size(path: Path) -> tuple[int, int] | None:
    with path.open("rb") as fh:
        head = fh.read(24)
    if len(head) < 24 or head[:8] != b"\x89PNG\r\n\x1a\n" or head[12:16] != b"IHDR":
        return None
    return struct.unpack(">II", head[16:24])


def pdf_pages(path: Path) -> int:
    data = path.read_bytes()
    if not data.startswith(b"%PDF-"):
        return 0
    import re

    return len(re.findall(rb"/Type\s*/Page(?![s\w])", data))


def run_renderer(job: dict) -> dict:
    node = find_node()
    if not RENDERER.is_file() or not (TOOL_REPO / "node_modules" / "playwright").is_dir():
        raise AdapterError("toolchain_missing")
    env = {
        "PATH": f"{os.path.dirname(node)}:/usr/bin:/bin",
        "HOME": os.environ.get("HOME", str(Path.home())),
        "LANG": "en_US.UTF-8",
        "TMPDIR": os.environ.get("TMPDIR", tempfile.gettempdir()),
    }
    if os.environ.get("PLAYWRIGHT_BROWSERS_PATH"):
        env["PLAYWRIGHT_BROWSERS_PATH"] = os.environ["PLAYWRIGHT_BROWSERS_PATH"]
    try:
        proc = subprocess.run(
            [node, str(RENDERER)],
            input=json.dumps(job).encode("utf-8"),
            capture_output=True,
            cwd=str(TOOL_DIR),
            env=env,
            timeout=RENDER_TIMEOUT_S,
            check=False,
        )
    except subprocess.TimeoutExpired:
        raise AdapterError("render_timeout")
    except OSError:
        raise AdapterError("toolchain_missing")
    lines = [ln for ln in proc.stdout.decode("utf-8", "replace").splitlines() if ln.strip()]
    try:
        result = json.loads(lines[-1]) if lines else {}
    except json.JSONDecodeError:
        result = {}
    detail = proc.stderr.decode("utf-8", "replace").strip().splitlines()[-1:] or [""]
    if proc.returncode != 0 or not result.get("ok"):
        code = result.get("error") if isinstance(result.get("error"), str) else "render_failed"
        allowed = {"render_failed", "font_missing", "qa_failed", "page_count_mismatch", "missing_input", "resource_missing", "page_mapping_mismatch"}
        raise AdapterError(code if code in allowed else "render_failed", 1, detail[0][:300])
    return result


def _exclusive_copy(src: Path, directory: Path, name: str, register=None) -> Path:
    """在 directory 排他建立暫存檔（O_EXCL＋O_NOFOLLOW、隨機名），不跟隨既有連結。

    檔案一建立就呼叫 register(tmp) 登記；寫入失敗時不自己默默清掉，交給呼叫端的回退流程處理並記錄。
    """
    for _ in range(5):
        tmp = directory / f"{TMP_PREFIX}{secrets.token_hex(8)}-{name}"
        try:
            fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0), 0o644)
        except FileExistsError:
            continue
        if register is not None:
            register(tmp)
        with os.fdopen(fd, "wb") as fh:
            fh.write(src.read_bytes())
        return tmp
    raise OSError("cannot create temp file")


def _write_recovery(out_dir: Path, record: dict) -> str | None:
    """回退本身失敗時留下的恢復證據（內容根內、OPS-54 拒絕提交的暫存前綴、排他建立）。"""
    try:
        path = out_dir / f"{TMP_PREFIX}{secrets.token_hex(8)}-recovery.json"
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0), 0o644)
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            fh.write(json.dumps(record, ensure_ascii=False, indent=2) + "\n")
        return path.name
    except OSError:
        return None


def install(staged: list[tuple[Path, str]], out_dir: Path, create_dir: bool) -> None:
    """整批安裝：先全部寫成暫存檔，再逐一換上；任何一步失敗就把已換的檔還原、
    新建的檔刪掉、本次新建的輸出資料夾移除，內容根回到 build 前的樣子。

    錯誤碼：
      install_failed           安裝失敗，但已確認回到 build 前（舊成品都在原位、沒有殘留）。
      install_rollback_failed  安裝失敗而且回退本身也有步驟失敗（含備份不見 backup_missing、暫存刪不掉）：
                               不宣稱已還原。舊版若還在，留在備份檔
                               （`.live-edit-tmp-*-bak-<檔名>`），逐檔狀態寫在
                               `.live-edit-tmp-*-recovery.json`（同一輸出資料夾）。
      install_cleanup_failed   新成品都已換上，但舊版備份刪不掉（殘留 `.live-edit-tmp-*`）。
    """
    temps: list[tuple[Path, str]] = []
    placed: list[tuple[Path, Path | None]] = []  # (dest, 舊檔備份；None 表示原本沒有)
    made_dir = False
    try:
        if create_dir:
            os.mkdir(out_dir, 0o755)
            made_dir = True
        st = os.lstat(out_dir)
        if stat.S_ISLNK(st.st_mode) or not stat.S_ISDIR(st.st_mode):
            raise AdapterError("output_blocked")
        for src, name in staged:
            dest = out_dir / name
            try:
                dst = os.lstat(dest)
                if not stat.S_ISREG(dst.st_mode):
                    raise AdapterError("output_blocked")
            except FileNotFoundError:
                pass
            _exclusive_copy(src, out_dir, name, register=lambda t, n=name: temps.append((t, n)))
        for tmp, name in temps:
            dest = out_dir / name
            if os.path.lexists(dest):
                backup = out_dir / f"{TMP_PREFIX}{secrets.token_hex(8)}-bak-{name}"
                os.replace(dest, backup)
                placed.append((dest, backup))
            else:
                placed.append((dest, None))
            os.replace(tmp, dest)
    except (OSError, AdapterError) as err:
        record: dict = {"out_dir": str(out_dir), "cause": err.code if isinstance(err, AdapterError) else f"OSError:{getattr(err, 'errno', '')}",
                        "files": [], "temps_registered": [t.name for t, _ in temps], "leftover_temps": [],
                        "dir_created_by_build": made_dir}
        failed = False
        for dest, backup in reversed(placed):
            entry = {"path": dest.name, "old_version_backup": backup.name if backup else None}
            try:
                if backup is not None:
                    if not os.path.lexists(backup):
                        # 備份不見就沒有東西可還原：不能標 restored。
                        failed = True
                        entry["status"] = "backup_missing"
                    else:
                        os.replace(backup, dest)
                        entry["status"] = "restored"
                elif os.path.lexists(dest):
                    dest.unlink()
                    entry["status"] = "new_file_removed"
                else:
                    entry["status"] = "not_installed"
            except OSError:
                failed = True
                entry["status"] = "restore_failed" if backup is not None else "remove_failed"
            record["files"].append(entry)
        for tmp, _ in temps:
            try:
                if os.path.lexists(tmp):
                    tmp.unlink()
            except OSError:
                failed = True
                record["leftover_temps"].append(tmp.name)
        if made_dir:
            try:
                os.rmdir(out_dir)
            except FileNotFoundError:
                pass
            except OSError:
                failed = True
                record["dir_left_behind"] = True
        if failed:
            name = _write_recovery(out_dir, record) if os.path.isdir(out_dir) else None
            raise AdapterError("install_rollback_failed", 1, f"recovery={name or 'unwritten'}")
        if isinstance(err, AdapterError):
            raise
        raise AdapterError("install_failed")
    leftovers = []
    for _, backup in placed:
        if backup is not None:
            try:
                backup.unlink()
            except OSError:
                leftovers.append(backup.name)
    if leftovers:
        raise AdapterError("install_cleanup_failed", 1, "leftover=" + ",".join(leftovers[:5]))


def build(target: str, content_root: Path) -> list[str]:
    spec = TARGETS[target]
    # 固定每案資料夾：逐段拒絕 symlink，案資料夾不能指到別案或內容根外。
    case_dir = walk(content_root, spec["case"], want="dir")
    walk(case_dir, spec["html"], want="file")
    out_dir = case_dir / spec["out"]
    existing_out = walk(case_dir, spec["out"], want="dir-or-missing")  # 先不建立，成功才建

    files, css, rewrites = font_plan(spec)
    with tempfile.TemporaryDirectory(prefix="jcv-live-build-") as tmp:
        job = {
            "case_root": str(case_dir),
            "html": spec["html"],
            "out_dir": tmp,
            "viewport": spec["viewport"],
            "device_scale_factor": 2,
            "selector": spec["selector"],
            "expected_count": spec["expected"],
            "png_prefix": spec["png_prefix"],
            "png_naming": spec["png_naming"],
            "pdf_name": spec["pdf"],
            "pdf_mode": spec.get("pdf_mode", "vector"),
            "checks": spec["checks"],
            "font_loads": spec["font_loads"],
            "font_required": spec["font_required"],
            "font_faces": spec["font_faces"],
            "font_files": files,
            "google_css": css,
            "html_rewrites": rewrites,
            "settle_ms": 600,
        }
        result = run_renderer(job)
        names = result.get("pngs") or []
        if len(names) != spec["expected"] or (spec["pdf"] and result.get("pdf") != spec["pdf"]):
            raise AdapterError("render_failed")
        staged: list[tuple[Path, str]] = []
        for name in names:
            src = Path(tmp) / name
            if Path(name).name != name or not src.is_file() or png_size(src) != tuple(spec["png_size"]):
                raise AdapterError("render_failed", 1, f"bad png {name}")
            staged.append((src, name))
        if spec["pdf"]:
            src = Path(tmp) / spec["pdf"]
            if not src.is_file() or pdf_pages(src) != spec["expected"]:
                raise AdapterError("page_count_mismatch", 1, "pdf pages")
            staged.append((src, spec["pdf"]))
        # renderer 跑完再核一次：期間輸出位置不得被換成連結。
        if walk(case_dir, spec["out"], want="dir-or-missing") is None and existing_out is not None:
            raise AdapterError("output_blocked")
        install(staged, out_dir, create_dir=existing_out is None and not os.path.lexists(out_dir))
    return [(Path(spec["case"]) / spec["out"] / name).as_posix() for _, name in staged]


def respond(obj: dict, code: int) -> int:
    sys.stdout.write(json.dumps(obj, ensure_ascii=False) + "\n")
    sys.stdout.flush()
    return code


def list_targets() -> int:
    rows = [
        {
            "target": tid,
            "label": s["label"],
            "kind": s["kind"],
            "source": f"{s['case']}/{s['html']}",
            "outputs": f"{s['case']}/{s['out']}/{s['png_prefix']}*.png" + (f" + {s['case']}/{s['out']}/{s['pdf']}" if s["pdf"] else ""),
            "count": s["expected"],
            "replaces": f"{s['case']}/{s['origin']}",
        }
        for tid, s in TARGETS.items()
    ]
    return respond({"ok": True, "targets": rows}, 0)


def selfcheck() -> int:
    """HA 安裝後用：只檢查工具鏈在不在，不讀內容根、不開瀏覽器。"""
    checks = {"renderer": RENDERER.is_file(), "playwright": (TOOL_REPO / "node_modules" / "playwright").is_dir()}
    try:
        checks["node"] = find_node()
    except AdapterError:
        checks["node"] = None
    checks["vendor_fonts"] = all((VENDOR_FONTS / n).is_file() for n in VENDOR_FILES)
    checks["system_fonts"] = {f"{fam} {w}": bool(find_system_font(names)) for fam, w, names in GOOGLE_FACES}
    ok = bool(checks["renderer"] and checks["playwright"] and checks["node"] and checks["vendor_fonts"] and all(checks["system_fonts"].values()))
    return respond({"ok": ok, "checks": checks}, 0 if ok else 1)


def main(argv: list[str]) -> int:
    if argv[1:] == ["--list-targets"]:
        return list_targets()
    if argv[1:] == ["--selfcheck"]:
        return selfcheck()
    if len(argv) > 1:
        return respond({"ok": False, "error": "bad_request"}, 2)
    try:
        req = parse_request(sys.stdin.buffer.read(MAX_STDIN + 1))
        root = resolve_content_root(req["content_root"])
        artifacts = build(req["target"], root)
        return respond({"ok": True, "artifacts": artifacts, "public_paths": []}, 0)
    except AdapterError as err:
        if err.detail:
            sys.stderr.write(f"adapter: {err.code}: {err.detail}\n")
        return respond({"ok": False, "error": err.code}, err.exit_code)
    except Exception:  # noqa: BLE001 — 契約：不回 traceback
        return respond({"ok": False, "error": "internal_error"}, 1)


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
