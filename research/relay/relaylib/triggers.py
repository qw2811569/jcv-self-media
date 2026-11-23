"""觸發判斷：每日一輪、單日大漲跌、重大新聞關鍵字。只判斷與列出影響範圍，不排程、不叫模型。

新聞與行情都是不可信輸入，只拿來比對字串與算漲跌；文字內容不會被執行，也不會進提示詞的指令區。
"""

from __future__ import annotations

import datetime as dt
from fractions import Fraction

from . import jsjson, pins
from .common import TW_CODE, RelayError, clean_text, is_iso_date, locked, safe_dir, write_atomic
from .prices import BENCHMARK, _close


def _series(rows):
    out = {}
    for row in rows:
        if not isinstance(row, dict):
            continue
        close, date = _close(row.get("close", row.get("Close"))), str(row.get("date"))[:10]
        if close and is_iso_date(date) and row.get("stock_id"):
            out.setdefault(str(row["stock_id"]), {})[date] = close
    return out


def affected(entities, config, pin, parent=None):
    """從代號或公司名推出受影響方向、代表股與資料包要挑的代號。"""
    by_code = pins.codes(pin)
    links = {row["entity"]: row for row in config.get("entities", [])}
    directions, codes, chains, basis = set(), set(), set(), []
    for entity in entities:
        if entity == BENCHMARK:
            # 大盤事件沒有特定方向：不從資料包找提到大盤的紀錄，否則會帶出一大串不相干的股票。
            basis.append({"entity": entity, "via": "market_wide"})
            continue
        if entity in by_code:
            directions.update(by_code[entity])
            codes.add(entity)
            basis.append({"entity": entity, "via": "map_pool"})
        row = links.get(entity)
        if row:
            directions.update(row.get("directions", []))
            chains.update(row.get("chains", []))
            basis.append({"entity": entity, "via": "configured_link"})
        # 資料包裡提到這家公司的紀錄，也一併帶出它們的代號。
        aliases = [entity] + (row or {}).get("aliases", [])
        for record in (parent or {}).get("records", []):
            # 只看公司與產業研究；選股結果、教訓會列一長串代號，不代表跟事件有關。
            if record["kind"] in ("company_research", "industry_research") and any(mentions(alias, record["text"] + " " + str(record.get("title") or "")) for alias in aliases):
                codes.update(str(c) for c in record["stock_codes"] if TW_CODE.match(str(c)))
                chains.update(str(c) for c in record["chain_ids"])
                basis.append({"entity": entity, "via": "packet:" + record["id"]})
    for code in list(codes):
        directions.update(by_code.get(code, []))
    table = {d["id"]: d for d in pin["directions"]}
    picked = [{"id": i, "direction": table[i]["direction"], "representative": table[i]["representative"]}
              for i in sorted(directions) if i in table]
    codes.update(d["representative"]["code"] for d in picked)
    return {"directions": picked, "codes": sorted(codes), "chains": sorted(chains), "basis": basis}


def daily_scope(date, config, pin, parent=None):
    """每日一輪：沒有事件時按日期輪著看幾個方向；資料包沒有料的方向跳過，不空轉。"""
    kinds = ("company_research", "industry_research")
    have = {str(c) for r in (parent or {}).get("records", []) if r["kind"] in kinds for c in r["stock_codes"]}
    pools = {d["id"]: {d["representative"]["code"], *d["members"], *[c["code"] for c in d["pool"]]} for d in pin["directions"]}
    usable = [d for d in pin["directions"] if parent is None or pools[d["id"]] & have]
    size = min(int(config.get("daily_directions", 3)), len(usable))
    start = dt.date.fromisoformat(date).toordinal() * size
    picked = [usable[(start + i) % len(usable)] for i in range(size)]
    codes = set().union(*[pools[d["id"]] for d in picked]) if picked else set()
    return {"directions": [{"id": d["id"], "direction": d["direction"], "representative": d["representative"]} for d in picked],
            "codes": sorted(codes), "chains": [], "basis": [{"entity": None, "via": "daily_rotation"}]}


def mentions(alias, text):
    """英文別名要整字；中文直接比對子字串；純數字代號前後不能還是數字。"""
    low, needle = text.lower(), alias.lower()
    if not needle:
        return False
    at = low.find(needle)
    while at != -1:
        before, after = low[at - 1:at], low[at + len(needle):at + len(needle) + 1]
        if not needle.isascii() or not any(ch.isascii() and ch.isalnum() for ch in (before, after) if ch):
            return True
        at = low.find(needle, at + 1)
    return False


