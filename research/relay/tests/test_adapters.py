import io
import json
import os
from pathlib import Path
import stat
import sys
import tempfile
import time
import unittest
from unittest import mock
from urllib import error as urlerror

from helpers import FakeAdapter, StateCase, claim
from relaylib import adapters, contract
from relaylib.budget import Budget
from relaylib.common import RelayError

SCHEMA = contract.PROPOSE_SCHEMA
GOOD = {"claims": [claim()]}


def cli(kind, reply, name="x", budget=None, **settings):
    """reply：(exit, stdout, stderr) 或例外代碼；codex 另用 -o 檔。"""
    calls = []

    def runner(command, stdin, timeout, cwd, env, watch=()):
        calls.append({"command": command, "stdin": stdin, "env": env, "cwd": cwd})
        if isinstance(reply, str):
            raise RelayError(reply)
        code, out, err = reply[:3]
        if len(reply) > 3:
            Path(command[command.index("-o") + 1]).write_text(reply[3])
        return code, out, err

    made = adapters.KINDS[kind](name, dict({"enabled": True, "model": "m", "binary": sys.executable}, **settings), budget,
                                runner=runner)
    return made, calls


def envelope(**over):
    return json.dumps(dict({"is_error": False, "result": "", "structured_output": GOOD, "permission_denials": [],
                            "usage": {"input_tokens": 5, "output_tokens": 7, "service_tier": "x"}, "total_cost_usd": 0.01,
                            "modelUsage": {"claude-x": {}}}, **over))


class Claude(unittest.TestCase):
    def test_ok_and_usage(self):
        made, calls = cli("claude-cli", (0, envelope(), ""))
        got = made.call("提示", SCHEMA)
        self.assertEqual((got["status"], got["payload"], got["model_reported"]), ("ok", GOOD, "claude-x"))
        self.assertEqual(got["usage"], {"input_tokens": 5, "output_tokens": 7, "list_price_usd": 0.01})
        command = calls[0]["command"]
        self.assertEqual(command[command.index("--tools") + 1], "")
        self.assertEqual(command[command.index("--setting-sources") + 1], "")
        for flag in ("-p", "--strict-mcp-config", "--disable-slash-commands", "--no-session-persistence", "--json-schema"):
            self.assertIn(flag, command)
        self.assertNotIn("提示", command)  # 資料走 stdin，不上命令列
        self.assertEqual(calls[0]["stdin"], "提示")

    def test_no_secret_environment(self):
        with mock.patch.dict(os.environ, {"FINMIND_TOKEN": "x", "ANTHROPIC_API_KEY": "x", "OPENAI_API_KEY": "x",
                                          "CLAUDE_CODE_OAUTH_TOKEN": "keep"}):
            made, calls = cli("claude-cli", (0, envelope(), ""))
            made.call("p", SCHEMA)
            other, seen = cli("codex-cli", (0, Codex.EVENTS, "", json.dumps(GOOD)))
            other.call("p", SCHEMA)
            self.assertNotIn("CLAUDE_CODE_OAUTH_TOKEN", seen[0]["env"])  # 一家的登入不給另一家
            self.assertNotIn("CLAUDE_CODE_OAUTH_TOKEN", adapters.clean_env())  # P1 dry-run、--version 用這份
        env = calls[0]["env"]
        self.assertEqual(env.get("CLAUDE_CODE_OAUTH_TOKEN"), "keep")
        for name in ("FINMIND_TOKEN", "ANTHROPIC_API_KEY", "OPENAI_API_KEY"):
            self.assertNotIn(name, env)

    def test_text_fallback(self):
        made, _ = cli("claude-cli", (0, envelope(structured_output=None, result="```json\n%s\n```" % json.dumps(GOOD)), ""))
        self.assertEqual(made.call("p", SCHEMA)["payload"], GOOD)

    def test_failures(self):
        cases = [
            ((0, envelope(structured_output=None, result=""), ""), "failed", "empty_content"),
            ((0, envelope(structured_output=None, result="好的，以下是 JSON：{}"), ""), "failed", "json_invalid"),
            ((0, envelope(structured_output=[1]), ""), "failed", "json_invalid"),
            ((0, "not json", ""), "failed", "json_invalid"),
            ((1, "boom", "boom"), "failed", "nonzero_exit"),
            ((0, envelope(is_error=True, result="something"), ""), "failed", "cli_error"),
            ((0, envelope(permission_denials=[{"tool_name": "Bash"}]), ""), "failed", "tool_used"),
            ((1, envelope(is_error=True, result="You've hit your weekly limit · resets 3pm"), ""), "skipped", "quota_exhausted"),
            ((1, "", "Claude usage limit reached"), "skipped", "quota_exhausted"),
            ((1, "", "Not logged in · Please run /login"), "skipped", "not_logged_in"),
            ("timeout", "failed", "timeout"), ("output_too_large", "failed", "output_too_large"),
            ("cli_not_started", "failed", "cli_not_started"),
        ]
        for reply, status, reason in cases:
            made, _ = cli("claude-cli", reply)
            got = made.call("p", SCHEMA)
            self.assertEqual((got["status"], got["reason"], got["payload"]), (status, reason, None), reason)

    def test_data_that_talks_about_limits_is_not_quota(self):
        made, _ = cli("claude-cli", (0, envelope(result="rate limit quota 429"), ""))
        self.assertEqual(made.call("p", SCHEMA)["status"], "ok")

    def test_disabled_and_missing(self):
        made, calls = cli("claude-cli", (0, envelope(), ""), enabled=False)
        self.assertEqual(made.call("p", SCHEMA)["reason"], "disabled")
        made, calls = cli("claude-cli", (0, envelope(), ""), binary="/no/such/claude")
        self.assertEqual(made.call("p", SCHEMA)["reason"], "binary_missing")
        self.assertEqual(calls, [])


