#!/usr/bin/env python3
"""Pinned-intake company-profile replay: one narrow historical entry point.

`fetch_company_maps` normally demands that every company-profile row carries the
selection as-of 出表日期.  That gate stays.  These tests pin the only sanctioned
way around it: replaying the master **exactly as it was observed** at a pinned
postclose intake, where the whole chain
(intake -> sector-board receipt -> content-addressed raw bodies) re-hashes to the
values the original run recorded.

The negative half is the point.  An operator who hand-picks a raw body and types
an as-of next to it must be rejected, or the replay entry point becomes a way to
launder any snapshot into any week.
"""
from __future__ import annotations

from datetime import date, datetime, timedelta
import hashlib
import importlib.util
import json
from pathlib import Path
import shutil
import tempfile
import unittest
from unittest import mock
from zoneinfo import ZoneInfo


PODCAST_DIR = Path(__file__).resolve().parents[1]
MODULE_PATH = PODCAST_DIR / "tools" / "scan_biaotai.py"
SPEC = importlib.util.spec_from_file_location("scan_biaotai_replay", MODULE_PATH)
assert SPEC and SPEC.loader
SCAN = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(SCAN)

TAIPEI = ZoneInfo("Asia/Taipei")

# The real EP52 postclose intake.  Read-only in every test below.
EP52_INTAKE = PODCAST_DIR / "ep52" / "editorial-intake.postclose-delta.json"
# Independently re-derived from the file bytes below; the caller must name it.
EP52_INTAKE_SHA = (
    "e177561ab1cb5d71fd2c1a9f87ec44575de1f78d87a39fb399caba431566a524"
)
EP52_BOARD_SHA = "b1b1dda084b8181653a46190fa19ac8a5dc190c25d66a4e8a7060540265c3c36"
EP52_TWSE_RAW_SHA = "4fce472e45cc7d693ec9a790531b968b8bfe0bc38ce62798b7e71941dbff04d3"
EP52_TPEX_RAW_SHA = "03102140024669dea4e27ab3a8795063e1cb857e55a063c9c234eb7d3113a398"
EP52_RECENT_RAW_SHA = "28319f92bd8fd8c7b4d9d9702a3f9280c67972fe1906348c08bb028f3cd1246d"
EP52_SLOT = date(2026, 9, 4)
EP52_SESSIONS = [
    date(2026, 8, 28),
    date(2026, 8, 31),
    date(2026, 9, 1),
    date(2026, 9, 2),
    date(2026, 9, 3),
    date(2026, 9, 4),
]
EP52_REPLAYED_AT = datetime(2026, 9, 6, 21, 0, 0, tzinfo=TAIPEI)
EP58_INTAKE = PODCAST_DIR / "ep58" / "editorial-intake.postclose-delta.json"
EP58_INTAKE_SHA = "5157b19de415aef24fd335297b6723b3b205cc92ab7e9a7a55deb4979acd3b1f"


def sha256_bytes(payload: bytes) -> str:
    return hashlib.sha256(payload).hexdigest()


def write_content_addressed(raw_dir: Path, payload: object) -> str:
    body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    digest = sha256_bytes(body)
    (raw_dir / f"{digest}.json").write_bytes(body)
    return digest


