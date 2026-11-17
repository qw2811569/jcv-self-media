#!/usr/bin/env python3
"""Verify RS-35 evidence and the narrowly bound RS-38 R1 approval overlay."""
import argparse
import copy
import json
from datetime import datetime
from decimal import Decimal
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from evidence import HERE, read_bytes, sha, source_json, source_text
from market_readback import verify as verify_history
from owner_r1 import original_proposal

REPO = HERE.parents[4]


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def sources(filename):
    document = json.loads((HERE / filename).read_bytes())
    if filename == "evidence-manifest.json":
        require(document["status"] == "complete", "business collection still in progress")
    rows = document["sources"]
    require(len({row["id"] for row in rows}) == len(rows), "duplicate source id")
    result = {}
    for row in rows:
        require(row["httpStatus"] == 200, "error page used as evidence")
        parsed = urlparse(row["url"])
        require(parsed.scheme == "https" and parsed.hostname, "invalid source URL")
        require(not any(key.lower() in {"token", "access_token", "password", "api_key", "key"} for key in parse_qs(parsed.query)), "credential in source URL")
        require(datetime.fromisoformat(row["fetchedAtUtc"].replace("Z", "+00:00")).utcoffset() is not None, "fetch time lacks timezone")
        read_bytes(row)
        result[row["id"]] = row
    return result


def positive(value):
    result = Decimal(str(value))
    require(result.is_finite() and result > 0, "missing/nonpositive endpoint")
    return result


def endpoint(rows, code, date, field):
    found = [row for row in rows if row.get("stock_id") == code and row.get("date") == date]
    require(len(found) == 1, "missing/duplicate endpoint")
    return positive(found[0][field])


def market_check(market, evidence):
    documents = {key: source_json(entry) for key, entry in evidence.items()}
    require(len(evidence) == 84, "expected forty prices, forty adjusted prices and four benchmarks")
    require(all(doc.get("status") == 200 and doc.get("data") for doc in documents.values()), "provider error/empty response")
    plan = market["plannedDates"]
    require(len(plan) == 61 and plan == sorted(set(plan)), "invalid 61-session date plan")
    require(market["fiveEndpointDates"] == sorted({plan[i] for i in [-1, -2, -6, -21, -61]}), "five-endpoint plan drift")
    stocks = market["stocks"]
    require(len(stocks) == len({row["code"] for row in stocks}) == 40, "expected forty unique investigated stocks")
    for row in stocks:
        require(row["priceStatus"] == row["adjustedStatus"] == "available-current" and row["currentCompleteWindows"] is True, "market probe unfinished or unavailable")
        code, own_market = row["code"], row["market"]
        benchmark_id = {"TWSE": "TAIEX", "TPEx": "TPEx"}[own_market]
        require(row["benchmarkSourceIds"] == ["current-benchmark-price-" + own_market, "current-benchmark-total-" + own_market], "wrong market benchmark")
        require(row["priceSourceId"] == "current-price-" + code and row["adjustedSourceId"] == "current-adj-" + code, "wrong stock source")
        price = documents[row["priceSourceId"]]["data"]
        adjusted = documents[row["adjustedSourceId"]]["data"]
        for source_id, dataset, series in ((row["priceSourceId"], "TaiwanStockPrice", price), (row["adjustedSourceId"], "TaiwanStockPriceAdj", adjusted)):
            query = parse_qs(urlparse(evidence[source_id]["url"]).query)
            require(query.get("data_id") == [code] and query.get("dataset") == [dataset], "dataset/code URL mismatch")
            require(all(item["stock_id"] == code for item in series), "mixed stock identities")
            for date in market["fiveEndpointDates"]:
                endpoint(series, code, date, "close")
        for window in ("20", "60"):
            dates = market["windows"][window]
            require(dates == {"start": plan[-int(window)-1], "end": plan[-1]}, "window date mismatch")
            for kind, field, dataset in (("price", "close", "TaiwanStockPrice"), ("total", "price", "TaiwanStockTotalReturnIndex")):
                source_id = "current-benchmark-" + kind + "-" + own_market
                query = parse_qs(urlparse(evidence[source_id]["url"]).query)
                require(query.get("dataset") == [dataset] and query.get("data_id") == [benchmark_id], "benchmark dataset/id mismatch")
                for date in dates.values():
                    endpoint(documents[source_id]["data"], benchmark_id, date, field)
        liquidity = row["liquidity"]
        require(liquidity["start"] == plan[-20] and liquidity["end"] == plan[-1] and liquidity["sessions"] == 20, "liquidity window drift")
        daily = [item for item in price if item["date"] in plan[-20:]]
        require(len(daily) == len({item["date"] for item in daily}) == 20, "missing/duplicate liquidity date")
        money = [Decimal(str(item["Trading_money"])) for item in daily]
        require(all(value.is_finite() and value >= 0 for value in money), "invalid daily trading money")
        require(sum(money) / 20 == Decimal(liquidity["meanDailyTradingMoneyTWD"]), "liquidity mean not grounded in twenty raw rows")
    return {row["code"]: row for row in stocks}


