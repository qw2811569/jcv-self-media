#!/usr/bin/env python3
"""稿 vs 實錄 落差報告（唯讀，不改任何檔案）

用法:
  python3 tools/script-vs-delivery.py 49                  指定集號
  python3 tools/script-vs-delivery.py ep49                epNN 寫法也收
  python3 tools/script-vs-delivery.py --latest-before 55  自動挑 EP55 之前最近一集「稿與逐字稿都有」的
  --all               第 2/3 段印完整清單（預設各 20 段）
  --podcast-dir DIR   指定 podcast 根；預設取本檔所在 tools/ 的上一層，不看 cwd
  --json              改印 JSON（給測試與下游工具）

報告五件事（全部是**候選**，不是判定）：
  1) 開場是生活話題還是直接進盤        → 餵裁決 #31
  2) 稿上寫了、實錄比對不到的段落      → 他跳過的候選
  3) 實錄有、稿上沒有的段落            → 他自己加的候選（價值最高）
  4) 稿內數字在實錄對不上的            → 唸錯／唸漏候選
  5) 稿有、他換句話說的段落            → 用字候選（稿子像不像他講的）

⚠ 低覆蓋率 ≠ 他拒唸。同一件事他換句話講、ASR 誤字（實測 撿便宜→減便宜、尾盤→違反）、
  稿寫阿拉伯數字他唸中文數字，三種都會落進第 2 與第 4 段。一律人眼複核，
  引用原句回 Notion 版。比對用 4-gram 覆蓋率，門檻按當集分佈自動抓，不是固定值。
"""
import json
import os
import re
import sys

TOOLS_DIR = os.path.dirname(os.path.abspath(__file__))
DEFAULT_PODCAST_DIR = os.path.dirname(TOOLS_DIR)
FULL_COVER = 1.0
# 第 5 項「換句話說」的覆蓋率上界。低於當集 skipped 門檻＝他沒講（第 2 項）；
# 達到 REWORD_HI 以上＝照稿唸，沒有用字訊號。中間那一段才是「意思到了、詞不一樣」。
REWORD_HI = 0.9
# 當集下四分位有時是 0（他大量跳段時），那會讓「換句話說」那一帶從零起算，
# 把其實沒講的句子掃進來。實測 EP45/54/56 門檻＝0%，cover<15% 那批的配對品質
# 中位只有 0.04–0.06＝雜訊；EP55 門檻 17% 則乾淨。故另設絕對下界。
REWORD_LO = 0.15
# 配對品質下界：稿句與最接近實錄句的 4-gram 重疊率。低於此值代表沒配到同一件事，
# 寧可不報，也不要給一組看起來成對、其實無關的句子。
MATCH_MIN = 0.10


def strip(t):
    t = re.sub(r'\\?\[\d{1,2}:\d{2}(\.\d+)?\\?\]', '', t)
    t = re.sub(r'〔[^〕]*〕', '', t)
    t = re.sub(r'~~[^~]*~~', '', t)
    t = re.sub(r'<!--.*?-->', '', t, flags=re.S)
    t = re.sub(r'^\s*奎叔[:：]', '', t, flags=re.M)
    return t


def han(t):
    return re.sub(r'[^\u4e00-\u9fff]', '', strip(t))


def body(t):
    """砍掉逐字稿檔頭，從**最早出現**的那句招呼語開始。

    不能照詞表順序找：逐字稿若先出現「各位好」、後面才有「大家好」，
    依序比對會停在較後面的「大家好」，把前面整段實錄靜默截掉。
    """
    hits = [i for i in (t.find(k) for k in ('大家好', '各位好', '哈囉')) if i >= 0]
    return t[min(hits):] if hits else t


