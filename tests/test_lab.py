"""Whole-host isolated lab test. Uses no browser or internet."""

import time, subprocess, sys, os, json, sqlite3, uuid
from pathlib import Path
import httpx

ROOT = Path(__file__).resolve().parents[1]


def until(fn, timeout=18):
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        try:
            result = fn()
            if result:
                return result
        except (httpx.TransportError, FileNotFoundError):
            pass
        time.sleep(0.24)
    raise AssertionError("Deadline exceeded: " + str(fn))


def test_independent_lab(tmp_path):
    env = dict(os.environ, CIVIC_PORT="8401", CIVIC_DATA=str(tmp_path))
    p = subprocess.Popen([sys.executable, "scripts/lab.py"], env=env, cwd=ROOT)
    clients = [
        httpx.Client(
            base_url=f"http://127.0.0.1:{8401 + j}/api/v1/", trust_env=False, timeout=3
        )
        for j in range(4)
    ]
    a, b, c, home = clients

    def state(client):
        return client.get("systems").raise_for_status().json()

    def dev(cl, i):
        return state(cl)["devices"][i]

    def post(cl, path, data={}):
        return cl.post(path, json=data).raise_for_status().json()

    def fault(cl, i, name, on=True):
        return post(cl, f"devices/{i}/faults", dict(name=name, enabled=on))

    def raw():
        with sqlite3.connect(tmp_path / "S1.sqlite3") as conn:
            return json.loads(conn.execute("select data from state").fetchone()[0])

    try:
        for cl in clients:
            until(lambda: cl.get("health").is_success, 30)
        creds = json.loads((tmp_path / "credentials.json").read_text())
        assert a.post("scenarios/pause").status_code == 401

        def login(cl, z, role="admin"):
            token = post(cl, "login", dict(password=creds[z][role], role=role))["token"]
            cl.headers["Authorization"] = "Bearer " + token

        login(a, "S1", "viewer")
        assert a.post("scenarios/pause").status_code == 403
        for j, cl in enumerate(clients):
            login(cl, "S" + str(j + 1))
        for key,issue in [("D1","Overload"),("D2","Water leak"),("D3","Gas leak")]:
            fault(home,key,issue)
            until(lambda:dev(home,key)["result"]["mode"]=="Home alarm")
            fault(home,key,issue,False)
        until(lambda:dev(home,"D3")["inputs"]["Fresh links"]==2)
        assert a.post("devices/A2/preview").status_code == 404
        assert (
            a.post("devices/A1/execute", json={"id": str(uuid.uuid4())}).status_code
            == 409
        )
        assert (
            a.post(
                "devices/A1/policy/update", json={"values": {"high": -1}}
            ).status_code
            == 422
        )
        post(a, "devices", dict(profile="A1", id="A1X", location="North"))
        assert a.get("proposals").json()
        post(a, "approve/A2/A1X")
        until(lambda: dev(a, "A1X").get("result"))
        for cl in clients:
            post(cl, "scenarios/storm")
        until(lambda: not state(a)["wan"])
        until(lambda: "Rainfall" in dev(a, "A1")["faults"])
        # Kill the actual HTTP/Edge process and inspect the Node's durable state while it is absent.
        pid = a.get("health").json()["pid"]
        before = raw()["tick"]
        post(a, "scenarios/crash")
        time.sleep(1.6)
        try:
            a.get("health")
            assert False, "Gateway should be stopped"
        except httpx.TransportError:
            pass
        until(lambda: raw()["devices"]["A1"]["feedback"] == 1, 6)
        assert raw()["tick"] > before
        until(lambda: dev(b, "A2")["feedback"] >= 1)
        until(lambda: a.get("health").json()["pid"] != pid, 25)
        login(a, "S1")
        assert not state(a)["wan"] and state(a)["recovery"] > 0
        until(lambda: dev(a, "A3")["result"]["mode"] == "Restricted", 28)
        until(lambda: dev(c, "B1")["inputs"]["NS route"] == "Excluded")
        until(lambda: dev(c, "B3")["incidents"] and dev(c, "B2")["feedback"] == 90)
        assert dev(b, "C3")["feedback"] == 0
        fault(c, "B1", "Emergency request")
        until(lambda: dev(c, "B1")["frame"]["urgent"])
        assert (
            c.post("devices/B1/execute", json={"id": str(uuid.uuid4())}).status_code
            == 409
        )
        post(b, "transport", dict(duplicate=True))
        until(lambda: state(c)["duplicates"] > 0)
        post(a, "transport", dict(partition=True))
        until(lambda: dev(c, "B1")["inputs"]["NS route"] == "Unknown")
        assert dev(a, "A1")["feedback"] == 1
        fault(a, "A1", "Pump jam")
        until(lambda: not dev(a, "A1")["verified"])
        fault(b, "A2", "Grid outage")
        fault(b, "A2", "Battery depletion")
        until(
            lambda: not dev(a, "A1")["frame"]["power"] and not dev(c, "B2")["feedback"]
        )
        until(lambda: not dev(home,"D1")["frame"]["power"])
        for cl in clients:
            post(cl, "scenarios/reset")
        until(lambda: dev(c, "B1").get("inputs", {}).get("NS route") == "Available")
        fault(c, "B1", "Emergency request")
        fault(c, "B1", "Congestion")
        until(
            lambda: any(
                e["type"] == "Intent" and e["data"]["actor"] == "PIRA"
                for e in state(c)["events"]
            ),
            32,
        )
        until(lambda: any(e["type"] == "Verified" for e in state(c)["events"]))
        fault(c, "B2", "Darkness")
        until(lambda: dev(c, "B2")["feedback"] == 90)
        post(c, "scenarios/pause")
        frozen = dev(c, "B2")
        preview = post(c, "devices/B2/preview")
        assert preview["trace"] == frozen["trace"] == dev(c, "B2")["trace"]
        key = {"id": str(uuid.uuid4())}
        first = post(c, "devices/B2/execute", key)
        assert post(c, "devices/B2/execute", key) == first
        time.sleep(4.3)
        post(c, "scenarios/step")
        until(
            lambda: any(
                e["type"] == "Rejected" and e["data"]["reason"] == "Expired"
                for e in state(c)["events"]
            )
        )
        post(c, "scenarios/play")
        post(b, "transport", dict(loss=100))
        until(lambda: state(b)["transport"]["dropped"] > 0)
        (tmp_path / "radio.crash").touch()
        until(lambda: not state(a)["transport"]["live"])
        fault(a, "A3", "Obstruction")
        until(lambda: dev(a, "A3")["result"]["mode"] == "Restricted", 4)
        assert not state(a)["transport"]["live"]
        until(lambda: state(a)["transport"]["live"])
        print("Final measured windows:", [state(cl)["metrics"] for cl in clients])
    finally:
        (tmp_path / "stop").touch()
        try:
            p.wait(12)
        except subprocess.TimeoutExpired:
            p.terminate()
        for cl in clients:
            cl.close()
        for f in tmp_path.glob("*.log"):
            if "Traceback" in f.read_text(errors="ignore"):
                print(f.name, f.read_text(errors="ignore")[-1000:])
