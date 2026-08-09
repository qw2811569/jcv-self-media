#!/usr/bin/env python3
"""Build the frozen Round 6 acceptance fixture from official-master snapshots.

This is a maintainer tool, not part of the weekly scan. Inputs are explicit so the
tracked fixture never depends on ambient paths; its metadata binds every input hash.
"""
from __future__ import annotations

import argparse
import hashlib
import json
from datetime import date
from pathlib import Path
from typing import Any


WEEKDAY_EN = ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def label(value: str) -> str:
    parsed = date.fromisoformat(value)
    return f"{parsed.isoformat()}({WEEKDAY_EN[parsed.weekday()]})"


def roc_compact_label(value: Any) -> str:
    raw = str(value or "").strip()
    if len(raw) != 7 or not raw.isdigit():
        raise ValueError(f"官方出表日期不是民國 YYYMMDD：{raw}")
    return label(f"{int(raw[:3]) + 1911:04d}-{raw[3:5]}-{raw[5:7]}")


def positive_number(value: Any, context: str) -> float:
    try:
        parsed = float(str(value).replace(",", "").strip())
    except ValueError as exc:
        raise ValueError(f"{context} 非數字：{value}") from exc
    if parsed <= 0:
        raise ValueError(f"{context} 非正數：{value}")
    return parsed


def company_rows(twse: list[dict[str, Any]], tpex: list[dict[str, Any]]) -> list[dict[str, Any]]:
    result: list[dict[str, Any]] = []
    specs = (
        (
            "上市",
            twse,
            "公司代號",
            "公司簡稱",
            "產業別",
            "已發行普通股數或TDR原股發行股數",
            "實收資本額",
            "普通股每股面額",
        ),
        (
            "上櫃",
            tpex,
            "SecuritiesCompanyCode",
            "CompanyAbbreviation",
            "SecuritiesIndustryCode",
            "IssueShares",
            "Paidin.Capital.NTDollars",
            "ParValueOfCommonStock",
        ),
    )
    for market, rows, code_key, name_key, industry_key, issued_key, paid_key, par_key in specs:
        for row in rows:
            stock_id = str(row.get(code_key) or "").strip()
            issued = positive_number(row.get(issued_key), f"{market} {stock_id} {issued_key}")
            paid = positive_number(row.get(paid_key), f"{market} {stock_id} {paid_key}")
            result.append({
                "market": market,
                "stock_id": stock_id,
                "name": str(row.get(name_key) or "").strip(),
                "industry_code": str(row.get(industry_key) or "").strip(),
                "issued_common_shares_field": issued_key,
                "issued_common_shares": int(issued) if issued.is_integer() else issued,
                "paid_in_capital": int(paid) if paid.is_integer() else paid,
                "par_value": str(row.get(par_key) or "").strip(),
            })
    return sorted(result, key=lambda row: (row["market"], row["stock_id"]))


def live_rows(path: Path) -> list[dict[str, Any]]:
    result: list[dict[str, Any]] = []
    for line_number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
        try:
            row = json.loads(line)
        except json.JSONDecodeError as exc:
            raise ValueError(f"LIVE population 第 {line_number} 行不是 JSON") from exc
        result.append({
            "stock_id": str(row["id"]),
            "market": row["market"],
            "foreign_lots": row["F"],
            "trust_lots": row["T"],
            "recent2_foreign_lots": row["recent2_F"],
            "recent2_trust_lots": row["recent2_T"],
            "q": row["q"],
            "raw_return_pct": row["raw_return"],
            "excess_pct_points": row["alpha"],
            "end_close": row["close"],
            "liquidity_pass": row["liquidity_pass"],
            "price_floor_pass": row["price_floor_pass"],
            "corporate_action_verified": row["corp_ok"],
            "regime_price_gate_pass": row["price_gate_pass"],
        })
    return result


def fixture_text(fixture: dict[str, Any]) -> str:
    """Keep one market row per line so the full-population fixture is reviewable."""
    compact = {"ensure_ascii": False, "sort_keys": True, "separators": (",", ":")}
    lines = [
        "{",
        f'  "schema_version": {fixture["schema_version"]},',
        "  \"source_export_dates\": "
        + json.dumps(fixture["source_export_dates"], **compact)
        + ",",
        "  \"sources\": " + json.dumps(fixture["sources"], **compact) + ",",
        '  "company_master": [',
    ]
    companies = fixture["company_master"]
    lines.extend(
        "    " + json.dumps(row, **compact) + ("," if index + 1 < len(companies) else "")
        for index, row in enumerate(companies)
    )
    lines.append("  ],")
    lines.append('  "live_population": [')
    population = fixture["live_population"]
    lines.extend(
        "    " + json.dumps(row, **compact) + ("," if index + 1 < len(population) else "")
        for index, row in enumerate(population)
    )
    lines.extend(["  ]", "}"])
    return "\n".join(lines) + "\n"


def main() -> int:
    parser = argparse.ArgumentParser(description="建立誰先表態 Round 6 frozen fixture")
    parser.add_argument("--twse-master", type=Path, required=True)
    parser.add_argument("--tpex-master", type=Path, required=True)
    parser.add_argument("--live-population", type=Path, required=True)
    parser.add_argument(
        "--out",
        type=Path,
        default=(
            Path(__file__).resolve().parent.parent
            / "tests"
            / "fixtures"
            / "biaotai-round6-acceptance.json"
        ),
    )
    args = parser.parse_args()
    twse = json.loads(args.twse_master.read_text(encoding="utf-8"))
    tpex = json.loads(args.tpex_master.read_text(encoding="utf-8"))
    if not isinstance(twse, list) or not twse or not isinstance(tpex, list) or not tpex:
        raise SystemExit("公司 master 必須是非空 JSON array")
    fixture = {
        "schema_version": 1,
        "source_export_dates": {
            "twse": roc_compact_label(twse[0].get("出表日期")),
            "tpex": roc_compact_label(tpex[0].get("Date")),
        },
        "sources": {
            "twse_master": {
                "url": "https://openapi.twse.com.tw/v1/opendata/t187ap03_L",
                "sha256": sha256(args.twse_master),
            },
            "tpex_master": {
                "url": "https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap03_O",
                "sha256": sha256(args.tpex_master),
            },
            "live_population": {
                "selection_week": "2026-08-03(Mon)→2026-08-07(Fri)",
                "sha256": sha256(args.live_population),
            },
        },
        "company_master": company_rows(twse, tpex),
        "live_population": live_rows(args.live_population),
    }
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(fixture_text(fixture), encoding="utf-8")
    print(f"[saved] {args.out} companies={len(fixture['company_master'])} live={len(fixture['live_population'])}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
