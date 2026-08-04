#!/usr/bin/env python3
"""發布前的 verify report 檢查——純函式，零第三方相依。

為什麼要獨立成一支（Qwen review R8 · 2026-07-30（星期四））：
這些檢查原本寫在各 topic 的 `build_premium_bridge*.py` 裡，而那些檔案 import
`openpyxl` 與 `formulas`。於是**檢查邏輯的測試被 DCF 機器綁架**：跑一個
「Bull=NaN 應該被拒」的斷言，得先裝一整套試算表運算函式庫。結果就是那些
mutation 只能靠人手在有 venv 的機器上跑一次，沒有任何 committed test 守著。

2026-07-30（星期四）的實際代價：C 的 bridge 連續三輪被 review 打出 fail-open
（status 沒驗、容差由被檢查者提供、NaN 繞過），每次修完都只有「我在某台機器上
跑過」當證據。下一支把 `BULL_TOLERANCE` 改回從 report 讀的 commit，不會有任何
gate 變紅。

把純判斷抽出來之後，這些不變式用系統 python 就驗得動，而且 B、C 兩個 topic
共用同一份實作——同一個不變式在兩處各寫一遍，遲早只有一處被修
（Qwen R8 實測：C 硬化了 NaN，B 沒有）。

呼叫端負責提供 hash 與重算值；本模組只做判斷，不碰檔案系統。
"""

from __future__ import annotations

import math
from collections.abc import Iterable

REQUIRED_LAYERS = ("input_freshness", "formula_parity", "economic_assumptions", "presentation")

# 容差的**絕對上限，在執行期本體強制**（Codex review R12）。
#
# 靜態 gate（check_publication_contract）擋得住直寫 `1e9` 與本檔常數，
# 但擋不住：import 進來的常數、callee alias（`check = assert_parameters_match`）、
# `*args`/`**kwargs`。Codex 三發 probe 全部通過。
#
# 那三條有一個共同解——**上限放在被呼叫的這一側**。呼叫端怎麼繞 AST 都沒用，
# 因為值最後一定會流進這裡。靜態 gate 降級為縱深防禦，不再是主防線。
#
# 這也順帶化解了 Qwen R10 與 Codex R12 的分歧：Qwen 說別擋
# `from config import TOL`（那是正常工程實踐），Codex 說 import 是洞。
# 兩邊都對——靜態放行、執行期設限。
#
# 數值依實際用量訂：per-share 0.01、TV 1e-6、參數 1e-9、B 的 5e-4。
# 收到**實際最大用量**，不留數量級餘裕（Codex review R13）。
# 上一版 1.0 / 1e-3 對實際的 0.01 / 1e-9 寬了 100 倍與一百萬倍——
# 「留餘裕」在這裡是錯的直覺：容差不是效能參數，它就是「允許多少偏差」本身。
# 要放寬必須改這一行，而改這一行會出現在 diff 上。
MAX_VALUE_TOLERANCE = 0.01      # 實際用量：per-share 0.01、B 的 5e-4、TV 1e-6
MAX_PARAMETER_TOLERANCE = 1e-9  # 參數是同一份數字的兩次讀取，差異應為 0


class ReportRejected(Exception):
    """report 沒過檢查。呼叫端應停止發布。"""


def iter_statuses(node, path=""):
    """遞迴收出所有 status 欄位。

    dict 與**任何非字串的 Iterable** 都要走：只走 dict 的話，
    `{"layers": [{"status": "FAIL"}]}` 完全看不到（Qwen review R6 的潛伏
    false negative）；只加 list 的話，tuple／set／frozenset 又是新的洞
    （同 `assert_all_finite` 在 R8/R9 連續被補兩次的教訓——
    **列舉型別的白名單一定會漏**）。
    """
    if isinstance(node, dict):
        for key, value in node.items():
            if key == "status":
                yield (path or "(root)", value)
            else:
                yield from iter_statuses(value, f"{path}.{key}" if path else key)
    elif isinstance(node, (str, bytes, bytearray)):
        return
    elif isinstance(node, Iterable):
        for index, item in enumerate(node):
            yield from iter_statuses(item, f"{path}[{index}]")


