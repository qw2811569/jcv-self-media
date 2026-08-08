#!/usr/bin/env python3
"""Canonicalise an OOXML workbook so identical content has identical bytes.

``openpyxl`` writes the current time into both ``docProps/core.xml`` and every
ZIP member.  The member order happens to be stable in the pinned version, but
that is not a public contract.  This module therefore normalises all three
sources of byte drift: core timestamps, member order, and ZIP metadata.

Entries are stored without DEFLATE.  That is deliberate: compression output
can vary with the platform's zlib build even when Python and package versions
are pinned.  XLSX readers support stored entries, and these research workbooks
are small enough that cross-machine byte stability is worth the size tradeoff.
"""

from __future__ import annotations

import os
import re
import tempfile
from pathlib import Path
from zipfile import ZIP_STORED, ZipFile, ZipInfo


CORE_TIMESTAMP = b"2000-01-01T00:00:00Z"
ZIP_TIMESTAMP = (2000, 1, 1, 0, 0, 0)


def _replace_core_timestamp(payload: bytes, element: bytes) -> bytes:
    pattern = (
        rb"(<dcterms:" + element + rb"\b[^>]*>)[^<]*(</dcterms:" + element + rb">)"
    )
    updated, count = re.subn(pattern, rb"\g<1>" + CORE_TIMESTAMP + rb"\g<2>", payload)
    if count != 1:
        raise ValueError(
            f"docProps/core.xml must contain exactly one dcterms:{element.decode()} element; "
            f"found {count}"
        )
    return updated


def _normalise_core_properties(payload: bytes) -> bytes:
    payload = _replace_core_timestamp(payload, b"created")
    return _replace_core_timestamp(payload, b"modified")


def canonicalize_xlsx(path: Path | str) -> Path:
    """Rewrite ``path`` atomically as a deterministic OOXML ZIP archive."""

    target = Path(path)
    with ZipFile(target, "r") as source:
        names = source.namelist()
        if len(names) != len(set(names)):
            raise ValueError(f"XLSX contains duplicate ZIP member names: {target}")
        entries = {name: source.read(name) for name in names}

    core_name = "docProps/core.xml"
    if core_name not in entries:
        raise ValueError(f"XLSX is missing {core_name}: {target}")
    entries[core_name] = _normalise_core_properties(entries[core_name])

    descriptor, temporary_name = tempfile.mkstemp(
        prefix=f".{target.name}.", suffix=".tmp", dir=target.parent
    )
    os.close(descriptor)
    temporary = Path(temporary_name)
    try:
        with ZipFile(temporary, "w", compression=ZIP_STORED, allowZip64=True) as output:
            output.comment = b""
            for name in sorted(entries):
                info = ZipInfo(name, ZIP_TIMESTAMP)
                info.compress_type = ZIP_STORED
                info.create_system = 3
                info.create_version = 20
                info.extract_version = 20
                info.external_attr = (
                    (0o40755 if name.endswith("/") else 0o100644) << 16
                )
                info.internal_attr = 0
                info.extra = b""
                info.comment = b""
                output.writestr(info, entries[name])
        os.chmod(temporary, 0o644)
        os.replace(temporary, target)
    finally:
        if temporary.exists():
            temporary.unlink()
    return target
