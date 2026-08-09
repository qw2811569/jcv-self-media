#!/usr/bin/env python3
"""Fetch the tracked FinMind snapshots for the 6862 high-power-inductor report.

Every dataset pulled here is declared in ``RAW_INPUTS`` with the exact query
parameters, so ``raw-inputs.lock.json`` can be regenerated and audited without
guessing what the original call was.  Snapshots are re-serialised with sorted
keys and a trailing newline, which makes a refetch byte-identical whenever the
provider payload is unchanged.

Run:  python3 fetch_finmind_6862.py            (refresh every declared file)
      python3 fetch_finmind_6862.py --manifest (only rewrite the SHA manifest)
"""

from __future__ import annotations

import argparse
import hashlib
import json
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent
RAW = ROOT / "raw"
MANIFEST_PATH = ROOT / "raw-inputs.lock.json"
ENDPOINT = "https://api.finmindtrade.com/api/v4/data"
# 千張大戶週頻在 FinMind 是付費層（TaiwanStockHoldingSharesPer 回
# "Your level is free"／status 400），所以改抓集保結算所的官方開放資料。
# 官方源比 FinMind 更高階，這不是降級。
TDCC_ENDPOINT = "https://opendata.tdcc.com.tw/getOD.ashx?id=1-5"
TDCC_PATH = f"raw/{'6862'}_tdcc_holding.json"
TOPIC = "6862-ai-server-power-inductor-analysis"

TARGET = "6862"
# 同業對照組。名單由 TWSE／TPEx 官方資料與各家申報文件定版，不採 FinMind 的
# 存續狀態——FinMind 對已下市個股會回傳到近期為止的髒序列（奇力新 2456 實際
# 終止上市日是 2022-01-05（星期三），它卻給到 2026-07-12）。
#   3357 臺慶科  核心：純電感廠，AI Related 佔比逐年揭露
#   7912 新聿科  核心：2026-04-22（星期三）登錄興櫃的純電感廠，資料極不完整
#   2327 國巨    集團代理：已吸收奇力新（2022-01-05 股份轉換）與 Pulse
#   2308 台達電  集團代理：已吸收乾坤 Cyntec（2010-03-31 股份轉換）
#   3236/6284/6155  外圍：是被動元件廠但 AI 供電關聯弱
#   2492 華新科  參考：MLCC 為主，且為佳邦母集團，不進電感中位數
#   2456 奇力新  已下市，抓來當「FinMind 髒資料」的反例存證
PEERS = ("3357", "7912", "3236", "6155", "6284", "2492", "2327", "2308", "2456")
# 這幾檔在 FinMind 沒有對應資料集（興櫃無本益比／財報／集保申報），
# 不是漏抓，是資料源本身沒有。列在這裡讓 manifest 不去要求它們。
PEER_DATASET_GAPS = {
    "7912": {"per", "income", "shareholding"},
    "2456": {"shareholding"},
}

PREP = "prep_data_6862.py"
COMPS = "build_comps_6862.py"
CHIPS = "build_chips_6862.py"
TIANDI = "build_tiandi_6862.mjs"

