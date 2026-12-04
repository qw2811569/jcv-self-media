"""預測登記簿：只增、有雜湊鏈；到期用行情判對錯、算 Brier、給命中率。

這本登記簿是執行期資料，不是 `research/forecasts/registry`（那邊要當日封存進 main 才算校準樣本），
所以所有統計都帶 `not-formally-sealed`；樣本不足時只給分母，不給「勝率」。

能抓到：改一行、刪尾、刪 HEAD、整本刪掉（跟每輪收據對）。抓不到：有寫檔權限的人把整條鏈與收據一起重算。
"""

from __future__ import annotations

import datetime as dt
from fractions import Fraction

from . import jsjson, prices as price_mod, runs
from .common import RelayError, add_days, day_gap, is_iso_date, locked, parse_time, safe_dir, sha256, write_atomic
from .contract import condition_text, question_type, subject

CALIBRATION = "not-formally-sealed"
ENOUGH = 20
CLOSE_TIME = dt.time(15, 0)
JUMP = Fraction(105, 1000)


class ChainFile:
    """一行一筆、每行帶前一行指紋；HEAD 記筆數與最後指紋。

    寫的順序是：HEAD 先記「下一版打算長怎樣」→ 寫內容 → HEAD 改成新版。任何時候當掉，
    內容只會等於舊版或打算的新版；等於別的（少行、多行、改字、HEAD 不見）就是被動過。
    """

    def __init__(self, directory, name):
        self.dir = safe_dir(directory)
        self.name = name
        self.path = self.dir / (name + ".jsonl")
        self.head = self.dir / (name + ".head.json")

    def read(self):
        if not self.path.exists() and not self.head.exists():
            return [], ""
        try:
            head = jsjson.loads(self.head.read_bytes())
            raw = self.path.read_bytes().decode("utf-8") if self.path.exists() else ""
            prev, bodies = "", []
            # 只認 \n：splitlines 會在 U+2028 之類的字上切行，原文含那種字就會把帳讀壞。
            for line in raw.split("\n")[:-1] if raw else []:
                row = jsjson.loads(line)
                if row["prev"] != prev or row["sha"] != sha256(prev + jsjson.canonical(row["body"])):
                    raise RelayError("ledger_tampered")
                prev = row["sha"]
                bodies.append(row["body"])
            if raw and not raw.endswith("\n"):
                raise RelayError("ledger_tampered")
            now = {"count": len(bodies), "sha": prev}
            if now not in ({"count": head["count"], "sha": head["sha"]}, head.get("next")):
                raise RelayError("ledger_tampered")
        except (OSError, KeyError, TypeError, AttributeError, UnicodeDecodeError, RelayError):
            raise RelayError("ledger_tampered", self.name) from None
        return bodies, prev

    def history(self):
        """每一個筆數對應的指紋；拿來判斷這本帳是不是某個舊版本的延續。"""
        shas = [""]
        for body in self.read()[0]:
            shas.append(sha256(shas[-1] + jsjson.canonical(body)))
        return shas

    def version(self):
        bodies, sha = self.read()
        return {"count": len(bodies), "sha": sha}

    def append(self, bodies, key):
        """只加沒出現過的；回新增的列。呼叫端要先拿鎖。"""
        old, prev = self.read()
        known = {row[key] for row in old}
        start, added, lines = prev, [], []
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
            after = {"count": len(old) + len(added), "sha": prev}
            write_atomic(self.head, jsjson.canonical({"count": len(old), "sha": start, "next": after}))
            write_atomic(self.path, before + ("\n".join(lines) + "\n").encode("utf-8"))
            write_atomic(self.head, jsjson.canonical(after))
        elif old and jsjson.loads(self.head.read_bytes()) != {"count": len(old), "sha": prev}:
            write_atomic(self.head, jsjson.canonical({"count": len(old), "sha": prev}))  # 上次當在最後一步，補完
        return added


def question_key(body):
    """同一個模型、同一天、同一題只計一次；作者那筆先登記，審查的那筆就不再進帳。"""
    return jsjson.fingerprint([body["mode"], body["forecaster"]["identity"], body["question"], body["registered_at"][:10]])[:24]


