"""只讀 JC-46 指定的歷史真 full；以 Python 有理數獨立核對一個 F。"""

from fractions import Fraction
import hashlib
import json
import os
from pathlib import Path, PurePosixPath

import intake


# 換機器（例如 Mac mini）用環境變數指路徑；RS_P4_REPO 跟 check_p4_handoff.py 同一個。
P4_REPO = Path(os.environ.get("RS_P4_REPO", "/home/chenkuichen/app/jcv-courses"))
P4_RUNTIME = Path(os.environ.get("RS_P4_RUNTIME", "/home/chenkuichen/.local/share/jcv-imap"))


def require(condition, reason="p4_binding_mismatch"):
    if not condition:
        raise ValueError(reason)


def read_pinned(entry, roots):
    relative = PurePosixPath(entry["path"])
    require(not relative.is_absolute() and ".." not in relative.parts, "p4_path_not_allowed")
    path = roots[entry["root"]] / relative
    require(not path.is_symlink() and path.is_file(), "p4_missing_snapshot")
    raw = path.read_bytes()
    require(hashlib.sha256(raw).hexdigest() == entry["sha256"], "p4_source_revision")
    return raw


def fixed(value):
    """有理數直接整數進位；不經 float／有限精度 Decimal。"""
    sign = "-" if value < 0 else ""
    quotient, remainder = divmod(abs(value.numerator) * 100, value.denominator)
    rounded = quotient + (2 * remainder >= value.denominator)
    return (sign if rounded else "") + f"{rounded // 100}.{rounded % 100:02d}"


def calculate(inputs, assembled, direction_id):
    """只回檢查結果及值的hash，不把P4價格／估值／名單複製到帳本。"""
    judgment, rubric, market = inputs["judgment"], inputs["rubric"], inputs["market"]
    selected = [d for d in judgment["directions"] if d["id"] == direction_id]
    frozen = [d for d in assembled["directions"] if d["directionId"] == direction_id]
    require(len(selected) == len(frozen) == 1)
    selected, frozen = selected[0], frozen[0]
    valuation = selected["valuation"]
    require(valuation["method"] == "pe" and valuation["quality"] == "anchored"
            and valuation["comparable"] is True, "p4_unsupported_rule")
    bands = [[10, 8], [20, 12], [30, 16], [40, 20]]
    require(rubric["valuationBands"] == bands and rubric["researchDeduction"] == 4, "p4_unsupported_rule")
    prices = [s for s in market["stocks"] if s["code"] == selected["representative"]["code"]]
    require(len(prices) == 1)
    price = prices[0]
    close = Fraction(str(price["close"]))
    require(close > 0)
    fair = Fraction(valuation["eps"]["value"]) * Fraction(valuation["multiple"]["value"])
    require(fair > 0)
    upside = 100 * (fair / close - 1)
    v = frozen["valuation"]
    checks = {
        "embedded_assembled_equal": inputs["assembled"] == assembled,
        "same_date": price["date"] == inputs["evaluationDate"] == market["tradeDate"] == frozen["close"]["date"],
        "close_source_equal": close == Fraction(frozen["close"]["value"]),
        "fair_value_exact": fair == Fraction(v["fairValue"]["exact"]),
        "fair_value_display": fixed(fair) == v["fairValue"]["display"],
        "upside_exact": upside == Fraction(v["upsidePct"]["exact"]),
        "upside_display": fixed(upside) == v["upsidePct"]["display"],
    }
    require(len(v["thresholds"]) == 4 and sorted(t["bandPct"] for t in v["thresholds"]) == [10, 20, 30, 40])
    thresholds, score, active_band, previous = [], 0, None, 0
    for band, points in bands:
        if upside >= band:
            score, active_band = points, band
        value = fair / (1 + Fraction(band, 100))
        t = next(t for t in v["thresholds"] if t["bandPct"] == band)
        checks[f"threshold_{band}_exact"] = value == Fraction(t["price"]["exact"])
        checks[f"threshold_{band}_display"] = fixed(value) == t["price"]["display"]
        checks[f"threshold_{band}_inclusive_scores"] = t["scoreAtOrBelow"] == points and t["scoreAbove"] == previous
        thresholds.append(value)
        previous = points
    checks["valuation_score"] = score == v["valuationScore"] == frozen["scores"]["breakdown"]["valuation"]
    checks["selected_band"] = active_band == v["bandPct"]
    checks["selected_total_sum"] = frozen["scores"]["total"] == sum(frozen["scores"]["breakdown"].values())
    peers = assembled["directions"]
    checks["selected_rank_against_frozen_peers"] = frozen["scores"]["rank"] == 1 + sum(d["scores"]["total"] > frozen["scores"]["total"] for d in peers)
    # 只獨立重算選中列的單一變動；其他列分數仍為原快照對照值。
    lower = sorted((d for d in peers if d["scores"]["total"] < frozen["scores"]["total"]), key=lambda d: (-d["scores"]["total"], d["directionId"]))
    expected = []
    if lower:
        threshold = next((t for t in v["thresholds"] if t["bandPct"] == active_band), None)
        candidates = []
        if threshold:
            candidates.append((threshold["scoreAtOrBelow"] - threshold["scoreAbove"], False))
        if score > 0:
            candidates.append((4, True))
        for deduction, hypothetical in candidates:
            after = frozen["scores"]["total"] - deduction
            if after <= lower[0]["scores"]["total"]:
                expected.append({"versusCode": lower[0]["representative"]["code"], "hypothetical": hypothetical,
                                 "before": frozen["scores"]["total"], "after": after,
                                 "versusTotal": lower[0]["scores"]["total"],
                                 "result": "tie" if after == lower[0]["scores"]["total"] else "behind"})
    observed = [{k: value for k, value in row.items() if k != "trigger"} for row in frozen["rankingSensitivity"]]
    checks["selected_ranking_sensitivity"] = expected == observed
    digest = intake.fingerprint({"fair": str(fair), "upside": str(upside), "thresholds": [str(t) for t in thresholds], "score": score})
    source_count = source_valid_until = 0
    for d in judgment["directions"]:
        for parent in [*d["factors"].values(), d["valuation"], d["catalyst"]]:
            for source in parent["sources"]:
                source_count += 1
                source_valid_until += bool(source.get("validUntil"))
    return {"checks": checks, "all_checks_match": all(checks.values()), "computed_values_sha256": digest,
            "g_gap": {"source_objects": source_count, "sources_with_validUntil": source_valid_until,
                      "complete_G": False, "reason": "missing_source_validUntil"}}


