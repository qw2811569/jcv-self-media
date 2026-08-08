#!/usr/bin/env python3
"""Regression tests for deterministic_xlsx.py (stdlib only)."""

from __future__ import annotations

import sys
import tempfile
import unittest
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZIP_STORED, ZipFile, ZipInfo

sys.path.insert(0, str(Path(__file__).resolve().parent))

from deterministic_xlsx import (  # noqa: E402
    CORE_TIMESTAMP,
    ZIP_TIMESTAMP,
    canonicalize_xlsx,
)


CORE_TEMPLATE = b"""<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dcterms:created xsi:type="dcterms:W3CDTF">%s</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">%s</dcterms:modified></cp:coreProperties>"""


def write_fixture(path: Path, timestamp: tuple[int, int, int, int, int, int], core_time: bytes):
    with ZipFile(path, "w", ZIP_DEFLATED) as archive:
        for name, payload in [
            ("xl/workbook.xml", b"<workbook/>"),
            ("docProps/core.xml", CORE_TEMPLATE % (core_time, core_time)),
            ("[Content_Types].xml", b"<Types/>"),
        ]:
            info = ZipInfo(name, timestamp)
            info.compress_type = ZIP_DEFLATED
            archive.writestr(info, payload)


class DeterministicXlsxTests(unittest.TestCase):
    def test_time_and_input_order_do_not_change_output_bytes(self):
        with tempfile.TemporaryDirectory() as directory:
            first = Path(directory) / "first.xlsx"
            second = Path(directory) / "second.xlsx"
            write_fixture(first, (2026, 8, 8, 1, 2, 4), b"2026-08-08T01:02:03Z")
            write_fixture(second, (2027, 9, 9, 4, 6, 8), b"2027-09-09T04:05:06Z")

            canonicalize_xlsx(first)
            canonicalize_xlsx(second)

            self.assertEqual(first.read_bytes(), second.read_bytes())
            with ZipFile(first) as archive:
                self.assertEqual(archive.namelist(), sorted(archive.namelist()))
                self.assertTrue(all(info.date_time == ZIP_TIMESTAMP for info in archive.infolist()))
                self.assertTrue(all(info.compress_type == ZIP_STORED for info in archive.infolist()))
                core = archive.read("docProps/core.xml")
                self.assertEqual(core.count(CORE_TIMESTAMP), 2)


if __name__ == "__main__":
    unittest.main()
