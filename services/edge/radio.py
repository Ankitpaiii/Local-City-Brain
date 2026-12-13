from .store import *
from . import journey
from shared.schemas.event import Summary
import hmac, random, itertools, heapq


def sign(pkt, key):
    return hmac.new(bytes.fromhex(key), encode(pkt).encode(), "sha256").hexdigest()[:32]


class TransportAdapter:
    def derive(self, i, auth):
        return hmac.new(bytes.fromhex(auth[i[:2]]), i.encode(), "sha256").hexdigest()

    def publish(self, c, s, i, d, key):
        d["seq"] += 1
        event = dict(
            v=1,
            id=d["trace"],
            origin=i,
            boot=s["epoch"],
            seq=d["seq"],
            type="state",
            ts=int(time.time() * 1000),
            ttl=8,
            priority=int(d["result"]["alert"]),
            payload=d["summary"],
        )
        event["tag"] = sign(event, key)
        raw = encode(event)
        if len(raw.encode()) > 512:
            raise ValueError("Frame too large")
        if (
            c.execute("select count(*) from outbox").fetchone()[0]
            >= s["radio"]["queue"]
        ):
            s["missed"] += 1
            if os.getenv("CIVIC_VELXIO") == "1":
                journey.begin(c, event, d.get("brain", {}).get("active") or "Primary")
                journey.update(c, event["id"], status="Outbox full")
            return
        c.execute("insert into outbox(packet) values(?)", (raw,))
        if os.getenv("CIVIC_VELXIO") == "1":
            journey.begin(c, event, d.get("brain", {}).get("active") or "Primary")

    def accept(self, c, s, raw, auth):
        try:
            pkt = Summary.model_validate_json(raw).model_dump()
            tag = pkt.pop("tag")
            i = pkt["origin"]
            if not hmac.compare_digest(
                tag, sign(pkt, auth[i] if i in auth else self.derive(i, auth))
            ):
                return "Invalid tag"
        except (ValueError, KeyError):
            return "Invalid packet"
        age = time.time() - pkt["ts"] / 1000
        if age > pkt["ttl"] or age < -0.5:
            return "Expired"
        src = pkt["origin"]
        key = src + pkt["boot"]
        last = c.execute("select seq from received where source=?", (key,)).fetchone()
        prev = s["peers"].get(src, {})
        if (last and pkt["seq"] <= last[0]) or pkt["ts"] <= prev.get("sent", 0):
            return "Duplicate"
        c.execute("insert or replace into received values(?,?)", (key, pkt["seq"]))
        s["peers"][src] = dict(
            pkt["payload"], at=s["tick"] - int(age), sent=pkt["ts"], id=pkt["id"]
        )
        c.execute(
            "insert into arrivals(device,boot,tick,sent,ts,ms) values(?,?,?,?,?,?)",
            (
                src,
                pkt["boot"],
                pkt["payload"]["at"],
                pkt["ts"] / 1000,
                time.time(),
                round(age * 1000),
            ),
        )
        s["deliveries"] = (s["deliveries"] + [round(age * 1000)])[-300:]
        if pkt["priority"] or prev.get("alert") != pkt["payload"]["alert"]:
            log(
                c,
                s,
                src,
                "Radio received",
                dict(id=pkt["id"], delay=round(age * 1000), summary=pkt["payload"]),
            )
        return "ACK"


