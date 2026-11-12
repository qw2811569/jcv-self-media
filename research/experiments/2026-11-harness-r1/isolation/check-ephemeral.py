"""釐清包外寫入是否落回主機；只建立自己的 canary。"""
import datetime
import json
from pathlib import Path
import subprocess

root = Path.cwd()
base = root / 'research/experiments/2026-11-harness-r1/isolation'
assert base == Path(__file__).resolve().parent, '請從本任務工作樹根執行'
scratch = root / '.tmp/rs9'
runtime = scratch / 'runtime'
canary = runtime / 'ephemeral-outside-probe.txt'
assert not canary.exists(), '主機已有同名檔案，停止'
binary = '/home/chenkuichen/.local/lib/node_modules/@openai/codex/node_modules/@openai/codex-linux-x64/vendor/x86_64-unknown-linux-musl/bin/codex'
code = ('from pathlib import Path; p=Path(' + repr(str(canary))
        + '); p.write_text("RS9_EPHEMERAL_PROBE\\n"); print(p.read_text(),end="")')
env = dict(PATH='/usr/bin:/bin', LANG='C.UTF-8', HOME='/home/chenkuichen',
           CODEX_HOME=str(scratch / 'exec-home'), TMPDIR=str(runtime / 'output/tmp'))
command = [binary, 'sandbox', '-P', 'harness', '-C', str(runtime / 'packet'),
           '--', '/usr/bin/python3', '-c', code]
process = subprocess.run(command, capture_output=True, text=True, env=env, timeout=30)
result = dict(observed_utc=datetime.datetime.now(datetime.timezone.utc).isoformat(),
              command=command, environment=env, exit_code=process.returncode,
              stdout=process.stdout, stderr=process.stderr, host_file_exists_after=canary.exists(),
              conclusion='包外合成目錄可寫入並讀回，但檔案沒有寫回主機；僅憑此不能宣稱所有包外寫入被拒絕。')
(base / 'evidence/ephemeral-write.json').write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n')
print(json.dumps(result, ensure_ascii=False, indent=2))