def _hard_chunk(seg, chunk):
    """逗號都沒有的長串兜底：依 Han 字數切到約 chunk，字元原樣保留、原序不變。
    不會切斷連續數字/英文 run：切點只可能落在剛把 count 加到 chunk 的那個字元之後，
    而 count 只在 Han 字（'一'<=ch<='鿿'）時遞增，ASCII/數字字元完全不影響 count，
    所以切點永遠緊跟在一個 Han 字之後、不可能落在 ASCII run 中間——不需要另外偵測
    並延伸 run（那樣的檢查永遠不會成立，是無用機制）。"""
    out, buf, count = [], '', 0
    for ch in seg:
        buf += ch
        if '一' <= ch <= '鿿':
            count += 1
        if count >= chunk:
            out.append(buf)
            buf, count = '', 0
    if buf:
        out.append(buf)
    return out


def _expand_oversized(seg, chunk):
    """單一 piece 遠超 chunk（ASR 整篇零句號零換行）時先切開，
    避免它繞過下面的 buf 累積、被當成一整段直接吐出（原缺陷：6000 字只切 1 段）。
    先試逗號等次要標點，逗號也沒有才落到 _hard_chunk 的字數硬上界。"""
    if len(han(seg)) <= chunk * 2:
        return [seg]
    sub = [x for x in re.split(r'(?<=[，,、；;])', seg) if x.strip()]
    if len(sub) <= 1:
        return _hard_chunk(seg, chunk)
    out = []
    for x in sub:
        out.extend(_expand_oversized(x, chunk))
    return out


def paras(t, minlen=12, chunk=40):
    """切句，對 ASR 的三種排版都要穩：
    (a) 正常標點；(b) 全篇只有逗號、零句號（實測 EP45 6,789 字僅 1 個終止符、EP52 為 0）；
    (c) 一行一短語、每行不足 minlen（實測 EP52 1,130 行只切出 13 句）。
    作法：先切換行與終止符，再把過短的相鄰片段併成約 chunk 字的段，避免整篇被當成一句或被濾光。
    過長的單一 piece（連逗號都沒有）另由 _expand_oversized 先切開再進同一套 buf 邏輯；
    收尾若還剩不足 minlen 的 buf，併進最後一段而非丟棄（避免尾字被吃掉）。
    結構上界：每個輸出段的 Han 字數保證 <= chunk*2，不是經驗上沒踩到而已——
    buf 只會經由「本來就 <= chunk*2 的單一 piece」或「合併後仍 <= chunk*2 的合併」變大，
    合併會超界就先把現有 buf 原樣吐出（即使不足 minlen 也不丟字），再用新 piece 起新 buf；
    收尾合併進 out[-1] 前也做同一個上界檢查，超界就讓短尾自成一段而不是硬併。
    chunk 是呼叫端寫死的常數（目前恆為 40），不是外部輸入，故不對 chunk<=0 加防呆；
    _hard_chunk 對任意 chunk>=1 每輪至少前進一個字元，不會死循環。"""
    pieces = []
    for ln in strip(t).split('\n'):
        s = ln.strip()
        if not s or s.startswith(('#', '>', '|', '---', '!')):
            continue
        for seg in re.split(r'(?<=[。！？!?])', s):
            seg = seg.strip()
            if seg:
                pieces.extend(_expand_oversized(seg, chunk))
    bound = chunk * 2
    out, buf = [], ''
    for seg in pieces:
        if len(han(seg)) >= minlen and not buf:
            out.append(seg)
            continue
        if buf and len(han(buf)) + len(han(seg)) > bound:
            out.append(buf)
            buf = seg
        else:
            buf = (buf + ' ' + seg).strip() if buf else seg
        if len(han(buf)) >= chunk:
            out.append(buf)
            buf = ''
    if buf:
        if out and len(han(buf)) < minlen and len(han(out[-1])) + len(han(buf)) <= bound:
            out[-1] = out[-1] + ' ' + buf
        else:
            out.append(buf)
    return out


def grams(h, n=4, step=2):
    return [h[i:i + n] for i in range(0, max(len(h) - n + 1, 1), step)]


def cover(p, pool):
    g = grams(han(p))
    return (sum(1 for x in g if x in pool) / len(g)) if g else FULL_COVER


