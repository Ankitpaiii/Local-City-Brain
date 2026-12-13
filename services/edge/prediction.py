"""15 minute dynamic binary network. Priors are assumptions, not measured city rates."""
import csv, json, math, random, time, urllib.request
from functools import lru_cache
from .store import DATA, db, read, ZONES, log

URL="https://api.open-meteo.com/v1/forecast?latitude=12.931&longitude=77.621&current=rain&timeformat=unixtime"
weather={}
EVENTS=("overflow","waterlogging","congestion","delay")
# Conditional prior means indexed by upstream event. Effective strength = four observations.
PRIORS=((.02,.45,.12),(.03,.63),(.12,.72),(.06,.57))

def poll():
    global weather
    while True:
        try:
            with db("S1") as c:
                online=read(c)["wan"]
            if online:
                with urllib.request.urlopen(URL,timeout=7) as res:
                    r=json.load(res)["current"]
                if r["interval"]==900 and math.isfinite(r["rain"]) and r["rain"]>=0:
                    weather=dict(mm=r["rain"],time=r["time"])
            else:
                weather={}
        except (OSError,ValueError,KeyError,TypeError):
            pass
        time.sleep(300 if weather else 60)

def rain_band(mm):
    return 1 if mm>=2.5 else 2 if mm>0 else 0

def context(i,parent,previous):
    return i,int(parent),int(previous)

def chance(counts,k):
    i,parent,prev=k
    mean=PRIORS[i][parent]
    if prev: mean+=.55*(1-mean)
    positives,total=counts.get(k,(0,0))
    return (positives+4*mean)/(total+4)

def simulate(counts,rain,previous,draws=4000):
    rng=random.Random(412)
    totals=[0]*4
    for _ in range(draws):
        parent=rain_band(rain)
        for i,prev in enumerate(previous):
            parent=rng.random()<chance(counts,context(i,parent,prev))
            totals[i]+=parent
    return [v/draws for v in totals]

@lru_cache(maxsize=2)
def calibrate(path,mtime):
    if not mtime:return {},{"rows":0}
    rows=[]
    with open(path,encoding="utf-8-sig") as file:
        for row in csv.DictReader(file):
            stamp=int(row["unix"])
            mm=float(row["rain_mm"])
            events=[int(row[e]) for e in EVENTS]
            if not math.isfinite(mm) or mm<0 or any(e not in (0,1) for e in events) or (rows and stamp<=rows[-1][0]):
                raise ValueError("Invalid incident series")
            rows.append((stamp,mm,events))
    pairs=[(a,b) for a,b in zip(rows,rows[1:]) if b[0]-a[0]==900]
    if len(pairs)<10:raise ValueError("Need at least ten consecutive pairs")
    split=int(.8*len(pairs))
    counts={}
    def learn(a,b):
        parent=rain_band(a[1])
        for i,event in enumerate(b[2]):
            k=context(i,parent,a[2][i])
            yes,n=counts.get(k,(0,0))
            counts[k]=(yes+event,n+1)
            parent=event
    for a,b in pairs[:split]:learn(a,b)
    errors=[0.]*4
    for a,b in pairs[split:]:
        # Exact marginalization avoids sampling noise in the held-out score.
        p=0.
        for i,prev in enumerate(a[2]):
            p=chance(counts,context(0,rain_band(a[1]),prev)) if i==0 else sum(weight*chance(counts,context(i,v,prev)) for v,weight in enumerate((1-p,p)))
            errors[i]+=(p-b[2][i])**2
    test=len(pairs)-split
    for a,b in pairs[split:]:learn(a,b)
    return counts,dict(rows=len(rows),train=split,test=test,brier=[round(e/test,4) for e in errors])

def report():
    states={}
    for zone in ZONES:
        with db(zone) as c:states[zone]=read(c)
    now=time.time()
    devices={i:d for s in states.values() for i,d in s["devices"].items()}
    data=weather.copy() if states["S1"]["wan"] else {}
    if not states["S1"]["wan"]:data={}
    if not 0<=now-data.get("time",0)<1800:data={}
    path=DATA/"incidents.csv"
    try:
        counts,validation=calibrate(path,path.stat().st_mtime_ns if path.exists() else 0)
    except (OSError,ValueError,KeyError,TypeError,csv.Error):
        counts,validation={},dict(rows=0,error="Invalid incident file")
    edges=[e for z,s in states.items() for e in s["graph"] if e["owner"]==z]
    seen={"A1"}
    for _ in range(len(devices)):
        seen.update([e["target"] for e in edges if e["source"] in seen])
    result=dict(weather=data,validation=validation,exposed=sorted(seen-{"A1"}),draws=4000)
    for i in ("A1","A3","B1"):
        d=devices[i]
        if d.get("muteUntil") or not d.get("frame",{}).get("valid") or not d["frame"]["power"] or now-d["at"]>5:
            return dict(result,issue=i+" unavailable or stale")
    drain,road,traffic=[devices[i] for i in ("A1","A3","B1")]
    injected="Rainfall" in drain["faults"]
    if not injected and not data:return dict(result,issue="Waiting for fresh rainfall data")
    previous=[drain["frame"]["x"]>=drain["policy"]["critical"],road["frame"]["x"]>=road["policy"]["high"],
              traffic["frame"]["x"]>=traffic["policy"]["high"],False]
    risks=simulate(counts,2.5 if injected else data["mm"],previous)
    return dict(result,injected=injected,risks=risks,previous=previous)

def monitor():
    """Audit material changes even when no browser is connected."""
    import logging
    last=None
    while True:
        try:
            r=report()
            flags=[e for e,p in zip(EVENTS,r.get("risks",[])) if p>=.4]
            band=rain_band(r["weather"].get("mm",0))
            key=(r.get("issue"),r.get("injected"),band,flags)
            if last!=key:
                with db("S1") as c:
                    s=read(c,True)
                    log(c,s,"A1","Forecast advisory",dict(check=flags,estimate=r))
                last=key
        except Exception:
            logging.exception("Forecast monitor unavailable")
        time.sleep(10)
