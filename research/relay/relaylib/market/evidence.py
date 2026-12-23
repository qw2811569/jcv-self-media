"""Collect one reproducible manifest using the offline card and scan commands."""

from argparse import Namespace
import os
from pathlib import Path
import re
import subprocess

from .. import jsjson, toolbox
from ..common import RelayError, TW_CODE, locked, sha256, taipei_now, write_atomic
from . import calendar, card
from .store import safe_path


def candidate_codes(path):
    codes = []
    for line in safe_path(path).read_text(encoding="utf-8-sig").splitlines():
        if not line.strip():
            continue
        code = re.split(r"[\s,]+", line.strip(), maxsplit=1)[0]
        if not TW_CODE.fullmatch(code) or code in codes:
            raise RelayError("invalid_candidate_code")
        codes.append(code)
    if not codes:
        raise RelayError("market_scan_empty")
    return codes


def tool_commit():
    relay = Path(__file__).resolve().parents[2]
    env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
    env.update(GIT_NO_REPLACE_OBJECTS="1", GIT_OPTIONAL_LOCKS="0")

    if not any(os.path.lexists(parent / ".git") for parent in (relay, *relay.parents)):
        install_root = Path.home() / ".local/share/rk"
        entry = relay / "rk.py"
        if (relay.parent == install_root and re.fullmatch("[0-9a-f]{40}", relay.name)
                and entry.is_file() and entry.resolve() == entry):
            return relay.name, "install_dir"
        raise RelayError("market_tool_commit_unknown")

    def git(*args):
        result = subprocess.run(["git", "-C", str(relay), *args], capture_output=True, text=True, env=env)
        if result.returncode:
            raise RelayError("market_tool_commit_unknown")
        return result.stdout.strip()

    if git("rev-parse", "--show-prefix") != "research/relay/":
        raise RelayError("market_tool_commit_unknown")
    git("ls-files", "--error-unmatch", "--", "rk.py", "relaylib/market/evidence.py")
    git("diff", "--quiet", "HEAD", "--", "rk.py", "relaylib", "pins")
    commit = git("rev-parse", "HEAD")
    if not re.fullmatch("[0-9a-f]{40}", commit):
        raise RelayError("market_tool_commit_unknown")
    return commit, "git"


def save_snapshots(folder, snapshots, scan):
    # All conflicts must be found before writing the first new file. A prior
    # signed manifest continues to identify the same card and scan after retries.
    with locked(folder, "evidence"):
        pending = []
        for path, raw, digest in snapshots:
            safe_path(path)
            if not path.exists():
                pending.append((path, raw))
                continue
            old = jsjson.loads(path.read_bytes())
            if (not isinstance(old, dict) or old.get("schema") != "rk-card/v1"
                    or old.get("card_sha256") != digest or jsjson.fingerprint(old.get("body")) != digest):
                raise RelayError("market_evidence_snapshot_conflict")
        scan_path = safe_path(folder / "scan.json")
        if not scan_path.exists():
            pending.append((scan_path, scan))
        elif scan_path.read_bytes() != scan.encode("utf-8"):
            raise RelayError("market_evidence_snapshot_conflict")
        for path, raw in pending:
            write_atomic(path, raw)


def run(args, **dependencies):
    commit, proof = tool_commit()
    codes = candidate_codes(args.candidates)
    card.cutoff_time(args.as_of)
    clock_fn = dependencies.get("clock") or taipei_now
    as_of = calendar.resolve_as_of(args.as_of, clock_fn())
    root = card.private_folder(args.market_dir or os.environ.get("RK_MARKET_DIR")
                               or toolbox.resolve_rk_home(args.home) / "market")
    folder = card.private_folder(card.private_folder(root / "cards") / as_of)
    options = dict(home=args.home, market_dir=root, as_of=as_of, offline=True, json=True, sort=None)
    entries = []
    snapshots = []
    for code in codes:
        raw, status = card.run(Namespace(command="card", company=code, **options), **dependencies)
        document = jsjson.loads(raw)
        body = document["body"]
        path = folder / (code + ".json")
        snapshots.append((path, raw, document["card_sha256"]))
        entries.append({"code": code, "card_sha256": document["card_sha256"], "path": path.relative_to(root).as_posix(),
                        "exit_code": status, "missing_datasets": sorted({g["dataset"] for g in body["missing"]})})

    # A comma also disambiguates a single code from scan's candidate-file option.
    scan, status = card.run(Namespace(command="scan", company=",".join(codes) + ",", **options), **dependencies)
    if [(r["code"], r["card_sha256"]) for r in jsjson.loads(scan)["rows"]] != [
            (r["code"], r["card_sha256"]) for r in entries]:
        raise RelayError("market_cache_changed")
    manifest = {"schema": "rk-evidence/v1", "as_of": as_of, "tool_commit": commit,
                "tool_commit_proof": proof, "cards": entries, "scan_sha256": sha256(scan)}
    rendered = jsjson.pretty(manifest)
    if card.BANNED.search(rendered):
        raise RelayError("market_evidence_source_word")
    save_snapshots(folder, snapshots, scan)
    return rendered, status
