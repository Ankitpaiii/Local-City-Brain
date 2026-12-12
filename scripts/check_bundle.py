"""Run an extracted build without a registry. Verify triplet, assets, and shutdown."""

import tempfile, os, subprocess, time, zipfile, sys, json
from pathlib import Path
from urllib.request import build_opener, ProxyHandler

root = Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory(prefix=".test-offline-", dir=root) as tmp:
    dest = Path(tmp)
    with zipfile.ZipFile(root / "bundle/civic-runtime.zip") as f:
        assert f.testzip() is None
        assert not any(
            ".run/" in n
            or n.endswith(("credentials.json", "keys.json", ".sqlite3", ".log"))
            for n in f.namelist()
        )
        f.extractall(dest)
    env = dict(
        os.environ,
        PIP_NO_INDEX="1",
        PIP_NO_CACHE_DIR="1",
        CIVIC_PORT="8501",
        CIVIC_DATA=str(dest / ".run"),
    )
    subprocess.run(
        [sys.executable, "-m", "venv", ".venv"], cwd=tmp, env=env, check=True
    )
    python = dest / (
        ".venv/Scripts/python.exe" if os.name == "nt" else ".venv/bin/python"
    )
    if os.name != "nt":
        (dest / ".tools/node-core").chmod(0o755)
    proc = subprocess.Popen([python, "scripts/start.py"], cwd=tmp, env=env)
    try:
        opener = build_opener(ProxyHandler({}))
        for port in range(8501, 8504):
            base = f"http://127.0.0.1:{port}"
            for attempt in range(60):
                if proc.poll() is not None:
                    raise RuntimeError("Early launcher exit")
                try:
                    s = json.load(opener.open(base + "/api/v1/systems", timeout=2))
                    if s["tick"] > 2 and s["metrics"]["samples"]:
                        break
                except OSError:
                    pass
                time.sleep(0.5)
            else:
                raise RuntimeError("No live samples")
            index = opener.open(base + "/").read().decode()
            assert (
                "javascript"
                in opener.open(base + index.split('src="')[1].split('"')[0]).headers[
                    "Content-Type"
                ]
            )
            print(port, s["zone"], s["tick"], list(s["devices"]), flush=True)
    finally:
        if proc.poll() is None:
            (dest / ".run").mkdir(exist_ok=True)
            (dest / ".run/stop").touch()
            assert proc.wait(25) == 0
    print("Offline installation, three live systems, bundled JS and stop verified")
