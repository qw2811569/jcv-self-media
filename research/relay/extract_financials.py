#!/usr/bin/env python3
"""官方財報取數、「財」因子計算與已公布季 EPS 的獨立 CLI（不叫 AI、不上網）。"""

from __future__ import annotations

import argparse
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))

from relaylib import financials, jsjson  # noqa: E402
from relaylib.common import RelayError, write_atomic  # noqa: E402

AREA = Path(__file__).resolve().parent
REPO = AREA.parents[1]
DEFAULT_RS32_DIR = REPO / "research/docs/imap/2027-renewal/rs32/bytes/2026-11-16-financial-pass1"


def _read_json_file(path: Path) -> dict:
    if path.is_symlink():
        raise RelayError("file_symlink", path.name)
    if not path.is_file():
        raise RelayError("file_missing", path.name)
    return jsjson.loads(path.read_bytes())


def _write_output(out_path: str | None, payload: dict) -> None:
    rendered = jsjson.pretty(payload)
    if out_path:
        target = Path(out_path)
        target.parent.mkdir(parents=True, exist_ok=True)
        write_atomic(target, rendered)
    print(rendered, end="")


def _receipt_from_args(args) -> dict:
    if args.receipt:
        data = _read_json_file(Path(args.receipt))
        if not isinstance(data, dict):
            raise RelayError("financial_receipt_invalid")
        return data
    if not (args.url and args.sha256 and args.captured_at):
        raise RelayError("financial_receipt_invalid", "receipt_or_fields_required")
    return {
        "url": args.url,
        "sha256": args.sha256,
        "captured_at": args.captured_at,
    }


def cmd_extract(args) -> dict:
    raw = financials.read_html_bytes(args.html)
    receipt = _receipt_from_args(args)
    report = financials.extract_report(
        raw,
        receipt,
        args.code,
        args.period,
        args.company_type,
        allow_partial=args.allow_partial,
    )
    if args.shares is not None:
        if args.share_source is None:
            raise RelayError("financial_share_source_required")
        report["published_eps"] = financials.compute_published_eps(
            report,
            share_count=args.shares,
            share_source=args.share_source,
            allow_missing_metrics=args.allow_partial,
        )
    return report


