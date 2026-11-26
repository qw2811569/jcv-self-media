#!/usr/bin/env python3
"""Read saved Moli captures locally; never fetch or change a source."""
import argparse
import base64
import json
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urljoin


class Page(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts = []
        self.links = []
        self.skip = 0
        self.anchor = None

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag in {"script", "style", "noscript"}:
            self.skip += 1
        if tag == "a":
            self.anchor = [attrs.get("href", ""), []]

    def handle_endtag(self, tag):
        if tag in {"script", "style", "noscript"}:
            self.skip = max(0, self.skip - 1)
        if tag == "a" and self.anchor:
            self.links.append((self.anchor[0], " ".join(self.anchor[1])))
            self.anchor = None

    def handle_data(self, value):
        if not self.skip:
            value = " ".join(value.split())
            if value:
                self.parts.append(value)
                if self.anchor:
                    self.anchor[1].append(value)


def read_capture(path):
    capture = json.loads(Path(path).read_bytes())
    if capture.get("body_base64"):
        raw = base64.b64decode(capture["body_base64"], validate=True)
        if raw.startswith(b"%PDF"):
            return capture, None, []
        value = raw.decode("utf-8", errors="replace")
    else:
        value = capture.get("html") or ""
    page = Page()
    page.feed(value)
    return capture, "\n".join(page.parts), [(urljoin(capture["final_url"], href), label) for href, label in page.links]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("paths", nargs="+")
    parser.add_argument("--terms", default="")
    parser.add_argument("--links", action="store_true")
    parser.add_argument("--limit", type=int, default=6000)
    args = parser.parse_args()
    terms = [term.casefold() for term in args.terms.split(",") if term]
    for path in args.paths:
        capture, text, links = read_capture(path)
        print(json.dumps({"file": path, "url": capture.get("final_url"), "status": capture.get("status"), "title": capture.get("title")}, ensure_ascii=False))
        if text is None:
            print("PDF: inspect the preserved binary with a PDF extractor")
            continue
        lines = text.splitlines()
        if terms:
            positions = {j for i, line in enumerate(lines) if any(term in line.casefold() for term in terms) for j in range(max(0, i-1), min(len(lines), i+3))}
            lines = [lines[i] for i in sorted(positions)]
        print("\n".join(lines)[:args.limit])
        if args.links:
            for url, label in links:
                if not terms or any(term in (label+" "+url).casefold() for term in terms):
                    print(json.dumps({"label": label, "url": url}, ensure_ascii=False))


if __name__ == "__main__":
    main()
