"""RS-47 的報告收尾掃描。只處理明列的本機 Markdown／純文字與結構化對照。"""

from collections import Counter
from fractions import Fraction
import json
from pathlib import Path
import re
import unicodedata

import intake
import validate_ledger


DISPOSITIONS = {"done", "explicitly-unavailable", "out-of-scope-approved", "blocked", "BLOCKED"}
PHASE_STATES = {"PASS", "ACCEPTED-PARTIAL", "BLOCKED", "PASS-for-P8-entry"}
SUBJECT_HEADERS = {"對象", "公司", "subject", "entity"}
SEPARATOR = re.compile(r":?-{3,}:?")
UNREADABLE_DIGIT = "\ufffd"
TALLY_NUMBER = re.compile(r"(?:起建驗收:[ \t]*)?([0-9]+)")
LEDGER_TALLY = re.compile(r"筆\s+ledger\s+過\s+validator(?![A-Za-z0-9_])")
TALLY_SEPARATOR = re.compile(r"[。;]")
TALLY_PERIOD = re.compile(r"\.[ \t]+")
# 英文句點前面有數字，或是縮寫、範圍用語，就可能是「53 vs. 57」「approx. 57」，不當分句，整段交人工。
TALLY_NOT_A_SENTENCE = re.compile(
    r"[0-9\ufffd]|[零〇一二兩三四五六七八九十百千萬壹貳參肆伍陸柒捌玖拾佰仟]{2,}"
    r"|(?:(?<![A-Za-z])(?:vs|approx|ca|cf|est|no|nos|min|max|avg|incl|excl|etc|over|under|about|up to|at least|at most|more than|less than|between)|[至約近逾]|至多|至少|超過|不到|上限|下限)\s*\Z",
    re.IGNORECASE)
COUNT_DECLARATION = re.compile(r"(?<![A-Za-z0-9_])ledger_count[ \t]*:")
PURE_COUNT = re.compile(r"[0-9]+")
# 中文數量只辨認字面記號並交人工，沒有換算或自動認定相符的路徑。
CJK_DIGITS = "零〇一二兩三四五六七八九十百千萬億兆半"
CJK_SCALES = frozenset("十百千萬億兆")
CJK_QUANTITY = re.compile(rf"(?P<coefficient>[{CJK_DIGITS}]+)\s*(?:萬|億|兆|元|圓|塊|股|張|台|顆|個|家|筆|檔|成|倍|％|%|年|月|日|週|季|期|件)"
                          rf"|(?:百分之|千分之|萬分之)[ \t]*[{CJK_DIGITS}]+")
TRACE_LITERAL = re.compile(r"([+-]?(?:[0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)(?:\.[0-9]+)?)\s*([^\d\s.,+-].*)")
UNIT_TEXT = re.compile(r"[A-Za-z\u3400-\u9fff%‰]+(?:[/· -][A-Za-z\u3400-\u9fff%‰]+){0,3}")
UNIT_HEADER = re.compile(r"\(([^()]+)\)$")
MARKER = r"〔(?:單源|未核實|待確認|估計|假說|待補|待驗)〕"
SOURCE_LABEL = r"〔(?:申報文件|官方|多源|已失時效)〕"
ANNOTATION = rf"(?:{MARKER}|{SOURCE_LABEL})"
UNCERTAINTY = r"(?<![A-Za-z-])(?:ACCEPTED-PARTIAL|unverified|BLOCKED|(?:explicitly-)?unavailable)(?![A-Za-z-])|未公告|無公告|未揭露|待確認|待補"
ADJACENT_MARKER = re.compile(rf"(?:{MARKER}|{UNCERTAINTY})(?:[\s`*]*〔[^〕]+〕)*[\s`*]*$")
TRACE_MARKER_AFTER = re.compile(rf"^(?:[\s`*]|{SOURCE_LABEL})*{MARKER}")
TRACE_MARKER_BEFORE = re.compile(rf"{MARKER}(?:[\s`*]|{SOURCE_LABEL})*$")
TRAILING_ANNOTATIONS = re.compile(rf"(?:{ANNOTATION}[\s`*]*)+$")
NUMERIC_SUFFIX = re.compile(rf"^(?:[\s`*]|{ANNOTATION})*(?:$|[、,。.;!?:|」』”\"])")
CITATION = re.compile(r"[（(]((?:[^（）()]|[（(][^（）()]*[）)])+)[）)]")
REF = re.compile(r"(?<![A-Za-z0-9_.:-])[A-Za-z0-9][A-Za-z0-9_.:-]*(?![A-Za-z0-9_.:-])")


