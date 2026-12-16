import asyncio, sys, threading, hmac, math, uuid
import uvicorn
from typing import Literal
from fastapi import FastAPI, HTTPException, Header, Depends, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field
from .store import *
from .planner import plan, evaluate, enqueue

Z = os.getenv("CIVIC_ZONE", "S1")
app = FastAPI(title="CIVIC Virtual Edge", version="1.0", docs_url=None, redoc_url=None)
origins = [
    f"http://{host}:{port}"
    for host in ("127.0.0.1", "localhost")
    for port in range(PORT, PORT + len(ZONES))
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type", "Authorization"],
)
app.add_middleware(
    TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost", "testserver"]
)
dist = ROOT / "apps/console/dist"
sessions = {}


@app.post("/api/v1/logout")
def logout(authorization: str = Header("")):
    sessions.pop(authorization, None)
    return {"signed_out": True}


def require(check, msg="Invalid request", code=422):
    if not check:
        raise HTTPException(code, msg)


def auth(authorization: str = Header("")):
    role, expires = sessions.get(authorization, ("", 0))
    require(expires > time.time(), "Sign in to this system", 401)
    require(role != "viewer", "Operator permission required", 403)
    return role


def admin(role=Depends(auth)):
    require(role == "admin", "Admin permission required", 403)
    return role