def cmd_evaluate(args) -> dict:
    manifest_path = Path(args.manifest)
    manifest = _read_json_file(manifest_path)
    if not isinstance(manifest, dict) or not isinstance(manifest.get("reports"), list):
        raise RelayError("financial_manifest_invalid")

    rubric_bundle = financials.load_rubric(args.rubric)
    base_dir = manifest_path.resolve().parent

    extracted = []
    entry_errors = []
    company_types = {}
    for idx, entry in enumerate(manifest["reports"]):
        if not isinstance(entry, dict):
            raise RelayError("financial_manifest_invalid")
        raw_code = entry.get("company_code")
        period = entry.get("period")
        ctype = entry.get("company_type", "general")

        stripped_code = raw_code.strip() if isinstance(raw_code, str) else None
        has_slot_code = bool(stripped_code and financials.TW_CODE.match(stripped_code))
        slot_period = None
        if isinstance(period, str):
            try:
                year, quarter, _, _ = financials.parse_period(period)
                slot_period = f"{year:04d}Q{quarter}"
            except RelayError:
                slot_period = None

        if not has_slot_code or slot_period is None:
            err_code = "financial_invalid_company_code" if not has_slot_code else "financial_invalid_period"
            err_detail = str(raw_code) if not has_slot_code else str(period)
            entry_errors.append(
                {
                    "index": idx,
                    "schema": financials.EXTRACTION_SCHEMA,
                    "status": "extraction_error",
                    "reason_code": err_code,
                    "detail": err_detail,
                    "company_code": raw_code,
                    "company_type": ctype,
                    "period": period,
                }
            )
            continue

        slot_code = stripped_code
        if ctype in financials.COMPANY_TYPES:
            company_types.setdefault(slot_code, ctype)
            if company_types[slot_code] != ctype:
                raise RelayError("financial_company_type_conflict", slot_code)

        try:
            financials._validate_company_code(raw_code)
            if ctype not in financials.COMPANY_TYPES:
                raise RelayError("financial_unsupported_company_type", str(ctype))
            html_ref_raw = entry.get("html_path")
            if not isinstance(html_ref_raw, str) or not html_ref_raw.strip():
                raise RelayError("financial_html_path_invalid")
            if "receipt" not in entry:
                raise RelayError("financial_receipt_invalid", "missing_receipt")
            html_ref = Path(html_ref_raw)
            html_path = html_ref if html_ref.is_absolute() else (base_dir / html_ref)
            raw = financials.read_html_bytes(html_path)
            extracted.append(
                financials.extract_report(
                    raw,
                    entry["receipt"],
                    raw_code,
                    slot_period,
                    ctype,
                    allow_partial=True,
                )
            )
        except RelayError as err:
            extracted.append(
                {
                    "schema": financials.EXTRACTION_SCHEMA,
                    "status": "extraction_error",
                    "reason_code": err.code,
                    "detail": err.detail,
                    "company_code": slot_code,
                    "company_type": ctype,
                    "period": slot_period,
                    "basis": "consolidated_single_quarter",
                    "metrics": {},
                    "derived": {},
                }
            )

    consolidated = financials.consolidate_reports(extracted)
    share_counts = manifest.get("share_counts") or {}
    if not isinstance(share_counts, dict):
        raise RelayError("financial_manifest_invalid", "share_counts")

    codes = sorted({code for code, _ in consolidated})
    valid_codes = set(codes)
    for sc_key, sc_val in share_counts.items():
        if ":" in sc_key:
            sc_code, _, sc_period = sc_key.partition(":")
            if (sc_code, sc_period) not in consolidated:
                raise RelayError("financial_share_counts_invalid_key", sc_key)
        elif sc_key not in valid_codes:
            raise RelayError("financial_share_counts_invalid_key", sc_key)
        if not isinstance(sc_val, dict) or sc_val.get("share_count") is None:
            raise RelayError("financial_invalid_share_count", sc_key)
        if not sc_val.get("share_source"):
            raise RelayError("financial_share_source_required", sc_key)

    companies_out = []
    for code in codes:
        by_period = {period: slot for (c, period), slot in consolidated.items() if c == code}
        ctype = company_types.get(code, next(iter(by_period.values())).get("company_type", "general"))
        factor_res = financials.evaluate_financial_factor(code, ctype, by_period, rubric_bundle)

        eps_entries = []
        for period, slot in sorted(by_period.items()):
            key_period = f"{code}:{period}"
            if key_period in share_counts:
                share_entry = share_counts[key_period]
            elif code in share_counts:
                share_entry = share_counts[code]
            else:
                share_entry = None

            if share_entry is not None:
                sc = share_entry.get("share_count")
                ss = share_entry.get("share_source")
            else:
                sc, ss = None, None
            eps_entries.append(
                financials.compute_published_eps(
                    slot,
                    share_count=sc,
                    share_source=ss,
                    allow_missing_metrics=True,
                )
            )

        companies_out.append(
            {
                "company_code": code,
                "company_type": ctype,
                "periods": {
                    period: {
                        "status": slot["status"],
                        "restated": slot["restated"],
                        "version_count": len(slot["versions"]),
                        "versions": slot["versions"],
                        "other_attempts": slot.get("other_attempts", []),
                        **({"differing_metrics": slot["differing_metrics"]} if "differing_metrics" in slot else {}),
                        **({"incomplete_metrics": slot["incomplete_metrics"]} if "incomplete_metrics" in slot else {}),
                        **({"conflict_reason": slot["conflict_reason"]} if "conflict_reason" in slot else {}),
                    }
                    for period, slot in sorted(by_period.items())
                },
                "financial_factor": factor_res,
                "published_eps": financials.summarize_published_eps_quarters(eps_entries),
            }
        )

    result = {
        "schema": financials.EVALUATION_SCHEMA,
        "rubric_version": rubric_bundle.get("version"),
        "rubric_sha256": rubric_bundle.get("rubric_sha256"),
        "companies": companies_out,
    }
    if entry_errors:
        result["entry_errors"] = entry_errors
    return result


def cmd_regress_rs32(args) -> dict:
    sample_receipt = None
    if args.sample_html:
        if args.sample_receipt:
            sample_receipt = _read_json_file(Path(args.sample_receipt))
            if not isinstance(sample_receipt, dict):
                raise RelayError("financial_receipt_invalid")
        else:
            if not (args.sample_url and args.sample_sha256 and args.sample_captured_at):
                raise RelayError("financial_receipt_invalid", "sample_receipt_or_fields_required")
            sample_receipt = {
                "url": args.sample_url,
                "sha256": args.sample_sha256,
                "captured_at": args.sample_captured_at,
            }
    return financials.regress_rs32(
        args.rs32_inputs,
        args.rubric,
        sample_html_path=args.sample_html,
        sample_receipt=sample_receipt,
    )


