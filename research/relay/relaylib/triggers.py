"""觸發判斷：每日一輪、單日大漲跌、重大新聞關鍵字。只判斷與列出影響範圍，不排程、不叫模型。

新聞與行情都是不可信輸入，只拿來比對字串與算漲跌；文字內容不會被執行，也不會進提示詞的指令區。
判斷本身不寫檔；該輪真的跑成功才由 `commit` 記成已觸發，所以中途失敗不會漏掉事件。
"""

from __future__ import annotations

import datetime as dt
from fractions import Fraction

from . import citations, jsjson, pins
from .common import TW_CODE, RelayError, add_days, clean_text, is_iso_date, locked, parse_time, safe_dir, write_atomic
from .packet import is_relay_record
from .prices import BENCHMARK, _close

KINDS = ("company_research", "industry_research")
NEWS_LAG_DAYS = 1  # 昨天最後一次檢查之後才出的新聞，今天還要看得到；靠事件編號去重
# 美股收盤在台北隔天清晨，週末、假日也沒有新行情：最後交易日在幾天內都算「還沒處理的最新行情」，靠事件編號去重。
LAG_DAYS = 4


def _series(rows):
    out = {}
    for row in rows:
        if not isinstance(row, dict):
            continue
        close, date = _close(row.get("close", row.get("Close"))), str(row.get("date"))[:10]
        if close and is_iso_date(date) and row.get("stock_id"):
            out.setdefault(str(row["stock_id"]), {})[date] = close
    return out


def research_records(parent, max_chars=None):
    """只看公司與產業研究；選股結果會列一長串代號，中繼自己的候選不能當線索；塞不進小包、切不出可引句子的不算有料。"""
    return [r for r in (parent or {}).get("records", []) if r["kind"] in KINDS and not is_relay_record(r)
            and (max_chars is None or len(r["text"]) + len(str(r.get("title") or "")) <= max_chars)
            and citations.sentences(r["text"])]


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
        for record in research_records(parent):
            if any(mentions(alias, record["text"] + " " + str(record.get("title") or "")) for alias in aliases):
                codes.update(str(c) for c in record["stock_codes"] if TW_CODE.match(str(c)))
                chains.update(str(c) for c in record["chain_ids"])
                basis.append({"entity": entity, "via": "packet:" + record["id"]})
    for code in list(codes):
        directions.update(by_code.get(code, []))
    table = {d["id"]: d for d in pin["directions"]}
    picked = [card(table[i]) for i in sorted(directions) if i in table]
    codes.update(d["representative"]["code"] for d in picked)
    return {"directions": picked, "codes": sorted(codes), "chains": sorted(chains), "basis": basis}


def workable(scope, parent, max_chars=None):
    if not scope["directions"]:
        return False
    return parent is None or any(set(scope["codes"]) & {str(c) for c in r["stock_codes"]}
                                 or set(scope["chains"]) & {str(c) for c in r["chain_ids"]} for r in research_records(parent, max_chars))


def card(direction):
    return {"id": direction["id"], "direction": direction["direction"], "representative": direction["representative"]}


def daily_scope(date, config, pin, parent=None, max_chars=None):
    """每日一輪：按日期輪著看幾個方向；資料包沒有料的方向跳過，不空轉。"""
    have = {str(c) for r in research_records(parent, max_chars) for c in r["stock_codes"]}
    pools = {d["id"]: {d["representative"]["code"], *d["members"], *[c["code"] for c in d["pool"]]} for d in pin["directions"]}
    usable = [d for d in pin["directions"] if parent is None or pools[d["id"]] & have]
    size = min(int(config.get("daily_directions", 3)), len(usable))
    start = dt.date.fromisoformat(date).toordinal() * size
    picked = [usable[(start + i) % len(usable)] for i in range(size)]
    codes = set().union(*[pools[d["id"]] for d in picked]) if picked else set()
    return {"directions": [card(d) for d in picked], "codes": sorted(codes), "chains": [],
            "basis": [{"entity": None, "via": "daily_rotation"}]}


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


