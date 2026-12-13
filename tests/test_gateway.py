import socket
import pytest
from services.edge import gateway, journey, store


def test_no_local_fallback_and_peer_evidence(tmp_path, monkeypatch):
    monkeypatch.setattr(store, "DATA", tmp_path)
    monkeypatch.setattr(gateway, "DATA", tmp_path)
    store.setup()
    p = dict(
        id="boot-B1-42", seq=7, origin="B1", ts=1000, priority=0, payload=dict(at=42)
    )

    def reject(g, msg):
        if g == "G4":
            raise TimeoutError
        return dict(ok=True, packet={"id": "other"}, rows=None)

    monkeypatch.setattr(gateway, "call", reject)
    (tmp_path / "G3.offline").touch()
    receipt = gateway.forward("S3", p, "R1")
    assert not receipt["ok"] and receipt["gateway"] is None
    assert [a["gateway"] for a in receipt["attempts"]] == ["G3", "G4", "G1", "G2"]
    assert [a["status"] for a in receipt["attempts"]] == [
        "Offline",
        "TimeoutError",
        "Frame rejected",
        "Frame rejected",
    ]
    with store.db("S3") as c:
        journey.begin(c, p, "R1")
        journey.update(c, p["id"], "S4", "Inbox")

        def result():
            return journey.report(c, "S3", ["B1"], 1)["devices"]["B1"]["packets"][0][
                "peers"
            ]["S4"]

        assert result()["status"] == "Inbox"
        with store.db("S4") as dst:
            dst.execute("insert into outcomes values(?,?,?)", (p["id"], 1.125, "ACK"))
        assert result()["ms"] == 125 and result()["status"] == "ACK"
        assert result()["events"][0]["status"] == "Inbox"


def test_gateway_authentication():
    left, right = socket.socketpair()
    with left, right:
        gateway.send(left, b"one", dict(id=1))
        with pytest.raises(ValueError):
            gateway.receive(right, b"two")


@pytest.mark.skipif(
    not (store.ROOT / ".tools/velxio").exists(), reason="Velxio checkout required"
)
def test_reserve_radios_and_archive_roundtrip():
    from services.edge.velxio import ChipBus

    bus = ChipBus()
    rows = [[100 + i, 10000 + i + 0.5, i + 0.125, 1, 44] for i in range(10)]
    for ch in ["Primary", "R1", "R2"]:
        rx = gateway.transmit(
            bus,
            "G4",
            dict(packet=dict(origin="B1", id="B1-test"), rows=rows, channel=ch),
        )
        assert rx["ok"] and rx["rows"] == rows and rx["bytes"] == 220
    assert len({id(pair[key[1]].rt) for key, pair in bus.radios.items()}) == 3
