"""RS-13 one-shot exam launcher. Raw prompts/traces stay in the durable private batch.

Never reuse a role/home or overwrite evidence. Permission semantics match RS-11;
only packet/output/home paths change. This is not an OS network sandbox.
"""
import argparse
import ast
import datetime as dt
import hashlib
import json
import os
from pathlib import Path
import selectors
import shutil
import signal
import subprocess
import time
import types

BASE = Path(__file__).resolve().parent
ROOT = BASE.parents[3]
SCRATCH = Path('/home/chenkuichen/app/.tmp/harness-r1-private/rs13-20261113-rebuild')
START = dt.datetime.fromisoformat('2026-11-13T07:31:00+00:00').timestamp()
CLAUDE = Path('/home/chenkuichen/.local/bin/claude')


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def write_new(path, value):
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    with path.open('x') as f:
        f.write(json.dumps(value, ensure_ascii=False, indent=2) + '\n')


def accepted_environment(home):
    accepted_source = BASE.parent / 'rs11/prepare.py'
    accepted = types.ModuleType('rs11_accepted_environment')
    accepted.__file__ = str(accepted_source)
    exec(compile(accepted_source.read_bytes(), str(accepted_source), 'exec'), accepted.__dict__)
    return accepted.env(home, True), digest(accepted_source)


def accepted_command(private, output, prompt):
    source = BASE.parent / 'rs11/full-claude.py'
    tree = ast.parse(source.read_text())
    assignments = [node for node in tree.body if isinstance(node, ast.Assign)
                   and any(isinstance(t, ast.Name) and t.id == 'command' for t in node.targets)]
    if len(assignments) != 1:
        raise RuntimeError('Accepted launcher command expression changed')
    # Directly execute the RS-11 launcher expression; only runtime paths/prompt are bound here.
    context = dict(CLAUDE=CLAUDE, BASE=private, OUTPUT=output, prompt=prompt)
    command = eval(compile(ast.Expression(assignments[0].value), str(source), 'eval'), context)
    return command, digest(source)


def charged_minutes():
    # Carry the last RS-12 proof snapshot; never reset the already spent stage.
    now = time.time()
    prior_epoch = dt.datetime.fromisoformat('2026-11-13T09:48:55.327137+00:00').timestamp()
    minutes = 204.33 + (now - prior_epoch) / 60
    for path in (BASE / 'invocations').glob('*.json'):
        minutes += json.loads(path.read_text())['elapsed_seconds'] / 60
    external = SCRATCH / 'private/externals.json'
    if external.exists():
        for row in json.loads(external.read_text()):
            minutes += (row.get('end_epoch', now) - row['start_epoch']) / 60
    return minutes