def watched(config, pin):
    """{公司: [別名]}：設定檔列的公司，加上地圖代表股、成員與候選池的代號和名稱。"""
    needs_code = set(config.get("name_needs_code", []))
    out = {row["entity"]: [row["entity"], *row.get("aliases", [])] for row in config.get("entities", [])}
    for d in pin["directions"]:
        stocks = [d["representative"], *d["pool"]]
        for code in [*d["members"], *[s["code"] for s in stocks]]:
            out.setdefault(code, [code])
        for stock in stocks:
            # 「創意」「精華」「華城」這種名字會撞到一般詞或別的東西，只認代號。世芯-KY 這類另認去掉 -KY 的簡稱。
            for name in {stock["name"], stock["name"].replace("-KY", "")}:
                if name not in needs_code and name not in out[stock["code"]]:
                    out[stock["code"]].append(name)
    return out


def price_events(rows, config, date):
    """每檔最後一個交易日（不晚於 date、最多落後幾天）相對前一個有值日的漲跌，超過門檻就成事件。"""
    out = []
    for code, series in sorted(_series(rows).items()):
        days = sorted(d for d in series if d <= date)
        if len(days) < 2 or days[-1] < add_days(date, -LAG_DAYS):
            continue
        change = (Fraction(series[days[-1]]) / Fraction(series[days[-2]]) - 1) * 100
        limits = config["price_move_pct"]
        limit = limits["index"] if code == BENCHMARK else limits["tw"] if TW_CODE.match(code) else limits["us"]
        if abs(change) >= Fraction(str(limit)):
            out.append({"kind": "price_move", "entities": [code], "date": days[-1], "change_pct": round(float(change), 2),
                        "from": {days[-2]: series[days[-2]]}, "to": {days[-1]: series[days[-1]]}, "limit_pct": limit})
    return out


def news_date(value):
    """台北日期。只有日期就照用；有時間就必須帶時區，沒時區的不猜。"""
    text = str(value)
    return text if is_iso_date(text) else parse_time(text).date().isoformat()


def news_events(rows, config, pin, date):
    """回 (事件, 看不懂而略過的筆數)。"""
    out, ignored, names = [], 0, watched(config, pin)
    for row in rows:
        try:
            title, day = clean_text(row["title"], 500), news_date(row["published_at"])
            if not add_days(date, -NEWS_LAG_DAYS) <= day <= date:
                continue
        except (RelayError, TypeError, KeyError):
            ignored += 1
            continue
        # 「辭職」「請辭」是同一件事：事件用類別認，不用字面認。
        hits = sorted(group for group, words in config["news_keywords"].items() if any(w.lower() in title.lower() for w in words))
        found = sorted(entity for entity, aliases in names.items() if any(mentions(a, title) for a in aliases))
        # 一則新聞拆成「公司 × 類別」一個一個事件；標題多帶一家公司，不會讓原本那家再觸發一次。
        for topic in hits:
            for entity in found or [None]:
                out.append({"kind": "news_keyword", "entities": [entity] if entity else [], "date": day, "topics": [topic],
                            "title": title, "source": str(row.get("source") or "")[:120]})
    return out, ignored


def event_id(event):
    # 指紋只看「哪天、哪家、哪一類事」，換標題、換同義詞不會變新事件；對不到公司的才把標題算進去，避免互相吃掉。
    extra = event.get("title") if not event["entities"] else None
    return "E-" + jsjson.fingerprint([event["kind"], event["date"], event["entities"], event.get("topics"), extra])[:16]


def validate_config(config):
    ok = (isinstance(config.get("price_move_pct"), dict) and isinstance(config.get("news_keywords"), dict)
          and all(isinstance(config["price_move_pct"].get(k), (int, float)) and config["price_move_pct"][k] > 0
                  for k in ("tw", "us", "index"))
          and all(isinstance(words, list) and words and all(isinstance(w, str) and len(w) >= 2 for w in words)
                  for words in config["news_keywords"].values()))
    if not ok:
        raise RelayError("trigger_config")
    return config


def _store(state_dir):
    return safe_dir(safe_dir(state_dir) / "triggers")


def _fired(directory):
    path = directory / "fired.json"
    if not path.exists():
        return {"daily": [], "events": {}, "rounds": {}}
    data = jsjson.loads(path.read_bytes())
    if isinstance(data, dict):
        data.setdefault("rounds", {})
    if not isinstance(data, dict) or not isinstance(data.get("daily"), list) or not isinstance(data.get("events"), dict) \
            or not isinstance(data["rounds"], dict):
        raise RelayError("trigger_state_corrupt")
    return data


