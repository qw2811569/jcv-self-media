#!/bin/zsh
# Build a display-sized copy of root's illustrations for inline embedding.
# Reads assets/industry-ink/*.png (root's originals, never modified) and writes
# assets/industry-ink/display/*.jpg plus display-manifest.json.
# Requires macOS `sips`. Re-runnable; output is fully determined by the inputs.
set -euo pipefail
INK="$(cd "$(dirname "$0")" && pwd)"
OUT="$INK/display"
WIDTH=1100
QUALITY=55
command -v sips >/dev/null || { echo "sips not found; display tier not built" >&2; exit 1; }
mkdir -p "$OUT"
entries=""
for src in "$INK"/*.png; do
  base="${src:t:r}"
  dst="$OUT/$base.jpg"
  sips -s format jpeg -s formatOptions "$QUALITY" -Z "$WIDTH" "$src" --out "$dst" >/dev/null
  [ -s "$dst" ] || { echo "empty output for $base" >&2; exit 1; }
  bytes=$(stat -f%z "$dst")
  sha=$(shasum -a 256 "$dst" | cut -d' ' -f1)
  srcsha=$(shasum -a 256 "$src" | cut -d' ' -f1)
  entries="$entries{\"asset\":\"$base.png\",\"file\":\"$base.jpg\",\"bytes\":$bytes,\"sha256\":\"$sha\",\"source_sha256\":\"$srcsha\"},"
done
printf '{\n "built_by": "Claude, from root originals; originals unmodified",\n "tool": "sips -Z %s -s formatOptions %s",\n "files": [%s]\n}\n' "$WIDTH" "$QUALITY" "${entries%,}" > "$OUT/display-manifest.json"
node -e "const m=require('$OUT/display-manifest.json');console.log(m.files.length+' display files, '+m.files.reduce((a,f)=>a+f.bytes,0)+' bytes total')"
