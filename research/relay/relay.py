#!/usr/bin/env python3
"""AI 互傳研究中繼指令入口（RS-59 開發段）。只在本機跑；沒有排程、部署或發布功能。"""

from __future__ import annotations

import argparse
import datetime as dt
import os
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))

from relaylib import adapters, deck, exporters, flow, jsjson, ledger, packet, pins, prices, triggers  # noqa: E402
from relaylib.budget import Budget  # noqa: E402
from relaylib.common import TAIPEI, RelayError, is_iso_date, parse_time, taipei_now  # noqa: E402

AREA = Path(__file__).resolve().parent
REPO = AREA.parents[1]


def default_p4_repo():
    """優先讀 RS_P4_REPO；否則依序找 mac-mini 正式開發區與相鄰 checkout。"""
    env = os.environ.get("RS_P4_REPO")
    if env:
        return str(Path(os.path.expanduser(env)))
    for cand in (Path("/Volumes/JCV-Projects/app/jcv-courses"), REPO.parent / "jcv-courses"):
        try:
            if (cand / ".git").exists():
                return str(cand)
        except OSError:
            continue
    return "/Volumes/JCV-Projects/app/jcv-courses"


def read_json(path):
    path = Path(path)
    if not path.is_file():
        raise RelayError("file_missing", path.name)
    return jsjson.loads(path.read_bytes())


def config_of(args):
    config = read_json(args.config)
    if config.get("schema") != "relay-config/v1":
        raise RelayError("config_schema")
    return config


def budget_of(config, state, now):
    limits = config["daily_calls"]
    return Budget(state, now.date().isoformat(), limits["per_adapter"], limits["total"])


def cmd_doctor(args):
    config = config_of(args)
    rows = []
    for adapter in adapters.build(config):
        reason = adapter.available()
        rows.append({"adapter": adapter.name, "type": adapter.kind, "model": adapter.model,
                     "available": reason is None, "reason": reason, "version": adapter.version() if reason is None else None})
    return {"adapters": rows, "note": "只檢查在不在，不呼叫模型、不驗登入與額度"}


def cmd_packet(args):
    value = packet.load(args.packet)
    cutoff = args.cutoff or value["as_of"]
    config = config_of(args)
    run, excluded = packet.select(value, cutoff, args.codes, args.chains, args.records,
                                  config["packet"]["max_records"], config["packet"]["max_chars"])
    return {"source_sha": value["source_sha"], "as_of": value["as_of"], "records": len(value["records"]),
            "selected": [r["id"] for r in run["records"]], "excluded": flow._count(excluded)}


def cmd_run(args):
    config = config_of(args)
    now = taipei_now()
    if args.mode == "replay":
        # 重播：假裝在截止日收盤後登記；登記簿標 replay，不進 live 命中率。
        if not args.cutoff or not is_iso_date(args.cutoff):
            raise RelayError("replay_needs_cutoff")
        as_of = dt.datetime.combine(dt.date.fromisoformat(args.cutoff), dt.time(20, 0), TAIPEI)
        if as_of > now:
            raise RelayError("replay_future")
    else:
        as_of = None  # 正式輪：拿到鎖才定登記時間，先後順序才跟帳一致
    made = adapters.build(config, budget_of(config, args.state, now))
    parent = packet.load(args.packet)
    trigger = read_json(args.trigger) if args.trigger else None
    if trigger is not None and (trigger.get("schema") != "relay-trigger/v1" or not trigger.get("fire")):
        raise RelayError("trigger_not_fired")
    selection = {"codes": args.codes, "chains": args.chains, "records": args.records}
    counted = []

    def on_start():
        # 先記帳再叫模型：叫完才當掉的那次也算，跟每日呼叫上限同一個規則。
        triggers.count_round(args.state, trigger)
        counted.append(True)

    receipt = flow.run_round(parent, made, config, args.state, as_of, args.mode, args.cutoff, pins.load(), trigger,
                             args.attempt, {k: v for k, v in selection.items() if v},
                             on_start=on_start if trigger is not None and args.mode == "live" else None)
    if counted and all(stage["status"] == "skipped" for stage in receipt["stages"]):
        triggers.count_round(args.state, trigger, -1)
    if trigger is not None and receipt["status"] == "complete" and args.mode == "live":
        # 該輪成功才把事件記成已觸發；失敗的下次還會再出現。重播只是測試，不記。
        triggers.commit(args.state, trigger)
    if args.full:
        return receipt
    keep = ("status", "duplicate", "newly_registered", "claims", "voided", "reconcile", "predictions", "short_horizon_claims",
            "due_first", "state", "calibration")
    return dict({"run_id": receipt["run"]["run_id"]}, **{k: receipt[k] for k in keep},
                stages=[{k: s.get(k) for k in ("stage", "adapter", "status", "reason", "elapsed", "claims", "voided", "reviews", "role")}
                        for s in receipt["stages"]])


