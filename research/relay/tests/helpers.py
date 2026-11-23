"""測試共用：合成資料包（明標 TEST）、假轉接器、假行情。全部離線。"""

import datetime as dt
import json
from pathlib import Path
import sys
import tempfile
import unittest

AREA = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(AREA))

from relaylib import adapters, contract, jsjson, packet, pins  # noqa: E402
from relaylib.budget import Budget  # noqa: E402
from relaylib.common import TAIPEI  # noqa: E402

TODAY = "2026-11-20"
PIN = pins.load()


def at(date=TODAY, hour=20):
    return dt.datetime.combine(dt.date.fromisoformat(date), dt.time(hour, 0), TAIPEI)


def make_packet(records=None, as_of="2026-11-20"):
    sources = [{"id": "TEST/a.json", "path": "TEST/a.json", "sha256": "a" * 64, "bytes": 10},
               {"id": "TEST/b.json", "path": "TEST/b.json", "sha256": "b" * 64, "bytes": 20}]
    records = records if records is not None else [
        {"id": "TEST:company:2330", "kind": "company_research", "as_of": "2026-11-18", "available_on": "2026-11-19",
         "stock_codes": ["2330"], "chain_ids": ["advanced-packaging"], "status": "TEST", "title": "測試公司甲",
         "text": "先進封裝產能到年底仍不會供不應求，毛利率 5.3% 持平。若客戶延後拉貨，營收將下滑。公司沒有揭露客戶名稱。",
         "source_ids": ["TEST/a.json"], "window": None, "next_check": "TEST"},
        {"id": "TEST:chain:advanced-packaging", "kind": "industry_research", "as_of": "2026-11-17",
         "available_on": "2026-11-19", "stock_codes": ["2330", "3711"], "chain_ids": ["advanced-packaging"],
         "status": "TEST", "title": "測試產業", "text": "載板交期由 8 週拉長到 12 週；測試機台仍是瓶頸。",
         "source_ids": ["TEST/b.json"], "window": None, "next_check": "TEST"},
        {"id": "TEST:late", "kind": "industry_research", "as_of": "2026-11-20", "available_on": "2026-11-20",
         "stock_codes": ["2330"], "chain_ids": [], "status": "TEST", "title": "晚到", "text": "這一筆是截止日之後才有的資料。",
         "source_ids": ["TEST/b.json"], "window": None, "next_check": "TEST"},
    ]
    value = {"schema_version": "shared-research/v1", "as_of": as_of, "source_sha": "", "sources": sources,
             "records": records, "gaps": ["TEST gap"]}
    value["source_sha"] = packet.source_sha(value)
    return value


def claim(**over):
    base = {"claim": "先進封裝短期偏強", "stance": "bull", "stock_code": "2330", "metric": "close_return_pct", "op": ">=",
            "threshold": 1.0, "due_date": "2026-11-26", "condition": "一週內收盤漲 1% 以上", "probability": 0.6,
            "direction_id": 10, "map_field": "缺", "map_effect": "supports",
            "citations": [{"record": "R02", "quote": "載板交期由 8 週拉長到 12 週"}]}
    base.update(over)
    return base


def bear(**over):
    return claim(**dict({"claim": "先進封裝短期偏弱", "stance": "bear", "op": "<=", "threshold": -1.0, "probability": 0.7,
                         "condition": "一週內收盤跌 1% 以上", "map_effect": "weakens",
                         "citations": [{"record": "R01", "quote": "若客戶延後拉貨，營收將下滑。"}]}, **over))


class FakeAdapter(adapters.Adapter):
    """固定回覆的假模型。propose／review 可以是 dict、例外代碼字串或函式。"""

    kind = "fake"

    def __init__(self, name, propose=None, review=None, model=None, budget=None, offline=None):
        super().__init__(name, {"type": "fake", "name": name, "enabled": True, "model": model or name}, budget)
        self.replies = {"propose": propose, "review": review}
        self.offline, self.prompts = offline, []

    def probe(self):
        return self.offline

    def ask(self, system, prompt, schema):
        kind = "propose" if schema is contract.PROPOSE_SCHEMA else "review"
        self.prompts.append((kind, prompt))
        reply = self.replies[kind]
        if callable(reply):
            reply = reply(prompt)
        if isinstance(reply, str):
            raise contract.RelayError(reply)
        return adapters.result("ok", payload=reply, raw_sha256="0" * 64, raw_bytes=1, model_reported=self.model)


def labels_in(prompt):
    body = prompt.split("\n<CLAIMS>\n")[1].split("\n</CLAIMS>")[0]
    return [json.loads(line) for line in body.splitlines()]


def reviewer(verdict="agree", logic="holds", probability=0.6, reason="TEST"):
    def reply(prompt):
        return {"reviews": [{"claim": item["claim"], "logic": logic, "verdict": verdict, "probability": probability,
                             "reason": reason} for item in labels_in(prompt)]}
    return reply


class FakePrices:
    name = "fake"

    def __init__(self, rows, actions=()):
        self.rows, self.actions = rows, actions

    def series(self, code, start, end):
        rows = {d: c for d, c in self.rows.get(code, {}).items() if start <= d <= end}
        actions = None if self.actions is None else [d for c, d in self.actions if c == code]
        return {"rows": rows, "actions": actions, "source": "fake", "fingerprint": jsjson.fingerprint(rows)}


CONFIG = {"schema": "relay-config/v1", "packet": {"max_records": 8, "max_chars": 4000}, "review_roles": ["bear", "bull"],
          "daily_calls": {"per_adapter": 6, "total": 16}, "adapters": []}


class StateCase(unittest.TestCase):
    def setUp(self):
        holder = tempfile.TemporaryDirectory()
        self.addCleanup(holder.cleanup)
        self.state = Path(holder.name) / "state"

    def budget(self, per=6, total=16, date=TODAY):
        return Budget(self.state, date, per, total)
