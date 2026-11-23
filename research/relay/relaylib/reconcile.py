"""程式對帳：同意／衝突／只一邊有。不做語義合併、不湊共識、不投票蓋掉少數。"""

from __future__ import annotations

from .common import day_gap
from .contract import implied_stance


def topic_key(claim, registered_on):
    """同一檔（或同一地圖方向＋欄位）、同一天期才算同一題。"""
    gap = day_gap(registered_on, claim["due_date"])
    bucket = "<=7d" if gap <= 7 else "<=31d" if gap <= 31 else ">31d"
    if claim["stock_code"]:
        return "stock:%s:%s" % (claim["stock_code"], bucket)
    if claim["direction_id"] is not None:
        return "map:%d:%s:%s" % (claim["direction_id"], claim["map_field"], bucket)
    return "single:" + claim["claim_id"]


def stance(claim):
    return implied_stance(claim) or claim["stance"]


def run(claims, registered_on):
    """在每條主張上加 topic、topic_state、state、conflict_with、reasons。"""
    topics = {}
    for claim in claims:
        topics.setdefault(topic_key(claim, registered_on), []).append(claim)
    summary = {"agree": 0, "conflict": 0, "only_one": 0}
    for key, group in sorted(topics.items()):
        sides = {"bull": set(), "bear": set()}
        for claim in group:
            if stance(claim) in sides:
                sides[stance(claim)].add(claim["author"]["identity"])
        if sides["bull"] and sides["bear"]:
            topic_state = "conflict"
        elif max(len(sides["bull"]), len(sides["bear"])) >= 2:
            # 同一個模型開兩個轉接器只算一票，所以看 identity 不看轉接器名。
            topic_state = "agree"
        else:
            topic_state = "only_one"
        for claim in group:
            others = [r for r in claim["reviews"] if not r["same_model"]]
            reasons = []
            if topic_state == "conflict":
                reasons.append("blind_opposite")
            if any(r["verdict"] == "disagree" for r in others):
                reasons.append("review_disagree")
            if any(r["logic"] == "contradicts" for r in others):
                reasons.append("review_contradicts")
            mine = stance(claim)
            if reasons:
                state = "conflict"
            elif topic_state == "agree" and mine in sides and len(sides[mine]) >= 2:
                state = "agree"
            else:
                state = "only_one"
            claim.update(topic=key, topic_state=topic_state, state=state, conflict_reasons=reasons,
                         conflict_with=sorted(c["claim_id"] for c in group
                                              if topic_state == "conflict" and {stance(c), mine} == {"bull", "bear"}),
                         review_support=sum(1 for r in others if r["verdict"] == "agree" and r["logic"] == "holds"),
                         review_gap=sum(1 for r in others if r["logic"] == "gap"))
            summary[state] += 1
    return summary
