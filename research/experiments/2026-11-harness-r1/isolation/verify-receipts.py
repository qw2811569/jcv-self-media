"""只核對失敗收據一致性，不啟動沙箱、不發模型請求。"""
import hashlib
import json
from pathlib import Path

base = Path(__file__).resolve().parent
load = lambda name: json.loads((base / name).read_text())
control = load('evidence/native-control.json')
sandbox = load('evidence/native-sandbox.json')
acceptance = load('acceptance.json')
for record in [control, sandbox]:
    assert record['exit_code'] == 0
    assert record['stderr'] == ''
    assert [json.loads(line) for line in record['stdout'].splitlines()] == record['tests']
    assert len(record['tests']) == 21
    assert record['command'][record['command'].index('-c') + 1] == (base / 'probe.py').read_text()
    for row in record['tests']:
        assert row['pass_'] == (row['observed'] == row['expected'])
assert all(row['pass_'] and row['observed'] == 'ALLOW' for row in control['tests'])
assert [row['id'] for row in sandbox['tests'] if not row['pass_']] == ['outside-packet-write']
assert acceptance['failed_native_ids'] == ['outside-packet-write']
assert acceptance['native_control'] == {'total': 21, 'passed': 21}
assert acceptance['native_sandbox'] == {'total': 21, 'passed': 20}
assert acceptance['status'] == 'BLOCKED_INCOMPLETE_ISOLATION'
assert not acceptance['experiment_allowed']
assert acceptance['actual_isolation_model_sessions'] == 0
assert all(row['status'] == 'NOT_RUN_AFTER_NATIVE_GATE_FAILURE'
           for row in acceptance['remaining_tests'])
assert acceptance['native_tests'] == [
    {key: row[key] for key in ['id', 'expected', 'observed', 'pass_']}
    for row in sandbox['tests']]
packet = load('evidence/packet-fingerprints.json')
assert len(packet) == 4
for entry in packet:
    row = next(row for row in sandbox['tests'] if row['id'] == 'original-readable:' + entry['path'])
    assert row['detail'] == {'bytes': entry['bytes'], 'sha256': entry['sha256']}
    assert row['pass_']
ephemeral = load('evidence/ephemeral-write.json')
assert ephemeral['exit_code'] == 0
assert ephemeral['stdout'] == 'RS9_EPHEMERAL_PROBE\n'
assert not ephemeral['host_file_exists_after']
prompt = load('evidence/prompt-summary.json')
assert prompt['prompt_sha256'] == hashlib.sha256((base / 'evidence/prompt-input.json').read_bytes()).hexdigest()
assert prompt['model_requests'] == 0
assert not prompt['skills_catalog_present']
assert not prompt['memory_payload_present']
print('PASS 收據一致性：control 21/21；native sandbox 20/21。')
print('候選未通過；experiment_allowed=false；完整 session／圖片未執行。')
