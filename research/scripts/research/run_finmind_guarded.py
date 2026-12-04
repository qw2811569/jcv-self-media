#!/usr/bin/env python3
"""在 FinMind 週日維護閘裡執行一支逐 byte 收錄、不能改的 P5 抓取腳本。

    python3 research/scripts/research/run_finmind_guarded.py <script.py> [原本的參數…]

腳本照原樣以 ``__main__`` 執行，工作目錄、參數與原本直接跑相同；差別只在 urllib 出網邊界多一道
看台北時間的閘（見 finmind_window.py）。窗內 exit 75 並說何時可再跑。

波段案五支逐 byte 收錄的 FinMind 抓取程式（清單見
stock-reports/2026-09-15-wave-candidates/corpus/admission/README.md）不論何時都只支援經本腳本執行；
直接執行原檔不經這道閘，這是 RS-74 裁定接受的限制，原檔與收錄指紋不改。
"""

from __future__ import annotations

from pathlib import Path
import runpy
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
import finmind_window  # noqa: E402


def script_path(arg: str):
    """參數能對到實檔才回 Path；不執行、不出網。"""
    script = Path(arg)
    return script if arg.endswith(".py") and script.is_file() else None


def main(argv: list[str]) -> int:
    if len(argv) < 2:
        print(__doc__.strip(), file=sys.stderr)
        return 2
    script = script_path(argv[1])
    if script is None:
        print(f"找不到腳本（請從 repo 根目錄、用 admission README 列的完整路徑）：{argv[1]}", file=sys.stderr)
        return 2
    saved_argv, saved_path = sys.argv, list(sys.path)
    sys.argv = [str(script), *argv[2:]]
    sys.path.insert(0, str(script.resolve().parent))
    try:
        with finmind_window.Guard():
            runpy.run_path(str(script), run_name="__main__")
    except finmind_window.FinMindMaintenance:
        return finmind_window.EXIT_CODE
    except SystemExit as stop:
        if stop.code is None or isinstance(stop.code, int):
            return stop.code or 0
        print(stop.code, file=sys.stderr)
        return 1
    finally:
        sys.argv, sys.path[:] = saved_argv, saved_path
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
