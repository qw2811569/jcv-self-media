"""模型轉接器：統一 `propose(packet)`／`review(packet, others)`，一律回固定形狀的結果 dict。

共同規矩：模型沒有工具、只讀提示詞、不寫檔；CLI 在空的暫存目錄跑，環境變數只給白名單；
輸出有大小與時間上限；失敗只回固定代碼，不保留 stderr 原文；額度用完不重試。
"""

from __future__ import annotations

from http.client import HTTPException
import json
import os
from pathlib import Path
import re
import shutil
import signal
import socket
import subprocess
import tempfile
import time
from urllib import error as urlerror, parse, request

from . import contract, jsjson
from .common import RelayError, sha256, well_formed
from .prices import NoRedirect

MAX_OUTPUT = 2 * 1024 * 1024
# 只帶執行必需的變數；各家的登入變數只給自己，FINMIND_TOKEN 之類的秘密不進任何子程序。
ENV_BASE = ("HOME", "PATH", "LANG", "LC_ALL", "TMPDIR", "USER", "LOGNAME", "SHELL", "XDG_CONFIG_HOME",
            "SSL_CERT_FILE", "NODE_EXTRA_CA_CERTS")
QUOTA = re.compile(r"usage[ _-]?limit|session limit|weekly limit|rate[ _-]?limit|hit your (?:\w+ )?limit|quota|\b429\b"
                   r"|too many requests|insufficient_quota|out of credits", re.IGNORECASE)
LOGIN = re.compile(r"not logged in|please (?:run )?/?log ?in|/login|invalid api key|authentication[_ ](?:error|failed)"
                   r"|oauth token (?:has )?expired|\b401\b|unauthorized", re.IGNORECASE)
CODEX_OFF = ("shell_tool", "unified_exec", "apps", "browser_use", "browser_use_external", "computer_use",
             "image_generation", "plugins", "multi_agent", "memories", "hooks", "view_image", "goals",
             "code_mode_host", "skill_search", "workspace_dependencies", "tool_suggest", "sleep_tool")
# 沒有工具的節點只該有這幾種事件；出現名單以外的就當成動了工具，整份不收。
CODEX_ALLOWED_ITEMS = {"agent_message", "reasoning", "error"}
# 別名會跟著官方換代，命中率就把不同模型混在一起；設定一律寫完整模型名。
FULL_MODEL = re.compile(r"(?!.*latest)[a-z]+-[a-z0-9.-]*\d[a-z0-9.-]*\Z")
GOOGLE = re.compile(r"gemini|google/|vertex|generativelanguage|-cloud\b|:cloud\b", re.IGNORECASE)


def result(status, reason=None, payload=None, **extra):
    """status：ok／skipped（不在線、關閉、額度）／failed（叫了但回覆不能用）。"""
    base = {"status": status, "reason": reason, "payload": payload, "elapsed": None, "usage": None,
            "model_reported": None, "raw_sha256": None, "raw_bytes": None}
    base.update(extra)
    return base


def run_process(command, stdin, timeout, cwd, env, watch=()):
    """回 (exit code, stdout, stderr)；逾時或輸出過大就殺整個程序群組。watch 是子程序會寫的其他檔。"""
    in_path, out_path, err_path = (Path(cwd) / name for name in (".stdin", ".stdout", ".stderr"))
    in_path.write_bytes(stdin.encode("utf-8"))
    with open(in_path, "rb") as source, open(out_path, "wb") as out, open(err_path, "wb") as err:
        try:
            child = subprocess.Popen(command, stdin=source, stdout=out, stderr=err, cwd=cwd, env=env,
                                     start_new_session=True)
        except OSError:
            raise RelayError("cli_not_started") from None
        deadline = time.monotonic() + timeout
        try:
            while True:
                try:
                    child.wait(timeout=0.2)
                    break
                except subprocess.TimeoutExpired:
                    pass
                if any(p.exists() and p.stat().st_size > MAX_OUTPUT for p in (out_path, err_path, *map(Path, watch))):
                    raise RelayError("output_too_large")
                if time.monotonic() > deadline:
                    raise RelayError("timeout")
        finally:
            # 不論成敗都收掉整組子程序，不留背景程序。
            try:
                os.killpg(child.pid, signal.SIGKILL)
            except (ProcessLookupError, PermissionError):
                pass
            child.wait()
    if any(p.exists() and p.stat().st_size > MAX_OUTPUT for p in (out_path, *map(Path, watch))):
        raise RelayError("output_too_large")
    with open(err_path, "rb") as stream:
        tail = stream.read(200000)
    return child.returncode, out_path.read_bytes().decode("utf-8", "replace"), tail.decode("utf-8", "replace")