RAW_INPUTS = [
    {
        "path": f"raw/{TARGET}_price.json",
        "dataset": "TaiwanStockPrice",
        "data_id": TARGET,
        "start_date": "2024-01-01",
        "consumers": [PREP, CHIPS, TIANDI],
    },
    {
        "path": f"raw/{TARGET}_per.json",
        "dataset": "TaiwanStockPER",
        "data_id": TARGET,
        "start_date": "2024-01-01",
        "consumers": [PREP, TIANDI],
    },
    {
        "path": f"raw/{TARGET}_monthrev.json",
        "dataset": "TaiwanStockMonthRevenue",
        "data_id": TARGET,
        "start_date": "2018-01-01",
        "consumers": [PREP, TIANDI],
    },
    {
        "path": f"raw/{TARGET}_income.json",
        "dataset": "TaiwanStockFinancialStatements",
        "data_id": TARGET,
        "start_date": "2018-01-01",
        "consumers": [PREP],
    },
    {
        "path": f"raw/{TARGET}_balance.json",
        "dataset": "TaiwanStockBalanceSheet",
        "data_id": TARGET,
        "start_date": "2018-01-01",
        "consumers": [PREP],
    },
    {
        "path": f"raw/{TARGET}_cashflow.json",
        "dataset": "TaiwanStockCashFlowsStatement",
        "data_id": TARGET,
        "start_date": "2018-01-01",
        "consumers": [PREP],
    },
    {
        "path": f"raw/{TARGET}_inst.json",
        "dataset": "TaiwanStockInstitutionalInvestorsBuySell",
        "data_id": TARGET,
        "start_date": "2024-10-01",
        "consumers": [CHIPS],
    },
    {
        "path": f"raw/{TARGET}_margin.json",
        "dataset": "TaiwanStockMarginPurchaseShortSale",
        "data_id": TARGET,
        "start_date": "2024-10-01",
        "consumers": [CHIPS],
    },
    {
        "path": f"raw/{TARGET}_foreign_holding.json",
        "dataset": "TaiwanStockShareholding",
        "data_id": TARGET,
        "start_date": "2024-10-01",
        "consumers": [PREP, CHIPS],
    },
    {
        # 天地板要能證明窗內股數沒被股票股利／減資／分割動過，缺這份就只能用嘴巴宣稱。
        "path": f"raw/{TARGET}_dividend.json",
        "dataset": "TaiwanStockDividend",
        "data_id": TARGET,
        "start_date": "2023-01-01",
        "consumers": [TIANDI],
    },
    {
        "path": "raw/TAIEX_price.json",
        "dataset": "TaiwanStockPrice",
        "data_id": "TAIEX",
        "start_date": "2024-01-01",
        "consumers": [PREP],
    },
]

RAW_INPUTS.append(
    {
        "path": TDCC_PATH,
        "provider": "TDCC",
        "dataset": "OD-1-5-shareholding-distribution",
        "data_id": TARGET,
        "start_date": "latest-week-only",
        "consumers": [CHIPS],
    }
)

_PEER_DATASETS = (
    ("price", "TaiwanStockPrice", "2024-01-01"),
    ("per", "TaiwanStockPER", "2024-01-01"),
    ("monthrev", "TaiwanStockMonthRevenue", "2022-01-01"),
    ("income", "TaiwanStockFinancialStatements", "2022-01-01"),
    # 同業股數。沒有它就算不出市值，comps 只能比倍數不能比規模，
    # 而本案有數家 EPS 趨近零、P/E 失去意義，非有市值口徑不可。
    ("shareholding", "TaiwanStockShareholding", "2026-07-01"),
)

for _peer in PEERS:
    for _suffix, _dataset, _start in _PEER_DATASETS:
        if _suffix in PEER_DATASET_GAPS.get(_peer, ()):
            continue
        RAW_INPUTS.append(
            {
                "path": f"raw/{_peer}_{_suffix}.json",
                "dataset": _dataset,
                "data_id": _peer,
                "start_date": _start,
                "consumers": [COMPS],
            }
        )


def fetch(dataset: str, data_id: str, start_date: str, attempts: int = 5):
    query = urllib.parse.urlencode(
        {"dataset": dataset, "data_id": data_id, "start_date": start_date}
    )
    last_error = None
    for attempt in range(attempts):
        try:
            with urllib.request.urlopen(f"{ENDPOINT}?{query}", timeout=90) as response:
                payload = json.loads(response.read().decode("utf-8"))
            if payload.get("status") != 200:
                raise RuntimeError(f"{dataset}/{data_id}: status={payload.get('status')} msg={payload.get('msg')}")
            return payload
        except (urllib.error.URLError, TimeoutError, RuntimeError, json.JSONDecodeError) as error:
            last_error = error
            time.sleep(4 * (attempt + 1))
    raise RuntimeError(f"{dataset}/{data_id}: giving up after {attempts} attempts: {last_error}")


