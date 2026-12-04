"""RS-74：FinMind 每週日 00:00–07:00（Asia/Taipei）維護窗。假時鐘＋假 transport，全部離線。"""

import socket as _socket

# 最外層先封 DNS 與 socket：本模組任何測試開始前（setUpModule）就生效、模組結束時還原，
# 不影響同一次 discover 裡其他模組。任何解析或連線嘗試立刻中止；NetworkAttempt 繼承 BaseException，
# 受測程式的 except Exception 吞不掉，而且每次嘗試都記錄，每個測試結束時檢查（被吞掉也會失敗）。
_SEALED = {name: getattr(_socket, name) for name in
           ("getaddrinfo", "gethostbyname", "gethostbyname_ex", "gethostbyaddr", "create_connection")}
_SEALED_METHODS = {name: getattr(_socket.socket, name) for name in ("connect", "connect_ex")}


NETWORK_ATTEMPTS = []


class NetworkAttempt(BaseException):
    pass


def _refuse_network(*args, **kwargs):
    NETWORK_ATTEMPTS.append(args[:1])
    raise NetworkAttempt("RS-74 測試禁止 DNS／socket 連線")


def setUpModule():
    for name in _SEALED:
        setattr(_socket, name, _refuse_network)
    for name in _SEALED_METHODS:
        setattr(_socket.socket, name, _refuse_network)


def tearDownModule():
    for name, value in _SEALED.items():
        setattr(_socket, name, value)
    for name, value in _SEALED_METHODS.items():
        setattr(_socket.socket, name, value)


import datetime as dt  # noqa: E402
import io  # noqa: E402
import json  # noqa: E402
from pathlib import Path  # noqa: E402
import sys  # noqa: E402
import unittest  # noqa: E402
from unittest import mock  # noqa: E402

# 不經 helpers：它在 import 時讀 pins，這裡只需要行情與帳本邏輯。
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from relaylib import ledger, prices  # noqa: E402
from relaylib.common import TAIPEI, RelayError  # noqa: E402

UTC = dt.timezone.utc


class SealedCase(unittest.TestCase):
    def setUp(self):
        super().setUp()
        del NETWORK_ATTEMPTS[:]
        self.addCleanup(self._no_network_attempts)

    def _no_network_attempts(self):
        attempts, NETWORK_ATTEMPTS[:] = list(NETWORK_ATTEMPTS), []
        self.assertEqual(attempts, [], "測試中出現 DNS／socket 連線嘗試")


def taipei(text):
    return dt.datetime.fromisoformat(text).replace(tzinfo=TAIPEI)


