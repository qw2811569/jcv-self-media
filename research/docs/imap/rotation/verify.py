#!/usr/bin/env python3
"""Verify RS-34 fixed sources, deterministic results, and rejection boundaries."""
import argparse
import hashlib
import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[3]


def run_simulation(inputs, output, expected=0):
    result = subprocess.run([sys.executable, "-B", str(HERE / "simulate.py"),
                             "--inputs", str(inputs), "--output", str(output)],
                            text=True, capture_output=True, cwd=REPO)
    assert result.returncode == expected, (result.returncode, result.stderr)
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--inputs", required=True, type=Path)
    parser.add_argument("--p4-repo", required=True, type=Path)
    args = parser.parse_args()
    sources = json.loads((HERE / "sources.json").read_text())
    for item in sources["files"]:
        data = subprocess.check_output(["git", "-C", str(args.p4_repo), "show",
                                        sources["p4Commit"] + ":" + item["path"]])
        assert len(data) == item["bytes"] and hashlib.sha256(data).hexdigest() == item["sha256"], item["path"]
        lines = data.decode().splitlines()
        for symbol in item["symbols"]:
            assert symbol["symbol"] in lines[symbol["line"] - 1], symbol
    scratch = REPO / ".tmp" / "rs34"
    scratch.mkdir(parents=True, exist_ok=True)
    root = Path(tempfile.mkdtemp(prefix="verify-", dir=scratch))
    run_simulation(args.inputs, root / "one")
    run_simulation(args.inputs, root / "two")
    for name in ["simulation-results.json", "SIMULATION.md"]:
        assert (root / "one" / name).read_bytes() == (root / "two" / name).read_bytes() == (HERE / name).read_bytes(), name
    result = json.loads((root / "one" / "simulation-results.json").read_text())
    assert all(row["rotationCount"] is None and row["successors"] is None for row in result["directions"])
    assert result["summary"]["directionsWithCompleteFinancialComparison"] == 19
    assert result["summary"]["financialComparisonMissing"] == 1
    assert next(row for row in result["directions"] if row["incumbent"]["code"] == "2883")["financialLevelProposal"] is None
    rejected = run_simulation(args.inputs, root / "one", 2)
    assert "output must be new" in rejected.stderr
    damaged = root / "damaged"
    shutil.copytree(args.inputs, damaged)
    target = damaged / "financial-extracted-final" / "financial-inputs.json"
    target.write_bytes(target.read_bytes() + b" ")
    rejected = run_simulation(damaged, root / "bad-output", 2)
    assert "input hash/size mismatch" in rejected.stderr and not (root / "bad-output").exists()
    rejected = run_simulation(args.inputs, REPO / "research" / "forbidden-rs34-output", 2)
    assert "must be a child" in rejected.stderr
    print(json.dumps({"status": "PASS", "p4FixedSourceFiles": len(sources["files"]),
                      "reproductionsMatched": 2, "negativeCasesPassed": 3,
                      "realFinancialComparisons": 19, "missingDirectionRetained": 1,
                      "rotationHistory": "UNVERIFIED", "evidenceDirectory": str(root.relative_to(REPO))},
                     ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
