"""Run with /Volumes/JCV-Projects/runtime/_toolchains/python-3.14.11/bin/python3.14 -I -B scripts/prod-check/test_prod_check.py -v."""
import importlib.util
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import patch


SCRIPT = Path(__file__).resolve().with_name("prod_check.py")
spec = importlib.util.spec_from_file_location("prod_check", SCRIPT)
check = importlib.util.module_from_spec(spec)
spec.loader.exec_module(check)
NOW = datetime(2026, 1, 10, 20, tzinfo=timezone.utc)
YESTERDAY = NOW - timedelta(days=1)
RK_CURRENT = "/Users/test-reader/.local/share/rk/" + "aBcD0123" * 5


def write(path, data, when=YESTERDAY):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(data if isinstance(data, str) else json.dumps(data), encoding="utf-8")
    os.utime(path, (when.timestamp(), when.timestamp()))


def event(when=NOW, result="ok", repo="self-media", tool="build"):
    local = when.astimezone(timezone(timedelta(hours=8)))
    return json.dumps(dict(t=local.strftime("%Y-%m-%dT%H:%M:%S%z"), event="tool",
                           repo=repo, tool=tool, result=result))


class ProdCheckTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = Path(tmp.name)
        self.ledger = self.home / "ledger"
        self.content = self.home / "content"
        self.adapter = self.home / "adapter"
        self.log = self.home / "Library/Logs/jcv-live-edit/mcp.err.log"
        self.market = self.home / "market"
        self.drift = self.home / "deploy-drift.json"
        self.settle = self.home / "settle-status.json"
        self.settlements = self.ledger / "settlements.jsonl"
        self.receipts = self.ledger / "receipts"
        self.price = self.market / "rows/price/TEST-A/2026.jsonl"
        self.report = self.content / "stock-reports/TEST-A/report.md"
        write(self.settlements, {"id": "TEST-A"})
        write(self.receipts / ".integrity.json", '"checkpoint"')
        write(self.receipts / "2026-01-11-check-aaa.json",
              dict(action="check", recorded_at=NOW.isoformat(), ok=True, errors=[]))
        write(self.report, "TEST-A")
        write(self.adapter / "live-edit/render.mjs", "")
        (self.adapter / "node_modules/playwright").mkdir(parents=True)
        write(self.log, event())
        write(self.price, '{"date":"2026-01-08"}\n{"date":"2026-01-01"}\n')

    def items(self, port=18209):
        report = check.report(self.ledger, self.content, self.adapter, self.log,
                              port, self.market, self.drift, self.settle, NOW)
        return {item["id"]: item for item in report["items"]}

    def write_drift(self, received_at=NOW.isoformat(), **rk):
        write(self.drift, dict(received_at=received_at, macbook_versions=dict(rk=rk)))

    def write_settle(self, ran_at=NOW.isoformat(), **fields):
        write(self.settle, {**dict(schema="brain-settle-daily/v1", ran_at=ran_at, as_of=ran_at, program="a" * 40,
                                   result="nothing_new", episode=None, rows_added=0, failed_step=None,
                                   error_code=None), **fields})

    def live(self):
        with patch.object(check, "listening", return_value=True):
            return self.items()["selfmedia-live"]

    def test_ok_and_latest(self):
        self.write_drift(current=RK_CURRENT)
        self.write_settle()
        write(self.price.parent.parent / "TEST-B/2025.jsonl", {"date": "2025-12-31"})
        write(self.receipts / "2026-01-11-check-zzz.json",
              dict(action="check", recorded_at="2026-01-11T03:59:00+08:00", ok=False, errors=[]))
        write(self.receipts / "other.json", dict(action="import"))
        write(self.receipts / "2026-01-11-settle-aaa.json", dict(status="ok"))
        with patch.object(check, "listening", return_value=True):
            items = self.items()
        self.assertEqual([v["status"] for v in items.values()], ["ok"] * 5)
        self.assertEqual(items["strategy-ledger"]["latest"], "2026-01-10")
        self.assertEqual(items["selfmedia-live"]["latest"], "2026-01-11")
        self.assertEqual(items["market-data"]["latest"], "2026-01-08")
        self.assertIn("2", items["market-data"]["detail"])
        self.assertIn("不排程，研究要用才抓", items["market-data"]["detail"])

    def test_latest_across_all_price_files(self):
        write(self.price.parent.parent / "TEST-B/extra.jsonl", {"date": "2026-01-09"})
        self.assertEqual(self.items(0)["market-data"]["latest"], "2026-01-09")

    def test_empty_wins(self):
        write(self.settlements, " \n")
        self.receipts.rename(self.home / "other")
        self.report.unlink()
        self.report.parent.rmdir()
        self.log.unlink()
        self.price.rename(self.price.with_name("notes.jsonl"))
        self.assertEqual([v["status"] for v in self.items(0).values()], ["empty"] * 5)

    def test_missing_roots(self):
        self.ledger = self.content = self.market = self.home / "missing"
        items = self.items(0)
        self.assertEqual([v["status"] for v in items.values()], ["empty"] * 5)
        self.assertIsNone(items["market-data"]["latest"])
        self.assertEqual(items["rk-macbook"]["detail"], "MacBook 尚未回報")

    def test_rk_missing_field_before_stale(self):
        for data in ({}, dict(received_at=YESTERDAY.isoformat(), macbook_versions={})):
            with self.subTest(data=data):
                write(self.drift, data)
                item = self.items(0)["rk-macbook"]
                self.assertEqual((item["status"], item["detail"]), ("empty", "回報沒有 rk 欄位"))

    def test_rk_offsets_and_redaction(self):
        for value in ("2026-01-11T04:00:00+0800", "2026-01-11T04:00:00+08:00",
                      "2026-01-10T20:00:00Z"):
            with self.subTest(value=value):
                self.write_drift(value, current=RK_CURRENT)
                item = self.items(0)["rk-macbook"]
                self.assertEqual(item["name"], "MacBook rk 研究工具箱")
                self.assertEqual(item["status"], "ok")
                self.assertEqual(item["detail"], "rk aBcD0123aBcD")
                self.assertNotIn("/Users", json.dumps(item))
                self.assertNotIn("test-reader", json.dumps(item))
                self.assertEqual(datetime.fromisoformat(item["latest"]), NOW)
                self.assertIsNone(item["expected"])

    def test_rk_freshness_boundary(self):
        for minutes in (69, 70, 71):
            with self.subTest(minutes=minutes):
                received = NOW - timedelta(minutes=minutes)
                self.write_drift(received.isoformat(), current=RK_CURRENT)
                item = self.items(0)["rk-macbook"]
                self.assertEqual(datetime.fromisoformat(item["latest"]), received)
                if minutes <= 70:
                    self.assertEqual(item["status"], "ok")
                    self.assertIsNone(item["expected"])
                else:
                    self.assertEqual(item["status"], "stale")
                    self.assertEqual(item["detail"], "MacBook 超過 70 分鐘沒回報")
                    self.assertEqual(datetime.fromisoformat(item["expected"]), NOW - timedelta(minutes=70))

    def test_rk_error_redacted_and_stale_wins(self):
        error = "readlink failed /Users/test-reader/private"
        self.write_drift(error=error)
        item = self.items(0)["rk-macbook"]
        self.assertEqual((item["status"], item["detail"]), ("log_error", "讀不到 rk 版本"))
        self.assertNotIn(error, json.dumps(item))
        self.assertNotIn("test-reader", json.dumps(item))
        self.write_drift(YESTERDAY.isoformat(), error=error)
        self.assertEqual(self.items(0)["rk-macbook"]["status"], "stale")

    def test_rk_invalid_last_segment(self):
        for value in (None, RK_CURRENT[:-1], RK_CURRENT + "0", RK_CURRENT[:-1] + "g",
                      RK_CURRENT + "/other", RK_CURRENT + "\n"):
            with self.subTest(value=value):
                self.write_drift(current=value)
                item = self.items(0)["rk-macbook"]
                self.assertEqual((item["status"], item["detail"]), ("log_error", "rk 版本格式不明"))

    def test_failed_check_redacted(self):
        write(self.receipts / "2026-01-11-check-bbb.json",
              dict(action="check", recorded_at="2026-01-11T05:00:00+08:00",
                   ok=False, errors=["TEST-PRIVATE", "TEST-OTHER"]))
        item = self.items(0)["strategy-ledger"]
        self.assertEqual(item["status"], "log_error")
        self.assertIn("2", item["detail"])
        self.assertNotIn("TEST-", json.dumps(item))

    def test_unchecked_writes_and_missing_receipt(self):
        for name in ("reconcile-a.jsonl", "holdout-protected.jsonl",
                     "known-corrections.json", "strategies/nested/TEST-A.json", "settlements.jsonl"):
            with self.subTest(name=name):
                path = self.ledger / name
                write(path, {}, NOW + timedelta(seconds=1))
                item = self.items(0)["strategy-ledger"]
                self.assertEqual(item["status"], "log_error")
                self.assertIn("最後寫入後沒有跑檢查", item["detail"])
                self.assertEqual(item["latest"], "2026-01-11")
                write(path, {})
        self.receipts.rename(self.home / "other")
        self.assertEqual(self.items(0)["strategy-ledger"]["status"], "log_error")

    def test_timestamp_offsets(self):
        for value in ("2026-01-11T04:00:00+0800", "2026-01-11T04:00:00+08:00",
                      "2026-01-10T20:00:00Z", "2026-01-10T16:30:00-0330"):
            with self.subTest(value=value):
                self.assertEqual(check.timestamp(value), NOW)

    def test_last_build_before_log_window(self):
        write(self.log, "\n".join([event(NOW - timedelta(days=8)),
                                   event(NOW - timedelta(days=10)), event(tool="read")]))
        item = self.live()
        self.assertEqual(item["status"], "ok")
        self.assertEqual(item["latest"], "2026-01-03")

    def test_recent_tool_error_is_not_malformed(self):
        write(self.log, event(YESTERDAY, "error"))
        item = self.live()
        self.assertEqual(item["status"], "log_error")
        self.assertIn("服務錯誤 1 行", item["detail"])
        self.assertNotIn("格式異常", item["detail"])

    def test_log_window_and_last_success(self):
        old = NOW - timedelta(days=8)
        lines = [event(old), event(old, "error"), event(repo="other", result="error"),
                 event(tool="read"), json.dumps(dict(event="start", t=NOW.isoformat()))]
        write(self.log, "\n".join(lines))
        self.assertEqual(self.live()["status"], "ok")
        self.assertEqual(self.live()["latest"], "2026-01-03")
        for line in (event(YESTERDAY, "error"), "Traceback TEST-PRIVATE"):
            write(self.log, "\n".join(lines + [line]))
            item = self.live()
            self.assertEqual(item["status"], "log_error")
            self.assertEqual(item["latest"], "2026-01-03")
            self.assertNotIn("TEST-", item["detail"])

    def test_undated_log_and_adapter(self):
        write(self.log, "Traceback\n" + event(NOW - timedelta(days=8)) + "\n" + event())
        self.assertEqual(self.live()["status"], "ok")
        (self.adapter / "live-edit/render.mjs").unlink()
        self.assertEqual(self.live()["status"], "log_error")
        write(self.adapter / "live-edit/render.mjs", "")
        (self.adapter / "node_modules/playwright").rmdir()
        self.assertEqual(self.live()["status"], "log_error")

    def test_closed_port(self):
        # Port zero cannot host a listener (bind assigns an ephemeral port).
        self.assertEqual(self.items(0)["selfmedia-live"]["status"], "log_error")

    def test_connect_only(self):
        with patch.object(socket, "socket") as factory:
            self.assertTrue(check.listening(18209))
            connection = factory.return_value.__enter__.return_value
            connection.connect.assert_called_once_with(("127.0.0.1", 18209))
            connection.send.assert_not_called()
            connection.sendall.assert_not_called()

    def test_loopback_no_payload(self):
        with socket.socket() as listener:
            try:
                listener.bind(("127.0.0.1", 0))
            except PermissionError:
                self.skipTest("sandbox denies loopback bind")
            listener.listen()
            listener.settimeout(2)
            self.assertEqual(self.items(listener.getsockname()[1])["selfmedia-live"]["status"], "ok")
            with listener.accept()[0] as conn:
                conn.settimeout(2)
                self.assertEqual(conn.recv(1), b"")

    def test_settle_results(self):
        for fields, status, detail in (
                ({}, "ok", "沒有待結算的集數"),
                (dict(result="ok", episode="EP99", rows_added=3), "ok", "EP99 寫入 3 筆，檢查通過"),
                (dict(result="failed", episode="EP99", failed_step=0, error_code="unmapped_quadrant"),
                 "log_error", "EP99 停在第 0 步：unmapped_quadrant，已寫 0 筆"),
                (dict(result="failed", episode="EP99", rows_added=3, failed_step=5, error_code="check_failed"),
                 "log_error", "EP99 停在第 5 步：check_failed，已寫 3 筆"),
                (dict(result="skipped_low_disk", failed_step=0, error_code="low_disk"),
                 "log_error", "未選集 停在第 0 步：low_disk，已寫 0 筆")):
            with self.subTest(detail=detail):
                self.write_settle(**fields)
                item = self.items(0)["daily-settle"]
                self.assertEqual((item["status"], item["detail"], item["expected"]), (status, detail, None))
                self.assertEqual(datetime.fromisoformat(item["latest"]), NOW)

    def test_settle_missed_day_is_stale_even_after_success(self):
        for age, status in ((timedelta(hours=36), "ok"), (timedelta(hours=36, seconds=1), "stale")):
            with self.subTest(age=age):
                self.write_settle((NOW - age).isoformat())
                item = self.items(0)["daily-settle"]
                self.assertEqual(item["status"], status)
                self.assertEqual(item["expected"] and datetime.fromisoformat(item["expected"]),
                                 NOW - timedelta(hours=36) if status == "stale" else None)

    def test_settle_finishing_during_the_check(self):
        self.write_settle((NOW + timedelta(minutes=5)).isoformat())
        self.assertEqual(self.items(0)["daily-settle"]["status"], "ok")

    def test_settle_default_path_matches_the_installed_job(self):
        with patch.object(check, "report", return_value={}) as report, patch("sys.argv", ["prod_check.py"]), \
                patch("builtins.print"):
            check.main()
        self.assertEqual(report.call_args.args[7],
                         Path("/Volumes/JCV-Projects/runtime/jcv-self-media/brain-settle/state/status.json"))

    def test_settle_untrusted_fields_are_redacted(self):
        for fields in (dict(schema="other"), dict(result="TEST-PRIVATE"), dict(rows_added="TEST-PRIVATE"),
                       dict(result="ok", episode="TEST-PRIVATE"),
                       dict(result="failed", failed_step=0, error_code="TEST-PRIVATE"),
                       dict(result="failed", failed_step=0, error_code=None),
                       dict(result="failed", failed_step=0, error_code="low_disk TEST-PRIVATE"),
                       dict(result="other", failed_step=0, error_code="low_disk"),
                       dict(result="failed", failed_step="TEST-PRIVATE", error_code="low_disk"),
                       dict(result="failed", failed_step=-1, error_code="low_disk"),
                       dict(result="failed", failed_step=6, error_code="low_disk"),
                       dict(rows_added=-1), dict(rows_added=1000),
                       dict(ran_at=(NOW + timedelta(minutes=5, seconds=1)).isoformat())):
            with self.subTest(fields=fields):
                self.write_settle(**fields)
                item = self.items(0)["daily-settle"]
                self.assertEqual((item["status"], item["detail"]), ("log_error", "資料格式錯誤"))

    def test_corrupt_inputs_are_isolated(self):
        self.write_drift(current=RK_CURRENT)
        self.write_settle()
        for path, key in ((self.settlements, "strategy-ledger"),
                          (self.receipts / "bad.json", "strategy-ledger"),
                          (self.drift, "rk-macbook"), (self.settle, "daily-settle"),
                          (self.price, "market-data"), (self.log, "selfmedia-live")):
            with self.subTest(path=path.name), patch.object(check, "listening", return_value=True):
                original = path.read_bytes() if path.exists() else None
                write(path, "TEST-PRIVATE")
                items = self.items()
                for name, item in items.items():
                    self.assertEqual(item["status"], "log_error" if key == name else "ok")
                    self.assertNotIn("TEST-", item["detail"])
                path.unlink()
                if original is not None:
                    write(path, original.decode())

    def test_forbidden_inputs(self):
        for path in (self.home / ".config/log", self.home / ".env.test"):
            write(path, event())
            self.log.unlink()
            self.log.symlink_to(path)
            self.assertEqual(self.live()["status"], "log_error")

    def run_cli(self):
        def snapshot():
            return {p: p.stat().st_mtime_ns for p in [self.home, *self.home.rglob("*")]}

        before = snapshot()
        proc = subprocess.run(
            [sys.executable, "-I", "-B", str(SCRIPT), "--ledger", str(self.ledger),
             "--content", str(self.content), "--adapter", str(self.adapter),
             "--port", "0", "--market", str(self.market), "--deploy-drift", str(self.drift),
             "--settle-status", str(self.settle)],
            env=dict(HOME=str(self.home), PATH="/usr/bin:/bin:/usr/sbin:/sbin",
                     TZ="Asia/Taipei", LANG="en_US.UTF-8"),
            cwd="/", stdin=subprocess.DEVNULL, capture_output=True, timeout=5)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        # The sandboxed macOS Python launcher also emits this warning for -V.
        for line in proc.stderr.splitlines():
            self.assertTrue(line.startswith(b"python3: warning: confstr() failed")
                            and b"DARWIN_USER_TEMP_DIR" in line, line)
        self.assertLessEqual(len(proc.stdout), 65536)
        data = json.loads(proc.stdout.decode("utf-8"))
        self.assertEqual(data["schema"], "jcv.prod-check/v1")
        self.assertEqual(data["repo"], "jcv-self-media")
        self.assertEqual(datetime.fromisoformat(data["checked_at"]).utcoffset(), timedelta(hours=8))
        self.assertEqual([i["id"] for i in data["items"]],
                         ["strategy-ledger", "selfmedia-live", "market-data", "rk-macbook", "daily-settle"])
        self.assertEqual([i["status"] for i in data["items"][:3]], ["ok", "log_error", "ok"])
        self.assertEqual(data["items"][1]["latest"], "2026-01-11")
        for item in data["items"]:
            self.assertIn(item["status"], ("ok", "empty", "stale", "log_error"))
            self.assertRegex(item["id"], r"^[a-z0-9-]{1,40}$")
            self.assertLessEqual(len(item["name"]), 30)
            self.assertLessEqual(len(item["detail"]), 200)
            self.assertIsNone(item["expected"])
        self.assertEqual(snapshot(), before)
        return data["items"][3]

    def test_cli_read_only(self):
        self.write_drift(datetime.now(timezone.utc).isoformat(), current=RK_CURRENT)
        self.assertEqual(self.run_cli()["status"], "ok")

    def test_cli_rk_failures_are_isolated(self):
        self.drift.mkdir()
        self.assertEqual(self.run_cli()["status"], "log_error")
        self.drift.rmdir()
        write(self.drift, "{")
        self.assertEqual(self.run_cli()["status"], "log_error")
        self.write_drift("bad timestamp", current=RK_CURRENT)
        self.assertEqual(self.run_cli()["status"], "log_error")


if __name__ == "__main__":
    unittest.main()
