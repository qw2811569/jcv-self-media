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
assert read('preflight.json')['pdf_native_read'] == '2/2 PASS_NO_PAGES_DOCUMENT_ENTRANCE'
assert read('preflight.json')['full_environment_matches_rs11'] is True
assert read('preflight.json')['decoded_html_fulltext']['actual_returned_lines'] == 5600
assert read('preflight.json')['decoded_html_fulltext']['unread_lines'] == 5501
assert all(x['denied'] for x in read('preflight.json')['negative_reads'])
assert all(x['denied'] for x in read('preflight.json')['negative_writes'])
assert read('readbacks/dry-run.json')['status'] == 'BLOCKED'
assert read('readbacks/dry-run-corrected.json')['status'] == 'BLOCKED'
latest = read('readbacks/dry-run-no-pages.json')
assert latest['status'] == 'BLOCKED'
latest_invocation = read('invocations/dry-run-no-pages.json')
assert latest_invocation['status'] == 'COMPLETE'
successful_control = read('invocations/rs11-control-1.json')
assert latest_invocation['env'] == dict(successful_control['env'], CLAUDE_CONFIG_DIR=latest_invocation['home'])
assert latest_invocation['accepted_env_source_sha256'] == successful_control['accepted_env_source_sha256']
assert latest_invocation['accepted_launcher_sha256'] == successful_control['accepted_launcher_sha256']
for pdf in [row for row in latest['sources'] if row['path'].endswith('.pdf')]:
    assert pdf['status'] == 'PASS'
    assert all(not attempt['pages_argument_present'] for attempt in pdf['attempts'])
full = next(row for row in latest['sources'] if row['path'].endswith('.utf8.txt'))
assert full['actual_lines_seen'] == 5600 and full['missing_line_count'] == 5501

correction = read('dry-run-correction.json')
assert len(correction['pdf_calls']) == 2
assert all(x['input']['pages'] == '1-20' for x in correction['pdf_calls'])
trace_record = read('invocations/dry-run.json')
assert correction['actual_executed_runner_sha256'] == trace_record['runner_sha256']
old_source = Path(correction['executed_runner_private_copy']).read_bytes()
assert hashlib.sha256(old_source).hexdigest() == trace_record['runner_sha256']
raw_events = [json.loads(line) for line in Path(trace_record['trace_path']).read_text().splitlines()]
actual_pdf_inputs = [c['input'] for e in raw_events if isinstance(e.get('message'), dict)
                     for c in e['message'].get('content', []) if isinstance(c, dict) and c.get('type') == 'tool_use'
                     and c.get('name') == 'Read' and c.get('input', {}).get('file_path', '').endswith('.pdf')]
assert actual_pdf_inputs == [x['input'] for x in correction['pdf_calls']]
expected_missing = {'CLAUDE_CODE_DISABLE_AUTO_MEMORY', 'DISABLE_AUTOUPDATER', 'DISABLE_TELEMETRY', 'CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC'}
assert set(correction['missing_env_keys']) == expected_missing
assert expected_missing.isdisjoint(correction['executed_env_reconstructed_from_pinned_source'])
assert expected_missing.issubset(correction['accepted_control_env'])
assert read('invocations/control.json')['api_error_status'] == 403
assert read('invocations/control-retry.json')['api_error_status'] == 403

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
print('PASS: prior pages/env defects preserved; final authorized no-pages PDFs2/2 and exact RS-11 argv/env verified; financial coverage5600/11101 incomplete, no content dispatch; private freezes/modes valid; hidden contents not parsed.')