def clean_env(extra=()):
    return {key: os.environ[key] for key in (*ENV_BASE, *extra) if key in os.environ}


def parse_answer(text):
    """模型回的文字要整段就是一個 JSON 物件；只容許最外層一組 ``` 圍欄。"""
    body = text.strip()
    fence = re.match(r"^```(?:json)?\s*\n(.*)\n```$", body, re.DOTALL)
    if fence:
        body = fence.group(1)
    if not body:
        raise RelayError("empty_content")
    return usable_payload(jsjson.loads(body))


def usable_payload(value):
    if not isinstance(value, dict) or not well_formed(value):
        raise RelayError("json_invalid")
    return value


class Adapter:
    kind = "base"

    def __init__(self, name, settings, budget=None, runner=run_process, clock=time.monotonic):
        self.name, self.settings, self.budget = name, settings, budget
        self.runner, self.clock = runner, clock
        self.enabled = bool(settings.get("enabled", False))
        self.model = settings.get("model") or "cli-default"
        self.timeout = int(settings.get("timeout_seconds", 600))

    # 子類要實作的兩件事：在不在線、問一次。
    def probe(self):
        raise NotImplementedError

    def ask(self, system, prompt, schema):
        raise NotImplementedError

    def available(self):
        if not self.enabled:
            return "disabled"
        return self.probe()

    def version(self):
        return None

    def identity(self, reported=None):
        """同一個模型開兩個轉接器只算一個人，對帳與命中率都用這個認；有回報的實際模型就以它為準。"""
        name = (reported or self.model).lower()
        return name[:-len(":latest")] if name.endswith(":latest") else name

    def propose(self, packet):
        return self.call(contract.propose_prompt(packet["run"], packet["pin"], packet["registered_on"]),
                         contract.PROPOSE_SCHEMA)

    def review(self, packet, others):
        return self.call(contract.review_prompt(packet["run"], packet["pin"], packet["registered_on"],
                                                others["items"], others["role"]), contract.REVIEW_SCHEMA)

    def call(self, prompt, schema):
        reason = self.available()
        if reason:
            return result("skipped", reason)
        if self.budget is not None:
            blocked = self.budget.reserve(self.name)
            if blocked:
                return result("skipped", blocked)
        started = self.clock()
        try:
            got = self.ask(contract.SYSTEM_PROMPT, prompt, schema)
        except RelayError as error:
            if error.code in ("quota_exhausted", "not_logged_in"):
                if self.budget is not None:
                    self.budget.cooldown(self.name, error.code)
                got = result("skipped", error.code)
            else:
                got = result("failed", error.code)
        except Exception as error:  # noqa: BLE001 - 一家壞掉不能讓整輪停；只留型別名，不留內容
            got = result("failed", "adapter_error_" + type(error).__name__)
        got["elapsed"] = round(self.clock() - started, 1)
        return got


def classify_failure(text):
    if QUOTA.search(text):
        return "quota_exhausted"
    if LOGIN.search(text):
        return "not_logged_in"
    return None


class ClaudeCli(Adapter):
    kind = "claude-cli"

    def probe(self):
        return None if shutil.which(self.settings.get("binary", "claude")) else "binary_missing"

    def command(self, system, schema):
        # --tools "" 關掉所有內建工具；不載使用者設定、MCP、技能；不留 session。
        return [self.settings.get("binary", "claude"), "-p", "--model", self.model, "--tools", "", "--strict-mcp-config",
                "--setting-sources", "", "--disable-slash-commands", "--no-session-persistence",
                "--permission-mode", "dontAsk", "--output-format", "json",
                "--json-schema", json.dumps(schema, ensure_ascii=True), "--system-prompt", system]

    def ask(self, system, prompt, schema):
        with tempfile.TemporaryDirectory(prefix="relay-claude-") as clean:
            code, out, err = self.runner(self.command(system, schema), prompt, self.timeout, clean,
                                         clean_env(("CLAUDE_CONFIG_DIR", "CLAUDE_CODE_OAUTH_TOKEN")))
        try:
            envelope = jsjson.loads(out)
        except RelayError:
            envelope = None
        if not isinstance(envelope, dict):
            failure = classify_failure(out + "\n" + err)
            raise RelayError(failure or ("nonzero_exit" if code else "json_invalid"))
        text = envelope.get("result")
        text = text if isinstance(text, str) else ""
        if code != 0 or envelope.get("is_error"):
            raise RelayError(classify_failure(text + "\n" + err) or "cli_error")
        if envelope.get("permission_denials"):
            raise RelayError("tool_used")
        payload = envelope.get("structured_output")
        payload = parse_answer(text) if payload is None else usable_payload(payload)
        raw = jsjson.canonical(payload)
        usage = envelope.get("usage") if isinstance(envelope.get("usage"), dict) else {}
        numbers = {key: usage[key] for key in ("input_tokens", "output_tokens", "cache_read_input_tokens",
                                               "cache_creation_input_tokens") if isinstance(usage.get(key), int)}
        if isinstance(envelope.get("total_cost_usd"), (int, float)):
            numbers["list_price_usd"] = envelope["total_cost_usd"]
        models = envelope.get("modelUsage")
        names = sorted(models) if isinstance(models, dict) else []
        # CLI 可能順手用小模型做雜務；認設定的那一個，認不出來才全列。
        reported = next((n for n in names if n.startswith(self.model)), "+".join(names) or None)
        return result("ok", payload=payload, usage=numbers, model_reported=reported,
                      raw_sha256=sha256(raw), raw_bytes=len(raw.encode("utf-8")))

    def version(self):
        return cli_version(self.settings.get("binary", "claude"))


