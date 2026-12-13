"""Bounded packet evidence, joined with receiver results only when read."""

import json
import time
from .store import db, encode, ZONES
from .gateway import disabled, available


def begin(c, p, channel):
    row = dict(
        id=p["id"],
        seq=p["seq"],
        device=p["origin"],
        channel=channel,
        sent=p["ts"] / 1000,
        priority=p["priority"],
        tick=p["payload"]["at"],
        status="Queued",
        peers={},
        attempts=[],
    )
    c.execute(
        "insert or replace into journeys values(?,?,?,?)",
        (row["id"], row["device"], row["sent"], encode(row)),
    )


def update(c, trace, dest=None, status=None, **fields):
    item = c.execute("select data from journeys where id=?", (trace,)).fetchone()
    if not item:
        return
    row = json.loads(item[0])
    if dest:
        peer = row["peers"].setdefault(dest, dict(events=[]))
        peer["events"].append(dict(at=time.time(), status=status))
        peer.update(status=status, at=time.time())
    elif status:
        row["status"] = status
    row.update(fields)
    c.execute("update journeys set data=? where id=?", (encode(row), trace))


def report(c, z, devices, limit):
    home = "G" + z[1]
    fault = disabled(home)
    down = fault or available(home) is False
    results = {}
    live = {}
    for i in devices:
        rows = [
            json.loads(r[0])
            for r in c.execute(
                "select data from journeys where device=? order by ts desc limit ?",
                (i, limit),
            )
        ]
        history = c.execute(
            "select data from journeys where device=? order by ts desc limit 1",
            (i + "@archive",),
        ).fetchone()
        results[i] = dict(
            home=home,
            failed=down,
            injected=fault,
            packets=rows,
            archive=json.loads(history[0]) if history else None,
        )
        live.update({r["id"]: r for r in rows})
    if live:
        params = ",".join("?" for _ in live)
        for dest in ZONES:
            if dest == z:
                continue
            with db(dest) as peer:
                for trace, ts, status in peer.execute(
                    f"select id,ts,status from outcomes where id in ({params})",
                    tuple(live),
                ):
                    row = live[trace]
                    result = row["peers"].setdefault(dest, dict(events=[]))
                    result.update(
                        status=status, at=ts, ms=round((ts - row["sent"]) * 1000)
                    )
    return dict(home=home, failed=down, injected=fault, devices=results)
