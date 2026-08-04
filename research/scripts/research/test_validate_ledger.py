#!/usr/bin/env python3
# validate_ledger.py 自測 fixtures（純 python，無外部 dep）。跑法：python3 scripts/research/test_validate_ledger.py
import json
import subprocess
import sys
import tempfile
from pathlib import Path

SCRIPT = Path(__file__).parent / 'validate_ledger.py'


def run(*args):
    r = subprocess.run([sys.executable, str(SCRIPT), *args], capture_output=True, text=True)
    return r.returncode, r.stdout


def base_row(**kw):
    r = {
        'claim_id': 'C001', 'type': 'claim', 'entity': '合晶', 'metric': '股數', 'unit': '股',
        'denominator': 'n/a', 'as_of': '2026-07-17', 'methodology': '交易所實查', 'source_tier': 'official',
        'url': 'https://tpex.example/6182', 'publisher': 'TPEx', 'published_at': '2026-07-17',
        'accessed_at': '2026-07-19', 'origin_id': 'tpex-6182', 'status': 'unverified', 'reviewer': 'codex',
    }
    r.update(kw)
    return r


def make_topic(tmp, rows, md_text='ledger_count: {}\nV001 verdict text\n'):
    d = Path(tmp) / 'topic' / 'pipeline'
    d.mkdir(parents=True)
    (d / 'sources.jsonl').write_text('\n'.join(json.dumps(r, ensure_ascii=False) for r in rows), encoding='utf-8')
    if md_text is not None:
        (d / 'sources.md').write_text(md_text.format(len(rows)), encoding='utf-8')
    return str(Path(tmp) / 'topic')


FAILURES = []
EXECUTED = [0]


def check(name, cond, detail=''):
    EXECUTED[0] += 1
    print(('PASS' if cond else 'FAIL'), name, detail if not cond else '')
    if not cond:
        FAILURES.append(name)


