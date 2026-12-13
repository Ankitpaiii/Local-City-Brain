import pytest
from services.edge import store
from services.edge.node import tick
from services.edge.planner import plan
from services.edge.velxio import ChipBus


@pytest.mark.skipif(
    not (store.ROOT / ".tools/velxio").exists(), reason="Requires Velxio backend source"
)
def test_profiles_through_chip(tmp_path, monkeypatch):
    monkeypatch.setattr(store, "DATA", tmp_path)
    store.setup()
    keys = store.keys()["radio"]
    bus = ChipBus()
    count = 0
    for z in store.ZONES:
        with store.db(z) as c:
            for i, m in store.PROFILES.items():
                if m["zone"] != z:
                    continue
                for fault in m["faults"]:
                    s = store.reset(c, z)
                    d = s["devices"][i]
                    d["faults"] = [fault]
                    for n in range(6):
                        tick(c, s, keys)
                    p = plan(s, i)
                    assert p["cascade"]["faults"] == [fault]
                    assert p["cascade"]["mode"] == d["result"]["mode"]
                    if fault == "Power loss":
                        assert d["feedback"] == 0
                    else:
                        assert bus.send(
                            dict(
                                origin=i, seq=count, id=d["trace"], payload=d["summary"]
                            )
                        )["ok"]
                    count += 1
    print(count, "fault cases")
    assert set(bus.radios) == {"G1", "G2", "G3","G4"}
    assert all(len(group) == 4 for group in bus.radios.values())
    assert len({id(group[g].net) for g, group in bus.radios.items()}) == 4
    i=d["manifest"]["id"]
    bus.parts[bus.names[bus.gateways[i]]]["attrs"]["drop_percent"] = 100
    bus.radios.clear()
    assert not bus.send(dict(origin=i, seq=count, id=d["trace"], payload=d["summary"]))[
        "ok"
    ]
