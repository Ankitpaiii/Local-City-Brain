"""Per-node failover. Reserves share the plant, never its failed I/O channel."""

from copy import deepcopy
from .adapters import SensorAdapter, ActuatorAdapter, native
from .store import log, json

CHANNELS = ("R1", "R2")
FAILURES = {
    "Power loss",
    "Detector fault",
    "Sensor dropout",
    "Stale meter",
    "Stuck float",
    "Pump jam",
    "Lamp fault",
    "Radio loss",
}
EXTRA = ["R1 failure", "R2 failure", "Backup feedback loss"]
RESOURCES = [
    "Pump",
    "Power supply",
    "Road sensor",
    "Detector",
    "Lamp",
    "Alert relay",
    "Air sensor",
    "Vibration sensor",
    "Fill sensor", "Home meter", "Flow meter", "Gas monitor",
]


def prepare(s, i, d):
    b = d.setdefault(
        "brain",
        dict(
            active=None,
            phase="Primary",
            checks=0,
            history=[],
            stats={k: dict(ok=0, fail=0) for k in CHANNELS},
        ),
    )
    faults = d["manifest"]["faults"]
    if not set(EXTRA).issubset(faults):
        d["manifest"] = dict(
            d["manifest"], faults=faults + [x for x in EXTRA if x not in faults]
        )
    b["resource"] = RESOURCES[d["manifest"]["kind"] - 1]
    b["gateway"] = "G" + s["zone"][1]
    b["mode"] = s.get("brainMode", "Auto")
    b["isolated"] = s["radio"]["partition"]
    return b


def record(s, i, b, phase, reason, c=None):
    if (b["phase"], b.get("reason"), b.get("last")) == (phase, reason, b["active"]):
        return
    b.update(phase=phase, reason=reason, last=b["active"])
    event = dict(
        tick=s["tick"], phase=phase, reason=reason, channel=b["active"] or "Primary"
    )
    b["history"] = [event, *b["history"]][:16]
    if c is not None:
        log(c, s, i, "Local Brain", event)


def score(row):
    return (row["ok"] + 1) / (row["ok"] + row["fail"] + 2)


def route(s, i, d, c=None):
    b = prepare(s, i, d)
    faults = set(d["faults"])
    k = d["manifest"]["kind"]
    causes = sorted(faults & FAILURES)
    if k in (1, 4, 5, 10) and not s.get("bus", True):
        causes.append("Supply interrupted")
    if (
        k == 2
        and "Grid outage" in faults
        and ("Battery depletion" in faults or d["battery"] <= 2)
    ):
        causes.append("Battery exhausted")
    forecast = d.get("plan", {}).get("cascade", {})
    early = (
        forecast.get("cause")
        if forecast.get("faults") == d["faults"]
        and forecast.get("eta")
        and s["tick"] - d["plan"]["tick"] <= 2
        else None
    )
    if (
        k == 2
        and "Grid outage" in faults
        and 2 < d["battery"] <= 12
        and "Battery depletion" not in faults
    ):
        early = "Projected battery depletion"
    b["risk"] = early
    if early == "Projected battery depletion" and not causes:
        causes.append(early)
    b["causes"] = causes
    b["unavailable"] = [r for r in CHANNELS if r + " failure" in faults]
    if "Backup feedback loss" not in faults:
        if "Radio loss" not in faults or s["tick"] >= b.get("retry", 0):
            b["rejected"] = []
    b["rank"] = sorted(CHANNELS, key=lambda r: -score(b["stats"][r]))
    eligible = [
        r for r in b["rank"] if r not in b["unavailable"] + b.get("rejected", [])
    ]
    b["suggested"] = eligible[0] if eligible else None
    if b["mode"] == "Observe":
        b.update(active=None, checks=0, returning=0)
        record(s, i, b, "Observe", "Automatic transfer off", c)
    elif b["active"] in b["unavailable"]:
        lost = b["active"]
        b["stats"][lost]["fail"] += 1
        b.update(active=None, checks=0, returning=0)
        record(s, i, b, "Rollback", lost + " unavailable", c)
    if b["mode"] == "Auto":
        if causes:
            b["returning"] = 0
            if not b["active"]:
                if eligible:
                    b.update(active=eligible[0], checks=0, start=s["tick"])
                    record(s, i, b, "Transfer", ", ".join(causes), c)
                else:
                    record(
                        s,
                        i,
                        b,
                        "Escalate",
                        "No verified reserve. Inspect " + b["resource"].lower(),
                        c,
                    )
        elif b["active"]:
            b["returning"] = b.get("returning", 0) + 1
            if b["returning"] >= 2:
                b.update(active=None, checks=0, returning=0)
                record(s, i, b, "Handback", "Testing primary output", c)
            else:
                record(s, i, b, "Handback", "Waiting for stable primary", c)
    b["routed"] = bool(b["active"] and "Backup feedback loss" not in faults)
    return b


