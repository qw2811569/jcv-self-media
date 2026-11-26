#!/usr/bin/env python3
"""Readers for the preserved public evidence; no network and no source writes."""
import gzip
import hashlib
import json
from pathlib import Path

from inspect_sources import Page

HERE = Path(__file__).resolve().parent


def sha(data):
    return hashlib.sha256(data).hexdigest()


def read_bytes(entry):
    path = (HERE / entry["path"]).resolve()
    if not path.is_relative_to(HERE / "evidence"):
        raise ValueError("evidence path escapes task")
    archive = path.read_bytes()
    if sha(archive) != entry["archiveSha256"]:
        raise ValueError("archive hash mismatch: " + entry["id"])
    body = gzip.decompress(archive) if path.suffix == ".gz" else archive
    if sha(body) != entry["sha256"] or len(body) != entry["bytes"]:
        raise ValueError("original evidence hash/size mismatch: " + entry["id"])
    return body


def text_from_body(body, kind):
    if kind == "pdf":
        raise ValueError("use the separately bound PDF text extraction")
    text = body.decode("utf-8")
    if kind == "rendered-html":
        page = Page()
        page.feed(text)
        return "\n".join(page.parts)
    return text


def source_text(entry):
    body = read_bytes(entry)
    if entry["kind"] == "pdf":
        extraction = entry["textExtraction"]
        if extraction["sourceSha256"] != entry["sha256"]:
            raise ValueError("PDF/text source binding mismatch")
        return read_bytes({**extraction, "id": entry["id"] + "-text"}).decode("utf-8")
    return text_from_body(body, entry["kind"])


def source_json(entry):
    return json.loads(source_text(entry))