def finmind_env_file_of(args):
    if getattr(args, "finmind_env_file", None):
        return args.finmind_env_file
    for var in prices.FINMIND_ENV_FILE_VARS:
        if os.environ.get(var):
            return None
    config_path = Path(args.config)
    if not config_path.is_file():
        return None
    cfg = read_json(config_path)
    return cfg.get("finmind_env_file") if isinstance(cfg, dict) and cfg.get("schema") == "relay-config/v1" else None


def make_finmind_client(args):
    env_file = finmind_env_file_of(args)
    return prices.FinMindPrices(env_file=env_file) if env_file else prices.FinMindPrices()


def source_of(args):
    return prices.LocalPrices(args.prices) if args.prices else make_finmind_client(args)


def cmd_resolve(args):
    now = parse_time(args.now) if args.now else taipei_now()
    if now > taipei_now():
        raise RelayError("now_in_future")
    book = ledger.Ledger(args.state)
    book.check_runs()
    return book.resolve(source_of(args), now)


def cmd_score(args):
    book = ledger.Ledger(args.state)
    book.check_runs()
    return book.scoreboard(args.mode)


def cmd_repair(args):
    """登記到一半當掉時，照每輪收據補登記；只補缺的，不改舊的。"""
    return {"registered": flow.repair(ledger.Ledger(args.state), args.state)}


def cmd_adjudicate(args):
    outcome = {"0": 0, "1": 1, "void": None}[args.outcome]
    return ledger.Ledger(args.state).adjudicate(args.prediction, outcome, args.reason, args.by, taipei_now())


def cmd_export_research(args):
    parent = packet.load(args.packet)
    out = exporters.export_research(args.state, args.run, parent, args.delta)
    if args.p1_repo:
        out["p1_dry_run"] = exporters.p1_dry_run(out["path"], args.p1_repo)
        if out["p1_dry_run"]["source_sha"] != out["source_sha"]:
            raise RelayError("p1_source_sha_differs")
    return out


def cmd_export_map(args):
    return exporters.export_map(args.state, args.run, taipei_now().isoformat())


def cmd_map_retract(args):
    changes = exporters.MapCandidates(args.state).retract(taipei_now().isoformat(), args.reason, args.row, args.run, args.to_version)
    return {"changes": [{"changeId": c["changeId"], "op": c["op"], "rowId": c["rowId"]} for c in changes]}


def cmd_trigger(args):
    config = triggers.validate_config(read_json(args.trigger_config))
    date = args.date or taipei_now().date().isoformat()
    rows = []
    for path in args.prices or []:
        data = read_json(path)
        rows += data if isinstance(data, list) else data.get("data", [])
    try:
        client = None
        if args.finmind_us or args.finmind_tw:
            client = make_finmind_client(args)
        if args.finmind_us:
            start = (dt.date.fromisoformat(date) - dt.timedelta(days=10)).isoformat()
            for code in args.finmind_us:
                rows += client.us_rows(code, start, date)
        if args.finmind_tw:
            start = (dt.date.fromisoformat(date) - dt.timedelta(days=10)).isoformat()
            for code in args.finmind_tw:
                rows += [{"stock_id": code, "date": d, "close": c} for d, c in client.series(code, start, date)["rows"].items()]
    except RelayError as error:
        if error.code != "finmind_maintenance":
            raise
        # 行情不完整就不判、不提交 seen、不寫 --out；回暫緩與 07:00（台北）恢復時間。
        return prices.deferred(error)
    news = read_json(args.news) if args.news else []
    parent = packet.load(args.packet)
    # 跟跑輪用同一個字數上限判斷有沒有料。
    decision = triggers.decide(config, pins.load(), date, rows, news, parent, args.state,
                               config_of(args)["packet"]["max_chars"])
    if args.seen:
        triggers.commit(args.state, decision, human=True)
    if args.out:
        exporters.write_once(args.out, jsjson.pretty(decision))
    return decision


def cmd_pin_map(args):
    pin = pins.make(str(Path(os.path.expanduser(args.p4_repo))))
    action = exporters.write_once(pins.PIN_PATH, jsjson.pretty(pin))
    os.chmod(pins.PIN_PATH, 0o644)
    return {"path": str(pins.PIN_PATH.relative_to(REPO)), "action": action, "p4_commit": pin["p4_commit"]}


def cmd_deck_measure(args):
    return deck.measure_dir(
        args.dir,
        sample=args.sample,
        seed=args.seed,
        rep_codes=args.rep_codes or (),
        must_include=args.must_include or (),
    )


