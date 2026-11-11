"""Rebuild the six-company external-target comparison; never changes course assets."""
import datetime as dt
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PROOF = ROOT.parent
CUTOFF = dt.date.fromisoformat('2026-09-18')


def load(path):
    return json.loads(path.read_text())


def checked_source(path, expected):
    actual = hashlib.sha256(path.read_bytes()).hexdigest()
    assert actual == expected, f'Source changed: {path.name}'
    return {'file': str(path.relative_to(PROOF)), 'sha256': actual}


def date_check(label):
    date = dt.date.fromisoformat(label[:10])
    assert date <= CUTOFF, f'After cutoff: {label}'
    assert label == date.strftime('%Y-%m-%d(%a)'), f'Weekday: {label}'
    return label


def market_price(code, path):
    market = load(path)
    assert market['date'] == '20260918'
    for table in market['tables']:
        fields = table.get('fields', [])
        if '收盤價' in fields or '收盤' in fields:
            index = fields.index('收盤價' if '收盤價' in fields else '收盤')
            matches = [r for r in table.get('data', []) if r[0] == code]
            if matches:
                assert len(matches) == 1
                return float(matches[0][index].replace(',', ''))
    raise AssertionError(f'No price for {code}')


rows = []
for code in ['3037', '3491', '1519']:
    stock = load(ROOT / code / 'research.json')
    price = stock['official_close']
    price_path = PROOF.parent / price['source_file']
    price_evidence = checked_source(price_path, price['sha256'])
    close = market_price(code, price_path)
    assert close == price['price_twd']
    for source in stock['sources']:
        evidence = checked_source(PROOF.parent / source['archived_file'], source['sha256'])
        rows.append({'code': code, 'name': stock['name'], 'close': close,
                     'broker': source['broker'], 'target': source['target_twd'],
                     'news_date': date_check(source['source_published_date']),
                     'report_date': date_check(source.get('report_date', source['source_published_date'])),
                     'earnings': source['earnings_reference'], 'url': source['source_url'],
                     'target_horizon': '未明載', 'source': evidence, 'price_source': price_evidence})

group = load(ROOT / '8046-3189-6782.json')
for stock in group['stocks']:
    code = stock['stock_id']
    p = group['price_source']['raw_files'][code]
    price_path = ROOT / p['local_file']
    price_evidence = checked_source(price_path, p['sha256'])
    price_data = load(price_path)
    matches = [r for r in price_data['data'] if r[0] == '115/09/18']
    assert len(matches) == 1
    close = float(matches[0][6].replace(',', ''))
    assert close == stock['official_close_20260918']
    for source in stock['target_checks']:
        evidence = checked_source(ROOT / source['local_file'], source['sha256'])
        rows.append({'code': code, 'name': stock['company'], 'close': close,
                     'broker': source['broker'], 'target': source['target_price'],
                     'news_date': date_check(source.get('source_published_date', source['report_date'])),
                     'report_date': date_check(source['report_date']) if source['report_date'] else None,
                     'earnings': source['earnings_basis'], 'url': source['source_url'],
                     'target_horizon': '長線，未列日期' if code == '3189' and source['broker'] == '統一投顧' else '未明載',
                     'source': evidence, 'price_source': price_evidence})

assert len({r['code'] for r in rows}) == 6
assert len(rows) == 8
assert len({(r['code'], r['broker'], r['report_date']) for r in rows}) == len(rows)
for row in rows:
    row['gap_percent'] = round((row['target'] / row['close'] - 1) * 100, 4)
    row['external_gap_at_least_40'] = row['gap_percent'] >= 40
    row['formal_q4_qualified'] = False
    row['source_type'] = '新聞或平台轉述，非券商原始報告'
rows.sort(key=lambda r: (-r['gap_percent'], r['code']))
output = {'as_of': '2026-09-18(Fri)', 'scope': '六檔候選，非全市場券商共識',
          'formula': '(外部目標價 / 同日收盤價 - 1) × 100',
          'formal_q4_qualified_count': 0, 'rows': rows}
supplement = load(ROOT / '3491-context-supplement.json')
checked_source(ROOT / supplement['source_file'], supplement['sha256'])
date_check(supplement['source_date'])
output['related_news_context'] = [supplement]
(ROOT / 'comparison.json').write_text(json.dumps(output, ensure_ascii=False, indent=2) + '\n')
lines = ['# 六檔外部目標價比較', '', '價格統一截至2026-09-18(Fri)。這張表先找值得深入核對的候選；達價期限另行查證。', '',
         '| 公司 | 券商 | 報告日／報導日 | 收盤 | 目標 | 價差 | 獲利口徑 |',
         '|---|---|---|---:|---:|---:|---|']
for r in rows:
    dates = r['report_date'] if r['report_date'] == r['news_date'] else f"{r['report_date'] or '報告日未明載'}／{r['news_date']}"
    lines.append(f"| {r['name']} {r['code']} | {r['broker']} | {dates} | {r['close']:g} | {r['target']:g} | {r['gap_percent']:.2f}% | {r['earnings']} |")
lines += ['', '南電與昇達科的外部目標價差跨過40%；兩則彙整都沒有交代目標價採用哪一年獲利、哪個倍數，以及何時達價。直接拿所列2026年EPS相除，不能還原券商模型。', '',
          '補查昇達科：9月14日時報的另一篇報導把2,557元明列為12個月目標，約為2027年預估獲利的61倍；同時預期第四季營收年增90%。這補上第四季營運故事與較長的估值時間，但該文僅稱美系外資，未具名高盛，兩篇仍分開保存。', '',
          '景碩與視陽的報導提供2027年估值口徑，但2027年EPS不等於2026年第四季EPS。華城兩筆報告發表於8月10、11日，轉述新聞是8月20日，日期分欄保留。', '',
          '## 來源', '']
lines += [f"- {r['name']}／{r['broker']}：[報導]({r['url']})；原始回傳與SHA見 comparison.json。" for r in rows]
lines.append(f"- 昇達科估值時間補充：[時報報導]({supplement['source_url']})；原始回傳與SHA見3491-context-supplement.json。")
(ROOT / 'comparison.md').write_text('\n'.join(lines) + '\n')
print(json.dumps({'rows': len(rows), 'companies': 6, 'external_gap_at_least_40': sum(r['external_gap_at_least_40'] for r in rows), 'formal_q4_qualified': 0}))
