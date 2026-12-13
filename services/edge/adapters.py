import math, subprocess, threading, time
from .store import ROOT, encode, os, json
from shared.native_path import native_path


class Clock:
    def now(self):
        return time.monotonic()

    def wait(self, t):
        time.sleep(max(0, t))


class Native:
    def __init__(self):
        self.lock = threading.Lock()
        self.proc = None

    def __call__(self, f, request=-1):
        line = encode({k: float(v) for k, v in dict(f, request=request).items()})
        with self.lock:
            if self.proc is None or self.proc.poll() is not None:
                self.proc = subprocess.Popen(
                    [
                        native_path(ROOT, velxio=os.getenv("CIVIC_VELXIO")=="1")
                    ],
                    stdin=subprocess.PIPE,
                    stdout=subprocess.PIPE,
                    text=True,
                    bufsize=1,
                )
            self.proc.stdin.write(line + "\n")
            return json.loads(self.proc.stdout.readline())

    def close(self):
        if self.proc:
            self.proc.stdin.close()
            self.proc.wait()


native = Native()


def upstream(s, i, d):
    local = {k: v["summary"] for k, v in s["devices"].items() if "summary" in v and not v.get("muteUntil")}
    peers = {**s["peers"], **local}
    rows = []
    for edge in s["graph"]:
        if edge["target"] != i:
            continue
        p = peers.get(edge["source"], {})
        age = max(0, s["tick"] - p.get("at", 0))
        if "sent" in p:
            age = max(age, int(s.get("wall", time.time()) - p["sent"] / 1000))
        fresh = bool(
            p
            and age <= edge["ttl"]
            and p["valid"]
            and "Stale peer alert" not in d["faults"]
            and ("Radio loss" not in d["faults"] or d.get("brain",{}).get("routed") or edge["source"] in local)
        )
        rows.append(dict(edge, age=age if p else None, fresh=fresh, observed=p))
    return rows


