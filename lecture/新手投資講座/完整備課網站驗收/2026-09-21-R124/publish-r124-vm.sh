#!/usr/bin/env bash
set -euo pipefail

# Publish only the R124 files that changed after the frozen R81 public release.
# The remote current pointer is never edited in place: copy the live release,
# replace the declared files, verify every hash, then switch atomically.

ROOT_DIR="$(cd "$(dirname "$0")/../.." && pwd)"
OUT_DIR="$(cd "$(dirname "$0")" && pwd)"
STAGE="${TMPDIR:-/tmp}/course-r124-hub-public-stage"
REMOTE="jcv-dev"
REMOTE_STAGE="/tmp/course-r124-hub-public-stage"
APPROVED_MANIFEST_SHA_FILE="$OUT_DIR/replay-approved-manifest.sha256"

rm -rf "$STAGE"
mkdir -p "$STAGE/materials" "$STAGE/course" "$STAGE/signup" "$STAGE/host" "$STAGE/dashboard"
cp "$ROOT_DIR/分享教材/course-hub.html" "$STAGE/materials/course-hub.html"
cp "$ROOT_DIR/分享教材/classroom.html" "$STAGE/materials/classroom.html"
cp "$ROOT_DIR/分享教材/after-class.html" "$STAGE/materials/after-class.html"
cp "$ROOT_DIR/分享教材/arrival.html" "$STAGE/materials/arrival.html"
cp "$ROOT_DIR/分享教材/market-observer.html" "$STAGE/materials/market-observer.html"
cp "$ROOT_DIR/分享教材/pen-market-game.html" "$STAGE/materials/pen-market-game.html"
cp "$ROOT_DIR/分享教材/valuation-ai-ccl.html" "$STAGE/materials/valuation-ai-ccl.html"
cp "$ROOT_DIR/新手投資講座-招生簡章-2026-09-20.pdf" "$STAGE/materials/招生簡章-2026-09-20.pdf"
cp "$ROOT_DIR/新手投資講座-課程內容.html" "$STAGE/course/index.html"
cp "$ROOT_DIR/新手投資講座-報名資訊.html" "$STAGE/signup/index.html"
cp "$ROOT_DIR/新手投資講座-講師介紹.html" "$STAGE/host/index.html"
cp "$ROOT_DIR/新手投資講座-持倉看板.html" "$STAGE/dashboard/index.html"

(cd "$STAGE" && sha256sum \
  materials/course-hub.html materials/classroom.html materials/after-class.html materials/arrival.html materials/market-observer.html materials/pen-market-game.html materials/valuation-ai-ccl.html materials/招生簡章-2026-09-20.pdf \
  course/index.html signup/index.html host/index.html dashboard/index.html \
  > manifest.sha256)
# R124：tar 直接串進 ssh，本機不留 payload 副本。
# tee 一份給 sha256sum，讓「送出去的 bytes」與「遠端收到的 bytes」可以對帳；
# 真正的完整性仍由遠端 sha256sum -c manifest.sha256 逐檔驗。
manifest_sha="$(sha256sum "$STAGE/manifest.sha256" | awk '{print $1}')"
# Publishing deliberately restages from current source bytes.  Those bytes must
# still equal the manifest that passed replay; otherwise fail before any remote
# mutation.  The replay operator writes the approved digest after replay.
test -f "$APPROVED_MANIFEST_SHA_FILE" \
  || { echo "缺 replay 核准雜湊：$APPROVED_MANIFEST_SHA_FILE" >&2; exit 1; }
approved_manifest_sha="$(awk 'NF {print $1; exit}' "$APPROVED_MANIFEST_SHA_FILE")"
test "${#approved_manifest_sha}" -eq 64 \
  || { echo "replay 核准雜湊長度不是64：$approved_manifest_sha" >&2; exit 1; }
case "$approved_manifest_sha" in
  *[!0-9a-f]*) echo "replay 核准雜湊格式錯誤：$approved_manifest_sha" >&2; exit 1 ;;
esac
test "$manifest_sha" = "$approved_manifest_sha" \
  || { echo "restage內容漂移：replay=$approved_manifest_sha restage=$manifest_sha" >&2; exit 1; }
