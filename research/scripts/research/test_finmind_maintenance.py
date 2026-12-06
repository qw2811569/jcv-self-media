#!/usr/bin/env python3
"""RS-74：P5 手動 FinMind 抓取避開週日 00:00–07:00（Asia/Taipei）維護窗。

全部離線：假時鐘、假 HTTP handler（urllib 的 https_open，redirect／錯誤處理仍走標準庫）、
假 sleep、repo 內被忽略的 `.tmp` 沙箱。會在 import 時建目錄或讀設定的腳本先逐 byte 複製進沙箱；
假 env 只放字串 ``fake``。不讀任何真的憑證、不出網、不寫進 corpus。
"""

from __future__ import annotations

# 最外層先封 DNS 與 socket（載入任何候選模組之前）：見 netseal.py。嘗試即丟 BaseException 並永久記錄；
# 載入期間的嘗試記進 LOAD_ATTEMPTS，由 LoadPhaseCheck 判，不會被測例初始化清掉。
import sys as _sys
from pathlib import Path as _Path

_sys.path.insert(0, str(_Path(__file__).resolve().parent))
import netseal  # noqa: E402

netseal.seal()
NetworkAttempt = netseal.NetworkAttempt
NETWORK_ATTEMPTS = netseal.ATTEMPTS
import socket as _socket  # noqa: E402

import contextlib
import datetime as dt
import email.message
import hashlib
import importlib.util
import io
import json
import os
from pathlib import Path
import runpy
import shutil
import sys
import tempfile
import unittest
from unittest import mock
import http.client
import urllib.error
import urllib.request
import urllib.response

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[2]
sys.path.insert(0, str(HERE))
with netseal.load_phase():
    import finmind_window  # noqa: E402
    import run_finmind_guarded  # noqa: E402

TMP = REPO / ".tmp"
TMP.mkdir(exist_ok=True)
WAFER = REPO / "stock-reports/2026-07-19-wafer-silicon-sector/corpus"
P6862 = REPO / "stock-reports/2026-08-09-6862-ai-server-power-inductor-analysis/corpus/pipeline/fetch_finmind_6862.py"
WAVE = REPO / "stock-reports/2026-09-15-wave-candidates/corpus"
COLLECT = WAVE / "market-wide/pipeline/collect-market.py"
RS35_PATH = REPO / "research/docs/imap/rotation/pools/fetch_adjusted.py"
# 逐 byte 收錄、仍可直接出網的波段 P5 抓取腳本：只能經 run_finmind_guarded.py 防護（PR #121 待決）。
WAVE_PINNED = [
    "corpus/market-wide/pipeline/collect-market.py",
    "corpus/evidence-closure/fetch-market.py",
    "corpus/market-wide/q4-selection-20260917/fetch-comparison-flow.py",
    "corpus/market-wide/q4-selection-20260917/proof-extension/fetch-prices.py",
    "corpus/sep-dec-outlook/refresh-market.py",
]

TPE = finmind_window.TAIPEI
SAT_235958 = dt.datetime(2026, 12, 5, 23, 59, 58, tzinfo=TPE)
SAT_235959 = dt.datetime(2026, 12, 5, 23, 59, 59, tzinfo=TPE)
SUN_0000 = dt.datetime(2026, 12, 6, 0, 0, 0, tzinfo=TPE)
SUN_000001 = dt.datetime(2026, 12, 6, 0, 0, 1, tzinfo=TPE)
SUN_0659 = dt.datetime(2026, 12, 6, 6, 59, 59, tzinfo=TPE)
SUN_0700 = dt.datetime(2026, 12, 6, 7, 0, 0, tzinfo=TPE)
FRI_0300 = dt.datetime(2026, 12, 4, 3, 0, 0, tzinfo=TPE)
FINMIND = "https://api.finmindtrade.com/api/v4/data?dataset=TaiwanStockPrice"


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


class World:
    """假時鐘＋假 HTTPS。每個回應可指定「回來時」的時間；sleep 會推進時間。"""

    def __init__(self, now):
        self.now = now
        self.script = []
        self.urls = []
        self.sleeps = []

    def clock(self):
        return self.now

    def sleep(self, seconds):
        self.sleeps.append(seconds)
        self.now += dt.timedelta(seconds=seconds)

    def reply(self, code=200, body=None, at=None, headers=None):
        self.script.append((code, body, at, headers or {}))
        return self

    def https_open(self, handler, req):
        self.urls.append(req.full_url)
        code, body, at, headers = self.script.pop(0) if self.script else (200, None, None, {})
        if callable(body) and not isinstance(body, type):
            body = body()
        if isinstance(body, ReadFails):
            # 回應頭已交回；讀本文時才失敗，失敗當下時間改為 body.at。
            message = email.message.Message()
            response = BrokenBody(body, self, message, req.full_url, code)
            response.msg = "OK"
            return response
        if at is not None:
            self.now = at
        if isinstance(body, BaseException):
            raise body
        if body is None:
            body = {"msg": "success", "status": 200, "data": [{"date": "2026-12-04", "x": 1}]}
        raw = body if isinstance(body, bytes) else json.dumps(body).encode("utf-8")
        message = email.message.Message()
        for key, value in headers.items():
            message[key] = value
        response = urllib.response.addinfourl(io.BytesIO(raw), message, req.full_url, code)
        response.msg = "OK" if code < 300 else "ERR"
        return response

    @contextlib.contextmanager
    def active(self, *clock_targets):
        with contextlib.ExitStack() as stack:
            stack.enter_context(mock.patch.object(urllib.request.HTTPSHandler, "https_open",
                                                  lambda handler, req: self.https_open(handler, req)))
            stack.enter_context(mock.patch.object(urllib.request.HTTPHandler, "http_open",
                                                  lambda handler, req: self.https_open(handler, req)))
            stack.enter_context(mock.patch.object(finmind_window, "taipei_now", self.clock))
            for target in clock_targets:
                stack.enter_context(mock.patch.object(target, "taipei_now", self.clock))
            yield self

    def finmind_urls(self):
        return [url for url in self.urls if "finmindtrade.com" in url]


class ReadFails:
    def __init__(self, at):
        self.at = at


class BrokenBody(urllib.response.addinfourl):
    def __init__(self, spec, world, headers, url, code):
        super().__init__(io.BytesIO(b""), headers, url, code)
        self.spec, self.world = spec, world

    def read(self, *args):
        self.world.now = self.spec.at
        raise http.client.IncompleteRead(b"{", 100)


SealedCase = netseal.SealedCase


class LoadPhase(netseal.LoadPhaseCheck, SealedCase):
    """載入期間有任何 DNS／socket 嘗試，這一項就失敗。"""


def load(path: Path, name: str):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def assert_transport_clean(case):
    case.assertIs(urllib.request.OpenerDirector.open, ORIGINAL_OPEN)
    case.assertIs(sys.modules["time"].sleep, ORIGINAL_SLEEP)