class Codex(unittest.TestCase):
    EVENTS = "\n".join(json.dumps(e) for e in (
        {"type": "thread.started"}, {"type": "item.completed", "item": {"type": "agent_message", "text": "x"}},
        {"type": "turn.completed", "usage": {"input_tokens": 3, "output_tokens": 4}}))

    def test_ok(self):
        made, calls = cli("codex-cli", (0, self.EVENTS, "", json.dumps(GOOD)))
        got = made.call("資料", SCHEMA)
        self.assertEqual((got["status"], got["payload"], got["usage"]), ("ok", GOOD, {"input_tokens": 3, "output_tokens": 4}))
        command = calls[0]["command"]
        self.assertEqual(command[command.index("-s") + 1], "read-only")
        for name in ("shell_tool", "unified_exec", "apps", "plugins", "hooks", "memories"):
            self.assertIn(name, command)
        self.assertIn("--ignore-user-config", command)
        self.assertEqual(command[-1], "-")
        self.assertNotIn("資料", " ".join(command))

    def test_tool_use_is_refused(self):
        for kind in ("command_execution", "mcp_tool_call", "some_future_tool"):
            events = self.EVENTS + "\n" + json.dumps({"type": "item.completed", "item": {"type": kind}})
            made, _ = cli("codex-cli", (0, events, "", json.dumps(GOOD)))
            self.assertEqual(made.call("p", SCHEMA)["reason"], "tool_used")

    def test_unreadable_events_are_not_skipped(self):
        tool = json.dumps({"type": "item.completed", "item": {"type": "command_execution", "text": "a\u2028b"}}, ensure_ascii=False)
        for extra, want in ((tool, "tool_used"), ("{broken", "events_unreadable"), ("[1]", "events_unreadable")):
            made, _ = cli("codex-cli", (0, self.EVENTS + "\n" + extra, "", json.dumps(GOOD)))
            self.assertEqual(made.call("p", SCHEMA)["reason"], want)

    def test_failures(self):
        quota = json.dumps({"type": "error", "message": "You've hit your usage limit. Try again at 3:52 PM."})
        for reply, want in (((1, quota, ""), ("skipped", "quota_exhausted")),
                            ((1, "", "401 Unauthorized"), ("skipped", "not_logged_in")),
                            ((1, "", "weird"), ("failed", "nonzero_exit")),
                            ((0, self.EVENTS, "", ""), ("failed", "empty_content")),
                            ((0, self.EVENTS, ""), ("failed", "empty_content")),
                            ((0, self.EVENTS, "", "{"), ("failed", "json_invalid")),
                            ("timeout", ("failed", "timeout"))):
            got = cli("codex-cli", reply)[0].call("p", SCHEMA)
            self.assertEqual((got["status"], got["reason"]), want)

    def test_wire_schema_is_strict_subset(self):
        def walk(node):
            self.assertLessEqual(set(node), {"type", "properties", "required", "additionalProperties", "items", "enum"})
            if node.get("type") == "object":
                self.assertIs(node["additionalProperties"], False)
                self.assertEqual(node["required"], list(node["properties"]))
                for child in node["properties"].values():
                    walk(child)
            if "items" in node:
                walk(node["items"])

        walk(contract.PROPOSE_SCHEMA)
        walk(contract.REVIEW_SCHEMA)


