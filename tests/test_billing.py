import json
import threading
import time
import uuid
from decimal import Decimal
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest
from fastapi.testclient import TestClient
from services.edge import store, billing, api

URL = "/api/v1/billing"
PHONE = "+12025550113"
PLAN = dict(rate=10, spend=50, units=2, days=3, recharge=100)


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(store, "DATA", tmp_path)
    monkeypatch.setattr(api, "Z", "S4")
    monkeypatch.setattr(api, "sessions", {"operator": ("operator", time.time()+120),
                                        "admin": ("admin", time.time()+120)})
    store.setup()
    with TestClient(api.app, headers={"Authorization": "admin"}) as c:
        yield c


def post(c, path, **data):
    r = c.post(URL+path, json=data)
    assert r.status_code == 200, r.text


def change(c, i, kind, amount, key=None):
    post(c, "/"+i+"/change", kind=kind, amount=amount, key=key or str(uuid.uuid4()))


def activate(c, i="D1", plan=PLAN):
    post(c, "/owner", name="Demo", phone=PHONE)
    post(c, "/"+i+"/plan", **plan)
    change(c, i, "credit", 100)


def test_prepaid(client):
    activate(client)
    key = str(uuid.uuid4())
    for _ in range(2):
        change(client, "D1", "usage", 2, key)
    change(client, "D1", "usage", 10)
    state = client.get(URL).json()
    m = state["home"]["meters"]["D1"]
    assert Decimal(m["balance"]) == 0 and Decimal(m["cost"]) == 100
    assert Decimal(m["used"]) == 12
    alerts = [r for r in state["events"] if r["status"]]
    assert len(alerts)==1 and alerts[0]["status"]=="Preview"
    assert "Usage limit" in alerts[0]["text"]
    change(client, "D1", "credit", 1)
    change(client, "D1", "usage", .2)
    assert any("Credit exhausted" in r["text"] for r in client.get(URL).json()["events"])


def test_sampling(client):
    for i in billing.METERS:
        activate(client,i)
    change(client,"D3","flow",3.6)
    with store.db("S4") as c:
        s = store.read(c, True)
        for i, value in zip(billing.METERS,[3600,6,98]):
            s["devices"][i]["frame"] = dict(x=value, power=True,valid=True,fresh=True)
        billing.sample(c,s)
        billing.sample(c,s)
        s["tick"]+=1
        s["devices"]["D2"]["frame"]["valid"]=False
        s["devices"]["D1"]["frame"]["power"]=False
        billing.sample(c,s)
    state = client.get(URL).json()["home"]["meters"]
    assert [Decimal(state[i]["total"]) for i in billing.METERS] == list(map(Decimal,[".001",".1",".002"]))
    assert state["D2"]["reading"] is None
    change(client,"D3","flow",0)


def test_permissions(client,monkeypatch):
    client.headers["Authorization"]="operator"
    assert client.get(URL,headers={"Authorization":""}).status_code==401
    assert client.post(URL+"/gateway", json={}).status_code==403
    assert client.post(URL+"/owner",json=dict(name="x",phone="foo")).status_code==403
    client.headers["Authorization"]="admin"
    assert client.post(URL+"/owner",json=dict(name="x",phone="foo")).status_code==422
    monkeypatch.setattr(api,"Z","S1")
    assert client.get(URL).status_code==404


