"""Record and verify private, offline rk card snapshots."""

import argparse
from datetime import datetime, time
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import sys

RELAY = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(RELAY))
from relaylib import jsjson
from relaylib.common import RelayError, TAIPEI, TW_CODE, is_iso_date, locked, parse_time, sha256, write_atomic


def cutoff(value):
    if is_iso_date(value):
        return datetime.combine(datetime.fromisoformat(value).date(), time(23, 59, 59), TAIPEI)
    return parse_time(value)


def private_root(value):
    path = Path(value).expanduser().absolute()
    for parent in (path, *path.parents):
        if (parent.is_symlink() or parent.name in (".git", "..")
                or (parent / ".git").exists() or (parent / ".git").is_symlink()
                or ((parent / "HEAD").is_file() and (parent / "objects").is_dir())):
            raise ValueError("unsafe_market_dir")
    return path


def private_directory(path, create):
    if create:
        path.mkdir(mode=0o700, exist_ok=True)
    info = path.lstat()
    if not stat.S_ISDIR(info.st_mode) or info.st_uid != os.getuid() or info.st_mode & 0o077:
        raise ValueError("unsafe_market_dir")


def offline_card(code, as_of, root):
    result = subprocess.run([sys.executable, str(RELAY / "rk.py"), "card", code,
                             "--as-of", as_of, "--offline", "--json"],
                            env={**os.environ, "RK_MARKET_DIR": str(root)}, capture_output=True)
    if result.returncode not in (0, 3):
        raise subprocess.CalledProcessError(result.returncode, "rk card")
    try:
        card = jsjson.loads(result.stdout)
        card["card_exit"] = result.returncode
        if result.returncode == 3:
            # Only a fully validated card distinguishes data gaps from a missing card.
            card_entry(code, as_of, card)
        return card
    except (KeyError, TypeError, ValueError, RelayError):
        if result.returncode == 3:
            raise subprocess.CalledProcessError(3, "rk card") from None
        raise


def missing_datasets(gaps):
    if not isinstance(gaps, list):
        raise ValueError("invalid_missing")
    pairs = set()
    for gap in gaps:
        dataset, reason = gap["dataset"], gap["reason"]
        if not all(isinstance(value, str) and value for value in (dataset, reason)):
            raise ValueError("invalid_missing")
        pairs.add((dataset, reason))
    return [{"dataset": dataset, "reason": reason} for dataset, reason in sorted(pairs)]


def industry_basis(body, missing):
    if "industry_basis" in body:
        basis = body["industry_basis"]
        if (not isinstance(basis, dict) or basis.keys() != {"basis", "snapshot_date"}
                or basis["basis"] != "later_snapshot" or not is_iso_date(basis["snapshot_date"])):
            raise ValueError("invalid_industry_basis")
        return "later_snapshot"
    # Offline cards use no_data for an absent mapping. A null index value
    # can give the same reason, but leaves an index row in the metric inputs.
    if {"dataset": "industry_index", "reason": "no_data"} in missing:
        if not any(ref.get("dataset") == "industry_index" for metric in body["sections"]["swing"]
                   for ref in metric.get("inputs", [])):
            return "none"
    return "as_of"


def basis_counts(entries):
    counts = dict.fromkeys(("as_of", "later_snapshot", "none"), 0)
    for entry in entries:
        counts[entry["industry_basis"]] += 1
    return counts


def card_entry(code, as_of, card):
    body = card["body"]
    if (card["schema"] != "rk-card/v1" or body["code"] != code
            or cutoff(body["as_of"]) != cutoff(as_of)
            or not re.fullmatch("[a-f0-9]{64}", body["inputs_sha256"])
            or card["card_sha256"] != jsjson.fingerprint(body)):
        raise ValueError("invalid_card")
    indicators = {}
    for horizon in ("short", "swing", "medium"):
        for item in body["sections"][horizon]:
            if "id" not in item:
                continue
            key = item["id"]
            if not re.fullmatch(r"[a-z][a-z0-9_.-]*", key) or key in indicators:
                raise ValueError("invalid_indicator_id")
            indicators[key] = jsjson.fingerprint(item)
    for item in body["directions"]:
        key = item["id"]
        if key not in indicators:
            raise ValueError("unknown_direction_id")
        indicators[key] = jsjson.fingerprint([indicators[key], item])
    missing = missing_datasets(body.get("missing", []))
    return {"code": code, "card_sha256": card["card_sha256"],
            "inputs_sha256": body["inputs_sha256"], "indicators": indicators,
            "industry_basis": industry_basis(body, missing),
            "missing": missing, "card_exit": card.get("card_exit", 0)}


def validate_codes(codes):
    if (not isinstance(codes, list) or not codes or len(set(codes)) != len(codes)
            or not all(isinstance(code, str) and TW_CODE.fullmatch(code) for code in codes)):
        raise ValueError("invalid_codes")


