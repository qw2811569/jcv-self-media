#!/usr/bin/env python3
"""RS-33 12/06 F-A：逐筆讀回原 20 方向「財」必要事實的本地原件，寫成可提交的讀回紀錄。

只讀工作樹 SSD 上已存在的原件（RS-32 `.tmp/rs32/financial-first/` 與 RS-33 第 2 輪
`.tmp/rs33/r2-public-evidence/`），不上網、不改原件。每筆核：
- 原件存在、可讀，SHA-256 等於候選 financial-inputs 該欄來源記錄的指紋（RS-32 另核 wrapper SHA）；
- 報表標題是該公司該季、是合併財報；
- 以 RS-32 `extract_fact` 重抽同一單季 context 的事實，值與候選相同；
- 原件有沒有寫來源到期日：掃全文以本報告為主詞的效期句，分明載（stated）、確認未載（confirmed-absent）、未確認（unconfirmed）。

輸出不判效期；效期由 build_rs33.py 依本人 2026-12-06 裁示計算。
"""
import argparse
from datetime import date
import hashlib
from html import unescape
import json
from pathlib import Path
import re
import sys

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[4]
sys.path.insert(0, str(HERE))
from extract_financial import extract_fact  # noqa: E402
from verify_probe import Report  # noqa: E402

CANDIDATE = HERE / 'bytes/2026-12-01-rs33-candidate'
RS32_DIR = '.tmp/rs32/financial-first'
R2_DIR = '.tmp/rs33/r2-public-evidence'
FIN_CODES = {'2883'}


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


# 期限讀回（Codex 審 7429284c major 2、父端 904af81 定點反例後重寫）：
# - 找「本（合併）財務報告／報表」為主詞、帶期限動詞的子句（去空白後到句號或分號為止）；
# - 發布日、準則生效等固定句型先剔除；剔除後仍有期限動詞，就是候選期限句；
# - 候選句裡有其他主詞（租約、合約、揭露之…）或讀不出唯一日期 → 無法確認；乾淨且唯一日期 → 明載；
# - 沒有候選句時，只有 SHA 列在已核對未載清單的原件才算「已核未載」；未知原件一律無法確認，不因沒命中關鍵字就默認未載。
SUBJ = re.compile(r'本(?:合併|個體)?(?:財務)?(?:報告|報表|季報)')
TERM_VERB = re.compile(r'有效|失效|效期|適用|截止|到期|期限|為止|止|至|生效')
BENIGN = re.compile(r'通過發布日止|發布日止|報表之日止|報告之日止|認可並發布生效|發布生效|相關適用期間|適用期間')
OTHER_SUBJECT = re.compile(r'合約|契約|租約|租賃|證明|文件|認定|許可|避險|協議|執照|核准|專利|保證|授權|備忘錄|揭露|所述|所列|附註')
OTHER_TERM = re.compile(r'有效期限|有效期間|效期|有效至|有效到|valid until|valid through|expir', re.I)
ATTESTATION = HERE / 'evidence/2026-12-06-rs33-fin-originals-no-term-attestation.json'
DATE_RES = (
    (re.compile(r'(20\d\d)[-/.](\d{1,2})[-/.](\d{1,2})'), 0),
    (re.compile(r'(20\d\d)年(\d{1,2})月(\d{1,2})日'), 0),
    (re.compile(r'(?<!\d)(1\d\d)年(\d{1,2})月(\d{1,2})日'), 1911),
)


def text_of(html):
    t = re.sub(r'<script.*?</script>|<style.*?</style>', ' ', html, flags=re.S)
    return unescape(re.sub(r'\s+', ' ', re.sub(r'<[^>]+>', ' ', t)))


def dates_in(text):
    out = set()
    for pattern, offset in DATE_RES:
        for m in pattern.finditer(text):
            y, mo, d = int(m.group(1)) + offset, int(m.group(2)), int(m.group(3))
            try:
                out.add(date(y, mo, d).isoformat())
            except ValueError:
                continue
    return sorted(out)