class ReplayFixture:
    """A minimal but structurally real podcast tree: ep99 + data/raw."""

    SESSIONS = [
        date(2026, 9, 1),
        date(2026, 9, 2),
        date(2026, 9, 3),
        date(2026, 9, 4),
    ]
    SLOT = date(2026, 9, 4)
    SNAPSHOT_AT = "2026-09-04 18:47:25"

    def __init__(self, root: Path) -> None:
        self.root = root
        self.episode_dir = root / "ep99"
        self.raw_dir = root / "data" / "raw"
        self.episode_dir.mkdir(parents=True)
        self.raw_dir.mkdir(parents=True)
        self.twse_rows = [
            {
                "出表日期": "1150903",
                "公司代號": "1101",
                "公司簡稱": "台泥",
                "產業別": "01",
                "實收資本額": "77231817420",
                "普通股每股面額": "新台幣                 10.0000元",
                "已發行普通股數或TDR原股發行股數": "7523181742",
            },
            {
                "出表日期": "1150903",
                "公司代號": "2330",
                "公司簡稱": "台積電",
                "產業別": "24",
                "實收資本額": "259336000000",
                "普通股每股面額": "新台幣                 10.0000元",
                "已發行普通股數或TDR原股發行股數": "25933600000",
            },
        ]
        self.tpex_rows = [
            {
                "Date": "1150904",
                "SecuritiesCompanyCode": "1240",
                "CompanyAbbreviation": "茂生農經",
                "SecuritiesIndustryCode": "33",
                "IssueShares": "44232373",
                "Paidin.Capital.NTDollars": "442323730",
                "ParValueOfCommonStock": "10.0000",
            },
        ]
        self.recent_body = {
            "stat": "OK",
            "date": None,
            "fields": ["公司代號", "公司簡稱", "股票上市買賣日期"],
            "data": [["7855", "和運租車", "115.08.11"]],
        }
        self.twse_sha = write_content_addressed(self.raw_dir, self.twse_rows)
        self.tpex_sha = write_content_addressed(self.raw_dir, self.tpex_rows)
        self.recent_sha = write_content_addressed(self.raw_dir, self.recent_body)
        self.board = self.build_board()
        self.intake = self.build_intake()
        self.write()

    def build_board(self) -> dict:
        return {
            "schema_version": "sector-board/v1",
            "episode": 99,
            "window": {
                "kind": "multi_day",
                "baseline_date": "2026-08-28",
                "session_dates": [day.isoformat() for day in self.SESSIONS],
                "as_of": self.SLOT.isoformat(),
                "fetched_at": self.SNAPSHOT_AT,
            },
            "scan_contract": {"ordinary_rule_id": "ordinary-share@2026-07-26"},
            "source_evidence": [
                {
                    "source_id": "twse_master",
                    "role": "master",
                    "market": "twse",
                    "metric_paths": ["scan_contract.ordinary_rule_id"],
                    "endpoint": "TWSE t187ap03_L",
                    "returned_date": "2026-09-03",
                    "raw_sha256": self.twse_sha,
                    "fetched_at": self.SNAPSHOT_AT,
                },
                {
                    "source_id": "tpex_master",
                    "role": "master",
                    "market": "tpex",
                    "metric_paths": ["scan_contract.ordinary_rule_id"],
                    "endpoint": "TPEx mopsfin_t187ap03_O",
                    "returned_date": "2026-09-04",
                    "raw_sha256": self.tpex_sha,
                    "fetched_at": self.SNAPSHOT_AT,
                },
                {
                    "source_id": "twse_recent_listings",
                    "role": "master",
                    "market": "twse",
                    "metric_paths": ["scan_contract.ordinary_rule_id"],
                    "endpoint": "TWSE company/newlisting",
                    "returned_date": "2026-09-04",
                    "raw_sha256": self.recent_sha,
                    "fetched_at": self.SNAPSHOT_AT,
                    "date_semantics": "request_as_of_endpoint_response_date_null",
                    "fallback_codes_used": [],
                },
            ],
            "rows": [],
        }

    def board_path(self) -> Path:
        return self.episode_dir / "sector-board.postclose.json"

    def intake_path(self) -> Path:
        return self.episode_dir / "editorial-intake.postclose-delta.json"

    def build_intake(self) -> dict:
        return {
            "schema_version": "editorial-intake/postclose-delta-v1",
            "episode": "EP99",
            "phase": "postclose_delta",
            "air_date": "2026-09-04(Fri)",
            "built_at": "2026-09-04T18:47:37+08:00",
            "current_source_receipts": [
                {
                    "id": "current_sector_board",
                    "role": "closing_candidate_delta",
                    "path": "ep99/sector-board.postclose.json",
                    "sha256": "PLACEHOLDER",
                    "validation": "PASS_FULL_MARKET",
                },
            ],
        }

    def write(self) -> None:
        board_bytes = json.dumps(self.board, ensure_ascii=False).encode("utf-8")
        self.board_path().write_bytes(board_bytes)
        self.intake["current_source_receipts"][0]["sha256"] = sha256_bytes(board_bytes)
        self.intake_path().write_bytes(
            json.dumps(self.intake, ensure_ascii=False).encode("utf-8")
        )

    def intake_sha(self) -> str:
        return sha256_bytes(self.intake_path().read_bytes())

    def evidence(self, source_id: str) -> dict:
        return next(
            row for row in self.board["source_evidence"]
            if row["source_id"] == source_id
        )

    def load(self, **overrides):
        kwargs = {
            "episode": 99,
            "selection_slot_date": self.SLOT,
            "market_as_of_date": self.SLOT,
            "trading_sessions": self.SESSIONS,
            "podcast_dir": self.root,
            "now_taipei": datetime(2026, 9, 6, 21, 0, tzinfo=TAIPEI),
            "expected_intake_sha256": self.intake_sha(),
        }
        kwargs.update(overrides)
        path = kwargs.pop("intake_path", self.intake_path())
        return SCAN.load_company_profile_replay(path, **kwargs)


