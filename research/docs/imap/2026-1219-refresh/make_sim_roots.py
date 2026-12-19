#!/usr/bin/env python3
"""建三個拋棄式模擬根目錄，給 simulate_release.mjs 驗核准關卡。簽核文件是假的，只寫到 .tmp。"""
import argparse
import json
from pathlib import Path
import shutil

from build_bundle import BASE_SHA, HERE, RESEARCH, RULING_ID, adopt, dump, write_files

ROOT = HERE.parents[3]
REVIEWS = 'docs/specs/imap/reviews/'


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--release', type=Path, required=True)
    parser.add_argument('--candidate', type=Path, default=HERE / 'bytes')
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    out = args.output.resolve()
    assert out.is_relative_to(ROOT / '.tmp'), '模擬根目錄只能放 .tmp'
    shutil.rmtree(out, ignore_errors=True)
    for name in ('pending', 'signed', 'signed-1209'):
        root = out / name
        shutil.copytree(args.release / RESEARCH, root / RESEARCH)
        if name == 'pending':
            for part in ('judgment/2026-12-12-a.json', 'approvals/2026-12-12-a.PENDING.json', 'proposals/2026-12-12-a.open.json'):
                shutil.copy(args.candidate / part, root / RESEARCH / part.replace('.PENDING', '').replace('.open', ''))
            continue
        owner = (REVIEWS + 'SIMULATED-owner.md', '【模擬，不是本人簽核】\n- 結論：PASS\n'.encode())
        migration = (REVIEWS + 'SIMULATED-claude-migration.md', f'【模擬，不是審查】base {BASE_SHA}\n- 結論：PASS\n'.encode())
        write_files(root, dict([owner, migration]))
        files = adopt(args.candidate, owner, migration, '2026-12-12', RULING_ID)
        if name == 'signed-1209':
            key = 'approvals/2026-12-12-a.json'
            files[key] = dump({**json.loads(files[key]), 'validFrom': '2026-12-09'})
        write_files(root / RESEARCH, files)
        with (root / RESEARCH / 'decisions/owner-rulings.jsonl').open('a', encoding='utf-8') as stream:
            stream.write(json.dumps({'id': RULING_ID, 'owner_words_verbatim': True, 'owner_words': '模擬', 'evidence': '模擬', 'status': 'current'}, ensure_ascii=False) + '\n')
    print(out)


if __name__ == '__main__':
    main()
