"""One designated archive peer per zone. Replay never enters the control inbox."""

import logging, os, random
import json
import sqlite3
import time
from .store import db, read, ZONES


def observer(zone):
    return ZONES[(ZONES.index(zone) + 1) % len(ZONES)]


def cursor(c, device, epoch):
    return c.execute(
        "select coalesce(max(tick),0) from archive where device=? and boot=?",
        (device, epoch),
    ).fetchone()[0]


def quota(ms):
    return 32 if ms < 800 else 8 if ms < 1500 else 2


def transfer(zone):
    # A fresh signed packet accepted by the receiving worker opens the archive window.
    # Both reads finish before the destination write, avoiding cross-zone lock cycles.
    now = time.time()
    dest = observer(zone)
    batch = []
    with db(zone) as src, db(dest) as dst:
        s = read(src)
        boot = s["epoch"]
        peer = read(dst)
        if s["radio"]["partition"] or peer["radio"]["partition"] or peer["paused"]:
            return 0
        for i, d in s["devices"].items():
            if not d.get("connected") or d.get("muteUntil"):
                continue
            rx = dst.execute(
                "select tick,ts,ms,sent from arrivals where device=? and boot=? order by id desc limit 1",
                (i, boot),
            ).fetchone()
            if not rx or now - rx[1] > 5 or rx[3] < d.get("restored", 0):
                continue
            # Reduce work under live latency pressure. Each source gets its own quota.
            limit = quota(rx[2])
            rows = src.execute(
                "select tick,ts,value,valid,output from journal where device=? and tick>? and tick<=? order by tick limit ?",
                (i, cursor(dst, i, boot), rx[0], limit),
            ).fetchall()
            if rows:
                batch.append((i, rows, d.get("brain", {}).get("active") or "Primary"))
    if os.getenv("CIVIC_VELXIO") == "1":
        from .gateway import forward
        from .store import encode

        count = 0
        for i, rows, channel in batch:
            # Leave room for live traffic. Only the returned, decoded records advance the cursor.
            rows = rows[: min(10, max(1, s["radio"]["bandwidth"] // 88))]
            stamp = time.time()
            trace = boot + "-" + i + "-archive-" + str(rows[-1][0])
            packet = dict(origin=i, id=trace)
            if random.random() * 100 < max(s["radio"]["loss"], peer["radio"]["loss"]):
                receipt = dict(ok=False, attempts=[], gateway=None, reason="Link loss")
            else:
                receipt = forward(zone, packet, channel, [list(row) for row in rows])
            returned = receipt.pop("rows", [])
            receipt.pop("packet", None)
            receipt.pop("frame", None)
            with db(zone) as check:
                current = read(check)
                device = current["devices"].get(i, {})
                if (
                    current["epoch"] != boot
                    or not device.get("connected")
                    or device.get("muteUntil")
                    or current["radio"]["partition"]
                ):
                    continue
            with db(dest) as target:
                state = read(target)
                if (
                    state["radio"]["partition"]
                    or state["paused"]
                    or state["epoch"] != peer["epoch"]
                ):
                    continue
                if receipt["ok"]:
                    target.executemany(
                        "insert or ignore into archive values(?,?,?,?,?,?,?)",
                        ((i, boot, *row) for row in returned),
                    )
                    count += len(returned)
                target.execute(
                    "delete from archive where (device,boot,tick) in (select device,boot,tick from archive where ts<? order by ts limit 100)",
                    (now - 7 * 86400,),
                )
            with db(zone) as source:
                summary = dict(
                    receipt,
                    sent=stamp,
                    at=time.time(),
                    dest=dest,
                    count=len(returned),
                    first=rows[0][0],
                    last=rows[-1][0],
                )
                source.execute(
                    "insert or replace into journeys values(?,?,?,?)",
                    (trace, i + "@archive", stamp, encode(summary)),
                )
        return count
    batch = [(i, boot, *r) for i, rows, _ in batch for r in rows]
    with db(dest) as c:
        c.execute("pragma busy_timeout=20")
        c.executemany("insert or ignore into archive values(?,?,?,?,?,?,?)", batch)
        c.execute(
            "delete from archive where (device,boot,tick) in (select device,boot,tick from archive where ts<? order by ts limit 100)",
            (now - 7 * 86400,),
        )
    return len(batch)


def archive_loop():
    while True:
        for zone in ZONES:
            try:
                transfer(zone)
            except sqlite3.OperationalError:
                logging.warning("Archive deferred for %s", zone, exc_info=True)
        time.sleep(0.5)


def metrics(zone):
    now = time.time()
    dest = observer(zone)
    rows = []
    with db(zone) as src, db(dest) as dst:
        src.execute("begin")
        dst.execute("begin")
        s = read(src)
        boot = s["epoch"]
        changes = {}
        for device, ts, raw in src.execute(
            "select device,ts,data from log where type='Fault' and ts>=? order by id desc limit 100",
            (now - 150,),
        ):
            event = json.loads(raw)
            changes.setdefault(device, []).append(
                dict(time=ts, name=event["name"], enabled=event["enabled"])
            )
        for i, d in s["devices"].items():
            arrivals = dst.execute(
                "select ts,ms,sent,tick from arrivals where device=? and boot=? order by id desc limit 360",
                (i, boot),
            ).fetchall()[::-1]
            samples = [p[:3] for p in arrivals]
            receipts = {p[3]: p[1] for p in arrivals}
            packets = [
                dict(
                    tick=t,
                    sent=sent,
                    seq=seq,
                    output=v,
                    alert=a,
                    valid=ok,
                    available=power,
                    warning=w,
                    ms=receipts.get(t),
                )
                for t, sent, seq, v, a, ok, power, w in src.execute(
                    "select tick,sent,seq,output,alert,valid,available,warning from dispatches where device=? and boot=? and sent>=? order by sent desc",
                    (i, boot, now - 150),
                )
            ]
            saved = cursor(dst, i, boot)
            pending = src.execute(
                "select tick,ts,value,valid,output from journal where device=? and tick>? order by tick limit 12",
                (i, saved),
            ).fetchall()
            copied = dst.execute(
                "select tick,ts,value,valid,output from archive where device=? and boot=? order by tick desc limit 12",
                (i, boot),
            ).fetchall()
            waiting = src.execute(
                "select count(*) from journal where device=? and tick>?", (i, saved)
            ).fetchone()[0]
            start = d.get("mutedAt")
            end = d.get("muteUntil") or d.get("restored")
            if end and now - end > 150 and not d.get("muteUntil"):
                start = end = None
            first = None
            if end and now >= end:
                first = dst.execute(
                    "select min(ts) from arrivals where device=? and boot=? and sent>=?",
                    (i, boot, end),
                ).fetchone()[0]
            rows.append(
                dict(
                    id=i,
                    name=d["manifest"]["name"],
                    samples=samples,
                    packets=packets,
                    pending=pending,
                    copied=copied,
                    batch=min(
                        quota(samples[-1][1]),
                        min(10, max(1, s["radio"]["bandwidth"] // 88))
                        if os.getenv("CIVIC_VELXIO") == "1"
                        else 32,
                    )
                    if samples
                    and now - samples[-1][0] <= 5
                    and d.get("connected")
                    and not d.get("muteUntil")
                    and samples[-1][2] >= d.get("restored", 0)
                    else 0,
                    archived=dst.execute(
                        "select count(*) from archive where device=? and boot=? and ts>=?",
                        (i, boot, now - 150),
                    ).fetchone()[0],
                    changes=changes.get(i, []),
                    waiting=waiting,
                    saved=saved,
                    start=start,
                    end=end,
                    muted=bool(d.get("muteUntil")),
                    reconnect=round((first - end) * 1000) if first else None,
                )
            )
    if os.getenv("CIVIC_VELXIO") == "1":
        from .journey import report

        with db(zone) as c:
            routes = report(c, zone, [r["id"] for r in rows], 32)["devices"]
        for row in rows:
            row["route"] = routes[row["id"]]
    return dict(now=now, observer=dest, rows=rows)
