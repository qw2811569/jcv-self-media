#!/usr/bin/env bash
# 用法：transcribe_batch.sh <audio_dir> <prompt_file> <out_dir>
# 固定環境：PATH=/opt/homebrew/bin，Python=CommandLineTools python3。

set -u

export PATH="/opt/homebrew/bin:$PATH"
PYTHON="/Library/Developer/CommandLineTools/usr/bin/python3"
FFPROBE="/opt/homebrew/bin/ffprobe"
SCRIPT_DIR=$(cd "$(dirname "$0")" && pwd)
ENGINE="$SCRIPT_DIR/transcribe.py"

fail() {
  echo "FAIL transcribe_batch: $*" >&2
  exit 1
}

[[ $# -eq 3 ]] || fail "用法：$0 <audio_dir> <prompt_file> <out_dir>"
audio_dir=$1
prompt_file=$2
out_dir=$3

[[ -d $audio_dir ]] || fail "音檔目錄不存在: $audio_dir"
[[ -f $prompt_file ]] || fail "prompt 檔不存在: $prompt_file"
[[ -f $ENGINE ]] || fail "generic engine 不存在: $ENGINE"
[[ -x $PYTHON ]] || fail "Python 不存在: $PYTHON"
[[ -x $FFPROBE ]] || fail "ffprobe 不存在: $FFPROBE"
mkdir -p "$out_dir" || fail "無法建立輸出目錄: $out_dir"

log_file="$out_dir/batch.log"
printf 'filename\tduration_s\telapsed_s\trtf\tstatus\n' > "$log_file"

total_seconds="0"
file_count=0
processed=0
skipped=0
failed=0

while IFS= read -r -d '' audio; do
  file_count=$((file_count + 1))
  filename=$(basename "$audio")
  base=${filename%.*}
  duration=$(
    "$FFPROBE" -v error -show_entries format=duration \
      -of default=noprint_wrappers=1:nokey=1 "$audio" 2>/dev/null
  )
  [[ $duration =~ ^[0-9]+([.][0-9]+)?$ ]] || duration="0"
  total_seconds=$(awk -v total="$total_seconds" -v value="$duration" \
    'BEGIN {printf "%.6f", total + value}')

  txt="$out_dir/$base.txt"
  srt="$out_dir/$base.srt"
  plain="$out_dir/$base.逐字稿.txt"
  if [[ -f $txt && -f $srt && -f $plain ]]; then
    skipped=$((skipped + 1))
    printf '%s\t%.3f\t0.000\t0.000\tskip\n' "$filename" "$duration" >> "$log_file"
    continue
  fi

  start=$(
    "$PYTHON" -c 'import time; print(time.time())'
  )
  if "$PYTHON" "$ENGINE" "$audio" --prompt-file "$prompt_file" --out-dir "$out_dir"; then
    status="ok"
    processed=$((processed + 1))
  else
    status="fail"
    failed=$((failed + 1))
  fi
  end=$(
    "$PYTHON" -c 'import time; print(time.time())'
  )
  elapsed=$(awk -v start="$start" -v end="$end" 'BEGIN {printf "%.3f", end - start}')
  rtf=$(awk -v elapsed="$elapsed" -v duration="$duration" \
    'BEGIN {if (duration > 0) printf "%.4f", elapsed / duration; else printf "NA"}')
  printf '%s\t%.3f\t%s\t%s\t%s\n' "$filename" "$duration" "$elapsed" "$rtf" "$status" \
    >> "$log_file"
done < <(
  find "$audio_dir" -maxdepth 1 -type f \( \
    -iname '*.mp3' -o -iname '*.wav' -o -iname '*.m4a' -o -iname '*.flac' \
    -o -iname '*.aac' -o -iname '*.ogg' \
  \) -print0 | sort -z
)

total_minutes=$(awk -v seconds="$total_seconds" 'BEGIN {printf "%.2f", seconds / 60}')
echo "TOTAL minutes=$total_minutes files=$file_count processed=$processed skipped=$skipped failed=$failed"
[[ $failed -eq 0 ]]