class LiveExactDateGateStaysTests(unittest.TestCase):
    """Repro: an ordinary live run on 2026-09-06 cannot satisfy a 2026-09-04 as-of."""

    def test_live_fetch_rejects_a_later_published_master(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            cache = Path(temporary)
            fetcher = SCAN.OfficialFetcher(cache)
            live_json = json.dumps([{
                "出表日期": "1150906",
                "公司代號": "1101",
                "公司簡稱": "台泥",
                "產業別": "01",
                "已發行普通股數或TDR原股發行股數": "7523181742",
            }]).encode()
            live_csv = (
                "出表日期,公司代號,公司簡稱,產業別,已發行普通股數或TDR原股發行股數\n"
                "1150906,1101,台泥,01,7523181742\n"
            ).encode()
            bodies = [live_json] + [live_csv] * 4
            with mock.patch.object(
                SCAN.urllib.request,
                "urlopen",
                side_effect=[__import__("io").BytesIO(body) for body in bodies],
            ):
                with mock.patch.object(SCAN.time, "sleep"):
                    with self.assertRaises(SCAN.DataAbort) as caught:
                        SCAN.fetch_company_maps(fetcher, date(2026, 9, 4))
            self.assertIn("1150906", str(caught.exception))
            self.assertNotIn("replay", str(caught.exception).lower())


class RealEp52ObservationReplayTests(unittest.TestCase):
    """The actual EP52 evidence chain, replayed with no network at all."""

    def load(self):
        return SCAN.load_company_profile_replay(
            EP52_INTAKE,
            episode=52,
            selection_slot_date=EP52_SLOT,
            market_as_of_date=EP52_SLOT,
            trading_sessions=EP52_SESSIONS,
            podcast_dir=PODCAST_DIR,
            now_taipei=EP52_REPLAYED_AT,
            expected_intake_sha256=EP52_INTAKE_SHA,
        )

    def test_pinned_chain_reproduces_the_observed_master(self) -> None:
        replay = self.load()
        witness = replay.witness
        self.assertEqual(
            witness["contract_version"],
            SCAN.COMPANY_PROFILE_REPLAY_CONTRACT_VERSION,
        )
        self.assertIs(witness["claims_live_same_day_source"], False)
        self.assertEqual(witness["intake"]["sha256"], EP52_INTAKE_SHA)
        self.assertEqual(witness["sector_board"]["sha256"], EP52_BOARD_SHA)
        self.assertEqual(
            witness["sector_board"]["snapshot_fetched_at"], "2026-09-04 18:47:25"
        )
        self.assertEqual(witness["replayed_at"], EP52_REPLAYED_AT.isoformat())

        twse = witness["sources"]["twse_master"]
        self.assertEqual(twse["raw_sha256"], EP52_TWSE_RAW_SHA)
        self.assertEqual(twse["reporting_date"], "2026-09-03")
        self.assertEqual(twse["observed_at"], "2026-09-04 18:47:25")
        self.assertEqual(twse["reporting_lag_sessions"], 1)
        self.assertEqual(twse["row_count"], 1094)

        tpex = witness["sources"]["tpex_master"]
        self.assertEqual(tpex["raw_sha256"], EP52_TPEX_RAW_SHA)
        self.assertEqual(tpex["reporting_date"], "2026-09-04")
        self.assertEqual(tpex["reporting_lag_sessions"], 0)
        self.assertEqual(tpex["row_count"], 890)

        recent = witness["sources"]["twse_recent_listings"]
        self.assertEqual(recent["raw_sha256"], EP52_RECENT_RAW_SHA)
        self.assertEqual(recent["reporting_date"], "2026-09-04")

    def test_company_maps_come_from_the_replay_with_zero_network(self) -> None:
        replay = self.load()
        with tempfile.TemporaryDirectory() as temporary:
            cache = Path(temporary)
            fetcher = SCAN.OfficialFetcher(cache)
            with mock.patch.object(
                SCAN.urllib.request,
                "urlopen",
                side_effect=AssertionError("replay must not touch the network"),
            ):
                with mock.patch.object(
                    SCAN.subprocess,
                    "run",
                    side_effect=AssertionError("replay must not shell out to curl"),
                ):
                    companies = SCAN.fetch_company_maps(
                        fetcher, EP52_SLOT, replay=replay
                    )
            self.assertFalse((cache / "twse_ind.json").exists())
            self.assertFalse((cache / "tpex_ind.json").exists())

        # Shares still come from the official per-market field, never derived.
        self.assertEqual(
            companies["上市"]["1101"]["issued_common_shares"], 7523181742.0
        )
        self.assertEqual(
            companies["上市"]["1101"]["issued_common_shares_field"],
            "已發行普通股數或TDR原股發行股數",
        )
        self.assertIn("2330", companies["上市"])
        self.assertIn("1240", companies["上櫃"])
        self.assertEqual(
            companies["上櫃"]["1240"]["issued_common_shares_field"], "IssueShares"
        )
        # A one-session-stale master must not be the reason any company lacks a
        # share denominator.  (Codes that the live path would also leave without
        # shares are a separate, pre-existing condition and are asserted to be
        # attributable to a listing date the replayed master already covered.)
        fallback_codes = set(replay.witness["recent_listing_fallback_codes"])
        twse_reporting = date.fromisoformat(
            replay.witness["sources"]["twse_master"]["reporting_date"]
        )
        for market, rows in companies.items():
            for stock_id, company in rows.items():
                if company["issued_common_shares"] is not None:
                    continue
                self.assertEqual(market, "上市", f"{market} {stock_id}")
                self.assertIn(stock_id, fallback_codes)
                self.assertLessEqual(
                    date.fromisoformat(company["listed_at"]),
                    twse_reporting,
                    f"{stock_id} 沒有股數是回放 master 落後造成的",
                )

    def test_receipts_never_present_the_replay_as_a_live_same_day_source(self) -> None:
        replay = self.load()
        with tempfile.TemporaryDirectory() as temporary:
            fetcher = SCAN.OfficialFetcher(Path(temporary))
            SCAN.fetch_company_maps(fetcher, EP52_SLOT, replay=replay)
        registered = {
            name: source for name, source in fetcher.sources.items()
            if "ind" in name or "newlisting" in name
        }
        self.assertTrue(registered)
        for name, source in registered.items():
            self.assertEqual(
                source["transport"], "replay_pinned_intake", name
            )
            self.assertFalse(source["cache_hit"], name)
            self.assertIn("reporting_date", source)
            self.assertIn("observed_at", source)
            self.assertIn("replayed_at", source)
            self.assertEqual(source["replay_intake_sha256"], replay.witness["intake"]["sha256"])


class ClosedFridayPinnedIntakeTests(unittest.TestCase):
    def test_ep58_holiday_slot_uses_prior_actual_session_without_lookahead(self) -> None:
        replay = SCAN.load_company_profile_replay(
            EP58_INTAKE,
            episode=58,
            selection_slot_date=date(2026, 9, 25),
            market_as_of_date=date(2026, 9, 24),
            trading_sessions=[date(2026, 9, day) for day in (18, 21, 22, 23, 24)],
            podcast_dir=PODCAST_DIR,
            now_taipei=datetime(2026, 9, 25, 21, 0, tzinfo=TAIPEI),
            expected_intake_sha256=EP58_INTAKE_SHA,
        )
        self.assertTrue(replay.witness["holiday_slot_replay"])
        self.assertFalse(replay.witness["claims_live_same_day_source"])
        self.assertEqual(replay.witness["sources"]["tpex_master"]["reporting_date"], "2026-09-24")
        self.assertEqual(replay.witness["sources"]["tpex_master"]["row_count"], 893)

    def test_holiday_slot_still_rejects_unpinned_intake(self) -> None:
        with self.assertRaisesRegex(SCAN.DataAbort, "intake sha256 不符"):
            SCAN.load_company_profile_replay(
                EP58_INTAKE,
                episode=58,
                selection_slot_date=date(2026, 9, 25),
                market_as_of_date=date(2026, 9, 24),
                trading_sessions=[date(2026, 9, day) for day in (18, 21, 22, 23, 24)],
                podcast_dir=PODCAST_DIR,
                now_taipei=datetime(2026, 9, 25, 21, 0, tzinfo=TAIPEI),
                expected_intake_sha256="0" * 64,
            )


class ReplayFailsClosedTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.fixture = ReplayFixture(Path(self.temporary.name))

    def assert_rejected(self, needle: str, **overrides) -> None:
        with self.assertRaises(SCAN.DataAbort) as caught:
            self.fixture.load(**overrides)
        self.assertIn(needle, str(caught.exception))

    def test_valid_fixture_is_accepted(self) -> None:
        replay = self.fixture.load()
        self.assertEqual(
            replay.witness["sources"]["twse_master"]["reporting_date"], "2026-09-03"
        )

    def test_tampered_sector_board_bytes_are_rejected(self) -> None:
        board = json.loads(self.fixture.board_path().read_text(encoding="utf-8"))
        board["rows"] = [{"code": "9999"}]
        self.fixture.board_path().write_text(
            json.dumps(board, ensure_ascii=False), encoding="utf-8"
        )
        self.assert_rejected("sector-board sha256")

    def test_tampered_raw_body_is_rejected(self) -> None:
        raw = self.fixture.raw_dir / f"{self.fixture.twse_sha}.json"
        rows = json.loads(raw.read_text(encoding="utf-8"))
        rows[0]["已發行普通股數或TDR原股發行股數"] = "999999999999"
        raw.write_text(json.dumps(rows, ensure_ascii=False), encoding="utf-8")
        self.assert_rejected("raw sha256")

    def test_hand_written_as_of_that_contradicts_the_rows_is_rejected(self) -> None:
        # Operator keeps the 09-03 body but types 09-04 next to it.
        self.fixture.evidence("twse_master")["returned_date"] = "2026-09-04"
        self.fixture.write()
        self.assert_rejected("1150903")

    def test_swapped_raw_from_another_source_is_rejected(self) -> None:
        # Operator points twse_master at the TPEx body.
        self.fixture.evidence("twse_master")["raw_sha256"] = self.fixture.tpex_sha
        self.fixture.write()
        self.assert_rejected("公司基本資料")

    def test_reporting_date_older_than_one_session_is_rejected(self) -> None:
        rows = [dict(row, **{"出表日期": "1150902"}) for row in self.fixture.twse_rows]
        digest = write_content_addressed(self.fixture.raw_dir, rows)
        evidence = self.fixture.evidence("twse_master")
        evidence["raw_sha256"] = digest
        evidence["returned_date"] = "2026-09-02"
        self.fixture.write()
        self.assert_rejected("落後")

    def test_reporting_date_after_the_target_is_rejected(self) -> None:
        rows = [dict(row, **{"出表日期": "1150907"}) for row in self.fixture.twse_rows]
        digest = write_content_addressed(self.fixture.raw_dir, rows)
        evidence = self.fixture.evidence("twse_master")
        evidence["raw_sha256"] = digest
        evidence["returned_date"] = "2026-09-07"
        self.fixture.write()
        self.assert_rejected("晚於")

    def test_reporting_date_on_a_non_trading_day_is_rejected(self) -> None:
        # 2026-08-29 is a Saturday: on or before the target, but never a session.
        rows = [dict(row, **{"出表日期": "1150829"}) for row in self.fixture.twse_rows]
        digest = write_content_addressed(self.fixture.raw_dir, rows)
        evidence = self.fixture.evidence("twse_master")
        evidence["raw_sha256"] = digest
        evidence["returned_date"] = "2026-08-29"
        self.fixture.write()
        self.assert_rejected("實際交易 session")

    def test_intraday_observation_is_rejected(self) -> None:
        self.fixture.evidence("twse_master")["fetched_at"] = "2026-09-04 11:05:00"
        self.fixture.write()
        self.assert_rejected("收盤後")

    def test_observation_later_than_the_pinned_snapshot_is_rejected(self) -> None:
        self.fixture.evidence("twse_master")["fetched_at"] = "2026-09-04 19:10:00"
        self.fixture.write()
        self.assert_rejected("原 snapshot")

    def test_observation_on_the_previous_session_is_rejected(self) -> None:
        # 2026-09-03 is a real session, after its own close, and earlier than the
        # pinned snapshot — every older check passes.  It is still not what was
        # known at the 09-04 as-of, so the as-of equality has to catch it alone.
        for evidence in self.fixture.board["source_evidence"]:
            evidence["fetched_at"] = "2026-09-03 18:47:25"
        self.fixture.write()
        self.assert_rejected("不是目標 as-of")

    def test_snapshot_later_than_the_intake_build_is_rejected(self) -> None:
        self.fixture.board["window"]["fetched_at"] = "2026-09-04 19:00:00"
        self.fixture.write()
        self.assert_rejected("晚於 intake built_at")

    def test_intake_built_after_the_target_day_is_rejected(self) -> None:
        # Ordered after the snapshot and before now, but not on the target as-of.
        self.fixture.intake["built_at"] = "2026-09-05T10:00:00+08:00"
        self.fixture.write()
        self.assert_rejected("intake built_at 2026-09-05T10:00:00+08:00 不在目標 as-of")

    def test_missing_expected_intake_sha_is_rejected(self) -> None:
        self.assert_rejected("expected intake sha256", expected_intake_sha256="")

    def test_wrong_expected_intake_sha_is_rejected(self) -> None:
        self.assert_rejected("intake sha256 不符", expected_intake_sha256="f" * 64)

    def test_intake_tampered_together_with_its_board_hash_is_rejected(self) -> None:
        # The chain-internal check cannot see this: the operator edits the board and
        # re-writes the intake's board sha256, so intake -> board -> raw all agree.
        # Only the caller-supplied top-level digest catches it.
        pinned = self.fixture.intake_sha()
        self.fixture.board["rows"] = [{"code": "9999"}]
        self.fixture.write()
        self.assertNotEqual(self.fixture.intake_sha(), pinned)
        # Chain-internal verification alone would now accept the tampered pair.
        self.fixture.load()
        self.assert_rejected("intake sha256 不符", expected_intake_sha256=pinned)

    def test_future_observation_is_rejected(self) -> None:
        self.assert_rejected(
            "未來", now_taipei=datetime(2026, 9, 4, 15, 0, tzinfo=TAIPEI)
        )

    def test_wrong_episode_is_rejected(self) -> None:
        # Same intake bytes, parked under ep98 so the path check cannot mask the
        # identity check: the intake still declares EP99.
        other = Path(self.temporary.name) / "ep98"
        other.mkdir()
        stray = other / "editorial-intake.postclose-delta.json"
        shutil.copyfile(self.fixture.intake_path(), stray)
        self.assert_rejected("EP99", episode=98, intake_path=stray)

    def test_recent_listing_after_the_replayed_master_is_rejected(self) -> None:
        # A company that listed on the target day is absent from a 09-03 master, so
        # it would enter 上市 through the fallback with no official share field.
        body = dict(
            self.fixture.recent_body,
            data=[["7855", "和運租車", "115.08.11"], ["9999", "剛上市", "115.09.04"]],
        )
        digest = write_content_addressed(self.fixture.raw_dir, body)
        self.fixture.evidence("twse_recent_listings")["raw_sha256"] = digest
        self.fixture.write()
        replay = self.fixture.load()
        with tempfile.TemporaryDirectory() as temporary:
            fetcher = SCAN.OfficialFetcher(Path(temporary))
            with self.assertRaises(SCAN.DataAbort) as caught:
                SCAN.fetch_company_maps(fetcher, self.fixture.SLOT, replay=replay)
        self.assertIn("9999", str(caught.exception))
        self.assertIn("2026-09-03", str(caught.exception))

    def test_wrong_selection_slot_is_rejected(self) -> None:
        self.assert_rejected(
            "air_date", selection_slot_date=date(2026, 8, 28)
        )

    def test_market_as_of_that_is_not_the_pinned_as_of_is_rejected(self) -> None:
        self.assert_rejected(
            "as_of",
            market_as_of_date=date(2026, 9, 3),
            trading_sessions=self.fixture.SESSIONS[:-1],
            selection_slot_date=date(2026, 9, 4),
        )

    def test_pinned_sessions_absent_from_the_live_calendar_are_rejected(self) -> None:
        self.assert_rejected(
            "交易 calendar",
            trading_sessions=[date(2026, 9, 3), date(2026, 9, 4)],
        )

    def test_intake_outside_the_episode_directory_is_rejected(self) -> None:
        stray = Path(self.temporary.name) / "editorial-intake.postclose-delta.json"
        shutil.copyfile(self.fixture.intake_path(), stray)
        self.assert_rejected("ep99", intake_path=stray)

    def test_raw_outside_the_raw_directory_is_rejected(self) -> None:
        self.fixture.evidence("twse_master")["raw_sha256"] = "../../etc/passwd"
        self.fixture.write()
        self.assert_rejected("raw sha256")

    def test_endpoint_substitution_is_rejected(self) -> None:
        # MI_QFIIS carries a different 發行股數 basis; it may not stand in as master.
        self.fixture.evidence("twse_master")["endpoint"] = "TWSE MI_QFIIS"
        self.fixture.write()
        self.assert_rejected("endpoint")

    def test_master_without_the_issued_shares_field_is_rejected(self) -> None:
        rows = [
            {k: v for k, v in row.items()
             if k != "已發行普通股數或TDR原股發行股數"}
            for row in self.fixture.twse_rows
        ]
        digest = write_content_addressed(self.fixture.raw_dir, rows)
        self.fixture.evidence("twse_master")["raw_sha256"] = digest
        self.fixture.write()
        replay = self.fixture.load()
        with tempfile.TemporaryDirectory() as temporary:
            fetcher = SCAN.OfficialFetcher(Path(temporary))
            with self.assertRaises(SCAN.DataAbort) as caught:
                SCAN.fetch_company_maps(fetcher, self.fixture.SLOT, replay=replay)
        self.assertIn("已發行普通股數或TDR原股發行股數", str(caught.exception))

    def test_recent_listings_body_carrying_a_response_date_is_rejected(self) -> None:
        body = dict(self.fixture.recent_body, date="20260904")
        digest = write_content_addressed(self.fixture.raw_dir, body)
        self.fixture.evidence("twse_recent_listings")["raw_sha256"] = digest
        self.fixture.write()
        self.assert_rejected("date_semantics")

    def test_duplicate_master_evidence_rows_are_rejected(self) -> None:
        self.fixture.board["source_evidence"].append(
            dict(self.fixture.evidence("twse_master"))
        )
        self.fixture.write()
        self.assert_rejected("重複")

    def test_missing_master_evidence_row_is_rejected(self) -> None:
        self.fixture.board["source_evidence"] = [
            row for row in self.fixture.board["source_evidence"]
            if row["source_id"] != "tpex_master"
        ]
        self.fixture.write()
        self.assert_rejected("tpex_master")


class ReplayCliSurfaceTests(unittest.TestCase):
    def test_flag_exists_and_defaults_to_off(self) -> None:
        argv = [
            "scan_biaotai.py",
            "--episode", "ep52",
            "--week-start", "2026-08-31",
            "--week-end", "2026-09-04",
            "--price-start", "2026-08-28",
        ]
        with mock.patch.object(SCAN.sys, "argv", argv):
            args = SCAN.parse_args()
        self.assertIsNone(args.company_profile_replay)

        self.assertIsNone(args.company_profile_replay_intake_sha256)

        paired = argv + [
            "--company-profile-replay", str(EP52_INTAKE),
            "--company-profile-replay-intake-sha256", EP52_INTAKE_SHA,
        ]
        with mock.patch.object(SCAN.sys, "argv", paired):
            args = SCAN.parse_args()
        self.assertEqual(Path(args.company_profile_replay), EP52_INTAKE)
        self.assertEqual(
            args.company_profile_replay_intake_sha256, EP52_INTAKE_SHA
        )

    def test_main_rejects_a_replay_without_its_expected_intake_sha(self) -> None:
        argv = [
            "scan_biaotai.py",
            "--episode", "ep52",
            "--week-start", "2026-08-31",
            "--week-end", "2026-09-04",
            "--price-start", "2026-08-28",
            "--company-profile-replay", str(EP52_INTAKE),
        ]
        with mock.patch.object(SCAN.sys, "argv", argv):
            with self.assertRaises(SCAN.DataAbort) as caught:
                SCAN.main()
        self.assertIn("必須成對給定", str(caught.exception))

    def test_main_rejects_an_orphan_expected_intake_sha(self) -> None:
        argv = [
            "scan_biaotai.py",
            "--episode", "ep52",
            "--week-start", "2026-08-31",
            "--week-end", "2026-09-04",
            "--price-start", "2026-08-28",
            "--company-profile-replay-intake-sha256", EP52_INTAKE_SHA,
        ]
        with mock.patch.object(SCAN.sys, "argv", argv):
            with self.assertRaises(SCAN.DataAbort) as caught:
                SCAN.main()
        self.assertIn("必須成對給定", str(caught.exception))


class CompanyProfileSourceIdentityTests(unittest.TestCase):
    """The second pass must read the company master from the same place as the first.

    The identity is what gets copied forward through the immutable first pass and the
    preflight receipt, so it has to be stable across a legitimate re-run at a
    different wall clock, and different the moment the source actually changes.
    """

    def setUp(self) -> None:
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.fixture = ReplayFixture(Path(self.temporary.name))

    def identity(self, replay) -> str:
        return SCAN.company_profile_source_identity_sha256(
            market_as_of_date=self.fixture.SLOT, replay=replay
        )

    def test_a_second_pass_at_a_different_now_keeps_the_same_identity(self) -> None:
        first = self.fixture.load()
        second = self.fixture.load(
            now_taipei=datetime(2026, 9, 7, 8, 30, tzinfo=TAIPEI)
        )
        self.assertNotEqual(
            first.witness["replayed_at"], second.witness["replayed_at"]
        )
        self.assertEqual(self.identity(first), self.identity(second))

    def test_replayed_at_is_not_part_of_the_identity(self) -> None:
        payload = SCAN.company_profile_source_identity(
            market_as_of_date=self.fixture.SLOT, replay=self.fixture.load()
        )
        self.assertNotIn("replayed_at", json.dumps(payload))

    def test_live_and_replay_identities_differ(self) -> None:
        live = self.identity(None)
        replay = self.identity(self.fixture.load())
        self.assertNotEqual(live, replay)
        self.assertEqual(
            SCAN.company_profile_source_identity(
                market_as_of_date=self.fixture.SLOT, replay=None
            )["mode"],
            "live_exact_as_of",
        )

    def test_a_different_pinned_raw_changes_the_identity(self) -> None:
        before = self.identity(self.fixture.load())
        rows = [dict(row, 公司簡稱="改過") for row in self.fixture.twse_rows]
        digest = write_content_addressed(self.fixture.raw_dir, rows)
        self.fixture.evidence("twse_master")["raw_sha256"] = digest
        self.fixture.write()
        self.assertNotEqual(before, self.identity(self.fixture.load()))


class ReceiptBindsTheCompanyProfileSourceTests(unittest.TestCase):
    """`materialize_selected_prefix_receipt` is the single production consumer."""

    POLICY_SHA = "a" * 64
    SLOT = date(2026, 9, 4)

    def receipt_payload(self, company_profile_source: str | None) -> dict:
        ranked = {"q1": [], "q2": [], "q3": [], "q4": []}
        snapshot = SCAN.canonical_payload_sha256(
            SCAN.selection_snapshot_payload(
                selection_slot_date=self.SLOT.isoformat(),
                market_as_of_date=self.SLOT.isoformat(),
                selection_policy_sha256=self.POLICY_SHA,
                provisional_rankings={key: [] for key in ranked},
            )
        )
        source_hashes = {
            "selection_policy": self.POLICY_SHA,
            "selection_snapshot": snapshot,
        }
        if company_profile_source is not None:
            source_hashes[SCAN.COMPANY_PROFILE_SOURCE_HASH_KEY] = (
                company_profile_source
            )
        return {
            "contract_version": "selected-prefix-preflight-v1",
            "gate": "PASS",
            "selection_slot_date": self.SLOT.isoformat(),
            "market_as_of_date": self.SLOT.isoformat(),
            "as_of_date": self.SLOT.isoformat(),
            "end_date_exclusive": "2026-09-05",
            "source_hashes": source_hashes,
            "quadrants": {
                key: {
                    "capacity": 2,
                    "resolved_prefix": [],
                    "selected_stock_ids": [],
                }
                for key in ("q1", "q2", "q3", "q4")
            },
            "owner_override_exclusion": self.exclusion(),
            "ep46_excluded_from_validation": False,
        }

    def exclusion(self) -> dict:
        return {
            "episode": "EP52",
            "owner_override_episode": "EP46",
            "owner_override_counts_toward_validation": False,
            "excluded": False,
        }

    def materialize(self, receipt: dict, **overrides):
        with tempfile.TemporaryDirectory() as temporary:
            path = Path(temporary) / "selection-preflight.json"
            path.write_text(json.dumps(receipt), encoding="utf-8")
            kwargs = {
                "ranked_rows": {"q1": [], "q2": [], "q3": [], "q4": []},
                "selection_slot_date": self.SLOT,
                "market_as_of_date": self.SLOT,
                "selection_policy_sha256": self.POLICY_SHA,
                "owner_override_exclusion": self.exclusion(),
            }
            kwargs.update(overrides)
            return SCAN.materialize_selected_prefix_receipt(path, **kwargs)

    def test_matching_identity_is_accepted(self) -> None:
        identity = "b" * 64
        loaded, _ = self.materialize(
            self.receipt_payload(identity),
            company_profile_source_sha256=identity,
        )
        self.assertEqual(
            loaded["source_hashes"][SCAN.COMPANY_PROFILE_SOURCE_HASH_KEY], identity
        )

    def test_a_switched_source_between_the_two_passes_is_rejected(self) -> None:
        with self.assertRaises(SCAN.DataAbort) as caught:
            self.materialize(
                self.receipt_payload("b" * 64),
                company_profile_source_sha256="c" * 64,
            )
        self.assertIn("company-profile source identity 與本次不一致", str(caught.exception))

    def test_a_receipt_without_the_identity_is_rejected(self) -> None:
        with self.assertRaises(SCAN.DataAbort) as caught:
            self.materialize(
                self.receipt_payload(None),
                company_profile_source_sha256="b" * 64,
            )
        self.assertIn("missing", str(caught.exception))

    def test_dropping_the_expected_value_cannot_switch_the_check_off(self) -> None:
        # The first pass always writes the key, so a caller that forgets to pass an
        # expected value must fail closed rather than skip the comparison.
        with self.assertRaises(SCAN.DataAbort) as caught:
            self.materialize(self.receipt_payload("b" * 64))
        self.assertIn("不得略過來源身分比對", str(caught.exception))


if __name__ == "__main__":
    unittest.main()
