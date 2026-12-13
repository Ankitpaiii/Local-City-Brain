"""S4 virtual prepaid meters. Only the API worker talks to the SMS gateway."""
import ipaddress
import json
import logging
import sqlite3
import time
import uuid
from datetime import date, timedelta
from decimal import Decimal as D
from typing import Literal
from urllib.parse import urlsplit

import httpx
from fastapi import Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from .store import db, encode, ROOT

BUILDINGS = json.loads((ROOT/"profiles/buildings.json").read_text())
SITES = list(BUILDINGS)

def address(h):
    site = SITES[h % len(SITES)]
    return dict(site=site, building=((h-1)//len(SITES)) % len(BUILDINGS[site]))

METERS = {"D1": ("Electricity", "kWh", 3600000), "D2": ("Water", "L", 60),
          "D3": ("Gas", "m3", 3600)}
CLOUD = "https://www.traccar.org/sms/"
Meter = Literal["D1", "D2", "D3"]


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False, str_strip_whitespace=True)


class Location(Input):
    site: str
    building: int = Field(ge=0,strict=True)


class Owner(Input):
    name: str = Field(min_length=1, max_length=60)
    phone: str = Field(pattern=r"^\+[1-9][0-9]{7,14}$")


class Household(Owner):
    number: str = Field(min_length=1, max_length=32, pattern=r"^[A-Za-z0-9][A-Za-z0-9 ./#-]*$")


class Plan(Input):
    rate: float = Field(le=100000, ge=0.0001)
    units: float = Field(ge=0.000001, le=1e8)
    spend: float = Field(ge=0.01, le=1e7)
    recharge: float = Field(ge=0.01, le=1e7, multiple_of=0.01)
    days: int = Field(ge=1, le=90)


class Change(Input):
    kind: Literal["usage", "credit", "flow"]
    amount: float = Field(ge=0, le=1e6)
    key: uuid.UUID


class Gateway(Input):
    url: str = Field(max_length=250)
    token: str = Field(min_length=1, max_length=2048, pattern=r"^[!-~]+$")
    phone: str


def check_url(url):
    if url == CLOUD:
        return
    try:
        u = urlsplit(url)
        addr = ipaddress.IPv4Address(u.hostname)
        if (u.scheme in ("http", "https") and not u.username and not u.password
                and u.netloc == str(addr) + (f":{u.port}" if u.port else "")
                and not u.query and not u.fragment and "\\" not in url
                and any(addr in ipaddress.ip_network(n) for n in
                        ("10.0.0.0/8", "192.168.0.0/16", "172.16.0.0/12", "127.0.0.1/32"))):
            return
    except (ValueError, TypeError):
        pass
    raise HTTPException(422, "Use the Traccar cloud URL or a private IPv4 phone endpoint")


def decode_home(house, data):
    a = json.loads(data)
    a["id"] = house
    a.setdefault("number", "01")
    return a


def account(c, house=1):
    row = c.execute("select data from prepaid where id=?", (house,)).fetchone()
    return decode_home(house, row[0]) if row else None


def persist(c, a):
    c.execute("insert or replace into prepaid values(?,?)", (a["id"], encode(a)))


def gateway(c, house=1):
    return c.execute("select url,token from sms_config where id=?", (house,)).fetchone()


def record(c, i, kind, message, state="", key=None, *, house):
    c.execute("insert into bill_events values(?,?,?,?,?,?,?,?)",
              (key or uuid.uuid4().hex, time.time(), i, kind, message, state, None, house))


def meter():
    return dict(plan=None, balance="0", total="0", used="0", cost="0",
                notified=False, flow=0, reading=None)


def charge(c, a, i, qty):
    m = a["meters"][i]
    p = m["plan"]
    if not p or not m.get("started") or qty <= 0:
        return
    name, unit, _ = METERS[i]
    total = D(m["total"]) + qty
    used = D(m["used"]) + qty
    before = D(m["balance"])
    debit = min(before, qty * D(str(p["rate"])))
    cost = D(m["cost"]) + debit
    balance = before - debit
    m.update(total=str(total), used=str(used), cost=str(cost), balance=str(balance))
    if m["notified"]:
        return
    reason = ("Credit exhausted" if not balance else
              "Usage limit" if used >= D(str(p["units"])) else
              "Spend limit" if cost >= D(str(p["spend"])) else None)
    if reason:
        due = date.today() + timedelta(days=p["days"])
        msg = (f"CIVIC Home {a['number']} {name}: {used:.6f} {unit} used. {reason}. "
               f"Prepaid balance Rs {balance:.2f}. Recharge Rs {p['recharge']:.2f} by {due}.")
        record(c, i, reason, msg, "Queued" if gateway(c, a["id"]) else "Preview", house=a["id"])
        m["notified"] = True


def sample(c, s):
    for house, data in c.execute("select id,data from prepaid").fetchall():
        sample_home(c, s, decode_home(house, data))


def sample_home(c, s, a):
    stamp = [s["epoch"], s["tick"]]
    if a.get("stamp") == stamp:
        return
    for i, (_, _, scale) in METERS.items():
        m = a["meters"][i]
        f = s["devices"].get(i, {}).get("frame", {})
        # D3 detects leaks. Consumption has its own virtual volume-flow input.
        value = m["flow"] if i == "D3" or a["id"] != 1 else (
            f["x"] if f.get("valid") and f.get("power") and f.get("fresh") else None)
        m["reading"] = value
        if value is not None:
            charge(c, a, i, D(str(value)) / scale)
    a.update(stamp=stamp, sampled=time.time())
    persist(c, a)


def disable(c, house):
    c.execute("delete from sms_config where id=?", (house,))
    c.execute("update bill_events set status='Cancelled' where status='Queued' and house=?", (house,))


def dispatch():
    with db("S4") as c:
        row = c.execute("select id,message,house from bill_events where status='Queued' order by ts limit 1").fetchone()
        if not row:
            return
        c.execute("begin immediate")
        config = gateway(c, row[2])
        if not config or not c.execute("update bill_events set status='Sending' where id=? and status='Queued'", (row[0],)).rowcount:
            return
        phone = account(c, row[2])["phone"]
    start = time.monotonic()
    try:
        r = httpx.post(config[0], json={"to": phone, "message": row[1]},
                       headers={"Authorization": config[1]}, timeout=5,
                       follow_redirects=False, trust_env=False)
        status = "Accepted" if r.is_success else f"Rejected HTTP {r.status_code}"
    except (httpx.HTTPError, httpx.InvalidURL, ValueError):
        status = "Unconfirmed"
    with db("S4") as c:
        c.execute("update bill_events set status=?,ms=? where id=?",
                  (status, round(1000 * (time.monotonic() - start)), row[0]))


def worker():
    with db("S4") as c:
        c.execute("update bill_events set status='Unconfirmed' where status='Sending'")
    while True:
        try:
            dispatch()
        except sqlite3.Error:
            logging.warning("SMS queue unavailable")
        time.sleep(.15)


def install(app, auth, admin, zone):
    def local(role=Depends(auth)):
        if zone() != "S4":
            raise HTTPException(404, "S4 only")
        return role

    path = "/api/v1/billing"

    def write(role=Depends(local), privileged=Depends(admin)):
        return privileged

    def directory(c):
        return [dict(id=h, number=num or "01", name=name, location=json.loads(loc) if loc else address(h))
                for h,num,name,loc in c.execute(
                    "select id,json_extract(data,'$.number'),json_extract(data,'$.name'),json_extract(data,'$.location') from prepaid order by id")]

    @app.get(path)
    def overview(house: int = 1, role=Depends(local)):
        with db("S4") as c:
            c.execute("begin")
            a = account(c, house)
            homes = directory(c)
            if not a and (homes or house != 1):
                raise HTTPException(404, "Unknown household")
            if role != "admin":
                if a:
                    a.pop("phone", None)
                return dict(home=a, homes=homes, events=[], endpoint=None)
            config = gateway(c, house)
            events = [dict(id=k, at=t, meter=i, kind=kind, text=msg, status=status, ms=ms)
                      for k,t,i,kind,msg,status,ms in c.execute(
                          "select id,ts,meter,kind,message,status,ms from bill_events where house=? order by ts desc limit 50", (house,))]
            return dict(home=a, homes=homes, events=events, endpoint=config[0] if config else None)

    def register(c, x, house):
        homes = directory(c)
        if house is None:
            house = max((h["id"] for h in homes), default=0) + 1
        a = account(c, house)
        if not a and house != len(homes) + 1:
            raise HTTPException(404, "Unknown household")
        if not a:
            a = dict(id=house, number="01", meters={i: meter() for i in METERS})
        number = " ".join(getattr(x, "number", a["number"]).split())
        if any(h["id"] != house and h["number"].casefold() == number.casefold() for h in homes):
            raise HTTPException(409, "House number already registered")
        if a.get("phone") != x.phone:
            disable(c, house)
        a.update(name=x.name, phone=x.phone, number=number)
        persist(c, a)
        return {"id": house}

    @app.post(path + "/location")
    def assign(x: Location, house:int, role=Depends(write)):
        if x.site not in BUILDINGS or x.building >= len(BUILDINGS[x.site]):
            raise HTTPException(422,"Choose a mapped building")
        with db("S4") as c:
            c.execute("begin immediate")
            a=account(c,house)
            if not a:
                raise HTTPException(404,"Unknown household")
            a["location"]=x.model_dump()
            persist(c,a)
        return True

    @app.post(path + "/homes")
    def create(x: Household, role=Depends(write)):
        with db("S4") as c:
            c.execute("begin immediate")
            return register(c, x, None)

    @app.post(path + "/owner")
    def owner(x: Household | Owner, house: int = 1, role=Depends(write)):
        with db("S4") as c:
            c.execute("begin immediate")
            if house != 1 and not account(c, house):
                raise HTTPException(404, "Unknown household")
            return register(c, x, house)

    @app.post(path + "/gateway")
    def configure(x: Gateway, house: int = 1, role=Depends(write)):
        check_url(x.url)
        with db("S4") as c:
            c.execute("begin immediate")
            if (account(c, house) or {}).get("phone") != x.phone:
                raise HTTPException(409, "Confirm the registered phone again")
            disable(c, house)
            c.execute("insert into sms_config values(?,?,?)", (house, x.url, x.token))
        return True

    @app.post(path + "/disable")
    def stop(house: int = 1, role=Depends(write)):
        with db("S4") as c:
            disable(c, house)
        return True

    @app.post(path + "/{i}/plan")
    def plan(i: Meter, x: Plan, house: int = 1, role=Depends(write)):
        with db("S4") as c:
            c.execute("begin immediate")
            a = account(c, house)
            if not a:
                raise HTTPException(409, "Register the household first")
            a["meters"][i]["plan"] = x.model_dump()
            persist(c, a)
            record(c, i, "Plan", f"Rs {x.rate} per {METERS[i][1]} · {x.units} {METERS[i][1]} or Rs {x.spend}", house=house)
        return True

    @app.post(path + "/{i}/change")
    def change(i: Meter, x: Change, house: int = 1, role=Depends(write)):
        with db("S4") as c:
            c.execute("begin immediate")
            if c.execute("select 1 from bill_events where id=?", (str(x.key),)).fetchone():
                return True
            a = account(c, house)
            if not a or not a["meters"][i]["plan"]:
                raise HTTPException(409, "Save a tariff first")
            m = a["meters"][i]
            amount = D(str(x.amount))
            if x.kind != "flow" and amount <= 0:
                raise HTTPException(422, "Enter a positive amount")
            if x.kind == "credit":
                if amount != amount.quantize(D(".01")):
                    raise HTTPException(422, "Use whole paise")
                m.update(started=True, balance=str(D(m["balance"]) + amount), used="0", cost="0", notified=False)
                text = f"Virtual recharge Rs {amount:.2f}"
            elif x.kind == "usage":
                if not m.get("started"):
                    raise HTTPException(409, "Add prepaid credit first")
                charge(c, a, i, amount)
                text = f"Simulated usage +{amount} {METERS[i][1]}"
            else:
                if (house == 1 and i != "D3") or amount > {"D1":4000,"D2":30,"D3":100}[i]:
                    raise HTTPException(422, "Unsupported virtual reading")
                m["flow"] = x.amount
                unit = {"D1":"W", "D2":"L/min", "D3":"m3/h"}[i]
                text = f"Virtual reading {amount} {unit}"
            persist(c, a)
            record(c, i, x.kind, text, key=str(x.key), house=house)
        return True