class Body(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class Login(Body):
    role: Literal["admin", "operator", "viewer"]
    password: str = Field(max_length=128)


@app.post("/api/v1/login")
def login(data: Login):
    for key, (_, until) in list(sessions.items()):
        if until <= time.time():
            sessions.pop(key, None)
    salt, stored = keys()[Z][data.role]
    require(
        hmac.compare_digest(stored, digest(data.password, salt)),
        "Invalid credentials",
        401,
    )
    token = secrets.token_urlsafe(32)
    sessions["Bearer " + token] = (data.role, time.time() + 3600)
    with db(Z) as c:
        log(c, read(c), Z, "Login", data.role)
    return dict(token=token, role=data.role)


def find(s, i):
    require(i in s["devices"], "Device belongs to another owner or is unknown", 404)
    return s["devices"][i]


def snapshot():
    with db(Z) as c:
        c.execute("begin")
        s = read(c)
        # Keep local policy health separate from end-to-end packet delivery.
        from .recovery import observer
        now=time.time()
        with db(observer(Z)) as peer:
            for i,d in s["devices"].items():
                last=peer.execute("select sent,ts from arrivals where device=? and boot=? order by id desc limit 1",(i,s["epoch"])).fetchone()
                if d.get("muteUntil"):
                    d["transmission"]="Transmission paused"
                    d["remaining"]=max(0,math.ceil(d["muteUntil"]-now))
                elif d.get("restored") and (not last or last[0]<d["restored"]):
                    d["transmission"]="Reconnecting" if now-d["restored"]<5 else "No heartbeat"
                elif last and now-last[1]>=5:
                    d["transmission"]="No heartbeat"
                elif last and d.get("restored") and now-d["restored"]<6:
                    d["recovered"]=True
                if d.get("transmission") and d.get("health")=="healthy":
                    d["health"]="warning"
        s["events"] = tail(c, "log", 100)
        for i, d in s["devices"].items():
            d["history"] = [r["data"]["x"] for r in reversed(tail(c, "history", 40, i))]
        monitor = c.execute("select data from monitor").fetchone()
        s["transport"] = json.loads(monitor[0]) if monitor else {}
        if os.getenv("CIVIC_VELXIO")=="1":
            from .journey import report
            from . import mesh
            topology=mesh.snapshot() if mesh.enabled else {}
            s["routes"]=report(c,Z,list(s["devices"]),2)
            for i,d in s["devices"].items():
                d["route"]=s["routes"]["devices"][i]
                if i in topology:
                    d["route"]["mesh"]=topology[i]
                if d["route"]["failed"] and d.get("health")=="healthy":
                    d["health"]="warning"
            del s["routes"]["devices"]
        if s["transport"].get("last"):
            s["transport"]["last"]["age"] = round(
                time.time() - s["transport"]["last"]["time"], 1
            )
        s["transport"]["live"] = time.time() - s["transport"].get("heartbeat", 0) < 3
        s["watchdog"] = s["paused"] or time.time() - s["heartbeat"] < 3
        s["database"] = Z + ".sqlite3"
        l = sorted(s.pop("latencies"))
        s["metrics"] = dict(
            samples=len(l),
            p50=l[math.ceil(len(l) * 0.5) - 1] if l else None,
            p95=l[math.ceil(len(l) * 0.95) - 1] if l else None,
        )
        return s


@app.get("/api/v1/systems")
def systems():
    return snapshot()


@app.get("/api/v1/journeys/{device}")
def journeys(device:str):
    from .journey import report
    with db(Z) as c:
        find(read(c),device)
        return report(c,Z,[device],60)["devices"][device]


@app.get("/api/v1/health")
def health():
    return dict(zone=Z, virtual=True, pid=os.getpid(), tick=snapshot()["tick"])


@app.get("/api/v1/devices")
def devices():
    return snapshot()["devices"]


@app.get("/api/v1/manifests")
def manifests():
    return [d["manifest"] for d in devices().values()]


@app.get("/api/v1/graph")
def graph():
    with db(Z) as c:
        s = read(c)
        return dict(
            version=s["version"],
            edges=s["graph"],
            versions=[r[0] for r in c.execute("select id from versions")],
        )


@app.get("/api/v1/graph/{v}")
def versioned(v: int):
    with db(Z) as c:
        row = c.execute("select data from versions where id=?", (v,)).fetchone()
        require(row, "Version unavailable", 404)
        return json.loads(row[0])


@app.get("/api/v1/transport")
def transport():
    return snapshot()["transport"]


@app.get("/api/v1/events")
def events():
    return snapshot()["events"]


@app.get("/api/v1/export")
def export():
    with db(Z) as c:
        return JSONResponse(
            tail(c, "log", 4000),
            headers={"Content-Disposition": f'attachment; filename="CIVIC-{Z}.json"'},
        )


@app.get("/api/v1/devices/{i}/history")
def history(i: str):
    with db(Z) as c:
        find(read(c), i)
        return tail(c, "history", 500, i)


@app.get("/api/v1/devices/{i}/decisions")
def decisions(i: str):
    with db(Z) as c:
        find(read(c), i)
        return [r for r in tail(c, "log", 200, i) if r["type"] == "Decision"]


@app.websocket("/api/v1/stream")
async def stream(ws: WebSocket):
    allowed=origins+(["http://127.0.0.1:5178"] if os.getenv("CIVIC_VELXIO")=="1" else [])
    if ws.headers.get("origin") not in allowed:
        return await ws.close(code=1008)
    await ws.accept()
    # Only the explicitly launched, loopback-only demo grants automatic access.
    demo_token = None
    if (os.getenv("CIVIC_LOCAL_DEMO") == "1" and DATA == ROOT / ".test-gateway"
            and ws.client and ws.client.host == "127.0.0.1"):
        demo_token = secrets.token_urlsafe(32)
        dashboard = ws.headers.get("origin") in origins
        roles = {"operator", "admin", "viewer"}
        requested = ws.query_params.get("demoRole")
        role = requested if dashboard and requested in roles else "operator"
        sessions["Bearer " + demo_token] = (role, math.inf)
    old = {}
    seq = 0
    try:
        while True:
            s = await asyncio.to_thread(snapshot)
            delta = {k: v for k, v in s.items() if old.get(k) != v or k not in old}
            if delta:
                await ws.send_json(
                    dict(type="snapshot" if not old else "delta", seq=seq, data=delta,
                         **({"demoToken": demo_token, "demoRole": role} if demo_token and not old else {}))
                )
                seq += 1
                old = s
            await asyncio.sleep(0.55)
            try:
                message = await asyncio.wait_for(ws.receive(), timeout=0.02)
                if message["type"] == "websocket.disconnect":
                    return
                requested = message.get("text")
                if demo_token and dashboard and requested in roles:
                    sessions.pop("Bearer " + demo_token, None)
                    demo_token = secrets.token_urlsafe(32)
                    role = requested
                    sessions["Bearer " + demo_token] = (role, math.inf)
                    await ws.send_json(dict(type="demoRole", demoRole=role, demoToken=demo_token))
            except asyncio.TimeoutError:
                pass
    except (WebSocketDisconnect, RuntimeError, OSError):
        return
    finally:
        if demo_token:
            sessions.pop("Bearer " + demo_token, None)


class Analog(Body):
    raw: int | None = Field(default=..., ge=0, le=1023, strict=True)


@app.post("/api/v1/devices/{i}/analog")
def analog(i: str, x: Analog, role=Depends(auth)):
    require(Z=="S4" and i in ("D1","D2","D3") and os.getenv("CIVIC_VELXIO")=="1","Home lab only",404)
    with db(Z) as c:
        s=read(c,True)
        d=find(s,i)
        d["analog"]=x.raw
        save(c,s)
        log(c,s,i,"Virtual ADC",dict(raw=x.raw,actor=role))
        return x


class Fault(Body):
    name: str
    enabled: bool


@app.post("/api/v1/devices/{i}/faults")
def faults(i: str, x: Fault, role=Depends(auth)):
    with db(Z) as c:
        s = read(c, True)
        d = find(s, i)
        require(x.name in d["manifest"]["faults"], "Unknown fault")
        f = set(d["faults"])
        (f.add if x.enabled else f.discard)(x.name)
        d["faults"] = sorted(f)
        save(c, s)
        log(c, s, i, "Fault", dict(x.model_dump(), role=role))
        return f


class Policy(Body):
    values: dict[str, float]


def check(d, p):
    require(p.keys() == d["policy"].keys(), "Fields must match the manifest")
    require(
        all(0 < v <= 10000 for v in p.values()) and p["low"] < p["high"],
        "Use positive thresholds with low < high",
    )
    require(
        all(p[k].is_integer() and p[k] <= 60 for k in ["debounce", "cooldown"]),
        "Whole seconds from 1 to 60",
    )
    k = d["manifest"]["kind"]
    if k == 1:
        require(
            p["low"] >= 5
            and p["high"] < p["critical"] <= 100
            and max(p["inflow"], p["outflow"]) <= 20,
            "Check tank limits",
        )
    if k == 2:
        require(3 * p["bank"] <= p["low"], "Reserve critical loads")
    if k in (5, 6, 9):
        require(
            p["high"] <= 100 and all(p[t].is_integer() for t in ("low", "high")),
            "Whole units up to 100",
        )
    if k == 4:
        require(
            3 <= p["low"] <= p["maximum"] <= 30 and p["maximum"].is_integer(),
            "Phase limits 3–30 s",
        )


@app.post("/api/v1/devices/{i}/policy/{operation}")
def policy(
    i: str, operation: Literal["validate", "update"], x: Policy, role=Depends(admin)
):
    with db(Z) as c:
        s = read(c, True)
        d = find(s, i)
        check(d, x.values)
        if operation == "update":
            d["policy"] = x.values
            d["revision"] += 1
            save(c, s)
            log(c, s, i, "Policy", dict(x.values, actor=role))
        return dict(valid=True, revision=d["revision"])


@app.post("/api/v1/devices/{i}/preview")
def preview(i: str):
    with db(Z) as c:
        s = read(c)
        d = find(s, i)
        require(d.get("frame"), "Await first observation", 409)
        return plan(s, i)


class Intent(Body):
    id: uuid.UUID


@app.post("/api/v1/devices/{i}/execute")
def execute(i: str, x: Intent, role=Depends(auth)):
    with db(Z) as c:
        s = read(c, True)
        d = find(s, i)
        key = str(x.id)
        prior = c.execute(
            "select device,status from intents where id=?", (key,)
        ).fetchone()
        if prior:
            require(prior[0] == i, "Key owned by another device", 409)
            return dict(id=key, status=prior[1])
        require(
            d.get("frame") and time.time() - d["at"] < 4, "Observation expired", 409
        )
        p = plan(s, i)
        opt = p["options"][1]
        if not opt["eligible"]:
            s["blocked"] += 1
            save(c, s)
            log(c, s, i, "Rejected", dict(id=key, reason=opt["reason"], role=role))
            c.commit()
            raise HTTPException(409, opt["reason"])
        enqueue(c, s, i, p, key, role)
        return dict(id=key, status="Pending")


class MeshProbe(Body):
    down:list[str]=Field(max_length=4)
    excluded:list[str]=Field(max_length=40)
    channel:Literal["Primary","R1","R2"]="Primary"


probe_lock=threading.Lock()


@app.post("/api/v1/devices/{i}/probe")
def mesh_probe(i:str,x:MeshProbe,role=Depends(auth)):
    from . import mesh, gateway
    from .velxio import ChipBus
    require(mesh.enabled and mesh.HOME.get(i)=="G"+Z[1],"Mesh device required",404)
    require(set(x.down)<=set(gateway.GATES),"Unknown receiver")
    require(probe_lock.acquire(False),"Another probe is running",409)
    try:
        plan=mesh.snapshot().get(i)
        require(plan,"No fresh radio topology",409)
        home=mesh.HOME[i]
        k=gateway.GATES.index(home)
        via=[]
        target=home
        if home in x.down:
            choice=next((p for p in plan["paths"] if p["gateway"] not in x.down
                         and not set(p["via"]).intersection(x.excluded)),None)
            if choice:
                target,via=choice["gateway"],choice["via"]
            else:
                target=next((g for g in gateway.GATES[k+1:]+gateway.GATES[:k] if g not in x.down),None)
        require(target,"No route",409)
        with db(Z) as c:
            d=find(read(c),i)
        p=dict(id="probe-"+uuid.uuid4().hex,origin=i,seq=time.time_ns()%256,
               payload=dict(value=int(d["feedback"]),alert=d["result"]["alert"],
                            valid=d["frame"]["valid"],available=d["frame"]["power"]))
        # Disposable chip network. No delivery to live peers, queues, counters or actuators.
        result=gateway.transmit(ChipBus(),target,dict(packet=p,channel=x.channel,rows=None,via=via))
        require(result["ok"],"Probe rejected",409)
        return dict(id=p["id"],hops=result["hops"],ms=result["ms"],channel=x.channel)
    finally:
        probe_lock.release()


class BrainRequest(Body):
    action: Literal["Auto","Observe","Benchmark","Disconnect","Reconnect","Fail gateway","Restore gateway"]


@app.post("/api/v1/devices/{i}/brain")
def brain_control(i:str, x:BrainRequest, role=Depends(auth)):
    from .brain import replay
    require(os.getenv("CIVIC_VELXIO")=="1","Velxio lab only",404)
    report=None
    if x.action=="Benchmark":
        with db(Z) as c:
            snap=read(c)
        require("frame" in find(snap,i),"Waiting for first sample")
        report=replay(snap,i)
    with db(Z) as c:
        s=read(c,True)
        d=find(s,i)
        if report:
            require(s["epoch"]==snap["epoch"],"System reset during replay",409)
            d["benchmark"]=report
        elif x.action in ("Fail gateway","Restore gateway"):
            marker=DATA/("G"+Z[1]+".offline")
            if x.action=="Fail gateway":
                marker.touch()
            else:
                marker.unlink(missing_ok=True)
        elif x.action in ("Disconnect","Reconnect"):
            s["radio"]["partition"]=x.action=="Disconnect"
        else:
            s["brainMode"]=x.action
        log(c,s,i,"Brain control",dict(actor=role,action=x.action,report=report))
        save(c,s)
    return report or dict(action=x.action)


class Radio(Body):
    partition: bool = False
    loss: int = Field(default=0, ge=0, le=100)
    duplicate: bool = False
    latency: int = Field(default=300, ge=0, le=8000)
    bandwidth: int = Field(default=4096, ge=128, le=32000)
    queue: int = Field(default=48, ge=1, le=256)


@app.post("/api/v1/transport")
def configure(x: Radio, role=Depends(auth)):
    with db(Z) as c:
        s = read(c, True)
        s["radio"] = x.model_dump()
        save(c, s)
        log(c, s, Z, "Radio", dict(s["radio"], actor=role))
        return x


@app.post("/api/v1/scenarios/{action}")
def scenario(
    action: Literal[
        "pause", "play", "step", "reset", "storm", "offline", "online", "crash", "cycle"
    ],
    role=Depends(auth),
):
    with db(Z) as c:
        s = read(c, True)
        if action in ("reset", "storm"):
            s = reset(c, Z, role)
            (DATA/("G"+Z[1]+".offline")).unlink(missing_ok=True)
            s["demo"] = action == "storm"
        if action in ("pause", "play", "step"):
            s["paused"] = action != "play"
            s["steps"] = int(action == "step")
        if action in ("online", "offline"):
            s["wan"] = action == "online"
        if action == "cycle":
            require(role == "admin", "Admin required", 403)
            if not any(e["source"] == "B3" for e in s["graph"]):
                s["graph"].append(
                    dict(
                        templates()[3],
                        source="B3",
                        target="A1",
                        condition="Cycle drill",
                        version=s["version"] + 1,
                    )
                )
                version(c, s)
        if action == "crash":
            require(role == "admin", "Admin required", 403)
            threading.Timer(0.6, lambda: (DATA / (Z + ".crash")).touch()).start()
        save(c, s)
        log(c, s, Z, "Scenario", dict(action=action, role=role))
        return dict(action=action)


class Register(Body):
    profile: str
    id: str = Field(pattern=r"^[A-Z][A-Z0-9]{2,7}$")
    location: str = Field(min_length=2, max_length=40)


@app.post("/api/v1/devices")
def register(x: Register, role=Depends(admin)):
    with db(Z) as c:
        s = read(c, True)
        m = PROFILES.get(x.profile)
        require(
            m
            and m["zone"] == Z
            and x.id not in s["devices"]
            and x.id.startswith(x.profile)
            and len(s["devices"]) < 10,
            "Use a unique profile-prefixed ID in this zone, up to ten devices",
        )
        s["devices"][x.id] = instance(
            dict(
                m,
                id=x.id,
                location=x.location,
                owner=Z + " / " + x.location,
                profile=x.profile,
            )
        )
        save(c, s)
        log(c, s, x.id, "Registered", x.model_dump())
        return x


def proposals(s):
    return [
        dict(
            e, target=i, version=s["version"] + 1, provenance="Local manifest template"
        )
        for i, d in s["devices"].items()
        for e in templates()
        if d["manifest"].get("profile") == e["target"]
        and not any(
            link["source"] == e["source"] and link["target"] == i for link in s["graph"]
        )
    ]


@app.get("/api/v1/proposals")
def discover():
    with db(Z) as c:
        return proposals(read(c))


@app.post("/api/v1/approve/{source}/{target}")
def approve(source: str, target: str, role=Depends(admin)):
    with db(Z) as c:
        s = read(c, True)
        edge = next(
            (
                e
                for e in proposals(s)
                if e["source"] == source and e["target"] == target
            ),
            None,
        )
        require(edge, "No matching template")
        s["graph"].append(edge)
        version(c, s)
        save(c, s)
        log(c, s, target, "Approved", edge)
        return edge



@app.get("/api/v1/latency")
def latency():
    from .recovery import metrics
    return metrics(Z)


class Silence(Body):
    seconds: Literal[0,15,30,60]


@app.post("/api/v1/devices/{i}/silence")
def silence(i:str,x:Silence,role=Depends(auth)):
    with db(Z) as c:
        s=read(c,True)
        d=find(s,i)
        now=time.time()
        if x.seconds:
            require(not d.get("muteUntil"),"Already disconnected",409)
            d.update(mutedAt=now,muteUntil=now+x.seconds,connected=False)
            d.pop("restored",None)
        else:
            require(bool(d.pop("muteUntil",None)),"Already connected",409)
            d["restored"]=now
            d["connected"]=False
        log(c,s,i,"Telemetry drill",dict(seconds=x.seconds,actor=role))
        save(c,s)
    return x


@app.get("/api/v1/predictions")
def predictions():
    require(Z=="S1","Use the S1 gateway",404)
    from .prediction import report
    return report()

from . import billing
billing.install(app, auth, admin, lambda: Z)

app.mount("/assets", StaticFiles(directory=dist / "assets", check_dir=False))


@app.get("/{path:path}", include_in_schema=False)
def index(path: str):
    require(not path.startswith("api/"), "Unknown route", 404)
    return FileResponse(dist / "index.html")


if __name__ == "__main__":
    Z = sys.argv[1]
    recovered = float(os.getenv("CIVIC_RECOVER", "0"))
    if recovered:
        with db(Z) as c:
            s = read(c, True)
            s["recovery"] = round(time.time() - recovered, 2)
            save(c, s)
            log(c, s, Z, "Recovered", s["recovery"])
    threading.Thread(target=evaluate, args=(Z,), daemon=True).start()
    if Z=="S4":
        threading.Thread(target=billing.worker, daemon=True).start()
    if Z=="S1":
        from .prediction import poll,monitor
        threading.Thread(target=monitor,daemon=True).start()
        threading.Thread(target=poll,daemon=True).start()
    uvicorn.run(app, host="127.0.0.1", port=PORT + ZONES.index(Z), access_log=False)
