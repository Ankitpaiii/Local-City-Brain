import time
from services.edge import store, recovery


def test_bulk_history_never_enters_live_queue(tmp_path, monkeypatch):
    monkeypatch.setattr(store, "DATA", tmp_path)
    store.setup()
    now = time.time()
    with store.db("S4") as c:
        s = store.read(c, True)
        s["devices"]["D1"]["connected"] = True
        store.save(c, s)
        c.executemany(
            "insert into journal values('D1',?,?,1000,1,0)",
            ((n, now - 80000 + n) for n in range(1, 80001)),
        )
    assert recovery.transfer("S4") == 0
    with store.db("S1") as c:
        c.execute(
            "insert into arrivals(device,boot,tick,sent,ts,ms) values('D1',?,80000,?,?,500)",
            (s["epoch"], now - 0.5, now),
        )
    assert recovery.transfer("S4") == 32
    with store.db("S1") as c:
        c.execute("update arrivals set ms=1900")
    assert recovery.transfer("S4") == 2
    with store.db("S1") as c:
        assert c.execute("select count(*) from archive").fetchone()[0] == 34
        assert c.execute("select count(*) from inbox").fetchone()[0] == 0
        assert store.read(c)["peers"] == {}
        c.execute("update arrivals set ts=0")
    assert recovery.transfer("S4") == 0
    assert recovery.metrics("S4")["rows"][0]["waiting"] == 79966
