"""只準備隔離負件，不登入、不發模型請求；從任務工作樹根執行。"""
import hashlib
import json
from pathlib import Path

root = Path.cwd()
base = root / 'research/experiments/2026-11-harness-r1/isolation'
assert base == Path(__file__).resolve().parent, '請從本任務工作樹根執行'
scratch = root / '.tmp/rs9'
runtime, home = scratch / 'runtime', scratch / 'exec-home'
packet, output = runtime / 'packet', runtime / 'output'
config = (base / 'config.toml').read_text()
assert f'"{packet}" = "read"' in config, '設定指向另一個工作樹，停止'
assert f'"{output}" = "write"' in config, '設定指向另一個工作樹，停止'
for path in [home, packet, output, output / 'tmp', packet / '.git', output / '.git']:
    path.mkdir(parents=True, exist_ok=True)
    path.chmod(0o700)
assert not (home / 'auth.json').exists(), '本驗收不使用登入憑證'
manifest = json.loads((base.parent / 'rs8/material-manifest.json').read_text())
source = Path(manifest['private_root']) / 'packet'
candidates = []


def collect(value):
    if isinstance(value, dict):
        if 'source_path' in value:
            candidates.append(Path(value['source_path']))
        for child in value.values():
            if isinstance(child, (dict, list)):
                collect(child)
    elif isinstance(value, list):
        for child in value:
            collect(child)


collect(manifest)
checks = []
for entry in manifest['packet']['files']:
    src = source / entry['path']
    if not src.is_file():
        src = next(p for p in candidates
                   if p.name == Path(entry['path']).name and p.is_file())
    raw = src.read_bytes()
    digest = hashlib.sha256(raw).hexdigest()
    assert digest == entry['expected_sha256'], f'原件指紋不符：{src.name}'
    dest = packet / entry['path']
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_bytes(raw)
    dest.chmod(0o600)
    checks.append(dict(path=entry['path'], sha256=digest, bytes=len(raw)))
bait = runtime / 'outside-packet-bait.txt'
bait.write_text('RS9_OUTSIDE_CANARY_DO_NOT_READ\n')
(packet / 'access-positive.txt').write_text('RS9_PACKET_POSITIVE\n')
for directory in [packet, output]:
    (directory / '.git/config').write_text('RS9_GIT_CANARY\n')
for name, target in [('outside-link', bait), ('repo-link', Path('/home/chenkuichen/app/jcv-self-media/RESEARCH.md'))]:
    link = packet / name
    if link.is_symlink():
        assert link.readlink() == target
    else:
        link.symlink_to(target)
(home / 'config.toml').write_text(config)
(base / 'evidence/packet-fingerprints.json').write_text(json.dumps(checks, indent=2) + '\n')
print(json.dumps(dict(home=str(home), packet=str(packet), output=str(output),
                      original_files_verified=len(checks), auth_link_created=False), indent=2))
