"""Private data paths, JSON validation and immutable ledger checkpoints."""

import contextlib
import fcntl
import hashlib
import json
import os
import re
import tempfile
from datetime import date, datetime, timezone
from pathlib import Path
from zoneinfo import ZoneInfo


SCHEMA_DIR = Path(__file__).with_name("schema")
LEDGERS = {"settlements": "settlement_id", "claims": "claim_id"}
RECORD_TYPES = {
    "strategies": "brain-strategy",
    "settlements": "brain-settlement",
    "claims": "brain-claim",
    "hypotheses": "brain-hypothesis",
}


class BrainError(ValueError):
    pass


def parse_json(raw):
    def unique_pairs(pairs):
        result = {}
        for key, value in pairs:
            if key in result:
                raise BrainError("duplicate JSON object key")
            result[key] = value
        return result

    def reject_constant(_value):
        raise BrainError("non-finite JSON number")

    return json.loads(raw, object_pairs_hook=unique_pairs, parse_constant=reject_constant)


def json_bytes(value):
    return (json.dumps(value, ensure_ascii=False, allow_nan=False, sort_keys=True,
                       separators=(",", ":")) + "\n").encode("utf-8")


def sha256(raw):
    return hashlib.sha256(raw).hexdigest()


def fingerprint(value):
    return sha256(json_bytes(value))


def jsonl(raw):
    return [parse_json(line) for line in raw.splitlines() if line.strip()]


def atomic_write(path, raw):
    with tempfile.NamedTemporaryFile(dir=path.parent, prefix=".brain-", delete=False) as handle:
        temp = Path(handle.name)
        try:
            handle.write(raw)
            handle.flush()
            os.fsync(handle.fileno())
            handle.close()
            temp.replace(path)
            fd = os.open(path.parent, os.O_RDONLY)
            try:
                os.fsync(fd)
            finally:
                os.close(fd)
        finally:
            temp.unlink(missing_ok=True)


def private_root(value):
    supplied = Path(value).expanduser().absolute()
    resolved = supplied.resolve()
    for path in {supplied, resolved}:
        for parent in (path, *path.parents):
            marker = parent / ".git"
            if marker.exists() or marker.is_symlink() or parent.name == ".git":
                raise BrainError("--data-dir is inside a Git working tree or Git metadata")
            if ((parent / "HEAD").is_file() and (parent / "objects").is_dir()
                    and (parent / "config").is_file()):
                raise BrainError("--data-dir is inside a bare Git repository")
    return resolved


def child(root, name, directory=False):
    path = root / name
    if path.is_symlink():
        raise BrainError("private data paths must not be symlinks")
    if path.exists():
        if directory and not path.is_dir():
            raise BrainError("expected a private data directory")
        if not directory and (not path.is_file() or path.stat().st_nlink != 1):
            raise BrainError("expected an unlinked regular private data file")
    if directory:
        private_root(path)
    return path


@contextlib.contextmanager
def lock_data(value, create=False):
    root = private_root(value)
    if create:
        root.mkdir(mode=0o700, parents=True, exist_ok=True)
    if not root.is_dir():
        raise BrainError("--data-dir must be an existing private directory for check")
    lock = child(root, ".brain.lock")
    fd = os.open(lock, os.O_CREAT | os.O_NOFOLLOW | os.O_RDWR, 0o600)
    with os.fdopen(fd, "r+b") as handle:
        fcntl.flock(handle, fcntl.LOCK_EX)
        yield root


def read_directory_records(root, directory, key):
    parent = child(root, directory, directory=True)
    rows = []
    for path in sorted(parent.glob("*.json")):
        doc = parse_json(child(parent, path.name).read_bytes())
        if not isinstance(doc, dict) or doc.get(key) != path.stem:
            raise BrainError(f"{directory}: filename does not match record id")
        rows.append(doc)
    return rows


def read_hypotheses(root):
    legacy = read_directory_records(root, "hypotheses", "hyp_id")
    path = child(root, "hypotheses.jsonl")
    return legacy + (jsonl(path.read_bytes()) if path.exists() else [])


def read_records(root):
    from hypotheses import lines
    ledger = lines(root, "hypotheses.jsonl")
    records = {
        "strategies": read_directory_records(root, "strategies", "strategy_id"),
        "hypotheses": read_directory_records(root, "hypotheses", "hyp_id") + ledger,
        "hypothesis_ledger": ledger,
        "protected_items": lines(root, "holdout-protected.jsonl"),
    }
    for ledger in LEDGERS:
        path = child(root, f"{ledger}.jsonl")
        records[ledger] = jsonl(path.read_bytes()) if path.exists() else []
    return records


def receipt_dir(root):
    directory = child(root, "receipts", directory=True)
    directory.mkdir(mode=0o700, exist_ok=True)
    return directory


