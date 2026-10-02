#!/usr/bin/env python3
"""詞庫歸屬：同一集的稿與逐字稿成對比，分出「他自己要講的」與「稿子逼他唸的」。

用法:
  python3 tools/voice-lexicon-attribution.py
  --podcast-dir DIR   指定 podcast 根；預設取本檔所在 tools/ 的上一層，不看 cwd
  --include-staged    把只有 cowork/staged/broadcast-script.md（沒有 draft.md）的集也納入語料
                      （預設不納入，好讓語料與 voice-lexicon-奎叔.md 的 15 組成對集對得起來）
  --json              改印 JSON

四個計數（全部是集數，不是次數）：
  稿錄皆有 b：稿寫了、錄音也講了
  自發   s：錄音講了、**當集稿沒寫**
  拒唸   j：稿寫了、**當集錄音沒講**
  錄音總次 n：全語料錄音出現次數

判定（順序即優先序）：
  兩邊都無      b+s+j == 0
  ☠ 拒唸        n == 0 且稿寫過 —— 全語料錄音一次都沒出現
  ★純自發       n > 0 且稿**從來沒寫過**（b == 0 且 j == 0）
  偏他的        n > 0、自發集數 > 稿錄皆有集數，但稿也寫過
  混合          n > 0、有自發但自發不多於稿錄皆有
  無法歸屬      n > 0 但自發 0 集 —— 他講過，每次稿都先寫了

⚠ 這張表是**歸屬證據**，不是使用許可。本人已明訂可用的詞（老實說／坦白講）
  不因判定欄位而被推翻。ASR 有誤字，集數可信、逐字引用回 Notion 版核對。
⚠ 語料一律 UTF-8 strict 讀取；任何一份稿或逐字稿解碼失敗即 exit 2，不靜默略過。
"""
import glob
import json
import os
import re
import sys

TOOLS_DIR = os.path.dirname(os.path.abspath(__file__))
DEFAULT_PODCAST_DIR = os.path.dirname(TOOLS_DIR)

# 本人已明訂可用，判定欄位不得當成禁用依據
RULED_USABLE = {'老實說', '坦白講'}

GROUPS = {
    '語氣骨架': ['我覺得', '其實', '基本上', '真的', '沒辦法', '我相信', '講一下', '看一下', '老實說', '坦白講', '說真的', '齁'],
    '反應': ['有趣', '漂亮', '開心', '嚇到', '慘', '猛', '扯', '誇張', '痛苦', '舒服', '難看'],
    '籌碼盤勢': ['分點', '主力', '出貨', '表態', '發動', '下車', '埋伏', '惜售', '偷偷收貨', '量縮反彈', '枯竭', '人道走廊', '隔日沖', '對做', '箱形整理'],
    '估值財報': ['毛利率', '本益比', '業外', '歸母淨利', '基期', '除息', '法說', '財報'],
}
FIXED = ['各位好', '大家好', '非投資建議', '不報明牌', '觀念分享', '用散戶視角', '與大戶座談', '韭菜之力', '買進就漲停', '我手上']


def han(t):
    t = re.sub(r'\\?\[\d{1,2}:\d{2}(\.\d+)?\\?\]', '', t)
    t = re.sub(r'〔[^〕]*〕', '', t)
    t = re.sub(r'~~[^~]*~~', '', t)
    t = re.sub(r'<!--.*?-->', '', t, flags=re.S)
    t = re.sub(r'^\s*[#>|].*$', '', t, flags=re.M)
    return t


def read(p):
    """UTF-8 strict。errors='ignore' 會靜默丟掉壞位元組，歸屬統計就建在一份
    被偷改過的語料上，而那份表是拿來裁「他拒唸」的證據。"""
    try:
        with open(p, encoding='utf-8') as f:
            return han(f.read())
    except UnicodeDecodeError as e:
        die(f'{p} 不是合法 UTF-8（byte {e.start} 起）：{e.reason}\n'
            '語料解碼失敗不能靜默略過，否則詞頻是錯的，請先修檔案編碼。')
    except OSError as e:
        die(f'讀不到語料 {p}: {e.strerror}')


def die(msg, code=2):
    print(msg, file=sys.stderr)
    raise SystemExit(code)


def build_corpus(podcast_dir, include_staged=False):
    """回傳 (成對集清單, 被排除的集與原因)。成對 = 該集有稿、也有逐字稿。"""
    pairs, excluded = [], []
    eps = sorted((int(m.group(1)) for m in
                  (re.fullmatch(r'ep(\d+)', os.path.basename(p))
                   for p in glob.glob(os.path.join(podcast_dir, 'ep*')))
                  if m))
    for e in eps:
        draft = os.path.join(podcast_dir, f'ep{e}/draft.md')
        staged = os.path.join(podcast_dir, f'ep{e}/cowork/staged/broadcast-script.md')
        tx = os.path.join(podcast_dir, f'ep{e}/ep{e}-逐字稿.md')
        if os.path.exists(draft):
            script, kind = draft, 'draft.md'
        elif include_staged and os.path.exists(staged):
            script, kind = staged, 'cowork/staged/broadcast-script.md'
        else:
            excluded.append((e, '無 draft.md' + ('' if include_staged else '（staged 需 --include-staged）')))
            continue
        if not os.path.exists(tx):
            excluded.append((e, '無逐字稿'))
            continue
        pairs.append(dict(ep=e, script=script, script_kind=kind, transcript=tx))
    return pairs, excluded


