"""只驗收集器的失敗處理與寫入邊界；mock 不是外網或財報證據。"""
import base64
import contextlib
import io
import json
from pathlib import Path
import subprocess
import tempfile
import unittest

import collect

SEED = dict(id='financial-3231-2026Q3', code='3231', group='financial', period='2026Q3',
            url='https://mopsov.twse.com.tw/server-java/t164sb01?CO_ID=3231', dump='json')


def response(rc=0, stderr=b'', **value):
    return subprocess.CompletedProcess([], rc, json.dumps(value).encode(), stderr)


class CollectionTests(unittest.TestCase):
    def setUp(self):
        (collect.ROOT / '.tmp' / 'rs32').mkdir(parents=True, exist_ok=True)
        self.tmp = tempfile.TemporaryDirectory(prefix='collector-', dir=collect.ROOT / '.tmp' / 'rs32')
        self.addCleanup(self.tmp.cleanup)
        self.output = Path(self.tmp.name) / 'fresh'

    def run_collect(self, runner):
        with contextlib.redirect_stdout(io.StringIO()):
            rc = collect.collect([SEED], self.output, runner=runner)
        return rc, json.loads((self.output / 'receipt.json').read_text())

    def test_timeout_retries_once_and_retains_both_originals(self):
        calls = []
        def runner(command, **kwargs):
            calls.append(command)
            if len(calls) == 1:
                raise subprocess.TimeoutExpired(command, 90, output=b'partial', stderr=b'timed out')
            return response(status=200, html='<html>review required</html>')
        rc, receipt = self.run_collect(runner)
        self.assertEqual(rc, 0)
        self.assertEqual(len(calls), 2)
        self.assertNotIn('--wait', calls[0])
        self.assertEqual(calls[1][-3:-1], ['--wait', 'domcontentloaded'])
        self.assertEqual((self.output / 'financial-3231-2026Q3-1.json').read_bytes(), b'partial')
        self.assertEqual(receipt['entries'][1]['status'], 'transport-ok-unreviewed')
        self.assertIsNone(receipt['entries'][1]['observedAt'])

    def test_readiness_timeout_with_zero_exit_retries_then_fails(self):
        calls = []
        def runner(command, **kwargs):
            calls.append(command)
            return response(stderr=b'readiness timeout', status=200, html='partial shell')
        rc, receipt = self.run_collect(runner)
        self.assertEqual(rc, 2)
        self.assertEqual(len(calls), 2)
        self.assertTrue(all(x['timedOut'] for x in receipt['entries']))

    def test_forbidden_url_or_output_fails_before_network_or_write(self):
        for url in ('http://mops.twse.com.tw/', 'https://u:p@mops.twse.com.tw/',
                    'https://mops.twse.com.tw/?token=example', 'https://example.com/'):
            with self.assertRaises(ValueError):
                collect.validate_seed(dict(SEED, url=url))
        with self.assertRaises(ValueError):
            collect.collect([SEED], Path('/tmp/rs32-outside'), runner=lambda *a, **k: self.fail('network called'))
        self.assertFalse(self.output.exists())

    def test_existing_destination_is_never_overwritten(self):
        self.output.mkdir()
        sentinel = self.output / 'original.txt'
        sentinel.write_text('retain')
        with self.assertRaises(FileExistsError):
            collect.collect([SEED], self.output, runner=lambda *a, **k: self.fail('network called'))
        self.assertEqual(sentinel.read_text(), 'retain')

    def test_http_error_empty_and_invalid_wrapper_are_not_transport_success(self):
        for raw in (b'{}', b'not-json', b'{"status":403,"html":"denied"}',
                    b'{"status":200,"html":""}', b'{"status":200,"body_base64":"?"}'):
            self.assertNotEqual(collect.transport_status(0, raw)[0], 'transport-ok-unreviewed')
        self.assertEqual(collect.transport_status(22, b'{}')[0], 'fetch-failed')

    def test_http_failure_keeps_real_status_for_retry_decision(self):
        raw = b'{"status":502,"html":"Unreachable Server"}'
        self.assertEqual(collect.transport_status(22, raw), ('fetch-failed', 502))

    def test_gateway_error_retries_once_with_default_wait(self):
        calls = []
        def runner(command, **kwargs):
            calls.append(command)
            return response(rc=22, status=502, html='Unreachable Server')
        rc, receipt = self.run_collect(runner)
        self.assertEqual(rc, 2)
        self.assertEqual(len(calls), 2)
        self.assertTrue(all('--wait' not in command for command in calls))
        self.assertTrue(all(x['httpStatus'] == 502 for x in receipt['entries']))
        self.assertEqual(receipt['entries'][0]['retryReason'], 'http-502')

    def test_permanent_http_error_does_not_retry(self):
        calls = []
        def runner(command, **kwargs):
            calls.append(command)
            return response(rc=22, status=403, html='denied')
        rc, receipt = self.run_collect(runner)
        self.assertEqual(rc, 2)
        self.assertEqual(len(calls), 1)
        self.assertEqual(receipt['entries'][0]['httpStatus'], 403)

    def test_raw_download_and_rendered_html_hashes_remain_distinct(self):
        raw = b'%PDF-public-report'
        rc, receipt = self.run_collect(lambda *a, **k: response(status=200, body_base64=base64.b64encode(raw).decode()))
        self.assertEqual(rc, 0)
        entry = receipt['entries'][0]
        self.assertEqual((self.output / entry['rawBodyPath']).read_bytes(), raw)
        self.assertEqual(entry['rawBodySha256'], collect.digest(raw))
        self.assertNotEqual(entry['wrapperSha256'], entry['rawBodySha256'])
        self.assertNotIn('renderedHtmlSha256', entry)


if __name__ == '__main__':
    unittest.main()
