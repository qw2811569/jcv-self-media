#!/usr/bin/env python3
"""衍生物禁新 claim：report.html 裡的每一個數字，都必須在底稿裡找得到。

PLAYBOOK 紀律 #8：HTML／PDF／摘要都是新的 claim surface。人只要在版面上多打一個
數字，它就繞過了 ledger 與四層驗證。所以衍生之後要跑 diff——這一支就是那個 diff。

做法：從 report.html 抽出所有數值 token（含百分比、千分位、日期），逐一到底稿
（corpus 的 .md、pipeline 的 .json/.jsonl）裡找。找不到的列出來，人工逐筆判斷是
「該回灌底稿」還是「純版面用字（頁碼、欄寬）」。allowlist 明文列出並附理由，
不允許用「太多了懶得列」帶過。

Run:  python3 check_new_claims_6862.py
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
CORPUS = ROOT.parent
TOPIC = CORPUS.parent
REPORT_PATH = TOPIC / "report.html"
RECEIPT_PATH = CORPUS / "receipts" / "new-claim-diff.json"

# 純版面用字，不是 claim。每一條都要有理由。
ALLOWLIST = {
    "01": "頁碼",
    "02": "頁碼",
    "03": "頁碼",
    "04": "頁碼",
    "05": "頁碼",
    "06": "頁碼",
    "07": "頁碼",
    "08": "頁碼",
    "09": "頁碼",
    "10": "頁碼／§ 節號",
    "11": "頁碼／§ 節號",
    "12": "頁碼／總頁數",
    "1": "§ 節號與清單序號",
    "2": "§ 節號與清單序號",
    "3": "§ 節號與清單序號",
    "4": "§ 節號與清單序號",
    "5": "§ 節號與清單序號",
    "6": "§ 節號與清單序號",
    "7": "§ 節號與清單序號",
    "8": "§ 節號與清單序號",
    "9": "§ 節號與清單序號",
    "0": "數量詞（0 件、0 張）",
    "1.8": "PLAYBOOK 版本號",
    "1080": "版面寬度",
    "1527": "版面高度",
}

# HTML 標籤與 CSS 要先剝掉，否則會把 border-radius:13px 當成 claim。
TAG_RE = re.compile(r"<style.*?</style>|<svg.*?</svg>|<script.*?</script>|<[^>]+>", re.S)
NUMBER_RE = re.compile(r"\d[\d,]*(?:\.\d+)?")


def corpus_haystack() -> str:
    parts = []
    for path in sorted(CORPUS.glob("*.md")):
        parts.append(path.read_text(encoding="utf-8"))
    for pattern in ("*.json", "*.jsonl"):
        for path in sorted(ROOT.glob(pattern)):
            parts.append(path.read_text(encoding="utf-8"))
    return "\n".join(parts)


def visible_text(html: str) -> str:
    return TAG_RE.sub(" ", html)


def variants(token: str):
    """底稿可能寫成 1,234.5 也可能寫成 1234.5；兩種都算命中。"""
    bare = token.replace(",", "")
    out = {token, bare}
    if "." in bare:
        stripped = bare.rstrip("0").rstrip(".")
        out.add(stripped)
        try:
            out.add(f"{float(bare):g}")
        except ValueError:
            pass
    else:
        try:
            out.add(f"{int(bare):,}")
        except ValueError:
            pass
    return {value for value in out if value}


def main() -> int:
    html = REPORT_PATH.read_text(encoding="utf-8")
    text = visible_text(html)
    haystack = corpus_haystack()

    seen = {}
    for match in NUMBER_RE.finditer(text):
        token = match.group()
        if token in seen:
            continue
        if token in ALLOWLIST:
            seen[token] = {"status": "allowlisted", "reason": ALLOWLIST[token]}
            continue
        found = any(variant in haystack for variant in variants(token))
        seen[token] = {"status": "in-corpus" if found else "MISSING"}

    missing = sorted(token for token, row in seen.items() if row["status"] == "MISSING")
    receipt = {
        "report": str(REPORT_PATH.relative_to(TOPIC.parent.parent)),
        "distinct_numeric_tokens": len(seen),
        "in_corpus": sum(1 for row in seen.values() if row["status"] == "in-corpus"),
        "allowlisted": sum(1 for row in seen.values() if row["status"] == "allowlisted"),
        "missing": missing,
        "allowlist": ALLOWLIST,
        "method": (
            "剝掉 style/svg/script 與所有標籤後抽數值 token，"
            "對 corpus 的 *.md 與 pipeline 的 *.json/*.jsonl 全文比對；"
            "千分位與去尾零皆視為同一個值"
        ),
        "status": "PASS" if not missing else "FAIL",
    }
    RECEIPT_PATH.parent.mkdir(parents=True, exist_ok=True)
    RECEIPT_PATH.write_text(json.dumps(receipt, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    print(f"distinct numeric tokens : {receipt['distinct_numeric_tokens']}")
    print(f"  in corpus             : {receipt['in_corpus']}")
    print(f"  allowlisted (版面用字)  : {receipt['allowlisted']}")
    print(f"  MISSING               : {len(missing)}")
    for token in missing:
        print(f"      {token}")
    print(f"WROTE {RECEIPT_PATH}")
    return 0 if not missing else 1


if __name__ == "__main__":
    sys.exit(main())
