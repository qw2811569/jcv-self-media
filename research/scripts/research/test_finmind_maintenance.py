#!/usr/bin/env python3
"""RS-74：P5 手動 FinMind 抓取器避開週日 00:00–07:00（Asia/Taipei）維護窗。

全部離線：假時鐘、假 transport、假 sleep、暫存目錄。會在 import 時讀設定或建目錄的腳本
先複製進暫存沙箱再載入；假 env 檔只放字串 ``fake``，不讀任何真的憑證、不出網。
"""

from __future__ import annotations

import contextlib
import datetime as dt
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

REPO = Path(__file__).resolve().parents[3]
WAFER = REPO / "stock-reports/2026-07-19-wafer-silicon-sector/corpus/pipeline"
P6862 = REPO / "stock-reports/2026-08-09-6862-ai-server-power-inductor-analysis/corpus/pipeline/fetch_finmind_6862.py"
COLLECT = REPO / "stock-reports/2026-09-15-wave-candidates/corpus/market-wide/pipeline/collect-market.py"
TAIPEI = dt.timezone(dt.timedelta(hours=8))
(REPO / ".tmp").mkdir(exist_ok=True)  # 沙箱一律放 repo 內被忽略的 .tmp

SAT_2359 = dt.datetime(2026, 12, 5, 23, 59, 0, tzinfo=TAIPEI)
SAT_235955 = dt.datetime(2026, 12, 5, 23, 59, 55, tzinfo=TAIPEI)
SUN_0000 = dt.datetime(2026, 12, 6, 0, 0, 0, tzinfo=TAIPEI)
SUN_0659 = dt.datetime(2026, 12, 6, 6, 59, 59, tzinfo=TAIPEI)
SUN_0700 = dt.datetime(2026, 12, 6, 7, 0, 0, tzinfo=TAIPEI)
FRI_0300 = dt.datetime(2026, 12, 4, 3, 0, 0, tzinfo=TAIPEI)
EXPECTED = {SAT_2359: None, SUN_0000: "2026-12-06T07:00:00+08:00", SUN_0659: "2026-12-06T07:00:00+08:00",
            SUN_0700: None, FRI_0300: None}


class Clock:
    """依序吐出時間；用完就停在最後一個。"""

    def __init__(self, *times):
        self.times = list(times)

    def __call__(self):
        return self.times.pop(0) if len(self.times) > 1 else self.times[0]


