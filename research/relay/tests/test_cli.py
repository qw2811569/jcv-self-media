import contextlib
import io
import json
import os
from pathlib import Path
import stat
import sys
import tempfile
import unittest
import unittest.mock

from helpers import AREA, bear, claim, make_packet
from relaylib import jsjson
from relaylib.common import add_days, taipei_now

sys.path.insert(0, str(AREA))
import relay  # noqa: E402

# 真的起子程序的假 CLI：看提示詞決定交盲寫還是審查，行為跟官方 CLI 的輸出格式一致。
FAKE = '''#!{python}
import json, sys
args, text = sys.argv[1:], sys.stdin.read() if "--version" not in sys.argv else ""
if "--version" in args:
    print("fake 1.0"); sys.exit(0)
if "\\n<CLAIMS>\\n" in text:
    rows = [json.loads(x) for x in text.split("\\n<CLAIMS>\\n")[1].split("\\n</CLAIMS>")[0].splitlines()]
    body = {{"reviews": [{{"claim": r["claim"], "logic": "gap", "verdict": "disagree", "probability": 0.2, "reason": "TEST"}} for r in rows]}}
else:
    body = json.loads({claims!r})
if "-o" in args:
    open(args[args.index("-o") + 1], "w").write(json.dumps(body))
    print(json.dumps({{"type": "turn.completed", "usage": {{"input_tokens": 1}}}}))
else:
    print(json.dumps({{"is_error": False, "result": "", "structured_output": body, "usage": {{}}, "modelUsage": {{"fake-model": {{}}}}}}))
'''