def price_events(rows, config, date):
    """指定日相對前一個有值日的漲跌，超過門檻就成事件。"""
    out = []
    for code, series in sorted(_series(rows).items()):
        days = sorted(d for d in series if d <= date)
        if len(days) < 2 or days[-1] != date:
            continue
        change = (Fraction(series[days[-1]]) / Fraction(series[days[-2]]) - 1) * 100
        limits = config["price_move_pct"]
        limit = limits["index"] if code == BENCHMARK else limits["tw"] if TW_CODE.match(code) else limits["us"]
        if abs(change) >= Fraction(str(limit)):
            out.append({"kind": "price_move", "entity": code, "date": date, "change_pct": round(float(change), 2),
                        "from": {days[-2]: series[days[-2]]}, "to": {days[-1]: series[days[-1]]}, "limit_pct": limit})
    return out


def news_events(rows, config, date):
    out, seen = [], set()
    for row in rows:
        if not isinstance(row, dict) or str(row.get("published_at"))[:10] != date:
            continue
        try:
            title = clean_text(row.get("title"), 500)
        except RelayError:
            continue
        hits = [word for word in config["news_keywords"] if word.lower() in title.lower()]
        if not hits:
            continue
        found = [e["entity"] for e in config.get("entities", [])
                 if any(mentions(alias, title) for alias in [e["entity"]] + e.get("aliases", []))]
        key = (tuple(sorted(hits)), tuple(found))
        if key in seen:
            continue
        seen.add(key)
        out.append({"kind": "news_keyword", "entity": found[0] if len(found) == 1 else None, "entities": found, "date": date,
                    "keywords": hits, "title": title, "source": str(row.get("source") or "")[:120]})
    return out


def validate_config(config):
    ok = (isinstance(config.get("price_move_pct"), dict) and isinstance(config.get("news_keywords"), list)
          and all(isinstance(config["price_move_pct"].get(k), (int, float)) and config["price_move_pct"][k] > 0
                  for k in ("tw", "us", "index"))
          and all(isinstance(w, str) and len(w) >= 2 for w in config["news_keywords"]))
    if not ok:
        raise RelayError("trigger_config")
    return config


def decide(config, pin, date, price_rows=(), news_rows=(), parent=None, state_dir=None, commit=False):
    """回一份決定；commit=True 才把事件記成已觸發。同一天同一事件只觸發一次。"""
    validate_config(config)
    if not is_iso_date(date):
        raise RelayError("trigger_date")
    events = price_events(price_rows, config, date) + news_events(news_rows, config, date)
    for event in events:
        # 指紋只看「哪天、哪家、什麼事」，改標題或價格小數不會變成新事件。
        event["event_id"] = "E-" + jsjson.fingerprint([event["kind"], date, event.get("entities") or event["entity"],
                                                       event.get("keywords")])[:16]
    directory = safe_dir(safe_dir(state_dir) / "triggers") if state_dir else None

    def work():
        path = directory / "fired.json" if directory else None
        fired = jsjson.loads(path.read_bytes()) if path and path.exists() else {"daily": [], "events": {}}
        fresh = [e for e in events if e["event_id"] not in fired["events"]]
        daily = date not in fired["daily"]
        entities = sorted({x for e in fresh for x in (e.get("entities") or [e["entity"]]) if x})
        scope = affected(entities, config, pin, parent) if fresh else (
            daily_scope(date, config, pin, parent) if daily else affected([], config, pin))
        mapped = [e for e in fresh if (e.get("entities") or [e["entity"]])[0:1] != [None] and (e.get("entities") or e["entity"])]
        decision = {
            "schema": "relay-trigger/v1", "date": date, "fire": bool(fresh) or daily,
            "kind": "event" if fresh else "daily" if daily else "none",
            "events": fresh, "already_fired": sorted(e["event_id"] for e in events if e not in fresh),
            # 有關鍵字但對不到公司的，列出來給人看，不猜是誰。
            "unmapped_events": sorted(e["event_id"] for e in fresh if e not in mapped),
            "directions": scope["directions"], "codes": scope["codes"] or None, "chains": scope["chains"] or None,
            "basis": scope["basis"],
        }
        decision["fingerprint"] = jsjson.fingerprint([date, decision["kind"], [e["event_id"] for e in fresh],
                                                      decision["codes"], decision["chains"]])
        if commit and path and decision["fire"]:
            fired["events"].update({e["event_id"]: date for e in fresh})
            if daily:
                fired["daily"].append(date)
            write_atomic(path, jsjson.pretty(fired))
        return decision

    if directory is None:
        return work()
    with locked(directory, "fired"):
        return work()