ORIGINAL_OPEN = urllib.request.OpenerDirector.open
ORIGINAL_SLEEP = sys.modules["time"].sleep


class Window(SealedCase):
    def test_boundaries_in_taipei(self):
        expected = {SAT_235959: None, SUN_0000: "2026-12-06T07:00:00+08:00", SUN_0659: "2026-12-06T07:00:00+08:00",
                    SUN_0700: None, FRI_0300: None}
        for now, want in expected.items():
            until = finmind_window.maintenance_until(now)
            self.assertEqual(until.isoformat() if until else None, want, now.isoformat())
        self.assertIsNotNone(finmind_window.maintenance_until(dt.datetime(2026, 12, 5, 16, 0, tzinfo=dt.timezone.utc)))
        with self.assertRaises(ValueError):
            finmind_window.maintenance_until(dt.datetime(2026, 12, 6, 3, 0))


class GuardTransport(SealedCase):
    def test_blocks_first_request_and_passes_other_hosts(self):
        world = World(SUN_0000)
        with world.active(), finmind_window.Guard(stream=io.StringIO()):
            urllib.request.urlopen("https://opendata.tdcc.com.tw/getOD.ashx?id=1-5").read()
            with self.assertRaises(finmind_window.FinMindMaintenance) as caught:
                urllib.request.urlopen(FINMIND)
        self.assertEqual(caught.exception.code, 75)
        self.assertIn("2026-12-06 07:00", str(caught.exception))
        self.assertEqual(world.finmind_urls(), [])
        assert_transport_clean(self)

    def test_redirect_followed_inside_one_call_is_rechecked(self):
        # 週六 23:59:59 送出，302 回來時已入窗：標準庫的自動跟送也不能送。
        world = World(SAT_235959).reply(302, b"", at=SUN_0000, headers={"Location": FINMIND + "&again=1"})
        with world.active(), finmind_window.Guard(stream=io.StringIO()), \
                self.assertRaises(finmind_window.FinMindMaintenance):
            urllib.request.urlopen(FINMIND)
        self.assertEqual(len(world.finmind_urls()), 1)

    def test_failure_returned_inside_window_is_maintenance(self):
        world = World(SAT_235959).reply(503, b"busy", at=SUN_000001)
        with world.active(), finmind_window.Guard(stream=io.StringIO()), \
                self.assertRaises(finmind_window.FinMindMaintenance) as caught:
            urllib.request.urlopen(FINMIND)
        self.assertIsNone(caught.exception.__cause__)
        self.assertTrue(caught.exception.__suppress_context__)

    def test_redirect_to_trailing_dot_host_is_rechecked(self):
        world = World(SAT_235959).reply(302, b"", at=SUN_0000,
                                        headers={"Location": "https://api.finmindtrade.com./api/v4/data?x=1"})
        with world.active(), finmind_window.Guard(stream=io.StringIO()), \
                self.assertRaises(finmind_window.FinMindMaintenance):
            urllib.request.urlopen(FINMIND)
        self.assertEqual(len(world.urls), 1)
        for url in ("https://api.finmindtrade.com./x", "https://API.FinMindTrade.com/x"):
            self.assertTrue(finmind_window.is_finmind(url), url)
        for url in ("https://api.finmindtrade.com.evil.example/x", "https://notapi.finmindtrade.com/x",
                    "https://finmind.github.io/x", "https://www.twse.com.tw/x"):
            self.assertFalse(finmind_window.is_finmind(url), url)

    def test_body_read_failure_after_window_starts(self):
        world = World(SAT_235959).reply(200, lambda: ReadFails(SUN_000001))
        with world.active(), finmind_window.Guard(stream=io.StringIO()):
            response = urllib.request.urlopen(FINMIND)
            with self.assertRaises(finmind_window.FinMindMaintenance):
                response.read()
        world = World(SAT_235958).reply(200, lambda: ReadFails(SAT_235959))
        with world.active(), finmind_window.Guard(stream=io.StringIO()):
            response = urllib.request.urlopen(FINMIND)
            with self.assertRaises(http.client.IncompleteRead):  # 窗外讀失敗保留原錯誤
                response.read()

    def test_quota_has_its_own_success_shape(self):
        quota = "https://api.web.finmindtrade.com/v2/user_info"
        ok_quota = {"status": 200, "user_count": 73, "api_request_limit": 6000}
        world = World(SAT_235959).reply(200, ok_quota, at=SUN_000001)
        with world.active(), finmind_window.Guard(stream=io.StringIO()):
            self.assertEqual(json.loads(urllib.request.urlopen(quota).read()), ok_quota)  # 不要求 data
        failed = {"status": 503, "msg": "maintain", "user_count": 73, "api_request_limit": 6000}
        world = World(SAT_235959).reply(200, failed, at=SUN_000001)
        with world.active(), finmind_window.Guard(stream=io.StringIO()), \
                self.assertRaises(finmind_window.FinMindMaintenance):
            urllib.request.urlopen(quota).read()
        world = World(FRI_0300).reply(200, failed)
        with world.active(), finmind_window.Guard(stream=io.StringIO()):
            self.assertEqual(json.loads(urllib.request.urlopen(quota).read()), failed)  # 窗外原樣

    def test_quota_failure_crossing_window_does_not_overwrite_receipt(self):
        # 合成腳本，照 refresh-market.py:18–24 的順序：讀 quota → 寫 quota-fetch-start.json → assert。
        with tempfile.TemporaryDirectory(dir=TMP) as folder:
            box = Path(folder)
            (box / "quota-fetch-start.json").write_text('{"status": 200, "user_count": 1, "api_request_limit": 6000}')
            script = box / "quota_like.py"
            script.write_text(
                "import json, urllib.request\nfrom pathlib import Path\nROOT = Path(__file__).parent\n"
                "with urllib.request.urlopen('https://api.web.finmindtrade.com/v2/user_info', timeout=40) as r:\n"
                "    quota = json.loads(r.read())\n"
                "safe = {k: quota[k] for k in ['status', 'user_count', 'api_request_limit']}\n"
                "(ROOT / 'quota-fetch-start.json').write_text(json.dumps(safe))\n"
                "assert safe['status'] == 200\n")
            before = (box / "quota-fetch-start.json").read_bytes()
            world = World(SAT_235959).reply(200, {"status": 503, "user_count": 73, "api_request_limit": 6000},
                                            at=SUN_000001)
            with world.active(), contextlib.redirect_stderr(io.StringIO()):
                code = run_finmind_guarded.main(["run", str(script)])
            self.assertEqual(code, 75)
            self.assertEqual((box / "quota-fetch-start.json").read_bytes(), before)

    def test_caller_read_limit_reaches_transport(self):
        reads = []

        class Counting(urllib.response.addinfourl):
            def read(self, amt=None):
                reads.append(amt)
                return self.fp.read() if amt is None else self.fp.read(amt)

        body = json.dumps({"status": 200, "data": [{"x": 1}]}).encode()

        def opener(handler, req):
            response = Counting(io.BytesIO(body), email.message.Message(), req.full_url, 200)
            response.msg = "OK"
            return response

        # 本例只驗 read(5) 原樣到 transport，不驗維護窗：注入窗外（週五 03:00 台北）假時鐘，不受 CI 執行時間影響。
        self.assertIsNone(finmind_window.maintenance_until(FRI_0300))
        with mock.patch.object(urllib.request.HTTPSHandler, "https_open", opener), \
                finmind_window.Guard(clock=lambda: FRI_0300, stream=io.StringIO()):
            response = urllib.request.urlopen(FINMIND)
            head = response.read(5)
            rest = response.read()
        self.assertEqual(reads[0], 5)
        self.assertEqual(head + rest, body)

    def test_payload_kinds_are_distinct(self):
        self.assertEqual(finmind_window.classify_payload({"status": 200, "data": [{"x": 1}]}), "success")
        self.assertEqual(finmind_window.classify_payload({"status": 200, "data": []}), "empty_success")
        self.assertEqual(finmind_window.classify_payload({"status": 200, "msg": "success"}), "missing_data")
        self.assertEqual(finmind_window.classify_payload({"status": 503, "data": []}), "api_failure")
        self.assertEqual(finmind_window.classify_body(b"<html>"), "malformed")

    def test_window_body_classification(self):
        # 窗內回來的 API 失敗狀態、缺 data 都報維護中；成功空陣列照常交回；窗外一律原樣交回。
        for body in ({"status": 503, "msg": "maintain", "data": []}, {"status": 200, "msg": "success"}):
            world = World(SAT_235959).reply(200, body, at=SUN_000001)
            with world.active(), finmind_window.Guard(stream=io.StringIO()), \
                    self.assertRaises(finmind_window.FinMindMaintenance):
                json.load(urllib.request.urlopen(FINMIND))
            world = World(FRI_0300).reply(200, body)
            with world.active(), finmind_window.Guard(stream=io.StringIO()):
                self.assertEqual(json.load(urllib.request.urlopen(FINMIND)), body)
        world = World(SAT_235959).reply(200, {"status": 200, "data": []}, at=SUN_000001)
        with world.active(), finmind_window.Guard(stream=io.StringIO()):
            self.assertEqual(json.load(urllib.request.urlopen(FINMIND)), {"status": 200, "data": []})

    def test_network_is_sealed(self):
        record = []
        with netseal.expected_attempts(record):
            with self.assertRaises(NetworkAttempt):
                _socket.getaddrinfo("api.finmindtrade.com", 443)
            with self.assertRaises(NetworkAttempt):
                _socket.create_connection(("127.0.0.1", 9))
            with self.assertRaises(NetworkAttempt):  # 受測程式的 except Exception 吞不掉
                try:
                    _socket.socket().connect(("127.0.0.1", 9))
                except Exception:
                    self.fail("NetworkAttempt 不該被 except Exception 接住")
        self.assertEqual(len(record), 3)  # 就算被吞，也記在案

    def test_swallowed_attempt_while_loading_fails_the_suite(self):
        # 可控合成：乾淨子程序裡把底層 _socket 換成記錄器，封條後「載入」一個會自己吞掉例外的候選，
        # 再跑一套只有正常測例的 suite：整套必須失敗，底層一次都沒被叫到。對照組不出網則整套通過。
        probe = (
            "import json, sys, unittest, _socket\n"
            "calls = []\n"
            "_socket.getaddrinfo = lambda *a, **k: calls.append(a) or []\n"
            f"sys.path.insert(0, {str(HERE)!r})\n"
            "import netseal\n"
            "netseal.seal()\n"
            "with netseal.load_phase():\n"
            "    import socket\n"
            "    if sys.argv[1] == 'leak':\n"
            "        try:\n"
            "            socket.getaddrinfo('api.finmindtrade.com', 443)\n"
            "        except BaseException:\n"
            "            pass\n"
            "class Normal(netseal.SealedCase):\n"
            "    def test_ok(self):\n"
            "        pass\n"
            "class Load(netseal.LoadPhaseCheck, netseal.SealedCase):\n"
            "    pass\n"
            "suite = unittest.TestSuite()\n"
            "for case in (Normal, Load):\n"
            "    suite.addTests(unittest.defaultTestLoader.loadTestsFromTestCase(case))\n"
            "result = unittest.TextTestRunner(stream=open('/dev/null', 'w')).run(suite)\n"
            "print(json.dumps({'ok': result.wasSuccessful(), 'underlying': len(calls),\n"
            "                  'load_attempts': len(netseal.LOAD_ATTEMPTS)}))\n"
        )
        import subprocess
        outcomes = {}
        for mode in ("leak", "clean"):
            done = subprocess.run([sys.executable, "-c", probe, mode], capture_output=True, text=True,
                                  env={"PATH": os.environ.get("PATH", ""), "PYTHONDONTWRITEBYTECODE": "1"},
                                  timeout=60)
            self.assertEqual(done.returncode, 0, done.stderr[-400:])
            outcomes[mode] = json.loads(done.stdout.strip().splitlines()[-1])
        self.assertEqual(outcomes["leak"], {"ok": False, "underlying": 0, "load_attempts": 1})
        self.assertEqual(outcomes["clean"], {"ok": True, "underlying": 0, "load_attempts": 0})

    def test_failure_outside_window_keeps_original_error(self):
        for now in (SAT_235958, SUN_0700, FRI_0300):
            world = World(now).reply(503, b"busy")
            with world.active(), finmind_window.Guard(stream=io.StringIO()), \
                    self.assertRaises(urllib.error.HTTPError):
                urllib.request.urlopen(FINMIND)
        assert_transport_clean(self)