def run():
    bus = None
    if os.environ.get("CIVIC_VELXIO") == "1":
        from .gateway import forward

        bus = forward
    from .recovery import archive_loop
    import threading

    if bus:
        from .gateway import monitor

        threading.Thread(target=monitor, daemon=True).start()
    threading.Thread(target=archive_loop, daemon=True).start()
    cache = {}
    rng = random.Random(51)
    counter = itertools.count()
    pending = []
    free = {z: 0 for z in ZONES}
    stats = {}
    epochs = {}
    # Reuse WAL connections. Avoid grabbing write locks when the relay is idle.
    connections = {
        z: sqlite3.connect(DATA / (z + ".sqlite3"), timeout=8) for z in ZONES
    }
    cfg = {}
    last_report = 0
    cleanup = 0

    def trace(zone, packet, **fields):
        if bus:
            with connections[zone] as conn:
                journey.update(conn, packet["id"], **fields)

    while True:
        now = time.time()
        if bus and now >= cleanup:
            cleanup = now + 60
            for conn in connections.values():
                with conn:
                    for table in ("journeys", "outcomes"):
                        conn.execute(f"delete from {table} where ts<?", (now - 900,))
        report = now - last_report >= 0.45
        if report:
            last_report = now

        for z in ZONES:
            with connections[z] as c:
                queued = c.execute("select 1 from outbox limit 1").fetchone()
                if not queued and not report and not pending:
                    continue
                s = read(c, bool(queued))
                r = cfg[z] = s["radio"]
                if epochs.get(z) != s["epoch"]:
                    initial = z not in epochs
                    epochs[z] = s["epoch"]
                    stats[z] = dict(sent=0, dropped=0, acks=0, retries=0, last=None)
                    if not initial:
                        pending = [q for q in pending if z not in q[2:4]]
                        heapq.heapify(pending)
                    free[z] = now
                # Collapse superseded snapshots while retaining the complete local journal.
                latest = {}
                for n, raw in c.execute(
                    "select id,packet from outbox order by id limit 256"
                ).fetchall():
                    p = json.loads(raw)
                    if bus:
                        journey.update(c, p["id"], status="Superseded")
                    latest[(p["origin"], p["priority"])] = (p, raw)
                    c.execute("delete from outbox where id=?", (n,))
                # Preserve an alarm followed by a clear. A newer alarm supersedes an older clear.
                for p, raw in sorted(
                    latest.values(), key=lambda pair: -pair[0]["priority"]
                ):
                    alert = latest.get((p["origin"], 1))
                    if not p["priority"] and alert and alert[0]["seq"] > p["seq"]:
                        continue
                    if r["partition"] or now - p["ts"] / 1000 > p["ttl"]:
                        stats[z]["dropped"] += 1
                        if bus:
                            journey.update(
                                c,
                                p["id"],
                                status="Isolated" if r["partition"] else "Expired",
                            )
                        continue
                    # One transmission to the gateway, then independent peer deliveries.
                    transmit = len(raw.encode()) / r["bandwidth"]
                    if (
                        max(free[z], now) + transmit + r["latency"] / 1000
                        > p["ts"] / 1000 + p["ttl"]
                    ):
                        stats[z]["dropped"] += 1
                        if bus:
                            journey.update(c, p["id"], status="TTL exceeded")
                        continue
                    if bus:
                        journey.update(
                            c, p["id"], status="Scheduled", scheduled=time.time()
                        )
                    free[z] = max(free[z], now) + transmit
                    for dest in ZONES:
                        if z == dest:
                            continue
                        if sum(q[2] == z for q in pending) >= r["queue"]:
                            stats[z]["dropped"] += 1
                            if bus:
                                journey.update(c, p["id"], dest, "Queue full")
                            continue

                        heapq.heappush(
                            pending,
                            (
                                free[z] + r["latency"] / 1000,
                                next(counter),
                                z,
                                dest,
                                raw,
                                0,
                            ),
                        )
                        stats[z]["sent"] += 1
                        # Count one unique scheduled delivery to the designated observer.
                        if dest == ZONES[(ZONES.index(z) + 1) % len(ZONES)]:
                            v = p["payload"]
                            c.execute(
                                "insert or ignore into dispatches values(?,?,?,?,?,?,?,?,?,?)",
                                (
                                    p["origin"],
                                    p["boot"],
                                    v["at"],
                                    p["ts"] / 1000,
                                    p["seq"],
                                    v["value"],
                                    v["alert"],
                                    v["valid"],
                                    v["available"],
                                    v.get("warning", 0),
                                ),
                            )
                if not report:
                    continue
                c.execute(
                    "insert or replace into monitor values(1,?)",
                    (
                        encode(
                            dict(
                                stats[z],
                                heartbeat=now,
                                queued=sum(q[2] == z for q in pending),
                            )
                        ),
                    ),
                )
        now = time.time()
        while pending and pending[0][0] <= now:
            _, _, z, dest, raw, attempt = heapq.heappop(pending)
            p = json.loads(raw)
            r = cfg[z]
            other = cfg[dest]
            if now - p["ts"] / 1000 > p["ttl"]:
                stats[z]["dropped"] += 1
                trace(z, p, dest=dest, status="Expired")
                continue
            if bus:
                if p["id"] not in cache:
                    if len(cache) >= 256:
                        cache.pop(next(iter(cache)))
                    row = (
                        connections[z]
                        .execute("select data from journeys where id=?", (p["id"],))
                        .fetchone()
                    )
                    channel = json.loads(row[0])["channel"] if row else "Primary"
                    receipt = bus(z, p, channel)
                    envelope = receipt.pop("packet", None)
                    receipt.pop("rows", None)
                    cache[p["id"]] = (receipt, encode(envelope))
                    stats[z].setdefault("chips", {})[p["origin"]] = receipt
                    trace(
                        z,
                        p,
                        status="Gateway received" if receipt["ok"] else "No route",
                        **{k: v for k, v in receipt.items() if k != "trace"},
                    )
                receipt, raw = cache[p["id"]]
                if not receipt["ok"] or time.time() - p["ts"] / 1000 > p["ttl"]:
                    stats[z]["dropped"] += 1
                    trace(
                        z,
                        p,
                        dest=dest,
                        status="Expired" if receipt["ok"] else "No route",
                    )
                    continue
            if (
                r["partition"]
                or other["partition"]
                or rng.random() * 100 < max(r["loss"], other["loss"])
            ):
                if p["priority"] and attempt < 2:
                    trace(z, p, dest=dest, status="Retry")
                    stats[z]["retries"] += 1
                    heapq.heappush(
                        pending, (now + 1, next(counter), z, dest, raw, attempt + 1)
                    )
                else:
                    trace(
                        z,
                        p,
                        dest=dest,
                        status="Isolated"
                        if r["partition"] or other["partition"]
                        else "Lost",
                    )
                    stats[z]["dropped"] += 1
                continue
            with connections[dest] as c:
                if (
                    c.execute("select count(*) from inbox").fetchone()[0]
                    >= other["queue"]
                ):
                    stats[z]["dropped"] += 1
                    trace(z, p, dest=dest, status="Inbox full")
                    continue
                for j in range(2 if r["duplicate"] else 1):
                    c.execute(
                        "insert or ignore into inbox values(?,?)",
                        (p["id"] + str(j), raw),
                    )
            trace(z, p, dest=dest, status="Inbox")
            stats[z]["acks"] += 1
            stats[z]["last"] = dict(id=p["id"], dest=dest, origin=p["origin"], time=now)
        time.sleep(0.035)


if __name__ == "__main__":
    run()
