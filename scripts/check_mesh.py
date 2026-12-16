"""Opt-in local demo gateway drill. Run while no other user is injecting faults."""
from pathlib import Path
import httpx
import time
import json

base=Path(__file__).resolve().parents[1]/".test-gateway"
clients={}
groups={"S1":["A1","A3","C2"],"S2":["A2","C1","C3"],"S3":["B1","B2","B3"],"S4":["D1","D2","D3"]}
for z,url in json.loads((base/"ports.json").read_text()).items():
    assert url=="http://127.0.0.1:920"+z[1]
    c=httpx.Client(base_url=url+"/api/v1/",trust_env=False,timeout=10)
    password=json.loads((base/"credentials.json").read_text())[z]["operator"]
    token=c.post("login",json=dict(role="operator",password=password)).raise_for_status().json()["token"]
    c.headers["Authorization"]="Bearer "+token
    clients[z]=c
    s=c.get("systems").raise_for_status().json()
    assert not s["routes"]["failed"] and not any(d["faults"] for d in s["devices"].values())
    assert s["devices"][groups[z][0]]["route"]["mesh"]["paths"]


def gate(z,down):
    clients[z].post("devices/"+groups[z][0]+"/brain",json=dict(action="Fail gateway" if down else "Restore gateway")).raise_for_status()


def verify(z,ids,minimum):
    start=time.time()
    waiting=set(ids)
    while waiting and time.time()-start<35:
        for i in list(waiting):
            packets=clients[z].get("journeys/"+i).raise_for_status().json()["packets"]
            for p in packets:
                hops=p.get("hops",[])
                if p["sent"]<start or len(hops)<minimum or len(p["peers"])!=3 or not all(x["status"]=="ACK" for x in p["peers"].values()):
                    continue
                if (p["gateway"]=="G"+z[1])!=(minimum==1):
                    continue
                assert len({h["digest"] for h in hops})==1
                assert all(h["rx"]&2 and h["tx"]&1 for h in hops)
                assert [h["source"] for h in hops]+[p["gateway"]]==[i]+[h["to"] for h in hops]
                print(p["seq"],i,*[h["to"] for h in hops],"ACK",max(x["ms"] for x in p["peers"].values()),"ms",flush=True)
                waiting.remove(i)
                break
        if waiting:
            time.sleep(.4)
    assert not waiting,waiting


for zone,devices in groups.items():
    try:
        gate(zone,True)
        verify(zone,devices,2)
    finally:
        gate(zone,False)
    verify(zone,devices,1)
try:
    gate("S1",True)
    gate("S3",True)
    verify("S1",["C2"],3)
finally:
    gate("S1",False)
    gate("S3",False)
verify("S1",["C2"],1)
