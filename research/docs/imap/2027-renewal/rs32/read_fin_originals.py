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


# 只認「以報告本身為主詞」的效期句；合約、證明文件等其他主詞的「有效期間」不算本件效期。
SELF_TERM = re.compile(r'本(?:合併)?(?:財務)?(?:報告|報表|季報)[^。；\n]{0,30}?(?:有效(?:期限|期間)?(?:至|到|迄)?|效期|失效)')
OTHER_TERM = re.compile(r'有效期限|有效期間|效期|有效至|有效到|valid until|valid through|expir', re.I)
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


OTHER_SUBJECT = re.compile(r'合約|契約|證明|文件|認定|許可|避險|租約|租賃|協議|執照|核准|專利|保證|授權|備忘錄')


def validity_scan(html):
    """讀原件全文，分三種：明載期限（stated）、已核未載（confirmed-absent）、無法確認（unconfirmed）。

    已核未載要有正面證據：全文讀完（有 </html> 結尾）、沒有以本報告為主詞的效期句，
    而且每一處「有效期間」等字樣都在前 30 字內找得到合約、證明文件等其他主詞；有任何一處歸不了類就是無法確認。
    """
    text = text_of(html)
    complete = '</html>' in html.lower()
    hits = [dict(at=m.start(), text=text[m.start():m.end() + 40]) for m in SELF_TERM.finditer(text)]
    others = []
    for m in OTHER_TERM.finditer(text):
        before = text[max(0, m.start() - 30):m.start()]
        subject = OTHER_SUBJECT.findall(before + m.group(0))
        others.append(dict(at=m.start(), text=text[max(0, m.start() - 30):m.end() + 30],
                           subject=subject[-1] if subject else None))
    base = dict(scannedChars=len(text), completeDocument=complete, selfTermHits=hits, otherTermPhrases=others)
    if hits:
        found = sorted({d for h in hits for d in dates_in(h['text'])})
        if len(found) == 1:
            return dict(validityStatus='stated', statedValidUntil=found[0], statedValidUntilLocator=hits[0],
                        statedValidUntilBasis='原件以本報告為主詞明載期限', **base)
        return dict(validityStatus='unconfirmed', statedValidUntil=None,
                    statedValidUntilBasis='有本報告效期句，但讀不出唯一日期；不推定，該期停用', **base)
    unclassified = [o for o in others if o['subject'] is None]
    if not complete or unclassified:
        why = '原件沒讀到結尾' if not complete else f'{len(unclassified)} 處效期字樣找不到其他主詞'
        return dict(validityStatus='unconfirmed', statedValidUntil=None, statedValidUntilBasis=why + '；不推定，該期停用', **base)
    return dict(validityStatus='confirmed-absent', statedValidUntil=None,
                statedValidUntilBasis=('全文讀完，沒有以本報告為主詞的效期或失效句' +
                                       (f'；另 {len(others)} 處效期字樣的主詞是' + '、'.join(sorted({o["subject"] for o in others})) + '，不是本件效期'
                                        if others else '，也沒有其他效期字樣')), **base)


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
    rec.update(validity_scan(html))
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


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=Path, default=ROOT, help='含 .tmp/ 原件的工作樹根目錄')
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    out = read(args.root.resolve())
    if args.output.exists():
        raise SystemExit('output exists; refusing to overwrite')
    args.output.write_bytes((json.dumps(out, ensure_ascii=False, indent=2) + '\n').encode('utf-8'))
    print(json.dumps(dict(facts=out['factCount'], verified=out['verifiedFacts'], documents=out['distinctDocuments'])))


if __name__ == '__main__':
    main()
