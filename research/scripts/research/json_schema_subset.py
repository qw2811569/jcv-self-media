#!/usr/bin/env python3
"""標準庫實作的 JSON Schema（Draft 2020-12）子集，給 P4 交件 gate 用。

為什麼不用 jsonschema 套件：gate 要在只有標準庫的環境（CI、聊天端回流後的
本機）跑，且本機 jsonschema 4.10 會把 P4 的相對 `$id` 拼接兩次而企圖上網
（RS-32 README 已記）。這裡只實作 P4 `rubric-2027-q1`／`judgment-v2` 真正用到的
關鍵字；**遇到不認得的關鍵字一律丟 SchemaUnsupported**，讓 gate 拒用，而不是
默默略過那條約束（略過＝放行，等於沒有檢查）。

JSON 語意要點：
- `const`／`enum` 比較時 bool 與數字不同（Python 的 True == 1、False == 0，
  但 JSON 的 false 不等於 0；P4 的 level enum [0, 0.5, 1] 不能讓 false 混過）。
- 1 與 1.0 視為相等（JSON number 沒有整數／浮點之分）。
- `pattern` 用 re.ASCII，讓 `\\d` 只匹配 0-9；`$` 換成 `\\Z`（見 js_anchor），與 P4 用的
  Ajv（ECMA-262 RegExp）同語意。
"""

import re

ANNOTATIONS = {"$schema", "title", "description", "$comment", "examples", "default"}
SUPPORTED = ANNOTATIONS | {
    "$id", "$defs", "$ref", "type", "const", "enum", "required", "properties",
    "additionalProperties", "pattern", "minLength", "maxLength", "minItems", "maxItems",
    "items", "minimum", "maximum", "anyOf", "oneOf", "allOf", "not", "if", "then", "else",
}


def js_anchor(pattern):
    """把未跳脫、不在字元類別裡的 `$` 換成 `\\Z`：JS（P4 的 Ajv）的 `$` 只認真正結尾，
    Python 的 `$` 會放過結尾多一個換行（"3231\\n" 會符合 ^[0-9A-Z]{4,6}$）。"""
    out, escaped, in_class = [], False, False
    for char in pattern:
        if escaped:
            out.append(char)
            escaped = False
        elif char == "\\":
            out.append(char)
            escaped = True
        elif in_class:
            out.append(char)
            in_class = char != "]"
        elif char == "[":
            out.append(char)
            in_class = True
        elif char == "$":
            out.append("\\Z")
        else:
            out.append(char)
    return "".join(out)


class SchemaUnsupported(Exception):
    """schema 用了本子集沒實作的東西；呼叫端必須拒用，不能當成通過。"""


def json_equal(a, b):
    if isinstance(a, bool) or isinstance(b, bool):
        return isinstance(a, bool) and isinstance(b, bool) and a == b
    if isinstance(a, (int, float)) and isinstance(b, (int, float)):
        return a == b
    if isinstance(a, dict) and isinstance(b, dict):
        return a.keys() == b.keys() and all(json_equal(a[k], b[k]) for k in a)
    if isinstance(a, list) and isinstance(b, list):
        return len(a) == len(b) and all(json_equal(x, y) for x, y in zip(a, b))
    if type(a) is not type(b):
        return False
    return a == b


def is_type(value, name):
    if name == "null":
        return value is None
    if name == "boolean":
        return isinstance(value, bool)
    if name == "object":
        return isinstance(value, dict)
    if name == "array":
        return isinstance(value, list)
    if name == "string":
        return isinstance(value, str)
    if name == "number":
        return isinstance(value, (int, float)) and not isinstance(value, bool)
    if name == "integer":
        if isinstance(value, bool):
            return False
        return isinstance(value, int) or (isinstance(value, float) and value.is_integer())
    raise SchemaUnsupported(f"unknown type {name!r}")


def pointer(parts):
    return "/" + "/".join(str(p).replace("~", "~0").replace("/", "~1") for p in parts) if parts else ""


def short(value):
    text = repr(value) if not isinstance(value, str) else '"' + value + '"'
    return text if len(text) <= 60 else text[:57] + "..."


