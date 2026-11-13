"""Read-only consistency checks for this run; no model invocation or answer output."""
import hashlib
import json
import datetime as dt
from pathlib import Path
import subprocess

BASE = Path(__file__).resolve().parent
ROOT = BASE.parents[3]
SCRATCH = ROOT / '.tmp/rs12'


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


freeze = json.loads((BASE / 'continuation-freeze.json').read_text())
for source, expected in freeze['sources'].items():
    assert sha(ROOT / source) == expected, source
assert json.loads((BASE / 'preflight.json').read_text())['status'] == 'PASS'
for row in json.loads((BASE / 'hidden-freeze.json').read_text())['files']:
    assert sha(row['private_path']) == row['sha256'], row['private_path']
h0 = next(x['sha256'] for x in json.loads((BASE / 'h0-freeze.json').read_text())['files']
          if x['private_path'].endswith('/H0.md'))
for row in json.loads((BASE / 'materials.json').read_text())['items']:
    assert sha(row['custody_path']) == row['expected_sha256']

records = {p.stem: json.loads(p.read_text()) for p in (BASE / 'invocations').glob('*.json')}
formal = {k: v for k, v in records.items() if k not in ['control', 'preflight']}
failure_path = BASE / 'failure-receipt.json'
blocked = failure_path.exists() and json.loads(failure_path.read_text())['status'] == 'BLOCKED'
required = ['r90-h0', 'r90-h1', 'r90-author-h1', 'r90-author-h2'] if blocked else ['r90-h0', 'r90-h1', 'r90-h2', 'r90-hc', 'r90-author-h1', 'r90-author-h2', 'r90-composer']
if blocked:
    assert set(formal) == set(required), 'content continued after stop'
    assert (SCRATCH / 'private/STOP.json').exists()
    failure = json.loads(failure_path.read_text())
    if failure.get('stop_loss_late'):
        timeline = failure['stop_timeline']
        assert timeline['h0_completed_utc'] == records['r90-h0']['end_utc']
        assert timeline['h2_author_completed_utc'] == records['r90-author-h2']['end_utc']
        assert timeline['h1_executor_started_utc'] == records['r90-h1']['start_utc']
        ordered = [dt.datetime.fromisoformat(timeline[k]) for k in
                   ['h0_completed_utc', 'h2_author_completed_utc', 'h1_executor_started_utc', 'controller_stop_utc']]
        assert ordered == sorted(ordered), 'stop chronology contradicts native receipts'
        assert failure['late_executor_elapsed_seconds'] == records['r90-h1']['elapsed_seconds']
for name in required:
    assert name in formal, f'not yet complete: {name}'
homes = set()
runner_versions = set()
executors = []
for name, row in formal.items():
    assert row['status'] == 'COMPLETE', name
    assert 0 < row['elapsed_seconds'] <= 900, name
    assert row['fresh_home'] and row['home'] not in homes, name
    homes.add(row['home'])
    runner_versions.add(row['runner_sha256'])
    assert list(row['model_usage']) == ['claude-sonnet-5-5'], name
    assert row['boundary_audit'] == dict(errors=[], complete_tool_results=True), name
    assert sha(row['trace_path']) == row['trace_sha256'], name
    packet = SCRATCH / 'roles' / name / 'packet'
    assert sha(packet / 'H0.md') == h0, name
    recorded = {x['path']: x['sha256'] for x in row['packet_manifest']}
    actual = {str(p.relative_to(packet)): sha(p) for p in packet.rglob('*') if p.is_file()}
    assert actual == recorded, name
    assert not any(p.is_symlink() for p in packet.rglob('*')), name
    spec = json.loads((BASE / 'packets' / f'{name}.json').read_text())
    for relative, fingerprint in actual.items():
        if relative.startswith('originals/'):
            assert fingerprint == sha(SCRATCH / 'custody/originals' / spec['case'] / Path(relative).name)
        if relative.startswith('derived/'):
            assert fingerprint == sha(SCRATCH / 'common/derived' / Path(relative).name)
    trajectory_roles = {Path(p).parts[1] for p in actual if p.startswith('trajectories/')}
    allowed_trajectories = {'r90-h0'} if spec['kind'] in ['propose-h1', 'propose-h2'] else {'r90-h0', 'r90-h1', 'r90-h2'} if spec['kind'] == 'compose' else set()
    assert trajectory_roles == allowed_trajectories, name
    for item in row['outputs']:
        assert sha(item['path']) == item['sha256'], item['path']
    if spec['kind'] == 'executor':
        executors.append(name)
        output = SCRATCH / 'roles' / name / 'output'
        assert (output / 'answer.md').is_file(), name
        json.loads((output / 'claims.json').read_text())
assert len(runner_versions) == 1, 'formal launcher changed between arms'
assert len([x for x in executors if x.startswith('r90-')]) == (2 if blocked else 4)
assert len([x for x in executors if x.startswith('r97-')]) in ([0] if blocked else [0, 6])
assert len(executors) <= 10
for arm, author in [('r90-h1', 'r90-author-h1'), ('r90-h2', 'r90-author-h2'), ('r90-hc', 'r90-composer')]:
    if arm in formal:
        assert sha(SCRATCH / 'roles' / arm / 'packet/method.md') == sha(SCRATCH / 'roles' / author / 'output/method.md')
for name in executors:
    if name.startswith('r97-hc-'):
        assert sha(SCRATCH / 'roles' / name / 'packet/method.md') == sha(SCRATCH / 'roles/r90-hc/packet/method.md')
for spec_path in (BASE / 'packets').glob('*.json'):
    spec = json.loads(spec_path.read_text())
    for item in spec['manifest']:
        assert '.git' not in Path(item['path']).parts
changed = subprocess.check_output(['git', 'diff', '--name-only', 'c3b1ec4'], cwd=ROOT, text=True).splitlines()
assert all(p.startswith('research/experiments/2026-11-harness-r1/rs12/') for p in changed), changed
print(f'PASS: frozen sources, sealed answers, {len(formal)} isolated roles, {len(executors)} executor runs, unchanged packets/traces, one formal launcher, scope confinement.')
print('BLOCKED receipts consistent; this is not a passed experiment. Hidden tests remain unopened; no method efficacy or transfer was scored.' if blocked else 'This checks receipt consistency; semantic correctness and efficacy require the independent scorecard.')
