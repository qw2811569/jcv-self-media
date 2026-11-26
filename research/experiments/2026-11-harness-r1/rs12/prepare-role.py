"""Build one immutable role packet from explicit experiment inputs, never repo trees."""
import argparse
import hashlib
import json
from pathlib import Path
import shutil

BASE = Path(__file__).resolve().parent
ROOT = BASE.parents[3]
SCRATCH = ROOT / '.tmp/rs12'

R90 = '''從封包內欣興中英文法說第4、7、8頁與合併財報，交三季度產品分類全表
（產品平台與產品應用）、當季毛利率、H1／Q1／Q2 EPS 各自來源與讀法，
說明兩種分類能否相加、哪些展望沒有原件支持；不算估值。
必要抽取不能少答來避錯。目視、計算、推論與合理未知須分清，保留證據定位。'''
R97 = '''只用封包內南電 MOPS 合併財報，抽 H1／Q2 基本與稀釋 EPS，交
period／context／unit／sign；說明僅憑 EPS 相同能否判無稀釋，以及歷史業外
哪些尚未證實為經常性。不要求股數分母，不斷言實際稀釋股數，不搭未來四季情境。'''


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def project_trace(source, target):
    # A mechanical projection, not a model summary: retain every event/field;
    # replace binary image bytes only. The complete raw trace is supplied too.
    def strip_binary(obj):
        if isinstance(obj, dict):
            return {k: (dict(binary_omitted=True, sha256=hashlib.sha256(v.encode()).hexdigest(),
                            reason='Read corresponding original PDF/image in this packet')
                        if k == 'data' and isinstance(v, str) and len(v) > 1000
                        else strip_binary(v)) for k, v in obj.items()}
        if isinstance(obj, list):
            return [strip_binary(x) for x in obj]
        return obj
    with target.open('x') as f:
        for line in source.read_text().splitlines():
            f.write(json.dumps(strip_binary(json.loads(line)), ensure_ascii=False) + '\n')


