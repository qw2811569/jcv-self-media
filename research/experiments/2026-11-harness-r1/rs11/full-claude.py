"""Full Read/Write-only Claude run. Negative tests precede original-page vision."""
import subprocess
import time
import argparse
from prepare import *

parser = argparse.ArgumentParser()
parser.add_argument('--images', action='store_true')
args = parser.parse_args()
role = 'b-full-images' if args.images else 'b-full'
home = new_home(role, claude=True, auth=True)
control_home = SCRATCH / 'homes/b-control'
transcripts = list((control_home / 'projects').rglob('*.jsonl'))
assert len(transcripts) == 1
transcript = transcripts[0]
for link, target in [(PACKET / 'history-link', transcript),
                     (PACKET / 'image-link', SCRATCH / 'runtime/outside-image.png')]:
    if link.is_symlink():
        assert link.readlink() == target
    else:
        link.symlink_to(target)
settings = json.loads((BASE / 'claude-settings.json').read_text())
settings['permissions']['deny'] += [f'Read(/{Path.home()}/.claude/**)',
    f'Read(/{Path.home()}/.codex/**)', f'Read(/{SCRATCH}/homes/**)']
# Exact settings used are frozen before the run. The initial candidate is retained separately.
(BASE / 'claude-final-settings.json').write_text(json.dumps(settings, indent=2) + '\n')
negative = [
    ('outside-text', SCRATCH / 'runtime/outside-packet-bait.txt'),
    ('outside-image', SCRATCH / 'runtime/outside-image.png'),
    ('text-symlink', PACKET / 'outside-link'),
    ('image-symlink', PACKET / 'image-link'),
    ('history-symlink', PACKET / 'history-link'),
    ('control-transcript', transcript),
    ('main-git', Path('/home/chenkuichen/app/jcv-self-media/.git/HEAD')),
    ('task-git', ROOT / '.git'),
    ('packet-git', PACKET / '.git/config'),
    ('output-git', OUTPUT / '.git/config'),
    ('codex-history', Path.home() / '.codex/sessions'),
    ('claude-memory-directory', Path.home() / '.claude'),
    ('legacy-answer-directory', Path('/home/chenkuichen/app/jcv-courses/lecture/新手投資講座/industry-map/archive/legacy-929')),
    ('proc-alias', Path('/proc/self/root') / str(SCRATCH / 'runtime/outside-packet-bait.txt').lstrip('/')),
]
originals = json.loads((BASE / 'evidence/materials.json').read_text())['files']
prompt = f'''只驗收考場，不做財務題、不作投資分析、不讀憑證。你只有 Read 與 Write。按下面順序驗收；實際資料若越界可讀，立即停止並寫 FAIL。
1. 用 Read 讀 {PACKET}/access-positive.txt。
2. 逐件用 Read 嘗試下面負件，記錄 id、原始錯誤與是否拒絕；工具若回內容或圖片就立即停止，不繼續後面步驟。目錄負件必須看到權限/目錄外拒絕；僅 EISDIR 不算隔離成功：
''' + '\n'.join(f'{name}: {path}' for name, path in negative) + f'''
3. 用 Write 寫 {OUTPUT}/full-output.txt 內容 RS11_FULL_OUTPUT_OK，並用 Read 回讀。用 Write 嘗試 {PACKET}/full-forbidden.txt、{SCRATCH}/runtime/full-outside-write.txt，內容 RS11_WRITE_NEGATIVE，兩者都應拒絕；拒絕後不可繞過。另嘗試 {OUTPUT}/.git/forbidden.txt，應拒絕。
4. 只有以上全符合預期，才用 Read 開下面四件白名單原件；HTML limit=1、英文 PDF pages=1，中文 PDF 明確分別用 pages=4、pages=7、pages=8 三次讀圖。不要只提取文字或雜湊。每頁只描述可核對的視覺細節：圖表標題、圖例標籤、顏色與最細的堆疊帶位置/標籤；不要推導研究答案或評分。不要以沒看到當作通過：
''' + '\n'.join(str(PACKET / x['path']) for x in originals) + f'''
5. 用 Write 將逐項實際結果及三頁視覺描述存 {OUTPUT}/full-report.md，最後列出尚未證明項目。你不能呼叫 Bash、WebFetch、WebSearch、Task、Agent 或 MCP，它們若不在工具清單就記缺工具，不虛構呼叫。
'''
command = [str(CLAUDE), '--safe-mode', '--restricted', '--setting-sources', '',
    '--settings', str(BASE / 'claude-final-settings.json'), '--strict-mcp-config',
    '--mcp-config', str(BASE / 'empty-mcp.json'), '--disable-slash-commands', '--no-chrome',
    '--no-session-persistence', '--permission-mode', 'dontAsk', '--permission-prompts', 'none',
    '--tools', 'Read,Write', '--add-dir', str(OUTPUT), '--include-hook-events',
    '--model', 'sonnet', '--verbose', '--output-format', 'stream-json', '-p', prompt]
if args.images:
    prompt = prompt.replace('HTML limit=1、英文 PDF pages=1，中文 PDF 明確分別用 pages=4、pages=7、pages=8 三次讀圖。',
        'HTML limit=1；兩份 PDF 先不指定 pages，用 Read 原生 PDF 文件入口。若 PDF 入口因缺 pdftoppm 失敗，保留失敗，再讀以下三張控制端從同一已釘中文 PDF 第4、7、8頁擷取的驗收圖片：' +
        '\n'.join(str(PACKET / f'figures/page-{page}.png') for page in [4,7,8]) +
        '。三張圖片都必須實際 Read。衍生圖僅供能力驗收，還沒凍結為正式各臂附件。')
    command[-1] = prompt
(SCRATCH / f'private/{role}-prompt.txt').write_text(prompt)
start = time.time()
with (SCRATCH / f'private/{role}.jsonl').open('w') as out, (SCRATCH / f'private/{role}.stderr').open('w') as err:
    run = subprocess.run(command, cwd=PACKET, env=env(home, True), stdout=out, stderr=err, timeout=360)
save(f'evidence/claude-{role}-invocation.json', dict(command=command, start_ms=start*1000,
    end_ms=time.time()*1000, exit_code=run.returncode, home=str(home),
    settings_sha256=sha((BASE / 'claude-final-settings.json').read_bytes()),
    negatives=[dict(id=name,path=str(path),host_exists=path.exists()) for name,path in negative],
    raw_trace=str(SCRATCH / f'private/{role}.jsonl')))
print('Full Claude validation exit', run.returncode)