def verify(manifest, *, p4_repo=P4_REPO, p4_runtime=P4_RUNTIME):
    roots = {"repo": p4_repo, "runtime": p4_runtime}
    require(manifest["schema"] == "rs.p4-f-input/v1")
    inventory_entry = {"root": "repo", "path": manifest["inventory_path"], "sha256": manifest["inventory_sha256"]}
    inventory = json.loads(read_pinned(inventory_entry, roots))
    c6 = next(c for c in inventory["candidates"] if c["id"] == "C6")
    require(c6["identity"]["kind"] == "full" and c6["identity"]["notPreview"] and c6["identity"]["notFixture"]
            and c6["verdict"]["completeInputF"] and not c6["verdict"]["formalF"])
    raw = {e["role"]: read_pinned(e, roots) for e in manifest["files"] if e["role"] in {
        "producer run receipt", "inputs", "assembled", "manifest", "approved judgment", "approved rubric", "published release"}}
    # 引用與祖先批准亦逐檔驗hash，但不解析或複製owner原話／review內容。
    for entry in manifest["files"]:
        read_pinned(entry, roots)
    inputs, assembled, frozen_manifest, run, release = [json.loads(raw[k]) for k in ("inputs", "assembled", "manifest", "producer run receipt", "published release")]
    require(run["status"] == "LOCAL_PUBLISHED" and run["cacheComplete"] is True and "G-ENG-02" in run["gates"])
    require(inputs["releaseId"] == run["releaseId"] == frozen_manifest["releaseId"] == manifest["release_id"])
    require(release["releaseId"] == manifest["release_id"] and release["marketTradeDate"] == manifest["data_date"])
    require(inputs["evaluationDate"] == assembled["evaluationDate"] == manifest["data_date"])
    require(inputs["runDate"] == manifest["run_date"])
    require(inputs["market"]["universe"]["n"] == len(inputs["market"]["stocks"]) == 1982)
    require(inputs["market"]["source"]["status"] == "complete")
    require(json.loads(inputs["judgmentBytes"]) == inputs["judgment"] and json.loads(inputs["rubricBytes"]) == inputs["rubric"])
    for key, role in (("judgment", "approved judgment"), ("rubric", "approved rubric")):
        digest = hashlib.sha256(raw[role]).hexdigest()
        require(inputs[key + "Bytes"].encode() == raw[role])
        require(assembled[key]["sha256"] == frozen_manifest["inputs"][key + "Sha256"] == digest)
        require(release[key]["sha256"] == digest)
    approval_entry = next(e for e in manifest["files"] if e["path"] == manifest["active_approval"])
    approval = json.loads(read_pinned(approval_entry, roots))
    require(approval["status"] == "adopted" and approval["bundleSha256"] == assembled["judgment"]["sha256"]
            and approval["rubricSha256"] == assembled["rubric"]["sha256"])
    require(approval["supersedes"]["sha256"] in {e["sha256"] for e in manifest["files"]})
    result = calculate(inputs, assembled, manifest["direction_id"])
    # 可變 latest 與其他檔案在整段核對後重新驗；漂移即拒用，不更新pin。
    read_pinned(inventory_entry, roots)
    for entry in manifest["files"]:
        read_pinned(entry, roots)
    return {"domain": "p4", "family": "F", "purpose": "calculation-check", "phase": "diagnostic", "result": None,
            "status": "historical_F_diagnostic_matches" if result["all_checks_match"] else "historical_F_diagnostic_mismatch",
            "data_date": manifest["data_date"], "run_date": manifest["run_date"], "release_id": manifest["release_id"],
            "direction_id": manifest["direction_id"], "identity": manifest["identity"], "formal_today": False,
            "inventory_sha256": manifest["inventory_sha256"], "input_manifest_sha256": intake.fingerprint(manifest),
            "source_hashes": [{"role": e["role"], "sha256": e["sha256"]} for e in manifest["files"]],
            "rule_sha256": intake.fingerprint(manifest["rule"]), "producer_commit": "unknown",
            "compatible_code_commit": manifest["compatible_code_commit"], "approval_validation": "bytes-references-adopted-record-only",
            "verifier_sha256": hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
            "export_class": "internal-only", "p4_native_result": "unproven_JC44", "limits": manifest["limits"], **result}
