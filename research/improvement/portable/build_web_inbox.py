#!/usr/bin/env python3
"""離線重建 RS-57 候選文字附件，只打包明列的程式及已發布的投影原件。"""

import argparse
import base64
import textwrap

import build
import web_handoff as web


OUT = build.ROOT / web.RELEASE.parent.parent / "web-inbox" / (web.CANDIDATE + ".txt")
# 已交付的 RS-57 附件包含當時的 builder；重建不可混入後續版本的工作樹。
SOURCE_COMMIT = "0fe5992aec2c1cdbcf13b84f0c64fc4d7dcf5bf8"
MODULES = (
    "build.py", "intake.py", "legacy-sources.json", "pilot.py",
    "pilot_autorun.py", "pilot_projection.py", "web_handoff.py",
)


def assemble(root=build.ROOT):
    web.load_release(root)
    paths = [build.PREFIX + name for name in MODULES]
    paths += [(web.RELEASE / name).as_posix() for name in ("package.zip", "release-receipt.json")]
    package = build.archive({path: build.read_source(root, SOURCE_COMMIT, path) for path in paths})
    return ("\n".join(textwrap.wrap(base64.b64encode(package).decode("ascii"), 76)) + "\n").encode("ascii")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="核對已交付的候選文字附件")
    args = parser.parse_args()
    raw = assemble()
    if args.check:
        if OUT.read_bytes() != raw:
            parser.exit(2, "候選文字附件和原始檔重建結果不符\n")
    else:
        OUT.write_bytes(raw)
    print(f"{OUT.name} SHA-256 {build.sha(raw)}")


if __name__ == "__main__":
    main()