def verify(s, i, d, c=None):
    b = d["brain"]
    f = d["frame"]
    r = b["active"]
    # Separate the primary outage from the condition of the selected path.
    primary_down = any(x != "Projected battery depletion" for x in b["causes"])
    ok = bool(
        d["verified"]
        and f["valid"]
        and f["fresh"]
        and (b["routed"] or not primary_down)
    )
    if r and not b["routed"]:
        ok = False
    waiting = False
    repeated = False
    if r and ok and "Radio loss" in d["faults"]:
        # A valid local output alone cannot verify delivery to a gateway.
        monitor = (
            c.execute("select data from monitor").fetchone() if c is not None else None
        )
        rx = json.loads(monitor[0]).get("chips", {}).get(i, {}) if monitor else {}
        trace = rx.get("trace", "")
        sent = (
            int(trace.rsplit("-", 1)[1])
            if trace.startswith(s.get("epoch", "") + "-" + i + "-")
            else -1
        )
        start = b.setdefault("start", s["tick"])
        ok = bool(
            rx.get("ok")
            and rx.get("gateway") in ("G1","G2","G3","G4")
            and rx.get("channel") == r
            and not b["isolated"]
            and sent >= start
            and s["tick"] - sent <= 6
        )
        waiting = not ok and s["tick"] - max(start, sent if rx.get("ok") and rx.get("channel")==r else start) < 8
        repeated = ok and b.get("checkedTrace")==trace and b["checks"]<2
        if ok:
            b["checkedTrace"]=trace
    b["service"] = ok
    channels = b.setdefault("channels", {})
    for name in ("Primary", *CHANNELS):
        slot = channels.setdefault(name, dict(samples=0, valid=0))
        selected = name == (r or "Primary")
        slot.update(
            selected=selected, feedback=d["feedback"] if selected and ok else None
        )
        if selected:
            slot["samples"] += 1
            slot["valid"] += int(ok)
    d["outputs"]["Service channel"] = r or "Primary"
    if b["mode"] == "Observe":
        return
    if waiting:
        b["checks"] = 0
        record(s, i, b, "Verifying", "Waiting for gateway receipt", c)
    elif r and not ok:
        b["stats"][r]["fail"] += 1
        if "Radio loss" in d["faults"] and b["routed"]:
            b["retry"] = s["tick"] + 12
        b.setdefault("rejected", []).append(r)
        b.update(active=None, routed=False, checks=0, returning=0)
        record(s, i, b, "Rollback", r + " failed output check", c)
    elif repeated:
        record(s,i,b,"Verifying","Waiting for a second distinct frame",c)
    elif r and not b.get("returning"):
        if b["checks"] == 1:
            b["stats"][r]["ok"] += 1
        b["checks"] = min(2, b["checks"] + 1)
        record(
            s,
            i,
            b,
            "Protected" if b["checks"] == 2 else "Verifying",
            ", ".join(b["causes"]),
            c,
        )
    elif not r and not b["causes"]:
        if not ok:
            record(s, i, b, "Escalate", "Inspect primary feedback", c)
        elif b["risk"]:
            record(s, i, b, "At risk", b["risk"], c)
        elif d["result"]["alert"]:
            record(s, i, b, "Local response", d["result"]["reason"], c)
        else:
            record(s, i, b, "Primary", "Output verified", c)


def replay(s, i):
    """Paired, isolated runs with identical clock, plant, policy and frozen peers."""
    source = s["devices"][i]
    fault = {1: "Pump jam", 2: "Stale meter", 4: "Detector fault", 5: "Lamp fault"}.get(
        source["manifest"]["kind"], "Sensor dropout"
    )
    results = {}
    for mode in ("Observe", "Auto"):
        d = deepcopy(source)
        d.pop("plan", None)
        stats = deepcopy(d.get("brain", {}).get("stats"))
        d.pop("brain", None)
        fork = dict(
            tick=s["tick"],
            wall=source["at"],
            zone=s["zone"],
            graph=s["graph"],
            devices={i: d},
            radio=dict(partition=False),
            brainMode=mode,
            bus=True,
            peers={
                **s["peers"],
                **{j: x["summary"] for j, x in s["devices"].items() if "summary" in x},
            },
        )
        b = prepare(fork, i, d)
        if stats:
            b["stats"] = stats
        up = 0
        first = None
        for t in range(24):
            fork["tick"] += 1
            fork["wall"] += 1
            d["faults"] = [fault] if t < 18 else []
            route(fork, i, d)
            f = d["frame"] = SensorAdapter().sample(fork, i, d)
            d["result"] = native(f)
            ActuatorAdapter().apply(d, f, d["result"])
            verify(fork, i, d)
            if b["service"]:
                up += 1
                if first is None:
                    first = t + 1
        results[mode] = dict(
            up=up, first=first, down=24 - up, availability=round(100 * up / 24, 1)
        )
    return dict(results=results, fault=fault, tick=s["tick"], duration=24, injected=18)