class Fetch6862(SealedCase):
    @classmethod
    def setUpClass(cls):
        cls.mod = load(P6862, "rs74_fetch_finmind_6862")  # import 時不讀憑證、不出網、不建目錄

    def fetch(self, world, attempts=5):
        with world.active(), mock.patch.object(self.mod.time, "sleep", world.sleep), \
                finmind_window.Guard(announce=False):
            return self.mod.fetch("TaiwanStockPrice", "6862", "2024-01-01", attempts=attempts)

    def test_first_attempt_blocked(self):
        for now in (SUN_0000, SUN_0659):
            world = World(now)
            with self.assertRaises(finmind_window.FinMindMaintenance) as caught:
                self.fetch(world)
            self.assertEqual(world.urls, [])
            self.assertIn("第 1 次", str(caught.exception))

    def test_retry_after_wait_crossing_window_blocked(self):
        world = World(SAT_235958).reply(200, {"status": 402, "msg": "busy"})
        with self.assertRaises(finmind_window.FinMindMaintenance) as caught:
            self.fetch(world)  # 第 1 次失敗後睡 4 秒，第 2 次已在週日
        self.assertEqual(len(world.urls), 1)
        self.assertEqual(world.sleeps, [4])
        self.assertIn("第 2 次", str(caught.exception))

    def test_last_attempt_failing_inside_window_is_not_red(self):
        world = World(SAT_235959).reply(200, {"status": 402, "msg": "busy"}, at=SUN_000001)
        with self.assertRaises(finmind_window.FinMindMaintenance) as caught:
            self.fetch(world, attempts=1)
        self.assertNotIsInstance(caught.exception, RuntimeError)
        self.assertIn("維護窗", str(caught.exception))
        world = World(SAT_235959).reply(503, b"busy", at=SUN_000001)
        with self.assertRaises(finmind_window.FinMindMaintenance):
            self.fetch(world, attempts=1)

    def test_outside_window_original_retry_limit_and_error(self):
        world = World(FRI_0300)
        for _ in range(5):
            world.reply(503, b"busy")
        with self.assertRaises(RuntimeError) as caught:
            self.fetch(world)
        self.assertIn("giving up after 5 attempts", str(caught.exception))
        self.assertEqual(world.sleeps, [4, 8, 12, 16, 20])

    def run_main(self, world, root, specs):
        err = self.last_err = io.StringIO()
        with world.active(), mock.patch.multiple(self.mod, ROOT=root, RAW=root / "raw", MANIFEST_PATH=root / "lock.json",
                                                 RAW_INPUTS=specs), \
                mock.patch.object(self.mod.time, "sleep", world.sleep), contextlib.redirect_stderr(err), \
                contextlib.redirect_stdout(io.StringIO()):
            code = self.mod.main(["fetch_finmind_6862.py"])
        return code, err.getvalue()

    def specs(self):
        return [
            {"path": "raw/6862_price.json", "dataset": "TaiwanStockPrice", "data_id": "6862", "start_date": "2024-01-01"},
            {"path": "raw/6862_per.json", "dataset": "TaiwanStockPER", "data_id": "6862", "start_date": "2024-01-01"},
            {"path": "raw/6862_tdcc_holding.json", "provider": "TDCC", "dataset": "x", "data_id": "6862"},
        ]

    def seed(self, root, specs):
        """舊快照與相配的舊 lock（假資料）。"""
        (root / "raw").mkdir(exist_ok=True)
        for spec in specs:
            (root / spec["path"]).write_text(json.dumps({"status": 200, "data": [{"date": "2026-11-27", "old": 1}]}) + "\n")
        with mock.patch.multiple(self.mod, ROOT=root, RAW=root / "raw", MANIFEST_PATH=root / "lock.json",
                                 RAW_INPUTS=specs), contextlib.redirect_stdout(io.StringIO()):
            self.mod.write_manifest()

    def assert_paired(self, root):
        lock = json.loads((root / "lock.json").read_text())
        for entry in lock["files"]:
            self.assertEqual(sha256(root / entry["path"]), entry["sha256"], entry["path"])
        self.assertEqual(list(root.rglob("*.rs74-*")), [])

    def specs(self):
        return [
            {"path": "raw/6862_price.json", "dataset": "TaiwanStockPrice", "data_id": "6862", "start_date": "2024-01-01",
             "consumers": []},
            {"path": "raw/6862_per.json", "dataset": "TaiwanStockPER", "data_id": "6862", "start_date": "2024-01-01",
             "consumers": []},
            {"path": "raw/6862_tdcc_holding.json", "provider": "TDCC", "dataset": "x", "data_id": "6862",
             "start_date": "latest-week-only", "consumers": []},
        ]

    TDCC_CSV = b"date,code,level,holders,shares,pct\n20261204,6862,1,10,100,1.0\n"

    def test_main_crossing_window_keeps_tdcc_and_pairs_lock(self):
        # 第一份 FinMind 週六 23:59:58 成功，sleep 1.2 秒後第二份已入窗：不送第二份；TDCC 照抓；
        # 寫入已抓到的兩份，lock 依磁碟重算、與快照配對；沒更新的那份明列並回 75。
        with tempfile.TemporaryDirectory(dir=TMP) as folder:
            root = Path(folder)
            specs = self.specs()
            self.seed(root, specs)
            old_per = (root / "raw/6862_per.json").read_bytes()
            world = World(SAT_235958).reply(200, {"msg": "success", "status": 200, "data": [{"date": "2026-12-04"}]},
                                            at=SAT_235959)
            world.reply(200, self.TDCC_CSV)
            code, err = self.run_main(world, root, specs)
            self.assertEqual(code, 75)
            self.assertEqual(len(world.finmind_urls()), 1)
            self.assertTrue(any("tdcc" in url for url in world.urls))
            self.assertIn("2026-12-04", (root / "raw/6862_price.json").read_text())
            self.assertIn("6862", (root / "raw/6862_tdcc_holding.json").read_text())
            self.assertEqual((root / "raw/6862_per.json").read_bytes(), old_per)
            self.assertIn("raw/6862_per.json", err)
            self.assertIn("維護中", err)
            self.assert_paired(root)
            assert_transport_clean(self)

    def test_commit_failure_rolls_back_to_old_pair(self):
        with tempfile.TemporaryDirectory(dir=TMP) as folder:
            root = Path(folder)
            specs = self.specs()
            self.seed(root, specs)
            before = {path: path.read_bytes() for path in root.rglob("*.json")}
            world = World(FRI_0300).reply().reply().reply(200, self.TDCC_CSV)
            real_replace, calls = os.replace, []

            def flaky(src, dst):
                calls.append(dst)
                if len(calls) == 2:
                    raise OSError("disk full (fake)")
                return real_replace(src, dst)

            with mock.patch.object(self.mod.os, "replace", flaky), self.assertRaises(OSError):
                self.run_main(world, root, specs)
            self.assertEqual({path: path.read_bytes() for path in root.rglob("*.json")}, before)
            self.assert_paired(root)

    def test_replace_and_restore_both_fail_keep_rescue_files_and_rerun_refuses(self):
        with tempfile.TemporaryDirectory(dir=TMP) as folder:
            root = Path(folder)
            specs = self.specs()
            self.seed(root, specs)
            before = {path: path.read_bytes() for path in root.rglob("*.json")}
            real_replace, real_copy, calls = os.replace, shutil.copy2, []

            def flaky_replace(src, dst):
                calls.append(dst)
                if len(calls) == 2:
                    raise OSError("disk full (fake)")
                return real_replace(src, dst)

            def flaky_copy(src, dst, *args, **kwargs):
                if str(src).endswith(".rs74-bak"):
                    raise OSError("restore failed (fake)")
                return real_copy(src, dst, *args, **kwargs)

            err = io.StringIO()
            world = World(FRI_0300).reply().reply().reply(200, self.TDCC_CSV)
            with mock.patch.object(self.mod.os, "replace", flaky_replace), \
                    mock.patch.object(self.mod.shutil, "copy2", flaky_copy), \
                    contextlib.redirect_stderr(err), self.assertRaises(OSError):
                self.run_main(world, root, specs)
            first = root / specs[0]["path"]
            backup = first.with_name(first.name + ".rs74-bak")
            self.assertEqual(backup.read_bytes(), before[first])  # 唯一的舊內容還在
            self.assertIn(f"mv {backup} {first}", self.last_err.getvalue())  # 需要還原的那一份有列出
            # 重跑：發現救援檔就拒跑，不覆寫備份。
            world = World(FRI_0300).reply().reply().reply(200, self.TDCC_CSV)
            with self.assertRaises(RuntimeError) as caught:
                self.run_main(world, root, specs)
            self.assertIn("救援檔", str(caught.exception))
            self.assertEqual(backup.read_bytes(), before[first])

    def test_replace_restore_and_cleanup_all_fail_keep_first_error_and_rescue_list(self):
        # 替換第 2 份失敗 → 回復第 1 份也失敗 → 清暫存也失敗：首錯照拋，對照清單完整，備份內容是舊的，重跑拒絕。
        with tempfile.TemporaryDirectory(dir=TMP) as folder:
            root = Path(folder)
            specs = self.specs()
            self.seed(root, specs)
            before = {path: path.read_bytes() for path in root.rglob("*.json")}
            real_replace, real_copy, real_unlink, calls = os.replace, shutil.copy2, Path.unlink, []

            class DiskFull(OSError):
                pass

            def flaky_replace(src, dst):
                calls.append(dst)
                if len(calls) == 2:
                    raise DiskFull("disk full (fake)")
                return real_replace(src, dst)

            def flaky_copy(src, dst, *args, **kwargs):
                if str(src).endswith(".rs74-bak"):
                    raise OSError("restore failed (fake)")
                return real_copy(src, dst, *args, **kwargs)

            def flaky_unlink(path, missing_ok=False):
                if path.name.endswith(".rs74-new"):
                    raise PermissionError("cleanup failed (fake)")
                return real_unlink(path, missing_ok=missing_ok)

            world = World(FRI_0300).reply().reply().reply(200, self.TDCC_CSV)
            with mock.patch.object(self.mod.os, "replace", flaky_replace), \
                    mock.patch.object(self.mod.shutil, "copy2", flaky_copy), \
                    mock.patch.object(Path, "unlink", flaky_unlink), \
                    self.assertRaises(DiskFull):  # 不是清理時的 PermissionError
                self.run_main(world, root, specs)
            err = self.last_err.getvalue()
            first = root / specs[0]["path"]
            for spec in specs:
                target = root / spec["path"]
                backup = target.with_name(target.name + ".rs74-bak")
                self.assertIn(f"mv {backup} {target}", err)  # 每份都有目標與備份對照
                self.assertEqual(backup.read_bytes(), before[target])
            lock = root / "lock.json"
            self.assertIn(f"mv {lock.with_name('lock.json.rs74-bak')} {lock}", err)
            self.assertIn("未還原", err)
            self.assertIn("清理也失敗", err)
            self.assertNotEqual(first.read_bytes(), before[first])  # 第 1 份確實已被換掉、未能回復
            world = World(FRI_0300).reply().reply().reply(200, self.TDCC_CSV)
            with self.assertRaises(RuntimeError) as caught:
                self.run_main(world, root, specs)
            self.assertIn("救援檔", str(caught.exception))
            for spec in specs:
                target = root / spec["path"]
                self.assertEqual(target.with_name(target.name + ".rs74-bak").read_bytes(), before[target])

    def test_manifest_mode_checks_inputs_and_never_truncates_lock(self):
        with tempfile.TemporaryDirectory(dir=TMP) as folder:
            root = Path(folder)
            specs = self.specs()
            self.seed(root, specs)
            old_lock = (root / "lock.json").read_bytes()
            patch = dict(ROOT=root, RAW=root / "raw", MANIFEST_PATH=root / "lock.json", RAW_INPUTS=specs)
            # 缺 data：拒絕，不記成零筆，lock 不動。
            (root / specs[1]["path"]).write_text('{"status": 200, "msg": "success"}\n')
            with mock.patch.multiple(self.mod, **patch), self.assertRaises(ValueError) as caught, \
                    contextlib.redirect_stdout(io.StringIO()):
                self.mod.main(["fetch_finmind_6862.py", "--manifest"])
            self.assertIn("缺 data", str(caught.exception))
            self.assertEqual((root / "lock.json").read_bytes(), old_lock)
            # 明確空陣列：照收，rows=0。
            (root / specs[1]["path"]).write_text('{"status": 200, "msg": "success", "data": []}\n')
            # 寫到一半失敗：舊 lock 原封不動，不留暫存。
            with mock.patch.multiple(self.mod, **patch), \
                    mock.patch.object(self.mod.os, "replace", side_effect=OSError("fake")), \
                    self.assertRaises(OSError), contextlib.redirect_stdout(io.StringIO()):
                self.mod.main(["fetch_finmind_6862.py", "--manifest"])
            self.assertEqual((root / "lock.json").read_bytes(), old_lock)
            self.assertEqual(list(root.rglob("*.rs74-*")), [])
            with mock.patch.multiple(self.mod, **patch), contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(self.mod.main(["fetch_finmind_6862.py", "--manifest"]), 0)
            rows = {e["path"]: e["rows"] for e in json.loads((root / "lock.json").read_text())["files"]}
            self.assertEqual(rows[specs[1]["path"]], 0)
            self.assert_paired(root)

    def test_main_outside_window_writes_all_including_tdcc(self):
        with tempfile.TemporaryDirectory(dir=TMP) as folder:
            root = Path(folder)
            world = World(SUN_0700).reply().reply().reply(200, self.TDCC_CSV)
            code, _ = self.run_main(world, root, self.specs())
            self.assertEqual(code, 0)
            for name in ("6862_price.json", "6862_per.json", "6862_tdcc_holding.json"):
                self.assertTrue((root / "raw" / name).exists(), name)
            self.assert_paired(root)

    def test_missing_data_is_not_an_empty_snapshot(self):
        world = World(FRI_0300).reply(200, {"status": 200, "msg": "success"})
        with self.assertRaises(RuntimeError) as caught:
            self.fetch(world, attempts=1)
        self.assertIn("no data list", str(caught.exception))
        world = World(FRI_0300).reply(200, {"status": 200, "msg": "success", "data": []})
        self.assertEqual(self.fetch(world, attempts=1)["data"], [])

    def test_body_read_failure_in_window_is_maintenance(self):
        world = World(SAT_235959).reply(200, lambda: ReadFails(SUN_000001))
        with self.assertRaises(finmind_window.FinMindMaintenance):
            self.fetch(world, attempts=1)

    def test_tdcc_is_not_gated_in_window(self):
        world = World(SUN_0000).reply(200, b"date,code,level,holders,shares,pct\n20261204,6862,1,10,100,1.0\n")
        with world.active(), finmind_window.Guard(announce=False):
            payload = self.mod.fetch_tdcc("6862")
        self.assertEqual(payload["status"], 200)
        self.assertEqual(len(world.urls), 1)