def finding(code, ids=(), **location):
    if code in {"G5.manual_check_required", "G6.coverage_ledger_count_review", "G6.ledger_count_format"}:
        location["action"] = "需人工核對"
    return {"check": code[:2], "code": code, "ids": list(ids), **location}


def ledger_count_findings(ledger_path, count):
    summary = ledger_path.with_name("sources.md")
    issues = []
    if not ledger_path.is_file():
        issues.append(finding("G6.ledger_missing"))
    elif not count:
        issues.append(finding("G6.ledger_empty"))
    if not summary.is_file():
        issues.append(finding("G6.ledger_summary_missing"))
    else:
        # canonical check_ledger 仍是准入依據。此處沿用其 anchored 格式，附分項定位。
        count_lines = [line for line in summary.read_text(encoding="utf-8").splitlines()
                       if COUNT_DECLARATION.match(unicodedata.normalize("NFKC", plain_cell(line)))]
        anchored = re.fullmatch(r"ledger_count:[ \t]*([0-9]+)[ \t]*", count_lines[0]) if len(count_lines) == 1 else None
        if anchored is None:
            issues.append(finding("G6.ledger_count_format", file="pipeline/sources.md"))
        elif int(anchored[1]) != count:
            issues.append(finding("G6.ledger_count_mismatch", file="pipeline/sources.md", declared=int(anchored[1]), actual=count))
    return issues


def identifier(value):
    return value if intake.matches(intake.ID, value) and not intake.scan(value) else None


def visible_excerpt(line):
    # 檢查完整片段再截短，不因截短截斷秘密樣式。
    if intake.scan(line):
        return "片段含敏感樣式，請依行號在本機核對"
    return line if len(line) <= 240 else line[:240] + "…"


def numeric_glyph(char):
    return unicodedata.category(char).startswith("N")


def has_non_ascii_number(value):
    return any(not char.isascii() and numeric_glyph(char) for char in value)


def has_cjk_quantity(fragment):
    for match in CJK_QUANTITY.finditer(fragment):
        coefficient = match["coefficient"]
        prefix = fragment[:match.start()].rstrip()
        # 63.25 億元的「億」屬阿拉伯數值的單位，整筆仍須照原對表流程核對。
        if coefficient and set(coefficient) <= CJK_SCALES and prefix and prefix[-1].isdecimal():
            continue
        return True
    return False


def local_path(root, name):
    # 兩邊都取實際路徑才比得起來：根目錄在 symlink 底下（例如 macOS 的 /var）時，只解一邊會把合法檔案判成越界。
    root = root.resolve(strict=True)
    path = (root / name).resolve(strict=True)
    relative = path.relative_to(root)
    if not path.is_file() or intake.scan(relative.as_posix()):
        raise ValueError("unsafe_report_path")
    return path, relative.as_posix()


def table_cells(line):
    stripped = line.strip()
    if not (stripped.startswith("|") and stripped.endswith("|")):
        return []
    return [cell.strip() for cell in re.split(r"(?<!\\)\|", stripped[1:-1])]


def plain_cell(cell):
    return cell.strip().strip("`*").strip()


def named_status(value, options):
    # 既有表格可在欄位狀態後附括號理由，例如 **done**（降口徑）。
    prefix = re.split(r"[（(]", value, maxsplit=1)[0]
    value = plain_cell(prefix)
    return value if value in options else None


