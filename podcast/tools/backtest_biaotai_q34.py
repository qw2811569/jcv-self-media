#!/usr/bin/env python3
"""Re-run quadrant ③/④ selection for the EP42 and EP44 verdict windows.

Selection is evaluated on the issuance-week full-market scan. Outcomes use the
TAIEX issuance-weighted total-return index, matching the mechanical verdict
contract rather than the price-index excess used for signal discovery.
"""
from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
from pathlib import Path
from typing import Any


REPO_ROOT = Path(__file__).resolve().parents[2]
SCAN_PATH = Path(__file__).resolve().with_name("scan_biaotai.py")
FIXTURE_PATH = (
    REPO_ROOT / "podcast/tests/fixtures/biaotai-q34-backtest.json"
)
SPEC = importlib.util.spec_from_file_location("scan_biaotai_for_backtest", SCAN_PATH)
assert SPEC and SPEC.loader
SCAN = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(SCAN)


def load_json(path: Path) -> dict[str, Any]:
    return json.loads(path.read_text(encoding="utf-8"))


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def verified_repo_json(source: dict[str, Any]) -> dict[str, Any]:
    path = REPO_ROOT / source["path"]
    actual = sha256(path)
    if actual != source["sha256"]:
        raise RuntimeError(
            f"歷史輸入漂移：{source['path']} sha256={actual}，"
            f"預期 {source['sha256']}"
        )
    return load_json(path)


def total_return_pct(index: dict[str, Any]) -> float:
    return (float(index["end"]) / float(index["start"]) - 1.0) * 100.0


def underperform_verdict(excess_pct_points: float) -> str:
    if excess_pct_points < -2.0:
        return "大中" if abs(excess_pct_points) >= 10.0 else "中"
    if excess_pct_points <= 2.0:
        return "平手"
    return "失準"


def hit_rate(rows: list[dict[str, Any]]) -> float | None:
    hits = sum(row["verdict"] in {"大中", "中"} for row in rows)
    misses = sum(row["verdict"] == "失準" for row in rows)
    denominator = hits + misses
    return round(hits / denominator * 100.0, 1) if denominator else None


def outcome_rows(config: dict[str, Any]) -> tuple[dict[str, dict[str, Any]], float]:
    if "path" in config:
        document = verified_repo_json(config)
        rows = [
            {
                "stock_id": row["stock_id"],
                "name": row["name"],
                "market": row["market"],
                "adjusted_return_pct": row["metrics"]["adjusted_return_pct"],
                "corporate_actions": row["price"]["corporate_actions"],
                "corporate_action_verified": row["price"]["corporate_action_verified"],
            }
            for row in document["evidence"]
        ]
    else:
        rows = config["rows"]
    return (
        {str(row["stock_id"]): row for row in rows},
        total_return_pct(config["taiex_total_return_index"]),
    )


def selected_outcomes(
    selected: dict[str, list[dict[str, Any]]],
    outcomes: dict[str, dict[str, Any]],
    benchmark_return_pct: float,
) -> dict[str, list[dict[str, Any]]]:
    result: dict[str, list[dict[str, Any]]] = {
        "flow_out": [],
        "divergence": [],
    }
    for bucket, rows in selected.items():
        for selected_row in rows:
            stock_id = selected_row["stock_id"]
            if stock_id not in outcomes:
                raise RuntimeError(f"開獎 snapshot 缺入選股 {stock_id}")
            outcome = outcomes[stock_id]
            if not outcome["corporate_action_verified"]:
                raise RuntimeError(f"{stock_id} 公司行動未驗證，不得計算回測")
            adjusted_return = float(outcome["adjusted_return_pct"])
            excess = adjusted_return - benchmark_return_pct
            result[bucket].append({
                "stock_id": stock_id,
                "name": selected_row["name"],
                "ranking_score": selected_row["ranking_score"],
                "adjusted_return_pct": round(adjusted_return, 6),
                "taiex_total_return_pct": round(benchmark_return_pct, 6),
                "excess_pct_points": round(excess, 4),
                "verdict": underperform_verdict(excess),
            })
    return result


