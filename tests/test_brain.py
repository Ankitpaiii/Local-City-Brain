import pytest
from copy import deepcopy
from services.edge import store, brain
from services.edge.adapters import SensorAdapter, ActuatorAdapter, native


def lab(i):
    m = store.PROFILES[i]
    d = store.instance(m)
    s = dict(
        zone=m["zone"],
        tick=0,
        graph=store.templates(),
        devices={i: d},
        radio=dict(partition=False),
        peers={},
    )
    return s, d


def step(s, i, *faults):
    d = s["devices"][i]
    d["faults"] = list(faults)
    d["at"] = s["tick"] = s["tick"] + 1
    b = brain.route(s, i, d)
    f = d["frame"] = SensorAdapter().sample(s, i, d)
    d["result"] = native(f)
    ActuatorAdapter().apply(d, f, d["result"])
    brain.verify(s, i, d)
    return b


@pytest.mark.parametrize("i", list(store.PROFILES))
def test_transfer_and_replay(i):
    s, d = lab(i)
    fault = "Sensor dropout"
    assert step(s, i, fault)["phase"] == "Verifying"
    b = step(s, i, fault)
    assert b["phase"] == "Protected" and b["active"] == "R1"
    assert d["faults"] == [fault]
    step(s, i, fault, "R1 failure")
    assert b["active"] == "R2" and any(h["phase"] == "Rollback" for h in b["history"])
    step(s, i, fault)
    assert b["stats"]["R2"]["ok"] == 1
    assert step(s, i)["phase"] == "Handback"
    assert not step(s, i)["active"]
    assert step(s, i, fault)["active"] == "R2"
    before = deepcopy(s)
    replay = brain.replay(s, i)["results"]
    assert replay["Auto"]["up"] > replay["Observe"]["up"]
    assert before == s
    assert step(s, i, fault, "R1 failure", "R2 failure")["phase"] == "Escalate"
    assert not b["service"] and not d["frame"]["valid"]


def test_invalid_feedback_and_recovery():
    s, d = lab("A1")
    for _ in range(3):
        b = step(s, "A1", "Pump jam", "Backup feedback loss")
    assert b["phase"] == "Escalate" and not b["service"]
    assert b["rejected"] == ["R1", "R2"]
    assert step(s, "A1", "Pump jam")["active"]
    s["brainMode"] = "Observe"
    assert not step(s, "A1", "Pump jam")["service"]


def test_battery_forecast_and_fanout():
    s, d = lab("A2")
    d["battery"] = 12
    assert step(s, "A2", "Grid outage")["risk"] == "Projected battery depletion"
    for _ in range(7):
        step(s, "A2", "Grid outage")
    assert d["frame"]["power"] and d["battery"] == 0
    for i in ["A1", "B1", "B2"]:
        s, d = lab(i)
        s["bus"] = False
        assert step(s, i)["active"]
        assert d["frame"]["power"]
        assert not step(s, i, "R1 failure", "R2 failure")["service"]


def test_shared_hazard_is_not_repaired():
    s, d = lab("A3")
    step(s, "A3", "Obstruction", "Sensor dropout")
    assert d["frame"]["blocked"] and d["brain"]["active"]
    assert "R1 failure" not in store.PROFILES["A3"]["faults"]


def test_radio_requires_actual_receipt():
    s, d = lab("B3")
    for _ in range(3):
        b = step(s, "B3", "Radio loss")
        assert b["phase"] == "Verifying" and not b["service"]
    for _ in range(17):
        b = step(s, "B3", "Radio loss")
    assert b["phase"] == "Escalate" and not b["service"]
