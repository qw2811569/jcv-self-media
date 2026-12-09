#!/usr/bin/env python3
"""RS-33 12/06：依 §4.5 產生候選側的 owner-ruling 紀錄、imap.proposal/v1 提案、審查請求與 P4 追加候件。

只讀固定原候選（git 0894509e）與 12/06 收件時的候選（git ba2f4e6，之後候選再改也不重寫 12/06 紀錄）；
不寫 P4、不簽核、不登錄。
輸出放 decisions/；重跑必須逐 byte 相同（test_build_rs33.py 會核）。
"""
import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[4]
sys.path.insert(0, str(HERE))
import build_rs33 as b  # noqa: E402

BASE_COMMIT = '0894509ece4b842727ebadc99c68da4c34a545bb'
REL = 'research/docs/imap/2027-renewal/rs32/bytes/2026-12-01-rs33-candidate/'
CANDIDATE = HERE / 'bytes/2026-12-01-rs33-candidate'
# 12/06 紀錄綁的候選：本人 12/06 Accept 的 JSM-9 head。12/09 起候選再改（離線盤點），12/06 紀錄不跟著動。
SNAPSHOT_1206 = 'ba2f4e6e69c4a8e5ccfe5ecb449033adaf69dee6'
OUT = HERE / 'decisions'
P4_LEDGER = dict(repo='qw2811569/jcv-courses', commit='f942faaa18e82f0306faf62e304ac0c044192e74',
                 path='lecture/新手投資講座/industry-map/research/decisions/owner-rulings.jsonl', linesAtCommit=32,
                 spec='docs/specs/2026-10-08-industry-map-autoupdate.md:222-229')
RECORDED_BY = 'pi／claude-opus-5.5（RS-33 執行者，不是審查者）'
AUTHOR = 'rs33-executor'
EVIDENCE = (f"HA 卡 {b.HA_CARD['path']} 第 {b.HA_CARD['lines']} 行「{b.HA_CARD['heading'][3:]}」，"
            f"RS-33 讀取時 SHA-256 {b.HA_CARD['sha256AtRead']}；選項原稿 {b.OPTION_DRAFTS['path']}"
            f"（01-wistron-turn.md e7245c955db87eaff8dc59ff38b204deed39ea9c070ff11bd18be2301e2194fe、"
            f"02-original20-financial.md a4933b297fb381e79d6aabd10039b77e643ce300dcf78f6933368ac1eb77b9e9；"
            f"SHA256SUMS {b.OPTION_DRAFTS['sha256sumsSha256']}）")
BOUNDARY = ('owner_words 是 HA 卡第 60–62 行對本人所選選項的轉述，不是本人逐字原話；本人在 HA 對話按選項，'
            '時間只到 2026-12-06（星期日）03:5x 台北，沒有分鐘、秒或裁決 ID。')


