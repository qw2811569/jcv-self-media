"""Surface issuer commentary for human research; never classify it as a buy signal."""
import hashlib
import json
import re
from pathlib import Path

OUT = Path(__file__).resolve().parent
SOURCE = OUT.parent / 'derived/stocks.json'
stocks = json.loads(SOURCE.read_text())
annotations = {
    '1709': '成本轉嫁與交易組合，仍須查利差',
    '2025': '原料帶動售價且有低基期，不等於利潤擴張',
    '2905': '金融價格準備變動，非產品漲價；文字命中排除',
    '3016': '僅稱售價調整，未單獨量化方向與幅度',
    '3033': '市場預期與提前拉貨，不等於本公司已同品漲價',
    '4906': '原料成本轉嫁，仍須查利差',
    '5355': '成本轉嫁加提前拉貨，不能直接外推持續需求',
    '5460': '高單價新品與組合改變，非同品漲價證據',
    '6505': '油價成本傳導，仍須查煉油／產品利差',
    '6642': '預期漲價備貨與低基期，非已調價證明',
    '8444': '減少低價接單改善均價，非同品全面調價',
}
rows = []
for s in stocks:
    note = s.get('revenue_note') or ''
    old_match = bool(re.search('單價|價格|售價|漲價|報價', note)
                     and re.search('上漲|上揚|調漲|提高|增加|成長|走揚', note))
    broader = bool(re.search('漲價|調漲|調高.*售價|(?:價格|售價|單價|報價).*(?:上漲|上揚|提高|增加|成長|走揚|走高|提升|上升)', note))
    if not (old_match or broader):
        continue
    rows.append({'code': s['code'], 'name': s['name'], 'issuer_quote': note,
                 'original_claude_regex_match': old_match,
                 'research_reading': annotations.get(s['code'], '公司申報價格效應；同品／組合、漲幅、持續性與利潤仍需分解'),
                 'same_product_price_rise_proven': False,
                 'q4_continuation_proven': False,
                 'automatic_buy_signal': False})
payload = {'source': '../derived/stocks.json',
           'source_sha256': hashlib.sha256(SOURCE.read_bytes()).hexdigest(),
           'revenue_period': '2026-08',
           'original_regex_n': sum(r['original_claude_regex_match'] for r in rows),
           'expanded_text_leads_n': len(rows),
           'interpretation': '文字線索數，非證成漲價公司數；非全部漲價公司的完整清單。',
           'rows': rows}
(OUT / 'price-note-leads.json').write_text(json.dumps(payload, ensure_ascii=False, indent=2)+'\n')
lines = ['# 公司營收說明中的價格線索', '',
         '申報期間：2026年8月。原Claude詞彙交集命中32筆；擴充同義詞後的命中數見JSON。',
         '逐列保留原文並辨識成本轉嫁、預期拉貨、產品組合及金融價格準備；命中不是同品漲價認證。', '',
         '|公司|公司申報原文|研究判讀|', '|---|---|---|']
for r in rows:
    lines.append(f"|{r['code']} {r['name']}|{r['issuer_quote'].replace('|','／')}|{r['research_reading']}|")
(OUT / 'price-note-leads.md').write_text('\n'.join(lines)+'\n')
assert payload['original_regex_n'] == 32
assert next(r for r in rows if r['code'] == '2905')['automatic_buy_signal'] is False
print(json.dumps({k:v for k,v in payload.items() if k != 'rows'}, ensure_ascii=False))
