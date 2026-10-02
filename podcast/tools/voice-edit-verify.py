#!/usr/bin/env python3
"""口吻修訂驗證：確認只動口吻、沒動這四樣東西。

用法: python3 tools/voice-edit-verify.py <原稿> <修訂稿> [--metrics-json]

  --metrics-json  stdout 改印整份 JSON（四項檢查結果 + 口吻指標），不再印人看的報表。
                  **不接輸出檔路徑**：本工具唯讀，一個檔都不寫。

四項硬比較，任一 FAIL 就不准交（exit 1）：
  1) 阿拉伯數字 token 集合完全相同（多一個少一個都算失敗）
  2) 中文數字 token 集合完全相同
  3) 標題結構完全相同
  4) HTML marker（<!-- ... -->）完全相同
另報告口吻指標的前後變化（只是參考值，不參與 PASS／FAIL）。

**PASS 的意思只有「這四項沒動」。** 它不保證公司名沒被換、語意沒被改、
事實沒被寫錯——那四項以外的東西這支工具沒有在看，要人眼複核。
本工具唯讀：只開檔讀，不寫任何檔（含 --metrics-json，JSON 走 stdout）。
稿一律以 UTF-8 strict 讀取，解碼失敗直接 exit 2，不靜默丟棄位元組。
"""
import collections
import json
import os
import re
import sys

# 中文數字核心字。兩個以上連在一起才算數字串（一二三…／三千萬／二點一七）。
CN_CORE = '零一二三四五六七八九十百千萬億兆點○兩'
# 單一中文數字 + 這些量詞才算數字。不放「天／次／個／段」——「一天到晚」「再一次」
# 「這一段」都是口吻用字，改掉不該判 FAIL。取捨見 python-review.md。
CN_UNIT = '成倍趴％%元塊股張檔年月日季度'
CN_SINGLE = '零一二三四五六七八九十兩'
RE_AR = re.compile(r'\d+(?:[.,]\d+)*')
RE_CN_RUN = re.compile(f'[{CN_CORE}]{{2,}}')
RE_CN_UNIT = re.compile(f'[{CN_SINGLE}][{CN_UNIT}]')


def rd(p):
    """UTF-8 strict。errors='ignore' 會把壞位元組靜默丟掉，兩份不同的壞檔可能
    因此變成同一串字而印 PASS —— 完整性工具不能用這種讀法。"""
    try:
        with open(p, encoding='utf-8') as f:
            return f.read()
    except OSError as e:
        die(f'讀不到檔 {p}: {e.strerror}')
    except UnicodeDecodeError as e:
        die(f'{p} 不是合法 UTF-8（byte {e.start} 起）：{e.reason}\n'
            '這四項比較建立在文字上，解碼失敗不能當成「沒差異」，請先修檔案編碼。')


def die(msg, code=2):
    print(msg, file=sys.stderr)
    raise SystemExit(code)


def strip(t):
    return re.sub(r'<!--.*?-->', '', t, flags=re.S)


def nums(t):
    """阿拉伯數字 + 中文數字串，兩種都抓"""
    s = strip(t)
    a = RE_AR.findall(s)
    runs = RE_CN_RUN.findall(s)
    # 單字中文數字只有貼著量詞才算（一成／二倍／三元），避免把「一起」「十分」當數字。
    # 先把已成串的挖掉，「二十元」才不會同時算出「二十」與「十元」。
    singles = RE_CN_UNIT.findall(RE_CN_RUN.sub('\x00', s))
    return collections.Counter(a), collections.Counter(runs + singles)


def heads(t):
    return [l.strip() for l in t.split('\n') if re.match(r'^#{1,6} ', l.strip())]


def marks(t):
    return sorted(re.findall(r'<!--\s*[^>]*?-->', t))


VOICE = ['我覺得', '其實', '基本上', '說真的', '老實說', '有趣', '開心', '嚇到', '漂亮', '齁', '真的']


def metrics(t):
    s = strip(t)
    h = re.sub(r'[^一-鿿]', '', s)
    k = max(len(h), 1) / 10000
    return dict(chars=len(h),
                dash=s.count('——') + len(re.findall(r'(?<![-–])—(?!—)', s)),
                bold=len(re.findall(r'\*\*', s)) // 2,
                neg=len(re.findall(r'不是[^，。]{1,14}，?[而]?是', s)),
                voice=sum(s.count(w) for w in VOICE), k=k)


