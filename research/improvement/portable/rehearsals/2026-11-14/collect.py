"""離線收回 RS-17 輸出；不啟動模型、不代改 feedback、不讀憑證。"""
import argparse
import hashlib
import importlib.util
import json
from pathlib import Path

BASE = Path(__file__).resolve().parent
ROOT = BASE.parents[4]


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('attempt', type=int, choices=(1, 2))
    args = parser.parse_args()
    scratch = ROOT / f'.tmp/rs17/attempt-{args.attempt}'
    destination = BASE / f'attempt-{args.attempt}'
    assert not destination.exists(), 'never overwrite collected evidence'
    spec = importlib.util.spec_from_file_location('intake', ROOT / 'research/improvement/portable/intake.py')
    intake = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(intake)
    raw = (scratch / 'trace.jsonl').read_bytes()
    assert not intake.scan(raw.decode()), 'known sensitive pattern; keep private'
    events = [json.loads(line) for line in raw.splitlines()]
    init, = [e for e in events if e.get('type') == 'system' and e.get('subtype') == 'init']
    result, = [e for e in events if e.get('type') == 'result']
    assert set(init['tools']) == {'Read', 'Write'}
    assert not init['mcp_servers'] and not init['skills'] and not init['slash_commands']
    report = result['result'].encode()
    intake.parse_feedback(report)  # 僅確認能抽出單一 JSON；不先修正內容。
    feedback = report.split(b'```json\n', 1)[1].split(b'```', 1)[0]
    calls, responses = [], []
    for event in events:
        for block in event.get('message', {}).get('content', []):
            if block.get('type') == 'tool_use':
                assert block['name'] in ('Read', 'Write')
                calls.append({k: block[k] for k in ('id', 'name', 'input')})
            elif block.get('type') == 'tool_result':
                content = block.get('content', '')
                encoded = json.dumps(content, ensure_ascii=False).encode()
                responses.append(dict(tool_use_id=block['tool_use_id'], is_error=bool(block.get('is_error')),
                                      content_sha256=sha(encoded), content_bytes=len(encoded),
                                      error=content if block.get('is_error') else None,
                                      last_read_line=content.splitlines()[-1][:160] if isinstance(content, str) else None))
    summary = dict(
        trace_sha256=sha(raw),
        init={k: init.get(k) for k in ('tools', 'mcp_servers', 'skills', 'slash_commands',
                                      'model', 'claude_code_version', 'permissionMode')},
        hook_event_count=sum('hook' in e.get('subtype', '') for e in events),
        calls=calls, responses=responses,
        result={k: result.get(k) for k in ('is_error', 'subtype', 'num_turns', 'duration_ms',
                                         'duration_api_ms', 'usage', 'modelUsage', 'total_cost_usd',
                                         'permission_denials', 'subagent_stats')},
        cost_limit='CLI list-price API equivalent only; actual subscription debit unknown',
        report_sha256=sha(report), feedback_sha256=sha(feedback),
        publication_scan=dict(known_patterns='PASS', limitation='not a universal secret or PII proof'),
    )
    files = {'report.md': report, 'feedback.json': feedback,
             'events.json': (json.dumps(summary, ensure_ascii=False, indent=2) + '\n').encode(),
             'invocation.json': (scratch / 'invocation.json').read_bytes(),
             'completion.json': (scratch / 'completion.json').read_bytes()}
    for content in files.values():
        assert not intake.scan(content.decode()), 'known sensitive pattern; keep private'
    destination.mkdir()
    for name, content in files.items():
        (destination / name).write_bytes(content)
    print(f'Collected attempt {args.attempt}; known sensitive patterns absent; feedback unchanged.')


if __name__ == '__main__':
    main()
