#!/usr/bin/env bash
# 用法：yt_fetch_audio.sh <ids.txt> <out_dir> [--sections <id>=<mm:ss>-<mm:ss>[,...]]

set -u

YT_DLP="/opt/homebrew/bin/yt-dlp"

fail() {
  echo "FAIL yt_fetch_audio: $*" >&2
  exit 1
}

if [[ $# -ne 2 && $# -ne 4 ]]; then
  fail "用法：$0 <ids.txt> <out_dir> [--sections <id>=<mm:ss>-<mm:ss>[,...]]"
fi

ids_file=$1
out_dir=$2
sections_spec=""
if [[ $# -eq 4 ]]; then
  [[ $3 == "--sections" ]] || fail "第三個參數只能是 --sections"
  sections_spec=$4
  [[ -n $sections_spec ]] || fail "--sections 不可為空"
fi

[[ -f $ids_file ]] || fail "ids 檔不存在: $ids_file"
[[ -x $YT_DLP ]] || fail "找不到 yt-dlp: $YT_DLP"
mkdir -p "$out_dir" || fail "無法建立輸出目錄: $out_dir"

section_items=()
if [[ -n $sections_spec ]]; then
  IFS=',' read -r -a section_items <<< "$sections_spec"
  for item in "${section_items[@]}"; do
    section_id=${item%%=*}
    section_range=${item#*=}
    [[ $item == *=* && -n $section_id ]] || fail "sections 格式錯誤: $item"
    [[ $section_id =~ ^[A-Za-z0-9_-]+$ ]] || fail "sections id 格式錯誤: $section_id"
    [[ $section_range =~ ^[0-9]+:[0-5][0-9]-[0-9]+:[0-5][0-9]$ ]] \
      || fail "sections 時間格式錯誤: $item"
  done
fi

failures=()
failure_count=0
while IFS= read -r raw_id || [[ -n $raw_id ]]; do
  id=${raw_id%%#*}
  id=${id#"${id%%[![:space:]]*}"}
  id=${id%"${id##*[![:space:]]}"}
  [[ -n $id ]] || continue
  [[ $id =~ ^[A-Za-z0-9_-]+$ ]] || {
    failures+=("$id (invalid id)")
    failure_count=$((failure_count + 1))
    continue
  }

  matching_ranges=()
  matching_count=0
  if [[ -n $sections_spec ]]; then
    for item in "${section_items[@]}"; do
      section_id=${item%%=*}
      if [[ $section_id == "$id" ]]; then
        matching_ranges+=("${item#*=}")
        matching_count=$((matching_count + 1))
      fi
    done
  fi

  url="https://www.youtube.com/watch?v=$id"
  if [[ $matching_count -gt 0 ]]; then
    part=0
    for section_range in "${matching_ranges[@]}"; do
      part=$((part + 1))
      target="$out_dir/$id.part$part.mp3"
      [[ -f $target ]] && continue
      if ! "$YT_DLP" -x --audio-format mp3 --audio-quality 5 --sleep-requests 1.5 \
          --download-sections "*$section_range" \
          -o "$out_dir/%(id)s.part$part.%(ext)s" "$url"; then
        failures+=("$id.part$part")
        failure_count=$((failure_count + 1))
      fi
    done
  else
    target="$out_dir/$id.mp3"
    [[ -f $target ]] && continue
    if ! "$YT_DLP" -x --audio-format mp3 --audio-quality 5 --sleep-requests 1.5 \
        -o "$out_dir/%(id)s.%(ext)s" "$url"; then
      failures+=("$id")
      failure_count=$((failure_count + 1))
    fi
  fi
done < "$ids_file"

if [[ $failure_count -gt 0 ]]; then
  echo "FAIL audio download: ${failures[*]}" >&2
  exit 1
fi
