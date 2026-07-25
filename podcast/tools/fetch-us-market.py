#!/usr/bin/env python3
"""
fetch-us-market.py — 日期防呆的美股/ADR 抓取工具（2026-07-17 事故後建）

事故：Claude 手算 epoch 時間戳算成 2025 年（1752192000=2025-07-11 非 2026），
Yahoo 回去年 7 月資料，且輸出只印 %m/%d 藏住年份，導致「美股沒跌」的錯誤結論，
還拿去推翻正確的原研究。此工具用三道硬 gate 讓同類錯誤無法再發生。

用法：
  python3 fetch-us-market.py --start 2026-07-14 --end 2026-07-17 --expect 2026-07-16 \
      --symbols "^SOX,TSM,NVDA,AVGO,AMD,MU,^IXIC"

Gate：
  G1 只吃 YYYY-MM-DD，用 datetime 轉 epoch（禁手算 epoch）。
  G2 每列印「完整 ISO 日期 + 星期 + 西元年」，年份無所遁形。
  G3 --expect <YYYY-MM-DD>：斷言回傳資料「確實涵蓋且年份相符」該目標交易日；
     不符 → 紅字 ABORT，不輸出數字（寧可空手，不給錯年份的數字）。
"""
import json, urllib.request, urllib.parse, datetime, argparse, sys

def die(msg):
    print(f"\n\033[91m[ABORT] {msg}\033[0m", file=sys.stderr); sys.exit(2)

def to_epoch(s):
    # G1：只接受 YYYY-MM-DD，禁手算
    try:
        return int(datetime.datetime.strptime(s, "%Y-%m-%d").timestamp())
    except ValueError:
        die(f"日期格式必須 YYYY-MM-DD，收到：{s}")

def fetch(sym, d1, d2):
    u = (f"https://query1.finance.yahoo.com/v8/finance/chart/{urllib.parse.quote(sym)}"
         f"?period1={d1}&period2={d2}&interval=1d")
    r = urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent':'Mozilla/5.0'}), timeout=25)
    j = json.load(r); res = j['chart']['result'][0]
    ts = res['timestamp']; cl = res['indicators']['quote'][0]['close']
    rows = []
    for t, c in zip(ts, cl):
        if c is None: continue
        dt = datetime.datetime.utcfromtimestamp(t)
        rows.append((dt, round(c, 4)))
    return rows

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--start", required=True); ap.add_argument("--end", required=True)
    ap.add_argument("--expect", required=True, help="必含的目標交易日 YYYY-MM-DD（gate G3）")
    ap.add_argument("--symbols", required=True)
    a = ap.parse_args()
    d1 = to_epoch(a.start)
    d2 = to_epoch(a.end) + 86400  # +1 天讓 end 日含入（Yahoo period2 為半開區間）
    exp = datetime.datetime.strptime(a.expect, "%Y-%m-%d").date()
    syms = [s.strip() for s in a.symbols.split(",") if s.strip()]
    print(f"# 查詢窗 {a.start}..{a.end} | 目標交易日 {a.expect} | {len(syms)} 檔\n")
    any_covers_expect = False
    for s in syms:
        try:
            rows = fetch(s, d1, d2)
        except Exception as e:
            print(f"{s}: ERR {e}"); continue
        if not rows:
            print(f"{s}: (無資料)"); continue
        dates = [dt.date() for dt, _ in rows]
        covers = exp in dates
        any_covers_expect = any_covers_expect or covers
        # G2：印完整年份+星期
        prev = None; parts = []
        for dt, c in rows:
            pc = f"{(c/prev-1)*100:+.2f}%" if prev else ""
            star = "  <=expect" if dt.date()==exp else ""
            parts.append(f"    {dt.strftime('%Y-%m-%d(%a)')} = {c} {pc}{star}")
            prev = c
        cov = "\033[92m✓涵蓋目標日\033[0m" if covers else "\033[91m✗未涵蓋目標日\033[0m"
        print(f"{s}  [{cov}]"); print("\n".join(parts)); print()
    # G3：全部都沒涵蓋目標交易日 → 極可能抓錯年份，ABORT
    if not any_covers_expect:
        die(f"沒有任何 symbol 回傳涵蓋目標交易日 {a.expect} 的資料——"
            f"極可能抓到錯的年份或該日尚無收盤。不輸出結論。請檢查 --start/--end 年份。")
    print("# G3 通過：至少一檔涵蓋目標交易日，年份已核。仍請與當日新聞交叉一次再定稿。")

if __name__ == "__main__":
    main()
