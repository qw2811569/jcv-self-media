#!/usr/bin/env bash
# Nine-file student materials and public course release. Preserve baseline assets, services and previous release.
set -euo pipefail

mode="${1:?replay or publish}"
bundle_hash="${2:?archive SHA256}"
[[ "$mode" == replay || "$mode" == publish ]]
[[ "$bundle_hash" =~ ^[0-9a-f]{64}$ ]]
archive=/tmp/course-market-wide-release-20260916.tar
manifest=/tmp/course-market-wide-release-20260916.sha256
receipt=/tmp/course-market-wide-replay-20260916.sha256
baseline_manifest=/tmp/course-market-wide-baseline-20260916.sha256
validator=/tmp/validate-course-market-wide.py
script_hash="$(sha256sum "$0" | cut -d ' ' -f1)"
validator_hash="$(sha256sum "$validator" | cut -d ' ' -f1)"
site=/var/www/invest-class-public/current
expected=/var/www/invest-class-public/releases/18867f39e6025543e58189fe010e4b6c75c259565c429e2e777fe15ed7206f8a
baseline_tree=60384364bed9410e35ee8dd8532e5ae1186dd07da22d5c2e68c56c903890be62
baseline_index=b137f33bd638fcb692ce741ad2e97f27bf4a21c115d78413afc9de5945c82c39
release="/var/www/invest-class-public/releases/$bundle_hash"
next="$site.next-course-market-wide"
files=(index.html course/index.html host/index.html signup/index.html dashboard/index.html materials/after-class.html materials/classroom.html materials/pen-market-game.html materials/market-observer.html)

assert_baseline() {
  local pointer="$1" target="$2"
  [[ -L "$pointer" ]] || return 1
  [[ "$(readlink -f "$pointer")" == "$target" ]] || return 1
  [[ "$(sha256sum "$target/index.html" | cut -d ' ' -f1)" == "$baseline_index" ]] || return 1
  [[ "$(cd "$target" && find . -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum | sha256sum | cut -d ' ' -f1)" == "$baseline_tree" ]] || return 1
}

