#!/usr/bin/env python3
"""把 portfolio-dashboard 的矽晶圓 corpus 遷入本 repo，並重生 path-bound 檔案。

用法：
  python3 research/scripts/migrations/regenerate_wafer_legacy_fixture.py \
    --source-root "$PORTFOLIO_DASHBOARD_ROOT"

只讀 source root；所有輸出都落在目前 jcv-self-media worktree。
"""

from __future__ import annotations

import argparse
import ast
import hashlib
import json
import os
import re
import shutil
import subprocess
import zipfile
from pathlib import Path


SOURCE_PREFIX = Path("docs/research/wafer-silicon")
DESTINATION = Path("stock-reports/2026-07-19-wafer-silicon-sector/corpus")
FILES = (
    "INDEX.md",
    "SKILLS-PLAYBOOK.md",
    "chips-momentum.md",
    "comps/矽晶圓四檔_Comps_2026-07-19.xlsx",
    "dcf/3532_台勝科_DCF_Model_2026-07-19.xlsx",
    "dcf/5483_中美晶_DCF_Model_2026-07-19.xlsx",
    "dcf/6182_合晶_DCF_Model_2026-07-19.xlsx",
    "dcf/6488_環球晶_DCF_Model_2026-07-19.xlsx",
    "pipeline/analysis.json",
    "pipeline/build_comps.py",
    "pipeline/build_models.py",
    "pipeline/fetch_finmind.py",
    "pipeline/prep_data.py",
    "pipeline/river7y.mjs",
    "pipeline/sources.jsonl",
    "pipeline/sources.md",
    "pipeline/tiandi_bands.mjs",
    "pipeline/tiandi_forward.mjs",
    "pipeline/verify_models.py",
    "pipeline/verify_report.json",
    "premium-decomposition.md",
    "sector-overview.md",
)
REGENERATED = {
    "INDEX.md",
    "SKILLS-PLAYBOOK.md",
    "chips-momentum.md",
    "premium-decomposition.md",
    "pipeline/build_comps.py",
    "pipeline/build_models.py",
    "pipeline/fetch_finmind.py",
    "pipeline/prep_data.py",
    "pipeline/river7y.mjs",
    "pipeline/tiandi_bands.mjs",
    "pipeline/tiandi_forward.mjs",
    "pipeline/verify_models.py",
}
PYTHON_PRODUCERS = (
    "pipeline/build_comps.py",
    "pipeline/build_models.py",
    "pipeline/fetch_finmind.py",
    "pipeline/prep_data.py",
    "pipeline/verify_models.py",
)
REGEN_COMMAND = (
    'python3 research/scripts/migrations/regenerate_wafer_legacy_fixture.py '
    '--source-root "$PORTFOLIO_DASHBOARD_ROOT"'
)


GUARD_BLOCK = '''# Legacy fixture：預設拒絕執行；這段必須在任何 import-time I/O 前。
import os as _os  # noqa: E402
import sys as _sys  # noqa: E402

_sys.path.insert(0, _os.path.dirname(_os.path.abspath(__file__)))
import _archived  # noqa: E402

_archived.refuse_unless_opted_in(_os.path.basename(__file__))
'''


