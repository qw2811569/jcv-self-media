"""Synthetic producer regression checks. No model call or research proof."""
import contextlib
import hashlib
import importlib.util
import io
import json
from pathlib import Path
import tempfile
import unittest

BASE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('rs13_prepare', BASE / 'prepare-role.py')
producer = importlib.util.module_from_spec(spec)
spec.loader.exec_module(producer)


class PacketHandoff(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix='producer-regression-', dir=producer.SCRATCH / 'private')
        self.addCleanup(self.tmp.cleanup)
        self.saved = producer.BASE, producer.ROOT, producer.SCRATCH
        self.addCleanup(self.restore)
        root = Path(self.tmp.name)
        producer.ROOT, producer.BASE, producer.SCRATCH = root, root / 'receipts', root / 'private'
        producer.BASE.mkdir()
        (producer.BASE / 'packets').mkdir()
        (producer.BASE / 'preflight.json').write_text('{"status":"PASS"}')
        for directory in ['common/h0', 'common/derived', 'custody/originals/r90', 'custody/originals/r97', 'private', 'homes/control/projects/synthetic']:
            (producer.SCRATCH / directory).mkdir(parents=True, exist_ok=True)
        (producer.SCRATCH / 'homes/control/projects/synthetic/prior.jsonl').write_text('{}\n')
        for name in ['H0.md']:
            (producer.SCRATCH / 'common/h0' / name).write_text('synthetic preexisting guardrail')
        for name in ['source-cn.pdf', 'source-en.pdf', 'source.html']:
            (producer.SCRATCH / 'custody/originals/r90' / name).write_text('synthetic source')
        (producer.SCRATCH / 'custody/originals/r97/8046-source.html').write_text('synthetic r97 source')
        (producer.SCRATCH / 'common/derived/source.utf8.txt').write_text('full\nsynthetic\ntext\n')
        (producer.SCRATCH / 'common/derived/8046-source.utf8.txt').write_text('r97 synthetic text')
        (producer.SCRATCH / 'private/hidden-answer.json').write_text('NEVER_COPY_THIS')

    def restore(self):
        producer.BASE, producer.ROOT, producer.SCRATCH = self.saved

    def prepare(self, name='unit-h0', case='r90'):
        with contextlib.redirect_stdout(io.StringIO()):
            producer.prepare(name, 'executor', case)
        return producer.SCRATCH / 'roles' / name / 'packet'

    def test_every_file_is_discoverable_and_index_is_inside_packet(self):
        # Same synthetic inputs through the actual legacy producer reproduce the missing index.
        legacy_spec = importlib.util.spec_from_file_location('legacy_rs12_producer', BASE.parent / 'rs12/prepare-role.py')
        legacy = importlib.util.module_from_spec(legacy_spec)
        legacy_spec.loader.exec_module(legacy)
        legacy.BASE, legacy.ROOT, legacy.SCRATCH = producer.BASE, producer.ROOT, producer.SCRATCH
        with contextlib.redirect_stdout(io.StringIO()):
            legacy.prepare('legacy-before', 'executor', 'r90')
        legacy_index = producer.SCRATCH / 'roles/legacy-before/packet/INPUTS.json'
        self.assertFalse(legacy_index.exists())
        print('Legacy producer same-fixture handoff check: FAIL (INPUTS.json missing; expected repro)')
        packet = self.prepare()
        inputs = json.loads((packet / 'INPUTS.json').read_text())['files']
        self.assertEqual({r['path'] for r in inputs}, {str(p.relative_to(packet)) for p in packet.rglob('*') if p.is_file()})
        for row in inputs:
            self.assertTrue(row['type'] and row['purpose'])
            if row['path'] != 'INPUTS.json':
                self.assertEqual(row['sha256'], hashlib.sha256((packet / row['path']).read_bytes()).hexdigest())
        prompt = (producer.SCRATCH / 'private/unit-h0-prompt.txt').read_text()
        self.assertIn(str(packet / 'INPUTS.json'), prompt)
        self.assertIn('不要提供 pages 參數', prompt)
        self.assertNotIn('NEVER_COPY_THIS', ''.join(p.read_text() for p in packet.rglob('*') if p.is_file()))
        print('Corrected producer same-fixture handoff check: PASS (all files indexed inside packet)')

    def test_case_input_selection_does_not_add_other_case(self):
        packet = self.prepare('unit-r97', 'r97')
        self.assertEqual({p.name for p in (packet / 'originals').iterdir()}, {'8046-source.html'})
        self.assertEqual({p.name for p in (packet / 'derived').iterdir()}, {'8046-source.utf8.txt'})

    def test_existing_role_is_never_overwritten(self):
        packet = self.prepare()
        before = (packet / 'INPUTS.json').read_bytes()
        with self.assertRaises(FileExistsError):
            self.prepare()
        self.assertEqual(before, (packet / 'INPUTS.json').read_bytes())

    def test_launcher_environment_matches_successful_accepted_control(self):
        runner_spec = importlib.util.spec_from_file_location('rs13_runner_test', BASE / 'runner.py')
        runner = importlib.util.module_from_spec(runner_spec)
        runner_spec.loader.exec_module(runner)
        home = producer.SCRATCH / 'synthetic-fresh-home'
        actual, source_sha = runner.accepted_environment(home)
        control = json.loads((BASE / 'invocations/rs11-control-1.json').read_text())
        expected = dict(control['env'], CLAUDE_CONFIG_DIR=str(home))
        self.assertEqual(actual, expected)
        self.assertEqual(source_sha, control['accepted_env_source_sha256'])
        private = producer.SCRATCH / 'private/command-test'
        output = producer.SCRATCH / 'synthetic-output'
        command, launcher_sha = runner.accepted_command(private, output, 'synthetic prompt')
        reference = json.loads((BASE.parent / 'rs11/evidence/claude-b-full-images-invocation.json').read_text())['command']
        reference[reference.index('--settings')+1] = str(private / 'claude-final-settings.json')
        reference[reference.index('--mcp-config')+1] = str(private / 'empty-mcp.json')
        reference[reference.index('--add-dir')+1] = str(output)
        reference[-1] = 'synthetic prompt'
        self.assertEqual(command, reference)
        self.assertEqual(launcher_sha, control['accepted_launcher_sha256'])


    def test_stop_prevents_new_role_creation(self):
        (producer.SCRATCH / 'private/STOP.json').write_text('{"reason":"synthetic stop"}')
        with self.assertRaisesRegex(RuntimeError, 'STOP'):
            self.prepare()
        self.assertFalse((producer.SCRATCH / 'roles/unit-h0').exists())


if __name__ == '__main__':
    unittest.main()
