"""出口：研究層（`shared-research/v1` 包）與產業地圖（候選證據列）。兩邊都只產檔。

研究層：父包全部 records＋本輪中繼 records。只發中繼那幾筆會把 P1 的 latest 換成小包，看板會少掉原本的研究。
產業地圖：只加「候選證據列」，不含等級、分數或 from/to；每筆變更進只增的變更紀錄，可單列或整輪回退。
"""

from __future__ import annotations

import json
from pathlib import Path
import shutil
import subprocess

from . import jsjson, packet as packet_mod, pins, runs
from .adapters import clean_env
from .common import RelayError, add_days, locked, parse_time, safe_dir, write_atomic
from .ledger import CALIBRATION, ENOUGH, ChainFile

STATUS = packet_mod.RELAY_STATUS
MAP_SCHEMA = "relay-map-candidate-evidence/v1"
FIELD_POINTER = {"轉": "factors.轉", "缺": "factors.缺", "漲": "factors.漲", "財": "factors.財",
                 "估值": "valuation", "催化": "catalyst"}
STATE_TEXT = {"agree": "同意（兩個以上模型各自盲寫同方向）", "conflict": "衝突（各自登記預測，未合併）",
              "only_one": "只一邊有"}
GATE = "RS-40 獨立回原件核實；P1／P4 各自的匯入流程與批准"


load_run = runs.load


def made_on(run):
    """真正跑程式的那天。重播的登記日是假裝的截止日，不能拿來當資料可用日。"""
    return parse_time(run["executed_at"]).date().isoformat()


def origin(claim, run):
    author = claim["author"]
    return {"adapter": author["adapter"], "model": author["model"], "modelReported": author["model_reported"],
            "version": author["version"], "identity": author["identity"], "runId": run["run_id"],
            "runFingerprint": run["run_fingerprint"], "packetSourceSha": run["packet_source_sha"],
            "claimId": claim["claim_id"], "mode": run["mode"]}


def public_hit(hit):
    """對外只給分母；滿 ENOUGH 題才給命中數與 Brier，而且仍標未正式封存。"""
    enough = hit["n"] >= ENOUGH
    return {"n": hit["n"], "hits": hit["hits"] if enough else None, "rate": hit["hit_rate"] if enough else None,
            "brier": hit["brier"] if enough else None, "note": hit["note"], "calibration": CALIBRATION}


def hit_text(hit):
    shown = public_hit(hit)
    if shown["hits"] is None:
        return shown["note"]
    return "命中 %d／%d，平均 Brier %.4f；%s" % (shown["hits"], hit["n"] - hit["no_call"], shown["brier"], shown["note"])


def record_text(claim, run):
    """給研究層讀的文字。刻意不寫模型機率：未正式封存前不得對外報機率。"""
    author = claim["author"]
    lines = [
        "【中繼候選・未核實】" + claim["claim"],
        "判定條件：" + claim["question"],
        "對帳：" + STATE_TEXT[claim["state"]] + ("；原因 " + "、".join(claim["conflict_reasons"]) if claim["conflict_reasons"] else ""),
        "互審：支持 %d、缺邏輯 %d、總審查 %d（審查者看過主張，不算獨立同意）"
        % (claim["review_support"], claim["review_gap"], len(claim["reviews"])),
        "出處：%s（%s）%s；輪次 %s；資料包 %s" % (author["adapter"], author["model_reported"] or author["model"],
                                        author["version"] or "版本未回報", run["run_id"], run["packet_source_sha"][:16]),
        "同題型命中率：" + hit_text(claim["hit_rate"]),
    ]
    for cite in claim["citations"]:
        lines.append("引文（%s）：%s" % (cite["record_id"], " ".join(cite["quote"].split())))
    return "\n".join(lines)


