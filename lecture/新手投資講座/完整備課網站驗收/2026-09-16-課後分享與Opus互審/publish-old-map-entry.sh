#!/usr/bin/env bash
# One-file navigation update. Does not alter nginx, authentication, services or the old release.
set -Eeuo pipefail

mode="${1:?replay or publish}"
index_hash="${2:?new index HTML SHA256}"
[[ "$mode" == replay || "$mode" == publish ]]
[[ "$index_hash" =~ ^[0-9a-f]{64}$ ]]
source_html=/tmp/old-map-entry-20260916.html
receipt=/tmp/old-map-entry-replay-20260916.receipt
site=/var/www/podcast-dashboard/industry-map
expected=/var/www/podcast-dashboard/industry-map-1be42c5cdd5b85b299fb988f2e8ab74b1f2890b861cbc190c43df9648a493b35
baseline_index=162691b653a3fbe798aa25bdc0ff4214f0de36e3c3cea1f1736e9dd25e729d27
release="/var/www/podcast-dashboard/industry-map-$index_hash"
next="$site.next-entry-20260916"

hash_file() { sha256sum "$1" | cut -d ' ' -f1; }
hash_other_files() {
  # Relative names make an exact copy comparable at a different absolute location.
  (cd "$1" && find . -type f ! -path './index.html' -print0 | LC_ALL=C sort -z | xargs -0 -r sha256sum | sha256sum | cut -d ' ' -f1)
}
assert_plain_tree() {
  local unexpected tree_root
  # The active release is itself a symlink; inspect its resolved directory while
  # still rejecting every nonregular/non-directory entry inside that directory.
  tree_root="$(readlink -f "$1")" || return 1
  [[ -d "$tree_root" ]] || return 1
  unexpected="$(find "$tree_root" ! -type f ! -type d -print -quit)" || return 1
  [[ -z "$unexpected" ]]
}
assert_baseline() {
  local pointer="$1" target="$2" actual
  [[ -L "$pointer" && "$(readlink -f "$pointer")" == "$target" ]] || return 1
  [[ -f "$target/index.html" && ! -L "$target/index.html" ]] || return 1
  [[ "$(hash_file "$target/index.html")" == "$baseline_index" ]] || return 1
  assert_plain_tree "$target" || return 1
  actual="$(hash_other_files "$target")" || return 1
  [[ "$actual" == "$baseline_others" ]]
}
assert_release() {
  local target="$1" actual
  assert_plain_tree "$target" || return 1
  [[ -f "$target/index.html" && ! -L "$target/index.html" ]] || return 1
  [[ "$(hash_file "$target/index.html")" == "$index_hash" ]] || return 1
  actual="$(hash_other_files "$target")" || return 1
  [[ "$actual" == "$baseline_others" ]]
}
overlay_index() {
  local target="$1"
  # Only this exact index path is replaced. Atomic replacement also avoids modifying
  # other files if the copied baseline index happens to share a hardlink inode.
  [[ ! -e "$target/.index-entry-20260916" && ! -L "$target/.index-entry-20260916" ]] || return 1
  cp -- "$source_html" "$target/.index-entry-20260916"
  chmod 644 "$target/.index-entry-20260916"
  mv -Tf "$target/.index-entry-20260916" "$target/index.html"
}
restore_pointer() {
  local pointer="$1" target="$2" pending="$3"
  [[ ! -e "$pending" && ! -L "$pending" ]] || return 1
  ln -s "$target" "$pending"
  mv -Tf "$pending" "$pointer"
  assert_baseline "$pointer" "$target"
}
rollback() {
  trap - ERR
  if restore_pointer "$site" "$expected" "$next"; then
    printf 'ROLLED_BACK %s\n' "$expected" >&2
  else
    printf 'ROLLBACK_FAILED pointer=%s expected=%s\n' "$site" "$expected" >&2
    return 1
  fi
}

[[ -f "$source_html" && ! -L "$source_html" ]]
[[ "$(hash_file "$source_html")" == "$index_hash" ]]
script_hash="$(hash_file "${BASH_SOURCE[0]}")"
# Capture the live regular-file baseline, then bind it to the replay receipt.
# Known target and index SHA are checked before any staging copy or pointer change.
[[ -L "$site" && "$(readlink -f "$site")" == "$expected" ]]
[[ "$(hash_file "$expected/index.html")" == "$baseline_index" ]]
assert_plain_tree "$expected"
baseline_others="$(hash_other_files "$expected")"
assert_baseline "$site" "$expected"

