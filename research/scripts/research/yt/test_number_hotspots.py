#!/usr/bin/env python3
import contextlib
import csv
import io
import tempfile
import unittest
from pathlib import Path

import number_hotspots


class NumberHotspotsTest(unittest.TestCase):
    def test_number_patterns(self):
        cases = [
            ("股價來到128.5元", ["128.5元"]),
            ("成交量放大到3,200張", ["3,200張"]),
            ("今天上漲5.6%", ["5.6%"]),
            ("目標先看一百二十元", ["一百二十元"]),
            ("投信買超三萬張", ["三萬張"]),
            ("毛利率增加百分之五", ["百分之五"]),
            ("持股降到七成", ["七成"]),
            ("指數回到兩萬三千點", ["兩萬三千點"]),
            ("加權指數站上23,000點", ["23,000點"]),
            ("比重再增加五個百分點", ["五個百分點"]),
            ("新台幣 88 元到90塊", ["新台幣 88 元", "90塊"]),
            ("股票代號2330但沒有價量單位", []),
            # Qwen R7 hostile cases（P0 修訂驗證）
            ("大戶進了3百張", ["3百張"]),                # 混寫：不可只吐 phantom「百張」
            ("這檔喊到三百五", ["三百五"]),               # 口語省單位
            ("成交金額破千", ["破千"]),
            ("站穩4字頭", ["4字頭"]),
            ("我先出兩張半", ["兩張半"]),
            ("成本一百初頭", ["一百初頭"]),
            ("整理在五百上下", ["五百上下"]),
            ("漲到三位數", ["三位數"]),
            ("0050元大台灣50", []),                      # ETF 代號非價位
            ("00878配息", []),
            ("1萬2張出掉", ["1萬2張"]),                  # 阿拉伯+中文位混寫
            ("五千二附近有支撐", ["五千二附近"]),
        ]
        for sentence, expected in cases:
            with self.subTest(sentence=sentence):
                self.assertEqual(number_hotspots.find_number_strings(sentence), expected)

    def test_collect_and_write_csv(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            (root / "video-a.txt").write_text(
                "[00:03] 股價來到128元，成交量3,000張\n"
                "[01:05] 漲幅是5%\n",
                encoding="utf-8",
            )
            (root / "video-a.逐字稿.txt").write_text("假文字一百元\n", encoding="utf-8")

            self.assertEqual(number_hotspots.main([str(root)]), 0)
            with (root / "number-hotspots.csv").open(encoding="utf-8", newline="") as handle:
                rows = list(csv.DictReader(handle))
            self.assertEqual(len(rows), 3)
            self.assertEqual(rows[0], {
                "video_id": "video-a",
                "timestamp": "00:03",
                "sentence": "股價來到128元，成交量3,000張",
                "number_string": "128元",
            })
            self.assertEqual(rows[1]["number_string"], "3,000張")
            self.assertEqual(rows[2]["timestamp"], "01:05")

    def test_zero_hits_is_fail_only_and_writes_header(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            (root / "video-b.txt").write_text("[00:01] 今天只談方向\n", encoding="utf-8")
            stderr = io.StringIO()
            with contextlib.redirect_stderr(stderr):
                result = number_hotspots.main([str(root)])
            self.assertEqual(result, 1)
            self.assertIn("FAIL", stderr.getvalue())
            self.assertEqual(
                (root / "number-hotspots.csv").read_text(encoding="utf-8").strip(),
                "video_id,timestamp,sentence,number_string",
            )


if __name__ == "__main__":
    unittest.main()
