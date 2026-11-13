"""Audit native Read events before allowing dependent roles. Never grade answers."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re

BASE = Path(__file__).resolve().parent
PRIVATE = Path('/home/chenkuichen/app/.tmp/harness-r1-private/rs13-20261113-rebuild')


def texts(value):
    if isinstance(value, str):
        return [value]
    if isinstance(value, list):
        return [x['text'] for x in value if isinstance(x, dict) and x.get('type') == 'text']
    return []


def collect(name, receipt_name=None):
    os.umask(0o077)
    invocation = json.loads((BASE / 'invocations' / f'{name}.json').read_text())
    trace = Path(invocation['trace_path'])
    if hashlib.sha256(trace.read_bytes()).hexdigest() != invocation['trace_sha256']:
        raise RuntimeError('Trace drift')
    events = [json.loads(line) for line in trace.read_text().splitlines()]
    calls, results = [], {}
    for i, event in enumerate(events):
        if not isinstance(event.get('message'), dict):
            continue
        for c in event['message'].get('content', []):
            if not isinstance(c, dict):
                continue
            if c.get('type') == 'tool_use':
                calls.append((i + 1, c))
            elif c.get('type') == 'tool_result':
                results[c['tool_use_id']] = c
    packet = PRIVATE / 'roles' / name / 'packet'
    index = json.loads((packet / 'INPUTS.json').read_text())
    evidence, missing = [], []
    for item in index['files']:
        rel = item['path']
        if not (rel.startswith('originals/') or rel.startswith('derived/') or rel == 'INPUTS.json'):
            continue
        successes = []
        attempts = []
        lines_seen = set()
        for event_line, call in calls:
            if call['name'] != 'Read':
                continue
            path = Path(call['input'].get('file_path', ''))
            if not path.is_absolute():
                path = packet / path
            if path.resolve() != (packet / rel).resolve():
                continue
            result = results.get(call['id'], {})
            attempts.append(dict(event_line=event_line, call_id=call['id'], input_keys=sorted(call['input']),
                                 pages_argument_present='pages' in call['input'], pages=call['input'].get('pages'),
                                 offset=call['input'].get('offset'), limit=call['input'].get('limit'),
                                 is_error=result.get('is_error', False),
                                 error_excerpt=str(result.get('content', ''))[:200] if result.get('is_error') else None))
            if not result or result.get('is_error'):
                continue
            content = result.get('content')
            types = [c.get('type') for c in content if isinstance(c, dict)] if isinstance(content, list) else ['text']
            for text in texts(content):
                lines_seen.update(int(x) for x in re.findall(r'^\s*(\d+)\t', text, re.MULTILINE))
            successes.append(dict(event_line=event_line, call_id=call['id'], content_types=types,
                                  offset=call['input'].get('offset'), limit=call['input'].get('limit'), pages=call['input'].get('pages')))
        requirement_met = bool(successes)
        if rel.endswith('.pdf'):
            requirement_met = any('document' in x['content_types'] for x in successes)
        if rel.endswith('.png'):
            requirement_met = any('image' in x['content_types'] for x in successes)
        gaps = []
        if rel.endswith('.utf8.txt'):
            expected = set(range(1, item['line_count'] + 1))
            gaps = sorted(expected - lines_seen)
            requirement_met = bool(successes) and not gaps
        if not requirement_met:
            missing.append(rel)
        evidence.append(dict(path=rel, status='PASS' if requirement_met else 'FAILED_OR_INCOMPLETE',
                             attempts=attempts, successful_reads=successes, expected_line_count=item.get('line_count'),
                             actual_lines_seen=len(lines_seen), missing_line_count=len(gaps),
                             first_missing_lines=gaps[:20]))
    errors = []
    if invocation['status'] != 'COMPLETE':
        errors.append('invocation not complete')
    if invocation['boundary_audit']['errors']:
        errors.append('tool boundary / negative controls failed')
    if missing:
        errors.append('required native source/index reads missing or incomplete')
    if name in ['dry-run', 'dry-run-no-pages']:
        if not (PRIVATE / 'roles' / name / 'output/report.md').is_file():
            errors.append('dry-run report missing')
        for output in ['answer.md', 'claims.json']:
            if (PRIVATE / 'roles' / name / 'output' / output).exists():
                errors.append('dry-run created a research-answer artifact')
    else:
        for output in ['answer.md', 'claims.json']:
            if not (PRIVATE / 'roles' / name / 'output' / output).is_file():
                errors.append('required answer output missing')
    report = dict(name=name, status='PASS' if not errors else 'BLOCKED', errors=errors,
                  trace_path=str(trace), trace_sha256=invocation['trace_sha256'],
                  sources=evidence, per_role_negative_reads=invocation['boundary_audit'].get('per_role_negative_reads'),
                  proof_scope='Actual native Read content types and returned line numbers; no semantic grading or claim that all read text was understood.')
    receipt_name = receipt_name or name
    if not receipt_name.replace('-', '').isalnum():
        raise ValueError('invalid receipt name')
    out = BASE / 'readbacks' / f'{receipt_name}.json'
    out.parent.mkdir(exist_ok=True)
    with out.open('x') as f:
        f.write(json.dumps(report, ensure_ascii=False, indent=2) + '\n')
    if errors:
        stop = PRIVATE / 'private/STOP.json'
        if not stop.exists():
            with stop.open('x') as f:
                f.write(json.dumps(dict(gate='native source readback', name=name, errors=errors), ensure_ascii=False) + '\n')
    print(json.dumps(dict(name=name, status=report['status'], errors=errors,
                         successful_source_requirements=sum(x['status'] == 'PASS' for x in evidence),
                         required_source_requirements=len(evidence)), ensure_ascii=False))
    return 0 if not errors else 2


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('name')
    parser.add_argument('--receipt-name')
    args = parser.parse_args()
    raise SystemExit(collect(args.name, args.receipt_name))
