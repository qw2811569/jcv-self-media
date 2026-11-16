#!/usr/bin/env python3
"""Recheck the archived P4 snapshot against its exact FinMind response bodies."""
import argparse
import gzip
import hashlib
import json
from decimal import Decimal
from pathlib import Path

HERE = Path(__file__).resolve().parent


def digest(data):
    return hashlib.sha256(data).hexdigest()


def read_archived(entry):
    path = (HERE / entry["path"]).resolve()
    if not path.is_relative_to(HERE / "evidence"):
        raise ValueError("evidence path escapes task")
    archive = path.read_bytes()
    if digest(archive) != entry["archiveSha256"]:
        raise ValueError("archive SHA mismatch: " + entry["path"])
    raw = gzip.decompress(archive)
    if digest(raw) != entry["sha256"]:
        raise ValueError("original SHA mismatch: " + entry["path"])
    return json.loads(raw)


def positive(value):
    result = Decimal(str(value).replace(",", ""))
    if not result.is_finite() or result <= 0:
        raise ValueError("missing/nonpositive market endpoint")
    return result


def one(rows, code, date, field):
    selected = [row for row in rows if row.get("stock_id") == code and row.get("date") == date]
    if len(selected) != 1:
        raise ValueError("missing/duplicate endpoint: " + code + " " + date)
    return positive(selected[0][field])


def pct(start, end):
    return (end / start - 1) * 100


def same(actual, stored):
    if abs(actual - Decimal(str(stored))) > Decimal("0.00000001"):
        raise ValueError("raw return differs from saved snapshot")


def verify(codes):
    manifest = json.loads((HERE / "historical-market-sources.json").read_bytes())
    snapshot = read_archived(manifest["snapshot"])
    raw = {}
    for entry in manifest["raw"]:
        document = read_archived(entry)
        if document.get("status") != 200 or not document.get("data"):
            raise ValueError("provider error/empty historical response")
        if snapshot["source"]["rawSha256"][entry["key"]] != entry["sha256"]:
            raise ValueError("snapshot raw binding mismatch")
        raw[entry["key"]] = document["data"]
    stocks = {}
    for code in codes:
        selected = [row for row in snapshot["stocks"] if row["code"] == code]
        if len(selected) != 1:
            raise ValueError("candidate absent/duplicate in snapshot: " + code)
        stock = selected[0]
        market = stock["market"]
        benchmark_id = {"TWSE": "TAIEX", "TPEx": "TPEx"}[market]
        end = snapshot["tradeDate"]
        close = one(raw["price-" + end], code, end, "close")
        if close != positive(stock["close"]):
            raise ValueError("snapshot close differs from raw")
        for window in ("20", "60"):
            own = stock["windows"][window]
            benchmark = snapshot["benchmarks"][market][window]
            start = own["start"]
            if own["end"] != end or benchmark["start"] != start or benchmark["end"] != end:
                raise ValueError("stock/benchmark window mismatch")
            if own["ownBenchmark"] != market or own["totalReturnBasis"] != "provider-adjusted" or benchmark["totalReturnBasis"] != "official-total-return-index":
                raise ValueError("market/return basis mismatch")
            same(pct(one(raw["price-" + start], code, start, "close"), close), own["priceReturnPct"])
            same(pct(one(raw["adj-" + start], code, start, "close"), one(raw["adj-" + end], code, end, "close")), own["totalReturnPct"])
            for key, field, output in (("benchmark-price-", "close", "priceReturnPct"), ("benchmark-total-", "price", "totalReturnPct")):
                rows = raw[key + market]
                same(pct(one(rows, benchmark_id, start, field), one(rows, benchmark_id, end, field)), benchmark[output])
        stocks[code] = {"market": market, "tradeDate": end, "status": "historical-raw-verified-current-not-proven"}
    return stocks


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--codes", help="Comma-separated codes; otherwise use the final proposed candidates")
    args = parser.parse_args()
    codes = args.codes.split(",") if args.codes else sorted({c["code"] for d in json.loads((HERE / "candidates.json").read_bytes())["directions"] for c in d["candidates"]})
    stocks = verify(codes)
    print(json.dumps({"status": "PASS", "candidates": len(stocks), "rawFiles": 14, "windows": [20, 60], "scope": "historical raw readback; not latest price, official admission, research approval or rotation proof", "stocks": stocks}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
