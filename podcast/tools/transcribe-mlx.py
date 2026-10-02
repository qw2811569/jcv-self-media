#!/usr/bin/env python3
"""Fast, offline, time-coded ASR for an existing podcast audio file.

The SRT and text are machine drafts, not a human-corrected transcript. Keep the
source audio and verify any quote against it before using the quote as evidence.
"""

import argparse
import hashlib
import json
import os
from pathlib import Path

import mlx_whisper
from opencc import OpenCC


def sha256(path):
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def stamp(seconds):
    total = max(0, round(float(seconds) * 1000))
    hours, rest = divmod(total, 3600000)
    minutes, rest = divmod(rest, 60000)
    secs, millis = divmod(rest, 1000)
    return f"{hours:02}:{minutes:02}:{secs:02},{millis:03}"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("audio", type=Path)
    parser.add_argument("--out-dir", type=Path)
    parser.add_argument("--model", default="mlx-community/whisper-large-v3-turbo")
    parser.add_argument("--prompt-file", type=Path,
                        default=Path(__file__).with_name("kuishu-prompt.txt"))
    args = parser.parse_args()

    audio = args.audio.resolve(strict=True)
    if not audio.is_file():
        parser.error(f"not a file: {audio}")
    out_dir = (args.out_dir or audio.parent).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    stem = out_dir / f"{audio.stem}.mlx-turbo"
    outputs = [Path(f"{stem}{suffix}") for suffix in (".srt", ".txt", ".json")]
    if any(path.exists() for path in outputs):
        parser.error("output exists; preserve the prior ASR version: "
                     + ", ".join(str(path) for path in outputs if path.exists()))

    prompt = args.prompt_file.read_text(encoding="utf-8-sig").strip()
    # Use the already cached model. ASR should not silently download gigabytes.
    os.environ.setdefault("HF_HUB_OFFLINE", "1")
    result = mlx_whisper.transcribe(str(audio), path_or_hf_repo=args.model,
                                   language="zh", initial_prompt=prompt, verbose=False)
    converter = OpenCC("s2twp")
    segments = []
    for segment in result["segments"]:
        content = converter.convert(segment["text"].strip())
        if content:
            segments.append((segment["start"], segment["end"], content))
    if not segments:
        raise RuntimeError("ASR returned no speech; no outputs written")

    srt = "\n\n".join(
        f"{index}\n{stamp(start)} --> {stamp(end)}\n{content}"
        for index, (start, end, content) in enumerate(segments, 1)) + "\n"
    text = "\n".join(
        f"[{int(start // 60):02}:{int(start % 60):02}] {content}"
        for start, _, content in segments) + "\n"
    manifest = {
        "source_audio": str(audio),
        "source_sha256": sha256(audio),
        "model": args.model,
        "provenance": "offline machine ASR; quotes require audio verification",
        "segments": len(segments),
    }
    payloads = [srt, text, json.dumps(manifest, ensure_ascii=False, indent=2) + "\n"]
    for path, payload in zip(outputs, payloads):
        temporary = path.with_name(path.name + ".partial")
        temporary.write_text(payload, encoding="utf-8")
        os.replace(temporary, path)
        print(path)


if __name__ == "__main__":
    main()