def rulings():
    common = dict(date='2026-12-06', owner_words_verbatim=False, evidence=EVIDENCE, wordsBoundary=BOUNDARY,
                  status='current', supersedes=None, superseded_by=None, recorded_by=RECORDED_BY,
                  schema_version='owner-ruling/1', relayedBy='HA', p4Registered=False, p4LedgerTarget=P4_LEDGER)
    return [
        dict(id=b.RULING_W_A['id'], topic='3231 緯創 /factors/轉 來源效期：W-A',
             owner_words='3231 緯創「轉」：選 W-A。伺服器出貨、營益拆分、法說三份來源（S1、S2、S3）都是必要來源，缺一份就停用。'
                         '既有的 0.5 不改寫。現在缺 S2、S3，這一欄維持停用，validUntil 是 null。',
             operationalized=('方向 1（3231）/factors/轉：S1 為既有 2026Q3 緯創法說簡報（rs54 v2 原件 SHA '
                              f'{b.S1_3231_SHA}，p.4–6）；S2 同期伺服器出貨、S3 同期可分離的伺服器營益都還沒有。'
                              '欄位維持停用：level 0.5、gapStatus 原值不改，validUntil null。未來的法說公告不是 S2 或 S3。'),
             scope=dict(fields=['/directions/0/factors/轉'], notExtendedTo='其他公司或因子、估值、催化、包級簽收'),
             supersedesNote='取代 P5 選項原稿 01 的建議地位（原稿已列 W-A 為建議），不是取代任何既有 owner-ruling', **common),
        dict(id=b.RULING_F_A['id'], topic='原 20 方向 /factors/財 最早重驗點：F-A，R=2027-03-31',
             owner_words='原 20 方向「財」：選 F-A，重驗點 R = 2027-03-31，20 欄共用。這筆記成 owner-ruling，走 §4.5。'
                         'P5 逐欄和來源到期日比，取較早的那天、含當日，再交 Claude 逐欄審。',
             operationalized=('方向 1～20 代表股的 /factors/財：最早重驗點 R=2027-03-31（含當日）20 欄共用；'
                              '逐欄 validUntil=min(各必要原件到期日, R)。必要原件：一般公司 2026Q2、Q3 合併單季營業利益；'
                              '金融（2883）2026Q2、Q3 淨收益與本期淨利。缺件、讀回未過、有已知未解更正就停用。'
                              '「已核為最新版本」本人沒有列為必要，不當作第四條裁示。'),
             scope=dict(fields=[f'/directions/{i}/factors/財' for i in range(20)],
                        notExtendedTo='2882、financial-inputs 166 欄、EPS、BVPS、估值、其他因子'), **common),
        dict(id=b.RULING_NO_TERM['id'], topic='新例外：已取原件本身沒寫期限時，到期日視同最早重驗點 R',
             owner_words='新例外：准。來源原件本身沒寫期限時，它的到期日視同最早重驗點 R，也就是 validUntil = R。'
                         '本人接受這個風險：R 之前如果有更正，要等讀到更正才會停用。',
             operationalized=('本包只用在原 20 方向 /factors/財 的必要原件：原件存在、可讀、SHA 與候選相同、'
                              '重抽值相同，且全文讀回「已核未載」本件期限時，該原件到期日視同 R；原件明載期限就用原件的，'
                              '期限讀不清或矛盾就停用。R 之前讀到更正就從讀到那天停用，'
                              '不倒填舊效期。3231 轉沒有 R，也缺 S2、S3，不適用。'),
             scope=dict(fields=[f'/directions/{i}/factors/財/sources' for i in range(20)],
                        notExtendedTo='沒有 R 的欄位、未取得的原件'), **common),
    ]


def canon(v):
    """P4 canonicalJson 的比較等價：遞迴排序鍵。"""
    return json.dumps(v, ensure_ascii=False, sort_keys=True)


def js_falsy(v):
    return v is None or v is False or v == '' or (isinstance(v, (int, float)) and not isinstance(v, bool) and v == 0)


def changed_fields(before, after, prefix=''):
    """照 P4 f942faaa lib/adoption-diff.mjs changedFields：陣列整個當一個欄位，不拆元素。"""
    if canon(before) == canon(after):
        return []
    if js_falsy(before) or js_falsy(after) or not isinstance(before, dict) or not isinstance(after, dict):
        return [dict(field=prefix, **{'from': before}, to=after)]
    out = []
    for key in sorted(set(before) | set(after)):
        field = f'{prefix}.{key}' if prefix else key
        if key not in before or key not in after:
            out.append(dict(field=field, **{'from': before.get(key)}, to=after.get(key)))
        else:
            out += changed_fields(before[key], after[key], field)
    return out


def direction_changes(previous, bundle):
    """照 P4 directionChanges：以代表股代號對位，欄位名 directions[code=XXXX].…。"""
    out = []
    for row in bundle['directions']:
        code = row['representative']['code']
        prev = next((d for d in previous['directions'] if d['representative']['code'] == code), None)
        out += changed_fields(prev, row, f'directions[code={code}]')
    return out


OWNER_FIELD = re.compile(r'(?:representative|members|\.direction$|\.id$)|^rubric(?:Version$|\.)')


def leaf_walk(x, p=''):
    if isinstance(x, dict):
        for k, v in x.items():
            yield from leaf_walk(v, f'{p}/{k}')
    elif isinstance(x, list):
        for i, v in enumerate(x):
            yield from leaf_walk(v, f'{p}/{i}')
    else:
        yield p, x


def kind_of(field):
    if field.endswith('.reason'):
        return 'factor-text', [b.RULING_F_A['id']]
    if field.endswith('.sources'):
        return 'source-validity', [b.RULING_F_A['id'], b.RULING_NO_TERM['id']]
    return 'factor-validity', [b.RULING_F_A['id'], b.RULING_NO_TERM['id']]


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def dump(v):
    return (json.dumps(v, ensure_ascii=False, indent=2) + '\n').encode('utf-8')


def git_bytes(commit, name):
    return subprocess.check_output(['git', '-C', str(ROOT), 'show', f'{commit}:{REL}{name}'])