def classify(b, s, j, n):
    if b + s + j == 0:
        return '兩邊都無'
    if n == 0:
        return '☠ 他拒唸'
    if s > 0 and b == 0 and j == 0:
        return '★純自發'
    if s > b:
        return '偏他的'
    if s > 0:
        return '混合'
    return '無法歸屬'


def tally(word, pairs, D, S):
    eps = [p['ep'] for p in pairs]
    in_script = [e for e in eps if word in D[e]]
    in_spoken = [e for e in eps if word in S[e]]
    both = [e for e in in_script if e in in_spoken]
    rejected = [e for e in in_script if e not in in_spoken]
    spontaneous = [e for e in in_spoken if e not in in_script]
    spoken_n = sum(S[e].count(word) for e in eps)
    return dict(word=word, both=both, spontaneous=spontaneous, rejected=rejected,
                spoken_total=spoken_n,
                verdict=classify(len(both), len(spontaneous), len(rejected), spoken_n),
                ruled_usable=word in RULED_USABLE)


def eps_str(nums, cap=6):
    if not nums:
        return '—'
    head = ','.join(f'ep{e}' for e in nums[:cap])
    return head + (f'…+{len(nums) - cap}' if len(nums) > cap else '')


def main(argv):
    args = list(argv)
    as_json = '--json' in args
    include_staged = '--include-staged' in args
    args = [a for a in args if a not in ('--json', '--include-staged')]
    podcast_dir = DEFAULT_PODCAST_DIR
    if '--podcast-dir' in args:
        i = args.index('--podcast-dir')
        if i + 1 >= len(args):
            die(f'用法錯誤：--podcast-dir 後面要接目錄\n\n{__doc__}')
        podcast_dir = args[i + 1]
        del args[i:i + 2]
    if args:
        die(f'不認得的參數: {" ".join(args)}\n\n{__doc__}')
    if not os.path.isdir(podcast_dir):
        die(f'--podcast-dir 不是目錄: {podcast_dir}')

    pairs, excluded = build_corpus(podcast_dir, include_staged)
    if not pairs:
        die('語料 0 組成對集（每集要同時有稿與 ep<N>-逐字稿.md）。\n'
            '沒有成對集就**沒有任何歸屬證據**，不輸出判定表。\n'
            f'podcast 根 = {podcast_dir}\n'
            + ('已檢查：' + '；'.join(f'ep{e} {why}' for e, why in excluded[:10]) if excluded
               else '該目錄下沒有任何 ep* 目錄。'), 2)

    D = {p['ep']: read(p['script']) for p in pairs}
    S = {p['ep']: read(p['transcript']) for p in pairs}

    groups = {g: [tally(w, pairs, D, S) for w in ws] for g, ws in GROUPS.items()}
    fixed = [tally(w, pairs, D, S) for w in FIXED]

    if as_json:
        print(json.dumps(dict(
            schema='voice-lexicon-attribution/2',
            podcast_dir=podcast_dir,
            corpus=dict(paired=len(pairs),
                        episodes=[p['ep'] for p in pairs],
                        sources={f'ep{p["ep"]}': p['script_kind'] for p in pairs},
                        excluded=[dict(ep=e, reason=why) for e, why in excluded]),
            groups=groups, fixed_phrases=fixed,
        ), ensure_ascii=False))
        return 0

    print(f'語料：{len(pairs)} 組成對集 — ' + ', '.join(f'ep{p["ep"]}' for p in pairs))
    kinds = sorted({p['script_kind'] for p in pairs})
    print(f'稿源：{"、".join(kinds)}')
    if excluded:
        print(f'不進語料 {len(excluded)} 集：' + '；'.join(f'ep{e}（{why}）' for e, why in excluded))

    def row(r):
        b, s, j = len(r['both']), len(r['spontaneous']), len(r['rejected'])
        note = r['verdict'] + ('  ⟨本人裁示：可用⟩' if r['ruled_usable'] else '')
        print(f"{r['word']:12s}{b:>9}{s:>6}{j:>6}{r['spoken_total']:>9}  {note}")
        print(f"{'':12s}自發 {eps_str(r['spontaneous'])} ／ 拒唸 {eps_str(r['rejected'])}")

    for g, rows in groups.items():
        print(f'\n### {g}')
        print(f"{'詞':12s}{'稿錄皆有':>9}{'自發':>6}{'拒唸':>6}{'錄音總次':>9}  判定")
        for r in rows:
            row(r)

    print('\n### 固定套語（稿 vs 實錄）')
    print(f"{'詞':12s}{'稿錄皆有':>9}{'自發':>6}{'拒唸':>6}{'錄音總次':>9}  判定")
    for r in fixed:
        row(r)

    print('\n註：判定欄是歸屬證據，不是使用許可。「☠ 他拒唸」只在錄音總次 = 0 時給，'
          '錄音講過的詞不會被標成拒唸。ASR 有誤字，逐字引用回 Notion 版核對。')
    return 0


if __name__ == '__main__':
    raise SystemExit(main(sys.argv[1:]))
