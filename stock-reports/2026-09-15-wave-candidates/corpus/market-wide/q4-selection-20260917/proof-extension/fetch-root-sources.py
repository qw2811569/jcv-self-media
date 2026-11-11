"""Preserve dated public evidence; run from this directory or repository root."""
import concurrent.futures
import hashlib
import json
from datetime import datetime
from pathlib import Path
from html.parser import HTMLParser

import requests

class TextParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.parts = []
        self.skip = 0

    def handle_starttag(self, tag, attrs):
        if tag in ('script', 'style'):
            self.skip += 1

    def handle_endtag(self, tag):
        if tag in ('script', 'style') and self.skip:
            self.skip -= 1

    def handle_data(self, data):
        if not self.skip and data.strip():
            self.parts.append(data.strip())

ROOT = Path(__file__).resolve().parent
DEST = ROOT / 'root-sources'
DEST.mkdir(exist_ok=True)
SOURCES = [
    ('wistron-bofa-20260910', 'https://technews.tw/2026/09/10/wistron-ai-server-2/'),
    ('wistron-factset-20260907', 'https://m.cnyes.com/news/id/6599172'),
    ('wistron-goldman-20260616', 'https://technews.tw/?p=1572994'),
    ('winbond-jpm-20260715', 'https://news.ebc.net.tw/news/business/561315'),
    ('winbond-cathay-20260911', 'https://money.udn.com/money/story/5739/9747131'),
    ('winbond-kgi-esun-20260908', 'https://news.tvbs.com.tw/money/4019297'),
    ('winbond-jpm-second-20260715', 'https://ww2.money-link.com.tw/realtimenews/NewsContent.aspx?PU=1002&SN=6239847001'),
]

def fetch(item):
    name, url = item
    try:
        response = requests.get(url, timeout=35, headers={'User-Agent': 'Mozilla/5.0'})
        response.raise_for_status()
        response.encoding = response.apparent_encoding
        raw = response.content
        (DEST / f'{name}.html').write_bytes(raw)
        parser = TextParser()
        parser.feed(response.text)
        (DEST / f'{name}.txt').write_text('\n'.join(parser.parts))
        return {'id': name, 'url': url, 'final_url': response.url,
                'status': response.status_code, 'sha256': hashlib.sha256(raw).hexdigest(),
                'raw_path': f'root-sources/{name}.html', 'accessed_at': datetime.now().astimezone().isoformat()}
    except Exception as error:
        return {'id': name, 'url': url, 'error': str(error)}

with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
    receipts = list(pool.map(fetch, SOURCES))
(ROOT / 'root-source-receipts.json').write_text(json.dumps(receipts, ensure_ascii=False, indent=2) + '\n')
for row in receipts:
    print(row['id'], row.get('status', row.get('error')))
