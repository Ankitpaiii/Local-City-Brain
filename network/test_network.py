import os, subprocess, sys, tempfile, time, json, urllib.request
from pathlib import Path

with tempfile.TemporaryDirectory() as tmp:
    env=dict(os.environ,HOME=tmp,USERPROFILE=tmp)
    root=Path(__file__).resolve().parent
    children=[]
    def launch(*args,key=""):
        proc=subprocess.Popen([sys.executable,*args],cwd=root,env=dict(env,CIVIC_NODE_KEY=key))
        children.append(proc)
        return proc
    def rows():
        with urllib.request.urlopen("http://127.0.0.1:9210/nodes",timeout=3) as r:
            return json.load(r)
    def ready():
        for _ in range(60):
            assert gateway.poll() is None
            try:
                return rows()
            except OSError:
                time.sleep(.25)
        raise TimeoutError("Gateway unavailable")
    try:
        keys={name:subprocess.check_output([sys.executable,"gateway.py","--issue",name],cwd=root,env=env,text=True).strip() for name in ["alpha","beta","gamma"]}
        gateway=launch("gateway.py")
        ready()
        assert gateway.poll() is None
        for name,metric in [("alpha","disk"),("beta","cpu"),("gamma","disk")]:
            launch("node.py","127.0.0.1",name,metric,key=keys[name] if name!="gamma" else "invalid")
        time.sleep(4)
        assert [r[1] for r in rows()]==["disk","cpu",None],rows()
        assert all(r[3]<15 for r in rows()[:2])
        gateway.terminate()
        gateway.wait()
        time.sleep(16)
        gateway=launch("gateway.py")
        ready()
        for _ in range(30):
            if all(r[3]<10 for r in rows()[:2]):break
            time.sleep(1)
        assert all(r[3]<10 for r in rows()[:2]),rows()
        print("PASS",rows())
    finally:
        for p in children:
            if p.poll() is None:p.terminate()
            p.wait()
