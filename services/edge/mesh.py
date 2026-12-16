"""Bellandur software mesh. Only radio.py owns allocations and measured link history."""
from collections import deque
from threading import Lock
import heapq
import json
import math
import os
import statistics
import time
from .store import ROOT, DATA, PROFILES, ZONES, db, read, encode

CONFIG = json.loads((ROOT / "profiles/mesh.json").read_text())
POINTS = CONFIG["points"]
CAP = CONFIG["capacity"]
HOME = {i:"G"+p["zone"][1] for i,p in PROFILES.items()}
enabled = os.getenv("CIVIC_MESH") == "1"
uses = {i:deque() for i in POINTS}
records = {}
lock = Lock()


def distance(i,j):
    x,y = POINTS[i]
    a,b = POINTS[j]
    return round(math.hypot((x-a)*108500,(y-b)*111200))


NEAR = {i:{j:distance(i,j) for j in POINTS if j!=i and distance(i,j)<=CONFIG["radius"]} for i in POINTS}


def free(i):
    q=uses[i]
    while q and q[0]<time.monotonic()-1:
        q.popleft()
    return CAP-len(q)


def allocate(path,archive):
    with lock:
        if any(free(i)<=int(archive) for i in path):
            return False
        for i in path:
            uses[i].append(time.monotonic())
        return True


def record(path,g,ms,ok):
    with lock:
        for i in [*path,g]:
            records.setdefault(i,deque(maxlen=32)).append((ms,ok))


def penalty(k):
    rows=list(records.get(k,()))
    if not rows:
        return 0
    return min(500,statistics.mean(x[0] for x in rows))+300*sum(not x[1] for x in rows)/len(rows)


def eligible(s,d):
    f=d.get("frame",{})
    if s["paused"] or time.time()-s["heartbeat"]>3:
        return "Worker stale"
    if s["radio"]["partition"] or d.get("muteUntil") or not d.get("connected",True):
        return "Isolated"
    if not f.get("power") or not f.get("valid") or not f.get("fresh"):
        return "Invalid or unpowered"
    if {"Radio loss","Power loss","Sensor dropout","Detector fault","Stale meter"}.intersection(d["faults"]):
        return "Impaired"
    if d.get("brain",{}).get("service") is False:
        return "Service unavailable"
    return ""


def estimation(i,hist,peers):
    # Never substitute a prediction into a frame, actuator, alarm or utility ledger.
    if i in ("D3","C2","B3"):
        return {"reason":"Safety-sensitive input. Independent verification required."}
    if peers:
        weights=[1/max(1,p[1]) for p in peers]
        value=sum(p[2]*w for p,w in zip(peers,weights))/sum(weights)
        return dict(value=round(value,3),source="Compatible neighbours",support=len(peers),confidence="Low" if len(peers)<2 else "Multiple sources")
    hist=[row for row in hist if 0<=time.time()-row[0]<=15]
    if len(hist)<3:
        return {"reason":"No compatible neighbour or recent valid history."}
    # A short hold estimate is preferable to extrapolating an unconstrained slope.
    return dict(value=round(statistics.median(x[1] for x in hist),3),
                source="Local median",support=len(hist),confidence="Low",age=round(time.time()-hist[0][0],1))


def discover():
    nodes={}
    histories={}
    colocated={i:[] for i in POINTS}
    for z in ZONES:
        with db(z) as c:
            s=read(c)
            for i,d in s["devices"].items():
                if i not in POINTS:
                    profile=d["manifest"].get("profile")
                    location=d["manifest"]["location"].strip().casefold()
                    if (profile in POINTS and location and location==PROFILES[profile]["location"].strip().casefold()
                            and not d["faults"] and not eligible(s,d)):
                        colocated[profile].append((i,0,d["frame"]["x"]))
                    continue
                r=s["radio"]
                forecast=(((d.get("plan") or {}).get("cascade") or {}).get("prediction") or {})
                score=forecast.get("score")
                watch=score is not None and score>=forecast.get("threshold",1)
                reason=eligible(s,d)
                with lock:
                    left=free(i)
                    measured=round(penalty(i),2)
                if left<=0 and not reason:
                    reason="Capacity exhausted"
                energy=bool(i=="A2" and ("Grid outage" in d["faults"] or d.get("battery",100)<=12))
                load=CAP-left
                cost=round(25+measured+load*20+r["loss"]*3+r["latency"]/10+150*watch+200*energy+100*bool(d["result"]["alert"]),2)
                nodes[i]=dict(reason=reason,watch=watch,score=score,energy=energy,free=left,
                              cost=cost,measured=measured,value=d["frame"]["x"])
                histories[i]=c.execute("select ts,value from journal where device=? and valid=1 order by tick desc limit 5",(i,)).fetchall()
    for i,node in nodes.items():
        peers=[(j,metres,nodes[j]["value"]) for j,metres in NEAR[i].items()
               if j in nodes and not nodes[j]["reason"] and PROFILES[j]["kind"]==PROFILES[i]["kind"]]
        peers.extend(colocated[i])
        node["estimate"]=estimation(i,histories[i],peers)
        if peers and "value" in node["estimate"]:
            node["estimate"]["ids"]=[p[0] for p in peers]
    return nodes


def paths(i,nodes):
    """Bounded uniform-cost search over simple paths. End at the last relay's receiver."""
    heap=[(0,(),i,0)]
    result=[]
    while heap:
        cost,path,last,metres=heapq.heappop(heap)
        if path and HOME[last]!=HOME[i]:
            g=HOME[last]
            result.append(dict(via=list(path),gateway=g,meters=metres,cost=round(cost+penalty(g),2)))
        if len(path)>=3:
            continue
        for j,m in NEAR[last].items():
            if j==i or j in path or j not in nodes or nodes[j]["reason"]:
                continue
            heapq.heappush(heap,(cost+m+nodes[j]["cost"],path+(j,),j,metres+m))
    # Include both the shortest path and disjoint alternatives for every reachable peer.
    result.sort(key=lambda r:(r["cost"],r["via"]))
    return result


def refresh():
    from .gateway import available, disabled, GATES
    nodes=discover()
    down=[g for g in GATES if disabled(g) or available(g) is False]
    entries={}
    for i,n in nodes.items():
        choices=paths(i,nodes)
        entries[i]=dict(site=CONFIG["site"],radius=CONFIG["radius"],capacity=CAP,
            down=down,estimate=n["estimate"],watch=n["watch"],score=n["score"],
            neighbours=[dict(id=j,meters=m,**{k:nodes[j][k] for k in ("free","reason","watch","energy","cost","measured")})
                        for j,m in sorted(NEAR[i].items(),key=lambda x:x[1]) if j in nodes],
            paths=choices)
    tmp=DATA/"mesh.tmp"
    tmp.write_text(encode(dict(at=time.time(),entries=entries)))
    for attempt in range(6):
        try:
            tmp.replace(DATA/"mesh.json")
            break
        except PermissionError:  # Windows can hold the previous snapshot open for a read.
            if attempt==5:
                raise
            time.sleep(.01)


_cached=(None,None)
def snapshot():
    global _cached
    try:
        path=DATA/"mesh.json"
        stamp=(path,path.stat().st_mtime_ns)
        previous,data=_cached
        if stamp!=previous:
            data=json.loads(path.read_bytes())
            _cached=(stamp,data)
        if 0<=time.time()-data["at"]<4:
            return data["entries"]
    except (OSError,ValueError,KeyError):
        pass
    return {}
