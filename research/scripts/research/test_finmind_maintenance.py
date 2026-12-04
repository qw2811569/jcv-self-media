#!/usr/bin/env python3
"""RS-74：P5 手動 FinMind 抓取避開週日 00:00–07:00（Asia/Taipei）維護窗。

全部離線：假時鐘、假 HTTP handler（urllib 的 https_open，redirect／錯誤處理仍走標準庫）、
假 sleep、repo 內被忽略的 `.tmp` 沙箱。會在 import 時建目錄或讀設定的腳本先逐 byte 複製進沙箱；
假 env 只放字串 ``fake``。不讀任何真的憑證、不出網、不寫進 corpus。
"""

from __future__ import annotations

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
import urllib.error
import urllib.request
import urllib.response

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[2]
sys.path.insert(0, str(HERE))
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
        if at is not None:
            self.now = at
        if isinstance(body, BaseException):
            raise body
        if body is None:
            body = {"msg": "success", "status": 200, "data": [{"x": 1}]}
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


class Window(unittest.TestCase):
    def test_boundaries_in_taipei(self):
        expected = {SAT_235959: None, SUN_0000: "2026-12-06T07:00:00+08:00", SUN_0659: "2026-12-06T07:00:00+08:00",
                    SUN_0700: None, FRI_0300: None}
        for now, want in expected.items():
            until = finmind_window.maintenance_until(now)
            self.assertEqual(until.isoformat() if until else None, want, now.isoformat())
        self.assertIsNotNone(finmind_window.maintenance_until(dt.datetime(2026, 12, 5, 16, 0, tzinfo=dt.timezone.utc)))
        with self.assertRaises(ValueError):
            finmind_window.maintenance_until(dt.datetime(2026, 12, 6, 3, 0))


class GuardTransport(unittest.TestCase):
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

    def test_failure_outside_window_keeps_original_error(self):
        for now in (SAT_235958, SUN_0700, FRI_0300):
            world = World(now).reply(503, b"busy")
            with world.active(), finmind_window.Guard(stream=io.StringIO()), \
                    self.assertRaises(urllib.error.HTTPError):
                urllib.request.urlopen(FINMIND)
        assert_transport_clean(self)


class Fetch6862(unittest.TestCase):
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
        self.assertIn("失敗時已在維護窗", str(caught.exception))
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
        err = io.StringIO()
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

    def test_main_crossing_window_keeps_snapshots_and_manifest_as_a_set(self):
        # 第一份在週六 23:59:58 成功且內容有變，sleep 1.2 秒後第二份已入窗：一份都不寫、manifest 不動。
        with tempfile.TemporaryDirectory(dir=TMP) as folder:
            root = Path(folder)
            (root / "raw").mkdir()
            for name in ("6862_price.json", "6862_per.json"):
                (root / "raw" / name).write_text("OLD\n")
            (root / "lock.json").write_text("OLD-LOCK\n")
            world = World(SAT_235958).reply(200, {"msg": "success", "status": 200, "data": [{"new": 1}]},
                                            at=SAT_235959)
            code, err = self.run_main(world, root, self.specs())
            self.assertEqual(code, 75)
            self.assertEqual((root / "raw/6862_price.json").read_text(), "OLD\n")
            self.assertEqual((root / "raw/6862_per.json").read_text(), "OLD\n")
            self.assertEqual((root / "lock.json").read_text(), "OLD-LOCK\n")
            self.assertEqual(len(world.finmind_urls()), 1)
            self.assertIn("維護中", err)
            self.assertIn("未寫入", err)
            assert_transport_clean(self)

    def test_main_outside_window_writes_all_including_tdcc(self):
        with tempfile.TemporaryDirectory(dir=TMP) as folder:
            root = Path(folder)
            world = World(SUN_0700)
            world.reply().reply().reply(200, b"date,code,level,holders,shares,pct\n20261204,6862,1,10,100,1.0\n")
            with mock.patch.object(self.mod, "write_manifest", return_value=0) as manifest:
                code, _ = self.run_main(world, root, self.specs())
            self.assertEqual(code, 0)
            manifest.assert_called_once()
            for name in ("6862_price.json", "6862_per.json", "6862_tdcc_holding.json"):
                self.assertTrue((root / "raw" / name).exists(), name)

    def test_tdcc_is_not_gated_in_window(self):
        world = World(SUN_0000).reply(200, b"date,code,level,holders,shares,pct\n20261204,6862,1,10,100,1.0\n")
        with world.active(), finmind_window.Guard(announce=False):
            payload = self.mod.fetch_tdcc("6862")
        self.assertEqual(payload["status"], 200)
        self.assertEqual(len(world.urls), 1)


