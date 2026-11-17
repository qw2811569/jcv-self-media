#!/usr/bin/env python3
"""Render the review documents from the proposed pool, without changing rulings."""
import argparse
import json
from datetime import datetime, timezone
from decimal import Decimal

from evidence import HERE, sha
from owner_r1 import APPROVED_STATUS, approval_addendum, original_proposal


def date(value):
    if not value:
        return "原件未標日期"
    if len(value) == 4:
        return value + "年度"
    if "Q" in value:
        return value
    parsed = datetime.fromisoformat(value[:10])
    return value[:10] + "（星期" + "一二三四五六日"[parsed.weekday()] + "）"


def fetched(value, precision="second"):
    instant = datetime.fromisoformat(value.replace("Z", "+00:00")).astimezone(timezone.utc)
    return date(instant.date().isoformat()) + " " + instant.strftime("%H:%M UTC" if precision == "minute" else "%H:%M:%S UTC")


def cell(value):
    return str(value).replace("|", "／").replace("\n", " ")


def table(columns, rows):
    return "| " + " | ".join(columns) + " |\n| " + " | ".join("---" for _ in columns) + " |\n" + "\n".join("| " + " | ".join(cell(value) for value in row) + " |" for row in rows) + "\n"


def documents():
    proposal_bytes = (HERE / "candidates.json").read_bytes()
    current_proposal = json.loads(proposal_bytes)
    proposal, original_bytes = original_proposal(current_proposal)
    evidence = json.loads((HERE / "evidence-manifest.json").read_bytes())["sources"]
    by_id = {source["id"]: source for source in evidence}
    market = json.loads((HERE / "market-availability.json").read_bytes())
    availability = {row["code"]: row for row in market["stocks"]}
    summary = proposal["summary"]
    preface = f"20 個方向中，{summary['withMultipleCandidates']} 個方向提出至少 2 家待簽候選，共新增 {summary['newUniqueCompanies']} 家公司；{summary['singleDirections']} 個方向維持單一代表股。你可用 [R1 簽核表](R1-SIGNOFF.md) 一次審名單與業務定義；本包共 {summary['uniqueProposedCompanies']} 家提名，所有本人裁示仍為空，接受這份研究交件不會批准候選或啟用輪替。"
    main = ["# 產業地圖候選池：R1 業務證據提案\n", preface + "\n", f"查核日：{date(proposal['asOf'])}。候選是有業務原件、給本人審名單的公司，還不是已批准的 P4 成員。四因子、估值與催化等完整研究切片仍依 RS-33 或後續任務補齊；本案沒有寫估值、目標價或買賣建議，也沒有修改 P4、正式資料或設定。\n", "## 名單怎麼讀\n", "沿用 [RS-34 README §2](../README.md#2-候選池從哪來用什麼數字) 與 [P4-HANDOFF](../P4-HANDOFF.md)，保留 RS-32 的 id、direction 與原代表股。方向定義是本次給本人審的精確化文字，沒有擅改原判斷包或 members。交易所公司名單只核對上市櫃身分；產品、服務或公司自行申報的主要經營業務才作提名理由，搜尋結果不算業務原件。\n", "每家公司至少一份可回查原件。多數官網只證明主要產品／服務，沒有按方向拆營收，所以未公開的占比一律留空；不能把產品目錄當成特定世代已量產或全公司營收都是該方向。來源 URL、資料日、抓取時間、完整 SHA256 與保存位置見 [原件索引](SOURCES.md) 及 [evidence-manifest.json](evidence-manifest.json)。HTML 原件是 Moli 保存的序列化頁面內容；PDF／原始 API body 另標，沒有把 HTML 說成 HTTP 傳輸原始 bytes。\n", "## 逐方向候選\n"]
    r1_rows = []
    for direction in proposal["directions"]:
        main += [f"### {direction['id']}. {direction['direction']}\n", direction["definition"] + "\n", "**可比限制與定義建議：**" + direction["comparisonLimit"] + "\n"]
        rows = []
        for company in direction["candidates"]:
            source = by_id[company["business"]["evidence"][0]["sourceId"]]
            stock = availability[company["code"]]
            money = Decimal(stock["liquidity"]["meanDailyTradingMoneyTWD"]) / Decimal(1000000)
            rows.append([f"{company['code']} {company['name']}（{'上市' if company['market']=='TWSE' else '上櫃'}；{'原代表' if company['isOriginalRepresentative'] else '新提名'}）", company["business"]["reason"], f"[原件]({source['url']})；[SHA與抓取時間](SOURCES.md#{source['id']})；資料日：{date(source['dataDate'])}", company["researchSlice"]["label"], f"價格／還原價／同市場指數齊；20日均成交額 {money:,.2f} 百萬元", " ".join(company["risks"])])
        main += [table(["公司與身分", "為什麼屬於此方向", "業務證據", "研究切片現況", "行情與流動性", "明顯風險／限制"], rows)]
        if direction["singleConclusion"]:
            main += [direction["singleConclusion"] + "。" + direction["singleReason"] + "\n"]
        names = "、".join(c["code"] + " " + c["name"] + ("（原）" if c["isOriginalRepresentative"] else "") for c in direction["candidates"])
        prior = next(c for c in direction["candidates"] if c["isOriginalRepresentative"])
        consequence = f"新增名單不進池，維持 {prior['code']} {prior['name']}。"
        if direction["singleConclusion"]:
            consequence = "維持單一原代表；若要改範圍或再提候選，須另補本人簽核。"
        r1_rows.append([str(direction["id"]) + " " + direction["direction"], direction["definition"] + " " + direction["signoffCaution"], names, consequence])
    windows = market["windows"]
    liquidity = market["stocks"][0]["liquidity"]
    main += ["## 行情核對的證明範圍\n", f"以 {date(market['evaluationDate'])} 為完整收盤核對日。{len(market['stocks'])} 家逐股取得 FinMind TaiwanStockPrice 與 TaiwanStockPriceAdj，TWSE 配 TAIEX、TPEx 配 TPEx；20 日起點為 {date(windows['20']['start'])}，60 日起點為 {date(windows['60']['start'])}，個股與指數採相同端點。當日、前一日、5／20／60 日共五個端點均有正值，價格與還原價分開；本輪沒有抓不到行情的提名公司。原件、逐股狀態及來源日期見 [market-availability.json](market-availability.json) 與 [current-market-sources.json](current-market-sources.json)。\n", f"流動性數字另用 {date(liquidity['start'])} 至 {date(liquidity['end'])} 的連續 20 個交易日真實 Trading_money 算平均，單位是新台幣百萬元。同方向兩列可直接比較；它是本次研究風險揭露，沒有新增自動門檻，沒有用五個價格端點估 20 日平均，也不代表未來可成交量。\n", "RS-34 simulate.py 本身沒有行情或網路；本案依其 README 資料契約與 P4 market-ingest 的五端點口徑核對原件，沒有假稱 simulate.py 已抓行情。P4 模組匯入缺 ajv，所以沒有安裝相依或執行 P4 pipeline；來源 commit／SHA 在 [source-provenance.json](source-provenance.json)。另保留 P4 歷史快照與原始回應作對照，不能把歷史讀回當成最新行情或正式運作。\n", "## 重複曝險與接續邊界\n", f"本包同一股票代碼跨方向重複提名共 {sum(bool(c['duplicateDirectionIds']) for d in proposal['directions'] for c in d['candidates'])} 筆；這不代表經濟曝險獨立。創意官網明列台積電為最大股東及唯一晶圓代工供應商，方向 7 與 10 有供應／股權交集；BBU 候選的集團與合併範圍另列待核，不能當作獨立需求樣本。其他半導體、伺服器及材料供應鏈也不能僅按公司數增加獨立預測樣本。\n", "本輪沒有任何可直接用於輪替的完整新切片。原 20 家已有 RS-32 待補骨架；2882 先前只有財務／PB 依賴，這次才是待本人簽的候選；3711 有較早的個股研究，仍須重驗並補本方向切片。其餘新公司只在本次列業務資格，沒有複製原代表的 EPS、倍數、催化或效期。研究切片查核範圍限本 repo RS-32 包與既有 stock-reports 索引，不宣稱搜盡外部所有研究。\n", "R1 簽的是確定名單與定義；完整切片、普通研究獨立審查、RS-34 其他簽核、工程與正式啟用仍是不同關卡。藥品／CDMO 等方向的異質限制未解前不開自動競賽；本人不簽或拒簽的方向維持原代表。\n", "## 取得來源與驗證\n", "Moli 優先。因 Codex 擴權呼叫卡在工具層，公開資料由外層 Assistant 代抓；網站 403、空殼或連線失敗改查 MOPS／公司 PDF，搜尋遇限流改 DuckDuckGo／Yahoo。匿名 FinMind 還原價請求曾被當成免費等級，之後以本人既有付費憑證名稱完成補查；秘密只放 Authorization 標頭，沒有放入 URL、檔案或輸出。\n", "```bash\npython3 -B research/docs/imap/rotation/pools/verify.py --negative-checks\npython3 -B research/docs/imap/rotation/pools/render.py --check\nnpm run verify:research\n```\n", "離線驗證只讀版控原件，不需網路、秘密或 P4 在線；PDF 的原件與綁定文字抽取一起保存，SHA 檢查不冒稱能自動判斷所有業務語意。完整命令、結果與已知界線見 [WORKLOG.md](WORKLOG.md)；Herdr 獨立 review／proof／ready 以外層收據為準。\n"]
    signoff = ["# R1：方向定義與候選名單待本人簽核\n", f"你可一次審本表 20 列，也可逐列退回。這份表沒有代填本人原話、裁示編號、簽核時間或批准狀態；Herdr 接受研究交件不等於 R1 已批准。候選池確定內容的 SHA256 是 `{sha(original_bytes)}`，對應 [candidates.json](candidates.json)。\n", "本表只處理 RS-34 R1。名單獲准後仍須補完整切片與審查，R2～R9／工程與啟用授權各自保留。異質方向的可比限制須一併審，不能因簽名單就直接啟動競賽。\n", table(["方向", "方向定義與需留意處", "建議名單（全部待簽）", "不簽的後果"], r1_rows), "本人裁示：待本人提供。\n"]
    source_doc = ["# 原件索引\n", "SHA256 鎖定本次保存內容；壓縮前原件與保存檔各有指紋。HTML 是 Moli 序列化頁面，PDF／下載型 JSON 為原始 body；未標日期的官網不猜日期。上市櫃身分來源另列，不拿它的產業分類作業務資格。\n"]
    for entry in evidence:
        source_doc += [f"## {entry['id']}\n", f"- 用途：{entry['role']}；公司：{'、'.join(entry.get('companyCodes', [])) or '身分總表'}。\n- URL：[原始來源]({entry['url']})。\n- 資料日：{date(entry['dataDate'])}；{entry['dataDateNote']}。\n- 抓取時間：{fetched(entry['fetchedAtUtc'], entry.get('fetchTimePrecision', 'second'))}。\n- 類型：{entry['kind']}；{entry['captureNote']}。\n- 原件 SHA256：`{entry['sha256']}`。\n- 保存檔 SHA256：`{entry['archiveSha256']}`。\n- 保存位置：[{entry['path']}]({entry['path']})。\n"]
        if entry.get("textExtraction"):
            source_doc += [f"- PDF 文字抽取：[{entry['textExtraction']['path']}]({entry['textExtraction']['path']})；以原 PDF SHA 綁定，定位頁碼見 candidates.json，抽取文字不冒充原件。\n"]
    appendix = approval_addendum(proposal_bytes) if current_proposal["status"] == APPROVED_STATUS else ""
    return {"README.md": "\n".join(main) + appendix, "R1-SIGNOFF.md": "\n".join(signoff) + appendix, "SOURCES.md": "\n".join(source_doc)}


def main():
    parser = argparse.ArgumentParser()
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--write", action="store_true")
    mode.add_argument("--check", action="store_true")
    args = parser.parse_args()
    for filename, text in documents().items():
        path = HERE / filename
        if args.write:
            path.write_text(text)
        elif not path.exists() or path.read_text() != text:
            raise ValueError("generated document drift: " + filename)
    print("PASS: README, R1 signoff and source index match the proposed JSON")


if __name__ == "__main__":
    main()
