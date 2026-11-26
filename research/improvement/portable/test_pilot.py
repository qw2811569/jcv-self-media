"""驗本機事件入口與實際已保管 RS 資料；P4／網站結果不在此測試冒充。"""

import copy
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
import io
import itertools
import json
from pathlib import Path
import shutil
import tempfile
from threading import Barrier
import unittest
from unittest.mock import patch

import intake
import pilot


class PilotTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.repo = Path(self.temp.name)
        area = self.repo / pilot.AREA
        area.mkdir(parents=True)
        for name in ("policy.json", "sources.json", "contracts.json"):
            shutil.copyfile(pilot.ROOT / pilot.AREA / name, area / name)
        # 六契約的預測窗口 2027-01-01 開始，之後收件會被正確判成 late；測試用固定時鐘，不隨日曆變紅。
        self.clock = datetime(2026, 11, 14, tzinfo=timezone.utc)
        ticks = itertools.count(1)
        clock = patch.object(pilot, "now", side_effect=lambda: (self.clock + timedelta(seconds=next(ticks))).isoformat())
        clock.start()
        self.addCleanup(clock.stop)
        self.policy, self.sources = pilot.config(self.repo)
        self.contracts = pilot.load(area / "contracts.json")
        for source in self.sources:
            path = self.repo / source["path"]
            path.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(pilot.ROOT / source["path"], path)

    def receive(self, item=None, raw=None):
        raw = raw if raw is not None else intake.encoded(item)
        receipt = pilot.receive(io.BytesIO(raw), self.repo)
        saved = self.repo / ".tmp/pilot-v2-intake" / receipt["receipt_id"]
        self.assertEqual((saved / "original.bin").read_bytes(), raw)
        self.assertEqual(receipt["original_sha256"], pilot.sha(raw))
        self.assertEqual((saved / "original.bin").stat().st_mode & 0o777, 0o600)
        self.assertEqual(saved.stat().st_mode & 0o777, 0o700)
        return receipt

    def source_item(self, index=0):
        s = self.sources[index]
        return {"schema": "rs.pilot/v1", "kind": "source", "id": s["id"], "payload": {k: v for k, v in s.items() if k != "id"}}

    def seed(self):
        for i in range(len(self.sources)):
            self.assertEqual(self.receive(self.source_item(i))["disposition"], "received")
        for c in self.contracts:
            self.assertEqual(self.receive(c)["disposition"], "received")

    def test_forecast_received_after_window_start_is_late(self):
        for i in range(len(self.sources)):
            self.receive(self.source_item(i))
        self.clock = datetime(2027, 1, 1, tzinfo=timezone.utc)
        for contract in self.contracts:
            receipt = self.receive(contract)
            late = contract["id"] in ("RS24-A-05", "RS24-A-06")
            self.assertEqual(receipt["disposition"], "needs_supplement" if late else "received", contract["id"])
            self.assertEqual("late" in receipt["errors"], late, contract["id"])

    def test_real_sources_six_contracts_query_and_rebuild(self):
        with patch("socket.socket", side_effect=AssertionError("network forbidden")):
            self.seed()
            first = pilot.query("RS24-A-05", self.repo)
            self.assertEqual(first["record"]["payload"]["registered_at"], None)
            self.assertTrue(intake.timestamp(first["pilot_registered_at"]))
            self.assertEqual(pilot.query("S08", self.repo)["record"]["kind"], "source")
            self.assertEqual(pilot.query("does-not-exist", self.repo)["status"], "not_found")
            self.assertEqual(first, pilot.query("RS24-A-05", self.repo))
            db, events = pilot.index(self.repo)
            self.assertEqual(db.execute("SELECT count(*) FROM objects").fetchone()[0], 15)
            db.close()
            self.assertEqual(len(events), 15)

    def test_duplicate_and_same_id_conflict_keep_original(self):
        self.seed()
        item = self.contracts[0]
        self.assertEqual(self.receive(item)["disposition"], "duplicate")
        # 合法新 blindspot 同 ID 異內容是 conflict，不覆寫第一版。
        item = {"schema": "rs.pilot/v1", "kind": "blindspot", "id": "B-test", "payload": {
            "affected_claims": ["RS24-A-01"], "status": "missing", "reason": "缺官方原件", "owner": "RS", "next_action": "補定位", "expected_sources": ["官方原件"]}}
        self.assertEqual(self.receive(item)["disposition"], "received")
        changed = copy.deepcopy(item)
        changed["payload"]["reason"] = "另一內容"
        self.assertEqual(self.receive(changed)["disposition"], "conflict")
        self.assertEqual(pilot.query("B-test", self.repo)["record"], item)
        self.assertEqual(len(pilot.read_events(self.repo)), 18)

    def test_concurrent_duplicate_creates_one_record(self):
        item = self.source_item()
        # 兩個真 mkdir 呼叫同時開始，固定重現第一次收件的初始化競爭。
        barrier, mkdir = Barrier(2), Path.mkdir

        def simultaneous_mkdir(path, *args, **kwargs):
            if path == self.repo / ".tmp":
                barrier.wait(timeout=10)
            return mkdir(path, *args, **kwargs)

        with patch.object(Path, "mkdir", simultaneous_mkdir), ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(lambda _: pilot.receive(io.BytesIO(intake.encoded(item)), self.repo), range(2)))
        self.assertEqual(sorted(r["disposition"] for r in results), ["duplicate", "received"])
        self.assertEqual(len(pilot.records(pilot.read_events(self.repo))), 1)

    def test_missing_snapshot_and_real_source_revision(self):
        item = self.source_item()
        path = self.repo / item["payload"]["path"]
        original = path.read_bytes()
        path.unlink()
        self.assertIn("missing_snapshot", self.receive(item)["errors"])
        path.write_bytes(original + b"\n")
        self.assertIn("source_revision", self.receive(item)["errors"])
        self.assertEqual(len(pilot.records(pilot.read_events(self.repo))), 0)

    def test_unknown_fields_secret_and_oversized_stay_private(self):
        item = self.source_item()
        item["paid_original"] = "不可外送 canary"
        self.assertEqual(self.receive(item)["disposition"], "needs_supplement")
        raw = b'{"api_key":"' + b"canary" * 8 + b'"}'
        self.assertEqual(self.receive(raw=raw)["disposition"], "quarantined")
        self.assertEqual(self.receive(raw=b"x" * (intake.MAX_PARSE_BYTES + 1))["disposition"], "quarantined")
        for e in pilot.read_events(self.repo):
            self.assertIsNone(e["record"])
            self.assertNotIn("canary", json.dumps(e))

    def test_changed_contract_and_fake_registry_rejected(self):
        self.seed()
        for key, value in (("statement", "改寫原陳述"), ("registered_at", "2026-11-14T00:00:00+08:00"), ("p_internal", 0.9)):
            c = copy.deepcopy(self.contracts[4])
            c["payload"][key] = value
            self.assertEqual(self.receive(c)["disposition"], "conflict")
        self.assertEqual(pilot.query("RS24-A-05", self.repo)["record"], self.contracts[4])

    def test_append_correction_preserves_original_and_is_queryable(self):
        self.seed()
        original = self.contracts[0]
        correction = {"schema": "rs.pilot/v1", "kind": "correction", "id": "CORR-test", "payload": {
            "target_id": original["id"], "target_sha256": intake.fingerprint(original), "reason": "測試追加說明，非真實訂正", "replacement_ref": "無；保留原契約"}}
        self.assertEqual(self.receive(correction)["disposition"], "received")
        result = pilot.query(original["id"], self.repo)
        self.assertEqual(result["record"], original)
        self.assertEqual(result["related"], [correction])

    def test_history_tamper_or_symlink_fails_closed(self):
        self.seed()
        path = sorted((self.repo / pilot.AREA / "events").glob("*.json"))[0]
        event = pilot.load(path)
        event["disposition"] = "duplicate"
        path.write_bytes(intake.encoded(event))
        with self.assertRaises(ValueError):
            pilot.query("S04", self.repo)

    def test_true_historical_calculations_daily_forecasts_pending(self):
        self.seed()
        # RS-43：日報 ID 尾碼是含產生時間的指紋；固定時間讓它不隨每次執行變動，免得偶爾撞上卡號樣式。
        with patch("socket.socket", side_effect=AssertionError("network forbidden")), \
                patch("pilot.now", return_value="2026-11-19T04:00:00+00:00"):
            report = pilot.daily(self.repo)
        self.assertEqual(report["generated_at"], "2026-11-19T04:00:00+00:00")
        self.assertEqual(report["coverage"]["formal_forecasts"], 0)
        rows = {r["claim_id"]: r for r in report["checks"]}
        self.assertEqual(rows["RS24-A-01"]["observations"], ["1259410", "911645"])
        self.assertEqual(rows["RS24-A-03"]["observations"], ["-27.61"])
        self.assertEqual(rows["RS24-A-04"]["observations"], ["31.36"])
        self.assertEqual(rows["RS24-A-02"]["status"], "unverified")
        for row in rows.values():
            self.assertIsNone(row["result"])
        for identifier in ("RS24-A-05", "RS24-A-06"):
            self.assertEqual(rows[identifier]["phase"], "pending")
        self.assertEqual(report["p4_status"], "awaiting_JC46_JC44")

    def test_stale_and_missing_probe_are_receipted(self):
        missing = pilot.probe("NO-SNAPSHOT", "2026-11-14", self.repo)
        stale = pilot.probe("S08", "2026-11-14", self.repo)
        self.assertEqual(missing["payload"]["reason_codes"], ["missing_snapshot"])
        self.assertEqual(stale["payload"]["reason_codes"], ["stale_snapshot"])
        self.assertEqual(len(pilot.read_events(self.repo)), 2)

    def test_public_projection_excludes_raw_contracts_and_blindspot_text(self):
        self.seed()
        projection = pilot.projection(self.repo)
        self.assertEqual(len(projection["records"]), 6)
        for row in projection["records"]:
            self.assertEqual(set(row), set(self.policy["share_fields"]))
        encoded = json.dumps(projection)
        for canary in ("internal_path", "numeric_contract", "stock-reports", "471241", "911645", "/home/"):
            self.assertNotIn(canary, encoded)

    def test_untrusted_producer_result_rejected(self):
        item = {"schema": "rs.pilot/v1", "kind": "reconciliation", "id": "fake-hit", "payload": {"result": "hit"}}
        self.assertIn("producer_only_kind", self.receive(item)["errors"])

    def test_bad_kind_keeps_failure_receipt_without_echoing_input(self):
        item = {"schema": "rs.pilot/v1", "kind": [], "id": "invalid-kind", "payload": {}}
        receipt = self.receive(item)
        self.assertEqual(receipt["disposition"], "needs_supplement")
        self.assertEqual(receipt["errors"], ["envelope_fields_or_format"])

    def test_malformed_contract_and_correction_always_leave_receipts(self):
        self.seed()
        for key, value in (("evidence_refs", None), ("evidence_refs", 7), ("public_sources", [None]), ("rule", {"id": []})):
            item = copy.deepcopy(self.contracts[0])
            item["payload"][key] = value
            receipt = self.receive(item)
            self.assertEqual(receipt["disposition"], "conflict")
            self.assertIn("contract_not_frozen_version", receipt["errors"])
        item = {"schema": "rs.pilot/v1", "kind": "correction", "id": "CORR-bad-target", "payload": {
            "target_id": [], "target_sha256": "0" * 64, "reason": "錯型別負件", "replacement_ref": "無"}}
        receipt = self.receive(item)
        self.assertEqual(receipt["disposition"], "needs_supplement")
        self.assertEqual(receipt["errors"], ["correction_target"])


if __name__ == "__main__":
    unittest.main()
