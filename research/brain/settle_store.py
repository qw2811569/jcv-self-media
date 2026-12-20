"""Private settlement storage. Coordinate with other ledger writers by flock."""

from contextlib import contextmanager
import fcntl
import hashlib
import json
import os
from pathlib import Path
import stat
from tempfile import NamedTemporaryFile

from settlement_validation import SettlementValidationError, settlement_errors


def private_path(path):
    lexical = Path(os.path.abspath(path))
    resolved = lexical.resolve()
    for candidate in (lexical, resolved):
        for directory in (candidate, *candidate.parents):
            git_marker = directory / ".git"
            if git_marker.exists() or git_marker.is_symlink():
                raise ValueError("data_dir_inside_git")
            # Also refuse writing inside a bare repository or a repository's
            # common git dir if it is kept outside the working tree.
            if (directory / "HEAD").is_file() and (directory / "objects").is_dir():
                raise ValueError("data_dir_inside_git")
    return resolved


def private_directory(path):
    path.mkdir(mode=0o700, parents=False, exist_ok=True)
    meta = path.lstat()
    if not stat.S_ISDIR(meta.st_mode) or meta.st_uid != os.getuid() or meta.st_mode & 0o077:
        raise ValueError("data_directory_must_be_private")


@contextmanager
def private_file(path, flags):
    descriptor = os.open(path, flags | os.O_NOFOLLOW | os.O_NONBLOCK, 0o600)
    with os.fdopen(descriptor, "r+b" if flags & os.O_RDWR else "rb") as stream:
        meta = os.fstat(stream.fileno())
        if (not stat.S_ISREG(meta.st_mode) or meta.st_nlink != 1
                or meta.st_uid != os.getuid() or meta.st_mode & 0o077):
            raise ValueError("unsafe_private_file")
        yield stream


class PrivateStore:
    def __init__(self, root):
        self.root = private_path(root)

    def write(self, receipt, encode, append):
        # Check again at the actual write boundary. Caller-provided subpaths are
        # never used for outputs.
        private_path(self.root)
        private_directory(self.root)
        receipts = self.root / "receipts"
        private_directory(receipts)
        with private_file(self.root / ".brain.lock", os.O_RDWR | os.O_CREAT) as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            if append and receipt["status"] in ("hit", "miss", "void"):
                row, previous, changed = self.prepare_row(receipt["settlement"], encode)
                issues = settlement_errors(row)
                if issues:
                    raise SettlementValidationError(issues)
                receipt = {**receipt, "settlement": row}
                self.save_receipt(receipts, receipt, encode)
                if changed:
                    self.atomic_write(self.root / "settlements.jsonl", previous + encode(row), replace=True)
            else:
                self.save_receipt(receipts, receipt, encode)
        return receipt

    @classmethod
    def save_receipt(cls, receipts, receipt, encode):
        body = encode(receipt)
        digest = hashlib.sha256(body).hexdigest()
        path = receipts / f"{receipt['date']}-settle-{digest[:12]}.json"
        cls.write_receipt(path, body)

    @classmethod
    def write_receipt(cls, path, body):
        try:
            with private_file(path, os.O_RDONLY) as stream:
                if stream.read() != body:
                    raise ValueError("receipt_content_conflict")
        except FileNotFoundError:
            try:
                cls.atomic_write(path, body, replace=False)
            except FileExistsError:
                with private_file(path, os.O_RDONLY) as stream:
                    if stream.read() != body:
                        raise ValueError("receipt_content_conflict") from None

    def prepare_row(self, row, encode):
        path = self.root / "settlements.jsonl"
        try:
            with private_file(path, os.O_RDONLY) as stream:
                previous = stream.read()
        except FileNotFoundError:
            previous = b""
        if previous and not previous.endswith(b"\n"):
            raise ValueError("incomplete_settlement_ledger")
        rows = [json.loads(line) for line in previous.splitlines()]
        revisions = [old for old in rows if old["origin"] in ("computed", "owner_ruled")
                     and (old["ep"], old["call_id"]) == (row["ep"], row["call_id"])]
        base = f"{row['ep']}-{row['call_id']}"
        for index, old in enumerate(revisions, 1):
            if old["origin"] != row["origin"] or (
                    row["origin"] == "owner_ruled" and old["stock_code"] != row["stock_code"]):
                raise SettlementValidationError(["settlement_revision_identity_mismatch"])
            parent = f"{base}-c{index - 1}" if index > 1 else None
            if old["settlement_id"] != f"{base}-c{index}" or old.get("supersedes") != parent:
                raise ValueError("invalid_computed_revision_chain")
        last = revisions[-1] if revisions else None
        volatile = {"settlement_id", "program", "supersedes"}
        if last and encode({k: v for k, v in last.items() if k not in volatile}) == encode(
            {k: v for k, v in row.items() if k not in volatile}
        ):
            return last, previous, False
        old_id = last["settlement_id"] if last else None
        if row.get("supersedes") is not None and row["supersedes"] != old_id:
            raise ValueError("supersedes_must_match_latest_computed")
        row = {**row, "settlement_id": f"{base}-c{len(revisions) + 1}"}
        if old_id is not None:
            row["supersedes"] = old_id
        return row, previous, True

    @staticmethod
    def atomic_write(path, body, replace):
        with NamedTemporaryFile(dir=path.parent, prefix=".brain-", delete=False) as stream:
            staged = Path(stream.name)
            try:
                stream.write(body)
                stream.flush()
                os.fsync(stream.fileno())
                if replace:
                    os.replace(staged, path)
                else:
                    os.link(staged, path)
            finally:
                staged.unlink(missing_ok=True)