class Validator:
    def __init__(self, schema):
        if not isinstance(schema, dict):
            raise SchemaUnsupported("root schema must be an object")
        self.root = schema
        self._check_schema(schema, ["#"], root=True)

    # schema 本身先走一遍：不認得的關鍵字、非 root 的 $id、外部 $ref 都在驗資料前就拒用。
    def _check_schema(self, schema, where, root=False):
        if isinstance(schema, bool):
            return
        if not isinstance(schema, dict):
            raise SchemaUnsupported(f"{'/'.join(where)}: subschema must be object or bool")
        unknown = set(schema) - SUPPORTED
        if unknown:
            raise SchemaUnsupported(f"{'/'.join(where)}: unsupported keywords {sorted(unknown)}")
        if "$id" in schema and not root:
            raise SchemaUnsupported(f"{'/'.join(where)}: nested $id changes base URI; not supported")
        if "$ref" in schema:
            ref = schema["$ref"]
            if not isinstance(ref, str) or not ref.startswith("#/"):
                raise SchemaUnsupported(f"{'/'.join(where)}: only local '#/...' $ref supported, got {ref!r}")
            self._resolve(ref)
        if "pattern" in schema:
            re.compile(js_anchor(schema["pattern"]), re.ASCII)
        if "type" in schema:
            for name in schema["type"] if isinstance(schema["type"], list) else [schema["type"]]:
                is_type(None, name)
        for key in ("properties", "$defs"):
            for name, sub in schema.get(key, {}).items():
                self._check_schema(sub, where + [key, name])
        for key in ("additionalProperties", "items", "not", "if", "then", "else"):
            if key in schema:
                self._check_schema(schema[key], where + [key])
        for key in ("anyOf", "oneOf", "allOf"):
            for i, sub in enumerate(schema.get(key, [])):
                self._check_schema(sub, where + [key, str(i)])

    def _resolve(self, ref):
        node = self.root
        for raw in ref[2:].split("/"):
            part = raw.replace("~1", "/").replace("~0", "~")
            if not isinstance(node, dict) or part not in node:
                raise SchemaUnsupported(f"unresolvable $ref {ref!r}")
            node = node[part]
        return node

    def errors(self, instance):
        """回傳 [(json_pointer, keyword, message)]；空清單＝通過。"""
        return self._validate(instance, self.root, [])

    def is_valid(self, instance):
        return not self.errors(instance)

    def _validate(self, value, schema, path):
        if schema is True:
            return []
        if schema is False:
            return [(pointer(path), "false", "此處不允許任何值")]
        out = []
        add = lambda kw, msg: out.append((pointer(path), kw, msg))  # noqa: E731

        if "$ref" in schema:
            out += self._validate(value, self._resolve(schema["$ref"]), path)
        if "type" in schema:
            names = schema["type"] if isinstance(schema["type"], list) else [schema["type"]]
            if not any(is_type(value, n) for n in names):
                add("type", f"型別應為 {'/'.join(names)}，實際是 {short(value)}")
                return out  # 型別錯了，其餘結構約束不再有意義
        if "const" in schema and not json_equal(value, schema["const"]):
            add("const", f"必須等於 P4 固定值 {short(schema['const'])}，實際是 {short(value)}")
        if "enum" in schema and not any(json_equal(value, e) for e in schema["enum"]):
            add("enum", f"只允許 {short(schema['enum'])}，實際是 {short(value)}")

        if isinstance(value, str):
            if "minLength" in schema and len(value) < schema["minLength"]:
                add("minLength", f"字串至少 {schema['minLength']} 字，實際 {len(value)}")
            if "maxLength" in schema and len(value) > schema["maxLength"]:
                add("maxLength", f"字串至多 {schema['maxLength']} 字，實際 {len(value)}")
            if "pattern" in schema and not re.search(js_anchor(schema["pattern"]), value, re.ASCII):
                add("pattern", f"格式不符 /{schema['pattern']}/，實際是 {short(value)}")
        if isinstance(value, (int, float)) and not isinstance(value, bool):
            if "minimum" in schema and value < schema["minimum"]:
                add("minimum", f"至少 {schema['minimum']}，實際 {value}")
            if "maximum" in schema and value > schema["maximum"]:
                add("maximum", f"至多 {schema['maximum']}，實際 {value}")
        if isinstance(value, list):
            if "minItems" in schema and len(value) < schema["minItems"]:
                add("minItems", f"至少 {schema['minItems']} 筆，實際 {len(value)}")
            if "maxItems" in schema and len(value) > schema["maxItems"]:
                add("maxItems", f"至多 {schema['maxItems']} 筆，實際 {len(value)}")
            if "items" in schema:
                for i, item in enumerate(value):
                    out += self._validate(item, schema["items"], path + [i])
        if isinstance(value, dict):
            for name in schema.get("required", []):
                if name not in value:
                    add("required", f"缺必填欄位 {name!r}")
            props = schema.get("properties", {})
            for name, sub in props.items():
                if name in value:
                    out += self._validate(value[name], sub, path + [name])
            if "additionalProperties" in schema:
                extra = [k for k in value if k not in props]
                if schema["additionalProperties"] is False:
                    for name in extra:
                        out.append((pointer(path + [name]), "additionalProperties", f"P4 不接受多出的欄位 {name!r}"))
                else:
                    for name in extra:
                        out += self._validate(value[name], schema["additionalProperties"], path + [name])

        for sub in schema.get("allOf", []):
            out += self._validate(value, sub, path)
        if "anyOf" in schema:
            branches = [self._validate(value, sub, path) for sub in schema["anyOf"]]
            if all(branches):
                add("anyOf", "以下任一條件都不滿足：" + "；".join(
                    ", ".join(m for _, _, m in b[:2]) for b in branches))
        if "oneOf" in schema:
            branches = [self._validate(value, sub, path) for sub in schema["oneOf"]]
            passed = [i for i, b in enumerate(branches) if not b]
            if len(passed) > 1:
                add("oneOf", f"同時符合 {len(passed)} 個分支（必須恰好一個）")
            elif not passed:
                # 報最接近的分支的錯，才說得出「缺什麼」；只報 oneOf 失敗等於沒說。
                best = min(range(len(branches)), key=lambda i: len(branches[i]))
                add("oneOf", f"沒有符合任何分支；以下依最接近的第 {best + 1} 個分支列出缺口")
                out += branches[best]
        if "not" in schema and not self._validate(value, schema["not"], path):
            add("not", "符合了被禁止的條件")
        if "if" in schema:
            if not self._validate(value, schema["if"], path):
                if "then" in schema:
                    out += self._validate(value, schema["then"], path)
            elif "else" in schema:
                out += self._validate(value, schema["else"], path)
        return out
