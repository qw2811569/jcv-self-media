#!/usr/bin/env python3
"""Cowork 交接收據（.tmp/post-close/cowork-handoff-latest.json）的 producer writer。

原本這段 python 內嵌在 tools/post-close-trigger.sh 的 heredoc 裡。拆出來的理由只有一個：
它跟 tools/lib/cowork-handoff-receipt.mjs 的 reconcile 是**同一個檔案的兩個真實 writer**，
要證明兩邊真的序列化，就得能從外面把這支單獨跑起來跟 node 那支對撞。內嵌在 heredoc 裡
只能整條 post-close-trigger.sh 一起跑，量不到 writer 對 writer 的交錯。

三件事跟舊版不同（其餘欄位、status 語意、exit code 一字不變）：

1. 兩個 writer 共用同一把 mkdir 鎖（RECEIPT_LOCK_DIRNAME），臨界區只有
   「讀舊檔 → 存檔舊 bytes → 原子替換」。取不到鎖就短暫重試，重試完仍拿不到就回
   BUSY_EXIT 並且**一個 byte 都不寫**。不看 mtime、不判斷 PID 過期、不搶鎖——
   自動搶鎖會讓「誰在寫」變成用猜的。
2. 覆寫之前先把舊那份的**原始 bytes**存進 cowork-handoff-history/objects/<sha256>.json。
   舊版直接 os.replace 掉，被換掉的那一份就永遠消失了。
3. history 指標陣列沿用舊檔那一份再接一筆。指標很小，原始 bytes 在 objects/ 裡。

不做的事：不碰 .tmp/post-close/latest.json（錄音 raw witness），不改 status 的判定規則，
不讀 staged 來源，不判定 recording_ready。
"""

import hashlib
import json
import os
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

# 與 tools/lib/cowork-handoff-receipt.mjs 的 RECEIPT_LOCK_DIRNAME／HISTORY_* 必須逐字相等。
# 測試 `兩個 writer 的鎖名與 history 佈局逐字相同` 盯著這四個值。
RECEIPT_LOCK_DIRNAME = ".cowork-handoff-receipt.lock"
HISTORY_DIRNAME = "cowork-handoff-history"
HISTORY_OBJECTS_DIRNAME = "objects"
HISTORY_INDEX_BASENAME = "index.jsonl"

# 40 × 0.05s ≈ 2s。對手是 reconcile 的臨界區（讀一個小 JSON、寫一個小檔），2s 綽綽有餘；
# 真的等不到就是有東西卡住，那要人看一眼，不是自動搶。
LOCK_ATTEMPTS = 40
LOCK_SLEEP_SECONDS = 0.05
BUSY_EXIT = 75
REFUSE_EXIT = 2

USAGE = "usage: write-cowork-handoff-receipt.py <target> <episode> <prepare_rc> <check_rc> <run_id>"


def now_iso():
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def refuse(message, code=REFUSE_EXIT):
    print(f"COWORK_HANDOFF_RECEIPT_REFUSED {message}", file=sys.stderr)
    raise SystemExit(code)


def assert_not_symlink(target: Path, label: str):
    if target.is_symlink():
        refuse(f"{label} 是 symlink，拒絕動作：{target}")


def acquire_lock(directory: Path) -> Path:
    lock_dir = directory / RECEIPT_LOCK_DIRNAME
    for attempt in range(LOCK_ATTEMPTS):
        try:
            os.mkdir(lock_dir)
            return lock_dir
        except FileExistsError:
            if attempt == LOCK_ATTEMPTS - 1:
                break
            time.sleep(LOCK_SLEEP_SECONDS)
        except OSError as error:
            refuse(f"無法建立收據 writer lock：{error}")
    print(
        "COWORK_HANDOFF_RECEIPT_BUSY 另一個收據 writer 持有 "
        f"{lock_dir}；本輪未寫入任何東西，也未搶鎖（不看 mtime、不判 PID 過期）",
        file=sys.stderr,
    )
    raise SystemExit(BUSY_EXIT)


