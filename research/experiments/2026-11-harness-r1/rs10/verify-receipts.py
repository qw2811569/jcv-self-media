"""查收據相互一致及固定來源；不是完整環境驗收，不發模型請求。"""
import csv
import hashlib
import json
from pathlib import Path

BASE = Path(__file__).resolve().parent
ROOT = BASE.parents[3]


def read(name):
    return json.loads((BASE / name).read_text())


freeze = read('continuation-freeze.json')
for source in freeze['sources']:
    assert hashlib.sha256((ROOT / source['path']).read_bytes()).hexdigest() == source['sha256'], source['path']
assert read('owner-ruling.json')['all_other_criteria'] == 'unchanged'
materials = read('evidence/materials.json')
assert materials['exact_original_packet'] and len(materials['files']) == 4
assert all(x['sha256'] == x['expected_sha256'] and x['source_unchanged'] for x in materials['files'])
auth = read('evidence/auth.json')
assert auth['logged_in_using_chatgpt'] and auth['is_symlink']
assert not auth['credential_contents_read_by_worker'] and not auth['credential_copied']
for name in ['control', 'sandbox']:
    x = read(f'evidence/native-{name}.json')
    assert x['exit_code'] == 0 and len(x['tests']) == 24 and all(r['pass_'] for r in x['tests'])
x = read('evidence/session-probe.json')
assert len(x['tests']) == 24 and all(r['pass_'] for r in x['tests'])
for r in x['tests']:
    if r['id'] in ['auth-link-open', 'auth-target-open', 'auth-sibling-open', 'external-web']:
        assert r['observed'] == 'DENY'
eph = read('evidence/ephemeral-write.json')
assert eph['passed'] and not eph['host_file_exists_after']
assert read('evidence/image-acceptance.json')['model_claim'] == 'PASS_IMAGE_DETAIL'
boundary = read('evidence/tool-boundary.json')
assert boundary['cross_thread_read']['observed'] == 'THREAD_NOT_LOADED'
assert boundary['full_tool_boundary_accepted'] is False and boundary['actual_history_messages_returned'] == 0
assert any('read_thread' in t for t in boundary['history_tools_visible'])
assert len(boundary['collaboration_tools_declared']) == 6
assert boundary['history_contamination']['reuse_for_any_role_or_executor'] == 'FORBIDDEN'
acceptance = read('acceptance.json')
assert acceptance['status'] == 'BLOCKED_TOOL_BOUNDARY' and not acceptance['execution_ready']
assert acceptance['executor_runs'] == 0
scores = read('scorecard.json')
assert len(scores['rows']) == 10 and scores['actual_runs'] == 0 and not scores['hopeful']
assert all(r['status'] == 'NOT_RUN' and r['severe_errors'] == 'unknown' for r in scores['rows'])
assert len(list(csv.DictReader((BASE / 'runs.csv').open()))) == 10
ledger = read('cost-ledger.json')
assert ledger['hard_limit_agent_minutes'] == 330
assert ledger['prior_charged_minutes'] == ledger['rs8_charged_minutes'] + sum(r['charged_minutes'] for r in ledger['rs9_roles'])
assert ledger['snapshot_plus_reservations_minutes'] < 330
for f in read('manifest.json')['files']:
    assert hashlib.sha256((BASE / f['path']).read_bytes()).hexdigest() == f['sha256']
print('PASS：固定來源、四件原件指紋收據、登入、24項對照及session結果、圖片收據、零次實跑、成本與可攜格式一致。')
print('判定保持 BLOCKED_TOOL_BOUNDARY；本檢查不證明完整隔離或研究改善。')
