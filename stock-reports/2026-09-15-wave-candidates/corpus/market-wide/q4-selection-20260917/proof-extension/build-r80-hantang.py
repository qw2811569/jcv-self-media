"""Build r80-hantang-model.json from the R79 research model and its frozen raw files.

Re-runnable: every input is hashed into the output, every derived number is
asserted against the research model it came from.  This producer never invents a
number -- it reprices a frozen model and refuses to run if the inputs moved.

Inputs (repo-relative, none of them live in .tmp/):
  docs/self-media/lecture/新手投資講座/完整備課網站驗收/2026-09-20-R79/research/hantang/02-hantang-model.json
  docs/self-media/lecture/新手投資講座/完整備課網站驗收/2026-09-20-R79/research/hantang/raw/*   (official filings / exchange data)
  docs/self-media/stock-reports/2026-09-15-wave-candidates/corpus/market-wide/pipeline/direction-score-inputs.json
"""
from pathlib import Path
from decimal import Decimal as D
import datetime
import hashlib
import json
import os
import subprocess
import sys

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[7]
assert (REPO / 'docs' / 'self-media').is_dir(), 'REPO root resolved wrong: ' + str(REPO)
RESEARCH = REPO / 'docs/self-media/lecture/新手投資講座/完整備課網站驗收/2026-09-20-R79/research/hantang'
CANONICAL = REPO / 'docs/self-media/stock-reports/2026-09-15-wave-candidates/corpus/market-wide/pipeline/direction-score-inputs.json'
OUT = HERE / 'r80-hantang-model.json'
STORY_MD = HERE / 'r80-hantang-story.md'

# R80 integration review: the producer wrote wall-clock UTC into produced_at, so
# re-running it always changed the bytes and downstream SHA pins could never be
# re-verified by re-running.  Two fixes, both opt-in so the already-pinned output
# is not disturbed:
#   SOURCE_DATE_EPOCH=<unix>  -> deterministic produced_at
#   --check                   -> re-derive everything and compare against the
#                                committed JSON ignoring produced_at; writes
#                                nothing, exits 1 on any drift.
CHECK_ONLY = '--check' in sys.argv
_sde = os.environ.get('SOURCE_DATE_EPOCH')
if _sde is not None:
    PRODUCED_AT = datetime.datetime.fromtimestamp(int(_sde), datetime.timezone.utc).isoformat()
else:
    PRODUCED_AT = datetime.datetime.now(datetime.timezone.utc).isoformat()

INPUTS = {}


def read_bytes(path):
    data = path.read_bytes()
    INPUTS[str(path.relative_to(REPO))] = {'sha256': hashlib.sha256(data).hexdigest(), 'bytes': len(data)}
    return data


def read_json(path):
    return json.loads(read_bytes(path))


def dated(iso):
    """Dates carry the full year and the weekday, as the rest of this corpus does."""
    return iso + '(' + datetime.date.fromisoformat(iso).strftime('%a') + ')'


model = read_json(RESEARCH / '02-hantang-model.json')
canon = read_json(CANONICAL)
canon_row = next(d for d in canon['directions'] if d['representative']['code'] == '2404')

# majorGaps is *computed* by score-engine.mjs, not stored in the inputs file.
# Derive it by running the engine rather than restating a list by hand: a
# hand-written list stays green when canonical moves, which is the failure this
# whole corpus keeps paying for.  No fallback -- if the engine cannot be run the
# producer stops, because a missing gate that prints a number is worse than none.
ENGINE_DIR = CANONICAL.parent
_js = (
    "import {scoreDirections, topWithTies} from './score-engine.mjs';"
    "import fs from 'fs';"
    "const i=JSON.parse(fs.readFileSync('direction-score-inputs.json','utf8'));"
    "const rows=[...scoreDirections(i)];"
    "const r=rows.find(x=>x.representative.code==='2404');"
    "const el=rows.filter(x=>!x.majorGaps.length&&x.breakdown.valuation>0);"
    "const seats=topWithTies(el,3);"
    "console.log(JSON.stringify({majorGaps:r.majorGaps,total:r.total,breakdown:r.breakdown,"
    "eligible:!r.majorGaps.length&&r.breakdown.valuation>0,"
    "eligibleNow:el.map(x=>x.representative.code+':'+x.total),"
    "seatCutoff:Math.min(...seats.map(x=>x.total)),rubric:i.rubric_version,priceDate:i.price_date}));"
)
try:
    _p = subprocess.run(['node', '--input-type=module', '-e', _js], cwd=ENGINE_DIR,
                        capture_output=True, text=True)
