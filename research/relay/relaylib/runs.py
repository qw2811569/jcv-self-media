"""讀一輪的產物：每個檔都先核收據裡的指紋，改過就不給用。"""

from __future__ import annotations

from pathlib import Path
import re

from . import jsjson
from .common import RelayError, sha256

RUN_ID = re.compile(r"run-[0-9a-f]{16}\Z")


def load(state_dir, run_id):
    run_dir = Path(state_dir) / "runs" / run_id
    if not RUN_ID.match(run_id) or not run_dir.is_dir():
        raise RelayError("run_unknown")
    loaded = {}
    try:
        receipt = jsjson.loads((run_dir / "receipt.json").read_bytes())
        for name, digest in receipt["files"].items():
            raw = (run_dir / name).read_bytes()
            if sha256(raw) != digest:
                raise RelayError("run_file_changed", run_id + "/" + name)
            # 各家原始回覆只核指紋：內容不可信，後面的步驟也不讀它。
            if not name.startswith("answer-"):
                loaded[name] = (jsjson.loads(raw), len(raw), digest)
    except OSError:
        raise RelayError("run_file_missing", run_id) from None
    return receipt, loaded


def ids(state_dir):
    root = Path(state_dir) / "runs"
    return sorted(p.name for p in root.iterdir() if RUN_ID.match(p.name)) if root.is_dir() else []