def coverage_rows(path):
    headers = []
    for number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
        cells = table_cells(line)
        if not cells:
            headers = []
            continue
        if all(SEPARATOR.fullmatch(cell) for cell in cells):
            continue
        names = [plain_cell(cell) for cell in cells]
        if {"Phase", "終態"} <= set(names):
            legacy = {"Phase": "phase_id", "終態": "phase_exit_status"}
            names = [legacy.get(name, name) for name in names]
        if {"req_id", "phase_id"} <= set(names) or {"phase_id", "phase_exit_status"} <= set(names):
            headers = names
        elif "req_id" in names:
            # 只解析必答矩陣與 Phase 出口。6862 另有 req_id 開頭的缺口歷史附表。
            headers = []
        elif headers:
            yield number, headers, cells


def coverage_tally(evidence, req, ledger_rows, at):
    # 保留非 ASCII 數字的位置，只用來辨認需人工核對的筆數。
    tally_text = "".join(UNREADABLE_DIGIT if not char.isascii() and numeric_glyph(char) else char for char in evidence)
    normalized = unicodedata.normalize("NFKC", tally_text)
    explicit = list(COUNT_DECLARATION.finditer(normalized))
    # 有欄名時只接受整個宣告是整數。不能從有歧義的欄位截出一個子數字。
    raw = list(COUNT_DECLARATION.finditer(evidence)) if explicit else []
    literal = evidence[raw[0].end():].strip(" \t") if len(explicit) == len(raw) == 1 else ""
    if explicit and not PURE_COUNT.fullmatch(literal):
        return finding("G6.coverage_ledger_count_review", [req], excerpt=visible_excerpt(evidence), actual=ledger_rows, **at)
    declared = {int(literal)} if explicit else set()
    for tally in LEDGER_TALLY.finditer(normalized):
        # 原矩陣的固定寫法可以帶欄名。核對整個分句，不能截取範圍或算式的最後一個數字。
        prefix = TALLY_SEPARATOR.split(normalized[:tally.start()])[-1].strip()
        periods = list(TALLY_PERIOD.finditer(prefix))
        if periods and not TALLY_NOT_A_SENTENCE.search(prefix[:periods[-1].start()]):
            prefix = prefix[periods[-1].end():].strip()
        match = TALLY_NUMBER.fullmatch(prefix)
        if not match:
            return finding("G6.coverage_ledger_count_review", [req], excerpt=visible_excerpt(evidence), actual=ledger_rows, **at)
        declared.add(int(match[1]))
    if len(declared) > 1:
        return finding("G6.coverage_ledger_count_review", [req], declared=sorted(declared), actual=ledger_rows, **at)
    if declared and ledger_rows not in declared:
        return finding("G6.coverage_ledger_count_mismatch", [req], declared=declared.pop(), actual=ledger_rows, **at)
    return None


def scan_coverage(path, required, ledger_rows):
    issues, coverage, phases, partial_requirements = [], {}, {}, set()
    for number, headers, cells in coverage_rows(path):
        at = {"file": "coverage.md", "line": number}
        if len(headers) != len(set(headers)) or len(headers) != len(cells):
            issues.append(finding("G6.coverage_row_format", **at))
            continue
        row = dict(zip(headers, cells))
        phase_ids = [identifier(phase.strip()) for phase in plain_cell(row.get("phase_id", "")).split("/")]
        if "req_id" not in row:
            status = named_status(row["phase_exit_status"], PHASE_STATES)
            phase = phase_ids[0] if len(phase_ids) == 1 else None
            if phase is None or status is None or phase in phases:
                issues.append(finding("G6.phase_disposition", **at))
            else:
                phases[phase] = status
            continue
        req = identifier(plain_cell(row["req_id"]))
        subjects = SUBJECT_HEADERS.intersection(row)
        subject = next((plain_cell(row[key]) for key in sorted(subjects)), "")
        if req is None or len(subjects) != 1 or not subject or None in phase_ids:
            issues.append(finding("G6.coverage_row_format", **at))
            continue
        key = (req, subject)
        disposition = named_status(row.get("coverage_status", ""), DISPOSITIONS)
        if key in coverage:
            issues.append(finding("G6.duplicate_requirement_row", [req], **at))
        evidence = plain_cell(row.get("evidence", ""))
        if disposition is None or evidence.casefold() in {"", "-", "—", "?", "未知", "待補", "unknown", "todo", "tbd"}:
            issues.append(finding("G6.requirement_disposition", [req], **at))
        if disposition in {"explicitly-unavailable", "blocked", "BLOCKED"}:
            partial_requirements.add(req)
        coverage[key] = (phase_ids, disposition, number)
        tally = coverage_tally(row.get("evidence", ""), req, ledger_rows, at)
        if tally is not None:
            issues.append(tally)

    if not coverage:
        issues.append(finding("G6.coverage_rows_missing"))
    if required is None:
        issues.append(finding("G6.requirement_inventory_missing"))
    else:
        for req, subject in required:
            if (req, subject) not in coverage:
                issues.append(finding("G6.required_item_missing", [req]))
    for (req, _), (phase_ids, disposition, line) in coverage.items():
        if disposition in {"explicitly-unavailable", "blocked", "BLOCKED"}:
            for phase in phase_ids:
                if phases.get(phase) not in {"ACCEPTED-PARTIAL", "BLOCKED"}:
                    issues.append(finding("G4.coverage_phase_not_downgraded", [req, phase], file="coverage.md", line=line))
    for phase, status in phases.items():
        if status in {"ACCEPTED-PARTIAL", "BLOCKED"}:
            partial_requirements.add(phase)
    requirements = {req for req, _ in coverage}
    incomplete = {req for (req, _), (_, disposition, _) in coverage.items() if disposition != "done"}
    incomplete.update(req for req, subject in (required or []) if (req, subject) not in coverage)
    return issues, partial_requirements, requirements, requirements - incomplete