def attested_shas(path=ATTESTATION):
    if not path.exists():
        return {}
    return {e['sha256']: e for e in json.loads(path.read_bytes())['documents']}


def term_clauses(text):
    """回每個以本報告為主詞、剔除固定句型後仍帶期限動詞的子句與判讀。"""
    out = []
    for m in SUBJ.finditer(text):
        clause = re.split(r'[。；]', re.sub(r'\s', '', text[m.start():m.start() + 160]))[0]
        rest = BENIGN.sub('', clause)
        if not TERM_VERB.search(rest[len(m.group(0)):]):
            continue
        other = OTHER_SUBJECT.findall(rest)
        found = dates_in(clause)
        if other:
            reading = dict(kind='ambiguous', why='期限句另有主詞：' + '、'.join(sorted(set(other))))
        elif len(found) == 1:
            reading = dict(kind='stated', date=found[0])
        else:
            reading = dict(kind='ambiguous', why='讀不出唯一日期' if not found else '多個日期：' + '、'.join(found))
        out.append(dict(at=m.start(), text=clause[:120], **reading))
    return out


def validity_scan(html, sha256=None, attested=None):
    """分三態：明載（stated）、已核未載（confirmed-absent，只限已核對清單內的原件 SHA）、無法確認（unconfirmed）。"""
    attested = attested_shas() if attested is None else attested
    text = text_of(html)
    clauses = term_clauses(text)
    others = [dict(at=m.start(), text=text[max(0, m.start() - 30):m.end() + 30]) for m in OTHER_TERM.finditer(text)]
    base = dict(scannedChars=len(text), completeDocument='</html>' in html.lower(), termClauses=clauses, otherTermPhrases=others)
    ambiguous = [c for c in clauses if c['kind'] == 'ambiguous']
    stated = sorted({c['date'] for c in clauses if c['kind'] == 'stated'})
    if ambiguous:
        return dict(validityStatus='unconfirmed', statedValidUntil=None,
                    statedValidUntilBasis='本報告期限句文義不明（' + ambiguous[0]['why'] + '）；不推定，該期停用', **base)
    if len(stated) > 1:
        return dict(validityStatus='unconfirmed', statedValidUntil=None,
                    statedValidUntilBasis='本報告期限句有多個日期：' + '、'.join(stated) + '；該期停用', **base)
    if stated:
        loc = next(c for c in clauses if c['kind'] == 'stated')
        return dict(validityStatus='stated', statedValidUntil=stated[0], statedValidUntilLocator=dict(at=loc['at'], text=loc['text']),
                    statedValidUntilBasis='原件以本報告為主詞明載期限', **base)
    record = attested.get(sha256)
    if record is None:
        return dict(validityStatus='unconfirmed', statedValidUntil=None,
                    statedValidUntilBasis='沒找到本報告期限句，但此原件 SHA 不在已核對未載清單；未知原件不默認未載，該期停用', **base)
    return dict(validityStatus='confirmed-absent', statedValidUntil=None, attestation=dict(file=str(ATTESTATION.relative_to(ROOT)), sha256=sha256,
                basis=record['basis']), statedValidUntilBasis='已核對未載：' + record['basis'], **base)


def required_facts(judgment):
    """方向 1～20 代表股的財因子必要事實：一般公司 Q2／Q3 營業利益；金融 Q2／Q3 淨收益與本期淨利。"""
    out = []
    for i, d in enumerate(judgment['directions']):
        code = d['representative']['code']
        metrics = ('netRevenue', 'netProfit') if code in FIN_CODES else ('operatingProfit',)
        for period in ('2026Q2', '2026Q3'):
            for metric in metrics:
                out.append(dict(directionIndex=i, directionId=d['id'], code=code, metric=metric, period=period))
    return out


