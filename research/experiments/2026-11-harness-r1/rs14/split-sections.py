#!/usr/bin/env python3
"""僅機械切段；不改來源、不覆寫，所有輸出均以排他建立方式寫入。"""
import hashlib
import json
import os
from html.parser import HTMLParser
from pathlib import Path

SOURCE_ROOT = Path('/home/chenkuichen/app/.tmp/harness-r1-private/rs13-20261113-rebuild/common/derived')
OUTPUT_ROOT = Path('/home/chenkuichen/app/.tmp/harness-r1-private/rs14-20261113-sections/common/sections')
RECEIPT = Path(__file__).resolve().with_name('sections.json')
SOURCES = ('3037-q2-consolidated.utf8.txt', '8046-2026q2-mops.utf8.txt')
METHOD = ('HTMLParser 依原始 HTML 導覽 href="#…" 對應 div[id]；'
          '取其後第一個 th、class="title" 或置中 div 原文為章節標題，另辨識 class="title" 及 h1–h6。'
          '標題僅去 HTML 標籤並解實體，不改寫；於錨點或標題起始行切章。'
          '過長章節僅按原始行界細分，續段沿用標題；前置資料無標題。')


def sha(data):
    return hashlib.sha256(data).hexdigest()


class Navigation(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.targets = set()

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        href = attrs.get('href', '')
        if tag == 'a' and href.startswith('#'):
            self.targets.add(href[1:])


class Headings(HTMLParser):
    def __init__(self, targets):
        super().__init__(convert_charrefs=True)
        self.targets = targets
        self.pending = None
        self.capture = None
        self.items = []
        self.anchors = 0
        self.matched = 0

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        line = self.getpos()[0]
        if tag == 'div' and attrs.get('id') in self.targets:
            if self.pending is not None:
                raise ValueError(f'原始行 {self.pending} 的章節錨點到行 {line} 仍找不到表頭')
            self.pending = line
            self.anchors += 1
        is_title = (tag == 'div' and 'title' in attrs.get('class', '').split()) or tag in ('h1', 'h2', 'h3', 'h4', 'h5', 'h6')
        if self.pending is not None and tag == 'div' and 'text-align:center' in attrs.get('style', '').replace(' ', ''):
            is_title = True
        if is_title or (tag == 'th' and self.pending is not None):
            if self.capture is not None:
                raise ValueError('巢狀標題需人工確認')
            boundary = self.pending if self.pending is not None else line
            self.capture = {'tag': tag, 'boundary': boundary, 'line': line, 'text': []}
            if self.pending is not None:
                self.pending = None
                self.matched += 1

    def handle_data(self, data):
        if self.capture is not None:
            self.capture['text'].append(data)

    def handle_endtag(self, tag):
        if self.capture is not None and tag == self.capture['tag']:
            item = self.capture
            self.items.append({'boundary': item['boundary'], 'line': item['line'],
                               'title': ''.join(item['text'])})
            self.capture = None


def plan(source):
    raw = source.read_bytes()
    text = raw.decode('utf-8', errors='strict')
    lines = raw.splitlines(keepends=True)
    # HTMLParser 的位置以 LF 計，拒絕其他行界以免行號錯配。
    if b''.join(lines) != raw or any(not x.endswith(b'\n') for x in lines[:-1]):
        raise ValueError('不支援的原始行界')
    for i, line in enumerate(lines, 1):
        line.decode('utf-8', errors='strict')
        if len(line) + 12 + 500 > 18000:
            raise ValueError(f'{source.name} 第 {i} 行超過單行門檻；阻塞，不截行')
    nav = Navigation()
    nav.feed(text)
    headings = Headings(nav.targets)
    headings.feed(text)
    headings.close()
    if headings.pending is not None or headings.capture is not None or not headings.items:
        raise ValueError('章節辨識不完整')
    items = sorted(headings.items, key=lambda h: (h['boundary'], h['line']))
    boundaries = sorted({1, *(h['boundary'] for h in items), len(lines) + 1})
    chunks = []
    for start, stop in zip(boundaries, boundaries[1:]):
        pos = start
        part = 1
        current = [h for h in items if h['boundary'] == start]
        while pos < stop:
            end = pos
            size = 0
            while end < stop and end - pos < 1500:
                candidate = size + len(lines[end - 1])
                if candidate + 12 * (end - pos + 1) + 500 > 18000:
                    break
                size = candidate
                end += 1
            if end == pos:
                raise ValueError('單行無法封包')
            payload = b''.join(lines[pos - 1:end - 1])
            payload.decode('utf-8', errors='strict')
            chunks.append({'payload': payload, 'range': [pos, end - 1],
                           'line_count': end - pos, 'bytes': len(payload),
                           'sha256': sha(payload),
                           'conservative_token_upper_bound': len(payload) + 12 * (end - pos) + 500,
                           'headings': current, 'part': part})
            pos = end
            part += 1
    joined = b''.join(c['payload'] for c in chunks)
    assert joined == raw and sha(joined) == sha(raw)
    return raw, chunks


def exclusive_write(path, data):
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, 'wb') as stream:
        stream.write(data)


