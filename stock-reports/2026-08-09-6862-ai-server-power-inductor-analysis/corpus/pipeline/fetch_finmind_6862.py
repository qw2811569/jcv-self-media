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
import os
import shutil
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent
# FinMind 週日 00:00–07:00（台北）維護閘：P5 共用模組，見 research/scripts/research/finmind_window.py。
sys.path.insert(0, str(ROOT.parents[3] / "research" / "scripts" / "research"))
import finmind_window  # noqa: E402
RAW = ROOT / "raw"
MANIFEST_PATH = ROOT / "raw-inputs.lock.json"
ENDPOINT = "https://api.finmindtrade.com/api/v4/data"
# 千張大戶週頻在 FinMind 是付費層（TaiwanStockHoldingSharesPer 回
# "Your level is free"／status 400），所以改抓集保結算所的官方開放資料。
# 官方源比 FinMind 更高階，這不是降級。
TDCC_ENDPOINT = "https://opendata.tdcc.com.tw/getOD.ashx?id=1-5"
TDCC_PATH = f"raw/{'6862'}_tdcc_holding.json"
# 開放資料只給最新一週。一年份的週序列在集保官網的「股權分散表歷史查詢」，
# 它需要一組 CSRF token（SYNCHRONIZER_TOKEN）與 session cookie，且欄位名是
# `stockNo` 不是 `StockNo`——大小寫寫錯不會報錯，會安靜地回傳預設的另一檔證券
# （實測回到 000218 亞東證券）。所以這支抓完一定要核對回傳頁面上的證券代號。
TDCC_WEEKLY_ENDPOINT = "https://www.tdcc.com.tw/portal/zh/smWeb/qryStock"
TDCC_WEEKLY_PATH = f"raw/{'6862'}_tdcc_weekly.json"
TDCC_WEEKLY_UA = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36"
)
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

