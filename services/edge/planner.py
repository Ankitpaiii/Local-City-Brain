from copy import deepcopy
from .cascade import cascade
from .store import *
from .adapters import native, SensorAdapter, ActuatorAdapter


def walk(graph, start):
    visited = {start}
    pending = [start]
    result = []
    while pending and len(visited) <= 64:
        cur = pending.pop(0)
        for e in graph:
            if e["source"] == cur and e["target"] not in visited:
                result.append(e["target"])
                visited.add(e["target"])
                pending.append(e["target"])
    return result


def gate(d, r):
    for e in d["links"]:
        if not e["hard"]:
            continue
        if not e["fresh"]:
            return "Unknown prerequisite " + e["source"]
        if e["relation"] == "requires" and not e["observed"]["available"]:
            return "Supply unavailable"
        if e["relation"] == "conflicts" and e["observed"]["value"] == 2:
            return "Route restricted"
    if not r["accepted"]:
        return r["reason"]
    return ""


def burden(f, v):
    k = f["kind"]
    x = f["x"]
    if not f["valid"] or not f["power"] or f["fault"]:
        return 1
    if k == 1:
        return max(0, x - f["low"]) / (100 - f["low"])
    if k == 2:
        return max(0, x - v * f["bank"] - f["high"]) / f["high"]
    if k == 3:
        return int((f["blocked"] or f["hazard"] or x >= f["high"]) and v != 2)
    if k == 4:
        return x / 200 + int(f["urgent"] and f["route"] and v != 1)
    if k == 5:
        return int((f["hazard"] or f["motion"] or x <= f["dark"]) and v < f["high"])
    if k == 6:
        return int(x > v)
    return int((x >= f["high"] or f["secondary"]) and not v)


def forecast(s, i, request):
    d = deepcopy(s["devices"][i])
    fork = dict(
        tick=s["tick"],
        wall=s["devices"][i]["at"],
        bus=s.get("bus", True),
        devices={i: d},
        graph=s["graph"],
        peers={
            **s["peers"],
            **{k: v["summary"] for k, v in s["devices"].items() if "summary" in v and not v.get("muteUntil")},
        },
    )
    path = []
    risk = energy = changes = 0
    delay = None
    for n in range(1, 7):
        fork["tick"] += 1
        fork["wall"] += 1
        f = SensorAdapter().sample(fork, i, d)
        r = native(f, request if n == 1 else -1)
        if n == 1 and request == 1 and gate(d, r):
            r = native(f)
        v = r["value"]
        if v != d["old"]:
            changes += 1
            if delay is None:
                delay = n
        ActuatorAdapter().apply(d, f, r)
        risk += burden(f, v)
        energy += {1: float(v), 5: v / 100}.get(f["kind"], 0)
        path.append([f["x"], v])
    return dict(
        path=path,
        delay=delay,
        severity=round(risk / 6, 5),
        switches=changes,
        energy=round(energy / 6, 4),
    )


def plan(s, i):
    start = time.perf_counter()
    d = s["devices"][i]
    f = d["frame"]
    m = d["manifest"]
    facts = d["inputs"]
    affected = walk(s["graph"], i)
    causes = []
    if not f["power"]:
        causes.append("Supply loss")
    if not f["valid"]:
        causes.append("Invalid sensor stream")
    if f["fault"]:
        causes.append("Actuator feedback mismatch")
    causes += [
        e["source"] + " · " + e["condition"]
        for e in d["links"]
        if e["fresh"] and e["observed"]["alert"]
    ]
    if d["result"]["alert"] or f["x"] >= f["high"]:
        causes.append(m["metric"] + " or local interlock")
    unknown = [e["source"] for e in d["links"] if not e["fresh"]]
    uncertainty = len(unknown) / max(1, len(d["links"]))
    base = forecast(s, i, -1)
    options = []
    for req, name in [(-1, "Local policy only"), (1, m["action"])]:
        check = native(f, req)
        reason = gate(d, check) if req == 1 else ""
        model = (
            forecast(s, i, req)
            if req == 1 and not reason
            else base
            if req == -1
            else None
        )
        score = None
        if model:
            score = round(
                100 * (base["severity"] - model["severity"])
                - 0.5 * (model["switches"] - base["switches"])
                - 0.2 * (model["energy"] - base["energy"])
                - req * (0.1 + uncertainty)
                if req == 1
                else 0,
                4,
            )
        options.append(
            dict(
                request=req,
                name=name,
                eligible=not reason,
                reason=reason
                or (check["reason"] if req == 1 else "Node safeguards remain active"),
                model=model,
                score=score,
            )
        )
    selected = max(
        (o for o in options if o["eligible"]), key=lambda o: (o["score"], -o["request"])
    )
    return dict(
        trace=d["trace"],
        cascade=cascade(s,i,base),
        tick=s["tick"],
        version=s["version"],
        policy=d["revision"],
        facts=facts,
        affected=affected,
        causes=causes,
        unknown=unknown,
        confidence=round(1 - uncertainty, 2),
        options=options,
        selected=selected["name"],
        dispatch=selected["request"] == 1,
        ms=round((time.perf_counter() - start) * 1000, 4),
    )


def enqueue(c, s, i, trace, key, actor):
    d = s["devices"][i]
    msg = dict(
        trace=trace["trace"],
        rev=d["revision"],
        graph=s["version"],
        until=s["tick"] + 2,
        expires=time.time() + 4,
        actor=actor,
    )
    added = c.execute(
        "insert or ignore into intents values(?,?,?,?)",
        (key, i, "Pending", encode(msg)),
    ).rowcount
    if added:
        log(c, s, i, "Intent", dict(msg, id=key))
    return added


def evaluate(z):
    last = {}
    while True:
        with db(z) as c:
            s = read(c)
            for i, d in s["devices"].items():
                if not d.get("trace") or last.get(i) == d["trace"]:
                    continue
                p = plan(s, i)
                fresh = read(c, True)
                item = fresh["devices"].get(i, {})
                if (
                    item.get("trace") == p["trace"]
                    and item["revision"] == p["policy"]
                    and fresh["version"] == p["version"]
                ):
                    item["plan"] = p
                    if p["dispatch"] and time.time() - fresh["heartbeat"] < 3:
                        enqueue(c, fresh, i, p, p["trace"], "PIRA")
                    log(c, fresh, i, "Decision", p)
                    fresh["latencies"] = (fresh["latencies"] + [p["ms"]])[-500:]
                    save(c, fresh)
                    last[i] = p["trace"]
                c.commit()
        time.sleep(0.18)
