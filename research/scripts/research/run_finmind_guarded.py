#!/usr/bin/env python3
"""在 FinMind 週日維護閘裡執行一支逐 byte 收錄、不能改的 P5 抓取腳本。

    python3 research/scripts/research/run_finmind_guarded.py <script.py> [原本的參數…]

腳本照原樣以 ``__main__`` 執行，工作目錄、參數與原本直接跑相同；差別只在 urllib 出網邊界多一道
看台北時間的閘（見 finmind_window.py）。窗內 exit 75 並說何時可再跑。直接執行原腳本不會經過這道閘：
這是收錄指紋與維護規則的衝突，列在 PR #121 待決，不能把原入口當成已防護。
"""

from __future__ import annotations

from pathlib import Path
import runpy
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
import finmind_window  # noqa: E402


def main(argv: list[str]) -> int:
    if len(argv) < 2 or not argv[1].endswith(".py"):
        print(__doc__.strip(), file=sys.stderr)
        return 2
    script = Path(argv[1])
    if not script.is_file():
        print(f"找不到腳本：{script}", file=sys.stderr)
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
