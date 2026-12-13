"""Read release program evidence from pinned local Git objects. Never import the program."""
from datetime import datetime, timedelta, timezone
import hashlib
import re
import subprocess


PROGRAM_PATH = "podcast/tools/compute-verdicts.mjs"
OBJECT_ID = re.compile(r"(?:[0-9a-f]{40}|[0-9a-f]{64})\Z")
DEFAULT = re.compile(
    r"^const LARGE_HIT_PP = \(\(\) => \{\n"
    + re.escape(r"  const m = String(sourceContracts.large_hit_rule || '').match(/>=\s*(\d+(?:\.\d+)?)\s*pp/)")
    + r"\n  return m \? Number\(m\[1\]\) : (?P<minimum>[0-9]+(?:\.[0-9]+)?)\n\}\)\(\)$", re.M)
UPGRADE = re.compile(
    r"^const largeHitUpgrade = \(verdict, excess, trace, label, profile\) => \{\n"
    r"  if \(profile\?\.large_hit_policy === 'none'\) \{\n"
    r"    trace\.push\(`[^`\n]*`\)\n    return verdict\n  \}\n"
    r"  if \(verdict !== '中' \|\| Math\.abs\(excess\) < LARGE_HIT_PP\) return verdict\n"
    r"  trace\.push\(`[^`\n]*`\)\n  return '大中'\n\}$", re.M)


def program_default(pin, episode, released, proof):
    """Return (source, default, conflict reason). Preserve proven identity on failure."""
    if not isinstance(pin, dict):
        return None, None, "missing_release_program"
    ref = {key: pin.get(key) for key in ("episode", "podcast_commit", "path", "blob_sha")}
    commit, blob = ref["podcast_commit"], ref["blob_sha"]
    if (ref["episode"] != episode or ref["path"] != PROGRAM_PATH
            or not all(isinstance(oid, str) and OBJECT_ID.fullmatch(oid) for oid in (commit, blob))):
        return ref, None, "invalid_release_program_pin"

    def cat(*args, input_bytes=None):
        return git("cat-file", *args, input_bytes=input_bytes)

    def git(*args, input_bytes=None):
        return subprocess.check_output(
            ["git", "--no-replace-objects", "-C", pin["repo"], *args],
            input=input_bytes, stderr=subprocess.DEVNULL)

    try:
        if cat("-t", commit).strip() != b"commit":
            return ref, None, "invalid_release_program_pin"
        obj = cat("--batch-check=%(objectname) %(objecttype)",
                  input_bytes=f"{commit}:{PROGRAM_PATH}\n".encode()).decode().strip()
        if obj != blob + " blob":
            return ref, None, "release_program_blob_mismatch"
        raw = cat("blob", blob)
        digest = hashlib.new("sha1" if len(blob) == 40 else "sha256")
        digest.update(f"blob {len(raw)}\0".encode())
        digest.update(raw)
        if digest.hexdigest() != blob:
            return ref, None, "release_program_blob_mismatch"
        header = cat("commit", commit).partition(b"\n\n")[0]
        timestamp, = re.findall(rb"^committer [^\n]+ ([0-9]+) [+-][0-9]{4}$", header, re.M)
        committed = datetime.fromtimestamp(int(timestamp), timezone.utc)
    except (KeyError, TypeError, ValueError, OSError, OverflowError, subprocess.CalledProcessError):
        return ref, None, "release_program_object_unavailable"
    ref.update(kind="git_object", sha256=hashlib.sha256(raw).hexdigest(),
               mtime=None, committed_at=committed.isoformat())
    if not isinstance(released, str) or not isinstance(proof, dict) or not proof:
        return ref, None, "release_time_unproven"
    try:
        release_time = datetime.fromisoformat(released.replace("Z", "+00:00"))
    except ValueError:
        return ref, None, "release_time_unproven"
    if pin.get("released_at", released) != released:
        return ref, None, "release_time_mismatch"
    if release_time.tzinfo is None:
        return ref, None, "release_time_unproven"
    ref.update(released_at=released, release_ref=proof)
    if committed >= release_time:
        return ref, None, "release_program_not_before_release"
    history = pin.get("history_commit")
    if not isinstance(history, str) or not OBJECT_ID.fullmatch(history):
        return ref, None, "program_commit_unproven"
    ref["history_commit"] = history
    # Git commit times have second precision. Exclude the release instant itself.
    cutoff = (release_time - timedelta(microseconds=1)).isoformat(timespec="seconds")
    try:
        latest = git("log", "-1", "--first-parent", "--format=%H", "--before=" + cutoff,
                     history, "--", PROGRAM_PATH).decode().strip()
    except (OSError, subprocess.CalledProcessError):
        return ref, None, "program_commit_unproven"
    if latest != commit:
        return ref, None, "release_program_not_latest"
    try:
        source = raw.decode("utf-8")
        default, = DEFAULT.finditer(source)
        upgrade, = UPGRADE.finditer(source)
        if float(default["minimum"]) <= 0:
            raise ValueError()
    except (ValueError, UnicodeError):
        return ref, None, "unsupported_release_program"
    ref["lines"] = [[source.count("\n", 0, match.start()) + 1, source.count("\n", 0, match.end()) + 1]
                    for match in (default, upgrade)]
    return ref, default["minimum"], None