ARCHIVED_MODULE = '''#!/usr/bin/env python3
"""矽晶圓 legacy pipeline 的統一守衛：預設 exit 2，明確 opt-in 才放行。

這些 producer 會覆寫 corpus 裡已進版控的凍結產物；因此直接執行、import、
或 ``python -m`` 都必須先經過同一個 module-level guard。
"""

import datetime
import io
import json
import os
import runpy
import sys
import threading
import time
import urllib.parse
import urllib.request

OPT_IN_ENV = "WAFER_ARCHIVE_RERUN"

# FinMind 每週日 00:00 至 07:00（Asia/Taipei）維護。fetch_finmind.py 的雜湊釘在
# MIGRATION-RECEIPT.json，不改它本身；改在 opt-in 放行時替它在 urllib 出網邊界
# （OpenerDirector.open，含標準庫自動跟送的 redirect、讀本文）與失敗後的等待加一道看鐘的閘。
# 台灣 1979 年後無日光節約，固定 UTC+8 即 Asia/Taipei。
TAIPEI = datetime.timezone(datetime.timedelta(hours=8), "Asia/Taipei")
FINMIND_HOSTS = {"api.finmindtrade.com", "api.web.finmindtrade.com"}
FINMIND_MAINTENANCE_EXIT = 75  # EX_TEMPFAIL：維護中，不是成功也不是資料錯誤
FINMIND_GUARDED_SCRIPTS = {"fetch_finmind.py"}
_RUNNING = set()


def taipei_now():
    return datetime.datetime.now(TAIPEI)


def finmind_maintenance_until(now):
    """窗內回傳最早可再跑的台北時間（當天 07:00），窗外回 None。"""
    if now.tzinfo is None:
        raise ValueError("finmind_maintenance_until 需要帶時區的時間")
    local = now.astimezone(TAIPEI)
    if local.weekday() == 6 and local.hour < 7:
        return local.replace(hour=7, minute=0, second=0, microsecond=0)
    return None


def _split(url):
    target = url.full_url if isinstance(url, urllib.request.Request) else str(url)
    parts = urllib.parse.urlsplit(target)
    return (parts.hostname or "").rstrip("."), parts.path  # 尾點（FQDN 寫法）視同同一主機


def _good_body(raw):
    """成功本文：status 200 且 data 是陣列（空陣列也算成功）。缺 data、API 失敗狀態、無法解析都不算。"""
    try:
        document = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, ValueError):
        return False
    return isinstance(document, dict) and document.get("status") == 200 and isinstance(document.get("data"), list)


class FinMindGuard:
    """opt-in 執行期間的維護閘；install／restore 成對，生命週期由呼叫端決定，不看執行緒堆疊。"""

    def __init__(self, script_name):
        self.script_name = script_name
        self.thread = threading.get_ident()
        self.open_original = None
        self.sleep_original = None

    def stop_if_window(self, what):
        until = finmind_maintenance_until(taipei_now())
        if until is None:
            return
        print(
            f"{self.script_name}: FinMind 維護中（每週日 00:00–07:00 台北），{what}；"
            f"最早 {until:%Y-%m-%d %H:%M}（台北）後再手動重跑。",
            file=sys.stderr,
        )
        stop = SystemExit(FINMIND_MAINTENANCE_EXIT)
        stop.__suppress_context__ = True
        raise stop

    def install(self):
        guard = self
        open_original = self.open_original = urllib.request.OpenerDirector.open
        sleep_original = self.sleep_original = time.sleep

        class Body:
            """FinMind 資料回應：讀失敗或窗內非成功本文就停手，成功內容原樣交回。"""

            def __init__(self, response, path):
                self._response, self._path, self._buffer = response, path, None

            def _load(self):
                if self._buffer is None:
                    try:
                        raw = self._response.read()
                    except Exception:
                        guard.stop_if_window("讀回應時已進維護窗")
                        raise
                    if self._path.startswith("/api/v4/data") and not _good_body(raw):
                        guard.stop_if_window("回應不是成功資料且已進維護窗")
                    self._buffer = io.BytesIO(raw)
                return self._buffer

            def read(self, amt=None):
                buffer = self._load()
                return buffer.read() if amt is None or amt < 0 else buffer.read(amt)

            def readline(self, size=-1):
                return self._load().readline(size)

            def __iter__(self):
                return iter(self._load())

            def close(self):
                self._response.close()

            def __enter__(self):
                return self

            def __exit__(self, *exc):
                self.close()
                return False

            def __getattr__(self, name):
                return getattr(self._response, name)

        def guarded_open(opener, fullurl, *args, **kwargs):
            host, path = _split(fullurl)
            if host not in FINMIND_HOSTS:
                return open_original(opener, fullurl, *args, **kwargs)
            guard.stop_if_window("下一次請求未送出")
            try:
                response = open_original(opener, fullurl, *args, **kwargs)
            except Exception:
                guard.stop_if_window("請求送出後才進維護窗")
                raise
            return response if isinstance(response, Body) else Body(response, path)

        def guarded_sleep(seconds):
            # fetch_finmind.py 只在一次嘗試失敗後才 sleep：以失敗當下的台北時間重判，含最後一次。
            # 只管執行這支腳本的執行緒，其他執行緒的 sleep 照原樣。
            if threading.get_ident() == guard.thread:
                guard.stop_if_window("失敗時已在維護窗")
            return sleep_original(seconds)

        guarded_open.finmind_maintenance_guard = True
        urllib.request.OpenerDirector.open = guarded_open
        time.sleep = guarded_sleep
        self.guarded_open, self.guarded_sleep = guarded_open, guarded_sleep

    def restore(self):
        if urllib.request.OpenerDirector.open is getattr(self, "guarded_open", None):
            urllib.request.OpenerDirector.open = self.open_original
        if time.sleep is getattr(self, "guarded_sleep", None):
            time.sleep = self.sleep_original


def run_guarded(script_name, caller):
    """以 __main__ 執行（python fetch_finmind.py、python -m）：在閘內完整跑一次，結束必還原。

    外層這次執行在 guard 前就停下（以內層結果 SystemExit），所以腳本只跑一次。
    """
    path = os.path.abspath(caller.f_code.co_filename)
    guard = FinMindGuard(script_name)
    _RUNNING.add(path)
    guard.install()
    try:
        runpy.run_path(path, run_name="__main__")
    finally:
        guard.restore()
        _RUNNING.discard(path)
    raise SystemExit(0)


def refuse_opted_in_import(script_name):
    """opt-in 只支援直接執行（python3 fetch_finmind.py 或 python3 -m）。被 import 時沒有可掛的結束點，
    維護閘只能留在整個程序裡，會攔到程序內其他工作；所以明確拒絕，不出網、不裝任何攔截。"""
    print(
        f"{script_name}: opt-in 只支援直接執行（{OPT_IN_ENV}=1 python3 {script_name}）；"
        "不支援 import／共享程序模式，因為 FinMind 維護閘無法在 import 返回後安全移除。",
        file=sys.stderr,
    )
    raise SystemExit(2)


def refuse_unless_opted_in(script_name):
    if os.environ.get(OPT_IN_ENV) == "1":
        if script_name in FINMIND_GUARDED_SCRIPTS:
            caller = sys._getframe(1)
            if os.path.abspath(caller.f_code.co_filename) in _RUNNING:
                return  # run_guarded 內層那一次
            if caller.f_globals.get("__name__") == "__main__":
                run_guarded(script_name, caller)
            refuse_opted_in_import(script_name)
        return

    lines = [
        f"{script_name}: 這支腳本是 stock-reports/2026-07-19-wafer-silicon-sector/corpus/ 的 legacy fixture，預設不執行。",
        "",
        "原因：producer 會覆寫已進版控的凍結產物（prep_data.py → analysis.json；",
        "verify_models.py → verify_report.json；builder 會建立 out/）。",
        "參考結論可以；把這批舊 schema 當現行模板重跑不可以。",
        "",
        f"真的要重跑，明確 opt-in：{OPT_IN_ENV}=1 python3 {script_name}",
        "opt-in 後守衛不再保護檔案；請在隔離副本執行並自行確認依賴。",
        "原始 .tmp/model-builder-wafer/data 不隨本 repo 散佈。",
    ]
    print("\\n".join(lines), file=sys.stderr)
    raise SystemExit(2)
'''


