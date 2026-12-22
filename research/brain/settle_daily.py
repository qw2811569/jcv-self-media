"""Run one offline owner ruling through the five SETTLE.md steps."""

from argparse import Namespace
from datetime import datetime
import fcntl
import math
import os
from pathlib import Path
import shutil
import sys
from zoneinfo import ZoneInfo

from owner_ruled_requests import RequestError, build_requests, load_quadrant_map, pending_episodes
from settle_store import PrivateStore, private_directory, private_file
from settlement_validation import SettlementValidationError
from storage import BrainError, atomic_write, child, json_bytes, private_root, sha256


class DailyError(BrainError):
    pass


def program_version():
    from settle import COMMIT, program_commit

    base = Path(__file__).resolve().parents[2]
    if (base / ".git").exists():
        return program_commit()
    if COMMIT.fullmatch(base.name):
        return base.name
    raise DailyError("unknown_program")


def fingerprints(root):
    result = {}

    def fail(error):
        raise error

    for directory, folders, files in os.walk(root, onerror=fail):
        for name in folders + files:
            path = Path(directory) / name
            if path.is_symlink():
                raise DailyError("unsafe_data_path")
        for name in files:
            path = child(Path(directory), name)
            result[path.relative_to(root)] = sha256(path.read_bytes())
    return result


def check(root):
    from brain import run
    return run(Namespace(action="check", data_dir=root))


def replay(store, requests, as_of, program, checked):
    """Caller holds .brain.lock. Re-run settle and publish the checked batch in one ledger write."""
    from settle import settle

    receipts = []
    additions = []
    for item in requests:
        receipt = settle(item, None, as_of, program)
        # recorded_call validated each call_id is unique within this episode.
        row, previous, changed = store.prepare_row(receipt["settlement"], json_bytes)
        if changed:
            additions.append(json_bytes(row))
        receipts.append({**receipt, "settlement": row})
    updated = previous + b"".join(additions)
    if updated != checked:
        raise DailyError("replay_mismatch")
    directory = store.root / "receipts"
    private_directory(directory)
    for receipt in receipts:
        store.save_receipt(directory, receipt, json_bytes)
    store.atomic_write(store.root / "settlements.jsonl", updated, replace=True)
    return len(additions)


def process(args, status, now):
    status["failed_step"] = 0
    if not math.isfinite(args.min_free_gib) or args.min_free_gib < 0:
        raise DailyError("invalid_disk_threshold")
    if shutil.disk_usage(args.data_dir).free < args.min_free_gib * 2**30:
        status.update(result="skipped_low_disk", error_code="low_disk")
        return
    # Import after preflight starts so an incomplete installation can still alert.
    from settle import parse_as_of, settle

    try:
        as_of = parse_as_of(args.as_of) if args.as_of is not None else now
        as_of.astimezone(now.tzinfo)
    except (ValueError, OverflowError):
        raise DailyError("invalid_as_of") from None
    status["as_of"] = as_of.isoformat()
    status["program"] = program = program_version()
    root = private_root(args.data_dir)
    if not root.is_dir():
        raise DailyError("missing_data_dir")
    private_directory(root)
    ledger = child(root, "settlements.jsonl")
    quadrant_map = load_quadrant_map(args.quadrant_map)
    episode = next(pending_episodes(args.podcast_root, ledger), None)
    if episode is None:
        status.update(result="nothing_new", failed_step=None)
        return
    status["episode"] = episode.name.upper()
    requests = build_requests(episode, quadrant_map)
    if not requests:
        raise DailyError("missing_settlement_requests")
    if requests[0]["claim"]["ep"] != status["episode"]:
        raise DailyError("episode_mismatch")

    status["failed_step"] = 1
    work = private_root(args.work_dir)
    if root in (work, *work.parents):
        raise DailyError("work_inside_data")
    run = work / f"{now:%Y%m%dT%H%M%S%f}-{episode.name}"
    run.mkdir(mode=0o700, parents=True)
    before = fingerprints(root)
    trial = PrivateStore(shutil.copytree(root, run / "copy", symlinks=True))
    if fingerprints(trial.root) != before:
        raise DailyError("fingerprint_mismatch")
    for item in requests:
        receipt = settle(item, None, as_of, program)
        if receipt["settlement"] is None:
            raise DailyError("observation_window_open")
        trial.write(receipt, json_bytes, append=True)

    status["failed_step"] = 2
    if check(trial.root):
        raise DailyError("check_failed")
    checked = (trial.root / ledger.name).read_bytes()

    status["failed_step"] = 3
    backup = shutil.copytree(root, run / "backup", symlinks=True)
    if fingerprints(backup) != before or fingerprints(root) != before:
        raise DailyError("fingerprint_mismatch")
    # Keep the final comparison and append under the same lock as other writers.
    with private_file(root / ".brain.lock", os.O_RDWR | os.O_CREAT) as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        before.setdefault(Path(".brain.lock"), sha256(b""))
        if fingerprints(root) != before:
            raise DailyError("fingerprint_mismatch")
        status["failed_step"] = 4
        status["rows_added"] = replay(PrivateStore(root), requests, as_of, program, checked)

    status["failed_step"] = 5
    if check(root):
        raise DailyError("check_failed")
    status.update(result="ok", failed_step=None)


