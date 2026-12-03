"""Reproduce the RS-71 redaction of the KGI H1 page from its pinned Git blob. Never save raw input.

Usage: python3 mask-kgi-csrf.py <repo> <new-destination>
Prints only counts, line numbers and SHA-256 digests; never the token value.
"""

import hashlib
import re
import subprocess
import sys
from html import unescape
from pathlib import Path


BLOB = "341aedc94c3bc74a0a4545d782f075ef030641c2"
ORIGINAL_SHA = "231a1c3e31da403b7d8dbe354f912ece532182068065df3fe7cb50e75d32377e"
ORIGINAL_BYTES = 80201
MASK = b"[MASKED-CSRF]"
# The ASP.NET anonymous anti-forgery field is the only known credential-like field on the page.
RULES = (
    rb"""(<input\b[^<>\r\n]*\bname=["']__RequestVerificationToken["'][^<>\r\n]*\bvalue=["'])[A-Za-z0-9_-]{40,}(?=["'])""",
)
# Same eight credential patterns as R105's mask-ustv-csrf.py.
SCAN = (
    r"-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----",
    r"\b(?:sk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{24,}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,}|AIza[0-9A-Za-z_-]{30,}|(?:AKIA|ASIA)[A-Z0-9]{16}|xox[baprs]-[A-Za-z0-9-]{16,})",
    r"\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}",
    r"\b(?:Bearer|Basic)\s+[A-Za-z0-9_.+/=-]{14,}",
    r"""(?:access[_-]?token|refresh[_-]?token|session[_-]?token|auth[_-]?token|client[_-]?secret|api[_-]?key|secret[_-]?key|password|csrf[_-]?token|xsrf[_-]?token|_token)\s*["']?\s*[:=]\s*["'][A-Za-z0-9_+/.=-]{12,}["']""",
    r"""(?:set-cookie|cookie)\s*["']?\s*[:=]\s*["']\w+=[A-Za-z0-9_+/.=-]{12,}""",
    r"""(?:name|id)\s*=\s*["'](?:_token|__requestverificationtoken|(?:csrf|xsrf)[_-]?token)["'][^>]{0,250}\b(?:value|content)\s*=\s*["'][A-Za-z0-9_+/.=-]{12,}["']""",
    r"""https?://[^\s/:'"]+:[^\s/@'"]+@""",
)
WINDOW = 16  # any 16-byte slice of an original value must also be absent


def sha(data):
    return hashlib.sha256(data).hexdigest()


def main():
    if len(sys.argv) != 3:
        return 2
    repo, destination = sys.argv[1:]
    result = subprocess.run(["git", "--no-lazy-fetch", "-C", repo, "cat-file", "blob", BLOB],
                            capture_output=True)
    raw = result.stdout
    if result.returncode or len(raw) != ORIGINAL_BYTES or sha(raw) != ORIGINAL_SHA:
        return 1
    matches = [list(re.finditer(pattern, raw, re.I)) for pattern in RULES]
    if [len(group) for group in matches] != [1]:
        return 1
    originals = {raw[m.end(1):m.end()] for group in matches for m in group}
    lines = sorted({raw.count(b"\n", 0, m.start()) + 1 for group in matches for m in group})
    masked = raw
    replacements = 0
    for value in sorted(originals):
        replacements += masked.count(value)
        masked = masked.replace(value, MASK)
    text = masked.decode("utf-8")
    decoded = unescape(text).encode("utf-8")
    value_hits = sum(masked.count(v) + decoded.count(v) for v in originals)
    window_hits = sum(masked.count(v[i:i + WINDOW]) + decoded.count(v[i:i + WINDOW])
                      for v in originals for i in range(len(v) - WINDOW + 1))
    scan_hits = sum(max(len(re.findall(rule, variant, flags=re.I)) for variant in (text, unescape(text)))
                    for rule in SCAN)
    print(f"lines={lines} replacements={replacements} before_sha256={sha(raw)} "
          f"after_sha256={sha(masked)} after_bytes={len(masked)} original_value_hits={value_hits} "
          f"window_hits={window_hits} scan_hits={scan_hits} mask_markers={masked.count(MASK)}")
    if (replacements != 1 or masked.count(b"\n") != raw.count(b"\n") or value_hits
            or window_hits or scan_hits or masked.count(MASK) != 1):
        return 1
    with Path(destination).open("xb") as out:  # refuse to overwrite anything
        out.write(masked)
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (OSError, UnicodeError):
        # No exception message, traceback, or subprocess stderr can expose input.
        raise SystemExit(1) from None
