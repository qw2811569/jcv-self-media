"""P4 產業地圖的唯讀快照：只用 `git show <commit>:<path>` 讀，不碰 P4 工作樹、不 fetch、不寫。"""

from __future__ import annotations

from pathlib import Path
import subprocess

from . import jsjson
from .common import RelayError, sha256

AREA = Path(__file__).resolve().parents[1]
PIN_PATH = AREA / "pins" / "p4-map.json"
REPO = AREA.parents[1]
POOL = "research/docs/imap/rotation/pools/candidates.json"
JUDGMENT = "lecture/新手投資講座/industry-map/research/judgment/2026-10-09-c.json"
FACTORS = ("轉", "缺", "漲", "財")


def git_show(repo, commit, path):
    try:
        return subprocess.check_output(["git", "-C", str(repo), "show", commit + ":" + path], stderr=subprocess.DEVNULL)
    except (OSError, subprocess.CalledProcessError):
        raise RelayError("p4_read_failed") from None


def make(p4_repo, judgment_path=JUDGMENT, commit="HEAD"):
    try:
        full = subprocess.check_output(["git", "-C", str(p4_repo), "rev-parse", commit + "^{commit}"],
                                       stderr=subprocess.DEVNULL).decode().strip()
    except (OSError, subprocess.CalledProcessError):
        raise RelayError("p4_read_failed") from None
    raw = git_show(p4_repo, full, judgment_path)
    judgment = jsjson.loads(raw)
    if judgment.get("schema") != "imap.judgment/v2" or len(judgment.get("directions", [])) != 20:
        raise RelayError("p4_judgment_format")
    pool_raw = (REPO / POOL).read_bytes()
    pool = {d["id"]: [{"code": c["code"], "name": c["name"]} for c in d["candidates"]]
            for d in jsjson.loads(pool_raw)["directions"]}
    directions = []
    for row in judgment["directions"]:
        current = {"factors." + key: {"level": row["factors"][key]["level"],
                                      "gapStatus": row["factors"][key].get("gapStatus"),
                                      "validUntil": row["factors"][key]["validUntil"]} for key in FACTORS}
        current["valuation"] = {"method": row["valuation"]["method"], "comparable": row["valuation"]["comparable"],
                                "validUntil": row["valuation"]["validUntil"]}
        current["catalyst"] = {key: row["catalyst"][key] for key in ("event", "dated", "profitLink", "validUntil")}
        directions.append({"id": row["id"], "direction": row["direction"], "representative": row["representative"],
                           "members": row["members"], "pool": pool.get(row["id"], []), "current": current})
    return {"schema": "relay-p4-map-pin/v1", "p4_repository": "qw2811569/jcv-courses", "p4_commit": full,
            "judgment": {"path": judgment_path, "sha256": sha256(raw), "bytes": len(raw),
                         "bundleId": judgment["bundleId"], "rubricVersion": judgment["rubricVersion"]},
            "pool": {"path": POOL, "sha256": sha256(pool_raw)},
            "directions": directions}


def load(path=PIN_PATH):
    pin = jsjson.loads(Path(path).read_bytes())
    if pin.get("schema") != "relay-p4-map-pin/v1" or len({d["id"] for d in pin["directions"]}) != 20:
        raise RelayError("p4_pin_format")
    return pin


def codes(pin):
    """{代號: [方向編號]}：代表股、成員與已核准候選池。"""
    out = {}
    for d in pin["directions"]:
        for code in [d["representative"]["code"], *d["members"], *[c["code"] for c in d["pool"]]]:
            out.setdefault(code, [])
            if d["id"] not in out[code]:
                out[code].append(d["id"])
    return out