class SensorAdapter:
    def sample(self, s, i, d):
        t = s["tick"]
        m = d["manifest"]
        p = d["policy"]
        k = m["kind"]
        f = d["faults"]
        reserve=d.get("brain",{}).get("routed",False)
        if reserve:
            from .brain import FAILURES
            f=set(f)-FAILURES
        rows = upstream(s, i, d)
        by = {e["source"]: e["observed"] for e in rows if e["fresh"]}
        danger = [
            e
            for e in rows
            if e["relation"] != "requires" and e["fresh"] and e["observed"]["alert"]
        ]
        hazard = bool(danger)
        route = "A3" in by and by["A3"]["value"] == 0
        power = reserve or ("Power loss" not in f and (k not in (1, 4, 5, 10) or s.get("bus", True)))
        valid = not any(
            v in f for v in ("Sensor dropout", "Detector fault", "Stale meter")
        )
        fault = "Pump jam" in f or "Lamp fault" in f
        wet = blocked = urgent = motion = secondary = button = ped = collected = False
        w = math.sin((t + 3 * k) * 0.31)
        a = {}
        if k == 1:
            inflow = p["inflow"] if "Rainfall" in f else 0.10 + 0.08 * w
            d["level"] = (
                0
                if "Dry tank" in f
                else min(
                    100, max(0, d["level"] + inflow - p["outflow"] * d["feedback"])
                )
            )
            x = d["level"]
            wet = x > 5 and "Stuck float" not in f
            a = {
                "Float wet": wet,
                "Flow in cm/s": round(inflow, 2),
                "Pump current A": round(d["feedback"] * 1.8, 2),
            }
        elif k == 2:
            grid = "Grid outage" not in f
            d["battery"] = (
                0
                if "Battery depletion" in f
                else max(0, min(100, d["battery"] + (1 if grid else -2)))
            )
            power = power and (grid or d["battery"] > 0 or reserve)
            x = round((1450 if "Overload" in f else 700) + 42 * w)
            actual = max(0, x - d["old"] * p["bank"])
            a = {
                "Grid": grid,
                "Voltage V": 230 if grid and power else 0,
                "Current A": round(actual / 230, 2) if grid and power else 0,
                "Capacity W": p["high"],
                "Battery %": d["battery"],
                "Served W": actual if power else 0,
            }
        elif k == 3:
            blocked = "Obstruction" in f
            d["water"] = min(
                50, max(0, d["water"] + (2 if "Rising water" in f else -1))
            )
            x = d["water"]
            early=bool(by.get("A1",{}).get("warning"))
            a = {
                "Predicted flood":early,
                "Obstruction": blocked,
                "Vehicle": w > 0,
                "Flood alert": hazard,
                "Peer fresh": "A1" in by,
            }
        elif k == 4:
            arrivals = 5 if "Congestion" in f else int(w > 0)
            d["queue"] = min(
                200, max(0, d["queue"] + arrivals - (3 if d["old"] in [1, 3] else 0))
            )
            x = d["queue"]
            urgent = "Emergency request" in f
            ped = "Pedestrian demand" in f
            a = {
                "Arrivals /s": arrivals,
                "Pedestrian": ped,
                "Priority": urgent,
                "NS route": "Available"
                if route
                else "Excluded"
                if "A3" in by
                else "Unknown",
            }
        elif k == 5:
            x = round((15 if "Darkness" in f else 220) + 10 * w)
            motion = "Motion" in f
            a = {
                "Motion": motion,
                "Road hazard": hazard,
                "Lamp feedback %": d["feedback"],
            }
        elif k == 6:
            button = "Emergency request" in f or "Duplicate alert" in f
            events = [
                (
                    e["observed"]["incident"],
                    int(p["high"] if e["source"] == "C2" else p["low"]),
                )
                for e in danger
            ]
            if button:
                if not d.get("button"):
                    d["button"] = i + "-" + str(t)
                events.append((d["button"], int(p["high"])))
            else:
                d["button"] = None
            if "Duplicate alert" in f:
                events.append(events[-1])
            for key, severity in sorted(events, key=lambda pair: -pair[1]):
                if (
                    key
                    and key not in [r["id"] for r in d["incidents"]]
                    and power
                    and valid
                ):
                    d["incidents"] = (
                        [
                            dict(
                                id=key,
                                severity=severity,
                                tick=t,
                                status="Queued locally",
                            )
                        ]
                        + d["incidents"]
                    )[:32]
            x = max([v for _, v in events], default=0)
            a = {
                "Button": button,
                "Route available": route,
                "Fresh incidents": len(set(events)),
                "Notifications queued": sum(
                    item["status"] == "Queued locally" for item in d["incidents"]
                ),
            }
        elif k == 7:
            x = round((85 if "Pollution" in f else 22) + 5 * w, 1)
            temp = round((41 if "Heat" in f else 24) + w, 1)
            humidity = 95 if "High humidity" in f else round(61 + 3 * w)
            secondary = temp >= p["heat"] or humidity >= p["humidity"]
            a = {"Temperature °C": temp, "Humidity %": humidity}
        elif k == 8:
            x = round((8 if "Vibration" in f else 1) + 0.6 * w, 2)
            tilt = 6 if "Tilt" in f else round(0.3 * w, 2)
            secondary = abs(tilt) >= p["tilt"]
            a = {"Tilt °": tilt, "Baseline mm/s": 1, "Deviation mm/s": round(x - 1, 2)}
        elif k in (10,11,12):
            issue=m["faults"][0] in f
            x=({10:3500,11:25,12:65} if issue else {10:900,11:3,12:2})[k]*(1+.15*w)
            if d.get("analog") is not None and not issue:
                x=d["analog"]*{10:4000,11:30,12:100}[k]/1023
            secondary=hazard or any(e["fresh"] and (e["observed"].get("warning") or
                (e["relation"]=="requires" and e["observed"]["alert"])) for e in rows)
            a={"Local anomaly":x>=p["high"],"Manual ADC":d.get("analog") is not None,"City advisory":secondary,"Fresh links":len(by)}
        else:
            collected = "Collected" in f
            d["fill"] = (
                5
                if collected
                else 100
                if "Overflow" in f
                else min(100, d["fill"] + 0.015)
            )
            x = d["fill"]
            a = {"Collected": collected}
        x = round(x, 2)
        d["safe"] = (
            d["safe"] + 1
            if valid and power and not hazard and not blocked and x < p["low"]
            else 0
        )
        d["streak"] = (
            d["streak"] + 1 if valid and power and (x >= p["high"] or secondary) else 0
        )
        d["inputs"] = {
            **{m["metric"] + " " + m["unit"]: x},
            **a,
            "Supply": power,
            "Valid": valid,
        }
        d["links"] = rows
        return dict(
            p,
            kind=k,
            x=x,
            power=power,
            valid=valid,
            fresh="Stale meter" not in f,
            wet=wet,
            blocked=blocked,
            urgent=urgent,
            conflict="Conflicting requests" in f,
            ped=ped,
            route=route,
            button=button,
            collected=collected,
            secondary=secondary,
            motion=motion,
            forecast=k==3 and early,
            hazard=hazard,
            fault=fault,
            rain="Rainfall" in f,
            old=d["old"],
            age=d["age"],
            streak=d["streak"],
            safe=d["safe"],
        )


class ActuatorAdapter:
    def apply(self, d, f, r):
        v = r["value"]
        d["feedback"] = 0 if f["fault"] or not f["power"] else v
        d["verified"] = d["feedback"] == v and not f["fault"] and f["power"]
        d["age"] = d["age"] + 1 if v == d["old"] else 1
        d["old"] = v
        d["outputs"] = {
            d["manifest"]["output"]: v,
            "Feedback": d["feedback"],
            "Alarm": bool(r["alert"]),
            "Display": r["mode"],
        }
        if f["kind"] == 4:
            d["outputs"].update(
                {
                    "NS green": v == 1,
                    "EW green": v == 3,
                    "Route advisory": "Open" if f["route"] else "Exclude",
                }
            )
        if f["kind"] == 2:
            d["outputs"]["Available W"] = (
                max(0, f["high"] - f["x"] + v * f["bank"]) if f["power"] else 0
            )
        if f["kind"] == 6:
            d["outputs"]["Local intents"] = sum(
                item["status"] == "Queued locally" for item in d["incidents"]
            )
        return d["verified"]
