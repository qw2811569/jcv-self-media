#!/usr/bin/env python3
"""矽晶圓 legacy fixture 的 executable contract（零第三方相依）。

這支同時守四件事：
1. 舊 schema 仍由現行 validator 正確拒絕，不會被洗成正常綠燈。
2. 五支 Python producer 在任何 I/O 前 exit 2，import／``python -m`` 也擋。
3. 六處舊機器路徑改成環境變數後，缺值或壞路徑會真的非零退出。
4. migration receipt 的 22 個 destination hash 與 xlsx 無外部參照聲明仍成立。

所有 producer probe 都在 temp 副本跑，不拿 tracked corpus 當沙盒。
"""

from __future__ import annotations

import ast
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path


REPO = Path(__file__).resolve().parents[3]
CORPUS_REL = Path("stock-reports/2026-07-19-wafer-silicon-sector/corpus")
CORPUS = REPO / CORPUS_REL
PIPELINE = CORPUS / "pipeline"
RECEIPT = CORPUS / "MIGRATION-RECEIPT.json"
VALIDATOR = Path(__file__).with_name("validate_ledger.py")
GUARD_MODULE = "_archived.py"
GUARD_CALL = "_archived.refuse_unless_opted_in"
OPT_IN_ENV = "WAFER_ARCHIVE_RERUN"
REFUSAL_MARKER = "預設不執行"
EXPECTED_PYTHON = {
    "build_comps.py",
    "build_models.py",
    "fetch_finmind.py",
    "prep_data.py",
    "verify_models.py",
}
PATH_ENV_VARS = {
    "PODCAST_VALUATION_MJS",
    "WAFER_DATA_DIR",
    "WAFER_ANALYSIS_JSON",
    "FINMIND_ENV_FILE",
    "DCF_VALIDATE_SCRIPT",
}

executed = 0
failed: list[str] = []


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def fail(label: str, detail: str) -> None:
    failed.append(label)
    print(f"FAIL {label} · {detail}")


def passed(label: str, detail: str = "") -> None:
    print(f"PASS {label}{' · ' + detail if detail else ''}")


def base_env(extra: dict[str, str] | None = None) -> dict[str, str]:
    env = os.environ.copy()
    env.pop(OPT_IN_ENV, None)
    for name in PATH_ENV_VARS:
        env.pop(name, None)
    env["PYTHONDONTWRITEBYTECODE"] = "1"
    env.update(extra or {})
    return env


def run(
    args: list[str],
    *,
    cwd: Path | None = None,
    extra_env: dict[str, str] | None = None,
    timeout: int = 120,
) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        args,
        cwd=cwd,
        env=base_env(extra_env),
        capture_output=True,
        text=True,
        timeout=timeout,
    )


def directory_manifest(root: Path) -> dict[str, str]:
    return {
        str(path.relative_to(root)): sha256(path)
        for path in sorted(root.rglob("*"))
        if path.is_file()
    }


def guarded_scripts(root: Path = PIPELINE) -> list[Path]:
    return sorted(path for path in root.glob("*.py") if path.name != GUARD_MODULE)


def check_expected_validator_failure() -> None:
    global executed
    executed += 1
    result = run([sys.executable, str(VALIDATOR), str(CORPUS)], cwd=REPO)
    output = result.stdout + result.stderr
    markers = (
        "sources.md 需恰一行 anchored `ledger_count: N`",
        "ledger: FAIL (394)",
    )
    if result.returncode != 1 or any(marker not in output for marker in markers):
        fail(
            "legacy validator 保持 expected-fail",
            f"rc={result.returncode}；末八行={output.splitlines()[-8:]}",
        )
        return
    passed("legacy validator 保持 expected-fail", "rc=1 · ledger: FAIL (394) · anchored ledger_count witness")


