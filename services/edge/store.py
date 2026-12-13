from pathlib import Path
import os, json, sqlite3, time, secrets, hashlib
from contextlib import contextmanager

ROOT = Path(__file__).resolve().parents[2]
DATA = Path(os.environ.get("CIVIC_DATA", ROOT / ".run")).resolve()
ZONES = ["S1", "S2", "S3", "S4"]
PROFILES = {
    m["id"]: m
    for m in json.loads((ROOT / "profiles/manifests.json").read_text(encoding="utf-8"))
}
PORT = int(os.environ.get("CIVIC_PORT", "8101"))
RADIO = dict(
    partition=False, loss=0, duplicate=False, latency=300, bandwidth=4096, queue=48
)


def encode(x):
    return json.dumps(x, separators=(",", ":"), allow_nan=False)


def digest(password, salt):
    return hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), 310000).hex()


def keys():
    return json.loads((DATA / "keys.json").read_text())


def setup():
    DATA.mkdir(mode=0o700, parents=True, exist_ok=True)
    if not (DATA / "keys.json").exists() or "S4" not in keys():
        auth = {"radio": {i: secrets.token_hex(32) for i in PROFILES}}
        passwords = {}
        if (DATA/"keys.json").exists():
            existing=keys()
            auth.update(existing)
            for i in PROFILES:
                auth["radio"].setdefault(i, secrets.token_hex(32))
            passwords=json.loads((DATA/"credentials.json").read_text())
        for z in ZONES:
            if z in auth: continue
            passwords[z] = {
                r: secrets.token_urlsafe(12) for r in ["viewer", "operator", "admin"]
            }
            auth[z] = {}
            for role, password in passwords[z].items():
                salt = secrets.token_hex(16)
                auth[z][role] = [salt, digest(password, salt)]
        for name, obj in [("credentials", passwords), ("keys", auth)]:
            path = DATA / (name + ".json")
            path.write_text(json.dumps(obj, indent=2))
            path.chmod(0o600)
    if not (DATA / "gateway-keys.json").exists():
        path = DATA / "gateway-keys.json"
        path.write_text(encode({"G"+z[1]: secrets.token_hex(32) for z in ZONES}))
        path.chmod(0o600)
    for z in ZONES:
        with db(z) as c:
            c.execute("pragma journal_mode=wal")
            c.executescript("""
            create table if not exists state(id integer primary key,data text);
            create table if not exists log(id integer primary key autoincrement,tick integer,device text,type text,data text,ts real);
            create table if not exists history(id integer primary key autoincrement,tick integer,device text,data text);
            create index if not exists samples on history(device,id);
            create table if not exists outbox(id integer primary key autoincrement,packet text);
            create table if not exists inbox(id text primary key,packet text);
            create table if not exists received(source text primary key,seq integer);
            create table if not exists intents(id text primary key,device text,status text,data text);
            create table if not exists versions(id integer primary key autoincrement,data text);
            create table if not exists journeys(id text primary key,device text,ts real,data text);
            create index if not exists journey_time on journeys(device,ts);
            create table if not exists outcomes(id text primary key,ts real,status text);
            create table if not exists monitor(id integer primary key,data text);
            create table if not exists journal(device text, tick integer, ts real, value real, valid integer, output integer, primary key(device,tick)) without rowid;
            create table if not exists dispatches(device text, boot text, tick integer,sent real,seq integer,output integer,alert integer,valid integer,available integer,warning integer,primary key(device,boot,tick)) without rowid;
            create index if not exists dispatch_time on dispatches(device,boot,sent);
            create index if not exists journal_time on journal(device,ts);
            create table if not exists arrivals(id integer primary key,device text,boot text,tick integer,sent real,ts real,ms integer);
            create index if not exists arrival_device on arrivals(device,id);
            create table if not exists archive(device text,boot text,tick integer,ts real,value real,valid integer,output integer,primary key(device,boot,tick)) without rowid;
            create index if not exists archive_device_time on archive(device,boot,ts);
            create index if not exists archive_time on archive(ts);
            create table if not exists prepaid(id integer primary key,data text);
            create table if not exists sms_config(id integer primary key,url text,token text);
            create table if not exists bill_events(id text primary key,ts real,meter text,kind text,message text,status text,ms integer);
            create index if not exists bill_queue on bill_events(status,ts);
            pragma user_version=1;
            """)
            # Existing single-home ledgers belong to the original S4 household.
            if "house" not in {r[1] for r in c.execute("pragma table_info(bill_events)")}:
                c.execute("alter table bill_events add column house integer not null default 1")
            c.execute("create index if not exists bill_home on bill_events(house,ts)")
            if not c.execute("select 1 from state").fetchone():
                reset(c, z)
            else:
                s=read(c,True)
                if not s.get("homeSchema"):
                    s["graph"].extend(e for e in templates() if e["owner"]=="S4" and e not in s["graph"])
                    s["homeSchema"]=1
                    version(c,s)
                    save(c,s)


