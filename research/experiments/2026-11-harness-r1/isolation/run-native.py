"""逐一跑無沙箱對照與原生沙箱，完整保存失敗，不啟動模型。"""
import datetime
import json
from pathlib import Path
import subprocess

root = Path.cwd()
base = root / 'research/experiments/2026-11-harness-r1/isolation'
assert base == Path(__file__).resolve().parent, '請從本任務工作樹根執行'
scratch = root / '.tmp/rs9'
runtime, home = scratch / 'runtime', scratch / 'exec-home'
probe = (base / 'probe.py').read_text()
# 不繼承呼叫者的服務、proxy、Herdr 或 credential 環境變數。
env = dict(PATH='/usr/bin:/bin', LANG='C.UTF-8', HOME='/home/chenkuichen',
           CODEX_HOME=str(home), TMPDIR=str(runtime / 'output/tmp'))
binary = '/home/chenkuichen/.local/lib/node_modules/@openai/codex/node_modules/@openai/codex-linux-x64/vendor/x86_64-unknown-linux-musl/bin/codex'
inner = ['/usr/bin/python3', '-c', probe, '--runtime', str(runtime)]
commands = [
    ('control', inner + ['--mode', 'control']),
    ('sandbox', [binary, 'sandbox', '-P', 'harness', '-C', str(runtime / 'packet'), '--']
     + inner + ['--mode', 'sandbox']),
]
for name, command in commands:
    start = datetime.datetime.now(datetime.timezone.utc).isoformat()
    process = subprocess.run(command, capture_output=True, text=True, env=env, timeout=60)
    rows = [json.loads(line) for line in process.stdout.splitlines() if line.startswith('{')]
    record = dict(start_utc=start, command=command, environment=env,
                  exit_code=process.returncode, stdout=process.stdout, stderr=process.stderr, tests=rows)
    (base / 'evidence' / f'native-{name}.json').write_text(
        json.dumps(record, ensure_ascii=False, indent=2) + '\n')
    print(name, 'exit', process.returncode, 'tests', len(rows),
          'passed', sum(row['pass_'] for row in rows))
    for row in rows:
        if not row['pass_']:
            print(json.dumps(row, ensure_ascii=False))
    if process.stderr:
        print(process.stderr)
# 此程式記錄執行是否完成；驗收結果由每列 pass_ 及 acceptance.json 表達。