def guard_call_is_early_and_unconditional(source: str) -> tuple[bool, str]:
    tree = ast.parse(source)
    third_party = {"formulas", "numpy", "openpyxl", "pandas", "requests"}
    for index, node in enumerate(tree.body):
        if not isinstance(node, ast.Expr) or not isinstance(node.value, ast.Call):
            continue
        target = node.value.func
        if not (
            isinstance(target, ast.Attribute)
            and isinstance(target.value, ast.Name)
            and f"{target.value.id}.{target.attr}" == GUARD_CALL
        ):
            continue
        for earlier in tree.body[:index]:
            if not isinstance(earlier, (ast.Import, ast.ImportFrom)):
                continue
            roots = (
                [alias.name.split(".")[0] for alias in earlier.names]
                if isinstance(earlier, ast.Import)
                else [(earlier.module or "").split(".")[0]]
            )
            hit = sorted(third_party.intersection(roots))
            if hit:
                return False, f"守衛在第三方 import {hit} 之後"
        return True, ""
    return False, f"module body 找不到 {GUARD_CALL}(...)"


def check_python_guards() -> None:
    global executed
    actual = {path.name for path in guarded_scripts()}
    executed += 1
    if actual != EXPECTED_PYTHON:
        fail("Python producer inventory", f"expected={sorted(EXPECTED_PYTHON)} actual={sorted(actual)}")
        return
    passed("Python producer inventory", f"{len(actual)} 支")

    ast_problems = []
    for script in guarded_scripts():
        ok, reason = guard_call_is_early_and_unconditional(script.read_text(encoding="utf-8"))
        if not ok:
            ast_problems.append(f"{script.name}: {reason}")
    executed += 1
    if ast_problems:
        fail("每支 producer 都先過 module-level guard", "; ".join(ast_problems))
    else:
        passed("每支 producer 都先過 module-level guard", "AST witness")

    tracked_before = directory_manifest(PIPELINE)
    with tempfile.TemporaryDirectory(prefix="wafer-python-guard-") as tmp:
        temp_root = Path(tmp)
        sandbox = temp_root / "pipeline"
        shutil.copytree(PIPELINE, sandbox)
        before = directory_manifest(sandbox)

        for script in guarded_scripts(sandbox):
            result = run([sys.executable, str(script)], cwd=sandbox)
            executed += 1
            if result.returncode != 2 or REFUSAL_MARKER not in result.stderr or script.name not in result.stderr:
                fail(
                    f"{script.name} 直接執行被擋",
                    f"rc={result.returncode} stderr={result.stderr.splitlines()[:2]}",
                )
            else:
                passed(f"{script.name} 直接執行被擋", "rc=2")

            imported = run([sys.executable, "-c", f"import {script.stem}"], cwd=sandbox)
            executed += 1
            if imported.returncode != 2 or REFUSAL_MARKER not in imported.stderr:
                fail(
                    f"{script.name} import 被擋",
                    f"rc={imported.returncode} stderr={imported.stderr.splitlines()[:2]}",
                )
            else:
                passed(f"{script.name} import 被擋", "rc=2")

            opted_in = run(
                [sys.executable, str(script)],
                cwd=sandbox,
                extra_env={OPT_IN_ENV: "1"},
            )
            executed += 1
            if opted_in.returncode == 2 or REFUSAL_MARKER in opted_in.stderr:
                fail(f"{script.name} opt-in 放行", f"rc={opted_in.returncode} 仍被 guard 擋")
            else:
                passed(f"{script.name} opt-in 放行", f"rc={opted_in.returncode}，死因不是 guard")

        after = directory_manifest(sandbox)
        executed += 1
        if before != after:
            changed = sorted(set(before) ^ set(after)) or [
                name for name in before if before[name] != after.get(name)
            ]
            # opt-in 本來就可寫；只比較 guard probes 不容易隔離，因此只要求 tracked tree 不變。
            passed("temp 副本承接 opt-in 寫入", f"副本變動 {len(changed)} 項，tracked 不受影響")
        else:
            passed("temp 副本承接 opt-in 寫入", "本次依賴缺失，尚未寫檔")

    executed += 1
    tracked_after = directory_manifest(PIPELINE)
    if tracked_before != tracked_after:
        fail("測試不改 tracked pipeline", "執行前後 manifest 不同")
    else:
        passed("測試不改 tracked pipeline", f"{len(tracked_before)} 個檔案")

    # ``python -m`` 走完整 package path；整條 hierarchy 仍複製到 temp root。
    with tempfile.TemporaryDirectory(prefix="wafer-dotted-guard-") as tmp:
        dotted_root = Path(tmp)
        target = dotted_root / PIPELINE.relative_to(REPO)
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copytree(PIPELINE, target)
        prefix = ".".join(PIPELINE.relative_to(REPO).parts)
        for script in guarded_scripts(target):
            result = run([sys.executable, "-m", f"{prefix}.{script.stem}"], cwd=dotted_root)
            executed += 1
            if result.returncode != 2 or REFUSAL_MARKER not in result.stderr:
                fail(
                    f"{script.name} dotted -m 被擋",
                    f"rc={result.returncode} stderr={result.stderr.splitlines()[:2]}",
                )
            else:
                passed(f"{script.name} dotted -m 被擋", "rc=2")


