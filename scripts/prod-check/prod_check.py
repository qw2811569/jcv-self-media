"""Read-only self-media checks for ha-pending. Run with /Volumes/JCV-Projects/runtime/_toolchains/python-3.14.11/bin/python3.14 -I -B."""
import argparse
from datetime import date, datetime, timedelta, timezone
import json
from pathlib import Path
import re
import socket
import stat


TAIPEI = timezone(timedelta(hours=8))
RUNTIME = Path("/Volumes/JCV-Projects/runtime")
# The job runs once a day; 36 hours allows one late run but not a missed day.
SETTLE_MAX_AGE = timedelta(hours=36)


def timestamp(value):
    # Python 3.9 needs a colon in the MCP log's %z offset and rejects Z.
    if value.endswith("Z"):
        value = value[:-1] + "+00:00"
    else:
        value = re.sub(r"([+-][0-9]{2})([0-9]{2})\Z", r"\1:\2", value)
    dt = datetime.fromisoformat(value)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=TAIPEI)
    return dt.astimezone(TAIPEI)


def allowed(path):
    return not any(part.lower() == ".config" or part.lower().startswith(".env") for part in path.parts)


def checked(path):
    # Check overrides and symlink targets before opening any data.
    if not allowed(path):
        raise PermissionError
    try:
        target = path.resolve()
    except RuntimeError as exc:  # symlink loop on Python 3.9
        raise OSError from exc
    if not allowed(target):
        raise PermissionError
    return target


def entries(directory):
    directory = checked(directory)
    try:
        children = list(directory.iterdir())
    except (FileNotFoundError, NotADirectoryError):
        return []
    return [p for p in children if allowed(p)]


def regular(path):
    info = path.stat()
    if not stat.S_ISREG(info.st_mode):
        raise OSError
    return info


def read(path):
    path = checked(path)
    regular(path)
    return path.open(encoding="utf-8")


def ledger_files(root):
    for path in entries(root):
        if (path.name in {"settlements.jsonl", "holdout-protected.jsonl", "known-corrections.json"}
                or path.match("reconcile-*.jsonl")):
            yield checked(path)
    pending = [root / "strategies"]
    while pending:
        for path in entries(pending.pop()):
            if path.is_symlink():
                raise OSError
            if stat.S_ISDIR(path.stat().st_mode):
                pending.append(path)
            else:
                yield path


def latest_check(root):
    latest = None
    for path in entries(root / "receipts"):
        # .integrity.json is a checkpoint filename, not a receipt.
        if path.name.startswith(".") or path.suffix != ".json":
            continue
        with read(path) as stream:
            receipt = json.load(stream)
        # Settlement receipts share this directory and have no action field.
        if receipt.get("action") != "check":
            continue
        recorded = timestamp(receipt["recorded_at"])
        if latest is None or recorded > latest[0]:
            latest = recorded, receipt
    return latest


def settlement_count(root):
    try:
        stream = read(root / "settlements.jsonl")
    except FileNotFoundError:
        return 0
    count = 0
    with stream:
        for line in stream:
            if line.strip():
                if not isinstance(json.loads(line), dict):
                    raise ValueError
                count += 1
    return count


