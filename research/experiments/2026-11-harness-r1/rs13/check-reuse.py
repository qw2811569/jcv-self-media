"""Read only the previously frozen bytes; never parse hidden answer contents.

Print a current receipt. Exit 2 means missing bytes, exit 3 means hash drift.
No replacement discovery, rebuilding, or experiment dispatch occurs here.
"""
import datetime as dt
import hashlib
import json
from pathlib import Path

BASE = Path(__file__).resolve().parent
ROOT = BASE.parents[3]
OLD_ROOT = Path('/home/chenkuichen/.local/share/shepherdr/worktrees/jcv-self-media/task-12-claude-300')
SOURCE = BASE.parent / 'rs12/reuse-readback.json'


def main():
    source = json.loads(SOURCE.read_text())
    rows = []
    for item in source['files']:
        if item['kind'].startswith('void_answer'):
            continue
        relative = Path(item['private_path'])
        path = relative if relative.is_absolute() else (OLD_ROOT if relative.parts[0] == '.tmp' else ROOT) / relative
        exists = path.is_file()
        actual = hashlib.sha256(path.read_bytes()).hexdigest() if exists else None
        rows.append(dict(kind=item['kind'], path=str(path), exists=exists,
                         expected_sha256=item['expected_sha256'], actual_sha256=actual,
                         status='MISSING' if not exists else 'MATCH' if actual == item['expected_sha256'] else 'MISMATCH'))
    missing = sum(r['status'] == 'MISSING' for r in rows)
    mismatches = sum(r['status'] == 'MISMATCH' for r in rows)
    receipt = dict(task='RS-13', checked_utc=dt.datetime.now(dt.timezone.utc).isoformat(),
                   status='BLOCKED_MISSING_FROZEN_BYTES' if missing else 'BLOCKED_HASH_MISMATCH' if mismatches else 'PASS',
                   source_receipt=str(SOURCE.relative_to(ROOT)),
                   source_receipt_sha256=hashlib.sha256(SOURCE.read_bytes()).hexdigest(),
                   operation='Path.is_file and SHA-256 of bytes only; hidden contents not parsed',
                   original_worktree_exists=OLD_ROOT.is_dir(),
                   file_count=len(rows), missing_count=missing, mismatch_count=mismatches,
                   matched_count=len(rows)-missing-mismatches, files=rows,
                   limitation='Only the explicit RS-12 frozen paths were checked; no claim that backups do not exist elsewhere.',
                   dry_runs=0, content_runs=0, author_runs=0, semantic_grading_runs=0,
                   old_answers_or_candidates_reused=False)
    print(json.dumps(receipt, ensure_ascii=False, indent=2))
    return 2 if missing else 3 if mismatches else 0


if __name__ == '__main__':
    raise SystemExit(main())