class GuardedRunner(SealedCase):
    """逐 byte 收錄的 collect-market.py：原件不改，經 run_finmind_guarded.py 執行。"""

    def setUp(self):
        super().setUp()
        self.box = Path(tempfile.mkdtemp(dir=TMP))
        (self.box / "pipeline").mkdir()
        self.script = self.box / "pipeline/collect-market.py"
        shutil.copy2(COLLECT, self.script)
        self.assertEqual(sha256(self.script), sha256(COLLECT))
        self.raw = self.box / "raw"
        self.cwd = os.getcwd()
        os.chdir(self.box)  # 沙箱沒有 .env.local；FINMIND_TOKEN 給假字串

    def tearDown(self):
        os.chdir(self.cwd)
        shutil.rmtree(self.box)

    def run_entry(self, world, argv, guarded=True):
        with world.active(), mock.patch.dict(os.environ, {"FINMIND_TOKEN": "fake"}), \
                mock.patch("time.sleep", world.sleep), contextlib.redirect_stdout(io.StringIO()), \
                contextlib.redirect_stderr(io.StringIO()) as err:
            if guarded:
                code = run_finmind_guarded.main(["run", str(self.script), *argv])
            else:
                saved = sys.argv
                sys.argv = [str(self.script), *argv]
                try:
                    runpy.run_path(str(self.script), run_name="__main__")
                    code = 0
                finally:
                    sys.argv = saved
        return code, err.getvalue()

    def probe_world(self, now):
        world = World(now)
        # user_info 在窗外成功，回來時已是週日 00:00；接著 8 支非 FinMind 官方來源照跑。
        world.reply(200, {"status": 200, "level": 3, "api_request_limit": 1}, at=SUN_0000)
        for _ in range(8):
            world.reply(200, b"[]")
        return world

    def test_quota_success_then_crossing_window_stops_before_data(self):
        world = self.probe_world(SAT_235959)
        code, err = self.run_entry(world, [])
        self.assertEqual(code, 75)
        self.assertIn("維護中", err)
        self.assertTrue((self.raw / "quota.json").exists())
        self.assertEqual(len(world.finmind_urls()), 1)  # 只有 user_info
        self.assertEqual(len(world.urls), 9)  # 非 FinMind 照原語意跑完
        self.assertFalse(list(self.raw.glob("calendar*")))
        self.assertFalse(list(self.raw.glob("*.error.json")))
        assert_transport_clean(self)

    def test_direct_run_of_pinned_original_still_reaches_finmind(self):
        # 衝突證據：不經 runner 直接跑原件，窗內照樣送出 FinMind 請求並寫 error 檔。
        world = self.probe_world(SAT_235959)
        world.script[9:] = [(503, b"busy", None, {})] * 3
        self.run_entry(world, [], guarded=False)
        self.assertGreater(len(world.finmind_urls()), 1)
        self.assertTrue((self.raw / "calendar.error.json").exists())

    def test_collect_failure_returned_in_window_is_not_error_file(self):
        self.raw.mkdir()
        days = [(dt.date(2026, 6, 1) + dt.timedelta(days=i)).isoformat() for i in range(80)]
        import gzip
        (self.raw / "calendar.json.gz").write_bytes(gzip.compress(json.dumps({"data": [{"date": d} for d in days]}).encode()))
        world = World(SAT_235958).reply(200, b"x").reply(200, b"y").reply(503, b"busy", at=SUN_000001)
        code, _ = self.run_entry(world, ["--collect"])
        self.assertEqual(code, 75)
        self.assertEqual(len(world.finmind_urls()), 1)
        self.assertFalse(list(self.raw.glob("*.error.json")))
        assert_transport_clean(self)

    def test_collect_body_failures_in_window_not_cached_or_error(self):
        # 週六 23:59:58 送出；本文回來時已入窗：API 失敗狀態不寫成 rows=0 快取，讀本文失敗不寫 .error.json。
        for reply in ((200, {"status": 503, "msg": "maintain", "data": []}, SUN_000001, {}),
                      (200, lambda: ReadFails(SUN_000001), None, {})):
            for path in list(self.raw.glob("*")) if self.raw.exists() else []:
                path.unlink()
            self.raw.mkdir(exist_ok=True)
            days = [(dt.date(2026, 6, 1) + dt.timedelta(days=i)).isoformat() for i in range(80)]
            import gzip
            (self.raw / "calendar.json.gz").write_bytes(
                gzip.compress(json.dumps({"data": [{"date": d} for d in days]}).encode()))
            world = World(SAT_235958).reply(200, b"x").reply(200, b"y")
            world.script.append(reply)
            code, _ = self.run_entry(world, ["--collect"])
            self.assertEqual(code, 75)
            self.assertFalse(list(self.raw.glob("adj-*")))
            self.assertFalse(list(self.raw.glob("*.error.json")))

    def test_collect_success_empty_array_in_window_is_kept_as_success(self):
        world = World(SAT_235958).reply(200, {"status": 200, "msg": "success", "data": []}, at=SUN_000001)
        with world.active(), mock.patch.dict(os.environ, {"FINMIND_TOKEN": "fake"}), \
                contextlib.redirect_stdout(io.StringIO()), finmind_window.Guard(stream=io.StringIO()):
            mod = load(self.script, "rs74_collect_market_box")
            self.assertEqual(mod.fm("suspensions", "TaiwanStockSuspended", start_date="2026-09-01"),
                             {"status": 200, "msg": "success", "data": []})
        self.assertTrue((self.raw / "suspensions.json.gz").exists())

    def test_runner_outside_window_keeps_original_semantics(self):
        world = self.probe_world(FRI_0300)
        world.script[0] = (200, {"level": 3}, None, {})
        world.script[9:] = [(503, b"busy", None, {})] * 3
        code, _ = self.run_entry(world, [])
        self.assertEqual(code, 0)
        self.assertTrue((self.raw / "calendar.error.json").exists())  # 原本的錯誤檔語意


