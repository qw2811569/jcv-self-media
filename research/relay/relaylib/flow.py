"""一輪中繼：讀包→盲寫→核引文→匿名互審→對帳→登記。只有這裡寫檔，模型不寫。"""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
import os
from pathlib import Path
import shutil
import tempfile

from . import contract, jsjson, ledger as ledger_mod, packet as packet_mod, pins, reconcile, runs as runs_mod
from .common import (SECRET_LIKE, RelayError, add_days, day_gap, locked, parse_time, safe_dir, sha256, taipei_now,
                     well_formed, write_atomic)

TRANSPORT_OK = "ok"


def adapter_card(adapter):
    """進指紋的轉接器設定：換模型或換參數就是另一輪。"""
    keep = ("type", "name", "model", "enabled", "think", "temperature", "num_ctx", "num_predict", "seed")
    return {key: adapter.settings[key] for key in keep if key in adapter.settings}


def fingerprint(run_packet, adapters, mode, as_of_date, roles, attempt, trigger, pin):
    return jsjson.fingerprint({"pin": jsjson.fingerprint(pin), "packet": run_packet["run_packet_sha"], "adapters": [adapter_card(a) for a in adapters],
                               "prompt": contract.PROMPT_VERSION, "mode": mode, "date": as_of_date, "roles": roles,
                               "attempt": attempt, "trigger": (trigger or {}).get("fingerprint")})


def allowed_codes(run_packet, pin):
    found = {str(code) for record in run_packet["records"] for code in record["stock_codes"]}
    return found | set(pins.codes(pin))


def _parallel(jobs):
    if not jobs:
        return []
    with ThreadPoolExecutor(max_workers=len(jobs)) as pool:
        return [f.result() for f in [pool.submit(job) for job in jobs]]


def _stage(adapter, got):
    row = {key: got[key] for key in ("status", "reason", "elapsed", "usage", "model_reported", "raw_sha256", "raw_bytes")}
    return dict(row, adapter=adapter.name, kind=adapter.kind, model=adapter.model)


def _usable(got):
    """寫不成標準 JSON（孤立代理字元、無限大、太深）或含疑似秘密的回覆，整份不收、不存。"""
    if got["status"] != "ok":
        return False
    try:
        bad = None if well_formed(got["payload"]) else "json_invalid"
        if bad is None and SECRET_LIKE.search(jsjson.canonical(got["payload"])):
            bad = "secret_like"
    except (TypeError, ValueError, OverflowError, RecursionError):
        bad = "json_invalid"
    if bad:
        got.update(status="failed", reason=bad, payload=None)
    return bad is None


def run_round(parent, adapters, config, state_dir, as_of=None, mode="live", cutoff=None, pin=None, trigger=None, attempt=1,
              selection=None, executed_at=None, on_start=None):
    """on_start：確定要叫模型之前呼叫一次（同指紋重跑不會呼叫）；呼叫端拿來先記帳。"""
    if mode not in ("live", "replay"):
        raise RelayError("mode")
    runs = safe_dir(safe_dir(state_dir) / "runs")
    with locked(runs, "round"):
        return _locked_round(parent, adapters, config, state_dir, as_of or taipei_now(), mode, cutoff, pin or pins.load(), trigger,
                             attempt, selection, executed_at, on_start)


def _locked_round(parent, adapters, config, state_dir, as_of, mode, cutoff, pin, trigger, attempt, selection, executed_at,
                  on_start=None):
    as_of_date = as_of.date().isoformat()
    cutoff = cutoff or as_of_date
    if cutoff > as_of_date:
        raise RelayError("cutoff_after_as_of")
    selection = dict(selection or {})
    if trigger:
        selection.setdefault("codes", trigger.get("codes"))
        selection.setdefault("chains", trigger.get("chains"))
    limits = config.get("packet", {})
    run_packet, excluded = packet_mod.select(
        parent, cutoff, selection.get("codes"), selection.get("chains"), selection.get("records"),
        int(limits.get("max_records", 8)), int(limits.get("max_chars", 5000)))
    roles = list(config.get("review_roles", ["bear", "bull"]))
    if not roles or any(role not in contract.ROLE_TEXT for role in roles):
        raise RelayError("review_roles")
    digest = fingerprint(run_packet, adapters, mode, as_of_date, roles, attempt, trigger, pin)
    run_id = "run-" + digest[:16]
    runs = safe_dir(state_dir) / "runs"
    final = runs / run_id
    book = ledger_mod.Ledger(state_dir)
    book.read()  # 登記簿壞了就先停，不要叫完模型才發現
    # 上次可能登記到一半當掉：先補齊，才不會讓後來的輪搶走同一題的「最早」。
    repair(book, state_dir)
    if final.exists():
        # 同一份輸入已經跑過：不再叫模型，只把登記補齊（補登記本身也是重跑零新增）。
        return dict(_read_receipt(final), duplicate=True, newly_registered=len(register(book, state_dir, run_id)))
    with tempfile.TemporaryDirectory(prefix=".pending-", dir=str(runs)) as temp:
        work = Path(temp) / run_id
        work.mkdir(mode=0o700)
        if on_start is not None:
            on_start()
        receipt = _execute(work, run_packet, excluded, parent, adapters, config, book, pin, trigger,
                           {"run_id": run_id, "run_fingerprint": digest, "mode": mode, "cutoff": cutoff,
                            "registered_at": as_of.isoformat(), "attempt": attempt,
                            "executed_at": (executed_at or taipei_now()).isoformat()}, roles)
        if receipt["status"] == "failed":
            # 一家都沒交出可用主張：留一份失敗收據供查，不占用這個指紋，之後可重跑。
            kept = runs / ("failed-%s-%s" % (run_id, sha256(os.urandom(16))[:8]))
            shutil.move(str(work), str(kept))
            return dict(receipt, duplicate=False, newly_registered=0)
        os.rename(str(work), str(final))
    return dict(receipt, duplicate=False, newly_registered=len(register(book, state_dir, run_id)))


