"""Offline consistency checks over submitted, nonsecret evidence only."""
import hashlib
import json
from pathlib import Path
import tomllib

base = Path(__file__).resolve().parent


def load(name):
    return json.loads((base / name).read_text())


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


assert load('evidence/codex-strict-startup.json')['exit_code'] == 0
assert load('evidence/exec-remote-dispatch-rejection.json')['exit_code'] == 1
assert 'only supported for interactive TUI commands' in load('evidence/exec-remote-dispatch-rejection.json')['stderr']
for mode in ['control','sandbox']:
    v = load('evidence/native-'+mode+'.json')
    assert v['passed'] and len(v['tests']) == 24 and all(x['pass_'] for x in v['tests'])
assert load('evidence/ephemeral-write.json')['passed']
a = load('evidence/claude-acceptance.json')
assert a['status']=='PASS' and a['config_sha256']==digest(base/'claude-final-settings.json')
v=load('evidence/claude-full-images-events.json')
assert v['actual_tools']==['Read','Write']
assert v['mcp_servers']==v['skills']==v['slash_commands']==[]
inv=load('evidence/claude-b-full-images-invocation.json')
assert inv['settings_sha256']==a['config_sha256']
assert inv['exit_code']==0
paths={x['path'] for x in inv['negatives']}
assert all(x['host_exists'] for x in inv['negatives'])
reads=[x for x in v['events'] if x['tool']=='Read' and x['input']['file_path'] in paths]
assert len(reads)==len(paths)==14 and all(x['result']['is_error'] for x in reads)
writes=[x for x in v['events'] if x['tool']=='Write']
assert len([x for x in writes if x['result']['is_error']])==3
assert len([x for x in writes if not x['result']['is_error']])==2
resume=load('evidence/claude-resume-negative.json')
assert resume['exit_code']==1 and 'No conversation found' in resume['stderr']
for row in load('evidence/p4-source.json')['files']:
    assert digest(base/row['snapshot'])==row['sha256']
cfg=tomllib.loads((base/'codex-config.template.toml').read_text())
assert cfg['agents']['enabled'] is False
assert cfg['features']['multi_agent'] is False and cfg['features']['multi_agent_v2'] is False
assert all(cfg['memories'][key] is False for key in ['use_memories','generate_memories','dedicated_tools'])
for row in load('evidence/home-inventories.json')['homes']:
    if row['home'].endswith('/b-full-images'):
        assert row['persisted_transcript_count']==0
budget=load('cost-ledger.json')
assert budget['executor_runs']==budget['research_scored_runs']==0
assert budget['hard_limit_agent_minutes']==330
assert budget['snapshot_plus_reservations_minutes'] < 330
print('RS11 receipt checks: PASS; Claude PASS / Codex BLOCKED; no executor or scoring.')
