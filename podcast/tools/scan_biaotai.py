#!/usr/bin/env python3
"""「誰先表態」常設掃描器。

規則版本：v5 2026-08-14（Q2 新進價格門檻 + Round 6/7 其餘規則）。
①②、標籤與退場的合議出處：`.tmp/shorts-analysis/trio-review.md` 的
「誰先表態機制修正」三節，以及 `.tmp/shorts-analysis/qwen-biaotai-out.md`。
③④由主持人於 2026-08-09 定案。文件只引用本 docstring；規則以本檔實作為
唯一權威。

完整規則：

1. 資料與宇宙
   - 上市法人用 TWSE T86；上櫃法人用 TPEx insti/dailyTrade。外資、投信
     都由股換算為張，逐日保留後再算週合計與最後兩日合計。
   - 價量用 TWSE MI_INDEX、TPEx dailyQuotes；上市對加權 FMTQIK、上櫃
     對櫃買 tradingIndex。只收四碼普通股，收盤至少 5 元、週日均成交額
     至少新台幣 0.5 億元。
   - 除權息用上市 TWT49U/TWT49UDetail、上櫃 tpex_exright_prepost 逐事件還原；
     MI_INDEX 的 X 只是無比價記號，不得把停牌後恢復交易誤當除權息。
     所有日期由 YYYY-MM-DD 經 datetime 轉換，禁止手算時間戳。

2. ①②雙買訊號（節目是否講過不參與 eligibility）
   - ①（event-aware return 絕對值 <=3%；有已驗公司行動用 adjusted，無事件用 raw，
     未驗為 UNKNOWN 並 fail-closed）：弱側股本比 >=0.02%、弱側名目金額
     >=NT$1,000 萬，取代 F/T 各 500 張；q>=0.02 與最後兩個交易日
     recent2_F>0、recent2_T>0 不動。股本比只用 TWSE
     `已發行普通股數或TDR原股發行股數`／TPEx `IssueShares`，缺值 ABORT。
   - ②（raw price stage >3%）用前一個完整、已公開 episode 的公開 Q2 席
     判定 entry class，不讀中文 status label，也不拿 history 的全 trigger pool
     冒充公開席。續訊號沿用 F>=500 張、T>=500 張；新進訊號改為 R_raw>20%，
     取代 F/T 各 500 張。週雙買、q>=0.02、recent2 雙正與 common/regime gates
     全部保留。門檻依 raw price stage 選，不依 building 最後落在哪個
     display bucket 選。
   - 每個市場用自己的基準自動判斷 regime：基準週跌幅 < -3% 是修正週，
     否則是正常週。修正週價格 gate 為 excess > -2pp（上市）或 > -6pp
     （上櫃）；正常週為 raw price return <= +2%（真埋伏）或 excess > +5pp
     （相對強勢）。

3. 四格與分數
   - ①按 weak_share_ratio、q、weak_ntd、persistence、stock_id 排序；A1
     q-first 同週只做 shadow。②仍以 raw return 與 typed entry class 判門檻。
   - 分數沿用合議公式的還原總報酬 R_adj：C=clamp(q/0.25)、
     A=clamp((alpha-2)/8)、U=clamp((8-R_adj)/8)、M=clamp(R_adj/8)；
     latent_score=100*C*A*U，
     expressed_score=100*C*A*M。raw score 不受節目歷史影響。
   - ③「外資投信雙賣＋股價還撐著」：F<0、T<0；最後兩日
     recent2_F<0、recent2_T<0；|excess|<=5pp；弱側股本比 >=0.10%，
     取代 500 張。無敘事均衡 gate。
   - ④「看戲別當佈局」：一買一賣；最後兩日兩邊各自延續本週方向；
     |R_raw|<=3%；弱側股本比 >=0.10%，取代雙側 1,000 張；並要求
     5*min(|F|,|T|)>=max(|F|,|T|)，只收兩側可比的對做。
   - ③④排序 B 純式都是 min(|F|,|T|)*1000/已發行普通股數；不乘均衡度、
     不乘貼近零。
   - display_score=raw_lane_score*0.85^(min(N,3)-1)。四格各最多 2 檔；
     產業集中只揭露，不是 eligibility、rank 或席次 gate。同產業可占兩席，
     未入席者沿用 overflow。④ public capacity 與 shadow top-k
     由 hash-bound policy 控制，預設 public=2、shadow=2；④ 只有在 policy 宣告
     `q4_disclosure=required` 且歷史紀錄 payload 完整時才可發布。另輸出卡面小字
     overflow_display，最多 3 檔且只含代號、status pill 與「席次讓位」。
   - 公開 roster 必須通過 selected-prefix preflight；第一輪只產 PENDING，第二輪
     以 `--selection-preflight <receipt.json>` 機械套用 PASS/HARD_BLOCK prefix。

4. 標籤與開獎連結
   - 上一個歷史週窗未觸發、本週觸發：新訊號。
   - 連續觸發：續訊號・第 N 週，顯示 N 上限為 3；實際
     streak 另存數字。
   - 續訊號本週 F+T 小於上週 F+T 的 50%：續訊號・衰退，並保留前週
     買量供卡面比較。最後一日任一方轉賣另標 last_day_fading，不得寫
     「持續買」。
   - history.json 的 called_in 是編輯／開獎 metadata，不是資格條件。命中時
     產生「EPxx 已點名開獎・本週 +/-x%」連結；已點名且 excess>15pp、仍在
     已發動格，該 label 直接加「已表態完・追高別上」。

5. 退場四條（只要命中即不占榜位，完整 evidence 仍保留）
   1) 外資投信雙買訊號翻轉或失效：任一方週淨賣，或 v2 籌碼確認 gate
      不再成立。
   2) 前週已發動，本週跌回埋伏格且收盤低於前週收盤：表態失敗。
   3) 連續第 3 週未創前週新高：強制衰退；第 4 週仍未創高：退場。
      標籤顯示永遠 N<=3。
   4) 既有訊號收盤跌破 20 個交易日簡單移動平均（月線）：硬退，不等籌碼
      翻轉。新訊號首週只揭露月線位置，不用退場規則倒推取消首次觸發。

6. 歷史與輸出
   - 每次成功執行在 `biaotai-history.json` 以 episode+週窗 upsert 本週完整
     訊號摘要；重跑同一週不製造重複週。called_in 只由人工編輯，不由掃描
     器自行猜測或刪除。
   - ③④在 B 排序後、席次前，會依正式 `ep*/published-calls.json` 的
     (stock_id, quadrant, selection_week_end) 做同股同格 8 個完整交易週
     cooldown；不同格不擋，且不看前次 verdict。原始排序、前次 call_id/verdict
     與完整 evidence 全保留。
   - 每個資料 gate 成功週在 policy ledger append 完整日期星期、policy/input hashes、
     raw pool、cooldown 後 pool與 shadow ranks；ABORT 週不計。
   - 輸出 `ep<N>/biaotai-scan.json`、`biaotai-scan.md`，包含埋伏主榜、
     已發動榜、流出要避榜、看戲別當佈局榜、overflow_display、完整 overflow、
     退場名單、雙市場計數、逐檔 evidence、來源 URL 與完整西元日期／星期。
     官方回應日期不符、任一市場
     缺正式交易日資料，或目標交易日未涵蓋時直接 ABORT，禁止拿錯年份／
     舊日資料補敘事。
"""

from __future__ import annotations

import argparse
import csv
from enum import Enum
import hashlib
import json
import math
import os
import re
import ssl
import subprocess
import sys
import tempfile
import time
import urllib.parse
import urllib.request
from collections import defaultdict
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any, Callable, Iterable, NamedTuple
from zoneinfo import ZoneInfo


RULE_VERSION = "v5.1-a2-provisional-r1-2026-08-15"
SELECTION_EXPERIMENT_CONTRACT_VERSION = "selected-prefix-union-preflight-v1"
SELECTION_EXPERIMENT_ID = "q1-a2-live-vs-a1-shadow"
EPISODE_CONTRACT_VERSION = "episode-slot-contract-v1"
MARKET_CALENDAR_CONTRACT_VERSION = "dual-market-session-calendar-v1"
SELECTION_EXPERIMENT_Q1_PROFILE_ID = "quadrants-v2.q1-latent@1"
SELECTION_EXPERIMENT_Q1_PROFILE_SNAPSHOT: dict[str, Any] = {
    "direction": "outperform",
    "threshold": {
        "metric": "excess_return_vs_taiex_total_return_pp",
        "hit": "excess > +2",
        "partial": "-2 <= excess <= +2",
        "miss": "excess < -2",
    },
}
SELECTION_EXPERIMENT_BENCHMARK = (
    "individual_total_return_minus_TAIEX_total_return_index_pp"
)
Q2_ENTRY_POLICY_VERSION = "q2-entry-r1-2026-08-14"
Q2_NEW_ENTRY_RAW_RETURN_THRESHOLD_PCT = 20.0
Q2_CONTINUATION_MIN_LOTS = 500.0
Q2_ENTRY_POLICY_OWNER_OVERRIDE_EPISODE = 46
# EP38 predates the published_at field. It remains valid for the pre-existing Q3/Q4
# cooldown only; a null timestamp is never enough for Q2 continuation provenance.
Q34_LEGACY_NULL_PUBLISHED_AT_EPISODES = frozenset({"EP38"})
Q2_ENTRY_POLICY: dict[str, Any] = {
    "policy_version": Q2_ENTRY_POLICY_VERSION,
    "entry_class_source": "latest_prior_published_episode_public_q2_seats",
    "new": {
        "rule_id": "q2_new_raw_weekly_return_gt_20",
        "raw_return_operator": ">",
        "raw_return_threshold_pct": Q2_NEW_ENTRY_RAW_RETURN_THRESHOLD_PCT,
        "replaces_foreign_and_trust_each_500_lots": True,
    },
    "continuation": {
        "rule_id": "q2_continuation_foreign_and_trust_each_at_least_500_lots",
        "foreign_min_lots": Q2_CONTINUATION_MIN_LOTS,
        "trust_min_lots": Q2_CONTINUATION_MIN_LOTS,
    },
    "shared_gates": [
        "weekly_dual_buy",
        "q_at_least_0_02",
        "recent2_both_positive",
        "common_pass",
        "regime_price_gate",
    ],
    "adoption": {
        "owner_override_episode": Q2_ENTRY_POLICY_OWNER_OVERRIDE_EPISODE,
        "prospective_review_starts_after_episode": (
            Q2_ENTRY_POLICY_OWNER_OVERRIDE_EPISODE
        ),
        "prospective_review_episode_type": "fri_even_episode",
        "owner_override_counts_toward_prospective_review": False,
    },
}
# 所有價格衍生指標中最長的回看窗（交易日）。公司行動的取數範圍必須 ≥ 這個數字。
# 目前最長的是 MA20；加 ma60／布林／RSI／年線時**必須同步調大**，
# 否則會重演 2026-07-26 的上櫃 178 檔漏還原（回看窗 20 天但只抓觀察窗 5 天）。
MAX_LOOKBACK_DAYS = 20
USER_AGENT = {"User-Agent": "Mozilla/5.0 (biaotai-v2; official-market-data)"}
WEEKDAY_EN = ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")
WEEKDAY_ZH = ("一", "二", "三", "四", "五", "六", "日")
_TAXONOMY_PATH = Path(__file__).resolve().parent.parent / "data" / "sector-taxonomy.json"
DEFAULT_POLICY_PATH = (
    Path(__file__).resolve().parent.parent
    / "data"
    / "biaotai-policy-q34-r6-2026-08-09.json"
)
DEFAULT_SELECTION_POLICY_PATH = (
    Path(__file__).resolve().parent.parent
    / "data"
    / "biaotai-selection-policy-a2-r1-2026-08-15.json"
)
DEFAULT_EPISODE_REGISTRY_PATH = Path(__file__).resolve().parent.parent / "episode-registry.json"
DEFAULT_EPISODE_TYPES_PATH = Path(__file__).resolve().with_name("episode-types.json")
ISSUED_SHARES_FIELDS = {
    "上市": "已發行普通股數或TDR原股發行股數",
    "上櫃": "IssueShares",
}
REQUIRED_POLICY_FIELDS = {
    "schema_version",
    "policy_version",
    "q1_share_floor",
    "q1_weak_ntd_floor",
    "q3_share_floor",
    "q4_share_floor",
    "q4_narrative_ratio",
    "ranking",
    "q4_public_capacity",
    "q4_shadow_top_k",
    "same_quadrant_cooldown_complete_weeks",
    "review_after_valid_complete_weeks",
    "shares_source",
}
try:
    with _TAXONOMY_PATH.open(encoding="utf-8") as _taxonomy_handle:
        INDUSTRY_NAMES = json.load(_taxonomy_handle)["official_industry_fallback"]["names"]
except (FileNotFoundError, KeyError) as _taxonomy_error:
    raise SystemExit(
        f"找不到官方產業 fallback {_TAXONOMY_PATH}；不得讓 JS/Python 各自維護一份 map"
    ) from _taxonomy_error


class SignalEntryClass(str, Enum):
    """Q2 identity derived from prior published seats, never presentation copy."""

    NEW = "new"
    CONTINUATION = "continuation"


class Q2EntryGate(NamedTuple):
    policy_version: str
    entry_class: SignalEntryClass
    rule_id: str
    passed: bool

    def as_dict(self) -> dict[str, Any]:
        return {
            "policy_version": self.policy_version,
            "entry_class": self.entry_class.value,
            "rule_id": self.rule_id,
            "passed": self.passed,
        }


class DataAbort(RuntimeError):
    """官方資料日期、內容或覆蓋不符合規則時立即中止。"""


class CompanyProfileAsOfMismatch(DataAbort):
    """公司基本資料格式正確，但內嵌日期落後於 selection as-of。"""


def parse_iso_date(value: str) -> date:
    try:
        parsed = date.fromisoformat(value)
    except ValueError as exc:
        raise argparse.ArgumentTypeError(f"日期必須是 YYYY-MM-DD：{value}") from exc
    if parsed.year < 2000:
        raise argparse.ArgumentTypeError(f"拒絕可疑年份：{value}")
    return parsed


def parse_episode_ref(value: str) -> int:
    match = re.fullmatch(r"ep([1-9]\d*)", value, flags=re.IGNORECASE)
    if not match:
        raise argparse.ArgumentTypeError(f"集號要寫成 ep<N>（例如 ep44）：{value}")
    return int(match.group(1))


def compact(day: date) -> str:
    return day.strftime("%Y%m%d")


def slash(day: date) -> str:
    return day.strftime("%Y/%m/%d")


def date_label(day: date) -> str:
    return f"{day.isoformat()}({WEEKDAY_EN[day.weekday()]})"


def date_label_zh(day: date) -> str:
    return f"{day.isoformat()}（星期{WEEKDAY_ZH[day.weekday()]}）"


def roc_slash_to_iso(value: Any) -> str | None:
    match = re.fullmatch(r"\s*(\d{3})/(\d{2})/(\d{2})\s*", str(value or ""))
    if not match:
        return None
    return f"{int(match.group(1)) + 1911:04d}-{match.group(2)}-{match.group(3)}"


def roc_compact_to_iso(value: Any) -> str | None:
    digits = re.sub(r"\D", "", str(value or ""))
    if len(digits) != 7:
        return None
    return f"{int(digits[:3]) + 1911:04d}-{digits[3:5]}-{digits[5:7]}"


def roc_chinese_to_iso(value: Any) -> str | None:
    match = re.fullmatch(r"\s*(\d{3})年(\d{2})月(\d{2})日\s*", str(value or ""))
    if not match:
        return None
    return f"{int(match.group(1)) + 1911:04d}-{match.group(2)}-{match.group(3)}"


def strip_html(value: Any) -> str:
    return re.sub(r"<[^>]+>", "", str(value if value is not None else "")).strip()


def number(value: Any) -> float | None:
    raw = strip_html(value).replace(",", "").strip()
    if raw in {"", "--", "---", "X", "+", "-", "尚未公告"}:
        return None
    try:
        parsed = float(raw)
    except ValueError:
        return None
    return parsed if math.isfinite(parsed) else None


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def issued_common_shares(row: dict[str, Any], market: str) -> float:
    """Return the official issued-common-shares field; never derive a denominator.

    This is deliberately one small behavioral seam. The mutation gate replaces the
    marked assignment in a temporary copy with paid-in-capital/par and must turn red.
    """
    field = ISSUED_SHARES_FIELDS.get(market)
    if field is None:
        raise DataAbort(f"未知市場，無法選股數欄位：{market}")
    # ISSUED_SHARES_SOURCE: mutation gate anchors this exact direct-field read.
    value = number(row.get(field))
    if value is None or value <= 0:
        stock_id = str(
            row.get("公司代號") or row.get("SecuritiesCompanyCode") or "unknown"
        ).strip()
        raise DataAbort(
            f"{market} {stock_id} 專屬股數欄位 {field} 缺值／非正數；"
            "不得以實收資本額÷面額或 0 代替"
        )
    return value


def resolve_q4_disclosure(policy: dict[str, Any]) -> dict[str, Any] | None:
    """Return the card payload only when the required disclosure is complete."""
    if policy.get("q4_disclosure") != "required":
        return None
    payload = policy.get("q4_disclosure_payload")
    if not isinstance(payload, dict) or payload.get("requirement") != "required":
        return None

    historical = payload.get("historical_record")
    count_fields = (
        "published_count",
        "opened_count",
        "pending_count",
        "tie_count",
        "effective_denominator",
        "hit_count",
        "miss_count",
    )
    if not isinstance(historical, dict) or any(
        isinstance(historical.get(field), bool)
        or not isinstance(historical.get(field), int)
        or historical[field] < 0
        for field in count_fields
    ):
        return None
    if (
        historical["published_count"]
        != historical["opened_count"] + historical["pending_count"]
        or historical["opened_count"]
        != historical["tie_count"] + historical["effective_denominator"]
        or historical["effective_denominator"]
        != historical["hit_count"] + historical["miss_count"]
    ):
        return None

    if set(payload) != {
        "requirement",
        "record_source",
        "historical_record",
        "opened_pairs",
        "card_copy",
    }:
        return None
    source = payload.get("record_source")
    if (
        not isinstance(source, dict)
        or source.get("quadrant") != 4
        or source.get("join_key") != "call_id"
        or not isinstance(source.get("published_calls"), list)
        or not source["published_calls"]
        or not isinstance(source.get("verdicts"), list)
        or any(not isinstance(item, str) or not item for item in source["published_calls"] + source["verdicts"])
    ):
        return None

    pairs = payload.get("opened_pairs")
    if not isinstance(pairs, list):
        return None
    required_call_fields = {
        "call_id",
        "stock_id",
        "name",
        "excess_pp",
        "verdict",
    }
    calls: list[dict[str, Any]] = []
    for pair in pairs:
        if (
            not isinstance(pair, dict)
            or not str(pair.get("episode") or "").strip()
            or not isinstance(pair.get("calls"), list)
            or not pair["calls"]
        ):
            return None
        calls.extend(pair["calls"])
    if len(calls) != historical["opened_count"]:
        return None
    for call in calls:
        if (
            not isinstance(call, dict)
            or set(call) != required_call_fields
            or not str(call["call_id"]).strip()
            or not str(call["stock_id"]).strip()
            or not str(call["name"]).strip()
            or call["verdict"] not in {"大中", "中", "平手", "失準"}
            or isinstance(call["excess_pp"], bool)
            or not isinstance(call["excess_pp"], (int, float))
            or not math.isfinite(float(call["excess_pp"]))
        ):
            return None
    if len({str(call["call_id"]) for call in calls}) != len(calls):
        return None
    if sum(call["verdict"] in {"大中", "中"} for call in calls) != historical["hit_count"]:
        return None
    if sum(call["verdict"] == "平手" for call in calls) != historical["tie_count"]:
        return None
    if sum(call["verdict"] == "失準" for call in calls) != historical["miss_count"]:
        return None

    expected_copy = (
        f"④ 歷史發布 {historical['published_count']} 筆，其中 "
        f"{historical['pending_count']} 筆尚未開獎；已開獎 "
        f"{historical['opened_count']} 筆為 {historical['hit_count']} 中、"
        f"{historical['tie_count']} 平手、{historical['miss_count']} 失準。"
    )
    if payload.get("card_copy") != expected_copy:
        return None
    return payload


def load_policy(path: Path) -> tuple[dict[str, Any], str]:
    if not path.exists():
        raise DataAbort(f"找不到誰先表態 policy：{path}")
    try:
        policy = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise DataAbort(f"誰先表態 policy 無法解析：{path}：{exc}") from exc
    if not isinstance(policy, dict):
        raise DataAbort(f"誰先表態 policy 必須是 JSON object：{path}")
    missing = sorted(REQUIRED_POLICY_FIELDS - set(policy))
    if missing:
        raise DataAbort(f"誰先表態 policy 缺欄位：{', '.join(missing)}")
    if policy["schema_version"] != 1:
        raise DataAbort(f"不支援的 policy schema：{policy['schema_version']}")
    if policy["shares_source"] != "issued_common_shares_field":
        raise DataAbort("shares_source 只能是 issued_common_shares_field")
    if policy["ranking"] != "weak_share_ratio":
        raise DataAbort("ranking 只能是 weak_share_ratio")
    disclosure_mode = policy.get("q4_disclosure")
    if (
        disclosure_mode is not None
        and disclosure_mode is not False
        and disclosure_mode != "required"
    ):
        raise DataAbort("policy q4_disclosure 只能是 required、false 或未設")
    if disclosure_mode == "required" and resolve_q4_disclosure(policy) is None:
        raise DataAbort("policy q4_disclosure=required 但歷史揭露 payload 不完整")
    for key in ("q1_share_floor", "q3_share_floor", "q4_share_floor"):
        value = policy[key]
        if isinstance(value, bool) or not isinstance(value, (int, float)) or value <= 0:
            raise DataAbort(f"policy {key} 必須是正數")
    if (
        isinstance(policy["q1_weak_ntd_floor"], bool)
        or not isinstance(policy["q1_weak_ntd_floor"], (int, float))
        or policy["q1_weak_ntd_floor"] <= 0
    ):
        raise DataAbort("policy q1_weak_ntd_floor 必須是正數")
    if (
        isinstance(policy["q4_narrative_ratio"], bool)
        or not isinstance(policy["q4_narrative_ratio"], (int, float))
        or policy["q4_narrative_ratio"] <= 0
    ):
        raise DataAbort("policy q4_narrative_ratio 必須是正數")
    for key in (
        "q4_public_capacity",
        "q4_shadow_top_k",
        "same_quadrant_cooldown_complete_weeks",
        "review_after_valid_complete_weeks",
    ):
        value = policy[key]
        if isinstance(value, bool) or not isinstance(value, int) or value < 0:
            raise DataAbort(f"policy {key} 必須是非負整數")
    return policy, sha256_file(path)