class Ledger:
    def __init__(self, state_dir):
        self.state = safe_dir(state_dir)
        self.dir = safe_dir(self.state / "ledger")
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
            # 沒說在講誰的題目不跟別人共用：加上出題的模型，審查者登記的是他審的那一題。
            # 不用主張編號：編號每輪都變，同一個模型同日重跑同一句會重複計分。
            "question": condition_text(claim) + ("" if subject(claim) else "（%s）" % claim["author"]["identity"]),
            "question_type": question_type(claim, registered.date().isoformat()),
            "stock_code": claim["stock_code"],
            "metric": claim["metric"],
            "op": claim["op"],
            "threshold": claim["threshold"],
            "probability": probability,
            "registered_at": registered.isoformat(),
            # 起點一律是登記當日（含）的最後收盤。不用前一日：當天盤中登記時模型可能已看到當天大跌，
            # 用前一日當起點等於把已經發生的跌幅送給它當命中。
            "base_date": registered.date().isoformat(),
            "due_date": claim["due_date"],
            "evidence": sorted({c["record_id"] for c in claim["citations"]}),
            "packet_source_sha": run["packet_source_sha"],
            "conflict": bool(conflict),
            "calibration": CALIBRATION,
        }
        body["question_key"] = question_key(body)
        body["prediction_id"] = "P-" + jsjson.fingerprint(
            [body["run_id"], forecaster["adapter"], forecaster["identity"], role, body["claim_id"]])[:24]
        return body

    def register(self, bodies):
        for body in bodies:
            if not body["base_date"] < body["due_date"] or not is_iso_date(body["due_date"]):
                raise RelayError("prediction_dates")
            if body["question_key"] != question_key(body):
                raise RelayError("prediction_key")
        with locked(self.dir, "ledger"):
            return self.predictions.append(bodies, "question_key")

    def read(self):
        """回 (預測, 每題最新結果)。"""
        with locked(self.dir, "ledger"):
            predictions, outcomes = self.predictions.read()[0], self.outcomes.read()[0]
        return predictions, {row["prediction_id"]: row for row in outcomes}

    def check_runs(self):
        """帳和每輪收據兩邊對：收據裡的題都要在帳上；帳上每一列都要在它那輪裡一字不差，而且是同題最早的那筆；
        結果帳要是每輪當時那一版的延續。"""
        with locked(self.dir, "ledger"):
            rows = self.predictions.read()[0]
            by_key, history, known = {body["question_key"]: body for body in rows}, self.outcomes.history(), {}
            if len(by_key) != len(rows):
                raise RelayError("ledger_duplicate_question")  # 同題兩列會重複計分
            for run_id in runs.ids(self.state):
                receipt, files = runs.load(self.state, run_id)
                for body in files["predictions.json"][0]:
                    kept = by_key.get(body["question_key"])
                    if kept is None:
                        raise RelayError("ledger_missing_run", run_id)
                    if kept["registered_at"] > body["registered_at"]:
                        raise RelayError("ledger_differs_from_run", run_id)
                    known[(run_id, body["prediction_id"])] = body
                head = receipt.get("outcomes_version")
                if not isinstance(head, dict):
                    raise RelayError("receipt_old_format", run_id)
                if not 0 <= head["count"] < len(history) or history[head["count"]] != head["sha"]:
                    raise RelayError("outcomes_truncated", run_id)
            for body in rows:
                if known.get((body["run_id"], body["prediction_id"])) != body:
                    raise RelayError("ledger_differs_from_run", body["run_id"])

    def outcomes_version(self):
        with locked(self.dir, "ledger"):
            return self.outcomes.version()

    def _record(self, rows):
        """呼叫端給 prediction_id 與 status；編號連續，已判定的不准再改。"""
        with locked(self.dir, "ledger"):
            old = self.outcomes.read()[0]
            latest, fresh = {row["prediction_id"]: row for row in old}, []
            for row in rows:
                before = latest.get(row["prediction_id"])
                if before is not None and (before["status"] != "manual_review" or row["status"] == "manual_review"):
                    continue
                latest[row["prediction_id"]] = row
                fresh.append(dict(row, outcome_id="O-%06d" % (len(old) + len(fresh) + 1)))
            return self.outcomes.append(fresh, "outcome_id")

    def resolve(self, source, now):
        """判到期題。缺價、缺日曆、沒查過除權息就留待補；有除權息或異常跳動轉人工。"""
        predictions, outcomes = self.read()
        new, pending, retry_after = [], {}, None
        for body in predictions:
            if body["prediction_id"] in outcomes:
                continue
            verdict = judge(body, source, now)
            if verdict["status"] == "pending":
                pending[verdict["reason"]] = pending.get(verdict["reason"], 0) + 1
                retry_after = verdict.get("retry_after") or retry_after
            else:
                new.append(dict(verdict, prediction_id=body["prediction_id"], resolved_at=now.isoformat(), by="program"))
        if retry_after:
            # FinMind 維護窗：整批暫緩，連同批已判好的題也不登錄，避免留下半批 ledger；
            # 07:00（台北）後重跑會重新判同一批。
            return {"resolved": 0, "manual_review": 0, "pending": pending, "not_recorded": len(new),
                    "status": "deferred", "reason": "finmind_maintenance", "retry_after": retry_after,
                    "message": "FinMind 維護中（每週日 00:00–07:00 台北），" + retry_after + " 後再跑；本批未登錄"}
        added = self._record(new)
        out = {"resolved": sum(1 for r in added if r["status"] == "resolved"),
               "manual_review": sum(1 for r in added if r["status"] == "manual_review"), "pending": pending}
        return out

    def adjudicate(self, prediction_id, outcome, reason, by, now):
        """人工判定：只收人工題與轉人工的題；outcome 是 0、1 或 None（判不了，作廢）。"""
        predictions, outcomes = self.read()
        body = {row["prediction_id"]: row for row in predictions}.get(prediction_id)
        before = outcomes.get(prediction_id)
        if body is None or outcome not in (0, 1, None) or not str(reason).strip() or not str(by).strip():
            raise RelayError("adjudicate_arguments")
        if now.date().isoformat() < body["due_date"]:
            raise RelayError("not_due")
        # 人工題、轉人工的題，以及到期超過十天還判不了（例如行情源一直缺那天）的題。
        stuck = before is None and (body["metric"] == "manual" or day_gap(body["due_date"], now.date().isoformat()) >= 10)
        if not stuck and not (before is not None and before["status"] == "manual_review"):
            raise RelayError("adjudicate_not_allowed")
        row = {"prediction_id": prediction_id, "status": "void" if outcome is None else "resolved", "reason": "human",
               "outcome": outcome, "note": str(reason)[:400], "by": str(by)[:60], "resolved_at": now.isoformat()}
        if outcome is not None:
            row["brier"] = brier(body, outcome)
        if not self._record([row]):
            raise RelayError("adjudicate_not_allowed")
        return row

    def scoreboard(self, mode="live"):
        predictions, outcomes = self.read()
        table = {}
        for body in predictions:
            if body["mode"] != mode:
                continue
            for kind in (body["question_type"], "ALL"):
                row = table.setdefault((body["forecaster"]["identity"], kind), blank())
                row["registered"] += 1
                got = outcomes.get(body["prediction_id"])
                if got is None:
                    row["manual" if body["metric"] == "manual" else "pending"] += 1
                elif got["status"] != "resolved":
                    row[got["status"]] += 1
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
            "manual_review": 0, "void": 0}