def research_packet(receipt, files, parent, delta=False):
    """parent 可以是比該輪更新的資料包，但該輪引用過的紀錄在裡面必須一字不差。

    發布會換掉 P1 的 latest，所以要併在「當下最新」的包上；併在舊包上會把新紀錄蓋掉。
    """
    run = receipt["run"]
    body, size, digest = files["claims.json"]
    run_packet = files["packet.json"][0]
    current = {record["id"]: record for record in parent["records"]}
    cited_ids = {cite["record_id"] for claim in body["claims"] for cite in claim["citations"]}
    for record in run_packet["records"]:
        plain = {key: value for key, value in record.items() if key != "ref"}
        if record["id"] in cited_ids and current.get(record["id"]) != plain:
            raise RelayError("cited_record_changed", record["id"])
    cited_sources = {sid for record in run_packet["records"] if record["id"] in cited_ids for sid in record["source_ids"]}
    if any(s["id"] in cited_sources and s not in parent["sources"] for s in run_packet["sources"]):
        raise RelayError("cited_source_changed")
    available = made_on(run)
    as_of = max(parent["as_of"], available)
    relay_source = {"id": "relay/%s/claims.json" % run["run_id"], "path": "relay-state/runs/%s/claims.json" % run["run_id"],
                    "sha256": digest, "bytes": size}
    by_id = {record["id"]: record for record in run_packet["records"]}
    records = []
    for claim in body["claims"]:
        cited = [by_id[cite["record_id"]] for cite in claim["citations"]]
        code_set = {str(c) for record in cited for c in record["stock_codes"]}
        if claim["stock_code"]:
            kind, codes = "company_research", [claim["stock_code"]]
        else:
            kind, codes = "industry_research", sorted(code_set)
        records.append({
            "id": "relay:%s:%s" % (run["run_id"], claim["claim_id"]),
            "kind": kind,
            # 內容的資料日期是引用資料的最新日期，不是跑程式那天；可用日才是跑程式那天。
            "as_of": max(record["as_of"] for record in cited),
            "available_on": available,
            "stock_codes": codes,
            "chain_ids": sorted({str(c) for record in cited for c in record["chain_ids"]}),
            "status": STATUS,
            "title": "中繼候選｜" + claim["claim"][:60],
            "text": record_text(claim, run),
            "source_ids": sorted({sid for record in cited for sid in record["source_ids"]}) + [relay_source["id"]],
            # 到期日在未來，P1 規則不准 window 晚於 as_of，所以只寫在 next_check。
            "window": None,
            "next_check": "%s 到期%s；採用前須過 %s。" % (
                claim["due_date"], "由人工判定" if claim["metric"] == "manual" else "由程式用行情判定", GATE),
        })
    gaps = ["中繼輪次 %s 的 records 全部是未核實候選，未過 RS-40，不得當正式研究引用。" % run["run_id"]]
    if run["mode"] != "live":
        gaps.append("輪次 %s 是重播（replay），登記不計入命中率。" % run["run_id"])
    for stage in receipt["stages"]:
        if stage["status"] != "ok":
            gaps.append("%s %s 未採用：%s（%s）" % (stage["adapter"], {"propose": "盲寫", "review": "互審"}[stage["stage"]],
                                             stage["status"], stage["reason"]))
    if receipt["voided"]:
        gaps.append("作廢主張原因：" + "、".join("%s×%d" % item for item in sorted(receipt["voided"].items())))
    wanted = {sid for record in records for sid in record["source_ids"]}
    if delta:
        sources = [s for s in parent["sources"] if s["id"] in wanted] + [relay_source]
        packet = {"as_of": as_of, "sources": sources, "records": records, "gaps": gaps}
    else:
        have = {record["id"] for record in parent["records"]}
        packet = {"as_of": as_of, "sources": [s for s in parent["sources"] if s["id"] != relay_source["id"]] + [relay_source],
                  "records": parent["records"] + [r for r in records if r["id"] not in have],
                  "gaps": parent["gaps"] + [g for g in gaps if g not in parent["gaps"]]}
    packet = dict({"schema_version": packet_mod.SCHEMA}, source_sha="", **packet)
    packet["source_sha"] = packet_mod.source_sha(packet)
    return packet_mod.validate(packet, max(as_of, packet_mod.taipei_now().date().isoformat()))


def write_once(path, text):
    """同樣內容重跑＝不寫；不同內容＝換檔並回報。"""
    path = Path(path)
    if path.is_file() and not path.is_symlink() and path.read_bytes() == text.encode("utf-8", "surrogatepass"):
        return "unchanged"
    existed = path.exists()
    write_atomic(path, text.encode("utf-8", "surrogatepass"))
    return "replaced" if existed else "written"


def export_research(state_dir, run_id, parent, delta=False):
    receipt, files = load_run(state_dir, run_id)
    packet = research_packet(receipt, files, parent, delta)
    # 重播只是測試：另放 samples，不會混進可拿去發布的資料夾。
    sample = receipt["run"]["mode"] != "live"
    out = safe_dir(safe_dir(Path(state_dir) / "exports") / ("samples" if sample else "research"))
    path = out / ("%s.%s.json" % (run_id, "delta" if delta else "merged"))
    action = write_once(path, jsjson.pretty(packet))
    return {"path": str(path), "action": action, "source_sha": packet["source_sha"], "records": len(packet["records"]),
            "added": len(packet["records"]) - (0 if delta else len(parent["records"])), "sources": len(packet["sources"]),
            "base_source_sha": parent["source_sha"], "sample_only": sample, "publish_allowed": False, "required_gate": GATE}


