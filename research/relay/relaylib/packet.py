"""讀 `shared-research/v1` 資料包：照 P1 的規則驗、重算指紋、砍掉截止日之後的東西、挑出本輪小包。

P1 規則出處：`portfolio-dashboard:api/_lib/shared-research.js` 的 `validateSharedResearchPacket`。
這裡是讀端的同義重寫，不取代 P1；交件前仍以 P1 那支的 dry-run 為準。
"""

from __future__ import annotations

import math
from pathlib import Path
import re

from . import citations, jsjson
from .common import RelayError, is_iso_date, sha256, taipei_now, well_formed

SCHEMA = "shared-research/v1"
KINDS = ("company_research", "industry_research", "lesson", "selection_outcome", "reference")
MAX_BYTES = 2 * 1024 * 1024
HEX64 = re.compile(r"[a-f0-9]{64}\Z")


def source_sha(packet):
    core = {key: packet[key] for key in ("as_of", "sources", "records", "gaps")}
    return sha256(jsjson.stringify(core))


def _need(ok, code, detail=""):
    if not ok:
        raise RelayError(code, detail)


def validate(packet, today=None):
    today = today or taipei_now().date().isoformat()
    _need(isinstance(packet, dict), "packet_not_object")
    _need(well_formed(packet), "packet_surrogate")
    _need(packet.get("schema_version") == SCHEMA, "packet_schema_version")
    _need(is_iso_date(packet.get("as_of")), "packet_as_of")
    _need(packet["as_of"] <= today, "packet_as_of_future")
    for key in ("sources", "records", "gaps"):
        _need(isinstance(packet.get(key), list), "packet_" + key)
    ids = set()
    for i, source in enumerate(packet["sources"]):
        ok = (isinstance(source, dict)
              and isinstance(source.get("id"), str) and source["id"].strip()
              and isinstance(source.get("path"), str) and source["path"].strip()
              and isinstance(source.get("sha256"), str) and HEX64.match(source["sha256"])
              and isinstance(source.get("bytes"), (int, float)) and not isinstance(source["bytes"], bool)
              and math.isfinite(source["bytes"]) and source["bytes"] >= 0)
        _need(ok, "packet_source", str(i))
        _need(source["id"] not in ids, "packet_source_duplicate", str(i))
        ids.add(source["id"])
    seen = set()
    for i, record in enumerate(packet["records"]):
        _need(isinstance(record, dict) and isinstance(record.get("id"), str) and record["id"].strip(),
              "packet_record_id", str(i))
        _need(record["id"] not in seen, "packet_record_duplicate", str(i))
        seen.add(record["id"])
        _need(record.get("kind") in KINDS, "packet_record_kind", str(i))
        for key in ("as_of", "available_on"):
            _need(is_iso_date(record.get(key)), "packet_record_" + key, str(i))
            _need(record[key] <= today and record[key] <= packet["as_of"], "packet_record_future", str(i))
        _need(record["available_on"] >= record["as_of"], "packet_record_available_before", str(i))
        for key in ("stock_codes", "chain_ids"):
            _need(isinstance(record.get(key), list), "packet_record_" + key, str(i))
        _need(isinstance(record.get("text"), str) and record["text"].strip(), "packet_record_text", str(i))
        cited = record.get("source_ids")
        _need(isinstance(cited, list) and cited and all(isinstance(x, str) and x in ids for x in cited),
              "packet_record_source", str(i))
        window = record.get("window")
        if window is not None:
            _need(isinstance(window, dict) and isinstance(window.get("basis"), str) and window["basis"].strip(),
                  "packet_record_window", str(i))
            for key in ("start", "end"):
                if window.get(key) is not None:
                    _need(is_iso_date(window[key]) and window[key] <= packet["as_of"], "packet_record_window", str(i))
            if window.get("start") is not None and window.get("end") is not None:
                _need(window["start"] <= window["end"], "packet_record_window", str(i))
    _need(packet.get("source_sha") == source_sha(packet), "packet_source_sha")
    normalized = {key: packet[key] for key in ("schema_version", "as_of", "source_sha", "sources", "records", "gaps")}
    _need(len(jsjson.stringify(normalized).encode("utf-8", "surrogatepass")) <= MAX_BYTES, "packet_too_large")
    return normalized