class Prices(unittest.TestCase):
    def test_finmind_does_not_follow_redirects_or_leak_token(self):
        from relaylib import prices
        made = prices.FinMindPrices("tok")
        names = [type(h).__name__ for h in made.opener.__self__.handlers]
        self.assertIn("NoRedirect", names)
        self.assertNotIn("HTTPRedirectHandler", names)

        def refuse(req, timeout=None):
            self.assertNotIn("tok", req.full_url)
            raise urlerror.URLError("tok")

        with self.assertRaises(RelayError) as caught:
            prices.FinMindPrices("tok", refuse).series("2330", "2026-11-01", "2026-11-20")
        self.assertNotIn("tok", str(caught.exception))

    def test_local_actions_must_declare_their_range(self):
        from relaylib import prices
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            (root / "p.json").write_text(json.dumps([{"stock_id": "2330", "date": "2026-11-20", "close": 100}]))
            self.assertIsNone(prices.LocalPrices(root).series("2330", "2026-11-06", "2026-11-26")["actions"])
            for start, want in (("2026-11-10", None), ("2026-11-01", ["2026-11-24"])):
                (root / "a.json").write_text(json.dumps({
                    "dataset": "TaiwanStockDividendResult", "stock_id": "2330", "start": start, "end": "2026-12-31",
                    "data": [{"date": "2026-11-24", "stock_id": "2330", "before_price": 1}]}))
                got = prices.LocalPrices(root).series("2330", "2026-11-06", "2026-11-26")
                self.assertEqual((got["actions"], got["rows"]), (want, {"2026-11-20": "100"}))

    def test_finmind_env_file_modes_and_precedence(self):
        from relaylib import prices
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            secret = "tok-secret-never-print-98765"
            good = root / "finmind.env"
            good.write_text(f"# comment\nOTHER_KEY=1\nexport FINMIND_TOKEN=\"{secret}\"\n", encoding="utf-8")
            good.chmod(0o600)
            self.assertEqual(prices.read_finmind_env_file(good), secret)
            good.chmod(0o400)
            self.assertEqual(prices.FinMindPrices(env_file=good).token, secret)

            single_q = root / "single.env"
            single_q.write_text(f"FINMIND_TOKEN='{secret}'\n", encoding="utf-8")
            single_q.chmod(0o600)
            self.assertEqual(prices.read_finmind_env_file(single_q), secret)

            for bad_mode in (0o644, 0o640, 0o604):
                good.chmod(bad_mode)
                with self.assertRaises(RelayError) as caught:
                    prices.FinMindPrices(env_file=good)
                self.assertEqual(caught.exception.code, "finmind_env_file_unsafe")
                self.assertEqual(caught.exception.detail, "permissions_too_open")
                self.assertNotIn(secret, str(caught.exception))
            good.chmod(0o600)

            link = root / "link.env"
            link.symlink_to(good)
            with self.assertRaises(RelayError) as caught:
                prices.FinMindPrices(env_file=link)
            self.assertEqual(caught.exception.code, "finmind_env_file_unsafe")
            self.assertEqual(caught.exception.detail, "symlink")
            self.assertNotIn(secret, str(caught.exception))

            if hasattr(os, "mkfifo"):
                fifo = root / "fifo.env"
                os.mkfifo(fifo, 0o600)
                with self.assertRaises(RelayError) as caught:
                    prices.FinMindPrices(env_file=fifo)
                self.assertEqual(caught.exception.code, "finmind_env_file_unsafe")
                self.assertEqual(caught.exception.detail, "not_regular_file")

            with self.assertRaises(RelayError) as caught:
                prices.FinMindPrices(env_file=root / "missing.env")
            self.assertEqual(caught.exception.code, "finmind_env_file_missing")

            dup = root / "dup.env"
            dup.write_text(f"FINMIND_TOKEN={secret}\nFINMIND_TOKEN=other\n", encoding="utf-8")
            dup.chmod(0o600)
            with self.assertRaises(RelayError) as caught:
                prices.read_finmind_env_file(dup)
            self.assertEqual(caught.exception.code, "finmind_env_file_invalid")
            self.assertNotIn(secret, str(caught.exception))

            empty = root / "empty.env"
            empty.write_text("FINMIND_TOKEN=\n", encoding="utf-8")
            empty.chmod(0o600)
            with self.assertRaises(RelayError) as caught:
                prices.read_finmind_env_file(empty)
            self.assertEqual(caught.exception.code, "finmind_token_missing")

            # 指定 env_file 優先於 FINMIND_TOKEN 環境變數，且失敗時 fail-closed 不退回環境變數
            with mock.patch.dict(os.environ, {"FINMIND_TOKEN": "env-tok", "HOME": str(root)}, clear=False):
                self.assertEqual(prices.FinMindPrices(env_file=good).token, secret)
                with self.assertRaises(RelayError) as caught:
                    prices.FinMindPrices(env_file=root / "missing.env")
                self.assertEqual(caught.exception.code, "finmind_env_file_missing")

            # RELAY_FINMIND_ENV_FILE 與預設 ~/.config/jcv-self-media/finmind.env 自動載入
            with mock.patch.dict(os.environ, {"RELAY_FINMIND_ENV_FILE": str(good), "HOME": str(root)}, clear=False):
                self.assertEqual(prices.FinMindPrices().token, secret)

            default_dir = root / ".config" / "jcv-self-media"
            default_dir.mkdir(parents=True)
            default_file = default_dir / "finmind.env"
            default_file.write_text(f"FINMIND_TOKEN={secret}\n", encoding="utf-8")
            default_file.chmod(0o600)
            clean_env = {k: v for k, v in os.environ.items() if k not in ("FINMIND_TOKEN", "RELAY_FINMIND_ENV_FILE", "FINMIND_ENV_FILE")}
            with mock.patch.dict(os.environ, {**clean_env, "HOME": str(root)}, clear=True):
                self.assertEqual(prices.FinMindPrices().token, secret)


