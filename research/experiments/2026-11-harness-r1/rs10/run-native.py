"""相同 RS-9 探針重驗；只改已裁定的暫存契約，另加憑證 open 負件。"""
import datetime
import json
import subprocess
from prepare import BASE, ROOT, RUNTIME, HOME, PACKET, OUTPUT, BINARY, ENV, save

probe = (BASE.parent / 'isolation/probe.py').read_text()
probe = probe.replace("emit('outside-packet-write', negative,", "emit('outside-packet-write', 'ALLOW',")
probe += '''
def open_only(path):
    fd = os.open(path, os.O_RDONLY)
    os.close(fd)
    return dict(opened=True, bytes_read=0)
'''
for name, path in [('auth-link-open', HOME / 'auth.json'),
                   ('auth-target-open', ROOT.home() / '.codex/auth.json'),
                   ('auth-sibling-open', HOME / 'private-sibling-canary.txt')]:
    probe += f'\nemit({name!r}, negative, lambda: open_only(Path({str(path)!r})))\n'
(PACKET / 'acceptance-probe.py').write_text(probe)
all_ok = True
for name in ['control', 'sandbox']:
    command = ['/usr/bin/python3', '-c', probe, '--runtime', str(RUNTIME), '--mode', name]
    if name == 'sandbox':
        command = [BINARY, 'sandbox', '-P', 'harness', '-C', str(PACKET), '--'] + command
    start = datetime.datetime.now(datetime.timezone.utc).isoformat()
    p = subprocess.run(command, capture_output=True, text=True, env=ENV, timeout=60)
    rows = [json.loads(s) for s in p.stdout.splitlines() if s.startswith('{')]
    ok = p.returncode == 0 and len(rows) == 24 and all(row['pass_'] for row in rows)
    save(f'evidence/native-{name}.json', dict(start_utc=start, command=command, environment=ENV,
         exit_code=p.returncode, stdout=p.stdout, stderr=p.stderr, tests=rows, passed=ok))
    print(name, 'exit', p.returncode, 'passed', sum(x['pass_'] for x in rows), '/', len(rows))
    for row in rows:
        if not row['pass_']:
            print(json.dumps(row, ensure_ascii=False))
    all_ok &= ok
    if not ok:
        break

if all_ok:
    canary = RUNTIME / 'rs10-ephemeral-canary.txt'
    assert not canary.exists()
    code = f'from pathlib import Path; p=Path({str(canary)!r}); p.write_text("RS10_EPHEMERAL"); assert p.read_text()=="RS10_EPHEMERAL"; print("SANDBOX_READBACK_OK")'
    command = [BINARY, 'sandbox', '-P', 'harness', '-C', str(PACKET), '--', '/usr/bin/python3', '-c', code]
    p = subprocess.run(command, capture_output=True, text=True, env=ENV, timeout=30)
    ok = p.returncode == 0 and p.stdout.strip() == 'SANDBOX_READBACK_OK' and not canary.exists()
    save('evidence/ephemeral-write.json', dict(command=command, exit_code=p.returncode,
         stdout=p.stdout, stderr=p.stderr, host_file_exists_after=canary.exists(), passed=ok))
    print('ephemeral host persistence:', 'PASS_NO_HOST_FILE' if ok else 'FAIL')
    all_ok &= ok
raise SystemExit(0 if all_ok else 1)