TDCC_LEVEL_LABELS = {
    "1": "1-999 股",
    "2": "1,000-5,000 股",
    "3": "5,001-10,000 股",
    "4": "10,001-15,000 股",
    "5": "15,001-20,000 股",
    "6": "20,001-30,000 股",
    "7": "30,001-40,000 股",
    "8": "40,001-50,000 股",
    "9": "50,001-100,000 股",
    "10": "100,001-200,000 股",
    "11": "200,001-400,000 股",
    "12": "400,001-600,000 股",
    "13": "600,001-800,000 股",
    "14": "800,001-1,000,000 股",
    "15": "1,000,001 股以上",
    "16": "差異數調整",
    "17": "合計",
}


def fetch_tdcc(data_id: str, attempts: int = 4):
    """集保戶股權分散表：只有最新一週，抓完只留目標代號那 17 級。"""
    last_error = None
    for attempt in range(attempts):
        try:
            with urllib.request.urlopen(TDCC_ENDPOINT, timeout=180) as response:
                text = response.read().decode("utf-8-sig")
            break
        except (urllib.error.URLError, TimeoutError) as error:
            last_error = error
            time.sleep(5 * (attempt + 1))
    else:
        raise RuntimeError(f"TDCC/{data_id}: giving up after {attempts} attempts: {last_error}")

    rows = []
    for line in text.splitlines()[1:]:
        parts = [cell.strip() for cell in line.split(",")]
        if len(parts) != 6 or parts[1] != data_id:
            continue
        raw_date = parts[0]
        rows.append(
            {
                "date": f"{raw_date[0:4]}-{raw_date[4:6]}-{raw_date[6:8]}",
                "stock_id": parts[1],
                "level": parts[2],
                "level_label": TDCC_LEVEL_LABELS.get(parts[2], parts[2]),
                "holders": int(parts[3]),
                "shares": int(parts[4]),
                "pct_of_custody": float(parts[5]),
            }
        )
    if not rows:
        raise RuntimeError(f"TDCC/{data_id}: no rows matched in the weekly file")
    return {"msg": "success", "status": 200, "data": rows}


def write_snapshot(path: Path, payload) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    path.write_text(text + "\n", encoding="utf-8")


def build_manifest() -> dict:
    files = []
    for spec in RAW_INPUTS:
        target = ROOT / spec["path"]
        payload = target.read_bytes()
        record = json.loads(payload.decode("utf-8"))
        rows = record.get("data", [])
        files.append(
            {
                "path": spec["path"],
                "bytes": len(payload),
                "sha256": hashlib.sha256(payload).hexdigest(),
                "consumers": spec["consumers"],
                "rows": len(rows),
                "observed_first": rows[0]["date"] if rows else None,
                "observed_last": rows[-1]["date"] if rows else None,
                "source": {
                    "provider": spec.get("provider", "FinMind"),
                    "dataset": spec["dataset"],
                    "data_id": spec["data_id"],
                    "start_date": spec["start_date"],
                    "end_date": None,
                },
            }
        )
    return {
        "schema_version": 1,
        "topic": TOPIC,
        "policy": (
            "Tracked snapshots are the byte-canonical recovery source. "
            "fetch_finmind_6862.py re-serialises every payload with sorted keys, so a "
            "refetch is byte-identical unless the provider revised the data."
        ),
        "endpoint": ENDPOINT,
        "files": files,
    }


def write_manifest() -> int:
    manifest = build_manifest()
    MANIFEST_PATH.write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    empty = [entry["path"] for entry in manifest["files"] if entry["rows"] == 0]
    print(f"manifest: {len(manifest['files'])} files -> {MANIFEST_PATH.name}")
    if empty:
        print(f"manifest: {len(empty)} empty snapshots (kept as evidence): {empty}")
    return 0


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", action="store_true", help="only rewrite raw-inputs.lock.json")
    args = parser.parse_args(argv[1:])

    if not args.manifest:
        RAW.mkdir(parents=True, exist_ok=True)
        for spec in RAW_INPUTS:
            if spec.get("provider") == "TDCC":
                payload = fetch_tdcc(spec["data_id"])
            else:
                payload = fetch(spec["dataset"], spec["data_id"], spec["start_date"])
            write_snapshot(ROOT / spec["path"], payload)
            rows = len(payload.get("data", []))
            print(f"fetched {spec['path']:<34} rows={rows}")
            time.sleep(1.2)

    return write_manifest()


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
