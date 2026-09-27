#!/usr/bin/env python3
"""Validate a prospective forecast registry before its same-day Git commit."""

import argparse
import datetime as dt
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]
REQUIRED = {
    "id", "entity_id", "forecaster", "rubric_version", "question",
    "decision_as_of", "recorded_at", "event_end", "probability",
    "baseline_probability", "evidence_ref",
}
DATE = re.compile(r"\d{4}-\d{2}-\d{2}\Z")
DATE_IN_TEXT = re.compile(r"\d{4}-\d{2}-\d{2}")
FILENAME = re.compile(r"(\d{4}-\d{2}-\d{2})-[a-z0-9][a-z0-9-]*\.jsonl\Z")


def _no_duplicate_keys(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError(f"duplicate JSON key: {key}")
        result[key] = value
    return result


def _date(value, label):
    if not isinstance(value, str) or not DATE.fullmatch(value):
        raise ValueError(f"{label} must be YYYY-MM-DD")
    try:
        return dt.date.fromisoformat(value)
    except ValueError as exc:
        raise ValueError(f"{label} is not a real date") from exc


def validate(path, today=None, repo_root=None, content=None):
    """Check registry bytes; today/repo_root/content are test and Git-history seams, not CLI options."""
    today = today or dt.datetime.now(dt.timezone(dt.timedelta(hours=8))).date()
    repo_root = Path(repo_root or ROOT).resolve()
    path = Path(path).resolve()
    if not path.is_relative_to(repo_root):
        raise ValueError("registry must be inside the self-media repository")
    match = FILENAME.fullmatch(path.name)
    if path.parent.name != "registry" or not match:
        raise ValueError("path must end in research/forecasts/registry/YYYY-MM-DD-slug.jsonl")
    if path.parent.parent.name != "forecasts" or path.parent.parent.parent.name != "research":
        raise ValueError("registry must be under research/forecasts")
    if _date(match.group(1), "filename date") != today:
        raise ValueError("registry filename date must be today in Asia/Taipei")
    ids = set()
    count = 0
    source = path.read_text(encoding="utf-8") if content is None else content
    lines = source.split("\n")
    if lines and lines[-1] == "":
        lines.pop()
    for number, raw_line in enumerate(lines, 1):
        line = raw_line.removesuffix("\r")
        if not line.strip():
            raise ValueError(f"line {number}: blank line")
        try:
            row = json.loads(line, object_pairs_hook=_no_duplicate_keys)
            if not isinstance(row, dict):
                raise ValueError("each line must be an object")
            missing = REQUIRED - row.keys()
            extra = row.keys() - REQUIRED
            if missing or extra:
                raise ValueError(f"missing={sorted(missing)} unexpected={sorted(extra)}")
            for key in ("id", "entity_id", "forecaster", "rubric_version", "question", "evidence_ref"):
                if not isinstance(row[key], str) or not row[key].strip():
                    raise ValueError(f"{key} must be nonempty text")
            if row["id"] in ids:
                raise ValueError("duplicate forecast id")
            ids.add(row["id"])
            question_dates = DATE_IN_TEXT.findall(row["question"])
            if not question_dates or question_dates[-1] != row["event_end"]:
                raise ValueError("final date in question must equal event_end")
            as_of = _date(row["decision_as_of"], "decision_as_of")
            recorded = _date(row["recorded_at"], "recorded_at")
            end = _date(row["event_end"], "event_end")
            if not (as_of <= recorded == today < end):
                raise ValueError("require decision_as_of <= recorded_at == today < event_end")
            for key in ("probability", "baseline_probability"):
                value = row[key]
                if key == "baseline_probability" and value is None:
                    continue
                if isinstance(value, bool) or not isinstance(value, (int, float)) or not 0 <= value <= 1:
                    raise ValueError(f"{key} must be a number from 0 to 1")
        except (ValueError, json.JSONDecodeError) as exc:
            raise ValueError(f"line {number}: {exc}") from exc
        count += 1
    if count == 0:
        raise ValueError("registry is empty")
    if content is None:
        for other in path.parent.glob("*.jsonl"):
            if other.resolve() == path:
                continue
            for line in other.read_text(encoding="utf-8").split("\n"):
                if not line.strip():
                    continue
                other_row = json.loads(line, object_pairs_hook=_no_duplicate_keys)
                if not isinstance(other_row, dict) or not isinstance(other_row.get("id"), str):
                    raise ValueError(f"invalid registry id in {other.name}")
                if other_row["id"] in ids:
                    raise ValueError(f"duplicate forecast id across files: {other_row['id']}")
    return count


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("registry", type=Path)
    args = parser.parse_args()
    try:
        count = validate(args.registry)
    except (ValueError, OSError) as exc:
        print(f"INVALID: {exc}", file=sys.stderr)
        return 2
    print(f"VALID prospective registry: {count} forecast(s); commit before event_end")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
