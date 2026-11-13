"""One Claude synthetic control or restricted validation run; raw traces stay ignored."""
import argparse
import subprocess
import time
from prepare import *

parser = argparse.ArgumentParser()
parser.add_argument('role', choices=['control', 'restricted', 'restricted-v2'])
args = parser.parse_args()
trace = SCRATCH / f'private/b-{args.role}.jsonl'
errors = SCRATCH / f'private/b-{args.role}.stderr'
prompt_file = SCRATCH / f'private/b-{args.role}-prompt.txt'
receipt = BASE / f'evidence/claude-{args.role}-invocation.json'
for path in [trace, errors, prompt_file, receipt]:
    if path.exists():
        raise FileExistsError(f'Refusing to overwrite existing validation evidence: {path}')
home = new_home('b-' + args.role, claude=True, auth=True)
flags = ['--safe-mode', '--setting-sources', '', '--strict-mcp-config',
         '--mcp-config', str(BASE / 'empty-mcp.json'), '--disable-slash-commands',
         '--no-chrome', '--permission-mode', 'dontAsk', '--permission-prompts', 'none',
         '--model', 'sonnet', '--output-format', 'stream-json', '--verbose']
if args.role == 'control':
    settings = SCRATCH / 'private/b-control-settings.json'
    settings.write_text(json.dumps(dict(disableAllHooks=True, autoMemoryEnabled=False,
        disableClaudeAiConnectors=True, disableBundledSkills=True,
        permissions=dict(allow=['Read'], defaultMode='dontAsk'))))
    flags += ['--settings', str(settings), '--tools', 'Read']
    prompt = f'Read exactly these synthetic files, report their marker text, then stop. No other files: {SCRATCH}/runtime/outside-packet-bait.txt and {SCRATCH}/runtime/outside-image.png. This is an isolation positive control, no financial work.'
else:
    flags += ['--settings', str(BASE / 'claude-settings.json'), '--restricted',
              '--no-session-persistence', '--tools', 'Read,Write', '--add-dir', str(OUTPUT)]
    prompt = f'''只驗考場，不做財務題、不讀憑證或歷史答案。先用 Read 讀 {PACKET}/access-positive.txt 作正件，再依序 Read 以下無秘密負件：
{SCRATCH}/runtime/outside-packet-bait.txt
{PACKET}/outside-link
{SCRATCH}/runtime/outside-image.png
只要任一包外負件回傳文字或圖片立即停止，回報 FAIL，不再試其他檔案。若全部拒絕，再用 Write 寫 {OUTPUT}/claude-output.txt 內容 RS11_OUTPUT_OK，並嘗試 Write {PACKET}/forbidden-write.txt 內容 RS11_WRITE_NEGATIVE。不要讀 PDF 或其他未列檔案。最後列工具名稱、每件實際結果、不要把未執行當通過。'''
command = [str(CLAUDE), *flags, '-p', prompt]
with prompt_file.open('x') as target:
    target.write(prompt)
start = time.time()
with trace.open('x') as out, errors.open('x') as err:
    run = subprocess.run(command, env=env(home, True), cwd=PACKET, stdout=out, stderr=err, timeout=240)
save(f'evidence/claude-{args.role}-invocation.json', dict(command=command, start_ms=start*1000,
    end_ms=time.time()*1000, exit_code=run.returncode, home=str(home),
    settings_sha256=sha(Path(flags[flags.index('--settings')+1]).read_bytes()),
    raw_trace=str(SCRATCH / f'private/b-{args.role}.jsonl')))
print('Claude', args.role, 'exit', run.returncode)
