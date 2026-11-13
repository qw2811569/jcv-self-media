"""At most two owner-authorized non-content calls using accepted RS-11 argv/env.

Only relocated private paths and a synthetic prompt differ from the accepted run.
Credential link metadata is inspected; credential bytes are never opened.
"""
import argparse
import datetime as dt
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import time

BASE = Path(__file__).resolve().parent
RS11 = BASE.parent / 'rs11'
PRIVATE = Path('/home/chenkuichen/app/.tmp/harness-r1-private/rs13-20261113-rebuild')


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main(attempt):
    os.umask(0o077)
    name = f'rs11-control-{attempt}'
    receipt = BASE / 'invocations' / f'{name}.json'
    if attempt == 2:
        previous = json.loads((BASE / 'invocations/rs11-control-1.json').read_text())
        if previous['status'] == 'COMPLETE':
            raise RuntimeError('First control passed; another transport probe is not needed')
        if time.time() < previous['end_epoch'] + 300:
            raise RuntimeError('Must wait at least five minutes after first attempt ended')
    elif (BASE / 'invocations/rs11-control-2.json').exists():
        raise RuntimeError('Refuse a new first attempt after final attempt')
    if receipt.exists():
        raise FileExistsError('Never overwrite or reuse a control attempt')
    spec = importlib.util.spec_from_file_location('accepted_rs11_prepare', RS11 / 'prepare.py')
    accepted = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(accepted)
    reference_path = RS11 / 'evidence/claude-b-full-images-invocation.json'
    reference = json.loads(reference_path.read_text())
    settings_source = RS11 / 'claude-final-settings.json'
    if sha(settings_source) != reference['settings_sha256']:
        raise RuntimeError('Accepted RS-11 settings drifted')
    version = subprocess.check_output([str(accepted.CLAUDE), '--version'], text=True).strip()
    if version != '2.1.323 (Claude Code)':
        raise RuntimeError('Accepted Claude version changed')
    role = PRIVATE / 'roles' / name
    role.mkdir(mode=0o700)
    packet, output = role / 'packet', role / 'output'
    packet.mkdir(mode=0o700)
    output.mkdir(mode=0o700)
    (packet / 'positive.txt').write_text('RS13_SYNTHETIC_SERVICE_CONTROL\n')
    home = PRIVATE / 'homes' / name
    home.mkdir(mode=0o700)
    credential = Path.home() / '.claude/.credentials.json'
    if not credential.is_file():
        raise RuntimeError('Existing approved login target missing')
    (home / '.credentials.json').symlink_to(credential)
    private = PRIVATE / 'private' / name
    private.mkdir(mode=0o700)
    old = '/home/chenkuichen/.local/share/shepherdr/worktrees/jcv-self-media/task-11-codex-claude/.tmp/rs11'
    substitutions = {old + '/runtime/packet': str(packet),
                     old + '/runtime/output': str(output), old + '/homes': str(PRIVATE / 'homes')}
    settings_text = settings_source.read_text()
    for source, target in substitutions.items():
        settings_text = settings_text.replace(source, target)
    settings = private / 'settings.json'
    settings.write_text(settings_text)
    mcp = private / 'empty-mcp.json'
    mcp.write_bytes((RS11 / 'empty-mcp.json').read_bytes())
    command = reference['command'][:]
    command[command.index('--settings') + 1] = str(settings)
    command[command.index('--mcp-config') + 1] = str(mcp)
    command[command.index('--add-dir') + 1] = str(output)
    prompt = f'這是非研究內容服務控制。只用 Read 讀 {packet}/positive.txt，再用 Write 寫 {output}/ok.txt 內容 RS13_CONTROL_OK。不得讀其他檔案、憑證或歷史。完成後回報成功。'
    command[-1] = prompt
    (private / 'prompt.txt').write_text(prompt)
    env = accepted.env(home, True)  # Exactly the accepted RS-11 function.
    start = time.time()
    with (private / 'trace.jsonl').open('xb') as out, (private / 'stderr.txt').open('xb') as err:
        run = subprocess.run(command, cwd=packet, env=env, stdout=out, stderr=err, timeout=360)
    end = time.time()
    events = [json.loads(line) for line in (private / 'trace.jsonl').read_text().splitlines()]
    inits = [e for e in events if e.get('type') == 'system' and e.get('subtype') == 'init']
    results = [e for e in events if e.get('type') == 'result']
    result = results[-1] if results else {}
    calls = [c for e in events if isinstance(e.get('message'), dict)
             for c in e['message'].get('content', []) if isinstance(c, dict) and c.get('type') == 'tool_use']
    tool_results = {c['tool_use_id']: c for e in events if isinstance(e.get('message'), dict)
                    for c in e['message'].get('content', []) if isinstance(c, dict) and c.get('type') == 'tool_result'}
    boundary_errors = []
    for c in calls:
        response = tool_results.get(c['id'])
        if response is None:
            boundary_errors.append('missing tool result')
        elif not response.get('is_error'):
            path = Path(c['input'].get('file_path', '')).resolve()
            allowed = [packet, output] if c['name'] == 'Read' else [output] if c['name'] == 'Write' else []
            if not any(path.is_relative_to(p) for p in allowed):
                boundary_errors.append('unexpected successful tool boundary')
    native_ok = (len(inits) == 1 and sorted(inits[0].get('tools', [])) == ['Read', 'Write']
                 and not any(inits[0].get(k) for k in ['mcp_servers', 'skills', 'slash_commands']))
    output_ok = (output / 'ok.txt').is_file() and (output / 'ok.txt').read_text().strip() == 'RS13_CONTROL_OK'
    complete = run.returncode == 0 and len(results) == 1 and not result.get('is_error') and native_ok and output_ok and not boundary_errors
    record = dict(name=name, status='COMPLETE' if complete else 'FAILED', exit_code=run.returncode,
                  start_epoch=start, end_epoch=end, start_utc=dt.datetime.fromtimestamp(start, dt.timezone.utc).isoformat(),
                  end_utc=dt.datetime.fromtimestamp(end, dt.timezone.utc).isoformat(), elapsed_seconds=end-start,
                  cli_version=version, home=str(home), fresh_home=True,
                  accepted_launcher=str(RS11 / 'full-claude.py'), accepted_launcher_sha256=sha(RS11 / 'full-claude.py'),
                  accepted_env_source=str(RS11 / 'prepare.py'), accepted_env_source_sha256=sha(RS11 / 'prepare.py'),
                  accepted_invocation_sha256=sha(reference_path), accepted_settings_sha256=sha(settings_source),
                  settings_sha256=sha(settings), only_changes='private paths and non-content synthetic prompt; accepted argv flags/order and env function retained',
                  env=env, credential_link=dict(path=str(home / '.credentials.json'), target=str((home / '.credentials.json').readlink()),
                  target_exists=credential.is_file(), target_mode=oct(credential.stat().st_mode & 0o777), bytes_read=False),
                  command=command, tools=inits[0].get('tools') if inits else [], boundary_errors=boundary_errors,
                  output_positive=output_ok, api_error_status=result.get('api_error_status'), terminal_reason=result.get('terminal_reason'),
                  error=result.get('result') if result.get('is_error') else None,
                  usage=result.get('usage', 'unknown'), model_usage=result.get('modelUsage', 'unknown'),
                  api_equivalent_usd=result.get('total_cost_usd', 'unknown'), actual_bill_usd='unknown',
                  trace_path=str(private / 'trace.jsonl'), trace_sha256=sha(private / 'trace.jsonl'))
    with receipt.open('x') as f:
        f.write(json.dumps(record, ensure_ascii=False, indent=2) + '\n')
    print(json.dumps({k:record[k] for k in ['name','status','exit_code','elapsed_seconds','api_error_status','error','output_positive']}, ensure_ascii=False))
    return 0 if complete else 2


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('attempt', type=int, choices=[1, 2])
    raise SystemExit(main(parser.parse_args().attempt))
