import time
import pytest
from services.edge import mesh, gateway


def topology():
    return {i:dict(reason="",cost=10) for i in mesh.POINTS}


@pytest.mark.parametrize("origin",mesh.POINTS)
def test_reach_every_module(origin):
    nodes=topology()
    options=mesh.paths(origin,nodes)
    assert options and options[0]["cost"]==min(p["cost"] for p in options)
    for r in options:
        hops=[origin,*r["via"]]
        assert len(set(hops))==len(hops)<=4
        assert mesh.HOME[hops[-1]]==r["gateway"]!=mesh.HOME[origin]
        assert sum(mesh.NEAR[a][b] for a,b in zip(hops,hops[1:]))==r["meters"]


def test_risk_and_disconnection():
    nodes=topology()
    first=mesh.paths("B1",nodes)[0]["via"][0]
    nodes[first]["cost"]+=1000
    assert mesh.paths("B1",nodes)[0]["via"][0]!=first
    for i in mesh.NEAR["B1"]:
        nodes[i]["reason"]="Isolated"
    assert not mesh.paths("B1",nodes)


def test_estimate():
    now=time.time()
    assert mesh.estimation("A1",[],[("A1b",1,8),("A1c",1,12)])["value"]==10
    assert mesh.estimation("A1",[(now,2),(now,40),(now,3)],[])["value"]==3
    assert "value" not in mesh.estimation("A1",[(now-20,9)]*5,[])
    for i in ("D3","B3","C2"):
        assert "value" not in mesh.estimation(i,[],[("x",1,4)])


def test_shared_budget(monkeypatch):
    monkeypatch.setattr(mesh,"uses",{i:mesh.deque() for i in mesh.POINTS})
    for _ in range(mesh.CAP-1):
        assert mesh.allocate(["B1"],True)
    assert not mesh.allocate(["D1","B1"],True)
    assert mesh.free("D1")==mesh.CAP
    assert mesh.allocate(["B1"],False)
    assert not mesh.allocate(["B1"],False)


def test_bad_routes_and_corruption():
    class Corrupt:
        def send(self,*args,**kwargs):
            return dict(ok=True,frame="00")
    for path in [["A1"],["B3"],["A2","A1"],["A2"]]:
        with pytest.raises(ValueError):
            gateway.transmit(Corrupt(),"G2",dict(packet=dict(origin="A1"),channel="Primary",rows=[[1,1.,2.,1,0]],via=path))
