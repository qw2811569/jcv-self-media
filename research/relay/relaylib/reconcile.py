"""程式對帳：同意／衝突／只一邊有。不做語義合併、不湊共識、不投票蓋掉少數。"""

from __future__ import annotations

from .common import day_gap
from .contract import implied_stance


def topic_key(claim, registered_on):
    """什麼算「同一題」：行情題要同一檔、同一個量、同一天期；人工題要同一檔、同一地圖方向與欄位。

    放寬成「同一檔就算」會把股價題和事實題湊成假同意（2026-11-24 真模型跑出來過）。
    """
    gap = day_gap(registered_on, claim["due_date"])
    bucket = "<=7d" if gap <= 7 else "<=31d" if gap <= 31 else ">31d"
    if claim["metric"] != "manual":
        return "price:%s:%s:%s" % (claim["stock_code"], claim["metric"], bucket)
    if claim["direction_id"] is not None:
        return "map:%d:%s:%s:%s" % (claim["direction_id"], claim["map_field"], claim["stock_code"], bucket)
    return "single:" + claim["claim_id"]


def side(claim):
    """行情題看判定條件推出的方向；人工題看它支持還是削弱那個地圖欄位。"""
    if claim["metric"] == "manual" and claim["direction_id"] is not None:
        return {"supports": "bull", "weakens": "bear"}[claim["map_effect"]]
    return implied_stance(claim) or claim["stance"]


def run(claims, registered_on):
    """在每條主張上加 topic、state、conflict_reasons、conflict_with、review_support、review_gap。"""
    topics, fields = {}, {}
    for claim in claims:
        topics.setdefault(topic_key(claim, registered_on), []).append(claim)
        if claim["direction_id"] is not None:
            fields.setdefault((claim["direction_id"], claim["map_field"]), []).append(claim)
    summary = {"agree": 0, "conflict": 0, "only_one": 0}
    for key, group in sorted(topics.items()):
        sides = {"bull": set(), "bear": set()}
        for claim in group:
            if side(claim) in sides:
                # 同一個模型開兩個轉接器只算一票，所以看 identity 不看轉接器名。
                sides[side(claim)].add(claim["author"]["identity"])
        for claim in group:
            mine = side(claim)
            against = [c for c in group if {side(c), mine} == {"bull", "bear"}]
            # 題目不同，但對同一個地圖欄位一個說支持、一個說削弱，也要標出來。
            opposite = [c for c in fields.get((claim["direction_id"], claim["map_field"]), [])
                        if {c["map_effect"], claim["map_effect"]} == {"supports", "weakens"}]
            others = [r for r in claim["reviews"] if not r["same_model"]]
            reasons = []
            if against:
                reasons.append("blind_opposite")
            if opposite:
                reasons.append("map_opposite")
            if any(r["verdict"] == "disagree" for r in others):
                reasons.append("review_disagree")
            if any(r["logic"] == "contradicts" for r in others):
                reasons.append("review_contradicts")
            state = "conflict" if reasons else "agree" if len(sides.get(mine, ())) >= 2 else "only_one"
            claim.update(topic=key, state=state, conflict_reasons=reasons,
                         conflict_with=sorted({c["claim_id"] for c in against + opposite}),
                         review_support=sum(1 for r in others if r["verdict"] == "agree" and r["logic"] == "holds"),
                         review_gap=sum(1 for r in others if r["logic"] == "gap"))
            summary[state] += 1
    return summary
