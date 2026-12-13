"""Independent gateway processes. Each endpoint owns its own Velxio receiver."""

import hashlib
import hmac
import json
import os
import secrets
import socket
import socketserver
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
    """Return only bytes authenticated by a responding receiver. Never locally bypass a failed hop."""
    order = ZONES[ZONES.index(zone) :] + ZONES[: ZONES.index(zone)]
    attempts = []
    for z in order:
        g = "G" + z[1]
        hop = dict(gateway=g, at=time.time())
        attempts.append(hop)
        if disabled(g):
            hop["status"] = "Offline"
            continue
        if available(g) is False:
            hop["status"] = "Unreachable"
            continue
        with db(z) as c:
            if read(c)["radio"]["partition"]:
                hop["status"] = "Isolated"
                continue
        try:
            result = call(g, dict(packet=packet, channel=channel, rows=rows))
            if not result["ok"] or result["packet"] != packet or result["rows"] != rows:
                hop["status"] = "Frame rejected"
                continue
            hop.update(
                status="RX verified",
                ms=result["ms"],
                atRx=time.time(),
                pid=result["pid"],
            )
            return dict(result, attempts=attempts)
        except (OSError, ValueError, KeyError) as exc:
            hop["status"] = type(exc).__name__
    return dict(
        ok=False, attempts=attempts, gateway=None, channel=channel, trace=packet["id"]
    )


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
        rx = bus.send(p, g, channel, data[offset : offset + 220])
        if not rx["ok"]:
            return rx
        got.extend(bytes.fromhex(rx["frame"]))
        frames += 1
    if rows:
        rows = [list(r) for r in ROW.iter_unpack(got)]
    rx.update(
        packet=p,
        rows=rows,
        frames=frames,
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
