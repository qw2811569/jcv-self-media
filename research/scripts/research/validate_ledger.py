#!/usr/bin/env python3
# claim ledger / data-lock / 日期鐵律 validator（docs/research/PLAYBOOK.md 的 executable contract）
# 用法：
#   python3 scripts/research/validate_ledger.py <topic-dir>              # 驗 <topic-dir>/pipeline/sources.jsonl (+sources.md 必在)
#   python3 scripts/research/validate_ledger.py --dates <file...>        # 日期鐵律：YYYY-MM-DD 必帶（星期X）且 weekday 正確；無 path = usage error
#   python3 scripts/research/validate_ledger.py --datalock <file.json>   # data-lock root schema + override history
# 違規一律 FAIL（exit 1）；WARN 不存在——會被忽略的警告不是 gate。
import json
import math
import re
import sys
from datetime import date
from pathlib import Path

WEEKDAYS = '一二三四五六日'
# 接受（一）與（星期一）兩型；weekday 在 group 2
DATE_RE = re.compile(r'(\d{4}-\d{2}-\d{2})（(?:星期)?([一二三四五六日])）')
ANY_DATE_RE = re.compile(r'\d{4}-\d{2}-\d{2}')
EXT_RE = re.compile(r'\.(?:json|jsonl|md|py|mjs|pdf|png|html)\b', re.I)
# URL span 止於空白與 CJK 標點——URL 之後的中文裸日期不在 span 內（R5-N1）
URL_RE = re.compile(r'https?://[^\s）)】〉>」』；;，,。]+')


def _date_in_identifier(line, start, end, url_spans):
    if any(a <= start and end <= b for a, b in url_spans):
        return True  # 日期 span 完整落在真 URL span 內
    after2 = line[end:end + 2]
    if len(after2) == 2 and after2[0] == '-' and after2[1].isalnum():
        return True  # 2026-07-19-wafer slug
    if start >= 2 and line[start - 1] == '-' and line[start - 2].isalnum():
        return True  # prefix-2026-07-19
    if EXT_RE.match(line[end:end + 8]):
        return True  # 檔名
    return False

BASE_FIELDS = [
    'claim_id', 'type', 'entity', 'metric', 'unit', 'denominator', 'as_of', 'methodology', 'source_tier',
    'url', 'publisher', 'published_at', 'accessed_at', 'origin_id', 'status', 'reviewer',
]
EVENT_FIELDS = ['instrument', 'amount', 'conditions', 'stage', 'recognition']
TYPES = {'claim', 'event'}
STATUSES = {'unverified', 'confirmed', 'corrected', 'refuted', 'not-adopted'}
STAGES = {'intent', 'proposed', 'definitive', 'approved', 'closed', 'recognized'}
TIERS = {'filing', 'company', 'official', 'media', 'estimate'}
PRIMARY_TIERS = {'filing', 'company', 'official'}
CORROB_FIELDS = ['origin_id', 'url', 'publisher', 'source_tier']
LOCK_ENTRY_FIELDS = ['key', 'entity', 'value', 'unit', 'source', 'asOf', 'methodology']
OVERRIDE_FIELDS = ['key', 'old_value', 'new_value', 'source', 'asOf', 'reason', 'affected_artifacts', 'rerun_evidence']


def check_dates(paths):
    if not paths:
        print('usage error: --dates 需至少一個檔案路徑')
        return None
    errs = []
    matched = 0
    for p in paths:
        text = Path(p).read_text(encoding='utf-8')
        for i, line in enumerate(text.splitlines(), 1):
            url_spans = [u.span() for u in URL_RE.finditer(line)]
            spans = []
            for m in DATE_RE.finditer(line):
                spans.append(m.span())
                matched += 1
                y, mo, d = map(int, m.group(1).split('-'))
                try:
                    actual = WEEKDAYS[date(y, mo, d).weekday()]
                except ValueError:
                    errs.append(f'{p}:{i}: 非法日期 {m.group(0)}')
                    continue
                if actual != m.group(2):
                    errs.append(f'{p}:{i}: {m.group(1)} 實為（{actual}）非（{m.group(2)}）')
            for m in ANY_DATE_RE.finditer(line):
                if any(a <= m.start() < b for a, b in spans):
                    continue
                if _date_in_identifier(line, m.start(), m.end(), url_spans):
                    continue
                errs.append(f'{p}:{i}: 裸日期缺（星期）: {line.strip()[:80]}')
    if matched == 0:
        errs.append('驗證 0 個完整日期＝空驗證（R5-N2）：至少一個受驗檔需含完整日期')
    return errs, matched