def assert_required_layers(report, layers=REQUIRED_LAYERS):
    """必要層與其 status 必須存在。

    只檢查「所有 status 都是 PASS」的話，把 status keys 整個刪掉就 vacuous
    通過——`all([])` 是 True（Codex review R6-5）。
    """
    missing = [
        layer
        for layer in layers
        if not isinstance(report.get(layer), dict) or "status" not in report[layer]
    ]
    if missing:
        raise ReportRejected(
            f"verify report 缺少必要層的 status：{missing}。"
            "缺 status 不等於通過——它代表這份 report 不是完整的四層驗證。"
        )


def assert_all_pass(report):
    """任一 status 不是 PASS 就拒發（含巢狀在 list 裡的）。"""
    failed = [(where, value) for where, value in iter_statuses(report) if value != "PASS"]
    if failed:
        detail = "\n  ".join(f"{where} = {value}" for where, value in failed)
        raise ReportRejected(f"verify report 有未通過的檢查：\n  {detail}")


def assert_provenance(report, expected_hashes):
    """report 必須由當前這組輸入產生。

    沒有這關的話，一份舊的、或用別份程式產生的 report 會被安靜地照舊發布
    （Codex review R6-4：verifier 改完九小時後 tracked report 還是舊產物，
    而 coverage.md 照樣宣稱四層 PASS）。

    :param expected_hashes: {欄位名: 當前實際 sha256}
    """
    provenance = report.get("provenance")
    if not isinstance(provenance, dict):
        raise ReportRejected(
            "verify report 沒有 provenance 區塊。請用當前的 verifier 重跑——"
            "舊格式的 report 無法證明它對應現在的輸入。"
        )
    drift = {
        key: (want, provenance.get(key))
        for key, want in expected_hashes.items()
        if provenance.get(key) != want
    }
    if drift:
        detail = "\n  ".join(f"{k}: report={got} 現值={want}" for k, (want, got) in drift.items())
        raise ReportRejected(f"verify report 與當前輸入對不上，已過期或輸入被改過：\n  {detail}")


def finite(value, where):
    """取出一個有限數，否則拒發。

    `abs(float('nan') - x) > tol` 是 **False**——NaN 的所有比較都是 False，
    所以任何「算差值再比容差」的檢查對 NaN 都是 fail-open（Codex review R7，
    在有 venv 的環境實際重現過）。Infinity 同理危險。
    JSON 標準沒有這兩個字面值，但 Python 的 json 預設讀寫都吃得下。

    bool 也要排：`float(True)` 是 1.0，會安靜地變成一個數值。
    """
    if isinstance(value, bool):
        raise ReportRejected(f"{where} 是 bool（{value!r}），不是數值。")
    try:
        number = float(value)
    except (TypeError, ValueError) as error:
        raise ReportRejected(f"{where} 不是數值（{value!r}）。") from error
    if not math.isfinite(number):
        raise ReportRejected(f"{where} 不是有限數（{value!r}）。非有限值不得進入對外估值。")
    return number


def assert_all_finite(node, path="output"):
    """遞迴確認整份輸出沒有非有限數。

    tuple / set / frozenset 也要走：它們不會出現在 json.load 的結果裡，但**會**
    出現在程式組出來、正要寫出去的 output 裡（Qwen review R8 指出 tuple/set，
    R9 補指 frozenset——列舉型別的白名單一定會漏，所以改成
    「是 Iterable 但不是 str/bytes」）。
    """
    if isinstance(node, dict):
        for key, value in node.items():
            assert_all_finite(value, f"{path}.{key}")
    elif isinstance(node, (str, bytes, bytearray)):
        # 字串是 Iterable，但逐字元遞迴沒有意義而且會炸掉遞迴深度。
        return
    elif isinstance(node, Iterable):
        for index, item in enumerate(node):
            assert_all_finite(item, f"{path}[{index}]")
    elif isinstance(node, float) and not math.isfinite(node):
        raise ReportRejected(f"{path} 不是有限數（{node!r}），不發布。")