def load_scope(path):
    if path is None:
        return None, [], []
    scope = json.loads(Path(path).read_text(encoding="utf-8"), object_pairs_hook=intake.unique_object)
    if not isinstance(scope, dict) or set(scope) - {"required", "gaps", "traces"}:
        raise ValueError("report_scope_format")
    required, gaps, traces = (scope.get(key, []) for key in ("required", "gaps", "traces"))
    if not all(isinstance(value, list) for value in (required, gaps, traces)):
        raise ValueError("report_scope_format")
    keys = []
    for row in required:
        if (not isinstance(row, dict) or set(row) != {"requirement_id", "subject"}
                or not identifier(row["requirement_id"]) or not isinstance(row["subject"], str)
                or not row["subject"].strip()):
            raise ValueError("report_scope_format")
        keys.append((row["requirement_id"], row["subject"].strip()))
    if len(set(keys)) != len(keys):
        raise ValueError("report_scope_format")
    if not all(isinstance(row, dict) and row.get("frame") == "F5" for row in gaps):
        raise ValueError("report_scope_format")
    return keys or None, gaps, traces


def literal_number(value):
    if isinstance(value, bool) or not isinstance(value, (str, int, float)):
        return None
    token = str(value).strip()
    if has_non_ascii_number(token):
        return None
    token = unicodedata.normalize("NFKC", token)
    if not re.fullmatch(r"[+-]?(?:[0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)(?:\.[0-9]+)?", token):
        return None
    return Fraction(token.replace(",", ""))


def table_value(root, source):
    if set(source) != {"table", "line", "column"}:
        return None
    try:
        path, _ = local_path(root, source["table"])
        lines = path.read_text(encoding="utf-8").splitlines()
    except (OSError, TypeError, ValueError):
        return None
    number, column = source["line"], source["column"]
    if (path.suffix.lower() != ".md" or type(number) is not int or not 3 <= number <= len(lines)
            or type(column) is not int or column < 1):
        return None
    cells = table_cells(lines[number - 1])
    if column > len(cells):
        return None
    for index in range(number - 2, 0, -1):
        divider = table_cells(lines[index])
        if len(divider) != len(cells):
            return None
        if all(SEPARATOR.fullmatch(cell) for cell in divider):
            headers = table_cells(lines[index - 1])
            if len(headers) != len(divider):
                return None
            break
    else:
        return None
    heading = unicodedata.normalize("NFKC", plain_cell(headers[column - 1]))
    unit_from_header = UNIT_HEADER.search(heading)
    unit = unit_from_header[1].strip() if unit_from_header else None
    cell = plain_cell(cells[column - 1])
    if has_non_ascii_number(cell):
        return None
    cell = unicodedata.normalize("NFKC", cell)
    value = literal_number(cell)
    if value is None:
        display = TRACE_LITERAL.fullmatch(cell)
        if display and (unit is None or display[2] == unit):
            value = literal_number(display[1])
            unit = display[2]
    return (value, unit) if value is not None and unit and UNIT_TEXT.fullmatch(unit) else None