def _valid_origin(v):
    return isinstance(v, str) and bool(v.strip())


def check_ledger(topic_dir):
    errs = []
    jl = Path(topic_dir) / 'pipeline' / 'sources.jsonl'
    md = Path(topic_dir) / 'pipeline' / 'sources.md'
    if not jl.exists():
        return [f'{jl} 不存在']
    if not md.exists():
        errs.append(f'{md} 不存在（ledger 必配人讀版）')
    rows, ids = [], set()
    lines = [l for l in jl.read_text(encoding='utf-8').splitlines() if l.strip()]
    if not lines:
        errs.append('sources.jsonl 零筆＝ledger 未起建（零 claim 不可過 Phase gate）')
    for i, line in enumerate(lines, 1):
        try:
            r = json.loads(line)
        except json.JSONDecodeError as e:
            errs.append(f'line {i}: JSON parse fail: {e}')
            continue
        rows.append((i, r))
        cid = r.get('claim_id')
        if cid in ids:
            errs.append(f'line {i}: claim_id 重複 {cid}（多源用 corroborating_origins，不開多列）')
        ids.add(cid)
        typ = r.get('type')
        if typ not in TYPES:
            errs.append(f'line {i} ({cid}): type 缺或非法 {typ!r}（必為 claim|event）')
        req = BASE_FIELDS + (EVENT_FIELDS if typ == 'event' else [])
        missing = [f for f in req if f not in r or r[f] is None or (isinstance(r[f], str) and not r[f].strip())]
        if missing:
            errs.append(f'line {i} ({cid}): 缺/空欄位 {missing}')
        if not _valid_origin(r.get('origin_id')):
            errs.append(f'line {i} ({cid}): origin_id 需非空字串（空白/非字串不可稽核）')
        if r.get('source_tier') not in TIERS:
            errs.append(f'line {i} ({cid}): source_tier 非法 {r.get("source_tier")!r}（enum {sorted(TIERS)}）')
        st = r.get('status')
        if st not in STATUSES:
            errs.append(f'line {i} ({cid}): status 非法 {st!r}')
        if st == 'corrected' and not (r.get('corrected_claim') and r.get('verdict_ref')):
            errs.append(f'line {i} ({cid}): corrected 必填 corrected_claim + verdict_ref')
        if typ == 'event' and r.get('stage') not in STAGES:
            errs.append(f'line {i} ({cid}): event stage 非法 {r.get("stage")!r}')
        # 「欄位不存在」與「欄位存在但型別錯」必須分開判（Codex review A-4）。
        # 原本寫 `r.get(...) or []`，於是 {} / '' / 0 / False 這些 falsy 的錯型別
        # 被當成「未提供」直接吞掉、零錯誤放行；下游照 schema 當 list 迭代會拿到
        # 不同語義或直接壞掉，而 gate 已經先給了綠燈。
        #
        # 型別對但不是 list 時也要早退（Qwen review V2）：字串會被 enumerate
        # 逐字元走，'not-a-list' 噴 10 條「[N] 需 object」，讀的人會去找那 10 個
        # 不存在的 element。exit code 對、訊息把人指往錯的方向，一樣是壞 gate。
        corrobs = r.get('corroborating_origins')
        if corrobs is None:
            corrobs = []
        elif not isinstance(corrobs, list):
            errs.append(f'line {i} ({cid}): corroborating_origins 需 list（現 {type(corrobs).__name__}）')
            corrobs = []
        for j, c in enumerate(corrobs):
            if not isinstance(c, dict):
                errs.append(f'line {i} ({cid}): corroborating_origins[{j}] 需 object（完整 {CORROB_FIELDS}）')
                continue
            # origin_id 獨立驗（R6-N1）：不被 generic 四欄檢查早退遮蔽（R7-N1）
            if not _valid_origin(c.get('origin_id')):
                errs.append(f'line {i} ({cid}): corroborating_origins[{j}].origin_id 需非空字串（空白/非字串不可稽核，R6-N1）')
            missing = [f for f in ('url', 'publisher', 'source_tier') if f not in c or c[f] is None or (isinstance(c[f], str) and not c[f].strip())]
            if missing:
                errs.append(f'line {i} ({cid}): corroborating_origins[{j}] 缺/空 {missing}')
            if 'source_tier' not in missing and c.get('source_tier') not in TIERS:
                errs.append(f'line {i} ({cid}): corroborating_origins[{j}].source_tier 非法')
        if st == 'confirmed':
            # tier 只由「有效 normalized origin」的來源貢獻（R5-N3：空白 origin 的 tier 不算一手）
            srcs = []
            if _valid_origin(r.get('origin_id')):
                srcs.append((r['origin_id'].strip(), r.get('source_tier')))
            for c in corrobs:
                if isinstance(c, dict) and _valid_origin(c.get('origin_id')):
                    srcs.append((c['origin_id'].strip(), c.get('source_tier')))
            origins = {o for o, _ in srcs}
            tiers = {t for _, t in srcs}
            if len(origins) < 2:
                errs.append(f'line {i} ({cid}): confirmed 需 ≥2 獨立有效 origin（現 {len(origins)}）')
            if not (tiers & PRIMARY_TIERS):
                errs.append(f'line {i} ({cid}): confirmed 需 ≥1 有效一手源（tier ∈ {sorted(PRIMARY_TIERS)}）')
    if md.exists():
        mdtext = md.read_text(encoding='utf-8')
        for i, r in rows:
            ref = r.get('verdict_ref')
            if ref and not re.search(rf'(?<![A-Za-z0-9]){re.escape(str(ref))}(?![A-Za-z0-9])', mdtext):
                errs.append(f'line {i} ({r.get("claim_id")}): verdict_ref {ref!r} 在 sources.md 無邊界精確命中（substring 前綴不算，R5-N8）')
        counts = re.findall(r'^ledger_count:[ \t]*(\d+)[ \t]*$', mdtext, re.M)
        if len(counts) != 1:
            errs.append(f'sources.md 需恰一行 anchored `ledger_count: N`（現 {len(counts)} 行；任意「N 條」字樣不算）')
        elif int(counts[0]) != len(rows):
            errs.append(f'sources.md ledger_count {counts[0]} vs jsonl {len(rows)} 筆不一致')
    return errs