class GuardedRunner(unittest.TestCase):
    """逐 byte 收錄的 collect-market.py：原件不改，經 run_finmind_guarded.py 執行。"""

    def setUp(self):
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
        world.reply(200, {"level": 3, "api_request_limit": 1}, at=SUN_0000)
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

    def test_runner_outside_window_keeps_original_semantics(self):
        world = self.probe_world(FRI_0300)
        world.script[0] = (200, {"level": 3}, None, {})
        world.script[9:] = [(503, b"busy", None, {})] * 3
        code, _ = self.run_entry(world, [])
        self.assertEqual(code, 0)
        self.assertTrue((self.raw / "calendar.error.json").exists())  # 原本的錯誤檔語意


class RS35(unittest.TestCase):
    def setUp(self):
        self.mod = load(RS35_PATH, "rs74_fetch_adjusted")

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
            for now, at in ((SUN_0000, None), (SAT_235959, SUN_000001)):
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


class WaferLegacy(unittest.TestCase):
    """fetch_finmind.py 本身被 MIGRATION-RECEIPT 釘雜湊，閘在 _archived.py 的 opt-in 放行處。"""

    def setUp(self):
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
        with world.active(archived), mock.patch.dict(os.environ, env), mock.patch("time.sleep", world.sleep), \
                contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            try:
                runpy.run_path(str(self.box / "fetch_finmind.py"), run_name="__main__")
            except SystemExit as stop:
                code = stop.code
            # 結束後同一程序的其他 FinMind 請求不受這份 fixture 影響（窗內也照送），並且已還原。
            urllib.request.urlopen(FINMIND + "&after=1").read()
            self.assertIs(urllib.request.OpenerDirector.open, ORIGINAL_OPEN)
        return code, out.getvalue(), err.getvalue()

    def data_files(self):
        return list((self.box / "data").glob("*.json"))

    def test_first_request_blocked(self):
        for now in (SUN_0000, SUN_0659):
            world = World(now)
            code, out, err = self.run_script(world)
            self.assertEqual(code, 75)
            self.assertEqual(world.finmind_urls(), [FINMIND + "&after=1"])
            self.assertIn("維護中", err)
            self.assertIn("2026-12-06 07:00", err)
            self.assertNotIn("fake", out + err)  # 網址帶 token，訊息不得帶網址
            self.assertEqual(self.data_files(), [])

    def test_retry_after_wait_crossing_window(self):
        world = World(SAT_235958).reply(503, b"busy")
        code, *_ = self.run_script(world)
        self.assertEqual(code, 75)
        self.assertEqual(world.sleeps, [8])  # 原本 8 秒；不睡到 07:00
        self.assertEqual(len(world.finmind_urls()), 1 + 1)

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
        self.assertEqual(len(world.finmind_urls()), 1 + 1)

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

    def test_no_opt_in_is_exit_2_and_patches_nothing(self):
        archived = self.archived()
        with mock.patch.dict(os.environ, {"WAFER_ARCHIVE_RERUN": "0"}), contextlib.redirect_stderr(io.StringIO()), \
                self.assertRaises(SystemExit) as caught:
            archived.refuse_unless_opted_in("fetch_finmind.py")
        self.assertEqual(caught.exception.code, 2)
        assert_transport_clean(self)


class PinnedReceipts(unittest.TestCase):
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

    def test_wafer_fetch_matches_migration_receipt(self):
        receipt = json.loads((WAFER / "MIGRATION-RECEIPT.json").read_text())
        rows = [row for row in receipt["files"] if isinstance(row, dict)]
        dst = "stock-reports/2026-07-19-wafer-silicon-sector/corpus/pipeline/fetch_finmind.py"
        row = next(row for row in rows if row.get("dst") == dst)
        self.assertEqual(sha256(WAFER / "pipeline/fetch_finmind.py"), row["destination_sha256"])


if __name__ == "__main__":
    unittest.main()
