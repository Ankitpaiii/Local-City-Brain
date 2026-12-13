"""CIVIC portable workstation sensor. No inbound connections."""
import argparse, getpass, hashlib, hmac, http.client, json, os, shutil, time
from pathlib import Path


def read(metric):
    if metric == "disk":
        usage = shutil.disk_usage(Path.home())
        return round(100 * usage.used / usage.total, 2)
    import psutil
    if metric == "cpu":
        return psutil.cpu_percent(interval=1)
    if metric == "memory":
        return psutil.virtual_memory().percent
    battery = psutil.sensors_battery()
    if battery is None:
        raise RuntimeError("No battery sensor")
    return battery.percent


def send(host, port, name, key, metric, value):
    body = json.dumps([name, metric, value, time.time()]).encode()
    mac = hmac.new(key.encode(), body, hashlib.sha256).hexdigest()
    conn = http.client.HTTPConnection(host, port, timeout=5)
    try:
        conn.request("POST", "/sample", body, {"X-Signature": mac})
        result = conn.getresponse()
        if result.status != 204:
            raise RuntimeError(f"Gateway rejected sample ({result.status}). Check name, key and clock.")
    finally:
        conn.close()


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("gateway")
    p.add_argument("name")
    p.add_argument("metric", choices=["disk","memory","cpu","battery"])
    p.add_argument("--port", type=int, default=9211)
    args = p.parse_args()
    key = os.getenv("CIVIC_NODE_KEY") or getpass.getpass("Node key: ").strip()
    if not key:
        p.error("Missing key")
    print("Sending only node name, metric, percentage and timestamp. Ctrl+C to stop.")
    try:
        while True:
            try:
                value = read(args.metric)
                send(args.gateway,args.port,args.name,key,args.metric,value)
                print(time.strftime("%H:%M:%S"),args.name,args.metric,value,"%",flush=True)
            except ImportError:
                raise SystemExit("Install psutil or choose disk")
            except (OSError, RuntimeError, http.client.HTTPException) as e:
                print(e,"Retrying in 5 seconds",flush=True)
            time.sleep(5)
    except KeyboardInterrupt:
        pass
