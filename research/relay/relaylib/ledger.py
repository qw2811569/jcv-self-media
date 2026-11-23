"""預測登記簿：只增、有雜湊鏈；到期用行情判對錯、算 Brier、給命中率。

這本登記簿是執行期資料，不是 `research/forecasts/registry`（那邊要當日封存進 main 才算校準樣本），
所以所有統計都帶 `not-formally-sealed`；樣本不足時只給分母，不給「勝率」。
"""

from __future__ import annotations

import datetime as dt
from fractions import Fraction
from pathlib import Path

from . import jsjson, prices as price_mod
from .common import RelayError, add_days, day_gap, is_iso_date, locked, parse_time, safe_dir, sha256, write_atomic
from .contract import condition_text, question_type

CALIBRATION = "not-formally-sealed"
ENOUGH = 20
CLOSE_TIME = dt.time(15, 0)
JUMP = Fraction(105, 1000)


class ChainFile:
    """一行一筆、每行帶前一行指紋；另存 HEAD（筆數與最後指紋）抓尾端被截。"""

    def __init__(self, directory, name):
        self.dir = safe_dir(directory)
        self.name = name
        self.path = self.dir / (name + ".jsonl")
        self.head = self.dir / (name + ".head.json")

    def read(self):
        if not self.path.exists() and not self.head.exists():
            return [], ""
        if not self.head.exists() and self.path.exists():
            # 第一筆剛寫完就當掉：視同 HEAD 停在 0。
            head = {"count": 0, "sha": ""}
        else:
            head = None
        try:
            head = head or jsjson.loads(self.head.read_bytes())
            lines = self.path.read_bytes().decode("utf-8").splitlines()
            prev, bodies, shas = "", [], [""]
            for line in lines:
                row = jsjson.loads(line)
                if row["prev"] != prev or row["sha"] != sha256(prev + jsjson.canonical(row["body"])):
                    raise RelayError("ledger_tampered")
                prev = row["sha"]
                bodies.append(row["body"])
                shas.append(prev)
        except (OSError, KeyError, TypeError, UnicodeDecodeError):
            raise RelayError("ledger_tampered") from None
        # HEAD 可以落後（寫完內容、還沒寫 HEAD 就當掉），但它指的那一行必須對得上；行數變少就是被截。
        count = head.get("count") if isinstance(head, dict) else None
        if type(count) is not int or not 0 <= count < len(shas) or head.get("sha") != shas[count]:
            raise RelayError("ledger_tampered")
        return bodies, prev

    def append(self, bodies, key):
        """只加沒出現過的；回新增筆數。呼叫端要先拿鎖。"""
        old, prev = self.read()
        known = {row[key] for row in old}
        added, lines = [], []
        for body in bodies:
            if body[key] in known:
                continue
            known.add(body[key])
            digest = sha256(prev + jsjson.canonical(body))
            lines.append(jsjson.canonical({"prev": prev, "sha": digest, "body": body}))
            prev = digest
            added.append(body)
        if added:
            before = self.path.read_bytes() if self.path.exists() else b""
            write_atomic(self.path, before + ("\n".join(lines) + "\n").encode("utf-8"))
            write_atomic(self.head, jsjson.canonical({"count": len(old) + len(added), "sha": prev}))
        return added


def base_date(registered_at):
    """登記當下已知的最後收盤日：收盤（15:00）後用當天，之前用前一天。"""
    day = registered_at.date()
    return (day if registered_at.time() >= CLOSE_TIME else day - dt.timedelta(days=1)).isoformat()