@contextmanager
def db(z):
    c = sqlite3.connect(DATA / (z + ".sqlite3"), timeout=8)
    try:
        with c:
            yield c
    finally:
        c.close()


def read(c, write=False):
    if write:
        c.execute("begin immediate")
    return json.loads(c.execute("select data from state").fetchone()[0])


def save(c, s):
    c.execute("insert or replace into state values(1,?)", (encode(s),))


def log(c, s, i, t, d):
    c.execute(
        "insert into log(tick,device,type,data,ts) values(?,?,?,?,?)",
        (s["tick"], i, t, encode(d), time.time()),
    )


def version(c, s):
    s["version"] = c.execute(
        "insert into versions(data) values(?)", (encode(s["graph"]),)
    ).lastrowid


def templates():
    pairs = [("A2", i, "requires", "Power available") for i in ("A1", "B1", "B2")]
    pairs += [
        ("A2","D1","requires","Grid supply"),
        ("A1","D2","informs","Flood exposure"),
        ("C1","D3","informs","Outdoor air advisory"),
        ("B3","D3","informs","Emergency notification"),
        ("A1", "A3", "informs", "Flood warning"),
        ("A3", "B1", "conflicts", "Restricted route"),
        ("A3", "B3", "informs", "Road warning"),
        ("A3", "B2", "informs", "Road warning"),
        ("C1", "B3", "informs", "Exposure warning"),
        ("C2", "B3", "informs", "Inspection request"),
    ]
    return [
        dict(
            source=a,
            target=b,
            condition=cond,
            relation=r,
            hard=r in ["requires", "conflicts"],
            owner=PROFILES[b]["zone"],
            provenance="Approved profile template",
            confidence=1,
            ttl=8,
            version=1,
        )
        for a, b, r, cond in pairs
    ]


def instance(m):
    return dict(
        manifest=m,
        policy=m["policy"].copy(),
        revision=1,
        faults=[],
        age=10,
        old=0,
        streak=0,
        safe=10,
        level=22,
        battery=100,
        queue=5,
        fill=42,
        water=0,
        feedback=0,
        incidents=[],
        seq=0,
    )


def reset(c, z, actor="bootstrap"):
    for table in ["journeys","outcomes","dispatches","journal","arrivals","archive","outbox", "inbox", "history", "intents", "received", "monitor"]:
        c.execute("delete from " + table)
    s = dict(
        homeSchema=1, zone=z,
        tick=0,
        epoch=secrets.token_hex(4),
        wan=True,
        radio=RADIO.copy(),
        paused=False,
        steps=0,
        demo=False,
        devices={i: instance(m) for i, m in PROFILES.items() if m["zone"] == z},
        peers={},
        graph=templates(),
        latencies=[],
        actions=0,
        blocked=0,
        duplicates=0,
        missed=0,
        deliveries=[],
        heartbeat=0,
        recovery=None,
    )
    version(c, s)
    save(c, s)
    log(c, s, z, "Reset", actor)
    return s


def tail(c, table, n, i=None):
    fields = "id,tick,device,data" + (",type,ts" if table == "log" else "")
    rows = c.execute(
        f"select {fields} from {table} "
        + ("where device=? " if i else "")
        + "order by id desc limit ?",
        ((i, n) if i else (n,)),
    )
    return [
        dict(
            id=a,
            tick=b,
            device=d,
            data=json.loads(e),
            **dict(zip(["type", "ts"], other)),
        )
        for a, b, d, e, *other in rows
    ]


def trim(c):
    c.execute("delete from dispatches where sent<?",(time.time()-600,))
    for t, n in [
        ("arrivals", 6000),
        ("history", 3000),
        ("log", 4000),
        ("versions", 100),
        ("intents", 2048),
        ("received", 512),
    ]:
        c.execute(f"delete from {t} where rowid <= (select max(rowid)-{n} from {t})")
