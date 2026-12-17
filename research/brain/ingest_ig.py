"""Record whole published IG posts from a private, offline export."""

from datetime import datetime, timezone
import json
import re

import claims
from ingest_map import checked_path, staging_allowed
from settle_store import private_directory
from settlement_validation import publication_errors
from storage import parse_json


POST = re.compile(r"(EP[0-9]+)-.+-IG內文\.md")
NOTES = re.compile(r"^[ \t]*（不貼）[ \t]*來源(?:[：:]|[ \t]*$)", re.MULTILINE)
# Exclude identifiers, date/decimal fragments and common quantities.
CODE = re.compile(r"(?<![A-Za-z0-9_])(?<![0-9][.:/-])[0-9]{4,6}"
                  r"(?![A-Za-z0-9_]|[.:/-][0-9]|[ \t]*(?:年|月|日|元|萬|億|張|股(?!價)|點|人|%|％))")


def publications(path):
    path = checked_path(path)
    claims.require(path.is_file(), "invalid_manifest")
    records = parse_json(path.read_bytes())
    if isinstance(records, dict):
        records = [records]
    claims.require(isinstance(records, list), "invalid_manifest")
    entries = {}
    for record in records:
        claims.require(isinstance(record, dict), "invalid_record")
        name = record.get("file")
        claims.require(isinstance(name, str) and POST.fullmatch(name) and "/" not in name
                       and name not in entries, "invalid_filename")
        value, proof = record.get("published_at"), record.get("proof")
        stamp = {"value": value, "proof": proof}
        claims.require(not publication_errors(stamp), "published_at_unpaired")
        claims.require("published_at" in record and "proof" in record, "invalid_record")
        if value is not None:
            claims.require(claims.timestamp(value) is not None and isinstance(proof, dict)
                           and proof.get("kind") == "buffer_sent"
                           and isinstance(proof.get("ref"), str) and proof["ref"].strip(),
                           "invalid_publication")
            stamp = claims.time_proof(value, "buffer_sent", proof["ref"])
        entries[name] = stamp
    return entries


def read_posts(args, imported):
    entries = publications(args.published)
    incoming, unpublished = [], []
    for path in sorted(checked_path(args.input_dir).iterdir()):
        match = POST.fullmatch(path.name)
        if not match:
            continue
        stamp = entries.pop(path.name, None)
        if not stamp or stamp["value"] is None:
            unpublished.append(path.name)
            continue
        claims.require(not path.is_symlink() and path.is_file(), "invalid_file")
        raw = path.read_bytes()
        post = raw.decode("utf-8-sig").replace("\r\n", "\n").replace("\r", "\n")
        body = NOTES.split(post, maxsplit=1)[0].rstrip("\n")
        claims.require(body.strip(), "empty_post")
        source = {"kind": "local_file", "path": path.name, "sha256": claims.sha256(raw)}
        row, text = claims.make_claim("ig", source, 1, match[1], None, {}, body.encode(),
                                      claims.time_proof(), stamp, None, {}, imported)
        row["stock_codes"] = list(dict.fromkeys(CODE.findall(body))) or None
        row["dry_run"] = args.allow_dry_run
        incoming.append((row, text))
    claims.require(not entries, "missing_post")
    return incoming, unpublished


def select_rows(incoming, existing):
    # Under .brain.lock, find the last revision of each series within an episode.
    latest = {}
    seen = {}
    for row in existing.values():
        if row["source_kind"] == "ig":
            ref = row["source_ref"]
            latest[ref["path"]] = row["claim_id"]
            seen[row["claim_id"]] = ref["sha256"]
    fresh = []
    for row, text in incoming:
        ref = row["source_ref"]
        identifier = row["claim_id"]
        if identifier in seen:
            claims.require(seen[identifier] == ref["sha256"], "claim_id_collision")
            continue
        seen[identifier] = ref["sha256"]
        if ref["path"] in latest:
            row["supersedes"] = latest[ref["path"]]
        fresh.append((row, text))
    return claims.new_rows(fresh, existing)


def run_ingest(args):
    try:
        if args.allow_dry_run and not staging_allowed(args):
            raise claims.ClaimError("staging_required")
        imported = datetime.now(timezone.utc).isoformat()
        incoming, unpublished = read_posts(args, imported)
        args.data_dir = checked_path(args.data_dir)
        private_directory(args.data_dir)
        sources = [row["source_ref"] for row, _ in incoming]
        receipt = claims.store(args, incoming, sources, imported, select_rows=select_rows,
                               unpublished=unpublished)
        print(json.dumps(receipt, ensure_ascii=False, sort_keys=True))
        return 0
    except (claims.ClaimError, OSError, ValueError, TypeError, KeyError) as exc:
        reason = str(exc) if isinstance(exc, claims.ClaimError) else "invalid_input"
        print(json.dumps({"issues": [{"reason": reason}]}))
        return 3