def parser() -> argparse.ArgumentParser:
    top = argparse.ArgumentParser(description="官方財報取數、「財」因子與已公布季 EPS（程式決定性計算）")
    sub = top.add_subparsers(dest="cmd", required=True)

    ext = sub.add_parser("extract", help="解析單份官方財報 HTML 並驗收據")
    ext.add_argument("--html", required=True, help="財報 HTML 檔路徑")
    ext.add_argument("--code", required=True, help="公司代號")
    ext.add_argument("--period", required=True, help="季度（如 2026Q3）")
    ext.add_argument("--company-type", choices=financials.COMPANY_TYPES, default="general")
    ext.add_argument("--receipt", help="收據 JSON 檔（單一列物件或 relay-fetch/v1 整份收據）")
    ext.add_argument("--url", help="收據網址（未使用 --receipt 時提供）")
    ext.add_argument("--sha256", help="收據 SHA-256（未使用 --receipt 時提供）")
    ext.add_argument("--captured-at", help="收據抓取時間（含時區 ISO 8601）")
    ext.add_argument("--shares", help="呼叫端給的股數（精確十進位字串）")
    ext.add_argument("--share-source", help="股數來源")
    ext.add_argument("--allow-partial", action="store_true", help="缺欄位時保留已抽取欄位並標 partial，不直接失敗")
    ext.add_argument("--out", help="選填，輸出 JSON 檔路徑")
    ext.set_defaults(func=cmd_extract)

    ev = sub.add_parser("evaluate", help="多份財報整合（含重編）、依規則檔算「財」與已公布季 EPS")
    ev.add_argument("--manifest", required=True, help="輸入清單 JSON")
    ev.add_argument("--rubric", required=True, help="規則檔 JSON（讀 financialFactor 與 levels）")
    ev.add_argument("--out", help="選填，輸出 JSON 檔路徑")
    ev.set_defaults(func=cmd_evaluate)

    reg = sub.add_parser("regress-rs32", help="以 RS-32 已抽出數字與 3231 Q3 樣本回歸比對")
    reg.add_argument("--rs32-inputs", default=str(DEFAULT_RS32_DIR / "financial-inputs.json"))
    reg.add_argument("--rubric", default=str(DEFAULT_RS32_DIR / "rubric.json"))
    reg.add_argument("--sample-html", help="選填，3231 Q3 樣本 HTML 路徑")
    reg.add_argument("--sample-receipt", help="樣本收據 JSON 檔（含 url、sha256、captured_at）")
    reg.add_argument("--sample-url", help="樣本來源網址（未使用 --sample-receipt 時提供）")
    reg.add_argument("--sample-sha256", help="樣本預期 SHA-256（未使用 --sample-receipt 時提供）")
    reg.add_argument("--sample-captured-at", help="樣本抓取時間（含時區，未使用 --sample-receipt 時提供）")
    reg.add_argument("--out", help="選填，輸出 JSON 檔路徑")
    reg.set_defaults(func=cmd_regress_rs32)

    return top


def main(argv=None) -> int:
    args = parser().parse_args(argv)
    try:
        out = args.func(args)
    except RelayError as error:
        print(jsjson.pretty({"ok": False, "code": error.code, "detail": error.detail}), end="")
        return 2
    except Exception as error:  # noqa: BLE001 - 不把檔案內容帶進 stderr/stdout
        print(jsjson.pretty({"ok": False, "code": "internal_error", "detail": type(error).__name__}), end="")
        return 2
    _write_output(getattr(args, "out", None), out)
    if args.cmd == "evaluate":
        if out.get("entry_errors"):
            return 3
        for company in out.get("companies") or ():
            for slot in (company.get("periods") or {}).values():
                if slot.get("status") == "extraction_error":
                    return 3
                if any(ver.get("status") == "extraction_error" for ver in (slot.get("versions") or ())):
                    return 3
    if args.cmd == "regress-rs32":
        if not out.get("factor_parity_ok"):
            return 2
        sample = out.get("sample_3231_q3")
        if sample is not None and not sample.get("all_numbers_match"):
            return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
