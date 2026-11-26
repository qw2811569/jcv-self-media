#!/usr/bin/env python3
"""Reopen RS-53 collection receipts and transport bytes without the original worktree's .tmp."""

from collections import Counter
from datetime import datetime
import gzip
import json
from pathlib import PurePosixPath
import tarfile

from build_evidence import HERE, ROOT, load, require, sha

ARCHIVE = HERE / 'collection-originals.tar.gz'
INDEX = HERE / 'collection-originals.json'


def verify():
    index = load(INDEX)
    require(sha(ARCHIVE.read_bytes()) == index['archiveSha256'], 'collection archive SHA drift')
    captures = load(HERE / 'financial-captures.json')['captures']
    expected = Counter((c['collectionReceiptSha256'], c['id'], c['attempt'], c['wrapperSha256'],
                        c['fetchedAt'], c.get('originalSha256')) for c in captures)
    notes = load(HERE / 'pilot-source-notes.json')
    expected_pilot = Counter((n['candidateCode'], n['fetchedAt'], n['originalSha256']) for n in notes)
    reports = Counter()
    raw_times = set()

    with tarfile.open(ARCHIVE, 'r:gz') as archive:
        files = {}
        for member in archive:
            name = PurePosixPath(member.name)
            require(member.isfile() and member.name not in files and not name.is_absolute()
                    and len(name.parts) == 2 and '..' not in name.parts, 'invalid archive entry')
            files[member.name] = member

        def read(name, digest):
            member = files.pop(name)
            with archive.extractfile(member) as handle:
                raw = handle.read()
            require(sha(raw) == digest, 'collection bytes drift: ' + name)
            return raw

        for entry in index['collections']:
            group = entry['directory']
            receipt_bytes = read(group + '/receipt.json', entry['receiptSha256'])
            rows = json.loads(receipt_bytes)['entries']
            selected = [row for row in rows if row['group'] == 'financial' or row['id'] in entry['pilotIds']]
            require(len(selected) == entry['archivedAttempts'], 'wrong attempt count: ' + group)
            for row in selected:
                wrapper = read(group + '/' + row['bodyPath'], row['wrapperSha256'])
                html_sha = row.get('renderedHtmlSha256')
                capture = row['capturedAt']
                require(datetime.fromisoformat(capture).utcoffset() is not None, 'capture time zone missing')
                if html_sha is not None:
                    html = json.loads(wrapper)['html'].encode()
                    require(sha(html) == html_sha, 'transport HTML drift: ' + row['id'])
                    raw_times.add((row['url'], html_sha, capture))
                if row['group'] == 'financial':
                    identity = (entry['receiptSha256'], row['id'], row['attempt'], row['wrapperSha256'],
                                capture, html_sha if row['status'] == 'transport-ok-unreviewed' else None)
                    reports[identity] += 1
                else:
                    expected_pilot[row['code'], capture, html_sha] -= 1
        require(not files, 'collection archive contains undeclared entries')
    require(reports == expected, 'preserved financial capture lineage differs')
    require(not any(expected_pilot.values()), 'pilot source capture lineage differs')

    for field in load(HERE / 'field-evidence.json')['entries']:
        available = datetime.fromisoformat(field['availableAt'])
        source_times = [datetime.fromisoformat(source['availableAt']) for source in field['sources']]
        require(available.utcoffset() is not None and source_times
                and all(stamp.utcoffset() is not None for stamp in source_times)
                and available == max(source_times),
                'field availableAt differs from latest source: ' + field['candidateCode'] + field['field'])
        if field['field'].startswith('/financial/') or field['field'] == '/factors/財/level':
            for s in field['sources']:
                ref = s['rawRef']
                raw = (ROOT / ref['path']).read_bytes()
                require(sha(raw) == ref['sha256'] and sha(gzip.decompress(raw)) == s['originalSha256'],
                        'field original differs: ' + ref['path'])
                require(s['availableAt'] == s['firstObservedAt'] == s['fetchedAt']
                        and (s['url'], s['originalSha256'], s['availableAt']) in raw_times,
                        'field availableAt does not bind a preserved capture: ' + field['candidateCode'])
    return dict(result='PASS', receiptFiles=len(index['collections']), financialAttempts=sum(reports.values()),
                pilotAttempts=len(notes), archivedSourceVersions=len(raw_times))


if __name__ == '__main__':
    print(json.dumps(verify(), ensure_ascii=False))
