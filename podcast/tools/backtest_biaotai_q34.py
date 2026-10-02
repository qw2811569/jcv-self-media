#!/usr/bin/env python3
"""Round 6 acceptance ledger for the four-quadrant biaotai policy.

Historical publications stay immutable.  The new policy is replayed only to
measure its candidate pools; it never rewrites what EP40/EP42 actually published.
The LIVE fixture is a hash-bound snapshot of the complete 2026-08-03(Mon) to
2026-08-07(Fri) population.
"""
from __future__ import annotations

import argparse
import copy
from datetime import date
import hashlib
import importlib.util
import json
import re
from pathlib import Path
from typing import Any


REPO_ROOT = Path(__file__).resolve().parents[2]
PODCAST_DIR = REPO_ROOT / "podcast"
SCAN_PATH = Path(__file__).resolve().with_name("scan_biaotai.py")
FIXTURE_PATH = (
    REPO_ROOT / "podcast/tests/fixtures/biaotai-round6-acceptance.json"
)
POLICY_PATH = (
    REPO_ROOT / "podcast/data/biaotai-policy-q34-r6-2026-08-09.json"
)
SPEC = importlib.util.spec_from_file_location("scan_biaotai_for_round6", SCAN_PATH)
assert SPEC and SPEC.loader
SCAN = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(SCAN)


PUBLISHED_Q12_EXPECTED = {
    "EP40": {"q1": [], "q2": ["3231", "6669", "2317"]},
    "EP42": {
        "q1": ["2881"],
        "q2": ["2610", "2357", "2006"],
    },
}
LEGACY_Q12_PUBLICATION_EVIDENCE = {
    "EP38": {
        "q1": {
            "stock_ids": ("2884", "2006", "2912"),
            "names": ("玉山金", "東和鋼鐵", "統一超"),
            "transcript_marker": "[17:43]",
        },
        "card_path": "podcast/ep38/誰先表態圖卡/EP38-誰先表態.html",
        "transcript_path": "podcast/ep38/ep38-逐字稿.md",
    },
}
Q34_EXPECTED = {
    "EP40": {
        "q3_count": 2,
        "q4_count": 38,
        "q4_top2": ["3450", "2542"],
        "huanan_q4_rank": 14,
    },
    "EP42": {
        "q3_count": 1,
        "q4_count": 8,
        "q4_top2": ["2360", "3653"],
        "huanan_q4_rank": None,
    },
    "LIVE": {
        "q3_count": 8,
        "q4_count": 6,
        "q4_top2": ["5434", "4551"],
        "huanan_q4_rank": 3,
    },
}
NINE_STOCK_LEDGER = (
    ("EP40", "2880", 4, True),
    ("EP40", "2892", 4, True),
    ("EP42", "2360", 4, True),
    ("EP42", "3653", 4, True),
    ("EP42", "2337", 3, False),
    ("EP42", "2344", 3, False),
    ("EP42", "1303", 4, False),
    ("EP40", "6488", 3, False),
    ("EP40", "5483", 3, False),
)


def load_json(path: Path) -> dict[str, Any]:
    payload = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(payload, dict):
        raise RuntimeError(f"JSON root 不是 object：{path}")
    return payload


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def require_equal(actual: Any, expected: Any, label: str) -> None:
    if actual != expected:
        raise RuntimeError(f"{label} 漂移：actual={actual!r}, expected={expected!r}")


def stock_ids(rows: list[dict[str, Any]]) -> list[str]:
    return [str(row["stock_id"]) for row in rows]


def historical_scan(episode: str) -> dict[str, Any]:
    return load_json(PODCAST_DIR / episode.lower() / "biaotai-scan.json")


def direct_company_maps(
    fixture: dict[str, Any],
) -> tuple[dict[str, dict[str, Any]], dict[str, str]]:
    companies = {
        str(row["stock_id"]): row for row in fixture["company_master"]
    }
    names = {stock_id: str(row["name"]) for stock_id, row in companies.items()}
    require_equal(len(companies), 1_983, "公司 master 檔數")
    return companies, names


