#!/usr/bin/env python3
"""Read historical EPS and official market multiples without assigning a fair multiple."""

from decimal import Decimal
import gzip
from html.parser import HTMLParser
import sys

from build import BASE, FINANCIAL, HERE, ROOT, dump, load, need, sha, source_for

RS32 = ROOT / "research/docs/imap/2027-renewal/rs32"
sys.path.insert(0, str(RS32))
from verify_probe import Report  # noqa: E402

DAY = "2026-11-20"
DISPLAY_DATE = {"TWSE": "115年11月20日", "TPEx": "115/11/20"}
MARKET_SOURCE = {"TWSE": "market-twse-pe", "TPEx": "market-tpex-pe"}


class MarketTable(HTMLParser):
    def __init__(self):
        super().__init__()
        self.rows = []
        self.row = None
        self.text = None

    def handle_starttag(self, tag, attrs):
        if tag == "tr":
            self.row = []
        elif tag == "td" and self.row is not None:
            self.text = []

    def handle_data(self, text):
        if self.text is not None:
            self.text.append(text)

    def handle_endtag(self, tag):
        if tag == "td" and self.text is not None:
            self.row.append("".join(self.text).strip())
            self.text = None
        elif tag == "tr" and self.row is not None:
            self.rows.append(self.row)
            self.row = None


def bytes_for(source):
    path = ROOT / source["rawRef"]["path"]
    stored = path.read_bytes()
    need(sha(stored) == source["rawRef"]["sha256"], "archive hash changed")
    body = gzip.decompress(stored) if path.suffix == ".gz" else stored
    need(sha(body) == source["originalSha256"], "original hash changed")
    return body


def market_rows(market, source):
    html = bytes_for(source).decode()
    need(DISPLAY_DATE[market] in html and "本益比" in html and "股價淨值比" in html, "wrong market report")
    parser = MarketTable()
    parser.feed(html)
    rows = [row for row in parser.rows if len(row) == (8 if market == "TWSE" else 7)
            and row[0].isascii() and len(row[0]) == 4 and row[0].isdecimal()]
    by_code = {row[0]: row for row in rows}
    need(len(by_code) == len(rows) and bool(rows), "unreadable market rows")
    return by_code


def reported_eps(evidence, code):
    source = evidence["sources"][0]
    parser = Report()
    parser.feed(bytes_for(source).decode())
    tags = {
        "basic": "ifrs-full:BasicEarningsLossPerShare",
        "diluted": "ifrs-full:DilutedEarningsLossPerShare",
    }
    result = []
    for period, start in (("2026Q3", "2026-07-01"), ("2026-01-01/2026-09-30", "2026-01-01")):
        contexts = {key for key, value in parser.contexts.items() if value == [code, start, "2026-09-30"]}
        for name, concept in tags.items():
            matches = [fact for fact in parser.facts if fact["attributes"].get("name") == concept
                       and fact["attributes"].get("contextref") in contexts]
            if len(matches) != 1:
                continue
            fact = matches[0]
            attrs = fact["attributes"]
            unit = attrs.get("unitref")
            expected = dict(measures=[], numerator=["iso4217:TWD"], denominator=["xbrli:shares"])
            need(parser.units.get(unit) == expected and attrs.get("format") == "ixt:numdotdecimal"
                 and attrs.get("sign", "") in ("", "-"), f"unverified EPS representation: {code}")
            value = Decimal(fact["displayValue"].replace(",", "")) * Decimal(10) ** int(attrs.get("scale", "0"))
            if attrs.get("sign") == "-":
                value = -value
            selector = f'ix:nonfraction[name="{concept}"][contextref="{attrs["contextref"]}"]'
            result.append(dict(metric=name, dataPeriod=period, value=format(value, "f"),
                               unit="TWD/share", sourceId=source["id"], locator=selector))
    need(any(row["metric"] == "basic" and row["dataPeriod"] == "2026Q3" and row["value"] == evidence["value"]
             for row in result), f"Q3 actual EPS drift: {code}")
    return source, result


def build():
    registry = {row["id"]: row for row in load(HERE / "sources.json")["sources"]}
    evidence = {(row["directionId"], row["candidateCode"]): row for row in load(BASE / "field-evidence.json")["entries"]
                if row["field"] == "/financial/2026Q3/eps" and row["candidateCode"] not in FINANCIAL}
    market = {name: market_rows(name, registry[source]) for name, source in MARKET_SOURCE.items()}
    rows = []
    for stock in load(BASE / "research-slices.json")["rows"]:
        code, direction, exchange = stock["candidateCode"], stock["directionId"], stock["market"]
        if code in FINANCIAL:
            continue
        source, eps = reported_eps(evidence[direction, code], code)
        measured = market[exchange].get(code)
        observed = None
        if measured:
            pe, pb = (measured[5], measured[6]) if exchange == "TWSE" else (measured[2], measured[6])
            observed = dict(dataPeriod=DAY, sourceId=MARKET_SOURCE[exchange], row=measured, marketPe=pe, marketPb=pb)
            source_for(registry, dict(id=observed["sourceId"], locator=f"{code} 列", dataPeriod=DAY))
        rows.append(dict(candidateCode=code, directionId=direction, scope=evidence[direction, code]["reportScope"],
                         filingSource=source, reportedEps=eps, observedMarket=observed,
                         sameWindowValuation=None, nextEvidence="核同窗模型 EPS、稀釋及可比倍數。"))
    need(len(rows) == 38, "wrong non-financial population")
    return dict(status="inputs-only", rows=rows)


if __name__ == "__main__":
    data = build()
    dump(HERE / "valuation-context.json", data)
    print(f"Official inputs: EPS stock rows {len(data['rows'])}; "
          f"market stock rows {sum(row['observedMarket'] is not None for row in data['rows'])}")