INDEX_BANNER = '''> ⚠️ **已歸檔的 legacy fixture（2026-08-07（星期五）遷入 self-media）**
> 這份研究產於舊版 PLAYBOOK；`sources.jsonl` 缺現行 schema 欄位、無
> `data-lock`，現行 `validate_ledger.py` 對它的正確結果是紅燈：
> `ledger: FAIL (394)`，其中 root witness 是 `sources.md` 缺 anchored
> `ledger_count: N`。
>
> **參考結論可以；複製檔案格式當模板不可以。** 新報告依
> `stock-reports/report-workflow-system.md` 另起。
>
> `pipeline/` 是不可重現的 provenance snapshot，不是活的研究 pipeline。
> 五支 Python producer 預設由 `_archived.py` 以 exit 2 拒絕；三支 `.mjs`
> 對缺少或錯誤的 `PODCAST_VALUATION_MJS`、`WAFER_DATA_DIR`、
> `WAFER_ANALYSIS_JSON` fail-loud。守衛與 expected-fail 由
> `research/scripts/research/test_wafer_legacy_fixture.py` 實跑。

'''


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def replace_once(text: str, old: str, new: str, label: str) -> str:
    count = text.count(old)
    if count != 1:
        raise SystemExit(f"{label}: 預期精確命中 1 次，實為 {count}")
    return text.replace(old, new, 1)


