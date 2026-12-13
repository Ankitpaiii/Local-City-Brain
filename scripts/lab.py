import sys, os, time, subprocess, json, signal, socket
from pathlib import Path

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root))
os.chdir(root)
from services.edge.store import *


def reserve_lab():
    """Keep a single supervisor for this data directory and honor explicit port overrides."""
    DATA.mkdir(mode=0o700, parents=True, exist_ok=True)
    lock = (DATA / "lab.lock").open("a+b")
    try:
        if os.name == "nt":
            import msvcrt

            msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl

            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        path = DATA / "ports.json"
        raise SystemExit(
            "This data directory is already running. "
            + (path.read_text() if path.exists() else "")
        )
    for base in (
        [PORT] if "CIVIC_PORT" in os.environ else [8101, 8201, 8601, 8701, 8801, 8901]
    ):
        if base % 100 != 1:
            raise SystemExit("CIVIC_PORT must end in 01")
        try:
            for p in range(base, base + len(ZONES)):
                with socket.socket() as sock:
                    sock.bind(("127.0.0.1", p))
        except OSError:
            continue
        os.environ["CIVIC_PORT"] = str(base)
        urls = {z: f"http://127.0.0.1:{base + n}" for n, z in enumerate(ZONES)}
        (DATA / "ports.json").write_text(encode(urls))
        print("CIVIC virtual lab", urls, flush=True)
        print(
            "Local credentials:",
            DATA / "credentials.json",
            "  Ctrl+C to stop",
            flush=True,
        )
        return lock
    raise SystemExit(
        "Ports busy. Set CIVIC_PORT to the first of four free ports ending in 01."
    )


def main():
    stop = DATA / "stop"
    if "stop" in sys.argv:
        stop.touch()
        return
    if "reset" in sys.argv:
        for z in ZONES:
            with db(z) as c:
                read(c, True)
                reset(c, z, "local CLI")
        return
    lock = reserve_lab()
    setup()
    stop.unlink(missing_ok=True)
    jobs = {"radio": ["radio"]}
    if os.getenv("CIVIC_VELXIO") == "1":
        from services.edge.gateway import GATES, remote
        for g in GATES:
            if not remote(g):
                jobs[g] = ["gateway", g]
    for z in ZONES:
        jobs["node" + z] = ["node", z]
        jobs[z] = ["api", z]
    running = {}
    down = {}

    def finish(*a):
        stop.touch()

    signal.signal(signal.SIGTERM, finish)
    signal.signal(signal.SIGINT, finish)
    try:
        while not stop.exists():
            for name, (module, *args) in jobs.items():
                p = running.get(name)
                if module == "gateway" and (DATA / (name+".offline")).exists():
                    if p and p.poll() is None:
                        p.terminate()
                        p.wait()
                    running.pop(name,None)
                    down.pop(name,None)
                    continue
                if p and p.poll() is None:
                    if (
                        name in [*ZONES, "radio"]
                        and (DATA / (name + ".crash")).exists()
                    ):
                        (DATA / (name + ".crash")).unlink()
                        p.terminate()
                        if name in ZONES:
                            g = "G"+name[1]
                            if g in running and running[g].poll() is None:
                                running[g].terminate()
                    continue
                if p:
                    down[name] = time.time()
                    del running[name]
                    print(name, "stopped", p.returncode, flush=True)
                if time.time() - down.get(name, 0) < (
                    8 if name in [*ZONES, "radio"] or module=="gateway" else 1
                ):
                    continue
                with open(DATA / (name + ".log"), "a") as out:
                    running[name] = subprocess.Popen(
                        [sys.executable, "-u", "-m", "services.edge." + module, *args],
                        stderr=out,
                        stdout=out,
                        env=dict(os.environ, CIVIC_RECOVER=str(down.get(name, 0))),
                    )
                (DATA / "pids.json").write_text(
                    encode({k: p.pid for k, p in running.items()})
                )
            time.sleep(0.25)
    finally:
        for p in running.values():
            if p.poll() is None:
                p.terminate()
        for p in running.values():
            p.wait()
        stop.unlink(missing_ok=True)
        lock.close()


if __name__ == "__main__":
    main()
