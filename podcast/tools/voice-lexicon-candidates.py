#!/usr/bin/env python3
"""錄後累積候選；不改詞庫、gate、稿件或逐字稿。

python3 tools/voice-lexicon-candidates.py ep54
--podcast-dir DIR  隔離驗證用；預設以工具位置定位
--terms-file FILE 額外受監測詞 JSON 字串陣列（只擴觀察，不授予使用或禁用權）
--check           只計算並印 JSON，不寫檔

詞的母體沿用 voice-lexicon-attribution.py 的 GROUPS/FIXED；不是自由新詞挖掘。
所有歸屬是文字比對候選，不推定拒唸動機；ASR、訪談、廣告與改稿會影響結果。
"""
import argparse
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import sys
import tempfile

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent


def module(name, filename):
    spec = importlib.util.spec_from_file_location(name, HERE / filename)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


attr = module('attribution', 'voice-lexicon-attribution.py')
svd = module('delivery', 'script-vs-delivery.py')


def fingerprint(path, root):
    data = path.read_bytes()
    return dict(path=os.path.relpath(path, root), bytes=len(data),
                sha256=hashlib.sha256(data).hexdigest())


def clean(text):
    # 排除檔頭、內部標記與短影音標題；不拼接 cue，以免跨句造詞。
    return '\n'.join(line for line in attr.han(text).splitlines()
                     if not line.lstrip().startswith(('🎬', '✅', '✂', '---')))


def metrics(episode, draft, transcript):
    d, s = draft, svd.body(transcript)
    dh, sh = svd.han(d), svd.han(s)
    dp, sp = set(svd.grams(dh, 4, 1)), set(svd.grams(sh, 4, 1))
    dc = sorted(((svd.cover(p, sp), p) for p in svd.paras(d)), key=lambda x: x[0])
    sc = sorted(((svd.cover(p, dp), p) for p in svd.paras(s)), key=lambda x: x[0])
    fixed_added = sum(c < .35 for c, _ in sc)
    fixed_skipped = sum(c < .35 for c, _ in dc)
    return dict(episode=f'ep{episode}', script_han_chars=len(dh), transcript_han_chars=len(sh),
                script_segments=len(dc), transcript_segments=len(sc),
                skipped_candidates=len(svd.candidates(dc)), added_candidates=len(svd.candidates(sc)),
                fixed_cover_lt_035=dict(skipped=fixed_skipped, added=fixed_added,
                    skipped_per_1000_script_han=round(fixed_skipped * 1000 / len(dh), 3) if dh else None,
                    added_per_1000_transcript_han=round(fixed_added * 1000 / len(sh), 3) if sh else None),
                mean_script_cover=round(sum(c for c, _ in dc) / len(dc), 5) if dc else None,
                mean_transcript_cover=round(sum(c for c, _ in sc) / len(sc), 5) if sc else None)