def quartile(rows):
    """當集覆蓋率分佈的下四分位（rows 已升冪）"""
    v = [r for r, _ in rows]
    return v[len(v) // 4] if v else 0


def candidates(rows):
    """低覆蓋率候選。

    完全對上（覆蓋率 == 1.0）的段落一律不算候選——同文比同文時下四分位本身就是
    1.0，舊版的 `<= thr` 會把整份稿報成全段遺漏。
    """
    scored = [r for r in rows if r[0] < FULL_COVER]
    if not scored:
        return []
    t = quartile(rows)
    return [r for r in scored if r[0] <= t]


def reword_pairs(script_rows, spoken_paras, thr):
    """稿子寫了、他也講了，但換了自己的說法。

    第 2 項是「他沒講」，第 3 項是「稿子沒寫」，兩者之間還有一段：意思傳達到了，
    用字被他換掉。那一段才是稿子用字像不像他的直接證據，舊版把它併進「有唸到」丟掉。
    回傳 (覆蓋率, 稿句, 最接近的實錄句)，覆蓋率升冪——越低代表他改寫得越多。
    """
    pool = [(q, set(grams(han(q)))) for q in spoken_paras]
    out = []
    floor = max(thr, REWORD_LO)
    for r, p in script_rows:
        if not (floor < r < REWORD_HI):
            continue
        pg = grams(han(p))
        if not pg:
            continue
        best, match = 0.0, None
        for q, qg in pool:
            hit = sum(1 for x in pg if x in qg) / len(pg)
            if hit > best:
                best, match = hit, q
        if match is not None and best >= MATCH_MIN:
            out.append((r, p, match))
    out.sort(key=lambda x: x[0])
    return out


# ---------- 集號解析 ----------

def parse_ep(raw):
    m = re.fullmatch(r'(?:ep)?(\d+)', str(raw).strip(), flags=re.I)
    if not m:
        return None
    return int(m.group(1))


def script_path(podcast_dir, n):
    """稿源：draft.md 優先，cowork/staged/broadcast-script.md fallback"""
    for rel in (f'ep{n}/draft.md', f'ep{n}/cowork/staged/broadcast-script.md'):
        p = os.path.join(podcast_dir, rel)
        if os.path.exists(p):
            return rel, p
    return None, None


def transcript_path(podcast_dir, n):
    rel = f'ep{n}/ep{n}-逐字稿.md'
    p = os.path.join(podcast_dir, rel)
    return (rel, p) if os.path.exists(p) else (None, None)


def known_episodes(podcast_dir):
    out = []
    try:
        entries = os.listdir(podcast_dir)
    except OSError:
        return out
    for name in entries:
        m = re.fullmatch(r'ep(\d+)', name)
        if m and os.path.isdir(os.path.join(podcast_dir, name)):
            out.append(int(m.group(1)))
    return sorted(out)


def survey(podcast_dir, n):
    srel, spath = script_path(podcast_dir, n)
    trel, tpath = transcript_path(podcast_dir, n)
    missing = []
    if not srel:
        missing.append('稿（draft.md／cowork/staged/broadcast-script.md 都沒有）')
    if not trel:
        missing.append(f'逐字稿（ep{n}/ep{n}-逐字稿.md）')
    return dict(ep=n, script_rel=srel, script_path=spath,
                transcript_rel=trel, transcript_path=tpath,
                comparable=not missing, missing=missing)


def pick_latest_before(podcast_dir, before):
    """挑 before 之前最近一集「稿與逐字稿都有」的。不是機械地 before-1。"""
    checked = []
    for n in sorted((e for e in known_episodes(podcast_dir) if e < before), reverse=True):
        s = survey(podcast_dir, n)
        checked.append(s)
        if s['comparable']:
            return s, checked
    return None, checked


# ---------- 報告 ----------

def report(label, items, cap):
    print(f'\n--- {label}：{len(items)} 段 ---')
    for r, p in items[:cap]:
        print(f'  [{r:.0%}] {p[:76]}')
    if len(items) > cap:
        print(f'  …另 {len(items) - cap} 段（完整清單見 --all）')


MK = ['指數', '加權', '櫃買', '收盤', '法人', '外資', '投信', '成交', '漲', '跌']
LF = ['禮拜', '錄', '麥克風', '見面會', '天氣', '下雨', '朋友', '社團', '健身', '心情', '壓力', '最近']


def opening(head):
    mk = sum(head.count(w) for w in MK)
    lf = sum(head.count(w) for w in LF)
    if mk == 0 and lf == 0:
        verdict = '無法判定'
        why = '前 400 字盤面詞與生活詞都是 0，沒有證據可判，不當成直接進盤'
    elif mk == lf:
        verdict = '無法判定'
        why = f'盤面詞與生活詞同為 {mk}，平手不判'
    elif lf > mk:
        verdict, why = '生活開場', ''
    else:
        verdict, why = '直接進盤', ''
    return mk, lf, verdict, why


def die(msg, code=1):
    print(msg, file=sys.stderr)
    raise SystemExit(code)


def read_text(path):
    """UTF-8 strict。解碼失敗 exit 2，訊息可讀、不吐 traceback。"""
    try:
        with open(path, encoding='utf-8') as f:
            return f.read()
    except UnicodeDecodeError as e:
        die(f'{path} 不是合法 UTF-8（byte {e.start} 起）：{e.reason}\n'
            '落差報告建立在文字比對上，丟棄壞位元組會讓報告本身不可信，請先修檔案編碼。', 2)


def main(argv):
    args = list(argv)
    show_all = '--all' in args
    as_json = '--json' in args
    args = [a for a in args if a not in ('--all', '--json')]

    def take(flag):
        if flag in args:
            i = args.index(flag)
            if i + 1 >= len(args):
                die(f'用法錯誤：{flag} 後面要接值\n\n{__doc__}', 2)
            v = args[i + 1]
            del args[i:i + 2]
            return v
        return None

    podcast_dir = take('--podcast-dir') or DEFAULT_PODCAST_DIR
    latest_before = take('--latest-before')

    if not os.path.isdir(podcast_dir):
        die(f'--podcast-dir 不是目錄: {podcast_dir}', 2)

    rest = [a for a in args if not a.startswith('-')]
    unknown = [a for a in args if a.startswith('-')]
    if unknown:
        die(f'不認得的參數: {" ".join(unknown)}\n\n{__doc__}', 2)

    if latest_before is not None:
        if rest:
            die(f'--latest-before 與集號只能給一個（收到集號 {rest[0]}）', 2)
        before = parse_ep(latest_before)
        if before is None:
            die(f'--latest-before 要給數字或 epNN，收到: {latest_before}', 2)
        chosen, checked = pick_latest_before(podcast_dir, before)
        if not chosen:
            lines = [f'缺件：EP{before} 之前找不到「稿與逐字稿都有」的集數，無法比對。',
                     '缺件只記進本集 review，不阻擋寫稿。',
                     f'已檢查（{podcast_dir}）：']
            lines += [f'  ep{c["ep"]}: 缺 {"、".join(c["missing"])}' for c in checked[:10]] or ['  （沒有任何 ep* 目錄）']
            die('\n'.join(lines), 1)
        picked_from = f'--latest-before {before}'
        skipped = [c for c in checked if not c['comparable']]
    else:
        if len(rest) != 1:
            die(f'用法錯誤：要給一個集號，或用 --latest-before\n\n{__doc__}', 2)
        n = parse_ep(rest[0])
        if n is None:
            die(f'集號要是數字或 epNN，收到: {rest[0]}\n\n{__doc__}', 2)
        chosen = survey(podcast_dir, n)
        if not chosen['comparable']:
            die(f'缺檔 ep{n}: 缺 {"、".join(chosen["missing"])}\n'
                f'（podcast 根 = {podcast_dir}；缺件只記進本集 review，不阻擋寫稿）', 1)
        picked_from = '指定集號'
        skipped = []

    n = chosen['ep']
    # UTF-8 strict：errors='ignore' 會把壞位元組靜默丟掉，落差報告就建在一份
    # 被偷改過的文字上。解碼失敗是資料問題（exit 2），不是缺件（exit 1）。
    try:
        D = read_text(chosen['script_path'])
        S = body(read_text(chosen['transcript_path']))
    except OSError as e:
        die(f'讀不到檔: {e}', 1)

    Dh, Sh = han(D), han(S)
    Dpool, Spool = set(grams(Dh, 4, 1)), set(grams(Sh, 4, 1))

    dc = sorted(((cover(p, Spool), p) for p in paras(D)), key=lambda x: x[0])
    sc = sorted(((cover(p, Dpool), p) for p in paras(S)), key=lambda x: x[0])
    skipped_cands = candidates(dc)
    added_cands = candidates(sc)
    reword_cands = reword_pairs(dc, paras(S), quartile(dc))

    mk, lf, verdict, why = opening(Sh[:400])

    dn = set(re.findall(r'\d+(?:[.,]\d+)*', strip(D)))
    sn = set(re.findall(r'\d+(?:[.,]\d+)*', strip(S)))
    miss = sorted(dn - sn, key=lambda x: -len(x))

    if as_json:
        print(json.dumps(dict(
            schema='script-vs-delivery/1', episode=n, picked_from=picked_from,
            podcast_dir=podcast_dir, script=chosen['script_rel'], transcript=chosen['transcript_rel'],
            skipped_episodes=[dict(ep=c['ep'], missing=c['missing']) for c in skipped],
            script_han_chars=len(Dh), transcript_han_chars=len(Sh),
            opening=dict(market_hits=mk, life_hits=lf, verdict=verdict, note=why),
            skipped_candidates=[dict(cover=r, text=p) for r, p in skipped_cands],
            added_candidates=[dict(cover=r, text=p) for r, p in added_cands],
            numbers=dict(in_script=len(dn), unmatched=miss),
            reword_candidates=[dict(cover=r, script=p, spoken=q) for r, p, q in reword_cands],
        ), ensure_ascii=False))
        return 0

    print(f'=== EP{n} 稿 vs 實錄 ===')
    print(f'比對集號 EP{n}（{picked_from}）  稿源 {chosen["script_rel"]}  實錄 {chosen["transcript_rel"]}')
    for c in skipped:
        print(f'  ↑ 跳過 ep{c["ep"]}：缺 {"、".join(c["missing"])}')
    print(f'稿 {len(Dh):,} 字 / 實錄 {len(Sh):,} 字 → 實錄是稿的 {len(Sh) / max(len(Dh), 1):.0%}')

    print('\n--- 1) 開場（前 400 字）---')
    print(f'  盤面詞 {mk} / 生活詞 {lf} → {verdict}' + (f'（{why}）' if why else ''))
    print(f'  {Sh[:100]}…')

    cap = 999 if show_all else 20
    report('2) 稿上有、實錄比對不到（他跳過的候選，非拒唸判定）', skipped_cands, cap)
    report('3) 實錄有、稿上沒有（他自己加的候選 — 最該學的）', added_cands, cap)

    print(f'\n--- 4) 稿內數字 {len(dn)} 個，實錄對不上 {len(miss)} 個（候選，非唸錯判定）---')
    print('  ' + ('  '.join(miss[:30]) if miss else '（全數對上）'))
    print('  ⚠ 稿寫「1397」他唸「一千三百九十七」也會落進這裡，不等於他唸錯。')

    print(f'\n--- 5) 稿有、他換句話說（用字訊號）：{len(reword_cands)} 段 ---')
    for r, p, q in reword_cands[:cap]:
        print(f'  [{r:.0%}] 稿：{p[:68]}')
        print(f'        錄：{q[:68]}')
    if len(reword_cands) > cap:
        print(f'  …另 {len(reword_cands) - cap} 段（完整清單見 --all）')
    print('  ⚠ ASR 誤字與中文／阿拉伯數字轉寫也會落進這裡，一律人眼複核。')
    print('  ⚠ 這是用字候選，不是判定；要改稿用字看「錄」那一行怎麼講。')
    print(f'  ⚠ 「錄」只取最接近的**一句**；稿句較長時他的講法可能橫跨數句，以原逐字稿為準。')
    return 0


if __name__ == '__main__':
    raise SystemExit(main(sys.argv[1:]))