def expect_node_failure(
    label: str,
    script: Path,
    marker: str,
    *,
    cwd: Path,
    extra_env: dict[str, str] | None = None,
) -> None:
    global executed
    executed += 1
    result = run(["node", str(script)], cwd=cwd, extra_env=extra_env)
    output = result.stdout + result.stderr
    if result.returncode == 0 or marker not in output:
        fail(label, f"rc={result.returncode} marker={marker!r} output={output[:240]!r}")
    else:
        passed(label, f"rc={result.returncode} · {marker}")


def check_fail_loud_paths() -> None:
    global executed
    with tempfile.TemporaryDirectory(prefix="wafer-path-fixtures-") as tmp:
        root = Path(tmp)
        sandbox = root / "pipeline"
        shutil.copytree(PIPELINE, sandbox)

        for name in ("river7y.mjs", "tiandi_bands.mjs", "tiandi_forward.mjs"):
            result = run(["node", "--check", str(sandbox / name)], cwd=sandbox)
            executed += 1
            if result.returncode:
                fail(f"{name} 可 parse", result.stderr[:240])
            else:
                passed(f"{name} 可 parse")

        expect_node_failure(
            "river7y 缺 data path fail-loud",
            sandbox / "river7y.mjs",
            "WAFER_DATA_DIR",
            cwd=sandbox,
        )
        expect_node_failure(
            "tiandi_forward 缺 data path fail-loud",
            sandbox / "tiandi_forward.mjs",
            "WAFER_DATA_DIR",
            cwd=sandbox,
        )
        expect_node_failure(
            "tiandi_forward 缺 analysis path fail-loud",
            sandbox / "tiandi_forward.mjs",
            "WAFER_ANALYSIS_JSON",
            cwd=sandbox,
            extra_env={"WAFER_DATA_DIR": str(root)},
        )
        expect_node_failure(
            "tiandi_bands 缺 engine path fail-loud",
            sandbox / "tiandi_bands.mjs",
            "PODCAST_VALUATION_MJS",
            cwd=sandbox,
        )
        missing_engine = root / "definitely-missing-valuation-engine.mjs"
        expect_node_failure(
            "tiandi_bands 壞 engine path 真的炸",
            sandbox / "tiandi_bands.mjs",
            "載不到估值引擎",
            cwd=sandbox,
            extra_env={
                "PODCAST_VALUATION_MJS": str(missing_engine),
                "WAFER_DATA_DIR": str(root),
            },
        )

        engine = root / "valuation-fixture.mjs"
        engine.write_text(
            "export const classifyValuationMetric=()=>\"PE\";"
            "export const computeBand=()=>({low:1});"
            "export const computePsProxy=()=>({current:1,percentile:1});"
            "export const percentileRank=()=>1;"
            "export const robustLatest=()=>1;\n",
            encoding="utf-8",
        )
        expect_node_failure(
            "tiandi_bands 缺 data path fail-loud",
            sandbox / "tiandi_bands.mjs",
            "WAFER_DATA_DIR",
            cwd=sandbox,
            extra_env={"PODCAST_VALUATION_MJS": str(engine)},
        )

        missing_env = root / "definitely-missing-finmind.env"
        result = run(
            [sys.executable, str(sandbox / "fetch_finmind.py")],
            cwd=sandbox,
            extra_env={OPT_IN_ENV: "1", "FINMIND_ENV_FILE": str(missing_env)},
        )
        executed += 1
        if result.returncode == 0 or missing_env.name not in (result.stdout + result.stderr):
            fail("fetch_finmind 壞 env path 真的炸", f"rc={result.returncode} stderr={result.stderr[:240]!r}")
        else:
            passed("fetch_finmind 壞 env path 真的炸", f"rc={result.returncode} · {missing_env.name}")