class CodexCli(Adapter):
    kind = "codex-cli"

    def probe(self):
        return None if shutil.which(self.settings.get("binary", "codex")) else "binary_missing"

    def command(self, clean, schema_path, out_path):
        command = [self.settings.get("binary", "codex"), "exec", "-s", "read-only", "--ephemeral", "--ignore-user-config",
                   "--ignore-rules", "--skip-git-repo-check", "--color", "never", "--json", "-C", clean,
                   "-c", 'web_search="disabled"', "--output-schema", schema_path, "-o", out_path]
        for feature in self.settings.get("disable_features", CODEX_OFF):
            command += ["--disable", feature]
        return command + ["-m", self.model, "-"]

    def ask(self, system, prompt, schema):
        with tempfile.TemporaryDirectory(prefix="relay-codex-") as clean:
            # 給模型看的工作目錄是空的；schema 與輸出檔放在它外面。
            work = Path(clean) / "work"
            work.mkdir()
            schema_path, out_path = Path(clean) / "schema.json", Path(clean) / "last.txt"
            schema_path.write_text(json.dumps(schema, ensure_ascii=True))
            text_in = "【固定指示】" + system + "\n\n【任務】\n" + prompt
            code, out, err = self.runner(self.command(str(work), str(schema_path), str(out_path)), text_in,
                                         self.timeout, clean, clean_env(("CODEX_HOME",)), (out_path,))
            text = out_path.read_text(errors="replace") if out_path.is_file() else ""
        usage, tools, problems = {}, False, []
        # 只認 \n：內容含 U+2028 時 splitlines 會把工具事件切壞而漏看。讀不懂的行不放過。
        for line in out.split("\n"):
            if not line.strip():
                continue
            try:
                event = json.loads(line)
            except ValueError:
                event = None
            if not isinstance(event, dict):
                if code == 0:
                    raise RelayError("events_unreadable")
                problems.append(line)
                continue
            item = event.get("item") if isinstance(event.get("item"), dict) else {}
            tools = tools or (bool(item) and item.get("type") not in CODEX_ALLOWED_ITEMS)
            if event.get("type") == "turn.completed" and isinstance(event.get("usage"), dict):
                usage = {k: v for k, v in event["usage"].items() if isinstance(v, int)}
            if event.get("type") in ("error", "turn.failed") or item.get("type") == "error":
                problems.append(json.dumps(event, ensure_ascii=False))
        if code != 0:
            raise RelayError(classify_failure("\n".join(problems) + "\n" + err) or "nonzero_exit")
        if tools:
            raise RelayError("tool_used")
        payload = parse_answer(text)
        return result("ok", payload=payload, usage=usage, raw_sha256=sha256(text), raw_bytes=len(text.encode("utf-8")))

    def version(self):
        return cli_version(self.settings.get("binary", "codex"))