def ledger_field(financial, code, metric, period):
    for company in financial['companies']:
        if company['code'] == code:
            for field in company['fields']:
                if field['metric'] == metric and field['period'] == period:
                    return field
    return None


def read_one(root, fact, field):
    rec = dict(fact)
    problems = []
    if field is None or not field.get('sources'):
        rec.update(verified=False, problems=['候選 financial-inputs 沒有這個欄位或沒有來源'])
        return rec
    src = field['sources'][0]
    code, period = fact['code'], fact['period']
    if src.get('renderedHtmlSha256'):
        rel = f'{RS32_DIR}/financial-{code}-{period}-1.html'
        want, key = src['renderedHtmlSha256'], 'renderedHtmlSha256'
        wrapper_rel, wrapper_want = f'{RS32_DIR}/financial-{code}-{period}-1.json', src.get('wrapperSha256')
        decode = 'utf-8'
    elif src.get('sha256'):
        rel = f'{R2_DIR}/mops-{code}-{period}.body'
        want, key = src['sha256'], 'sha256'
        wrapper_rel, wrapper_want = None, None
        decode = 'big5'
    else:
        rec.update(verified=False, problems=['候選來源沒有原件指紋'])
        return rec
    rec.update(localPath=rel, fingerprintKey=key, expectedSha256=want, url=src.get('url'),
               observedAt=src.get('observedAt'), capturedAt=src.get('capturedAt'))
    path = root / rel
    if not path.is_file():
        rec.update(verified=False, problems=['本地原件不存在'])
        return rec
    raw = path.read_bytes()
    rec.update(readSha256=sha(raw), bytes=len(raw))
    if rec['readSha256'] != want:
        problems.append('原件 SHA 與候選記錄不同')
    if wrapper_rel:
        wpath = root / wrapper_rel
        if wpath.is_file():
            wraw = wpath.read_bytes()
            rec.update(wrapperPath=wrapper_rel, wrapperExpectedSha256=wrapper_want, wrapperReadSha256=sha(wraw))
            if sha(wraw) != wrapper_want:
                problems.append('wrapper SHA 與候選記錄不同')
        else:
            problems.append('wrapper 不存在')
    html = raw.decode(decode, errors='replace')
    title = re.search(r'<title>(.*?)</title>', html, re.S)
    rec['reportTitle'] = title.group(1).strip() if title else None
    if rec['reportTitle'] != f'{code} {period} Financial report':
        problems.append('報表公司或季別不符')
    rec['consolidated'] = f'{period} Consolidated Financial Report' in html
    if not rec['consolidated']:
        problems.append('不是合併財報')
    if not problems:
        parser = Report()
        parser.feed(html)
        try:
            got = extract_fact(parser, code, period, fact['metric'])
        except Exception as exc:  # noqa: BLE001 - 原因要寫進紀錄
            problems.append(f'重抽失敗：{exc}')
        else:
            rec.update(extractedValue=got['value'], unit=got['unit'], locator=got['locator'], context=got['context'],
                       candidateValue=field.get('value'))
            if got['value'] != field.get('value'):
                problems.append('重抽值與候選不同')
    rec.update(validity_scan(html, rec['readSha256']))
    rec['problems'] = problems
    rec['verified'] = not problems
    return rec


def read(root, candidate=CANDIDATE):
    judgment = json.loads((candidate / 'judgment.json').read_bytes())
    financial = json.loads((candidate / 'financial-inputs.json').read_bytes())
    rows = [read_one(root, f, ledger_field(financial, f['code'], f['metric'], f['period'])) for f in required_facts(judgment)]
    docs = {(r.get('localPath'), r.get('readSha256')) for r in rows if r.get('localPath')}
    return dict(schema='rs33-financial-originals-readback/v1',
                scope='原 20 方向代表股 /factors/財 必要事實；不含 2882、EPS、BVPS、營益率、估值',
                facts=rows, factCount=len(rows), distinctDocuments=len(docs),
                verifiedFacts=sum(r['verified'] for r in rows),
                notChecked=['是否為最新版本或有無更正（本人未把「已核為最新」列為必要）', '發行者發布日（原件沒有）'])