def _repo_relative_path(path: Path) -> str:
    """把路徑寫成相對 podcast/ 的形式；落在 podcast/ 外就退回檔名。

    2026-08-21：舊版寫 `str(path.resolve())`，於是 ep46/biaotai-scan.json 這種
    tracked artifact 裡存著 `/Users/<人名>/app/test/...`，只在一台機器上有效。
    """
    podcast_root = Path(__file__).resolve().parent.parent
    resolved = Path(path).resolve()
    try:
        return str(resolved.relative_to(podcast_root))
    except ValueError:
        return resolved.name


def load_selection_policy(path: Path) -> tuple[dict[str, Any], str]:
    """Load the provisional A2 selection contract as a separately hash-bound policy."""
    if not path.exists():
        raise DataAbort(f"找不到 A2 selection policy：{path}")
    try:
        policy = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise DataAbort(f"A2 selection policy 無法解析：{path}：{exc}") from exc
    if not isinstance(policy, dict) or policy.get("schema_version") != 1:
        raise DataAbort("A2 selection policy 必須是 schema_version=1 的 JSON object")
    if policy.get("policy_version") != "a2-provisional-r1-2026-08-15":
        raise DataAbort("A2 selection policy_version 不符")
    if policy.get("q1_ranking") != [
        "weak_share_ratio_desc",
        "q_weaker_side_over_adv_desc",
        "weak_ntd_desc",
        "persistence_desc",
        "stock_id_asc",
    ]:
        raise DataAbort("A2 Q1 ranking 必須是 weak_share→q→weak_ntd→persistence→stock_id")
    if policy.get("sector_concentration") != {
        "selection_gate": False,
        "mode": "disclosure_only",
        "capacity_effect": "none",
    }:
        raise DataAbort("A2 產業集中只能揭露，不得影響選股")
    if policy.get("q3_semantics", {}).get("machine_key") != (
        "foreign_trust_dual_sell_price_not_materially_lagging_market"
    ):
        raise DataAbort("A2 Q3 machine semantics 不符")
    if policy.get("selected_prefix_preflight", {}).get("contract_version") != (
        "selected-prefix-preflight-v1"
    ):
        raise DataAbort("A2 selected-prefix preflight contract 不符")
    capacities = policy.get("public_capacity")
    if capacities != {"q1": 2, "q2": 2, "q3": 2, "q4": 2}:
        raise DataAbort("A2 每格公開席次必須固定為 0–2")
    return policy, sha256_file(path)