def hydrate_historical_evidence(
    scan: dict[str, Any], companies: dict[str, dict[str, Any]]
) -> list[dict[str, Any]]:
    result: list[dict[str, Any]] = []
    for source in scan["evidence"]:
        row = copy.deepcopy(source)
        company = companies.get(str(row["stock_id"]))
        if not company:
            raise RuntimeError(f"公司 master 缺歷史 evidence：{row['stock_id']}")
        issued = float(company["issued_common_shares"])
        metrics = row["metrics"]
        metrics["issued_common_shares"] = issued
        metrics["issued_common_shares_field"] = company[
            "issued_common_shares_field"
        ]
        metrics["weak_share_ratio"] = SCAN.weak_share_ratio(
            float(metrics["foreign_lots"]),
            float(metrics["trust_lots"]),
            issued,
        )
        result.append(row)
    return result


def live_evidence(
    fixture: dict[str, Any], companies: dict[str, dict[str, Any]]
) -> list[dict[str, Any]]:
    result: list[dict[str, Any]] = []
    for source in fixture["live_population"]:
        stock_id = str(source["stock_id"])
        company = companies.get(stock_id)
        if not company:
            raise RuntimeError(f"公司 master 缺 LIVE evidence：{stock_id}")
        issued = float(company["issued_common_shares"])
        ratio = SCAN.weak_share_ratio(
            float(source["foreign_lots"]),
            float(source["trust_lots"]),
            issued,
        )
        result.append({
            "stock_id": stock_id,
            "name": company["name"],
            "market": source["market"],
            "industry_code": company["industry_code"],
            "industry": company["industry_code"],
            "metrics": {
                "foreign_lots": source["foreign_lots"],
                "trust_lots": source["trust_lots"],
                "recent2_foreign_lots": source["recent2_foreign_lots"],
                "recent2_trust_lots": source["recent2_trust_lots"],
                "issued_common_shares": issued,
                "issued_common_shares_field": company[
                    "issued_common_shares_field"
                ],
                "weak_share_ratio": ratio,
                "raw_return_pct": source["raw_return_pct"],
                "adjusted_return_pct": source["raw_return_pct"],
                "excess_pct_points": source["excess_pct_points"],
                "price_state": "latent",
            },
            "gates": {
                "liquidity_at_least_50m": source["liquidity_pass"],
                "close_at_least_5": source["price_floor_pass"],
                "corporate_action_verified": source[
                    "corporate_action_verified"
                ],
            },
            "status": {
                "called_in_status": None,
                "called_in_label": None,
                "last_day_fading": False,
            },
        })
    require_equal(len(result), 1_931, "LIVE population 檔數")
    return result


def evaluate_historical_q12_pool(
    evidence: list[dict[str, Any]], policy: dict[str, Any]
) -> dict[str, list[str]]:
    """Replay only the base scale; keep the existing exit state unchanged."""
    pools = {"q1": [], "q2": []}
    for row in evidence:
        metrics = row["metrics"]
        gates = row["gates"]
        evaluation = SCAN.evaluate_quadrants_1_2(
            foreign_lots=float(metrics["foreign_lots"]),
            trust_lots=float(metrics["trust_lots"]),
            recent2_foreign_lots=float(metrics["recent2_foreign_lots"]),
            recent2_trust_lots=float(metrics["recent2_trust_lots"]),
            q=float(metrics["q_weaker_side_over_adv"]),
            raw_return_pct=float(metrics["raw_return_pct"]),
            end_close=float(row["price"]["end_close"]),
            issued_shares=float(metrics["issued_common_shares"]),
            liquidity_pass=bool(gates["liquidity_at_least_50m"]),
            price_floor_pass=bool(gates["close_at_least_5"]),
            corporate_action_verified=bool(gates["corporate_action_verified"]),
            regime_price_gate_pass=bool(gates["regime_price_gate"]),
            policy=policy,
            entry_class=SCAN.SignalEntryClass.CONTINUATION,
        )
        if not evaluation["trigger"] or row["status"].get("exit_reasons"):
            continue
        lane = "q1" if metrics["display_bucket"] == "latent" else "q2"
        pools[lane].append(str(row["stock_id"]))
    return pools


