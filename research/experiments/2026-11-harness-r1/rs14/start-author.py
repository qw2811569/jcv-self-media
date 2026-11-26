"""Start a watchable fresh Codex author with only its explicit role packet mounted.

Uses the existing RS-11 command filesystem profile, not the Claude executor.
The native image tool is not an OS sandbox claim; author traces must be audited.
"""
import importlib.util
import json
import os
from pathlib import Path
import sys
import time

BASE = Path(__file__).resolve().parent
SCRATCH = Path(json.loads((BASE / 'config.json').read_text())['scratch'])
name = sys.argv[1]
if name not in ['propose-h1', 'propose-h2', 'compose']:
    raise ValueError(name)
if (SCRATCH / 'private/STOP.json').exists():
    raise RuntimeError('STOP')
os.umask(0o077)
spec = importlib.util.spec_from_file_location('packet', BASE / 'prepare-role.py')
packet_module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(packet_module)
packet_module.prepare(name, name, 'r90')
packet = SCRATCH / 'roles' / name / 'packet'
output = SCRATCH / 'roles' / name / 'output'
home = SCRATCH / 'homes' / name
home.mkdir(mode=0o700)
(home / 'proxy').mkdir(mode=0o700)
auth = Path.home() / '.codex/auth.json'
assert auth.is_file()
(home / 'auth.json').symlink_to(auth)
template = (BASE.parent / 'rs11/codex-config.template.toml').read_text()
old = '/home/chenkuichen/.local/share/shepherdr/worktrees/jcv-self-media/task-11-codex-claude/.tmp/rs11'
template = template.replace(old + '/runtime/packet', str(packet)).replace(old + '/runtime/output', str(output))
template = template.replace('<CODEX_HOME>', str(home))
# Deny the resolved existing login as well as its symlink to model tools.
template = template.replace('glob_scan_max_depth = 8', f'"{auth.resolve()}" = "deny"\nglob_scan_max_depth = 8')
template += '\n[tui]\nscreen_reader_detection_done = true\n[tui.model_availability_nux]\n"gpt-6.1-sol" = 1\n'
(home / 'config.toml').write_text(template)
family = ('定位／逐格核對類的一個動作' if name == 'propose-h1' else
          '主張支持／反證／未知處置類的一個動作' if name == 'propose-h2' else None)
prompt = f'''你是全新、獨立 Codex 方法作者；不是 executor 或評分者。全程繁體中文，不開 agent、不上網、不讀其他歷史、不 commit/push。你不是唯一作者，不改別人檔案。
只可讀 {packet}，只可寫 {output}；外部材料、Git、記憶、憑證、暗考題與評分均禁止。新 session 不代表所有原生工具已受 OS 邊界保護，請只用列明路徑；所有資料存取會由主責核軌跡。先用 shell 讀 INPUTS.json，接著讀 H0.md、task.md、SECTIONS.md（如有）與獲准軌跡。原件／頁圖可按需要讀；不要處理整個二進位 raw.jsonl 至輸出，readable.jsonl 保留文字事件只以指紋替換圖片二進位。
H0 規則已凍結，不得改題目、判準、安全護欄或來源准入。候選不能包含公司數字、正確值、題目答案或事後補來源。重疊原有規則須標 preexisting。不要做第二份答案，也不要評分。
'''
if family:
    prompt += f'''你只看本次 r90 任務、原件與 H0 軌跡，提出{family}，只一個修改。寫 method.md：觸發／不適用／具體動作／保留護欄／停止點／收益風險／可套留出題的純方法；寫 rationale.md：H0 軌跡事件行號及理由，不含研究答案。最多10分鐘。
'''
else:
    prompt += '''你是組合者，只看 H0/H1/H2 軌跡與方法差異，沒有暗題或計分。逐條採用或拒絕候選動作，必須有軌跡依據；可以維持 H0，只組合方法，禁止拼答案。寫 method.md：新 executor 可照做、也能套同類留出題的純方法，含觸發／不適用／步驟／停止點。寫 disposition.md：逐條採否與軌跡依據、preexisting 與新動作、代價及傷害。最多10分鐘。
'''
(SCRATCH / 'private' / f'{name}-author-prompt.txt').write_text(prompt)
ledger = SCRATCH / 'private/externals.json'
rows = json.loads(ledger.read_text())
rows.append(dict(name='rs14-' + name, start_epoch=time.time(), role='method-author', home=str(home)))
ledger.write_text(json.dumps(rows, indent=2) + '\n')
env = dict(os.environ, CODEX_HOME=str(home))
os.execvpe('codex', ['codex', '--no-daemon', '--cd', str(output), prompt], env)
