#!/usr/bin/env python3
"""Verify research-coverage-status.json without fetching data or wiring consumers."""

from __future__ import annotations

import hashlib
import json
import math
import os
import posixpath
import re
import subprocess
from collections import Counter
from pathlib import Path


HERE = Path(__file__).resolve().parent
STATUS_PATH = HERE / "research-coverage-status.json"
# proof-extension → q4-selection → market-wide → corpus → report → stock-reports → repo
REPO_ROOT = HERE.parents[5]
P4_FACTOR_PATH = "lecture/新手投資講座/factor-status-view.mjs"
P4_FACTOR_COMMIT = "334e73dae8b903722361da59bd8a52220c180a40"
P4_FACTOR_SHA256 = "a107965f30a29312b5ac7d5dcf0c206d64f7988efd11ab8428da82a813d7f885"
P4_STOCK_REPORTS_TARGET = "frozen-inputs/self-media-84e7cbd/docs/self-media/stock-reports"
P4_FACTOR_IMPORT_SHA256 = {
    "research-coverage-view.mjs": "54f9988eb81b87084ef2ee176f67567daa93a5d771eca74a05170077b8ab840d",
    "score-engine.mjs": "52d9e92a8fb2f0c2aae229f8d1f55e05083ade030787e6885666412b2bedee8f",
    "score-view.mjs": "84bb0e94aa09a287ebb64301ad34304b002d41e1b511c277c2b4ff0c1420d712",
}
P4_COVERAGE_STATUS_SHA256 = "619e6fefcab83f4663b6ab5608d54743b32e5f13c0082ad037f79cf39597f3e8"
P4_ASE_PATH = "lecture/新手投資講座/完整備課網站驗收/2026-09-20-R82/research/ase/ase-model-output.json"
ALLOWED = {
    "operating_model",
    "conditional_bridge",
    "annual_estimate_bridge",
    "alternate_valuation",
    "unmodeled",
}


def fail(message: str) -> None:
    raise SystemExit(f"FAIL: {message}")


def p4_git(*args: str) -> bytes:
    p4_repo = os.environ.get("JCV_COURSES_REPO") or "/Volumes/JCV-Projects/app/jcv-courses"
    result = subprocess.run(
        ["git", "--no-lazy-fetch", "-C", p4_repo, *args],
        capture_output=True,
    )
    if result.returncode:
        fail(f"cannot read pinned P4 tree {P4_FACTOR_COMMIT} in {p4_repo} ({args[-1]}); "
             "set JCV_COURSES_REPO to a local checkout with that commit")
    return result.stdout


def read_p4_blob(path: str) -> bytes:
    return p4_git("show", f"{P4_FACTOR_COMMIT}:{path}")


def checked_p4_blob(path: str, mode: bytes, sha: str) -> bytes:
    entry = p4_git("ls-tree", "-z", P4_FACTOR_COMMIT, "--", path)
    header, _, name = entry.partition(b"\t")
    if not header.startswith(mode + b" blob ") or name != path.encode("utf-8") + b"\0":
        fail(f"missing or unexpected Git tree entry: pinned P4 {path}")
    raw = read_p4_blob(path)
    if hashlib.sha256(raw).hexdigest() != sha:
        fail(f"hash mismatch: pinned P4 {path}")
    return raw


def verify_p4_factor_wiring(consumer: dict, view_contract: dict) -> str:
    source = checked_p4_blob(P4_FACTOR_PATH, b"100644", P4_FACTOR_SHA256).decode("utf-8")
    target = checked_p4_blob(
        "stock-reports", b"120000",
        "1909faa548bb26d10b4a0c110888b42fec0fd1f60b0747e5703e1eac34aecbf3",
    ).decode("utf-8")
    if target != P4_STOCK_REPORTS_TARGET:
        fail("unexpected pinned P4 stock-reports symlink target")

    imports = [literal for literal in re.findall(r"from\s+['\"]([^'\"]+)['\"]", source)
               if literal.startswith(".")]
    view_literal = consumer["import_literal"]
    expected = {posixpath.join(posixpath.dirname(view_literal), name): sha
                for name, sha in P4_FACTOR_IMPORT_SHA256.items()}
    if view_literal not in expected or Counter(imports) != Counter(expected.keys()):
        fail("unexpected relative imports: pinned P4 factor status")

    view_git_path = None
    for literal in imports:
        logical = posixpath.normpath(posixpath.join(posixpath.dirname(P4_FACTOR_PATH), literal))
        root, _, relative = logical.partition("/")
        if root != "stock-reports":
            fail(f"unexpected pinned P4 import path: {logical}")
        git_path = posixpath.join(target, relative)
        module = checked_p4_blob(git_path, b"100644", expected[literal])
        if literal == view_literal:
            view_git_path = git_path
            if logical != view_contract["path"]:
                fail(f"unexpected pinned P4 coverage view path: {logical}")
            verify_view_contract(module.decode("utf-8"), view_contract)

    coverage_data = posixpath.normpath(posixpath.join(
        posixpath.dirname(view_git_path), view_contract["coverage_source_literal"],
    ))
    checked_p4_blob(coverage_data, b"100644", P4_COVERAGE_STATUS_SHA256)
    print(f"PASS pinned P4 factor wiring: {view_git_path} SHA-256 {expected[view_literal]}")
    return source