def legacy_q12_published_ids(episode: str, quadrant: int) -> tuple[str, ...]:
    """Return a narrow legacy allowlist only after its card/transcript witness."""
    legacy = LEGACY_Q12_PUBLICATION_EVIDENCE.get(episode)
    lane = legacy.get(f"q{quadrant}") if legacy else None
    if not legacy or not lane:
        return ()
    card_path = REPO_ROOT / str(legacy["card_path"])
    transcript_path = REPO_ROOT / str(legacy["transcript_path"])
    try:
        card_html = card_path.read_text(encoding="utf-8")
        transcript = transcript_path.read_text(encoding="utf-8")
    except OSError as exc:
        raise RuntimeError(f"legacy publication evidence 無法讀取：{exc}") from exc
    for stock_id in lane["stock_ids"]:
        if f'<span class="q-code">{stock_id}</span>' not in card_html:
            raise RuntimeError(
                f"legacy publication card evidence 缺 Q{quadrant} {stock_id}："
                f"{card_path}"
            )
    transcript_marker = str(lane["transcript_marker"])
    transcript_evidence = next(
        (line for line in transcript.splitlines() if transcript_marker in line),
        "",
    )
    if not transcript_evidence:
        raise RuntimeError(
            f"legacy publication transcript evidence 缺 Q{quadrant} marker "
            f"{transcript_marker}：{transcript_path}"
        )
    for name in lane["names"]:
        if name not in transcript_evidence:
            raise RuntimeError(
                f"legacy publication transcript evidence 缺 Q{quadrant} {name}："
                f"{transcript_path}"
            )
    return tuple(str(stock_id) for stock_id in lane["stock_ids"])


def q12_call_has_publication_authority(
    ledger: dict[str, Any], quadrant: int, stock_id: str
) -> bool:
    """Apply Q1/Q2 publication authority without treating a scan as a card."""
    if str(ledger.get("published_at") or "").strip():
        return True
    raw_episode = str(ledger.get("episode") or "").strip().upper()
    episode = raw_episode if raw_episode.startswith("EP") else f"EP{raw_episode}"
    return stock_id in legacy_q12_published_ids(episode, quadrant)


def published_q12_receipt(path: Path) -> dict[str, list[str]]:
    """Read scored Q1/Q2 calls from the publication ledger authority."""
    ledger = load_json(path)
    receipt: dict[str, list[str]] = {"q1": [], "q2": []}
    for row in ledger.get("calls", []):
        quadrant = row.get("quadrant")
        if (
            quadrant not in (1, 2)
            or row.get("card_role") != "quadrants"
            or row.get("scored") is not True
        ):
            continue
        stock_id = str(row.get("code") or row.get("stock_id") or "").strip()
        if not stock_id:
            raise RuntimeError(f"正式 published call 缺 code/stock_id：{path}")
        if not q12_call_has_publication_authority(
            ledger, int(quadrant), stock_id
        ):
            continue
        lane = f"q{quadrant}"
        if stock_id in receipt[lane]:
            raise RuntimeError(f"正式 published call 重複：{path} Q{quadrant} {stock_id}")
        receipt[lane].append(stock_id)
    return receipt


def q34_window(
    evidence: list[dict[str, Any]],
    *,
    policy: dict[str, Any],
    published_calls: list[dict[str, Any]],
    selection_week_end: date,
) -> dict[str, Any]:
    selected, overflow, audit = SCAN.select_quadrants_3_4(
        evidence,
        policy=policy,
        published_calls=published_calls,
        selection_week_end=selection_week_end,
    )
    return {
        "selected": selected,
        "overflow": overflow,
        "audit": audit,
    }


def rank_of(rows: list[dict[str, Any]], stock_id: str) -> int | None:
    for row in rows:
        if row["stock_id"] == stock_id:
            return int(row["original_rank"])
    return None


def legacy_derived_shares(row: dict[str, Any]) -> float | None:
    match = re.search(r"-?[\d,]+(?:\.\d+)?", str(row["par_value"]))
    if not match:
        return None
    par = float(match.group().replace(",", ""))
    if par <= 0:
        return None
    return float(row["paid_in_capital"]) / par