def load_episode_contract_snapshot(
    *,
    episode: int,
    selection_slot_date: date,
    registry_path: Path,
    types_path: Path,
) -> dict[str, Any]:
    """Load the canonical episode registry/type; never infer slot from episode parity."""
    try:
        registry = json.loads(registry_path.read_text(encoding="utf-8"))
        episode_types = json.loads(types_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise DataAbort(f"canonical episode contract 無法解析：{exc}") from exc
    episode_arg = f"ep{episode}"
    entry = registry.get("episodes", {}).get(episode_arg)
    if not isinstance(entry, dict) or entry.get("episode") != episode:
        raise DataAbort(f"episode registry 裡 {episode_arg} 不存在；禁止 parity fallback")
    slot_type = entry.get("slot_type")
    type_snapshot = episode_types.get("types", {}).get(slot_type)
    if (
        slot_type not in {"wed", "fri"}
        or not isinstance(type_snapshot, dict)
        or type_snapshot.get("id") != slot_type
        or type_snapshot.get("expected_weekday") != slot_type
    ):
        raise DataAbort(f"{episode_arg} canonical slot/type contract 不一致")
    if slot_type == "fri":
        exception = entry.get("exception")
        raw_slot = (
            entry.get("air_date")
            if exception is None
            else exception.get("original_slot")
            if isinstance(exception, dict)
            else None
        )
        try:
            canonical_slot = date.fromisoformat(str(raw_slot)[:10])
        except ValueError as exc:
            source = (
                "air_date"
                if exception is None
                else "exception.original_slot"
            )
            raise DataAbort(
                f"{episode_arg} registry {source} 缺有效 YYYY-MM-DD"
            ) from exc
        if canonical_slot.weekday() != 4:
            raise DataAbort(
                f"{episode_arg} canonical Friday selection slot 不是 calendar Friday"
            )
        if canonical_slot != selection_slot_date:
            raise DataAbort(
                f"--week-end {selection_slot_date.isoformat()} 未綁定 "
                f"{episode_arg} canonical selection slot {canonical_slot.isoformat()}"
            )
    payload = {
        "contract_version": EPISODE_CONTRACT_VERSION,
        "episode": episode_arg,
        "slot_type": slot_type,
        "registry_entry": entry,
        "type_snapshot": type_snapshot,
        "source_hashes": {
            "episode_registry": sha256_file(registry_path),
            "episode_types": sha256_file(types_path),
        },
    }
    return {**payload, "snapshot_sha256": canonical_payload_sha256(payload)}


def materialize_selected_prefix_receipt(
    path: Path,
    *,
    ranked_rows: dict[str, list[dict[str, Any]]],
    selection_slot_date: date,
    market_as_of_date: date,
    selection_policy_sha256: str,
    episode_contract_snapshot_sha256: str | None = None,
    market_calendar_snapshot_sha256: str | None = None,
    owner_override_exclusion: dict[str, Any] | None = None,
    shadow_ranked_rows: list[dict[str, Any]] | None = None,
    experiment_required: bool = False,
    experiment_snapshot_sha256: str | None = None,
    experiment_issuance_contract: dict[str, Any] | None = None,
) -> tuple[dict[str, Any], dict[str, list[dict[str, Any]]]]:
    """Fail closed while materializing a runner receipt into the canonical scan."""
    try:
        episode_root = path.parent.resolve(strict=True)
        receipt_realpath = path.resolve(strict=True)
        receipt_realpath.relative_to(episode_root)
    except (OSError, ValueError) as exc:
        raise DataAbort(
            "selected-prefix receipt realpath 逃出 episode canonical raw root"
        ) from exc
    try:
        receipt = json.loads(receipt_realpath.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise DataAbort(f"selected-prefix receipt 無法解析：{path}：{exc}") from exc
    if not isinstance(receipt, dict):
        raise DataAbort("selected-prefix receipt 必須是 JSON object")
    if (
        receipt.get("contract_version") != "selected-prefix-preflight-v1"
        or receipt.get("gate") != "PASS"
    ):
        raise DataAbort("selected-prefix receipt 未 PASS")
    expected_slot = selection_slot_date.isoformat()
    expected_as_of = market_as_of_date.isoformat()
    expected_exclusive = (market_as_of_date + timedelta(days=1)).isoformat()
    ranked_ids_by_quadrant = {
        quadrant: [str(row["stock_id"]) for row in rows]
        for quadrant, rows in ranked_rows.items()
    }
    expected_selection_snapshot = canonical_payload_sha256({
        "selection_slot_date": expected_slot,
        "market_as_of_date": expected_as_of,
        "selection_policy_sha256": selection_policy_sha256,
        "provisional_rankings": ranked_ids_by_quadrant,
    })
    if (
        receipt.get("selection_slot_date") != expected_slot
        or receipt.get("market_as_of_date") != expected_as_of
        or receipt.get("as_of_date") != expected_as_of
        or receipt.get("end_date_exclusive") != expected_exclusive
    ):
        raise DataAbort("selected-prefix receipt 日期與 selection week 不一致")
    hashes = receipt.get("source_hashes")
    if (
        not isinstance(hashes, dict)
        or hashes.get("selection_policy") != selection_policy_sha256
        or hashes.get("selection_snapshot") != expected_selection_snapshot
        or not hashes
        or any(not re.fullmatch(r"[0-9a-f]{64}", str(value)) for value in hashes.values())
    ):
        raise DataAbort("selected-prefix receipt source hash 缺失或不一致")

    expected_exclusion = owner_override_exclusion
    if (
        not isinstance(expected_exclusion, dict)
        or receipt.get("owner_override_exclusion") != expected_exclusion
        or receipt.get("ep46_excluded_from_validation")
        is not expected_exclusion.get("excluded")
    ):
        raise DataAbort("selected-prefix receipt owner override exclusion 不一致")

    if experiment_required:
        snapshot_name = receipt.get("first_pass_snapshot_path")
        if (
            not isinstance(snapshot_name, str)
            or not snapshot_name
            or Path(snapshot_name).name != snapshot_name
        ):
            raise DataAbort("prospective receipt 缺安全 first-pass snapshot path")
        first_pass_candidate = episode_root / snapshot_name
        try:
            first_pass_path = first_pass_candidate.resolve(strict=True)
            first_pass_path.relative_to(episode_root)
            first_pass_raw = first_pass_path.read_bytes()
        except (OSError, ValueError) as exc:
            raise DataAbort(
                "first-pass snapshot realpath 逃出 episode canonical raw root："
                f"{first_pass_candidate}：{exc}"
            ) from exc
        first_pass_sha256 = hashlib.sha256(first_pass_raw).hexdigest()
        if (
            receipt.get("scan_sha256") != first_pass_sha256
            or hashes.get("first_pass_scan") != first_pass_sha256
        ):
            raise DataAbort("receipt.scan_sha256 未綁 immutable first-pass raw bytes")
        verifier = Path(__file__).resolve().with_name("preflight-new-call.mjs")
        completed = subprocess.run(
            [
                "node",
                str(verifier),
                "--scan",
                str(first_pass_path),
                "--verify-receipt",
                str(path),
            ],
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            check=False,
        )
        if completed.returncode != 0:
            detail = (completed.stderr or completed.stdout).strip()
            raise DataAbort(f"selected-prefix immutable replay verifier FAIL：{detail}")

    selected: dict[str, list[dict[str, Any]]] = {}
    for quadrant in ("q1", "q2", "q3", "q4"):
        lane = receipt.get("quadrants", {}).get(quadrant)
        rows = ranked_rows[quadrant]
        ranked_ids = ranked_ids_by_quadrant[quadrant]
        if (
            not isinstance(lane, dict)
            or lane.get("capacity") != 2
            or not isinstance(lane.get("resolved_prefix"), list)
            or not isinstance(lane.get("selected_stock_ids"), list)
        ):
            raise DataAbort(f"selected-prefix receipt {quadrant} schema/capacity 不符")
        prefix = lane["resolved_prefix"]
        prefix_ids = [str(row.get("stock_id", "")) for row in prefix]
        if prefix_ids != ranked_ids[: len(prefix_ids)]:
            raise DataAbort(f"selected-prefix receipt {quadrant} 不是 ranked prefix")
        statuses = [row.get("status") for row in prefix]
        if any(status not in {"PASS", "HARD_BLOCK", "UNKNOWN"} for status in statuses):
            raise DataAbort(f"selected-prefix receipt {quadrant} status 非 contract enum")
        if "UNKNOWN" in statuses:
            raise DataAbort(f"selected-prefix receipt {quadrant} 含 UNKNOWN")
        expected_ids = [
            stock_id
            for stock_id, status in zip(prefix_ids, statuses)
            if status == "PASS"
        ][:2]
        if [str(value) for value in lane["selected_stock_ids"]] != expected_ids:
            raise DataAbort(f"selected-prefix receipt {quadrant} selected ids 不一致")
        if len(expected_ids) < 2 and len(prefix_ids) < len(ranked_ids):
            raise DataAbort(f"selected-prefix receipt {quadrant} 未填滿卻提前停止")
        by_id = {str(row["stock_id"]): row for row in rows}
        selected[quadrant] = [by_id[stock_id] for stock_id in expected_ids]

    experiment = receipt.get("selection_experiment")
    if experiment_required and not isinstance(experiment, dict):
        raise DataAbort(
            "prospective issuance 缺 selection_experiment union freeze；不得事後回補"
        )
    if isinstance(experiment, dict):
        shadow_rows = shadow_ranked_rows or []
        shadow_ranked_ids = [str(row["stock_id"]) for row in shadow_rows]
        if (
            len(shadow_ranked_ids) != len(ranked_ids_by_quadrant["q1"])
            or sorted(shadow_ranked_ids)
            != sorted(ranked_ids_by_quadrant["q1"])
        ):
            raise DataAbort(
                "selection_experiment A1/A2 必須凍結同一 Q1 candidate set"
            )
        expected_issuance_contract = experiment_issuance_contract
        if not isinstance(expected_issuance_contract, dict):
            raise DataAbort("selection_experiment 缺 issuance-time outcome contract")
        expected_issuance_contract_sha256 = canonical_payload_sha256(
            expected_issuance_contract
        )
        expected_experiment_snapshot = selection_experiment_snapshot_sha256(
            selection_slot_date=selection_slot_date,
            market_as_of_date=market_as_of_date,
            selection_policy_sha256=selection_policy_sha256,
            episode_contract_snapshot_sha256=str(
                episode_contract_snapshot_sha256 or ""
            ),
            market_calendar_snapshot_sha256=str(
                market_calendar_snapshot_sha256 or ""
            ),
            owner_override_exclusion=expected_exclusion,
            live_ranked_stock_ids=ranked_ids_by_quadrant["q1"],
            shadow_ranked_stock_ids=shadow_ranked_ids,
            issuance_contract=expected_issuance_contract,
        )
        if experiment_snapshot_sha256 not in (
            None,
            expected_experiment_snapshot,
        ):
            raise DataAbort("scanner 計算的 experiment snapshot 發生內部漂移")
        evaluations = receipt.get("evaluations")
        if not isinstance(evaluations, dict):
            raise DataAbort("selection_experiment receipt 缺 shared evaluations")
        if (
            experiment.get("contract_version")
            != SELECTION_EXPERIMENT_CONTRACT_VERSION
            or experiment.get("experiment_id") != SELECTION_EXPERIMENT_ID
            or experiment.get("phase") != "FROZEN"
            or experiment.get("required_for_paired_evaluation")
            is not experiment_required
            or experiment.get("experiment_snapshot_sha256")
            != expected_experiment_snapshot
            or experiment.get("issuance_contract") != expected_issuance_contract
            or experiment.get("issuance_contract_sha256")
            != expected_issuance_contract_sha256
            or hashes.get("experiment_snapshot")
            != expected_experiment_snapshot
            or hashes.get("experiment_issuance_contract")
            != expected_issuance_contract_sha256
        ):
            raise DataAbort("selection_experiment contract/snapshot 與本週 issuance 不一致")

        def validate_experiment_roster(
            roster_key: str,
            expected_ranked_ids: list[str],
            *,
            allow_unknown: bool,
        ) -> tuple[str, list[str], list[str]]:
            roster = experiment.get("rosters", {}).get(roster_key)
            if not isinstance(roster, dict):
                raise DataAbort(f"selection_experiment 缺 roster：{roster_key}")
            ranked_ids = [str(value) for value in roster.get("ranked_stock_ids", [])]
            resolution = roster.get("resolution")
            if ranked_ids != expected_ranked_ids or not isinstance(resolution, dict):
                raise DataAbort(f"selection_experiment {roster_key} ranking/resolution 不一致")
            if resolution.get("capacity") != 2:
                raise DataAbort(f"selection_experiment {roster_key} capacity 不符")
            prefix = resolution.get("resolved_prefix")
            actual = [
                str(value)
                for value in roster.get("actual_selected_stock_ids", [])
            ]
            selected_ids = [
                str(value)
                for value in resolution.get("selected_stock_ids", [])
            ]
            if not isinstance(prefix, list) or actual != selected_ids:
                raise DataAbort(f"selection_experiment {roster_key} actual roster 不一致")
            prefix_ids = [str(row.get("stock_id", "")) for row in prefix]
            statuses = [row.get("status") for row in prefix]
            if prefix_ids != expected_ranked_ids[:len(prefix_ids)]:
                raise DataAbort(f"selection_experiment {roster_key} 不是 ranked prefix")
            if any(
                status not in {"PASS", "HARD_BLOCK", "UNKNOWN"}
                for status in statuses
            ):
                raise DataAbort(f"selection_experiment {roster_key} status 非 enum")
            if any(
                evaluations.get(stock_id, {}).get("status") != status
                for stock_id, status in zip(prefix_ids, statuses)
            ):
                raise DataAbort(
                    f"selection_experiment {roster_key} 未共用 receipt evaluation"
                )
            unknown = "UNKNOWN" in statuses
            if unknown and not allow_unknown:
                raise DataAbort(f"selection_experiment {roster_key} 含 UNKNOWN")
            expected_selected = [
                stock_id
                for stock_id, status in zip(prefix_ids, statuses)
                if status == "PASS"
            ][:2]
            expected_gate = "FAIL" if unknown else "PASS"
            if (
                selected_ids != expected_selected
                or resolution.get("gate") != expected_gate
                or (unknown and statuses[-1] != "UNKNOWN")
                or (
                    not unknown
                    and len(expected_selected) < 2
                    and len(prefix_ids) < len(expected_ranked_ids)
                )
            ):
                raise DataAbort(f"selection_experiment {roster_key} prefix/gate 不一致")
            return expected_gate, prefix_ids, selected_ids

        gate_a2, live_prefix_ids, live_actual = validate_experiment_roster(
            "a2_live",
            ranked_ids_by_quadrant["q1"],
            allow_unknown=False,
        )
        gate_a1, shadow_prefix_ids, _shadow_actual = validate_experiment_roster(
            "a1_shadow",
            shadow_ranked_ids,
            allow_unknown=True,
        )
        expected_live_actual = [
            str(row["stock_id"]) for row in selected["q1"]
        ]
        if live_actual != expected_live_actual:
            raise DataAbort("selection_experiment A2 actual roster 與 live q1 不一致")
        expected_union_ranked = list(dict.fromkeys(
            ranked_ids_by_quadrant["q1"] + shadow_ranked_ids
        ))
        expected_union_resolved = list(dict.fromkeys(
            live_prefix_ids + shadow_prefix_ids
        ))
        if (
            experiment.get("gate_a2") != gate_a2
            or experiment.get("gate_a1") != gate_a1
            or experiment.get("union_ranked_stock_ids") != expected_union_ranked
            or experiment.get("union_resolved_stock_ids") != expected_union_resolved
        ):
            raise DataAbort("selection_experiment per-roster gate／union roster 不一致")
        paired_admissible = (
            gate_a2 == "PASS"
            and gate_a1 == "PASS"
            and expected_exclusion.get("excluded") is False
        )
        expected_reason = None if paired_admissible else (
            "owner_override_excluded"
            if expected_exclusion.get("excluded") is True
            else "a2_prefix_incomplete" if gate_a2 != "PASS" else "a1_prefix_incomplete"
        )
        if (
            experiment.get("paired_admissible") is not paired_admissible
            or experiment.get("paired_inadmissible_reason") != expected_reason
        ):
            raise DataAbort("selection_experiment paired admissibility 不一致")
        shared_proof = str(experiment.get("shared_source_proof_sha256") or "")
        source_hashes = receipt.get("source_hashes")
        request_hashes = receipt.get("request_hashes")
        if (
            not re.fullmatch(r"[0-9a-f]{64}", shared_proof)
            or not isinstance(source_hashes, dict)
            or not isinstance(request_hashes, dict)
        ):
            raise DataAbort("selection_experiment shared source proof 缺失")
        expected_shared_proof = canonical_payload_sha256({
            "scan_sha256": receipt.get("scan_sha256"),
            "selection_slot_date": expected_slot,
            "market_as_of_date": expected_as_of,
            "end_date_exclusive": expected_exclusive,
            "union_resolved_stock_ids": expected_union_resolved,
            "source_hashes": dict(sorted(source_hashes.items())),
            "request_hashes": dict(sorted(request_hashes.items())),
            "source_evidence": receipt.get("source_evidence"),
            "evaluations": receipt.get("evaluations"),
        })
        if shared_proof != expected_shared_proof or any(
            experiment["rosters"][key].get("source_proof_sha256")
            != shared_proof
            for key in ("a2_live", "a1_shadow")
        ):
            raise DataAbort("selection_experiment 兩 roster 未共用同一 source proof")
    return receipt, selected


def first_number(value: Any) -> float | None:
    """取含單位字串中的第一個數字，例如 `0.12 元／股`。"""
    match = re.search(r"-?[\d,]+(?:\.\d+)?", strip_html(value))
    return number(match.group(0)) if match else None


def event_date(event: dict[str, Any]) -> date | None:
    raw = str(event.get("date", ""))[:10]
    try:
        return date.fromisoformat(raw)
    except ValueError:
        return None


def return_window_events(
    events: Iterable[dict[str, Any]], price_start: date, week_end: date
) -> list[dict[str, Any]]:
    """只留基期收盤之後、期末收盤之前（含）的公司行動。

    MA20 需要更長的 action window，但那個長窗不能直接拿來算本段報酬。
    EP41 重現：基期 2026-07-24(Fri)，若把 2026-07-20(Mon) 的配股也算進去，
    青雲 5386 會由 raw -15.91% 被假還原成 +26.72%。
    """
    return sorted(
        (
            event for event in events
            if (day := event_date(event)) is not None and price_start < day <= week_end
        ),
        key=lambda event: str(event["date"]),
    )


def adjusted_total_return_pct(
    start_close: float, end_close: float, events: Iterable[dict[str, Any]]
) -> float:
    """除權息還原總報酬；多事件依日期序累乘持股、累計現金流。

    單一純現金事件退化為 (P1 + cash) / P0 - 1；
    含配股退化為 (P1 * (1 + stock_ratio) + cash) / P0 - 1。
    現增假設按原持股比例參與：認購款列負現金流、取得的新股列入期末持股。
    """
    shares = 1.0
    cashflow = 0.0
    for event in sorted(events, key=lambda item: str(item.get("date", ""))):
        held_before = shares
        cash = float(event.get("cash_dividend", 0.0) or 0.0)
        stock_ratio = float(event.get("stock_dividend_ratio", 0.0) or 0.0)
        subscription_ratio = float(event.get("subscription_ratio", 0.0) or 0.0)
        subscription_price = float(event.get("subscription_price", 0.0) or 0.0)
        cashflow += held_before * cash
        cashflow -= held_before * subscription_ratio * subscription_price
        shares = held_before * (1.0 + stock_ratio + subscription_ratio)
    return ((end_close * shares + cashflow) / start_close - 1.0) * 100.0


# 普通股判定規則改讀共享宣告檔（R32 三方定案：規則檔＋parity gate＋canary）。
# 不在這裡手刻，也不被 JS subprocess 呼叫——兩邊各自實作但同讀這份，
# 等價性由 tools/check-predicate-parity.mjs 對當日完整母體機械證明。
_RULE_PATH = Path(__file__).resolve().parent.parent / "data" / "ordinary-share-rule.json"
try:
    with _RULE_PATH.open(encoding="utf-8") as _fh:
        ORDINARY_RULE = json.load(_fh)
except FileNotFoundError as _e:  # 規則檔是硬相依，缺了不得用預設值繼續
    raise SystemExit(f"找不到普通股規則檔 {_RULE_PATH}；不得用寫死的預設值繼續") from _e

ORDINARY_CODE_RE = re.compile(ORDINARY_RULE["conditions"]["code_pattern"])
EXCLUDED_INDUSTRY_CODES = set(ORDINARY_RULE["conditions"]["excluded_industry_codes"])
# 舊名保留給既有引用；值來自規則檔不再寫死
DEPOSITARY_RECEIPT_INDUSTRY = next(iter(EXCLUDED_INDUSTRY_CODES), "91")


def is_common_stock(stock_id: str) -> bool:
    """四碼數字。注意這只是**字形**判斷，擋不掉 TDR——TDR 也是四碼（91xx）。

    真正的證券類型判斷要配 `is_ordinary_share()`（需要官方公司基本資料的產業別）。
    """
    return bool(re.fullmatch(r"[1-9]\d{3}", stock_id))


def is_ordinary_share(stock_id: str, company: dict[str, Any] | None) -> bool:
    """普通股判斷：四碼字形 + 官方產業別不是存託憑證。

    company 來自 fetch_company_maps（TWSE t187ap03_L／TPEx mopsfin_t187ap03_O）。
    查不到公司基本資料就不算普通股——寧可漏收也不要把非普通股放進全市場排名。
    """
    if not ORDINARY_CODE_RE.fullmatch(stock_id):
        return False
    if ORDINARY_RULE["conditions"].get("must_exist_in_official_master") and not company:
        return False
    return str(company.get("industry_code", "")).strip() not in EXCLUDED_INDUSTRY_CODES


def clamp(value: float, low: float = 0.0, high: float = 1.0) -> float:
    return max(low, min(high, value))


def weak_share_ratio(
    foreign_lots: float, trust_lots: float, issued_shares: float
) -> float:
    if not math.isfinite(issued_shares) or issued_shares <= 0:
        raise DataAbort("已發行普通股數缺值／非正數；股本比不得降級成 0")
    return min(abs(foreign_lots), abs(trust_lots)) * 1000.0 / issued_shares


def evaluate_q2_entry_gate(
    *,
    entry_class: SignalEntryClass,
    foreign_lots: float,
    trust_lots: float,
    raw_return_pct: float,
) -> Q2EntryGate:
    """Evaluate Q2's class-specific gate without consulting presentation labels."""
    if not isinstance(entry_class, SignalEntryClass):
        raise TypeError("entry_class 必須是 SignalEntryClass，不得用 status label 推斷")
    if entry_class is SignalEntryClass.NEW:
        return Q2EntryGate(
            policy_version=Q2_ENTRY_POLICY_VERSION,
            entry_class=entry_class,
            rule_id="q2_new_raw_weekly_return_gt_20",
            passed=raw_return_pct > Q2_NEW_ENTRY_RAW_RETURN_THRESHOLD_PCT,
        )
    return Q2EntryGate(
        policy_version=Q2_ENTRY_POLICY_VERSION,
        entry_class=entry_class,
        rule_id="q2_continuation_foreign_and_trust_each_at_least_500_lots",
        passed=(
            foreign_lots >= Q2_CONTINUATION_MIN_LOTS
            and trust_lots >= Q2_CONTINUATION_MIN_LOTS
        ),
    )


def evaluate_quadrants_1_2(
    *,
    foreign_lots: float,
    trust_lots: float,
    recent2_foreign_lots: float,
    recent2_trust_lots: float,
    q: float | None,
    raw_return_pct: float,
    end_close: float,
    issued_shares: float,
    liquidity_pass: bool,
    price_floor_pass: bool,
    corporate_action_verified: bool,
    regime_price_gate_pass: bool,
    policy: dict[str, Any],
    entry_class: SignalEntryClass,
    adjusted_return_pct: float | None = None,
    corporate_action_present: bool = False,
    selection_policy: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Evaluate ①/② with a typed entry class for Q2's class-specific gate.

    Every caller must pass a typed class. Production derives it from prior formally
    published Q2 seats; presentation copy never participates in eligibility.
    """
    common_pass = all((
        liquidity_pass,
        price_floor_pass,
        corporate_action_verified,
    ))
    weekly_dual_buy = foreign_lots > 0 and trust_lots > 0
    q_pass = q is not None and q >= 0.02
    recent2_pass = recent2_foreign_lots > 0 and recent2_trust_lots > 0
    share_ratio = weak_share_ratio(foreign_lots, trust_lots, issued_shares)
    weak_ntd = min(abs(foreign_lots), abs(trust_lots)) * 1000.0 * end_close
    raw_price_stage = "q1" if raw_return_pct <= 3.0 else "q2"
    price_stage_basis = "legacy_raw_return_pct"
    price_stage_return_pct: float | None = raw_return_pct
    if selection_policy is not None:
        if not corporate_action_verified:
            price_stage_basis = "UNKNOWN"
            price_stage_return_pct = None
        elif corporate_action_present:
            price_stage_basis = "adjusted_return_pct"
            price_stage_return_pct = adjusted_return_pct
        else:
            price_stage_basis = "raw_return_pct"
    q1_price_band_pass = (
        price_stage_return_pct is not None
        and abs(price_stage_return_pct) <= 3.0
    )
    if selection_policy is None:
        price_stage = raw_price_stage
    elif q1_price_band_pass:
        price_stage = "q1"
    elif price_stage_return_pct is None:
        price_stage = "UNKNOWN"
    elif raw_return_pct > 3.0:
        price_stage = "q2"
    else:
        price_stage = "outside"
    q1_scale_pass = (
        share_ratio >= float(policy["q1_share_floor"])
        and weak_ntd >= float(policy["q1_weak_ntd_floor"])
    )
    q2_continuation_lots_gate_pass = (
        foreign_lots >= Q2_CONTINUATION_MIN_LOTS
        and trust_lots >= Q2_CONTINUATION_MIN_LOTS
    )
    q2_entry_gate = evaluate_q2_entry_gate(
        entry_class=entry_class,
        foreign_lots=foreign_lots,
        trust_lots=trust_lots,
        raw_return_pct=raw_return_pct,
    )
    authoritative_price_stage_gate_pass = (
        q1_scale_pass if price_stage == "q1"
        else q2_entry_gate.passed if price_stage == "q2"
        else False
    )
    trigger = all((
        weekly_dual_buy,
        q_pass,
        recent2_pass,
        authoritative_price_stage_gate_pass,
        common_pass,
        regime_price_gate_pass,
    ))
    return {
        "trigger": trigger,
        "raw_price_stage": raw_price_stage,
        "price_stage": price_stage,
        "price_stage_basis": price_stage_basis,
        # Gate decisions above use the full-precision value. The evidence contract is
        # canonical rounded-6 so q12 and metrics cannot serialize different decimals.
        "price_stage_return_pct": rounded(price_stage_return_pct, 6),
        "q1_price_band_pass": q1_price_band_pass,
        "weekly_dual_buy": weekly_dual_buy,
        "q_at_least_0_02": q_pass,
        "recent2_both_positive": recent2_pass,
        "common_pass": common_pass,
        "regime_price_gate": regime_price_gate_pass,
        "weak_share_ratio": share_ratio,
        "weak_ntd": weak_ntd,
        "q1_share_floor_pass": share_ratio >= float(policy["q1_share_floor"]),
        "q1_weak_ntd_floor_pass": weak_ntd >= float(policy["q1_weak_ntd_floor"]),
        "q1_scale_pass": q1_scale_pass,
        "q2_foreign_at_least_500": foreign_lots >= Q2_CONTINUATION_MIN_LOTS,
        "q2_trust_at_least_500": trust_lots >= Q2_CONTINUATION_MIN_LOTS,
        "q2_continuation_lots_gate_pass": q2_continuation_lots_gate_pass,
        "entry_class": entry_class.value,
        "q2_new_raw_return_gt_20": (
            raw_return_pct > Q2_NEW_ENTRY_RAW_RETURN_THRESHOLD_PCT
        ),
        "q2_entry_gate": q2_entry_gate.as_dict(),
        "q2_entry_gate_pass": q2_entry_gate.passed,
        "authoritative_price_stage_gate_pass": (
            authoritative_price_stage_gate_pass
        ),
    }


def evaluate_quadrants_3_4(
    *,
    foreign_lots: float,
    trust_lots: float,
    recent2_foreign_lots: float,
    recent2_trust_lots: float,
    issued_shares: float,
    raw_return_pct: float,
    excess_pct_points: float,
    liquidity_pass: bool,
    price_floor_pass: bool,
    corporate_action_verified: bool,
    policy: dict[str, Any],
) -> dict[str, Any]:
    """Evaluate the Round 6 quadrant ③/④ gates on one stock-week."""
    common_pass = all((
        liquidity_pass,
        price_floor_pass,
        corporate_action_verified,
    ))
    share_ratio = weak_share_ratio(foreign_lots, trust_lots, issued_shares)
    weak_lots = min(abs(foreign_lots), abs(trust_lots))
    strong_lots = max(abs(foreign_lots), abs(trust_lots))
    flow_out = {
        "weekly_dual_sell": foreign_lots < 0 and trust_lots < 0,
        "recent2_dual_sell": (
            recent2_foreign_lots < 0 and recent2_trust_lots < 0
        ),
        "near_market_before_drop": abs(excess_pct_points) <= 5.0,
        "common_pass": common_pass,
        "weak_share_at_least_floor": (
            share_ratio >= float(policy["q3_share_floor"])
        ),
    }
    flow_out["trigger"] = all(flow_out.values())
    divergence = {
        "weekly_opposite_sides": foreign_lots * trust_lots < 0,
        "recent2_preserves_sides": (
            recent2_foreign_lots * foreign_lots > 0
            and recent2_trust_lots * trust_lots > 0
        ),
        "price_stuck_within_3pct": abs(raw_return_pct) <= 3.0,
        "common_pass": common_pass,
        "weak_share_at_least_floor": (
            share_ratio >= float(policy["q4_share_floor"])
        ),
        "narrative_weak_side_comparable": (
            float(policy["q4_narrative_ratio"]) * weak_lots >= strong_lots
        ),
    }
    divergence["trigger"] = all(divergence.values())
    return {
        "bucket": (
            "flow_out" if flow_out["trigger"]
            else "divergence" if divergence["trigger"]
            else None
        ),
        "ranking_score": share_ratio,
        "weak_share_ratio": share_ratio,
        "weak_lots": weak_lots,
        "strong_lots": strong_lots,
        "flow_out": flow_out,
        "divergence": divergence,
    }


def rounded(value: float | None, digits: int = 4) -> float | None:
    return None if value is None else round(value, digits)


def atomic_write_json(path: Path, payload: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile("w", encoding="utf-8", dir=path.parent, delete=False) as handle:
        json.dump(payload, handle, ensure_ascii=False, indent=2)
        handle.write("\n")
        temporary = Path(handle.name)
    temporary.chmod(0o644)
    temporary.replace(path)


def atomic_write_text(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile("w", encoding="utf-8", dir=path.parent, delete=False) as handle:
        handle.write(text)
        temporary = Path(handle.name)
    temporary.chmod(0o644)
    temporary.replace(path)


def find_table(body: dict[str, Any], title_fragment: str) -> dict[str, Any] | None:
    return next(
        (table for table in body.get("tables", []) if title_fragment in str(table.get("title", ""))),
        None,
    )


def response_date(body: dict[str, Any]) -> str | None:
    raw = re.sub(r"\D", "", str(body.get("date", "")))
    return raw if len(raw) == 8 else None


def certificate_verification_failed(error: BaseException) -> bool:
    """Recognize certificate verification failures without swallowing other TLS errors."""
    pending: list[BaseException] = [error]
    seen: set[int] = set()
    while pending:
        current = pending.pop()
        if id(current) in seen:
            continue
        seen.add(id(current))
        if isinstance(current, ssl.SSLCertVerificationError):
            return True
        message = str(current).upper()
        if (
            "CERTIFICATE_VERIFY_FAILED" in message
            or "CERTIFICATE VERIFY FAILED" in message
        ):
            return True
        for nested in (
            getattr(current, "reason", None),
            current.__cause__,
            current.__context__,
        ):
            if isinstance(nested, BaseException):
                pending.append(nested)
    return False


class OfficialFetcher:
    def __init__(self, cache_dir: Path, refresh: bool = False) -> None:
        self.cache_dir = cache_dir
        self.cache_dir.mkdir(parents=True, exist_ok=True)
        self.refresh = refresh
        self.sources: dict[str, dict[str, Any]] = {}

    def json(
        self,
        source: str,
        url: str,
        cache_name: str,
        validator: Callable[[Any], None] | None = None,
        max_age_seconds: int | None = None,
        frozen_as_of_cache: bool = False,
    ) -> Any:
        cache_path = self.cache_dir / cache_name
        cache_is_fresh = bool(
            cache_path.exists()
            and (
                max_age_seconds is None
                or time.time() - cache_path.stat().st_mtime <= max_age_seconds
            )
        )
        cache_hit = cache_is_fresh and (not self.refresh or frozen_as_of_cache)
        transport = "cache" if cache_hit else "urllib"
        if cache_hit:
            with cache_path.open(encoding="utf-8") as handle:
                body = json.load(handle)
            if validator:
                try:
                    validator(body)
                except DataAbort:
                    # Company-profile snapshots are intentionally reusable when
                    # their embedded date matches the requested selection date.
                    # A snapshot for a different week is not a usable cache hit:
                    # retry the official endpoint, then apply the same validator
                    # before replacing the cache.  This keeps historical exact
                    # snapshots reproducible without pinning every later Friday
                    # run to the first generic twse_ind/tpex_ind file on disk.
                    if not frozen_as_of_cache:
                        raise
                    cache_hit = False
                    transport = "urllib"
        if not cache_hit:
            last_error: Exception | None = None
            for attempt in range(1, 5):
                try:
                    request = urllib.request.Request(url, headers=USER_AGENT)
                    try:
                        with urllib.request.urlopen(request, timeout=90) as response:
                            body = json.load(response)
                        transport = "urllib"
                    except Exception as exc:
                        if not certificate_verification_failed(exc):
                            raise
                        completed = subprocess.run(
                            [
                                "curl",
                                "--fail",
                                "--location",
                                "--silent",
                                "--show-error",
                                "--max-time",
                                "90",
                                "--header",
                                f"User-Agent: {USER_AGENT['User-Agent']}",
                                url,
                            ],
                            check=True,
                            stdout=subprocess.PIPE,
                            stderr=subprocess.PIPE,
                        )
                        body = json.loads(completed.stdout)
                        transport = "curl_tls_verified"
                    if validator:
                        validator(body)
                    atomic_write_json(cache_path, body)
                    break
                except CompanyProfileAsOfMismatch:
                    # The official JSON mirror can lag its CSV sibling.  This is
                    # the only condition fetch_company_maps may route to CSV;
                    # transport, parsing and other schema failures stay fatal.
                    raise
                except Exception as exc:  # urllib has several disjoint error classes
                    last_error = exc
                    if attempt == 4:
                        raise DataAbort(f"{source} 抓取／驗證失敗：{exc}") from exc
                    time.sleep(attempt * 1.5)
            else:  # pragma: no cover - defensive; loop either breaks or raises
                raise DataAbort(f"{source} 抓取失敗：{last_error}")

        self.sources[cache_name] = {
            "source": source,
            "url": url,
            "cache": str(cache_path),
            "cache_hit": cache_hit,
            "transport": transport,
            "sha256": sha256_file(cache_path),
        }
        return body

    def csv_json(
        self,
        source: str,
        url: str,
        cache_name: str,
        validator: Callable[[Any], None] | None = None,
        fallback_from: str | None = None,
    ) -> list[dict[str, str]]:
        """Fetch an official UTF-8 CSV mirror and cache normalized JSON rows.

        This transport is only used after the corresponding official JSON mirror
        fails its as-of validator.  The same validator runs before the normalized
        rows can replace the canonical cache, so a stale CSV still fails closed.
        """
        cache_path = self.cache_dir / cache_name
        last_error: Exception | None = None
        transport = "urllib_csv"
        for attempt in range(1, 5):
            try:
                request = urllib.request.Request(url, headers=USER_AGENT)
                try:
                    with urllib.request.urlopen(request, timeout=90) as response:
                        raw = response.read()
                    transport = "urllib_csv"
                except Exception as exc:
                    if not certificate_verification_failed(exc):
                        raise
                    completed = subprocess.run(
                        [
                            "curl",
                            "--fail",
                            "--location",
                            "--silent",
                            "--show-error",
                            "--max-time",
                            "90",
                            "--header",
                            f"User-Agent: {USER_AGENT['User-Agent']}",
                            url,
                        ],
                        check=True,
                        stdout=subprocess.PIPE,
                        stderr=subprocess.PIPE,
                    )
                    raw = completed.stdout
                    transport = "curl_tls_verified_csv"
                text = raw.decode("utf-8-sig")
                reader = csv.DictReader(text.splitlines())
                body = [dict(row) for row in reader]
                if not reader.fieldnames or not body:
                    raise DataAbort(f"{source} CSV 為空或缺 header")
                if validator:
                    validator(body)
                atomic_write_json(cache_path, body)
                break
            except CompanyProfileAsOfMismatch:
                raise
            except Exception as exc:
                last_error = exc
                if attempt == 4:
                    raise DataAbort(f"{source} 抓取／驗證失敗：{exc}") from exc
                time.sleep(attempt * 1.5)
        else:  # pragma: no cover - defensive; loop either breaks or raises
            raise DataAbort(f"{source} 抓取失敗：{last_error}")

        self.sources[cache_name] = {
            "source": source,
            "url": url,
            "cache": str(cache_path),
            "cache_hit": False,
            "transport": transport,
            "fallback_from": fallback_from,
            "sha256": sha256_file(cache_path),
        }
        return body


def validate_exact_date(body: dict[str, Any], expected: date, source: str) -> None:
    actual = response_date(body)
    if actual != compact(expected):
        raise DataAbort(
            f"{source} 日期不符：期待 {date_label(expected)}，回傳 {actual or 'missing'}"
        )


def parse_twse_prices(body: dict[str, Any]) -> dict[str, dict[str, Any]]:
    table = find_table(body, "每日收盤行情")
    result: dict[str, dict[str, Any]] = {}
    for row in (table or {}).get("data", []):
        stock_id = str(row[0]).strip()
        if not is_common_stock(stock_id):
            continue
        close = number(row[8])
        if close is None:
            continue
        result[stock_id] = {
            "name": str(row[1]).strip(),
            "close": close,
            "high": number(row[6]),
            "shares": number(row[2]),
            "turnover": number(row[4]),
            "exdiv_marker": "X" in strip_html(row[9]),
        }
    return result


def parse_tpex_prices(body: dict[str, Any]) -> dict[str, dict[str, Any]]:
    table = find_table(body, "上櫃股票行情")
    result: dict[str, dict[str, Any]] = {}
    for row in (table or {}).get("data", []):
        stock_id = str(row[0]).strip()
        if not is_common_stock(stock_id):
            continue
        close = number(row[2])
        if close is None:
            continue
        result[stock_id] = {
            "name": str(row[1]).strip(),
            "close": close,
            "high": number(row[5]),
            "shares": number(row[8]),
            "turnover": number(row[9]),
            "exdiv_marker": False,
        }
    return result


def parse_twse_flows(body: dict[str, Any]) -> dict[str, dict[str, Any]]:
    result: dict[str, dict[str, Any]] = {}
    for row in body.get("data", []):
        stock_id = str(row[0]).strip()
        if not is_common_stock(stock_id):
            continue
        result[stock_id] = {
            "name": str(row[1]).strip(),
            "foreign_lots": (number(row[4]) or 0.0) / 1000.0,
            "trust_lots": (number(row[10]) or 0.0) / 1000.0,
        }
    return result


def parse_tpex_flows(body: dict[str, Any]) -> dict[str, dict[str, Any]]:
    table = find_table(body, "三大法人買賣明細")
    result: dict[str, dict[str, Any]] = {}
    for row in (table or {}).get("data", []):
        stock_id = str(row[0]).strip()
        if not is_common_stock(stock_id):
            continue
        # TPEx group headings are flattened; old EP38 scanner verified idx4/idx13.
        result[stock_id] = {
            "name": str(row[1]).strip(),
            "foreign_lots": (number(row[4]) or 0.0) / 1000.0,
            "trust_lots": (number(row[13]) or 0.0) / 1000.0,
        }
    return result


def fetch_price_day(fetcher: OfficialFetcher, day: date) -> dict[str, dict[str, dict[str, Any]]] | None:
    compact_day = compact(day)
    twse_url = (
        "https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX"
        f"?date={compact_day}&type=ALLBUT0999&response=json"
    )
    tpex_url = (
        "https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes"
        f"?date={urllib.parse.quote(slash(day))}&response=json"
    )
    twse = fetcher.json("TWSE MI_INDEX", twse_url, f"mi_{compact_day}.json")
    tpex = fetcher.json("TPEx dailyQuotes", tpex_url, f"tpexq_{compact_day}.json")
    twse_rows = parse_twse_prices(twse)
    tpex_rows = parse_tpex_prices(tpex)
    for body, label in ((twse, "TWSE MI_INDEX"), (tpex, "TPEx dailyQuotes")):
        actual = response_date(body)
        if actual is not None and actual != compact_day:
            raise DataAbort(
                f"{label} 回傳日期 {actual}，期待 {compact_day}；拒絕把 stale response 當休市"
            )
    if not twse_rows and not tpex_rows:
        return None
    if not twse_rows or not tpex_rows:
        raise DataAbort(f"{date_label(day)} 只有單一市場行情，拒絕不完整雙市場掃描")
    validate_exact_date(twse, day, "TWSE MI_INDEX")
    validate_exact_date(tpex, day, "TPEx dailyQuotes")
    return {"上市": twse_rows, "上櫃": tpex_rows}


def fetch_flow_day(
    fetcher: OfficialFetcher, day: date
) -> dict[str, dict[str, dict[str, Any]]]:
    compact_day = compact(day)
    twse_url = (
        "https://www.twse.com.tw/rwd/zh/fund/T86"
        f"?date={compact_day}&selectType=ALLBUT0999&response=json"
    )
    tpex_url = (
        "https://www.tpex.org.tw/www/zh-tw/insti/dailyTrade"
        f"?date={urllib.parse.quote(slash(day))}&type=Daily&response=json"
    )
    twse = fetcher.json("TWSE T86", twse_url, f"t86_{compact_day}.json")
    tpex = fetcher.json("TPEx insti/dailyTrade", tpex_url, f"tpexinsti_{compact_day}.json")
    validate_exact_date(twse, day, "TWSE T86")
    validate_exact_date(tpex, day, "TPEx insti/dailyTrade")
    twse_rows = parse_twse_flows(twse)
    tpex_rows = parse_tpex_flows(tpex)
    if not twse_rows or not tpex_rows:
        raise DataAbort(f"{date_label(day)} 法人資料未完整涵蓋上市與上櫃")
    return {"上市": twse_rows, "上櫃": tpex_rows}


def fetch_price_history(
    fetcher: OfficialFetcher,
    end: date,
    required_dates: Iterable[date],
    minimum_sessions: int = 20,
    now_taipei: datetime | None = None,
) -> tuple[
    dict[date, dict[str, dict[str, dict[str, Any]]]],
    dict[str, Any],
]:
    now = now_taipei or datetime.now(ZoneInfo("Asia/Taipei"))
    if end > now.date() or (end == now.date() and now.hour < 20):
        raise DataAbort(
            f"selection slot {date_label(end)} 尚未到安全盤後時間；不得把未完成交易日當休市"
        )
    sessions: dict[date, dict[str, dict[str, dict[str, Any]]]] = {}
    observations: list[dict[str, Any]] = []
    cursor = end
    for _ in range(75):
        if cursor.weekday() < 5:
            data = fetch_price_day(fetcher, cursor)
            compact_day = compact(cursor)
            twse_source = fetcher.sources.get(f"mi_{compact_day}.json")
            tpex_source = fetcher.sources.get(f"tpexq_{compact_day}.json")
            if not twse_source or not tpex_source:
                raise DataAbort(f"{date_label(cursor)} market calendar 缺雙市場 source proof")
            observations.append({
                "date": cursor.isoformat(),
                "status": "COMPLETE" if data else "CLOSED",
                "twse_source_sha256": twse_source["sha256"],
                "tpex_source_sha256": tpex_source["sha256"],
            })
            if data:
                sessions[cursor] = data
                if len(sessions) >= minimum_sessions and all(day in sessions for day in required_dates):
                    break
        cursor -= timedelta(days=1)
    missing = [date_label(day) for day in required_dates if day not in sessions]
    if missing:
        raise DataAbort(f"價格窗缺目標交易日：{', '.join(missing)}")
    if len(sessions) < minimum_sessions:
        raise DataAbort(f"月線需要 {minimum_sessions} 個交易日，實得 {len(sessions)}")
    market_as_of_date = max(sessions)
    calendar_payload = {
        "contract_version": MARKET_CALENDAR_CONTRACT_VERSION,
        "selection_slot_date": end.isoformat(),
        "market_as_of_date": market_as_of_date.isoformat(),
        "observations": sorted(observations, key=lambda row: row["date"]),
    }
    market_calendar = {
        **calendar_payload,
        "snapshot_sha256": canonical_payload_sha256(calendar_payload),
    }
    return dict(sorted(sessions.items())), market_calendar


def fetch_benchmarks(
    fetcher: OfficialFetcher, price_start: date, week_end: date
) -> dict[str, dict[str, float]]:
    months = sorted({price_start.strftime("%Y%m"), week_end.strftime("%Y%m")})
    twse_points: dict[str, float] = {}
    tpex_points: dict[str, float] = {}
    for month in months:
        query_day = week_end if month == week_end.strftime("%Y%m") else price_start
        fmt_url = (
            "https://www.twse.com.tw/exchangeReport/FMTQIK"
            f"?response=json&date={compact(query_day)}"
        )
        fmt = fetcher.json(
            "TWSE FMTQIK",
            fmt_url,
            f"fmtqik_{month}_asof_{compact(query_day)}.json",
        )
        if (response_date(fmt) or "")[:6] != month:
            raise DataAbort(f"TWSE FMTQIK 月份不符：期待 {month}，回傳 {fmt.get('date')}")
        for row in fmt.get("data", []):
            iso = roc_slash_to_iso(row[0])
            index = number(row[4])
            if iso and index is not None:
                twse_points[iso] = index

        tpex_url = (
            "https://www.tpex.org.tw/www/zh-tw/afterTrading/tradingIndex"
            f"?date={urllib.parse.quote(slash(query_day))}&response=json"
        )
        tpex = fetcher.json(
            "TPEx tradingIndex",
            tpex_url,
            f"tpexindex_{month}_asof_{compact(query_day)}.json",
        )
        if (response_date(tpex) or "")[:6] != month:
            raise DataAbort(f"TPEx tradingIndex 月份不符：期待 {month}，回傳 {tpex.get('date')}")
        table = find_table(tpex, "日成交量值指數")
        for row in (table or {}).get("data", []):
            iso = roc_slash_to_iso(row[0])
            index = number(row[4])
            if iso and index is not None:
                tpex_points[iso] = index

    start_key, end_key = price_start.isoformat(), week_end.isoformat()
    if start_key not in twse_points or end_key not in twse_points:
        raise DataAbort(f"FMTQIK 未同時涵蓋 {date_label(price_start)} 與 {date_label(week_end)}")
    if start_key not in tpex_points or end_key not in tpex_points:
        raise DataAbort(f"TPEx 指數未同時涵蓋 {date_label(price_start)} 與 {date_label(week_end)}")
    return {
        "上市": {
            "start": twse_points[start_key],
            "end": twse_points[end_key],
            "return_pct": (twse_points[end_key] / twse_points[start_key] - 1) * 100,
        },
        "上櫃": {
            "start": tpex_points[start_key],
            "end": tpex_points[end_key],
            "return_pct": (tpex_points[end_key] / tpex_points[start_key] - 1) * 100,
        },
    }


def validate_company_profile_as_of(
    rows: Any,
    *,
    expected: date,
    date_field: str,
    source: str,
) -> None:
    """Require every company-profile row to be the frozen selection as-of date."""
    if not isinstance(rows, list) or not rows:
        raise DataAbort(f"{source} 公司基本資料為空或不是 array")
    if any(
        not isinstance(row, dict)
        or date_field not in row
        or not str(row.get(date_field, "")).strip()
        for row in rows
    ):
        raise DataAbort(f"{source} 公司基本資料缺少必要日期欄 {date_field}")
    expected_roc = f"{expected.year - 1911:03d}{expected.month:02d}{expected.day:02d}"
    actual = {
        str(row.get(date_field, "")).strip()
        if isinstance(row, dict) else "non-object-row"
        for row in rows
    }
    if actual != {expected_roc} or len(actual) != 1:
        shown = ", ".join(sorted(value or "missing" for value in actual))
        raise CompanyProfileAsOfMismatch(
            f"{source} {date_field} 不符 selection as-of {date_label(expected)}："
            f"期待 {expected_roc}，實為 {shown or 'missing'}"
        )


def fetch_company_maps(
    fetcher: OfficialFetcher, as_of: date
) -> dict[str, dict[str, dict[str, Any]]]:
    twse_url = "https://openapi.twse.com.tw/v1/opendata/t187ap03_L"
    twse_csv_url = "https://mopsfin.twse.com.tw/opendata/t187ap03_L.csv"
    tpex_url = "https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap03_O"
    recent_url = "https://www.twse.com.tw/rwd/zh/company/newlisting?response=json"
    twse_validator = lambda body: validate_company_profile_as_of(
        body,
        expected=as_of,
        date_field="出表日期",
        source="TWSE company profile",
    )
    try:
        twse = fetcher.json(
            "TWSE company profile",
            twse_url,
            "twse_ind.json",
            validator=twse_validator,
            frozen_as_of_cache=True,
        )
    except CompanyProfileAsOfMismatch as json_error:
        twse = fetcher.csv_json(
            "TWSE company profile CSV fallback",
            twse_csv_url,
            "twse_ind.json",
            validator=twse_validator,
            fallback_from=str(json_error),
        )
    tpex = fetcher.json(
        "TPEx company profile",
        tpex_url,
        "tpex_ind.json",
        validator=lambda body: validate_company_profile_as_of(
            body,
            expected=as_of,
            date_field="Date",
            source="TPEx company profile",
        ),
        frozen_as_of_cache=True,
    )
    recent = fetcher.json(
        "TWSE recent listings", recent_url, "twse_newlisting.json", max_age_seconds=21_600
    )
    companies = {
        "上市": {
            str(row.get("公司代號", "")).strip(): {
                "name": str(row.get("公司簡稱", "")).strip(),
                "industry_code": str(row.get("產業別", "")).strip(),
                "issued_common_shares": issued_common_shares(row, "上市"),
                "issued_common_shares_field": ISSUED_SHARES_FIELDS["上市"],
            }
            for row in twse
            if is_common_stock(str(row.get("公司代號", "")).strip())
        },
        "上櫃": {
            str(row.get("SecuritiesCompanyCode", "")).strip(): {
                "name": str(row.get("CompanyAbbreviation") or row.get("CompanyName") or "").strip(),
                "industry_code": str(row.get("SecuritiesIndustryCode", "")).strip(),
                "issued_common_shares": issued_common_shares(row, "上櫃"),
                "issued_common_shares_field": ISSUED_SHARES_FIELDS["上櫃"],
            }
            for row in tpex
            if is_common_stock(str(row.get("SecuritiesCompanyCode", "")).strip())
        },
    }
    fields = recent.get("fields") or ((recent.get("tables") or [{}])[0].get("fields") or [])
    rows = recent.get("data") or ((recent.get("tables") or [{}])[0].get("data") or [])
    try:
        code_idx = fields.index("公司代號")
        name_idx = fields.index("公司簡稱")
        date_idx = fields.index("股票上市買賣日期")
    except ValueError as exc:
        raise DataAbort(f"TWSE recent listings 欄位不完整：{fields}") from exc
    for row in rows:
        stock_id = str(row[code_idx] or "").strip()
        match = re.fullmatch(r"(\d{3})[./](\d{2})[./](\d{2})", str(row[date_idx] or "").strip())
        listed_at = (
            date(int(match.group(1)) + 1911, int(match.group(2)), int(match.group(3)))
            if match else None
        )
        if (
            is_common_stock(stock_id)
            and listed_at
            and listed_at <= as_of
            and stock_id not in companies["上市"]
        ):
            companies["上市"][stock_id] = {
                "name": str(row[name_idx] or "").strip(),
                "industry_code": "",
                "master_source": "TWSE recent listings",
                "listed_at": listed_at.isoformat(),
                "issued_common_shares": None,
                "issued_common_shares_field": ISSUED_SHARES_FIELDS["上市"],
            }
    return companies


def fetch_corporate_actions(
    fetcher: OfficialFetcher, action_start: date, week_end: date
) -> tuple[dict[str, tuple[float, float]], dict[str, list[dict[str, Any]]], dict[str, Any]]:
    """公司行動取數。

    action_start 必須是**所有下游指標中最長回看窗的起點**，不是觀察窗起點。

    2026-07-26 教訓：這裡原本收 price_start（觀察窗前一日），但 MA20 回看 20 個交易日，
    所以上櫃股在觀察窗之外、回看窗之內的除息全部被濾掉。實測 EP40 有 178 檔上櫃漏還原、
    其中 21 檔「破月線」判定是假的（信驊 5274 月線被高估 517 元），而
    ma20_adjust_verified 因為 all([]) 的 vacuous truth 全部宣稱 true。

    第三個回傳值是來源自身的日期覆蓋範圍：TPEx openapi 只回溯約六週，
    蓋不滿回看窗時下游必須輸出 unknown，不得宣稱 verified。
    """
    twse_url = (
        "https://www.twse.com.tw/rwd/zh/exRight/TWT49U"
        f"?startDate={compact(action_start)}&endDate={compact(week_end)}&response=json"
    )
    tpex_url = "https://www.tpex.org.tw/openapi/v1/tpex_exright_prepost"
    listed_body = fetcher.json(
        "TWSE historical ex-right/ex-dividend",
        twse_url,
        f"twse_exright_{compact(action_start)}_{compact(week_end)}.json",
    )
    tpex_rows = fetcher.json(
        "TPEx ex-right/ex-dividend", tpex_url, "tpex_prepost.json", max_age_seconds=21_600
    )
    listed_fields = listed_body.get("fields") or []
    required = (
        "資料日期",
        "股票代號",
        "權值+息值",
        "權/息",
        "詳細資料",
    )
    try:
        listed_idx = {name: listed_fields.index(name) for name in required}
    except ValueError as exc:
        raise DataAbort(f"TWSE TWT48U 欄位不完整：{listed_fields}") from exc
    listed_events: dict[str, list[dict[str, Any]]] = defaultdict(list)
    listed_source_days: list[date] = []
    for row in listed_body.get("data", []):
        iso = roc_chinese_to_iso(row[listed_idx["資料日期"]])
        if not iso:
            continue
        action_day = date.fromisoformat(iso)
        listed_source_days.append(action_day)
        if not (action_start <= action_day <= week_end):
            continue
        stock_id = str(row[listed_idx["股票代號"]] or "").strip()
        if not is_common_stock(stock_id):
            continue
        action_kind = str(row[listed_idx["權/息"]] or "").strip()
        cash = number(row[listed_idx["權值+息值"]]) or 0.0
        stock_ratio = 0.0
        subscription_ratio = 0.0
        subscription_price = 0.0
        if "權" in action_kind:
            detail_key = str(row[listed_idx["詳細資料"]] or "")
            detail_parts = re.sub(r"[^\w,.\-]", "", detail_key).split(",")
            if len(detail_parts) != 2:
                raise DataAbort(f"TWSE TWT49U 詳細資料 key 不合法：{detail_key}")
            detail_url = (
                "https://www.twse.com.tw/rwd/zh/exRight/TWT49UDetail"
                f"?STK_NO={detail_parts[0]}&T1={detail_parts[1]}&response=json"
            )
            detail = fetcher.json(
                f"TWSE ex-right detail {stock_id}",
                detail_url,
                f"twse_exright_detail_{detail_parts[0]}_{detail_parts[1]}.json",
            )
            detail_fields = detail.get("fields") or []
            detail_row = (detail.get("data") or [None])[0]
            if not detail_row:
                raise DataAbort(f"TWSE TWT49UDetail {stock_id} 無資料")
            detail_map = dict(zip(detail_fields, detail_row))
            cash = first_number(detail_map.get("(每股配發現金股利)除息")) or 0.0
            stock_per_thousand = first_number(
                detail_map.get("A. 按普通股股東持股比例每千股無償配股")
            ) or 0.0
            subscription_per_thousand = first_number(
                detail_map.get("按股東持股比例每千股認購")
            ) or 0.0
            stock_ratio = stock_per_thousand / 1000.0
            subscription_ratio = subscription_per_thousand / 1000.0
            subscription_price = first_number(detail_map.get("每股認購金額")) or 0.0
        listed_events[stock_id].append({
            "date": date_label(action_day),
            "cash_dividend": cash,
            "stock_dividend_ratio": stock_ratio,
            "subscription_ratio": subscription_ratio,
            "subscription_price": subscription_price,
            "source": "TWSE TWT49U/TWT49UDetail",
        })

    tpex_events: dict[str, list[dict[str, Any]]] = defaultdict(list)
    source_days: list[date] = []
    for row in tpex_rows:
        iso = roc_compact_to_iso(row.get("ExRrightsExDividendDate"))
        if not iso:
            continue
        event_day = date.fromisoformat(iso)
        source_days.append(event_day)
        if not (action_start <= event_day <= week_end):
            continue
        stock_id = str(row.get("SecuritiesCompanyCode", "")).strip()
        if not is_common_stock(stock_id):
            continue
        tpex_events[stock_id].append({
            "date": date_label(event_day),
            "cash_dividend": number(row.get("CashDividend")) or 0.0,
            "stock_dividend_ratio": number(row.get("StockDividendRatio")) or 0.0,
            "subscription_ratio": number(row.get("SubscriptionRatioToNewSharesIssued")) or 0.0,
            "subscription_price": number(row.get("SubscriptionPricePerShare")) or 0.0,
            "source": "TPEx tpex_exright_prepost",
        })
    # 單次抓取只有滾動視窗（實測 2026-07-26 當天最早只到 2026-07-15，但回看窗要 06-26）。
    # 累積帳本補歷史：每次抓取都併進去，覆蓋範圍隨時間長大。
    # 帳本工具：tools/build-corporate-action-ledger.mjs（--status 看覆蓋與缺口）
    ledger_path = Path(__file__).resolve().parent.parent / "data" / "tpex-corporate-actions.json"
    ledger_from = ledger_to = None
    if ledger_path.exists():
        with ledger_path.open(encoding="utf-8") as handle:
            ledger = json.load(handle)
        ledger_from, ledger_to = ledger.get("covered_from"), ledger.get("covered_to")
        for stock_id, events in (ledger.get("events") or {}).items():
            if not is_common_stock(stock_id):
                continue
            known = {e["date"] for e in tpex_events.get(stock_id, [])}
            for ev in events:
                iso = ev.get("date")
                if not iso:
                    continue
                event_day = date.fromisoformat(iso)
                if not (action_start <= event_day <= week_end):
                    continue
                label = date_label(event_day)
                if label in known:
                    continue
                tpex_events[stock_id].append({
                    "date": label,
                    "cash_dividend": float(ev.get("cash") or 0.0),
                    "stock_dividend_ratio": float(ev.get("stock_ratio") or 0.0),
                    "subscription_ratio": float(ev.get("sub_ratio") or 0.0),
                    "subscription_price": float(ev.get("sub_price") or 0.0),
                    "source": "TPEx 累積帳本",
                })

    live_from = min(source_days).isoformat() if source_days else None
    # 有效覆蓋起點 = 本次抓取與帳本兩者能一起蓋到的最早日
    effective_from = min([x for x in (live_from, ledger_from) if x], default=None)
    coverage = {
        "requested_from": action_start.isoformat(),
        "requested_to": week_end.isoformat(),
        "twse_live_from": min(listed_source_days).isoformat() if listed_source_days else None,
        "twse_live_to": max(listed_source_days).isoformat() if listed_source_days else None,
        "tpex_live_from": live_from,
        "tpex_live_to": max(source_days).isoformat() if source_days else None,
        "tpex_ledger_from": ledger_from,
        "tpex_ledger_to": ledger_to,
        "effective_from": effective_from,
        # 有效起點晚於我們要的起點 = 有一段回看窗沒有任何來源覆蓋，下游必須輸出 unknown
        "tpex_covers_window": bool(effective_from) and effective_from <= action_start.isoformat(),
    }
    return dict(listed_events), dict(tpex_events), coverage


def load_history(path: Path) -> dict[str, Any]:
    if not path.exists():
        return {
            "schema_version": 1,
            "rule_version": RULE_VERSION,
            "called_in": {},
            "weeks": [],
        }
    with path.open(encoding="utf-8") as handle:
        history = json.load(handle)
    if not isinstance(history.get("called_in", {}), dict) or not isinstance(history.get("weeks", []), list):
        raise DataAbort(f"history schema 不合法：{path}")
    return history


def latest_history_week(history: dict[str, Any], week_end: date) -> dict[str, Any] | None:
    prior = [
        week for week in history.get("weeks", [])
        if str(week.get("week_end", "")) < week_end.isoformat()
    ]
    return max(prior, key=lambda week: str(week.get("week_end", "")), default=None)


def called_entries(history: dict[str, Any], stock_id: str) -> list[dict[str, Any]]:
    raw = history.get("called_in", {}).get(stock_id, [])
    if isinstance(raw, dict):
        raw = [raw]
    return [entry for entry in raw if isinstance(entry, dict)]


def load_published_call_ledger(
    podcast_dir: Path,
    *,
    selection_week_end: date | None = None,
) -> tuple[list[dict[str, Any]], dict[str, str]]:
    """Load frozen calls with their source scan's verified selection window.

    `issued_at` is publication workflow metadata, not the scanner's week end. The
    selection week is therefore read from the hash-recorded source
    `biaotai-scan.json`. Null `published_at` ledgers are ignored except the explicit
    EP38 legacy migration used by the pre-existing Q3/Q4 cooldown; Q2 separately
    requires `formally_published=True`.
    """
    # Verdicts annotate cooldown receipts but never affect eligibility/ranking, so
    # they are intentionally not part of preregistration input hashes.
    verdicts: dict[str, str | None] = {}
    for verdict_path in sorted(podcast_dir.glob("ep*/verdicts.computed.json")):
        try:
            verdict_payload = json.loads(
                verdict_path.read_text(encoding="utf-8")
            )
        except (OSError, json.JSONDecodeError) as exc:
            raise DataAbort(
                f"正式 verdict ledger 無法解析：{verdict_path}：{exc}"
            ) from exc
        for verdict_row in verdict_payload.get("results", []):
            verdict_call_id = str(verdict_row.get("call_id") or "").strip()
            if verdict_call_id:
                verdicts[verdict_call_id] = verdict_row.get("verdict")

    input_hashes: dict[str, str] = {}
    calls: list[dict[str, Any]] = []
    for path in sorted(podcast_dir.glob("ep*/published-calls.json")):
        try:
            payload = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as exc:
            raise DataAbort(f"正式 published call ledger 無法解析：{path}：{exc}") from exc
        ledger_path = str(path.relative_to(podcast_dir.parent))
        ledger_sha256 = sha256_file(path)
        raw_episode = str(payload.get("episode") or "").strip().upper()
        episode_label = (
            raw_episode
            if raw_episode.startswith("EP")
            else f"EP{raw_episode}"
        )
        if not re.fullmatch(r"EP[1-9]\d*", episode_label):
            raise DataAbort(f"published calls episode 不合法：{path}")
        published_at = str(payload.get("published_at") or "").strip()
        formally_published = bool(published_at)
        legacy_q34_publication = (
            not formally_published
            and episode_label in Q34_LEGACY_NULL_PUBLISHED_AT_EPISODES
        )
        if not formally_published and not legacy_q34_publication:
            # A prepared local ledger is not a publication. In particular, an
            # unpublished current episode must never feed its own selection.
            continue

        source_scan = path.with_name("biaotai-scan.json")
        try:
            scan_payload = json.loads(source_scan.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as exc:
            raise DataAbort(
                f"published calls 缺可驗 selection window 的 source scan："
                f"{source_scan}：{exc}"
            ) from exc
        source_scan_path = str(source_scan.relative_to(podcast_dir.parent))
        source_scan_sha256 = sha256_file(source_scan)
        scan_episode = str(scan_payload.get("metadata", {}).get("episode") or "")
        scan_episode_label = (
            scan_episode.upper()
            if scan_episode.upper().startswith("EP")
            else f"EP{scan_episode}"
        )
        if episode_label != scan_episode_label:
            raise DataAbort(
                f"published calls 與 source scan episode 不一致："
                f"{episode_label} vs {scan_episode_label}"
            )
        raw_selection_label = str(
            scan_payload.get("metadata", {}).get("week_end") or ""
        )
        try:
            selection_end = date.fromisoformat(raw_selection_label[:10])
        except ValueError as exc:
            raise DataAbort(
                f"source scan 缺合法 metadata.week_end：{source_scan}"
            ) from exc
        if raw_selection_label != date_label(selection_end):
            raise DataAbort(
                f"source scan metadata.week_end 必須是 {date_label(selection_end)}："
                f"{source_scan}"
            )
        if scan_payload.get("validation", {}).get("official_date_gate") != "PASS":
            raise DataAbort(
                f"source scan official_date_gate 非 PASS：{source_scan}"
            )
        explicit_selection_end = payload.get("selection_week_end")
        if (
            explicit_selection_end is not None
            and str(explicit_selection_end)[:10] != selection_end.isoformat()
        ):
            raise DataAbort(
                f"published calls selection_week_end 與 source scan 不一致：{path}"
            )
        if selection_week_end is not None and selection_end >= selection_week_end:
            # Current/future ledgers cannot affect either cooldown or continuation.
            # Their hashes must not make a historical preregistration look changed.
            continue
        input_hashes[ledger_path] = ledger_sha256
        input_hashes[source_scan_path] = source_scan_sha256

        for row in payload.get("calls", []):
            quadrant = row.get("quadrant")
            stock_id = str(row.get("code") or row.get("stock_id") or "").strip()
            call_id = str(row.get("call_id") or "").strip()
            if row.get("card_role") != "quadrants" or quadrant not in (1, 2, 3, 4):
                continue
            if not stock_id or not call_id:
                raise DataAbort(f"正式 published call 缺 code/call_id：{path}")
            calls.append({
                "stock_id": stock_id,
                "quadrant": int(quadrant),
                "selection_week_end": selection_end.isoformat(),
                "selection_week_end_label": date_label(selection_end),
                "call_id": call_id,
                "episode": payload.get("episode"),
                "published_at": published_at,
                "formally_published": formally_published,
                "publication_evidence": (
                    "published_at"
                    if formally_published
                    else "legacy_migration_ep38"
                ),
                "verdict": verdicts.get(call_id),
                "ledger_path": ledger_path,
                "ledger_sha256": ledger_sha256,
                "source_scan_path": source_scan_path,
                "source_scan_sha256": source_scan_sha256,
            })
    return calls, input_hashes


def latest_prior_published_q2_baseline(
    published_calls: list[dict[str, Any]],
    *,
    selection_week_end: date,
) -> dict[str, Any]:
    """Resolve Q2 continuation identity from the latest prior published episode.

    Current and future selection weeks are intentionally ignored. Only calls with a
    real publication timestamp qualify, so the EP38 Q3/Q4 legacy migration and an
    unpublished current episode can never define Q2 continuation identity.
    """
    prior: list[tuple[date, dict[str, Any]]] = []
    for call in published_calls:
        if call.get("formally_published") is not True:
            continue
        try:
            call_week_end = date.fromisoformat(str(call["selection_week_end"])[:10])
        except (KeyError, ValueError) as exc:
            raise DataAbort(f"published call selection_week_end 不合法：{call}") from exc
        if call_week_end >= selection_week_end:
            continue
        prior.append((call_week_end, call))
    if not prior:
        return {
            "source_episode": None,
            "source_selection_week_end": None,
            "source_selection_week_end_label": None,
            "source_published_calls_path": None,
            "source_published_calls_sha256": None,
            "source_scan_path": None,
            "source_scan_sha256": None,
            "source_published_at": None,
            "public_q2_stock_ids": [],
        }

    latest_week_end = max(day for day, _ in prior)
    latest_calls = [call for day, call in prior if day == latest_week_end]
    provenance_keys = {
        (
            str(call.get("episode") or ""),
            str(call.get("ledger_path") or ""),
            str(call.get("ledger_sha256") or ""),
            str(call.get("source_scan_path") or ""),
            str(call.get("source_scan_sha256") or ""),
            str(call.get("published_at") or ""),
        )
        for call in latest_calls
    }
    if len(provenance_keys) != 1:
        raise DataAbort(
            "同一個前期 selection week 有多個已公開 episode，無法判定 Q2 baseline："
            f"{sorted(provenance_keys)}"
        )
    (
        episode,
        ledger_path,
        ledger_sha256,
        source_scan_path,
        source_scan_sha256,
        published_at,
    ) = next(iter(provenance_keys))
    if not re.fullmatch(r"[0-9a-f]{64}", ledger_sha256):
        raise DataAbort("Q2 baseline 的 published ledger 缺有效 sha256")
    if not re.fullmatch(r"[0-9a-f]{64}", source_scan_sha256):
        raise DataAbort("Q2 baseline 的 source scan 缺有效 sha256")
    return {
        "source_episode": episode,
        "source_selection_week_end": latest_week_end.isoformat(),
        "source_selection_week_end_label": date_label(latest_week_end),
        "source_published_calls_path": ledger_path,
        "source_published_calls_sha256": ledger_sha256,
        "source_scan_path": source_scan_path,
        "source_scan_sha256": source_scan_sha256,
        "source_published_at": published_at,
        "public_q2_stock_ids": sorted({
            str(call["stock_id"])
            for call in latest_calls
            if call.get("quadrant") == 2
        }),
    }


def q2_entry_policy_review_eligible(episode: int) -> bool:
    """EP46 is the owner's adoption override, not a prospective review sample."""
    return (
        episode > Q2_ENTRY_POLICY_OWNER_OVERRIDE_EPISODE
        and episode % 2 == 0
    )


def owner_override_exclusion_snapshot(
    *, episode: int, selection_policy: dict[str, Any]
) -> dict[str, Any]:
    adoption = selection_policy.get("adoption", {})
    owner_episode = int(adoption.get("owner_override_episode"))
    counts = adoption.get("owner_override_counts_toward_validation") is True
    return {
        "episode": f"EP{episode}",
        "owner_override_episode": f"EP{owner_episode}",
        "owner_override_counts_toward_validation": counts,
        "excluded": episode == owner_episode and not counts,
    }


def selection_experiment_required(
    *, episode: int, episode_contract: dict[str, Any], selection_policy: dict[str, Any]
) -> bool:
    owner_episode = int(selection_policy.get("adoption", {}).get("owner_override_episode"))
    return episode > owner_episode and episode_contract.get("slot_type") == "fri"


def selection_experiment_issuance_contract(
    *,
    episode: int,
    selection_slot_date: date,
    market_as_of_date: date,
    episode_contract_snapshot_sha256: str,
    market_calendar_snapshot_sha256: str,
    owner_override_exclusion: dict[str, Any],
) -> dict[str, Any]:
    """Freeze the outcome ruler at issuance; settlement must not borrow current rules."""
    if selection_slot_date.weekday() != 4:
        raise DataAbort(
            "A1/A2 prospective selection_slot_date 必須是 calendar Friday"
        )
    if market_as_of_date > selection_slot_date:
        raise DataAbort("market_as_of_date 不得晚於 selection_slot_date")
    return {
        "selection_slot_date": selection_slot_date.isoformat(),
        "market_as_of_date": market_as_of_date.isoformat(),
        "episode_contract_snapshot_sha256": episode_contract_snapshot_sha256,
        "market_calendar_snapshot_sha256": market_calendar_snapshot_sha256,
        "owner_override_exclusion": owner_override_exclusion,
        "q1_profile_id": SELECTION_EXPERIMENT_Q1_PROFILE_ID,
        "q1_profile_snapshot": SELECTION_EXPERIMENT_Q1_PROFILE_SNAPSHOT,
        "benchmark": SELECTION_EXPERIMENT_BENCHMARK,
        "evaluation_window": {
            "start": (selection_slot_date + timedelta(days=3)).isoformat(),
            "end": (selection_slot_date + timedelta(days=7)).isoformat(),
            "source": (
                "selection_slot_date_plus_3_to_plus_7_calendar_days"
            ),
        },
        "reveal_episode": f"EP{episode + 2}",
    }


def selection_experiment_snapshot_sha256(
    *,
    selection_slot_date: date,
    market_as_of_date: date,
    selection_policy_sha256: str,
    episode_contract_snapshot_sha256: str,
    market_calendar_snapshot_sha256: str,
    owner_override_exclusion: dict[str, Any],
    live_ranked_stock_ids: list[str],
    shadow_ranked_stock_ids: list[str],
    issuance_contract: dict[str, Any],
) -> str:
    return canonical_payload_sha256({
        "contract_version": SELECTION_EXPERIMENT_CONTRACT_VERSION,
        "experiment_id": SELECTION_EXPERIMENT_ID,
        "selection_slot_date": selection_slot_date.isoformat(),
        "market_as_of_date": market_as_of_date.isoformat(),
        "selection_policy_sha256": selection_policy_sha256,
        "episode_contract_snapshot_sha256": episode_contract_snapshot_sha256,
        "market_calendar_snapshot_sha256": market_calendar_snapshot_sha256,
        "owner_override_exclusion": owner_override_exclusion,
        "rosters": {
            "a2_live": live_ranked_stock_ids,
            "a1_shadow": shadow_ranked_stock_ids,
        },
        "issuance_contract": issuance_contract,
    })


def complete_week_distance(previous: date, current: date) -> int:
    previous_monday = previous - timedelta(days=previous.weekday())
    current_monday = current - timedelta(days=current.weekday())
    return (current_monday - previous_monday).days // 7


def latest_same_quadrant_call_in_cooldown(
    published_calls: list[dict[str, Any]],
    *,
    stock_id: str,
    quadrant: int,
    selection_week_end: date,
    complete_weeks: int,
) -> dict[str, Any] | None:
    prior: list[dict[str, Any]] = []
    for call in published_calls:
        if call.get("stock_id") != stock_id or call.get("quadrant") != quadrant:
            continue
        try:
            call_week_end = date.fromisoformat(str(call["selection_week_end"])[:10])
        except (KeyError, ValueError) as exc:
            raise DataAbort(f"published call selection_week_end 不合法：{call}") from exc
        distance = complete_week_distance(call_week_end, selection_week_end)
        if 1 <= distance <= complete_weeks:
            prior.append({**call, "complete_weeks_ago": distance})
    return max(
        prior,
        key=lambda call: (str(call["selection_week_end"]), str(call["call_id"])),
        default=None,
    )


def sign_streak(values: list[float]) -> int:
    if not values or values[-1] == 0:
        return 0
    positive = values[-1] > 0
    count = 0
    for value in reversed(values):
        if value == 0 or (value > 0) != positive:
            break
        count += 1
    return count if positive else -count


def md_signed(value: float | None, digits: int = 1, suffix: str = "") -> str:
    if value is None:
        return "n/a"
    sign = "+" if value > 0 else ("−" if value < 0 else "")
    return f"{sign}{abs(value):,.{digits}f}{suffix}"


def ranking_view(evidence: dict[str, Any]) -> dict[str, Any]:
    metrics = evidence["metrics"]
    status = evidence["status"]
    return {
        "stock_id": evidence["stock_id"],
        "name": evidence["name"],
        "market": evidence["market"],
        "industry": evidence["industry"],
        "status": status["label"],
        "called_in_status": status["called_in_status"],
        "called_in_label": status["called_in_label"],
        "price_state": metrics["price_state"],
        "display_bucket": metrics["display_bucket"],
        "foreign_lots": metrics["foreign_lots"],
        "trust_lots": metrics["trust_lots"],
        "weak_share_ratio": metrics.get("weak_share_ratio"),
        "weak_ntd": metrics.get("weak_ntd"),
        "q_weaker_side_over_adv": metrics.get("q_weaker_side_over_adv"),
        "persistence": metrics.get("persistence"),
        "previous_total_buy_lots": status["previous_total_buy_lots"],
        "adjusted_return_pct": metrics["adjusted_return_pct"],
        "excess_pct_points": metrics["excess_pct_points"],
        "raw_lane_score": metrics["raw_lane_score"],
        "display_score": metrics["display_score"],
        "trigger_streak_weeks": status["trigger_streak_weeks"],
        "last_day_fading": status["last_day_fading"],
    }


def evaluate_evidence_quadrants_3_4(
    evidence: dict[str, Any], policy: dict[str, Any]
) -> dict[str, Any]:
    metrics = evidence["metrics"]
    gates = evidence["gates"]
    return evaluate_quadrants_3_4(
        foreign_lots=float(metrics["foreign_lots"]),
        trust_lots=float(metrics["trust_lots"]),
        recent2_foreign_lots=float(metrics["recent2_foreign_lots"]),
        recent2_trust_lots=float(metrics["recent2_trust_lots"]),
        issued_shares=float(metrics["issued_common_shares"]),
        raw_return_pct=float(metrics["raw_return_pct"]),
        excess_pct_points=float(metrics["excess_pct_points"]),
        liquidity_pass=bool(gates["liquidity_at_least_50m"]),
        price_floor_pass=bool(gates["close_at_least_5"]),
        corporate_action_verified=bool(gates["corporate_action_verified"]),
        policy=policy,
    )


def quadrant_34_ranking_view(
    evidence: dict[str, Any], evaluation: dict[str, Any]
) -> dict[str, Any]:
    metrics = evidence["metrics"]
    status = evidence["status"]
    bucket = evaluation["bucket"]
    labels = {
        "flow_out": (3, "流出要避"),
        "divergence": (4, "看戲別當佈局"),
    }
    quadrant, label = labels[bucket]
    score = rounded(float(evaluation["ranking_score"]), 6)
    return {
        "stock_id": evidence["stock_id"],
        "name": evidence["name"],
        "market": evidence["market"],
        "industry": evidence["industry"],
        "quadrant": quadrant,
        "status": label,
        "called_in_status": status.get("called_in_status"),
        "called_in_label": status.get("called_in_label"),
        "price_state": metrics["price_state"],
        "display_bucket": bucket,
        "foreign_lots": metrics["foreign_lots"],
        "trust_lots": metrics["trust_lots"],
        "previous_total_buy_lots": None,
        "raw_return_pct": metrics["raw_return_pct"],
        "adjusted_return_pct": metrics["adjusted_return_pct"],
        "excess_pct_points": metrics["excess_pct_points"],
        "issued_common_shares": metrics["issued_common_shares"],
        "weak_share_ratio": metrics["weak_share_ratio"],
        "ranking_score": score,
        "raw_lane_score": score,
        "display_score": score,
        "trigger_streak_weeks": 1,
        "last_day_fading": status.get("last_day_fading", False),
    }


def select_quadrants_1_2(
    evidence: list[dict[str, Any]],
    *,
    selection_policy: dict[str, Any] | None = None,
) -> tuple[
    dict[str, list[dict[str, Any]]],
    list[dict[str, Any]],
    dict[str, int],
]:
    """Rank ①/②; A2 is max-two per lane with no sector selection cap."""
    candidates = [row for row in evidence if row["status"]["trigger"]]
    if selection_policy is None:
        latent_sort_key: Callable[[dict[str, Any]], tuple[Any, ...]] = lambda row: (
            -row["metrics"]["display_score"],
            -row["metrics"]["raw_lane_score"],
            row["stock_id"],
        )
        latent_capacity = 3
    else:
        latent_sort_key = lambda row: (
            -float(row["metrics"]["weak_share_ratio"]),
            -float(row["metrics"]["q_weaker_side_over_adv"]),
            -float(row["metrics"]["weak_ntd"]),
            -float(row["metrics"]["persistence"]),
            row["stock_id"],
        )
        latent_capacity = int(selection_policy["public_capacity"]["q1"])
    latent_candidates = sorted(
        (row for row in candidates if row["metrics"]["display_bucket"] == "latent"),
        key=latent_sort_key,
    )
    q1_shadow_candidates = (
        sorted(
            latent_candidates,
            key=lambda row: (
                -float(row["metrics"]["q_weaker_side_over_adv"]),
                -float(row["metrics"]["weak_share_ratio"]),
                -float(row["metrics"]["weak_ntd"]),
                -float(row["metrics"]["persistence"]),
                row["stock_id"],
            ),
        )
        if selection_policy is not None
        else []
    )
    expressed_candidates = sorted(
        (
            row for row in candidates
            if row["metrics"]["display_bucket"] == "expressed"
        ),
        key=lambda row: (
            -row["metrics"]["display_score"],
            -row["metrics"]["raw_lane_score"],
            row["stock_id"],
        ),
    )
    sector_counts: dict[str, int] = defaultdict(int)
    selected: dict[str, list[dict[str, Any]]] = {
        "latent": [],
        "expressed": [],
    }
    overflow: list[dict[str, Any]] = []
    for bucket, rows, capacity in (
        ("latent", latent_candidates, latent_capacity),
        ("expressed", expressed_candidates, 2),
    ):
        for row in rows:
            projection = ranking_view(row)
            sector_key = row["industry_code"]
            if selection_policy is None and sector_counts[sector_key] >= 2:
                projection["overflow_reason"] = "same_industry_cap"
                overflow.append(projection)
            elif len(selected[bucket]) >= capacity:
                projection["overflow_reason"] = "lane_capacity"
                overflow.append(projection)
            else:
                sector_counts[sector_key] += 1
                selected[bucket].append(projection)
    audit = {
        "ranked_candidates": {
            "q1": [ranking_view(row) for row in latent_candidates],
            "q2": [ranking_view(row) for row in expressed_candidates],
        },
        "q1_shadow_ranked_candidates": [
            {**ranking_view(row), "shadow_rank": rank}
            for rank, row in enumerate(q1_shadow_candidates, 1)
        ],
        "sector_concentration": dict(sector_counts),
        "sector_selection_gate": selection_policy is None,
    }
    return selected, overflow, audit


def select_quadrants_3_4(
    evidence: list[dict[str, Any]],
    *,
    policy: dict[str, Any],
    published_calls: list[dict[str, Any]],
    selection_week_end: date,
) -> tuple[
    dict[str, list[dict[str, Any]]],
    list[dict[str, Any]],
    dict[str, Any],
]:
    """Rank ③/④, then apply published-call cooldown before public seats."""
    candidates: dict[str, list[tuple[dict[str, Any], dict[str, Any]]]] = {
        "flow_out": [],
        "divergence": [],
    }
    for row in evidence:
        evaluation = evaluate_evidence_quadrants_3_4(row, policy)
        bucket = evaluation["bucket"]
        if bucket:
            candidates[bucket].append((row, evaluation))

    for rows in candidates.values():
        rows.sort(
            key=lambda item: (
                -float(item[1]["ranking_score"]),
                item[0]["stock_id"],
            )
        )

    raw_rankings: dict[str, list[dict[str, Any]]] = {
        "flow_out": [],
        "divergence": [],
    }
    eligible_rankings: dict[str, list[dict[str, Any]]] = {
        "flow_out": [],
        "divergence": [],
    }
    cooldown_exclusions: list[dict[str, Any]] = []
    for bucket in ("flow_out", "divergence"):
        quadrant = 3 if bucket == "flow_out" else 4
        for raw_rank, (row, evaluation) in enumerate(candidates[bucket], 1):
            projection = quadrant_34_ranking_view(row, evaluation)
            projection["original_rank"] = raw_rank
            raw_rankings[bucket].append(projection)
            previous_call = latest_same_quadrant_call_in_cooldown(
                published_calls,
                stock_id=row["stock_id"],
                quadrant=quadrant,
                selection_week_end=selection_week_end,
                complete_weeks=int(policy["same_quadrant_cooldown_complete_weeks"]),
            )
            if previous_call:
                excluded = {
                    **projection,
                    "public_eligibility": "same_quadrant_cooldown",
                    "overflow_reason": "same_quadrant_cooldown",
                    "previous_published_call": previous_call,
                }
                cooldown_exclusions.append(excluded)
            else:
                projection["public_eligibility"] = "eligible"
                eligible_rankings[bucket].append(projection)

    q4_disclosure = resolve_q4_disclosure(policy)
    selected: dict[str, list[dict[str, Any]]] = {
        "flow_out": [],
        "divergence": [],
    }
    overflow: list[dict[str, Any]] = []
    for bucket in ("flow_out", "divergence"):
        if bucket == "flow_out":
            capacity = 2
        else:
            capacity = (
                int(policy["q4_public_capacity"])
                if q4_disclosure is not None
                else 0
            )
        for projection in eligible_rankings[bucket]:
            if len(selected[bucket]) >= capacity:
                projection = dict(projection)
                projection["overflow_reason"] = "lane_capacity"
                overflow.append(projection)
            else:
                selected[bucket].append(projection)

    shadow_rankings = {
        "flow_out": [],
        "divergence": [
            {**row, "shadow_rank": rank}
            for rank, row in enumerate(
                eligible_rankings["divergence"][: int(policy["q4_shadow_top_k"])],
                1,
            )
        ],
    }
    audit = {
        "raw_candidate_counts": {
            bucket: len(rows) for bucket, rows in candidates.items()
        },
        "public_eligible_counts": {
            bucket: len(rows) for bucket, rows in eligible_rankings.items()
        },
        "raw_rankings": raw_rankings,
        "eligible_rankings": eligible_rankings,
        "cooldown_exclusions": cooldown_exclusions,
        "shadow_rankings": shadow_rankings,
        "q4_disclosure": q4_disclosure,
    }
    return selected, overflow, audit


def canonical_payload_sha256(payload: Any) -> str:
    encoded = json.dumps(
        payload, ensure_ascii=False, sort_keys=True, separators=(",", ":")
    ).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def validate_policy_week_record(record: dict[str, Any]) -> None:
    required = {
        "schema_version",
        "selection_week_start",
        "selection_week_start_label",
        "selection_week_end",
        "selection_week_end_label",
        "price_start",
        "price_start_label",
        "episode",
        "rule_version",
        "q2_entry_policy",
        "q2_entry_baseline",
        "q2_entry_review_eligible",
        "policy_version",
        "policy_sha256",
        "policy",
        "input_hashes",
        "raw_pool",
        "dedup_after_pool",
        "shadow_ranks",
        "public_ranks",
        "data_gate",
    }
    missing = sorted(required - set(record))
    if missing:
        raise DataAbort(f"policy week record 缺欄位：{', '.join(missing)}")
    if record["data_gate"] != "PASS":
        raise DataAbort("資料 gate 非 PASS 的週不得 append policy ledger")
    if record["rule_version"] != RULE_VERSION:
        raise DataAbort(
            f"policy week record rule_version 必須是 {RULE_VERSION}"
        )
    if record["q2_entry_policy"] != Q2_ENTRY_POLICY:
        raise DataAbort("policy week record q2_entry_policy 未綁定 current policy")
    if not isinstance(record["q2_entry_baseline"], dict):
        raise DataAbort("policy week record q2_entry_baseline 必須是 object")
    baseline = record["q2_entry_baseline"]
    baseline_required = {
        "source_episode",
        "source_selection_week_end",
        "source_selection_week_end_label",
        "source_published_calls_path",
        "source_published_calls_sha256",
        "source_scan_path",
        "source_scan_sha256",
        "source_published_at",
        "public_q2_stock_ids",
    }
    baseline_missing = sorted(baseline_required - set(baseline))
    if baseline_missing:
        raise DataAbort(
            "policy week record q2_entry_baseline 缺欄位："
            + ", ".join(baseline_missing)
        )
    baseline_stock_ids = baseline.get(
        "public_q2_stock_ids"
    )
    if not isinstance(baseline_stock_ids, list):
        raise DataAbort(
            "policy week record q2_entry_baseline.public_q2_stock_ids 必須是 list"
        )
    if baseline_stock_ids != sorted(set(map(str, baseline_stock_ids))):
        raise DataAbort(
            "policy week record q2_entry_baseline.public_q2_stock_ids "
            "必須是排序後的不重複字串"
        )
    expected_review_eligible = q2_entry_policy_review_eligible(
        int(record["episode"])
    )
    if record["q2_entry_review_eligible"] is not expected_review_eligible:
        raise DataAbort(
            "policy week record q2_entry_review_eligible 與 owner adoption 不一致"
        )
    parsed_dates: dict[str, date] = {}
    for key in ("selection_week_start", "selection_week_end", "price_start"):
        try:
            parsed_dates[key] = date.fromisoformat(str(record[key]))
        except ValueError as exc:
            raise DataAbort(f"policy week record {key} 不是 YYYY-MM-DD") from exc
        expected_label = date_label(parsed_dates[key])
        if record[f"{key}_label"] != expected_label:
            raise DataAbort(
                f"policy week record {key}_label 必須是 {expected_label}"
            )
    if not (
        parsed_dates["price_start"] < parsed_dates["selection_week_start"]
        <= parsed_dates["selection_week_end"]
    ):
        raise DataAbort("policy week record 日期順序不合法")
    episode_contract = record.get("episode_contract")
    selection_policy_for_experiment = record.get("selection_policy")
    if not isinstance(episode_contract, dict) or not isinstance(
        selection_policy_for_experiment, dict
    ):
        # EP46 與更早的已發行 ledger 沒有 episode slot snapshot；它們不屬於
        # prospective A1/A2 experiment，不可為了新 contract 回改歷史 bytes。
        if int(record["episode"]) > Q2_ENTRY_POLICY_OWNER_OVERRIDE_EPISODE:
            raise DataAbort(
                "prospective policy week record 缺 canonical episode/selection contract"
            )
        experiment_is_required = False
    else:
        experiment_is_required = selection_experiment_required(
            episode=int(record["episode"]),
            episode_contract=episode_contract,
            selection_policy=selection_policy_for_experiment,
        )
    if experiment_is_required:
        experiment = record.get("selection_experiment")
        selection_policy_sha256 = str(
            record.get("selection_policy_sha256") or ""
        )
        selection_policy_payload = record.get("selection_policy")
        if (
            not re.fullmatch(r"[0-9a-f]{64}", selection_policy_sha256)
            or not isinstance(selection_policy_payload, dict)
            or selection_policy_payload.get("policy_version")
            != record.get("selection_policy_version")
        ):
            raise DataAbort(
                "prospective policy week record 缺 canonical selection policy hash/payload"
            )
        if not isinstance(experiment, dict):
            raise DataAbort(
                "prospective policy week record 缺 issuance-time selection_experiment"
            )
        expected_issuance_contract = selection_experiment_issuance_contract(
            episode=int(record["episode"]),
            selection_slot_date=parsed_dates["selection_week_end"],
            market_as_of_date=date.fromisoformat(str(record["market_as_of_date"])),
            episode_contract_snapshot_sha256=str(
                episode_contract.get("snapshot_sha256") or ""
            ),
            market_calendar_snapshot_sha256=str(
                record.get("market_calendar", {}).get("snapshot_sha256") or ""
            ),
            owner_override_exclusion=record.get("owner_override_exclusion"),
        )
        expected_contract_hash = canonical_payload_sha256(
            expected_issuance_contract
        )
        rosters = experiment.get("rosters")
        if not isinstance(rosters, dict) or any(
            not isinstance(rosters.get(key), dict)
            for key in ("a2_live", "a1_shadow")
        ):
            raise DataAbort("policy week record selection_experiment rosters 缺失")
        live_ranked = [
            str(value)
            for value in rosters["a2_live"].get("ranked_stock_ids", [])
        ]
        shadow_ranked = [
            str(value)
            for value in rosters["a1_shadow"].get("ranked_stock_ids", [])
        ]
        if (
            len(live_ranked) != len(set(live_ranked))
            or len(shadow_ranked) != len(set(shadow_ranked))
            or sorted(live_ranked) != sorted(shadow_ranked)
        ):
            raise DataAbort(
                "policy week record A1/A2 rosters 不是同一 candidate set"
            )
        expected_experiment_hash = selection_experiment_snapshot_sha256(
            selection_slot_date=parsed_dates["selection_week_end"],
            market_as_of_date=date.fromisoformat(str(record["market_as_of_date"])),
            selection_policy_sha256=selection_policy_sha256,
            episode_contract_snapshot_sha256=str(
                episode_contract.get("snapshot_sha256") or ""
            ),
            market_calendar_snapshot_sha256=str(
                record.get("market_calendar", {}).get("snapshot_sha256") or ""
            ),
            owner_override_exclusion=record.get("owner_override_exclusion"),
            live_ranked_stock_ids=live_ranked,
            shadow_ranked_stock_ids=shadow_ranked,
            issuance_contract=expected_issuance_contract,
        )
        shared_proof = str(experiment.get("shared_source_proof_sha256") or "")
        if (
            experiment.get("contract_version")
            != SELECTION_EXPERIMENT_CONTRACT_VERSION
            or experiment.get("experiment_id") != SELECTION_EXPERIMENT_ID
            or experiment.get("phase") != "FROZEN"
            or experiment.get("required_for_paired_evaluation") is not True
            or experiment.get("issuance_contract") != expected_issuance_contract
            or experiment.get("issuance_contract_sha256")
            != expected_contract_hash
            or experiment.get("experiment_snapshot_sha256")
            != expected_experiment_hash
            or experiment.get("gate_a2") != "PASS"
            or experiment.get("gate_a1") not in {"PASS", "FAIL"}
            or not re.fullmatch(r"[0-9a-f]{64}", shared_proof)
            or any(
                rosters[key].get("source_proof_sha256") != shared_proof
                for key in ("a2_live", "a1_shadow")
            )
        ):
            raise DataAbort(
                "policy week record selection_experiment freeze/hash/gate 不一致"
            )
        expected_paired = (
            experiment["gate_a1"] == "PASS"
            and record.get("owner_override_exclusion", {}).get("excluded") is False
        )
        if experiment.get("paired_admissible") is not expected_paired:
            raise DataAbort(
                "policy week record selection_experiment paired admissibility 不一致"
            )
    baseline_week_end = baseline.get("source_selection_week_end")
    if baseline_week_end is not None:
        try:
            parsed_baseline_week_end = date.fromisoformat(str(baseline_week_end))
        except ValueError as exc:
            raise DataAbort(
                "policy week record q2_entry_baseline.source_selection_week_end "
                "不是 YYYY-MM-DD"
            ) from exc
        if parsed_baseline_week_end >= parsed_dates["selection_week_end"]:
            raise DataAbort(
                "policy week record q2_entry_baseline 必須早於本期 selection week"
            )
        if baseline.get("source_selection_week_end_label") != date_label(
            parsed_baseline_week_end
        ):
            raise DataAbort(
                "policy week record q2_entry_baseline source date label 不一致"
            )
        if not all((
            baseline.get("source_episode"),
            baseline.get("source_published_calls_path"),
            baseline.get("source_scan_path"),
            baseline.get("source_published_at"),
        )):
            raise DataAbort("policy week record q2_entry_baseline 缺 source provenance")
        for hash_field in (
            "source_published_calls_sha256",
            "source_scan_sha256",
        ):
            if not re.fullmatch(
                r"[0-9a-f]{64}", str(baseline.get(hash_field) or "")
            ):
                raise DataAbort(
                    "policy week record q2_entry_baseline "
                    f"{hash_field} 不合法"
                )
    elif baseline_stock_ids or any(
        baseline.get(field) is not None
        for field in baseline_required - {
            "source_selection_week_end",
            "public_q2_stock_ids",
        }
    ):
        raise DataAbort(
            "policy week record 空 Q2 baseline 不得夾帶 source provenance／席位"
        )
    if not re.fullmatch(r"[0-9a-f]{64}", str(record["policy_sha256"])):
        raise DataAbort("policy week record policy_sha256 不合法")
    if not isinstance(record["policy"], dict):
        raise DataAbort("policy week record policy 必須是 object")
    if record["policy"].get("policy_version") != record["policy_version"]:
        raise DataAbort("policy week record policy_version 未綁定 policy payload")
    input_hashes = record["input_hashes"]
    if not isinstance(input_hashes, dict) or not input_hashes:
        raise DataAbort("policy week record input_hashes 必須是非空 object")
    for name, digest in input_hashes.items():
        if not name or not re.fullmatch(r"[0-9a-f]{64}", str(digest)):
            raise DataAbort(f"policy week record input hash 不合法：{name}")
    for key in ("raw_pool", "dedup_after_pool"):
        pool = record[key]
        if not isinstance(pool, dict) or set(pool) != {"q1", "q2", "q3", "q4"}:
            raise DataAbort(f"policy week record {key} 必須完整列 q1-q4")
        if any(not isinstance(rows, list) for rows in pool.values()):
            raise DataAbort(f"policy week record {key} 各格必須是 list")
    if not isinstance(record["shadow_ranks"].get("q4"), list):
        raise DataAbort("policy week record shadow_ranks.q4 必須是 list")


def load_policy_week_records(path: Path) -> list[dict[str, Any]]:
    existing: list[dict[str, Any]] = []
    if not path.exists():
        return existing
    for line_number, line in enumerate(
        path.read_text(encoding="utf-8").splitlines(), 1
    ):
        if not line.strip():
            continue
        try:
            row = json.loads(line)
        except json.JSONDecodeError as exc:
            raise DataAbort(
                f"policy ledger 第 {line_number} 行不是合法 JSON：{path}"
            ) from exc
        if not isinstance(row, dict):
            raise DataAbort(f"policy ledger 第 {line_number} 行不是 object：{path}")
        existing.append(row)
    return existing


def valid_policy_week_records(
    path: Path, policy_sha256: str | None = None
) -> list[dict[str, Any]]:
    """Return prospective v5 Q2-policy samples only.

    EP46 is an owner override and older rule versions are not observations of the
    adopted policy, even when their generic append-only revision is otherwise valid.
    """
    latest: dict[str, dict[str, Any]] = {}
    for row in load_policy_week_records(path):
        selection_week_end = str(row.get("selection_week_end") or "")
        if not selection_week_end:
            raise DataAbort(f"policy ledger record 缺 selection_week_end：{path}")
        latest[selection_week_end] = row
    return [
        latest[week]
        for week in sorted(latest)
        if latest[week].get("valid_for_review") is True
        and latest[week].get("rule_version") == RULE_VERSION
        and latest[week].get("q2_entry_policy") == Q2_ENTRY_POLICY
        and latest[week].get("q2_entry_review_eligible") is True
        and (
            policy_sha256 is None
            or latest[week].get("policy_sha256") == policy_sha256
        )
    ]


def append_policy_week_record(path: Path, record: dict[str, Any]) -> str:
    """Append one preregistration record; exact reruns are idempotent.

    A changed rerun cannot silently replace the record that existed before outcomes:
    it appends a superseding invalid revision, so that week does not count toward the
    eight valid complete weeks.
    """
    validate_policy_week_record(record)
    existing = load_policy_week_records(path)
    identity = record["selection_week_end"]
    prior = [
        row for row in existing
        if row.get("selection_week_end") == identity
    ]
    comparable = {
        key: value for key, value in record.items()
        if key not in {
            "run_id",
            "revision",
            "supersedes_run_id",
            "valid_for_review",
            "invalid_reason",
        }
    }
    content_sha = canonical_payload_sha256(comparable)
    if prior and prior[-1].get("content_sha256") == content_sha:
        return "already_recorded"

    revision = len(prior) + 1
    appended = {
        **record,
        "revision": revision,
        "content_sha256": content_sha,
        "valid_for_review": not prior,
        "invalid_reason": (
            None if not prior
            else "input_or_rank_changed_after_preregistration; week_void"
        ),
        "supersedes_run_id": prior[-1].get("run_id") if prior else None,
    }
    appended["run_id"] = canonical_payload_sha256(appended)
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("a", encoding="utf-8") as handle:
        handle.write(json.dumps(appended, ensure_ascii=False, sort_keys=True))
        handle.write("\n")
        handle.flush()
        os.fsync(handle.fileno())
    return "appended_valid" if appended["valid_for_review"] else "appended_week_void"


def build_markdown(result: dict[str, Any]) -> str:
    metadata = result["metadata"]
    lines = [
        f"# EP{metadata['episode']} 誰先表態 v5 四格掃描",
        "",
        f"> 法人窗：{metadata['week_start_zh']}–{metadata['week_end_zh']}；"
        f"價格窗：{metadata['price_start_zh']}→{metadata['week_end_zh']}。",
        f"> 規則唯一權威：`{metadata['rule_source']}` docstring（{metadata['rule_version']}）。",
        f"> Policy：{metadata['policy_version']} · sha256 `{metadata['policy_sha256']}`。",
        "",
        "## 市場 regime",
        "",
        "| 市場 | 基準報酬 | regime | 普通股 evidence | ①②觸發數 |",
        "|---|---:|---|---:|---:|",
    ]
    for market in ("上市", "上櫃"):
        market_result = result["market_summary"][market]
        lines.append(
            f"| {market} | {md_signed(market_result['benchmark_return_pct'], 2, '%')} | "
            f"{market_result['regime']} | {market_result['evidence_count']} | "
            f"{market_result['trigger_count']} |"
        )

    def ranking_section(title: str, entries: list[dict[str, Any]]) -> None:
        lines.extend([
            "", f"## {title}", "",
            "| 股 | 標籤 | 外資／投信（張） | R／excess | 分數 | 開獎連結 |",
            "|---|---|---:|---:|---:|---|",
        ])
        if not entries:
            lines.append("| — | 本格無合格股 | — | — | — | — |")
            return
        for row in entries:
            called = row["called_in_label"] or "—"
            lines.append(
                f"| {row['name']} {row['stock_id']} | {row['status']} | "
                f"{md_signed(row['foreign_lots'], 0)}／{md_signed(row['trust_lots'], 0)} | "
                f"{md_signed(row['adjusted_return_pct'], 2, '%')}／"
                f"{md_signed(row['excess_pct_points'], 2, 'pp')} | "
                f"{row['display_score']:.2f} | {called} |"
            )

    ranking_section("埋伏主榜", result["main_ranking"])
    ranking_section("已發動榜", result["expressed_ranking"])
    lines.extend([
        "",
        f"> ③ 全市場候選 {result['quadrant_34_candidate_counts']['flow_out']} 檔；"
        f"④ 全市場候選 {result['quadrant_34_candidate_counts']['divergence']} 檔。",
    ])
    ranking_section("③ 流出要避", result["flow_out_ranking"])
    ranking_section("④ 看戲別當佈局", result["divergence_ranking"])
    ranking_section("④ shadow top-k（不發布）", result["divergence_shadow_ranking"])
    if result["same_quadrant_cooldown"]:
        lines.extend([
            "",
            "## Same-quadrant cooldown",
            "",
            "| 股 | 原始名次 | 前次 call | 前次 verdict |",
            "|---|---:|---|---|",
        ])
        for row in result["same_quadrant_cooldown"]:
            previous = row["previous_published_call"]
            lines.append(
                f"| {row['name']} {row['stock_id']} | {row['original_rank']} | "
                f"{previous['call_id']}（{previous['selection_week_end_label']}） | "
                f"{previous.get('verdict') or '尚未開獎'} |"
            )

    lines.extend([
        "", "## Overflow 卡面小字區", "",
        "| 代號 | status pill | 原因 |",
        "|---|---|---|",
    ])
    if result["overflow_display"]:
        for row in result["overflow_display"]:
            lines.append(
                f"| {row['stock_id']} | {row['status_pill']} | {row['reason']} |"
            )
    else:
        lines.append("| — | — | 無 |")

    lines.extend([
        "", "## Overflow 完整明細", "",
        "| 股 | 原格 | 原因 | display score |",
        "|---|---|---|---:|",
    ])
    if result["overflow"]:
        for row in result["overflow"]:
            lines.append(
                f"| {row['name']} {row['stock_id']} | {row['display_bucket']} | "
                f"{row['overflow_reason']} | {row['display_score']:.2f} |"
            )
    else:
        lines.append("| — | — | 無 | — |")

    lines.extend([
        "", "## 退場名單", "",
        "| 股 | 退場規則 | 本週外資／投信 | 收盤／月線 |",
        "|---|---|---:|---:|",
    ])
    if result["exits"]:
        for row in result["exits"]:
            reason = "；".join(item["label"] for item in row["exit_reasons"])
            lines.append(
                f"| {row['name']} {row['stock_id']} | {reason} | "
                f"{md_signed(row['foreign_lots'], 0)}／{md_signed(row['trust_lots'], 0)} | "
                f"{md_signed(row['end_close'], 2)}／{md_signed(row['ma20'], 2)} |"
            )
    else:
        lines.append("| — | 無退場 | — | — |")

    lines.extend([
        "", "## 誠實邊界", "",
        "- 法人資料只能證明官方淨買賣超，不能識別主動選股、ETF 配置、卡息或避險動機。",
        "- 完整逐檔 gate、日別買量、價量、月線、除權息與來源 URL 均在同目錄 `biaotai-scan.json`。",
        "- `called_in` 只建立開獎連結，不參與 eligibility、raw score 或續週判定。",
        "",
    ])
    return "\n".join(lines)


def parse_args() -> argparse.Namespace:
    repo_root = Path(__file__).resolve().parents[4]
    parser = argparse.ArgumentParser(description="誰先表態 v5 雙市場四格常設掃描器")
    parser.add_argument("--episode", type=parse_episode_ref, required=True, help="輸出 episode ref，例如 ep44")
    parser.add_argument("--week-start", type=parse_iso_date, required=True, help="法人週窗起日 YYYY-MM-DD")
    parser.add_argument("--week-end", type=parse_iso_date, required=True, help="法人週窗末日 YYYY-MM-DD")
    parser.add_argument("--price-start", type=parse_iso_date, required=True, help="週報酬基期交易日 YYYY-MM-DD")
    parser.add_argument(
        "--history",
        type=Path,
        default=Path(__file__).resolve().with_name("biaotai-history.json"),
        help="歷史榜單 JSON",
    )
    parser.add_argument(
        "--policy",
        type=Path,
        default=DEFAULT_POLICY_PATH,
        help="versioned/hash-bound 四格 policy JSON",
    )
    parser.add_argument(
        "--selection-policy",
        type=Path,
        default=DEFAULT_SELECTION_POLICY_PATH,
        help="versioned/hash-bound A2 selection/preflight policy JSON",
    )
    parser.add_argument(
        "--episode-registry",
        type=Path,
        default=DEFAULT_EPISODE_REGISTRY_PATH,
        help="canonical episode-registry.json；slot 不得用集數奇偶推測",
    )
    parser.add_argument(
        "--episode-types",
        type=Path,
        default=DEFAULT_EPISODE_TYPES_PATH,
        help="canonical episode-types.json",
    )
    parser.add_argument(
        "--selection-preflight",
        type=Path,
        help="second pass：套用 selected-prefix-preflight-v1 PASS receipt",
    )
    parser.add_argument(
        "--policy-ledger",
        type=Path,
        default=Path(__file__).resolve().with_name("biaotai-policy-ledger.jsonl"),
        help="每週事前 shadow/policy append-only ledger",
    )
    parser.add_argument(
        "--output-dir",
        type=Path,
        help="預設 docs/self-media/podcast/ep<N>",
    )
    parser.add_argument(
        "--cache-dir",
        type=Path,
        default=repo_root / ".tmp" / "biaotai-cache",
        help="官方 JSON cache 目錄",
    )
    parser.add_argument("--refresh", action="store_true", help="忽略 cache，重抓官方資料")
    parser.add_argument("--no-history-write", action="store_true", help="驗證用：不更新 history")
    parser.add_argument(
        "--no-policy-ledger-write",
        action="store_true",
        help="驗證用：不 append policy ledger",
    )
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    if args.episode <= 0:
        raise DataAbort("episode 必須是正整數")
    if not (args.price_start < args.week_start <= args.week_end):
        raise DataAbort("日期必須滿足 price-start < week-start <= week-end")
    if args.week_end.weekday() != 4:
        raise DataAbort("--week-end 是 selection_slot_date，必須是 calendar Friday")
    output_dir = args.output_dir or Path(__file__).resolve().parent.parent / f"ep{args.episode}"
    policy_path = args.policy.resolve()
    policy, policy_sha256 = load_policy(policy_path)
    selection_policy_path = args.selection_policy.resolve()
    selection_policy, selection_policy_sha256 = load_selection_policy(
        selection_policy_path
    )
    episode_contract = load_episode_contract_snapshot(
        episode=args.episode,
        selection_slot_date=args.week_end,
        registry_path=args.episode_registry.resolve(),
        types_path=args.episode_types.resolve(),
    )
    validation_exclusion = owner_override_exclusion_snapshot(
        episode=args.episode,
        selection_policy=selection_policy,
    )
    experiment_required = selection_experiment_required(
        episode=args.episode,
        episode_contract=episode_contract,
        selection_policy=selection_policy,
    )
    policy_ledger_path = args.policy_ledger.resolve()
    podcast_dir = Path(__file__).resolve().parent.parent
    published_calls, published_call_input_hashes = load_published_call_ledger(
        podcast_dir,
        selection_week_end=args.week_end,
    )
    q2_entry_baseline = latest_prior_published_q2_baseline(
        published_calls,
        selection_week_end=args.week_end,
    )
    q2_continuation_stock_ids = set(
        q2_entry_baseline["public_q2_stock_ids"]
    )
    q2_review_eligible = q2_entry_policy_review_eligible(args.episode)
    fetcher = OfficialFetcher(args.cache_dir.resolve(), refresh=args.refresh)
    history_path = args.history.resolve()
    history = load_history(history_path)

    required_price_dates = {args.price_start}
    price_history, market_calendar = fetch_price_history(
        fetcher, args.week_end, required_price_dates
    )
    market_as_of_date = date.fromisoformat(market_calendar["market_as_of_date"])
    trading_days = [
        day for day in price_history
        if args.week_start <= day <= market_as_of_date
    ]
    if not trading_days or trading_days[-1] != market_as_of_date:
        raise DataAbort(f"法人窗未涵蓋 market as-of {date_label(market_as_of_date)}")

    # 完整交易週驗證（2026-07-26 新增）。原本只驗「起 < 迄」與末日存在，
    # 所以打錯參數餵一個三日窗也能跑完，還會產出自稱「本週」的法人累計與排名——
    # 聽眾看到的「一週雙買」其實只有三天。這裡驗「窗必須蓋滿它所屬那個 ISO 週的所有交易日」。
    iso_week = args.week_end.isocalendar()[:2]
    same_week_days = [d for d in price_history if d.isocalendar()[:2] == iso_week]
    if args.week_start.isocalendar()[:2] != iso_week:
        raise DataAbort(
            f"法人窗跨週：起日 {date_label(args.week_start)} 與末日 {date_label(args.week_end)} 不在同一 ISO 週"
        )
    missing_days = [d for d in same_week_days if not (args.week_start <= d <= args.week_end)]
    if missing_days:
        raise DataAbort(
            "法人窗不是完整交易週："
            f"{date_label(args.week_start)}~{date_label(args.week_end)} 漏掉同週的 "
            + "、".join(date_label(d) for d in missing_days)
            + "。餵不完整的窗會產出自稱「本週」但其實只有部分天數的法人累計。"
        )
    flow_by_day = {day: fetch_flow_day(fetcher, day) for day in trading_days}
    benchmarks = fetch_benchmarks(fetcher, args.price_start, market_as_of_date)
    companies = fetch_company_maps(fetcher, market_as_of_date)
    # 公司行動的取數範圍必須覆蓋所有下游指標中最長的回看窗，不是觀察窗。
    # MA20 是目前最長的（20 個交易日）；未來加 ma60／布林／RSI 要同步改 MAX_LOOKBACK_DAYS，
    # 否則會重演 2026-07-26 那次上櫃 178 檔漏還原。
    price_days_desc = sorted(price_history)
    action_start = price_days_desc[-MAX_LOOKBACK_DAYS] if len(price_days_desc) >= MAX_LOOKBACK_DAYS else price_days_desc[0]
    listed_events, tpex_events, action_coverage = fetch_corporate_actions(
        fetcher, action_start, market_as_of_date
    )

    previous_week = latest_history_week(history, args.week_end)
    previous_signals = {
        row["stock_id"]: row
        for row in (previous_week or {}).get("signals", [])
        if row.get("trigger") and not row.get("exited")
    }

    end_prices = price_history[market_as_of_date]
    start_prices = price_history[args.price_start]
    evidence: list[dict[str, Any]] = []
    market_summary = {
        market: {
            "benchmark_start": rounded(benchmarks[market]["start"], 2),
            "benchmark_end": rounded(benchmarks[market]["end"], 2),
            "benchmark_return_pct": rounded(benchmarks[market]["return_pct"], 6),
            "regime": "修正週" if benchmarks[market]["return_pct"] < -3 else "正常週",
            "regime_rule": "對應市場基準週跌幅 < -3%",
            "evidence_count": 0,
            "trigger_count": 0,
        }
        for market in ("上市", "上櫃")
    }

    # 被排除的非普通股要留紀錄：靜默剔除等於「我們宣稱掃了全市場」但沒說掃了什麼
    excluded_non_ordinary: list[dict[str, Any]] = []
    for market in ("上市", "上櫃"):
        stock_ids = sorted(end_prices[market])
        for stock_id in stock_ids:
            end_row = end_prices[market][stock_id]
            start_row = start_prices[market].get(stock_id)
            if not start_row:
                continue
            company = companies[market].get(stock_id, {})
            # 母體只收普通股。四碼字形擋不掉 TDR（91xx 也是四碼），要看官方產業別。
            if not is_ordinary_share(stock_id, company):
                excluded_non_ordinary.append({
                    "stock_id": stock_id,
                    "market": market,
                    "name": company.get("name", ""),
                    "industry_code": company.get("industry_code", ""),
                    "reason": "存託憑證" if company.get("industry_code") == DEPOSITARY_RECEIPT_INDUSTRY else "查無官方公司基本資料",
                })
                continue
            issued_shares_value = company.get("issued_common_shares")
            if (
                isinstance(issued_shares_value, bool)
                or not isinstance(issued_shares_value, (int, float))
                or not math.isfinite(float(issued_shares_value))
                or float(issued_shares_value) <= 0
            ):
                raise DataAbort(
                    f"{market} {stock_id} 專屬股數欄位缺值／非正數；"
                    "不得以實收資本額÷面額或 0 代替"
                )
            issued_shares_value = float(issued_shares_value)
            industry_code = company.get("industry_code") or "unknown"
            industry = INDUSTRY_NAMES.get(industry_code, f"產業代碼 {industry_code}")

            daily_flows = []
            foreign_values: list[float] = []
            trust_values: list[float] = []
            week_price_rows = []
            for day in trading_days:
                price_row = price_history[day][market].get(stock_id)
                flow_row = flow_by_day[day][market].get(stock_id, {})
                foreign = float(flow_row.get("foreign_lots", 0.0))
                trust = float(flow_row.get("trust_lots", 0.0))
                foreign_values.append(foreign)
                trust_values.append(trust)
                daily_flows.append({
                    "date": date_label(day),
                    "foreign_lots": rounded(foreign, 3),
                    "trust_lots": rounded(trust, 3),
                })
                if price_row:
                    week_price_rows.append((day, price_row))

            foreign_lots = sum(foreign_values)
            trust_lots = sum(trust_values)
            total_buy_lots = foreign_lots + trust_lots
            recent2_foreign = sum(foreign_values[-2:])
            recent2_trust = sum(trust_values[-2:])
            avg_daily_volume_lots = sum(
                (row.get("shares") or 0.0) / 1000.0 for _, row in week_price_rows
            ) / len(trading_days)
            avg_daily_turnover = sum(
                row.get("turnover") or 0.0 for _, row in week_price_rows
            ) / len(trading_days)
            q = (
                min(foreign_lots / avg_daily_volume_lots, trust_lots / avg_daily_volume_lots)
                if avg_daily_volume_lots > 0
                else None
            )

            corporate_actions: list[dict[str, Any]] = []
            corporate_action_verified = (
                market == "上市"
                or bool(action_coverage.get("tpex_covers_window"))
            )
            if market == "上市":
                corporate_actions.extend(return_window_events(
                    listed_events.get(stock_id, []), args.price_start, market_as_of_date
                ))
            else:
                corporate_actions.extend(return_window_events(
                    tpex_events.get(stock_id, []), args.price_start, market_as_of_date
                ))

            start_close = float(start_row["close"])
            end_close = float(end_row["close"])
            raw_return = (end_close / start_close - 1) * 100
            adjusted_return = adjusted_total_return_pct(
                start_close, end_close, corporate_actions
            )
            benchmark_return = float(benchmarks[market]["return_pct"])
            alpha = adjusted_return - benchmark_return
            regime = market_summary[market]["regime"]

            liquidity_pass = avg_daily_turnover >= 50_000_000
            price_floor_pass = end_close >= 5
            if regime == "修正週":
                threshold = -6.0 if market == "上櫃" else -2.0
                price_gate_pass = alpha > threshold
                price_gate_detail = f"excess>{threshold:+.0f}pp"
            else:
                price_gate_pass = raw_return <= 2.0 or alpha > 5.0
                price_gate_detail = "raw R<=+2% or excess>+5pp"

            entry_class = (
                SignalEntryClass.CONTINUATION
                if stock_id in q2_continuation_stock_ids
                else SignalEntryClass.NEW
            )
            quadrant_12 = evaluate_quadrants_1_2(
                foreign_lots=foreign_lots,
                trust_lots=trust_lots,
                recent2_foreign_lots=recent2_foreign,
                recent2_trust_lots=recent2_trust,
                q=q,
                raw_return_pct=raw_return,
                end_close=end_close,
                issued_shares=issued_shares_value,
                liquidity_pass=liquidity_pass,
                price_floor_pass=price_floor_pass,
                corporate_action_verified=corporate_action_verified,
                regime_price_gate_pass=price_gate_pass,
                policy=policy,
                entry_class=entry_class,
                adjusted_return_pct=adjusted_return,
                corporate_action_present=bool(corporate_actions),
                selection_policy=selection_policy,
            )
            base_trigger = bool(quadrant_12["trigger"])
            c_score = clamp((q or 0.0) / 0.25)
            a_score = clamp((alpha - 2.0) / 8.0)
            u_score = clamp((8.0 - adjusted_return) / 8.0)
            m_score = clamp(adjusted_return / 8.0)
            latent_score = 100 * c_score * a_score * u_score
            expressed_score = 100 * c_score * a_score * m_score
            if quadrant_12["price_stage"] == "q1":
                price_state = "latent"
                display_bucket = "latent"
            else:
                price_state = "building" if raw_return <= 8 else "expressed"
                display_bucket = "expressed"
            raw_lane_score = latent_score if display_bucket == "latent" else expressed_score

            previous = previous_signals.get(stock_id)

            closes = [
                (day, price_history[day][market][stock_id]["close"])
                for day in price_history
                if stock_id in price_history[day][market]
            ]
            closes = closes[-20:]
            # MA20 必須用除權息還原價（2026-07-25 修）。原本直接平均 raw close，
            # 若窗內有除息，除息前那幾天的價格含股息、月線被墊高 → 假跌破 → exit_4 誤殺。
            # 實證：遠東新 1402（7/14 除息 1.25）raw MA20 27.8625 但還原後 27.175，
            # 收盤 27.35 其實在月線上，卻被判破月線硬退。
            ma20_dividends: list[dict[str, Any]] = []
            window_labels = {date_label(day) for day, _ in closes}
            if market == "上市":
                # MI_INDEX 的 X 是「無比價」記號，不必然是除權息；6988 在停牌後
                # 恢復交易也會出現 X。上市公司行動改以官方 TWT48U 日期與金額為準。
                for ev in listed_events.get(stock_id, []):
                    if ev.get("date") in window_labels:
                        ma20_dividends.append({
                            "date": ev["date"],
                            "cash": float(ev.get("cash_dividend", 0.0)),
                            "stock_ratio": float(ev.get("stock_dividend_ratio", 0.0)),
                            "sub_ratio": float(ev.get("subscription_ratio", 0.0)),
                            "sub_price": float(ev.get("subscription_price", 0.0)),
                        })
            else:
                # 上櫃沒有 X 旗標（exdiv_marker 恆 False），改用 tpex_exright_prepost 的日期比對
                for ev in tpex_events.get(stock_id, []):
                    if ev.get("date") in window_labels:
                        ma20_dividends.append({
                            "date": ev["date"],
                            "cash": float(ev.get("cash_dividend", 0.0)),
                            "stock_ratio": float(ev.get("stock_dividend_ratio", 0.0)),
                            "sub_ratio": float(ev.get("subscription_ratio", 0.0)),
                            "sub_price": float(ev.get("subscription_price", 0.0)),
                        })
            # all([]) 是 vacuous truth：空陣列不等於「查過了沒有事件」。
            # 上櫃在來源覆蓋不到整個回看窗時，空陣列可能只是「沒查到」，必須輸出 unknown。
            # 2026-07-26 實測：EP40 有 178 檔上櫃處於這個狀態，卻全部宣稱 verified=true。
            amounts_known = all(x["cash"] is not None for x in ma20_dividends)
            if market == "上市":
                ma20_adjust_verified: bool | None = amounts_known
            elif action_coverage.get("tpex_covers_window"):
                ma20_adjust_verified = amounts_known
            else:
                # 來源蓋不滿回看窗：有查到事件就照還原但標 unknown（可能還有沒查到的），
                # 完全沒查到更不能宣稱已驗。
                ma20_adjust_verified = None
            if closes and len(closes) == 20:
                adjusted_closes = []
                # 台股除權息參考價（三類公司行動同一條公式）：
                #   (前一日收盤 − 現金股利 + 認購率 × 認購價) ÷ (1 + 配股率 + 認購率)
                # 三類都要，缺一類就會漏還原一整群股票（2026-07-26 逐項實證）：
                #   除息   環球晶 6488 現金 5.7
                #   除權   信驊 5274 現金 0、配股率 0.1 —— 只扣現金等於完全沒還原
                #   現金增資 進泰電子 3465 現金 0、配股率 0、認購率 0.198／認購價 30
                #            —— 前兩項都是 0，只看現金與配股會把整列丟掉
                # 多個事件由早到晚依序套用，不可把現金加總後一次扣。
                later_events = sorted(ma20_dividends, key=lambda x: x["date"])
                for day, value in closes:
                    label = date_label(day)
                    adjusted = value
                    for ev in later_events:
                        if ev["date"] <= label:
                            continue
                        cash = ev.get("cash") or 0.0
                        stock_ratio = ev.get("stock_ratio") or 0.0
                        sub_ratio = ev.get("sub_ratio") or 0.0
                        sub_price = ev.get("sub_price") or 0.0
                        adjusted = (adjusted - cash + sub_ratio * sub_price) / (
                            1.0 + stock_ratio + sub_ratio
                        )
                    adjusted_closes.append(adjusted)
                ma20 = sum(adjusted_closes) / 20
            else:
                ma20 = None
                # 沒算出 MA20 就不能宣稱「還原驗過」——那是對一個不存在的指標背書。
                # 2026-07-31 實測：欣新網 2949 收盤不足 20 日、ma20=None，
                # 卻仍輸出 ma20_adjust_verified=true，被 check-ma20-coverage 抓到
                # 「月線高估 0.00 元」（因為根本沒有月線）。verified 必須綁到指標真的算出來。
                ma20_adjust_verified = None
            week_high = max(
                (row.get("high") or row["close"] for _, row in week_price_rows),
                default=end_close,
            )

            previous_streak = int((previous or {}).get("trigger_streak_weeks", 0))
            attempted_streak = previous_streak + 1 if previous else 1
            no_new_week_high = bool(
                previous
                and previous.get("week_high") is not None
                and week_high <= float(previous["week_high"])
            )
            exit_reasons: list[dict[str, str]] = []
            if previous:
                if not (
                    quadrant_12["weekly_dual_buy"]
                    and quadrant_12["authoritative_price_stage_gate_pass"]
                    and quadrant_12["q_at_least_0_02"]
                    and quadrant_12["recent2_both_positive"]
                ):
                    exit_reasons.append({
                        "rule": "exit_1_signal_reversed_or_failed",
                        "label": "外資投信雙買訊號翻轉／失效",
                    })
                if (
                    previous.get("price_state") == "expressed"
                    and price_state == "latent"
                    and previous.get("end_close") is not None
                    and end_close < float(previous["end_close"])
                ):
                    exit_reasons.append({
                        "rule": "exit_2_expressed_back_to_latent",
                        "label": "已發動跌回埋伏格（表態失敗）",
                    })
                if attempted_streak >= 4 and no_new_week_high:
                    exit_reasons.append({
                        "rule": "exit_3_week4_no_new_high",
                        "label": "第4週仍未創高",
                    })
                if ma20 is not None and end_close < ma20:
                    if ma20_adjust_verified is False or ma20_adjust_verified is None:
                        # 月線的除權息還原沒驗過就不准硬退：未還原的月線偏高，
                        # 「破月線」可能是假的（EP40 實測 21 檔上櫃是這種假跌破，
                        # 信驊 5274 月線被高估 517 元）。改成浮出來讓人判，不靜默誤殺。
                        exit_reasons.append({
                            "rule": "exit_4_below_ma20_unverified",
                            "label": "疑破月線（除權息還原未驗證·需人工確認）",
                            "needs_adjudication": True,
                            "ma20_adjust_verified": ma20_adjust_verified,
                        })
                    else:
                        exit_reasons.append({
                            "rule": "exit_4_below_ma20",
                            "label": "破月線硬退",
                        })
                if not base_trigger and not exit_reasons:
                    exit_reasons.append({
                        "rule": "exit_1_signal_reversed_or_failed",
                        "label": "入榜訊號失效",
                    })

            exited = bool(exit_reasons)
            trigger = base_trigger and not exited
            previous_total_buy = (
                float(previous.get("total_buy_lots", 0.0)) if previous else None
            )
            buy_decay = bool(
                previous
                and previous_total_buy is not None
                and previous_total_buy > 0
                and total_buy_lots < previous_total_buy * 0.5
            )
            week3_no_high_decay = bool(previous and attempted_streak >= 3 and no_new_week_high)
            if trigger and previous and (buy_decay or week3_no_high_decay):
                status_label = "續訊號・衰退"
            elif trigger and previous:
                status_label = f"續訊號・第 {min(attempted_streak, 3)} 週"
            elif trigger:
                status_label = "新訊號"
            elif exited:
                status_label = "退場"
            else:
                status_label = "未觸發"

            display_weeks = min(attempted_streak, 3) if previous else 1
            display_score = raw_lane_score * (0.85 ** (display_weeks - 1))
            prior_calls = called_entries(history, stock_id)
            latest_call = max(prior_calls, key=lambda item: int(item.get("episode", 0)), default=None)
            called_in_status = "已點名開獎" if latest_call else None
            chase_warning = bool(latest_call and price_state == "expressed" and alpha > 15)
            called_in_label = None
            if latest_call:
                realized = " 兌現" if chase_warning else ""
                warning = "・已表態完・追高別上" if chase_warning else ""
                called_in_label = (
                    f"EP{latest_call.get('episode')} 已點名開獎・本週 "
                    f"{adjusted_return:+.1f}%{realized}{warning}"
                )
            last_day_fading = foreign_values[-1] < 0 or trust_values[-1] < 0
            persistence = min(
                clamp(recent2_foreign / foreign_lots),
                clamp(recent2_trust / trust_lots),
            ) if foreign_lots > 0 and trust_lots > 0 else 0.0
            quadrant_34 = evaluate_quadrants_3_4(
                foreign_lots=foreign_lots,
                trust_lots=trust_lots,
                recent2_foreign_lots=recent2_foreign,
                recent2_trust_lots=recent2_trust,
                issued_shares=issued_shares_value,
                raw_return_pct=raw_return,
                excess_pct_points=alpha,
                liquidity_pass=liquidity_pass,
                price_floor_pass=price_floor_pass,
                corporate_action_verified=corporate_action_verified,
                policy=policy,
            )

            row = {
                "stock_id": stock_id,
                "name": company.get("name") or end_row.get("name") or stock_id,
                "market": market,
                "industry_code": industry_code,
                "industry": industry,
                "source_dates": {
                    "price_start": date_label(args.price_start),
                    "week_start": date_label(args.week_start),
                    "week_end": date_label(market_as_of_date),
                    "selection_slot_date": date_label(args.week_end),
                    "market_as_of_date": date_label(market_as_of_date),
                    "trading_days": [date_label(day) for day in trading_days],
                },
                "daily_institutional": daily_flows,
                "price": {
                    "start_close": rounded(start_close, 4),
                    "end_close": rounded(end_close, 4),
                    "week_high": rounded(week_high, 4),
                    "ma20": rounded(ma20, 4),
                    "ma20_basis": "除權息還原",
                    "ma20_dividends_in_window": ma20_dividends,
                    "ma20_adjust_verified": ma20_adjust_verified,
                    "ma20_dates": [date_label(day) for day, _ in closes],
                    "below_ma20": bool(ma20 is not None and end_close < ma20),
                    "raw_return_pct": rounded(raw_return, 6),
                    "adjusted_return_pct": rounded(adjusted_return, 6),
                    "corporate_actions": corporate_actions,
                    "corporate_action_verified": corporate_action_verified,
                },
                "benchmark": {
                    "name": "加權價指數 FMTQIK" if market == "上市" else "櫃買價指數 tradingIndex",
                    "return_pct": rounded(benchmark_return, 6),
                    "regime": regime,
                },
                "metrics": {
                    "foreign_lots": rounded(foreign_lots, 3),
                    "trust_lots": rounded(trust_lots, 3),
                    "total_buy_lots": rounded(total_buy_lots, 3),
                    "foreign_streak_days": sign_streak(foreign_values),
                    "trust_streak_days": sign_streak(trust_values),
                    "recent2_foreign_lots": rounded(recent2_foreign, 3),
                    "recent2_trust_lots": rounded(recent2_trust, 3),
                    "avg_daily_volume_lots": rounded(avg_daily_volume_lots, 3),
                    "avg_daily_turnover_ntd": rounded(avg_daily_turnover, 0),
                    "issued_common_shares": rounded(issued_shares_value, 0),
                    "issued_common_shares_field": company.get(
                        "issued_common_shares_field"
                    ),
                    "weak_share_ratio": rounded(
                        quadrant_34["weak_share_ratio"], 9
                    ),
                    "weak_ntd": rounded(quadrant_12["weak_ntd"], 0),
                    "q_weaker_side_over_adv": rounded(q, 6),
                    "persistence": rounded(persistence, 6),
                    "raw_return_pct": rounded(raw_return, 6),
                    "adjusted_return_pct": rounded(adjusted_return, 6),
                    "excess_pct_points": rounded(alpha, 6),
                    "C": rounded(c_score, 6),
                    "A": rounded(a_score, 6),
                    "U": rounded(u_score, 6),
                    "M": rounded(m_score, 6),
                    "latent_score": rounded(latent_score, 4),
                    "expressed_score": rounded(expressed_score, 4),
                    "raw_lane_score": rounded(raw_lane_score, 4),
                    "display_score": rounded(display_score, 4),
                    "price_state": price_state,
                    "display_bucket": display_bucket,
                    "quadrant_34_ranking_score": rounded(
                        quadrant_34["ranking_score"], 6
                    ),
                    "quadrant_34_bucket": quadrant_34["bucket"],
                },
                "gates": {
                    "foreign_at_least_500": foreign_lots >= 500,
                    "trust_at_least_500": trust_lots >= 500,
                    "q_at_least_0_02": quadrant_12["q_at_least_0_02"],
                    "recent2_both_positive": quadrant_12["recent2_both_positive"],
                    "liquidity_at_least_50m": liquidity_pass,
                    "close_at_least_5": price_floor_pass,
                    "corporate_action_verified": corporate_action_verified,
                    "regime_price_gate": price_gate_pass,
                    "regime_price_gate_detail": price_gate_detail,
                    "quadrant_1_2": quadrant_12,
                    "base_trigger": base_trigger,
                    "quadrant_3_flow_out": quadrant_34["flow_out"],
                    "quadrant_4_divergence": quadrant_34["divergence"],
                },
                "history": {
                    "previous_week_end": (previous_week or {}).get("week_end"),
                    "previous_signal": previous,
                    "called_in": prior_calls,
                },
                "status": {
                    "trigger": trigger,
                    "label": status_label,
                    "trigger_streak_weeks": attempted_streak if trigger else 0,
                    "display_week_number": display_weeks if trigger else None,
                    "buy_decay_below_50pct": buy_decay,
                    "week3_no_new_high_decay": week3_no_high_decay,
                    "previous_total_buy_lots": rounded(previous_total_buy, 3),
                    "last_day_fading": last_day_fading,
                    "called_in_status": called_in_status,
                    "called_in_label": called_in_label,
                    "chase_warning": "已表態完・追高別上" if chase_warning else None,
                    "exit_reasons": exit_reasons,
                },
            }
            evidence.append(row)
            market_summary[market]["evidence_count"] += 1
            if trigger:
                market_summary[market]["trigger_count"] += 1

    selected, overflow, quadrant_12_audit = select_quadrants_1_2(
        evidence, selection_policy=selection_policy
    )

    quadrant_34_selected, quadrant_34_overflow, quadrant_34_audit = (
        select_quadrants_3_4(
            evidence,
            policy=policy,
            published_calls=published_calls,
            selection_week_end=args.week_end,
        )
    )
    overflow.extend(quadrant_34_overflow)

    ranked_rows_by_quadrant = {
        "q1": quadrant_12_audit["ranked_candidates"]["q1"],
        "q2": quadrant_12_audit["ranked_candidates"]["q2"],
        "q3": quadrant_34_audit["eligible_rankings"]["flow_out"],
        "q4": quadrant_34_audit["eligible_rankings"]["divergence"],
    }
    shadow_ranked_rows = quadrant_12_audit["q1_shadow_ranked_candidates"]
    provisional_rankings = {
        quadrant: [str(row["stock_id"]) for row in rows]
        for quadrant, rows in ranked_rows_by_quadrant.items()
    }
    shadow_ranked_stock_ids = [
        str(row["stock_id"]) for row in shadow_ranked_rows
    ]
    selection_snapshot_sha256 = canonical_payload_sha256({
        "selection_slot_date": args.week_end.isoformat(),
        "market_as_of_date": market_as_of_date.isoformat(),
        "selection_policy_sha256": selection_policy_sha256,
        "provisional_rankings": provisional_rankings,
    })
    experiment_issuance_contract = selection_experiment_issuance_contract(
        episode=args.episode,
        selection_slot_date=args.week_end,
        market_as_of_date=market_as_of_date,
        episode_contract_snapshot_sha256=episode_contract["snapshot_sha256"],
        market_calendar_snapshot_sha256=market_calendar["snapshot_sha256"],
        owner_override_exclusion=validation_exclusion,
    )
    experiment_issuance_contract_sha256 = canonical_payload_sha256(
        experiment_issuance_contract
    )
    experiment_snapshot_sha256 = selection_experiment_snapshot_sha256(
        selection_slot_date=args.week_end,
        market_as_of_date=market_as_of_date,
        selection_policy_sha256=selection_policy_sha256,
        episode_contract_snapshot_sha256=episode_contract["snapshot_sha256"],
        market_calendar_snapshot_sha256=market_calendar["snapshot_sha256"],
        owner_override_exclusion=validation_exclusion,
        live_ranked_stock_ids=provisional_rankings["q1"],
        shadow_ranked_stock_ids=shadow_ranked_stock_ids,
        issuance_contract=experiment_issuance_contract,
    )
    materialized_preflight: dict[str, Any] | None = None
    if args.selection_preflight is not None:
        materialized_preflight, preflight_selected = (
            materialize_selected_prefix_receipt(
                args.selection_preflight.resolve(),
                ranked_rows=ranked_rows_by_quadrant,
                selection_slot_date=args.week_end,
                market_as_of_date=market_as_of_date,
                selection_policy_sha256=selection_policy_sha256,
                episode_contract_snapshot_sha256=episode_contract["snapshot_sha256"],
                market_calendar_snapshot_sha256=market_calendar["snapshot_sha256"],
                owner_override_exclusion=validation_exclusion,
                shadow_ranked_rows=shadow_ranked_rows,
                experiment_required=experiment_required,
                experiment_snapshot_sha256=experiment_snapshot_sha256,
                experiment_issuance_contract=experiment_issuance_contract,
            )
        )
        selected = {
            "latent": preflight_selected["q1"],
            "expressed": preflight_selected["q2"],
        }
        quadrant_34_selected = {
            "flow_out": preflight_selected["q3"],
            "divergence": preflight_selected["q4"],
        }
        selected_ids = {
            str(row["stock_id"])
            for rows in preflight_selected.values()
            for row in rows
        }
        status_by_id = {
            str(item["stock_id"]): item["status"]
            for lane in materialized_preflight["quadrants"].values()
            for item in lane["resolved_prefix"]
        }
        overflow = list(quadrant_34_audit["cooldown_exclusions"])
        for rows in ranked_rows_by_quadrant.values():
            for row in rows:
                stock_id = str(row["stock_id"])
                if stock_id in selected_ids:
                    continue
                overflow.append({
                    **row,
                    "overflow_reason": (
                        "new_call_hard_block"
                        if status_by_id.get(stock_id) == "HARD_BLOCK"
                        else "lane_capacity"
                    ),
                })

    materialized_experiment = (
        materialized_preflight.get("selection_experiment")
        if materialized_preflight is not None
        else None
    )
    shadow_selected: list[dict[str, Any]] = []
    if isinstance(materialized_experiment, dict):
        shadow_by_id = {str(row["stock_id"]): row for row in shadow_ranked_rows}
        shadow_actual_ids = [
            str(value)
            for value in materialized_experiment["rosters"]["a1_shadow"][
                "actual_selected_stock_ids"
            ]
        ]
        shadow_selected = [shadow_by_id[stock_id] for stock_id in shadow_actual_ids]

    exits = []
    for row in evidence:
        if not row["status"]["exit_reasons"]:
            continue
        exits.append({
            "stock_id": row["stock_id"],
            "name": row["name"],
            "market": row["market"],
            "foreign_lots": row["metrics"]["foreign_lots"],
            "trust_lots": row["metrics"]["trust_lots"],
            "end_close": row["price"]["end_close"],
            "ma20": row["price"]["ma20"],
            "exit_reasons": row["status"]["exit_reasons"],
        })

    overflow_display = [
        {
            "stock_id": row["stock_id"],
            "status_pill": row["status"],
            "reason": "席次讓位",
        }
        for row in overflow[:3]
    ]

    generated_at = datetime.now(ZoneInfo("Asia/Taipei")).isoformat(timespec="seconds")
    regression_checks: list[dict[str, Any]] = []
    if (
        args.episode == 38
        and args.week_start == date(2026, 7, 13)
        and args.week_end == date(2026, 7, 17)
        and args.price_start == date(2026, 7, 9)
    ):
        by_id = {row["stock_id"]: row for row in evidence}
        fixture_checks = (
            (
                "6505_expressed_called_in",
                "6505 trigger=true、display_bucket=expressed、已點名開獎並顯示追高別上",
                bool(
                    by_id.get("6505", {}).get("status", {}).get("trigger")
                    and by_id.get("6505", {}).get("metrics", {}).get("display_bucket") == "expressed"
                    and by_id.get("6505", {}).get("status", {}).get("called_in_status") == "已點名開獎"
                    and "已表態完・追高別上"
                    in (by_id.get("6505", {}).get("status", {}).get("called_in_label") or "")
                ),
            ),
            (
                "2892_latent_continuation_week2",
                "2892 trigger=true、display_bucket=latent、續訊號第2週",
                bool(
                    by_id.get("2892", {}).get("status", {}).get("trigger")
                    and by_id.get("2892", {}).get("metrics", {}).get("display_bucket") == "latent"
                    and by_id.get("2892", {}).get("status", {}).get("trigger_streak_weeks") == 2
                    and by_id.get("2892", {}).get("status", {}).get("label")
                    == "續訊號・第 2 週"
                ),
            ),
            (
                "2892_overflow_display_visible",
                "2892 位於最多3檔的 overflow_display，且只列代號、status pill、席次讓位",
                bool(
                    len(overflow_display) <= 3
                    and any(
                        row == {
                            "stock_id": "2892",
                            "status_pill": "續訊號・第 2 週",
                            "reason": "席次讓位",
                        }
                        for row in overflow_display
                    )
                ),
            ),
        )
        regression_checks = [
            {"id": check_id, "expected": expected, "result": "PASS" if passed else "FAIL"}
            for check_id, expected, passed in fixture_checks
        ]
        failures = [check["id"] for check in regression_checks if check["result"] != "PASS"]
        if failures:
            raise DataAbort(f"EP38 v2 regression failed：{', '.join(failures)}")

    history_input = {
        "called_in": history.get("called_in", {}),
        "weeks": [
            week for week in history.get("weeks", [])
            if str(week.get("week_end", "")) < args.week_end.isoformat()
        ],
    }
    input_hashes = {
        **{
            f"official:{name}": source["sha256"]
            for name, source in sorted(fetcher.sources.items())
        },
        **{
            f"published:{name}": digest
            for name, digest in sorted(published_call_input_hashes.items())
        },
        "history:prior_semantic_payload": canonical_payload_sha256(history_input),
    }
    pending_experiment = (
        {
            "contract_version": SELECTION_EXPERIMENT_CONTRACT_VERSION,
            "experiment_id": SELECTION_EXPERIMENT_ID,
            "phase": "PENDING",
            "required_for_paired_evaluation": True,
            "experiment_snapshot_sha256": experiment_snapshot_sha256,
            "issuance_contract": experiment_issuance_contract,
            "issuance_contract_sha256": experiment_issuance_contract_sha256,
            "roster_rankings": {
                "a2_live": provisional_rankings["q1"],
                "a1_shadow": shadow_ranked_stock_ids,
            },
        }
        if experiment_required
        else None
    )
    pending_source_hashes = {
        "selection_policy": selection_policy_sha256,
        "selection_snapshot": selection_snapshot_sha256,
        "episode_contract": episode_contract["snapshot_sha256"],
        "market_calendar": market_calendar["snapshot_sha256"],
    }
    if experiment_required:
        pending_source_hashes.update({
            "experiment_snapshot": experiment_snapshot_sha256,
            "experiment_issuance_contract": (
                experiment_issuance_contract_sha256
            ),
        })
    selection_preflight = materialized_preflight or {
        "contract_version": "selected-prefix-preflight-v1",
        "gate": "PENDING",
        "selection_slot_date": args.week_end.isoformat(),
        "market_as_of_date": market_as_of_date.isoformat(),
        "as_of_date": market_as_of_date.isoformat(),
        "end_date_exclusive": (market_as_of_date + timedelta(days=1)).isoformat(),
        "receipt_path": "selection-preflight.json",
        "source_hashes": pending_source_hashes,
        "quadrants": {
            quadrant: {
                "capacity": int(selection_policy["public_capacity"][quadrant]),
                "resolved_prefix": [],
                "selected_stock_ids": [],
            }
            for quadrant in ("q1", "q2", "q3", "q4")
        },
    }
    selection_experiment = materialized_experiment or pending_experiment
    raw_pool_12 = {
        "q1": [
            row["stock_id"] for row in evidence
            if row["status"]["trigger"]
            and row["metrics"]["display_bucket"] == "latent"
        ],
        "q2": [
            row["stock_id"] for row in evidence
            if row["status"]["trigger"]
            and row["metrics"]["display_bucket"] == "expressed"
        ],
    }
    policy_week_record = {
        "schema_version": 1,
        "selection_week_start": args.week_start.isoformat(),
        "selection_week_start_label": date_label(args.week_start),
        "selection_week_end": args.week_end.isoformat(),
        "selection_week_end_label": date_label(args.week_end),
        "selection_slot_date": args.week_end.isoformat(),
        "market_as_of_date": market_as_of_date.isoformat(),
        "episode_contract": episode_contract,
        "market_calendar": market_calendar,
        "owner_override_exclusion": validation_exclusion,
        "price_start": args.price_start.isoformat(),
        "price_start_label": date_label(args.price_start),
        "episode": args.episode,
        "rule_version": RULE_VERSION,
        "q2_entry_policy": Q2_ENTRY_POLICY,
        "q2_entry_baseline": q2_entry_baseline,
        "q2_entry_review_eligible": q2_review_eligible,
        "policy_version": policy["policy_version"],
        "policy_sha256": policy_sha256,
        "policy": policy,
        "selection_policy_version": selection_policy["policy_version"],
        "selection_policy_sha256": selection_policy_sha256,
        "selection_policy": selection_policy,
        "input_hashes": input_hashes,
        "raw_pool": {
            **raw_pool_12,
            "q3": [
                row["stock_id"]
                for row in quadrant_34_audit["raw_rankings"]["flow_out"]
            ],
            "q4": [
                row["stock_id"]
                for row in quadrant_34_audit["raw_rankings"]["divergence"]
            ],
        },
        "dedup_after_pool": {
            **raw_pool_12,
            "q3": [
                row["stock_id"]
                for row in quadrant_34_audit["eligible_rankings"]["flow_out"]
            ],
            "q4": [
                row["stock_id"]
                for row in quadrant_34_audit["eligible_rankings"]["divergence"]
            ],
        },
        "same_quadrant_cooldown": [
            {
                "stock_id": row["stock_id"],
                "quadrant": row["quadrant"],
                "original_rank": row["original_rank"],
                "previous_published_call": row["previous_published_call"],
            }
            for row in quadrant_34_audit["cooldown_exclusions"]
        ],
        "shadow_ranks": {
            "q1_a1_q_first": [
                {
                    "rank": row["shadow_rank"],
                    "stock_id": row["stock_id"],
                    "q_weaker_side_over_adv": row["q_weaker_side_over_adv"],
                }
                for row in quadrant_12_audit["q1_shadow_ranked_candidates"]
            ],
            "q4": [
                {
                    "rank": row["shadow_rank"],
                    "stock_id": row["stock_id"],
                    "ranking_score": row["ranking_score"],
                }
                for row in quadrant_34_audit["shadow_rankings"]["divergence"]
            ]
        },
        "public_ranks": {
            "q3": [row["stock_id"] for row in quadrant_34_selected["flow_out"]],
            "q4": [row["stock_id"] for row in quadrant_34_selected["divergence"]],
        },
        "data_gate": "PASS",
    }
    if selection_experiment is not None:
        policy_week_record["selection_experiment"] = selection_experiment
    policy_ledger_operation = (
        "skipped"
        if args.no_policy_ledger_write
        else append_policy_week_record(policy_ledger_path, policy_week_record)
    )

    result = {
        "schema_version": 1,
        "policy": policy,
        "selection_policy": selection_policy,
        "selection_policy_hash": selection_policy_sha256,
        "episode_contract": episode_contract,
        "market_calendar": market_calendar,
        "owner_override_exclusion": validation_exclusion,
        "selection_snapshot_sha256": selection_snapshot_sha256,
        "provisional_rankings": provisional_rankings,
        "selection_preflight": selection_preflight,
        "selection_experiment": selection_experiment,
        "quadrant_semantics": {
            "q3": selection_policy["q3_semantics"],
        },
        "q2_entry_policy": Q2_ENTRY_POLICY,
        "q2_entry_baseline": q2_entry_baseline,
        "metadata": {
            "episode": args.episode,
            "rule_version": RULE_VERSION,
            "rule_source": "docs/self-media/podcast/tools/scan_biaotai.py",
            "generated_at_asia_taipei": generated_at,
            "week_start": date_label(args.week_start),
            "week_end": date_label(args.week_end),
            "selection_week_end": args.week_end.isoformat(),
            "selection_slot_date": args.week_end.isoformat(),
            "market_as_of_date": market_as_of_date.isoformat(),
            "price_start": date_label(args.price_start),
            "week_start_zh": date_label_zh(args.week_start),
            "week_end_zh": date_label_zh(args.week_end),
            "market_as_of_date_label": date_label(market_as_of_date),
            "price_start_zh": date_label_zh(args.price_start),
            "trading_days": [date_label(day) for day in trading_days],
            # 母體排除紀錄：宣稱「全市場」就要說清楚排除了什麼、為什麼
            "excluded_non_ordinary_count": len(excluded_non_ordinary),
            "excluded_non_ordinary": excluded_non_ordinary,
            # 公司行動的取數範圍 vs 來源自身的覆蓋範圍。下游 gate（check-ma20-coverage）
            # 要靠這段判斷「空的除息陣列」是真的沒事件、還是來源根本沒蓋到。
            "max_lookback_days": MAX_LOOKBACK_DAYS,
            "corporate_action_coverage": action_coverage,
            "history_path": str(history_path),
            "history_previous_week_end": (previous_week or {}).get("week_end"),
            # repo-relative：寫絕對路徑會讓這份 tracked artifact 只在產生它的那台機器上有效
            # （CI 與 VM 都讀不到，而且沒有 gate 會發現）。身分靠下面的 sha256 保證，不靠路徑。
            "policy_path": _repo_relative_path(policy_path),
            "policy_version": policy["policy_version"],
            "policy_sha256": policy_sha256,
            "selection_policy_path": _repo_relative_path(selection_policy_path),
            "selection_policy_version": selection_policy["policy_version"],
            "selection_policy_sha256": selection_policy_sha256,
            "q2_entry_policy_version": Q2_ENTRY_POLICY_VERSION,
            "q2_entry_review_eligible": q2_review_eligible,
            "policy_ledger_path": str(policy_ledger_path),
        },
        "market_summary": market_summary,
        "main_ranking": selected["latent"],
        "q1_a1_shadow_ranking": quadrant_12_audit[
            "q1_shadow_ranked_candidates"
        ],
        "q1_a1_shadow_selected": shadow_selected,
        "expressed_ranking": selected["expressed"],
        "flow_out_ranking": quadrant_34_selected["flow_out"],
        "divergence_ranking": quadrant_34_selected["divergence"],
        "divergence_shadow_ranking": quadrant_34_audit["shadow_rankings"][
            "divergence"
        ],
        "q4_disclosure": quadrant_34_audit["q4_disclosure"],
        "quadrant_34_candidate_counts": quadrant_34_audit[
            "raw_candidate_counts"
        ],
        "quadrant_34_public_eligible_counts": quadrant_34_audit[
            "public_eligible_counts"
        ],
        "quadrant_34_raw_rankings": quadrant_34_audit["raw_rankings"],
        "same_quadrant_cooldown": quadrant_34_audit["cooldown_exclusions"],
        "overflow_display": overflow_display,
        "overflow": overflow,
        "exits": exits,
        "evidence": evidence,
        "sources": sorted(fetcher.sources.values(), key=lambda item: item["cache"]),
        "validation": {
            "official_date_gate": "PASS",
            "target_year": args.week_end.year,
            "dual_market_price": "PASS",
            "dual_market_institutional": "PASS",
            "ma20_sessions": 20,
            "history_operation": "skipped" if args.no_history_write else "upsert",
            "policy_ledger_operation": policy_ledger_operation,
            "policy_hash_gate": "PASS",
            "selection_policy_hash_gate": "PASS",
            "selected_prefix_preflight_gate": selection_preflight["gate"],
            "selection_experiment_gate_a2": (
                selection_experiment.get("gate_a2")
                if isinstance(selection_experiment, dict)
                else None
            ),
            "selection_experiment_gate_a1": (
                selection_experiment.get("gate_a1")
                if isinstance(selection_experiment, dict)
                else None
            ),
            "q2_entry_policy_gate": "PASS",
            "q2_entry_baseline_hash_gate": "PASS",
            "issued_common_shares_gate": "PASS",
            "regression_fixture": "EP38-v2" if regression_checks else None,
            "regression_checks": regression_checks,
        },
    }

    output_json = output_dir.resolve() / "biaotai-scan.json"
    output_markdown = output_dir.resolve() / "biaotai-scan.md"
    atomic_write_json(output_json, result)
    atomic_write_text(output_markdown, build_markdown(result))

    if not args.no_history_write:
        signal_rows = []
        for row in evidence:
            if not row["gates"]["base_trigger"] and not row["status"]["exit_reasons"]:
                continue
            signal_rows.append({
                "stock_id": row["stock_id"],
                "name": row["name"],
                "market": row["market"],
                "industry_code": row["industry_code"],
                "entry_class": row["gates"]["quadrant_1_2"]["entry_class"],
                "trigger": row["status"]["trigger"],
                "exited": bool(row["status"]["exit_reasons"]),
                "exit_reasons": row["status"]["exit_reasons"],
                "foreign_lots": row["metrics"]["foreign_lots"],
                "trust_lots": row["metrics"]["trust_lots"],
                "total_buy_lots": row["metrics"]["total_buy_lots"],
                "adjusted_return_pct": row["metrics"]["adjusted_return_pct"],
                "excess_pct_points": row["metrics"]["excess_pct_points"],
                "price_state": row["metrics"]["price_state"],
                "display_bucket": row["metrics"]["display_bucket"],
                "raw_lane_score": row["metrics"]["raw_lane_score"],
                "display_score": row["metrics"]["display_score"],
                "status_label": row["status"]["label"],
                "trigger_streak_weeks": row["status"]["trigger_streak_weeks"],
                "week_high": row["price"]["week_high"],
                "end_close": row["price"]["end_close"],
                "ma20": row["price"]["ma20"],
                "called_in_status": row["status"]["called_in_status"],
                "called_in_label": row["status"]["called_in_label"],
            })
        week_record = {
            "episode": args.episode,
            "rule_version": RULE_VERSION,
            "q2_entry_policy": Q2_ENTRY_POLICY,
            "q2_entry_baseline": q2_entry_baseline,
            "q2_entry_review_eligible": q2_review_eligible,
            "policy_version": policy["policy_version"],
            "policy_sha256": policy_sha256,
            "week_start": args.week_start.isoformat(),
            "week_start_label": date_label(args.week_start),
            "week_end": args.week_end.isoformat(),
            "week_end_label": date_label(args.week_end),
            "price_start": args.price_start.isoformat(),
            "price_start_label": date_label(args.price_start),
            "generated_at_asia_taipei": generated_at,
            "main_ranking": [row["stock_id"] for row in selected["latent"]],
            "expressed_ranking": [row["stock_id"] for row in selected["expressed"]],
            "flow_out_ranking": [
                row["stock_id"] for row in quadrant_34_selected["flow_out"]
            ],
            "divergence_ranking": [
                row["stock_id"] for row in quadrant_34_selected["divergence"]
            ],
            "divergence_shadow_ranking": [
                row["stock_id"]
                for row in quadrant_34_audit["shadow_rankings"]["divergence"]
            ],
            "quadrant_34_raw_rankings": {
                bucket: [row["stock_id"] for row in rows]
                for bucket, rows in quadrant_34_audit["raw_rankings"].items()
            },
            "same_quadrant_cooldown": [
                {
                    "stock_id": row["stock_id"],
                    "quadrant": row["quadrant"],
                    "original_rank": row["original_rank"],
                    "previous_published_call": row["previous_published_call"],
                }
                for row in quadrant_34_audit["cooldown_exclusions"]
            ],
            "overflow": [row["stock_id"] for row in overflow],
            "signals": signal_rows,
            "output_json": str(output_json),
        }
        history["schema_version"] = 1
        history["rule_version"] = RULE_VERSION
        history["q2_entry_policy"] = Q2_ENTRY_POLICY
        history.setdefault("called_in", {})
        weeks = [
            week for week in history.get("weeks", [])
            if not (
                int(week.get("episode", -1)) == args.episode
                and week.get("week_start") == args.week_start.isoformat()
                and week.get("week_end") == args.week_end.isoformat()
            )
        ]
        weeks.append(week_record)
        history["weeks"] = sorted(weeks, key=lambda week: (week.get("week_end", ""), week.get("episode", 0)))
        atomic_write_json(history_path, history)

    print(f"[PASS] {RULE_VERSION} {date_label(args.week_start)}..{date_label(args.week_end)}")
    print(f"[saved] {output_json}")
    print(f"[saved] {output_markdown}")
    if not args.no_history_write:
        print(f"[history upsert] {history_path}")
    if not args.no_policy_ledger_write:
        print(f"[policy ledger {policy_ledger_operation}] {policy_ledger_path}")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except DataAbort as exc:
        print(f"ABORT: {exc}", file=sys.stderr)
        raise SystemExit(2)