class Ollama(Adapter):
    kind = "ollama"

    def __init__(self, *args, opener=None, **kwargs):
        super().__init__(*args, **kwargs)
        self.url = self.settings.get("url", "http://127.0.0.1:11434")
        host = parse.urlsplit(self.url)
        if host.scheme != "http" or host.hostname not in ("127.0.0.1", "localhost", "::1"):
            raise RelayError("ollama_not_loopback")
        if GOOGLE.search(self.model):
            raise RelayError("google_cloud_model_forbidden")
        # 不走系統 proxy，資料只在本機。
        self.opener = opener or request.build_opener(request.ProxyHandler({}), NoRedirect()).open
        self.digest = None

    def _get(self, path, body=None, timeout=10):
        data = None if body is None else json.dumps(body).encode("utf-8")
        req = request.Request(self.url + path, data, {"Content-Type": "application/json"})
        with self.opener(req, timeout=timeout) as response:
            raw = response.read(MAX_OUTPUT + 1)
        if len(raw) > MAX_OUTPUT:
            raise RelayError("output_too_large")
        return jsjson.loads(raw)

    def probe(self):
        try:
            models = self._get("/api/tags", timeout=15)["models"]
        except (OSError, HTTPException, RelayError, KeyError, TypeError):
            return "offline"
        if not isinstance(models, list):
            return "offline"
        for row in models:
            if isinstance(row, dict) and row.get("name") in (self.model, self.model + ":latest"):
                self.digest = row.get("digest")
                return None
        return "model_missing"

    def ask(self, system, prompt, schema):
        body = {"model": self.model, "stream": False, "think": bool(self.settings.get("think", False)), "format": schema,
                "messages": [{"role": "system", "content": system}, {"role": "user", "content": prompt}],
                "options": {"temperature": float(self.settings.get("temperature", 0)),
                            "num_predict": int(self.settings.get("num_predict", 3000)),
                            "seed": int(self.settings.get("seed", 59))}}
        if self.settings.get("num_ctx"):
            # 可選。開發機 Ollama 是共用的：跟別人用不同的 num_ctx 會逼服務重載模型（約六分鐘），所以預設不設。
            body["options"]["num_ctx"] = int(self.settings["num_ctx"])
        try:
            reply = self._get("/api/chat", body, self.timeout)
        except urlerror.HTTPError:
            raise RelayError("http_error") from None
        except (OSError, HTTPException) as error:
            timeout_errors = (TimeoutError, socket.timeout)
            timed_out = isinstance(error, timeout_errors) or isinstance(getattr(error, "reason", None), timeout_errors)
            raise RelayError("timeout" if timed_out else "connection_lost") from None
        message = reply.get("message") if isinstance(reply, dict) else None
        content = message.get("content") if isinstance(message, dict) else None
        if not isinstance(content, str) or not content.strip():
            # Gemma 會把長度全花在思考，content 變空：當失敗，不拿 thinking 當答案。
            raise RelayError("empty_content")
        if reply.get("done_reason") == "length":
            raise RelayError("truncated")
        usage = {key: reply[key] for key in ("prompt_eval_count", "eval_count", "total_duration", "load_duration")
                 if isinstance(reply.get(key), int)}
        payload = parse_answer(content)
        return result("ok", payload=payload, usage=usage, model_reported=reply.get("model"),
                      raw_sha256=sha256(content), raw_bytes=len(content.encode("utf-8")))

    def version(self):
        return "digest:" + self.digest[:16] if isinstance(self.digest, str) else None


class OpenRouterFree(Adapter):
    """只留設定位與介面：本票不申請金鑰、不連線。打開也只會回略過。"""

    kind = "openrouter-free"

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        if GOOGLE.search(self.model) or re.search(r"gemma", self.model, re.IGNORECASE):
            raise RelayError("google_cloud_model_forbidden")

    def probe(self):
        return "not_implemented_no_key"

    def ask(self, system, prompt, schema):
        raise RelayError("not_implemented_no_key")


def cli_version(binary):
    try:
        done = subprocess.run([binary, "--version"], capture_output=True, text=True, timeout=30, env=clean_env(),
                              stdin=subprocess.DEVNULL)
    except (OSError, subprocess.SubprocessError):
        return None
    line = done.stdout.strip().splitlines()[0] if done.stdout.strip() else ""
    return re.sub(r"[^\w .()+-]", "", line)[:60] or None


KINDS = {cls.kind: cls for cls in (ClaudeCli, CodexCli, Ollama, OpenRouterFree)}


def build(config, budget=None, **inject):
    """照設定建轉接器；不在名單上的類型（含任何 Google 雲端 API）直接拒絕。"""
    made, names = [], set()
    for row in config["adapters"]:
        if row.get("type") not in KINDS:
            raise RelayError("adapter_type_forbidden")
        if not re.match(r"^[a-z0-9][a-z0-9-]{0,30}$", str(row.get("name"))) or row["name"] in names:
            raise RelayError("adapter_name")
        names.add(row["name"])
        if row.get("enabled") and row["type"] in ("claude-cli", "codex-cli") and not FULL_MODEL.match(str(row.get("model") or "")):
            raise RelayError("adapter_model_required", row["name"])
        if row["type"] != "ollama" and GOOGLE.search(str(row.get("model") or "")):
            raise RelayError("google_cloud_model_forbidden")
        made.append(KINDS[row["type"]](row["name"], row, budget, **inject.get(row["name"], {})))
    return made