class RS35(SealedCase):
    def setUp(self):
        super().setUp()
        self.mod = load(RS35_PATH, "rs74_fetch_adjusted")

    def fake_repo(self, folder):
        plan_dates = [(dt.date(2026, 8, 1) + dt.timedelta(days=i)).isoformat() for i in range(60)] + ["2026-11-16"]
        plan = {"evaluationDate": "2026-11-16", "dates": plan_dates, "days": plan_dates[-5:]}
        drafts = [{"investigateCodes": ["%04d" % (1000 + i) for i in range(40)]}]
        fake_repo = Path(folder)
        rs35 = fake_repo / ".tmp/rs35"
        rs35.mkdir(parents=True)
        (rs35 / "market-request-plan.json").write_text(json.dumps(plan))
        (rs35 / "direction-drafts.json").write_text(json.dumps(drafts))
        return fake_repo, plan

    def run_main(self, world, fake_repo):
        with world.active(), mock.patch.object(self.mod, "REPO", fake_repo), \
                mock.patch.dict(os.environ, {"FINMIND_TOKEN": "fake"}), \
                mock.patch.object(sys, "argv", ["fetch_adjusted.py"]), \
                contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()), \
                finmind_window.Guard(stream=io.StringIO()):
            self.mod.main()

    def test_success_without_rows_inside_window_is_not_maintenance(self):
        # 23:59:59 送出、00:00:01 回來：成功的空列表、缺指定交易日都照原本記 provider_error（exit 1），不改報維護。
        with tempfile.TemporaryDirectory(dir=TMP) as folder:
            fake_repo, plan = self.fake_repo(folder)
            partial = {"status": 200, "msg": "success",
                       "data": [{"stock_id": "1000", "date": plan["days"][0], "close": 10}]}
            for body in ({"status": 200, "msg": "success", "data": []}, partial):
                receipt = fake_repo / ".tmp/rs35/fetch-paid-receipt.json"
                receipt.unlink(missing_ok=True)
                world = World(SAT_235959).reply(200, body, at=SUN_000001)
                with self.assertRaises(SystemExit) as caught:
                    self.run_main(world, fake_repo)
                self.assertNotIsInstance(caught.exception, finmind_window.FinMindMaintenance)
                self.assertEqual(caught.exception.code, 1)
                entry = json.loads(receipt.read_text())["results"][-1]
                self.assertEqual(entry["reason"], "provider_error_or_required_endpoint_missing")

    def test_read_limit_is_kept(self):
        # 大於 8 MiB 的本文：共用閘只照 RS-35 的上限向底層讀 8 MiB+1，不先整份讀完，原本的大小檢查照常生效。
        big = b"x" * (8 * 1024 * 1024 + 10)
        reads = []

        class Counting(urllib.response.addinfourl):
            def read(self, amt=None):
                reads.append(amt)
                return self.fp.read() if amt is None else self.fp.read(amt)

        with tempfile.TemporaryDirectory(dir=TMP) as folder:
            fake_repo, _ = self.fake_repo(folder)
            world = World(FRI_0300)

            def opener(handler, req):
                world.urls.append(req.full_url)
                response = Counting(io.BytesIO(big), email.message.Message(), req.full_url, 200)
                response.msg = "OK"
                return response

            world.https_open = opener  # World.active() 會把 https_open 指到這裡
            with self.assertRaises(SystemExit):
                self.run_main(world, fake_repo)
            self.assertEqual(reads[0], 8 * 1024 * 1024 + 1)
            entry = json.loads((fake_repo / ".tmp/rs35/fetch-paid-receipt.json").read_text())["results"][-1]
            self.assertEqual(entry["reason"], "ValueError")  # response_too_large 原語意

    def test_window_stops_without_error_receipt(self):
        plan_dates = [(dt.date(2026, 8, 1) + dt.timedelta(days=i)).isoformat() for i in range(60)] + ["2026-11-16"]
        plan = {"evaluationDate": "2026-11-16", "dates": plan_dates, "days": plan_dates[-5:]}
        drafts = [{"investigateCodes": ["%04d" % (1000 + i) for i in range(40)]}]
        with tempfile.TemporaryDirectory(dir=TMP) as folder:
            fake_repo = Path(folder)
            rs35 = fake_repo / ".tmp/rs35"
            rs35.mkdir(parents=True)
            (rs35 / "market-request-plan.json").write_text(json.dumps(plan))
            (rs35 / "direction-drafts.json").write_text(json.dumps(drafts))
            for now, at in ((SUN_0000, None), (SAT_235959, SUN_000001), (SAT_235959, "read")):
                if at == "read":
                    world = World(now).reply(200, lambda: ReadFails(SUN_000001))
                else:
                    world = World(now).reply(503, b"busy", at=at) if at else World(now)
                with world.active(), mock.patch.object(self.mod, "REPO", fake_repo), \
                        mock.patch.dict(os.environ, {"FINMIND_TOKEN": "fake"}), \
                        mock.patch.object(sys, "argv", ["fetch_adjusted.py"]), \
                        contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()), \
                        self.assertRaises(finmind_window.FinMindMaintenance):
                    with finmind_window.Guard():
                        self.mod.main()
                receipt = rs35 / "fetch-paid-receipt.json"
                self.assertFalse(receipt.exists(), now.isoformat())  # 沒有寫成 error 收據
            assert_transport_clean(self)