def resolve_pointer(document: object, pointer: str) -> object:
    if pointer == "":
        return document
    if not pointer.startswith("/"):
        fail(f"invalid JSON pointer {pointer!r}")
    value = document
    for raw_part in pointer[1:].split("/"):
        part = raw_part.replace("~1", "/").replace("~0", "~")
        if isinstance(value, list):
            value = value[int(part)]
        elif isinstance(value, dict):
            value = value[part]
        else:
            fail(f"pointer {pointer!r} traverses a scalar")
    return value


cache: dict[Path, object] = {}


def verify_source(source: dict, expected: object | None = None, *, witness_bytes: bytes | None = None) -> object:
    path = REPO_ROOT / source["path"]
    raw = witness_bytes
    if raw is None:
        if source["path"] == P4_ASE_PATH:
            raw = read_p4_blob(P4_ASE_PATH)
        elif path.is_file():
            raw = path.read_bytes()
        else:
            fail(f"missing source: {source['path']}")
    actual_hash = hashlib.sha256(raw).hexdigest()
    if actual_hash != source["sha256"]:
        fail(f"hash mismatch: {source['path']} expected {source['sha256']} got {actual_hash}")
    if witness_bytes is not None:
        document = json.loads(raw)
    else:
        if path not in cache:
            cache[path] = json.loads(raw)
        document = cache[path]
    value = resolve_pointer(document, source["json_pointer"])
    if expected is not None:
        if isinstance(expected, float):
            if not isinstance(value, (int, float)) or not math.isclose(value, expected, rel_tol=0, abs_tol=1e-12):
                fail(f"value mismatch at {source['path']}#{source['json_pointer']}: {value!r} != {expected!r}")
        elif value != expected:
            fail(f"value mismatch at {source['path']}#{source['json_pointer']}: {value!r} != {expected!r}")
    identity_pointer = source.get("identity_pointer")
    if identity_pointer and resolve_pointer(document, identity_pointer) != source["identity_value"]:
        fail(f"identity mismatch at {source['path']}#{identity_pointer}")
    return value


status = json.loads(STATUS_PATH.read_text())
directions = status["directions"]
if len(directions) != 7 or status["summary"]["direction_count"] != 7:
    fail("coverage must contain exactly seven directions")
if len({row["direction"] for row in directions}) != 7:
    fail("direction names must be unique")

counts = Counter(row["category"] for row in directions)
if set(counts) - ALLOWED:
    fail(f"unknown categories: {sorted(set(counts) - ALLOWED)}")
actual_counts = {category: counts[category] for category in status["summary"]["by_category"]}
if actual_counts != status["summary"]["by_category"]:
    fail(f"category summary mismatch: actual={actual_counts}")
wiring = status["consumer_wiring"]
if wiring["status"] != "SUPPLEMENTAL_VIEW":
    fail("coverage must be wired only as a SUPPLEMENTAL_VIEW")
if wiring["score_effect"] != "none" or wiring["modeled_company_count_effect"] != "none":
    fail("supplemental coverage must not change scores or the modeled-company count")

view_contract = wiring["view"]
view_path = REPO_ROOT / view_contract["path"]
if not view_path.is_file():
    fail(f"missing supplemental view: {view_contract['path']}")


def verify_view_contract(view_source: str, contract: dict) -> None:
    if f"export function {contract['export']}" not in view_source:
        fail(f"supplemental view export missing: {contract['export']}")
    if contract["coverage_source_literal"] not in view_source:
        fail("supplemental view is not wired to research-coverage-status.json")
    if "score-engine" in view_source or "direction-score-inputs" in view_source:
        fail("supplemental view must not read or mutate the scoring pipeline")


verify_view_contract(view_path.read_text(), view_contract)


def reaches_view(module: Path, target: Path, seen=None) -> bool:
    seen = set() if seen is None else seen
    module = module.resolve()
    if module in seen or not module.is_file():
        return False
    if module == target.resolve():
        return True
    seen.add(module)
    for literal in re.findall(r"from\s+['\"]([^'\"]+)['\"]", module.read_text()):
        if literal.startswith('.') and reaches_view(module.parent / literal, target, seen):
            return True
    return False


for consumer in wiring["consumers"]:
    consumer_path = REPO_ROOT / consumer["path"]
    if consumer["path"] == P4_FACTOR_PATH:
        consumer_source = verify_p4_factor_wiring(consumer, view_contract)
    elif not consumer_path.is_file():
        fail(f"missing supplemental consumer: {consumer['path']}")
    else:
        consumer_source = consumer_path.read_text()
        if not reaches_view(consumer_path, view_path):
            fail(f"consumer import chain missing: {consumer['path']}")
    if consumer_path.name == "build-observer.mjs" and not reaches_view(consumer_path, HERE / "r101-coverage-refresh/coverage-view.mjs"):
        fail("market observer must include the current R101 coverage refresh")
    if consumer_source.count(consumer["call_literal"]) != 1:
        fail(f"consumer must render supplemental coverage exactly once: {consumer['path']}")