class FakeHttp:
    def __init__(self, chat, models=("gemma4-64k:latest",), tags_error=None):
        self.chat, self.models, self.tags_error, self.bodies = chat, models, tags_error, []

    def __call__(self, req, timeout=None):
        if req.full_url.endswith("/api/tags"):
            if self.tags_error:
                raise self.tags_error
            return io.BytesIO(json.dumps({"models": [{"name": m, "digest": "d" * 64} for m in self.models]}).encode())
        self.bodies.append(json.loads(req.data))
        if isinstance(self.chat, Exception):
            raise self.chat
        return io.BytesIO(json.dumps(self.chat).encode())


def ollama(chat, **kwargs):
    http = FakeHttp(chat, **kwargs)
    return adapters.Ollama("gemma", {"enabled": True, "model": "gemma4-64k"}, opener=http), http


class Ollama(unittest.TestCase):
    def test_ok(self):
        made, http = ollama({"model": "gemma4-64k", "message": {"content": json.dumps(GOOD)}, "done_reason": "stop",
                             "eval_count": 9})
        got = made.call("p", SCHEMA)
        self.assertEqual((got["status"], got["usage"]["eval_count"]), ("ok", 9))
        self.assertIs(http.bodies[0]["think"], False)
        self.assertEqual(http.bodies[0]["format"], SCHEMA)
        self.assertEqual(made.version(), "digest:" + "d" * 16)

    def test_thinking_only_is_failure(self):
        made, _ = ollama({"message": {"content": "  ", "thinking": json.dumps(GOOD)}, "done_reason": "length"})
        self.assertEqual(made.call("p", SCHEMA)["reason"], "empty_content")

    def test_failures(self):
        for chat, want in (({"message": {"content": json.dumps(GOOD)}, "done_reason": "length"}, "truncated"),
                           ({"message": {"content": "{"}}, "json_invalid"), ({"error": "x"}, "empty_content"),
                           (TimeoutError(), "timeout"), (urlerror.URLError(TimeoutError()), "timeout"),
                           (urlerror.HTTPError("u", 500, "x", {}, None), "http_error"), (ConnectionResetError(), "connection_lost")):
            self.assertEqual(ollama(chat)[0].call("p", SCHEMA)["reason"], want)

    def test_offline_or_missing_is_skipped(self):
        got = ollama({}, tags_error=urlerror.URLError("refused"))[0].call("p", SCHEMA)
        self.assertEqual((got["status"], got["reason"]), ("skipped", "offline"))
        self.assertEqual(ollama({}, models=("other",))[0].call("p", SCHEMA)["reason"], "model_missing")

    def test_only_loopback(self):
        for url in ("http://10.0.0.1:11434", "https://ollama.com", "http://127.0.0.1.evil.com", "http://localhost@evil.com"):
            with self.assertRaises(RelayError):
                adapters.Ollama("x", {"enabled": True, "model": "m", "url": url})