def replace_regex_once(text: str, pattern: str, new: str, label: str) -> str:
    replaced, count = re.subn(pattern, lambda _match: new, text, count=1)
    if count != 1:
        raise SystemExit(f"{label}: 預期 regex 精確命中 1 次，實為 {count}")
    return replaced


def insert_guard(text: str, label: str) -> str:
    tree = ast.parse(text, filename=label)
    if not tree.body or not isinstance(tree.body[0], ast.Expr):
        raise SystemExit(f"{label}: 找不到 module docstring")
    value = tree.body[0].value
    if not isinstance(value, ast.Constant) or not isinstance(value.value, str):
        raise SystemExit(f"{label}: 第一個 statement 不是 module docstring")
    lines = text.splitlines(keepends=True)
    index = tree.body[0].end_lineno
    return "".join(lines[:index]) + "\n" + GUARD_BLOCK + "".join(lines[index:])


def transform_index(text: str) -> str:
    text = INDEX_BANNER + text
    text = text.replace("`docs/research/PLAYBOOK.md`", "`stock-reports/report-workflow-system.md`")
    text = replace_once(
        text,
        "**定位**：矽晶圓族群的持續研究資料夾（估值模型 / comps / 之後的 sector overview、論點追蹤都累積在這）。研究底稿在這；podcast 成稿進 `docs/self-media/`（per `docs/podcast/INDEX.md` 三層邊界）。",
        "**定位**：⚰️ 已歸檔的歷史快照；記錄 2026-07 那次研究的模型、結論與驗證證據，之後不再往這裡累積。要接續研究請另開新報告目錄。",
        "INDEX 定位",
    )
    text = replace_once(
        text,
        "| `pipeline/` | 產出快照：FinMind 抓取 → 整理 → 建模 → 驗證 四支 Python + `analysis.json`（建模輸入）+ `verify_report.json`（驗證證據） |",
        "| `pipeline/` | legacy 產出快照：五支 Python producer + 三支 `.mjs` + `_archived.py` 守衛 + `analysis.json` / `verify_report.json` 凍結證據 |",
        "INDEX pipeline row",
    )
    text = replace_once(
        text,
        "工作目錄在 `.tmp/model-builder-wafer/`（venv + `data/` 原始 JSON cache；此處 `pipeline/` 為產出快照）。更新流程：`fetch_finmind.py`（重抓）→ `prep_data.py`（含粒度偵測）→ `build_models.py` + `build_comps.py` → `verify_models.py`（必須全綠才交付）。財報季更新見 `SKILLS-PLAYBOOK.md` Phase 3（model-update）。",
        "⚰️ 本目錄已歸檔；這段只記錄當時流程。五支 Python producer 預設 exit 2，三支 `.mjs` 缺依賴時明確非零退出。新研究請依 `stock-reports/report-workflow-system.md` 另起，不要在這份凍結 fixture 上更新。",
        "INDEX rerun section",
    )
    return text


