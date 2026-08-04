#!/usr/bin/env python3
# 用法：python3 scripts/research/yt/number_hotspots.py <transcripts_dir>
# 掃描 <base>.txt 的 [mm:ss] text，輸出同目錄 number-hotspots.csv。

import csv
import re
import sys
from pathlib import Path


# 設計原則（Qwen R7 修訂）：recall 優先——這是人工聽審清單，寧多報不漏報。
# 阿拉伯數字允許中文位數混寫（3百、1萬2）；前導零阿拉伯數字=代號（0050/00878），非價位。
ARABIC = r"(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:[百千萬億](?:\d)?)?"
CN_DIGIT = r"[零〇一二兩三四五六七八九]"
CHINESE = rf"(?:{CN_DIGIT}|[十百千萬億兆])+(?:點{CN_DIGIT}+)?"
NUM = rf"(?:{ARABIC}|{CHINESE})"
NUMBER_PATTERN = re.compile(
    rf"(?:"
    rf"(?:新台幣|台幣|NT\$|\$)?\s*{NUM}\s*(?:元|塊|點)|"
    rf"{NUM}\s*(?:萬|千)?\s*張半?|"
    rf"{NUM}\s*(?:%|％|個?百分點|成半?)|"
    rf"百分之\s*{NUM}|"
    rf"{NUM}\s*(?:初頭|出頭|左右|上下|附近)|"
    rf"[一二兩三四五六七八九\d]\s*字頭|"
    rf"[破過上][百千萬億]|"
    rf"[二三四五六七八九]位數|"
    rf"{CN_DIGIT}[百千]{CN_DIGIT}?十?"  # 口語省單位：三百五/五千二
    rf")"
)
# 前導零阿拉伯數字 = 股票/ETF 代號（0050、00878、00981A），不是價位
CODE_LIKE = re.compile(r"^0\d{3,5}")
LINE_PATTERN = re.compile(r"^\[(\d+:[0-5]\d)\]\s*(.*)$")
CSV_FIELDS = ("video_id", "timestamp", "sentence", "number_string")


def find_number_strings(sentence):
    out = []
    for match in NUMBER_PATTERN.finditer(sentence):
        text = match.group(0).strip()
        digits = re.sub(r"^(?:新台幣|台幣|NT\$|\$)\s*", "", text)
        if CODE_LIKE.match(digits):
            continue  # 前導零=代號（0050元 誤報防）
        out.append(text)
    return out


def iter_transcript_rows(path):
    video_id = path.stem
    for line in path.read_text(encoding="utf-8").splitlines():
        match = LINE_PATTERN.match(line)
        if not match:
            continue
        timestamp, sentence = match.groups()
        for number_string in find_number_strings(sentence):
            yield {
                "video_id": video_id,
                "timestamp": timestamp,
                "sentence": sentence,
                "number_string": number_string,
            }


def collect_hotspots(transcripts_dir):
    directory = Path(transcripts_dir)
    rows = []
    for path in sorted(directory.glob("*.txt")):
        if path.name.endswith(".逐字稿.txt"):
            continue
        rows.extend(iter_transcript_rows(path))
    return rows


def write_hotspots(rows, output_path):
    output_path = Path(output_path)
    with output_path.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=CSV_FIELDS)
        writer.writeheader()
        writer.writerows(rows)


def main(argv=None):
    argv = list(sys.argv[1:] if argv is None else argv)
    if len(argv) != 1:
        print(f"FAIL number_hotspots: 用法：{Path(sys.argv[0]).name} <transcripts_dir>", file=sys.stderr)
        return 1
    directory = Path(argv[0])
    if not directory.is_dir():
        print(f"FAIL number_hotspots: 目錄不存在: {directory}", file=sys.stderr)
        return 1
    rows = collect_hotspots(directory)
    output_path = directory / "number-hotspots.csv"
    write_hotspots(rows, output_path)
    if not rows:
        print(f"FAIL number_hotspots: 零命中: {directory}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
