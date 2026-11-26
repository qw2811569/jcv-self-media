"""Read-only RS-14 delivery verification. Never launch or repair the stopped exam."""
import ast
import hashlib
import json
from pathlib import Path

BASE = Path(__file__).resolve().parent
SCRATCH = Path(json.loads((BASE / 'config.json').read_text())['scratch'])


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def load(name):
    return json.loads((BASE / name).read_text())


def main():
    reuse = load('reuse-readback.json')
    assert reuse['status'] == 'PASS' and len(reuse['files']) == 19
    for row in reuse['files']:
        assert digest(Path(row['path'])) == row['expected_sha256'] == row['actual_sha256']
    sections = load('sections.json')
    assert [len(x['segments']) for x in sections['documents']] == [83, 49]
    for document in sections['documents']:
        payloads, cursor = [], 1
        for row in document['segments']:
            path = Path(row['path'])
            payload = path.read_bytes()
            payload.decode('utf-8')
            count = len(payload.splitlines(keepends=True))
            assert digest(path) == row['sha256'] and len(payload) == row['bytes']
            assert count == row['line_count'] <= 1500
            assert row['range'] == [cursor, cursor + count - 1]
            assert len(payload) + 12 * count + 500 == row['conservative_token_upper_bound'] <= 18000
            cursor += count
            payloads.append(payload)
        raw = Path(document['source_path']).read_bytes()
        assert b''.join(payloads) == raw
        assert hashlib.sha256(raw).hexdigest() == document['source_sha256'] == document['concat_sha256']
        original_name = Path(document['source_path']).name.replace('.utf8.txt', '.html')
        original = next(Path(x['path']) for x in reuse['files'] if Path(x['path']).name == original_name)
        assert raw.decode('utf-8').encode('cp950') == original.read_bytes()
    for name in ['dry-run', 'r90-h0']:
        invocation = load(f'invocations/{name}.json')
        assert invocation['status'] == 'COMPLETE' and invocation['fresh_home']
        assert digest(Path(invocation['trace_path'])) == invocation['trace_sha256']
        assert invocation['accepted_launcher_sha256'] == digest(BASE.parent / 'rs11/full-claude.py')
        assert invocation['accepted_env_source_sha256'] == digest(BASE.parent / 'rs11/prepare.py')
        assert sorted(invocation['init'][0]['tools']) == ['Read', 'Write']
        assert list(invocation['model_usage']) == ['claude-sonnet-5-5']
        assert not invocation['boundary_audit']['errors']
        readback = load(f'readbacks/{name}.json')
        assert readback['status'] == 'PASS' and not readback['limit_errors']
        assert readback['trace_sha256'] == invocation['trace_sha256']
        for row in readback['sources']:
            assert row['status'] == 'PASS' and row['missing_lines'] == 0
            if row['path'].endswith('.pdf'):
                assert all('pages' not in call['input'] for call in row['attempts'])
        packet = SCRATCH / 'roles' / name / 'packet'
        manifest = load(f'packets/{name}.json')['manifest']
        assert {str(p.relative_to(packet)): digest(p) for p in packet.rglob('*') if p.is_file()} == {
            row['path']: row['sha256'] for row in manifest}
    # Common materials match between the actual dry-run and actual H0 packet.
    dry = {x['path']: x['sha256'] for x in load('packets/dry-run.json')['manifest']}
    h0 = {x['path']: x['sha256'] for x in load('packets/r90-h0.json')['manifest']}
    assert dry == h0
    # Preserve the fixed questions verbatim; do not evaluate executable modules.
    def questions(path):
        return {node.targets[0].id: ast.literal_eval(node.value)
                for node in ast.parse(path.read_text()).body
                if isinstance(node, ast.Assign) and isinstance(node.targets[0], ast.Name)
                and node.targets[0].id in ['R90', 'R97']}
    assert questions(BASE / 'prepare-role.py') == questions(BASE.parent / 'rs13/prepare-role.py')
    failure = load('failure-receipt.json')
    assert failure['status'] == 'BLOCKED' and not failure['comparison_complete']
    assert (SCRATCH / 'private/STOP.json').is_file()
    assert sorted(p.stem for p in (BASE / 'invocations').glob('*.json')) == ['dry-run', 'r90-h0']
    for row in failure['author_sessions']:
        assert digest(Path(row['trace_path'])) == row['trace_sha256']
        assert len(row['native_commands']) == 2
        assert all(x['exit_code'] == 1 and 'bwrap:' in x['error'] for x in row['native_commands'])
        assert row['output_files'] == []
        assert not any((SCRATCH / 'roles' / row['role'] / 'output').iterdir())
    assert not (SCRATCH / 'roles/compose').exists()
    for path in SCRATCH.rglob('*'):
        if path.is_symlink():
            continue  # Existing-login links are never opened or chmod'ed.
        assert path.stat().st_mode & 0o777 == (0o700 if path.is_dir() else 0o600), str(path)
    print('PASS: 19 retained fingerprints; 132 lossless segments; native dry-run/H0 readbacks; unchanged questions/common packets; author failure and STOP; no grading or later runs; private modes')


if __name__ == '__main__':
    main()