def transform_playbook(text: str) -> str:
    text = replace_once(
        text,
        "# 矽晶圓 × 四個官方金融 skill 運用打法",
        "# 矽晶圓 × 四個官方金融 skill 運用打法（⚰️ legacy 歷史紀錄）",
        "SKILLS title",
    )
    text = replace_once(
        text,
        "> **全域 canonical SOP**：`docs/research/PLAYBOOK.md`（2026-07-20（星期一）蒸餾，Phase 0-9）。本檔是矽晶圓 per-topic 案例＋財報季細節。",
        "> ⚰️ **這是 2026-07 當時怎麼做的紀錄，不是現在該照著跑的 SOP。**\n> 這條產線已停；新報告依 `stock-reports/report-workflow-system.md` 另起。",
        "SKILLS banner",
    )
    replacements = (
        ("**目的**：把", "**當時目的**：把"),
        ("**建立**：2026-07-19 · 配套模型見同資料夾 `INDEX.md`", "**建立**：2026-07-19 · **歸檔**：2026-08-07（星期五） · 配套模型見同資料夾 `INDEX.md`"),
        ("## 全景：四個 skill 各管一段", "## 全景：四個 skill 當時各管一段（已停）"),
        ("| Skill | 管什麼 | 頻率 |", "| Skill | 當時管什麼 | 當時頻率 |"),
        ("## Phase 2 · 買入決策框架（持續）", "## Phase 2 · 買入決策框架（當時做法；已停）"),
        ("**DCF 的正確用法**：", "**當時對 DCF 的讀法**："),
        ("— 把「什麼成立我才買/加碼」寫成可對帳的論點，每月開獎：", "— 當時把「什麼成立才買/加碼」寫成可對帳論點並每月開獎；以下數字停在 2026-07："),
        ("— 每月 10 號月營收、季報日、法說會、", "— 當時追蹤每月 10 號月營收、季報日、法說會、"),
        ("**節奏**：每月 10 號跑一次論點對帳", "**當時節奏**：每月 10 號跑一次論點對帳"),
        ("## Phase 3 · 財報季三連發（每季，earnings-reviewer）", "## Phase 3 · 財報季三連發（當時規劃；已停）"),
        ("## Podcast 素材線（接既有工作流）", "## 當時的 Podcast 素材線"),
        ("照 `docs/self-media/podcast/card-format-system.md` 慣例", "照 `podcast/card-format-system.md` 慣例"),
        ("研究底稿留本資料夾（tracked）；成稿/圖卡/逐字稿進 `docs/self-media/`（獨立 repo）", "研究底稿與成稿當時分流；遷移後都在本 private repo 的對應 track 下"),
        ("## 實務注意（每次都要記得）", "## 實務注意（當時踩坑紀錄；產線已停）"),
        ("台股資料一律走 FinMind pipeline（`pipeline/` 可重跑）", "台股資料當時走 FinMind pipeline（本目錄 `pipeline/` 現在預設拒絕執行）"),
        ("- 觸發語參考：", "- 當時用過的觸發語："),
    )
    for old, new in replacements:
        text = replace_once(text, old, new, f"SKILLS replacement {old[:24]}")
    text += "\n> 現在照上述觸發語不會沿用這份 legacy fixture；請另起符合現行 gate 的 corpus。\n"
    return text


def transform_fetch(text: str) -> str:
    new = """def load_token():
    env_path = os.environ.get('FINMIND_ENV_FILE')
    if not env_path:
        raise SystemExit('legacy fixture：需設 FINMIND_ENV_FILE 指向含 FINMIND_TOKEN 的 env 檔')
    with open(env_path) as f:
"""
    text = replace_regex_once(
        text,
        r"def load_token\(\):\n    with open\('/Users/[^']+/app/test/\.env\.local'\) as f:\n",
        new,
        "fetch_finmind FINMIND_ENV_FILE",
    )
    return text.replace("FINMIND_TOKEN not found in .env.local", "FINMIND_TOKEN not found in FINMIND_ENV_FILE")


def transform_verify(text: str) -> str:
    old = """VALIDATE = os.path.expanduser('~/.claude/plugins/cache/claude-for-financial-services/'
                              'model-builder/0.1.0/skills/dcf-model/scripts/validate_dcf.py')"""
    new = """VALIDATE = os.environ.get('DCF_VALIDATE_SCRIPT')
if not VALIDATE:
    raise SystemExit('legacy fixture：重跑 verify_models.py 需設 DCF_VALIDATE_SCRIPT')"""
    return replace_once(text, old, new, "verify_models DCF_VALIDATE_SCRIPT")


def required_env_helper() -> str:
    return """const requiredEnv = (name) => {
  const value = process.env[name]
  if (!value) throw new Error(`legacy fixture：需設 ${name}`)
  return value
}
"""


def transform_river(text: str) -> str:
    return replace_regex_once(
        text,
        r"const DATA = '/Users/[^']+/app/test/\.tmp/model-builder-wafer/data'",
        required_env_helper() + "const DATA = requiredEnv('WAFER_DATA_DIR')",
        "river7y WAFER_DATA_DIR",
    )


def transform_forward(text: str) -> str:
    text = replace_regex_once(
        text,
        r"const DATA = '/Users/[^']+/app/test/\.tmp/model-builder-wafer/data'",
        required_env_helper() + "const DATA = requiredEnv('WAFER_DATA_DIR')",
        "tiandi_forward WAFER_DATA_DIR",
    )
    return replace_regex_once(
        text,
        r"const A = JSON\.parse\(readFileSync\('/Users/[^']+/app/test/\.tmp/model-builder-wafer/analysis\.json', 'utf8'\)\)",
        "const A = JSON.parse(readFileSync(requiredEnv('WAFER_ANALYSIS_JSON'), 'utf8'))",
        "tiandi_forward WAFER_ANALYSIS_JSON",
    )


