#!/usr/bin/env python3
# 韭菜之聲 podcast 逐字稿 pipeline（固定工具 · 別再每次翻找）
#
# 用法（CLI 與舊版完全相同）：
#   PATH="/opt/homebrew/bin:$PATH" /Library/Developer/CommandLineTools/usr/bin/python3 \
#     docs/self-media/podcast/tools/transcribe.py <音檔.mp3> [model=large-v3]
#
# generic engine 位於主 repo scripts/research/yt/transcribe.py；本 wrapper 只注入奎叔詞彙 prompt。

import os
import sys
from pathlib import Path


HERE = Path(__file__).resolve().parent
# engine 可能在主 repo，也可能只在 self-media repo（主 repo 的 scripts/research/yt/ 不一定 checkout）。
# 兩個都找，第一個存在的用；EP43 就是主 repo 那份不在，wrapper 直接 fail 才發現。
ENGINE_CANDIDATES = [
    (HERE / "../../../../scripts/research/yt/transcribe.py").resolve(),
    (HERE / "../../research/scripts/research/yt/transcribe.py").resolve(),
]
ENGINE = next((p for p in ENGINE_CANDIDATES if p.is_file()), None)
PROMPT_FILE = HERE / "kuishu-prompt.txt"


def fail(message):
    print(f"FAIL podcast transcribe wrapper: {message}", file=sys.stderr)
    raise SystemExit(1)


if len(sys.argv) < 2:
    fail("用法：transcribe.py <音檔.mp3> [model=large-v3]")
if ENGINE is None:
    fail("找不到 generic engine，試過：" + "、".join(str(p) for p in ENGINE_CANDIDATES))
if not PROMPT_FILE.is_file():
    fail(f"找不到奎叔 prompt: {PROMPT_FILE}")

# 全量轉發 argv（含 --out-dir 等未來 flag），奎叔 prompt 注入在最後（後者優先權交 engine argparse）
command = [sys.executable, str(ENGINE), *sys.argv[1:]]
if "--prompt-file" not in sys.argv:
    command.extend(["--prompt-file", str(PROMPT_FILE)])
os.execv(sys.executable, command)
