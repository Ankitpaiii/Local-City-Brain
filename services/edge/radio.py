from .store import *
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
            return
        c.execute("insert into outbox(packet) values(?)", (raw,))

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
    bus=None
    if os.environ.get("CIVIC_VELXIO")=="1":
        from .velxio import ChipBus
        bus=ChipBus()
    cache={}
    rng = random.Random(51)
    counter = itertools.count()
    pending = []
    free = {z: 0 for z in ZONES}
    stats = {}
    epochs = {}
    while True:
        now = time.time()
        cfg = {}
        for z in ZONES:
            with db(z) as c:
                s = read(c, True)
                r = cfg[z] = s["radio"]
                if epochs.get(z) != s["epoch"]:
                    initial = z not in epochs
                    epochs[z] = s["epoch"]
                    stats[z] = dict(sent=0, dropped=0, acks=0, retries=0, last=None)
                    if not initial:
                        pending = [q for q in pending if z not in q[2:4]]
                        heapq.heapify(pending)
                    free[z] = now
                for n, raw in c.execute(
                    "select id,packet from outbox order by id limit 10"
                ).fetchall():
                    p = json.loads(raw)
                    for dest in ZONES:
                        if z == dest:
                            continue
                        if sum(q[2] == z for q in pending) >= r["queue"]:
                            stats[z]["dropped"] += 1
                            continue
                        free[z] = max(free[z], now) + len(raw.encode()) / r["bandwidth"]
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
                    c.execute("delete from outbox where id=?", (n,))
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
        while pending and pending[0][0] <= now:
            _, _, z, dest, raw, attempt = heapq.heappop(pending)
            p = json.loads(raw)
            r = cfg[z]
            other = cfg[dest]
            if now - p["ts"] / 1000 > p["ttl"]:
                stats[z]["dropped"] += 1
                continue
            if (
                r["partition"]
                or other["partition"]
                or rng.random() * 100 < max(r["loss"], other["loss"])
            ):
                if p["priority"] and attempt < 2:
                    stats[z]["retries"] += 1
                    heapq.heappush(
                        pending, (now + 1, next(counter), z, dest, raw, attempt + 1)
                    )
                else:
                    stats[z]["dropped"] += 1
                continue
            if bus:
                if p["id"] not in cache:
                    if len(cache)>=256:cache.pop(next(iter(cache)))
                    cache[p["id"]]=bus.send(p)
                receipt=cache[p["id"]]
                stats[z].setdefault("chips",{})[p["origin"]]=receipt
                if not receipt["ok"] or time.time()-p["ts"]/1000>p["ttl"]:
                    stats[z]["dropped"]+=1
                    continue
            with db(dest) as c:
                if (
                    c.execute("select count(*) from inbox").fetchone()[0]
                    >= other["queue"]
                ):
                    stats[z]["dropped"] += 1
                    continue
                for j in range(2 if r["duplicate"] else 1):
                    c.execute(
                        "insert or ignore into inbox values(?,?)",
                        (p["id"] + str(j), raw),
                    )
            stats[z]["acks"] += 1
            stats[z]["last"] = dict(id=p["id"], dest=dest, origin=p["origin"], time=now)
        time.sleep(0.12)


if __name__ == "__main__":
    run()
