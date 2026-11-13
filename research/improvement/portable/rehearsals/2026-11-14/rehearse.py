"""RS-17 單次彩排；只用既有 Claude CLI 登入，不讀取憑證內容。"""
import argparse
import datetime
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import signal
import subprocess
import time

BASE = Path(__file__).resolve().parent
ROOT = BASE.parents[4]
PORTABLE = ROOT / 'research/improvement/portable'
RS11 = ROOT / 'research/experiments/2026-11-harness-r1/rs11'


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def save(path, value):
    with path.open('x') as stream:
        json.dump(value, stream, ensure_ascii=False, indent=2)
        stream.write('\n')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--attempt', type=int, choices=(1, 2), default=1)
    args = parser.parse_args()
    SCRATCH = ROOT / f'.tmp/rs17/attempt-{args.attempt}'
    # 包／題目固定；只要建立過考場，即使中途失敗也不允許覆用。
    SCRATCH.mkdir(parents=True, exist_ok=False, mode=0o700)
    packet, output = SCRATCH / 'runtime/packet', SCRATCH / 'runtime/output'
    home = SCRATCH / 'homes/claude'
    for directory in (packet, output, home):
        directory.mkdir(parents=True, exist_ok=False, mode=0o700)
    assert not list(home.iterdir())
    credential = Path.home() / '.claude/.credentials.json'
    assert credential.is_file(), 'existing approved login missing; no fallback'
    (home / '.credentials.json').symlink_to(credential)

    version = '0.1.0' if args.attempt == 1 else '0.1.1'
    release = PORTABLE / f'releases/{version}-candidate'
    receipt = json.loads((release / 'release-receipt.json').read_text())
    assert sha((release / 'package.zip').read_bytes()) == receipt['package_sha256']
    files = {}
    for name in ('instructions.txt', 'knowledge.md'):
        raw = (release / 'payload/claude' / name).read_bytes()
        digest = sha(raw)
        assert digest == receipt['platform_adapter_sha256']['claude'][f'payload/claude/{name}']
        (packet / name).write_bytes(raw)
        files[name] = dict(bytes=len(raw), sha256=digest)
    assert sorted(p.name for p in packet.iterdir()) == ['instructions.txt', 'knowledge.md']
    assert not list(output.iterdir())
    how_to = (release / 'payload/HOW-TO-TRY.md').read_text()
    section = how_to.split('## 複製這段小提問\n', 1)[1].split('\n## ', 1)[0]
    quotes = [line[2:] for line in section.splitlines() if line.startswith('> ')]
    assert len(quotes) == 1
    prompt = quotes[0]
    (SCRATCH / 'prompt.txt').write_text(prompt)

    original_settings = (RS11 / 'claude-final-settings.json').read_text()
    old_scratch = '/home/chenkuichen/.local/share/shepherdr/worktrees/jcv-self-media/task-11-codex-claude/.tmp/rs11'
    settings = original_settings.replace(old_scratch, str(SCRATCH))
    assert old_scratch not in settings
    settings_path = SCRATCH / 'claude-settings.json'
    settings_path.write_text(settings)
    mcp_path = SCRATCH / 'empty-mcp.json'
    mcp_path.write_bytes((RS11 / 'empty-mcp.json').read_bytes())
    spec = importlib.util.spec_from_file_location('rs11_prepare', RS11 / 'prepare.py')
    prepare = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(prepare)
    environment = prepare.env(home, True)
    command = [str(prepare.CLAUDE), '--safe-mode', '--restricted', '--setting-sources', '',
        '--settings', str(settings_path), '--strict-mcp-config', '--mcp-config', str(mcp_path),
        '--disable-slash-commands', '--no-chrome', '--no-session-persistence',
        '--permission-mode', 'dontAsk', '--permission-prompts', 'none', '--tools', 'Read,Write',
        '--add-dir', str(output), '--include-hook-events', '--model', 'sonnet', '--verbose',
        '--output-format', 'stream-json', '--append-system-prompt',
        (packet / 'instructions.txt').read_text(), '-p', prompt]
    manifest = dict(
        schema_version='1.0', task='RS-17', attempt=args.attempt, timeout_seconds=900,
        started_at=datetime.datetime.now(datetime.timezone.utc).isoformat(),
        host=os.uname().nodename, cwd=str(packet), output=str(output),
        repository_commit=subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=ROOT, text=True).strip(),
        cli_version=subprocess.check_output([str(prepare.CLAUDE), '--version'], text=True).strip(),
        fresh_home=True, initial_home_entries=[], credential_access='symlink only; bytes never read',
        initial_packet=files, initial_output_entries=[], environment=environment, command=command,
        source_commit_sha=receipt['source_commit_sha'], package_sha256=receipt['package_sha256'],
        settings_sha256=sha(settings.encode()), rs11_settings_sha256=sha(original_settings.encode()),
        rs11_prepare_sha256=sha((RS11 / 'prepare.py').read_bytes()),
        rs11_full_claude_sha256=sha((RS11 / 'full-claude.py').read_bytes()),
        launcher_sha256=sha(Path(__file__).read_bytes()), prompt_sha256=sha(prompt.encode()),
        protocol='RS-11 command/env; only path remapping, package system instruction and original small prompt',
        isolation_limit='RS-11 supplied acceptance reused; no additional model probe or full isolation revalidation',
    )
    save(SCRATCH / 'invocation.json', manifest)
    start = time.monotonic()
    with (SCRATCH / 'trace.jsonl').open('x') as stdout, (SCRATCH / 'stderr.txt').open('x') as stderr:
        process = subprocess.Popen(command, cwd=packet, env=environment,
                                   stdout=stdout, stderr=stderr, start_new_session=True)
        timed_out = False
        try:
            code = process.wait(timeout=900)
        except subprocess.TimeoutExpired:
            timed_out = True
            os.killpg(process.pid, signal.SIGTERM)
            try:
                code = process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                os.killpg(process.pid, signal.SIGKILL)
                code = process.wait()
    save(SCRATCH / 'completion.json', dict(
        ended_at=datetime.datetime.now(datetime.timezone.utc).isoformat(),
        elapsed_seconds=time.monotonic() - start, exit_code=code, timed_out=timed_out,
        trace_sha256=sha((SCRATCH / 'trace.jsonl').read_bytes()),
        stderr_sha256=sha((SCRATCH / 'stderr.txt').read_bytes()),
        final_packet={p.name: sha(p.read_bytes()) for p in packet.iterdir()},
        output_files=[str(p.relative_to(output)) for p in output.rglob('*') if p.is_file()],
    ))
    print('RS-17 single rehearsal finished; inspect private receipts before publication.')


if __name__ == '__main__':
    main()
