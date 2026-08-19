#!/usr/bin/env python3
"""Mutation proof: paid-in-capital/par must turn the shares gate red."""
from __future__ import annotations

import hashlib
import os
from pathlib import Path
import subprocess
import tempfile
import unittest


REPO_ROOT = Path(__file__).resolve().parents[2]
SCANNER = REPO_ROOT / "podcast/tools/scan_biaotai.py"
CHECKER = REPO_ROOT / "podcast/tools/check_biaotai_issued_shares.py"
FIXTURE = REPO_ROOT / "podcast/tests/fixtures/biaotai-round6-acceptance.json"
TAXONOMY = REPO_ROOT / "podcast/data/sector-taxonomy.json"
ORDINARY_SHARE_RULE = REPO_ROOT / "podcast/data/ordinary-share-rule.json"
DIRECT_READ = "    value = number(row.get(field))\n"
DERIVED_MUTANT = """    paid_field = (
        "實收資本額" if market == "上市" else "Paidin.Capital.NTDollars"
    )
    par_field = (
        "普通股每股面額" if market == "上市" else "ParValueOfCommonStock"
    )
    paid_in = number(row.get(paid_field))
    par = first_number(row.get(par_field))
    value = None if paid_in is None or par is None or par <= 0 else paid_in / par
"""


def file_sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def cp(source: Path, destination: Path) -> None:
    subprocess.run(["cp", "-p", str(source), str(destination)], check=True)


class IssuedSharesMutationTests(unittest.TestCase):
    def run_checker(self, scanner: Path) -> subprocess.CompletedProcess[str]:
        environment = dict(os.environ)
        environment["PYTHONDONTWRITEBYTECODE"] = "1"
        return subprocess.run(
            [
                "python3",
                str(CHECKER),
                "--scanner",
                str(scanner),
                "--fixture",
                str(FIXTURE),
            ],
            cwd=REPO_ROOT,
            env=environment,
            text=True,
            capture_output=True,
            check=False,
        )

    def test_paidin_over_par_mutant_turns_gate_red_and_cp_restores_it(self) -> None:
        production = self.run_checker(SCANNER)
        self.assertEqual(production.returncode, 0, production.stderr)
        self.assertIn("SHARES_GATE=PASS", production.stdout)

        with tempfile.TemporaryDirectory(prefix="biaotai-shares-mutant-") as raw:
            temporary = Path(raw)
            tools_dir = temporary / "podcast/tools"
            data_dir = temporary / "podcast/data"
            tools_dir.mkdir(parents=True)
            data_dir.mkdir(parents=True)
            pristine = temporary / "scan_biaotai.pristine.py"
            mutant = tools_dir / "scan_biaotai.py"
            cp(SCANNER, pristine)
            cp(pristine, mutant)
            cp(TAXONOMY, data_dir / TAXONOMY.name)
            cp(ORDINARY_SHARE_RULE, data_dir / ORDINARY_SHARE_RULE.name)
            pristine_hash = file_sha256(pristine)
            source = mutant.read_text(encoding="utf-8")
            self.assertEqual(source.count(DIRECT_READ), 1)
            mutant.write_text(
                source.replace(DIRECT_READ, DERIVED_MUTANT),
                encoding="utf-8",
            )
            try:
                killed = self.run_checker(mutant)
                self.assertNotEqual(killed.returncode, 0)
                self.assertIn("SHARES_GATE=FAIL", killed.stderr)
                self.assertRegex(
                    killed.stderr,
                    r"denominator mismatch|missing direct field",
                )
            finally:
                # Contract: restore the mutation with cp, never git checkout.
                cp(pristine, mutant)
            self.assertEqual(file_sha256(mutant), pristine_hash)
            print(
                "MUTATION_GATE=PASS paidin_over_par_exit="
                f"{killed.returncode} production_exit={production.returncode} restore=cp"
            )


if __name__ == "__main__":
    unittest.main()