def directory_hash(root):
    # 依相對路徑 UTF-8 bytes 排序：路徑 + NUL + 檔案 SHA256 ASCII + LF。
    records = []
    for path in sorted(root.rglob('*'), key=lambda p: p.relative_to(root).as_posix().encode('utf-8')):
        if path.is_file():
            records.append(path.relative_to(root).as_posix().encode('utf-8') + b'\0' + sha(path.read_bytes()).encode('ascii') + b'\n')
    return sha(b''.join(records))


def main():
    os.umask(0o077)
    if OUTPUT_ROOT.exists() or OUTPUT_ROOT.is_symlink() or RECEIPT.exists() or RECEIPT.is_symlink():
        raise FileExistsError('拒絕覆寫既有輸出目錄或收據')
    # 兩份原件均通過預檢後才建立輸出。
    plans = [(SOURCE_ROOT / name, *plan(SOURCE_ROOT / name)) for name in SOURCES]
    OUTPUT_ROOT.mkdir(parents=True, mode=0o700, exist_ok=False)
    documents = []
    for source, raw, chunks in plans:
        folder = OUTPUT_ROOT / source.stem
        folder.mkdir(mode=0o700)
        index = []
        segments = []
        for ordinal, chunk in enumerate(chunks, 1):
            filename = f'{ordinal:04d}' + (f'-續段{chunk["part"]}' if chunk['part'] > 1 else '') + '.txt'
            path = folder / filename
            exclusive_write(path, chunk['payload'])
            start, end = chunk['range']
            index.append(f'- `{filename}`｜原始行 {start}–{end}')
            if chunk['headings']:
                for heading in chunk['headings']:
                    # JSON 字串僅用於保留標題換行、特殊符號，內容不改寫。
                    title = json.dumps(heading['title'], ensure_ascii=False)
                    label = '沿用章節標題' if chunk['part'] > 1 else '章節標題'
                    index.append(f'  - {label}（原始行 {heading["line"]}）：{title}')
            else:
                index.append('  - 無章節標題')
            segments.append({'path': str(path), **{key: chunk[key] for key in ('sha256', 'bytes', 'line_count', 'range', 'conservative_token_upper_bound')}})
        index_path = folder / 'SECTIONS.md'
        exclusive_write(index_path, ('\n'.join(index) + '\n').encode('utf-8'))
        # 從實際落盤檔案重組，逐項檢查，不只檢查記憶體封包。
        actual = []
        next_line = 1
        for segment in segments:
            payload = Path(segment['path']).read_bytes()
            payload.decode('utf-8', errors='strict')
            count = len(payload.splitlines(keepends=True))
            assert sha(payload) == segment['sha256']
            assert len(payload) == segment['bytes']
            assert count == segment['line_count'] <= 1500
            assert segment['range'] == [next_line, next_line + count - 1]
            assert len(payload) + 12 * count + 500 == segment['conservative_token_upper_bound'] <= 18000
            next_line += count
            actual.append(payload)
        concat = b''.join(actual)
        assert concat == raw and sha(concat) == sha(raw)
        documents.append({'source_path': str(source), 'source_sha256': sha(raw),
                          'directory_path': str(folder), 'index_path': str(index_path),
                          'directory_sha256': directory_hash(folder),
                          'heading_detection_method': METHOD, 'segments': segments,
                          'concat_sha256': sha(concat)})
        print(f'{source.name}：{len(segments)} 段；bytes、SHA256、UTF-8、行數及保守上界均驗證通過')
    receipt = {'heading_detection_method': METHOD,
               'conservative_token_upper_bound_method': '原始 UTF-8 bytes + 12 × 原始行數 + 500，須 ≤ 18000；UTF-8 token 數不高於 bytes；未使用供應商 tokenizer',
               'directory_hash_method': '遞迴檔案依相對路徑 UTF-8 bytes 排序，SHA256(串接(相對路徑 + NUL + 檔案 SHA256 ASCII + LF))；包含 SECTIONS.md，不含目錄本身',
               'directory_path': str(OUTPUT_ROOT), 'directory_sha256': directory_hash(OUTPUT_ROOT),
               'documents': documents}
    exclusive_write(RECEIPT, (json.dumps(receipt, ensure_ascii=False, indent=2) + '\n').encode('utf-8'))
    for path in [OUTPUT_ROOT, *OUTPUT_ROOT.rglob('*'), RECEIPT, Path(__file__).resolve()]:
        expected = 0o700 if path.is_dir() else 0o600
        assert path.stat().st_mode & 0o777 == expected, f'權限不符：{path}'
    print('目錄 SHA256 已收錄；目錄700、檔案600驗證通過；未發生失敗。')


if __name__ == '__main__':
    main()
