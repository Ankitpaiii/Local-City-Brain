from services.edge import store, unified
from services.edge.node import tick
from services.edge.planner import plan


def test_forest_on_live_ticks(tmp_path,monkeypatch):
    monkeypatch.setattr(store,"DATA",tmp_path)
    store.setup()
    keys=store.keys()["radio"]
    seen=set()
    for z in store.ZONES:
        with store.db(z) as c:
            s=store.read(c,True)
            for _ in range(10):
                tick(c,s,keys)
            for i,d in s["devices"].items():
                result=plan(s,i)["cascade"]["prediction"]
                assert len(d["window"]["values"])==9
                assert result["state"] in ("Monitoring","Watch","Early warning","Threshold reached")
                if "score" in result:
                    assert 0<=result["score"]<=1
                seen.add(i)
    assert seen==set(unified.load()["ids"])


def test_advisory_requires_growth_and_valid_history():
    d=dict(frame=dict(x=56,critical=70,fault=False,kind=1,power=True,valid=True,fresh=True),
           revision=1,links=[dict(fresh=False,observed=dict(alert=True))])
    s=dict(epoch="boot",version=1)
    for t in range(9):
        s["tick"]=t
        d["frame"]["x"]=40+2*t
        unified.observe(s,d)
    path=[[58+2*k,1] for k in range(6)]
    p=unified.assess(d,"A1",path)
    assert p["advisory"] and p["fresh"]==0
    assert not unified.assess(d,"A1",[[50,1]]*6)["advisory"]
    s["tick"]+=1
    d["frame"]["valid"]=False
    unified.observe(s,d)
    assert "score" not in unified.assess(d,"A1",path)
    d["frame"]["valid"]=True
    s["tick"]+=1
    unified.observe(s,d)
    assert len(d["window"]["values"])==1
