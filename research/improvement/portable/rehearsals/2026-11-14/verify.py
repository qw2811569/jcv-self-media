"""離線核對彩排交件；不啟動模型、不寫收件區、不重跑彩排。"""
import hashlib
import importlib.util
import json
from pathlib import Path

BASE = Path(__file__).resolve().parent
PORTABLE = BASE.parents[1]


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def main():
    spec = importlib.util.spec_from_file_location('intake', PORTABLE / 'intake.py')
    intake = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(intake)
    observations = []
    for attempt, version in ((1, '0.1.0'), (2, '0.1.1')):
        folder = BASE / f'attempt-{attempt}'
        invocation = json.loads((folder / 'invocation.json').read_bytes())
        completion = json.loads((folder / 'completion.json').read_bytes())
        events = json.loads((folder / 'events.json').read_bytes())
        receipt = json.loads((folder / 'intake-receipt.json').read_bytes())
        release = PORTABLE / f'releases/{version}-candidate'
        release_receipt = json.loads((release / 'release-receipt.json').read_bytes())
        report = (folder / 'report.md').read_bytes()
        feedback = (folder / 'feedback.json').read_bytes()
        data, _ = intake.parse_feedback(feedback)
        assert sha(report) == events['report_sha256']
        assert sha(feedback) == events['feedback_sha256'] == receipt['original_sha256']
        assert receipt['original_bytes'] == len(feedback)
        assert report.split(b'```json\n', 1)[1].split(b'```', 1)[0] == feedback
        assert events['trace_sha256'] == completion['trace_sha256']
        assert completion['exit_code'] == 0 and not completion['timed_out']
        assert completion['elapsed_seconds'] < invocation['timeout_seconds'] == 900
        assert invocation['attempt'] == attempt and invocation['fresh_home']
        assert invocation['initial_home_entries'] == invocation['initial_output_entries'] == []
        assert set(invocation['initial_packet']) == {'instructions.txt', 'knowledge.md'}
        assert not completion['output_files']  # 本輪兩次皆直接交回 final message。
        for name in invocation['initial_packet']:
            digest = sha((release / 'payload/claude' / name).read_bytes())
            assert digest == invocation['initial_packet'][name]['sha256'] == completion['final_packet'][name]
        command = invocation['command']
        prompt = command[-1]
        how_to = (release / 'payload/HOW-TO-TRY.md').read_text()
        assert '\n> ' + prompt + '\n' in how_to
        assert sha(prompt.encode()) == invocation['prompt_sha256']
        assert command[command.index('--append-system-prompt') + 1] == (release / 'payload/claude/instructions.txt').read_text()
        assert set(events['init']['tools']) == {'Read', 'Write'}
        for field in ('mcp_servers', 'skills', 'slash_commands'):
            assert events['init'][field] == []
        assert events['hook_event_count'] == 0
        assert all(c['name'] == 'Read' for c in events['calls'])
        assert all(Path(c['input']['file_path']).is_relative_to(invocation['cwd']) for c in events['calls'])
        assert data['items'] == [] and data['package']['version'] == version
        assert data['package']['id'] == release_receipt['package_id']
        assert invocation['source_commit_sha'] == receipt['source_commit_claim'] == release_receipt['source_commit_sha']
        assert invocation['source_commit_sha'] in report.decode()
        assert receipt['disposition'] == 'needs_supplement' and receipt['candidate_count'] == 0
        # 歷史收據保留當時錯誤；RS-18 只改目前收件契約，不倒改舊收據。
        assert receipt['errors'] == ['feedback_fields_or_format']
        assert intake.validate(data) == (['feedback_fields_or_format'] if attempt == 1 else ['platform_format'])
        assert not receipt['rules_changed'] and receipt['pr_eligible'] is False
        assert receipt['scan_findings'] == []
        quoted = [line[2:] for line in report.decode().splitlines() if line.startswith('> ')]
        assert len(quoted) == 1
        knowledge = (release / 'payload/claude/knowledge.md').read_text()
        observations.append(dict(
            attempt=attempt, package_version=version, receipt_id=receipt['receipt_id'],
            disposition=receipt['disposition'], candidate_count=receipt['candidate_count'],
            read_calls=len(events['calls']), read_errors=sum(r['is_error'] for r in events['responses']),
            exact_quote_substring=quoted[0] in knowledge,
            invalid_fields=dict(platform=data['platform'] not in ('claude.ai', 'ChatGPT'),
                                data_as_of=not intake.period(data['data_as_of']),
                                exported_at=not intake.timestamp(data['exported_at'])),
            package_hash_unknown=data['package']['sha256'] == 'unknown',
            elapsed_seconds=completion['elapsed_seconds'],
        ))
    # 版號不同，但所有方法正文與規則摘錄只准來源 SHA 差異。
    for path in ('methods/preexisting-evidence.md', 'methods/offline-comparison.md',
                 'methods/reading-operations.md', 'rules-reference.md'):
        texts = []
        for version in ('0.1.0', '0.1.1'):
            release = PORTABLE / f'releases/{version}-candidate'
            commit = json.loads((release / 'release-receipt.json').read_bytes())['source_commit_sha']
            texts.append((release / 'payload' / path).read_text().replace(commit, 'SOURCE_COMMIT'))
        assert texts[0] == texts[1], path
    for file in BASE.rglob('*'):
        if file.is_file() and '__pycache__' not in file.parts and file.suffix in ('.md', '.json', '.txt'):
            assert not intake.scan(file.read_text()), 'known sensitive pattern; do not publish'
    print(json.dumps(dict(status='VERIFIED_REHEARSAL_RECEIPTS', model_runs=2,
                          observations=observations,
                          limitation='receipt consistency only; does not turn model output or intake into acceptance'),
                     ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