def parser():
    top = argparse.ArgumentParser(description=__doc__)
    top.add_argument("--config", default=str(AREA / "config.json"))
    top.add_argument("--state", default=str(REPO / ".tmp" / "relay"))
    sub = top.add_subparsers(dest="command", required=True)

    def add(name, func, help_text):
        item = sub.add_parser(name, help=help_text)
        item.set_defaults(func=func)
        return item

    def selection(item):
        item.add_argument("--cutoff")
        item.add_argument("--codes", nargs="+")
        item.add_argument("--chains", nargs="+")
        item.add_argument("--records", nargs="+")

    add("doctor", cmd_doctor, "看各轉接器在不在（不呼叫模型）")
    item = add("packet", cmd_packet, "驗資料包並列出會挑哪些紀錄")
    item.add_argument("--packet", required=True)
    selection(item)
    item = add("run", cmd_run, "跑一輪")
    item.add_argument("--packet", required=True)
    item.add_argument("--mode", choices=("live", "replay"), default="live")
    item.add_argument("--trigger")
    item.add_argument("--attempt", type=int, default=1)
    item.add_argument("--full", action="store_true")
    selection(item)
    item = add("resolve", cmd_resolve, "判到期題")
    item.add_argument("--prices", help="本機行情資料夾；不給就用 FinMind（FINMIND_TOKEN 或 0600 憑證檔）")
    item.add_argument("--finmind-env-file",
                      help="0600 FinMind 憑證檔路徑（含 FINMIND_TOKEN）；未給則依 RELAY_FINMIND_ENV_FILE／FINMIND_ENV_FILE／config finmind_env_file／FINMIND_TOKEN／預設檔")
    item.add_argument("--now")
    item = add("score", cmd_score, "命中率與 Brier")
    item.add_argument("--mode", choices=("live", "replay"), default="live")
    add("repair", cmd_repair, "照收據補登記")
    item = add("adjudicate", cmd_adjudicate, "人工判定（人工題、轉人工的題）")
    item.add_argument("--prediction", required=True)
    item.add_argument("--outcome", choices=("0", "1", "void"), required=True)
    item.add_argument("--reason", required=True)
    item.add_argument("--by", required=True, help="判定者代稱，不寫個資")
    item = add("export-research", cmd_export_research, "產研究層包檔；給 --p1-repo 就做 P1 dry-run")
    item.add_argument("--run", required=True)
    item.add_argument("--packet", required=True, help="要併在哪一份資料包上；發布前用當下最新的那份")
    item.add_argument("--delta", action="store_true", help="只出中繼 records（審閱用，不可拿去發布）")
    item.add_argument("--p1-repo")
    item = add("export-map", cmd_export_map, "產產業地圖候選證據列")
    item.add_argument("--run", required=True)
    item = add("map-retract", cmd_map_retract, "回退候選證據列")
    item.add_argument("--row")
    item.add_argument("--run")
    item.add_argument("--to-version", type=int)
    item.add_argument("--reason", required=True)
    item = add("trigger", cmd_trigger, "判斷要不要觸發（不叫模型）")
    item.add_argument("--trigger-config", default=str(AREA / "triggers.json"))
    item.add_argument("--date")
    item.add_argument("--prices", nargs="+")
    item.add_argument("--finmind-us", nargs="+")
    item.add_argument("--finmind-tw", nargs="+")
    item.add_argument("--finmind-env-file",
                      help="0600 FinMind 憑證檔路徑（含 FINMIND_TOKEN）；未給則依 RELAY_FINMIND_ENV_FILE／FINMIND_ENV_FILE／config finmind_env_file／FINMIND_TOKEN／預設檔")
    item.add_argument("--news")
    item.add_argument("--packet", required=True, help="用來判斷受影響的方向有沒有料")
    item.add_argument("--seen", action="store_true", help="把 needs_human 裡的事件標成人看過")
    item.add_argument("--out")
    item = add("pin-map", cmd_pin_map, "重取 P4 地圖唯讀快照（維護用）")
    item.add_argument("--p4-repo", default=default_p4_repo())
    item = add("deck-measure", cmd_deck_measure, "離線量測簡報資料夾（不連網、不印簡報原文）")
    item.add_argument("--dir", required=True, help="本機簡報資料夾（唯讀）")
    item.add_argument("--sample", type=int, default=0, help="抽樣頁數（只出檔名、頁碼與指紋）")
    item.add_argument("--seed", type=int, default=None, help="抽樣亂數種子")
    item.add_argument("--rep-codes", nargs="+", help="代表股代號（每檔至少抽 3 頁）")
    item.add_argument("--must-include", nargs="+", help="必抽頁，格式為 檔名:頁碼")
    return top


def main(argv=None):
    args = parser().parse_args(argv)
    try:
        out = args.func(args)
    except RelayError as error:
        print(jsjson.pretty({"ok": False, "code": error.code, "detail": error.detail}), end="")
        return 2
    except Exception as error:  # noqa: BLE001 - 只印型別，不把檔案內容或秘密帶進 log
        print(jsjson.pretty({"ok": False, "code": "internal_error", "detail": type(error).__name__}), end="")
        return 2
    print(jsjson.pretty(out), end="")
    if isinstance(out, dict) and out.get("status") == "deferred":
        return 75  # FinMind 維護窗暫緩：不是成功（0）、不是失敗（2／3）
    return 3 if isinstance(out, dict) and out.get("status") == "failed" else 0


if __name__ == "__main__":
    sys.exit(main())
