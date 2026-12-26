"""Release times and trading sessions, in Taipei local time."""
import calendar
import datetime as dt

from ..common import RelayError, TAIPEI, is_iso_date


def day(value):
    try:
        result = dt.date.fromisoformat(value)
        if result.isoformat() == value:
            return result
    except (TypeError, ValueError):
        pass
    raise RelayError("invalid_date")


def resolve_as_of(value, now):
    if is_iso_date(value):
        current = now.astimezone(TAIPEI).replace(microsecond=0)
        if value == current.date().isoformat():
            return current.isoformat()
    return value


def cutoff(value):
    if isinstance(value, str) and len(value) == 10:
        return dt.datetime.combine(day(value), dt.time(23, 59, 59), TAIPEI)
    try:
        timestamp = dt.datetime.fromisoformat(value)
        if timestamp.tzinfo is not None:
            return timestamp.astimezone(TAIPEI)
    except (TypeError, ValueError, OverflowError):
        pass
    raise RelayError("invalid_as_of")


def available_at(dataset, date, announced=None, *, market=None, sessions=()):
    when = day(date)
    if dataset in ("price", "price_adj", "index_tr", "industry_index"):
        time = dt.time(17, 30)
    elif dataset == "inst":
        time = dt.time(20)
    elif dataset == "foreign_hold":
        time = dt.time(21)
    elif dataset == "valuation":
        time = dt.time(18)
    elif dataset == "sbl":
        time = dt.time(22, 30)
    elif dataset in ("margin", "daytrade"):
        time = dt.time(21, 30)
        if dataset == "daytrade" and market == "tpex":
            following = [d for d in sessions if d > date]
            if len(following) < 2:
                return None
            when = day(following[1])
    elif dataset == "tdcc":
        when += dt.timedelta(days=1)
        time = dt.time(12)
    elif dataset in ("revenue", "fin_q"):
        time = dt.time(23, 59)
        if announced:
            when = day(announced)
        elif dataset == "revenue":
            when = (when.replace(day=28) + dt.timedelta(days=4)).replace(day=10)
        else:
            month, nth = {3: (5, 15), 6: (8, 14), 9: (11, 14), 12: (3, 31)}[when.month]
            when = dt.date(when.year + (when.month == 12), month, nth)
    else:
        raise RelayError("unknown_market_dataset")
    return dt.datetime.combine(when, time, TAIPEI).isoformat()


def dates(start, end):
    first, last = day(start), day(end)
    for offset in range((last - first).days + 1):
        yield (first + dt.timedelta(days=offset)).isoformat()


def periods(dataset, start, end, sessions, as_of, market=None):
    if dataset == "tdcc":
        # TDCC uses the last trading day of a week, including short weeks.
        groups = {}
        for session in sessions:
            groups[day(session).isocalendar()[:2]] = session
        candidates = groups.values()
    elif dataset in ("revenue", "fin_q"):
        candidates = []
        for value in dates(start, end):
            d = day(value)
            if dataset == "revenue" and d.day == 1:
                candidates.append(value)
            if dataset == "fin_q" and d.month % 3 == 0 and d.day == calendar.monthrange(d.year, d.month)[1]:
                candidates.append(value)
    else:
        candidates = sessions
    result = []
    for date in candidates:
        release = available_at(dataset, date, market=market, sessions=sessions)
        if start <= date <= end and release and cutoff(release) <= as_of:
            result.append(date)
    return result


def sessions(store, start, end, *, as_of):
    return [row["date"] for row in store.rows("index_tr", "TAIEX_TR", start, end, as_of=as_of)]
