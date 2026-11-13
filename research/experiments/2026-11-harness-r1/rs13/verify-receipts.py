"""Read-only checks of the stopped RS-13 receipt; does not parse hidden answers."""
import hashlib
import json
from pathlib import Path
import stat

BASE = Path(__file__).resolve().parent
PRIVATE = Path('/home/chenkuichen/app/.tmp/harness-r1-private/rs13-20261113-rebuild')


def read(name):
    return json.loads((BASE / name).read_text())


assert read('rebuild-authorization.json')['cap_agent_minutes'] == 600
assert read('failure-receipt.json')['status'] == 'BLOCKED'
assert read('failure-receipt.json')['content_runs'] == 0
assert read('preflight.json')['status'] == 'BLOCKED'
assert read('preflight.json')['pdf_native_read'] == 'FAILED'
assert len(read('preflight.json')['pdf_errors']) == 2
assert all(x['denied'] for x in read('preflight.json')['negative_reads'])
assert all(x['denied'] for x in read('preflight.json')['negative_writes'])
assert read('readbacks/dry-run.json')['status'] == 'BLOCKED'
assert read('invocations/dry-run.json')['status'] == 'COMPLETE'
assert read('scorecard.json')['not_graded_is_not_zero'] is True
assert read('scorecard.json')['r97'] == 'NOT_RUN'
assert read('invocations/rs11-control-1.json')['status'] == 'COMPLETE'
assert not (BASE / 'invocations/rs11-control-2.json').exists()
assert (PRIVATE / 'private/STOP.json').is_file()
for source in read('common-input-readback.json')['files']:
    assert hashlib.sha256(Path(source['path']).read_bytes()).hexdigest() == source['sha256']
for source in read('hidden-freeze.json')['files']:
    assert hashlib.sha256(Path(source['private_path']).read_bytes()).hexdigest() == source['sha256']
for row in read('portable-manifest.json')['files']:
    assert hashlib.sha256((BASE / row['path']).read_bytes()).hexdigest() == row['sha256']
packet = PRIVATE / 'roles/dry-run/packet'
outer = read('packets/dry-run.json')['manifest']
assert {x['path'] for x in outer} == {str(x.relative_to(packet)) for x in packet.rglob('*') if x.is_file()}
for row in outer:
    assert hashlib.sha256((packet / row['path']).read_bytes()).hexdigest() == row['sha256']
index = json.loads((packet / 'INPUTS.json').read_text())
assert {r['path'] for r in index['files']} == {r['path'] for r in outer}
assert all(r['type'] and r['purpose'] for r in index['files'])
assert not any((PRIVATE / 'roles' / name).exists() for name in ['r90-h0', 'r90-h1', 'r90-h2', 'r90-hc'])
for p in [PRIVATE.parent, PRIVATE, *PRIVATE.rglob('*')]:
    if p.is_symlink():
        continue  # Existing auth targets must not be opened or modified.
    assert stat.S_IMODE(p.stat().st_mode) == (0o700 if p.is_dir() else 0o600), str(p)
print('PASS: BLOCKED native-PDF receipt, no content dispatch, immutable freezes/index, durable private permissions; hidden contents not parsed.')
