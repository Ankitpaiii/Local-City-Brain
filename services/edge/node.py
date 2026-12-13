from .store import *
from .adapters import SensorAdapter, ActuatorAdapter, Clock, native
from .radio import TransportAdapter
from .planner import gate
from .brain import route, verify
from .unified import observe
import sys


def receive(c, s, auth):
    radio = TransportAdapter()
    for key, raw in c.execute("select * from inbox").fetchall():
        if s["radio"]["partition"]:
            break
        result = radio.accept(c, s, raw, auth)
        if os.getenv("CIVIC_VELXIO") == "1":
            c.execute("insert or ignore into outcomes values(?,?,?)",(key[:-1], time.time(),result))
        if result == "Duplicate":
            s["duplicates"] += 1
        elif result != "ACK":
            s["missed"] += 1
        c.execute("delete from inbox where id=?", (key,))


def tick(c, s, auth):
    s["tick"] += 1
    t = s["tick"]
    # Separate virtual supply wire, independent of packet delivery.
    if s["zone"] != "S2":
        try:
            with db("S2") as supply:
                s["bus"] = bool(
                    read(supply)["devices"]["A2"].get("frame", {}).get("power", True)
                )
        except (sqlite3.Error, TypeError):
            s.setdefault("bus", True)
    if s["demo"]:
        if t == 3:
            s["wan"] = False
            log(c, s, s["zone"], "WAN", "Offline")
        for i, at, fault in [("A1", 5, "Rainfall"), ("A2", 8, "Overload")]:
            if i in s["devices"] and t == at:
                s["devices"][i]["faults"] = [fault]
                log(c, s, i, "Scenario", fault)
    radio = TransportAdapter()
    receive(c, s, auth)
    for i, d in s["devices"].items():
        start = time.perf_counter()
        before = d.get("result", {})
        lab = os.getenv("CIVIC_VELXIO") == "1"
        if lab:
            route(s, i, d, c)
        f = d["frame"] = SensorAdapter().sample(s, i, d)
        observe(s,d)
        d["trace"] = s["epoch"] + "-" + i + "-" + str(t)
        d["at"] = time.time()
        r = native(f)
        approved = None
        for key, data in c.execute(
            "select id,data from intents where device=? and status='Pending' order by rowid",
            (i,),
        ).fetchall():
            intent = json.loads(data)
            trial = native(f, 1)
            reason = (
                "Expired"
                if intent["expires"] < time.time() or t > intent["until"]
                else "Configuration changed"
                if intent["rev"] != d["revision"] or intent["graph"] != s["version"]
                else "Conflict"
                if approved
                else gate(d, trial)
            )
            if reason:
                log(c, s, i, "Rejected", dict(id=key, reason=reason))
                s["blocked"] += 1
                c.execute("update intents set status='Rejected' where id=?", (key,))
            else:
                r = trial
                approved = key
        verified = ActuatorAdapter().apply(d, f, r)
        d["result"] = r
        if lab:
            verify(s, i, d, c)
        d["health"] = (
            "offline"
            if not f["power"]
            else "critical"
            if not f["valid"] or f["fault"] or (f["kind"] == 1 and r["alert"])
            else "warning"
            if r["alert"]
            or (lab and (d["brain"]["causes"] or d["brain"]["unavailable"]))
            or any(e["hard"] and not e["fresh"] for e in d["links"])
            else "healthy"
        )
        if approved:
            status = "Verified" if verified else "Failed"
            if verified and f["kind"] == 6:
                for item in d["incidents"]:
                    if item["status"] == "Queued locally":
                        item["status"] = "Acknowledged locally"
                        log(c, s, i, "Acknowledged", item)
                d["outputs"]["Local intents"] = 0
            c.execute("update intents set status=? where id=?", (status, approved))
            log(
                c,
                s,
                i,
                status,
                dict(id=approved, feedback=d["feedback"], trace=d["trace"]),
            )
        if f["fault"] and before.get("mode") != r["mode"]:
            log(
                c,
                s,
                i,
                "Safe shutdown",
                dict(trace=d["trace"], output=d["feedback"], reason=r["reason"]),
            )
        changed = (
            r["mode"] != before.get("mode")
            or r["value"] != before.get("value")
            or r["alert"] != before.get("alert")
        )
        if changed or approved:
            log(
                c,
                s,
                i,
                "Local transition",
                dict(
                    r,
                    trace=d["trace"],
                    feedback=d["feedback"],
                    verified=verified,
                    inputs=d["inputs"],
                ),
            )
        if r["value"] != before.get("value", 0) and f["power"]:
            s["actions"] += 1
        if not verified and before.get("mode") != r["mode"]:
            log(c, s, i, "Interlock", r["reason"])
        incident = d.get("summary", {}).get("incident") or d["trace"]
        forecast = d.get("plan", {}).get("cascade", {})
        warning = int(
            f["kind"] == 1
            and (forecast.get("cause") == "Projected critical water level"
                 or (forecast.get("prediction",{}).get("advisory",False) and not forecast.get("cause")
                     and d["plan"]["policy"] == d["revision"]
                     and d["plan"]["version"] == s["version"]
                     and not d.get("muteUntil") and f["fresh"] and not f["fault"]
                     and len(d["window"]["values"])==9 and d["window"]["values"][-1]>d["window"]["values"][-2]))
            and forecast.get("faults") == d["faults"]
            and f["valid"]
            and f["power"]
            and t - d["plan"]["tick"] == 1
            and not r["alert"]
        )
        changed |= warning != d.get("summary", {}).get("warning", 0)
        if warning and not d.get("summary", {}).get("warning"):
            log(c, s, i, "Predictive advisory", forecast)
        d["summary"] = dict(
            warning=warning,
            alert=r["alert"],
            valid=int(f["valid"] and (f["power"] or f["kind"] == 2)),
            available=int(f["power"]),
            value=r["value"],
            at=t,
            incident=incident if r["alert"] else "",
            version=s["version"],
            capacity=d["outputs"].get("Available W"),
        )
        if f["power"]:
            c.execute(
                "insert into journal values(?,?,?,?,?,?)",
                (i, t, d["at"], f["x"], int(f["valid"]), r["value"]),
            )
        if t % 60 == 0:
            c.execute("delete from journal where device=? and tick<=?", (i, t - 86400))
        if d.get("muteUntil") and time.time() >= d["muteUntil"]:
            d["restored"] = d.pop("muteUntil")
            log(c,s,i,"Telemetry restart",dict(at=d["restored"]))
        connected = bool(
            not d.get("muteUntil")
            and not s["radio"]["partition"]
            and f["power"]
            and ("Radio loss" not in d["faults"] or d.get("brain", {}).get("routed"))
        )
        channel = d.get("brain",{}).get("active") or "Primary"
        if connected and (changed or not d.get("connected") or t % 3 == 0 or d.get("lastChannel") != channel or (lab and d["brain"]["phase"]=="Verifying")):
            radio.publish(c, s, i, d, auth.get(i, radio.derive(i, auth)))
            d["lastChannel"] = channel
        d["connected"] = connected
        d["ms"] = round((time.perf_counter() - start) * 1000, 4)
        c.execute(
            "insert into history(tick,device,data) values(?,?,?)",
            (
                t,
                i,
                encode(
                    dict(
                        x=f["x"],
                        mode=r["mode"],
                        value=r["value"],
                        health=d["health"],
                        trace=d["trace"],
                        ms=d["ms"],
                        inputs=d["inputs"],
                        outputs=d["outputs"],
                    )
                ),
            ),
        )
    if s["zone"] == "S4":
        from .billing import sample
        sample(c, s)
    if t % 20 == 0:
        trim(c)
    s["heartbeat"] = time.time()
    save(c, s)


def run(z):
    clock = Clock()
    auth = keys()["radio"]
    next_tick = 0
    with db(z) as conn:
        while True:
            with conn as c:
                due = clock.now() >= next_tick
                if not due and not c.execute("select 1 from inbox limit 1").fetchone():
                    clock.wait(0.04)
                    continue
                s = read(c, True)
                if (not s["paused"] and clock.now() >= next_tick) or s["steps"]:
                    if s["steps"]:
                        s["steps"] -= 1
                    next_tick = clock.now() + 1
                    tick(c, s, auth)
                elif (
                    not s["paused"]
                    and not s["radio"]["partition"]
                    and c.execute("select 1 from inbox limit 1").fetchone()
                ):
                    receive(c, s, auth)
                    save(c, s)
            clock.wait(0.04)


if __name__ == "__main__":
    run(sys.argv[1])
