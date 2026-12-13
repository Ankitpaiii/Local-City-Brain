"""Single shared edge forest. No training framework on the gateway."""
import json
import statistics
import struct
from functools import lru_cache
from .store import ROOT

@lru_cache(maxsize=1)
def load():
    return json.loads((ROOT/"profiles/unified.json").read_text())

def vote(model, features):
    total=0.
    for tree in model["trees"]:
        n=0
        while tree[n][0]>=0:
            f,cut,left,right=tree[n]
            n=left if features[f]<=cut else right
        total+=tree[n][1]
    return total/len(model["trees"])


def observe(s, d):
    """Exactly one normalized observation per real tick, never a planner fork."""
    frame = d["frame"]
    fields = {1:"critical",5:"dark"}
    limit = frame.get(fields.get(frame["kind"],"high"),0)
    key = [s["epoch"],d["revision"],s["version"],limit]
    history = d.get("window",{})
    if (history.get("key") != key or history.get("tick") != s["tick"]-1):
        history = {"key":key,"values":[]}
    if not (limit>0 and frame["power"] and frame["valid"] and frame["fresh"]) or d.get("muteUntil"):
        history["values"] = []
    else:
        x = frame["x"]/limit
        if frame["kind"]==5:
            x=2-x
        history["values"]=(history["values"]+[max(-3.,min(4.,x))])[-9:]
    history["tick"]=s["tick"]
    d["window"]=history


def assess(d,i,path):
    frame=d["frame"]
    hist=d.get("window",{}).get("values",[])
    if not hist or d.get("muteUntil"):
        return dict(state="No valid samples")
    if hist[-1]>=1:
        return dict(state="Threshold reached")
    if len(hist)<9:
        return dict(state=f"Collecting samples ({len(hist)}/9)")
    try:
        model=load()
        if i not in model["ids"]:
            return dict(state="Unsupported device")
        fresh=[e for e in d["links"] if e["fresh"]]
        hot=sum(bool(e["observed"].get("alert")) for e in fresh)
        features=[hist[-1],hist[-1]-hist[4],hist[-1]-hist[0],
                  sum(hist)/9,statistics.pstdev(hist),max(hist),hot,len(fresh)]
        features.extend(key==i for key in model["ids"])
        fmt=f"{len(features)}f"
        score=vote(model,struct.unpack(fmt,struct.pack(fmt,*features)))
        threshold=model["limits"][i]
    except (OSError,ValueError,KeyError,IndexError,TypeError,ZeroDivisionError):
        return dict(state="Forest unavailable")
    watch=score>=threshold
    # Require both measured and simulated growth before forwarding early flood warnings.
    advisory=False
    if watch and i=="A1" and path and hist[-1]>hist[4] and not frame["fault"]:
        slope=(path[-1][0]-frame["x"])/len(path)
        advisory=slope>0 and frame["x"]+slope*model["horizon"]>=frame["critical"]
    return dict(state="Early warning" if advisory else "Watch" if watch else "Monitoring",
                score=score,threshold=threshold,horizon=model["horizon"],fresh=len(fresh),
                upstream=hot,advisory=advisory)