def check_datalock(path):
    errs = []
    p = Path(path)
    if not p.exists():
        return [f'{p} 不存在']
    try:
        doc = json.loads(p.read_text(encoding='utf-8'))
    except json.JSONDecodeError as e:
        return [f'JSON parse fail: {e}']
    def good_str(v):
        return isinstance(v, str) and bool(v.strip())

    def good_lock_value(v):
        # entry 的 value 可以是數字（股數 593641315）或字串（'593,641,315'），
        # 所以不能直接套 good_str——但也不能像原本那樣只驗 `is not None`。
        # 紀律 #7 寫的是「全欄位驗型別＋trimmed 非空」，而只驗 None 的話
        # '' / '   ' / False / True / [] / {} 六種垃圾值全部通過（2026-07-30 實測）。
        # data-lock 存在的意義是把數字釘死防漂移；value 是 {} 還算「已鎖」，
        # 那筆鎖是空的，而 gate 會給綠燈——比沒有 gate 更危險。
        #
        # bool 必須先排：Python 的 bool 是 int 子類，isinstance(True, int) 是 True。
        if isinstance(v, bool):
            return False
        if isinstance(v, int):
            # int 直接放行，**不要走 math.isfinite**：Python 的 int 沒有上限，
            # 而 isfinite 會先轉 float，10**400 直接 OverflowError 讓 validator
            # 自己炸掉而不是給出判斷（Qwen review R8）。int 本來就不可能是 NaN/Inf。
            return True
        if isinstance(v, float):
            # NaN / Infinity 要排（Codex review R6-1）。JSON 標準沒有這兩個字面值，
            # 但 Python 的 json 預設吃得下，而它們是 float 所以 isinstance 放行。
            # 鎖住 NaN 的 data-lock 沒有意義，而且 NaN != NaN 會讓歷史鏈永遠對不上。
            return math.isfinite(v)
        return isinstance(v, str) and bool(v.strip())
    lv = doc.get('lock_version')
    if type(lv) is not int or lv < 1:
        errs.append(f'root lock_version 需正整數（bool/str/null 不算，現 {lv!r}）')
    if not good_str(doc.get('asOf')):
        errs.append('root asOf 需非空字串')
    if not isinstance(doc.get('entries'), list) or not doc.get('entries'):
        errs.append('root entries 需非空 list')
    if not isinstance(doc.get('overrides'), list):
        errs.append('root overrides 必在且為 list（無 override 用 []）')
    keys = set()
    for j, e in enumerate(doc.get('entries') or []):
        if not isinstance(e, dict):
            errs.append(f'entries[{j}]: 需 object')
            continue
        missing = [f for f in LOCK_ENTRY_FIELDS if (f == 'value' and not good_lock_value(e.get(f))) or (f != 'value' and not good_str(e.get(f)))]
        if missing:
            errs.append(f'entries[{j}]: 缺/空/非字串 {missing}')
        k = e.get('key')
        if k in keys:
            errs.append(f'entries[{j}]: key 重複 {k}')
        keys.add(k)
    for j, o in enumerate(doc.get('overrides') or []):
        if not isinstance(o, dict):
            errs.append(f'overrides[{j}]: 需 object')
            continue
        aa = o.get('affected_artifacts')
        if not isinstance(aa, list) or not aa or any(not good_str(x) for x in aa):
            errs.append(f'overrides[{j}]: affected_artifacts 需非空 string list（元素也需非空字串）')
        missing = [f for f in ('key', 'source', 'asOf', 'reason', 'rerun_evidence') if not good_str(o.get(f))]
        # override 的兩端也走 good_lock_value（Codex review R6-1）：原本只排 None，
        # 於是 {} / '' / True 都能當成 old_value/new_value 把歷史鏈接起來。
        missing += [f for f in ('old_value', 'new_value') if not good_lock_value(o.get(f))]
        if missing:
            errs.append(f'overrides[{j}]: 缺/空/非法型別 {missing}（rerun_evidence 空白或非字串=沒重跑）')
        if o.get('key') not in keys:
            errs.append(f'overrides[{j}]: key {o.get("key")!r} 不在 entries')
    # override 歷史鏈（Codex review A-3 · 2026-07-30）。
    # 原本只驗每筆 override 的欄位有沒有填，不驗它跟現值的關係——
    # 於是 entry.value=999、唯一 override 寫 1→2 也能 PASS。
    # data-lock 宣稱自己是 append-only history：history 的尾端對不上現值，
    # 代表要嘛漏重跑、要嘛被人手改過，兩種都正是這個檔案要擋的事。
    def _same_locked_value(a, b):
        # bool 不是 int alias（Codex review R6-1）：Python 的 True == 1，
        # 所以 new_value=True 會被寬鬆相等判成接得上 entry value=1。
        # 鎖住的是數值不是旗標，型別不同就是接不上。
        if isinstance(a, bool) != isinstance(b, bool):
            return False
        return a == b

    by_key = {}
    for j, o in enumerate(doc.get('overrides') or []):
        if isinstance(o, dict) and good_str(o.get('key')):
            by_key.setdefault(o['key'], []).append((j, o))
    entry_value = {
        e['key']: e.get('value')
        for e in (doc.get('entries') or [])
        if isinstance(e, dict) and good_str(e.get('key'))
    }
    for k, chain in by_key.items():
        for (prev_j, prev_o), (cur_j, cur_o) in zip(chain, chain[1:]):
            if not _same_locked_value(cur_o.get('old_value'), prev_o.get('new_value')):
                errs.append(
                    f'overrides[{cur_j}] ({k}): old_value {cur_o.get("old_value")!r} 接不上 '
                    f'overrides[{prev_j}] 的 new_value {prev_o.get("new_value")!r}（歷史鏈斷開）'
                )
        last_j, last_o = chain[-1]
        if k in entry_value and not _same_locked_value(last_o.get('new_value'), entry_value[k]):
            errs.append(
                f'overrides[{last_j}] ({k}): 最後一筆 new_value {last_o.get("new_value")!r} '
                f'≠ entries 現值 {entry_value[k]!r}（漏重跑或被手改）'
            )
    return errs


def main():
    args = sys.argv[1:]
    if not args:
        print('usage: validate_ledger.py <topic-dir> | --dates <file...> | --datalock <file.json>')
        return 2
    if args[0] == '--dates':
        res = check_dates(args[1:])
        if res is None:
            return 2
        errs, matched = res
        for e in errs:
            print('FAIL', e)
        print(f'dates: {"PASS" if not errs else f"FAIL ({len(errs)})"} · 驗證 {matched} 個完整日期')
        return 0 if not errs else 1
    if args[0] == '--datalock':
        if len(args) < 2:
            print('usage error: --datalock 需檔案路徑')
            return 2
        errs = check_datalock(args[1])
        for e in errs:
            print('FAIL', e)
        print(f'datalock: {"PASS" if not errs else f"FAIL ({len(errs)})"}')
        return 0 if not errs else 1
    errs = check_ledger(args[0])
    for e in errs:
        print('FAIL', e)
    print(f'ledger: {"PASS" if not errs else f"FAIL ({len(errs)})"}')
    return 0 if not errs else 1


if __name__ == '__main__':
    sys.exit(main())