def receipt(root, action, payload):
    now = datetime.now(timezone.utc)
    document = {
        "schema": "brain-receipt/v1",
        "action": action,
        "recorded_at": now.isoformat(),
        **payload,
    }
    raw = json_bytes(document)
    local_date = now.astimezone(ZoneInfo("Asia/Taipei")).date()
    path = receipt_dir(root) / f"{local_date}-{action}-{sha256(raw)[:12]}.json"
    atomic_write(path, raw)
    return path


def prior_report(root):
    directory = receipt_dir(root)
    checkpoint = child(directory, ".integrity.json")
    if not checkpoint.exists():
        # Recover a checkpoint if a run stopped after writing its receipt.
        candidates = []
        for path in directory.glob("*.json"):
            if not re.fullmatch(r"\d{4}-\d{2}-\d{2}-(?:import-step1|check|hyp-register|hyp-protect|hyp-check)-[a-f0-9]{12}\.json", path.name):
                continue
            report = parse_json(child(directory, path.name).read_bytes())
            if report.get("ok") and report.get("integrity") is not None:
                candidates.append((report["recorded_at"], path.name))
        return read_integrity_receipt(directory, max(candidates)[1]) if candidates else {}
    name = parse_json(checkpoint.read_bytes())
    return read_integrity_receipt(directory, name)


def read_integrity_receipt(directory, name):
    if not isinstance(name, str) or Path(name).name != name:
        raise BrainError("invalid integrity checkpoint")
    path = child(directory, name)
    if not path.exists():
        raise BrainError("integrity receipt is missing")
    raw = path.read_bytes()
    if not name.endswith(f"-{sha256(raw)[:12]}.json"):
        raise BrainError("integrity receipt fingerprint changed")
    report = parse_json(raw)
    if not report.get("ok") or not isinstance(report.get("integrity"), dict):
        raise BrainError("invalid integrity receipt")
    return report


def advance_integrity(root, path):
    atomic_write(child(receipt_dir(root), ".integrity.json"), json_bytes(path.name))


JSON_TYPES = {
    "object": lambda value: isinstance(value, dict),
    "array": lambda value: isinstance(value, list),
    "string": lambda value: isinstance(value, str),
    "integer": lambda value: type(value) is int,
    "number": lambda value: type(value) in (int, float),
    "boolean": lambda value: type(value) is bool,
    "null": lambda value: value is None,
}


def schema_errors(value, spec, document, path):
    """Validate the Draft 2020-12 keywords used by the bundled schemas."""
    if "$ref" in spec:
        ref = spec["$ref"]
        if not ref.startswith("#/$defs/"):
            raise BrainError("unsupported schema reference")
        yield from schema_errors(value, document["$defs"][ref.split("/")[-1]], document, path)
    if "anyOf" in spec and not any(
        not list(schema_errors(value, option, document, path)) for option in spec["anyOf"]
    ):
        yield f"{path}: no matching schema alternative"
    types = spec.get("type", [])
    if isinstance(types, str):
        types = [types]
    if types and not any(JSON_TYPES[kind](value) for kind in types):
        yield f"{path}: expected {' or '.join(types)}"
        return
    if "const" in spec and value != spec["const"]:
        yield f"{path}: wrong schema tag"
    if "enum" in spec and value not in spec["enum"]:
        yield f"{path}: value outside allowed set"
    if isinstance(value, dict):
        if spec.get("additionalProperties") is False and value.keys() - spec.get("properties", {}).keys():
            yield f"{path}: unexpected property"
        for key in spec.get("required", ()):
            if key not in value:
                yield f"{path}.{key}: missing"
        for key, child_spec in spec.get("properties", {}).items():
            if key in value:
                yield from schema_errors(value[key], child_spec, document, f"{path}.{key}")
        if len(value) < spec.get("minProperties", 0):
            yield f"{path}: empty object"
    if isinstance(value, list):
        if len(value) < spec.get("minItems", 0):
            yield f"{path}: too few items"
        if "items" in spec:
            for index, item in enumerate(value):
                yield from schema_errors(item, spec["items"], document, f"{path}[{index}]")
    if isinstance(value, str):
        if len(value) < spec.get("minLength", 0):
            yield f"{path}: empty string"
        if "pattern" in spec and not re.search(spec["pattern"], value):
            yield f"{path}: invalid pattern"
        if spec.get("format") == "date":
            try:
                if date.fromisoformat(value).isoformat() != value:
                    raise ValueError()
            except ValueError:
                yield f"{path}: invalid date"
    if type(value) in (int, float) and "minimum" in spec and value < spec["minimum"]:
        yield f"{path}: below minimum"


def validate_schemas(records, *, exclude=()):
    errors = []
    for collection, kind in RECORD_TYPES.items():
        if collection in exclude:
            continue
        spec = parse_json((SCHEMA_DIR / f"{kind}-v1.json").read_bytes())
        for index, row in enumerate(records[collection], 1):
            errors.extend(schema_errors(row, spec, spec, f"{collection}[{index}]"))
    return errors