def main(argv):
    args = list(argv)
    as_json = '--metrics-json' in args
    args = [a for a in args if a != '--metrics-json']
    unknown = [a for a in args if a.startswith('--')]
    if unknown:
        die(f'不認得的參數: {" ".join(unknown)}\n\n{__doc__}')
    if len(args) != 2:
        # 舊寫法是 `--metrics-json <out.json>`，那個輸出路徑現在會落成第三個位置參數。
        # 明講改了什麼，不要讓人對著「收到 3 個」猜。
        hint = ('\n（--metrics-json 已不接輸出檔路徑：JSON 直接印在 stdout，本工具不寫檔。）'
                if as_json else '')
        die(f'用法錯誤：要給兩個檔（原稿 修訂稿），收到 {len(args)} 個{hint}\n\n{__doc__}')
    pa, pb = args
    A, B = rd(pa), rd(pb)

    ok = [True]
    checks = []

    def chk(name, a, b):
        if a == b:
            checks.append(dict(name=name, passed=True, missing=[], extra=[]))
            return
        ok[0] = False
        if isinstance(a, collections.Counter):
            miss, extra = (a - b).items(), (b - a).items()
        else:
            sa, sb = set(map(str, a)), set(map(str, b))
            miss = [(x, 1) for x in sorted(sa - sb)]
            extra = [(x, 1) for x in sorted(sb - sa)]
        checks.append(dict(name=name,
                           passed=False,
                           missing=[dict(value=str(v), count=c) for v, c in miss],
                           extra=[dict(value=str(v), count=c) for v, c in extra]))

    na, ca = nums(A)
    nb, cb = nums(B)
    chk('阿拉伯數字集合', na, nb)
    chk('中文數字集合', ca, cb)
    chk('標題結構', heads(A), heads(B))
    chk('event-review marker', marks(A), marks(B))

    ma, mb = metrics(A), metrics(B)

    if as_json:
        # stdout 整份 JSON，不混人看的報表；退出碼與人看模式完全相同。
        print(json.dumps(dict(
            schema='voice-edit-metrics/2',
            voice_words=VOICE,
            algorithm=dict(
                han_class='[一-鿿]',
                comment_strip=r'<!--.*?-->',
                dash='count("——") + regex (?<![-–])—(?!—)',
                bold='count(r"\\*\\*") // 2',
                neg=r'不是[^，。]{1,14}，?[而]?是',
                voice='sum of substring counts of voice_words',
                per_10k='voice / (max(han_chars,1)/10000)',
            ),
            files=[dict(role=role, path=os.path.abspath(p), **m,
                        voice_per_10k=m['voice'] / m['k'])
                   for role, p, m in (('original', pa, ma), ('revised', pb, mb))],
            checks=checks,
            hard_checks_pass=ok[0],
        ), ensure_ascii=False, indent=2))
        return 0 if ok[0] else 1

    print('=== 事實不變檢查（只看這四項）===')
    for c in checks:
        print(f'  {"PASS" if c["passed"] else "FAIL"}  {c["name"]}')
        for label, items in (('修訂稿少了', c['missing']), ('修訂稿多了', c['extra'])):
            if items:
                shown = {i['value']: i['count'] for i in items[:8]}
                print(f'        {label}: {shown}')

    print('\n=== 口吻指標變化（參考值，不影響 PASS／FAIL）===')
    print(f"{'':10s}{'原稿':>10}{'修訂':>10}")
    for k, lab in (('dash', '破折號'), ('bold', '粗體'), ('neg', '否定式'), ('voice', '口吻層')):
        print(f'{lab:10s}{ma[k]:>10}{mb[k]:>10}')
    print(f"{'口吻/萬':10s}{ma['voice'] / ma['k']:>10.1f}{mb['voice'] / mb['k']:>10.1f}   （他逐字稿 107–140）")
    print(f"{'中文字數':10s}{ma['chars']:>10,}{mb['chars']:>10,}")

    print('\n總結：' + ('PASS — 四項硬比較都相同。**不代表公司名／語意／事實沒被動到**，那四項以外要人眼複核。'
                       if ok[0] else 'FAIL，上面標 FAIL 的那項被動到了，不准交'))
    return 0 if ok[0] else 1


if __name__ == '__main__':
    raise SystemExit(main(sys.argv[1:]))