def assert_matches_recomputed(published, recomputed, tolerance, where):
    """report 印的數字必須與呼叫端自己重算的一致。

    **tolerance 由呼叫端提供，絕不從 report 讀**（Codex review R7）：
    第一版寫 `report["formula_parity"]["tolerances"]["per_share"]`，
    那是讓被檢查的一方自己決定檢查有多嚴——把容差改 1e9、數字改 9999，
    三個 hash 全真、四層全 PASS，照樣發布。

    provenance 鎖的是**輸入**不是 report 內容，所以只改數字的 report 過得了
    hash 比對。唯一能擋的是不採信那個數字。
    """
    if not (isinstance(tolerance, (int, float)) and not isinstance(tolerance, bool)):
        raise ReportRejected(f"{where} 的容差不是數值（{tolerance!r}）")
    if not math.isfinite(tolerance) or tolerance < 0:
        raise ReportRejected(f"{where} 的容差必須是非負有限數（現 {tolerance!r}）")
    # 絕對上限在這裡強制，不倚賴靜態 gate（Codex review R12 · path 1/2/3）。
    if tolerance > MAX_VALUE_TOLERANCE:
        raise ReportRejected(
            f"{where} 的容差 {tolerance!r} 超過上限 {MAX_VALUE_TOLERANCE!r}。"
            "實際用量是 0.01 量級；這麼寬的門檻不是檢查。"
        )
    a = finite(published, f"report 的 {where}")
    b = finite(recomputed, f"重算的 {where}")
    # 相對量級判：容差大過被比較的量本身，這個比較就是空的。
    # 錨取**兩側較小**（Codex review R13 修正 R12）：取較大值的話，
    # 錯的那一側自己就能把 scale 灌大——`(1.000001, 0.000001, 1.0)` 會通過，
    # 而那是一百萬倍的偏差。取較小值時，任一側接近 0 都會讓門檻跟著收緊。
    scale = min(abs(a), abs(b))
    if scale != 0 and tolerance >= scale:
        raise ReportRejected(
            f"{where} 的容差 {tolerance!r} 不小於被比較的量 {abs(b)!r}——"
            "這個比較恆真，等於沒有檢查。"
        )
    if abs(a - b) > tolerance:
        raise ReportRejected(
            f"{where} 與重算對不上——report={a!r} 重算={b!r}（容差 {tolerance}）。"
            "report 內容與輸入 hash 可以同時成立，所以數字必須自己算過才發布。"
        )
    return b