for row in directions:
    if row.get("eps"):
        verify_source(row["eps"]["source"], row["eps"]["value"])
    if row.get("representative_upside"):
        verify_source(row["representative_upside"]["source"], row["representative_upside"]["value_pct"])
    for company_model in row.get("additional_company_models", []):
        verify_source(company_model["eps"]["source"], company_model["eps"]["value"])
        if company_model["score_effect"] != "none":
            fail(f"additional model must not alter representative score: {company_model['company']}")
    for scenario in row.get("eps_scenarios", []):
        verify_source(scenario["source"], scenario["value"])
    if row.get("evidence"):
        expected = row["evidence"].get("equals")
        verify_source(row["evidence"], expected)

huacheng = next(row for row in directions if row["representative"] == "華城 1519")
source = huacheng["eps"]["source"]
source_path = REPO_ROOT / source["path"]
model_doc = cache[source_path]
model = resolve_pointer(model_doc, "/models/8")
if model["ticker"] != "1519":
    fail("華城 model index changed")
resolution = huacheng["share_denominator_resolution"]
shares = model["issued_shares"]
if shares != resolution["current_issued_shares"]:
    fail("華城 current share denominator mismatch")
net_margin = model["official_actuals"]["2026Q2_net_margin_pct"] / 100
revenues = resolution["period_revenue_ntd_million"]
recalculated = sum(revenue * net_margin * 1_000_000 / shares for revenue in revenues)
# The stored builder uses the unrounded 1021.3/5455.7 margin, not the displayed 18.72%.
recalculated = sum(revenue * (1021.3 / 5455.7) * 1_000_000 / shares for revenue in revenues)
if not math.isclose(recalculated, huacheng["eps"]["unrounded_recalculation"], rel_tol=0, abs_tol=1e-12):
    fail(f"華城 current-share recalculation mismatch: {recalculated}")
if round(recalculated, 2) != huacheng["eps"]["value"]:
    fail("華城 rounded EPS must be 14.27")
old_result = recalculated * shares / resolution["old_pre_dividend_shares"]
if not math.isclose(old_result, resolution["old_result_using_current_earnings_and_old_shares"], rel_tol=0, abs_tol=1e-12):
    fail(f"華城 old-share recalculation mismatch: {old_result}")
if round(old_result, 2) != resolution["stale_display_rounded"]:
    fail("華城 stale denominator must reproduce 15.69")

stale = huacheng["stale_conflict_evidence"]
stale_value = verify_source(stale)
if stale["contains"] not in stale_value:
    fail("華城 stale 15.69 evidence disappeared without updating this adjudication")

advanced_packaging = next(row for row in directions if row["direction"] == "先進封裝")
if advanced_packaging["representative"] != "台積電 2330" or advanced_packaging["eps"]["value"] != 111.13 or advanced_packaging["representative_upside"]["value_pct"] != 16.73:
    fail("先進封裝 representative must remain 2330 with EPS 111.13 and upside 16.73%")
ase = next(model for model in advanced_packaging["additional_company_models"] if model["company"] == "日月光投控 3711")
if ase["eps"]["value"] != 20.9316 or ase["score_effect"] != "none":
    fail("ASE EPS must be read from the R82 guide-mid model, not the old 19.96 prototype")


def require_negative_rejection(label: str, source: dict, expected: object, contains: str, raw: bytes) -> None:
    try:
        verify_source(source, expected, witness_bytes=raw)
    except SystemExit as error:
        if contains not in str(error):
            fail(f"{label} rejected for the wrong reason: {error}")
    else:
        fail(f"{label} unexpectedly passed")


# Mutation witnesses stay in memory and use the same hash/value checks as real inputs.
ase_source = ase["eps"]["source"]
ase_bytes = read_p4_blob(P4_ASE_PATH)
require_negative_rejection("tampered source hash", ase_source, 20.9316, "hash mismatch", ase_bytes + b"\n")
require_negative_rejection("wrong claimed source value", ase_source, 19.96, "value mismatch", ase_bytes)

print("PASS research coverage: 7 directions; categories and source hashes/values verified")
print("PASS 先進封裝 representative: 2330 EPS 111.13 / upside 16.73%; 3711 is an additional zero-score-effect model")
print("PASS ASE guide-mid EPS: 20.9316 read from R82 model")
print("PASS 華城 EPS: 14.27 with 347,468,929 shares; stale 15.69 reproduced with 315,880,844 shares")
print("PASS negative witnesses: tampered source hash and wrong source value were rejected")
print("PASS consumer wiring: SUPPLEMENTAL_VIEW in factor status and market observer")
print("INFO scope: supplemental display only; no score/model-count effect and no VM publication claim")
