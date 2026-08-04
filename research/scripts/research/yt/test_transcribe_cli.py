#!/usr/bin/env python3
import contextlib
import io
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

import transcribe


class FakeWhisperModel:
    init_args = None
    transcribe_args = None

    def __init__(self, *args, **kwargs):
        type(self).init_args = (args, kwargs)

    def transcribe(self, *args, **kwargs):
        type(self).transcribe_args = (args, kwargs)
        segments = [
            SimpleNamespace(start=1.25, end=3.5, text=" 第一段 "),
            SimpleNamespace(start=65.0, end=66.125, text="第二段"),
        ]
        info = SimpleNamespace(language="zh", language_probability=0.99, duration=70.0)
        return iter(segments), info


class FakeOpenCC:
    config = None

    def __init__(self, config):
        type(self).config = config

    def convert(self, text):
        return text


class TranscribeCliTest(unittest.TestCase):
    def test_default_prompt_is_neutral(self):
        prompt = transcribe.load_prompt(None)
        for forbidden in ("奎叔", "生哥", "韭菜之聲"):
            self.assertNotIn(forbidden, prompt)
        self.assertIn("台股加權指數", prompt)
        self.assertIn("三大法人", prompt)
        self.assertIn("籌碼", prompt)

    def test_empty_prompt_file_falls_back_to_default(self):
        with tempfile.TemporaryDirectory() as temp:
            empty = Path(temp) / "empty.txt"
            empty.write_text("   \n", encoding="utf-8")
            stderr = io.StringIO()
            with contextlib.redirect_stderr(stderr):
                prompt = transcribe.load_prompt(str(empty))
            self.assertEqual(prompt, transcribe.DEFAULT_PROMPT)
            self.assertIn("WARN", stderr.getvalue())

    def test_bom_prompt_file_strips_feff(self):
        with tempfile.TemporaryDirectory() as temp:
            bom = Path(temp) / "bom.txt"
            bom.write_bytes(b"\xef\xbb\xbf" + "客製提示".encode("utf-8"))
            prompt = transcribe.load_prompt(str(bom))
            self.assertEqual(prompt, "客製提示")
            self.assertNotIn("﻿", prompt)

    def test_prompt_file_and_out_dir(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            audio = root / "input" / "fixture.mp3"
            audio.parent.mkdir()
            audio.write_bytes(b"fixture")
            prompt_file = root / "prompt.txt"
            prompt_file.write_text("客製提示\n", encoding="utf-8")
            output = root / "nested" / "output"

            stderr = io.StringIO()
            with contextlib.redirect_stderr(stderr):
                result = transcribe.main(
                    [
                        str(audio),
                        "fixture-model",
                        "--prompt-file",
                        str(prompt_file),
                        "--out-dir",
                        str(output),
                    ],
                    model_class=FakeWhisperModel,
                    opencc_class=FakeOpenCC,
                )

            self.assertEqual(result, 0)
            self.assertEqual(FakeWhisperModel.init_args, (
                ("fixture-model",), {"device": "cpu", "compute_type": "int8"}
            ))
            call_args, call_kwargs = FakeWhisperModel.transcribe_args
            self.assertEqual(call_args, (str(audio),))
            self.assertEqual(call_kwargs, {
                "language": "zh",
                "beam_size": 5,
                "vad_filter": True,
                "initial_prompt": "客製提示",
            })
            self.assertEqual(FakeOpenCC.config, "s2twp")
            self.assertEqual(
                (output / "fixture.txt").read_text(encoding="utf-8"),
                "[00:01] 第一段\n[01:05] 第二段\n",
            )
            self.assertEqual(
                (output / "fixture.srt").read_text(encoding="utf-8"),
                "1\n00:00:01,250 --> 00:00:03,500\n第一段\n\n"
                "2\n00:01:05,000 --> 00:01:06,125\n第二段\n",
            )
            self.assertEqual(
                (output / "fixture.逐字稿.txt").read_text(encoding="utf-8"),
                "第一段\n第二段\n",
            )
            self.assertIn("loading model fixture-model", stderr.getvalue())
            self.assertIn("[01:05] 第二段", stderr.getvalue())

    def test_default_out_dir_is_audio_directory(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            audio = root / "fixture.wav"
            audio.write_bytes(b"fixture")
            with contextlib.redirect_stderr(io.StringIO()):
                transcribe.main(
                    [str(audio)],
                    model_class=FakeWhisperModel,
                    opencc_class=FakeOpenCC,
                )
            self.assertTrue((root / "fixture.txt").is_file())
            self.assertTrue((root / "fixture.srt").is_file())
            self.assertTrue((root / "fixture.逐字稿.txt").is_file())

    def test_part_suffix_is_preserved_in_output_basename(self):
        txt, srt, plain = transcribe.output_paths("/audio/video-id.part2.mp3", "/output")
        self.assertEqual(txt, Path("/output/video-id.part2.txt"))
        self.assertEqual(srt, Path("/output/video-id.part2.srt"))
        self.assertEqual(plain, Path("/output/video-id.part2.逐字稿.txt"))


if __name__ == "__main__":
    unittest.main()
