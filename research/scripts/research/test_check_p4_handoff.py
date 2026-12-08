#!/usr/bin/env python3
"""RS→P4 交件前置 gate（check_p4_handoff.py）正負件。

三組：
- ValidatorTests：標準庫 schema 子集本身（bool≠0、不認得就拒用）。
- FakeP4GateTests：一律執行（CI 沒有 P4 repo）。在暫存目錄建一個**自己寫的極小**
  假 P4 repo（不是複製 P4 schema），測 pin 拒用、哨兵冒充、G1～G3、完整性，
  以及 RS-32 真實中間件在非 schema 檢查就被擋。
- RealP4GateTests：本機有 P4 repo 且含 pin commit 才跑；用 P4 真 schema 驗
  RS-32 中間件被拒、合成完整件通過、改 SHA 的 pin 拒用。CI 沒有 P4 時明確 skip；
  設 RS_P4_GATE_REQUIRE_REAL=1 時找不到 P4 就算失敗（交件前本機要這樣跑）。

合成完整件從 RS-32 真實中間件機械補成「每欄都有合法寫法」，只為證明 gate 放得過合規格式；
它不是研究結論，裡面的效期日與查核來源都是合成值。
"""

import contextlib
import copy
import hashlib
import io
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
import unittest.mock

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import check_p4_handoff as gate  # noqa: E402
from json_schema_subset import SchemaUnsupported, Validator  # noqa: E402

RS32 = gate.ROOT / "research/docs/imap/2027-renewal/rs32/bytes"
PASS1 = RS32 / "2026-11-16-financial-pass1"
INITIAL = RS32 / "2026-11-16-initial"
REAL_PIN = json.loads(gate.DEFAULT_PIN.read_text(encoding="utf-8"))