def assert_parameters_match(workbook_params, code_params, tolerance, where, required_keys):
    """兩份參數必須逐一相同——**這是 parameter contract，不是 scalar 對帳**。

    為什麼需要（Codex review R10 · 2026-07-30（星期四）的最嚴重發現）：
    前幾輪一直在加「再多對一個發布數字」（Base、Bull、TV 佔比）。Codex 示範那條路
    走不通——**精確調整 Bull 的三個參數可以讓 per-share 與 TV 幾乎不動**，
    兩道 guard 都過，但 margin／combined／FCF 已經漂掉，所有 gate 仍綠。

    根因是驗證邊界選錯：一邊從 `build_models.py` 的 SCENARIOS 讀參數、
    一邊從 workbook 讀，各算各的，然後只比少數幾個 scalar。
    補洞的方向不是比更多 scalar，是**直接鎖參數本身**。

    :param workbook_params: {名稱: [值...]} 從已驗過的 workbook 讀出來的
    :param code_params: {名稱: [值...]} 程式碼裡的
    :param tolerance: 由呼叫端提供的非負有限數（同 `assert_matches_recomputed`）
    :param required_keys: 必須出現在受檢集合裡的 key。擋「兩邊同時漏掉同一個」。
    """
    if not (isinstance(tolerance, (int, float)) and not isinstance(tolerance, bool)):
        raise ReportRejected(f"{where} 的容差不是數值（{tolerance!r}）")
    if not math.isfinite(tolerance) or tolerance < 0:
        raise ReportRejected(f"{where} 的容差必須是非負有限數（現 {tolerance!r}）")
    if tolerance > MAX_PARAMETER_TOLERANCE:
        raise ReportRejected(
            f"{where} 的容差 {tolerance!r} 超過上限 {MAX_PARAMETER_TOLERANCE!r}。"
            "參數是同一份數字的兩次讀取，差異應為 0；這麼寬的門檻不是檢查。"
        )

    # 空 inventory 拒發（Codex review R11）：`{}` 對 `{}` 原本會通過。
    # 「兩邊一樣」在兩邊都是空的時候是 vacuous——把要比的東西整段刪掉，
    # 這個檢查就變成恆真。實證的攻擊是從 `_PARAM_ROW_OFFSET` 同時拿掉三個參數。
    if not workbook_params or not code_params:
        raise ReportRejected(
            f"{where} 的 inventory 是空的——零比較不是通過。"
            "呼叫端必須另外宣告預期的參數集合，見 `required_keys`。"
        )

    missing = sorted(set(workbook_params) ^ set(code_params))
    if missing:
        raise ReportRejected(
            f"{where} 兩邊的參數集合不同：{missing}。"
            "少一個參數就代表有東西沒被比較過，不能算通過。"
        )

    # 呼叫端宣告的必比清單（Codex review R11）：兩邊同時漏掉同一個 key 時，
    # 對稱差是空的、上面那關過得去。必比清單要從**別的來源**推導才擋得住
    # ——C 的 bridge 是從 `SCENARIOS` 自己推，那份有 workbook 對帳撐著。
    # `required_keys` **必填且要求 exact equality**（Codex review R12）。
    # 上一版預設 None、只驗 subset，於是三條都過：不傳、傳 `()`、
    # 傳 `("a",)` 但兩邊都多一個 `unexpected`。
    # 可選的鎖不是鎖；subset 的鎖擋不住「多出來的沒人管」。
    if not required_keys:
        raise ReportRejected(
            f"{where} 沒有宣告 required_keys——必比清單是必填的。"
            "可省略的鎖等於沒有鎖。"
        )
    expected = set(required_keys)
    actual = set(workbook_params)
    if expected != actual:
        raise ReportRejected(
            f"{where} 的受檢集合與宣告不符："
            f"少了 {sorted(expected - actual)}、多了 {sorted(actual - expected)}。"
            "少＝有東西不再被驗；多＝有東西沒被宣告過就混進來。"
        )

    drift = []
    for name in sorted(workbook_params):
        left, right = list(workbook_params[name]), list(code_params[name])
        if len(left) != len(right):
            drift.append(f"{name}: workbook 有 {len(left)} 個值、code 有 {len(right)} 個")
            continue
        if not left:
            # 空序列＝什麼都沒比到。跟「全部相符」不能給同一個結果。
            drift.append(f"{name}: 空序列，沒有任何值被比較")
            continue
        for index, (a, b) in enumerate(zip(left, right)):
            try:
                a_value = finite(a, f"{where} workbook {name}[{index}]")
                b_value = finite(b, f"{where} code {name}[{index}]")
            except ReportRejected as error:
                drift.append(str(error))
                continue
            scale = min(abs(a_value), abs(b_value))
            if scale != 0 and tolerance >= scale:
                drift.append(
                    f"{name}[{index}]: 容差 {tolerance!r} 不小於被比較的量 {scale!r}"
                    "——這個比較恆真，等於沒有檢查"
                )
            elif abs(a_value - b_value) > tolerance:
                drift.append(f"{name}[{index}]: workbook={a_value!r} != code={b_value!r}")

    if drift:
        raise ReportRejected(
            f"{where} 與 workbook 對不上——兩邊不同源，下游任何數字都談不上被驗證過：\n  "
            + "\n  ".join(drift)
        )