class WaferLegacy(SealedCase):
    """fetch_finmind.py 本身被 MIGRATION-RECEIPT 釘雜湊，閘在 _archived.py 的 opt-in 放行處。"""

    def setUp(self):
        super().setUp()
        self.box = Path(tempfile.mkdtemp(dir=TMP))
        for name in ("_archived.py", "fetch_finmind.py"):
            shutil.copy2(WAFER / "pipeline" / name, self.box / name)
        (self.box / "fake.env").write_text("FINMIND_TOKEN=fake\n")

    def tearDown(self):
        sys.modules.pop("_archived", None)
        while str(self.box) in sys.path:
            sys.path.remove(str(self.box))
        shutil.rmtree(self.box)

    def archived(self):
        sys.modules.pop("_archived", None)
        sys.path.insert(0, str(self.box))
        import _archived
        return _archived

    def run_script(self, world):
        archived = self.archived()
        out, err, code = io.StringIO(), io.StringIO(), 0
        env = {"WAFER_ARCHIVE_RERUN": "1", "FINMIND_ENV_FILE": str(self.box / "fake.env")}
        world_sleep = world.sleep
        with world.active(archived), mock.patch.dict(os.environ, env), mock.patch("time.sleep", world_sleep), \
                contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            try:
                runpy.run_path(str(self.box / "fetch_finmind.py"), run_name="__main__")
            except SystemExit as stop:
                code = stop.code
            # 腳本一結束就已還原：不先多打一次 transport，直接看全域狀態。
            self.assertIs(urllib.request.OpenerDirector.open, ORIGINAL_OPEN)
            self.assertIs(sys.modules["time"].sleep, world_sleep)
        self.assertIs(urllib.request.OpenerDirector.open, ORIGINAL_OPEN)
        return code, out.getvalue(), err.getvalue()

    def data_files(self):
        return list((self.box / "data").glob("*.json"))

    def test_first_request_blocked(self):
        for now in (SUN_0000, SUN_0659):
            world = World(now)
            code, out, err = self.run_script(world)
            self.assertEqual(code, 75)
            self.assertEqual(world.finmind_urls(), [])
            self.assertIn("維護中", err)
            self.assertIn("2026-12-06 07:00", err)
            self.assertNotIn("fake", out + err)  # 網址帶 token，訊息不得帶網址
            self.assertEqual(self.data_files(), [])

    def test_retry_after_wait_crossing_window(self):
        world = World(SAT_235958).reply(503, b"busy")
        code, *_ = self.run_script(world)
        self.assertEqual(code, 75)
        self.assertEqual(world.sleeps, [8])  # 原本 8 秒；不睡到 07:00
        self.assertEqual(len(world.finmind_urls()), 1)

    def test_last_attempt_failing_inside_window(self):
        # 前兩次窗外失敗；第三次在 23:59:59 送出，HTTP 200 但 status 402，回來時已入窗。
        for body in ({"status": 402, "msg": "busy"}, None):
            world = World(SAT_235958 - dt.timedelta(seconds=20))
            world.reply(503, b"busy").reply(503, b"busy")
            world.script.append((503 if body is None else 200, b"busy" if body is None else body, SUN_000001, {}))
            with mock.patch.object(World, "sleep", lambda self, s: self.sleeps.append(s)):
                code, out, err = self.run_script(world)
            self.assertEqual(code, 75, body)
            self.assertNotIn("6488_info: 0 rows", out)
            self.assertEqual(self.data_files(), [])

    def test_redirect_inside_window_not_followed(self):
        world = World(SAT_235959).reply(302, b"", at=SUN_0000, headers={"Location": FINMIND + "&r=1"})
        code, *_ = self.run_script(world)
        self.assertEqual(code, 75)
        self.assertEqual(len(world.finmind_urls()), 1)

    def test_trailing_dot_redirect_and_other_thread_cannot_disarm(self):
        # 第一次請求時，另一執行緒打了一個非 FinMind 請求（舊版會因此拆掉閘）；
        # 回來是 302 指向尾點主機且已入窗：不跟送、不再打第二次。
        import threading

        def side_call_then_redirect():
            worker = threading.Thread(target=lambda: urllib.request.urlopen("https://www.twse.com.tw/x").read())
            worker.start()
            worker.join()
            return b""

        world = World(SAT_235959)
        world.script.append((302, side_call_then_redirect, SUN_0000,
                             {"Location": "https://api.finmindtrade.com./api/v4/data?r=1"}))
        code, *_ = self.run_script(world)
        self.assertEqual(code, 75)
        self.assertEqual(len(world.finmind_urls()), 1)
        self.assertIn("https://www.twse.com.tw/x", world.urls)

    def test_window_missing_data_not_written_as_empty(self):
        world = World(SAT_235959).reply(200, {"status": 200, "msg": "success"}, at=SUN_000001)
        code, out, _ = self.run_script(world)
        self.assertEqual(code, 75)
        self.assertEqual(self.data_files(), [])

    def test_existing_cache_not_overwritten(self):
        (self.box / "data").mkdir()
        cached = self.box / "data/6488_info.json"
        cached.write_text("OLD")
        code, *_ = self.run_script(World(SUN_0000))
        self.assertEqual(code, 75)
        self.assertEqual(cached.read_text(), "OLD")

    def test_outside_window_original_retry_and_restored_after(self):
        world = World(SUN_0700).reply(503, b"a").reply(503, b"b").reply(503, b"c")
        code, out, _ = self.run_script(world)
        self.assertEqual(code, 0)
        self.assertEqual(world.sleeps, [8, 8, 8])  # 第一個 dataset 用滿原本 3 次並回空清單
        self.assertIn("DONE", out)
        self.assertIs(sys.modules["time"].sleep, ORIGINAL_SLEEP)

    def test_opt_in_import_is_refused_without_installing_anything(self):
        archived = self.archived()
        env = {"WAFER_ARCHIVE_RERUN": "1", "FINMIND_ENV_FILE": str(self.box / "fake.env")}
        err = io.StringIO()
        with mock.patch.dict(os.environ, env), contextlib.redirect_stderr(err), \
                self.assertRaises(SystemExit) as caught:
            runpy.run_path(str(self.box / "fetch_finmind.py"), run_name="fetch_finmind")  # 等同 import
        self.assertEqual(caught.exception.code, 2)
        self.assertIn("只支援直接執行", err.getvalue())
        self.assertFalse((self.box / "data").exists())  # 沒出網、沒建資料夾
        assert_transport_clean(self)
        self.assertIs(archived.FinMindGuard.__name__, "FinMindGuard")

    def test_no_opt_in_is_exit_2_and_patches_nothing(self):
        archived = self.archived()
        with mock.patch.dict(os.environ, {"WAFER_ARCHIVE_RERUN": "0"}), contextlib.redirect_stderr(io.StringIO()), \
                self.assertRaises(SystemExit) as caught:
            archived.refuse_unless_opted_in("fetch_finmind.py")
        self.assertEqual(caught.exception.code, 2)
        assert_transport_clean(self)