def p1_dry_run(path, p1_repo, node=None):
    """用 P1 自己的 CLI 驗，只帶 --dry-run；這條路徑不連網、不寫入。"""
    script = Path(p1_repo) / "scripts" / "publish-shared-research.mjs"
    node = node or shutil.which("node")
    if not script.is_file() or not node:
        raise RelayError("p1_unavailable")
    try:
        done = subprocess.run([node, str(script), "--packet", str(Path(path).resolve()), "--dry-run"], cwd=str(p1_repo),
                              capture_output=True, text=True, timeout=120, env=clean_env(), stdin=subprocess.DEVNULL)
    except (OSError, subprocess.SubprocessError):
        raise RelayError("p1_unavailable") from None
    if done.returncode != 0:
        line = (done.stderr.strip().splitlines() or [""])[-1][:200]
        raise RelayError("p1_rejected", line)
    try:
        receipt = json.loads(done.stdout.strip().splitlines()[-1])
    except (ValueError, IndexError):
        raise RelayError("p1_bad_receipt") from None
    if not isinstance(receipt, dict) or receipt.get("dryRun") is not True:
        raise RelayError("p1_not_dry_run")
    return receipt


def map_rows(receipt, files):
    run = receipt["run"]
    pin = files["pin.json"][0]
    body = files["claims.json"][0]
    run_packet = files["packet.json"][0]
    by_id = {record["id"]: record for record in run_packet["records"]}
    sources = {source["id"]: source for source in run_packet["sources"]}
    directions = {d["id"]: d for d in pin["directions"]}
    observed = made_on(run)
    rows = []
    for claim in body["claims"]:
        if claim["direction_id"] is None:
            continue
        direction = directions[claim["direction_id"]]
        pointer = FIELD_POINTER[claim["map_field"]]
        known = {direction["representative"]["code"], *direction["members"], *[c["code"] for c in direction["pool"]]}
        cites = []
        for cite in claim["citations"]:
            record = by_id[cite["record_id"]]
            cites.append({"recordId": cite["record_id"], "quote": cite["quote"],
                          "recordAsOf": record["as_of"], "availableOn": record["available_on"],
                          "sources": [{"id": s, "path": sources[s]["path"], "sha256": sources[s]["sha256"]}
                                      for s in record["source_ids"]]})
        row = {
            "schema": MAP_SCHEMA,
            "status": "candidate",
            "provenance": "RESEARCH_CANDIDATE",
            "verification": "unverified",
            "directionId": direction["id"],
            "direction": direction["direction"],
            "representative": direction["representative"],
            "code": claim["stock_code"],
            "codeInDirection": claim["stock_code"] in known,
            "field": pointer,
            "effect": claim["map_effect"],
            "claim": claim["claim"],
            "condition": claim["question"],
            "dueDate": claim["due_date"],
            "citations": cites,
            "origin": origin(claim, run),
            "reconcile": {"state": claim["state"], "conflict": claim["state"] == "conflict",
                          "reasons": claim["conflict_reasons"], "conflictWith": claim["conflict_with"],
                          "reviewSupport": claim["review_support"], "reviewGap": claim["review_gap"],
                          "reviews": [{"identity": r["reviewer"]["identity"], "sameModel": r["same_model"], "logic": r["logic"],
                                       "verdict": r["verdict"]} for r in claim["reviews"]]},
            "hitRate": dict({"questionType": claim["question_type"]}, **public_hit(claim["hit_rate"])),
            "observedAt": observed,
            # 候選列的效期到題目到期為止，最短七天；到期後要重跑，不沿用。
            "validUntil": max(claim["due_date"], add_days(observed, 7)),
            "basedOn": {"p4Commit": pin["p4_commit"], "bundleId": pin["judgment"]["bundleId"],
                        "judgmentPath": pin["judgment"]["path"], "judgmentSha256": pin["judgment"]["sha256"],
                        "current": direction["current"][pointer]},
            "scoreChange": None,
            "requiredGate": GATE,
        }
        rows.append(seal_row(row))
    return rows


def row_key(row):
    """同一輪、同一條主張、同一欄就是同一列；其他內容怎麼變都不會變成新列。"""
    return "M-" + jsjson.fingerprint([row["origin"]["runId"], row["origin"]["claimId"], row["field"]])[:24]


def seal_row(row):
    body = {key: value for key, value in row.items() if key not in ("rowId", "contentSha")}
    return dict(body, rowId=row_key(row), contentSha=jsjson.fingerprint(body))