def build_report() -> dict[str, Any]:
    fixture = load_json(FIXTURE_PATH)
    windows: dict[str, Any] = {}
    all_scored: dict[str, list[dict[str, Any]]] = {
        "flow_out": [],
        "divergence": [],
    }
    q12_unchanged = True

    for verdict_episode, config in fixture["selection_windows"].items():
        issue_scan = verified_repo_json(config["issue_scan"])
        selected_12, _, _ = SCAN.select_quadrants_1_2(issue_scan["evidence"])
        selected_34, overflow_34, candidate_counts = SCAN.select_quadrants_3_4(
            issue_scan["evidence"]
        )
        q12_comparison = {}
        for bucket, old_key in (
            ("latent", "main_ranking"),
            ("expressed", "expressed_ranking"),
        ):
            old_rows = issue_scan[old_key]
            new_rows = selected_12[bucket]
            comparison = {
                "old": [row["stock_id"] for row in old_rows],
                "new": [row["stock_id"] for row in new_rows],
                "full_rows_unchanged": old_rows == new_rows,
            }
            comparison["unchanged"] = comparison["full_rows_unchanged"]
            q12_comparison[bucket] = comparison
            q12_unchanged = q12_unchanged and comparison["unchanged"]

        outcomes, benchmark_return = outcome_rows(config["outcome"])
        scored = selected_outcomes(selected_34, outcomes, benchmark_return)
        for bucket in all_scored:
            all_scored[bucket].extend(scored[bucket])

        metadata = issue_scan["metadata"]
        windows[verdict_episode] = {
            "issue_episode": config["issue_episode"],
            "selection_window": (
                f"{metadata['week_start']}→{metadata['week_end']}"
            ),
            "selection_price_window": (
                f"{metadata['price_start']}→{metadata['week_end']}"
            ),
            "outcome_window": config["outcome"]["window"],
            "candidate_counts": candidate_counts,
            "selected_ids": {
                bucket: [row["stock_id"] for row in rows]
                for bucket, rows in selected_34.items()
            },
            "overflow_ids": {
                bucket: [
                    row["stock_id"] for row in overflow_34
                    if row["display_bucket"] == bucket
                ]
                for bucket in ("flow_out", "divergence")
            },
            "quadrants_1_2_comparison": q12_comparison,
            "taiex_total_return_pct": round(benchmark_return, 6),
            "results": scored,
        }

    miss_audit: list[dict[str, Any]] = []
    for miss in fixture["legacy_misses"]:
        window = windows[miss["verdict_episode"]]
        config = fixture["selection_windows"][miss["verdict_episode"]]
        issue_scan = verified_repo_json(config["issue_scan"])
        issue_by_id = {
            row["stock_id"]: row for row in issue_scan["evidence"]
        }
        stock_id = miss["stock_id"]
        evaluation = SCAN.evaluate_evidence_quadrants_3_4(issue_by_id[stock_id])
        bucket = miss["bucket"]
        selected = stock_id in window["selected_ids"][bucket]
        blocked_by: list[str] = []
        if not selected:
            gate = evaluation[bucket]
            if gate["trigger"]:
                blocked_by = ["lane_capacity"]
            else:
                blocked_by = [
                    name for name, passed in gate.items()
                    if name != "trigger" and not passed
                ]

        outcomes, benchmark_return = outcome_rows(config["outcome"])
        outcome = outcomes[stock_id]
        excess = float(outcome["adjusted_return_pct"]) - benchmark_return
        if round(excess, 4) != float(miss["published_excess_pp"]):
            raise RuntimeError(
                f"{stock_id} 開獎 excess 漂移：{excess:.4f}pp，"
                f"published={miss['published_excess_pp']:.4f}pp"
            )
        miss_audit.append({
            **miss,
            "selected": selected,
            "blocked_by": blocked_by,
            "recomputed_excess_pp": round(excess, 4),
        })

    combined = all_scored["flow_out"] + all_scored["divergence"]
    return {
        "schema_version": 1,
        "fixture": str(FIXTURE_PATH.relative_to(REPO_ROOT)),
        "windows": windows,
        "quadrants_1_2_unchanged": q12_unchanged,
        "legacy_miss_audit": miss_audit,
        "hit_rates_pct": {
            "flow_out": hit_rate(all_scored["flow_out"]),
            "divergence": hit_rate(all_scored["divergence"]),
            "combined": hit_rate(combined),
        },
        "hit_rate_basis": "（大中＋中）÷（大中＋中＋失準）；平手不進分母",
    }


def format_report(report: dict[str, Any]) -> str:
    lines = [
        "=== 誰先表態 ③④ 歷史回測 ===",
        f"fixture: {report['fixture']}",
    ]
    for episode, window in report["windows"].items():
        lines.extend([
            "",
            f"{episode} verdict window（發卡 {window['issue_episode']}）",
            f"  選股法人窗：{window['selection_window']}",
            f"  選股價格窗：{window['selection_price_window']}",
            f"  開獎窗：{window['outcome_window']}",
            f"  TAIEX 發行量加權股價報酬指數：{window['taiex_total_return_pct']:+.4f}%",
        ])
        for bucket, title in (
            ("flow_out", "③ 流出要避"),
            ("divergence", "④ 看戲別當佈局"),
        ):
            lines.append(
                f"  {title}：候選 {window['candidate_counts'][bucket]}，"
                f"入選 {window['selected_ids'][bucket]}"
            )
            for row in window["results"][bucket]:
                lines.append(
                    f"    {row['stock_id']} {row['name']} score={row['ranking_score']:.6f} "
                    f"excess={row['excess_pct_points']:+.4f}pp → {row['verdict']}"
                )
        for bucket, title in (("latent", "①"), ("expressed", "②")):
            comparison = window["quadrants_1_2_comparison"][bucket]
            state = "PASS" if comparison["unchanged"] else "FAIL"
            lines.append(
                f"  {title} old={comparison['old']} new={comparison['new']} → {state}"
            )

    lines.extend(["", "五筆既有失準："])
    for row in report["legacy_miss_audit"]:
        answer = "YES" if row["selected"] else "NO"
        reason = "通過且入席" if row["selected"] else ", ".join(row["blocked_by"])
        lines.append(
            f"  {row['verdict_episode']} {row['stock_id']} {row['name']}：{answer} "
            f"({reason})；excess={row['recomputed_excess_pp']:+.4f}pp"
        )

    rates = report["hit_rates_pct"]
    lines.extend([
        "",
        f"③ 新命中率：{rates['flow_out'] if rates['flow_out'] is not None else 'N/A（全為平手）'}",
        f"④ 新命中率：{rates['divergence']:.1f}%",
        f"③④合計新命中率：{rates['combined']:.1f}%",
        f"口徑：{report['hit_rate_basis']}",
        f"①②逐檔不變：{'PASS' if report['quadrants_1_2_unchanged'] else 'FAIL'}",
    ])
    return "\n".join(lines)


def main() -> int:
    parser = argparse.ArgumentParser(description="回測誰先表態 ③④ 規則")
    parser.add_argument("--json", action="store_true", help="輸出完整 JSON")
    args = parser.parse_args()
    report = build_report()
    if args.json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        print(format_report(report))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