class Cli(unittest.TestCase):
    def setUp(self):
        holder = tempfile.TemporaryDirectory()
        self.addCleanup(holder.cleanup)
        self.dir = Path(holder.name)
        today = taipei_now().date().isoformat()
        self.yesterday = add_days(today, -1)
        due = add_days(today, 5)
        (self.dir / "packet.json").write_text(json.dumps(make_packet(as_of=min(today, "2026-11-20"))))
        for name, row in (("claude", claim(due_date=due)), ("codex", bear(due_date=due))):
            path = self.dir / name
            path.write_text(FAKE.format(python=sys.executable, claims=json.dumps({"claims": [row]})))
            path.chmod(path.stat().st_mode | stat.S_IEXEC)
        config = jsjson.loads((AREA / "config.json").read_bytes())
        config["adapters"] = [
            {"name": "claude", "type": "claude-cli", "enabled": True, "model": "claude-0-test", "binary": str(self.dir / "claude")},
            {"name": "chatgpt", "type": "codex-cli", "enabled": True, "model": "gpt-0-test", "binary": str(self.dir / "codex")},
            {"name": "gemma", "type": "ollama", "enabled": True, "model": "gemma4-64k", "url": "http://127.0.0.1:9"},
            {"name": "openrouter", "type": "openrouter-free", "enabled": False}]
        (self.dir / "config.json").write_text(json.dumps(config))

    def call(self, *args):
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = relay.main(["--config", str(self.dir / "config.json"), "--state", str(self.dir / "state"), *args])
        return code, json.loads(out.getvalue())

    def test_whole_chain_with_subprocess_clis(self):
        source = str(self.dir / "packet.json")
        self.assertEqual(self.call("doctor")[0], 0)
        code, got = self.call("run", "--packet", source, "--cutoff", "2026-11-19")
        self.assertEqual((code, got["status"], got["claims"], got["reconcile"]["conflict"]), (0, "complete", 2, 2))
        stages = {(s["stage"], s["adapter"]): (s["status"], s["reason"]) for s in got["stages"]}
        self.assertEqual(stages[("propose", "gemma")], ("skipped", "offline"))
        self.assertEqual(stages[("propose", "openrouter")], ("skipped", "disabled"))
        self.assertEqual(stages[("review", "chatgpt")], ("ok", None))
        self.assertTrue(self.call("run", "--packet", source, "--cutoff", "2026-11-19")[1]["duplicate"])
        run_id = got["run_id"]
        code, research = self.call("export-research", "--run", run_id, "--packet", source)
        self.assertEqual((code, research["added"], research["publish_allowed"]), (0, 2, False))
        self.assertEqual(self.call("export-map", "--run", run_id)[1]["added"], 2)
        self.assertEqual(self.call("export-map", "--run", run_id)[1]["added"], 0)
        self.assertEqual(len(self.call("map-retract", "--run", run_id, "--reason", "TEST")[1]["changes"]), 2)
        self.assertEqual({r["registered"] for r in self.call("score")[1]["rows"]}, {2})
        self.assertEqual(self.call("repair")[1]["registered"], 0)
        # 登記簿整本不見：計分拒絕，補登記後恢復。
        import shutil
        shutil.rmtree(self.dir / "state" / "ledger")
        self.assertEqual(self.call("score")[1]["code"], "ledger_missing_run")
        self.assertEqual(self.call("repair")[1]["registered"], 4)
        self.assertEqual(self.call("score")[0], 0)

    def test_trigger_is_committed_only_after_a_successful_round(self):
        prices = self.dir / "prices.json"
        prices.write_text(json.dumps([{"stock_id": "3711", "date": "2026-11-18", "close": 100},
                                      {"stock_id": "3711", "date": "2026-11-19", "close": 91}]))
        ask = ("trigger", "--date", "2026-11-19", "--prices", str(prices), "--packet", str(self.dir / "packet.json"),
               "--out", str(self.dir / "t.json"))
        for _ in range(2):  # 只判斷不會記成已觸發
            self.assertEqual(self.call(*ask)[1]["kind"], "event")
        source = ("run", "--packet", str(self.dir / "packet.json"), "--trigger", str(self.dir / "t.json"))
        broken = json.loads((self.dir / "config.json").read_text())
        good = json.dumps(broken)
        for row in broken["adapters"]:
            row["enabled"] = False
        (self.dir / "config.json").write_text(json.dumps(broken))
        self.assertEqual(self.call(*source)[0], 3)
        self.assertEqual(self.call(*ask)[1]["kind"], "event")  # 失敗的輪不算
        (self.dir / "config.json").write_text(good)
        # 重播成功也不算：它只是測試。
        self.assertEqual(self.call("run", "--packet", str(self.dir / "packet.json"), "--mode", "replay", "--cutoff", self.yesterday,
                                   "--trigger", str(self.dir / "t.json"))[1].get("status"), "complete")
        self.assertEqual(self.call(*ask)[1]["kind"], "event")
        fired_by = (self.dir / "t.json").read_bytes()
        code, got = self.call(*source)
        self.assertEqual((code, got["status"]), (0, "complete"))
        self.assertEqual(self.call(*ask)[1]["events"], [])
        # 同一份觸發檔重跑：不叫模型，也不多吃事件輪名額。
        fired = self.dir / "state" / "triggers" / "fired.json"
        before = fired.read_bytes()
        (self.dir / "t.json").write_bytes(fired_by)
        self.assertTrue(self.call(*source)[1]["duplicate"])
        self.assertEqual(fired.read_bytes(), before)
        self.assertEqual(json.loads(before)["rounds"], {"2026-11-19": 1})  # 全關的那次沒叫模型、重播，都不算

    def test_crash_after_calling_models_still_uses_the_event_slot(self):
        prices = self.dir / "prices.json"
        prices.write_text(json.dumps([{"stock_id": "3711", "date": "2026-11-18", "close": 100},
                                      {"stock_id": "3711", "date": "2026-11-19", "close": 91}]))
        ask = ("trigger", "--date", "2026-11-19", "--prices", str(prices), "--packet", str(self.dir / "packet.json"),
               "--out", str(self.dir / "t.json"))
        kinds = []
        for _ in range(3):
            kinds.append(self.call(*ask)[1]["kind"])
            with unittest.mock.patch.object(relay.flow.reconcile, "run", side_effect=KeyboardInterrupt), \
                    self.assertRaises(KeyboardInterrupt):  # 模型都叫完了，對帳時當掉
                self.call("run", "--packet", str(self.dir / "packet.json"), "--trigger", str(self.dir / "t.json"))
        self.assertEqual(kinds, ["event", "event", "daily"])
        fired = json.loads((self.dir / "state" / "triggers" / "fired.json").read_text())
        self.assertEqual((fired["rounds"], fired["events"]), ({"2026-11-19": 2}, {}))

    def test_failing_event_cannot_starve_the_daily_round(self):
        prices = self.dir / "prices.json"
        prices.write_text(json.dumps([{"stock_id": "3711", "date": "2026-11-18", "close": 100},
                                      {"stock_id": "3711", "date": "2026-11-19", "close": 91}]))
        (self.dir / "claude").write_text("#!/bin/sh\necho broken\n")
        (self.dir / "codex").write_text("#!/bin/sh\necho broken\n")
        kinds = []
        for _ in range(3):
            kinds.append(self.call("trigger", "--date", "2026-11-19", "--prices", str(prices), "--packet",
                                   str(self.dir / "packet.json"), "--out", str(self.dir / "t.json"))[1]["kind"])
            self.call("run", "--packet", str(self.dir / "packet.json"), "--trigger", str(self.dir / "t.json"))
        self.assertEqual(kinds, ["event", "event", "daily"])

    def test_shipped_budget_leaves_room_for_the_daily_round(self):
        config, trigger = (jsjson.loads((AREA / name).read_bytes()) for name in ("config.json", "triggers.json"))
        rounds = trigger["max_event_rounds_per_day"] + 1
        on = sum(1 for row in config["adapters"] if row["enabled"])
        self.assertGreaterEqual(config["daily_calls"]["per_adapter"], 2 * rounds)
        self.assertGreaterEqual(config["daily_calls"]["total"], 2 * rounds * on)

    def test_errors_are_codes(self):
        (self.dir / "bad.json").write_text("[]")
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            self.assertEqual(relay.main(["--config", str(self.dir / "bad.json"), "doctor"]), 2)
        self.assertEqual(json.loads(out.getvalue())["code"], "internal_error")
        self.assertEqual(self.call("run", "--packet", "/no/such.json"), (2, {"ok": False, "code": "packet_file", "detail": ""}))
        code, got = self.call("run", "--packet", str(self.dir / "packet.json"), "--mode", "replay")
        self.assertEqual((code, got["code"]), (2, "replay_needs_cutoff"))
        code, got = self.call("run", "--packet", str(self.dir / "packet.json"), "--mode", "replay", "--cutoff", "2099-01-01")
        self.assertEqual((code, got["code"]), (2, "replay_future"))
        env = dict(os.environ)
        for key in ("FINMIND_TOKEN", "RELAY_FINMIND_ENV_FILE", "FINMIND_ENV_FILE"):
            os.environ.pop(key, None)
        os.environ["HOME"] = str(self.dir)
        self.addCleanup(os.environ.update, env)
        self.assertEqual(self.call("resolve")[1]["code"], "finmind_token_missing")
        code, got = self.call("resolve", "--prices", str(self.dir), "--now", "2099-01-01T00:00:00+08:00")
        self.assertEqual(got["code"], "now_in_future")

    def test_cli_finmind_env_file_and_default_p4_repo(self):
        env_file = self.dir / "finmind.env"
        env_file.write_text("FINMIND_TOKEN=tok-cli-test\n", encoding="utf-8")
        env_file.chmod(0o644)
        code, got = self.call("resolve", "--finmind-env-file", str(env_file))
        self.assertEqual((code, got["code"]), (2, "finmind_env_file_unsafe"))
        code, got = self.call("trigger", "--finmind-us", "NVDA", "--packet", str(self.dir / "packet.json"),
                              "--finmind-env-file", str(env_file))
        self.assertEqual((code, got["code"]), (2, "finmind_env_file_unsafe"))
        env_file.chmod(0o600)
        code, got = self.call("resolve", "--finmind-env-file", str(env_file))
        self.assertEqual(code, 0, got)
        self.assertEqual(got["resolved"], 0)

        clean_env = {k: v for k, v in os.environ.items()
                     if k not in ("FINMIND_TOKEN", "RELAY_FINMIND_ENV_FILE", "FINMIND_ENV_FILE", "RS_P4_REPO")}
        clean_env["HOME"] = str(self.dir)
        with unittest.mock.patch.dict(os.environ, clean_env, clear=True):
            with unittest.mock.patch.dict(os.environ, {"RS_P4_REPO": str(self.dir / "p4")}, clear=False):
                parsed = relay.parser().parse_args(["pin-map"])
                self.assertEqual(parsed.p4_repo, str(self.dir / "p4"))
            missing_repo = self.dir / "ws" / "jcv-self-media"
            missing_repo.mkdir(parents=True)
            real_exists = Path.exists

            def no_prod_p4(p):
                if p == Path("/Volumes/JCV-Projects/app/jcv-courses/.git"):
                    return False
                return real_exists(p)

            with unittest.mock.patch.object(relay, "REPO", missing_repo), \
                    unittest.mock.patch.object(Path, "exists", no_prod_p4):
                resolved_p4 = relay.default_p4_repo()
                self.assertEqual(resolved_p4, "/Volumes/JCV-Projects/app/jcv-courses")
                self.assertFalse(resolved_p4.startswith("/home/"))

            bad_cfg_env = self.dir / "cfg-bad.env"
            bad_cfg_env.write_text("FINMIND_TOKEN=tok-cfg\n", encoding="utf-8")
            bad_cfg_env.chmod(0o644)
            cfg = json.loads((self.dir / "config.json").read_text())
            cfg["finmind_env_file"] = str(bad_cfg_env)
            (self.dir / "config.json").write_text(json.dumps(cfg))
            code, got = self.call("resolve")
            self.assertEqual((code, got["code"]), (2, "finmind_env_file_unsafe"))

            bad_cfg_env.chmod(0o600)
            code, got = self.call("resolve")
            self.assertEqual((code, got["resolved"]), (0, 0), got)

            # RELAY_FINMIND_ENV_FILE 必須蓋過 config.json["finmind_env_file"]
            override_bad = self.dir / "override.env"
            override_bad.write_text("FINMIND_TOKEN=tok-override\n", encoding="utf-8")
            override_bad.chmod(0o644)
            with unittest.mock.patch.dict(os.environ, {"RELAY_FINMIND_ENV_FILE": str(override_bad)}, clear=False):
                code, got = self.call("resolve")
                self.assertEqual((code, got["code"]), (2, "finmind_env_file_unsafe"))

            # --config 不存在時，有 RELAY_FINMIND_ENV_FILE 仍可正常 resolve
            out = io.StringIO()
            with unittest.mock.patch.dict(os.environ, {"RELAY_FINMIND_ENV_FILE": str(env_file)}, clear=False), \
                    contextlib.redirect_stdout(out):
                code = relay.main(["--config", str(self.dir / "missing-config.json"), "--state", str(self.dir / "state"), "resolve"])
            self.assertEqual(code, 0, out.getvalue())


if __name__ == "__main__":
    unittest.main()
