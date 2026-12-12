"""Private settlement storage. Coordinate with other ledger writers by flock."""

from contextlib import contextmanager
import fcntl
import hashlib
import json
import os
from pathlib import Path
import stat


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
        body = encode(receipt)
        digest = hashlib.sha256(body).hexdigest()
        path = receipts / f"{receipt['date']}-settle-{digest[:12]}.json"
        self.write_receipt(path, body)
        if append and receipt["status"] in ("hit", "miss", "void"):
            self.append_row(receipt["settlement"], encode)

    @staticmethod
    def write_receipt(path, body):
        flags = os.O_RDWR | os.O_CREAT
        with private_file(path, flags) as stream:
            fcntl.flock(stream, fcntl.LOCK_EX)
            previous = stream.read()
            if previous == body:
                return
            if previous and not body.startswith(previous):
                raise ValueError("receipt_content_conflict")
            stream.seek(len(previous))
            stream.write(body[len(previous):])
            stream.flush()
            os.fsync(stream.fileno())

    def append_row(self, row, encode):
        path = self.root / "settlements.jsonl"
        with private_file(path, os.O_RDWR | os.O_CREAT) as stream:
            fcntl.flock(stream, fcntl.LOCK_EX)
            previous = stream.read()
            if previous and not previous.endswith(b"\n"):
                raise ValueError("incomplete_settlement_ledger")
            rows = [json.loads(line) for line in previous.splitlines()]
            exists = [old for old in rows if old["settlement_id"] == row["settlement_id"]]
            if exists:
                if len(exists) != 1 or encode(exists[0]) != encode(row):
                    raise ValueError("settlement_id_conflict")
                return
            old_id = row.get("supersedes")
            if old_id is not None and not any(old["settlement_id"] == old_id for old in rows):
                raise ValueError("superseded_settlement_missing")
            try:
                stream.write(encode(row))
                stream.flush()
                os.fsync(stream.fileno())
            except OSError:
                stream.seek(len(previous))
                stream.truncate()
                stream.flush()
                os.fsync(stream.fileno())
                raise
