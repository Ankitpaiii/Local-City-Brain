"""Independent gateway processes. Each endpoint owns its own Velxio receiver."""

import hashlib
import hmac
import json
import os
import secrets
import socket
import socketserver
import sqlite3
import struct
import sys
import time
from .store import DATA, PORT, PROFILES, ZONES, encode, db, read

GATES = ["G" + z[1] for z in ZONES]


def address(g):
    return (
        "127.0.0.1",
        int(os.getenv("CIVIC_" + g + "_PORT", PORT + 10 + GATES.index(g))),
    )


def remote(g):
    return g in os.getenv("CIVIC_REMOTE", "").split(",")


def key(g):
    secret = (
        os.getenv("CIVIC_" + g + "_KEY")
        or json.loads((DATA / "gateway-keys.json").read_text())[g]
    )
    return bytes.fromhex(secret)


def send(sock, secret, msg):
    raw = encode(msg).encode()
    sock.sendall(hmac.digest(secret, raw, "sha256") + raw + b"\n")


def receive(sock, secret):
    with sock.makefile("rb") as stream:
        tag = stream.read(32)
        raw = stream.readline(16384)
    if not raw.endswith(b"\n") or not hmac.compare_digest(
        tag, hmac.digest(secret, raw[:-1], "sha256")
    ):
        raise ValueError("Invalid gateway signature")
    return json.loads(raw)


def disabled(g):
    return (DATA / (g + ".offline")).exists()


def call(g, payload):
    nonce = secrets.token_hex(12)
    secret = key(g)
    with socket.create_connection(address(g), timeout=0.35) as sock:
        sock.settimeout(1.5 if payload.get("rows") else 0.75)
        send(sock, secret, dict(nonce=nonce, at=time.time(), gateway=g, **payload))
        reply = receive(sock, secret)
    if reply["nonce"] != nonce or reply["gateway"] != g:
        raise ValueError("Gateway identity mismatch")
    return reply


def monitor():
    from concurrent.futures import ThreadPoolExecutor

    def probe(g):
        try:
            live = not disabled(g) and call(g, {})["ok"]
        except (OSError, ValueError, KeyError):
            live = False
        path = DATA / (g + ".health")
        tmp = path.with_suffix(".tmp")
        try:
            tmp.write_text(encode(dict(live=live, ts=time.time())))
            tmp.replace(path)
        except OSError:
            pass

    with ThreadPoolExecutor(max_workers=4) as pool:
        while True:
            list(pool.map(probe, GATES))
            from . import mesh
            if mesh.enabled:
                try:
                    mesh.refresh()
                except (OSError, KeyError, TypeError, ValueError, sqlite3.OperationalError):
                    import logging
                    logging.exception("Mesh refresh failed")
            time.sleep(0.65)


def available(g):
    try:
        health = json.loads((DATA / (g + ".health")).read_text())
        if time.time() - health["ts"] < 2:
            return health["live"]
    except (OSError, ValueError):
        pass
    return None


def forward(zone, packet, channel, rows=None):
    """Try home first, then verified shared relays, then alternate direct links."""
    from . import mesh
    order = ZONES[ZONES.index(zone):] + ZONES[:ZONES.index(zone)]
    origin = packet["origin"][:2]
    plan = mesh.snapshot().get(origin, {}) if mesh.enabled else {}
    attempts = []
    home = "G" + zone[1]
    choices = [(home, None)]
    choices.extend((r["gateway"], r) for r in plan.get("paths", []))
    choices.extend(("G"+z[1], None) for z in order[1:])
    failed = set()
    skipped = set()
    for g, route in choices:
        if g in failed:
            continue
        via = route["via"] if route else []
        if any(i in skipped for i in via):
            continue
        hop = dict(gateway=g, at=time.time())
        z = "S"+g[1]
        if disabled(g) or available(g) is False:
            hop["status"]="Offline" if disabled(g) else "Unreachable"
        else:
            with db(z) as c:
                if read(c)["radio"]["partition"]:
                    hop["status"]="Isolated"
        if "status" in hop:
            attempts.append(hop)
            failed.add(g)
            continue
        if via:
            for i in via:
                with db(PROFILES[i]["zone"]) as c:
                    state=read(c)
                    if mesh.eligible(state,state["devices"][i]):
                        skipped.add(i)
            if skipped.intersection(via) or not mesh.allocate(via,bool(rows)):
                continue
            hop.update(route)
        attempts.append(hop)
        start=time.perf_counter()
        try:
            result=call(g,dict(packet=packet,channel=channel,rows=rows,via=via))
            if (result["ok"] and result["packet"]==packet and result["rows"]==rows
                    and [x["to"] for x in result.get("hops",[])]==[*via,g]):
                hop.update(status="RX verified",ms=result["ms"],atRx=time.time(),pid=result["pid"])
                mesh.record(via,g,(time.perf_counter()-start)*1000,True)
                reason = ("Preferred receiver" if g==home else
                          "Lowest available relay cost" if via else "Direct alternate after unavailable relays")
                return dict(result,attempts=attempts,selection=reason)
            hop["status"]="Frame rejected"
        except (OSError,ValueError,KeyError) as exc:
            hop["status"]=type(exc).__name__
        mesh.record(via,g,(time.perf_counter()-start)*1000,False)
        failed.add(g)
    return dict(ok=False, attempts=attempts, gateway=None, channel=channel, trace=packet["id"])


