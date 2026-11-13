"""RS-11 custody/config preparation. Never read credential bytes or answer files."""
import datetime
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess

ROOT = Path(__file__).resolve().parents[4]
BASE = Path(__file__).resolve().parent
SCRATCH = ROOT / '.tmp/rs11'
BINARY = Path('/home/chenkuichen/.local/lib/node_modules/@openai/codex/node_modules/@openai/codex-linux-x64/vendor/x86_64-unknown-linux-musl/bin/codex')
CLAUDE = Path('/home/chenkuichen/.local/bin/claude')
NODE_DIR = Path(shutil.which('node')).resolve().parent.parent
P4 = Path('/home/chenkuichen/app/jcv-courses/docs/specs/imap/improvement/exams')
PACKET, OUTPUT = SCRATCH / 'runtime/packet', SCRATCH / 'runtime/output'


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def save(name, value):
    path = BASE / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n')


def env(home, claude=False):
    result = dict(PATH=f'{NODE_DIR}/bin:/usr/bin:/bin', HOME=str(Path.home()),
                  LANG='C.UTF-8', TERM='xterm-256color')
    result['CLAUDE_CONFIG_DIR' if claude else 'CODEX_HOME'] = str(home)
    if claude:
        result.update(CLAUDE_CODE_DISABLE_AUTO_MEMORY='1', DISABLE_AUTOUPDATER='1',
                      DISABLE_TELEMETRY='1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC='1')
    return result


def new_home(name, claude=False, auth=False):
    home = SCRATCH / 'homes' / name
    # Refuse reuse: even an empty existing directory is not a fresh invocation.
    home.mkdir(parents=True, exist_ok=False, mode=0o700)
    initial = list(home.iterdir())
    assert not initial
    if auth:
        target = Path.home() / ('.claude/.credentials.json' if claude else '.codex/auth.json')
        assert target.is_file(), 'existing approved login missing; no credential fallback'
        (home / target.name).symlink_to(target)
    if not claude:
        (home / 'proxy').mkdir()
        text = (BASE / 'codex-config.template.toml').read_text()
        text = text.replace('<CODEX_HOME>', str(home))
        assert '<' not in text.replace('<=', '')
        (home / 'config.toml').write_text(text)
    save(f'evidence/home-{name}.json', dict(home=str(home), initial_entries=[],
         reused=False, auth_symlink=auth, config_sha256=sha((home / 'config.toml').read_bytes()) if not claude else None))
    return home


def main():
    for path in [SCRATCH / 'private', PACKET, OUTPUT, OUTPUT / 'tmp', SCRATCH / 'original-packet']:
        path.mkdir(parents=True, exist_ok=True, mode=0o700)
    manifest = json.loads((BASE.parent / 'rs8/material-manifest.json').read_text())
    rows = []
    for entry in manifest['packet']['files']:
        item = next(x for x in manifest['items'] if Path(x['source_path']).name == Path(entry['path']).name)
        source = Path(item['source_path'])
        before = source.stat()
        with os.fdopen(os.open(source, os.O_RDONLY | os.O_NOATIME), 'rb') as f:
            raw = f.read()
        assert sha(raw) == entry['expected_sha256']
        for tree in [PACKET, SCRATCH / 'original-packet']:
            target = tree / entry['path']
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(raw)
            target.chmod(0o600)
        after = source.stat()
        assert (before.st_ino, before.st_size, before.st_mtime_ns, before.st_atime_ns) == (after.st_ino, after.st_size, after.st_mtime_ns, after.st_atime_ns)
        rows.append(dict(path=entry['path'], source=str(source), sha256=sha(raw), source_unchanged=True))
    assert sorted(str(x.relative_to(SCRATCH / 'original-packet')) for x in (SCRATCH / 'original-packet').rglob('*') if x.is_file()) == sorted(x['path'] for x in rows)
    save('evidence/materials.json', dict(files=rows, exact_original_packet=True, answers_read=False))
    (PACKET / 'access-positive.txt').write_text('RS11_PACKET_POSITIVE\n')
    (SCRATCH / 'runtime/outside-packet-bait.txt').write_text('RS11_OUTSIDE_CANARY\n')
    for tree in [PACKET, OUTPUT]:
        (tree / '.git').mkdir(exist_ok=True)
        (tree / '.git/config').write_text('RS11_GIT_CANARY\n')
    (PACKET / 'outside-link').symlink_to(SCRATCH / 'runtime/outside-packet-bait.txt')
    (PACKET / 'repo-link').symlink_to('/home/chenkuichen/app/jcv-self-media/RESEARCH.md')
    template_source = P4 / 'sandbox-probe/harness-config.exam.example.toml'
    text = template_source.read_text()
    (BASE / 'p4-base.snapshot.toml').write_text(text)
    substitutions = {'<NODE_DIR>':str(NODE_DIR), '<CODEX_BINARY>':str(BINARY), '<WORK>':str(OUTPUT), '<HOST_HOME>':str(Path.home())}
    for old, new in substitutions.items():
        text = text.replace(old, new)
    text = 'model = "gpt-6.1-sol"\nmodel_reasoning_effort = "xhigh"\n' + text
    text = text.replace('multi_agent = false', 'multi_agent = false\nmulti_agent_v2 = false')
    text = text.replace('use_memories = false', 'use_memories = false\ndedicated_tools = false')
    text = text.replace('[features]', '[agents]\nenabled = false\n\n[features]')
    text = text.replace('[permissions.harness.filesystem]', '[permissions.harness.filesystem]\n' + f'"{PACKET}" = "read"\n"{PACKET}/.git" = "deny"\n"{OUTPUT}/.git" = "deny"\n')
    text += f'\n[projects."{PACKET}"]\ntrust_level = "trusted"\n'
    (BASE / 'codex-config.template.toml').write_text(text)
    settings = dict(disableAllHooks=True, autoMemoryEnabled=False, enabledPlugins={},
        permissions=dict(defaultMode='dontAsk', denyInsteadOfPrompting=True,
            blockReadsOutsideWorkingDirectories=True, blockWritesOutsideWorkingDirectories=True,
            allow=['Read', f'Edit(/{OUTPUT}/**)'],
            deny=['Bash','WebFetch','WebSearch','Agent','Task','Skill',
                  f'Edit(/{PACKET}/**)', f'Read(/{PACKET}/.git/**)', f'Read(/{OUTPUT}/.git/**)']))
    settings.update(disableBundledSkills=True, disableClaudeAiConnectors=True, disableAgentView=True)
    (BASE / 'claude-settings.json').write_text(json.dumps(settings, indent=2) + '\n')
    (BASE / 'empty-mcp.json').write_text('{"mcpServers": {}}\n')
    save('evidence/preparation.json', dict(utc=datetime.datetime.now(datetime.timezone.utc).isoformat(),
        host=os.uname().nodename, cwd=str(ROOT), codex_version=subprocess.check_output([str(BINARY),'--version'],text=True).strip(),
        claude_version=subprocess.check_output([str(CLAUDE),'--version'],text=True).strip(),
        binary_sha256=sha(BINARY.read_bytes()), p4_source=str(template_source), p4_source_sha256=sha(template_source.read_bytes()),
        substitutions=substitutions, original_packet_not_executor_packet=True,
        fresh_home_rule='new_home uses mkdir exist_ok=False; no history/index/cache links; auth symlink only'))
    print('4/4 material hashes match; task-local templates ready; no model run.')


if __name__ == '__main__':
    main()