def collect(root, episode, extra_terms=()):
    pairs, excluded = attr.build_corpus(str(root))
    pairs = [p for p in pairs if p['ep'] <= episode]
    excluded = [dict(episode=f'ep{e}', reason=why) for e, why in excluded if e <= episode]
    usable, sources, texts, timeline = [], [], {}, []
    for p in pairs:
        e = p['ep']
        epdir = root / f'ep{e}'
        spath, tpath = Path(p['script']), Path(p['transcript'])
        # strict 解碼：壞 bytes 不准被靜默消失。
        draft, transcript = spath.read_text(encoding='utf-8'), tpath.read_text(encoding='utf-8')
        source = dict(episode=f'ep{e}', script=fingerprint(spath, root),
                      transcript=fingerprint(tpath, root), baseline='current_draft_unverified_at_recording')
        reasons = []
        for filename in ('speakers.json', 'published-audio-source.json', 'recording-binding.json',
                         'recording-corrections.md'):
            f = epdir / filename
            if f.exists():
                source[filename] = fingerprint(f, root)
        if (epdir / 'speakers.json').exists() or re.search(r'^\s*(?:來賓|受訪者)\s*[:：]\s*\S', transcript, re.M):
            reasons.append('訪談講者未分離，不作奎叔詞彙歸屬')
        if (epdir / 'published-audio-source.json').exists():
            reasons.append('上架音檔可能含廣告，未分離前不進歸屬')
        binding = epdir / 'recording-binding.json'
        if binding.exists():
            b = json.loads(binding.read_text(encoding='utf-8'))
            target = next((x for x in b.get('targets', []) if x.get('rel') in
                           ('draft.md', f'ep{e}/draft.md')), None)
            if target and target.get('sha256') == source['script']['sha256']:
                source['baseline'] = 'matches_recording_binding_draft'
            elif target:
                reasons.append('current draft 與錄音 binding 不同，禁止用錄後改稿判拒唸')
        if not svd.han(clean(draft)) or not svd.han(clean(transcript)):
            reasons.append('空白稿或空白實錄')
        source['limitations'] = ['ASR 未由本工具音聽複核；缺字不代表拒唸',
                                 '無 binding 的歷史稿只證明當前稿錄差異']
        dh, sh = len(svd.han(clean(draft))), len(svd.han(clean(transcript)))
        source['transcript_to_script_han_ratio'] = round(sh / dh, 4) if dh else None
        if dh and sh < dh / 2:
            source['limitations'].append('實錄字數不足稿的一半；需先排除截斷或片段錄音，不能直接核准拒唸')
        source['eligible'] = not reasons
        source['exclusion_reasons'] = reasons
        sources.append(source)
        if reasons:
            excluded.append(dict(episode=f'ep{e}', reason='；'.join(reasons)))
            timeline.append(dict(episode=f'ep{e}', status='EXCLUDED', reasons=reasons))
            continue
        usable.append(p)
        texts[e] = (clean(draft), clean(transcript))
        # 保留與既有 CLI 相同的 raw 數值供重現；清洗版才供跨集追蹤。
        timeline.append(dict(status='CANDIDATE_ONLY', **metrics(e, draft, transcript),
            comparison_basis='cleaned_metrics; raw fields retained for legacy CLI reproduction',
            cleaned_metrics=metrics(e, clean(draft), clean(svd.body(transcript)))))

    words = list(dict.fromkeys([w for ws in attr.GROUPS.values() for w in ws] + attr.FIXED + list(extra_terms)))
    candidates, filtered = [], []
    for word in words:
        evidence = []
        for p in usable:
            e = p['ep']
            d, s = texts[e]
            dn, sn = d.count(word), s.count(word)
            if dn or sn:
                def excerpt(t):
                    return next((line.strip() for line in t.splitlines() if word in line), None)
                evidence.append(dict(episode=f'ep{e}', script_count=dn, transcript_count=sn,
                    script_excerpt=excerpt(d), transcript_excerpt=excerpt(s)))
        d_eps = [x['episode'] for x in evidence if x['script_count']]
        s_eps = [x['episode'] for x in evidence if x['transcript_count'] and not x['script_count']]
        dn = sum(x['script_count'] for x in evidence)
        sn = sum(x['transcript_count'] for x in evidence)
        kind = ('refusal_candidate' if len(d_eps) >= 3 and sn == 0 else
                'own_word_candidate' if dn == 0 and len(s_eps) >= 3 else None)
        reasons = []
        if word in attr.RULED_USABLE and kind == 'refusal_candidate':
            kind = None
            reasons.append('owner_ruled_usable')
        if not kind:
            if len(d_eps) < 3:
                reasons.append('script_episode_count_lt_3')
            if sn > 0:
                reasons.append('transcript_count_not_zero')
            if dn > 0:
                reasons.append('script_count_not_zero')
            if len(s_eps) < 3:
                reasons.append('spontaneous_episode_count_lt_3')
        row = dict(word=word, kind=kind, script_episodes=d_eps, spontaneous_episodes=s_eps,
                   script_total=dn, transcript_total=sn, evidence=evidence)
        if kind:
            candidates.append(dict(**row, approval='pending', auto_promote=False))
        else:
            filtered.append(dict(**row, filtered_reasons=reasons))
    target_ok = any(p['ep'] == episode for p in usable)
    return dict(schema='voice-lexicon-candidates/1', episode=f'ep{episode}',
                status='CANDIDATES_READY' if target_ok else 'GAP',
                auto_promote=False, gate_changes=False,
                policy=dict(refusal='script_distinct_episodes >= 3 AND transcript_total == 0',
                    own_word='script_total == 0 AND spontaneous_distinct_episodes >= 3',
                    scope='既有工具監測詞＋明示額外詞；不是自由新詞探勘。「從沒寫／錄音零次」只指截至本集的 eligible 成對語料，不是全頻道歷史斷言',
                    approval='依 R036 由 Cowork 核可並維護詞庫，遵守本人既有裁決；Code 只維護測試與接線，不得自動新增 error 禁詞'),
                corpus=dict(through_episode=episode, eligible_episodes=[f'ep{p["ep"]}' for p in usable],
                            excluded=excluded, sources=sources),
                methods=[fingerprint(HERE / n, root) for n in
                         ('voice-lexicon-attribution.py', 'script-vs-delivery.py', 'voice-lexicon-candidates.py')],
                monitored_terms=words, candidates=candidates, filtered=filtered, timeline=timeline,
                trend_note='adaptive 候選依當集下四分位，不作跨集改善 KPI；另列固定 cover<0.35 與字數分母。'
                           '段以既有工具句讀切分，非語意段；題材、ASR、cue 切分與臨場发挥影響數值，不證明因果。')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('episode')
    parser.add_argument('--podcast-dir', type=Path, default=HERE.parent)
    parser.add_argument('--terms-file', type=Path)
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    ep = svd.parse_ep(args.episode)
    if ep is None or ep < 1:
        parser.error('集號必須是正整數或 epN')
    root = args.podcast_dir.resolve()
    if not (root / f'ep{ep}' / f'ep{ep}-逐字稿.md').is_file():
        parser.error('本集逐字稿尚未產出；不借別集冒充')
    terms = []
    if args.terms_file:
        terms = json.loads(args.terms_file.read_text(encoding='utf-8'))
        if not isinstance(terms, list) or any(not isinstance(x, str) or not x.strip() for x in terms):
            parser.error('terms-file 必須是非空字串的 JSON 陣列')
    result = collect(root, ep, terms)
    if args.terms_file:
        result['terms_source'] = fingerprint(args.terms_file.resolve(), root)
    raw = json.dumps(result, ensure_ascii=False, indent=2) + '\n'
    if args.check:
        print(raw, end='')
        return 0
    out = root / 'data/voice-lexicon-candidates' / f'ep{ep}.json'
    out.parent.mkdir(parents=True, exist_ok=True)
    # 同集衍生檔原子替換；不追加重複 episode，也不改任何原語料。
    with tempfile.NamedTemporaryFile(mode='w', encoding='utf-8', dir=out.parent, delete=False) as f:
        temp = Path(f.name)
        try:
            f.write(raw)
            f.flush()
            os.fsync(f.fileno())
        except BaseException:
            temp.unlink(missing_ok=True)
            raise
    try:
        os.replace(temp, out)
    finally:
        temp.unlink(missing_ok=True)
    print(f'VOICE_CANDIDATES_{result["status"]} ep{ep} pairs={len(result["corpus"]["eligible_episodes"])} '
          f'candidates={len(result["candidates"])} filtered={len(result["filtered"])} '
          f'path={out.relative_to(root)} auto_promote=false')
    return 0


if __name__ == '__main__':
    try:
        raise SystemExit(main())
    except (OSError, ValueError) as exc:
        print(f'VOICE_CANDIDATES_ERROR: {exc}', file=sys.stderr)
        raise SystemExit(2)
