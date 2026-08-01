#!/usr/bin/env python3
# transcribe-words-parallel.py — 逐詞時間碼的平行轉錄（給 audio-clean.py 吃）
#
# 為什麼有這支：單一 faster-whisper 行程在 10 核 Mac 上只吃得到一部分算力，
# 28 分鐘音檔跑 large-v3 要 40 分鐘以上。錄完到上架之間沒有那麼多時間。
# 這支把音檔切段丟多個行程平行跑，再把時間碼位移回去合併。
#
# 只服務「找卡詞位置」這個用途：要的是**時間碼準**，不是字字正確。
# 正式逐字稿仍走 tools/transcribe.py（large-v3 + opencc 繁化 + 奎叔詞彙 prompt）。
#
# 用法：
#   PATH="/opt/homebrew/bin:$PATH" /Library/Developer/CommandLineTools/usr/bin/python3 \
#     tools/transcribe-words-parallel.py ep41/ep41.wav --out ep41/ep41.words.json \
#     [--model small] [--jobs 5] [--overlap 4]
import argparse
import json
import os
import re
import subprocess
import sys
import tempfile
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

# 每個 worker 只給 2 執行緒：行程數 × 執行緒數 超過實體核心會互搶，反而更慢。
THREADS_PER_JOB = 2


def duration_of(path):
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "a:0",
         "-show_entries", "stream=duration", "-of", "csv=p=0", str(path)],
        capture_output=True, text=True, check=True).stdout.strip()
    return float(out)


def slice_audio(src, start, dur, dest):
    # 統一轉成 16k mono wav：whisper 內部就是這個取樣率，先轉好可以省掉每個 worker 各轉一次
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-ss", f"{start:.3f}", "-t", f"{dur:.3f}",
         "-i", str(src), "-ar", "16000", "-ac", "1", "-c:a", "pcm_s16le", str(dest)],
        check=True)


def worker(job):
    idx, chunk_path, offset, model_size, prompt = job
    os.environ.setdefault("OMP_NUM_THREADS", str(THREADS_PER_JOB))
    from faster_whisper import WhisperModel
    model = WhisperModel(model_size, device="cpu", compute_type="int8",
                         cpu_threads=THREADS_PER_JOB)
    segments, _ = model.transcribe(
        chunk_path, language="zh", initial_prompt=prompt,
        word_timestamps=True, vad_filter=False, beam_size=1, condition_on_previous_text=False,
    )
    words = []
    for seg in segments:
        for w in (seg.words or []):
            token = re.sub(r"[\s，。、？！,.\?!]+", "", w.word)
            if not token:
                continue
            words.append({"w": token,
                          "start": float(w.start) + offset,
                          "end": float(w.end) + offset})
    return idx, words


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("audio")
    ap.add_argument("--out", required=True)
    ap.add_argument("--model", default="small")
    ap.add_argument("--jobs", type=int, default=5)
    ap.add_argument("--overlap", type=float, default=4.0)
    ap.add_argument("--prompt-file", default=str(Path(__file__).parent / "kuishu-prompt.txt"))
    args = ap.parse_args()

    src = Path(args.audio)
    total = duration_of(src)
    prompt = None
    if Path(args.prompt_file).exists():
        prompt = Path(args.prompt_file).read_text(encoding="utf-8-sig").strip() or None

    span = total / args.jobs
    tmpdir = Path(tempfile.mkdtemp(prefix="twp-"))
    jobs = []
    for i in range(args.jobs):
        start = max(0.0, i * span - (args.overlap if i else 0.0))
        dur = min(total - start, span + args.overlap)
        chunk = tmpdir / f"c{i}.wav"
        slice_audio(src, start, dur, chunk)
        jobs.append((i, str(chunk), start, args.model, prompt))

    print(f"音檔 {total:.0f}s → 切 {args.jobs} 段平行轉錄（model={args.model}）…", flush=True)
    results = {}
    with ProcessPoolExecutor(max_workers=args.jobs) as ex:
        for idx, words in ex.map(worker, jobs):
            results[idx] = words
            print(f"  段 {idx + 1}/{args.jobs} 完成（{len(words)} 詞）", flush=True)

    merged, seen_until = [], -1.0
    for i in range(args.jobs):
        for w in results.get(i, []):
            # overlap 區間內的重複詞：只收第一次出現的那一份
            if w["start"] <= seen_until:
                continue
            merged.append(w)
            seen_until = max(seen_until, w["start"])

    Path(args.out).write_text(json.dumps(merged, ensure_ascii=False), encoding="utf-8")
    print(f"\n合併 {len(merged)} 詞 → {args.out}"
          f"（覆蓋 {merged[0]['start']:.1f}s ~ {merged[-1]['end']:.1f}s / 全長 {total:.1f}s）")
    for d in tmpdir.glob("*.wav"):
        d.unlink()
    tmpdir.rmdir()


if __name__ == "__main__":
    main()
