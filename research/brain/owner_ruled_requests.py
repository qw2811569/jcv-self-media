"""Build a complete episode of offline owner-ruled requests."""

from datetime import datetime, timezone
import os
from pathlib import Path
import re

from storage import jsonl, parse_json, sha256


ROSTER = "published-calls.json"
RESULT = "owner-ruled-result.json"


class RequestError(ValueError):
    pass


def load_quadrant_map(path):
    try:
        data = parse_json(path.read_bytes())
    except (OSError, ValueError):
        raise RequestError("quadrant_map_invalid") from None
    if not isinstance(data, dict) or not data or not data.keys() <= {"2", "3", "4"}:
        raise RequestError("quadrant_map_invalid")
    for fields in data.values():
        if (not isinstance(fields, dict) or set(fields) != {"strategy_id", "direction"}
                or not isinstance(fields["strategy_id"], str)
                or not re.fullmatch(r"[a-z0-9][a-z0-9_-]{0,159}", fields["strategy_id"])
                or not isinstance(fields["direction"], str) or not fields["direction"].strip()):
            raise RequestError("quadrant_map_invalid")
    return {int(key): value for key, value in data.items()}


def document(path):
    try:
        with path.open("rb") as stream:
            raw = stream.read()
            modified = os.fstat(stream.fileno()).st_mtime
        data = parse_json(raw)
    except FileNotFoundError:
        raise RequestError("missing_file") from None
    except ValueError:
        raise RequestError("invalid_json") from None
    ref = {"kind": "runtime_copy", "path": f"podcast/{path.parent.name}/{path.name}",
           "mtime": datetime.fromtimestamp(modified, timezone.utc).isoformat(timespec="seconds"),
           "sha256": sha256(raw)}
    return data, {"file": str(path), "ref": ref}


def build_requests(folder, quadrant_map):
    folder = Path(folder).absolute()
    roster, published = document(folder / ROSTER)
    _, result = document(folder / RESULT)
    files = {"published_calls": published, "result": result}
    requests = []
    try:
        for call in roster["calls"]:
            if call.get("scored") is not True:
                continue
            quadrant = call.get("quadrant")
            if type(quadrant) is not int or quadrant not in quadrant_map:
                raise RequestError("unmapped_quadrant")
            if not call.get("code"):
                raise RequestError("missing_code")
            claim = {"ep": roster["episode"], "call_id": call["call_id"], "stock_code": call["code"],
                     **quadrant_map[quadrant], "strategy_version": None,
                     "window": {key: roster["window"][key] for key in ("start", "end")},
                     "published_at": {"value": None, "proof": None}}
            requests.append({"claim": claim, "podcast": {"owner_ruled": files}})
    except (KeyError, TypeError, AttributeError):
        raise RequestError("invalid_roster") from None
    return requests


def pending_episodes(root, ledger):
    rows = jsonl(ledger.read_bytes()) if ledger.exists() else []
    seen = {ref.get("sha256") for row in rows for ref in row.get("inputs", {}).get("source_refs", [])}
    folders = [p for p in root.iterdir() if re.fullmatch(r"ep[0-9]+", p.name) and p.is_dir()]
    for folder in sorted(folders, key=lambda p: int(p.name[2:])):
        result = folder / RESULT
        if (folder / ROSTER).is_file() and result.is_file() and sha256(result.read_bytes()) not in seen:
            yield folder
