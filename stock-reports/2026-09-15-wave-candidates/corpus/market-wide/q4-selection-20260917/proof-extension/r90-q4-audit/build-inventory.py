"""彙整研究提案；不更新評分或公開頁。"""
import json, hashlib
from pathlib import Path
root=Path(__file__).resolve().parent
rows=[]; inputs=[]
for group in ("group-a","group-b","group-c"):
    source=root/group/"research.json"
    raw=source.read_bytes(); data=json.loads(raw)
    inputs.append({"path":str(source.relative_to(root)),"sha256":hashlib.sha256(raw).hexdigest()})
    for company in data["companies"]:
        flags=company.get("catalyst_reasons",company.get("q4_assessment",company.get("q4_catalyst",company.get("q4_audit"))))
        normalized={}
        for key in ("event","dated","profitLink"):
            value=flags[key]
            if isinstance(value,dict):
                if value.get("checked") is False or value.get("found")=="unknown" or value.get("q4_qualifying")=="unknown":
                    normalized[key]=None
                else:
                    normalized[key]=value.get("value") is True and value.get("q4_qualifying",True) is True
            else: normalized[key]=None if value is None else value is True
        # A dated routine disclosure is not a qualifying operational catalyst.
        if normalized["event"] is False: normalized={key:False for key in normalized}
        sources=company.get("official_sources",company.get("sources",[]))
        rows.append({"ticker":company["ticker"],"name":company["name"],"group":group,
                     "agent_proposed_q4_flags":normalized,"adopted_q4_flags":None,"review_status":"PENDING_PRIMARY_SOURCE_REVIEW",
                     "source_count":len(sources),"archived_source_count":sum(bool(s.get("local_file")) for s in sources),
                     "interpretation":"未確認事件只表示本次來源覆蓋尚未支持，不能推論公司沒有Q4機會。"})
assert len(rows)==11 and len({x["ticker"] for x in rows})==11
out={"status":"RESEARCH_DRAFT_NOT_FOR_SCORING","input_hashes":inputs,"companies":rows,
     "course_modified":False,"live_map_modified":False}
(root/"inventory.json").write_text(json.dumps(out,ensure_ascii=False,indent=2)+"\n")
print(json.dumps({"companies":len(rows),"proposed_positive_events":[x["ticker"] for x in rows if x["agent_proposed_q4_flags"]["event"]],"status":out["status"]},ensure_ascii=False))