class FakeResponse(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()


def ok_body(rows):
    return FakeResponse(json.dumps({"status": 200, "msg": "success", "data": rows}).encode("utf-8"))


class Window(SealedCase):
    def test_network_is_sealed(self):
        with self.assertRaises(NetworkAttempt):
            _socket.getaddrinfo("api.finmindtrade.com", 443)
        with self.assertRaises(NetworkAttempt):
            try:
                _socket.create_connection(("127.0.0.1", 9))
            except Exception:
                self.fail("NetworkAttempt 不該被 except Exception 接住")
        self.assertEqual(len(NETWORK_ATTEMPTS), 2)
        del NETWORK_ATTEMPTS[:]

    def test_boundaries(self):
        cases = {
            "2026-12-05T23:59:59": None,                      # 週六最後一秒
            "2026-12-06T00:00:00": "2026-12-06T07:00:00+08:00",  # 週日開窗
            "2026-12-06T06:59:59": "2026-12-06T07:00:00+08:00",
            "2026-12-06T07:00:00": None,                      # 07:00 不含
            "2026-12-06T12:00:00": None,
            "2026-12-04T03:00:00": None,                      # 平日凌晨
            "2026-12-07T03:00:00": None,                      # 週一凌晨
        }
        for text, expected in cases.items():
            until = prices.finmind_maintenance_until(taipei(text))
            self.assertEqual(until.isoformat() if until else None, expected, text)

    def test_judged_in_taipei_not_host_zone(self):
        # 週六 16:00 UTC＝週日 00:00 台北；週日 00:00 UTC＝週日 08:00 台北。
        self.assertIsNotNone(prices.finmind_maintenance_until(dt.datetime(2026, 12, 5, 16, 0, tzinfo=UTC)))
        self.assertIsNone(prices.finmind_maintenance_until(dt.datetime(2026, 12, 5, 23, 0, tzinfo=UTC)))

    def test_naive_time_rejected(self):
        with self.assertRaises(ValueError):
            prices.finmind_maintenance_until(dt.datetime(2026, 12, 6, 3, 0))


class FinMindPricesGate(SealedCase):
    def make(self, now, calls):
        def opener(req, timeout=None):
            calls.append(req.full_url)
            return ok_body([{"stock_id": "2330", "date": "2026-11-20", "close": 100}])
        return prices.FinMindPrices("tok", opener, clock=lambda: now[0])

    def test_window_blocks_before_any_request(self):
        for text in ("2026-12-06T00:00:00", "2026-12-06T06:59:00"):
            calls, now = [], [taipei(text)]
            with self.assertRaises(RelayError) as caught:
                self.make(now, calls).us_rows("NVDA", "2026-11-20", "2026-12-05")
            self.assertEqual(caught.exception.code, "finmind_maintenance")
            self.assertIn("維護中", caught.exception.detail)
            self.assertIn("2026-12-06T07:00+08:00", caught.exception.detail)
            self.assertNotIn("tok", str(caught.exception))
            self.assertEqual(calls, [])

    def test_outside_window_requests(self):
        for text in ("2026-12-05T23:59:00", "2026-12-06T07:00:00", "2026-12-04T15:00:00"):
            calls, now = [], [taipei(text)]
            self.make(now, calls).us_rows("NVDA", "2026-11-20", "2026-12-05")
            self.assertEqual(len(calls), 1, text)

    def test_cache_hit_needs_no_network_and_is_not_blocked(self):
        calls, now = [], [taipei("2026-12-05T23:59:00")]
        client = self.make(now, calls)
        first = client.us_rows("NVDA", "2026-11-20", "2026-12-05")
        now[0] = taipei("2026-12-06T00:00:30")
        self.assertEqual(client.us_rows("NVDA", "2026-11-20", "2026-12-05"), first)
        self.assertEqual(len(calls), 1)
        # 同一個 client 跨窗後的新請求要攔，而且不寫進快取。
        with self.assertRaises(RelayError) as caught:
            client.us_rows("AMD", "2026-11-20", "2026-12-05")
        self.assertEqual(caught.exception.code, "finmind_maintenance")
        self.assertEqual(len(calls), 1)
        self.assertEqual(len(client.cache), 1)

    def test_series_second_request_crossing_into_window_is_blocked(self):
        # 價格在週六 23:59:59 拿到，除權息那一次已是週日 00:00:00：第二次也不能送。
        calls = []
        ticks = iter([taipei("2026-12-05T23:59:59"), taipei("2026-12-06T00:00:00")])

        def opener(req, timeout=None):
            calls.append(req.full_url)
            return ok_body([{"stock_id": "2330", "date": "2026-11-20", "close": 100}])

        client = prices.FinMindPrices("tok", opener, clock=lambda: next(ticks))
        with self.assertRaises(RelayError) as caught:
            client.series("2330", "2026-11-01", "2026-11-20")
        self.assertEqual(caught.exception.code, "finmind_maintenance")
        self.assertEqual(len(calls), 1)
        self.assertIn("TaiwanStockPrice", calls[0])

    def test_outside_window_keeps_original_error(self):
        def refuse(req, timeout=None):
            raise OSError("down")

        client = prices.FinMindPrices("tok", refuse, clock=lambda: taipei("2026-12-06T07:00:00"))
        with self.assertRaises(RelayError) as caught:
            client.us_rows("NVDA", "2026-11-20", "2026-12-05")
        self.assertEqual(caught.exception.code, "price_source_unavailable")

    def test_failure_returned_inside_window_is_maintenance(self):
        # 週六 23:59:59 送出，失敗回來時已是週日 00:00:01：不報 price_source_unavailable。
        now = [taipei("2026-12-05T23:59:59")]

        def late_fail(req, timeout=None):
            now[0] = taipei("2026-12-06T00:00:01")
            raise OSError("down")

        def late_bad_body(req, timeout=None):
            now[0] = taipei("2026-12-06T00:00:01")
            return FakeResponse(json.dumps({"status": 402, "msg": "busy"}).encode("utf-8"))

        for opener in (late_fail, late_bad_body):
            now[0] = taipei("2026-12-05T23:59:59")
            client = prices.FinMindPrices("tok", opener, clock=lambda: now[0])
            with self.assertRaises(RelayError) as caught:
                client.us_rows("NVDA", "2026-11-20", "2026-12-05")
            self.assertEqual(caught.exception.code, "finmind_maintenance", opener.__name__)
            self.assertEqual(caught.exception.retry_after, "2026-12-06T07:00+08:00")
            self.assertEqual(client.cache, {})

    def test_body_read_failure_crossing_window(self):
        # 回應頭在 23:59:59 回來，讀本文時已是 00:00:01 並拋 IncompleteRead：報維護中、不寫快取。
        import http.client
        now = [taipei("2026-12-05T23:59:59")]

        class Broken(FakeResponse):
            def read(self, *args):
                now[0] = taipei("2026-12-06T00:00:01")
                raise http.client.IncompleteRead(b"{", 10)

        client = prices.FinMindPrices("tok", lambda req, timeout=None: Broken(b""), clock=lambda: now[0])
        with self.assertRaises(RelayError) as caught:
            client.us_rows("NVDA", "2026-11-20", "2026-12-05")
        self.assertEqual(caught.exception.code, "finmind_maintenance")
        self.assertEqual(client.cache, {})
        now[0] = taipei("2026-12-05T23:00:00")
        late = [taipei("2026-12-05T23:00:01")]

        class BrokenOutside(FakeResponse):
            def read(self, *args):
                raise http.client.IncompleteRead(b"{", 10)

        client = prices.FinMindPrices("tok", lambda req, timeout=None: BrokenOutside(b""), clock=lambda: late[0])
        with self.assertRaises(RelayError) as caught:
            client.us_rows("NVDA", "2026-11-20", "2026-12-05")
        self.assertEqual(caught.exception.code, "price_source_unavailable")

    def test_ledger_records_pending_not_success(self):
        calls, now = [], [taipei("2026-12-06T03:00:00")]
        body = {"metric": "close_above", "due_date": "2026-11-20", "stock_code": "2330", "base_date": "2026-11-10"}
        verdict = ledger.judge(body, self.make(now, calls), now[0])
        self.assertEqual(verdict, {"status": "pending", "reason": "finmind_maintenance",
                                   "retry_after": "2026-12-06T07:00+08:00"})
        self.assertEqual(calls, [])


class ResolveAndTrigger(SealedCase):
    """resolve／trigger 對外都回可識別的暫緩與 07:00（台北）恢復時間，不登錄結果、不提交觸發。"""

    def test_resolve_reports_deferred_and_records_nothing(self):
        recorded = []
        body = {"prediction_id": "P-000001", "metric": "close_above", "due_date": "2026-11-20",
                "stock_code": "2330", "base_date": "2026-11-10"}
        book = mock.Mock(read=lambda: ([body], {}), _record=lambda new: recorded.extend(new) or new)
        source = prices.FinMindPrices("tok", lambda req, timeout=None: self.fail("不該出網"),
                                      clock=lambda: taipei("2026-12-06T03:00:00"))
        out = ledger.Ledger.resolve(book, source, taipei("2026-12-06T03:00:00"))
        self.assertEqual(out["status"], "deferred")
        self.assertEqual(out["retry_after"], "2026-12-06T07:00+08:00")
        self.assertEqual(out["pending"], {"finmind_maintenance": 1})
        self.assertIn("維護中", out["message"])
        self.assertEqual(recorded, [])

    def test_mixed_batch_defers_whole_batch_without_partial_ledger(self):
        # 第一題用到的行情已在快取（週六取得），可判；第二題跨窗後快取未命中 → 整批暫緩，第一題也不登錄。
        recorded = []
        bodies = [{"prediction_id": "P-000001", "metric": "close_above", "due_date": "2026-11-20",
                   "stock_code": "2330", "base_date": "2026-11-10"},
                  {"prediction_id": "P-000002", "metric": "close_above", "due_date": "2026-11-20",
                   "stock_code": "2454", "base_date": "2026-11-10"}]
        book = mock.Mock(read=lambda: (bodies, {}), _record=lambda new: recorded.extend(new) or new)
        source = prices.FinMindPrices("tok", lambda req, timeout=None: self.fail("不該出網"),
                                      clock=lambda: taipei("2026-12-06T00:30:00"))
        with mock.patch.object(ledger, "judge", side_effect=[
                {"status": "resolved", "reason": "program", "outcome": 1},
                ledger.judge(bodies[1], source, taipei("2026-12-06T00:30:00"))]):
            out = ledger.Ledger.resolve(book, source, taipei("2026-12-06T00:30:00"))
        self.assertEqual(recorded, [])
        self.assertEqual(out["status"], "deferred")
        self.assertEqual(out["not_recorded"], 1)
        self.assertEqual(out["resolved"], 0)
        self.assertEqual(out["retry_after"], "2026-12-06T07:00+08:00")

    def test_resolve_outside_window_has_no_deferred_status(self):
        book = mock.Mock(read=lambda: ([], {}), _record=lambda new: new)
        out = ledger.Ledger.resolve(book, None, taipei("2026-12-06T08:00:00"))
        self.assertNotIn("status", out)

    def test_trigger_cli_returns_deferred_75_without_commit(self):
        import relay
        until = taipei("2026-12-06T07:00:00")

        class Down:
            def us_rows(self, *args):
                raise prices.maintenance_error(until)

        out = io.StringIO()
        with mock.patch.object(relay.triggers, "validate_config", return_value={}), \
                mock.patch.object(relay, "read_json", return_value={}), \
                mock.patch.object(relay.prices, "FinMindPrices", Down), \
                mock.patch.object(relay.triggers, "decide") as decide, \
                mock.patch.object(relay.triggers, "commit") as commit, \
                mock.patch.object(relay.exporters, "write_once") as write_once, \
                mock.patch("sys.stdout", out):
            code = relay.main(["trigger", "--finmind-us", "NVDA", "--packet", "TEST.json", "--seen",
                               "--out", "TEST-out.json", "--date", "2026-12-05"])
        self.assertEqual(code, 75)
        printed = json.loads(out.getvalue())
        self.assertEqual(printed["status"], "deferred")
        self.assertEqual(printed["reason"], "finmind_maintenance")
        self.assertEqual(printed["retry_after"], "2026-12-06T07:00+08:00")
        decide.assert_not_called()
        commit.assert_not_called()
        write_once.assert_not_called()


if __name__ == "__main__":
    unittest.main()