def proposal_check(proposal, business, market):
    proposal, _ = original_proposal(proposal)
    require(proposal["status"] == "pending-owner-r1" and proposal["ownerApproval"] is None, "fake or premature owner approval")
    skeleton_ref = proposal["originalSkeleton"]
    path = (REPO / skeleton_ref["path"]).resolve()
    require(path.is_relative_to(REPO) and sha(path.read_bytes()) == skeleton_ref["sha256"], "original skeleton binding mismatch")
    original = {d["id"]: d for d in json.loads(path.read_bytes())["directions"]}
    directions = proposal["directions"]
    require(len(directions) == 20 and {d["id"] for d in directions} == set(original), "twenty original directions required")
    unique = set()
    originals = {d["representative"]["code"] for d in original.values()}
    appearances = {}
    for direction in directions:
        prior = original[direction["id"]]
        require(direction["direction"] == prior["direction"] and direction["originalRepresentativeCode"] == prior["representative"]["code"], "direction/original representative changed")
        require(direction["ownerDecision"] is None and direction["autoCompetitionEnabled"] is False, "owner ruling or rotation enabled by research")
        require(direction["definition"] and direction["comparisonLimit"], "missing direction definition/limit")
        candidates = direction["candidates"]
        require(1 <= len(candidates) <= 5 and len({c["code"] for c in candidates}) == len(candidates), "invalid pool size/duplicate company")
        require(prior["representative"]["code"] in {c["code"] for c in candidates}, "original representative omitted")
        if len(candidates) == 1:
            require(direction["singleConclusion"] == "本方向暫無合格候選，維持單一代表股" and direction["consideredNotProposed"], "single pool lacks investigated alternative and conclusion")
        for company in candidates + direction["consideredNotProposed"]:
            code = company["code"]
            require(company["ownerApproval"] is None and company["researchSlice"]["usableForRotation"] is False, "unapproved candidate or slice made usable")
            require(company["business"]["reason"] and company["risks"] and company["business"]["evidence"], "missing company rationale/risk/evidence")
            require(not any(word in company["business"]["reason"] for word in ("待讀", "待取得", "待補公司")), "unfinished business reading")
            for ref in company["business"]["evidence"]:
                source = business[ref["sourceId"]]
                require(source["role"] == "business" and source["sha256"] == ref["sha256"] and source["url"] == ref["url"], "business ref mismatch or classification used as business evidence")
                require(code in source["companyCodes"], "business source belongs to another company")
                require(not any((urlparse(source["url"]).hostname or "").endswith(domain) for domain in ("yahoo.com", "brave.com", "duckduckgo.com")), "search result used as business evidence")
                text = source_text(source)
                require(ref["anchors"] and all(anchor in text for anchor in ref["anchors"]), "business anchor absent from original")
            identity = business[company["identity"]["sourceId"]]
            require(identity["role"] == "identity", "wrong identity evidence")
            records = source_json(identity)
            code_key, name_key = ("公司代號", "公司簡稱") if company["market"] == "TWSE" else ("SecuritiesCompanyCode", "CompanyAbbreviation")
            found = [item for item in records if str(item.get(code_key)) == code]
            require(len(found) == 1 and found[0][name_key] == company["identity"]["officialAbbreviation"], "listing identity mismatch")
            require(code in market and market[code]["market"] == company["market"], "market availability/identity mismatch")
            for ref in company["researchSlice"]["refs"]:
                require(sha((REPO / ref["path"]).read_bytes()) == ref["sha256"], "research slice reference changed")
        for company in candidates:
            unique.add(company["code"])
            appearances.setdefault(company["code"], []).append(direction["id"])
    for direction in directions:
        for company in direction["candidates"]:
            require(company["duplicateDirectionIds"] == [i for i in appearances[company["code"]] if i != direction["id"]], "cross-direction exposure omitted")
    calculated = {"directions": 20, "withMultipleCandidates": sum(len(d["candidates"]) >= 2 for d in directions), "singleDirections": sum(len(d["candidates"]) == 1 for d in directions), "uniqueProposedCompanies": len(unique), "newUniqueCompanies": len(unique - originals)}
    require(proposal["summary"] == calculated, "summary counts differ from actual candidates")
    return calculated