SYN_SHA = "a" * 64
SYN_URL = "https://mops.twse.com.tw/synthetic/{code}/{field}"


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def dump(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def git(repo, *args):
    subprocess.run(["git", "-C", str(repo), *args], check=True, capture_output=True,
                   env={**os.environ, "GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@example.invalid",
                        "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@example.invalid"})


def codes(result):
    return {f["code"] for f in result["findings"]}


def real_p4_available():
    # CI runner 看得到上層目錄卻沒權限進 P4 目錄：stat 會丟 PermissionError，當成沒有 P4。
    repo = gate.DEFAULT_P4_REPO
    try:
        if not repo.is_dir():
            return False
        probe = subprocess.run(["git", "-C", str(repo), "cat-file", "-e", REAL_PIN["commit"] + "^{commit}"],
                               capture_output=True)
    except OSError:
        return False
    return probe.returncode == 0


# ---------- 合成完整件 ----------

def clean_source(source, code, field, k):
    out = dict(source)
    out.setdefault("label", f"合成查核來源 {code} {field}")
    out.setdefault("url", SYN_URL.format(code=code, field=field.replace("/", "-")) + f"/{k}")
    if not any(out.get(key) for key in gate.FINGERPRINT_KEYS):
        out["sha256"] = hashlib.sha256(f"{code}{field}{k}".encode()).hexdigest()
    out["observedAt"] = out.get("observedAt") or "2026-12-10"
    out["validUntil"] = "2027-03-31"
    for key in ("readingStatus",):
        out.pop(key, None)
    return out


def make_positive(dst, based_on=None, manifest_sources=None):
    """把 RS-32 中間件補成合規完整件，寫到 dst；回 dst。"""
    dst.mkdir(parents=True, exist_ok=True)
    judgment = json.loads((PASS1 / "judgment-skeleton.json").read_text(encoding="utf-8"))
    evidence = json.loads((PASS1 / "field-evidence.json").read_text(encoding="utf-8"))
    financial = json.loads((PASS1 / "financial-inputs.json").read_text(encoding="utf-8"))
    rubric = json.loads((PASS1 / "rubric.json").read_text(encoding="utf-8"))
    manifest = json.loads((PASS1 / "manifest.json").read_text(encoding="utf-8"))
    by_pointer = {e["pointer"]: e for e in evidence["entries"]}
    if based_on:
        judgment["basedOn"] = based_on
    entries = []
    for i, d in enumerate(judgment["directions"]):
        code = d["representative"]["code"]
        d["status"] = "provisional"
        d["headlineTemplate"] = "收盤{close}，合理價{fairValue}，空間{upsidePct}"
        for name in ("轉", "缺", "漲"):
            d["factors"][name] = dict(level=0, gapStatus="pending",
                                      reason="截至觀測日查無2027Q1具名原件，保留缺口不計分",
                                      sources=[], observedAt="2026-12-10", validUntil="2027-01-15")
        fin = d["factors"]["財"]
        if fin["level"] is None:
            fin.update(level=0, gapStatus="pending", sources=[])
        fin["reason"] = "依同包財務輸入的同口徑單季比較"
        fin["observedAt"] = "2026-11-16"
        fin["validUntil"] = "2027-03-31"
        d["valuation"] = dict(method="none", comparable=False, quality=None,
                              reason="同窗估值輸入未齊，不給可比估值",
                              sources=[], validUntil="2027-01-15",
                              legacyBasis=d["valuation"].get("legacyBasis", ""))
        catalyst_source = dict(label=f"合成：{code} 2027Q1 公告與法說日曆查核", url=SYN_URL.format(code=code, field="catalyst"))
        d["catalyst"] = dict(event=False, dated=False, profitLink=False,
                             reason="查核2027Q1公司公告與法說日曆，未見具名事件",
                             sources=[catalyst_source], validUntil="2027-01-15")
        for field in gate.FIELDS:
            pointer = f"/directions/{i}/{field}"
            node = d["factors"][field.split("/")[1]] if field.startswith("factors/") else d[field]
            old = by_pointer[pointer]
            srcs = [clean_source(s, code, field, k) for k, s in enumerate(old["sources"])]
            if field == "catalyst":
                srcs = [clean_source(catalyst_source, code, field, 0)]
            if field.startswith("factors/") and field != "factors/財":
                srcs = []
            if field == "valuation":
                srcs = []
            if field == "factors/財" and node["gapStatus" if "gapStatus" in node else "level"] == "pending":
                srcs = []
                node["sources"] = []
            observed = node.get("observedAt", "2026-12-10")
            entries.append(dict(code=code, pointer=pointer, status="SYNTHETIC_COMPLETE", sources=srcs,
                                observedAt=observed, validUntil=node["validUntil"],
                                validUntilReason="取來源到期與最早重驗點較早者",
                                collectionSeedIds=old.get("collectionSeedIds", [])))
    evidence = dict(status="synthetic-complete", bundleId=judgment["bundleId"], entries=entries)
    financial["status"] = "SYNTHETIC_COMPLETE"
    for company in financial["companies"]:
        for field in company["fields"]:
            field["status"] = "EXTRACTED" if field["value"] is not None else "UNAVAILABLE_AT_CUTOFF"
            field["validUntilReason"] = "取來源到期與最早重驗點較早者"
            for key in ("unit", "denominator", "methodology", "label"):
                if isinstance(field.get(key), str) and gate.MARKER.search(field[key]):
                    field[key] = "截至觀測日未取得"
            field["sources"] = [s for s in field.get("sources", [])]
            for s in field["sources"]:
                for key in ("readingStatus",):
                    s.pop(key, None)
    files = {"judgment.json": judgment, "field-evidence.json": evidence,
             "financial-inputs.json": financial, "rubric.json": rubric}
    for name, data in files.items():
        dump(dst / name, data)
    records = [dict(path=n, sha256=sha((dst / n).read_bytes()), bytes=len((dst / n).read_bytes())) for n in sorted(files)]
    manifest = dict(status="SYNTHETIC_COMPLETE_FOR_GATE_TEST", bundleId=judgment["bundleId"],
                    sources=manifest_sources if manifest_sources is not None else manifest["sources"], files=records)
    dump(dst / "manifest.json", manifest)
    return dst


def refresh_manifest(pkg):
    manifest = json.loads((pkg / "manifest.json").read_text(encoding="utf-8"))
    for record in manifest["files"]:
        raw = (pkg / record["path"]).read_bytes()
        record.update(sha256=sha(raw), bytes=len(raw))
    dump(pkg / "manifest.json", manifest)


def edit(pkg, name, mutate):
    path = pkg / name
    data = json.loads(path.read_text(encoding="utf-8"))
    mutate(data)
    dump(path, data)
    refresh_manifest(pkg)


# ---------- 假 P4：自己寫的極小 schema，只為在沒有 P4 的 CI 跑 gate 其餘檢查 ----------

FAKE_JUDGMENT_SCHEMA = {
    "$schema": "https://json-schema.org/draft/2020-12/schema", "$id": "fake.judgment",
    "type": "object", "required": ["schema", "bundleId", "rubricVersion", "basedOn", "directions"],
    "properties": {"directions": {"type": "array", "minItems": 1, "items": {"type": "object"}}},
}
FAKE_RUBRIC_SCHEMA = {
    "$schema": "https://json-schema.org/draft/2020-12/schema", "$id": "fake.rubric",
    "type": "object", "required": ["version", "ownerRuling"],
    "properties": {"ownerRuling": {"type": "string", "minLength": 1}},
}


def build_fake_p4(root):
    repo = root / "fake-p4"
    repo.mkdir()
    git(repo, "init", "-q")
    contents = {
        REAL_PIN["spec"]["path"]: b"# fake spec for gate tests\n",
        REAL_PIN["schemas"]["judgment"]["path"]: json.dumps(FAKE_JUDGMENT_SCHEMA).encode(),
        REAL_PIN["schemas"]["rubric"]["path"]: json.dumps(FAKE_RUBRIC_SCHEMA).encode(),
        "fake/based-on.json": b'{"fake": true}\n',
        REAL_PIN["rules"]["path"]: b"// fake rules for gate tests\n",
    }
    for rel, raw in contents.items():
        (repo / rel).parent.mkdir(parents=True, exist_ok=True)
        (repo / rel).write_bytes(raw)
    git(repo, "add", "-A")
    git(repo, "commit", "-q", "-m", "fake p4")
    commit = subprocess.run(["git", "-C", str(repo), "rev-parse", "HEAD"], capture_output=True, text=True).stdout.strip()

    def entry(rel):
        return dict(path=rel, sha256=sha(contents[rel]), bytes=len(contents[rel]))

    pin = dict(pinVersion=1, commit=commit, spec=entry(REAL_PIN["spec"]["path"]), rules=entry(REAL_PIN["rules"]["path"]),
               schemas=dict(judgment=entry(REAL_PIN["schemas"]["judgment"]["path"]),
                            rubric=entry(REAL_PIN["schemas"]["rubric"]["path"])))
    pin_path = root / "fake-pin.json"
    dump(pin_path, pin)
    sources = [dict(commit=commit, **pin["spec"]), dict(commit=commit, **pin["schemas"]["judgment"]),
               dict(commit=commit, **pin["schemas"]["rubric"])]
    based_on = dict(kind="judgment-v2", path="fake/based-on.json", sha256=sha(contents["fake/based-on.json"]))
    return repo, pin_path, pin, sources, based_on


class ValidatorTests(unittest.TestCase):
    def test_false_is_not_zero_and_true_is_not_one(self):
        v = Validator({"enum": [0, 0.5, 1]})
        self.assertTrue(v.is_valid(0) and v.is_valid(1.0) and v.is_valid(0.5))
        self.assertFalse(v.is_valid(False))
        self.assertFalse(v.is_valid(True))
        self.assertFalse(Validator({"const": False}).is_valid(0))
        self.assertFalse(Validator({"type": "integer"}).is_valid(True))

    def test_unknown_keyword_external_ref_nested_id_are_refused(self):
        for schema in ({"type": "object", "unevaluatedProperties": False},
                       {"$ref": "https://example.invalid/x.json"},
                       {"properties": {"a": {"$id": "other", "type": "string"}}},
                       {"$ref": "#/$defs/missing"}):
            with self.assertRaises(SchemaUnsupported):
                Validator(schema)

    def test_pattern_digits_are_ascii_only(self):
        self.assertFalse(Validator({"type": "string", "pattern": r"^\d{4}$"}).is_valid("２０２７"))

    def test_pattern_dollar_is_true_end_like_ajv(self):
        # reviewer 抓到：Python 的 $ 會放過結尾換行，P4 的 Ajv 不會。
        v = Validator({"type": "string", "pattern": r"^[0-9A-Z]{4,6}$"})
        self.assertTrue(v.is_valid("3231"))
        self.assertFalse(v.is_valid("3231\n"))
        self.assertTrue(Validator({"type": "string", "pattern": r"^a[$]b$"}).is_valid("a$b"))

    def test_oneof_reports_closest_branch(self):
        v = Validator({"oneOf": [
            {"type": "object", "required": ["method", "eps"], "properties": {"method": {"const": "pe"}}},
            {"type": "object", "required": ["method", "reason"], "properties": {"method": {"const": "none"}}}]})
        errors = v.errors({"method": "pe"})
        self.assertTrue(any("eps" in m for _, _, m in errors))


class FakeP4GateTests(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.repo, self.pin_path, self.pin, self.sources, self.based_on = build_fake_p4(self.tmp)
        self.pkg = make_positive(self.tmp / "pkg", based_on=self.based_on, manifest_sources=self.sources)

    def tearDown(self):
        shutil.rmtree(self.tmp)

    def run_gate(self, pkg=None, **kwargs):
        kwargs.setdefault("p4_repo", self.repo)
        kwargs.setdefault("pin_path", self.pin_path)
        return gate.run(pkg or self.pkg, **kwargs)

    def test_synthetic_complete_passes_and_pin_untouched(self):
        before = self.pin_path.read_bytes()
        code, result = self.run_gate()
        self.assertEqual((code, result["findings"]), (0, []), gate.render(result))
        self.assertEqual(self.pin_path.read_bytes(), before)

    # --- 拒用：P4 端與 pin 不同 ---
    def test_tampered_pin_sha_is_refused(self):
        pin = copy.deepcopy(self.pin)
        pin["schemas"]["judgment"]["sha256"] = "0" * 64
        dump(self.pin_path, pin)
        before = self.pin_path.read_bytes()
        code, result = self.run_gate()
        self.assertEqual((code, result["verdict"], result["code"]), (2, "REFUSED", "P4_SCHEMA_DRIFT"))
        self.assertEqual(self.pin_path.read_bytes(), before, "gate 不得改寫 pin")

    def test_p4_moving_forward_does_not_move_the_pin(self):
        # P4 HEAD 換了 schema：gate 仍讀 pin 的舊 commit，不自動跟上。
        target = self.repo / self.pin["schemas"]["judgment"]["path"]
        target.write_text('{"type": "object", "required": ["nope"]}')
        git(self.repo, "commit", "-qam", "p4 changed schema")
        code, result = self.run_gate()
        self.assertEqual(code, 0, gate.render(result))
        code, result = self.run_gate(p4_commit=subprocess.run(
            ["git", "-C", str(self.repo), "rev-parse", "HEAD"], capture_output=True, text=True).stdout.strip())
        self.assertEqual((code, result["code"]), (2, "P4_COMMIT_NOT_PINNED"))

    def test_rewritten_history_with_same_paths_is_refused(self):
        # 另一個 repo 同路徑但內容不同（等同 schema 被改）：commit 不在、或 SHA 不符都拒用。
        other = self.tmp / "other"
        other.mkdir()
        git(other, "init", "-q")
        for rel in (self.pin["spec"]["path"], self.pin["schemas"]["judgment"]["path"], self.pin["schemas"]["rubric"]["path"]):
            (other / rel).parent.mkdir(parents=True, exist_ok=True)
            (other / rel).write_text('{"type": "object"}')
        git(other, "add", "-A")
        git(other, "commit", "-qm", "x")
        code, result = self.run_gate(p4_repo=other)
        self.assertEqual((code, result["code"]), (2, "P4_COMMIT_MISSING"))
        pin = copy.deepcopy(self.pin)
        pin["commit"] = subprocess.run(["git", "-C", str(other), "rev-parse", "HEAD"], capture_output=True, text=True).stdout.strip()
        dump(self.pin_path, pin)
        code, result = self.run_gate(p4_repo=other)
        self.assertEqual((code, result["code"]), (2, "P4_SCHEMA_DRIFT"))

    def test_missing_p4_repo_is_refused(self):
        code, result = self.run_gate(p4_repo=self.tmp / "no-such-repo")
        self.assertEqual((code, result["code"]), (2, "P4_REPO_UNAVAILABLE"))

    @unittest.skipIf(os.geteuid() == 0, "root 不受目錄權限限制")
    def test_unreadable_p4_repo_is_refused_not_crashed(self):
        locked = self.tmp / "locked"
        (locked / "p4").mkdir(parents=True)
        locked.chmod(0)
        try:  # tearDown 的 rmtree 先於 addCleanup，權限要在這裡就還原
            code, result = self.run_gate(p4_repo=locked / "p4")
        finally:
            locked.chmod(0o700)
        self.assertEqual((code, result["code"]), (2, "P4_REPO_UNAVAILABLE"))

    def test_unsupported_schema_is_refused_not_skipped(self):
        target = self.repo / self.pin["schemas"]["rubric"]["path"]
        raw = json.dumps({"type": "object", "unevaluatedProperties": False}).encode()
        target.write_bytes(raw)
        git(self.repo, "commit", "-qam", "unsupported")
        pin = copy.deepcopy(self.pin)
        pin["commit"] = subprocess.run(["git", "-C", str(self.repo), "rev-parse", "HEAD"], capture_output=True, text=True).stdout.strip()
        pin["schemas"]["rubric"].update(sha256=sha(raw), bytes=len(raw))
        dump(self.pin_path, pin)
        code, result = self.run_gate()
        self.assertEqual((code, result["code"]), (2, "SCHEMA_UNSUPPORTED"))

    # --- RS-32 真實中間件：不靠 P4 schema 也要被擋並說出缺什麼 ---
    def test_rs32_intermediate_rejected_without_schema(self):
        for directory in (PASS1, INITIAL):
            code, result = self.run_gate(pkg=directory)
            self.assertEqual(code, 1)
            found = codes(result)
            for expected in ("UNKNOWN_AS_NULL", "EMPTY_VALIDITY", "DANGLING_MARKER", "DETERMINED_WITHOUT_SOURCE"):
                self.assertIn(expected, found, directory.name)
            text = gate.render(result)
            self.assertIn("level 0＋gapStatus \"pending\"", text)
            self.assertIn("效期", text)

    # --- 哨兵冒充 ---
    def test_zero_without_gapstatus_is_rejected(self):
        def mutate(j):
            j["directions"][0]["factors"]["轉"].pop("gapStatus")
        edit(self.pkg, "judgment.json", mutate)
        code, result = self.run_gate()
        self.assertEqual(code, 1)
        self.assertIn("ZERO_WITHOUT_GAPSTATUS", codes(result))

    def test_false_catalyst_without_check_is_rejected(self):
        def mutate_j(j):
            j["directions"][2]["catalyst"]["sources"] = []
        def mutate_e(e):
            for entry in e["entries"]:
                if entry["pointer"] == "/directions/2/catalyst":
                    entry["sources"] = []
        edit(self.pkg, "judgment.json", mutate_j)
        edit(self.pkg, "field-evidence.json", mutate_e)
        code, result = self.run_gate()
        self.assertIn("FALSY_WITHOUT_CHECK", codes(result))

    def test_zero_eps_and_blank_string_are_rejected(self):
        def mutate(j):
            j["directions"][0]["valuation"] = dict(
                method="pe", comparable=True, quality="research", validUntil="2027-01-15",
                sources=[dict(label="x", url=SYN_URL.format(code="3231", field="valuation"))],
                eps=dict(value="0", window="four-quarter", note=" "),
                multiple=dict(value="15", sourceTier="research"))
        edit(self.pkg, "judgment.json", mutate)
        code, result = self.run_gate()
        self.assertTrue({"ZERO_AS_UNKNOWN", "EMPTY_STRING"} <= codes(result), gate.render(result))

    def test_half_without_gapstatus_rejected_but_half_pending_allowed(self):
        # P4 歷史判斷包 c 有 8 筆 0.5＋pending，是合法寫法；0.5 不帶 gapStatus 則違反規格。
        def mutate(j):
            j["directions"][0]["factors"]["轉"].update(level=0.5, gapStatus="pending",
                                                       sources=[dict(label="x", url=SYN_URL.format(code="3231", field="t"))])
        edit(self.pkg, "judgment.json", mutate)
        self.assertNotIn("HALF_WITHOUT_GAPSTATUS", codes(self.run_gate()[1]))
        edit(self.pkg, "judgment.json", lambda j: j["directions"][0]["factors"]["轉"].pop("gapStatus"))
        self.assertIn("HALF_WITHOUT_GAPSTATUS", codes(self.run_gate()[1]))

    # --- P4 收件程式在 schema 之外的硬拒收（reviewer major 1） ---
    def test_p4_hard_rules_duplicate_id_member_and_source_validity(self):
        def mutate(j):
            j["directions"][1]["id"] = j["directions"][0]["id"]
            j["directions"][2]["members"] = ["9999"]
            j["directions"][3]["catalyst"]["sources"][0]["validUntil"] = "2027-01-10"
        edit(self.pkg, "judgment.json", mutate)
        found = codes(self.run_gate()[1])
        self.assertTrue({"P4_DUPLICATE_DIRECTION_ID", "P4_REPRESENTATIVE_NOT_MEMBER", "P4_PARENT_EXCEEDS_SOURCE"} <= found, found)

    def test_wrong_shapes_do_not_crash_into_a_verdict(self):
        def mutate(j):
            j["directions"][0]["representative"] = "3231"
            j["directions"][1]["factors"] = []
        edit(self.pkg, "judgment.json", mutate)
        edit(self.pkg, "financial-inputs.json", lambda f: f["companies"].append("bad"))
        code, result = self.run_gate()
        self.assertIn(code, (1, 2))
        self.assertNotEqual(result["verdict"], "PASS")

    def test_owner_ruling_blank_and_missing_status(self):
        edit(self.pkg, "rubric.json", lambda r: r.update(ownerRuling="  "))
        edit(self.pkg, "field-evidence.json", lambda e: e["entries"][0].pop("status"))
        found = codes(self.run_gate()[1])
        self.assertTrue({"EMPTY_STRING", "EVIDENCE_STATUS_MISSING"} <= found, found)

    def test_renamed_judgment_is_not_silently_skipped(self):
        (self.pkg / "judgment.json").rename(self.pkg / "research-judgment.json")
        manifest = json.loads((self.pkg / "manifest.json").read_text(encoding="utf-8"))
        for record in manifest["files"]:
            if record["path"] == "judgment.json":
                record["path"] = "research-judgment.json"
        dump(self.pkg / "manifest.json", manifest)
        code, result = self.run_gate()
        self.assertEqual(code, 1)
        self.assertIn("UNCHECKED_DELIVERABLE", codes(result))
        self.assertEqual(self.run_gate(judgment_name="research-judgment.json")[0], 0)

    def test_opposing_zero_without_sources_is_rejected(self):
        def mutate(j):
            j["directions"][1]["factors"]["缺"].update(gapStatus="opposing", sources=[])
        edit(self.pkg, "judgment.json", mutate)
        self.assertIn("ZERO_WITHOUT_EVIDENCE", codes(self.run_gate()[1]))

    # --- 效期 ---
    def test_null_validity_in_evidence_is_rejected(self):
        def mutate(e):
            e["entries"][0]["validUntil"] = None
            e["entries"][3]["sources"][0]["validUntil"] = None
        edit(self.pkg, "field-evidence.json", mutate)
        found = codes(self.run_gate()[1])
        self.assertTrue({"EMPTY_VALIDITY", "SOURCE_VALIDITY_EMPTY", "VALIDITY_MISMATCH"} <= found, found)

    def test_validity_longer_than_source_and_fake_date(self):
        def mutate_j(j):
            j["directions"][0]["factors"]["財"]["validUntil"] = "2027-06-30"
        def mutate_e(e):
            e["entries"][3]["validUntil"] = "2027-06-30"
            e["entries"][3]["sources"][0]["observedAt"] = "2026-02-30"
        edit(self.pkg, "judgment.json", mutate_j)
        edit(self.pkg, "field-evidence.json", mutate_e)
        found = codes(self.run_gate()[1])
        self.assertTrue({"VALIDITY_EXCEEDS_SOURCE", "INVALID_DATE"} <= found, found)

    # --- G1 口徑衝突 ---
    def test_financial_factor_contradicting_inputs_is_rejected(self):
        def mutate(j):
            factor = j["directions"][0]["factors"]["財"]
            self.assertEqual(factor["level"], 1)
            factor.update(level=0, gapStatus="opposing")
        edit(self.pkg, "judgment.json", mutate)
        self.assertIn("FINANCIAL_FACTOR_CONFLICT", codes(self.run_gate()[1]))

    def test_same_metric_two_values_is_rejected(self):
        def mutate(f):
            fields = f["companies"][0]["fields"]
            twin = copy.deepcopy(fields[0])
            twin["value"] = str(int(twin["value"]) + 1)
            fields.append(twin)
        edit(self.pkg, "financial-inputs.json", mutate)
        self.assertIn("METRIC_CONFLICT", codes(self.run_gate()[1]))

    def test_rubric_version_and_evidence_code_mismatch(self):
        edit(self.pkg, "judgment.json", lambda j: j.update(rubricVersion="2027-other"))
        edit(self.pkg, "field-evidence.json", lambda e: e["entries"][0].update(code="9999"))
        found = codes(self.run_gate()[1])
        self.assertTrue({"RUBRIC_VERSION_MISMATCH", "EVIDENCE_CODE_MISMATCH"} <= found, found)

    # --- G2 同一來源算兩次 ---
    def test_duplicate_source_and_same_bytes_two_urls(self):
        def mutate(e):
            srcs = e["entries"][3]["sources"]
            srcs.append(copy.deepcopy(srcs[0]))
            twin = copy.deepcopy(srcs[1])
            twin["url"] = twin["url"] + "&mirror=1"
            twin["renderedHtmlSha256"] = srcs[0]["renderedHtmlSha256"]
            srcs.append(twin)
        edit(self.pkg, "field-evidence.json", mutate)
        found = codes(self.run_gate()[1])
        self.assertTrue({"DUPLICATE_SOURCE", "SAME_BYTES_TWO_SOURCES"} <= found, found)

    # --- G3 懸空 ---
    def test_dangling_marker_ref_and_orphan(self):
        edit(self.pkg, "judgment.json", lambda j: j["directions"][4]["catalyst"].update(reason="待 2026-11-30（星期一）後補查"))

        def mutate(e):
            e["entries"][5]["sources"] = [dict(label="內部", internalRef="research/no/such/file.json",
                                              observedAt="2026-12-10", validUntil="2027-03-31")]
            e["entries"].append(dict(code="3231", pointer="/directions/99/catalyst", status="x", sources=[],
                                     observedAt="2026-12-10", validUntil="2027-01-15"))
        edit(self.pkg, "field-evidence.json", mutate)
        found = codes(self.run_gate()[1])
        self.assertTrue({"DANGLING_MARKER", "DANGLING_INTERNAL_REF", "ORPHAN_EVIDENCE"} <= found, found)

    def test_owner_ruling_marker_is_allowed_but_noted(self):
        code, result = self.run_gate()
        self.assertEqual(code, 0)
        self.assertTrue(any("ownerRuling" in n for n in result["notes"]))

    # --- 完整性 ---
    def test_bytes_changed_after_manifest_is_rejected(self):
        path = self.pkg / "rubric.json"
        path.write_bytes(path.read_bytes() + b" ")
        self.assertIn("BYTES_DRIFT", codes(self.run_gate()[1]))

    def test_manifest_built_on_other_schema_is_rejected(self):
        def mutate(m):
            m["sources"][1]["sha256"] = "b" * 64
        manifest = json.loads((self.pkg / "manifest.json").read_text(encoding="utf-8"))
        mutate(manifest)
        dump(self.pkg / "manifest.json", manifest)
        self.assertIn("MANIFEST_P4_SOURCE_MISMATCH", codes(self.run_gate()[1]))

    def test_duplicate_json_key_is_rejected(self):
        path = self.pkg / "rubric.json"
        path.write_text(path.read_text(encoding="utf-8").replace("{", '{"version": "x", ', 1), encoding="utf-8")
        refresh_manifest(self.pkg)
        self.assertIn("JSON_INVALID", codes(self.run_gate()[1]))

    def test_empty_package_is_not_green(self):
        empty = self.tmp / "empty"
        empty.mkdir()
        code, result = self.run_gate(pkg=empty)
        self.assertEqual(code, 1)
        self.assertTrue({"MANIFEST_MISSING", "NOTHING_TO_CHECK"} <= codes(result))

    # --- claim_id 開關（帳本出現前預設關） ---
    def test_claim_id_switch(self):
        self.assertEqual(self.run_gate()[0], 0)
        code, result = self.run_gate(require_claim_ids=True)
        self.assertIn("CLAIM_ID_MISSING", codes(result))

        def mutate(e):
            for entry in e["entries"]:
                if entry["sources"]:
                    entry["claimIds"] = ["C-001"]
        edit(self.pkg, "field-evidence.json", mutate)
        ledger = self.tmp / "sources.jsonl"
        ledger.write_text(json.dumps({"claim_id": "C-002"}) + "\n", encoding="utf-8")
        code, result = self.run_gate(require_claim_ids=True, claim_ledger=ledger)
        self.assertIn("DANGLING_CLAIM_ID", codes(result))
        ledger.write_text(json.dumps({"claim_id": "C-001"}) + "\n", encoding="utf-8")
        self.assertEqual(self.run_gate(require_claim_ids=True, claim_ledger=ledger)[0], 0)
        ledger.write_text("", encoding="utf-8")
        self.assertEqual(self.run_gate(claim_ledger=ledger)[1]["code"], "LEDGER_EMPTY")

    def test_cli_exit_codes(self):
        argv = ["--package", str(self.pkg), "--p4-repo", str(self.repo), "--pin", str(self.pin_path)]
        sink = io.StringIO()
        with contextlib.redirect_stdout(sink), contextlib.redirect_stderr(sink):
            self.assertEqual(gate.main(argv), 0)
            self.assertEqual(gate.main(argv[:2] + ["--p4-repo", str(self.tmp / "none"), "--pin", str(self.pin_path)]), 2)
            self.assertEqual(gate.main([]), 64)
        self.assertIn("通過（exit 0）", sink.getvalue())
        self.assertIn("拒用（exit 2）", sink.getvalue())

    def test_default_p4_repo_resolution(self):
        with unittest.mock.patch.dict(os.environ, {"RS_P4_REPO": "~/custom-p4", "HOME": str(self.tmp)}):
            self.assertEqual(gate.default_p4_repo(), self.tmp / "custom-p4")
        fake_root = self.tmp / "ws" / "jcv-self-media"
        fake_root.mkdir(parents=True)
        sibling = self.tmp / "ws" / "jcv-courses"
        (sibling / ".git").mkdir(parents=True)
        env = {k: v for k, v in os.environ.items() if k != "RS_P4_REPO"}
        with unittest.mock.patch.dict(os.environ, env, clear=True), \
                unittest.mock.patch.object(gate, "ROOT", fake_root):
            # 若執行環境沒有 /Volumes/JCV-Projects/app/jcv-courses，會退回相鄰 checkout
            resolved = gate.default_p4_repo()
            self.assertIn(resolved, (Path("/Volumes/JCV-Projects/app/jcv-courses"), sibling))
        missing_root = self.tmp / "empty-ws" / "jcv-self-media"
        missing_root.mkdir(parents=True)
        real_exists = Path.exists

        def no_prod_p4(p):
            if p == Path("/Volumes/JCV-Projects/app/jcv-courses/.git"):
                return False
            return real_exists(p)

        with unittest.mock.patch.dict(os.environ, env, clear=True), \
                unittest.mock.patch.object(gate, "ROOT", missing_root), \
                unittest.mock.patch.object(Path, "exists", no_prod_p4):
            self.assertEqual(gate.default_p4_repo(), Path("/Volumes/JCV-Projects/app/jcv-courses"))
            self.assertFalse(str(gate.default_p4_repo()).startswith("/home/"))


@unittest.skipUnless(real_p4_available() or os.environ.get("RS_P4_GATE_REQUIRE_REAL") == "1",
                     "P4 repo 不在本機（CI 正常）；交件前本機設 RS_P4_GATE_REQUIRE_REAL=1 強制跑")
class RealP4GateTests(unittest.TestCase):
    def setUp(self):
        self.assertTrue(real_p4_available(), f"找不到 P4 repo {gate.DEFAULT_P4_REPO} 或 pin commit")
        self.tmp = Path(tempfile.mkdtemp())

    def tearDown(self):
        shutil.rmtree(self.tmp)

    def test_rs32_intermediate_rejected_by_real_schema(self):
        for directory in (PASS1, INITIAL):
            code, result = gate.run(directory)
            self.assertEqual(code, 1, directory.name)
            self.assertTrue(any(f["group"] == "SCHEMA" and f["file"] == "judgment-skeleton.json" for f in result["findings"]))
            self.assertFalse(any(f["group"] == "SCHEMA" and f["file"] == "rubric.json" for f in result["findings"]),
                             "RS-32 rubric 已通過 P4 候選 schema，gate 不能更嚴地說 schema 不收")
            self.assertFalse(any(f["group"] == "INTEGRITY" for f in result["findings"]), gate.render(result))

    def test_synthetic_complete_passes_real_schema(self):
        pkg = make_positive(self.tmp / "pkg")
        code, result = gate.run(pkg)
        self.assertEqual((code, result["findings"]), (0, []), gate.render(result))

    def test_trailing_newline_rejected_like_ajv(self):
        pkg = make_positive(self.tmp / "pkg")
        edit(pkg, "judgment.json", lambda j: j.update(bundleId=j["bundleId"] + "\n"))
        code, result = gate.run(pkg)
        self.assertEqual(code, 1)
        self.assertTrue(any(f["group"] == "SCHEMA" and f["path"] == "/bundleId" for f in result["findings"]), gate.render(result))

    def test_gate_catches_what_schema_lets_through(self):
        pkg = make_positive(self.tmp / "pkg")
        edit(pkg, "judgment.json", lambda j: j["directions"][0]["factors"]["轉"].pop("gapStatus"))
        code, result = gate.run(pkg)
        self.assertEqual(code, 1)
        self.assertFalse([f for f in result["findings"] if f["group"] == "SCHEMA"], "P4 schema 本身允許 level 0 不帶 gapStatus")
        self.assertIn("ZERO_WITHOUT_GAPSTATUS", codes(result))

    def test_tampered_pin_sha_refused_against_real_p4(self):
        pin = copy.deepcopy(REAL_PIN)
        pin["schemas"]["judgment"]["sha256"] = "f" * 64
        pin_path = self.tmp / "pin.json"
        dump(pin_path, pin)
        code, result = gate.run(PASS1, pin_path=pin_path)
        self.assertEqual((code, result["code"]), (2, "P4_SCHEMA_DRIFT"))
        code, result = gate.run(PASS1, p4_commit="0" * 40)
        self.assertEqual((code, result["code"]), (2, "P4_COMMIT_NOT_PINNED"))

    def test_q7b_proposal_accepts_open_field_and_rejects_other_paths(self):
        path = self.tmp / "q7b.json"
        change = {"schema": "imap.proposal/v1", "id": "TEST", "author": "TEST",
                  "requiredRole": "owner-ruling", "field": "/targets/0/legalWindow/companyCategory",
                  "from": None, "to": "合成一般上市", "status": "open"}
        proposal = {"schema": "imap.proposal/v1", "changes": [change]}
        dump(path, proposal)
        self.assertEqual(gate.run_q7b_proposal(path)[0], 0)
        self.assertEqual(gate.run_q7b_proposal(path, p4_commit="0" * 40)[1]["code"], "P4_COMMIT_NOT_PINNED")
        for update in ({"field": "/targets/0/legalWindow/effectiveFrom"}, {"status": "adopted"},
                       {"from": "old"}, {"to": None}, {"field": "/targets/3/legalWindow/companyCategory"}):
            dump(path, {**proposal, "changes": [{**change, **update}]})
            self.assertIn("Q7B_CANDIDATE_SCOPE", codes(gate.run_q7b_proposal(path)[1]))
        dump(path, {**proposal, "changes": [change, dict(change)]})
        self.assertIn("Q7B_CANDIDATE_SCOPE", codes(gate.run_q7b_proposal(path)[1]))
        for field, value in (("exception", "none"), ("statutoryDeadlineDate", "2027-03-16")):
            date_change = {**change, "field": f"/targets/0/legalWindow/{field}", "to": value}
            dump(path, {**proposal, "changes": [date_change]})
            self.assertIn("Q7B_YEAR_END_ORIGINAL_PENDING", codes(gate.run_q7b_proposal(path)[1]))

    def test_q7b_rule_reference_requires_official_origin_and_fingerprint(self):
        ref = {"url": "https://law.moj.gov.tw/article", "article": "第 36 條",
               "retrievedAt": "2026-11-20T08:00:00+08:00", "sha256": SYN_SHA}
        self.assertTrue(gate.q7b_rule_ref(ref))
        for update in ({"url": "https://twse.com.tw.example.org/article"}, {"sha256": "unknown"},
                       {"retrievedAt": "2026-11-20T08:00:00"}, {"article": ""}):
            self.assertFalse(gate.q7b_rule_ref({**ref, **update}))

    def test_differential_against_jsonschema_when_installed(self):
        try:
            from jsonschema import Draft202012Validator
        except ImportError:
            self.skipTest("jsonschema 未安裝；只有本機做差分")
        p4 = gate.load_p4(gate.DEFAULT_P4_REPO, REAL_PIN)
        pkg = make_positive(self.tmp / "pkg")
        cases = [("judgment", json.loads((d / "judgment-skeleton.json").read_text(encoding="utf-8"))) for d in (PASS1, INITIAL)]
        cases += [("rubric", json.loads((d / "rubric.json").read_text(encoding="utf-8"))) for d in (PASS1, INITIAL)]
        cases += [("judgment", json.loads((pkg / "judgment.json").read_text(encoding="utf-8")))]
        for role in ("judgment", "rubric"):
            entry = REAL_PIN["schemas"][role]
            raw = subprocess.run(["git", "-C", str(gate.DEFAULT_P4_REPO), "show", f"{REAL_PIN['commit']}:{entry['path']}"],
                                 capture_output=True, check=True).stdout
            schema = json.loads(raw)
            reference = Draft202012Validator({k: v for k, v in schema.items() if k != "$id"})
            for case_role, instance in cases:
                if case_role == role:
                    self.assertEqual(p4[role].is_valid(instance), reference.is_valid(instance))


if __name__ == "__main__":
    unittest.main(verbosity=2)
