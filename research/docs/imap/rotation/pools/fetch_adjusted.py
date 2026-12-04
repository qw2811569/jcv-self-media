#!/usr/bin/env python3
"""Bounded, read-only paid probe. Run only through herdr-secret on the outer host.

Never puts credentials in URLs, files, errors, receipts or stdout. Existing
successful files are verified and reused, so resuming does not spend quota twice.
"""
import argparse
import hashlib
import json
import os
import signal
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

REPO = Path(__file__).resolve().parents[5]
# FinMind 週日 00:00–07:00（台北）維護閘：窗內不送、送出後才入窗的失敗也報維護中，
# 不寫成 error 收據；見 research/scripts/research/finmind_window.py。
sys.path.insert(0, str(REPO / "research" / "scripts" / "research"))
import finmind_window  # noqa: E402


def now():
    return datetime.now(timezone.utc).isoformat()


def sha(data):
    return hashlib.sha256(data).hexdigest()


def timeout_handler(signum, frame):
    raise TimeoutError("request_deadline")


def inside_tmp(path):
    result = Path(path)
    result = (result if result.is_absolute() else REPO / result).resolve()
    if not result.is_relative_to(REPO / ".tmp" / "rs35"):
        raise ValueError("path must remain inside this worktree .tmp/rs35")
    return result


def valid(document, code, plan):
    if document.get("status") != 200 or not isinstance(document.get("data"), list):
        return False
    rows = document["data"]
    if not rows or any(row.get("stock_id") != code or not plan["dates"][0] <= row.get("date", "") <= plan["evaluationDate"] for row in rows):
        return False
    for date in plan["days"]:
        found = [row for row in rows if row.get("date") == date]
        if len(found) != 1:
            return False
        try:
            if not float(found[0]["close"]) > 0:
                return False
        except (KeyError, TypeError, ValueError):
            return False
    return True


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--plan", default=".tmp/rs35/market-request-plan.json")
    parser.add_argument("--codes-file", default=".tmp/rs35/direction-drafts.json")
    parser.add_argument("--output", default=".tmp/rs35/fetch")
    args = parser.parse_args()
    plan = json.loads(inside_tmp(args.plan).read_bytes())
    drafts = json.loads(inside_tmp(args.codes_file).read_bytes())
    if plan["evaluationDate"] != "2026-11-16" or len(plan["dates"]) != 61 or plan["dates"] != sorted(set(plan["dates"])) or plan["dates"][-1] != plan["evaluationDate"] or len(plan["days"]) != 5 or not set(plan["days"]).issubset(plan["dates"]):
        raise ValueError("unexpected RS-35 date plan; do not spend quota")
    codes = sorted({code for direction in drafts for code in direction["investigateCodes"]})
    if len(codes) != 40 or any(len(code) != 4 or not code.isdigit() for code in codes):
        raise ValueError("expected the forty RS-35 investigated company codes")
    output = inside_tmp(args.output)
    output.mkdir(parents=True, exist_ok=True)
    receipt_path = inside_tmp(".tmp/rs35/fetch-paid-receipt.json")
    receipt = json.loads(receipt_path.read_bytes()) if receipt_path.exists() else {"schema": "rs35-paid-adjusted-probe/v1", "startedAtUtc": now(), "results": []}
    token = os.environ.get("FINMIND_TOKEN")
    if not token:
        raise ValueError("FINMIND_TOKEN is required by name; run through herdr-secret")
    signal.signal(signal.SIGALRM, timeout_handler)
    stopped = False
    for code in codes:
        path = output / ("paid-stock-" + code + "-adj.json")
        if path.exists():
            data = path.read_bytes()
            if not valid(json.loads(data), code, plan) or not any(row.get("code") == code and row.get("sha256") == sha(data) and row.get("status") == "ok" for row in receipt["results"]):
                raise ValueError("existing paid output lacks a valid matching receipt")
            continue
        url = "https://api.finmindtrade.com/api/v4/data?" + urlencode({"dataset": "TaiwanStockPriceAdj", "data_id": code, "start_date": plan["dates"][0], "end_date": plan["evaluationDate"]})
        entry = {"code": code, "url": url, "file": str(path.relative_to(REPO / ".tmp" / "rs35")), "fetchedAtUtc": now(), "status": "error"}
        try:
            signal.alarm(25)
            request = Request(url, headers={"Authorization": "Bearer " + token, "User-Agent": "RS35-read-only-market-probe"})
            with urlopen(request, timeout=20) as response:
                raw = response.read(8 * 1024 * 1024 + 1)
                entry["httpStatus"] = response.status
            if len(raw) > 8 * 1024 * 1024:
                raise ValueError("response_too_large")
            document = json.loads(raw)
            entry["responseSha256"] = sha(raw)
            if not valid(document, code, plan):
                # 只有明示服務失敗（API 失敗狀態、缺 data、無法解析）才依當下時間改報維護；
                # 成功的空列表或缺指定交易日是資料本身的問題，照原本記成 provider_error。
                if finmind_window.classify_payload(document) not in (finmind_window.SUCCESS, finmind_window.EMPTY_SUCCESS):
                    finmind_window.check(what="RS-35 " + code + "（服務失敗回應時已在維護窗）")
                entry["reason"] = "provider_error_or_required_endpoint_missing"
                stopped = True
            else:
                # Provider auth diagnostics such as token_tail must not be kept.
                sensitive = any(key in document for key in ("token", "token_tail", "access_token")) or token.encode() in raw
                if sensitive:
                    kept = {"msg": "success", "status": 200, "data": document["data"]}
                    data = (json.dumps(kept, ensure_ascii=False, separators=(",", ":")) + "\n").encode()
                    if token.encode() in data:
                        raise ValueError("credential_in_market_rows")
                    entry["bodyKind"] = "provider-public-data-auth-metadata-removed"
                else:
                    data = raw
                    entry["bodyKind"] = "original-http-response-body"
                with path.open("xb") as stream:
                    stream.write(data)
                entry.update({"status": "ok", "bytes": len(data), "sha256": sha(data), "requiredDates": plan["days"]})
        except HTTPError as error:
            entry.update({"httpStatus": error.code, "reason": "http_error"})
            stopped = True
        except Exception as error:
            # Never include exception text or HTTP bodies: they may echo auth data.
            entry["reason"] = type(error).__name__
            stopped = True
        finally:
            signal.alarm(0)
        receipt["results"].append(entry)
        receipt["updatedAtUtc"] = now()
        receipt_path.write_text(json.dumps(receipt, ensure_ascii=False, indent=2) + "\n")
        print(json.dumps({"code": code, "status": entry["status"], "reason": entry.get("reason")}), flush=True)
        if stopped:
            break
        time.sleep(0.25)
    if stopped:
        raise SystemExit(1)
    print(json.dumps({"status": "complete", "companies": len(codes), "receipt": ".tmp/rs35/fetch-paid-receipt.json"}))


if __name__ == "__main__":
    with finmind_window.Guard():
        main()