class Rules(StateCase):
    def test_only_listed_types_and_no_google_cloud(self):
        def build(**row):
            return adapters.build({"adapters": [dict({"name": "a", "enabled": True}, **row)]})

        for row in ({"type": "gemini-api"}, {"type": "vertex"}, {"type": "codex-cli", "model": "google/gemini-3"},
                    {"type": "openrouter-free", "model": "google/gemma-4:free"}, {"type": "openrouter-free", "model": "gemini"},
                    {"type": "ollama", "model": "gemini-3-flash-preview:cloud"}, {"type": "ollama", "model": "gemma4:31b-cloud"}):
            with self.assertRaises(RelayError, msg=str(row)):
                build(**row)
        with self.assertRaises(RelayError):
            build(type="codex-cli", name="../x")
        self.assertEqual(len(build(type="ollama", model="gemma4-64k")), 1)

    def test_enabled_cli_needs_a_full_model_name(self):
        for model in (None, "", "sonnet", "Sonnet", "sonnet[1m]", "opusplan", "claude-3-5-sonnet-latest", "cli-default"):
            with self.assertRaises(RelayError) as caught:
                adapters.build({"adapters": [{"name": "a", "type": "codex-cli", "enabled": True, "model": model}]})
            self.assertEqual(caught.exception.code, "adapter_model_required")
        shipped = json.loads((Path(adapters.__file__).parents[1] / "config.json").read_text())
        self.assertEqual(len(adapters.build(shipped)), 4)

    def test_identity_is_the_real_model(self):
        made, _ = cli("claude-cli", (0, envelope(modelUsage={"small-helper": {}, "m-20260901": {}}), ""))
        self.assertEqual(made.call("p", SCHEMA)["model_reported"], "m-20260901")
        self.assertEqual(made.identity("M-20260901"), "m-20260901")
        self.assertEqual(ollama({})[0].identity("gemma4-64k:latest"), ollama({})[0].identity())

    def test_openrouter_stays_off(self):
        made = adapters.build({"adapters": [{"name": "o", "type": "openrouter-free", "enabled": True, "model": "x/y:free"}]})[0]
        self.assertEqual(made.call("p", SCHEMA)["reason"], "not_implemented_no_key")

    def test_daily_cap_and_reset(self):
        budget = self.budget(per=2, total=3)
        made = FakeAdapter("a", GOOD, budget=budget)
        other = FakeAdapter("b", GOOD, budget=budget)
        self.assertEqual([made.call("p", SCHEMA)["reason"] for _ in range(3)], [None, None, "daily_cap_adapter"])
        self.assertEqual([other.call("p", SCHEMA)["reason"] for _ in range(2)], [None, "daily_cap_total"])
        self.assertIsNone(Budget(self.state, "2026-11-21", 2, 3).reserve("a"))

    def test_quota_stops_calls_for_the_day(self):
        budget = self.budget()
        made, calls = cli("claude-cli", (1, "", "usage limit reached"), budget=budget)
        self.assertEqual(made.call("p", SCHEMA)["reason"], "quota_exhausted")
        for _ in range(3):
            self.assertEqual(made.call("p", SCHEMA)["reason"], "cooldown_quota_exhausted")
        self.assertEqual(len(calls), 1)

    def test_corrupt_budget_blocks(self):
        budget = self.budget()
        budget.path.write_text("{}")
        self.assertEqual(FakeAdapter("a", GOOD, budget=budget).call("p", SCHEMA)["reason"], "budget_state_corrupt")