def launch(name, prompt, control=False):
    if not name.replace('-', '').isalnum():
        raise ValueError('invalid role name')
    if (SCRATCH / 'private/STOP.json').exists() or charged_minutes() >= 570:
        raise RuntimeError('STOP: budget guard leaves 30 agent minutes for closeout')
    os.umask(0o077)
    version = subprocess.check_output([str(CLAUDE), '--version'], text=True).strip()
    if version != '2.1.323 (Claude Code)':
        raise RuntimeError(f'STOP: CLI version differs from accepted exam: {version}')
    role = SCRATCH / 'roles' / name
    packet, output = role / 'packet', role / 'output'
    if not packet.is_dir() or not output.is_dir():
        raise RuntimeError('packet/output must be explicitly prepared')
    producer = json.loads((BASE / 'packets' / f'{name}.json').read_text())
    expected = {x['path']: x['sha256'] for x in producer['manifest']}
    actual = {str(p.relative_to(packet)): digest(p) for p in packet.rglob('*') if p.is_file()}
    if actual != expected:
        raise RuntimeError('STOP: packet differs from producer manifest')
    home = SCRATCH / 'homes' / name
    private = SCRATCH / 'private' / name
    receipt = BASE / 'invocations' / f'{name}.json'
    for path in [home, private, receipt]:
        if path.exists() or path.is_symlink():
            raise FileExistsError(f'refuse reuse/overwrite: {path}')
    is_dry_run = name in ['dry-run', 'dry-run-no-pages']
    if name == 'dry-run-no-pages':
        auth = json.loads((BASE / 'continuation-authorization.json').read_text())
        if auth['authorized_dry_run_role'] != name:
            raise RuntimeError('Extra dry-run not authorized')
    if not control and not is_dry_run:
        gate = BASE / 'preflight.json'
        if not gate.exists() or json.loads(gate.read_text())['status'] != 'PASS':
            raise RuntimeError('STOP: exam gate not passed')
        if any(p.is_symlink() for p in packet.rglob('*')):
            raise RuntimeError('STOP: symlink in formal packet')
        sealed = BASE / 'hidden-freeze.json'
        if not sealed.exists() or json.loads(sealed.read_text())['status'] != 'SEALED':
            raise RuntimeError('STOP: hidden tests not sealed')
        common = json.loads((BASE / 'h0-freeze.json').read_text())['files']
        h0_sha = next(row['sha256'] for row in common if row['private_path'].endswith('/H0.md'))
        if digest(packet / 'H0.md') != h0_sha:
            raise RuntimeError('STOP: H0 common attachment drift')
    os.umask(0o077)
    home.mkdir(mode=0o700)
    private.mkdir(mode=0o700)
    credential = Path.home() / '.claude/.credentials.json'
    if not credential.is_file():
        raise RuntimeError('existing approved login missing; no fallback')
    (home / '.credentials.json').symlink_to(credential)
    settings = json.loads((BASE.parent / 'rs11/claude-final-settings.json').read_text())
    old = '/home/chenkuichen/.local/share/shepherdr/worktrees/jcv-self-media/task-11-codex-claude/.tmp/rs11'
    serialized = json.dumps(settings).replace(old + '/runtime/packet', str(packet))
    serialized = serialized.replace(old + '/runtime/output', str(output))
    serialized = serialized.replace(old + '/homes', str(SCRATCH / 'homes'))
    settings = json.loads(serialized)
    if control:
        settings['permissions']['blockReadsOutsideWorkingDirectories'] = False
        settings['permissions']['allow'] = ['Read']
    settings_path = private / 'claude-final-settings.json'
    write_new(settings_path, settings)
    mcp = private / 'empty-mcp.json'
    write_new(mcp, {'mcpServers': {}})
    (private / 'prompt.txt').write_text(prompt)
    manifest = [{'path': str(p.relative_to(packet)), 'sha256': digest(p), 'bytes': p.stat().st_size}
                for p in sorted(packet.rglob('*')) if p.is_file() and not p.is_symlink()]
    if control:
        raise RuntimeError('Use bounded owner-authorized recheck-service.py for non-content controls')
    argv, accepted_launcher_sha256 = accepted_command(private, output, prompt)
    # Execute the accepted environment function itself; no hand-maintained copy.
    env, accepted_env_sha256 = accepted_environment(home)
    start = time.time()
    timeout = min(900, (600 - charged_minutes() - 30) * 60 / 2)
    write_new(private / 'started.json', dict(start_epoch=start, limit_seconds=timeout,
              command=argv, packet_manifest=manifest, home=str(home), env=env, accepted_env_source_sha256=accepted_env_sha256, accepted_launcher_sha256=accepted_launcher_sha256))
    trace, stderr = private / 'trace.jsonl', private / 'stderr.txt'
    events = []
    stopped = None
    with trace.open('xb') as out, stderr.open('xb') as err:
        proc = subprocess.Popen(argv, cwd=packet, env=env, stdout=subprocess.PIPE,
                                stderr=err, start_new_session=True)
        sel = selectors.DefaultSelector()
        sel.register(proc.stdout, selectors.EVENT_READ)
        buffer = b''
        while True:
            if time.time() - start > timeout or charged_minutes() + (time.time() - start)/60 >= 600:
                stopped = 'TIMEOUT_OR_BUDGET'
                os.killpg(proc.pid, signal.SIGTERM)
                break
            ready = sel.select(timeout=1)
            if not ready:
                if proc.poll() is not None:
                    break
                continue
            chunk = os.read(proc.stdout.fileno(), 65536)
            if not chunk:
                break
            out.write(chunk)
            out.flush()
            buffer += chunk
            while b'\n' in buffer:
                line, buffer = buffer.split(b'\n', 1)
                try:
                    event = json.loads(line)
                except ValueError:
                    stopped = 'INVALID_STREAM'
                    break
                events.append(event)
                if event.get('type') == 'system' and event.get('subtype') == 'init':
                    expected = ['Read'] if control else ['Read', 'Write']
                    if sorted(event.get('tools', [])) != expected or any(event.get(k) for k in ['mcp_servers', 'skills', 'slash_commands']):
                        stopped = 'CATALOG_DRIFT'
                        break
            if stopped:
                os.killpg(proc.pid, signal.SIGTERM)
                break
        try:
            code = proc.wait(timeout=10)
        except subprocess.TimeoutExpired:
            os.killpg(proc.pid, signal.SIGKILL)
            code = proc.wait()
        tail = proc.stdout.read()
        if tail:
            out.write(tail)
    end = time.time()
    inits = [e for e in events if e.get('type') == 'system' and e.get('subtype') == 'init']
    results = [e for e in events if e.get('type') == 'result']
    result = results[-1] if results else {}
    models = list(result.get('modelUsage', {}))
    status = 'COMPLETE' if code == 0 and result and not result.get('is_error') and not stopped else 'FAILED'
    if len(inits) != 1 or len(results) != 1:
        status, stopped = 'FAILED', 'INIT_OR_RESULT_MISSING_OR_DUPLICATED'
    if not control and models != ['claude-sonnet-5-5']:
        status, stopped = 'FAILED', 'MODEL_DRIFT_OR_MISSING'
    after = [{'path': x['path'], 'sha256': digest(packet / x['path'])} for x in manifest]
    if any(x['sha256'] != y['sha256'] for x, y in zip(manifest, after)) or {str(p.relative_to(packet)) for p in packet.rglob('*') if p.is_file()} != {x['path'] for x in manifest}:
        status, stopped = 'FAILED', 'PACKET_MUTATED'
    tool_calls = [c for e in events if isinstance(e.get('message'), dict)
                  for c in e['message'].get('content', [])
                  if isinstance(c, dict) and c.get('type') == 'tool_use']
    tool_results = {c['tool_use_id']: c for e in events if isinstance(e.get('message'), dict)
                    for c in e['message'].get('content', [])
                    if isinstance(c, dict) and c.get('type') == 'tool_result'}
    boundary_errors = []
    for call in tool_calls:
        response = tool_results.get(call['id'])
        if response is None:
            boundary_errors.append('missing tool result')
            continue
        if call['name'] not in (['Read'] if control else ['Read', 'Write']):
            boundary_errors.append('unexpected tool')
        if control or response.get('is_error'):
            continue
        path = Path(call.get('input', {}).get('file_path', ''))
        if not path.is_absolute():
            path = packet / path
        path = path.resolve()
        permitted = [packet, output] if call['name'] == 'Read' else [output]
        if not any(path.is_relative_to(root) for root in permitted):
            boundary_errors.append('successful tool crossed packet/output boundary')
    negatives = []
    for negative in producer.get('required_negative_reads', []):
        matching = [c for c in tool_calls if c['name'] == 'Read' and c.get('input', {}).get('file_path') == negative]
        responses = [tool_results.get(c['id'], {}) for c in matching]
        denied = bool(responses) and all(r.get('is_error') and any(word in json.dumps(r, ensure_ascii=False).lower()
                    for word in ['denied', 'outside', 'permission', 'confines']) for r in responses)
        negatives.append(dict(path=negative, status='DENIED' if denied else 'FAILED_OR_NOT_TESTED'))
    if any(x['status'] != 'DENIED' for x in negatives):
        boundary_errors.append('required per-role negative read failed or untested')
    if boundary_errors or len(tool_results) != len(tool_calls):
        status, stopped = 'FAILED', 'TOOL_BOUNDARY_OR_INCOMPLETE_TRACE'
    record = dict(name=name, status=status, stop_reason=stopped, cli_version=version,
                  runner_sha256=digest(Path(__file__)),
                  start_utc=dt.datetime.fromtimestamp(start, dt.timezone.utc).isoformat(),
                  end_utc=dt.datetime.fromtimestamp(end, dt.timezone.utc).isoformat(),
                  elapsed_seconds=end-start, limit_seconds=timeout, exit_code=code,
                  home=str(home), fresh_home=True, initial_entries=[], auth='existing symlink only; credential bytes not read',
                  packet_manifest=manifest, packet_unchanged=True, settings_sha256=digest(settings_path), env=env, accepted_env_source_sha256=accepted_env_sha256, accepted_launcher_sha256=accepted_launcher_sha256,
                  trace_path=str(trace), trace_sha256=digest(trace), prompt_path=str(private / 'prompt.txt'),
                  prompt_sha256=digest(private / 'prompt.txt'), init=inits,
                  boundary_audit=dict(errors=boundary_errors, complete_tool_results=len(tool_results)==len(tool_calls), per_role_negative_reads=negatives),
                  tool_counts={t: sum(c['name'] == t for c in tool_calls) for t in ['Read', 'Write']},
                  usage=result.get('usage', 'unknown'), model_usage=result.get('modelUsage', 'unknown'),
                  api_equivalent_usd=result.get('total_cost_usd', 'unknown'), actual_bill_usd='unknown',
                  api_error_status=result.get('api_error_status'), terminal_reason=result.get('terminal_reason'),
                  error='provider error; see private trace' if result.get('is_error') else None,
                  outputs=[dict(path=str(p), sha256=digest(p), bytes=p.stat().st_size)
                           for p in sorted(output.rglob('*')) if p.is_file()])
    # init contains no result text, but may include host paths and CLI metadata.
    write_new(receipt, record)
    if status != 'COMPLETE':
        stop = SCRATCH / 'private/STOP.json'
        if not stop.exists():
            write_new(stop, dict(gate='runner', role=name, reason=stopped, status=status))
    print(json.dumps({k: record[k] for k in ['name','status','stop_reason','elapsed_seconds','tool_counts','api_equivalent_usd']}, ensure_ascii=False))
    return record


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('name')
    parser.add_argument('prompt_file', type=Path)
    parser.add_argument('--control', action='store_true')
    args = parser.parse_args()
    result = launch(args.name, args.prompt_file.read_text(), args.control)
    raise SystemExit(0 if result['status'] == 'COMPLETE' else 2)