def build(candidate=None):
    """candidate=None 讀 12/06 固定候選（git SNAPSHOT_1206）；測試可傳目錄。"""
    read = (lambda n: git_bytes(SNAPSHOT_1206, n)) if candidate is None else (lambda n: (candidate / n).read_bytes())
    old_raw = git_bytes(BASE_COMMIT, 'judgment.json')
    new_raw = read('judgment.json')
    old_j, new_j = json.loads(old_raw), json.loads(new_raw)
    changes, rows = [], []
    for c in direction_changes(old_j, new_j):
        kind, ruling = kind_of(c['field'])
        role = 'owner' if OWNER_FIELD.search(c['field']) else 'claude'
        changes.append(dict(schema='imap.proposal/v1', id=f'P-20261206-RS33-{len(changes) + 1:03d}', author=AUTHOR,
                            requiredRole=role, field=c['field'], **{'from': c['from']}, to=c['to'], kind=kind, status='open'))
        rows.append(dict(proposalId=changes[-1]['id'], field=c['field'], requiredRole=role, ownerRulings=ruling))
    old, new = dict(leaf_walk(old_j)), dict(leaf_walk(new_j))
    leaves = [dict(pointer=p, **{'from': old.get(p)}, to=new.get(p))
              for p in sorted(set(old) | set(new), key=lambda p: [int(x) if x.isdigit() else x for x in p.split('/')])
              if old.get(p, '<absent>') != new.get(p, '<absent>')]
    proposal = dict(schema='imap.proposal/v1', id='P-20261206-RS33', author=AUTHOR, requiredRole='claude', changes=changes)
    praw = dump(proposal)
    sums = read('SHA256SUMS')
    fe_raw = read('field-evidence.json')
    fe = json.loads(fe_raw)
    jd = json.loads(new_raw)
    table = []
    for i, d in enumerate(jd['directions']):
        e = next(x for x in fe['entries'] if x['pointer'] == f'/directions/{i}/factors/財')
        der = e.get('validityDerivation', {})
        table.append(dict(direction=d['id'], code=d['representative']['code'], name=d['representative'].get('name'),
                          basis='金融雙條件' if d['representative']['code'] == '2883' else '一般營業利益',
                          requiredFacts=der.get('requiredFacts'), observedAt=d['factors']['財']['observedAt'],
                          documentUntil=der.get('documentUntil'), validUntil=d['factors']['財']['validUntil'],
                          problems=der.get('problems')))
    turn = next(x for x in fe['entries'] if x['pointer'] == '/directions/0/factors/轉')
    request = dict(schema='rs33-review-request/v1', baseCommit=BASE_COMMIT,
                   bundle=dict(judgmentSha256=sha(new_raw), judgmentBytes=len(new_raw), sha256sumsSha256=sha(sums),
                               fieldEvidenceSha256=sha(fe_raw)),
                   proposals=dict(path='research/docs/imap/2027-renewal/rs32/decisions/2026-12-06-proposals.json',
                                  sha256=sha(praw), changes=len(changes)),
                   ownerRulings=dict(path=b.OWNER_DECISIONS, ids=[r['id'] for r in rulings()]),
                   fieldToRuling=rows, financial20=table,
                   diffBasis=dict(tool='P4 f942faaa lib/adoption-diff.mjs directionChanges（Python 移植；測試以 P4 原檔 node 實跑核對）',
                                  base=f'{BASE_COMMIT}:{REL}judgment.json', subject='目前候選 judgment.json',
                                  scope='只涵蓋本輪 0894509e→目前候選的差異；整包對 P4 basedOn 的全差異提案屬整包採用，不在本票'),
                   leafDetail=dict(path='research/docs/imap/2027-renewal/rs32/decisions/2026-12-06-leaf-diff.json',
                                   note='葉節點明細只供審查對照，不是可簽提案'),
                   wistronTurn=dict(field='/directions/0/factors/轉', unchanged=jd['directions'][0]['factors']['轉'],
                                    ownerRuling=turn.get('ownerRuling')),
                   reviewRequested=['Claude 逐欄（20 列財＋3231 轉）', 'Codex 工程'], signed=False,
                   note='施工者不自簽；本檔只是請求，不是批准。')
    return {'2026-12-06-owner-rulings.jsonl': ''.join(json.dumps(r, ensure_ascii=False) + '\n' for r in rulings()).encode('utf-8'),
            '2026-12-06-proposals.json': praw,
            '2026-12-06-review-request.json': dump(request),
            '2026-12-06-leaf-diff.json': dump(dict(schema='rs33-leaf-diff/v1', note='不是提案；P4 以 directionChanges 欄位配對', leaves=leaves))}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, default=OUT)
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    for name, raw in build().items():
        (args.output / name).write_bytes(raw)
        print(name, sha(raw), len(raw))


if __name__ == '__main__':
    main()