class Ledger:
    def __init__(self, state_dir):
        self.dir = safe_dir(safe_dir(state_dir) / "ledger")
        self.predictions = ChainFile(self.dir, "predictions")
        self.outcomes = ChainFile(self.dir, "outcomes")

    def make(self, run, claim, forecaster, role, probability, conflict):
        registered = parse_time(run["registered_at"])
        body = {
            "schema": "relay-prediction/v1",
            "run_id": run["run_id"],
            "mode": run["mode"],
            "role": role,
            "forecaster": forecaster,
            "claim_id": claim["claim_id"],
            "question": condition_text(claim),
            "question_type": question_type(claim, registered.date().isoformat()),
            "stock_code": claim["stock_code"],
            "metric": claim["metric"],
            "op": claim["op"],
            "threshold": claim["threshold"],
            "probability": probability,
            "registered_at": registered.isoformat(),
            "base_date": base_date(registered),
            "due_date": claim["due_date"],
            "evidence": sorted({c["record_id"] for c in claim["citations"]}),
            "packet_source_sha": run["packet_source_sha"],
            "conflict": bool(conflict),
            "calibration": CALIBRATION,
        }
        body["prediction_id"] = "P-" + jsjson.fingerprint(
            [body["run_id"], forecaster["adapter"], forecaster["identity"], role, body["claim_id"]])[:24]
        return body

    def register(self, bodies):
        for body in bodies:
            if not body["base_date"] < body["due_date"] or not is_iso_date(body["due_date"]):
                raise RelayError("prediction_dates")
        with locked(self.dir, "ledger"):
            return self.predictions.append(bodies, "prediction_id")

    def read(self):
        with locked(self.dir, "ledger"):
            return self.predictions.read()[0], self.outcomes.read()[0]

    def resolve(self, source, now):
        """判到期題。缺價、缺日曆就留待補；除權息或異常跳動轉人工；只有看得到到期日行情才判。"""
        predictions, outcomes = self.read()
        done = {row["prediction_id"] for row in outcomes}
        new, pending = [], {}
        for body in predictions:
            if body["prediction_id"] in done:
                continue
            verdict = judge(body, source, now)
            if verdict["status"] == "pending":
                pending[verdict["reason"]] = pending.get(verdict["reason"], 0) + 1
            else:
                new.append(dict(verdict, prediction_id=body["prediction_id"], resolved_at=now.isoformat()))
        with locked(self.dir, "ledger"):
            added = self.outcomes.append(new, "prediction_id")
        return {"resolved": sum(1 for r in added if r["status"] == "resolved"),
                "manual_review": sum(1 for r in added if r["status"] == "manual_review"), "pending": pending}

    def scoreboard(self, mode="live"):
        predictions, outcomes = self.read()
        result = {row["prediction_id"]: row for row in outcomes}
        table = {}
        for body in predictions:
            if body["mode"] != mode:
                continue
            for kind in (body["question_type"], "ALL"):
                row = table.setdefault((body["forecaster"]["identity"], kind), blank())
                row["registered"] += 1
                got = result.get(body["prediction_id"])
                if got is None:
                    row["manual" if body["metric"] == "manual" else "pending"] += 1
                elif got["status"] != "resolved":
                    row["manual_review"] += 1
                else:
                    row["n"] += 1
                    row["brier_sum"] += (Fraction(str(body["probability"])) - got["outcome"]) ** 2
                    if body["probability"] == 0.5:
                        row["no_call"] += 1
                    elif (body["probability"] > 0.5) == (got["outcome"] == 1):
                        row["hits"] += 1
        return {"mode": mode, "calibration": CALIBRATION,
                "rows": [dict({"identity": key[0], "question_type": key[1]}, **finish(row))
                         for key, row in sorted(table.items())]}

    def hit_rate(self, identity, kind, mode="live"):
        for row in self.scoreboard(mode)["rows"]:
            if row["identity"] == identity and row["question_type"] == kind:
                return dict(row, mode=mode)
        return dict({"identity": identity, "question_type": kind, "mode": mode}, **finish(blank()))


def blank():
    return {"registered": 0, "n": 0, "hits": 0, "no_call": 0, "brier_sum": Fraction(0), "pending": 0, "manual": 0,
            "manual_review": 0}


def finish(row):
    n, called = row["n"], row["n"] - row["no_call"]
    return {"registered": row["registered"], "n": n, "hits": row["hits"], "no_call": row["no_call"],
            "pending": row["pending"], "manual": row["manual"], "manual_review": row["manual_review"],
            "hit_rate": round(row["hits"] / called, 4) if called else None,
            "brier": round(float(row["brier_sum"] / n), 6) if n else None,
            "note": ("無樣本" if not n else "樣本不足（%d 題），不可當勝率" % n if n < ENOUGH else "未正式封存，僅供描述")}


def judge(body, source, now):
    if body["metric"] == "manual":
        return {"status": "pending", "reason": "manual_question"}
    due, code = body["due_date"], body["stock_code"]
    if now.date().isoformat() < due or (now.date().isoformat() == due and now.time() < CLOSE_TIME):
        return {"status": "pending", "reason": "not_due"}
    start, end = add_days(body["base_date"], -14), min(add_days(due, 14), now.date().isoformat())
    try:
        stock = source.series(code, start, end)
        market = source.series(price_mod.BENCHMARK, start, end)
    except RelayError as error:
        return {"status": "pending", "reason": error.code}
    calendar = sorted(market["rows"])
    if not calendar or calendar[-1] < due:
        return {"status": "pending", "reason": "calendar_not_covering"}
    bases = [d for d in calendar if d <= body["base_date"]]
    sessions = [d for d in calendar if bases and bases[-1] < d <= due]
    if not bases:
        return {"status": "pending", "reason": "base_session_missing"}

    def manual(reason):
        return {"status": "manual_review", "reason": reason, "outcome": None}

    if not sessions:
        return manual("no_session_in_window")
    first, last = bases[-1], sessions[-1]
    if first not in stock["rows"] or last not in stock["rows"]:
        if day_gap(due, now.date().isoformat()) < 10:
            return {"status": "pending", "reason": "price_missing"}
        return manual("price_missing")
    if stock["actions"] is None:
        return manual("corporate_action_unknown")
    if any(first < day <= last for day in stock["actions"]):
        return manual("corporate_action")
    closes = [Fraction(stock["rows"][d]) for d in [first] + sessions if d in stock["rows"]]
    if any(abs(b / a - 1) > JUMP for a, b in zip(closes, closes[1:])):
        # 台股單日漲跌幅上限 10%；超過就多半是減資、分割或新上市，不自動判。
        return manual("abnormal_jump")
    change = (closes[-1] / closes[0] - 1) * 100
    index = (Fraction(market["rows"][last]) / Fraction(market["rows"][first]) - 1) * 100
    value = {"close_return_pct": change, "excess_return_pct": change - index, "close_price": closes[-1]}[body["metric"]]
    threshold = Fraction(str(body["threshold"]))
    outcome = int(value >= threshold if body["op"] == ">=" else value <= threshold)
    return {"status": "resolved", "reason": "price", "outcome": outcome, "observed": round(float(value), 6),
            "brier": round(float((Fraction(str(body["probability"])) - outcome) ** 2), 6),
            "base_session": first, "due_session": last,
            "closes": {first: stock["rows"][first], last: stock["rows"][last]},
            "price_source": {"name": stock["source"], "stock": stock["fingerprint"], "market": market["fingerprint"]}}