def trace_indices(traces, body_files):
    indexed = {}
    for trace in traces:
        if (not isinstance(trace, dict) or set(trace) != {"file", "line", "fragment", "literal", "source"}
                or not isinstance(trace["file"], str) or trace["file"] not in body_files
                or type(trace["line"]) is not int or trace["line"] < 1
                or not isinstance(trace["fragment"], str) or not trace["fragment"]
                or not isinstance(trace["literal"], str) or not trace["literal"]
                or not isinstance(trace["source"], (str, dict))):
            raise ValueError("report_trace_format")
        key = (trace["file"], trace["line"], trace["fragment"])
        indexed.setdefault(key, []).append(trace)
    return indexed


def compare_trace(root, fragment, trace, values, scale):
    token = trace["literal"]
    if fragment.count(token) != 1 or has_non_ascii_number(token):
        return None
    match = TRACE_LITERAL.fullmatch(unicodedata.normalize("NFKC", token))
    if not match or not UNIT_TEXT.fullmatch(match[2]):
        return None
    before, _, after = fragment.partition(token)
    before, after = (unicodedata.normalize("NFKC", part) for part in (before, after))
    # 空白與 Markdown 強調符號不會把正負號、括號或複合單位變成另一個數字。
    prefix = TRAILING_ANNOTATIONS.sub("", before).rstrip(" \t`*")
    if (re.search(r"[0-9A-Za-z_.,]$", before)
            or (prefix and (prefix[-1] in "/\\~▼△負正"
                            or unicodedata.category(prefix[-1]) in {"Cf", "Pd", "Sm", "Sc", "Ps", "Pe"}))
            or not NUMERIC_SUFFIX.match(after)):
        return None
    expected = values.get(trace["source"]) if isinstance(trace["source"], str) else table_value(root, trace["source"])
    if expected is None or not isinstance(expected[1], str):
        return None
    actual = scale(literal_number(match[1]), match[2])
    canonical = scale(expected[0], expected[1])
    if actual[0] != canonical[0] or not canonical[0]:
        return None
    return actual[1] == canonical[1]


def unresolved_narrative_refs(fragment, unknown):
    qualified = set()
    # 降級標記只涵蓋緊接的這次引述。
    for citation in CITATION.finditer(fragment):
        if (ADJACENT_MARKER.search(fragment[:citation.start()]) or ADJACENT_MARKER.search(citation[1])
                or TRACE_MARKER_AFTER.match(fragment[citation.end():])):
            qualified.update(citation.start(1) + ref.start() for ref in REF.finditer(citation[1]))
    return {ref[0].rstrip(":.") for ref in REF.finditer(fragment) if ref.start() not in qualified} & unknown


def unknown_trace_refs(fragment, declared, unknown):
    """正文對照中的 claim:ID 也是依賴，即使正文沒有逐字寫出該 ID。"""
    refs = set()
    for trace in declared:
        source = trace["source"]
        if not isinstance(source, str) or not source.startswith("claim:"):
            continue
        ref = source.removeprefix("claim:")
        if ref not in unknown:
            continue
        token = trace["literal"]
        before, _, after = fragment.partition(token)
        # 必須在這個數值旁。標記引述同一主張的前段文字，不能替本次引述降級。
        citation_tail = after.lstrip(" \t`*")
        cite = CITATION.match(citation_tail)
        marked_citation = (cite and ref in REF.findall(cite[1]) and
                           (ADJACENT_MARKER.search(cite[1]) or TRACE_MARKER_AFTER.match(citation_tail[cite.end():])))
        if fragment.count(token) != 1 or not (TRACE_MARKER_BEFORE.search(before)
                                               or TRACE_MARKER_AFTER.match(after) or marked_citation):
            refs.add(ref)
    return refs