CODEX_7429284C = dict(path='/Volumes/JCV-Projects/tools/briefs/receipts/jcv-self-media-RS33-owner-validity-20261206/codex-7429284c/verdict.md',
                      sha256='6db7f708d8ce5b3192e419129f472641e4df22e2e2f3b98ede831481dae4cbfe', line=19,
                      quote='40 份均未見財報本身明載效期')


def build_attestation(root, candidate=CANDIDATE):
    """把這批 40 份原件的「未載本件期限」綁到原件 SHA：執行者全文掃描無候選句，且父端 Codex 7429284c 審查逐份覆核的結論相同。

    只在每份原件 SHA 與候選相同、掃描沒有任何本報告期限候選句時才列入；任何一份不符就拒絕產出。
    """
    judgment = json.loads((candidate / 'judgment.json').read_bytes())
    financial = json.loads((candidate / 'financial-inputs.json').read_bytes())
    docs = {}
    for f in required_facts(judgment):
        field = ledger_field(financial, f['code'], f['metric'], f['period'])
        src = field['sources'][0]
        if src.get('renderedHtmlSha256'):
            rel, want, enc = f'{RS32_DIR}/financial-{f["code"]}-{f["period"]}-1.html', src['renderedHtmlSha256'], 'utf-8'
        else:
            rel, want, enc = f'{R2_DIR}/mops-{f["code"]}-{f["period"]}.body', src['sha256'], 'big5'
        raw = (root / rel).read_bytes()
        if sha(raw) != want:
            raise SystemExit(f'attestation refused: {rel} SHA drift')
        if want in docs:
            continue
        text = text_of(raw.decode(enc, errors='replace'))
        clauses = term_clauses(text)
        if clauses:
            raise SystemExit(f'attestation refused: {rel} has report-term clauses {clauses}')
        others = [text[max(0, m.start() - 30):m.end() + 30] for m in OTHER_TERM.finditer(text)]
        docs[want] = dict(sha256=want, localPath=rel, code=f['code'], period=f['period'], reportTermClauses=0,
                          benignReportClauses=sum(1 for m in SUBJ.finditer(text)
                                                  if BENIGN.search(re.sub(r'\s', '', text[m.start():m.start() + 160]))),
                          otherTermPhrases=others,
                          basis=('全文沒有以本報告為主詞的期限句（發布日、準則生效等固定句型已剔除）；'
                                 f'父端 Codex 7429284c 審查第 {CODEX_7429284C["line"]} 行「{CODEX_7429284C["quote"]}」'))
    return dict(schema='rs33-fin-no-term-attestation/v1', scope='只限下列原件 SHA；新 SHA 或改過的 bytes 不適用',
                independentCheck=CODEX_7429284C, documents=sorted(docs.values(), key=lambda d: (d['code'], d['period'])))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=Path, default=ROOT, help='含 .tmp/ 原件的工作樹根目錄')
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--attestation', action='store_true', help='改寫已核對未載清單（拒絕覆寫）')
    args = parser.parse_args()
    if args.attestation:
        if args.output.exists():
            raise SystemExit('output exists; refusing to overwrite')
        att = build_attestation(args.root.resolve())
        args.output.write_bytes((json.dumps(att, ensure_ascii=False, indent=2) + '\n').encode('utf-8'))
        print(json.dumps(dict(documents=len(att['documents']))))
        return
    out = read(args.root.resolve())
    if args.output.exists():
        raise SystemExit('output exists; refusing to overwrite')
    args.output.write_bytes((json.dumps(out, ensure_ascii=False, indent=2) + '\n').encode('utf-8'))
    print(json.dumps(dict(facts=out['factCount'], verified=out['verifiedFacts'], documents=out['distinctDocuments'])))


if __name__ == '__main__':
    main()