def shares_receipt(
    fixture: dict[str, Any], companies: dict[str, dict[str, Any]]
) -> dict[str, Any]:
    master = fixture["company_master"]
    live_ids = {str(row["stock_id"]) for row in fixture["live_population"]}
    direct_missing = [
        row["stock_id"]
        for row in master
        if float(row["issued_common_shares"]) <= 0
    ]
    legacy_missing = [
        row["stock_id"] for row in master if legacy_derived_shares(row) is None
    ]
    different = [
        row["stock_id"]
        for row in master
        if legacy_derived_shares(row) is not None
        and abs(
            float(legacy_derived_shares(row))
            - float(row["issued_common_shares"])
        )
        > 0.5
    ]
    dr = companies["910322"]
    dr_legacy = legacy_derived_shares(dr)
    assert dr_legacy is not None
    receipt = {
        "master_count": len(master),
        "direct_missing_master": len(direct_missing),
        "direct_missing_population": len(
            [stock_id for stock_id in direct_missing if stock_id in live_ids]
        ),
        "legacy_missing_master": len(legacy_missing),
        "legacy_missing_population": len(
            [stock_id for stock_id in legacy_missing if stock_id in live_ids]
        ),
        "different_count": len(different),
        "kangshifu_dr": {
            "stock_id": "910322",
            "issued_common_shares": int(dr["issued_common_shares"]),
            "legacy_paidin_over_par": int(dr_legacy),
            "legacy_overestimate_pct": round(
                (dr_legacy / float(dr["issued_common_shares"]) - 1.0) * 100.0,
                3,
            ),
        },
    }
    require_equal(receipt["direct_missing_master"], 0, "direct master 缺股數")
    require_equal(receipt["direct_missing_population"], 0, "direct population 缺股數")
    require_equal(receipt["legacy_missing_population"], 1, "舊算法 population 缺股數")
    require_equal(receipt["different_count"], 38, "新舊股數不同檔數")
    require_equal(
        receipt["kangshifu_dr"]["issued_common_shares"],
        5_620_600_000,
        "康師傅-DR direct shares",
    )
    require_equal(
        receipt["kangshifu_dr"]["legacy_paidin_over_par"],
        183_302_691_400,
        "康師傅-DR 舊分母",
    )
    return receipt


def semantic_gate(
    row: dict[str, Any], quadrant: int, semantics: str, policy: dict[str, Any]
) -> bool:
    evaluation = SCAN.evaluate_evidence_quadrants_3_4(row, policy)
    metrics = row["metrics"]
    foreign = float(metrics["foreign_lots"])
    trust = float(metrics["trust_lots"])
    ratio = float(evaluation["weak_share_ratio"])
    if quadrant == 3:
        gates = evaluation["flow_out"]
        shape = all(
            gates[key]
            for key in (
                "weekly_dual_sell",
                "recent2_dual_sell",
                "near_market_before_drop",
                "common_pass",
            )
        )
        legacy_scale = foreign <= -500 and trust <= -500
        share_scale = ratio >= float(policy["q3_share_floor"])
    else:
        gates = evaluation["divergence"]
        shape = all(
            gates[key]
            for key in (
                "weekly_opposite_sides",
                "recent2_preserves_sides",
                "price_stuck_within_3pct",
                "common_pass",
                "narrative_weak_side_comparable",
            )
        )
        legacy_scale = min(abs(foreign), abs(trust)) >= 1_000
        share_scale = ratio >= float(policy["q4_share_floor"])
    if semantics == "legacy_absolute":
        scale = legacy_scale
    elif semantics == "stacked":
        scale = legacy_scale and share_scale
    elif semantics == "replacement":
        scale = share_scale
    else:
        raise RuntimeError(f"未知語意：{semantics}")
    return shape and scale