ssh "$REMOTE" "rm -rf '$REMOTE_STAGE' && mkdir -p '$REMOTE_STAGE'"
scp "$STAGE/manifest.sha256" "$REMOTE:$REMOTE_STAGE/manifest.sha256"
COPYFILE_DISABLE=1 tar --no-xattrs -C "$STAGE" -cf - . \
  | tee >(sha256sum | awk '{print $1}' > "$STAGE/.payload-local.sha") \
  | ssh "$REMOTE" "cat > '$REMOTE_STAGE/payload.tar'"
payload_sha="$(cat "$STAGE/.payload-local.sha")"
remote_payload_sha="$(ssh "$REMOTE" "sha256sum '$REMOTE_STAGE/payload.tar' | awk '{print \$1}'")"
test "$payload_sha" = "$remote_payload_sha" \
  || { echo "payload 串流後兩端 sha 不同：本機 $payload_sha 遠端 $remote_payload_sha" >&2; exit 1; }

remote_json="$(ssh "$REMOTE" 'bash -s' -- "$REMOTE_STAGE" <<'REMOTE_SCRIPT'
set -euo pipefail
stage="$1"
root=/var/www/invest-class-public
current="$(readlink -f "$root/current")"
baseline="$(basename "$current")"
test "$baseline" = "d4f2bbfd1aeba2a6b49ef4562bdd2829f9d5d5661b5eef53e09853fa6dda1829"
test -d "$current"
test -f "$stage/payload.tar"
test -f "$stage/manifest.sha256"

payload_sha="$(sha256sum "$stage/payload.tar" | awk '{print $1}')"
manifest_sha="$(sha256sum "$stage/manifest.sha256" | awk '{print $1}')"
release_id="$(printf '%s\n%s\n%s\n' "$baseline" "$payload_sha" "$manifest_sha" | sha256sum | awk '{print $1}')"
release="$root/releases/$release_id"
next="$root/current.next-r124"
test ! -e "$release" && test ! -L "$release"
test ! -e "$next" && test ! -L "$next"

mkdir "$release"
cp -a "$current/." "$release/"
tar -xf "$stage/payload.tar" -C "$release"
(cd "$release" && sha256sum -c "$stage/manifest.sha256")

cat > "$release/.jcv-r124-release.json" <<EOF
{
  "release_id": "$release_id",
  "baseline_release": "$baseline",
  "payload_sha256": "$payload_sha",
  "manifest_sha256": "$manifest_sha",
  "changed": [
    "materials/course-hub.html",
    "materials/classroom.html",
    "materials/after-class.html",
    "materials/arrival.html",
    "materials/market-observer.html",
    "materials/pen-market-game.html",
    "materials/valuation-ai-ccl.html",
    "materials/招生簡章-2026-09-20.pdf",
    "course/index.html",
    "signup/index.html",
    "host/index.html",
    "dashboard/index.html"
  ]
}
EOF
ln -s "$release" "$next"
mv -Tf "$next" "$root/current"
test "$(readlink -f "$root/current")" = "$release"
(cd "$release" && sha256sum -c "$stage/manifest.sha256")
printf '{"release_id":"%s","baseline_release":"%s","payload_sha256":"%s","manifest_sha256":"%s","current":"%s"}\n' \
  "$release_id" "$baseline" "$payload_sha" "$manifest_sha" "$(readlink -f "$root/current")"
REMOTE_SCRIPT
)"

printf '%s\n' "$remote_json" > "$OUT_DIR/remote-publish.json"
printf '%s\n' "$remote_json" > "$OUT_DIR/remote-publish.json.tmp"
python3 - "$OUT_DIR/remote-publish.json.tmp" "$OUT_DIR/remote-publish.json" "$STAGE/manifest.sha256" "$payload_sha" <<'PY'
import json, pathlib, sys
raw = pathlib.Path(sys.argv[1]).read_text().strip().splitlines()[-1]
data = json.loads(raw)
data['local_manifest'] = pathlib.Path(sys.argv[3]).read_text().splitlines()
data['local_payload_sha256'] = sys.argv[4]
data['payload_streamed'] = True
data['payload_local_copy'] = False
pathlib.Path(sys.argv[2]).write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n')
PY
rm -f "$OUT_DIR/remote-publish.json.tmp"
printf 'VM_R124_PUBLISH_PASS %s\n' "$OUT_DIR/remote-publish.json"