RAW_INPUTS.append(
    {
        "path": TDCC_WEEKLY_PATH,
        "provider": "TDCC_WEEKLY",
        "dataset": "qryStock-weekly-history",
        "data_id": TARGET,
        "start_date": "rolling-one-year",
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

# 族群報告要對「核心可比」每一檔各建一本 DCF 與各自的籌碼判定（矽晶圓四雄那份
# 族群完整研究的形狀：四檔平權、四本模型、四個籌碼判定）。建模需要資產負債表與
# 現金流量表，籌碼判定需要法人與融資融券——這幾份只對核心可比抓，不對集團代理抓，
# 因為集團代理量級差兩到三個數量級，本來就不進中位數也不建模。
CORE_PEERS = ("3357", "3236", "6155")
_CORE_PEER_DATASETS = (
    ("balance", "TaiwanStockBalanceSheet", "2018-01-01"),
    ("cashflow", "TaiwanStockCashFlowsStatement", "2018-01-01"),
    ("inst", "TaiwanStockInstitutionalInvestorsBuySell", "2024-10-01"),
    ("margin", "TaiwanStockMarginPurchaseShortSale", "2024-10-01"),
)

# 集保週序列對核心可比也要抓——PLAYBOOK Phase 6 的「佈局」判定要三個條件，其中
# 一條就是大戶集中度趨勢。只對 6862 抓的話，其餘三檔的判定永遠只能寫「無法判定」，
# 那等於族群報告缺了四分之三的籌碼結論。
for _core in CORE_PEERS:
    RAW_INPUTS.append(
        {
            "path": f"raw/{_core}_tdcc_weekly.json",
            "provider": "TDCC_WEEKLY",
            "dataset": "qryStock-weekly-history",
            "data_id": _core,
            "start_date": "rolling-one-year",
            "consumers": [CHIPS],
        }
    )

for _core in CORE_PEERS:
    for _suffix, _dataset, _start in _CORE_PEER_DATASETS:
        RAW_INPUTS.append(
            {
                "path": f"raw/{_core}_{_suffix}.json",
                "dataset": _dataset,
                "data_id": _core,
                "start_date": _start,
                "consumers": [COMPS, CHIPS],
            }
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
        what = f"{dataset}/{data_id} 第 {attempt + 1} 次"
        finmind_window.check(what=what)  # 每次出網前看鐘：等待重試後已入窗也攔
        try:
            with urllib.request.urlopen(f"{ENDPOINT}?{query}", timeout=90) as response:
                payload = json.loads(response.read().decode("utf-8"))
            if payload.get("status") != 200:
                raise RuntimeError(f"{dataset}/{data_id}: status={payload.get('status')} msg={payload.get('msg')}")
            if not isinstance(payload.get("data"), list):
                # 成功的空陣列照收；漏掉 data 欄不是「零筆」，不寫成 rows=0 的快照。
                raise RuntimeError(f"{dataset}/{data_id}: status=200 but no data list")
            return payload
        except (urllib.error.URLError, TimeoutError, RuntimeError, json.JSONDecodeError) as error:
            last_error = error
            # 以失敗當下的台北時間重判：窗外送、窗內才失敗（含最後一次）報維護中，不報一般錯誤。
            finmind_window.check(what=what + "（失敗時已在維護窗）")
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


def _tdcc_weekly_post(opener, token, uri, first_date, sca_date, data_id):
    body = urllib.parse.urlencode(
        {
            "SYNCHRONIZER_TOKEN": token,
            "SYNCHRONIZER_URI": uri,
            "method": "submit",
            "firDate": first_date,
            "scaDate": sca_date,
            "sqlMethod": "StockNo",
            "stockNo": data_id,
            "stockName": "",
            "REQ_OPR": "SELECT",
        }
    ).encode()
    request = urllib.request.Request(
        TDCC_WEEKLY_ENDPOINT,
        data=body,
        headers={"Content-Type": "application/x-www-form-urlencoded", "User-Agent": TDCC_WEEKLY_UA},
    )
    with opener.open(request, timeout=180) as response:
        return response.read().decode("utf-8", "replace")


def fetch_tdcc_weekly(data_id: str):
    """集保「股權分散表歷史查詢」：滾動一年的週序列，逐週各 17 級。"""
    import http.cookiejar
    import html as html_module
    import re

    opener = urllib.request.build_opener(
        urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar())
    )
    landing_request = urllib.request.Request(
        TDCC_WEEKLY_ENDPOINT, headers={"User-Agent": TDCC_WEEKLY_UA}
    )
    with opener.open(landing_request, timeout=180) as response:
        landing = response.read().decode("utf-8", "replace")
    dates = re.findall(r'<option value="(\d{8})"', landing)
    if not dates:
        raise RuntimeError("TDCC weekly: no scaDate options on the landing page")
    token_match = re.search(r'name="SYNCHRONIZER_TOKEN"[^>]*value="([^"]+)"', landing)
    uri_match = re.search(r'name="SYNCHRONIZER_URI"[^>]*value="([^"]+)"', landing)
    if not token_match or not uri_match:
        raise RuntimeError("TDCC weekly: CSRF token missing from the landing page")
    token = token_match.group(1)
    uri = uri_match.group(1)

    rows = []
    for sca_date in sorted(dates):
        page = _tdcc_weekly_post(opener, token, uri, dates[0], sca_date, data_id)
        refreshed = re.search(r'name="SYNCHRONIZER_TOKEN"[^>]*value="([^"]+)"', page)
        if refreshed:
            token = refreshed.group(1)
        returned = re.search(r"證券代號：\s*(\w+)", page)
        if not returned or returned.group(1) != data_id:
            raise RuntimeError(
                f"TDCC weekly {sca_date}: page came back for {returned.group(1) if returned else '?'}"
                f" instead of {data_id}"
            )
        table = page[page.find("securities-overview") :]
        table = table[: table.find("</table>") + 8]
        cells = [
            html_module.unescape(re.sub(r"<[^>]+>", "", cell)).strip()
            for cell in re.findall(r"<td[^>]*>(.*?)</td>", table, re.S)
        ]
        parsed = 0
        for index in range(0, len(cells) - 4, 5):
            chunk = cells[index : index + 5]
            if not chunk[0].isdigit():
                continue
            # 「差異數調整」那一列在部分週次三個數值欄全空。跳過空列而不是硬轉型，
            # 但下面仍要求每週至少 15 級解析成功，所以真正的解析失敗不會被吞掉。
            try:
                holders = int(chunk[2].replace(",", ""))
                shares = int(chunk[3].replace(",", ""))
                pct = float(chunk[4])
            except ValueError:
                continue
            rows.append(
                {
                    "date": f"{sca_date[0:4]}-{sca_date[4:6]}-{sca_date[6:8]}",
                    "stock_id": data_id,
                    "level": chunk[0],
                    "level_label": chunk[1],
                    "holders": holders,
                    "shares": shares,
                    "pct_of_custody": pct,
                }
            )
            parsed += 1
        if parsed < 15:
            raise RuntimeError(f"TDCC weekly {sca_date}: only parsed {parsed} levels")
        time.sleep(0.35)
    return {"msg": "success", "status": 200, "data": rows}


def write_snapshot(path: Path, payload) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    path.write_text(text + "\n", encoding="utf-8")


def snapshot_bytes(payload) -> bytes:
    text = json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return (text + "\n").encode("utf-8")


def build_manifest(contents: dict | None = None) -> dict:
    """contents：尚未落盤的 {path: bytes}；沒給的照讀磁碟上的快照。"""
    files = []
    for spec in RAW_INPUTS:
        target = ROOT / spec["path"]
        payload = (contents or {}).get(spec["path"]) or target.read_bytes()
        record = json.loads(payload.decode("utf-8"))
        rows = record.get("data") if isinstance(record, dict) else None
        if not isinstance(rows, list):
            # 明確空陣列記 rows=0；缺 data 不是零筆，不寫進 lock。
            raise ValueError(f"{spec['path']}: 快照缺 data 陣列，不重建 lock")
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


def manifest_bytes(manifest: dict) -> bytes:
    return (json.dumps(manifest, ensure_ascii=False, indent=2) + "\n").encode("utf-8")


def report_manifest(manifest: dict) -> None:
    empty = [entry["path"] for entry in manifest["files"] if entry["rows"] == 0]
    print(f"manifest: {len(manifest['files'])} files -> {MANIFEST_PATH.name}")
    if empty:
        print(f"manifest: {len(empty)} empty snapshots (kept as evidence): {empty}")


NEW_SUFFIX = ".rs74-new"
BACKUP_SUFFIX = ".rs74-bak"


def leftover_rescue_files(paths) -> list:
    found = []
    for target in paths:
        for suffix in (NEW_SUFFIX, BACKUP_SUFFIX):
            candidate = target.with_name(target.name + suffix)
            if candidate.exists():
                found.append(candidate)
    return found


def refuse_if_rescue_files(paths) -> None:
    """上次寫入失敗留下的救援檔還在：不重跑，避免蓋掉唯一的舊內容備份。"""
    found = leftover_rescue_files(paths)
    if found:
        raise RuntimeError(
            "上次寫入失敗留下救援檔，請先人工核對並處理後再跑（不會自動覆寫）："
            + ", ".join(str(path) for path in found))


def all_targets() -> list:
    return [ROOT / spec["path"] for spec in RAW_INPUTS] + [MANIFEST_PATH]


def commit_batch(staged) -> None:
    """快照與 raw-inputs.lock.json 成套替換。

    0. 任何 *.rs74-new／*.rs74-bak 已存在就拒跑（不覆寫上次的救援檔）。
    1. 新內容先寫成同目錄的 *.rs74-new，manifest 依新內容在記憶體算好（缺 data 就在此停，不動磁碟上的舊檔）。
    2. 既有檔先複製成 *.rs74-bak（不移除舊檔），再逐一 os.replace。
    3. 替換中途失敗：用備份逐一還原；成功還原的備份才刪。任何一筆還原失敗，所有尚未還原成功的備份
       都留在原位，並逐一印出 `mv <備份> <原檔>`；本批新建、沒有舊檔的路徑也列出。
    """
    refuse_if_rescue_files(all_targets())
    contents = {spec["path"]: snapshot_bytes(payload) for spec, payload in staged}
    targets = [(ROOT / path, data) for path, data in contents.items()]
    targets.append((MANIFEST_PATH, manifest_bytes(build_manifest(contents))))
    temps, backups, replaced = [], {}, []
    try:
        for target, data in targets:
            target.parent.mkdir(parents=True, exist_ok=True)
            temp = target.with_name(target.name + NEW_SUFFIX)
            temps.append(temp)
            temp.write_bytes(data)
        for target, _ in targets:
            if target.exists():
                backup = target.with_name(target.name + BACKUP_SUFFIX)
                shutil.copy2(target, backup)
                backups[target] = backup
    except BaseException:
        for path in temps + list(backups.values()):
            path.unlink(missing_ok=True)
        raise
    try:
        for (target, _), temp in zip(targets, temps):
            os.replace(temp, target)
            replaced.append(target)
    except BaseException:
        # 先回復、先把對照清單印出來，最後才清暫存；清理的次要錯誤只記錄，不掩蓋首錯、不讓清單消失。
        failed, created = [], []
        for target in reversed(replaced):
            try:
                if target in backups:
                    shutil.copy2(backups[target], target)  # 複製回去：備份在確認還原前一直保留
                else:
                    created.append(target)
                    target.unlink()  # 本批才新建的檔，不是舊檔
                    created.remove(target)
            except OSError as undo_error:
                failed.append(f"{target}: {type(undo_error).__name__}")
        if failed:
            print("寫入中途失敗，且有檔案未能自動還原；所有備份保留在原位，請人工核對後執行：", file=sys.stderr)
            for target, backup in backups.items():
                print(f"  mv {backup} {target}", file=sys.stderr)
            for target in created:
                print(f"  rm {target}  # 本批新建，原本不存在", file=sys.stderr)
            print(f"  未還原：{failed}", file=sys.stderr)
        leftovers = []
        for temp in temps:
            try:
                temp.unlink(missing_ok=True)
            except OSError as cleanup_error:
                leftovers.append(f"{temp}: {type(cleanup_error).__name__}")
        if not failed:
            for backup in backups.values():
                try:
                    backup.unlink(missing_ok=True)
                except OSError as cleanup_error:
                    leftovers.append(f"{backup}: {type(cleanup_error).__name__}")
            print("寫入中途失敗，已還原為寫入前的快照與 manifest。", file=sys.stderr)
        if leftovers:
            print(f"  暫存／備份清理也失敗，下列檔案仍在（重跑會拒絕，請人工確認後刪除）：{leftovers}", file=sys.stderr)
        raise
    for backup in backups.values():
        backup.unlink(missing_ok=True)


def write_manifest() -> int:
    """--manifest：先完整核對輸入（每份快照都在、可解析、有 data 陣列）再寫；
    lock 以暫存檔加 os.replace 一次換上，寫到一半失敗不會留下截斷的 lock。"""
    refuse_if_rescue_files([MANIFEST_PATH])
    manifest = build_manifest()
    temp = MANIFEST_PATH.with_name(MANIFEST_PATH.name + NEW_SUFFIX)
    try:
        temp.write_bytes(manifest_bytes(manifest))
        os.replace(temp, MANIFEST_PATH)
    finally:
        temp.unlink(missing_ok=True)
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
        # 整批先抓進記憶體，最後以 commit_batch 成套替換快照與 manifest。
        # FinMind 進維護窗後不再送 FinMind，但 TDCC 照原語意繼續抓；已抓到的照寫，
        # 沒更新的 FinMind 快照逐一列出並以 exit 75 結束，不默默略過。
        staged, deferred, skipped = [], None, []
        with finmind_window.Guard(announce=False):
            for spec in RAW_INPUTS:
                provider = spec.get("provider")
                if provider not in ("TDCC", "TDCC_WEEKLY") and deferred is not None:
                    skipped.append(spec["path"])
                    continue
                try:
                    if provider == "TDCC":
                        payload = fetch_tdcc(spec["data_id"])
                    elif provider == "TDCC_WEEKLY":
                        payload = fetch_tdcc_weekly(spec["data_id"])
                    else:
                        payload = fetch(spec["dataset"], spec["data_id"], spec["start_date"])
                except finmind_window.FinMindMaintenance as maintenance:
                    deferred = maintenance
                    skipped.append(spec["path"])
                    continue
                staged.append((spec, payload))
                rows = len(payload.get("data", []))
                print(f"fetched {spec['path']:<34} rows={rows}")
                time.sleep(1.2)
        commit_batch(staged)
        report_manifest(build_manifest())
        if deferred is not None:
            print(f"{deferred}。已寫入 {len(staged)} 份（含 TDCC），{MANIFEST_PATH.name} 已與磁碟快照配對；"
                  f"以下 {len(skipped)} 份 FinMind 快照未更新、沿用舊檔：{skipped}", file=sys.stderr)
            return finmind_window.EXIT_CODE
        return 0

    return write_manifest()


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
