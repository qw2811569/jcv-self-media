#!/usr/bin/env python3
# Generic 台股音訊轉錄器。
#
# 用法：
#   PATH="/opt/homebrew/bin:$PATH" /Library/Developer/CommandLineTools/usr/bin/python3 \
#     scripts/research/yt/transcribe.py <音檔> [model=large-v3] \
#     [--prompt-file /path/to/prompt.txt] [--out-dir /path/to/output]
#
# 環境：CommandLineTools python3 安裝 faster-whisper + opencc-python-reimplemented；
# ffmpeg 在 /opt/homebrew/bin。輸出為 <base>.txt、<base>.srt、<base>.逐字稿.txt。

import argparse
import sys
from pathlib import Path


DEFAULT_PROMPT = (
    "以下是台灣股市與投資研究內容，主題包含台股加權指數、大盤、櫃買指數、外資、"
    "投信、自營商、三大法人、籌碼、成交量、買超、賣超、融資、融券、除權息、"
    "台積電、半導體、電子、金融、傳產、匯率、新台幣、基本面、技術面與估值。"
)


def build_parser():
    parser = argparse.ArgumentParser(description="以 faster-whisper 轉錄台股研究音訊")
    parser.add_argument("audio", help="輸入音檔")
    parser.add_argument("model", nargs="?", default="large-v3", help="Whisper model（預設 large-v3）")
    parser.add_argument("--prompt-file", help="UTF-8 initial_prompt 文字檔")
    parser.add_argument("--out-dir", help="輸出目錄（預設音檔所在目錄）")
    return parser


def parse_args(argv=None):
    return build_parser().parse_args(argv)


def load_prompt(prompt_file):
    if prompt_file is None:
        return DEFAULT_PROMPT
    # utf-8-sig：帶 BOM 檔案 strip U+FEFF；空檔 fallback DEFAULT（空 prompt 會廢掉詞彙偏置）
    text = Path(prompt_file).read_text(encoding="utf-8-sig").strip()
    if not text:
        print(f"WARN --prompt-file 空檔，fallback 內建台股 prompt: {prompt_file}", file=sys.stderr)
        return DEFAULT_PROMPT
    return text


def srt_ts(value):
    hours = int(value // 3600)
    minutes = int((value % 3600) // 60)
    seconds = value % 60
    return f"{hours:02d}:{minutes:02d}:{seconds:06.3f}".replace(".", ",")


def output_paths(audio, out_dir=None):
    source = Path(audio)
    directory = Path(out_dir) if out_dir else source.parent
    base = directory / source.stem
    return Path(str(base) + ".txt"), Path(str(base) + ".srt"), Path(str(base) + ".逐字稿.txt")


def transcribe(args, model_class=None, opencc_class=None):
    if model_class is None:
        from faster_whisper import WhisperModel

        model_class = WhisperModel
    if opencc_class is None:
        from opencc import OpenCC

        opencc_class = OpenCC

    prompt = load_prompt(args.prompt_file)
    txt_path, srt_path, plain_path = output_paths(args.audio, args.out_dir)
    txt_path.parent.mkdir(parents=True, exist_ok=True)
    converter = opencc_class("s2twp")

    print(f"loading model {args.model} ...", file=sys.stderr, flush=True)
    model = model_class(args.model, device="cpu", compute_type="int8")
    segments, info = model.transcribe(
        args.audio,
        language="zh",
        beam_size=5,
        vad_filter=True,
        initial_prompt=prompt,
    )
    print(
        f"lang={info.language} prob={info.language_probability:.2f} "
        f"duration={info.duration:.0f}s",
        file=sys.stderr,
        flush=True,
    )

    txt_lines = []
    srt_blocks = []
    plain_lines = []
    for index, segment in enumerate(segments, 1):
        text = converter.convert(segment.text.strip())
        marker = f"[{int(segment.start // 60):02d}:{int(segment.start % 60):02d}]"
        txt_lines.append(f"{marker} {text}")
        plain_lines.append(text)
        srt_blocks.append(
            f"{index}\n{srt_ts(segment.start)} --> {srt_ts(segment.end)}\n{text}\n"
        )
        print(marker, text, file=sys.stderr, flush=True)

    txt_path.write_text("\n".join(txt_lines) + "\n", encoding="utf-8")
    srt_path.write_text("\n".join(srt_blocks), encoding="utf-8")
    plain_path.write_text("\n".join(plain_lines) + "\n", encoding="utf-8")
    print(
        "DONE ->",
        txt_path,
        "|",
        srt_path,
        "|",
        plain_path,
        file=sys.stderr,
        flush=True,
    )
    return txt_path, srt_path, plain_path


def main(argv=None, model_class=None, opencc_class=None):
    args = parse_args(argv)
    transcribe(args, model_class=model_class, opencc_class=opencc_class)
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (OSError, UnicodeError) as error:
        print(f"FAIL transcribe: {error}", file=sys.stderr)
        raise SystemExit(1)
