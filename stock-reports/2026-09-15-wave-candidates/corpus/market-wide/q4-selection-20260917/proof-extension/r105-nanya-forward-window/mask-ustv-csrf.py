"""Reproduce the corrected D14 redaction of the pinned P4 blob. Never save raw input."""

import hashlib
import re
import subprocess
import sys
from html import unescape
from pathlib import Path


P4 = "334e73dae8b903722361da59bd8a52220c180a40"
ARCHIVE = "lecture/新手投資講座/industry-map/archive/legacy-929"
SOURCE = "q4-selection-20260917/proof-extension/r105-nanya-forward-window/ustv-20260903.html"
ORIGINAL_SHA = "1530ebbbce695784fecc87123bd85430a79dc9d0072eda939f5893013282b374"
RULES = (
    rb"""(<meta\s+name=["']csrf-token["']\s+content=["'])[A-Za-z0-9]{40}(?=["'])""",
    rb"""(<input\b[^<>\r\n]*\bname=["']_token["'][^<>\r\n]*\bvalue=["'])[A-Za-z0-9]{40}(?=["'])""",
    rb"""(["']X-CSRF-TOKEN["']\s*:\s*["'])[A-Za-z0-9]{40}(?=["'])""",
    rb"""((?<![\w-])["']_token["']\s*:\s*["'])[A-Za-z0-9]{40}(?=["'])""",
    rb"""(\b(?:ajax_token|search_ajax_token|idle_ajax_token)\s*=\s*["'])[A-Za-z0-9]{40}(?=["'])""",
)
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


def sha(data):
    return hashlib.sha256(data).hexdigest()


def main():
    if len(sys.argv) != 3:
        return 2
    p4, destination = sys.argv[1:]
    result = subprocess.run(
        ["git", "--no-lazy-fetch", "-C", p4, "show", f"{P4}:{ARCHIVE}/{SOURCE}"],
        capture_output=True,
    )
    raw = result.stdout
    if result.returncode or sha(raw) != ORIGINAL_SHA:
        return 1
    # Identify the original values in known CSRF fields, then redact by value
    # throughout the document, including copies under unrelated attribute names.
    matches = [list(re.finditer(pattern, raw, re.I)) for pattern in RULES]
    if [len(group) for group in matches] != [1, 1, 1, 2, 4]:
        return 1
    originals = {raw[match.end(1):match.end()] for group in matches for match in group}
    masked = raw
    replacements = 0
    for value in sorted(originals):
        replacements += masked.count(value)
        masked = masked.replace(value, b"[MASKED-CSRF]")
    original_value_hits = sum(masked.count(value) for value in originals)
    # Scan both literal HTML and decoded entities. Take the larger count to avoid double-counting.
    html = masked.decode("utf-8")
    hits = sum(max(len(re.findall(rule, variant, flags=re.I)) for variant in (html, unescape(html)))
               for rule in SCAN)
    print(f"replacements={replacements} before_sha256={sha(raw)} after_sha256={sha(masked)} "
          f"original_value_hits={original_value_hits} scan_hits={hits}")
    if (replacements != 10 or masked.count(b"\n") != raw.count(b"\n")
            or original_value_hits or hits):
        return 1
    # Only the masked bytes can reach disk. Refuse to overwrite any file.
    with Path(destination).open("xb") as out:
        out.write(masked)
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (OSError, UnicodeError):
        # No exception message, traceback, or subprocess stderr can expose input.
        raise SystemExit(1) from None
