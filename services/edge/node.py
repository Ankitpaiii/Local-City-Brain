from .store import *
from .adapters import SensorAdapter, ActuatorAdapter, Clock, native
from .radio import TransportAdapter
from .planner import gate
from .brain import route, verify
import sys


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
    for key, raw in c.execute("select * from inbox").fetchall():
        if s["radio"]["partition"]:
            break
        result = radio.accept(c, s, raw, auth)
        if result == "Duplicate":
            s["duplicates"] += 1
        elif result != "ACK":
            s["missed"] += 1
        c.execute("delete from inbox where id=?", (key,))
    for i, d in s["devices"].items():
        start = time.perf_counter()
        before = d.get("result", {})
        lab=os.getenv("CIVIC_VELXIO")=="1"
        if lab: route(s,i,d,c)
        f = d["frame"] = SensorAdapter().sample(s, i, d)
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
        if lab: verify(s,i,d,c)
        d["health"] = (
            "offline"
            if not f["power"]
            else "critical"
            if not f["valid"] or f["fault"] or (f["kind"] == 1 and r["alert"])
            else "warning"
            if r["alert"] or (lab and (d["brain"]["causes"] or d["brain"]["unavailable"])) or any(e["hard"] and not e["fresh"] for e in d["links"])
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
        forecast=d.get("plan",{}).get("cascade",{})
        warning=int(f["kind"]==1 and forecast.get("cause")=="Projected critical water level"
                    and forecast.get("faults")==d["faults"] and f["valid"] and f["power"]
                    and t-d["plan"]["tick"]==1 and not r["alert"])
        changed |= warning!=d.get("summary",{}).get("warning",0)
        if warning and not d.get("summary",{}).get("warning"):
            log(c,s,i,"Predictive advisory",forecast)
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
        if f["power"] and ("Radio loss" not in d["faults"] or d.get("brain",{}).get("routed")) and (changed or t % 3 == 0):
            radio.publish(c, s, i, d, auth.get(i, radio.derive(i, auth)))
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
    if t % 20 == 0:
        trim(c)
    s["heartbeat"] = time.time()
    save(c, s)


def run(z):
    clock = Clock()
    auth = keys()["radio"]
    next_tick = 0
    while True:
        with db(z) as c:
            s = read(c, True)
            if (not s["paused"] and clock.now() >= next_tick) or s["steps"]:
                if s["steps"]:
                    s["steps"] -= 1
                tick(c, s, auth)
                next_tick = clock.now() + 1
        clock.wait(0.12)


if __name__ == "__main__":
    run(sys.argv[1])