def narrative_fragments(line):
    start, depth = 0, 0
    for index, char in enumerate(line):
        if char in "(（":
            depth += 1
        elif char in ")）":
            depth = max(depth - 1, 0)
        if not depth and (char in "。！？；" or (char == "." and not line[index + 1:index + 2].strip())):
            yield line[start:index].strip()
            start = index + 1
    yield line[start:].strip()


def scan_narrative(root, bodies, traces, unknown, values, scale):
    files = dict(local_path(root, path) for path in bodies)
    if not files or len(files) != len(bodies) or any(p.suffix.lower() not in {".md", ".txt"} for p in files):
        raise ValueError("report_body_format")
    indexed = trace_indices(traces, set(files.values()))
    issues = []
    counts = Counter()
    for path, name in files.items():
        source = path.read_text(encoding="utf-8")
        if not source.strip():
            issues.append(finding("G5.empty_body", file=name))
        lines = source.splitlines()
        for index, raw in enumerate(lines):
            line = index + 1
            previous = lines[index - 1].strip() if index else ""
            following = lines[line].strip() if line < len(lines) else ""
            context = "\n".join(part for part in (previous, raw.strip(), following) if part)
            hidden = bool(intake.scan(context))
            # 每段保留原字串，包含同一行的多句。小數點不切開。
            fragments = list(narrative_fragments(raw))
            for fragment in fragments:
                if not fragment:
                    continue
                excerpt = visible_excerpt(context if hidden else fragment)
                at = {"file": name, "line": line, "excerpt": excerpt}
                key = (name, line, fragment)
                declared = indexed.get(key, [])
                refs = unresolved_narrative_refs(fragment, unknown) | unknown_trace_refs(fragment, declared, unknown)
                if refs:
                    issues.append(finding("G4.undowngraded_narrative", sorted(refs), **at))
                cjk_quantity = has_cjk_quantity(fragment)
                if not cjk_quantity and not any(map(numeric_glyph, fragment)):
                    continue
                counts["fragments"] += 1
                indexed.pop(key, None)
                if cjk_quantity:
                    issues.append(finding("G5.manual_check_required", reason="cjk_quantity", **at))
                    continue
                if declared and (previous or following):
                    # 同段跨行可能改變正負號、分母或單位。保留鄰接原文，交人看整段。
                    issues.append(finding("G5.manual_check_required", file=name, line=line,
                                          excerpt=excerpt, context=visible_excerpt(context), reason="multiline_paragraph"))
                    continue
                if not declared or fragments.count(fragment) != 1:
                    issues.append(finding("G5.manual_check_required", **at))
                    continue
                residual = fragment
                verdicts = []
                for trace in declared:
                    if residual.count(trace["literal"]) != 1:
                        verdicts.append(None)
                        continue
                    verdict = compare_trace(root, fragment, trace, values, scale)
                    verdicts.append(verdict)
                    if verdict is not None:
                        residual = residual.replace(trace["literal"], " ", 1)
                if False in verdicts:
                    issues.append(finding("G5.narrative_value_mismatch", **at))
                has_unmatched_number = any(map(numeric_glyph, residual)) or has_cjk_quantity(residual)
                if None in verdicts or has_unmatched_number:
                    issues.append(finding("G5.manual_check_required", **at))
                if verdicts and all(verdicts) and not has_unmatched_number:
                    counts["matched"] += 1
    for file, line, _ in indexed:
        issues.append(finding("G5.trace_fragment_missing", file=file, line=line))
    return issues, {"files": len(files), "numeric_fragments": counts["fragments"], "matched_fragments": counts["matched"]}


def lock_values(path):
    if not path.is_file() or validate_ledger.check_datalock(path):
        return {}
    doc = json.loads(path.read_text(encoding="utf-8"), object_pairs_hook=intake.unique_object)
    values = {}
    for entry in doc["entries"]:
        value = literal_number(entry["value"])
        if value is not None:
            values["lock:" + entry["key"]] = (value, entry["unit"])
    return values
