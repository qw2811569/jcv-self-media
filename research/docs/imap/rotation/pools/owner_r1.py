"""Bind RS-38 approval metadata to the unchanged RS-35 nomination bytes."""
import copy
import json

from evidence import HERE, sha

ORIGINAL_SHA = "18a0f923f6546b2f843ba7da8caa448b8f8b363458e780bf988ffd0489ac9939"
OWNER_REF = "research/docs/imap/rotation/OWNER-RULINGS.md#r1-list"
APPROVAL = {"approved": True, "ownerRef": OWNER_REF, "decidedAt": "2026-11-17"}
APPROVED_STATUS = "owner-r1-approved-rotation-off"


def original_proposal(proposal):
    """Validate the narrow approval overlay, then reconstruct the signed proposal."""
    original = copy.deepcopy(proposal)
    approved = original["status"] == APPROVED_STATUS
    if original["status"] not in ("pending-owner-r1", APPROVED_STATUS):
        raise ValueError("unknown R1 status")
    expected = APPROVAL if approved else None
    approvals = [original["ownerApproval"]]
    for direction in original["directions"]:
        approvals.append(direction["ownerDecision"])
        for company in direction["candidates"]:
            approvals.append(company["ownerApproval"])
            company["ownerApproval"] = None
        direction["ownerDecision"] = None
    if any(item != expected or (approved and item["approved"] is not True) for item in approvals):
        raise ValueError("missing or mismatched R1 approved/ownerRef/decidedAt metadata")
    if approved:
        owner_record = HERE.parent / "OWNER-RULINGS.md"
        if not owner_record.is_file() or '<a id="r1-list"></a>' not in owner_record.read_text():
            raise ValueError("R1 ownerRef cannot be resolved")
    original["status"] = "pending-owner-r1"
    original["ownerApproval"] = None
    original_bytes = (json.dumps(original, ensure_ascii=False, indent=2) + "\n").encode()
    if sha(original_bytes) != ORIGINAL_SHA:
        raise ValueError("nomination/qualification changed outside approved R1 metadata")
    return original, original_bytes


def approval_addendum(proposal_bytes):
    return (
        "\n## RS-38 本人簽核附錄\n\n"
        "2026-11-17（星期二）Assistant 選項卡約 20:40（Asia/Taipei），本人選「20 方向全部照提名核准」。"
        "上文的待簽說明與 SHA 保留為 RS-35 當時提案原文；20 方向定義與 40 家建議名單（含原代表）已核准，"
        "提名與限制沒有改動。完整 [ownerRuling](../OWNER-RULINGS.md#r1-list) 記錄來源與日期精度。\n\n"
        f"本輪含核准 metadata 的 [candidates.json](candidates.json) SHA256 是 `{sha(proposal_bytes)}`；"
        f"移除本輪核准 metadata 後仍須重現原提名 SHA256 `{ORIGINAL_SHA}`。"
        "`approved=true` 只核名單與定義；20 個 `autoCompetitionEnabled=false`、40 個 `usableForRotation=false` 保留，"
        "不代表已部署／已啟用，也不補 seed 生效基準、完整研究、Q7-B exact 綁定或 R9。"
        "Q7 本人選 B，詳 [待簽草案](../Q7-B-DRAFT.md)。\n"
    )