class Response(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()


def ok(rows=None):
    return Response(json.dumps({"msg": "success", "status": 200, "data": rows or [{"x": 1}]}).encode("utf-8"))


class Transport:
    """記錄每次出網；依序回應 outcomes（Exception 就丟出）。"""

    def __init__(self, *outcomes):
        self.outcomes = list(outcomes)
        self.urls = []

    def __call__(self, url, *args, **kwargs):
        self.urls.append(url.full_url if isinstance(url, urllib.request.Request) else str(url))
        outcome = self.outcomes.pop(0) if self.outcomes else ok()
        if isinstance(outcome, BaseException):
            raise outcome
        return outcome


def load(path: Path, name: str):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def check_window(case, until_fn):
    for now, expected in EXPECTED.items():
        until = until_fn(now)
        case.assertEqual(until.isoformat() if until else None, expected, now.isoformat())
    # 判台北時間，不看主機時區：週六 16:00 UTC＝週日 00:00 台北。
    case.assertIsNotNone(until_fn(dt.datetime(2026, 12, 5, 16, 0, tzinfo=dt.timezone.utc)))
    with case.assertRaises(ValueError):
        until_fn(dt.datetime(2026, 12, 6, 3, 0))


class Fetch6862(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.mod = load(P6862, "rs74_fetch_finmind_6862")  # import 時不讀憑證、不出網、不建目錄

    def run_fetch(self, clock, transport, attempts=5):
        sleeps = []
        with mock.patch.object(self.mod, "taipei_now", clock), \
                mock.patch.object(self.mod.urllib.request, "urlopen", transport), \
                mock.patch.object(self.mod.time, "sleep", sleeps.append):
            return self.mod.fetch("TaiwanStockPrice", "6862", "2024-01-01", attempts=attempts), sleeps

    def test_window_boundaries(self):
        check_window(self, self.mod.finmind_maintenance_until)

    def test_first_attempt_blocked_in_window(self):
        for now in (SUN_0000, SUN_0659):
            transport = Transport()
            with self.assertRaises(self.mod.FinMindMaintenance) as caught:
                self.run_fetch(Clock(now), transport)
            self.assertEqual(transport.urls, [])
            self.assertIn("維護中", str(caught.exception))
            self.assertIn("2026-12-06 07:00", str(caught.exception))

    def test_retry_crossing_into_window_blocked(self):
        transport = Transport(urllib.error.URLError("boom"))
        with self.assertRaises(self.mod.FinMindMaintenance) as caught:
            self.run_fetch(Clock(SAT_235955, SUN_0000), transport)
        self.assertEqual(len(transport.urls), 1)
        self.assertIn("第 2 次", str(caught.exception))

    def test_outside_window_success_and_original_retry_limit(self):
        for now in (SAT_2359, SUN_0700, FRI_0300):
            payload, sleeps = self.run_fetch(Clock(now), Transport(ok()))
            self.assertEqual(payload["status"], 200)
            self.assertEqual(sleeps, [])
        transport = Transport(*[urllib.error.URLError("boom")] * 5)
        with self.assertRaises(RuntimeError) as caught:
            self.run_fetch(Clock(FRI_0300), transport)
        self.assertNotIsInstance(caught.exception, self.mod.FinMindMaintenance)
        self.assertIn("giving up after 5 attempts", str(caught.exception))
        self.assertEqual(len(transport.urls), 5)

    def test_main_exits_75_without_overwriting_or_manifest(self):
        with tempfile.TemporaryDirectory(dir=REPO / ".tmp") as folder:
            root = Path(folder)
            (root / "raw").mkdir()
            cached = root / "raw/6862_price.json"
            cached.write_text("OLD\n")
            spec = {"path": "raw/6862_price.json", "dataset": "TaiwanStockPrice", "data_id": "6862",
                    "start_date": "2024-01-01", "consumers": []}
            transport, err = Transport(), io.StringIO()
            with mock.patch.multiple(self.mod, ROOT=root, RAW=root / "raw", MANIFEST_PATH=root / "lock.json",
                                     RAW_INPUTS=[spec], taipei_now=Clock(SUN_0000)), \
                    mock.patch.object(self.mod.urllib.request, "urlopen", transport), \
                    mock.patch.object(self.mod.time, "sleep", lambda s: None), \
                    contextlib.redirect_stderr(err):
                code = self.mod.main(["fetch_finmind_6862.py"])
            self.assertEqual(code, 75)
            self.assertEqual(cached.read_text(), "OLD\n")
            self.assertFalse((root / "lock.json").exists())
            self.assertEqual(transport.urls, [])
            self.assertIn("維護中", err.getvalue())


class CollectMarket(unittest.TestCase):
    def setUp(self):
        self.box = Path(tempfile.mkdtemp(dir=REPO / ".tmp"))
        (self.box / "pipeline").mkdir()
        shutil.copy2(COLLECT, self.box / "pipeline/collect-market.py")
        self.cwd = os.getcwd()
        os.chdir(self.box)  # 沙箱沒有 .env.local；FINMIND_TOKEN 給假字串，import 不會去找檔
        with mock.patch.dict(os.environ, {"FINMIND_TOKEN": "fake"}):
            self.mod = load(self.box / "pipeline/collect-market.py", "rs74_collect_market")
        self.raw = self.box / "raw"

    def tearDown(self):
        os.chdir(self.cwd)
        shutil.rmtree(self.box)

    def patched(self, clock, transport):
        stack = contextlib.ExitStack()
        stack.enter_context(mock.patch.object(self.mod, "taipei_now", clock))
        stack.enter_context(mock.patch.object(self.mod.urllib.request, "urlopen", transport))
        stack.enter_context(mock.patch.object(self.mod.time, "sleep", lambda s: None))
        stack.enter_context(contextlib.redirect_stdout(io.StringIO()))
        return stack

    def test_window_boundaries(self):
        check_window(self, self.mod.finmind_maintenance_until)

    def test_fm_blocked_without_error_file_or_none(self):
        for now in (SUN_0000, SUN_0659):
            transport = Transport()
            with self.patched(Clock(now), transport), self.assertRaises(self.mod.FinMindMaintenance) as caught:
                self.mod.fm("calendar", "TaiwanStockTotalReturnIndex", data_id="TAIEX")
            self.assertEqual(transport.urls, [])
            self.assertFalse((self.raw / "calendar.error.json").exists())
            self.assertFalse((self.raw / "calendar.json.gz").exists())
            self.assertIn("2026-12-06 07:00", str(caught.exception))

    def test_cache_hit_and_non_finmind_unaffected_in_window(self):
        transport = Transport(ok(), Response(b'{"a": 1}'))
        with self.patched(Clock(SAT_2359), transport):
            first = self.mod.fm("calendar", "TaiwanStockTotalReturnIndex", data_id="TAIEX")
        with self.patched(Clock(SUN_0000), transport):
            self.assertEqual(self.mod.fm("calendar", "TaiwanStockTotalReturnIndex", data_id="TAIEX"), first)
            self.mod.fetch("isin-listed", "https://isin.twse.com.tw/isin/C_public.jsp?strMode=2")
        self.assertEqual(len(transport.urls), 2)
        self.assertIn("isin.twse.com.tw", transport.urls[1])

    def test_probe_blocked_before_user_info(self):
        transport = Transport()
        with self.patched(Clock(SUN_0000), transport), self.assertRaises(self.mod.FinMindMaintenance):
            self.mod.probe()
        self.assertEqual(transport.urls, [])
        self.assertFalse((self.raw / "quota.json").exists())

    def test_outside_window_keeps_original_error_file(self):
        for now in (SAT_2359, SUN_0700, FRI_0300):
            transport = Transport(urllib.error.URLError("boom"))
            with self.patched(Clock(now), transport):
                self.assertIsNone(self.mod.fm("adj-x", "TaiwanStockPriceAdj", start_date="2026-09-16"))
            self.assertEqual(len(transport.urls), 1)
            self.assertTrue((self.raw / "adj-x.error.json").exists())
            (self.raw / "adj-x.error.json").unlink()

    def test_collect_stops_at_first_finmind_step(self):
        # 兩支非 FinMind（isin）照跑；calendar 讀本機；第一個 fm 在窗內就停，不寫 adj-* 任何檔。
        self.raw.mkdir(exist_ok=True)
        days = [(dt.date(2026, 6, 1) + dt.timedelta(days=i)).isoformat() for i in range(80)]
        (self.raw / "calendar.json.gz").write_bytes(
            self.mod.gzip.compress(json.dumps({"data": [{"date": d} for d in days]}).encode()))
        transport = Transport(Response(b'{"a": 1}'), Response(b'{"b": 2}'))
        with self.patched(Clock(SUN_0000), transport), self.assertRaises(self.mod.FinMindMaintenance):
            self.mod.collect()
        self.assertEqual(len(transport.urls), 2)
        self.assertFalse(any("finmindtrade" in url for url in transport.urls))
        self.assertFalse(list(self.raw.glob("adj-*")))


class WaferLegacy(unittest.TestCase):
    """fetch_finmind.py 本身被 MIGRATION-RECEIPT 釘雜湊，閘在 _archived.py 的 opt-in 放行處。"""

    def setUp(self):
        self.box = Path(tempfile.mkdtemp(dir=REPO / ".tmp"))
        for name in ("_archived.py", "fetch_finmind.py"):
            shutil.copy2(WAFER / name, self.box / name)
        (self.box / "fake.env").write_text("FINMIND_TOKEN=fake\n")
        self.real_urlopen = urllib.request.urlopen

    def tearDown(self):
        urllib.request.urlopen = self.real_urlopen
        sys.modules.pop("_archived", None)
        if str(self.box) in sys.path:
            sys.path.remove(str(self.box))
        shutil.rmtree(self.box)

    def run_script(self, clock, transport):
        sleeps, out, err = [], io.StringIO(), io.StringIO()
        sys.modules.pop("_archived", None)
        env = {"WAFER_ARCHIVE_RERUN": "1", "FINMIND_ENV_FILE": str(self.box / "fake.env")}
        code = 0
        with mock.patch.dict(os.environ, env), mock.patch("urllib.request.urlopen", transport), \
                mock.patch("time.sleep", sleeps.append), contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            sys.path.insert(0, str(self.box))
            import _archived  # noqa: F401 - 先載入以便換假時鐘；fetch_finmind 會重用同一個 module
            with mock.patch.object(sys.modules["_archived"], "taipei_now", clock):
                try:
                    runpy.run_path(str(self.box / "fetch_finmind.py"), run_name="__main__")
                except SystemExit as stop:
                    code = stop.code
        return code, out.getvalue(), err.getvalue(), sleeps

    def test_window_boundaries(self):
        sys.path.insert(0, str(self.box))
        import _archived
        check_window(self, _archived.finmind_maintenance_until)

    def test_first_request_blocked_in_window(self):
        for now in (SUN_0000, SUN_0659):
            transport = Transport()
            code, out, err, _ = self.run_script(Clock(now), transport)
            self.assertEqual(code, 75)
            self.assertEqual(transport.urls, [])
            self.assertIn("維護中", err)
            self.assertIn("2026-12-06 07:00", err)
            self.assertNotIn("fake", err + out)  # 網址帶 token，訊息不得帶網址
            self.assertFalse(list((self.box / "data").glob("*.json")))

    def test_retry_crossing_into_window_blocked(self):
        transport = Transport(urllib.error.URLError("boom"))
        code, out, err, sleeps = self.run_script(Clock(SAT_235955, SUN_0000), transport)
        self.assertEqual(code, 75)
        self.assertEqual(len(transport.urls), 1)
        self.assertEqual(sleeps, [8])  # 原本的 8 秒間隔不變；不睡到 07:00
        self.assertFalse(list((self.box / "data").glob("*.json")))

    def test_window_does_not_overwrite_existing_cache(self):
        (self.box / "data").mkdir()
        cached = self.box / "data/6488_info.json"
        cached.write_text("OLD")
        code, *_ = self.run_script(Clock(SUN_0000), Transport())
        self.assertEqual(code, 75)
        self.assertEqual(cached.read_text(), "OLD")

    def test_outside_window_original_retry_and_no_guard_without_opt_in(self):
        transport = Transport(*[urllib.error.URLError("boom")] * 3)  # 之後每次回新的 ok()
        code, out, err, sleeps = self.run_script(Clock(SUN_0700), transport)
        self.assertEqual(code, 0)
        self.assertEqual(sleeps, [8, 8, 8])  # 第一個 dataset 用滿原本的 3 次並回空清單，其餘照跑
        self.assertIn("DONE", out)
        self.assertEqual(sum("TaiwanStockInfo" in url for url in transport.urls), 3 + 3)
        # 沒 opt-in 仍是原本的 exit 2，而且不換 urlopen。
        sys.modules.pop("_archived", None)
        sys.path.insert(0, str(self.box))
        before = urllib.request.urlopen
        with mock.patch.dict(os.environ, {"WAFER_ARCHIVE_RERUN": "0"}), contextlib.redirect_stderr(io.StringIO()):
            import _archived
            with self.assertRaises(SystemExit) as caught:
                _archived.refuse_unless_opted_in("fetch_finmind.py")
        self.assertEqual(caught.exception.code, 2)
        self.assertIs(urllib.request.urlopen, before)

    def test_non_finmind_url_passes_through_in_window(self):
        sys.path.insert(0, str(self.box))
        import _archived
        transport = Transport(Response(b"x"))
        with mock.patch("urllib.request.urlopen", transport), mock.patch.object(_archived, "taipei_now", Clock(SUN_0000)):
            _archived.guard_finmind_maintenance("fetch_finmind.py")
            urllib.request.urlopen("https://www.twse.com.tw/x", timeout=1)
        self.assertEqual(transport.urls, ["https://www.twse.com.tw/x"])


if __name__ == "__main__":
    unittest.main()
