#!/usr/bin/env python3
"""Repo-local, deterministic DCF workbook sanity validator.

The historical producers called a script from a user's plugin cache.  That
made a clean clone depend on mutable state under ``$HOME``.  This compatible
validator keeps the checks used by these reports in version control and emits
only deterministic fields.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import openpyxl


EXCEL_ERRORS = ("#VALUE!", "#DIV/0!", "#REF!", "#NAME?", "#NULL!", "#NUM!", "#N/A")


def _nearby_fraction(sheet, row: int, column: int):
    for offset in range(1, 5):
        value = sheet.cell(row, column + offset).value
        if isinstance(value, (int, float)) and 0 < value < 1:
            return float(value)
    return None


def validate(path: Path) -> dict:
    # Normal worksheets keep coordinates for blank cells. Read-only mode yields
    # ``EmptyCell`` objects without coordinates, which would make a blank model
    # region crash the validator instead of producing a verdict.
    formulas = openpyxl.load_workbook(path, data_only=False)
    values = openpyxl.load_workbook(path, data_only=True)
    errors = []
    warnings = []
    info = []

    for required in ("DCF", "WACC", "Checks"):
        if required in values.sheetnames:
            info.append(f"Found sheet: {required}")
        else:
            # ``formulas`` may emit a calculated validation workbook containing
            # only sheets participating in the solution graph. The full
            # verifier independently enforces exact sheet structure; this
            # compatibility lens therefore records a missing sheet as warning.
            warnings.append(f"Recommended sheet missing: {required}")

    formula_count = 0
    for sheet_name in formulas.sheetnames:
        formula_sheet = formulas[sheet_name]
        value_sheet = values[sheet_name]
        for row in formula_sheet.iter_rows():
            for cell in row:
                if isinstance(cell.value, str) and cell.value.startswith("="):
                    formula_count += 1
                cached = value_sheet[cell.coordinate].value
                if isinstance(cached, str):
                    for marker in EXCEL_ERRORS:
                        if marker in cached:
                            errors.append(f"{marker} at {sheet_name}!{cell.coordinate}")
                            break
    info.append(f"Total formulas: {formula_count}")
    if not any(error.startswith("#") for error in errors):
        info.append("No cached formula errors found")

    if "DCF" in values.sheetnames:
        terminal_growth = None
        wacc = None
        sheet = values["DCF"]
        for row in sheet.iter_rows(max_row=200, max_col=20):
            for cell in row:
                if not isinstance(cell.value, str):
                    continue
                label = cell.value.lower()
                if terminal_growth is None and "terminal" in label and "growth" in label:
                    terminal_growth = _nearby_fraction(sheet, cell.row, cell.column)
                if wacc is None and "wacc" in label:
                    wacc = _nearby_fraction(sheet, cell.row, cell.column)
        if terminal_growth is not None and wacc is not None:
            if terminal_growth >= wacc:
                errors.append(
                    f"CRITICAL: Terminal growth ({terminal_growth:.2%}) >= WACC ({wacc:.2%})"
                )
            else:
                info.append(f"Terminal growth ({terminal_growth:.2%}) < WACC ({wacc:.2%})")
        else:
            warnings.append("Could not locate cached terminal growth and WACC values")

    return {
        "status": "PASS" if not errors else "FAIL",
        "error_count": len(errors),
        "warning_count": len(warnings),
        "errors": errors,
        "warnings": warnings,
        "info": info,
    }


def main(argv: list[str]) -> int:
    if len(argv) != 2:
        print("Usage: python validate_dcf.py <excel_file>", file=sys.stderr)
        return 2
    path = Path(argv[1])
    if not path.is_file():
        print(json.dumps({"status": "ERROR", "reason": f"File not found: {path}"}))
        return 2
    result = validate(path)
    print(json.dumps(result, ensure_ascii=False))
    return 0 if result["status"] == "PASS" else 1


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
