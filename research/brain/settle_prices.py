"""Replaceable daily price/flow source for the settlement engine."""

from pathlib import Path
import sys

from settle_rules import number


RELAY = Path(__file__).resolve().parent.parent / "relay"
sys.path.insert(0, str(RELAY))
from relaylib.common import RelayError  # noqa: E402
from relaylib.prices import FinMindPrices  # noqa: E402


class Unavailable(Exception):
    """A source could not supply evidence for a request."""


class LocalPrices:
    """Use a document with one evidence series per (kind, code)."""

    def __init__(self, document):
        self.series = {}
        for item in document["series"]:
            key = item["kind"], item["code"]
            if key in self.series:
                raise ValueError("duplicate_local_price_series")
            self.series[key] = item

    def read(self, kind, code, start, end):
        item = self.series.get((kind, code))
        if item is None:
            raise Unavailable("local_series_unavailable")
        return item["source"], {day: row for day, row in item["rows"].items() if start <= day <= end}


DATASETS = {
    "adjusted": ("TaiwanStockPriceAdj", ("open", "close")),
    "raw": ("TaiwanStockPrice", ("open", "close")),
    "index_price": ("TaiwanStockPrice", ("close",)),
    "index_total": ("TaiwanStockTotalReturnIndex", ("price",)),
    "flows": ("TaiwanStockInstitutionalInvestorsBuySell", ()),
}


class PaidPrices:
    def __init__(self, env_file=None, client=None):
        self.client = client
        self.env_file = env_file

    def read(self, kind, code, start, end):
        dataset, columns = DATASETS[kind]
        try:
            if self.client is None:
                self.client = FinMindPrices(env_file=self.env_file)
            raw = self.client.dataset_rows(dataset, code, start, end)
        except RelayError as error:
            if error.code not in ("finmind_maintenance", "price_source_unavailable"):
                raise
            raise Unavailable(error.code) from None
        rows = {}
        for row in raw:
            if not isinstance(row, dict) or str(row.get("stock_id")) != code:
                raise Unavailable("provider_identity_mismatch")
            day = row.get("date")
            if not isinstance(day, str) or not (start <= day <= end):
                raise Unavailable("provider_date_mismatch")
            if kind == "flows":
                name = {"Foreign_Investor": "foreign_lots", "Investment_Trust": "trust_lots"}.get(row.get("name"))
                if name is not None:
                    values = rows.setdefault(day, {})
                    if name in values:
                        raise Unavailable("provider_duplicate_flow")
                    try:
                        lots = (number(row["buy"]) - number(row["sell"])) / 1000
                    except (KeyError, ValueError, ZeroDivisionError):
                        continue
                    values[name] = str(lots)
                continue
            if day in rows:
                raise Unavailable("provider_duplicate_date")
            values = {}
            for column in columns:
                value = row.get(column)
                try:
                    if number(value) <= 0:
                        continue
                except (ValueError, ZeroDivisionError):
                    continue
                values["close" if column == "price" else column] = str(value)
            rows[day] = values
        return "FinMind/" + dataset + "/" + code, rows