class MapCandidates:
    """只增的變更紀錄（add／retract）＋由它重建的目前檢視檔。"""

    def __init__(self, state_dir, sample=False):
        self.dir = safe_dir(safe_dir(state_dir) / ("map-samples" if sample else "map-candidates"))
        self.log = ChainFile(self.dir, "changes")
        self.view = self.dir / "candidate-evidence.json"

    def _changes(self):
        changes, _ = self.log.read()
        # 整本紀錄被刪掉時，檢視檔還留著它的版本號。
        if self.view.exists() and jsjson.loads(self.view.read_bytes())["version"] > len(changes):
            raise RelayError("map_log_truncated")
        return changes

    def _active(self, changes):
        rows, retracted = {}, {}
        for change in changes:
            if change["op"] == "add":
                rows[change["rowId"]] = change["row"]
                retracted.pop(change["rowId"], None)
            else:
                retracted[change["rowId"]] = rows.pop(change["rowId"], None)
        return rows, retracted

    def _apply(self, changes, at):
        """呼叫端已拿鎖。編號連續，所以 changeId 同時是版本號。"""
        old = self._changes()
        rows = []
        for i, change in enumerate(changes):
            rows.append(dict(change, changeId="X-%06d" % (len(old) + i + 1), at=at))
        self.log.append(rows, "changeId")
        self.rebuild()
        return rows

    def rebuild(self):
        changes, head = self.log.read()
        rows, retracted = self._active(changes)
        view = {"schema": "relay-map-candidate-set/v1", "version": len(changes), "changeLogSha": head,
                "scoreChange": None, "requiredGate": GATE, "rows": [rows[key] for key in sorted(rows)],
                "retracted": sorted(retracted)}
        return write_once(self.view, jsjson.pretty(view))

    def add(self, rows, at):
        for row in rows:
            check_row(row)
        with locked(self.dir, "map"):
            changes = self._changes()
            seen = {change["rowId"] for change in changes}
            # 加過的（不管現在還在不在）都不重加：重跑不會把已回退的列又帶回來。
            fresh = [{"op": "add", "rowId": row["rowId"], "row": row, "reason": "run " + row["origin"]["runId"],
                      "rollback": {"op": "retract", "rowId": row["rowId"]}} for row in rows if row["rowId"] not in seen]
            return self._apply(fresh, at)

    def retract(self, at, reason, row_id=None, run_id=None, to_version=None):
        """回退一列、一整輪，或退到某個版本；都是追加 retract／add，不刪舊紀錄。"""
        if sum(x is not None for x in (row_id, run_id, to_version)) != 1 or not str(reason).strip():
            raise RelayError("retract_arguments")
        with locked(self.dir, "map"):
            changes = self._changes()
            rows, _ = self._active(changes)
            new = []
            if to_version is not None:
                if not 0 <= to_version <= len(changes):
                    raise RelayError("map_version")
                target, _ = self._active(changes[:to_version])
                new += [{"op": "retract", "rowId": key} for key in sorted(rows) if key not in target]
                new += [{"op": "add", "rowId": key, "row": target[key]} for key in sorted(target) if key not in rows]
            else:
                picked = [key for key, row in rows.items() if key == row_id or row["origin"]["runId"] == run_id]
                if not picked:
                    raise RelayError("map_row_not_active")
                new = [{"op": "retract", "rowId": key} for key in sorted(picked)]
            inverse = {"add": "retract", "retract": "add"}
            return self._apply([dict(c, reason=reason, rollback={"op": inverse[c["op"]], "rowId": c["rowId"]})
                                for c in new], at)


def row_schema():
    return jsjson.loads((pins.AREA / "schema" / "map-candidate-evidence-v1.schema.json").read_bytes())


def check_row(row):
    """照本 repo 的 schema 驗每一列；另外禁止夾帶任何等級或分數。"""
    import sys
    tools = str(pins.REPO / "research" / "scripts" / "research")
    if tools not in sys.path:
        sys.path.insert(0, tools)
    from json_schema_subset import Validator
    errors = Validator(row_schema()).errors(row)
    if errors:
        where, rule, _ = errors[0]  # 第三欄帶欄位值（模型寫的字），不放進錯誤訊息
        raise RelayError("map_row_schema", "%s %s" % (where, rule))
    if row != seal_row(row):
        raise RelayError("map_row_id")


def export_map(state_dir, run_id, at):
    receipt, files = load_run(state_dir, run_id)
    rows = map_rows(receipt, files)
    sample = receipt["run"]["mode"] != "live"
    store = MapCandidates(state_dir, sample)
    added = store.add(rows, at)
    return {"path": str(store.view), "rows_in_run": len(rows), "added": len(added),
            "sample_only": sample, "changes": [c["changeId"] for c in added], "score_changed": False, "required_gate": GATE}
