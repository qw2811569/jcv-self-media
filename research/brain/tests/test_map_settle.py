from datetime import date, timedelta
import json
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import map_settle as maps


class FixtureStore:
    def __init__(self):
        start = date(2026, 9, 1)
        self.days = [(start + timedelta(days=offset)).isoformat() for offset in range(120)
                     if (start + timedelta(days=offset)).weekday() < 5]
        self.prices = {}
        self.gaps = []

    def sessions(self, start, end, *, as_of):
        return [day for day in self.days if start <= day <= end and
                day + "T17:30:00+08:00" <= as_of]

    def coverage(self, dataset, code, start, end, *, as_of):
        return {"missing_dates": [day for day in self.gaps if start <= day <= end], "reason": None}

    def rows(self, dataset, code, start, end, *, as_of):
        if dataset not in ("price", "index_tr"):
            raise AssertionError(dataset)
        return [{"dataset": dataset, "code": code, "date": day, "revision": 0,
                 "values": {"close": self.prices[code, day]}, "source": {"kind": "fixture"},
                 "available_at": day + "T17:30:00+08:00"}
                for day in self.sessions(start, end, as_of=as_of) if (code, day) in self.prices]


class MapTests(unittest.TestCase):
    imported = "2026-12-20T00:00:00+00:00"

    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()
        self.store = FixtureStore()
        days = self.store.days
        self.cutoff = days[3]
        self.args = SimpleNamespace(repo=self.root, commit=maps.LEGACY_COMMIT, path=maps.LEGACY_PATH,
                                    evidence=self.root / "evidence.json", data_dir=self.root / "private",
                                    cutoff=self.cutoff, reference_cutoff=None, as_of=maps.as_of(days[-1]),
                                    direction_policy="explicit_only", window_policy="explicit_only",
                                    release_manifest=None, release_receipt=None, approved_copy=None)
        self.bundle = {"schema": "imap.judgment/v2", "bundleId": "fixture", "directions": []}
        for index, (code, signal, duration, last) in enumerate((
                ("9991", "偏多", 5, "115"), ("9992", "偏空", 40, "102"),
                ("9993", "偏多", 60, "98"), ("9994", "industry", None, None))):
            cell = {"reason": "合成", "level": 0.5, "observedAt": days[2], "validUntil": days[-1]}
            if duration:
                cell["window"] = {"start": days[4], "end": days[3 + duration]}
                self.store.prices[code, days[3 + duration]] = last
                self.store.prices["TAIEX_TR", days[3 + duration]] = "105"
            self.store.prices[code, self.cutoff] = "100"
            self.bundle["directions"].append({"id": index + 1, "direction": signal,
                                              "representative": {"code": code},
                                              "factors": {key: dict(cell) for key in maps.claims.MAP_FACTORS}})
        self.store.prices["TAIEX_TR", self.cutoff] = "100"

    def execute(self):
        raw = maps.claims.encode(self.bundle)
        digest = maps.claims.sha256(raw)
        self.args.evidence.write_text(json.dumps({
            "schema": "brain-claim-evidence/v1", "source_sha256": digest,
            "written_at": {"value": "2026-10-09T12:00:00+08:00", "proof_kind": "remote_observation",
                           "proof_ref": "https://example.invalid/events/1"}}))
        source = maps.claims.source_ref("fixture", self.args.commit, "judgment/fixture.json", raw)
        with patch.object(maps, "LEGACY_SHA", digest), patch.object(maps.claims, "git_blob", return_value=raw):
            if self.bundle["bundleId"] == maps.LEGACY_ID:
                report = maps.run(self.args, self.store, "a" * 40, self.imported)
            else:
                batch = maps.legacy_claims(self.bundle, source, self.args.evidence, self.imported)
                with patch.object(maps, "load_bundle", return_value=(self.bundle, batch, source)):
                    report = maps.run(self.args, self.store, "a" * 40, self.imported)
        output = json.dumps(report, ensure_ascii=False)
        for forbidden in ("買進 賣出 推薦 建議 加碼 減碼 目標價 進場 出場 停損 停利".split()
                          + ["9991", "9992", "9993", "9994", "合成"]):
            self.assertNotIn(forbidden, output)
        return report

    def ledger(self, name):
        return [json.loads(line) for line in (self.args.data_dir / name).read_bytes().splitlines()]

    def test_grouping_known_answers_and_byte_identical_rerun(self):
        report = self.execute()
        self.assertEqual(report["count"], 4)
        for horizon, verdict, pp in (("short", "hit", 10), ("swing", "hit", -3),
                                     ("medium", "miss", -7), ("unclassified", "unknown", None)):
            group = report["horizons"][horizon]
            self.assertEqual((group["count"], group[verdict], group["time_grade"]["B"][verdict]), (1, 1, 1))
            self.assertEqual(group["time_grade"]["A"]["count"], 0)
            self.assertEqual((group["mean_excess_pp"], group["median_excess_pp"]), (pp, pp))
        rows = self.ledger("map-settlements.jsonl")
        self.assertEqual(len(rows), 4)
        for row in rows:
            self.assertEqual(len(row["claim_ids"]), 4)
            self.assertEqual(set(row["levels"]), set(maps.claims.MAP_FACTORS))
            self.assertEqual(row["schema"], "brain-map-settlement/v1")
            self.assertFalse(row["big"])
            self.assertEqual(row["cutoff"]["basis"], "指定")
            schema = json.loads((Path(maps.__file__).parent / "schema/brain-map-settlement-v1.json").read_bytes())
            self.assertLessEqual(set(schema["required"]), row.keys())
            for key, spec in schema["properties"].items():
                if key in row and "enum" in spec:
                    self.assertIn(row[key], spec["enum"])
        claims = self.ledger("claims.jsonl")
        self.assertEqual(len(claims), 16)
        self.assertTrue(all(row["published_at"]["value"] is None and row["time_grade"] == "B" for row in claims))
        paths = [self.args.data_dir / name for name in ("map-settlements.jsonl", "claims.jsonl")]
        before = [path.read_bytes() for path in paths]
        self.imported = "2026-12-21T00:00:00+00:00"
        self.assertEqual(maps.settle.json_bytes(report), maps.settle.json_bytes(self.execute()))
        self.assertEqual(before, [path.read_bytes() for path in paths])

    def test_fixed_windows_holiday_cutoff_and_pending(self):
        self.args.cutoff = "2026-09-06"
        self.args.window_policy = "fixed_from_cutoff"
        self.args.direction_policy = "representative_long"
        self.args.as_of = maps.as_of(self.store.days[8])
        report = self.execute()
        self.assertEqual(report["policy_basis"], "推定")
        self.assertEqual(report["count"], 12)
        for horizon in ("swing", "medium"):
            self.assertEqual(report["horizons"][horizon]["pending"], 4)
        row = self.ledger("map-settlements.jsonl")[0]
        self.assertEqual((row["prices"]["base"]["date"], row["window"]["start"], row["window"]["end"]),
                         ("2026-09-04", "2026-09-07", self.store.days[8]))
        self.assertEqual(row["verdict"], "hit")
        self.assertTrue(all(item["direction"] == "long" for item in self.ledger("map-settlements.jsonl")))

    def test_unknown_direction_missing_close_zero_and_open_window(self):
        self.bundle["directions"][0]["direction"] = "industry"
        del self.store.prices["9992", self.store.days[43]]
        self.store.prices["9993", self.store.days[63]] = "105"
        groups = self.execute()["horizons"]
        self.assertEqual(groups["short"]["unknown"], 1)
        self.assertEqual(groups["swing"]["unknown"], 1)
        self.assertEqual(groups["medium"]["miss"], 1)
        self.args.as_of = maps.as_of(self.store.days[6])
        self.assertEqual(sum(group["pending"] for group in self.execute()["horizons"].values()), 3)

    def test_two_starts_pending_excluded_from_scores_and_private_numbers(self):
        self.bundle["bundleId"] = maps.LEGACY_ID
        self.args.cutoff, self.args.reference_cutoff = "2026-10-08", "2026-09-29"
        self.args.direction_policy, self.args.window_policy = "representative_long", "fixed_from_cutoff"
        self.args.as_of = maps.as_of("2026-12-01")
        for day in self.store.days:
            self.store.prices["TAIEX_TR", day] = "100"
            self.store.prices["9991", day] = "100" if day <= "2026-10-08" else "102"
        report = self.execute()
        self.assertEqual(report["primary"]["cutoff_basis"], "外部可驗寫作時間")
        self.assertEqual(report["reference"]["label"], "自述起點，參考")
        self.assertEqual(report["primary"]["horizons"]["swing"]["pending"], 4)
        self.assertEqual(report["reference"]["horizons"]["swing"]["pending"], 0)
        medium = report["primary"]["horizons"]["medium"]
        self.assertEqual((medium["hit"], medium["miss"], medium["mean_excess_pp"]), (0, 0, None))
        path = self.args.data_dir / "map-excess-table.json"
        numbers = json.loads(path.read_bytes())
        self.assertNotIn("verdict", path.read_text())
        columns = numbers["rows"][0]["horizons"]
        self.assertEqual((columns["short"]["primary"]["excess_pp"], columns["short"]["reference"]["excess_pp"]),
                         (2, 0))
        self.assertEqual(columns["medium"]["primary"]["to_date_excess_pp"], 2)
        self.assertEqual(columns["medium"]["primary"]["note"], "未到期，不算數")
        before = (self.args.data_dir / "map-settlements.jsonl").read_bytes()
        self.execute()
        self.assertEqual(before, (self.args.data_dir / "map-settlements.jsonl").read_bytes())

    def test_unsigned_exception_exact_bytes_and_git_path_guards(self):
        self.bundle["bundleId"] = maps.LEGACY_ID
        raw = maps.claims.encode(self.bundle)
        with patch.object(maps.claims, "git_blob", return_value=raw):
            with self.assertRaisesRegex(ValueError, "legacy_source_mismatch"):
                maps.load_bundle(self.args, self.imported)
        self.bundle["bundleId"] = "fixture-adopted"
        with patch.object(maps.claims, "git_blob", return_value=maps.claims.encode(self.bundle)):
            with self.assertRaisesRegex(ValueError, "missing_map_release_evidence"):
                maps.load_bundle(self.args, self.imported)
        (self.root / ".git").mkdir()
        with self.assertRaises(ValueError):
            maps.checked_root(self.root / "output")
        (self.root / ".git").rmdir()
        (self.root / "alias").symlink_to(self.root)
        with self.assertRaises(ValueError):
            maps.checked_root(self.root / "alias/output")

    def test_rejects_mixed_policy_or_unapproved_september_cutoffs(self):
        self.execute()
        path = self.args.data_dir / "map-settlements.jsonl"
        before = path.read_bytes()
        self.args.window_policy = "fixed_from_cutoff"
        with self.assertRaisesRegex(ValueError, "policy_or_cutoff_conflict"):
            self.execute()
        self.assertEqual(before, path.read_bytes())
        self.bundle["bundleId"] = maps.LEGACY_ID
        for primary, reference, direction in ((maps.ARCHIVE_DATE, None, "representative_long"),
                                              (maps.REFERENCE_DATE, maps.REFERENCE_DATE, "representative_long"),
                                              (maps.ARCHIVE_DATE, maps.REFERENCE_DATE, "explicit_only")):
            self.args.cutoff, self.args.reference_cutoff, self.args.direction_policy = primary, reference, direction
            with self.assertRaisesRegex(ValueError, "invalid_september_comparison"):
                self.execute()

    def test_pending_revision_and_calendar_gap(self):
        self.args.as_of = self.store.days[8] + "T17:29:59+08:00"
        self.execute()
        rows = self.ledger("map-settlements.jsonl")
        self.assertFalse(any(row["horizon"] == "unclassified" and row["verdict"] == "pending" for row in rows))
        self.assertFalse(any(row["horizon"] == "awaiting_calendar" for row in rows))
        self.args.as_of = maps.as_of(self.store.days[-1])
        self.execute()
        revised = [row for row in self.ledger("map-settlements.jsonl") if row["direction_id"] == 1]
        self.assertEqual([row["verdict"] for row in revised], ["pending", "hit"])
        self.assertEqual(revised[-1]["supersedes"], revised[0]["inputs_sha256"])
        self.store.gaps = [self.store.days[5]]
        self.assertEqual(self.execute()["horizons"]["short"]["unknown"], 1)


if __name__ == "__main__":
    unittest.main()
