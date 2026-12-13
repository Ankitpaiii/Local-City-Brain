"""Run a disposable four-zone software lab with a large synthetic archive backlog."""

from pathlib import Path
from contextlib import closing
import json, os, sys, time, subprocess, tempfile, sqlite3, math
import httpx


def measure():
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        env = dict(os.environ, CIVIC_PORT="8501", CIVIC_DATA=tmp, CIVIC_VELXIO="0")
        lab = subprocess.Popen([sys.executable, "scripts/lab.py"], env=env)
        try:
            with httpx.Client(
                base_url="http://127.0.0.1:8504/api/v1/", trust_env=False
            ) as client:

                def read():
                    if lab.poll() is not None:
                        raise RuntimeError("Benchmark lab exited")
                    return client.get("latency").raise_for_status().json()["rows"][0]

                def wait(check, timeout=55):
                    until = time.monotonic() + timeout
                    while time.monotonic() < until:
                        try:
                            row = read()
                            if check(row):
                                return row
                        except httpx.TransportError:
                            pass
                        time.sleep(0.4)
                    raise TimeoutError("No matching telemetry")

                row = wait(lambda r: len(r["samples"]) >= 10 and r["saved"] > 0, 90)
                password = json.loads((root / "credentials.json").read_text())["S4"][
                    "operator"
                ]
                token = (
                    client.post("login", json=dict(role="operator", password=password))
                    .raise_for_status()
                    .json()["token"]
                )
                client.headers["Authorization"] = "Bearer " + token
                client.post(
                    "devices/D1/silence", json=dict(seconds=15)
                ).raise_for_status()
                # Add older readings in the disposable source only. Advance the tick
                # to avoid reusing sample IDs. No packets or latency values are injected.
                with closing(sqlite3.connect(root / "S4.sqlite3")) as c, c:
                    c.execute("begin immediate")
                    s = json.loads(c.execute("select data from state").fetchone()[0])
                    t = s["tick"]
                    now = time.time()
                    c.executemany(
                        "insert into journal values('D1',?,?,?,1,0)",
                        (
                            (t + j, now - 80000 + j, 900 + j % 100)
                            for j in range(1, 80001)
                        ),
                    )
                    s["tick"] += 80000
                    c.execute("update state set data=?", (json.dumps(s),))
                peak = wait(lambda r: r["waiting"] >= 80000)["waiting"]
                row = wait(
                    lambda r: len([p for p in r["samples"] if p[2] >= r["end"]]) >= 10,
                    75,
                )

                def p95(points):
                    return sorted(points)[math.ceil(0.95 * len(points)) - 1]

                pre = [p[1] for p in row["samples"] if p[0] < row["start"]][-10:]
                post = [p[1] for p in row["samples"] if p[2] >= row["end"]][:10]
                assert len(pre) == len(post) == 10 and 0 < row["waiting"] < peak
                print(
                    json.dumps(
                        dict(
                            backlog=peak,
                            remaining=row["waiting"],
                            normal_ms=pre,
                            recovery_ms=post,
                            normal_p95=p95(pre),
                            recovery_p95=p95(post),
                            first_ms=row["reconnect"],
                        )
                    )
                )
        finally:
            (root / "stop").touch()
            lab.wait(timeout=20)


if __name__ == "__main__":
    measure()