def report(args, now, status):
    try:
        args.status_file.parent.mkdir(parents=True, exist_ok=True)
        atomic_write(args.status_file, json_bytes(status))
    except OSError as error:
        print(f"settle-daily: status_write_failed ({type(error).__name__})", file=sys.stderr)
        status.update(result="failed", failed_step=status["failed_step"] or (5 if status["rows_added"] else 0),
                      error_code="status_write_failed")
    if status["result"] == "nothing_new":
        return
    episode = status["episode"] or "未選集"
    rows = status["rows_added"]
    if status["result"] == "ok":
        message = f"{episode}寫入 {rows} 筆，check ok｜不用回"
    else:
        message = (f"{episode}在第 {status['failed_step']} 步停下：{status['error_code']}；"
                   f"正式帳寫入 {rows}｜要 HA 做：看狀態檔，決定是否人工處理")
    line = f"- {now:%Y-%m-%d %H:%M}｜brain-settle（自動）｜{args.status_file}｜{message}\n"
    args.alert_file.parent.mkdir(parents=True, exist_ok=True)
    fd = os.open(args.alert_file, os.O_CREAT | os.O_APPEND | os.O_RDWR | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, "a+b") as stream:
        fcntl.flock(fd, fcntl.LOCK_EX)
        size = os.fstat(fd).st_size
        if size and os.pread(fd, 1, size - 1) != b"\n":
            line = "\n" + line
        stream.write(line.encode())


def run_daily(args):
    now = datetime.now(ZoneInfo("Asia/Taipei"))
    status = {"schema": "brain-settle-daily/v1", "ran_at": now.isoformat(),
              "as_of": now.isoformat() if args.as_of is None else None, "program": None, "result": "failed",
              "episode": None, "rows_added": 0, "failed_step": 0, "error_code": None}
    if args.status_file.resolve() == args.alert_file.resolve():
        raise DailyError("unsafe_output_path")
    for path in (args.status_file, args.alert_file):
        if (path.is_symlink() or path.resolve() == args.quadrant_map.resolve()
                or path.resolve().is_relative_to(args.data_dir.resolve())
                or path.resolve().is_relative_to(args.podcast_root.resolve())
                or (path.exists() and (not path.is_file() or path.stat().st_nlink != 1))):
            raise DailyError("unsafe_output_path")
    try:
        process(args, status, now)
    except (DailyError, RequestError) as error:
        status["error_code"] = str(error)
    except SettlementValidationError as error:
        status["error_code"] = error.codes[0]
    except ImportError:
        status["error_code"] = "missing_dependency"
    except Exception as error:
        # The unattended job must replace a stale success without disclosing input values.
        print(f"settle-daily: {type(error).__name__}", file=sys.stderr)
        status["error_code"] = ("preflight_failed", "settle_failed", "check_failed",
                                "backup_failed", "settle_failed", "check_failed")[status["failed_step"]]
    report(args, now, status)
    return {"ok": 0, "nothing_new": 0, "skipped_low_disk": 3, "failed": 1}[status["result"]]