def archive_prior_bytes(root: Path, directory: Path, raw: bytes, digest: str, prior, archived_by: str):
    """把被取代那一份的原始 bytes 存成 content-addressed object，回傳指標。"""
    history_dir = directory / HISTORY_DIRNAME
    objects_dir = history_dir / HISTORY_OBJECTS_DIRNAME
    assert_not_symlink(history_dir, "history 目錄")
    assert_not_symlink(objects_dir, "history objects 目錄")
    objects_dir.mkdir(parents=True, exist_ok=True)

    object_path = objects_dir / f"{digest}.json"
    assert_not_symlink(object_path, "history object")
    if object_path.exists():
        if not object_path.is_file():
            refuse(f"history object 不是一般檔案：{object_path}")
        existing = object_path.read_bytes()
        if hashlib.sha256(existing).hexdigest() != digest:
            refuse(f"history object 內容與檔名 hash 不符，拒絕動作（archive 被外力改過）：{object_path}")
    else:
        temporary = object_path.with_name(f"{object_path.name}.tmp-{os.getpid()}")
        with open(temporary, "xb") as handle:
            handle.write(raw)
        os.replace(temporary, object_path)

    pointer = {
        "archived_at": now_iso(),
        "sha256": digest,
        "bytes": len(raw),
        "path": str(object_path.relative_to(root)).replace(os.sep, "/"),
        "archived_by": archived_by,
    }
    index_path = history_dir / HISTORY_INDEX_BASENAME
    assert_not_symlink(index_path, "history index")
    entry = dict(pointer)
    entry["episode"] = prior.get("episode") if isinstance(prior, dict) else None
    entry["run_id"] = prior.get("run_id") if isinstance(prior, dict) else None
    with open(index_path, "a", encoding="utf-8") as handle:
        handle.write(json.dumps(entry, ensure_ascii=False) + "\n")
    return pointer


def main(argv):
    if len(argv) != 6:
        refuse(USAGE)
    target = Path(argv[1])
    episode = argv[2]
    prepare_rc, check_rc = int(argv[3]), int(argv[4])
    run_id = argv[5]

    directory = target.parent
    # podcast root：收據固定住在 <root>/.tmp/post-close/，history 指標的相對路徑要跟
    # node 那側 path.relative(root, objectPath) 算出來的字串逐字相同，兩邊才對得起來。
    root = directory.parent.parent
    directory.mkdir(parents=True, exist_ok=True)
    assert_not_symlink(target, "cowork 交接收據")

    lock_dir = acquire_lock(directory)
    try:
        history = []
        prior_pointer = None
        if target.exists():
            if not target.is_file():
                refuse(f"cowork 交接收據不是一般檔案：{target}")
            raw = target.read_bytes()
            digest = hashlib.sha256(raw).hexdigest()
            try:
                prior = json.loads(raw.decode("utf-8"))
            except (UnicodeDecodeError, json.JSONDecodeError):
                # 讀不動的舊檔照樣要把原始 bytes 存起來——那正是之後要拿來看的東西。
                prior = None
            if isinstance(prior, dict) and isinstance(prior.get("history"), list):
                history = list(prior["history"])
            prior_pointer = archive_prior_bytes(
                root, directory, raw, digest, prior if isinstance(prior, dict) else {},
                f"producer:{run_id}",
            )
        if prior_pointer is not None:
            history.append(prior_pointer)

        history_relative = str((directory / HISTORY_DIRNAME).relative_to(root)).replace(os.sep, "/")
        receipt = {
            "schema_version": "post-close-cowork-handoff/v1",
            "episode": episode,
            "run_id": run_id,
            "checked_at": now_iso(),
            "status": "RESEARCH_INPUT_READY" if prepare_rc == 0 and check_rc == 0 else "BLOCKED",
            # status 講的只有「研究原料交接這一步」。錄音稿、自審、Notion 都不在它的射程內，
            # 讀收據的人在最上面就看得到這句，才不會把 RESEARCH_INPUT_READY 讀成「整集完成」。
            "status_scope": "research-input-handoff-only",
            "prepare_exit_code": prepare_rc,
            "check_exit_code": check_rc,
            # 這一輪只有 producer 寫過，還沒有人對帳過現在的產出物。不是「沒有漂移」。
            "current_delivery_state": "NOT_RECONCILED",
            "current_observed_at": None,
            "brief_path": f"{episode}/cowork/brief.research.json",
            "cowork_execution_verified": False,
            "history_archive": {
                "dir": history_relative,
                "index": f"{history_relative}/{HISTORY_INDEX_BASENAME}",
                "note": "history[] 只是指標；被取代那一份的原始 bytes 在 dir/objects/<sha256>.json",
            },
            "history": history,
        }
        temporary = target.with_name(f"{target.name}.tmp-{os.getpid()}")
        temporary.write_text(json.dumps(receipt, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        os.replace(temporary, target)
    finally:
        try:
            os.rmdir(lock_dir)
        except OSError:
            pass
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