validate_members() {
  local candidate="$1" item
  local -a actual allowed declared
  mapfile -t actual < <(tar -tf "$candidate" | LC_ALL=C sort)
  [[ ${#actual[@]} -eq ${#files[@]} ]] || return 1
  for item in "${actual[@]}"; do
    case "$item" in
      index.html|course/index.html|host/index.html|signup/index.html|dashboard/index.html|materials/after-class.html|materials/classroom.html|materials/pen-market-game.html|materials/market-observer.html) ;;
      *) return 1 ;;
    esac
  done
  mapfile -t allowed < <(printf '%s\n' "${files[@]}" | LC_ALL=C sort)
  mapfile -t declared < <(cut -c67- "$manifest" | LC_ALL=C sort)
  [[ "${actual[*]}" == "${allowed[*]}" && "${declared[*]}" == "${allowed[*]}" ]] || return 1
  # Reject directories, links, devices and every other nonregular member.
  tar -tvf "$candidate" | awk 'substr($1,1,1)!="-" {bad=1} END{exit bad}' || return 1
}

validate_stage() {
  python3 "$validator" stage "$1" "$manifest" "$baseline_manifest"
}

restore_pointer() {
  local pointer="$1" target="$2" pending="$3"
  [[ ! -e "$pending" && ! -L "$pending" ]] || return 1
  ln -s "$target" "$pending"
  mv -Tf "$pending" "$pointer"
  [[ "$(readlink -f "$pointer")" == "$target" ]]
}

rollback() {
  trap - ERR
  restore_pointer "$site" "$expected" "$next"
  printf 'ROLLED_BACK %s\n' "$expected" >&2
}

[[ -f "$archive" && ! -L "$archive" && -f "$manifest" && ! -L "$manifest" ]]
[[ -f "$baseline_manifest" && ! -L "$baseline_manifest" && -f "$validator" && ! -L "$validator" ]]
[[ "$(sha256sum "$archive" | cut -d ' ' -f1)" == "$bundle_hash" ]]
[[ $(wc -l < "$manifest") -eq ${#files[@]} ]]
[[ $(grep -Ec '^[0-9a-f]{64}  [A-Za-z0-9./-]+$' "$manifest") -eq ${#files[@]} ]]
[[ "$(sha256sum "$baseline_manifest" | cut -d ' ' -f1)" == "$baseline_tree" ]]
assert_baseline "$site" "$expected"
# Copied baseline must not route extraction or permission updates through links.
[[ -z "$(find "$expected" -type l -print -quit)" ]]
validate_members "$archive"
python3 "$validator" archive "$archive" "$manifest"
manifest_hash="$(sha256sum "$manifest" | cut -d ' ' -f1)"
receipt_value="$(printf '%s\n' "$bundle_hash" "$manifest_hash" "$script_hash" "$validator_hash" "$baseline_tree" | sha256sum | cut -d ' ' -f1)"

if [[ "$mode" == replay ]]; then
  stage="$(mktemp -d /tmp/course-market-wide-replay.XXXXXX)"
  mkdir "$stage/baseline-copy"
  cp -a "$expected/." "$stage/baseline-copy/"
  ln -s "$stage/baseline-copy" "$stage/baseline-pointer"
  assert_baseline "$stage/baseline-pointer" "$stage/baseline-copy"
  printf "mutation\n" > "$stage/baseline-copy/tree-mutation-test.txt"
  if assert_baseline "$stage/baseline-pointer" "$stage/baseline-copy"; then exit 1; fi
  printf "NEGATIVE_BASELINE_TREE_REJECTED\n"
  mkdir "$stage/new"
  cp -a "$expected/." "$stage/new/"
  tar -xf "$archive" -C "$stage/new"
  (cd "$stage/new" && sha256sum -c "$manifest")
  validate_stage "$stage/new"
  find "$stage/new" -type d -exec chmod 755 {} +
  find "$stage/new" -type f -exec chmod 644 {} +
  # Exercise private leakage and whole-stage contamination before any active switch.
  cp -a "$stage/new" "$stage/bad-private"
  printf '\n<!-- PRIVATE-SPEAKER-NOTES: DO-NOT-DEPLOY -->\n' >> "$stage/bad-private/materials/market-observer.html"
  if validate_stage "$stage/bad-private" >/dev/null 2>&1; then exit 1; fi
  printf 'NEGATIVE_PRIVATE_STAGE_REJECTED\n'
  cp -a "$stage/new" "$stage/bad-extra"
  printf 'unexpected\n' > "$stage/bad-extra/unexpected.md"
  if validate_stage "$stage/bad-extra" >/dev/null 2>&1; then exit 1; fi
  printf 'NEGATIVE_EXTRA_STAGE_REJECTED\n'
  cp -a "$stage/new" "$stage/bad-preserved"
  printf 'mutation\n' >> "$stage/bad-preserved/assets/invest-class-v2.css"
  if validate_stage "$stage/bad-preserved" >/dev/null 2>&1; then exit 1; fi
  printf 'NEGATIVE_PRESERVED_ASSET_REJECTED\n'
  ln -s "$expected" "$stage/active"
  # A real pointer to the wrong target must be rejected before any site mutation.
  if assert_baseline "$stage/active" "$stage/new"; then
    printf 'NEGATIVE_BASELINE_FAILED\n' >&2
    exit 1
  fi
  printf 'NEGATIVE_BASELINE_REJECTED\n'
  # Same regular members, one renamed outside the allowlist: exercise tar parsing.
  tar -cf "$stage/nonallowlisted.tar" --transform='s|^materials/market-observer.html$|unexpected.md|' -C "$stage/new" "${files[@]}"
  if validate_members "$stage/nonallowlisted.tar"; then
    printf 'NEGATIVE_ARCHIVE_FAILED\n' >&2
    exit 1
  fi
  printf 'NEGATIVE_ARCHIVE_REJECTED\n'
  tar -cf "$stage/missing.tar" -C "$stage/new" "${files[@]:0:8}"
  if validate_members "$stage/missing.tar"; then exit 1; fi
  printf 'NEGATIVE_MISSING_MEMBER_REJECTED\n'
  tar -cf "$stage/duplicate.tar" -C "$stage/new" "${files[@]:0:8}" index.html
  if validate_members "$stage/duplicate.tar"; then exit 1; fi
  printf 'NEGATIVE_DUPLICATE_MEMBER_REJECTED\n'
  mkdir -p "$stage/link/materials"
  ln -s index.html "$stage/link/materials/market-observer.html"
  tar -cf "$stage/symlink.tar" -C "$stage/new" "${files[@]:0:8}" -C "$stage/link" materials/market-observer.html
  if validate_members "$stage/symlink.tar"; then exit 1; fi
  printf 'NEGATIVE_SYMLINK_REJECTED\n'
  head -n 8 "$manifest" > "$stage/missing.sha256"
  if (manifest="$stage/missing.sha256"; validate_members "$archive"); then exit 1; fi
  printf 'NEGATIVE_MANIFEST_REJECTED\n'
  awk 'NR==1 {$1="0000000000000000000000000000000000000000000000000000000000000000"; print $1 "  " $2; next} {print}' "$manifest" > "$stage/bad-hash.sha256"
  if (cd "$stage/new" && sha256sum -c "$stage/bad-hash.sha256" >/dev/null 2>&1); then exit 1; fi
  printf 'NEGATIVE_CONTENT_HASH_REJECTED\n'
  ln -s "$stage/new" "$stage/next"
  mv -Tf "$stage/next" "$stage/active"
  [[ "$(readlink -f "$stage/active")" == "$stage/new" ]]
  (cd "$stage/active" && sha256sum -c "$manifest")
  # Exercise the actual ERR rollback function on a private pointer after a failed readback.
  set +e
  (
    set -e
    site="$stage/active"
    next="$stage/rollback"
    trap 'rollback; exit 97' ERR
    cd "$site"
    sha256sum -c "$stage/bad-hash.sha256" >/dev/null 2>&1
  )
  rollback_rc=$?
  set -e
  [[ "$rollback_rc" == 97 ]]
  assert_baseline "$stage/active" "$expected"
  printf 'NEGATIVE_POST_SWITCH_ROLLBACK_PASS\n'
  assert_baseline "$site" "$expected"
  [[ ! -L "$receipt" && ( ! -e "$receipt" || -f "$receipt" ) ]]
  # A prior non-root receipt in sticky /tmp is protected from root O_CREAT.
  # Write inside our private stage and atomically replace only this exact receipt.
  printf '%s\n' "$receipt_value" > "$stage/replay-receipt.sha256"
  chmod 644 "$stage/replay-receipt.sha256"
  mv -Tf "$stage/replay-receipt.sha256" "$receipt"
  [[ -f "$receipt" && ! -L "$receipt" && "$(cat "$receipt")" == "$receipt_value" ]]
  printf 'REPLAY_PASS %s stage=%s\n' "$bundle_hash" "$stage"
  exit
fi

[[ -f "$receipt" && ! -L "$receipt" && "$(cat "$receipt")" == "$receipt_value" ]]
[[ ! -e "$release" && ! -L "$release" && ! -e "$next" && ! -L "$next" ]]
mkdir "$release"
cp -a "$expected/." "$release/"
tar -xf "$archive" -C "$release"
(cd "$release" && sha256sum -c "$manifest")
validate_stage "$release"
find "$release" -type d -exec chmod 755 {} +
find "$release" -type f -exec chmod 644 {} +
# Recheck immediately before the atomic pointer change; do not replace another release.
assert_baseline "$site" "$expected"
ln -s "$release" "$next"
mv -Tf "$next" "$site"
trap 'rollback; exit 97' ERR
[[ "$(readlink -f "$site")" == "$release" ]]
(cd "$site" && sha256sum -c "$manifest")
validate_stage "$site"
trap - ERR
printf 'PUBLISH_PASS %s rollback=%s\n' "$release" "$expected"
