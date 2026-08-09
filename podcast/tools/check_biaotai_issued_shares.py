#!/usr/bin/env python3
"""Behavioral gate for the official issued-common-shares denominator."""
from __future__ import annotations

import argparse
import importlib.util
import json
from pathlib import Path
import re
import sys
from typing import Any


REPO_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_SCANNER = Path(__file__).resolve().with_name("scan_biaotai.py")
DEFAULT_FIXTURE = (
    REPO_ROOT / "podcast/tests/fixtures/biaotai-round6-acceptance.json"
)


def load_scanner(path: Path) -> Any:
    spec = importlib.util.spec_from_file_location("scan_biaotai_shares_gate", path)
    if not spec or not spec.loader:
        raise RuntimeError(f"無法載入 scanner：{path}")
    scanner = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(scanner)
    return scanner


def official_row(row: dict[str, Any]) -> dict[str, Any]:
    if row["market"] == "上市":
        return {
            "公司代號": row["stock_id"],
            "已發行普通股數或TDR原股發行股數": row[
                "issued_common_shares"
            ],
            "實收資本額": row["paid_in_capital"],
            "普通股每股面額": row["par_value"],
        }
    if row["market"] == "上櫃":
        return {
            "SecuritiesCompanyCode": row["stock_id"],
            "IssueShares": row["issued_common_shares"],
            "Paidin.Capital.NTDollars": row["paid_in_capital"],
            "ParValueOfCommonStock": row["par_value"],
        }
    raise RuntimeError(f"未知市場：{row['market']}")


def legacy_derived_shares(row: dict[str, Any]) -> float | None:
    match = re.search(r"-?[\d,]+(?:\.\d+)?", str(row["par_value"]))
    if not match:
        return None
    par = float(match.group().replace(",", ""))
    return None if par <= 0 else float(row["paid_in_capital"]) / par


def run_gate(scanner_path: Path, fixture_path: Path) -> dict[str, Any]:
    scanner = load_scanner(scanner_path)
    fixture = json.loads(fixture_path.read_text(encoding="utf-8"))
    master = fixture["company_master"]
    if len(master) != 1_983:
        raise RuntimeError(f"fixture 公司檔數漂移：{len(master)}")
    by_id = {str(row["stock_id"]): row for row in master}

    for row in master:
        actual = scanner.issued_common_shares(official_row(row), row["market"])
        expected = float(row["issued_common_shares"])
        if actual != expected:
            raise RuntimeError(
                f"{row['stock_id']} denominator mismatch："
                f"actual={actual:.12g}, expected={expected:.12g}"
            )

    missing_direct = official_row(by_id["9941"])
    missing_direct.pop("已發行普通股數或TDR原股發行股數")
    try:
        scanner.issued_common_shares(missing_direct, "上市")
    except scanner.DataAbort:
        pass
    else:
        raise RuntimeError(
            "missing direct field did not fail closed; paid-in/par fallback detected"
        )

    live_ids = {str(row["stock_id"]) for row in fixture["live_population"]}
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
    dr = by_id["910322"]
    dr_legacy = legacy_derived_shares(dr)
    if dr_legacy is None:
        raise RuntimeError("康師傅-DR legacy witness unexpectedly missing")
    return {
        "master_count": len(master),
        "population_count": len(fixture["live_population"]),
        "direct_missing_population": 0,
        "legacy_missing_population": len(
            [stock_id for stock_id in legacy_missing if stock_id in live_ids]
        ),
        "different_count": len(different),
        "kangshifu_direct": int(dr["issued_common_shares"]),
        "kangshifu_legacy": int(dr_legacy),
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="驗證誰先表態 direct shares denominator")
    parser.add_argument("--scanner", type=Path, default=DEFAULT_SCANNER)
    parser.add_argument("--fixture", type=Path, default=DEFAULT_FIXTURE)
    args = parser.parse_args()
    try:
        receipt = run_gate(args.scanner.resolve(), args.fixture.resolve())
    except (Exception, SystemExit) as exc:  # Gate must turn a mutant into a red process.
        print(f"SHARES_GATE=FAIL {exc}", file=sys.stderr)
        return 1
    print(
        "SHARES_GATE=PASS "
        f"master={receipt['master_count']} "
        f"population={receipt['population_count']} "
        f"direct_missing={receipt['direct_missing_population']} "
        f"legacy_missing={receipt['legacy_missing_population']} "
        f"different={receipt['different_count']} "
        f"kangshifu={receipt['kangshifu_direct']}/"
        f"{receipt['kangshifu_legacy']}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
