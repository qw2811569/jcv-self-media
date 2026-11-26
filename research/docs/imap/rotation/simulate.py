#!/usr/bin/env python3
"""RS-34 real-input coverage simulation; no selection engine or network calls."""
import argparse
import hashlib
import json
from decimal import Decimal
from pathlib import Path


HERE = Path(__file__).resolve().parent
REPO = HERE.parents[3]


def sha(data):
    return hashlib.sha256(data).hexdigest()


def dump(value):
    return json.dumps(value, ensure_ascii=False, indent=2) + "\n"


def temporary_path(value):
    result = Path(value).resolve()
    if not result.is_relative_to(REPO / ".tmp") or result == REPO / ".tmp":
        raise ValueError("inputs/output must be a child of this worktree .tmp")
    return result


def load_inputs(inputs, archive):
    manifest_bytes = (HERE / "input-manifest.json").read_bytes()
    manifest = json.loads(manifest_bytes)
    pending = []
    if archive is not None and inputs.exists():
        raise ValueError("copy destination already exists; omit --archive to reuse verified inputs")
    for entry in manifest["files"]:
        relative = Path(entry["archivePath"])
        if relative.is_absolute() or ".." in relative.parts:
            raise ValueError("invalid manifest path")
        source = (archive if archive is not None else inputs) / relative
        data = source.read_bytes()
        if len(data) != entry["bytes"] or sha(data) != entry["sha256"]:
            raise ValueError("input hash/size mismatch: " + relative.as_posix())
        pending.append((relative, data))
    # Check every original before copying anything; never edit archive sources.
    if archive is not None:
        inputs.mkdir(parents=True, exist_ok=False)
        for relative, data in pending:
            destination = inputs / relative
            destination.parent.mkdir(parents=True, exist_ok=True)
            with destination.open("xb") as stream:
                stream.write(data)
            if sha(destination.read_bytes()) != sha(data):
                raise ValueError("copied input differs")
    return {path.name: json.loads(data) for path, data in pending}, sha(manifest_bytes)


def simulate(documents, manifest_hash):
    judgment = documents["judgment-skeleton.json"]
    financial = documents["financial-inputs.json"]
    companies = {company["code"]: company for company in financial["companies"]}
    if len(companies) != len(financial["companies"]):
        raise ValueError("duplicate company")
    directions = judgment["directions"]
    if len(directions) != 20 or len({row["id"] for row in directions}) != 20:
        raise ValueError("expected twenty unique directions")
    rows = []
    for direction in sorted(directions, key=lambda item: item["id"]):
        code = direction["representative"]["code"]
        company = companies[code]
        fields = {(field["metric"], field["period"]): field for field in company["fields"]}
        if len(fields) != len(company["fields"]):
            raise ValueError("duplicate financial metric/period")
        metrics = ["netRevenue", "netProfit"] if code == "2883" else ["operatingProfit"]
        comparisons = []
        for metric in metrics:
            pair = [fields[(metric, period)] for period in ("2026Q2", "2026Q3")]
            for field in pair:
                if field["value"] is None:
                    continue
                if field["entity"] != code or field["unit"] != "TWD" or not field["sources"]:
                    raise ValueError("financial identity/unit/source mismatch")
                Decimal(field["value"])
            q2, q3 = [field["value"] for field in pair]
            comparison = None if q2 is None or q3 is None else Decimal(q3) > Decimal(q2)
            comparisons.append({"metric": metric, "unit": "TWD", "q2": q2, "q3": q3,
                                "improved": comparison,
                                "sourceRefs": [{"period": field["period"],
                                                "observedAt": field.get("observedAt"),
                                                "validUntil": field.get("validUntil"),
                                                "renderedHtmlSha256": [s["renderedHtmlSha256"] for s in field["sources"]]}
                                               for field in pair]})
        complete = all(row["improved"] is not None for row in comparisons)
        level = int(all(row["improved"] for row in comparisons)) if complete else None
        if direction["factors"]["財"]["level"] != level:
            raise ValueError("recomputed financial level differs from RS-32 extraction")
        reasons = ["single_candidate_pool", "no_daily_market_snapshots",
                   "no_historical_availability_or_selection_state", "research_validity_and_review_pending"]
        if not complete:
            reasons.append("missing_q3_financial_values")
        rows.append({"directionId": direction["id"], "direction": direction["direction"],
                     "incumbent": direction["representative"], "members": direction["members"],
                     "candidateCount": len(direction["members"]), "financialComparisons": comparisons,
                     "financialValuesComplete": complete, "financialLevelProposal": level,
                     "officialEligibilityVerified": False, "dailyMarketSnapshots": 0,
                     "rotationCount": None, "successors": None,
                     "jumpReasonableness": "UNVERIFIED", "reasons": reasons})
    return {"schema": "rs34.coverage-simulation/v1", "status": "ACCEPTED_PARTIAL_NOT_A_ROTATION_BACKTEST",
            "inputManifestSha256": manifest_hash, "simulatorSha256": sha(Path(__file__).read_bytes()),
            "observedOn": "2026-11-16", "financialPeriods": ["2026Q2", "2026Q3"],
            "summary": {"directions": len(rows), "financialCompanies": len(companies),
                        "candidateCompanies": len({code for row in rows for code in row["members"]}),
                        "valuationPeerDependencies": sorted(set(companies) - {code for row in rows for code in row["members"]}),
                        "directionsWithMultipleCandidates": sum(row["candidateCount"] > 1 for row in rows),
                        "directionsWithCompleteFinancialComparison": sum(row["financialValuesComplete"] for row in rows),
                        "financialImprovementProposals": sum(row["financialLevelProposal"] == 1 for row in rows),
                        "financialDeclineProposals": sum(row["financialLevelProposal"] == 0 for row in rows),
                        "financialComparisonMissing": sum(not row["financialValuesComplete"] for row in rows),
                        "verifiedOfficiallyEligible": 0, "dailyMarketSnapshots": 0,
                        "verifiedRotationDirections": 0, "rotationCount": None},
            "directions": rows,
            "notProven": ["historical rotation counts, successors, hysteresis stability, threshold calibration",
                          "point-in-time candidate availability, source validity, independent research review",
                          "P4 partial publication, adoption, prediction settlement, deployment",
                          "raw MOPS HTML extraction independently repeated in RS-34 (normalized RS-32 input only)"]}