def load(path, today=None):
    path = Path(path)
    if path.is_symlink() or not path.is_file():
        raise RelayError("packet_file")
    if path.stat().st_size > MAX_BYTES * 2:
        raise RelayError("packet_too_large")
    return validate(jsjson.loads(path.read_bytes()), today)


# 中繼自己導出的紀錄。絕不能當下一輪的證據，否則模型會逐字引用自己上一輪的話。
RELAY_STATUS = "relay-candidate-unverified"


def is_relay_record(record):
    return record.get("status") == RELAY_STATUS or record["id"].startswith("relay:")


def late_reason(record, cutoff):
    """截止日之後才有的東西一律不給模型看；回排除原因或 None。"""
    if record["as_of"] > cutoff:
        return "as_of_after_cutoff"
    if record["available_on"] > cutoff:
        return "available_after_cutoff"
    window = record.get("window") or {}
    if any(window.get(key) is not None and window[key] > cutoff for key in ("start", "end")):
        return "window_after_cutoff"
    return None


def select(packet, cutoff, codes=None, chains=None, record_ids=None, max_records=8, max_chars=5000):
    """挑本輪小包。有指定代號／鏈就只收相關的；筆數與字數有上限，超過的列在 excluded。"""
    if not is_iso_date(cutoff):
        raise RelayError("cutoff")
    codes, chains, record_ids = set(codes or ()), set(chains or ()), list(record_ids or ())
    kept, excluded, used = [], [], 0
    order = {rid: i for i, rid in enumerate(record_ids)}
    # 指定順序優先；其餘照「公司→產業→其他、愈新愈前」，同一輸入永遠得到同一份小包。
    rank = {"company_research": 0, "industry_research": 1, "reference": 2, "selection_outcome": 3, "lesson": 4}
    pool = sorted(packet["records"], key=lambda r: (order.get(r["id"], len(order)), rank[r["kind"]]))
    newest = sorted(pool, key=lambda r: r["as_of"], reverse=True)
    pool = sorted(newest, key=lambda r: (order.get(r["id"], len(order)), rank[r["kind"]]))
    for record in pool:
        reason = "relay_candidate" if is_relay_record(record) else late_reason(record, cutoff)
        if reason is None and record_ids and record["id"] not in order:
            reason = "not_selected"
        if reason is None and (codes or chains) and not record_ids:
            if not (codes & set(map(str, record["stock_codes"])) or chains & set(map(str, record["chain_ids"]))):
                reason = "not_selected"
        if reason is None and not citations.sentences(record["text"]):
            reason = "no_quotable_sentence"
        size = len(record["text"]) + len(str(record.get("title") or ""))
        if reason is None and len(kept) >= max_records:
            reason = "max_records"
        if reason is None and used + size > max_chars:
            reason = "max_chars"
        if reason:
            excluded.append({"id": record["id"], "reason": reason})
            continue
        used += size
        kept.append(record)
    if not kept:
        raise RelayError("packet_no_records")
    wanted = {sid for record in kept for sid in record["source_ids"]}
    run = {
        "schema": "relay-run-packet/v1",
        "parent_source_sha": packet["source_sha"],
        "parent_as_of": packet["as_of"],
        "cutoff": cutoff,
        "records": [dict(record, ref="R%02d" % (i + 1)) for i, record in enumerate(kept)],
        "sources": [s for s in packet["sources"] if s["id"] in wanted],
    }
    run["run_packet_sha"] = jsjson.fingerprint(run)
    return run, excluded