def expect_failure(label, function):
    try:
        function()
    except (ValueError, KeyError):
        return label
    raise ValueError("negative check accepted: " + label)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--market-only", action="store_true")
    parser.add_argument("--negative-checks", action="store_true")
    args = parser.parse_args()
    current_sources = sources("current-market-sources.json")
    market = json.loads((HERE / "market-availability.json").read_bytes())
    rows = market_check(market, current_sources)
    history = verify_history(sorted(rows))
    report = {"status": "PASS", "currentCompanies": len(rows), "currentRawSources": len(current_sources), "currentWindows": [20, 60], "historicalCompanies": len(history), "twentySessionLiquidityRows": len(rows) * 20, "scope": "business evidence and bounded market availability; R1 metadata checked separately; full research and rotation remain unproven"}
    if not args.market_only:
        business = sources("evidence-manifest.json")
        proposal = json.loads((HERE / "candidates.json").read_bytes())
        report["proposal"] = proposal_check(proposal, business, rows)
        report["ownerR1Status"] = proposal["status"]
        report["businessAndIdentitySources"] = len(business)
        if args.negative_checks:
            bad = copy.deepcopy(proposal)
            bad["ownerApproval"] = {"status": "approved"}
            missing = copy.deepcopy(proposal)
            missing["directions"].pop()
            report["negativeChecks"] = [expect_failure("fake-owner-approval", lambda: proposal_check(bad, business, rows)), expect_failure("missing-direction", lambda: proposal_check(missing, business, rows))]
            mutations = {
                "missing-candidate-owner-ref": lambda p: p["directions"][0]["candidates"][0].update(ownerApproval={"approved": True, "decidedAt": "2026-11-17"}),
                "non-boolean-approved": lambda p: p.update(ownerApproval={"approved": 1, "ownerRef": "research/docs/imap/rotation/OWNER-RULINGS.md#r1-list", "decidedAt": "2026-11-17"}),
                "changed-nomination": lambda p: p["directions"][0].update(definition="changed"),
                "rotation-enabled": lambda p: p["directions"][0].update(autoCompetitionEnabled=True),
                "research-made-usable": lambda p: p["directions"][0]["candidates"][0]["researchSlice"].update(usableForRotation=True),
            }
            for label, mutate in mutations.items():
                altered = copy.deepcopy(proposal)
                mutate(altered)
                report["negativeChecks"].append(expect_failure(label, lambda: proposal_check(altered, business, rows)))
    if args.negative_checks:
        bad_source = copy.deepcopy(next(iter(current_sources.values())))
        bad_source["archiveSha256"] = "0" * 64
        wrong_market = copy.deepcopy(market)
        first = wrong_market["stocks"][0]
        first["benchmarkSourceIds"] = ["current-benchmark-price-TPEx", "current-benchmark-total-TPEx"] if first["market"] == "TWSE" else ["current-benchmark-price-TWSE", "current-benchmark-total-TWSE"]
        report.setdefault("negativeChecks", []).extend([expect_failure("altered-raw-hash", lambda: read_bytes(bad_source)), expect_failure("wrong-market-benchmark", lambda: market_check(wrong_market, current_sources))])
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