if [[ "$mode" == replay ]]; then
  stage="$(mktemp -d /tmp/old-map-entry-replay.XXXXXX)"
  mkdir "$stage/new" "$stage/baseline-copy"
  cp -a "$expected/." "$stage/new/"
  cp -a "$expected/." "$stage/baseline-copy/"
  ln -s "$stage/baseline-copy" "$stage/baseline-pointer"
  assert_baseline "$stage/baseline-pointer" "$stage/baseline-copy"
  printf 'mutation\n' > "$stage/baseline-copy/.baseline-entry-mutation"
  if assert_baseline "$stage/baseline-pointer" "$stage/baseline-copy"; then exit 1; fi
  printf 'NEGATIVE_BASELINE_TREE_REJECTED\n'
  overlay_index "$stage/new"
  assert_release "$stage/new"
  printf 'OTHER_FILES_UNCHANGED %s\n' "$baseline_others"
  printf 'mutation\n' > "$stage/new/.unexpected-file"
  if assert_release "$stage/new"; then exit 1; fi
  rm -- "$stage/new/.unexpected-file"
  printf 'NEGATIVE_EXTRA_FILE_REJECTED\n'
  ln -s index.html "$stage/new/.unexpected-link"
  if assert_release "$stage/new"; then exit 1; fi
  rm -- "$stage/new/.unexpected-link"
  printf 'NEGATIVE_SYMLINK_REJECTED\n'
  assert_release "$stage/new"
  ln -s "$expected" "$stage/active"
  if assert_baseline "$stage/active" "$stage/new"; then exit 1; fi
  printf 'NEGATIVE_BASELINE_POINTER_REJECTED\n'
  ln -s "$stage/new" "$stage/next"
  mv -Tf "$stage/next" "$stage/active"
  assert_release "$stage/active"
  # Mutate the staged index and trigger the actual rollback function via ERR.
  printf '\nnegative-readback\n' >> "$stage/new/index.html"
  set +e
  (
    set -e
    site="$stage/active"
    next="$stage/rollback"
    trap 'rollback; exit 97' ERR
    assert_release "$site"
  )
  rollback_rc=$?
  set -e
  [[ "$rollback_rc" == 97 ]]
  assert_baseline "$stage/active" "$expected"
  printf 'NEGATIVE_POST_SWITCH_ROLLBACK_PASS\n'
  assert_baseline "$site" "$expected"
  [[ -f "$source_html" && ! -L "$source_html" && "$(hash_file "$source_html")" == "$index_hash" ]]
  [[ ! -L "$receipt" && ( ! -e "$receipt" || -f "$receipt" ) ]]
  printf '%s\n%s\n%s\n' "$index_hash" "$baseline_others" "$script_hash" > "$stage/receipt"
  chmod 644 "$stage/receipt"
  mv -Tf "$stage/receipt" "$receipt"
  printf 'REPLAY_PASS index=%s baseline_others=%s script=%s stage=%s\n' "$index_hash" "$baseline_others" "$script_hash" "$stage"
  exit
fi

[[ -f "$receipt" && ! -L "$receipt" && $(wc -l < "$receipt") -eq 3 ]]
[[ "$(sed -n '1p' "$receipt")" == "$index_hash" ]]
[[ "$(sed -n '2p' "$receipt")" == "$baseline_others" ]]
[[ "$(sed -n '3p' "$receipt")" == "$script_hash" ]]
[[ ! -e "$release" && ! -L "$release" && ! -e "$next" && ! -L "$next" ]]
mkdir "$release"
chmod 755 "$release"
cp -a "$expected/." "$release/"
overlay_index "$release"
assert_release "$release"
assert_baseline "$site" "$expected"
ln -s "$release" "$next"
mv -Tf "$next" "$site"
trap 'rollback; exit 97' ERR
[[ "$(readlink -f "$site")" == "$release" ]]
assert_release "$site"
trap - ERR
printf 'PUBLISH_PASS index=%s release=%s unchanged_others=%s rollback=%s\n' "$index_hash" "$release" "$baseline_others" "$expected"
