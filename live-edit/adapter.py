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
import shutil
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
MAX_STDIN = 64 * 1024
RENDER_TIMEOUT_S = 240

REPORT_VIEWPORT = {"width": 1080, "height": 1527}
REPORT_PNG = (2160, 3054)
REPORT_FONTS = ['40px "Gloock"']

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
            '700 20px "PlexMonoB"',
        ],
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

NODE_CANDIDATES = [
    "/Users/chenkuichen/.nvm/versions/node/v24.13.1/bin/node",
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
    try:
        root = Path(value).resolve(strict=True)
    except (OSError, RuntimeError):
        raise AdapterError("bad_content_root", 2)
    if not root.is_dir():
        raise AdapterError("bad_content_root", 2)
    # 受信任工具與可寫內容根不得重疊（任一方在另一方裡面都拒絕）。
    if _inside(root, TOOL_REPO) or _inside(TOOL_REPO, root):
        raise AdapterError("bad_content_root", 2)
    guide = root / GUIDE_NAME
    if guide.is_symlink() or not guide.is_file():
        raise AdapterError("bad_content_root", 2)
    return root


def _contained(path: Path, base: Path, *, want: str) -> Path:
    try:
        real = path.resolve(strict=True)
    except (OSError, RuntimeError):
        raise AdapterError("missing_input")
    if not _inside(real, base):
        raise AdapterError("path_outside_root", 2)
    if want == "dir" and not real.is_dir():
        raise AdapterError("missing_input")
    if want == "file" and not real.is_file():
        raise AdapterError("missing_input")
    return real


def find_node() -> str:
    env = os.environ.get("JCV_LIVE_NODE")
    candidates = [env] if env else NODE_CANDIDATES
    for cand in candidates:
        if cand and os.path.isabs(cand) and os.path.isfile(cand) and os.access(cand, os.X_OK):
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
        allowed = {"render_failed", "font_missing", "qa_failed", "page_count_mismatch", "missing_input"}
        raise AdapterError(code if code in allowed else "render_failed", 1, detail[0][:300])
    return result


def install(staged: list[tuple[Path, Path]]) -> None:
    """先把全部產物複製成目的資料夾裡的暫存檔，全數成功才逐一 os.replace。"""
    temps: list[tuple[Path, Path]] = []
    try:
        for src, dest in staged:
            if dest.exists() and not dest.is_symlink() and not dest.is_file():
                raise AdapterError("output_blocked")
            tmp = dest.parent / f".live-edit-tmp-{os.getpid()}-{dest.name}"
            shutil.copyfile(src, tmp)
            os.chmod(tmp, 0o644)
            temps.append((tmp, dest))
        for tmp, dest in temps:
            os.replace(tmp, dest)
        temps = []
    except OSError:
        raise AdapterError("install_failed")
    finally:
        for tmp, _ in temps:
            try:
                tmp.unlink()
            except OSError:
                pass


def build(target: str, content_root: Path) -> list[str]:
    spec = TARGETS[target]
    case_dir = _contained(content_root / spec["case"], content_root, want="dir")
    html_real = _contained(case_dir / spec["html"], case_dir, want="file")
    html_rel = html_real.relative_to(case_dir).as_posix()

    out_link = case_dir / spec["out"]
    if out_link.is_symlink():
        raise AdapterError("path_outside_root", 2)
    out_link.mkdir(exist_ok=True)
    out_dir = _contained(out_link, case_dir, want="dir")

    files, css, rewrites = font_plan(spec)
    with tempfile.TemporaryDirectory(prefix="jcv-live-build-") as tmp:
        job = {
            "case_root": str(case_dir),
            "html": html_rel,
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
            "font_files": files,
            "google_css": css,
            "html_rewrites": rewrites,
            "settle_ms": 600,
        }
        result = run_renderer(job)
        names = result.get("pngs") or []
        if len(names) != spec["expected"] or (spec["pdf"] and result.get("pdf") != spec["pdf"]):
            raise AdapterError("render_failed")
        staged: list[tuple[Path, Path]] = []
        for name in names:
            src = Path(tmp) / name
            if Path(name).name != name or not src.is_file() or png_size(src) != tuple(spec["png_size"]):
                raise AdapterError("render_failed", 1, f"bad png {name}")
            staged.append((src, out_dir / name))
        if spec["pdf"]:
            src = Path(tmp) / spec["pdf"]
            if not src.is_file() or pdf_pages(src) != spec["expected"]:
                raise AdapterError("render_failed", 1, "bad pdf")
            staged.append((src, out_dir / spec["pdf"]))
        install(staged)
    return [(Path(spec["case"]) / spec["out"] / dest.name).as_posix() for _, dest in staged]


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
