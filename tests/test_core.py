from services.edge.planner import *
from services.edge.adapters import native
from services.edge.radio import TransportAdapter
from services.edge.node import tick
from services.edge import store
import pytest
from hypothesis import given, settings, strategies as st


@pytest.fixture
def lab(tmp_path, monkeypatch):
    monkeypatch.setattr(store, "DATA", tmp_path)
    store.setup()
    return store.keys()["radio"]


def frame(i, **kw):
    m = PROFILES[i]
    return {
        **m["policy"],
        "kind": m["kind"],
        "valid": 1,
        "fresh": 1,
        "power": 1,
        "wet": 1,
        "age": 12,
        "streak": 10,
        "safe": 15,
        "old": 0,
        "x": m["policy"]["high"],
        "route": 1,
        **kw,
    }


def reference(i, x):
    # Sustained, healthy isolated threshold fixtures with no peer inputs.
    p = PROFILES[i]["policy"]
    if i == "A1":
        return int(x >= p["high"])
    if i == "A2":
        return int(x > p["high"])
    if i == "A3":
        return 2 if x >= p["high"] else int(x >= p["low"])
    if i == "B1":
        return 1
    if i == "B2":
        return p["high"] if x <= p["dark"] else p["low"]
    if i == "B3":
        return 0
    return int(x >= p["high"])


@pytest.mark.parametrize("i", PROFILES)
def test_native_reference(i):
    p = PROFILES[i]["policy"]
    for x in [0, p["low"], p["high"] - 1, p["high"], p["high"] + 1]:
        assert native(frame(i, x=x))["value"] == reference(i, x)
    for flag in ("valid", "fresh", "power"):
        assert not native(frame(i, **{flag: 0}), 1)["accepted"]


def test_specific():
    assert native(frame("A1", x=26, old=1))["value"] == 1
    assert native(frame("A1", x=25, old=1))["value"] == 0
    assert not native(frame("A1", streak=1))["value"]
    assert native(frame("A2", old=3, x=650))["value"] == 2
    assert native(frame("A3", old=2, x=0, safe=2))["value"] == 2
    assert not native(frame("B1", route=0, urgent=1), 1)["accepted"]
    assert native(frame("B2", fault=1))["alert"]
    assert native(frame("B3", button=1, x=3))["value"] == 3
    assert not native(frame("C1", streak=4))["value"]
    assert native(frame("C2", x=1, secondary=1))["value"]
    assert not native(frame("C3", old=1, collected=1))["value"]


@given(st.integers(0, 100), st.booleans(), st.booleans(), st.booleans(), st.booleans())
@settings(deadline=None, max_examples=120)
def test_pump_safety(x, power, wet, valid, fault):
    for req in [-1, 1]:
        r = native(
            frame("A1", x=x, old=1, power=power, wet=wet, valid=valid, fault=fault), req
        )
        if r["value"]:
            assert x > 25 and power and valid and wet and not fault


@given(
    st.lists(
        st.tuples(st.booleans(), st.booleans(), st.booleans()), min_size=12, max_size=45
    )
)
@settings(deadline=None, max_examples=40)
def test_phase_sequence(seq):
    old = 0
    age = 0
    for route, urgent, valid in seq:
        v = native(
            frame("B1", route=route, urgent=urgent, valid=valid, old=old, age=age), 1
        )["value"]
        assert v in range(6) and not (v == 1 and v == 3)
        if old in (1, 3):
            assert v in (old, old + 1)
        if v == 1:
            assert route and valid
        if old in (2, 4):
            assert v in (0, 5, old) and (age >= 2 or v == old)
        age = age + 1 if old == v else 1
        old = v


def test_cycle():
    assert walk(templates() + [dict(source="B3", target="A1")], "A1") == [
        "D2",
        "A3",
        "B1",
        "B3",
        "B2",
        "D3",
    ]


def test_pira_and_persistence(lab):
    with db("S1") as c:
        s = read(c, True)
        s["devices"]["A1"]["faults"] = ["Rainfall"]
        for _ in range(4):
            tick(c, s, lab)
        before = encode(s)
        p = plan(s, "A1")
        assert not p["options"][1]["eligible"] and encode(s) == before
        s["peers"]["A2"] = dict(at=s["tick"], available=True, valid=True, alert=False)
        d = s["devices"]["A1"]
        d["level"] = 36
        d["streak"] = 3
        d["old"] = 0
        d["feedback"] = 0
        d["age"] = 8
        d["frame"] = SensorAdapter().sample(s, "A1", d)
        d["level"] = 42
        d["frame"]["x"] = 42
        p = plan(s, "A1")
        assert p["options"][0]["score"] == 0 and p["options"][1]["eligible"]
        assert enqueue(c, s, "A1", p, "abc", "operator") and not enqueue(
            c, s, "A1", p, "abc", "operator"
        )
        c.execute("update intents set data=json_set(data,'$.expires',0)")
        tick(c, s, lab)
        assert c.execute("select status from intents").fetchone()[0] == "Rejected"
    with db("S1") as c:
        assert read(c)["tick"] == 5


def test_authenticated_packets(lab):
    r = TransportAdapter()
    with db("S1") as c:
        s = read(c, True)
        tick(c, s, lab)
        raw = c.execute("select packet from outbox").fetchone()[0]
        assert r.accept(c, s, raw.replace("state", "other"), lab) == "Invalid packet"
        assert (
            r.accept(c, s, raw.replace('"available":1', '"available":0'), lab)
            == "Invalid tag"
        )
        assert r.accept(c, s, raw, lab) == "ACK"
        assert r.accept(c, s, raw, lab) == "Duplicate"


def test_faults_and_incidents(lab):
    with db("S3") as c:
        s = read(c, True)
        d = s["devices"]["B3"]
        d["faults"] = ["Duplicate alert"]
        for _ in range(4):
            tick(c, s, lab)
        assert len(d["incidents"]) == 1 and d["feedback"] == 3
        d["faults"] = ["Power loss"]
        tick(c, s, lab)
        assert not d["feedback"]