def transform_bands(text: str) -> str:
    new = """import { readFileSync } from 'fs'
import { pathToFileURL } from 'node:url'

const requiredEnv = (name) => {
  const value = process.env[name]
  if (!value) throw new Error(`legacy fixture：需設 ${name}`)
  return value
}

const engineUrl = pathToFileURL(requiredEnv('PODCAST_VALUATION_MJS')).href
const { classifyValuationMetric, computeBand, computePsProxy, percentileRank, robustLatest } =
  await import(engineUrl).catch((cause) => {
    throw new Error(`legacy fixture：載不到估值引擎 ${engineUrl}；請修正 PODCAST_VALUATION_MJS`, { cause })
  })

const DATA = requiredEnv('WAFER_DATA_DIR')"""
    pattern = (
        r"import \{ classifyValuationMetric, computeBand, computePsProxy, percentileRank, robustLatest \} "
        r"from '/Users/[^']+/app/test/scripts/lib/podcast-valuation\.mjs'\n"
        r"import \{ readFileSync \} from 'fs'\n\n"
        r"const DATA = '/Users/[^']+/app/test/\.tmp/model-builder-wafer/data'"
    )
    return replace_regex_once(text, pattern, new, "tiandi_bands engine/data paths")


def transform_report_link(text: str) -> str:
    return replace_once(
        text,
        "`docs/self-media/stock-reports/2026-07-19-wafer-silicon-sector/`",
        "`stock-reports/2026-07-19-wafer-silicon-sector/`",
        "moved report link",
    )


TRANSFORMS = {
    "INDEX.md": transform_index,
    "SKILLS-PLAYBOOK.md": transform_playbook,
    "chips-momentum.md": transform_report_link,
    "premium-decomposition.md": transform_report_link,
    "pipeline/fetch_finmind.py": transform_fetch,
    "pipeline/river7y.mjs": transform_river,
    "pipeline/tiandi_bands.mjs": transform_bands,
    "pipeline/tiandi_forward.mjs": transform_forward,
    "pipeline/verify_models.py": transform_verify,
}


def audit_workbook(path: Path) -> dict:
    patterns = (b"/Users/", b"docs/research/wafer-silicon", b"file://", b".tmp/model-builder-wafer")
    with zipfile.ZipFile(path) as workbook:
        names = workbook.namelist()
        external_parts = [
            name for name in names
            if name.startswith("xl/externalLinks/") or name == "xl/connections.xml"
        ]
        path_hits = []
        for name in names:
            if not name.endswith((".xml", ".rels")):
                continue
            payload = workbook.read(name)
            if any(pattern in payload for pattern in patterns):
                path_hits.append(name)
    if external_parts or path_hits:
        raise SystemExit(f"{path}: workbook 綁外部路徑：parts={external_parts}, hits={path_hits}")
    return {"external_parts": [], "path_binding_hits": []}