def finish(row):
    n, called = row["n"], row["n"] - row["no_call"]
    return {"registered": row["registered"], "n": n, "hits": row["hits"], "no_call": row["no_call"],
            "pending": row["pending"], "manual": row["manual"], "manual_review": row["manual_review"], "void": row["void"],
            "hit_rate": round(row["hits"] / called, 4) if called else None,
            "brier": round(float(row["brier_sum"] / n), 6) if n else None,
            "note": ("無樣本" if not n else "樣本不足（%d 題），不可當勝率" % n if n < ENOUGH else "未正式封存，僅供描述")}


def brier(body, outcome):
    return round(float((Fraction(str(body["probability"])) - outcome) ** 2), 6)


def judge(body, source, now):
    def pending(reason):
        return {"status": "pending", "reason": reason}

    def manual(reason):
        return {"status": "manual_review", "reason": reason, "outcome": None}

    if body["metric"] == "manual":
        return pending("manual_question")
    due, code, today = body["due_date"], body["stock_code"], now.date().isoformat()
    if today < due or (today == due and now.time() < CLOSE_TIME):
        return pending("not_due")
    start, end = add_days(body["base_date"], -14), min(add_days(due, 14), today)
    try:
        stock = source.series(code, start, end)
        market = source.series(price_mod.BENCHMARK, start, end)
    except RelayError as error:
        if error.code == "finmind_maintenance":
            return dict(pending(error.code), retry_after=error.retry_after)
        return pending(error.code)
    calendar = sorted(market["rows"])
    if not calendar or calendar[-1] < due:
        return pending("calendar_not_covering")
    bases = [d for d in calendar if d <= body["base_date"]]
    if not bases:
        return pending("base_session_missing")
    if any(bases[-1] < d <= body["base_date"] for d in stock["rows"]):
        # 個股在起點之後、登記日之前有價，大盤卻沒有：大盤缺日，不能把起點往前挪。
        return pending("base_session_missing")
    sessions = [d for d in calendar if bases[-1] < d <= due]
    if any((sessions or bases)[-1] < d <= due for d in stock["rows"]):
        return pending("market_session_missing")  # 同理：大盤缺到期日，不能拿前一天判
    if not sessions:
        return manual("no_session_in_window")
    first, last = bases[-1], sessions[-1]
    if first not in stock["rows"] or last not in stock["rows"]:
        return pending("price_missing") if day_gap(due, today) < 10 else manual("price_missing")
    if stock["actions"] is None:
        # 沒查過除權息：補到資料就能判，不寫死。
        return pending("corporate_action_unknown")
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
            "brier": brier(body, outcome), "base_session": first, "due_session": last,
            "closes": {first: stock["rows"][first], last: stock["rows"][last]},
            "price_source": {"name": stock["source"], "stock": stock["fingerprint"], "market": market["fingerprint"]}}
