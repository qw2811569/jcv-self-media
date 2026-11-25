"""固定歷史回件及可攜候選出件測試。全程 stdlib，沒有網路、帳號或模型。"""

import base64
import copy
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
import zipfile

import build
import build_web_inbox
import intake
import pilot_autorun
import pilot_projection
import web_handoff as web


# macOS 的暫存目錄在 /var → /private/var 這種 symlink 底下，製包工具會拒收；測試一律用實際路徑。
tempfile.tempdir = os.path.realpath(tempfile.gettempdir())

HISTORY = build_web_inbox.OUT.parent / "fixtures" / "rs49-rs56.json"
OLD_PARENT = "06e80dd0-099a-495c-949e-f3baa99668f3"
RUN = "rs57-abcdefabcdefabcdefabcdefabcdefab"
STEPS = pilot_autorun.STEPS
ORIGINALS = ("37d6cdc", "36d8657", "353113d", "42e6518", "73807b5d")


class HistoricalTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.release = web.load_release()
        cls.fixtures = json.loads(HISTORY.read_bytes())

    def original(self, index):
        fixture = self.fixtures[index]
        self.assertTrue(fixture["commit"].startswith(ORIGINALS[index]))
        files = {name: intake.encoded(item["data"]) for name, item in fixture["files"].items()}
        self.assertEqual(web.attachment_hashes(files),
                         {name: item["sha256"] for name, item in fixture["files"].items()})
        return files

    def test_rs49_and_rs56_replay_separates_intake_from_a03_attribution(self):
        parents = {}
        for index, number in enumerate((1, 2, 3, 4, 4)):
            with self.subTest(commit=ORIGINALS[index]):
                files = self.original(index)
                original = json.loads(files["checkpoint.json"])
                state = json.loads(files["state-receipt.json"])
                parent = parents.get(number - 1) if number in (2, 4) else None
                result, _ = web.validate_pair(files, self.release, STEPS[number - 1], state["platform"],
                                              parent, historical=True)
                self.assertEqual(result, original)
                self.assertEqual(len(result["read_ids"]), 6 if parent else 3)
                if parent:
                    self.assertEqual(result["findings"][:3], parent["findings"])
                else:
                    parents[number] = result
                if number in (1, 2):
                    with self.assertRaisesRegex(ValueError, "^a03_attachment_attribution$"):
                        web.validate_a03(result, self.release, historical=True)
                    attribution = "A-03 歸因拒絕"
                else:
                    web.validate_a03(result, self.release, historical=True)
                    attribution = "A-03 通過"
                print(f"{ORIGINALS[index]} step {number} received {len(result['read_ids'])}/6 · {attribution}")

    def test_rs56_old_parent_a03_rejected_even_when_hashes_match(self):
        path = build.ROOT / web.RELEASE.parent.parent / "handoffs" / OLD_PARENT
        files = {name: (path / name).read_bytes() for name in web.PAIR}
        before = json.loads(files["checkpoint.json"])
        state = json.loads(files["state-receipt.json"])
        witness = json.loads((path.parent.parent / "reports" / "rs56-cli-replay.json").read_bytes())
        self.assertEqual(web.attachment_hashes(files),
                         {name: witness["input"]["attachments"][name]["sha256"] for name in web.PAIR})
        self.assertEqual(pilot_projection.checkpoint_errors(before), [])
        self.assertEqual(state["checkpoint_sha256"], intake.fingerprint(before))
        with self.assertRaisesRegex(ValueError, "^a03_attachment_attribution$"):
            web.validate_a03(before, self.release, historical=True)
        print("350db0c 舊核件通過格式及 checkpoint 指紋，候選拒絕 a03_attachment_attribution")

    def test_old_direction_and_missing_code_block(self):
        original = json.loads(self.original(0)["checkpoint.json"])
        with self.assertRaisesRegex(ValueError, "^checkpoint_direction_platform_conflict$"):
            web.validate_checkpoint(original, self.release, STEPS[1], "ChatGPT", original)
        print("舊停點交到接手端 → checkpoint_direction_platform_conflict")
        checkpoint = json.loads(self.original(2)["checkpoint.json"])
        checkpoint["findings"][2] = self.release["a03"]
        checkpoint["findings"][0]["limitation"] = "缺官方營收原表與首次可用時間。"
        with self.assertRaisesRegex(ValueError, "^checkpoint_gap_code:RS24-A-01$"):
            web.validate_checkpoint(checkpoint, self.release, STEPS[2], "codex-cli")
        print("缺代碼 → checkpoint_gap_code:RS24-A-01")


class CandidateTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.folder = Path(self.temp.name)
        self.release = web.load_release()

    def test_shipped_bootstrap_end_to_end_both_directions(self):
        raw = build_web_inbox.OUT.read_bytes()
        self.assertEqual(raw, build_web_inbox.assemble())
        code_dir = self.folder / "candidate"
        with zipfile.ZipFile(io.BytesIO(base64.b64decode(raw))) as archive:
            archive.extractall(code_dir)
        tool = code_dir / build.PREFIX / "web_handoff.py"
        self.assertFalse((code_dir / ".git").exists())
        for first, sender, receiver in ((1, "claude.ai", "ChatGPT"), (3, "ChatGPT", "claude.ai")):
            with self.subTest(first=first):
                self.run_direction(tool, first, sender, receiver)

    def call(self, tool, command, step, platform, *args, error=None):
        result = subprocess.run([sys.executable, "-B", str(tool), command, "--step", str(step),
                                 "--platform", platform, "--run-id", RUN, *map(str, args)],
                                cwd=self.folder, capture_output=True, check=False)
        if error:
            self.assertEqual(result.returncode, 2, result.stderr)
            self.assertEqual(json.loads(result.stderr)["reason"], error)
            self.assertEqual(result.stdout, b"")
            return None
        self.assertEqual(result.returncode, 0, result.stderr.decode())
        return json.loads(result.stdout)

    def run_direction(self, tool, first, sender, receiver):
        folder = self.folder / f"step{first}"
        folder.mkdir()
        inspected = self.call(tool, "inspect", first, sender, "--out", folder / "pilot")
        self.assertEqual(inspected["pilot_sha256"], build.sha((folder / "pilot/pilot.md").read_bytes()))
        stopped = folder / "paused"
        findings = self.draft(folder, "first", (
            self.finding(0, "B-OFFICIAL-REV"), self.finding(1, "B-CUSTOMER"), inspected["a03"]))
        ready = self.call(tool, "prepare", first, sender, "--findings", findings, "--out", stopped)
        self.assertEqual(len(ready["read_ids"]), 3)
        paused = stopped / "handoff.txt"
        parent = folder / "parent.txt"
        parent.write_bytes(b"\n```text\n" + paused.read_bytes().replace(b"\n", b"\n\n") + b"```\n")
        anchored_parent = ("--parent", parent, "--parent-expect", ready["output"]["delivery_sha256"])
        self.call(tool, "inspect", first + 1, receiver, "--parent", parent, "--out", folder / "pilot2",
                  error="parent_fingerprint_required")
        continued = self.call(tool, "inspect", first + 1, receiver, *anchored_parent, "--out", folder / "pilot2")
        self.assertEqual(continued["parent"], ready["output"])
        self.assertEqual(continued["new_claim_ids"], pilot_projection.CLAIMS[3:])
        truncated = folder / "drive-summary.txt"
        truncated.write_text("連接器只回摘要。", encoding="utf-8")
        self.call(tool, "inspect", first + 1, receiver, "--parent", truncated,
                  "--parent-expect", ready["output"]["delivery_sha256"], "--out", folder / "manual",
                  error="handoff_missing")
        manual_parent = ("--parent", paused, "--parent-expect", ready["output"]["delivery_sha256"])
        manual = self.call(tool, "inspect", first + 1, receiver, *manual_parent, "--out", folder / "manual")
        self.assertEqual(continued, manual)
        complete = folder / "complete"
        findings2 = self.draft(folder, "second", (
            self.finding(3, "B-CUSTOMER"), self.finding(4, "B-FORECAST"), self.finding(5, "B-FORECAST")))
        done = self.call(tool, "prepare", first + 1, receiver, *manual_parent, "--findings", findings2,
                         "--out", complete)
        self.assertEqual(done["read_ids"], pilot_projection.CLAIMS)
        checkpoint = json.loads((complete / "checkpoint.json").read_bytes())
        old = json.loads((stopped / "checkpoint.json").read_bytes())
        self.assertEqual(checkpoint["findings"][:3], old["findings"])
        with_prior = (*anchored_parent, "--prior", complete / "handoff.txt")
        self.call(tool, "prepare", first + 1, receiver, *with_prior, error="readback_fingerprint_required")
        reused = self.call(tool, "prepare", first + 1, receiver, *with_prior, "--findings", findings2,
                           "--expect", done["output"]["delivery_sha256"])
        self.assertEqual(reused["status"], "duplicate")
        self.assertEqual(done["output"], reused["output"])
        changed = self.draft(folder, "changed", (
            self.finding(3, "B-CUSTOMER", "另一筆觀察。"), self.finding(4, "B-FORECAST"),
            self.finding(5, "B-FORECAST")))
        self.call(tool, "prepare", first + 1, receiver, *with_prior, "--findings", changed,
                  "--expect", done["output"]["delivery_sha256"],
                  error="same_id_different_content_or_repeated_item_id")
        alternate = folder / "same-id-alternate"
        self.call(tool, "prepare", first + 1, receiver, *anchored_parent, "--findings", changed,
                  "--out", alternate)
        self.call(tool, "prepare", first + 1, receiver, *anchored_parent, "--prior", alternate / "handoff.txt",
                  "--expect", done["output"]["delivery_sha256"], error="handoff_readback_mismatch")
        # 舊 Drive 件查不到時，重送只能用原檔及原指紋，不能再跑草稿或產檔。
        for step, platform, ancestry, delivery, audit in (
            (first, sender, (), stopped, ready), (first + 1, receiver, anchored_parent, complete, done),
        ):
            expected = ("--expect", audit["output"]["delivery_sha256"])
            original = ("--original", delivery / "handoff.txt")
            before = (delivery / "handoff.txt").read_bytes()
            resent = self.call(tool, "resend", step, platform, *ancestry, *original, *expected)
            self.assertEqual(resent["status"], "resend_verified")
            self.assertEqual(resent["output"], audit["output"])
            self.assertEqual((delivery / "handoff.txt").read_bytes(), before)
            decorated = delivery / "decorated.txt"
            decorated.write_bytes(b"Extra formatting before the envelope.\n" + before)
            self.call(tool, "resend", step, platform, *ancestry, "--original", decorated, *expected,
                      error="handoff_original_bytes_mismatch")
            readback = self.call(tool, "prepare", step, platform, *ancestry, "--prior", decorated, *expected)
            self.assertEqual(readback["status"], "duplicate")
            self.assertEqual(readback["output"], audit["output"])
            self.call(tool, "resend", step, platform, *ancestry, *expected,
                      error="resend_original_required_without_draft_or_output")
            self.call(tool, "resend", step, platform, *ancestry, *original, *expected, "--findings", changed,
                      error="resend_original_required_without_draft_or_output")
            self.call(tool, "resend", step, platform, *ancestry, *original,
                      error="readback_fingerprint_required")
        self.call(tool, "resend", first + 1, receiver, *anchored_parent, "--original", alternate / "handoff.txt",
                  "--expect", done["output"]["delivery_sha256"], error="handoff_readback_mismatch")

        # 整組重新封裝仍可能自洽。期望指紋來自送出端聊天，不能接受同-ID 替代品。
        changed_parent = self.draft(folder, "changed-parent", (
            self.finding(0, "B-OFFICIAL-REV", "停點遭換成另一件。"),
            self.finding(1, "B-CUSTOMER"), inspected["a03"]))
        substitute = folder / "substitute"
        self.call(tool, "prepare", first, sender, "--findings", changed_parent, "--out", substitute)
        original_parent = parent.read_bytes()
        parent.write_bytes((substitute / "handoff.txt").read_bytes())
        self.call(tool, "inspect", first + 1, receiver, *anchored_parent, "--out", folder / "bad",
                  error="handoff_parent_readback_mismatch")
        self.call(tool, "prepare", first + 1, receiver, *anchored_parent, "--findings", findings2,
                  "--out", folder / "bad", error="handoff_parent_readback_mismatch")
        parent.write_bytes(original_parent)
        lines = parent.read_bytes().splitlines()
        line = next(i for i, raw in enumerate(lines) if raw.startswith(b"RS57-DATA"))
        lines[line] = lines[line][:14] + bytes([65 if lines[line][14] != 65 else 66]) + lines[line][15:]
        parent.write_bytes(b"\n".join(lines))
        self.call(tool, "inspect", first + 1, receiver, *anchored_parent, "--out", folder / "bad",
                  error="handoff_sha256")
        self.assertFalse((folder / "bad").exists())
        print(f"{sender} → {receiver}: 3/6 → 6/6，原樣保留父三筆，重送重用，改件與破損拒絕（離線）")
        print("同 ID 自洽替代品：父件 handoff_parent_readback_mismatch；重試件 handoff_readback_mismatch")
        print("找不到舊件：只重送原交接檔，無原檔、無原指紋、帶新稿均拒絕")
        print("同一父件：Drive 摘要阻擋，換備援原檔後可首次出件")
        print("重送拒收外層加字的檔案，Drive 讀回仍容許外層排版")

    def finding(self, index, code, observation="固定測試回件。"):
        return {"claim_id": pilot_projection.CLAIMS[index], "observation": observation,
                "limitation": code + " " + self.release["gaps"][code]["summary"]}

    @staticmethod
    def draft(folder, label, findings):
        path = folder / (label + ".json")
        path.write_bytes(intake.encoded({"findings": list(findings)}))
        return path

    def test_recomputed_transport_still_rejects_state_and_version_conflicts(self):
        findings = [self.finding(0, "B-OFFICIAL-REV"), self.finding(1, "B-CUSTOMER"), self.release["a03"]]
        files = web.make_delivery(self.release, STEPS[0], RUN, findings, None)
        pair = {key: files[key] for key in web.PAIR}
        bad = copy.copy(pair)
        state = json.loads(bad["state-receipt.json"])
        state["checkpoint_sha256"] = "a" * 64
        bad["state-receipt.json"] = intake.encoded(state)
        forged = web.transport(bad, None, self.release)
        with self.assertRaisesRegex(ValueError, "^state_receipt_checkpoint_mismatch$"):
            web.verify_slot(forged, self.release, STEPS[0], RUN)
        bad = copy.copy(pair)
        checkpoint = json.loads(bad["checkpoint.json"])
        checkpoint["findings"][2]["observation"] = "附件記載，固定同一組輸入時，年減幅算式與顯示精度一致。"
        bad["checkpoint.json"] = intake.encoded(checkpoint)
        state = json.loads(bad["state-receipt.json"])
        state["checkpoint_sha256"] = state["original_sha256"] = intake.fingerprint(checkpoint)
        bad["state-receipt.json"] = intake.encoded(state)
        with self.assertRaisesRegex(ValueError, "^a03_attachment_attribution$"):
            web.verify_slot(web.transport(bad, None, self.release), self.release, STEPS[0], RUN)
        wrong_release = dict(self.release, release_sha256="b" * 64)
        with self.assertRaisesRegex(ValueError, "^handoff_candidate_version_or_files$"):
            web.verify_slot(files["handoff.txt"], wrong_release, STEPS[0], RUN)
        parent = web.verify_slot(files["handoff.txt"], self.release, STEPS[0], RUN)
        after = web.make_delivery(self.release, STEPS[1], RUN, [
            self.finding(3, "B-CUSTOMER"), self.finding(4, "B-FORECAST"), self.finding(5, "B-FORECAST")], parent)
        with self.assertRaisesRegex(ValueError, "^handoff_parent_fingerprints$"):
            web.verify_slot(after["handoff.txt"], self.release, STEPS[1], RUN,
                            dict(parent, witness=dict(parent["witness"], delivery_sha256="c" * 64)))
        mutated = {key: after[key] for key in web.PAIR}
        child = json.loads(mutated["checkpoint.json"])
        child["findings"][0]["observation"] = "改寫父筆。"
        mutated["checkpoint.json"] = intake.encoded(child)
        forged_child = web.transport(mutated, parent["witness"], self.release)
        with self.assertRaisesRegex(ValueError, "^checkpoint_parent_findings_changed$"):
            web.verify_slot(forged_child, self.release, STEPS[1], RUN, parent)


if __name__ == "__main__":
    unittest.main()