# Exact journal representation: tick, Unix sampling time, value, valid flag and output.
ROW = struct.Struct("!IddBB")


def transmit(bus, g, msg):
    p, channel, rows = msg["packet"], msg["channel"], msg["rows"]
    start = time.perf_counter()
    if rows:
        data = b"".join(ROW.pack(*r) for r in rows)
    else:
        f = p["payload"]
        # Compact state plus a fingerprint binding it to the signed envelope.
        data = bytes(
            [
                193,
                PROFILES[p["origin"][:2]]["kind"],
                p["seq"] % 256,
                f["value"],
                int(f["alert"]),
                int(f["valid"]),
                int(f["available"]),
                f.get("warning", 0),
            ]
        )
        data += hashlib.sha256(encode(p).encode()).digest()[:8]
    got = bytearray()
    frames = 0
    for offset in range(0, len(data), 220):
        from .mesh import NEAR
        via=msg.get("via",[])
        src=p["origin"][:2]
        if len(via)>3 or len(set([src,*via]))!=1+len(via):
            raise ValueError("Loop or excessive hop count")
        chunk=data[offset:offset+220]
        hops=[]
        for dest in [*via,g]:
            if dest!=g and dest not in NEAR.get(src,{}):
                raise ValueError("Not a neighbour")
            rx=bus.send(p,dest,channel if not hops else "Primary",chunk,source=src)
            if not rx["ok"]:
                return rx
            # Only the receiver's SPI buffer is passed to the next transmitter.
            received=bytes.fromhex(rx["frame"])
            if received!=chunk:
                raise ValueError('Relay frame mismatch')
            chunk=received
            hops.append(dict(source=src,to=dest,board=rx["board"],at=time.time(),
                             ms=rx["ms"],tx=rx["tx"],rx=rx["rx"],meters=NEAR.get(src,{}).get(dest),
                             digest=hashlib.sha256(chunk).hexdigest()[:16]))
            src=dest
        got.extend(chunk)
        frames += 1
    if rows:
        rows = [list(r) for r in ROW.iter_unpack(got)]
    rx.update(
        packet=p,
        rows=rows,
        frames=frames, hops=hops, board=hops[0]["board"],channel=channel,
        bytes=len(got),
        ms=round((time.perf_counter() - start) * 1000, 2),
    )
    return rx


class Handler(socketserver.BaseRequestHandler):
    def handle(self):
        srv = self.server
        self.request.settimeout(2)
        try:
            msg = receive(self.request, srv.secret)
            if msg["gateway"] != srv.g or abs(time.time() - msg["at"]) > 10:
                return
            result = (
                transmit(srv.bus, srv.g, msg)
                if "packet" in msg
                else dict(ok=True, gateway=srv.g)
            )
            send(
                self.request,
                srv.secret,
                dict(result, nonce=msg["nonce"], pid=os.getpid()),
            )
        except (OSError, KeyError, ValueError, TypeError, struct.error):
            return


if __name__ == "__main__":
    from .velxio import ChipBus

    g = sys.argv[1]
    with socketserver.TCPServer(address(g), Handler) as server:
        server.g = g
        server.secret = key(g)
        server.bus = ChipBus()
        server.serve_forever()