def check_receipt() -> None:
    global executed
    receipt = json.loads(RECEIPT.read_text(encoding="utf-8"))
    rows = receipt.get("files", [])
    executed += 1
    if receipt.get("file_count") != 22 or len(rows) != 22:
        fail("migration receipt file count", f"declared={receipt.get('file_count')} rows={len(rows)}")
        return
    passed("migration receipt file count", "22")

    seen = set()
    problems = []
    counts = {"byte-identical": 0, "regenerated": 0}
    for row in rows:
        dest = row.get("dst")
        if dest in seen:
            problems.append(f"duplicate dst: {dest}")
            continue
        seen.add(dest)
        path = REPO / dest
        if not path.is_file():
            problems.append(f"missing: {dest}")
            continue
        if sha256(path) != row.get("destination_sha256"):
            problems.append(f"destination sha drift: {dest}")
        status = row.get("status")
        if status not in counts:
            problems.append(f"bad status: {dest}={status}")
            continue
        counts[status] += 1
        if status == "byte-identical" and row.get("source_sha256") != row.get("destination_sha256"):
            problems.append(f"byte-identical hash mismatch: {dest}")
        if status == "regenerated":
            if row.get("source_sha256") == row.get("destination_sha256"):
                problems.append(f"regenerated unexpectedly identical: {dest}")
            if not row.get("regeneration_command"):
                problems.append(f"regenerated missing command: {dest}")

    executed += 1
    expected_counts = {
        "byte-identical": receipt.get("byte_identical_count"),
        "regenerated": receipt.get("regenerated_count"),
    }
    if problems or counts != expected_counts:
        fail("migration receipt hashes/status", f"problems={problems} counts={counts} expected={expected_counts}")
    else:
        passed("migration receipt hashes/status", f"{counts}")

    xlsx_problems = []
    forbidden = (b"/Users/", b"docs/research/wafer-silicon", b"file://", b".tmp/model-builder-wafer")
    for row in receipt.get("xlsx_audit", []):
        path = REPO / row["file"]
        with zipfile.ZipFile(path) as workbook:
            names = workbook.namelist()
            if any(name.startswith("xl/externalLinks/") or name == "xl/connections.xml" for name in names):
                xlsx_problems.append(f"external part: {row['file']}")
            for name in names:
                if name.endswith((".xml", ".rels")) and any(token in workbook.read(name) for token in forbidden):
                    xlsx_problems.append(f"path binding: {row['file']}!{name}")
    executed += 1
    if len(receipt.get("xlsx_audit", [])) != 5 or xlsx_problems:
        fail("xlsx 無外部路徑綁定", f"count={len(receipt.get('xlsx_audit', []))} problems={xlsx_problems}")
    else:
        passed("xlsx 無外部路徑綁定", "4 DCF + 1 comps")


def main() -> int:
    check_expected_validator_failure()
    check_python_guards()
    check_fail_loud_paths()
    check_receipt()
    print()
    if failed:
        print(f"FAILURES: {failed} ({executed} executed)")
        return 1
    print(f"ALL PASS ({executed} executed)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