except FileNotFoundError:
    raise SystemExit('node not on PATH; refusing to publish a hand-written majorGaps list. '
                     'majorGaps is computed by score-engine.mjs and must be derived, not restated.')
if _p.returncode != 0:
    raise SystemExit('score-engine run failed; refusing to publish a hand-written majorGaps list.\n' + _p.stderr[-600:])
ENGINE = json.loads(_p.stdout)
INPUTS[str((ENGINE_DIR / 'score-engine.mjs').relative_to(REPO))] = {
    'sha256': hashlib.sha256((ENGINE_DIR / 'score-engine.mjs').read_bytes()).hexdigest(),
    'bytes': (ENGINE_DIR / 'score-engine.mjs').stat().st_size,
}

# Hash every frozen raw file the research model declared, so this producer fails
# loudly if an underlying filing is swapped instead of silently repricing.
for name, meta in sorted(model['source_manifest'].items()):
    p = RESEARCH / 'raw' / name
    if not p.exists():
        raise SystemExit('missing declared raw input: %s' % p)
    got = hashlib.sha256(p.read_bytes()).hexdigest()
    if got != meta['sha256']:
        raise SystemExit('raw input changed since R79: %s\n  declared %s\n  actual   %s' % (name, meta['sha256'], got))
    INPUTS[str(p.relative_to(REPO))] = {'sha256': got, 'bytes': p.stat().st_size}

sc = model['scoring']
PRICE = D(sc['price_0916'])
EPS = D(sc['base_scenario']['eps_full'])
PE = D(sc['multiple'])
TARGET = (EPS * PE).quantize(D('0.01'))
UPSIDE = ((TARGET / PRICE - 1) * 100).quantize(D('0.01'))
SHARES = int(model['share_count']['forward_denominator'])

# Arithmetic gates: the published numbers must be reproducible from the frozen
# model, not merely copied out of it.
assert TARGET == D(sc['target_price']), (TARGET, sc['target_price'])
assert UPSIDE == D(sc['upside_pct']), (UPSIDE, sc['upside_pct'])
assert D(sc['base_scenario']['eps']) == EPS.quantize(D('0.01'))
assert SHARES * 10 == 1_905_866_980, 'shares must stay 實收資本額 ÷ 面額 10'