def markdown(result):
    summary = result["summary"]
    lines = ["# RS-32 有限模擬結果", "",
             "20 方向全部未能驗證換手次數或對象；null 表示未驗證，不是零次。本人目前不能依此判斷輪替是否穩定。", "",
             "資料觀測日：2026-11-16（星期一）；財報為 2026Q2／2026Q3。這是一次收件，不是兩個歷史決策時點。", "",
             f"有完整財報比較 {summary['directionsWithCompleteFinancialComparison']}／20，其中營益改善提案 {summary['financialImprovementProposals']} 家、下降 {summary['financialDeclineProposals']} 家；缺 Q3 為金融方向 1 家。",
             "每方向只有一家 member、每日市場快照 0 份；來源效期與審查待補，所以正式參賽資格驗證為 0／20。2882 為 PB 依賴，並非第 21 個方向或競爭者。", "",
             "| 方向 | 現任 | Q2→Q3 財因子提案 | 換幾次 | 換成誰 | 跳動合理性 |",
             "| --- | --- | --- | --- | --- | --- |"]
    for row in result["directions"]:
        level = row["financialLevelProposal"]
        label = "缺Q3，待補" if level is None else "1，營益改善" if level == 1 else "0，營益下降"
        lines.append(f"| {row['directionId']} {row['direction']} | {row['incumbent']['code']} {row['incumbent']['name']} | {label} | 未驗證 | 未驗證 | 未驗證 |")
    lines += ["", "逐項 Q2／Q3 原值、來源 HTML SHA、效期待件與排除原因見 simulation-results.json。",
              "這次只重算 RS-32 的既有財因子分支並將缺件留在自己的方向，不代表那些財因子已批准、不代表 P4 實際可部分發布。",
              "沒有把單一候選複製成多股，也沒有把財報季度當每日價格；金融 Q3 缺值沒有填零。",
              "", "## 重跑及範圍", "",
              "依 README 指令執行 simulate.py；input-manifest.json 鎖定 3 份原始輸入的 SHA 與 bytes。腳本先完整驗所有輸入，再複製到本工作樹 .tmp；重跑不覆寫既有輸出。",
              "simulation-results.json 同時記 input manifest 與腳本 SHA；相同輸入可得到相同 bytes。",
              "原件的 RS-32 抽取欄位已附 raw HTML 指紋，但 RS-34 沒有重新抽整份 HTML；本輪證據是固定中間資料上的有限模擬。", "",
              "## Not proven", "",
              "- 真實過去期間的換手次數、繼任公司、遲滯／冷卻／上限效果與門檻優劣。",
              "- 當時可得候選池、逐筆公告可用時間、研究效期、獨立研究批准與正式參賽資格。",
              "- P4 局部發布、委任採用鏈、舊預測實際結算、本人批准及正式部署。", ""]
    return "\n".join(lines)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--archive", type=Path)
    parser.add_argument("--inputs", required=True)
    parser.add_argument("--output", required=True)
    args = parser.parse_args()
    try:
        inputs, output = temporary_path(args.inputs), temporary_path(args.output)
        if output.exists() or output.is_relative_to(inputs) or inputs.is_relative_to(output):
            raise ValueError("output must be new and separate from inputs")
        documents, manifest_hash = load_inputs(inputs, args.archive)
        result = simulate(documents, manifest_hash)
        output.mkdir(parents=True, exist_ok=False)
        (output / "simulation-results.json").write_text(dump(result), encoding="utf-8")
        (output / "SIMULATION.md").write_text(markdown(result), encoding="utf-8")
        print(dump(result["summary"]), end="")
        print("ACCEPTED-PARTIAL: rotation history unverified; no P4/runtime writes")
    except (ValueError, OSError, KeyError) as error:
        parser.exit(2, str(error) + "\n")


if __name__ == "__main__":
    main()