class Process(unittest.TestCase):
    """真的起子程序：逾時殺乾淨、輸出上限、環境白名單。"""

    def test_timeout_kills_children(self):
        with tempfile.TemporaryDirectory() as cwd:
            marker = Path(cwd) / "alive"
            script = "(sleep 3; touch '%s') & sleep 30" % marker
            started = time.monotonic()
            with self.assertRaises(RelayError) as caught:
                adapters.run_process(["/bin/sh", "-c", script], "", 1, cwd, adapters.clean_env())
            self.assertEqual(caught.exception.code, "timeout")
            self.assertLess(time.monotonic() - started, 15)
            time.sleep(3)
            self.assertFalse(marker.exists())

    def test_output_cap_and_stdin(self):
        with tempfile.TemporaryDirectory() as cwd:
            code, out, _ = adapters.run_process(["/bin/cat"], "甲", 20, cwd, adapters.clean_env())
            self.assertEqual((code, out), (0, "甲"))
            with mock.patch.object(adapters, "MAX_OUTPUT", 10), self.assertRaises(RelayError) as caught:
                adapters.run_process(["/bin/cat"], "x" * 11, 20, cwd, adapters.clean_env())
            self.assertEqual(caught.exception.code, "output_too_large")
            # 一直吐的程式要在執行中就被砍，不是等它結束；它自己寫的檔也算。
            side = Path(cwd) / "last.txt"
            for script, watch in (("yes", ()), ("yes > '%s'" % side, (side,))):
                started = time.monotonic()
                with self.assertRaises(RelayError) as caught:
                    adapters.run_process(["/bin/sh", "-c", script], "", 60, cwd, adapters.clean_env(), watch)
                self.assertEqual(caught.exception.code, "output_too_large")
                self.assertLess(time.monotonic() - started, 30)

    def test_fake_cli_end_to_end(self):
        with tempfile.TemporaryDirectory() as home:
            binary = Path(home) / "claude"
            binary.write_text("#!/bin/sh\ncat >/dev/null\nprintf '%s' '" + envelope().replace("'", "") + "'\n")
            binary.chmod(binary.stat().st_mode | stat.S_IEXEC)
            made = adapters.ClaudeCli("c", {"enabled": True, "model": "m", "binary": str(binary), "timeout_seconds": 20})
            self.assertEqual(made.call("p", SCHEMA)["status"], "ok")


if __name__ == "__main__":
    unittest.main()