def decide(config, pin, date, price_rows=(), news_rows=(), parent=None, state_dir=None, max_chars=None):
    """回一份決定，不寫檔。事件輪與每日輪分開記；對不到公司的只列給人看，不開輪、不占每日輪。

    事件輪一天有上限（叫模型前先記，不管成敗；全部略過才退回）：額度要留給每日輪，超過的列在 deferred 給人看。
    """
    validate_config(config)
    if not is_iso_date(date):
        raise RelayError("trigger_date")
    news, ignored = news_events(news_rows, config, pin, date)
    unique = {}
    for event in price_events(price_rows, config, date) + news:
        event["event_id"] = event_id(event)
        unique.setdefault(event["event_id"], event)
    if state_dir:
        directory = _store(state_dir)
        with locked(directory, "fired"):
            fired = _fired(directory)
    else:
        fired = {"daily": [], "events": {}, "rounds": {}}
    fresh = [e for e in unique.values() if e["event_id"] not in fired["events"]]
    # 對得到地圖方向、而且資料包裡有料（或是大盤）的才算事件。其他的列給人看就好：不然那輪一定跑不成、
    # 記不成已觸發，每日輪會被卡住好幾天。
    usable = [e for e in fresh if BENCHMARK in e["entities"] or workable(affected(e["entities"], config, pin, parent), parent, max_chars)]
    human = [e for e in fresh if e not in usable]
    deferred = []
    if fired["rounds"].get(date, 0) >= int(config.get("max_event_rounds_per_day", 2)):
        usable, deferred = [], usable
    scope = affected(sorted({x for e in usable for x in e["entities"]}), config, pin, parent)
    if usable and not scope["directions"]:
        # 只有大盤大跌這類沒有特定方向的事件：照每日輪替挑幾個方向看。
        scope = dict(daily_scope(date, config, pin, parent, max_chars), basis=scope["basis"] + [{"entity": None, "via": "daily_rotation"}])
    daily = date not in fired["daily"]
    if not usable and daily:
        scope = daily_scope(date, config, pin, parent, max_chars)
    fire = bool(scope["codes"]) and (bool(usable) or daily)
    decision = {
        "schema": "relay-trigger/v1", "date": date, "fire": fire,
        "kind": ("event" if usable else "daily") if fire else "none",
        "events": usable, "needs_human": human, "deferred": deferred, "ignored_news": ignored,
        "already_fired": sorted(key for key in unique if key in fired["events"]),
        "directions": scope["directions"], "codes": scope["codes"] or None, "chains": scope["chains"] or None,
        "basis": scope["basis"],
    }
    decision["fingerprint"] = jsjson.fingerprint([date, decision["kind"], sorted(e["event_id"] for e in usable),
                                                  decision["codes"], decision["chains"]])
    return decision


def count_round(state_dir, decision, step=1):
    """叫模型之前先記一次（同指紋重跑不算）；失敗、叫到一半當掉的也算，免得壞事件整天重跑把額度吃光。

    結果一家都沒真的叫到（全關、全略過）才用 step=-1 退回。
    """
    if decision["kind"] != "event":
        return
    directory = _store(state_dir)
    with locked(directory, "fired"):
        fired = _fired(directory)
        fired["rounds"][decision["date"]] = max(0, fired["rounds"].get(decision["date"], 0) + step)
        write_atomic(directory / "fired.json", jsjson.pretty(fired))


def commit(state_dir, decision, human=False):
    """把決定記成已處理（重複呼叫結果一樣）。跑輪成功後呼叫；human=True 只把「給人看」的那些標成看過。"""
    directory = _store(state_dir)
    with locked(directory, "fired"):
        fired = _fired(directory)
        rows = decision["needs_human"] if human else decision["events"]
        fired["events"].update({e["event_id"]: decision["date"] for e in rows})
        if not human and decision["kind"] == "daily" and decision["date"] not in fired["daily"]:
            fired["daily"].append(decision["date"])
        write_atomic(directory / "fired.json", jsjson.pretty(fired))