def test_local_gateway(client):
    requests=[]
    class Receiver(BaseHTTPRequestHandler):
        def do_POST(self):
            requests.append((self.headers["Authorization"],json.loads(self.rfile.read(int(self.headers["Content-Length"])))))
            self.send_response(200 if len(requests)==1 else 503)
            self.end_headers()
    activate(client, "D2", dict(PLAN, units=99))
    client.headers["Authorization"]="admin"
    with HTTPServer(("127.0.0.1",0),Receiver) as server:
        threading.Thread(target=server.serve_forever,daemon=True).start()
        try:
            post(client,"/gateway",url=f"http://127.0.0.1:{server.server_port}/",token="fake-key",phone=PHONE)
            assert "fake-key" not in client.get(URL).text
            for _ in range(2):
                change(client,"D2","credit",100)
                change(client,"D2","usage",5)
                billing.dispatch()
                billing.dispatch()
            assert len(requests)==2
            key,msg=requests[0]
            assert key=="fake-key" and msg["to"]==PHONE
            assert "Spend limit" in msg["message"] and "Recharge Rs 100.00 by" in msg["message"]
            assert [e["status"] for e in client.get(URL).json()["events"] if e["status"]]==["Rejected HTTP 503","Accepted"]
            post(client,"/owner",name="Demo",phone="+12025550114")
            assert client.get(URL).json()["endpoint"] is None
        finally:
            server.shutdown()


def test_house_isolation(client, monkeypatch):
    activate(client)
    second = dict(number="12-B",name="Second owner",phone="+12025550114")
    post(client,"/homes",**second)
    assert client.post(URL+"/homes",json=second).status_code==409
    post(client,"/D1/plan?house=2",**dict(PLAN,rate=5))
    for kind,amount in [("credit",100),("flow",3600)]:
        post(client,"/D1/change?house=2",kind=kind,amount=amount,key=str(uuid.uuid4()))
    with store.db("S4") as c:
        s=store.read(c,True)
        s["devices"]["D1"]["frame"]=dict(x=0,power=True,valid=True,fresh=True)
        billing.sample(c,s)
    def get(h):
        return client.get(URL+"?house="+str(h)).json()
    assert Decimal(get(2)["home"]["meters"]["D1"]["used"])==Decimal(".001")
    assert Decimal(get(1)["home"]["meters"]["D1"]["used"])==0
    recipients=[]
    def send(url,**kwargs):
        recipients.append((kwargs["json"]["to"],kwargs["headers"]["Authorization"]))
        return billing.httpx.Response(200)
    monkeypatch.setattr(billing.httpx,"post",send)
    for h,phone in [(1,PHONE),(2,second["phone"])]:
        post(client,"/gateway?house="+str(h),phone=phone,url=billing.CLOUD,token="token"+str(h))
        post(client,"/D1/change?house="+str(h),kind="usage",amount=3,key=str(uuid.uuid4()))
        billing.dispatch()
    assert recipients==[(PHONE,"token1"),(second["phone"],"token2")]
    assert not any("12-B" in e["text"] for e in get(1)["events"])
    assert Decimal(get(1)["home"]["meters"]["D1"]["balance"])==70
    assert Decimal(get(2)["home"]["meters"]["D1"]["balance"])==Decimal("84.995")
    post(client,"/disable?house=2")
    assert get(1)["endpoint"] and not get(2)["endpoint"]
    client.headers["Authorization"]="operator"
    state=get(2)
    assert len(state["homes"])==2 and state["home"]["name"]==second["name"]
    assert "phone" not in state["home"] and not get(1)["endpoint"] and not state["events"]
    for path,data in [("/homes",second),("/owner",second),("/D1/plan",PLAN),
                      ("/D1/change",dict(kind="credit",amount=42,key=str(uuid.uuid4()))),
                      ("/disable",{}),("/gateway",dict(phone=PHONE,url=billing.CLOUD,token="dummy"))]:
        assert client.post(URL+path+"?house=2",json=data).status_code==403


def test_building_location(client):
    activate(client)
    post(client,"/homes",number="79",name="Second",phone="+12025550119")
    loc=dict(site="D2",building=5)
    post(client,"/location?house=2",**loc)
    assert client.post(URL+"/location?house=2",json=dict(site="D2",building=999999)).status_code==422
    client.headers["Authorization"]="operator"
    assert client.post(URL+"/location?house=2",json=dict(site="C1",building=0)).status_code==403
    homes=client.get(URL).json()["homes"]
    assert homes[1]["location"]==loc and homes[0]["location"]!=loc