def strategy(root):
    count = settlement_count(root)
    try:
        modified = max((regular(p).st_mtime_ns for p in ledger_files(root)), default=None)
    except OSError:
        if not count:
            return "empty", None, "沒有結算資料"
        raise
    latest = (datetime.fromtimestamp(modified // 1_000_000_000, TAIPEI).date().isoformat()
              if modified is not None else None)
    if not count:
        return "empty", latest, "沒有結算資料"
    if modified is None:
        raise OSError

    result = latest_check(root)
    if result is None:
        return "log_error", latest, "沒有檢查收據"
    recorded, receipt = result
    if not isinstance(receipt["ok"], bool) or not isinstance(receipt["errors"], list):
        raise ValueError
    problems = []
    if not receipt["ok"]:
        problems.append(f"檢查錯誤 {len(receipt['errors'])} 筆")
    if modified > round(recorded.timestamp() * 1_000_000) * 1000:
        problems.append("最後寫入後沒有跑檢查")
    if problems:
        return "log_error", latest, "，".join(problems)
    return "ok", latest, f"結算 {count} 列，檢查通過"


def log_summary(path, now):
    cutoff = now - timedelta(days=7)
    latest = None
    errors = invalid = pending = 0
    with read(path) as stream:
        for line in stream:
            try:
                row = json.loads(line)
                when = timestamp(row["t"])
            except (ValueError, KeyError, TypeError, AttributeError):
                pending += 1
                continue
            # Undated traceback lines are bounded by the next timestamp.
            # For a trailing block the file's mtime is the only upper bound.
            if when >= cutoff:
                invalid += pending
            pending = 0
            if row.get("repo") != "self-media":
                continue
            if row.get("result") != "ok":
                if cutoff <= when <= now:
                    errors += 1
            elif row.get("tool") == "build" and (latest is None or when > latest):
                latest = when
    if pending and regular(checked(path)).st_mtime >= cutoff.timestamp():
        invalid += pending
    return latest.date().isoformat() if latest else None, errors, invalid


def listening(port):
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as connection:
            connection.settimeout(1)
            connection.connect(("127.0.0.1", port))
        return True
    except OSError:
        return False


def live(content, adapter, log, port, now):
    empty = not entries(content / "stock-reports")
    problems = []
    try:
        latest, errors, invalid = log_summary(log, now)
    except OSError:
        latest = None
        problems.append("無法讀取服務紀錄")
    except (ValueError, OverflowError, RecursionError):
        latest = None
        problems.append("服務紀錄格式錯誤")
    else:
        if errors:
            problems.append(f"近七天服務錯誤 {errors} 行")
        if invalid:
            problems.append(f"近七天紀錄格式異常 {invalid} 行")
    if empty:
        return "empty", latest, "沒有正式研報"
    if not listening(port):
        problems.append("服務埠無法連線")
    if not checked(adapter / "live-edit/render.mjs").is_file():
        problems.append("缺少渲染程式")
    if not checked(adapter / "node_modules/playwright").is_dir():
        problems.append("缺少瀏覽器套件")
    if problems:
        return "log_error", latest, "，".join(problems)
    return "ok", latest, "服務正常"


def market(root):
    paths = [p for directory in entries(root / "rows/price")
             for p in entries(directory) if p.suffix == ".jsonl"]
    if not any(re.fullmatch(r"[0-9]{4}\.jsonl", p.name) for p in paths):
        return "empty", None, "沒有行情資料"
    latest = None
    for path in paths:
        with read(path) as stream:
            for line in stream:
                if not line.strip():
                    continue
                day = date.fromisoformat(json.loads(line)["date"])
                if latest is None or day > latest:
                    latest = day
    if latest is None:
        return "empty", None, "沒有行情資料"
    return "ok", latest.isoformat(), f"不排程，研究要用才抓，共 {len(paths)} 檔"


def rk_macbook(path, cutoff):
    try:
        with read(path) as stream:
            data = json.load(stream)
    except FileNotFoundError:
        return "empty", None, "MacBook 尚未回報"

    rk = data.get("macbook_versions", {}).get("rk")
    if rk is None:
        return "empty", None, "回報沒有 rk 欄位"
    received = timestamp(data["received_at"])
    if received < cutoff:
        return "stale", received.isoformat(), "MacBook 超過 70 分鐘沒回報"
    if rk.get("error"):
        return "log_error", None, "讀不到 rk 版本"
    current = rk.get("current")
    sha = current.rsplit("/", 1)[-1] if isinstance(current, str) else ""
    if not re.fullmatch(r"[0-9a-fA-F]{40}", sha):
        return "log_error", None, "rk 版本格式不明"
    return "ok", received.isoformat(), f"rk {sha[:12]}"


def daily_settle(path, now):
    try:
        with read(path) as stream:
            data = json.load(stream)
    except FileNotFoundError:
        return "empty", None, "還沒有執行紀錄"
    if data["schema"] != "brain-settle-daily/v1":
        raise ValueError
    ran = timestamp(data["ran_at"])
    # The job may finish while this check runs, so a slightly later time is not an error.
    if ran > now + timedelta(minutes=5):
        raise ValueError
    latest = ran.isoformat(timespec="seconds")
    if ran < now - SETTLE_MAX_AGE:
        return "stale", latest, "超過 36 小時沒有執行"
    result, rows = data["result"], data["rows_added"]
    if type(rows) is not int or not 0 <= rows <= 999:
        raise ValueError
    if result == "nothing_new":
        return "ok", latest, "沒有待結算的集數"
    episode = data["episode"] or "未選集"
    if not re.fullmatch(r"EP[0-9]{1,6}|未選集", episode):
        raise ValueError
    if result == "ok":
        return "ok", latest, f"{episode} 寫入 {rows} 筆，檢查通過"
    code = data["error_code"]
    step = data["failed_step"]
    if (result not in {"failed", "skipped_low_disk"} or type(step) is not int or not 0 <= step <= 5
            or not re.fullmatch(r"[a-z0-9_]{1,60}", code)):
        raise ValueError
    return "log_error", latest, f"{episode} 停在第 {step} 步：{code}，已寫 {rows} 筆"


def item(key, name, inspect, *args, expected=None):
    try:
        status, latest, detail = inspect(*args)
    except OSError:
        status, latest, detail = "log_error", None, "檔案讀取失敗"
    except (ValueError, TypeError, KeyError, AttributeError, OverflowError, RecursionError):
        status, latest, detail = "log_error", None, "資料格式錯誤"
    return dict(id=key, name=name, status=status, latest=latest,
                expected=expected if status == "stale" else None, detail=detail)


def report(ledger, content, adapter, log, port, prices, deploy_drift, settle_status, now):
    cutoff = now.astimezone(TAIPEI) - timedelta(minutes=70)
    return {
        "schema": "jcv.prod-check/v1",
        "repo": "jcv-self-media",
        "checked_at": now.astimezone(TAIPEI).isoformat(timespec="seconds"),
        "items": [
            item("strategy-ledger", "策略帳本", strategy, ledger),
            item("selfmedia-live", "自媒體正式內容（live-edit）", live, content, adapter, log, port, now),
            item("market-data", "行情資料庫", market, prices),
            item("rk-macbook", "MacBook rk 研究工具箱", rk_macbook, deploy_drift, cutoff,
                 expected=cutoff.isoformat()),
            item("daily-settle", "本人開獎每日入帳", daily_settle, settle_status, now,
                 expected=(now.astimezone(TAIPEI) - SETTLE_MAX_AGE).isoformat(timespec="seconds")),
        ],
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ledger", type=Path, default=RUNTIME / "strategy-brain")
    parser.add_argument("--content", type=Path, default=RUNTIME / "live-edit/content/self-media")
    parser.add_argument("--adapter", type=Path, default=RUNTIME / "live-edit/selfmedia-adapters/self-media")
    parser.add_argument("--log", type=Path, default=Path.home() / "Library/Logs/jcv-live-edit/mcp.err.log")
    parser.add_argument("--port", type=int, default=18209)
    parser.add_argument("--market", type=Path, default=RUNTIME / "market-data")
    parser.add_argument("--deploy-drift", type=Path,
                        default=RUNTIME / "jcv-ops/state/macbook-monitors/deploy-drift.json")
    parser.add_argument("--settle-status", type=Path,
                        default=RUNTIME / "jcv-self-media/brain-settle/state/status.json")
    args = parser.parse_args()
    data = report(args.ledger, args.content, args.adapter, args.log, args.port,
                  args.market, args.deploy_drift, args.settle_status, datetime.now(TAIPEI))
    print(json.dumps(data, ensure_ascii=False))


if __name__ == "__main__":
    main()