def _read_receipt(run_dir):
    return jsjson.loads((run_dir / "receipt.json").read_bytes())


def repair(book, state_dir):
    """照登記時間先後補登記；已經在帳上的不動。回補了幾筆。任一輪的檔被改過就停，不跳過。"""
    rows = [body for run_id in runs_mod.ids(state_dir) for body in runs_mod.load(state_dir, run_id)[1]["predictions.json"][0]]
    rows.sort(key=lambda body: body["registered_at"])
    return len(book.register(rows))


def register(book, state_dir, run_id):
    """登記前先核這輪檔案的指紋，改過的預測檔不會被登記進去。"""
    _, files = runs_mod.load(state_dir, run_id)
    return book.register(files["predictions.json"][0])


def _execute(work, run_packet, excluded, parent, adapters, config, book, pin, trigger, meta, roles):
    registered_on = parse_time(meta["registered_at"]).date().isoformat()
    packet = {"run": run_packet, "pin": pin, "registered_on": registered_on}
    codes = allowed_codes(run_packet, pin)
    run = dict(meta, packet_source_sha=run_packet["parent_source_sha"], run_packet_sha=run_packet["run_packet_sha"])

    # 盲寫：每家拿同一個 packet，彼此看不到；平行送出。
    answers = _parallel([lambda a=a: a.propose(packet) for a in adapters])
    claims, stages, voided, hashes = [], [], [], {}
    for adapter, got in zip(adapters, answers):
        usable = _usable(got)
        row = dict(_stage(adapter, got), stage="propose", claims=0, voided=0)
        if usable:
            name = "answer-%s-propose.json" % adapter.name
            hashes[name] = write_atomic(work / name, jsjson.pretty(got["payload"]))
            try:
                good, void = contract.parse_propose(got["payload"], run_packet, pin, registered_on, codes)
            except (RelayError, TypeError, ValueError, KeyError, RecursionError) as error:
                row.update(status="failed", reason=getattr(error, "code", "answer_malformed"))
                good, void = [], []
            row.update(claims=len(good), voided=len(void))
            voided += [dict(item, adapter=adapter.name) for item in void]
            author = {"adapter": adapter.name, "kind": adapter.kind, "model": adapter.model, "identity": adapter.identity(got["model_reported"]),
                      "model_reported": got["model_reported"], "version": adapter.version()}
            for claim in good:
                claim_id = "K-" + jsjson.fingerprint([run["run_id"], adapter.name, claim])[:16]
                claims.append(dict(claim, claim_id=claim_id, author=author, reviews=[],
                                   question=contract.condition_text(claim),
                                   question_type=contract.question_type(claim, registered_on)))
        stages.append(row)

    # 匿名互審一輪：只審別家的，順序打散、編號重排、不給作者與作者的機率。
    data_text = contract.data_block(run_packet)
    jobs, plans = [], []
    for adapter, got in zip(adapters, answers):
        if got["status"] != "ok":
            continue
        others = sorted((c for c in claims if c["author"]["adapter"] != adapter.name),
                        key=lambda c: sha256(run["run_id"] + adapter.name + c["claim_id"]))
        # 用「第幾個審查者」輪角色，不用設定檔裡的位置，中間有人缺席也不會全站同一邊。
        role = roles[(len(plans) + int(run["run_id"][-4:], 16)) % len(roles)]
        labels = {"C%02d" % (i + 1): c for i, c in enumerate(others)}
        items = [{"claim": label, "text": contract.anonymize(c["claim"], data_text),
                  "condition": contract.anonymize(c["question"], data_text),
                  "citations": [{"record": q["record"], "quote": q["quote"]} for q in c["citations"]]}
                 for label, c in labels.items()]
        plans.append((adapter, role, labels, items))
        if items:
            jobs.append(lambda a=adapter, i=items, r=role: a.review(packet, {"items": i, "role": r}))
    replies = iter(_parallel(jobs))
    for adapter, role, labels, items in plans:
        if not items:
            stages.append({"adapter": adapter.name, "kind": adapter.kind, "model": adapter.model, "stage": "review",
                           "status": "skipped", "reason": "nothing_to_review", "role": role, "reviews": 0})
            continue
        got = next(replies)
        usable = _usable(got)
        row = dict(_stage(adapter, got), stage="review", role=role, reviews=0)
        if usable:
            name = "answer-%s-review.json" % adapter.name
            hashes[name] = write_atomic(work / name, jsjson.pretty(got["payload"]))
            try:
                parsed = contract.parse_review(got["payload"], labels)
            except (RelayError, TypeError, ValueError, KeyError, RecursionError) as error:
                row.update(status="failed", reason=getattr(error, "code", "answer_malformed"))
                parsed = {}
            row["reviews"] = len(parsed)
            identity = adapter.identity(got["model_reported"])
            for label, verdict in parsed.items():
                labels[label]["reviews"].append(dict(
                    verdict, label=label, role=role, reviewer={"adapter": adapter.name, "kind": adapter.kind,
                                                               "model": adapter.model, "identity": identity,
                                                               "model_reported": got["model_reported"],
                                                               "version": adapter.version()},
                    same_model=identity == labels[label]["author"]["identity"]))
        stages.append(row)

    summary = reconcile.run(claims, registered_on)
    predictions = []
    for claim in claims:
        claim["hit_rate"] = book.hit_rate(claim["author"]["identity"], claim["question_type"])
        predictions.append(book.make(run, claim, claim["author"], "author", claim["probability"],
                                     claim["state"] == "conflict"))
    for claim in (c for c in claims if c["state"] == "conflict"):
        # 衝突不湊共識：每個別家審查者用自己的機率另外登記同一題。它自己盲寫過同一題的話只算盲寫那筆。
        for review in claim["reviews"]:
            if review["same_model"]:
                continue
            review["hit_rate"] = book.hit_rate(review["reviewer"]["identity"], claim["question_type"])
            predictions.append(book.make(run, claim, review["reviewer"], "reviewer", review["probability"], True))
    seen = set()
    predictions = [p for p in predictions if not (p["question_key"] in seen or seen.add(p["question_key"]))]

    body = {"schema": "relay-claims/v1", "run": run, "claims": claims, "voided": voided}
    # 快照跟著這一輪存：之後 P4 換判斷包，這輪導出的列還是對當時那一版。
    for name, value in (("packet.json", run_packet), ("pin.json", pin), ("claims.json", body),
                        ("predictions.json", predictions)):
        hashes[name] = write_atomic(work / name, jsjson.pretty(value))
    codes_count = {}
    for item in voided:
        for code in item["codes"]:
            codes_count[code] = codes_count.get(code, 0) + 1
    budget = next((a.budget for a in adapters if a.budget is not None), None)
    receipt = {
        "schema": "relay-receipt/v1", "status": "complete" if claims else "failed", "run": run,
        "prompt_version": contract.PROMPT_VERSION, "p4_pin": {"commit": pin["p4_commit"], "bundleId": pin["judgment"]["bundleId"]},
        "packet": {"parent_source_sha": run_packet["parent_source_sha"], "parent_as_of": run_packet["parent_as_of"],
                   "age_days": day_gap(run_packet["parent_as_of"], registered_on),
                   "records": [r["id"] for r in run_packet["records"]], "excluded": _count(excluded)},
        "stages": stages, "claims": len(claims), "voided": codes_count, "reconcile": summary,
        "predictions": len(predictions), "trigger": trigger, "files": hashes, "outcomes_version": book.outcomes_version(),
        "budget": budget.snapshot() if budget is not None else None,
        "due_first": min((c["due_date"] for c in claims), default=None),
        "short_horizon_claims": sum(1 for c in claims if c["metric"] != "manual"
                                    and c["due_date"] <= add_days(registered_on, contract.SHORT_DAYS)),
        "state": "candidate-unverified", "calibration": ledger_mod.CALIBRATION,
    }
    write_atomic(work / "receipt.json", jsjson.pretty(receipt))
    return receipt


def _count(rows):
    out = {}
    for row in rows:
        out[row["reason"]] = out.get(row["reason"], 0) + 1
    return out
