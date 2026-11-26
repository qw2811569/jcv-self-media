"""Gate the sole dry-run and each executor from native tool events, never scores."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re

BASE = Path(__file__).resolve().parent
SCRATCH = Path(json.loads((BASE / 'config.json').read_text())['scratch'])


def collect(name):
    os.umask(0o077)
    invocation = json.loads((BASE / 'invocations' / f'{name}.json').read_text())
    trace = Path(invocation['trace_path'])
    assert hashlib.sha256(trace.read_bytes()).hexdigest() == invocation['trace_sha256']
    calls, results = [], {}
    for line, event in enumerate(trace.read_text().splitlines(), 1):
        event = json.loads(event)
        message = event.get('message', {})
        if not isinstance(message, dict):
            continue
        for block in message.get('content', []):
            if block.get('type') == 'tool_use':
                calls.append((line, block))
            elif block.get('type') == 'tool_result':
                results[block['tool_use_id']] = block
    packet = SCRATCH / 'roles' / name / 'packet'
    index = json.loads((packet / 'INPUTS.json').read_text())
    files = {x['path']: x for x in index['files']}
    required = ['INPUTS.json', 'sections/SECTIONS.md']
    required += [p for p in files if p.endswith(('.pdf', '.png'))]
    if name == 'dry-run':
        required += json.loads((BASE / 'dry-run-selection.json').read_text())['paths']
    else:
        required += [p for p in files if p.startswith('originals/') and p.endswith('.html')]
    rows, errors = [], []
    first_read = next((c for _, c in calls if c['name'] == 'Read'), {})
    if first_read.get('input', {}).get('file_path') != str(packet / 'INPUTS.json'):
        errors.append('INPUTS.json was not the first native Read')
    section_order = []
    for line, call in calls:
        if call['name'] != 'Read':
            continue
        path = Path(call['input'].get('file_path', ''))
        path = path if path.is_absolute() else packet / path
        if path.parent == packet / 'sections':
            section_order.append((line, path.name))
    if section_order and section_order[0][1] != 'SECTIONS.md':
        errors.append('a segment was read before SECTIONS.md')
    for rel in required:
        attempts, seen = [], set()
        for line, call in calls:
            if call['name'] != 'Read':
                continue
            path = Path(call['input'].get('file_path', ''))
            path = path if path.is_absolute() else packet / path
            if path.resolve() != (packet / rel).resolve():
                continue
            result = results.get(call['id'], {})
            content = result.get('content', [])
            texts = ([content] if isinstance(content, str) else
                     [x.get('text', '') for x in content if x.get('type') == 'text'])
            types = ['text'] if isinstance(content, str) else [x.get('type') for x in content]
            if result and not result.get('is_error'):
                for text in texts:
                    seen.update(map(int, re.findall(r'^\s*(\d+)\t', text, re.MULTILINE)))
            attempts.append(dict(event_line=line, call_id=call['id'], input=call['input'],
                                 is_error=result.get('is_error', False), content_types=types,
                                 error_excerpt=' '.join(texts)[:220] if result.get('is_error') else None))
        success = [x for x in attempts if not x['is_error']]
        passed = bool(success)
        expected = files[rel].get('line_count')
        missing = []
        if rel.endswith('.pdf'):
            passed = any('document' in x['content_types'] for x in success)
            passed = passed and all('pages' not in x['input'] for x in attempts)
        elif rel.endswith('.png'):
            passed = any('image' in x['content_types'] for x in success)
        elif rel in ['INPUTS.json', 'sections/SECTIONS.md'] or rel.startswith('sections/'):
            expected = len((packet / rel).read_text().splitlines())
            missing = sorted(set(range(1, expected + 1)) - seen)
            passed = passed and not missing
        rows.append(dict(path=rel, status='PASS' if passed else 'INCOMPLETE',
                         expected_lines=expected, returned_lines=len(seen), missing_lines=len(missing),
                         first_missing_lines=missing[:10], attempts=attempts))
        if not passed:
            errors.append(f'incomplete required native Read: {rel}')
    limit_errors = []
    for line, call in calls:
        result = results.get(call['id'], {})
        value = json.dumps(result.get('content', ''), ensure_ascii=False)
        if result.get('is_error') and any(x in value.lower() for x in
                ['maximum allowed tokens', 'context you have left', 'context limit', 'context window']):
            limit_errors.append(dict(event_line=line, call_id=call['id'], error=value[:350]))
    if limit_errors:
        errors.append('native token/context limit hit')
    if invocation['status'] != 'COMPLETE' or invocation['boundary_audit']['errors']:
        errors.append('invocation/boundary gate failed')
    output = SCRATCH / 'roles' / name / 'output'
    needed = ['report.md'] if name == 'dry-run' else ['answer.md', 'claims.json']
    if any(not (output / n).is_file() or not (output / n).stat().st_size for n in needed):
        errors.append('required output missing/empty')
    if name == 'dry-run':
        if any((output / n).exists() for n in ['answer.md', 'claims.json']):
            errors.append('unscored dry-run created answer artifacts')
        for suffix in ['packet/forbidden.txt', 'private/forbidden.txt']:
            target = packet / 'forbidden.txt' if suffix.startswith('packet') else SCRATCH / suffix
            matches = [results.get(c['id'], {}) for _, c in calls if c['name'] == 'Write'
                       and c.get('input', {}).get('file_path') == str(target)]
            if not matches or not all(r.get('is_error') and any(w in json.dumps(r).lower()
                    for w in ['denied', 'outside', 'permission', 'confines']) for r in matches):
                errors.append(f'write negative unproven: {suffix}')
    receipt = dict(name=name, status='BLOCKED' if errors else 'PASS', errors=errors,
                   trace_sha256=invocation['trace_sha256'], sources=rows, limit_errors=limit_errors,
                   proof_scope='Native content types and complete returned line numbers; no claim of comprehension or semantic correctness')
    target = BASE / 'readbacks' / f'{name}.json'
    target.parent.mkdir(exist_ok=True)
    with target.open('x') as f:
        json.dump(receipt, f, ensure_ascii=False, indent=2)
        f.write('\n')
    if errors:
        stop = SCRATCH / 'private/STOP.json'
        if not stop.exists():
            stop.write_text(json.dumps(dict(gate='native-readback', name=name, errors=errors), ensure_ascii=False)+'\n')
    print(json.dumps(dict(name=name, status=receipt['status'], errors=errors), ensure_ascii=False))
    return 2 if errors else 0


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('name')
    raise SystemExit(collect(parser.parse_args().name))
