#!/usr/bin/env python3
"""Transport and frozen-as-of tests for the biaotai official fetcher."""
from __future__ import annotations

from datetime import date
import importlib.util
import hashlib
import io
import json
import os
from pathlib import Path
import ssl
import subprocess
import tempfile
import time
import unittest
from unittest import mock
import urllib.error


MODULE_PATH = Path(__file__).resolve().parents[1] / "tools" / "scan_biaotai.py"
SPEC = importlib.util.spec_from_file_location("scan_biaotai_transport", MODULE_PATH)
assert SPEC and SPEC.loader
SCAN = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(SCAN)


class OfficialFetcherTransportTests(unittest.TestCase):
    @staticmethod
    def price_payload(market: str, *, complete: bool) -> dict:
        day = "20260918"
        if market == "twse":
            row = ["2330", "台積電", "1000", "", "100000", "", "101", "", "100", ""]
            title = "每日收盤行情"
        else:
            row = ["5483", "中美晶", "100", "", "", "101", "", "", "1000", "100000"]
            title = "上櫃股票行情"
        return {"date": day, "tables": [{"title": title, "data": [row] if complete else []}]}

    def test_current_day_empty_payload_does_not_poison_cache_and_retry_recovers(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            cache = Path(temporary)
            fetcher = SCAN.OfficialFetcher(cache)
            twse_ready = False

            def official_response(request, timeout):
                market = "twse" if "twse.com.tw" in request.full_url else "tpex"
                return io.BytesIO(json.dumps(self.price_payload(market, complete=twse_ready)).encode())

            with (
                mock.patch.object(SCAN.urllib.request, "urlopen", side_effect=official_response),
                mock.patch.object(SCAN.time, "sleep"),
            ):
                with self.assertRaisesRegex(SCAN.DataAbort, "當日行情尚未完整"):
                    SCAN.fetch_price_day(fetcher, date(2026, 9, 18), require_complete=True)
                self.assertFalse((cache / "mi_20260918.json").exists())
                self.assertFalse((cache / "tpexq_20260918.json").exists())
                twse_ready = True
                data = SCAN.fetch_price_day(fetcher, date(2026, 9, 18), require_complete=True)
            self.assertIn("2330", data["上市"])
            self.assertIn("5483", data["上櫃"])
            self.assertTrue((cache / "mi_20260918.json").exists())
            self.assertTrue((cache / "tpexq_20260918.json").exists())

    def test_current_day_one_sided_payload_recovers_without_reusing_cache(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            cache = Path(temporary)
            fetcher = SCAN.OfficialFetcher(cache)
            tpex_ready = False

            def official_response(request, timeout):
                market = "twse" if "twse.com.tw" in request.full_url else "tpex"
                ready = market == "twse" or tpex_ready
                return io.BytesIO(json.dumps(self.price_payload(market, complete=ready)).encode())

            with (
                mock.patch.object(SCAN.urllib.request, "urlopen", side_effect=official_response) as urlopen,
                mock.patch.object(SCAN.time, "sleep"),
            ):
                with self.assertRaisesRegex(SCAN.DataAbort, "當日行情尚未完整"):
                    SCAN.fetch_price_day(fetcher, date(2026, 9, 18), require_complete=True)
                self.assertTrue((cache / "mi_20260918.json").exists())
                self.assertFalse((cache / "tpexq_20260918.json").exists())
                # Simulate an empty TPEx cache left by the old implementation.
                (cache / "tpexq_20260918.json").write_text(
                    json.dumps(self.price_payload("tpex", complete=False)), encoding="utf-8"
                )
                first_calls = urlopen.call_count
                tpex_ready = True
                data = SCAN.fetch_price_day(fetcher, date(2026, 9, 18), require_complete=True)
            self.assertEqual(urlopen.call_count, first_calls + 2)
            self.assertIn("5483", data["上櫃"])

    def test_certificate_verification_failure_falls_back_to_verified_curl(self) -> None:
        certificate_error = ssl.SSLCertVerificationError(
            1, "certificate verify failed: Missing Subject Key Identifier"
        )
        completed = subprocess.CompletedProcess(
            args=[], returncode=0, stdout=b'{"rows":[1]}', stderr=b""
        )
        with tempfile.TemporaryDirectory() as temporary:
            fetcher = SCAN.OfficialFetcher(Path(temporary))
            with (
                mock.patch.object(
                    SCAN.urllib.request,
                    "urlopen",
                    side_effect=urllib.error.URLError(certificate_error),
                ),
                mock.patch.object(
                    SCAN.subprocess, "run", return_value=completed
                ) as curl_run,
            ):
                body = fetcher.json(
                    "fixture", "https://example.test/data", "fixture.json",
                    validator=lambda payload: self.assertEqual(payload["rows"], [1]),
                )

            self.assertEqual(body, {"rows": [1]})
            command = curl_run.call_args.args[0]
            self.assertEqual(command[0], "curl")
            for required in (
                "--fail", "--location", "--silent", "--show-error", "--max-time",
            ):
                self.assertIn(required, command)
            self.assertNotIn("-k", command)
            self.assertNotIn("--insecure", command)
            self.assertTrue(curl_run.call_args.kwargs["check"])
            self.assertEqual(
                fetcher.sources["fixture.json"]["transport"],
                "curl_tls_verified",
            )
            self.assertRegex(
                fetcher.sources["fixture.json"]["sha256"], r"^[0-9a-f]{64}$"
            )

    def test_non_certificate_network_error_never_uses_curl_fallback(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            fetcher = SCAN.OfficialFetcher(Path(temporary))
            with (
                mock.patch.object(
                    SCAN.urllib.request, "urlopen", side_effect=TimeoutError("slow")
                ) as urlopen,
                mock.patch.object(SCAN.subprocess, "run") as curl_run,
                mock.patch.object(SCAN.time, "sleep"),
            ):
                with self.assertRaisesRegex(SCAN.DataAbort, "抓取／驗證失敗"):
                    fetcher.json(
                        "fixture", "https://example.test/data", "fixture.json"
                    )
            self.assertEqual(urlopen.call_count, 4)
            curl_run.assert_not_called()

    def test_curl_payload_runs_same_validator_and_does_not_cache_failure(self) -> None:
        certificate_error = ssl.SSLCertVerificationError(
            1, "certificate verify failed: Missing Subject Key Identifier"
        )
        completed = subprocess.CompletedProcess(
            args=[], returncode=0, stdout=b'{"date":"wrong"}', stderr=b""
        )
        with tempfile.TemporaryDirectory() as temporary:
            cache = Path(temporary)
            fetcher = SCAN.OfficialFetcher(cache)

            def validator(payload: dict) -> None:
                if payload.get("date") != "expected":
                    raise SCAN.DataAbort("wrong as-of")

            with (
                mock.patch.object(
                    SCAN.urllib.request,
                    "urlopen",
                    side_effect=urllib.error.URLError(certificate_error),
                ),
                mock.patch.object(
                    SCAN.subprocess, "run", return_value=completed
                ) as curl_run,
                mock.patch.object(SCAN.time, "sleep"),
            ):
                with self.assertRaisesRegex(SCAN.DataAbort, "wrong as-of"):
                    fetcher.json(
                        "fixture",
                        "https://example.test/data",
                        "fixture.json",
                        validator=validator,
                    )
            self.assertEqual(curl_run.call_count, 4)
            self.assertFalse((cache / "fixture.json").exists())
            self.assertNotIn("fixture.json", fetcher.sources)

    def test_csv_certificate_failure_uses_verified_curl_and_same_validator(self) -> None:
        certificate_error = ssl.SSLCertVerificationError(
            1, "certificate verify failed: Missing Subject Key Identifier"
        )
        completed = subprocess.CompletedProcess(
            args=[],
            returncode=0,
            stdout=(
                "\ufeff出表日期,公司代號,公司簡稱,產業別,已發行普通股數或TDR原股發行股數\n"
                "1150814,1101,台泥,01,1000000\n"
            ).encode(),
            stderr=b"",
        )
        with tempfile.TemporaryDirectory() as temporary:
            cache = Path(temporary)
            fetcher = SCAN.OfficialFetcher(cache)
            validator = lambda body: SCAN.validate_company_profile_as_of(
                body,
                expected=date(2026, 8, 14),
                date_field="出表日期",
                source="TWSE company profile",
            )
            with (
                mock.patch.object(
                    SCAN.urllib.request,
                    "urlopen",
                    side_effect=urllib.error.URLError(certificate_error),
                ),
                mock.patch.object(
                    SCAN.subprocess, "run", return_value=completed
                ) as curl_run,
            ):
                body = fetcher.csv_json(
                    "TWSE company profile CSV fallback",
                    "https://example.test/t187ap03_L.csv",
                    "twse_ind.json",
                    validator=validator,
                )

            self.assertEqual(body[0]["出表日期"], "1150814")
            self.assertEqual(curl_run.call_count, 1)
            self.assertNotIn("-k", curl_run.call_args.args[0])
            self.assertNotIn("--insecure", curl_run.call_args.args[0])
            self.assertEqual(
                fetcher.sources["twse_ind.json"]["transport"],
                "curl_tls_verified_csv",
            )
            self.assertEqual(
                fetcher.sources["twse_ind.json"]["sha256"],
                hashlib.sha256((cache / "twse_ind.json").read_bytes()).hexdigest(),
            )


class CompanyProfileAsOfTests(unittest.TestCase):
    @staticmethod
    def write_company_caches(cache: Path, *, twse_date: str, tpex_date: str) -> None:
        (cache / "twse_ind.json").write_text(
            json.dumps([{
                "出表日期": twse_date,
                "公司代號": "1101",
                "公司簡稱": "台泥",
                "產業別": "01",
                "已發行普通股數或TDR原股發行股數": "1000000",
            }]),
            encoding="utf-8",
        )
        (cache / "tpex_ind.json").write_text(
            json.dumps([{
                "Date": tpex_date,
                "SecuritiesCompanyCode": "1240",
                "CompanyAbbreviation": "茂生農經",
                "SecuritiesIndustryCode": "33",
                "IssueShares": "2000000",
            }]),
            encoding="utf-8",
        )
        (cache / "twse_newlisting.json").write_text(
            json.dumps({
                "fields": ["公司代號", "公司簡稱", "股票上市買賣日期"],
                "data": [],
            }),
            encoding="utf-8",
        )

    def test_stale_but_exact_as_of_company_cache_is_reused_without_network(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            cache = Path(temporary)
            self.write_company_caches(
                cache, twse_date="1150814", tpex_date="1150814"
            )
            stale = time.time() - 7 * 24 * 60 * 60
            for name in ("twse_ind.json", "tpex_ind.json"):
                os.utime(cache / name, (stale, stale))
            fetcher = SCAN.OfficialFetcher(cache, refresh=True)
            recent_payload = json.dumps({
                "fields": ["公司代號", "公司簡稱", "股票上市買賣日期"],
                "data": [],
            }).encode()
            with mock.patch.object(
                SCAN.urllib.request,
                "urlopen",
                return_value=io.BytesIO(recent_payload),
            ) as urlopen:
                companies = SCAN.fetch_company_maps(fetcher, date(2026, 8, 14))

            self.assertIn("1101", companies["上市"])
            self.assertIn("1240", companies["上櫃"])
            self.assertEqual(urlopen.call_count, 1)
            self.assertIn("newlisting", urlopen.call_args.args[0].full_url)
            self.assertEqual(fetcher.sources["twse_ind.json"]["transport"], "cache")
            self.assertEqual(fetcher.sources["tpex_ind.json"]["transport"], "cache")

    def test_fresh_wrong_date_company_cache_refetches_and_still_fails_closed(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            cache = Path(temporary)
            self.write_company_caches(
                cache, twse_date="1150815", tpex_date="1150814"
            )
            fetcher = SCAN.OfficialFetcher(cache)
            wrong_live_payload = json.dumps([{
                "出表日期": "1150815",
                "公司代號": "1101",
                "公司簡稱": "台泥",
                "產業別": "01",
                "已發行普通股數或TDR原股發行股數": "1000000",
            }]).encode()
            original_cache = (cache / "twse_ind.json").read_bytes()
            wrong_csv_payload = (
                "\ufeff出表日期,公司代號,公司簡稱,產業別,已發行普通股數或TDR原股發行股數\n"
                "1150815,1101,台泥,01,1000000\n"
            ).encode()
            with (
                mock.patch.object(
                    SCAN.urllib.request,
                    "urlopen",
                    side_effect=lambda request, **_kwargs: io.BytesIO(
                        wrong_csv_payload
                        if str(request.full_url).endswith(".csv")
                        else wrong_live_payload
                    ),
                ) as urlopen,
                mock.patch.object(SCAN.time, "sleep"),
            ):
                with self.assertRaisesRegex(
                    SCAN.DataAbort, r"不符 selection as-of 2026-08-14\(Fri\)"
                ):
                    SCAN.fetch_company_maps(fetcher, date(2026, 8, 14))
            self.assertEqual(urlopen.call_count, 2)
            self.assertEqual((cache / "twse_ind.json").read_bytes(), original_cache)

    def test_stale_twse_json_uses_exact_official_csv_fallback(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            cache = Path(temporary)
            self.write_company_caches(
                cache, twse_date="1150807", tpex_date="1150814"
            )
            fetcher = SCAN.OfficialFetcher(cache)
            wrong_json_payload = json.dumps([{
                "出表日期": "1150813",
                "公司代號": "1101",
                "公司簡稱": "台泥",
                "產業別": "01",
                "已發行普通股數或TDR原股發行股數": "1000000",
            }]).encode()
            exact_csv_payload = (
                "\ufeff出表日期,公司代號,公司簡稱,產業別,已發行普通股數或TDR原股發行股數\n"
                "1150814,1101,台泥,01,1100000\n"
            ).encode()

            def response_for(request, **_kwargs):
                return io.BytesIO(
                    exact_csv_payload
                    if str(request.full_url).endswith(".csv")
                    else wrong_json_payload
                )

            with (
                mock.patch.object(
                    SCAN.urllib.request, "urlopen", side_effect=response_for
                ) as urlopen,
                mock.patch.object(SCAN.time, "sleep"),
            ):
                companies = SCAN.fetch_company_maps(fetcher, date(2026, 8, 14))

            self.assertEqual(urlopen.call_count, 2)
            self.assertEqual(companies["上市"]["1101"]["issued_common_shares"], 1100000)
            self.assertEqual(
                fetcher.sources["twse_ind.json"]["url"],
                "https://mopsfin.twse.com.tw/opendata/t187ap03_L.csv",
            )
            self.assertEqual(
                fetcher.sources["twse_ind.json"]["transport"], "urllib_csv"
            )
            self.assertIn(
                "不符 selection as-of 2026-08-14(Fri)",
                fetcher.sources["twse_ind.json"]["fallback_from"],
            )
            self.assertEqual(
                json.loads((cache / "twse_ind.json").read_text(encoding="utf-8"))[0]["出表日期"],
                "1150814",
            )
            self.assertEqual(
                fetcher.sources["twse_ind.json"]["sha256"],
                hashlib.sha256((cache / "twse_ind.json").read_bytes()).hexdigest(),
            )

    def test_twse_transport_timeout_never_routes_to_csv(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            fetcher = SCAN.OfficialFetcher(Path(temporary))
            with (
                mock.patch.object(
                    SCAN.urllib.request, "urlopen", side_effect=TimeoutError("slow")
                ) as urlopen,
                mock.patch.object(SCAN.time, "sleep"),
            ):
                with self.assertRaisesRegex(SCAN.DataAbort, "抓取／驗證失敗"):
                    SCAN.fetch_company_maps(fetcher, date(2026, 8, 14))
            self.assertEqual(urlopen.call_count, 4)
            self.assertTrue(
                all(
                    not str(call.args[0].full_url).endswith(".csv")
                    for call in urlopen.call_args_list
                )
            )

    def test_twse_malformed_json_never_routes_to_csv(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            fetcher = SCAN.OfficialFetcher(Path(temporary))
            with (
                mock.patch.object(
                    SCAN.urllib.request,
                    "urlopen",
                    side_effect=lambda *_args, **_kwargs: io.BytesIO(b"not-json"),
                ) as urlopen,
                mock.patch.object(SCAN.time, "sleep"),
            ):
                with self.assertRaisesRegex(SCAN.DataAbort, "抓取／驗證失敗"):
                    SCAN.fetch_company_maps(fetcher, date(2026, 8, 14))
            self.assertEqual(urlopen.call_count, 4)
            self.assertTrue(
                all(
                    not str(call.args[0].full_url).endswith(".csv")
                    for call in urlopen.call_args_list
                )
            )

    def test_twse_non_date_schema_failure_never_routes_to_csv(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            fetcher = SCAN.OfficialFetcher(Path(temporary))
            malformed_schema = json.dumps({"出表日期": "1150813"}).encode()
            with (
                mock.patch.object(
                    SCAN.urllib.request,
                    "urlopen",
                    side_effect=lambda *_args, **_kwargs: io.BytesIO(malformed_schema),
                ) as urlopen,
                mock.patch.object(SCAN.time, "sleep"),
            ):
                with self.assertRaisesRegex(SCAN.DataAbort, "公司基本資料為空或不是 array"):
                    SCAN.fetch_company_maps(fetcher, date(2026, 8, 14))
            self.assertEqual(urlopen.call_count, 4)
            self.assertTrue(
                all(
                    not str(call.args[0].full_url).endswith(".csv")
                    for call in urlopen.call_args_list
                )
            )

    def test_wrong_date_company_caches_are_replaced_only_by_exact_live_date(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            cache = Path(temporary)
            self.write_company_caches(
                cache, twse_date="1150807", tpex_date="1150807"
            )
            fetcher = SCAN.OfficialFetcher(cache)
            twse_live = json.dumps([{
                "出表日期": "1150814",
                "公司代號": "1101",
                "公司簡稱": "台泥",
                "產業別": "01",
                "已發行普通股數或TDR原股發行股數": "1000000",
            }]).encode()
            tpex_live = json.dumps([{
                "Date": "1150814",
                "SecuritiesCompanyCode": "1240",
                "CompanyAbbreviation": "茂生農經",
                "SecuritiesIndustryCode": "33",
                "IssueShares": "2000000",
            }]).encode()
            with mock.patch.object(
                SCAN.urllib.request,
                "urlopen",
                side_effect=[io.BytesIO(twse_live), io.BytesIO(tpex_live)],
            ) as urlopen:
                companies = SCAN.fetch_company_maps(fetcher, date(2026, 8, 14))

            self.assertEqual(urlopen.call_count, 2)
            self.assertIn("1101", companies["上市"])
            self.assertIn("1240", companies["上櫃"])
            self.assertEqual(
                json.loads((cache / "twse_ind.json").read_text(encoding="utf-8"))[0]["出表日期"],
                "1150814",
            )
            self.assertEqual(
                json.loads((cache / "tpex_ind.json").read_text(encoding="utf-8"))[0]["Date"],
                "1150814",
            )
            self.assertEqual(fetcher.sources["twse_ind.json"]["transport"], "urllib")
            self.assertEqual(fetcher.sources["tpex_ind.json"]["transport"], "urllib")


if __name__ == "__main__":
    unittest.main()