class PinnedReceipts(SealedCase):
    """既有收錄指紋不改：原件逐 byte 等於歷史清單與固定收據。"""

    def test_wave_pinned_scripts_match_admission(self):
        manifest = WAVE / "admission/source-files.json"
        if not manifest.exists():
            self.skipTest("稀疏簽出沒有 admission/source-files.json")
        rows = json.loads(manifest.read_text())
        rows = rows.get("files", rows) if isinstance(rows, dict) else rows
        by_path = {row["admitted_path"]: row for row in rows if isinstance(row, dict) and "admitted_path" in row}
        overlay = (WAVE / "admission/current-rs71-v1.json").read_text()
        for rel in WAVE_PINNED:
            self.assertEqual(sha256(WAVE.parent / rel), by_path[rel]["admitted_sha256"], rel)
            self.assertNotIn(rel, overlay)  # 現行覆蓋清單沒有替換這幾筆
        self.assertEqual(sha256(COLLECT), "767db068c5a4e7b5fbfe1e17329b9fdc0c757d39f4a1d408b380923de39b00da")

    def test_readme_paths_resolve_from_repo_root(self):
        readme = (WAVE / "admission/README.md")
        if not readme.exists():
            self.skipTest("稀疏簽出沒有 admission/README.md")
        text = readme.read_text()
        listed = [line.strip()[3:-1] for line in text.splitlines() if line.startswith("- `stock-reports/2026-09-15")]
        self.assertEqual(listed, ["stock-reports/2026-09-15-wave-candidates/" + rel for rel in WAVE_PINNED])
        cwd = os.getcwd()
        os.chdir(REPO)
        try:
            for rel in listed:
                self.assertIsNotNone(run_finmind_guarded.script_path(rel), rel)  # 不執行、不出網
        finally:
            os.chdir(cwd)
        self.assertIn("python3 research/scripts/research/run_finmind_guarded.py", text)
        self.assertNotIn("待決", (HERE / "run_finmind_guarded.py").read_text())

    def test_wafer_fetch_matches_migration_receipt(self):
        receipt = json.loads((WAFER / "MIGRATION-RECEIPT.json").read_text())
        rows = [row for row in receipt["files"] if isinstance(row, dict)]
        dst = "stock-reports/2026-07-19-wafer-silicon-sector/corpus/pipeline/fetch_finmind.py"
        row = next(row for row in rows if row.get("dst") == dst)
        self.assertEqual(sha256(WAFER / "pipeline/fetch_finmind.py"), row["destination_sha256"])


if __name__ == "__main__":
    unittest.main()