def nine_stock_receipt(
    windows: dict[str, list[dict[str, Any]]], policy: dict[str, Any]
) -> list[dict[str, Any]]:
    by_episode = {
        episode: {row["stock_id"]: row for row in rows}
        for episode, rows in windows.items()
    }
    result: list[dict[str, Any]] = []
    semantics = ("legacy_absolute", "stacked", "replacement")
    for episode, stock_id, quadrant, expected in NINE_STOCK_LEDGER:
        row = by_episode[episode][stock_id]
        outcomes = {
            name: semantic_gate(row, quadrant, name, policy) for name in semantics
        }
        require_equal(
            list(outcomes.values()),
            [expected, expected, expected],
            f"九檔帳本 {episode} {stock_id} Q{quadrant}",
        )
        result.append({
            "episode": episode,
            "stock_id": stock_id,
            "name": row["name"],
            "quadrant": quadrant,
            "expected": "IN" if expected else "OUT",
            "semantics": outcomes,
        })
    return result


def alternative_a_live_rank(
    raw_q4: list[dict[str, Any]], fixture: dict[str, Any]
) -> list[str]:
    source = {
        str(row["stock_id"]): row for row in fixture["live_population"]
    }

    def old_a_score(row: dict[str, Any]) -> float:
        raw = source[row["stock_id"]]
        foreign = float(raw["foreign_lots"])
        trust = float(raw["trust_lots"])
        q = float(raw["q"])
        negative_side = abs(foreign if foreign < 0 else trust)
        if q == 0 or negative_side == 0:
            raise RuntimeError(f"LIVE A 式無法還原 ADV：{row['stock_id']}")
        adv = negative_side / abs(q)
        return min(abs(foreign), abs(trust)) / adv

    return [
        row["stock_id"]
        for row in sorted(
            raw_q4,
            key=lambda row: (-old_a_score(row), row["stock_id"]),
        )
    ]


