#!/usr/bin/env python3
"""回看每週族群榜飆股前一週籌碼，並以同週全市場母體檢驗選股 gate。

主要特徵與結果只讀取當時凍結的官方 scanner artifact；FinMind 是可選的
revision-sensitive 補充層，僅補融資券、外資持股、集保分布與量能形狀。
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import random
import statistics
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import dataclass
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any, Iterable, Optional


PODCAST_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_JSON = PODCAST_ROOT / "data/strategy-evaluation/pre-spike-chip-study-2026-08-30.json"
DEFAULT_REPORT = PODCAST_ROOT / "ep50/pre-spike-chip-study-2026-08-30.md"
DEFAULT_CACHE = PODCAST_ROOT / ".cache/official/pre-spike-chip-study"
FINMIND_URL = "https://api.finmindtrade.com/api/v4/data"
FINMIND_QUERY_START = "2026-06-20"
FINMIND_QUERY_END = "2026-08-30"
STUDY_VERSION = "pre-spike-chip-study/v1"
TAXONOMY_LOOKAHEAD_WEEKS = {"ep40_to_ep42"}


@dataclass(frozen=True)
class WeekPair:
    label: str
    board_episode: int
    feature_episode: int
    outcome_episode: int


WEEKS = (
    WeekPair("ep40_to_ep42", 41, 40, 42),
    WeekPair("ep42_to_ep44", 43, 42, 44),
    WeekPair("ep44_to_ep46", 45, 44, 46),
    WeekPair("ep46_to_ep48", 47, 46, 48),
    WeekPair("ep48_to_ep50", 49, 48, 50),
)

FINMIND_DATASETS = (
    "TaiwanStockInstitutionalInvestorsBuySell",
    "TaiwanStockMarginPurchaseShortSale",
    "TaiwanStockShareholding",
    "TaiwanStockHoldingSharesPer",
    "TaiwanStockPriceAdj",
)

WEEKDAY = ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")


class StudyError(RuntimeError):
    pass


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--fetch-finmind", action="store_true")
    parser.add_argument("--refresh-finmind", action="store_true")
    parser.add_argument("--controls-per-case", type=int, default=1)
    parser.add_argument("--holdout-cases-per-week", type=int, default=20)
    parser.add_argument("--max-workers", type=int, default=4)
    parser.add_argument("--json-out", type=Path, default=DEFAULT_JSON)
    parser.add_argument("--report-out", type=Path, default=DEFAULT_REPORT)
    parser.add_argument("--cache-dir", type=Path, default=DEFAULT_CACHE)
    return parser.parse_args()


def sha256_bytes(raw: bytes) -> str:
    return hashlib.sha256(raw).hexdigest()


def read_json(path: Path) -> tuple[dict[str, Any], str]:
    raw = path.read_bytes()
    parsed = json.loads(raw)
    if not isinstance(parsed, dict):
        raise StudyError(f"{path} 必須是 JSON object")
    return parsed, sha256_bytes(raw)


def date_label(value: str) -> str:
    parsed = date.fromisoformat(value)
    return f"{value}({WEEKDAY[parsed.weekday()]})"


def bare_date(value: str) -> str:
    result = value[:10]
    expected = date_label(result)
    if value not in (result, expected):
        raise StudyError(f"日期／星期不一致：{value}，應為 {expected}")
    return result


def finite(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def median(values: Iterable[Optional[float]]) -> Optional[float]:
    clean = [float(value) for value in values if finite(value)]
    return statistics.median(clean) if clean else None


def mean(values: Iterable[Optional[float]]) -> Optional[float]:
    clean = [float(value) for value in values if finite(value)]
    return statistics.fmean(clean) if clean else None


def pct(numerator: int, denominator: int) -> Optional[float]:
    return round(numerator / denominator * 100, 4) if denominator else None


def describe_differences(differences: list[float]) -> dict[str, Any]:
    wins = sum(value > 0 for value in differences)
    losses = sum(value < 0 for value in differences)
    ties = sum(value == 0 for value in differences)
    informative = wins + losses
    smaller = min(wins, losses)
    sign_p = None
    if informative:
        tail = sum(math.comb(informative, index) for index in range(smaller + 1)) / (2 ** informative)
        sign_p = min(1.0, 2 * tail)
    return {
        "paired_n": len(differences),
        "case_higher_n": wins,
        "tie_n": ties,
        "case_lower_n": losses,
        "case_higher_rate_ex_ties_pct": pct(wins, informative),
        "median_case_minus_control": rounded(median(differences)),
        "exploratory_two_sided_sign_test_p": rounded(sign_p, 4),
    }


def rounded(value: Optional[float], digits: int = 6) -> Optional[float]:
    return round(value, digits) if finite(value) else None


def event_return(row: dict[str, Any]) -> Optional[float]:
    price = row.get("price") or {}
    actions = price.get("corporate_actions") or []
    key = "adjusted_return_pct" if actions else "raw_return_pct"
    value = price.get(key)
    return float(value) if finite(value) else None


def common_eligible(row: dict[str, Any]) -> bool:
    gates = row.get("gates") or {}
    return all(gates.get(key) is True for key in (
        "liquidity_at_least_50m",
        "close_at_least_5",
        "corporate_action_verified",
    ))


def daily_any_side(row: dict[str, Any]) -> Optional[bool]:
    expected = row.get("source_dates", {}).get("trading_days") or []
    observations = row.get("daily_institutional") or []
    if len(observations) != len(expected):
        return None
    seen = []
    for observation, expected_label in zip(observations, expected):
        if observation.get("date") != expected_label:
            return None
        if observation.get("official_source_row_present") is False:
            return None
        foreign = observation.get("foreign_lots")
        trust = observation.get("trust_lots")
        if not finite(foreign) or not finite(trust):
            return None
        seen.append(foreign > 0 or trust > 0)
    return all(seen)


def positive_day_count(row: dict[str, Any]) -> Optional[int]:
    expected = row.get("source_dates", {}).get("trading_days") or []
    observations = row.get("daily_institutional") or []
    if len(observations) != len(expected):
        return None
    count = 0
    for observation, expected_label in zip(observations, expected):
        if observation.get("date") != expected_label:
            return None
        if observation.get("official_source_row_present") is False:
            return None
        foreign = observation.get("foreign_lots")
        trust = observation.get("trust_lots")
        if not finite(foreign) or not finite(trust):
            return None
        count += int(foreign > 0 or trust > 0)
    return count


def taxonomy_owner(
    row: dict[str, Any],
    owner_by_stock: dict[str, str],
    industry_names: dict[str, str],
    catch_all: set[str],
) -> tuple[Optional[str], Optional[str], bool]:
    stock_id = str(row.get("stock_id"))
    if stock_id in owner_by_stock:
        group_id = owner_by_stock[stock_id]
        return group_id, group_id, False
    industry_code = str(row.get("industry_code") or "")
    label = str(row.get("industry") or industry_names.get(industry_code) or "未分類")
    group_id = f"industry:{industry_code}" if industry_code else "未分類"
    return group_id, label, group_id in catch_all or label in catch_all


def add_sector_features(
    rows: list[dict[str, Any]],
    taxonomy: dict[str, Any],
) -> None:
    owner_by_stock: dict[str, str] = {}
    for group_id, stock_ids in taxonomy["groups"].items():
        for stock_id in stock_ids:
            if stock_id in owner_by_stock:
                raise StudyError(f"taxonomy stock 重複：{stock_id}")
            owner_by_stock[stock_id] = group_id
    industry_names = taxonomy["official_industry_fallback"]["names"]
    catch_all = set(taxonomy.get("catch_all_group_ids") or [])
    catch_all.update({"industry:20", "industry:31", "industry:19", "其他電子", "綜合"})

    groups: defaultdict[tuple[str, str, str], list[dict[str, Any]]] = defaultdict(list)
    for row in rows:
        group_id, label, is_catch_all = taxonomy_owner(
            row, owner_by_stock, industry_names, catch_all,
        )
        row["taxonomy_group_id"] = group_id
        row["taxonomy_group_label"] = label
        row["taxonomy_is_catch_all"] = is_catch_all
        benchmark = row.get("benchmark") or {}
        key = (group_id or "", str(row.get("market")), str(benchmark.get("name")))
        groups[key].append(row)

    for row in rows:
        group_id = row["taxonomy_group_id"]
        benchmark = row.get("benchmark") or {}
        key = (group_id or "", str(row.get("market")), str(benchmark.get("name")))
        public_peers = [
            peer for peer in groups[key]
            if common_eligible(peer)
            and peer["stock_id"] != row["stock_id"]
            and finite((peer.get("metrics") or {}).get("excess_pct_points"))
        ]
        peer_median = median(
            (peer.get("metrics") or {}).get("excess_pct_points") for peer in public_peers
        )
        row["sector_peer_count"] = len(public_peers)
        row["sector_peer_median_excess_pp"] = rounded(peer_median)
        row["sector_positive"] = (
            False if row["taxonomy_is_catch_all"]
            else peer_median > 0 if len(public_peers) >= 3 and peer_median is not None
            else None
        )


def build_population(
    week: WeekPair,
    taxonomy: dict[str, Any],
    source_hashes: dict[str, str],
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], list[str]]:
    board_path = PODCAST_ROOT / f"ep{week.board_episode}/sector-board.json"
    feature_path = PODCAST_ROOT / f"ep{week.feature_episode}/biaotai-scan.json"
    outcome_path = PODCAST_ROOT / f"ep{week.outcome_episode}/biaotai-scan.json"
    board, source_hashes[str(board_path.relative_to(PODCAST_ROOT))] = read_json(board_path)
    feature, source_hashes[str(feature_path.relative_to(PODCAST_ROOT))] = read_json(feature_path)
    outcome, source_hashes[str(outcome_path.relative_to(PODCAST_ROOT))] = read_json(outcome_path)

    for payload in (feature, outcome):
        metadata = payload.get("metadata") or {}
        for key in ("week_start", "week_end", "price_start"):
            bare_date(metadata[key])
        for label in metadata.get("trading_days") or []:
            bare_date(label)

    if int(board.get("episode", -1)) != week.board_episode:
        raise StudyError(f"{week.label} board episode 不符")
    if int(feature["metadata"].get("episode", -1)) != week.feature_episode:
        raise StudyError(f"{week.label} feature episode 不符")
    if int(outcome["metadata"].get("episode", -1)) != week.outcome_episode:
        raise StudyError(f"{week.label} outcome episode 不符")
    feature_end = bare_date(feature["metadata"]["week_end"])
    board_baseline = bare_date(board["window"]["baseline_date"])
    outcome_price_start = bare_date(outcome["metadata"]["price_start"])
    if len({feature_end, board_baseline, outcome_price_start}) != 1:
        raise StudyError(
            f"{week.label} 窗口鏈斷裂：feature_end={feature_end}, "
            f"board_baseline={board_baseline}, outcome_price_start={outcome_price_start}",
        )
    board_sessions = [bare_date(value) for value in board["window"].get("session_dates") or []]
    outcome_sessions = {bare_date(value) for value in outcome["metadata"]["trading_days"]}
    if not board_sessions or not set(board_sessions) <= outcome_sessions:
        raise StudyError(f"{week.label} board sessions 不是完整 outcome trading days 子集")
    if bare_date(board["window"]["as_of"]) != board_sessions[-1]:
        raise StudyError(f"{week.label} board as_of 與最後 session 不一致")

    feature_by_id = {str(row["stock_id"]): row for row in feature["evidence"]}
    outcome_by_id = {str(row["stock_id"]): row for row in outcome["evidence"]}
    add_sector_features(feature["evidence"], taxonomy)
    leader_ids = [str(stock_id) for stock_id in board["board"]["strong_row_ids"]]
    board_by_id = {str(row["security"]["stock_id"]): row for row in board["rows"]}
    comparable_rows: list[dict[str, Any]] = []

    def decorate(
        stock_id: str,
        pre: dict[str, Any],
        outcome_return: float,
        post: Optional[dict[str, Any]],
        outcome_basis: str,
    ) -> dict[str, Any]:
        prior_return = event_return(pre)
        if not finite(prior_return):
            raise StudyError(f"{week.label}:{stock_id} 缺前一週 event-aware return")
        metrics = pre.get("metrics") or {}
        row = dict(pre)
        if post:
            outcome_window = {
                "start": post["source_dates"]["week_start"],
                "end": post["source_dates"]["week_end"],
            }
            outcome_excess = (post.get("metrics") or {}).get("excess_pct_points")
        else:
            board_sessions = board["window"].get("session_dates") or []
            outcome_window = {
                "start": date_label(board["window"]["baseline_date"]),
                "end": date_label(board_sessions[-1]),
            }
            outcome_excess = None
        row.update({
            "week": week.label,
            "taxonomy_lookahead": week.label in TAXONOMY_LOOKAHEAD_WEEKS,
            "feature_episode": f"ep{week.feature_episode}",
            "outcome_episode": f"ep{week.outcome_episode}",
            "feature_window": {
                "start": pre["source_dates"]["week_start"],
                "end": pre["source_dates"]["week_end"],
            },
            "outcome_window": outcome_window,
            "outcome_basis": outcome_basis,
            "prior_return_pct": float(prior_return),
            "outcome_return_pct": float(outcome_return),
            "outcome_excess_pp": outcome_excess,
            "leader_card": stock_id in leader_ids,
            "weekly_dual_buy": metrics.get("foreign_lots", 0) > 0 and metrics.get("trust_lots", 0) > 0,
            "weekly_any_side_buy": metrics.get("foreign_lots", 0) > 0 or metrics.get("trust_lots", 0) > 0,
            "daily_any_side_all": daily_any_side(pre),
            "positive_day_count": positive_day_count(pre),
            "recent2_both_positive": (
                metrics.get("recent2_foreign_lots", 0) > 0
                and metrics.get("recent2_trust_lots", 0) > 0
            ),
            "price_flat_3pct": abs(prior_return) <= 3,
            "below_ma20": (pre.get("price") or {}).get("below_ma20"),
            "avg_daily_turnover_ntd": metrics.get("avg_daily_turnover_ntd"),
            "outcome_gt_10": outcome_return > 10,
            "outcome_hit_20": outcome_return >= 20,
            "baseline_eligible": common_eligible(pre),
        })
        row["q1_core_cross_version"] = all((
            row["weekly_dual_buy"],
            metrics.get("q_weaker_side_over_adv", 0) >= 0.02,
            row["recent2_both_positive"],
            row["price_flat_3pct"],
        ))
        row["a3_daily_core_cross_version"] = (
            row["q1_core_cross_version"] and row["daily_any_side_all"] is True
        )
        board_row = board_by_id.get(stock_id)
        if board_row:
            row["board_partial_return_pct"] = board_row["measures"]["published_return_pct"]
            row["board_industry"] = board_row["security"]["official_industry_name"]
        return row

    for stock_id in sorted(feature_by_id.keys() & outcome_by_id.keys()):
        pre = feature_by_id[stock_id]
        post = outcome_by_id[stock_id]
        outcome_return = event_return(post)
        if not finite(outcome_return) or not finite(event_return(pre)):
            continue
        comparable_rows.append(decorate(
            stock_id, pre, float(outcome_return), post, "next_frozen_full_week",
        ))

    present_ids = {row["stock_id"] for row in comparable_rows}
    for stock_id in leader_ids:
        if stock_id in present_ids or stock_id not in feature_by_id or stock_id not in board_by_id:
            continue
        board_return = board_by_id[stock_id]["measures"]["published_return_pct"]
        if finite(board_return):
            comparable_rows.append(decorate(
                stock_id,
                feature_by_id[stock_id],
                float(board_return),
                None,
                "board_partial_window_fallback",
            ))

    missing_leaders = [
        stock_id for stock_id in leader_ids
        if stock_id not in {row["stock_id"] for row in comparable_rows}
    ]
    if missing_leaders:
        raise StudyError(f"{week.label} strong rows 不在可比較母體：{','.join(missing_leaders)}")
    for row in comparable_rows:
        row["public_four_gate_ablation"] = all((
            row["weekly_dual_buy"],
            row["daily_any_side_all"] is True,
            row["price_flat_3pct"],
            row["sector_positive"] is True,
        ))
    population = [
        row for row in comparable_rows
        if row["baseline_eligible"] and row["outcome_basis"] == "next_frozen_full_week"
    ]
    leader_rows = [row for row in comparable_rows if row["leader_card"]]
    return population, leader_rows, leader_ids


def gate_stats(rows: list[dict[str, Any]], predicate: Any, outcome_key: str) -> dict[str, Any]:
    known = [row for row in rows if predicate(row) is not None]
    selected = [row for row in known if predicate(row) is True]
    positives = [row for row in known if row[outcome_key]]
    hits = [row for row in selected if row[outcome_key]]
    baseline = len(positives) / len(known) if known else None
    precision = len(hits) / len(selected) if selected else None
    return {
        "known_n": len(known),
        "selected_n": len(selected),
        "hit_n": len(hits),
        "positive_n": len(positives),
        "precision_pct": rounded(precision * 100 if precision is not None else None, 4),
        "recall_pct": rounded(len(hits) / len(positives) * 100 if positives else None, 4),
        "baseline_pct": rounded(baseline * 100 if baseline is not None else None, 4),
        "lift": rounded(precision / baseline if precision is not None and baseline else None, 4),
    }


def price_bucket(value: float) -> str:
    if value < -10:
        return "lt_-10"
    if value < -3:
        return "-10_to_-3"
    if value <= 3:
        return "-3_to_3"
    if value <= 10:
        return "3_to_10"
    if value <= 20:
        return "10_to_20"
    return "gt_20"


def adv_bucket(value: Any) -> Optional[str]:
    if not finite(value) or value < 0:
        return None
    if value < 50_000_000:
        return "lt_50m"
    if value < 200_000_000:
        return "50m_to_200m"
    if value < 1_000_000_000:
        return "200m_to_1b"
    if value < 5_000_000_000:
        return "1b_to_5b"
    return "ge_5b"


def outcome_grade(value: float) -> str:
    if value >= 20:
        return "big_hit"
    if value > 10:
        return "hit"
    if value >= 5:
        return "draw"
    return "miss"


def summarize_population(rows: list[dict[str, Any]]) -> dict[str, Any]:
    gates = {
        "weekly_dual_buy": lambda row: row["weekly_dual_buy"],
        "weekly_any_side_buy": lambda row: row["weekly_any_side_buy"],
        "daily_any_side_all": lambda row: row["daily_any_side_all"],
        "price_flat_3pct": lambda row: row["price_flat_3pct"],
        "sector_positive": lambda row: row["sector_positive"],
        "public_four_gate_ablation": lambda row: row["public_four_gate_ablation"],
        "q1_core_cross_version": lambda row: row["q1_core_cross_version"],
        "a3_daily_core_cross_version": lambda row: row["a3_daily_core_cross_version"],
        "dual_plus_daily": lambda row: row["weekly_dual_buy"] and row["daily_any_side_all"] is True,
        "dual_daily_flat": lambda row: (
            row["weekly_dual_buy"]
            and row["daily_any_side_all"] is True
            and row["price_flat_3pct"]
        ),
        "dual_plus_flat": lambda row: row["weekly_dual_buy"] and row["price_flat_3pct"],
        "flat_plus_sector": lambda row: (
            None if row["sector_positive"] is None
            else row["price_flat_3pct"] and row["sector_positive"]
        ),
        "prior_reversal_below_-3": lambda row: row["prior_return_pct"] < -3,
        "prior_quiet_-3_to_3": lambda row: -3 <= row["prior_return_pct"] <= 3,
        "prior_momentum_above_3": lambda row: row["prior_return_pct"] > 3,
        "below_ma20": lambda row: row["below_ma20"] if isinstance(row["below_ma20"], bool) else None,
    }
    result: dict[str, Any] = {
        "observation_n": len(rows),
        "hit_gt_10_n": sum(row["outcome_gt_10"] for row in rows),
        "hit_20_n": sum(row["outcome_hit_20"] for row in rows),
        "hit_gt_10_rate_pct": pct(sum(row["outcome_gt_10"] for row in rows), len(rows)),
        "hit_20_rate_pct": pct(sum(row["outcome_hit_20"] for row in rows), len(rows)),
        "outcome_grade_counts": dict(Counter(outcome_grade(row["outcome_return_pct"]) for row in rows)),
        "gates": {},
        "price_buckets": {},
    }
    for gate_id, predicate in gates.items():
        result["gates"][gate_id] = {
            "outcome_gt_10": gate_stats(rows, predicate, "outcome_gt_10"),
            "outcome_ge_20": gate_stats(rows, predicate, "outcome_hit_20"),
        }
    for bucket in ("lt_-10", "-10_to_-3", "-3_to_3", "3_to_10", "10_to_20", "gt_20"):
        subset = [row for row in rows if price_bucket(row["prior_return_pct"]) == bucket]
        result["price_buckets"][bucket] = {
            "n": len(subset),
            "hit_gt_10_n": sum(row["outcome_gt_10"] for row in subset),
            "hit_gt_10_rate_pct": pct(sum(row["outcome_gt_10"] for row in subset), len(subset)),
            "hit_20_n": sum(row["outcome_hit_20"] for row in subset),
            "hit_20_rate_pct": pct(sum(row["outcome_hit_20"] for row in subset), len(subset)),
        }
    return result


def risk_metrics(rows: list[dict[str, Any]]) -> dict[str, Any]:
    values = [float(row["outcome_return_pct"]) for row in rows]
    return {
        "n": len(values),
        "median_return_pct": rounded(median(values)),
        "mean_return_pct": rounded(mean(values)),
        "population_stddev_pct": rounded(statistics.pstdev(values) if values else None),
        "downside_le_-5_n": sum(value <= -5 for value in values),
        "downside_le_-5_pct": pct(sum(value <= -5 for value in values), len(values)),
        "upside_gt_10_n": sum(value > 10 for value in values),
        "upside_gt_10_pct": pct(sum(value > 10 for value in values), len(values)),
    }


def matched_risk_simulation(
    rows: list[dict[str, Any]],
    flag_key: str,
    iterations: int = 6000,
    match_taxonomy: bool = False,
) -> dict[str, Any]:
    requested = [row for row in rows if row[flag_key]]
    selected: list[dict[str, Any]] = []
    unmatched: list[str] = []
    pools: dict[str, list[dict[str, Any]]] = {}
    for target in requested:
        key = f"{target['week']}:{target['stock_id']}"
        pool = [
            control for control in rows
            if not control[flag_key]
            and control["week"] == target["week"]
            and control["market"] == target["market"]
            and control["price_flat_3pct"]
            and adv_bucket(control.get("avg_daily_turnover_ntd"))
            == adv_bucket(target.get("avg_daily_turnover_ntd"))
            and (
                not match_taxonomy
                or control["taxonomy_group_id"] == target["taxonomy_group_id"]
            )
        ]
        if pool:
            pools[key] = pool
            selected.append(target)
        else:
            unmatched.append(key)
    actual = risk_metrics(selected)
    seed_material = f"{STUDY_VERSION}:{flag_key}:{iterations}:taxonomy={match_taxonomy}"
    rng = random.Random(int(sha256_bytes(seed_material.encode())[:16], 16))
    simulated_stddev: list[float] = []
    simulated_downside: list[float] = []
    simulated_median: list[float] = []
    for _ in range(iterations):
        controls = [
            rng.choice(pools[f"{target['week']}:{target['stock_id']}"])
            for target in selected
        ]
        metrics = risk_metrics(controls)
        simulated_stddev.append(float(metrics["population_stddev_pct"]))
        simulated_downside.append(float(metrics["downside_le_-5_pct"]))
        simulated_median.append(float(metrics["median_return_pct"]))
    return {
        "flag": flag_key,
        "match": (
            "same week + same market + same ADV bucket + same ±3% price band"
            + (" + same taxonomy" if match_taxonomy else "")
        ),
        "requested_n": len(requested),
        "unmatched_case_keys": unmatched,
        "iterations": iterations,
        "seed_sha256": sha256_bytes(seed_material.encode()),
        "actual": actual,
        "selected_composition": {
            "unique_stock_n": len({row["stock_id"] for row in selected}),
            "market_counts": dict(Counter(row["market"] for row in selected)),
            "industry_counts": dict(Counter(row["industry"] for row in selected)),
        },
        "matched_control_simulation_median": {
            "population_stddev_pct": rounded(median(simulated_stddev)),
            "downside_le_-5_pct": rounded(median(simulated_downside)),
            "median_return_pct": rounded(median(simulated_median)),
        },
        "one_sided_p_sim_le_actual": {
            "population_stddev_pct": rounded(
                (1 + sum(value <= float(actual["population_stddev_pct"]) for value in simulated_stddev))
                / (iterations + 1), 4,
            ),
            "downside_le_-5_pct": rounded(
                (1 + sum(value <= float(actual["downside_le_-5_pct"]) for value in simulated_downside))
                / (iterations + 1), 4,
            ),
        },
        "selected_n_by_week": dict(Counter(row["week"] for row in selected)),
    }


def leader_summary(leaders: list[dict[str, Any]]) -> dict[str, Any]:
    sign = Counter()
    for row in leaders:
        metrics = row.get("metrics") or {}
        foreign = metrics.get("foreign_lots", 0)
        trust = metrics.get("trust_lots", 0)
        if foreign > 0 and trust > 0:
            sign["dual_buy"] += 1
        elif foreign < 0 and trust < 0:
            sign["dual_sell"] += 1
        elif foreign > 0:
            sign["foreign_buy_trust_nonpositive"] += 1
        elif trust > 0:
            sign["trust_buy_foreign_nonpositive"] += 1
        else:
            sign["neither_positive"] += 1
    return {
        "observation_n": len(leaders),
        "unique_stock_n": len({row["stock_id"] for row in leaders}),
        "prior_return_mean_pct": rounded(mean(row["prior_return_pct"] for row in leaders)),
        "prior_return_median_pct": rounded(median(row["prior_return_pct"] for row in leaders)),
        "weekly_dual_buy_n": sum(row["weekly_dual_buy"] for row in leaders),
        "weekly_any_side_buy_n": sum(row["weekly_any_side_buy"] for row in leaders),
        "daily_any_side_all_n": sum(row["daily_any_side_all"] is True for row in leaders),
        "price_flat_3pct_n": sum(row["price_flat_3pct"] for row in leaders),
        "below_ma20_n": sum(row["below_ma20"] is True for row in leaders),
        "sector_positive_n": sum(row["sector_positive"] is True for row in leaders),
        "sector_known_n": sum(row["sector_positive"] is not None for row in leaders),
        "institutional_sign": dict(sign),
        "price_bucket_counts": dict(Counter(price_bucket(row["prior_return_pct"]) for row in leaders)),
        "positive_day_counts": dict(Counter(str(row["positive_day_count"]) for row in leaders)),
    }


def match_controls(
    leaders: list[dict[str, Any]],
    by_week: dict[str, list[dict[str, Any]]],
    controls_per_case: int,
    excluded_stock_ids: Optional[set[str]] = None,
) -> tuple[list[dict[str, Any]], list[str]]:
    if controls_per_case < 1:
        raise StudyError("--controls-per-case 必須至少為 1")
    used: set[tuple[str, str]] = set()
    pairs: list[dict[str, Any]] = []
    unmatched: list[str] = []
    excluded = excluded_stock_ids or set()
    for case in sorted(leaders, key=lambda row: (row["week"], row["stock_id"])):
        pool = [
            row for row in by_week[case["week"]]
            if not row["outcome_gt_10"]
            and not row["leader_card"]
            and row["stock_id"] not in excluded
            and (row["week"], row["stock_id"]) not in used
            and row["market"] == case["market"]
            and adv_bucket(row.get("avg_daily_turnover_ntd")) == adv_bucket(case.get("avg_daily_turnover_ntd"))
            and price_bucket(row["prior_return_pct"]) == price_bucket(case["prior_return_pct"])
        ]
        ranked: list[tuple[int, float, str, dict[str, Any]]] = []
        for control in pool:
            same_group = control["taxonomy_group_id"] == case["taxonomy_group_id"]
            same_industry = control.get("industry_code") == case.get("industry_code")
            if same_group and not case["taxonomy_is_catch_all"]:
                tier = 0
            elif same_industry and str(case.get("industry_code")) not in ("20", "31", "19"):
                tier = 1
            else:
                tier = 2
            case_turnover = max(float(case.get("avg_daily_turnover_ntd") or 1), 1)
            control_turnover = max(float(control.get("avg_daily_turnover_ntd") or 1), 1)
            distance = (
                abs(case["prior_return_pct"] - control["prior_return_pct"]) / 10
                + abs(math.log(case_turnover) - math.log(control_turnover)) / 2
                + (0.5 if case["below_ma20"] != control["below_ma20"] else 0)
            )
            if distance <= 1.25:
                ranked.append((tier, distance, control["stock_id"], control))
        ranked.sort(key=lambda item: (item[0], item[1], item[2]))
        chosen = ranked[:controls_per_case]
        if len(chosen) < controls_per_case:
            unmatched.append(f"{case['week']}:{case['stock_id']}")
        for tier, distance, _, control in chosen:
            used.add((control["week"], control["stock_id"]))
            pairs.append({
                "case_key": f"{case['week']}:{case['stock_id']}",
                "control_key": f"{control['week']}:{control['stock_id']}",
                "match_tier": tier,
                "distance": rounded(distance),
            })
    return pairs, unmatched


def find_env_token() -> str:
    if os.environ.get("FINMIND_TOKEN"):
        return os.environ["FINMIND_TOKEN"]
    for parent in (PODCAST_ROOT, *PODCAST_ROOT.parents):
        env_path = parent / ".env.local"
        if not env_path.exists():
            continue
        for line in env_path.read_text().splitlines():
            if line.startswith("FINMIND_TOKEN="):
                return line.split("=", 1)[1].strip().strip("\"'")
    raise StudyError("找不到 FINMIND_TOKEN；API 補充層停止，官方凍結母體仍可單獨重跑")


def atomic_json(path: Path, value: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(f".{path.name}.{os.getpid()}.tmp")
    temporary.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n")
    temporary.replace(path)


def file_mtime_utc(path: Path) -> str:
    return datetime.fromtimestamp(path.stat().st_mtime, timezone.utc).replace(
        microsecond=0,
    ).isoformat()


def validate_finmind_payload(payload: Any, dataset: str, stock_id: str) -> dict[str, Any]:
    if not isinstance(payload, dict):
        raise StudyError(f"FinMind {dataset}/{stock_id} payload 不是 object")
    rows = payload.get("data")
    if payload.get("status") != 200 or not isinstance(rows, list):
        raise StudyError(f"FinMind {dataset}/{stock_id} schema/status 異常")
    for index, row in enumerate(rows):
        if not isinstance(row, dict):
            raise StudyError(f"FinMind {dataset}/{stock_id} data[{index}] 不是 object")
        if str(row.get("stock_id", "")) != stock_id:
            raise StudyError(f"FinMind {dataset}/{stock_id} data[{index}] stock_id 不符")
        raw_date = str(row.get("date", ""))
        try:
            date.fromisoformat(raw_date)
        except ValueError as error:
            raise StudyError(
                f"FinMind {dataset}/{stock_id} data[{index}] 日期格式異常"
            ) from error
        if not FINMIND_QUERY_START <= raw_date <= FINMIND_QUERY_END:
            raise StudyError(f"FinMind {dataset}/{stock_id} data[{index}] 超出查詢日期")
    return payload


def finmind_fetch(
    token: str,
    dataset: str,
    stock_id: str,
    cache_dir: Path,
    refresh: bool,
) -> dict[str, Any]:
    cache_path = cache_dir / dataset / f"{stock_id}-{FINMIND_QUERY_START}-to-{FINMIND_QUERY_END}.json"
    if cache_path.exists() and not refresh:
        raw = cache_path.read_bytes()
        payload = validate_finmind_payload(json.loads(raw), dataset, stock_id)
        return {
            "payload": payload,
            "sha256": sha256_bytes(raw),
            "cache_hit": True,
            "snapshot_file_mtime_utc": file_mtime_utc(cache_path),
        }
    query = urllib.parse.urlencode({
        "dataset": dataset,
        "data_id": stock_id,
        "start_date": FINMIND_QUERY_START,
        "end_date": FINMIND_QUERY_END,
    })
    last_error: Optional[Exception] = None
    for attempt in range(4):
        request = urllib.request.Request(
            f"{FINMIND_URL}?{query}",
            headers={"Authorization": f"Bearer {token}", "User-Agent": STUDY_VERSION},
        )
        try:
            with urllib.request.urlopen(request, timeout=45) as response:
                raw = response.read()
            payload = validate_finmind_payload(json.loads(raw), dataset, stock_id)
            atomic_json(cache_path, payload)
            canonical_raw = cache_path.read_bytes()
            return {
                "payload": payload,
                "sha256": sha256_bytes(canonical_raw),
                "cache_hit": False,
                "snapshot_file_mtime_utc": file_mtime_utc(cache_path),
            }
        except (urllib.error.HTTPError, urllib.error.URLError, TimeoutError, StudyError) as error:
            last_error = error
            status = getattr(error, "code", None)
            if status in (401, 402, 403):
                break
            time.sleep(1.5 * (attempt + 1))
    raise StudyError(f"FinMind {dataset}/{stock_id} 失敗：{type(last_error).__name__}")


def within(rows: list[dict[str, Any]], start: str, end: str) -> list[dict[str, Any]]:
    return sorted(
        [row for row in rows if start <= str(row.get("date", "")) <= end],
        key=lambda row: (row.get("date", ""), row.get("name", "")),
    )


def derive_large_holder(holding: list[dict[str, Any]], end: str) -> dict[str, Any]:
    by_date: defaultdict[str, list[dict[str, Any]]] = defaultdict(list)
    for item in holding:
        if str(item.get("date", "")) <= end:
            by_date[str(item["date"])].append(item)
    dates = sorted(by_date)
    if len(dates) < 2:
        return {"status": "unavailable", "reason": "fewer_than_two_weekly_points"}
    previous_date, latest_date = dates[-2:]
    if latest_date != end:
        return {
            "status": "unavailable",
            "reason": "stale_latest_point",
            "expected_latest_date": date_label(end),
            "latest_date": date_label(latest_date),
        }

    def large(items: list[dict[str, Any]]) -> tuple[Optional[float], Optional[float]]:
        match = next(
            (item for item in items if item.get("HoldingSharesLevel") == "more than 1,000,001"),
            None,
        )
        return (
            float(match["percent"]) if match and finite(match.get("percent")) else None,
            float(match["unit"]) if match and finite(match.get("unit")) else None,
        )

    previous_pct, previous_units = large(by_date[previous_date])
    latest_pct, latest_units = large(by_date[latest_date])
    return {
        "status": "available" if previous_pct is not None and latest_pct is not None else "unavailable",
        "previous_date": date_label(previous_date),
        "latest_date": date_label(latest_date),
        "previous_pct": previous_pct,
        "latest_pct": latest_pct,
        "delta_pp": rounded(latest_pct - previous_pct) if latest_pct is not None and previous_pct is not None else None,
        "delta_shares": latest_units - previous_units if latest_units is not None and previous_units is not None else None,
    }


def derive_finmind(
    api: dict[tuple[str, str], dict[str, Any]],
    row: dict[str, Any],
) -> dict[str, Any]:
    stock_id = row["stock_id"]
    start = bare_date(row["feature_window"]["start"])
    end = bare_date(row["feature_window"]["end"])
    expected_dates = [bare_date(value) for value in row["source_dates"]["trading_days"]]
    result: dict[str, Any] = {}

    institutional = within(
        api[("TaiwanStockInstitutionalInvestorsBuySell", stock_id)]["payload"]["data"],
        start,
        end,
    )
    required_actors = {
        "Foreign_Investor",
        "Foreign_Dealer_Self",
        "Investment_Trust",
        "Dealer_self",
        "Dealer_Hedging",
    }
    actor_by_date: defaultdict[str, set[str]] = defaultdict(set)
    sums: defaultdict[str, float] = defaultdict(float)
    for item in institutional:
        actor_by_date[str(item["date"])].add(str(item["name"]))
        sums[str(item["name"])] += float(item["buy"]) - float(item["sell"])
    local_metrics = row.get("metrics") or {}
    institutional_complete = (
        sorted(actor_by_date) == expected_dates
        and all(required_actors <= actor_by_date[value] for value in expected_dates)
    )
    if institutional_complete:
        result["institutional"] = {
            "status": "available",
            "foreign_investor_lots": rounded(sums["Foreign_Investor"] / 1000, 3),
            "foreign_dealer_self_lots": rounded(sums["Foreign_Dealer_Self"] / 1000, 3),
            "investment_trust_lots": rounded(sums["Investment_Trust"] / 1000, 3),
            "dealer_lots": rounded((sums["Dealer_self"] + sums["Dealer_Hedging"]) / 1000, 3),
            "frozen_foreign_lots": local_metrics.get("foreign_lots"),
            "frozen_trust_lots": local_metrics.get("trust_lots"),
            "foreign_revision_delta_lots": rounded(
                sums["Foreign_Investor"] / 1000 - float(local_metrics.get("foreign_lots") or 0), 3,
            ),
            "trust_revision_delta_lots": rounded(
                sums["Investment_Trust"] / 1000 - float(local_metrics.get("trust_lots") or 0), 3,
            ),
        }
    else:
        result["institutional"] = {
            "status": "unavailable",
            "reason": "incomplete_actual_trading_days_or_actor_rows",
            "expected_dates": [date_label(value) for value in expected_dates],
            "returned_dates": [date_label(value) for value in sorted(actor_by_date)],
        }

    margin = within(
        api[("TaiwanStockMarginPurchaseShortSale", stock_id)]["payload"]["data"],
        start,
        end,
    )
    if margin and sorted({str(item["date"]) for item in margin}) == expected_dates:
        margin_start = float(margin[0]["MarginPurchaseYesterdayBalance"])
        margin_end = float(margin[-1]["MarginPurchaseTodayBalance"])
        short_start = float(margin[0]["ShortSaleYesterdayBalance"])
        short_end = float(margin[-1]["ShortSaleTodayBalance"])
        result["margin"] = {
            "status": "available",
            "start_lots": margin_start,
            "end_lots": margin_end,
            "delta_lots": margin_end - margin_start,
            "delta_pct": rounded((margin_end / margin_start - 1) * 100 if margin_start else None),
            "short_start_lots": short_start,
            "short_end_lots": short_end,
            "short_delta_lots": short_end - short_start,
        }
    else:
        result["margin"] = {
            "status": "unavailable", "reason": "missing_or_incomplete_actual_trading_days",
        }

    shareholding = within(
        api[("TaiwanStockShareholding", stock_id)]["payload"]["data"],
        start,
        end,
    )
    if shareholding and sorted({str(item["date"]) for item in shareholding}) == expected_dates:
        result["foreign_shareholding"] = {
            "status": "available",
            "start_ratio_pct": float(shareholding[0]["ForeignInvestmentSharesRatio"]),
            "end_ratio_pct": float(shareholding[-1]["ForeignInvestmentSharesRatio"]),
            "delta_pp": rounded(
                float(shareholding[-1]["ForeignInvestmentSharesRatio"])
                - float(shareholding[0]["ForeignInvestmentSharesRatio"]),
            ),
        }
    else:
        result["foreign_shareholding"] = {
            "status": "unavailable", "reason": "missing_or_incomplete_actual_trading_days",
        }

    holding = api[("TaiwanStockHoldingSharesPer", stock_id)]["payload"]["data"]
    result["large_holder_over_1000_lots"] = derive_large_holder(holding, end)

    prices = within(api[("TaiwanStockPriceAdj", stock_id)]["payload"]["data"], start, end)
    price_dates = sorted({str(item["date"]) for item in prices})
    volumes = [float(item["Trading_Volume"]) for item in prices if finite(item.get("Trading_Volume"))]
    result["volume_shape"] = {
        "status": "available" if price_dates == expected_dates and len(volumes) == len(expected_dates) else "unavailable",
        "session_n": len(volumes),
        "last2_over_first3": rounded(
            statistics.fmean(volumes[-2:]) / statistics.fmean(volumes[:3])
            if price_dates == expected_dates and len(volumes) == len(expected_dates)
            and len(volumes) >= 4 and statistics.fmean(volumes[:3]) else None,
        ),
    }
    return result


def cohort_api_summary(observations: list[dict[str, Any]], role: str) -> dict[str, Any]:
    selected = [row for row in observations if row["api_role"] == role]
    def values(path: tuple[str, ...]) -> list[float]:
        output = []
        for row in selected:
            value: Any = row["finmind"]
            for key in path:
                value = value.get(key) if isinstance(value, dict) else None
            if finite(value):
                output.append(float(value))
        return output
    metrics = {
        "dealer_lots": ("institutional", "dealer_lots"),
        "margin_delta_pct": ("margin", "delta_pct"),
        "foreign_shareholding_delta_pp": ("foreign_shareholding", "delta_pp"),
        "large_holder_delta_pp": ("large_holder_over_1000_lots", "delta_pp"),
        "volume_last2_over_first3": ("volume_shape", "last2_over_first3"),
    }
    return {
        "n": len(selected),
        "medians": {key: rounded(median(values(path))) for key, path in metrics.items()},
        "positive_share_pct": {
            key: pct(sum(value > 0 for value in values(path)), len(values(path)))
            for key, path in metrics.items()
        },
        "available_n": {key: len(values(path)) for key, path in metrics.items()},
    }


def paired_api_summary(observations: list[dict[str, Any]]) -> dict[str, Any]:
    by_pair: defaultdict[str, dict[str, dict[str, Any]]] = defaultdict(dict)
    for observation in observations:
        by_pair[observation["pair_key"]][observation["api_role"]] = observation
    metrics = {
        "dealer_lots": ("institutional", "dealer_lots"),
        "margin_delta_pct": ("margin", "delta_pct"),
        "foreign_shareholding_delta_pp": ("foreign_shareholding", "delta_pp"),
        "large_holder_delta_pp": ("large_holder_over_1000_lots", "delta_pp"),
        "volume_last2_over_first3": ("volume_shape", "last2_over_first3"),
    }
    result: dict[str, Any] = {}

    for metric_id, path in metrics.items():
        observations_with_diff: list[tuple[str, str, float]] = []
        for pair in by_pair.values():
            if "case" not in pair or "control" not in pair:
                continue
            pair_values = []
            for role in ("case", "control"):
                value: Any = pair[role]["finmind"]
                for key in path:
                    value = value.get(key) if isinstance(value, dict) else None
                pair_values.append(value)
            if all(finite(value) for value in pair_values):
                observations_with_diff.append((
                    pair["case"]["week"],
                    pair["case"]["stock_id"],
                    float(pair_values[0]) - float(pair_values[1]),
                ))
        summary = describe_differences([item[2] for item in observations_with_diff])
        summary["by_week"] = {
            week.label: describe_differences([
                item[2] for item in observations_with_diff if item[0] == week.label
            ])
            for week in WEEKS
        }
        first_by_stock: dict[str, float] = {}
        for week in WEEKS:
            for observation_week, stock_id, difference in observations_with_diff:
                if observation_week == week.label and stock_id not in first_by_stock:
                    first_by_stock[stock_id] = difference
        summary["unique_stock_first_occurrence"] = describe_differences(list(first_by_stock.values()))
        result[metric_id] = summary
    return result


def run_finmind(
    rows_by_key: dict[str, dict[str, Any]],
    pairs: list[dict[str, Any]],
    args: argparse.Namespace,
) -> dict[str, Any]:
    token = find_env_token()
    keys = sorted({pair[side] for pair in pairs for side in ("case_key", "control_key")})
    stock_ids = sorted({rows_by_key[key]["stock_id"] for key in keys})
    jobs = [(dataset, stock_id) for dataset in FINMIND_DATASETS for stock_id in stock_ids]
    api: dict[tuple[str, str], dict[str, Any]] = {}
    failures: list[str] = []
    with ThreadPoolExecutor(max_workers=args.max_workers) as executor:
        futures = {
            executor.submit(
                finmind_fetch, token, dataset, stock_id, args.cache_dir, args.refresh_finmind,
            ): (dataset, stock_id)
            for dataset, stock_id in jobs
        }
        for future in as_completed(futures):
            dataset, stock_id = futures[future]
            try:
                api[(dataset, stock_id)] = future.result()
            except Exception as error:  # keep exact dataset/id, never include token
                failures.append(f"{dataset}:{stock_id}:{type(error).__name__}")
    if failures:
        raise StudyError("FinMind API incomplete，fail-closed：" + ",".join(failures[:12]))

    observations: list[dict[str, Any]] = []
    for pair in pairs:
        for role, key_name in (("case", "case_key"), ("control", "control_key")):
            source = rows_by_key[pair[key_name]]
            observations.append({
                "api_role": role,
                "pair_key": pair["case_key"],
                "week": source["week"],
                "stock_id": source["stock_id"],
                "name": source["name"],
                "finmind": derive_finmind(api, source),
            })
    source_receipts = {
        f"{dataset}:{stock_id}": {
            "sha256": result["sha256"],
            "row_n": len(result["payload"]["data"]),
            "cache_hit": result["cache_hit"],
            "snapshot_file_mtime_utc": result["snapshot_file_mtime_utc"],
        }
        for (dataset, stock_id), result in sorted(api.items())
    }
    availability_metric_paths = {
        "dealer_lots": ("institutional", "dealer_lots"),
        "margin_delta_pct": ("margin", "delta_pct"),
        "foreign_shareholding_delta_pp": ("foreign_shareholding", "delta_pp"),
        "large_holder_delta_pp": ("large_holder_over_1000_lots", "delta_pp"),
        "volume_last2_over_first3": ("volume_shape", "last2_over_first3"),
    }
    availability_exceptions = []
    for observation in observations:
        unavailable_fields = []
        for field, path in availability_metric_paths.items():
            value: Any = observation["finmind"]
            for key in path:
                value = value.get(key) if isinstance(value, dict) else None
            if not finite(value):
                unavailable_fields.append(field)
        if unavailable_fields:
            availability_exceptions.append({
                key: observation[key]
                for key in ("api_role", "pair_key", "week", "stock_id", "name")
            } | {"unavailable_fields": unavailable_fields})
    snapshot_times = sorted(
        receipt["snapshot_file_mtime_utc"] for receipt in source_receipts.values()
    )
    return {
        "status": "complete",
        "revision_warning": (
            "FinMind 是 revision-sensitive current-view snapshot；每筆 receipt 明記本輪是 "
            "cache hit 或 live fetch 與 snapshot file mtime。只做補充特徵與第二源差異，"
            "不得取代當週凍結官方 scanner 或回寫事前 gate。"
        ),
        "query_window": {
            "start": date_label(FINMIND_QUERY_START),
            "end": date_label(FINMIND_QUERY_END),
        },
        "dataset_definitions": {
            "institutional_buy_sell_unit": "shares; derived lots = shares / 1000",
            "margin_balance_unit": "lots",
            "holding_distribution_frequency": "weekly",
            "foreign_definition": (
                "Foreign_Investor 與 Foreign_Dealer_Self 分欄；主分析不把兩者混成未標籤外資"
            ),
        },
        "unique_stock_n": len(stock_ids),
        "request_n": len(jobs),
        "dataset_stock_n": len(jobs),
        "cache_hit_n": sum(result["cache_hit"] for result in api.values()),
        "live_fetch_n": sum(not result["cache_hit"] for result in api.values()),
        "snapshot_file_mtime_utc_range": {
            "min": snapshot_times[0] if snapshot_times else None,
            "max": snapshot_times[-1] if snapshot_times else None,
        },
        "source_receipts": source_receipts,
        "availability_exceptions": availability_exceptions,
        "matched_cohort": {
            "case": cohort_api_summary(observations, "case"),
            "control": cohort_api_summary(observations, "control"),
            "paired": paired_api_summary(observations),
        },
        "observations": observations,
    }


def run_large_holder_holdout(
    all_rows: list[dict[str, Any]],
    leaders: list[dict[str, Any]],
    by_week: dict[str, list[dict[str, Any]]],
    args: argparse.Namespace,
) -> dict[str, Any]:
    if args.holdout_cases_per_week < 1:
        raise StudyError("--holdout-cases-per-week 必須至少為 1")
    leader_stock_ids = {row["stock_id"] for row in leaders}
    seen_case_stock_ids: set[str] = set()
    sampled_cases: list[dict[str, Any]] = []
    sampled_by_week: dict[str, int] = {}
    for week in WEEKS:
        candidates = [
            row for row in all_rows
            if row["week"] == week.label
            and row["outcome_gt_10"]
            and row["stock_id"] not in leader_stock_ids
            and row["stock_id"] not in seen_case_stock_ids
        ]
        candidates.sort(key=lambda row: sha256_bytes(
            f"{row['week']}:{row['stock_id']}:large-holder-holdout/v1".encode(),
        ))
        selected = candidates[:args.holdout_cases_per_week]
        sampled_cases.extend(selected)
        seen_case_stock_ids.update(row["stock_id"] for row in selected)
        sampled_by_week[week.label] = len(selected)

    pairs, unmatched = match_controls(
        sampled_cases,
        by_week,
        1,
        excluded_stock_ids=leader_stock_ids,
    )
    rows_by_key = {
        f"{row['week']}:{row['stock_id']}": row
        for row in (*all_rows, *sampled_cases)
    }
    token = find_env_token()
    keys = sorted({pair[side] for pair in pairs for side in ("case_key", "control_key")})
    stock_ids = sorted({rows_by_key[key]["stock_id"] for key in keys})
    dataset = "TaiwanStockHoldingSharesPer"
    api: dict[str, dict[str, Any]] = {}
    failures: list[str] = []
    with ThreadPoolExecutor(max_workers=args.max_workers) as executor:
        futures = {
            executor.submit(
                finmind_fetch, token, dataset, stock_id, args.cache_dir, args.refresh_finmind,
            ): stock_id
            for stock_id in stock_ids
        }
        for future in as_completed(futures):
            stock_id = futures[future]
            try:
                api[stock_id] = future.result()
            except Exception as error:
                failures.append(f"{stock_id}:{type(error).__name__}")
    if failures:
        raise StudyError("FinMind large-holder holdout incomplete：" + ",".join(failures[:12]))

    observations: list[dict[str, Any]] = []
    differences_by_week: defaultdict[str, list[float]] = defaultdict(list)
    for pair in pairs:
        pair_values: dict[str, Optional[float]] = {}
        for role, key_name in (("case", "case_key"), ("control", "control_key")):
            source = rows_by_key[pair[key_name]]
            end = bare_date(source["feature_window"]["end"])
            derived = derive_large_holder(api[source["stock_id"]]["payload"]["data"], end)
            pair_values[role] = derived.get("delta_pp")
            observations.append({
                "role": role,
                "pair_key": pair["case_key"],
                "week": source["week"],
                "stock_id": source["stock_id"],
                "name": source["name"],
                "large_holder_over_1000_lots": derived,
            })
        if finite(pair_values["case"]) and finite(pair_values["control"]):
            differences_by_week[rows_by_key[pair["case_key"]]["week"]].append(
                float(pair_values["case"]) - float(pair_values["control"]),
            )
    all_differences = [value for values in differences_by_week.values() for value in values]
    summary = describe_differences(all_differences)
    summary["by_week"] = {
        week.label: describe_differences(differences_by_week[week.label])
        for week in WEEKS
    }
    source_receipts = {
        f"{dataset}:{stock_id}": {
            "sha256": result["sha256"],
            "row_n": len(result["payload"]["data"]),
            "cache_hit": result["cache_hit"],
            "snapshot_file_mtime_utc": result["snapshot_file_mtime_utc"],
        }
        for stock_id, result in sorted(api.items())
    }
    snapshot_times = sorted(
        receipt["snapshot_file_mtime_utc"] for receipt in source_receipts.values()
    )
    return {
        "status": "complete",
        "design": (
            f"stock-disjoint from all {len(leader_stock_ids)} unique leaderboard stocks; "
            "deterministic SHA-256 sample of "
            "full-market >10% outcomes, max N per week; 1:1 same-week baseline matching"
        ),
        "not_time_holdout_warning": (
            "這是榜外股票 holdout，但仍使用相同五週；可降低榜單代表股 selection bias，"
            "不能取代未來週的真正 out-of-time 驗證。"
        ),
        "cases_per_week_cap": args.holdout_cases_per_week,
        "sampled_case_n_by_week": sampled_by_week,
        "pair_n": len(pairs),
        "requested_case_n": len(sampled_cases),
        "unmatched_case_keys": unmatched,
        "unique_stock_n": len(stock_ids),
        "request_n": len(stock_ids),
        "dataset_stock_n": len(stock_ids),
        "cache_hit_n": sum(result["cache_hit"] for result in api.values()),
        "live_fetch_n": sum(not result["cache_hit"] for result in api.values()),
        "snapshot_file_mtime_utc_range": {
            "min": snapshot_times[0] if snapshot_times else None,
            "max": snapshot_times[-1] if snapshot_times else None,
        },
        "match_tier_counts": dict(Counter(str(pair["match_tier"]) for pair in pairs)),
        "paired_result": summary,
        "source_receipts": source_receipts,
        "pairs": pairs,
        "observations": observations,
    }


def render_report(result: dict[str, Any]) -> str:
    def f1(value: Any) -> str:
        return "—" if not finite(value) else f"{float(value):.1f}"

    def f2(value: Any) -> str:
        return "—" if not finite(value) else f"{float(value):.2f}"

    def f3(value: Any) -> str:
        return "—" if not finite(value) else f"{float(value):.3f}"

    pooled = result["full_market"]["pooled"]
    taxonomy_clean = result["taxonomy_sensitive_market"]["pooled"]
    leaders = result["leader_cards"]
    leader_buckets = leaders["price_bucket_counts"]
    leader_reversal_n = leader_buckets.get("lt_-10", 0) + leader_buckets.get("-10_to_-3", 0)
    leader_quiet_n = leader_buckets.get("-3_to_3", 0)
    leader_momentum_n = (
        leader_buckets.get("3_to_10", 0)
        + leader_buckets.get("10_to_20", 0)
        + leader_buckets.get("gt_20", 0)
    )
    fallback_leader_names = [
        row["name"]
        for row in result["leader_observations"]
        if row["outcome_basis"] != "next_frozen_full_week"
    ]
    gates = pooled["gates"]
    taxonomy_clean_gates = taxonomy_clean["gates"]
    lines = [
        "# 飆股前一週籌碼研究（2026-08-30）",
        "",
        "> 這是回溯研究，不是 EP50 發布名單的事後改稿。排行榜只當案例；簡化條件的命中率以五個同週、通過流動性與資料完整 gate 的可交易母體計算，不能冒充 exact A3 replay。",
        "",
        "## 先講結論",
        "",
        f"- 五週可交易母體共有 {pooled['observation_n']:,} 個股票－週；次週漲超過 10% 有 {pooled['hit_gt_10_n']:,} 筆（{f1(pooled['hit_gt_10_rate_pct'])}%），至少 20% 有 {pooled['hit_20_n']:,} 筆（{f1(pooled['hit_20_rate_pct'])}%）；5%～10%（含 10%）的平手有 {pooled['outcome_grade_counts'].get('draw', 0):,} 筆。",
        f"- 排行榜 {leaders['observation_n']} 筆強勢代表中，前一週外資與投信同時週買超只有 {leaders['weekly_dual_buy_n']} 筆；至少一邊週買超 {leaders['weekly_any_side_buy_n']} 筆。價格形狀是反轉 {leader_reversal_n}、安靜 {leader_quiet_n}、動能 {leader_momentum_n}；飆股不是單一『安靜吃貨』形狀。",
        f"- 排除 EP40 taxonomy 回看污染後，把四句口語條件做成簡化 ablation，只選到 {taxonomy_clean_gates['public_four_gate_ablation']['outcome_gt_10']['selected_n']} 筆、命中 {taxonomy_clean_gates['public_four_gate_ablation']['outcome_gt_10']['hit_n']} 筆，命中率 {f1(taxonomy_clean_gates['public_four_gate_ablation']['outcome_gt_10']['precision_pct'])}%，lift {f2(taxonomy_clean_gates['public_four_gate_ablation']['outcome_gt_10']['lift'])}；這不能替代 exact A3 backtest，也不支持把四句當唯一選股器。",
        "- 前一週價格呈兩端形狀：大跌後反轉與已轉強後續攻都會出飆股；正負 3% 的單一路徑反而漏掉最多。每週 regime 差異很大，必須保留逐週結果，不能只看 pooled 數字。",
        "",
        "## 窗口鏈",
        "",
        "| 研究對 | 前週特徵 | 榜單短窗 | 完整結果週 |",
        "|---|---|---|---|",
    ]
    for week_id, windows in result["window_registry"].items():
        lines.append(
            f"| {week_id} | {windows['feature_week']['start']}～{windows['feature_week']['end']} | "
            f"{windows['leader_board_partial_window']['start']}～{windows['leader_board_partial_window']['end']} "
            f"（{len(windows['leader_board_partial_window']['sessions'])} 個交易日） | "
            f"{windows['full_outcome_week']['start']}～{windows['full_outcome_week']['end']} |"
        )
    lines.extend([
        "",
        "## 四句簡化 ablation 與單項特徵",
        "",
        "| 條件 | 選中 | >10% 命中 | 命中率 | Lift | 召回率 |",
        "|---|---:|---:|---:|---:|---:|",
    ])
    labels = {
        "weekly_dual_buy": "外資投信全週雙買",
        "daily_any_side_all": "每日至少一邊買超",
        "price_flat_3pct": "股價正負 3%",
        "sector_positive": "同群同市場 peer 中位數轉正（排除 EP40）",
        "public_four_gate_ablation": "四句簡化 ablation 全過（排除 EP40）",
        "q1_core_cross_version": "跨版本 Q1-core",
        "a3_daily_core_cross_version": "Q1-core＋每日有人買",
        "dual_plus_daily": "雙買＋每日有人買",
        "dual_daily_flat": "雙買＋每日有人買＋股價正負 3%",
        "dual_plus_flat": "雙買＋股價正負 3%",
        "flat_plus_sector": "股價正負 3%＋族群確認（排除 EP40）",
    }
    taxonomy_sensitive_gate_ids = {
        "sector_positive", "public_four_gate_ablation", "flat_plus_sector",
    }
    for gate_id, label in labels.items():
        source_gates = taxonomy_clean_gates if gate_id in taxonomy_sensitive_gate_ids else gates
        metric = source_gates[gate_id]["outcome_gt_10"]
        lines.append(
            f"| {label} | {metric['selected_n']} | {metric['hit_n']} | "
            f"{f1(metric['precision_pct'])}% | {f2(metric['lift'])} | {f1(metric['recall_pct'])}% |"
        )
    q1 = result["q1_role_analysis"]["q1_core"]
    q1_taxonomy = result["q1_role_analysis"]["q1_core_same_taxonomy_sensitivity"]
    q1_daily = result["q1_role_analysis"]["q1_core_plus_daily"]
    q1_daily_taxonomy = result["q1_role_analysis"][
        "q1_core_plus_daily_same_taxonomy_sensitivity"
    ]
    lines.extend([
        "",
        "## Q1 其實抓到什麼",
        "",
        f"跨版本可重算的 Q1-core 共 {q1['actual']['n']} 筆，次週漲超過 10% 只有 {q1['actual']['upside_gt_10_n']} 筆；加『每天至少一方買超』後是 {q1_daily['actual']['n']} 筆、{q1_daily['actual']['upside_gt_10_n']} 筆。它沒有交付飆股預測。",
        f"但這個 surrogate 的次週波動標準差是 {f2(q1['actual']['population_stddev_pct'])}%，同週、同市場、同成交額層、同為正負 3% 的模擬對照中位是 {f2(q1['matched_control_simulation_median']['population_stddev_pct'])}%；跌超過 5% 是 {f1(q1['actual']['downside_le_-5_pct'])}%，對照 {f1(q1['matched_control_simulation_median']['downside_le_-5_pct'])}%。",
        f"它出現防守型特徵，但 {q1['actual']['n']} 筆只有 {q1['selected_composition']['unique_stock_n']} 檔不重複股票、上市 {q1['selected_composition']['market_counts'].get('上市', 0)} 筆，而且尚未配歷史 beta、波動與產業；這只能列成 shadow 假說，不能直接宣稱 exact live Q1 已證明是防守名單。可以確定的是：這個 surrogate 沒有交付『埋伏飆股』的上漲預測。",
        f"敏感度再要求同 taxonomy，只剩 {q1_taxonomy['actual']['n']} 筆可配；波動 {f2(q1_taxonomy['actual']['population_stddev_pct'])}% 對模擬 {f2(q1_taxonomy['matched_control_simulation_median']['population_stddev_pct'])}%，單尾 p={f3(q1_taxonomy['one_sided_p_sim_le_actual']['population_stddev_pct'])}。結果對產業配對敏感，不能排除產業組成混淆，也不能拿漂亮的主分析 p 值做公開定論。",
        "逐週可配數由 "
        + "、".join(
            f"{week.label} {q1['selected_n_by_week'].get(week.label, 0)}→{q1_taxonomy['selected_n_by_week'].get(week.label, 0)}"
            for week in WEEKS
        )
        + "；不是同一批 52 筆原封不動比較。",
        f"加每日條件的版本做同 taxonomy 壓測後，可配 {q1_daily_taxonomy['actual']['n']} 筆、{q1_daily_taxonomy['selected_composition']['unique_stock_n']} 檔；波動單尾 p={f3(q1_daily_taxonomy['one_sided_p_sim_le_actual']['population_stddev_pct'])}，但同一批跌逾 5% 的單尾 p={f3(q1_daily_taxonomy['one_sided_p_sim_le_actual']['downside_le_-5_pct'])}。兩個風險終點沒有同時成立，而且這不是 exact A3；只能說它挑到偏安靜的股票，不能說它降低下跌風險。",
    ])
    lines.extend([
        "",
        "## 逐週檢查",
        "",
        "| 特徵週 → 結果週 | 母體 | >10% 基準 | 簡化四句選中 | 命中率 | Lift |",
        "|---|---:|---:|---:|---:|---:|",
    ])
    for week_id, week in result["full_market"]["by_week"].items():
        metric = week["gates"]["public_four_gate_ablation"]["outcome_gt_10"]
        lines.append(
            f"| {week_id}{'*' if week_id in TAXONOMY_LOOKAHEAD_WEEKS else ''} | {week['observation_n']} | {f1(week['hit_gt_10_rate_pct'])}% | "
            f"{metric['selected_n']} | {f1(metric['precision_pct'])}% | {f2(metric['lift'])} |"
        )
    lines.extend([
        "",
        "*EP40 的 sector/taxonomy 欄位使用 2026-07-29 mapping 回套 2026-07-20(Mon)～2026-07-24(Fri)，只留作敏感度揭露，不進上方 taxonomy-sensitive pooled 結論。",
    ])
    lane_specs = (
        ("反轉", "< -3%", "prior_reversal_below_-3"),
        ("安靜", "-3%～3%", "prior_quiet_-3_to_3"),
        ("動能", "> 3%", "prior_momentum_above_3"),
    )
    lines.extend([
        "",
        "## 前一週價格三條互斥 lane",
        "",
        "| Lane | 前週報酬 | 樣本 | >10% 命中率 | ≥20% 命中率 |",
        "|---|---:|---:|---:|---:|",
    ])
    for label, band, gate_id in lane_specs:
        hit_gt_10 = pooled["gates"][gate_id]["outcome_gt_10"]
        hit_20 = pooled["gates"][gate_id]["outcome_ge_20"]
        lines.append(
            f"| {label} | {band} | {hit_gt_10['selected_n']} | "
            f"{f1(hit_gt_10['precision_pct'])}% | {f1(hit_20['precision_pct'])}% |"
        )
    lines.extend([
        "",
        "| 結果週 | 反轉 >10% | 安靜 >10% | 動能 >10% |",
        "|---|---:|---:|---:|",
    ])
    for week_id, week in result["full_market"]["by_week"].items():
        lane_rates = [
            week["gates"][gate_id]["outcome_gt_10"]["precision_pct"]
            for _, _, gate_id in lane_specs
        ]
        lines.append(
            f"| {week_id} | {f1(lane_rates[0])}% | {f1(lane_rates[1])}% | "
            f"{f1(lane_rates[2])}% |"
        )
    lines.extend([
        "",
        "反轉的 pooled 數字被單一全面反彈週明顯拉高，不能直接當下一週勝率。動能 lane 再拆成 3%～10%、10%～20%、20% 以上只做描述；五週資料也沒有證明 8% 是特殊門檻。這三條 lane 先用來避免漏樣本，不直接變成 live 選股規則。",
    ])
    lines.extend([
        "",
        "## 回頭怎麼改埋伏股策略",
        "",
        "1. Q1 不再被當成已證實的『埋伏飆股』：先把防守效果列為 shadow 假說，主要驗收跌逾 5% 與波動；是否改公開名稱與承諾是 owner decision。",
        "2. 真正的埋伏股不能再由盤整＋法人 gate 硬湊。它要從節目研究主線的供應鏈、催化劑與尚未反映的預期差出發，籌碼只做否決證據，不做唯一提名器。",
        "3. 預註冊互斥的反轉（< -3%）、安靜（-3%～3%）與動能（> 3%）三條行情型 shadow；動能股明文標成趨勢股，不得偽裝成埋伏股。3%～10%、10%～20%、20% 以上只做描述 sub-band。",
        "4. 每日有人買與族群同步先降為 disclosure／排序觀察；第一棒不能因同業尚未跟上被判死刑。這是候選變更，未完成 prospective cohort 前不直接覆寫 live。",
        "5. 每週固定 freeze 全市場 base panel、A3 live、A2 shadow、防守 Q1 與研究主線 shadow；結果照主持人規則分成大中（≥20%）、中（>10% 且 <20%）、平手（5%～10%，含 10%）、失準（<5%）。至少累積八個分歧週先做描述，真正 adoption 需達預註冊樣本與 owner 裁決。",
        "",
        "## API 補充層",
        "",
    ])
    api = result["finmind_supplement"]
    if api["status"] == "complete":
        case = api["matched_cohort"]["case"]
        control = api["matched_cohort"]["control"]
        availability_text = "、".join(
            f"{item['api_role']} {item['name']}（{item['stock_id']}）："
            + "/".join(item["unavailable_fields"])
            for item in api["availability_exceptions"]
        )
        lines.extend([
            f"FinMind current-view 層涵蓋 {api['dataset_stock_n']} 個 dataset-stock、{api['unique_stock_n']} 檔股票；本輪 cache hit {api['cache_hit_n']}、live fetch {api['live_fetch_n']}，snapshot file mtime 為 {api['snapshot_file_mtime_utc_range']['min']}～{api['snapshot_file_mtime_utc_range']['max']}。{result['matched_controls']['requested_case_n']} 個有完整五日結果且通過前週 gate 的排行榜案例中，嚴格配對成功 {case['n']} 個、未配到 {len(result['matched_controls']['unmatched_case_keys'])} 個。這層不回寫當週凍結資料。",
            "",
            "| 補充特徵中位數 | 排行榜案例 | 同週對照 |",
            "|---|---:|---:|",
            f"| 自營商淨買賣（張） | {f1(case['medians']['dealer_lots'])} | {f1(control['medians']['dealer_lots'])} |",
            f"| 融資餘額變化 | {f1(case['medians']['margin_delta_pct'])}% | {f1(control['medians']['margin_delta_pct'])}% |",
            f"| 外資持股率變化（百分點） | {f2(case['medians']['foreign_shareholding_delta_pp'])} | {f2(control['medians']['foreign_shareholding_delta_pp'])} |",
            f"| 千張大戶持股變化（百分點） | {f2(case['medians']['large_holder_delta_pp'])} | {f2(control['medians']['large_holder_delta_pp'])} |",
            f"| 後兩日／前三日量能 | {f2(case['medians']['volume_last2_over_first3'])} | {f2(control['medians']['volume_last2_over_first3'])} |",
            "",
            "同一週逐對比較（平手不進勝率分母）：",
            "",
            "| 特徵 | 案例較高／非平手數 | 案例較高率 | 中位差 | 探索性 sign-test p |",
            "|---|---:|---:|---:|---:|",
        ])
        api_labels = {
            "dealer_lots": "自營商淨買賣",
            "margin_delta_pct": "融資餘額變化",
            "foreign_shareholding_delta_pp": "外資持股率變化",
            "large_holder_delta_pp": "千張大戶持股變化",
            "volume_last2_over_first3": "後段量能／前段量能",
        }
        for metric_id, label in api_labels.items():
            paired = api["matched_cohort"]["paired"][metric_id]
            informative_n = paired["paired_n"] - paired["tie_n"]
            lines.append(
                f"| {label} | {paired['case_higher_n']}/{informative_n} | "
                f"{f1(paired['case_higher_rate_ex_ties_pct'])}% | "
                f"{f2(paired['median_case_minus_control'])} | "
                f"{f3(paired['exploratory_two_sided_sign_test_p'])} |"
            )
        if availability_text:
            lines.extend([
                "",
                f"API 缺值沒有補零：{availability_text}；相關特徵分母照實縮小。",
            ])
        large = api["matched_cohort"]["paired"]["large_holder_delta_pp"]
        unique_large = large["unique_stock_first_occurrence"]
        weekly_large = "、".join(
            f"{week_id} {metric['case_higher_n']}/{metric['paired_n']}"
            for week_id, metric in large["by_week"].items()
        )
        lines.extend([
            "",
            f"這五個 API 特徵裡，千張以上大戶持股變化在探索組數字最高，但未達可用訊號：案例高於配對股 {large['case_higher_n']}/{large['paired_n']}，五週分別是 {weekly_large}；同一股票只留第一次是 {unique_large['case_higher_n']}/{unique_large['paired_n']}。",
            f"未校正的 sign test p={f3(large['exploratory_two_sided_sign_test_p'])}，但這是五個特徵的探索比較，只能先當待驗候選，不能直接升成 gate 或排序權重。",
        ])
        holdout = result["large_holder_out_of_card_holdout"]
        if holdout["status"] == "complete":
            check = holdout["paired_result"]
            weekly_check = "、".join(
                f"{week_id} {metric['case_higher_n']}/{metric['paired_n']}"
                for week_id, metric in check["by_week"].items()
            )
            lines.extend([
                "",
                "### 榜外股票再驗一次",
                "",
                f"為了不只驗編輯挑出的 {result['leader_cards']['observation_n']} 筆，我把這 {result['leader_cards']['unique_stock_n']} 個股票名稱全部排除，再從完整 >10% 結果組每週用 SHA-256 固定抽樣，配同週 ≤10% 股票；這層另查 {holdout['request_n']} 檔 TDCC。原抽 {holdout['requested_case_n']} 筆，嚴格配對成功 {check['paired_n']} 對、無合格對照 {len(holdout['unmatched_case_keys'])} 筆；案例大戶持股增幅較高 {check['case_higher_n']} 對、較低 {check['case_lower_n']} 對、平手 {check['tie_n']} 對；中位差 {f2(check['median_case_minus_control'])} 個百分點，sign-test p={f3(check['exploratory_two_sided_sign_test_p'])}。",
                f"逐週是 {weekly_check}。這是 out-of-card，不是 out-of-time；能減少榜單挑樣偏誤，仍要等未來週驗證。",
                f"榜外驗證把探索組 {large['case_higher_n']}/{large['paired_n']} 的訊號打回 {check['case_higher_n']}/{check['paired_n']} 較高、{check['case_lower_n']}/{check['paired_n']} 較低：本次榜外樣本不支持千張大戶增加是共通前兆。本輪不把它加入埋伏股 gate 或排序，只保留欄位繼續記錄。",
            ])
    else:
        lines.append("本次未執行 FinMind；加上 `--fetch-finmind` 才會產生補充層。")
    lines.extend([
        "",
        "## 證據邊界",
        "",
        f"- {leaders['observation_n']} 筆榜單是看完盤後挑出的代表，不是事前推薦，也不是完整飆股母體。",
        f"- 主命中率不是所有上市櫃股票：只含前週日均成交額至少 5,000 萬元、收盤至少 5 元、公司行動已驗，且下一週有完整結果的 {pooled['observation_n']:,} 個股票－週。",
        f"- {'、'.join(fallback_leader_names)}在下一完整週 scanner 沒有可比結果，只進前週描述，不進結果母體。",
        "- 凍結 scanner 的五週結果逐週揭露，避免 pooled 數字被單一全面反彈週主導。",
        "- `sector_positive` 使用固定 2026-07-29 taxonomy；它回套 EP40 時 outcome 已開始，因此 EP40 的 taxonomy-sensitive 數字只作敏感度揭露，不進四週 pooled 結論。",
        "- 四句 ablation 不是 exact A3：這裡的 sector peer 只排除當前股票，沒有重播 A3 的 latent co-candidate exclusion／fixed-point median；這裡也把 weekly dual buy 當測試條件，而 A3 的 institutional sync 是 disclosure-only。",
        "- 完整 outcome 是前一週 Friday close 到下一週 Friday close 的 event-aware 報酬：官方公司行動為 present 才用 adjusted return，verified absent 用 raw return；API 補充資料可能隨供應商後續修訂。",
        "- Friday close 標籤使用 Friday 收盤後完整籌碼，是預測標籤，不冒充 Monday 開盤可直接成交的報酬；未來 prospective evaluator 必須另記可執行進場價。",
        "- 榜外 holdout 允許同一控制股跨週重複，也可能在不同週切換 case／control，因此 sign test 只標探索性，不當正式獨立樣本推論。",
        "- 本研究只提出 shadow 實驗，沒有自動修改 live policy。",
        "",
    ])
    return "\n".join(lines)


def main() -> int:
    args = parse_args()
    taxonomy_path = PODCAST_ROOT / "data/sector-taxonomy.json"
    taxonomy, taxonomy_hash = read_json(taxonomy_path)
    source_hashes = {str(taxonomy_path.relative_to(PODCAST_ROOT)): taxonomy_hash}
    all_rows: list[dict[str, Any]] = []
    all_leaders: list[dict[str, Any]] = []
    leader_ids_by_week: dict[str, list[str]] = {}
    for week in WEEKS:
        rows, leader_rows, leader_ids = build_population(week, taxonomy, source_hashes)
        all_rows.extend(rows)
        all_leaders.extend(leader_rows)
        leader_ids_by_week[week.label] = leader_ids
    windows: dict[str, Any] = {}
    for week in WEEKS:
        board, _ = read_json(PODCAST_ROOT / f"ep{week.board_episode}/sector-board.json")
        feature, _ = read_json(PODCAST_ROOT / f"ep{week.feature_episode}/biaotai-scan.json")
        outcome, _ = read_json(PODCAST_ROOT / f"ep{week.outcome_episode}/biaotai-scan.json")
        windows[week.label] = {
            "feature_week": {
                "start": feature["metadata"]["week_start"],
                "end": feature["metadata"]["week_end"],
            },
            "leader_board_partial_window": {
                "start": date_label(board["window"]["baseline_date"]),
                "sessions": [date_label(value) for value in board["window"]["session_dates"]],
                "end": date_label(board["window"]["session_dates"][-1]),
            },
            "full_outcome_week": {
                "start": outcome["metadata"]["week_start"],
                "end": outcome["metadata"]["week_end"],
            },
        }
    by_week = {
        week_id: [row for row in all_rows if row["week"] == week_id]
        for week_id in leader_ids_by_week
    }
    leaders = all_leaders
    matched_leader_cases = [
        row for row in leaders
        if row["baseline_eligible"] and row["outcome_basis"] == "next_frozen_full_week"
    ]
    leader_stock_ids = {row["stock_id"] for row in leaders}
    pairs, unmatched_leader_cases = match_controls(
        matched_leader_cases,
        by_week,
        args.controls_per_case,
        excluded_stock_ids=leader_stock_ids,
    )
    rows_by_key = {
        f"{row['week']}:{row['stock_id']}": row
        for row in (*all_rows, *leaders)
    }
    if args.fetch_finmind:
        finmind = run_finmind(rows_by_key, pairs, args)
        large_holder_holdout = run_large_holder_holdout(
            all_rows, leaders, by_week, args,
        )
    else:
        finmind = {"status": "not_run", "reason": "--fetch-finmind not supplied"}
        large_holder_holdout = {
            "status": "not_run", "reason": "--fetch-finmind not supplied",
        }
    result = {
        "schema_version": STUDY_VERSION,
        "runner": {
            "path": str(Path(__file__).resolve().relative_to(PODCAST_ROOT)),
            "sha256": sha256_bytes(Path(__file__).read_bytes()),
            "arguments": {
                "fetch_finmind": args.fetch_finmind,
                "refresh_finmind": args.refresh_finmind,
                "controls_per_case": args.controls_per_case,
                "holdout_cases_per_week": args.holdout_cases_per_week,
                "max_workers": args.max_workers,
            },
        },
        "generated_at_utc": datetime.now(timezone.utc).replace(microsecond=0).isoformat(),
        "as_of": date_label("2026-08-30"),
        "question": "排行榜飆股前一週籌碼是否有可重現共通點，簡化條件是否提高次週漲超過 10% 的命中率？",
        "outcome_thresholds_pct": [5, 10, 20],
        "outcome_classification": {
            "big_hit": ">=20%",
            "hit": ">10% and <20%",
            "draw": ">=5% and <=10%",
            "miss": "<5%",
        },
        "source_policy": {
            "primary": "frozen official two-market biaotai scans",
            "supplement": "FinMind current-view API; revision-sensitive; never overwrites frozen inputs",
            "taxonomy": "fixed 2026-07-29 retrospective mapping",
            "taxonomy_lookahead_weeks_excluded_from_sensitive_pool": sorted(TAXONOMY_LOOKAHEAD_WEEKS),
        },
        "source_hashes": dict(sorted(source_hashes.items())),
        "window_registry": windows,
        "full_market": {
            "pooled": summarize_population(all_rows),
            "by_week": {week_id: summarize_population(rows) for week_id, rows in by_week.items()},
        },
        "taxonomy_sensitive_market": {
            "excluded_weeks": sorted(TAXONOMY_LOOKAHEAD_WEEKS),
            "pooled": summarize_population([
                row for row in all_rows if row["week"] not in TAXONOMY_LOOKAHEAD_WEEKS
            ]),
        },
        "q1_role_analysis": {
            "cross_version_warning": (
                "Q1-core 只重算跨五週都有的 weekly dual buy、q>=0.02、recent2 dual positive、"
                "abs(event-aware return)<=3%；不冒充缺 weak_share_ratio/weak_ntd 的 exact A2/A3 replay。"
            ),
            "q1_core": matched_risk_simulation(all_rows, "q1_core_cross_version"),
            "q1_core_same_taxonomy_sensitivity": matched_risk_simulation(
                all_rows, "q1_core_cross_version", match_taxonomy=True,
            ),
            "q1_core_plus_daily": matched_risk_simulation(
                all_rows, "a3_daily_core_cross_version",
            ),
            "q1_core_plus_daily_same_taxonomy_sensitivity": matched_risk_simulation(
                all_rows, "a3_daily_core_cross_version", match_taxonomy=True,
            ),
        },
        "leader_cards": leader_summary(leaders),
        "leader_observations": [
            {
                key: row.get(key)
                for key in (
                    "week", "stock_id", "name", "market", "industry", "taxonomy_group_id",
                    "prior_return_pct", "outcome_return_pct", "board_partial_return_pct",
                    "outcome_basis", "baseline_eligible", "feature_window", "outcome_window",
                    "taxonomy_lookahead",
                    "weekly_dual_buy", "weekly_any_side_buy", "daily_any_side_all",
                    "positive_day_count", "recent2_both_positive", "price_flat_3pct",
                    "below_ma20", "sector_positive", "sector_peer_count",
                    "sector_peer_median_excess_pp", "public_four_gate_ablation",
                )
            }
            for row in leaders
        ],
        "matched_controls": {
            "method": (
                "retrospective 1:k without replacement; outcome <=10%; hard match same week, "
                "same market, same ADV bucket, same prior-return bucket, distance<=1.25; "
                "then prefer same taxonomy/industry; controls exclude all leaderboard stock IDs"
            ),
            "controls_per_case": args.controls_per_case,
            "requested_case_n": len(matched_leader_cases),
            "matched_pair_n": len(pairs),
            "unmatched_case_keys": unmatched_leader_cases,
            "pairs": pairs,
            "tier_counts": dict(Counter(str(pair["match_tier"]) for pair in pairs)),
        },
        "finmind_supplement": finmind,
        "large_holder_out_of_card_holdout": large_holder_holdout,
        "decision": {
            "automatic_policy_change": False,
            "finding": "simplified_public_sentence_ablation_not_supported_as_unique_selector",
            "next_test": "preregister mutually exclusive price lanes and gate ablations by week",
        },
    }
    atomic_json(args.json_out, result)
    args.report_out.parent.mkdir(parents=True, exist_ok=True)
    args.report_out.write_text(render_report(result))
    print(f"PASS {STUDY_VERSION}")
    print(f"JSON {args.json_out}")
    print(f"REPORT {args.report_out}")
    print(f"population={len(all_rows)} leaders={len(leaders)} pairs={len(pairs)}")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except StudyError as error:
        print(f"ABORT {error}", file=sys.stderr)
        raise SystemExit(2)