peers = {k: D(v) for k, v in model['multiple_rule']['peers_0916'].items()}
ordered = sorted(peers.values())
median = ordered[len(ordered) // 2] if len(ordered) % 2 else (ordered[len(ordered) // 2 - 1] + ordered[len(ordered) // 2]) / 2
assert median == PE, (median, PE)
assert '2404 漢唐' in peers, 'the rule includes self; removing it silently moves the median'

# Which input actually drives EPS?  All three enter multiplicatively, so the
# half-range over the midpoint is directly comparable between them.
def swing(lo, hi):
    lo, hi = D(lo), D(hi)
    mid = (lo + hi) / 2
    return {'low': str(lo), 'high': str(hi),
            'high_over_low': str((hi / lo).quantize(D('0.001'))),
            'half_range_pct_of_mid': str((((hi - lo) / 2 / mid) * 100).quantize(D('0.1')))}

m = model['margins']
OBS = model['ratio_definition']['observations']
rates = [D(o['ratio']) for o in OBS]

# R80 rebuttal #1: the three dates were hand-typed and all three were wrong --
# each ratio had been labelled with its period *end* while the sentence said
# 「起」(from).  Derive the label from the observation row so the date cannot
# drift from the denominator it belongs to.
def obs_label(o):
    return o['period'] + '（期初 ' + dated(o['opening_date']) + '）' + \
        str((D(o['ratio']) * 100).quantize(D('0.01'))) + '%'
OBS_PHRASE = '、'.join(obs_label(o) for o in OBS)
NEG_OBS = next(o for o in OBS if D(o['contract_total_net_change_k']) < 0)
assert D(NEG_OBS['opening_unrecognised_k']) > 0
# guard the fix itself: the opening date must never equal the period end
for o in OBS:
    yr, half = int(o['period'][:4]), o['period'][4:]
    end = ('%d-06-30' % yr) if half == 'H1' else ('%d-12-31' % yr)
    assert o['opening_date'] != end, 'opening_date equals period end: ' + o['period']
drivers = {
    'ratio_revenue_over_opening_unrecognised': swing(min(rates), max(rates)),
    'operating_margin_six_quarter': swing(m['sixQ_low_op_margin'], m['sixQ_high_op_margin']),
    'parent_profit_over_operating_profit_six_quarter': swing('0.5102', '0.9489'),
}
widest = max(drivers, key=lambda k: D(drivers[k]['half_range_pct_of_mid']))

STORY = (
    # #3 業務範圍依官方法說簡報 2026-06-11(Thu) p.4（出處落在 sources.business_scope）。
    # #4 不再稱「認列速度」，改成兩步白話。 #5 末段補業外／稅／少數股權檢查點並給量級。
    "漢唐集成（2404）蓋的不是晶片，是放晶片那棟廠房裡的無塵室、機電與廠務系統；"
    "除了蓋新廠，機台搬進去的二次配管、交屋後的維護保養也都做。"
    "半導體廠要擴產或改造它才有活幹，站在 AI 需求鏈的最前段。\n\n"
    "2026 上半年營收年增 76.3%，每股盈餘從 17.96 元變成 36.23 元；"
    "6 月底已簽約、還沒認列成收入的工程約 1,931 億元，但財報沒寫這些錢哪一年認列。\n\n"
    "所以要分兩步假設：先假設工程按什麼速度變成營收（用歷史營收占期初未認列金額的比例），"
    "再估能留下多少獲利。得四季每股盈餘約 62.31 元，配同業中位數 18.49 倍，"
    "目標 1,152 元，比收盤 1,035 元高 11.31%，離四成還遠。\n\n"
    "年底看四件事：第三季財報、月營收、營益率落在 13.88%–19.96% 哪一端，"
    "還有業外、稅與少數股權——這項六季在 51%–95% 之間跳，"
    "單它就能讓上檔從 −23.9% 變 +41.6%。"
)

out = {
    'schema': 'r80-single-name-model/1',
    'status': 'research_scenario_model_not_company_guidance',
    'company': '漢唐集成',
    'code': '2404',
    'as_of': dated('2026-09-20'),
    'price': {
        'value': float(PRICE), 'currency': 'TWD',
        'date': dated('2026-09-16'),
        'basis': '2026-09-16(Wed) 完整收盤，與 canonical direction-score-inputs.json 的 price_date 同日',
        'source': 'docs/self-media/lecture/新手投資講座/完整備課網站驗收/2026-09-20-R79/research/hantang/raw/twse-stockday-2404-202609.json',
    },
    'earnings_window': {
        'label': '2026H2–2027H1',
        'start': dated('2026-07-01'), 'end': dated('2027-06-30'),
        'note': '與本輪其他方向同窗口；完整 2027 年度與券商 12 個月目標不混入。',
    },
    'shares': {
        'count': SHARES,
        'basis': '實收資本額 1,905,866,980 ÷ 面額 10 元',
        'derived_not_read': True,
        'derived_note': 't187ap03_L 這筆沒有「已發行普通股數」欄位，股數是由實收資本額除面額推導，不是直接讀到的。',
        'snapshot_date': dated('2026-09-19'),
        'validity_at_price_date': {
            'accepted_basis': '夾擠（bracketing）＋ 期間無變動公告，不是 2026-09-16(Wed) 當日直接快照',
            'evidence': [
                '2026Q2 合併財報（出具日 ' + dated('2026-08-12') + '）資產負債表「普通股股本／股本合計」在 ' + dated('2026-06-30') + ' 與 ' + dated('2025-12-31') + ' 兩欄皆為 1,905,867 仟元，與 ' + dated('2026-09-19') + ' 快照的 1,905,866,980 元（四捨五入至仟元）相同',
                'MOPS t05st01 重大訊息 115/01–115/09 共 14 筆逐筆檢視，無增資／減資／註銷／轉換／庫藏／發行新股／變更登記；115/09 整月為零筆',
                '2026Q2 財報附註「重大之期後事項」載明「無」',
            ],
            'residual_gap': '並非所有股數變動都必然走重大訊息（可轉債轉換、限制員工權利新股既得或註銷可能只反映在月報或變更登記）。本模型接受此口徑並標明，不再無限尋找 2026-09-16(Wed) 當日快照。',
            'sensitivity': '股數若被低估逾 1.2%，base 上檔會落到 10% 以下，估值分由 4 變 0 並觸發重大缺口「估值空間不足10%」。',
        },
    },
    'EPS': {
        'base': float(EPS.quantize(D('0.01'))),
        'base_unrounded': str(EPS),
        'range_low': float(D(model['eps_range'][0])),
        'range_high': float(D(model['eps_range'][1])),
        'range_note': '區間端點來自 18 組情境（3 種比率 × 3 種營益率 × 2 種餘額行為），非機率分布。',
    },
    'PE': {
        'value': float(PE),
        'quality': 'research',
        'rule': '同業集合 ＝ TWSE／TPEx 產業別碼 31 且主業為半導體廠務／無塵室工程者，含漢唐自身；基準 ＝ 中位數；基準日 ＝ ' + dated('2026-09-16') + '。規則在計算前寫定。',
        'peers_2026_09_16': {k: float(v) for k, v in peers.items()},
        'alt_excluding_self': float(D(model['multiple_rule']['alt_excluding_self'])),
        'sampling_rule_is_itself_a_research_setting': '同業集合、中位數、含不含自身、基準日四項都是本研究的選擇。公開它讓它可被反駁，不等於它不是選擇。選擇會翻轉結論：改用同業最低 14.24 倍，上檔為 −14.27%，估值分 0 並觸發「基準估值低於現價」。',
        'peer_set_note': '已剔除家登 3680（產業別碼 24、做 EUV pod 載具，非廠務工程）；補入洋基 6691 與銳澤 7703。',
        'lookahead_note': '同業本益比一律取 ' + dated('2026-09-16') + ' 當日官方值（TWSE BWIBBU 個股、TPEx peQryDate）；' + dated('2026-09-18') + ' 另列對照，不套回 9/16 的股價。',
    },
    'target': {'value': float(TARGET), 'formula': 'EPS 62.309... × 18.49'},
    'upside': {'pct': float(UPSIDE), 'vs_price': float(PRICE), 'vs_price_date': dated('2026-09-16')},
    'base_assumptions': [
        {'name': '認列比率', 'value': '23.62%', 'kind': '明列假設',
         'what_it_is': '歷史「半年營收 ÷ 期初已簽約未認列餘額」三期觀測（' + OBS_PHRASE + '）中的最低值。分母一律是該期**期初**餘額，不是期末。',
         'observations': [{'period': o['period'], 'opening_date': dated(o['opening_date']),
                           'opening_unrecognised_k': o['opening_unrecognised_k'],
                           'revenue_k': o['revenue_k'],
                           'ratio_pct': str((D(o['ratio']) * 100).quantize(D('0.01'))),
                           'contract_total_net_change_k': o['contract_total_net_change_k']} for o in OBS],
         'what_it_is_not': '不是那批合約的實際消耗率。財報沒有 IFRS 15 尚未滿足履約義務的預計認列時程揭露，分子無法追溯到期初那批合約，所以此比率是消耗速度的**上界**。',
         'why_lowest': '三個觀測值裡它最低，取它讓 EPS 落在自選區間下緣。這是一個選擇，不是被證明過的性質——沒有任何揭露能量化某一期受新約影響的程度。'},
        {'name': '營業利益率', 'value': '19.788%', 'kind': '已實現值',
         'what_it_is': '2026H1 實績營益率。',
         'what_it_is_not': '不是保守值——它位於最近六季 13.879%–19.958% 區間的**上緣**。'},
        {'name': '歸母淨利 ÷ 營業利益', 'value': '74.589%', 'kind': '已實現值，無模型',
         'what_it_is': '2026H1 實績。',
         'what_it_is_not': '此比在最近六季於 51.02%–94.89% 之間劇烈波動，本研究**未拆解原因**，也沒有為它建任何模型。'},
        {'name': '餘額行為', 'value': '情境 A：僅消耗期初餘額，不加新約', 'kind': '明列假設',
         'what_it_is_not': '不是保守情境。情境 A 假設未來無新約，卻用一個內含新約認列的比率去推，兩個假設不同口徑。',
         'direction_of_error_is_unknown': '**R80 反駁 #2 成立，本版撤回「在情境 A 自己的世界裡此推法確實高估」。**'
             '能站住的只有一個恆等式：令 R＝當期總營收、O＝期初餘額、R＝R_舊＋R_新，則 R_舊/O ＝ R/O − R_新/O ≤ R/O，'
             '所以 R/O 是**歷史**那批合約消耗速度的上界。'
             '但把 R/O 拿去前推，等於額外假設「未來那批餘額的消耗速度不高於歷史那批」——'
             '未來餘額的專案組合與完工階段可能更快也可能更慢，而**能判定這件事的正是缺席的那一項揭露**'
             '（IFRS 15 尚未滿足履約義務的預計認列時程）。因此前推的誤差方向**不確定**，不宣稱高估也不宣稱低估。'},
    ],
    'driver_attribution': {
        'method': '三個乘數對 EPS 皆為線性，故以「半幅 ÷ 中點」直接比較各自的擺動幅度。',
        'drivers': drivers,
        'widest': widest,
        'finding': '被質疑的認列比率（±10.5%）是三個驅動因子裡**最小**的一個；營益率 ±18.0%；而**歸母÷營益 ±30.1% 最大，且正是本研究唯一沒有模型的那一格**。若要收斂這個估值，該補的是歸母÷營益的拆解，不是再爭論認列比率。',
    },
    'scenario_grid_limit': {
        'grid': '18 組 ＝ 餘額行為 2 × 認列比率 3 × 營益率 3。',
        'what_is_held_fixed': '歸母淨利÷營業利益固定為 2026H1 實績 74.589%，**18 組全部共用**。',
        'why_that_matters': '**R80 反駁 #5 成立。**driver_attribution 量到這一項是三個驅動裡擺動最大的（±30.1%），'
            '網格卻把最大的那個固定住，只變動兩個較小的。因此 EPS 區間 43.70–88.03 '
            '**低估了真實的不確定性**，不能當作已涵蓋全部情境。',
        'added_in_r80': '下方 parent_over_op_sensitivity 單獨掃這一項；它不改動既有 18 組（那是 R79 的凍結網格），是額外落地的對照。',
    },
    'parent_over_op_sensitivity': [
        {'parent_over_op': str(v), 'label': lab,
         'eps': float((EPS / D(m['2026H1_parent_over_op']) * v).quantize(D('0.01'))),
         'target': float((EPS / D(m['2026H1_parent_over_op']) * v * PE).quantize(D('0.01'))),
         'upside_pct': float(((EPS / D(m['2026H1_parent_over_op']) * v * PE / PRICE - 1) * 100).quantize(D('0.01')))}
        for lab, v in (('六季最低 51.02%', D('0.5102')),
                       ('模型採用 2026H1 74.589%', D(m['2026H1_parent_over_op'])),
                       ('六季最高 94.89%', D('0.9489')))
    ],
    'scenarios': [
        {'mode': s['mode'], 'ratio': s['ratio'], 'margin_basis': s['margin_basis'],
         'window_revenue_k': s['window_rev_k'], 'eps': float(D(s['eps'])),
         'implied_pe_at_price': float(D(s['implied_pe_0916']))}
        for s in model['scenarios']
    ],
    'sensitivity_multiple_x_eps': [
        {'multiple_label': r['multiple_label'], 'multiple': float(D(r['multiple'])),
         'eps_label': r['eps_label'], 'eps': float(D(r['eps'])),
         'target': float(D(r['target'])), 'upside_pct': float(D(r['upside_pct'])),
         'valuation_score': r['valuation_score']}
        for r in model['sensitivity']
    ],
    'major_gaps': {
        'canonical_now': ENGINE['majorGaps'],
        'canonical_now_provenance': '由 score-engine.mjs 對 direction-score-inputs.json 實跑取得，非本檔寫死；majorGaps 是計算欄位，不存在於輸入檔中。',
        'canonical_total_now': ENGINE['total'],
        'canonical_breakdown_now': ENGINE['breakdown'],
        'canonical_eligible_now': ENGINE['eligible'],
        'canonical_eligible_list_now': ENGINE['eligibleNow'],
        'canonical_priority_seat_cutoff_now': ENGINE['seatCutoff'],
        'canonical_rubric_version': ENGINE['rubric'],
        'canonical_price_date': ENGINE['priceDate'],
        'canonical_valuation_field': canon_row.get('valuation'),
        'what_this_model_closes': '缺同窗估值——本模型提供同窗口、同價格日、可重跑的估值，multipleQuality 為 research。',
        'what_this_model_does_not_close': '缺Q4事件——截至 ' + dated('2026-09-20') + ' 查證日，MOPS 重大訊息 115/01–115/09 與法人說明會一覽表均未見第四季場次或具名得標公告。這不是「不會有」，是「查證日未見」。',
        'eligibility_is_boolean_not_a_score_line': 'score-engine.mjs 的 eligible ＝ !majorGaps.length && breakdown.valuation > 0，分數不參與判定。引擎實跑：catalyst.event 為 true 時，漢唐在 22／28／34 分皆 eligible（22 < 現有名單最低的 42，反證 42 不是門檻）；但任何組合都進不了優先方向（最高 34 < 目前第四席 54）。',
        'not_requesting_any_change': '本模型不主張調整 catalyst；canonical 現況 event=false 維持不動。不為了湊 3–5 檔 40% 而更動任何參數。',
    },
    'usability_verdict': {
        'question': '以「營收 ÷ 期初餘額」外推，在本案假設下能不能當可用的估值模型？',
        'answer': '能，但只能當**明列假設的情境模型**，不能當對未來的預測；而且它不該進優先席——理由不是模型不夠好。',
        'why_usable': [
            '分子與分母都來自同一份經查核的財報揭露（承包契約總價、已收取或計價款、合約負債、合約資產），不是第三方估計。',
            '三期觀測落在 23.62%–29.18%，帶寬 5.6 個百分點；其中 ' + NEG_OBS['period'] + '（期初 ' + dated(NEG_OBS['opening_date']) + '）那期的契約總額淨增加為 ' + str((D(NEG_OBS['contract_total_net_change_k']) / 100000).quantize(D('0.01'))) + ' 億元（負值），亦即這個比率在餘額收縮與擴張兩個方向都量得到，不是只在擴張期成立。',
            '全部輸入公開、產出可重跑，18 組情境與四種倍數的敏感度一併落地，讀者可自行改假設重算。',
            'canonical 已有 12 個方向採「內部凍結研究情境倍數」，凱基金採同日國泰金 PB 作比較——明列假設的自建估值在本語料庫是常規，不是例外。',
        ],
        'why_not_a_forecast': [
            '分子無法追溯到期初那批合約，比率是**歷史**那批的上界不是消耗率；n=3 也不足以建立相關性。',
            '前推的誤差方向不確定：用歷史比率推未來，額外假設了未來餘額的消化速度與歷史相當；未來的專案組合與完工階段可能更快也可能更慢，缺 IFRS 15 認列時程揭露就無法判定。',
            '真正最大的不確定性不在這個比率，而在歸母÷營益（六季 51.02%–94.89%，±30.1%），本研究對它沒有模型。',
        ],
        'why_it_still_should_not_take_a_priority_seat': '約束在 catalyst.event=false，不在模型品質。即使估值完全成立，漢唐最高 34 分仍低於第四席 54，拿不到席次。爭論這個模型夠不夠好來換席次，是在爭錯的變數。',
        'not_conceding_for_closure': '此判斷不因本輪要收尾而改動：我不認為應該撤掉這個模型，也不認為它可以被說成保守或無新約情境；兩邊都不讓。',
    },
    'checkpoints': [
        {'when': '2026 年 11 月中（前一年度同期為 ' + dated('2025-11-12') + ' 董事會通過公告；本檔不斷言今年的確切日期）', 'what': '2026 年第三季合併財報',
         'watch': '承包之契約總價與已依約收取或計價款兩個數字是否同步續增；總價停滯則認列比率上界須下修。',
         'source': 'MOPS 合併財報／t05st01 重大訊息'},
        {'when': '每月 10 日前', 'what': '月營收',
         'watch': '2026 下半年月營收能否維持上半年水準，是認列速度最快的旁證。',
         'source': 'TWSE openapi t187ap05_L'},
        {'when': '隨第三季財報', 'what': '營業利益率與歸母÷營益',
         'watch': '營益率落在 13.879%–19.958% 的哪一端，以及歸母÷營益是否仍在 51%–95% 間擺動——後者是本模型最大的未解變數。',
         'source': 'MOPS 合併財報附註'},
        {'when': '待觀察', 'what': '第四季具名公司事件',
         'watch': '法說會場次或具名得標公告；截至 ' + dated('2026-09-20') + ' 未見，2026 年尚未結束。',
         'source': 'MOPS ajax_t100sb02_1 法人說明會一覽表／t05st01'},
    ],
    'story_200w': STORY,
    'sources': {
        'research_model': 'docs/self-media/lecture/新手投資講座/完整備課網站驗收/2026-09-20-R79/research/hantang/02-hantang-model.json',
        'research_debate': 'docs/self-media/lecture/新手投資講座/完整備課網站驗收/2026-09-20-R79/research/hantang/06-r79-final-review-response.md',
        'canonical_score_inputs': 'docs/self-media/stock-reports/2026-09-15-wave-candidates/corpus/market-wide/pipeline/direction-score-inputs.json',
        'raw_dir': 'docs/self-media/lecture/新手投資講座/完整備課網站驗收/2026-09-20-R79/research/hantang/raw/',
        'business_scope': '法人說明會簡報（2026-06-11(Thu)）p.4：「專業提供高科技產業建廠之系統集成服務」，'
            '系統含無塵室、機電、電氣、配管、製程支援、儀錶控制、通訊、生命安全、大宗及特殊氣體、超純水與廢水處理、'
            '**二次配管路工程**（英文版作 tool hook-up）；並「提供從採購、施工、試車、移交、保固到**維護保養**的服務」。'
            '故本檔不把業務窄化為「只有蓋新廠」。',
        'primary_filings': [
            '2026Q2 合併財報（出具 ' + dated('2026-08-12') + '）附註九(四) p38、附註六 p27 — 承包契約總價／已計價款／合約資產負債',
            '2025 年度合併財報（出具 ' + dated('2026-03-12') + '）p61、p48 — ' + dated('2025-12-31') + ' 同兩欄，與上者一致',
            '法人說明會簡報（' + dated('2026-06-11') + '）p.19「截至115年05月已簽約未認列之金額」193,937,271 仟元 — 與本模型推導的 ' + dated('2026-06-30') + ' 值相差 0.43%，僅作相容性檢查，非獨立交叉驗證（同一家公司、不同截止日）',
            'TWSE openapi t187ap03_L（出表 ' + dated('2026-09-19') + '）— 實收資本額',
            'TWSE BWIBBU 個股本益比與 TPEx peQryDate（' + dated('2026-09-16') + '）— 同業倍數',
        ],
        'input_hashes': INPUTS,
    },
    'limits': [
        '公司未揭露合約的預計認列時程，「消化多快」永遠是假設而非實績。',
        '歸母÷營益六季 51.02%–94.89%，未拆解原因；這是本模型最大的未解變數。',
        dated('2025-12-31') + ' 起算期的承包契約總價較上期減少 144.98 億元，兩欄同時下修，形狀較像重編而非解約，但未查證原因。',
        '無任何具名機構目標價；倍數為本研究依公開規則選取的同業中位數。',
        '股數以夾擠證據接受，非價格日當日直接快照。',
        '本檔為單一標的情境模型，未參與優先席次；不得視為建議或公司指引。',
    ],
    'produced_by': 'q4-selection-20260917/proof-extension/build-r80-hantang.py',
    'produced_at': PRODUCED_AT,
}

payload = json.dumps(out, ensure_ascii=False, indent=1)
story_md = ('# 漢唐集成 2404｜課後可讀\n\n' + STORY +
            '\n\n---\n\n資料：`q4-selection-20260917/proof-extension/r80-hantang-model.json`\n')

if CHECK_ONLY:
    drift = []
    if not OUT.exists():
        drift.append('missing ' + str(OUT.relative_to(REPO)))
    else:
        have = json.loads(OUT.read_text(encoding='utf-8'))
        want = json.loads(payload)
        have.pop('produced_at', None)
        want.pop('produced_at', None)
        if json.dumps(have, sort_keys=True, ensure_ascii=False) != json.dumps(want, sort_keys=True, ensure_ascii=False):
            drift.append('r80-hantang-model.json does not reproduce (produced_at ignored)')
    if STORY_MD.exists() and STORY_MD.read_text(encoding='utf-8') != story_md:
        drift.append('r80-hantang-story.md does not reproduce')
    if drift:
        print('CHECK FAILED'); [print('  -', d) for d in drift]
        raise SystemExit(1)
    print('CHECK OK: committed outputs reproduce from the frozen inputs (produced_at ignored).')
    print('  model sha256', hashlib.sha256(OUT.read_bytes()).hexdigest())
    raise SystemExit(0)

OUT.write_text(payload, encoding='utf-8')
STORY_MD.write_text(story_md, encoding='utf-8')
print('wrote', OUT.relative_to(REPO))
print('wrote', STORY_MD.relative_to(REPO))
print('hashed inputs:', len(INPUTS))
print('target', TARGET, 'upside', UPSIDE, 'shares', SHARES, 'widest driver', widest)