def build_report() -> dict[str, Any]:
    fixture = load_json(FIXTURE_PATH)
    policy, policy_hash = SCAN.load_policy(POLICY_PATH)
    companies, _ = direct_company_maps(fixture)
    published_calls, published_hashes = SCAN.load_published_call_ledger(PODCAST_DIR)

    scans = {episode: historical_scan(episode) for episode in ("EP40", "EP42")}
    historical = {
        episode: hydrate_historical_evidence(scan, companies)
        for episode, scan in scans.items()
    }
    live = live_evidence(fixture, companies)

    published_receipts: dict[str, Any] = {}
    q12_pool_receipts: dict[str, Any] = {}
    for episode, scan in scans.items():
        published_calls_path = (
            PODCAST_DIR / episode.lower() / "published-calls.json"
        )
        published = published_q12_receipt(published_calls_path)
        require_equal(published, PUBLISHED_Q12_EXPECTED[episode], f"{episode} ①② 已發布名單")
        published_receipts[episode] = {
            **published,
            "published_calls_path": str(
                published_calls_path.relative_to(REPO_ROOT)
            ),
            "published_calls_sha256": sha256(published_calls_path),
            "candidate_scan_sha256": sha256(
                PODCAST_DIR / episode.lower() / "biaotai-scan.json"
            ),
            "selection_week": (
                f"{scan['metadata']['week_start']}→{scan['metadata']['week_end']}"
            ),
        }
        replay = evaluate_historical_q12_pool(historical[episode], policy)
        old_q1_pool = [
            row["stock_id"]
            for row in scan["evidence"]
            if row["status"]["trigger"]
            and row["metrics"]["display_bucket"] == "latent"
        ]
        q12_pool_receipts[episode] = {
            "old_q1_count": len(old_q1_pool),
            "round6_q1_count": len(replay["q1"]),
            "q1_added": sorted(set(replay["q1"]) - set(old_q1_pool)),
            "q1_removed": sorted(set(old_q1_pool) - set(replay["q1"])),
        }
    require_equal(
        {
            episode: (
                receipt["old_q1_count"],
                receipt["round6_q1_count"],
                len(receipt["q1_added"]),
                len(receipt["q1_removed"]),
            )
            for episode, receipt in q12_pool_receipts.items()
        },
        {"EP40": (2, 10, 9, 1), "EP42": (11, 15, 6, 2)},
        "① Round 6 pool delta",
    )

    selection_dates = {
        "EP40": date.fromisoformat(scans["EP40"]["metadata"]["week_end"][:10]),
        "EP42": date.fromisoformat(scans["EP42"]["metadata"]["week_end"][:10]),
        "LIVE": date(2026, 8, 7),
    }
    evidence_windows = {**historical, "LIVE": live}
    q34: dict[str, Any] = {}
    for label, evidence in evidence_windows.items():
        window = q34_window(
            evidence,
            policy=policy,
            published_calls=published_calls,
            selection_week_end=selection_dates[label],
        )
        audit = window["audit"]
        raw_q3 = audit["raw_rankings"]["flow_out"]
        raw_q4 = audit["raw_rankings"]["divergence"]
        expected = Q34_EXPECTED[label]
        require_equal(len(raw_q3), expected["q3_count"], f"{label} ③ pool")
        require_equal(len(raw_q4), expected["q4_count"], f"{label} ④ pool")
        require_equal(stock_ids(raw_q4[:2]), expected["q4_top2"], f"{label} ④ top-2")
        require_equal(
            rank_of(raw_q4, "2880"),
            expected["huanan_q4_rank"],
            f"{label} 華南金 ④ raw rank",
        )
        for row in raw_q3 + raw_q4:
            require_equal(
                row["ranking_score"],
                round(float(row["weak_share_ratio"]), 6),
                f"{label} {row['stock_id']} B 純式分數",
            )
        q34[label] = {
            "selection_week_end": SCAN.date_label(selection_dates[label]),
            "q3_count": len(raw_q3),
            "q4_count": len(raw_q4),
            "q3_raw_ids": stock_ids(raw_q3),
            "q4_raw_ids": stock_ids(raw_q4),
            "q4_top2": stock_ids(raw_q4[:2]),
            "huanan_q4_raw_rank": rank_of(raw_q4, "2880"),
            "q3_public_ids": stock_ids(window["selected"]["flow_out"]),
            "q4_public_ids": stock_ids(window["selected"]["divergence"]),
            "q4_shadow_ids": stock_ids(
                audit["shadow_rankings"]["divergence"]
            ),
            "cooldown_exclusions": audit["cooldown_exclusions"],
        }

    require_equal(
        q34["LIVE"]["q4_public_ids"],
        ["5434", "4551"],
        "policy q4 public capacity=2 with required disclosure",
    )
    require_equal(q34["LIVE"]["q4_shadow_ids"], ["5434", "4551"], "LIVE q4 shadow top-2")
    require_equal(
        [row["stock_id"] for row in q34["LIVE"]["cooldown_exclusions"]],
        ["2880"],
        "LIVE cooldown stock",
    )
    cooldown = q34["LIVE"]["cooldown_exclusions"][0]
    require_equal(
        {
            "original_rank": cooldown["original_rank"],
            "reason": cooldown["public_eligibility"],
            "call_id": cooldown["previous_published_call"]["call_id"],
            "verdict": cooldown["previous_published_call"]["verdict"],
            "complete_weeks_ago": cooldown["previous_published_call"][
                "complete_weeks_ago"
            ],
        },
        {
            "original_rank": 3,
            "reason": "same_quadrant_cooldown",
            "call_id": "EP40-2880",
            "verdict": "失準",
            "complete_weeks_ago": 2,
        },
        "LIVE 華南金 cooldown receipt",
    )

    alternative_a = alternative_a_live_rank(
        q34_window(
            live,
            policy=policy,
            published_calls=published_calls,
            selection_week_end=selection_dates["LIVE"],
        )["audit"]["raw_rankings"]["divergence"],
        fixture,
    )
    require_equal(alternative_a[0], "2880", "A 式退化見證：LIVE 華南金第 1")

    return {
        "schema_version": 1,
        "policy": {
            "path": str(POLICY_PATH.relative_to(REPO_ROOT)),
            "version": policy["policy_version"],
            "sha256": policy_hash,
            "q4_public_capacity": policy["q4_public_capacity"],
            "q4_shadow_top_k": policy["q4_shadow_top_k"],
            "q4_disclosure": policy.get("q4_disclosure"),
        },
        "fixture": {
            "path": str(FIXTURE_PATH.relative_to(REPO_ROOT)),
            "sha256": sha256(FIXTURE_PATH),
            "source_export_dates": fixture["source_export_dates"],
            "sources": fixture["sources"],
        },
        "shares": shares_receipt(fixture, companies),
        "published_q12": published_receipts,
        "round6_q1_pool_replay": q12_pool_receipts,
        "q34_windows": q34,
        "nine_stock_ledger": nine_stock_receipt(historical, policy),
        "ranking_regression_witness": {
            "round6_b_live_huanan_rank": q34["LIVE"]["huanan_q4_raw_rank"],
            "legacy_a_live_top": alternative_a[0],
        },
        "published_call_input_hashes": published_hashes,
    }


