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
  G3 --expect <YYYY-MM-DD>：斷言**每一檔**回傳資料都「確實涵蓋且年份相符」該目標交易日；
     任一檔不符（出錯、無資料、沒涵蓋、收盤價不是有限正數）→ 紅字 ABORT，整次不輸出行情數值（寧可空手，不給錯年份的數字）。
     以前只在「全部都沒涵蓋」才中止，涵蓋一檔就把其他檔照印——錯年份的那檔數字一樣流出去（followups #32）。
"""
import json, math, urllib.request, urllib.parse, datetime, argparse, sys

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
        # NaN／Infinity／true 都能通過 round 並印成「價格」；≤0 會讓漲跌幅除以零
        if isinstance(c, bool) or not isinstance(c, (int, float)) or not math.isfinite(c) or c <= 0:
            raise ValueError(f"收盤價不合法（timestamp {t!r}）：{c!r}")
        dt = datetime.datetime.utcfromtimestamp(t)
        # 原值是有限正數，四捨五入到小數 4 位後仍可能變 0（0.00002 → 0.0）
        rounded = round(c, 4)
        if not math.isfinite(rounded) or rounded <= 0:
            raise ValueError(f"收盤價四捨五入後不是有限正數（{dt:%Y-%m-%d(%a)}）：{c!r}")
        rows.append((dt, rounded))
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
    if not syms: die("--symbols 沒有任何代碼；零檔不算通過。")
    print(f"# 查詢窗 {a.start}..{a.end} | 目標交易日 {a.expect} | {len(syms)} 檔\n")
    # 先全部抓完再決定印不印：只要有一檔不符就整次不印，連涵蓋的那幾檔也不印。
    results, bad = [], []
    for s in syms:
        try:
            rows = fetch(s, d1, d2)
        except Exception as e:
            bad.append(f"{s}: ERR {e}"); continue
        if not rows:
            bad.append(f"{s}: 無資料"); continue
        if exp not in [dt.date() for dt, _ in rows]:
            bad.append(f"{s}: 未涵蓋目標日（回傳 {rows[0][0]:%Y-%m-%d}..{rows[-1][0]:%Y-%m-%d}）"); continue
        results.append((s, rows))
    # G3：每一檔都要涵蓋目標交易日
    if bad:
        print("\n".join(bad), file=sys.stderr)
        die(f"{len(bad)}/{len(syms)} 檔沒有涵蓋目標交易日 {a.expect}——可能抓到錯的年份、代碼錯，"
            f"或該日尚無收盤（含該市場休市）。整次不輸出數字；修正 --start/--end 或代碼後重跑，或把那檔拿掉另查。")
    # 先把全部輸出組好再一次印：格式化途中出錯時不會留下印了一半的價格
    out = []
    for s, rows in results:
        # G2：印完整年份+星期
        prev = None; parts = []
        for dt, c in rows:
            pc = ""
            if prev is not None:
                # 兩個收盤價都有限也可能溢位（0.0001 → 1e308 印成 +inf%）
                change_pct = (c / prev - 1) * 100
                if not math.isfinite(change_pct):
                    die(f"{s}: {dt:%Y-%m-%d(%a)} 漲跌幅不是有限數值。整次不輸出行情數值。")
                pc = f"{change_pct:+.2f}%"
            star = "  <=expect" if dt.date()==exp else ""
            parts.append(f"    {dt.strftime('%Y-%m-%d(%a)')} = {c} {pc}{star}")
            prev = c
        out += [f"{s}  [\033[92m✓涵蓋目標日\033[0m]", "\n".join(parts), ""]
    print("\n".join(out))
    print("# G3 通過：每一檔都涵蓋目標交易日，年份已核。仍請與當日新聞交叉一次再定稿。")

if __name__ == "__main__":
    main()
