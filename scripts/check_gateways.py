"""Opt-in fault drill for the .test-gateway lab only. Does not touch billing."""

import httpx, json, time
from pathlib import Path

base = Path(__file__).resolve().parents[1] / ".test-gateway"
creds = json.loads((base / "credentials.json").read_text())
clients = {}
for zone, url in json.loads((base / "ports.json").read_text()).items():
    client = httpx.Client(base_url=url + "/api/v1/", trust_env=False, timeout=6)
    token = (
        client.post(
            "login", json=dict(role="operator", password=creds[zone]["operator"])
        )
        .raise_for_status()
        .json()["token"]
    )
    client.headers["Authorization"] = "Bearer " + token
    clients[zone] = client
ids = dict(S1="A1", S2="A2", S3="B1", S4="D1")
s3 = clients["S3"]


def gate(z, down):
    clients[z].post(
        "devices/" + ids[z] + "/brain",
        json=dict(action="Fail gateway" if down else "Restore gateway"),
    ).raise_for_status()


def fault(name, on):
    s3.post("devices/B1/faults", json=dict(name=name, enabled=on)).raise_for_status()


def wait_for(g, ch=None, timeout=24):
    start = time.time()
    while time.time() - start < timeout:
        d = s3.get("systems").raise_for_status().json()["devices"]["B1"]
        for p in d["route"]["packets"]:
            if (
                p["sent"] < start
                or (p.get("gateway") not in g if isinstance(g,tuple) else p.get("gateway") != g)
                or (ch and p["channel"] != ch)
            ):
                continue
            if g and len([x for x in p["peers"].values() if x["status"] == "ACK"]) == 3:
                if ch and ch != "Primary" and d["brain"]["phase"] != "Protected":
                    continue
                print(
                    p["id"],
                    p["board"],
                    p["gateway"],
                    [x["ms"] for x in p["peers"].values()],
                    flush=True,
                )
                return p
            if not g and p["status"] == "No route" and len(p["attempts"]) == 4:
                print(p["id"], "No route", flush=True)
                return p
        time.sleep(0.35)
    raise AssertionError((g, ch, d["brain"]["phase"], d["route"]))


def ledger():
    return next(
        r
        for r in s3.get("latency").raise_for_status().json()["rows"]
        if r["id"] == "B1"
    )


assert not any(
    c.get("systems").raise_for_status().json()["routes"]["injected"]
    for c in clients.values()
)
assert not s3.get("systems").json()["devices"]["B1"]["faults"]
try:
    wait_for("G3", "Primary")
    gate("S3", True)
    fault("Radio loss", True)
    p = wait_for(("G4","G1","G2"))
    ch = p["channel"]
    assert ch in ("R1", "R2")
    assert wait_for(("G4","G1","G2"), ch)["board"].endswith("reserve" + ch[1])
    fault(ch + " failure", True)
    other = "R1" if ch == "R2" else "R2"
    assert wait_for(("G4","G1","G2"), other)["board"].endswith("reserve" + other[1])
    fault("Radio loss", False)
    fault(ch + " failure", False)
    gate("S4", True)
    wait_for(("G1","G2"), "Primary")
    gate("S1", True)
    wait_for("G2", "Primary")
    gate("S2", True)
    dropped = wait_for(None)
    time.sleep(2)
    before = ledger()
    time.sleep(5)
    stalled = ledger()
    assert (
        stalled["saved"] == before["saved"] and stalled["waiting"] > before["waiting"]
    )
    gate("S3", False)
    wait_for("G3", "Primary")
    deadline = time.time() + 45
    while time.time() < deadline:
        restored = ledger()
        if (
            restored["saved"] >= dropped["tick"]
            and restored["waiting"] < stalled["waiting"]
            and restored["route"]["archive"]["gateway"] == "G3"
        ):
            print(
                "Archive recovered",
                stalled["waiting"],
                "->",
                restored["waiting"],
                flush=True,
            )
            break
        time.sleep(1)
    else:
        raise AssertionError("Archive did not recover")
finally:
    for z in clients:
        gate(z, False)
    for name in ("Radio loss", "R1 failure", "R2 failure"):
        fault(name, False)
