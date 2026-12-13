"""Build a settlement request from the scored roster and its frozen contract."""

import hashlib
import json
from pathlib import Path

from settle_profiles import compile_profile


def build_request(item, roster, roster_ref, forecast=None, forecast_ref=None, window_evidence=None):
    claim = item["claim"]
    matches = [call for call in roster["calls"] if call["call_id"] == claim["call_id"]]
    if len(matches) != 1 or matches[0].get("scored") is not True:
        raise ValueError("missing_or_unscored_podcast_call")
    call = matches[0]
    episode = str(roster["episode"]).upper().removeprefix("EP")
    if str(claim["ep"]).upper().removeprefix("EP") != episode or str(call["code"]) != claim["stock_code"]:
        raise ValueError("podcast_call_identity_mismatch")
    if call.get("strategy_id") is not None and call["strategy_id"] != claim["strategy_id"]:
        raise ValueError("podcast_call_strategy_mismatch")
    observed = {key: roster["window"][key] for key in ("start", "end")}
    if observed != claim["window"]:
        raise ValueError("claim_roster_window_mismatch")

    sources = list(item["sources"])
    source_refs = [*item.get("source_refs", []), roster_ref]
    conflicts = list(item.get("conflicts", []))
    if forecast is not None:
        window = {**(window_evidence or {}), **forecast["window"]}
        try:
            if str(forecast["episode"]).upper().removeprefix("EP") != episode:
                raise ValueError("frozen_contract_episode_mismatch")
            rule = compile_profile(forecast, claim["call_id"])
        except (KeyError, TypeError, ValueError):
            rule = None
            conflicts.append({"field": "settle_rule.unsupported_frozen_contract",
                              "values": [claim["call_id"]], "sources": [forecast_ref]})
        sources.append({"kind": "forecast-contracts.json", "ref": forecast_ref,
                        "rule": rule, "window": window})
    return {**item, "sources": sources, "source_refs": source_refs, "conflicts": conflicts}


def read_document(spec):
    raw = Path(spec["file"]).read_bytes()
    ref = spec["ref"]
    if hashlib.sha256(raw).hexdigest() != ref["sha256"]:
        raise ValueError("podcast_source_hash_mismatch")
    return json.loads(raw), ref


class FileRequest(dict):
    """Carries the contract ref verified against the exact bytes read by the adapter."""


def from_files(item):
    """Resolve optional CLI file references before settlement."""
    podcast = item.get("podcast")
    if podcast is None:
        return item
    roster, roster_ref = read_document(podcast["published_calls"])
    forecast, forecast_ref = (None, None)
    if podcast.get("forecast_contracts") is not None:
        forecast, forecast_ref = read_document(podcast["forecast_contracts"])
    assembled = FileRequest(build_request(item, roster, roster_ref, forecast, forecast_ref, podcast.get("window_evidence")))
    assembled.contract_episode = "EP" + str(forecast.get("episode")).upper().removeprefix("EP") if forecast else None
    assembled.contract_ref = forecast_ref
    assembled.issued_at = roster.get("issued_at")
    assembled.issuance_ref = {**roster_ref, "field": "issued_at"}
    return assembled
