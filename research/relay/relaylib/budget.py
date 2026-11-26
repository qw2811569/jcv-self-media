"""每日呼叫上限與「額度用完今天就停叫」。先記帳再呼叫，所以當掉的那次也算；帳壞了就不准叫。"""

from __future__ import annotations

from . import jsjson
from .common import RelayError, locked, safe_dir, write_atomic


class Budget:
    def __init__(self, state_dir, date, per_adapter, total):
        self.dir = safe_dir(safe_dir(state_dir) / "budget")
        self.date, self.per_adapter, self.total = date, int(per_adapter), int(total)
        self.path = self.dir / (date + ".json")

    def _read(self):
        if not self.path.exists():
            return {"date": self.date, "calls": {}, "cooldown": {}}
        try:
            data = jsjson.loads(self.path.read_bytes())
            calls, cooldown = data["calls"], data["cooldown"]
            good = (data["date"] == self.date and isinstance(cooldown, dict) and isinstance(calls, dict)
                    and all(type(v) is int and v >= 0 for v in calls.values()))
        except (RelayError, KeyError, TypeError, OSError):
            good = False
        if not good:
            raise RelayError("budget_state_corrupt")
        return data

    def reserve(self, name):
        """記一次呼叫；不准叫就回固定代碼，准就回 None。"""
        with locked(self.dir, "budget"):
            try:
                data = self._read()
            except RelayError as error:
                return error.code
            if name in data["cooldown"]:
                return "cooldown_" + data["cooldown"][name]
            if data["calls"].get(name, 0) >= self.per_adapter:
                return "daily_cap_adapter"
            if sum(data["calls"].values()) >= self.total:
                return "daily_cap_total"
            data["calls"][name] = data["calls"].get(name, 0) + 1
            write_atomic(self.path, jsjson.pretty(data))
            return None

    def cooldown(self, name, reason):
        """額度用完／沒登入：今天不再叫這一家。"""
        with locked(self.dir, "budget"):
            try:
                data = self._read()
            except RelayError:
                return
            data["cooldown"][name] = reason
            write_atomic(self.path, jsjson.pretty(data))

    def snapshot(self):
        with locked(self.dir, "budget"):
            return self._read()