def manifest_path(root, name, create):
    if not re.fullmatch(r"[\w-][\w.-]{0,79}", name):
        raise ValueError("invalid_name")
    for directory in (root, root / "regression", root / "regression" / name):
        private_directory(directory, create)
    return directory / "manifest.json"


def read_manifest(path):
    descriptor = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(descriptor, "rb") as stream:
        info = os.fstat(stream.fileno())
        if (not stat.S_ISREG(info.st_mode) or info.st_nlink != 1
                or info.st_uid != os.getuid() or info.st_mode & 0o077):
            raise ValueError("unsafe_manifest")
        return jsjson.loads(stream.read())


def record(path, codes, as_of, root, produce):
    validate_codes(codes)
    cutoff(as_of)
    entries = [card_entry(code, as_of, produce(code, as_of, root)) for code in codes]
    manifest = {"schema": "rk-card-regression/v1", "as_of": as_of, "cards": entries}
    with locked(path.parent, "regression"):
        try:
            if read_manifest(path) != manifest:
                return 3, {"error": "baseline_exists"}
        except FileNotFoundError:
            write_atomic(path, jsjson.canonical(manifest) + "\n")
    return 0, {"recorded": len(entries), "by_industry_basis": basis_counts(entries)}


def verify(path, root, produce):
    manifest = read_manifest(path)
    if manifest["schema"] != "rk-card-regression/v1":
        raise ValueError("invalid_manifest")
    as_of, entries = manifest["as_of"], manifest["cards"]
    cutoff(as_of)
    validate_codes([entry["code"] for entry in entries])
    changes = []
    current = []
    for old in entries:
        code = old["code"]
        old.setdefault("missing", [])
        old.setdefault("card_exit", 0)
        try:
            new = card_entry(code, as_of, produce(code, as_of, root))
        except subprocess.CalledProcessError as error:
            if error.returncode != 3:
                raise
            changes.append({"code": code, "missing": "card"})
            continue
        current.append(new)
        old.setdefault("industry_basis", new["industry_basis"])
        if new != old:
            diff = sorted(key for key in new["indicators"].keys() | old["indicators"].keys()
                          if new["indicators"].get(key) != old["indicators"].get(key))
            if not all(re.fullmatch(r"[a-z][a-z0-9_.-]*", key) for key in diff):
                raise ValueError("invalid_manifest")
            changes.append({"code": code, "indicators": diff, "fields": [
                key for key in ("card_sha256", "inputs_sha256", "missing", "card_exit", "industry_basis")
                if new[key] != old[key]]})
    return (3 if changes else 0), {"checked": len(entries), "changed": changes,
                                   "by_industry_basis": basis_counts(current)}


def receipt(root, path, action, status, report):
    manifest = read_manifest(path)
    data = {"action": action, "name": path.parent.name, "as_of": manifest["as_of"],
            "manifest_sha256": sha256(jsjson.canonical(manifest) + "\n"), "exit_code": status,
            "result_sha256": jsjson.fingerprint(report), "cards": [
                {"code": card["code"], "card_sha256": card["card_sha256"], "inputs_sha256": card["inputs_sha256"],
                 "missing": missing_datasets(card.get("missing", []))} for card in manifest["cards"]]}
    directory = root / "receipts"
    private_directory(directory, True)
    day = datetime.now(TAIPEI).date().isoformat()
    write_atomic(directory / f"{day}-regression-{jsjson.fingerprint(data)[:12]}.json", jsjson.canonical(data) + "\n")


def main(argv=None, produce=offline_card):
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    for action in ("record", "verify"):
        command = commands.add_parser(action)
        command.add_argument("--name", required=True)
        command.add_argument("--market-dir", type=Path)
        if action == "record":
            command.add_argument("--codes", required=True, help="comma-separated stock codes")
            command.add_argument("--as-of", required=True)
    args = parser.parse_args(argv)
    try:
        root = private_root(args.market_dir or os.environ.get("RK_MARKET_DIR")
                            or Path(os.environ.get("RK_HOME", "~/rk-data")) / "market")
        path = manifest_path(root, args.name, args.command == "record")
        if args.command == "record":
            status, report = record(path, args.codes.split(","), args.as_of, root, produce)
        else:
            status, report = verify(path, root, produce)
        receipt(root, path, args.command, status, report)
    except FileNotFoundError:
        status, report = 3, {"error": "missing_input"}
    except subprocess.CalledProcessError as error:
        status = error.returncode if error.returncode in (3, 42, 43) else 2
        report = {"error": "offline_card_failed"}
    except (KeyError, TypeError, ValueError, OSError, RelayError):
        status, report = 2, {"error": "invalid_regression_input"}
    print(json.dumps(report, sort_keys=True))
    return status


if __name__ == "__main__":
    sys.exit(main())
