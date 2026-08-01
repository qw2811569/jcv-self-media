#!/usr/bin/env python3
# audio-clean.py — 口播稿錄音的「去卡詞＋縮長間隙」剪輯器（EP41 起）
#
# 為什麼有這支：以前每次錄完都要人工聽過去挑卡詞、拉時間軸。輸出完全由輸入決定，
# 屬於 CLAUDE.md 鐵律 15 講的「確定性重複流程」，所以做成可重跑指令而不是每集手動剪。
#
# 用法：
#   PATH="/opt/homebrew/bin:$PATH" /Library/Developer/CommandLineTools/usr/bin/python3 \
#     tools/audio-clean.py ep41/ep41.wav --out ep41/EP41.mp3
#
#   --dry-run        只印要剪掉哪些片段與總長變化，不寫檔
#   --gap-max        超過幾秒的靜音要壓縮（預設 0.70）
#   --gap-keep       壓縮後保留多長（預設 0.32）
#   --words-json     已有的 word-timestamp JSON（跳過轉錄，重跑用）
#
# 設計上刻意保守：
#   1. 只砍**獨立成段**的填充詞，不砍句中同音字（「那個」在「那個時候」裡不動）。
#   2. 每段剪點前後留 40ms crossfade 緩衝，避免咬字被切掉變得突兀。
#   3. 原檔永遠不覆蓋，另存新檔。
import argparse
import json
import re
import subprocess
import sys
from pathlib import Path

# 卡詞／贅詞表。只列「口語填充」，不列有語意的詞。
# 每一條都必須是**整個 word token 完全相等**才砍，避免誤傷（見上方設計註 1）。
FILLER_EXACT = {
    "呃", "嗯", "欸", "誒", "痾", "阿", "啊", "喔", "唉",
    "呃呃", "嗯嗯", "然後然後", "就是就是", "這個這個", "那個那個",
    "um", "uh", "hmm", "mm",
}
# 連續重複同一個詞（口吃型卡詞）：保留最後一次。
STUTTER_MAX_GAP = 0.45


def run(cmd, **kw):
    return subprocess.run(cmd, check=True, capture_output=True, text=True, **kw)


def transcribe_words(audio, model_size, prompt_file):
    from faster_whisper import WhisperModel
    prompt = None
    if prompt_file and Path(prompt_file).exists():
        prompt = Path(prompt_file).read_text(encoding="utf-8-sig").strip() or None
    model = WhisperModel(model_size, device="cpu", compute_type="int8")
    segments, _info = model.transcribe(
        str(audio), language="zh", initial_prompt=prompt,
        word_timestamps=True, vad_filter=False,
    )
    words = []
    for seg in segments:
        for w in (seg.words or []):
            token = re.sub(r"[\s，。、？！,.\?!]+", "", w.word)
            if not token:
                continue
            words.append({"w": token, "start": float(w.start), "end": float(w.end)})
    return words


def find_filler_cuts(words):
    """回傳 [(start, end, why)]。只處理獨立填充詞與連續重複。"""
    cuts = []
    for i, w in enumerate(words):
        if w["w"] in FILLER_EXACT:
            cuts.append((w["start"], w["end"], f"填充詞「{w['w']}」"))
            continue
        # 口吃型：同一個詞在很短間隔內連講，砍掉前面那次
        if i + 1 < len(words):
            nxt = words[i + 1]
            if w["w"] == nxt["w"] and len(w["w"]) <= 3 and nxt["start"] - w["end"] <= STUTTER_MAX_GAP:
                cuts.append((w["start"], w["end"], f"重複「{w['w']}」"))
    return cuts


def find_silences(audio, noise_db, min_dur):
    """用 ffmpeg silencedetect 找靜音區間。"""
    proc = subprocess.run(
        ["ffmpeg", "-i", str(audio), "-af",
         f"silencedetect=noise={noise_db}dB:d={min_dur}", "-f", "null", "-"],
        capture_output=True, text=True,
    )
    out = proc.stderr
    starts = [float(m) for m in re.findall(r"silence_start: (-?[\d.]+)", out)]
    ends = [float(m) for m in re.findall(r"silence_end: ([\d.]+)", out)]
    return list(zip(starts, ends))[:min(len(starts), len(ends))]


def gap_cuts(silences, gap_max, gap_keep, total):
    """靜音超過 gap_max 的，只保留 gap_keep 長度，中間那段砍掉。"""
    cuts = []
    for s, e in silences:
        dur = e - s
        if dur <= gap_max:
            continue
        # 前後各留 gap_keep/2，砍中間
        keep_half = gap_keep / 2
        cut_start = s + keep_half
        cut_end = e - keep_half
        if cut_end - cut_start > 0.05:
            cuts.append((cut_start, cut_end, f"間隙 {dur:.2f}s → {gap_keep:.2f}s"))
    return cuts