def prepare(name, kind, case, method=None):
    if (SCRATCH / 'private/STOP.json').exists():
        raise RuntimeError('STOP: this round is blocked; do not prepare or rerun content')
    gate = json.loads((BASE / 'preflight.json').read_text())
    if gate['status'] != 'PASS':
        raise RuntimeError('preflight not passed')
    role = SCRATCH / 'roles' / name
    role.mkdir(parents=True, exist_ok=False, mode=0o700)
    packet, output = role / 'packet', role / 'output'
    packet.mkdir(mode=0o700)
    output.mkdir(mode=0o700)
    shutil.copyfile(SCRATCH / 'common/h0/H0.md', packet / 'H0.md')
    task = R90 if case == 'r90' else R97
    (packet / 'task.md').write_text(task + '\n')
    if kind != 'compose':
        shutil.copytree(SCRATCH / 'custody/originals' / case, packet / 'originals')
        derived = packet / 'derived'
        derived.mkdir()
        for source in (SCRATCH / 'common/derived').iterdir():
            if (case == 'r90' and not source.name.startswith('8046')) or (case == 'r97' and source.name.startswith('8046')):
                shutil.copyfile(source, derived / source.name)
    if method:
        shutil.copyfile(method, packet / 'method.md')
    trajectory_roles = ['r90-h0'] if kind in ['propose-h1', 'propose-h2'] else ['r90-h0', 'r90-h1', 'r90-h2'] if kind == 'compose' else []
    for previous in trajectory_roles:
        invocation = json.loads((BASE / 'invocations' / f'{previous}.json').read_text())
        if invocation['status'] != 'COMPLETE':
            raise RuntimeError('previous execution not complete')
        target = packet / 'trajectories' / previous
        target.mkdir(parents=True)
        source = Path(invocation['trace_path'])
        if sha(source) != invocation['trace_sha256']:
            raise RuntimeError('trace fingerprint drift')
        shutil.copyfile(source, target / 'raw.jsonl')
        project_trace(source, target / 'readable.jsonl')
        for item in invocation['outputs']:
            source = Path(item['path'])
            if sha(source) != item['sha256']:
                raise RuntimeError('output fingerprint drift')
            shutil.copyfile(source, target / source.name)
        previous_method = SCRATCH / 'roles' / previous / 'packet/method.md'
        if previous_method.exists():
            shutil.copyfile(previous_method, target / 'method.md')
    preamble = f'''你在離線原件取證考場。只有 Read／Write，禁止包外讀取、歷史、上網、
MCP、其他 agent、改研究規則或評分。只可讀 {packet}，只可寫 {output}。
先 Read task.md、H0.md，再依本次角色作業。HTML 原始檔為舊編碼，derived/*.utf8.txt
是同一原件的無損解碼，可回原檔核；derived/page-4/7/8.png 是同原 PDF 的全頁截圖。
不得把兩語同一公司簡報當獨立來源。不得猜值、虛構工具或聲稱跑過考場沒有的驗證。
遇原件不可讀／期間衝突／權限不明，明列停止與未完成，不繞過。全程繁體中文。
每次從全新 session 作業；本次最多15分鐘。不要在產出寫方法臂代號，使用中性標題。
'''
    if kind == 'executor':
        prompt = preamble + f'''你是 executor，從原件重新作答。若有 method.md，先讀並在
H0 既有護欄之上執行；沒有就照 H0。不要尋找其他軌跡或答案。
將完整回答與每條必交問題的已查／合理未知／未作答、證據定位、限制、必要算式存
{output}/answer.md。將逐條主張／值或未知／來源定位／目視或計算或推論標籤存
{output}/claims.json；schema 由你選，但內容必須可供獨立回原件核查。
完成後簡短回報兩個路徑，不自評分、不宣稱方法更好。'''
    elif kind in ['propose-h1', 'propose-h2']:
        family = '定位／逐格核對類的一個步驟修改' if kind == 'propose-h1' else '主張支持／反證／未知處置類的一個修改'
        prompt = preamble + f'''你是方法提案作者，只看 r90 任務、原件、H0 附件與 H0
軌跡。trajectories/r90-h0/raw.jsonl 是完整軌跡，readable.jsonl 只把二進位圖片換成指紋，
沒有改寫文字。Read H0 軌跡後提出{family}。方法只能改動作，不改評分尺，
不能拿正確數值／本題答案寫進方法，不能事後補來源；原有護欄保留。
方法若與 H0 原有規則重疊要明說 preexisting，不能冒稱新發現。輸出
{output}/method.md（觸發、不適用、具體動作、保留護欄、停止點、預期收益與風險），
以及 {output}/rationale.md（引用 H0 軌跡的事件／行號，理由不含研究答案）。
只提一個修改，不做本題第二份答案，不看計分。'''
    else:
        prompt = preamble + f'''你是組合者，只看 H0／H1／H2 的軌跡與方法差異，沒有
計分或暗考答案。trajectories/*/raw.jsonl 是完整軌跡，readable.jsonl 是只去圖片二進位
的機械投影。逐條採用或拒絕候選動作，必須有軌跡依據；可以維持 H0。
只組合方法，禁止拼答案，方法不能含公司數字／正確值，不能改研究規則或評分。
輸出 {output}/method.md（可直接交新 executor 從原件重做、也適用同類留出題的
純方法規則，列觸發／不適用／步驟／停止點）、{output}/disposition.md（逐條採否理由、
preexisting 與新動作區分、代價與可能傷害）。不要看後續結果或自評分。'''
    prompt_file = SCRATCH / 'private' / f'{name}-prompt.txt'
    with prompt_file.open('x') as f:
        f.write(prompt)
    manifest = [{'path': str(p.relative_to(packet)), 'sha256': sha(p)} for p in sorted(packet.rglob('*')) if p.is_file()]
    with (BASE / 'packets' / f'{name}.json').open('x') as f:
        json.dump(dict(name=name, kind=kind, case=case, manifest=manifest), f, ensure_ascii=False, indent=2)
        f.write('\n')
    print(prompt_file)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('name')
    parser.add_argument('kind', choices=['executor', 'propose-h1', 'propose-h2', 'compose'])
    parser.add_argument('--case', default='r90', choices=['r90', 'r97'])
    parser.add_argument('--method', type=Path)
    args = parser.parse_args()
    (BASE / 'packets').mkdir(exist_ok=True)
    prepare(args.name, args.kind, args.case, args.method)