def source_status_hash(source_root: Path) -> str:
    result = subprocess.run(
        ["git", "status", "--porcelain=v1", "-uall"],
        cwd=source_root,
        env={**os.environ, "GIT_OPTIONAL_LOCKS": "0"},
        check=True,
        capture_output=True,
    )
    return hashlib.sha256(result.stdout).hexdigest()


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--source-root", type=Path, required=True)
    parser.add_argument("--destination-root", type=Path, default=Path.cwd())
    args = parser.parse_args()

    source_root = args.source_root.resolve()
    destination_root = args.destination_root.resolve()
    destination = destination_root / DESTINATION
    missing = [str(SOURCE_PREFIX / rel) for rel in FILES if not (source_root / SOURCE_PREFIX / rel).is_file()]
    if missing:
        raise SystemExit(f"source 缺檔：{missing}")

    source_hash_before = source_status_hash(source_root)
    source_head = subprocess.run(
        ["git", "rev-parse", "HEAD"], cwd=source_root, check=True, capture_output=True, text=True
    ).stdout.strip()

    for rel in FILES:
        source = source_root / SOURCE_PREFIX / rel
        target = destination / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source, target)

    for rel in REGENERATED:
        target = destination / rel
        text = target.read_text(encoding="utf-8")
        if rel in PYTHON_PRODUCERS:
            text = insert_guard(text, rel)
        transform = TRANSFORMS.get(rel)
        if transform:
            text = transform(text)
        target.write_text(text, encoding="utf-8")

    (destination / "pipeline/_archived.py").write_text(ARCHIVED_MODULE, encoding="utf-8")

    xlsx_audit = []
    for rel in FILES:
        if not rel.endswith(".xlsx"):
            continue
        audit = audit_workbook(destination / rel)
        xlsx_audit.append({"file": str(DESTINATION / rel), **audit})
    entries = []
    for rel in FILES:
        source = source_root / SOURCE_PREFIX / rel
        target = destination / rel
        status = "regenerated" if rel in REGENERATED else "byte-identical"
        source_hash = sha256(source)
        destination_hash = sha256(target)
        if status == "byte-identical" and source_hash != destination_hash:
            raise SystemExit(f"{rel}: 宣告 byte-identical 但 sha256 不同")
        row = {
            "src": str(SOURCE_PREFIX / rel),
            "dst": str(DESTINATION / rel),
            "source_sha256": source_hash,
            "destination_sha256": destination_hash,
            "source_bytes": source.stat().st_size,
            "destination_bytes": target.stat().st_size,
            "status": status,
        }
        if status == "regenerated":
            row["regeneration_command"] = REGEN_COMMAND
        entries.append(row)

    source_hash_after = source_status_hash(source_root)
    if source_hash_before != source_hash_after:
        raise SystemExit("source worktree status 在 migration generator 執行期間改變；拒絕寫 receipt")

    receipt = {
        "schema_version": "wafer-corpus-migration-receipt/v1",
        "purpose": "portfolio-dashboard 的矽晶圓 legacy corpus 遷入 private jcv-self-media；原檔不刪。",
        "source_repo": "github.com/qw2811569/portfolio-dashboard",
        "source_worktree_head": source_head,
        "source_worktree_status_sha256": source_hash_before,
        "source_pr_replaced": {
            "number": 921,
            "head_sha": "bac380acf6e81bd7cecdc97a9a2a95d19d9c2e8f",
            "url": "https://github.com/qw2811569/portfolio-dashboard/pull/921",
        },
        "destination_repo": "github.com/qw2811569/jcv-self-media",
        "migrated_at": "2026-08-07（星期五）",
        "file_count": len(entries),
        "byte_identical_count": sum(row["status"] == "byte-identical" for row in entries),
        "regenerated_count": sum(row["status"] == "regenerated" for row in entries),
        "generator": "research/scripts/migrations/regenerate_wafer_legacy_fixture.py",
        "regeneration_command": REGEN_COMMAND,
        "legacy_contract": {
            "validator_expected_exit": 1,
            "observed_validator_summary": "ledger: FAIL (394)",
            "required_failure_marker": "sources.md 需恰一行 anchored `ledger_count: N`",
            "python_guard_expected_exit": 2,
        },
        "required_path_rewrites": [
            {"file": "pipeline/tiandi_bands.mjs", "binding": "valuation engine", "env": "PODCAST_VALUATION_MJS"},
            {"file": "pipeline/tiandi_bands.mjs", "binding": "raw data directory", "env": "WAFER_DATA_DIR"},
            {"file": "pipeline/river7y.mjs", "binding": "raw data directory", "env": "WAFER_DATA_DIR"},
            {"file": "pipeline/tiandi_forward.mjs", "binding": "raw data directory", "env": "WAFER_DATA_DIR"},
            {"file": "pipeline/tiandi_forward.mjs", "binding": "analysis input", "env": "WAFER_ANALYSIS_JSON"},
            {"file": "pipeline/fetch_finmind.py", "binding": "FinMind env file", "env": "FINMIND_ENV_FILE"},
        ],
        "additional_portability_fix": {
            "file": "pipeline/verify_models.py",
            "binding": "machine-local DCF validator under a home-directory plugin cache",
            "env": "DCF_VALIDATE_SCRIPT",
        },
        "xlsx_audit": xlsx_audit,
        "files": entries,
    }
    (destination / "MIGRATION-RECEIPT.json").write_text(
        json.dumps(receipt, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print(f"migrated {len(entries)} files to {destination}")
    print(f"byte-identical={receipt['byte_identical_count']} regenerated={receipt['regenerated_count']}")
    print(f"source status sha256={source_hash_before}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