def merge_cuts(cuts, pad, total):
    """合併重疊剪點，並各留 pad 秒緩衝避免咬字被切。"""
    if not cuts:
        return []
    padded = []
    for s, e, why in cuts:
        s2 = max(0.0, s - pad)
        e2 = min(total, e + pad)
        if e2 > s2:
            padded.append((s2, e2, why))
    padded.sort(key=lambda x: x[0])
    merged = [list(padded[0])]
    for s, e, why in padded[1:]:
        if s <= merged[-1][1]:
            merged[-1][1] = max(merged[-1][1], e)
            if why not in merged[-1][2]:
                merged[-1][2] += " + " + why
        else:
            merged.append([s, e, why])
    return [tuple(x) for x in merged]


def keep_ranges(cuts, total):
    """由剪掉的區間反推要保留的區間。"""
    keeps, cursor = [], 0.0
    for s, e, _ in cuts:
        if s > cursor:
            keeps.append((cursor, s))
        cursor = max(cursor, e)
    if cursor < total:
        keeps.append((cursor, total))
    return [(s, e) for s, e in keeps if e - s > 0.02]


def build_filter(keeps, xfade):
    """組 ffmpeg filter_complex：逐段 atrim 再 concat。"""
    parts, labels = [], []
    for i, (s, e) in enumerate(keeps):
        parts.append(
            f"[0:a]atrim=start={s:.3f}:end={e:.3f},asetpts=PTS-STARTPTS,"
            f"afade=t=in:st=0:d={xfade},afade=t=out:st={max(0.0, (e - s) - xfade):.3f}:d={xfade}[a{i}]"
        )
        labels.append(f"[a{i}]")
    parts.append("".join(labels) + f"concat=n={len(keeps)}:v=0:a=1[out]")
    return ";".join(parts)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("audio")
    ap.add_argument("--out", required=True)
    ap.add_argument("--gap-max", type=float, default=0.70)
    ap.add_argument("--gap-keep", type=float, default=0.32)
    ap.add_argument("--noise-db", type=float, default=-34.0)
    ap.add_argument("--pad", type=float, default=0.04)
    ap.add_argument("--xfade", type=float, default=0.012)
    ap.add_argument("--model", default="large-v3")
    ap.add_argument("--prompt-file", default=str(Path(__file__).parent / "kuishu-prompt.txt"))
    ap.add_argument("--words-json")
    ap.add_argument("--bitrate", default="128k")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    audio = Path(args.audio)
    total = float(run(["ffprobe", "-v", "error", "-show_entries", "format=duration",
                       "-of", "csv=p=0", str(audio)]).stdout.strip())

    if args.words_json and Path(args.words_json).exists():
        words = json.loads(Path(args.words_json).read_text(encoding="utf-8"))
        print(f"讀入既有 word timestamps：{args.words_json}（{len(words)} 詞）")
    else:
        print(f"轉錄中（{args.model}，{total:.0f} 秒音檔）…", flush=True)
        words = transcribe_words(audio, args.model, args.prompt_file)
        wj = audio.with_suffix(".words.json")
        wj.write_text(json.dumps(words, ensure_ascii=False), encoding="utf-8")
        print(f"word timestamps 落檔：{wj}（{len(words)} 詞）")

    fillers = find_filler_cuts(words)
    silences = find_silences(audio, args.noise_db, args.gap_max)
    gaps = gap_cuts(silences, args.gap_max, args.gap_keep, total)
    cuts = merge_cuts(fillers + gaps, args.pad, total)
    keeps = keep_ranges(cuts, total)
    removed = sum(e - s for s, e, _ in cuts)

    print(f"\n原長 {total:.1f}s｜填充詞剪點 {len(fillers)}｜長間隙 {len(gaps)}"
          f"（偵測到靜音 {len(silences)} 段）｜合併後 {len(cuts)} 段")
    print(f"剪掉 {removed:.1f}s → 新長度約 {total - removed:.1f}s"
          f"（{(total - removed) / 60:.1f} 分）\n")
    for s, e, why in cuts[:40]:
        print(f"  {s:7.2f} → {e:7.2f}  ({e - s:.2f}s)  {why}")
    if len(cuts) > 40:
        print(f"  …其餘 {len(cuts) - 40} 段")

    if args.dry_run:
        print("\n--dry-run：沒有寫檔")
        return

    out = Path(args.out)
    filt = build_filter(keeps, args.xfade)
    fscript = out.with_suffix(".filter.txt")
    fscript.write_text(filt, encoding="utf-8")
    run(["ffmpeg", "-y", "-i", str(audio), "-filter_complex_script", str(fscript),
         "-map", "[out]", "-c:a", "libmp3lame", "-b:a", args.bitrate, "-ar", "44100",
         "-ac", "1", str(out)])
    fscript.unlink(missing_ok=True)
    newdur = float(run(["ffprobe", "-v", "error", "-show_entries", "format=duration",
                        "-of", "csv=p=0", str(out)]).stdout.strip())
    print(f"\n輸出：{out}（{newdur:.1f}s / {newdur / 60:.1f} 分）")


if __name__ == "__main__":
    main()