def format_report(report: dict[str, Any]) -> str:
    lines = [
        "=== 誰先表態 Round 6 實作驗收 ===",
        (
            f"policy: {report['policy']['version']} "
            f"sha256={report['policy']['sha256']}"
        ),
        (
            "官方 company master 出表："
            f"TWSE {report['fixture']['source_export_dates']['twse']}；"
            f"TPEx {report['fixture']['source_export_dates']['tpex']}"
        ),
        (
            "股數：master={master_count}、direct 缺值={direct_missing_master}、"
            "population direct 缺值={direct_missing_population}、"
            "舊算法缺值={legacy_missing_population}、新舊不同={different_count}"
        ).format(**report["shares"]),
        (
            "康師傅-DR：direct={issued_common_shares:,}；paid-in/par="
            "{legacy_paidin_over_par:,}；高估={legacy_overestimate_pct:.3f}%"
        ).format(**report["shares"]["kangshifu_dr"]),
    ]
    for episode in ("EP40", "EP42"):
        published = report["published_q12"][episode]
        replay = report["round6_q1_pool_replay"][episode]
        published_q1 = ",".join(published["q1"]) or "無"
        published_q2 = ",".join(published["q2"]) or "無"
        lines.extend([
            (
                f"{episode} 已發布不回寫：①={published_q1}；"
                f"②={published_q2}"
            ),
            (
                f"{episode} ① shadow replay pool："
                f"{replay['old_q1_count']}→{replay['round6_q1_count']} "
                f"(+{len(replay['q1_added'])}/-{len(replay['q1_removed'])})"
            ),
        ])
    for label in ("EP40", "EP42", "LIVE"):
        window = report["q34_windows"][label]
        lines.append(
            f"{label} {window['selection_week_end']}："
            f"③ pool={window['q3_count']}；④ pool={window['q4_count']}；"
            f"④ top-2={','.join(window['q4_top2'])}；"
            f"華南金 raw rank={window['huanan_q4_raw_rank']}"
        )
    live = report["q34_windows"]["LIVE"]
    cooldown = live["cooldown_exclusions"][0]
    previous = cooldown["previous_published_call"]
    lines.extend([
        (
            "LIVE cooldown：2880 original_rank=3 → same_quadrant_cooldown；"
            f"previous={previous['call_id']} / {previous['verdict']} / "
            f"{previous['selection_week_end_label']}"
        ),
        (
            f"LIVE ④ public={live['q4_public_ids']}；"
            f"shadow={','.join(live['q4_shadow_ids'])}"
        ),
        "九檔帳本：三語意一致，4 IN / 5 OUT",
        (
            "排序退化見證：B 式華南金 LIVE 第 "
            f"{report['ranking_regression_witness']['round6_b_live_huanan_rank']}；"
            "若退回 A 式則第 1"
        ),
        "ROUND6_ACCEPTANCE=PASS",
    ])
    return "\n".join(lines)


def main() -> int:
    parser = argparse.ArgumentParser(description="執行誰先表態 Round 6 固定資料驗收")
    parser.add_argument("--json", action="store_true", help="輸出完整 JSON receipt")
    args = parser.parse_args()
    report = build_report()
    if args.json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        print(format_report(report))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