with tempfile.TemporaryDirectory() as tmp:
    t = Path(tmp)

    # --- dates ---
    good = t / 'good.md'
    good.write_text('v1.2 · 2026-07-20（星期一）發布；亦接受 2026-07-20（一）短型。\n', encoding='utf-8')
    code, out = run('--dates', str(good))
    check('dates: 兩型皆驗且 PASS', code == 0 and '驗證 2 個完整日期' in out, out)

    badwd = t / 'badwd.md'
    badwd.write_text('錯誤星期 2026-07-20（星期日）。\n', encoding='utf-8')
    code, out = run('--dates', str(badwd))
    check('dates: 錯 weekday 抓到', code == 1 and '實為（一）' in out, out)

    bare = t / 'bare.md'
    bare.write_text('裸日期 2026-07-19~20 蒸餾。\n', encoding='utf-8')
    code, out = run('--dates', str(bare))
    check('dates: 裸日期抓到', code == 1 and '裸日期' in out, out)

    code, out = run('--dates')
    check('dates: 空輸入=usage error', code == 2, out)

    # --- ledger ---
    ok_rows = [
        base_row(),
        base_row(claim_id='C002', status='confirmed',
                 corroborating_origins=[{'origin_id': 'semi-1', 'url': 'https://semi.example', 'publisher': 'SEMI', 'source_tier': 'official'}]),
        base_row(claim_id='E001', type='event', instrument='definitive agreement', amount='NT$10B',
                 conditions='regulatory', stage='definitive', recognition='未入帳'),
    ]
    code, out = run(make_topic(tmp, ok_rows))
    check('ledger: 合規三筆 PASS', code == 0, out)

    code, out = run(make_topic(t / 'a', [base_row(claim_id='C010', status='confirmed')]))
    check('ledger: confirmed 單源 FAIL', code == 1 and '≥2 獨立有效 origin' in out, out)

    r = base_row(claim_id='C011', status='confirmed', source_tier='media',
                 corroborating_origins=[{'origin_id': 'x2', 'url': 'https://x2', 'publisher': 'X2', 'source_tier': 'media'}])
    code, out = run(make_topic(t / 'b', [r]))
    check('ledger: confirmed 無一手源 FAIL', code == 1 and '一手源' in out, out)

    r = base_row(claim_id='C012')
    del r['type']
    code, out = run(make_topic(t / 'c', [r]))
    check('ledger: type 缺 FAIL', code == 1 and 'type 缺或非法' in out, out)

    r = base_row(claim_id='E002', type='event', stage='definitive')
    code, out = run(make_topic(t / 'd', [r]))
    check('ledger: event 缺欄 FAIL', code == 1 and 'instrument' in out, out)

    code, out = run(make_topic(t / 'e', [base_row()], md_text=None))
    check('ledger: sources.md 缺 FAIL', code == 1 and '必配人讀版' in out, out)

    code, out = run(make_topic(t / 'f', [base_row()], md_text='ledger_count: 99\n'))
    check('ledger: 人機統計不一致 FAIL', code == 1 and '不一致' in out, out)

    code, out = run(make_topic(t / 'f2', [base_row()], md_text='閱讀說明 1 條；實際 ledger 共 99 條\n'))
    check('ledger: 無 anchored ledger_count FAIL', code == 1 and 'ledger_count' in out, out)

    r = base_row(claim_id='C020', status='confirmed', origin_id='same-origin',
                 corroborating_origins=[{'origin_id': 'same-origin ', 'url': 'https://x', 'publisher': 'X', 'source_tier': 'filing'}])
    code, out = run(make_topic(t / 'f3', [r]))
    check('ledger: origin 空白變體 FAIL', code == 1 and '獨立有效 origin' in out, out)

    code, out = run(make_topic(t / 'g', [base_row(), base_row()]))
    check('ledger: claim_id 重複 FAIL', code == 1 and '重複' in out, out)

    r = base_row(claim_id='C013', status='corrected')
    code, out = run(make_topic(t / 'h', [r]))
    check('ledger: corrected 缺修正欄 FAIL', code == 1 and 'corrected_claim' in out, out)

    r = base_row(claim_id='C021', status='confirmed', origin_id='   ', source_tier='official',
                 corroborating_origins=[
                     {'origin_id': 'm1', 'url': 'https://m1', 'publisher': 'M1', 'source_tier': 'media'},
                     {'origin_id': 'm2', 'url': 'https://m2', 'publisher': 'M2', 'source_tier': 'media'}])
    code, out = run(make_topic(t / 'f4', [r]))
    check('ledger: 空白 primary origin 不算一手 FAIL', code == 1 and '一手源' in out, out)

    code, out = run(make_topic(t / 'f5', [base_row(claim_id='C022')], md_text='ledger_count:\n{}\nV001\n'))
    check('ledger: ledger_count 跨行 FAIL', code == 1 and 'ledger_count' in out, out)

    code, out = run(make_topic(t / 'f6', []))
    check('ledger: 零筆 FAIL', code == 1 and '零筆' in out, out)

    r = base_row(claim_id='C023', status='corrected', corrected_claim='x', verdict_ref='V1')
    code, out = run(make_topic(t / 'f7', [r], md_text='ledger_count: 1\nV10 unrelated\n'))
    check('ledger: verdict_ref 前綴碰撞 FAIL', code == 1 and '精確命中' in out, out)

    r = base_row(claim_id='C024',
                 corroborating_origins=[{'origin_id': '   ', 'url': 'https://y', 'publisher': 'Y', 'source_tier': 'media'}])
    code, out = run(make_topic(t / 'f8', [r]))
    check('ledger: corroborator 空白 origin FAIL', code == 1 and '.origin_id 需非空字串' in out, out)

    r = base_row(claim_id='C025',
                 corroborating_origins=[{'origin_id': 123, 'url': 'https://y', 'publisher': 'Y', 'source_tier': 'media'}])
    code, out = run(make_topic(t / 'f9', [r]))
    check('ledger: corroborator 非字串 origin FAIL', code == 1 and '.origin_id 需非空字串' in out, out)

    # corroborating_origins 整個欄位型別錯（Qwen review V2 · 2026-07-30）。
    # 原本沒驗 list，字串會被 enumerate 逐字元走：'not-a-list' 噴 10 條
    # 「corroborating_origins[N] 需 object」，看起來像 10 個壞 element，
    # 實際是一個型別錯的欄位。exit code 對，但訊息把人指向錯的地方。
    r = base_row(claim_id='C026', corroborating_origins='not-a-list')
    code, out = run(make_topic(t / 'f10', [r]))
    field_errs = [l for l in out.splitlines() if 'corroborating_origins' in l]
    check('ledger: corroborating_origins 非 list FAIL（一條訊息，不是逐字元）',
          code == 1 and len(field_errs) == 1 and '需 list' in out, out)

    # 反向：合法的空 list 不得被誤擋——corroborating_origins 是選填欄位。
    r = base_row(claim_id='C027', corroborating_origins=[])
    code, out = run(make_topic(t / 'f11', [r]))
    check('ledger: corroborating_origins 空 list PASS（不得誤擋）', code == 0, out)

    # falsy 的錯型別（Codex review A-4 · 2026-07-30）。
    # `r.get(...) or []` 把 {} / '' / 0 當成「未提供」直接吞掉，零錯誤放行。
    # 下游工具照 schema 當 list 迭代時會拿到不同語義或直接壞掉，而 gate 已先給綠燈。
    # 「欄位不存在」跟「欄位存在但型別錯」必須分開處理，不能用 truthiness 合併。
    for label, bad in [('空 dict', {}), ('空字串', ''), ('零', 0), ('False', False)]:
        r = base_row(claim_id=f'C028{label}', corroborating_origins=bad)
        code, out = run(make_topic(t / f'f12{label}', [r]))
        check(f'ledger: corroborating_origins = {label}（falsy 錯型別）FAIL',
              code == 1 and 'corroborating_origins 需 list' in out, out)

    # 反向：欄位整個不存在是合法的（選填），不得因為上面那組檢查被誤擋。
    r = base_row(claim_id='C029')
    r.pop('corroborating_origins', None)
    code, out = run(make_topic(t / 'f13', [r]))
    check('ledger: corroborating_origins 缺欄位 PASS（選填，不得誤擋）', code == 0, out)

    # --- dates: 混合（合法日＋附近版本號的裸日期）---
    mixed = t / 'mixed.md'
    mixed.write_text('發布 2026-07-20（星期一）。\nv1.3 規範：真正事件日是 2026-07-19 那天。\n', encoding='utf-8')
    code, out = run('--dates', str(mixed))
    check('dates: 混合裸日期 FAIL', code == 1 and '裸日期' in out, out)

    slug = t / 'slug.md'
    slug.write_text('發布 2026-07-20（星期一）。見 docs/self-media/stock-reports/2026-07-19-wafer-silicon-sector/ 與 https://x.example/2026-07-19 資料。\n', encoding='utf-8')
    code, out = run('--dates', str(slug))
    check('dates: slug/URL 內日期放行', code == 0, out)

    urlcn = t / 'urlcn.md'
    urlcn.write_text('發布 2026-07-20（星期一）。\n來源：[公告](https://example.com/r)；事件日2026-07-19。\n', encoding='utf-8')
    code, out = run('--dates', str(urlcn))
    check('dates: URL 外中文裸日期 FAIL', code == 1 and '裸日期' in out, out)

    nodate = t / 'nodate.md'
    nodate.write_text('這檔完全沒有日期。\n', encoding='utf-8')
    code, out = run('--dates', str(nodate))
    check('dates: 零完整日期 FAIL', code == 1 and '空驗證' in out, out)

    # --- datalock ---
    lock = {'lock_version': 1, 'asOf': '2026-07-17', 'overrides': [], 'entries': [
        {'key': 'shares:6182', 'entity': '合晶', 'value': 593641315, 'unit': '股',
         'source': 'TPEx', 'asOf': '2026-07-17', 'methodology': '交易所實查'}]}
    lp = t / 'lock-ok.json'
    lp.write_text(json.dumps(lock), encoding='utf-8')
    code, out = run('--datalock', str(lp))
    check('datalock: 合規 PASS', code == 0, out)

    lock2 = dict(lock, overrides=[{'key': 'shares:6182', 'old_value': 573600000, 'new_value': 593641315,
                                   'source': 'TPEx', 'asOf': '2026-07-17', 'reason': '實查修正',
                                   'affected_artifacts': ['dcf/6182.xlsx'], 'rerun_evidence': ''}])
    lp2 = t / 'lock-bad.json'
    lp2.write_text(json.dumps(lock2), encoding='utf-8')
    code, out = run('--datalock', str(lp2))
    check('datalock: rerun_evidence 空 FAIL', code == 1 and 'rerun_evidence' in out, out)

    lock3 = dict(lock, overrides=[{'key': 'shares:9999', 'old_value': 1, 'new_value': 2, 'source': 's',
                                   'asOf': '2026-07-17', 'reason': 'r', 'affected_artifacts': ['x'], 'rerun_evidence': 'log'}])
    lp3 = t / 'lock-orphan.json'
    lp3.write_text(json.dumps(lock3), encoding='utf-8')
    code, out = run('--datalock', str(lp3))
    check('datalock: override key 孤兒 FAIL', code == 1 and '不在 entries' in out, out)

    lp4 = t / 'lock-null.json'
    lp4.write_text(json.dumps({'lock_version': None, 'asOf': '', 'entries': []}), encoding='utf-8')
    code, out = run('--datalock', str(lp4))
    check('datalock: null root FAIL', code == 1 and 'lock_version' in out and 'overrides' in out, out)

    # entry value 的型別驗（Qwen review V1 · 2026-07-30）。
    # 紀律 #7 寫「全欄位驗型別＋trimmed 非空」，但 value 原本只驗 `is not None`，
    # 實測 6 種垃圾值全部 PASS：'' / '   ' / False / True / [] / {}。
    # data-lock 的用途是把數字釘住防漂移；value 是 {} 還算「已鎖」，那筆鎖是空的。
    # 兩側都要 witness——只驗「壞的被擋」會被「恆擋」的實作騙過去。
    for label, bad in [('空字串', ''), ('全空白', '   '), ('False', False),
                       ('True', True), ('空 list', []), ('空 dict', {})]:
        lock_bad_value = json.loads(json.dumps(lock))
        lock_bad_value['entries'][0]['value'] = bad
        lpv = t / f'lock-value-{label}.json'
        lpv.write_text(json.dumps(lock_bad_value), encoding='utf-8')
        code, out = run('--datalock', str(lpv))
        check(f'datalock: entry value = {label} FAIL', code == 1 and 'value' in out, out)

    # override 歷史鏈（Codex review A-3 · 2026-07-30）。
    # 原本只驗 override 的欄位有沒有填，不驗它跟 entry 現值的關係——
    # 於是 entry.value=999、唯一 override 寫 1→2 也 PASS。
    # data-lock 宣稱自己是 append-only history；history 的最後一筆對不上現值，
    # 代表要嘛漏重跑、要嘛被人手改過，兩種都是這個檔案最該擋的事。
    lock_broken_chain = json.loads(json.dumps(lock))
    lock_broken_chain['entries'][0]['value'] = 999
    lock_broken_chain['overrides'] = [{'key': 'shares:6182', 'old_value': 1, 'new_value': 2,
                                       'source': 's', 'asOf': '2026-07-17', 'reason': 'r',
                                       'affected_artifacts': ['x'], 'rerun_evidence': 'log'}]
    lpc = t / 'lock-chain-tail.json'
    lpc.write_text(json.dumps(lock_broken_chain), encoding='utf-8')
    code, out = run('--datalock', str(lpc))
    check('datalock: 最後一筆 override 的 new_value 對不上 entry 現值 FAIL',
          code == 1 and 'new_value' in out, out)

    lock_gap = json.loads(json.dumps(lock))
    lock_gap['entries'][0]['value'] = 3
    lock_gap['overrides'] = [
        {'key': 'shares:6182', 'old_value': 1, 'new_value': 2, 'source': 's',
         'asOf': '2026-07-17', 'reason': 'r', 'affected_artifacts': ['x'], 'rerun_evidence': 'log'},
        {'key': 'shares:6182', 'old_value': 99, 'new_value': 3, 'source': 's',
         'asOf': '2026-07-17', 'reason': 'r', 'affected_artifacts': ['x'], 'rerun_evidence': 'log'},
    ]
    lpg = t / 'lock-chain-gap.json'
    lpg.write_text(json.dumps(lock_gap), encoding='utf-8')
    code, out = run('--datalock', str(lpg))
    check('datalock: 相鄰 override 斷鏈（old_value 接不上前一筆 new_value）FAIL',
          code == 1 and 'old_value' in out, out)

    # override 自己的 old_value/new_value 也要驗型別（Codex review R6-1 · 2026-07-30）。
    # 上一輪只給 entries 的 value 加了 good_lock_value，override 兩欄仍只排 None。
    # 實測 {} / '' 當 old_value、True 當 new_value 全部 PASS——鏈的兩端型別沒管，
    # 等於歷史鏈可以用垃圾值接起來。
    def _ov(**kw):
        base_ov = {'key': 'shares:6182', 'old_value': 1, 'new_value': 593641315,
                   'source': 's', 'asOf': '2026-07-17', 'reason': 'r',
                   'affected_artifacts': ['x'], 'rerun_evidence': 'log'}
        base_ov.update(kw)
        return base_ov

    for label, override in [
        ('old_value = 空 dict', _ov(old_value={})),
        ('old_value = 空字串', _ov(old_value='')),
        ('new_value = 空 list', _ov(new_value=[])),
    ]:
        lock_bad_ov = json.loads(json.dumps(lock))
        lock_bad_ov['overrides'] = [override]
        lpo = t / f'lock-ov-{label}.json'
        lpo.write_text(json.dumps(lock_bad_ov), encoding='utf-8')
        code, out = run('--datalock', str(lpo))
        check(f'datalock: override {label} FAIL', code == 1, out)

    # bool 不是 int alias：Python 的 True == 1，所以 new_value=True 對上 entry
    # value=1 會被寬鬆相等判成「鏈接得上」。鎖住的是數值，不是旗標。
    lock_bool_alias = json.loads(json.dumps(lock))
    lock_bool_alias['entries'][0]['value'] = 1
    lock_bool_alias['overrides'] = [_ov(old_value=0, new_value=True)]
    lpb = t / 'lock-bool-alias.json'
    lpb.write_text(json.dumps(lock_bool_alias), encoding='utf-8')
    code, out = run('--datalock', str(lpb))
    check('datalock: new_value=True 不得因 True==1 被當成接上 entry value=1', code == 1, out)

    # NaN / Infinity：JSON 標準沒有，但 Python 的 json 預設吃得下，
    # 而它們是 float 所以 isinstance 檢查放行。鎖住 NaN 的 data-lock 沒有意義。
    for label, literal in [('NaN', 'NaN'), ('Infinity', 'Infinity')]:
        raw = json.dumps(json.loads(json.dumps(lock)))
        raw = raw.replace('"value": 593641315', f'"value": {literal}')
        lpn = t / f'lock-{label}.json'
        lpn.write_text(raw, encoding='utf-8')
        code, out = run('--datalock', str(lpn))
        check(f'datalock: entry value = {label} FAIL', code == 1 and 'value' in out, out)

    # 反向：兩個 key 的 override 交錯出現時，各自的鏈要分開算，不得互相污染。
    lock_interleaved = json.loads(json.dumps(lock))
    lock_interleaved['entries'] = [
        {'key': 'A', 'entity': 'e', 'value': 3, 'unit': 'u', 'source': 's',
         'asOf': '2026-07-17', 'methodology': 'm'},
        {'key': 'B', 'entity': 'e', 'value': 30, 'unit': 'u', 'source': 's',
         'asOf': '2026-07-17', 'methodology': 'm'},
    ]
    lock_interleaved['overrides'] = [
        _ov(key='A', old_value=1, new_value=2),
        _ov(key='B', old_value=10, new_value=20),
        _ov(key='A', old_value=2, new_value=3),
        _ov(key='B', old_value=20, new_value=30),
    ]
    lpi = t / 'lock-interleaved.json'
    lpi.write_text(json.dumps(lock_interleaved), encoding='utf-8')
    code, out = run('--datalock', str(lpi))
    check('datalock: 兩 key 交錯的合法鏈 PASS（不得誤擋）', code == 0, out)

    lock_good_chain = json.loads(json.dumps(lock))
    lock_good_chain['entries'][0]['value'] = 3
    lock_good_chain['overrides'] = [
        {'key': 'shares:6182', 'old_value': 1, 'new_value': 2, 'source': 's',
         'asOf': '2026-07-17', 'reason': 'r', 'affected_artifacts': ['x'], 'rerun_evidence': 'log'},
        {'key': 'shares:6182', 'old_value': 2, 'new_value': 3, 'source': 's',
         'asOf': '2026-07-17', 'reason': 'r', 'affected_artifacts': ['x'], 'rerun_evidence': 'log'},
    ]
    lpgc = t / 'lock-chain-ok.json'
    lpgc.write_text(json.dumps(lock_good_chain), encoding='utf-8')
    code, out = run('--datalock', str(lpgc))
    check('datalock: 完整 override 鏈 1→2→3 且尾端＝現值 PASS（不得誤擋）', code == 0, out)

    for label, ok in [('int', 593641315), ('float', 12.5), ('字串', '593,641,315'), ('零', 0)]:
        lock_ok_value = json.loads(json.dumps(lock))
        lock_ok_value['entries'][0]['value'] = ok
        lpv = t / f'lock-value-ok-{label}.json'
        lpv.write_text(json.dumps(lock_ok_value), encoding='utf-8')
        code, out = run('--datalock', str(lpv))
        check(f'datalock: entry value = {label} PASS（不得誤擋）', code == 0, out)

    lock5 = dict(lock, overrides=[{'key': 'shares:6182', 'old_value': 1, 'new_value': 2, 'source': 's',
                                   'asOf': '2026-07-17', 'reason': 'r', 'affected_artifacts': 'dcf.xlsx', 'rerun_evidence': '   '}])
    lp5 = t / 'lock-scalar.json'
    lp5.write_text(json.dumps(lock5), encoding='utf-8')
    code, out = run('--datalock', str(lp5))
    check('datalock: artifacts scalar+空白 evidence FAIL', code == 1 and 'string list' in out and 'rerun_evidence' in out, out)

    lp6 = t / 'lock-bool.json'
    lp6.write_text(json.dumps(dict(lock, lock_version=True)), encoding='utf-8')
    code, out = run('--datalock', str(lp6))
    check('datalock: lock_version=true FAIL', code == 1 and 'lock_version' in out, out)

    lp7 = t / 'lock-numasof.json'
    lp7.write_text(json.dumps(dict(lock, asOf=20260717)), encoding='utf-8')
    code, out = run('--datalock', str(lp7))
    check('datalock: asOf number FAIL', code == 1 and 'asOf' in out, out)

    lock8 = json.loads(json.dumps(lock)); lock8['entries'][0]['entity'] = 6182
    lp8 = t / 'lock-nument.json'
    lp8.write_text(json.dumps(lock8), encoding='utf-8')
    code, out = run('--datalock', str(lp8))
    check('datalock: entry 欄非字串 FAIL', code == 1 and '非字串' in out, out)

    lock9 = dict(lock, overrides=[{'key': 'shares:6182', 'old_value': 1, 'new_value': 2, 'source': 's',
                                   'asOf': '2026-07-17', 'reason': 'r', 'affected_artifacts': [123], 'rerun_evidence': 7}])
    lp9 = t / 'lock-numov.json'
    lp9.write_text(json.dumps(lock9), encoding='utf-8')
    code, out = run('--datalock', str(lp9))
    check('datalock: artifacts 元素/evidence 非字串 FAIL', code == 1 and 'string list' in out and 'rerun_evidence' in out, out)

print(f'\n{"ALL PASS" if not FAILURES else f"FAILURES: {FAILURES}"} ({EXECUTED[0] - len(FAILURES)}/{EXECUTED[0]} executed)')
sys.exit(0 if not FAILURES else 1)
