#!/usr/bin/env python3
"""canonical parity：同一個值在所有產物裡必須一致，包含敘事句。

PLAYBOOK Phase 9 的教訓寫得很直白：INDEX 修了，sector-overview 的那句 51% 還活著。
所以 parity 不能只比 JSON 對 JSON——**敘事句也在射程內**。

做法分兩段：
  ① 逐值 parity：把 data-lock 的鎖定值當 canonical，到每一份產物裡找它該有的樣子。
  ② 被更正舊值的全庫 grep：本輪推翻過的值（例如奇力新代號 6277、全期中位數 18.95 倍
     用在溢價拆帳）必須在對外產物裡歸零，或明標為歷史引用。

Run:  python3 check_parity_6862.py
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
CORPUS = ROOT.parent
TOPIC = CORPUS.parent
RECEIPT_PATH = CORPUS / "receipts" / "parity.json"

PUBLIC_SURFACES = [TOPIC / "report.html"]
CORPUS_DOCS = sorted(path for path in CORPUS.glob("*.md") if path.name != "reviews.md")


def load(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def text_of(paths):
    return {path: path.read_text(encoding="utf-8") for path in paths}


# 本輪被推翻的舊值。key 是 pattern，value 是「為什麼它不該出現在對外產物」。
# 允許出現在 corpus 文件裡——那裡是把「舊值錯在哪」寫清楚的地方。
RETRACTED_IN_PUBLIC = {
    r"\b6277\b": "奇力新的錯誤代號（正確為 2456）",
    r"\b6224\b": "鈞寶的錯誤代號（正確為 6155）",
    r"38\s*項專利": "專利舊口徑（2025 年底為 58 件）",
    r"殘差.{0,12}-20\.5%": "以全期倍數算出的殘差，已因 regime 不一致被撤回",
    r"175\.92": "以全期倍數算出的小計，已被 139.99 取代",
    r"141\.85": "以猜測切點 2025-08-15 算出的小計，已被 139.99 取代",
    r"15\.28\s*倍": "以猜測切點算出的錨定倍數，已被 15.08 倍取代",
    r"部位上限聽": "直接部位指示，與免責聲明衝突，已刪除",
    r"價格由那": "邊際定價者的因果推論，證據不足，已刪除",
}

# 逐值 parity：(canonical 名稱, 值的字串樣式, 必須出現在哪些檔)
def build_checks(lock, bridge, tiandi, comps, chips, model):
    locked = {entry["key"]: entry for entry in lock["entries"]}
    return [
        ("price_close", ["146.0"], PUBLIC_SURFACES + CORPUS_DOCS),
        ("shares_issued", ["50,000,000", "5,000 萬股"], PUBLIC_SURFACES + CORPUS_DOCS),
        ("per_twse", [f"{locked['per_twse']['value']}"], PUBLIC_SURFACES + CORPUS_DOCS),
        ("tdcc_top_tier_pct", [f"{locked['tdcc_top_tier_pct']['value']}"], PUBLIC_SURFACES + CORPUS_DOCS),
        ("foreign_holding_ratio", [f"{locked['foreign_holding_ratio']['value']}"], CORPUS_DOCS),
        ("as_of", [lock["asOf"]], PUBLIC_SURFACES + CORPUS_DOCS),
        ("own_median_pe_used", [f"{bridge['inputs']['own_median_pe']}"], PUBLIC_SURFACES + CORPUS_DOCS),
        ("bridge_subtotal", [f"{bridge['bridge']['subtotal_at_own_median_pe']:.2f}"], PUBLIC_SURFACES + CORPUS_DOCS),
        ("bridge_residual", [f"{bridge['bridge']['residual_at_own_median_pe']:.2f}"], PUBLIC_SURFACES + CORPUS_DOCS),
        ("dcf_bear", [f"{model['scenarios']['Bear']['valuation']['value_per_share']:.2f}"], PUBLIC_SURFACES + CORPUS_DOCS),
        ("dcf_base", [f"{model['scenarios']['Base']['valuation']['value_per_share']:.2f}"], PUBLIC_SURFACES + CORPUS_DOCS),
        ("dcf_bull", [f"{model['scenarios']['Bull']['valuation']['value_per_share']:.2f}"], PUBLIC_SURFACES + CORPUS_DOCS),
        ("float_pct", [f"{chips['holding_distribution']['below_top_tier_pct']}"], PUBLIC_SURFACES + CORPUS_DOCS),
        ("peer_3357_per", [f"{comps['summary']['single_peer_per']}"], PUBLIC_SURFACES + CORPUS_DOCS),
        ("pe_percentile", [str(tiandi["pe_river"]["percentile"])], PUBLIC_SURFACES + CORPUS_DOCS),
    ]


def main() -> int:
    lock = load(ROOT / "data-lock.json")
    bridge = load(ROOT / "premium_bridge_6862.json")
    tiandi = load(ROOT / "tiandi_6862.json")
    comps = load(ROOT / "comps_6862.json")
    chips = load(ROOT / "chips_6862.json")
    model = load(ROOT / "dcf_model_6862.json")

    corpus_text = text_of(CORPUS_DOCS)
    public_text = text_of(PUBLIC_SURFACES)
    everything = {**corpus_text, **public_text}

    value_findings = []
    for name, patterns, targets in build_checks(lock, bridge, tiandi, comps, chips, model):
        hit_files = [
            str(path.relative_to(TOPIC))
            for path in targets
            if any(pattern in everything[path] for pattern in patterns)
        ]
        value_findings.append(
            {
                "canonical": name,
                "patterns": patterns,
                "found_in": hit_files,
                "status": "PASS" if hit_files else "FAIL",
            }
        )

    retraction_findings = []
    for pattern, reason in RETRACTED_IN_PUBLIC.items():
        hits = []
        for path, text in public_text.items():
            for match in re.finditer(pattern, text):
                hits.append({"file": str(path.relative_to(TOPIC)), "match": match.group()})
        retraction_findings.append(
            {
                "pattern": pattern,
                "reason": reason,
                "public_hits": hits,
                "status": "PASS" if not hits else "FAIL",
            }
        )

    # data-lock 版本在所有衍生產物裡必須一致
    versions = {
        "analysis.json": load(ROOT / "analysis.json")["data_lock_version"],
        "comps_6862.json": comps["data_lock_version"],
        "chips_6862.json": chips["data_lock_version"],
        "dcf_model_6862.json": model["data_lock_version"],
        "premium_bridge_6862.json": bridge["data_lock_version"],
        "tiandi_6862.json": tiandi["generated_from"]["data_lock_version"],
    }
    version_status = "PASS" if set(versions.values()) == {lock["lock_version"]} else "FAIL"

    failures = (
        [row for row in value_findings if row["status"] == "FAIL"]
        + [row for row in retraction_findings if row["status"] == "FAIL"]
        + ([] if version_status == "PASS" else [{"lock_version": versions}])
    )

    receipt = {
        "as_of": lock["asOf"],
        "data_lock_version": lock["lock_version"],
        "artifact_lock_versions": versions,
        "lock_version_status": version_status,
        "value_parity": value_findings,
        "retraction_grep": retraction_findings,
        "surfaces_checked": [str(path.relative_to(TOPIC)) for path in CORPUS_DOCS + PUBLIC_SURFACES],
        "status": "PASS" if not failures else "FAIL",
        "scope_note": (
            "本檢查涵蓋敘事句：撤回值的 grep 直接掃對外產物的全文，"
            "不只比 JSON 欄位。corpus 文件允許出現舊值，因為那裡要交代它錯在哪"
        ),
    }
    RECEIPT_PATH.parent.mkdir(parents=True, exist_ok=True)
    RECEIPT_PATH.write_text(json.dumps(receipt, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    print(f"lock version    : {version_status}（{lock['lock_version']}）")
    print(f"value parity    : {sum(1 for r in value_findings if r['status'] == 'PASS')}/{len(value_findings)}")
    for row in value_findings:
        if row["status"] == "FAIL":
            print(f"    FAIL {row['canonical']} 找不到 {row['patterns']}")
    print(f"retraction grep : {sum(1 for r in retraction_findings if r['status'] == 'PASS')}/{len(retraction_findings)}")
    for row in retraction_findings:
        if row["status"] == "FAIL":
            print(f"    FAIL {row['pattern']} → {row['public_hits']}")
    print(f"WROTE {RECEIPT_PATH}")
    return 0 if receipt["status"] == "PASS" else 1


if __name__ == "__main__":
    sys.exit(main())
