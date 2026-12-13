"""CIVIC real workstation telemetry, deliberately isolated from simulated actuators."""
import argparse, hashlib, hmac, json, math, re, secrets, sqlite3, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

PAGE = Path(__file__).with_name("index.html")
DB = Path.home()/".civic-network.sqlite3"


def accept(db, body, signature):
    try:
        name, metric, value, stamp = json.loads(body)
        if (not isinstance(name,str) or metric not in ("disk","cpu","memory","battery")
            or type(value) not in (float,int) or not 0 <= value <= 100
            or type(stamp) not in (float,int) or not math.isfinite(stamp)
            or abs(time.time()-stamp)>60):
            return False
        row = db.execute("SELECT key FROM nodes WHERE name=?", (name,)).fetchone()
        if not row or not hmac.compare_digest(hmac.new(row[0].encode(),body,hashlib.sha256).hexdigest(),signature):
            return False
        with db:
            result=db.execute("UPDATE nodes SET metric=?,value=?,stamp=?,seen=? WHERE name=? AND stamp<? AND key=?",
                              (metric,value,stamp,time.time(),name,stamp,row[0]))
            return result.rowcount==1
    except (ValueError,TypeError,OverflowError,RecursionError):
        return False


class Receiver(BaseHTTPRequestHandler):
    timeout=6
    def log_message(self,*args): pass

    def do_POST(self):
        length=self.headers.get("Content-Length","")
        if self.path!="/sample" or not re.fullmatch("[0-9]{1,3}",length):
            return self.send_error(400)
        body=self.rfile.read(int(length))
        with sqlite3.connect(DB) as db:
            valid=accept(db,body,self.headers.get("X-Signature",""))
        self.send_response(204 if valid else 403)
        self.end_headers()


class Dashboard(BaseHTTPRequestHandler):
    def log_message(self,*args): pass

    def do_GET(self):
        if self.headers.get("Host") not in ("127.0.0.1:9210","localhost:9210"):
            return self.send_error(403)
        if self.path=="/":
            body=PAGE.read_bytes()
            kind="text/html; charset=utf-8"
        elif self.path=="/nodes":
            with sqlite3.connect(DB) as db:
                rows=db.execute("SELECT name,metric,value,seen FROM nodes ORDER BY name").fetchall()
            body=json.dumps([[n,m,v,int(time.time()-t) if t else None] for n,m,v,t in rows]).encode()
            kind="application/json"
        else:
            return self.send_error(404)
        self.send_response(200)
        self.send_header("Content-Type",kind)
        self.send_header("Cache-Control","no-store")
        self.send_header("Content-Length",str(len(body)))
        self.end_headers()
        self.wfile.write(body)


if __name__=="__main__":
    p=argparse.ArgumentParser()
    actions=p.add_mutually_exclusive_group()
    actions.add_argument("--issue",metavar="NAME")
    actions.add_argument("--revoke",metavar="NAME")
    p.add_argument("--bind",default="127.0.0.1")
    args=p.parse_args()
    with sqlite3.connect(DB) as db:
        db.execute("CREATE TABLE IF NOT EXISTS nodes(name TEXT PRIMARY KEY,key TEXT,metric TEXT,value REAL,stamp REAL DEFAULT 0,seen REAL)")
        if args.issue or args.revoke:
            name=args.issue or args.revoke
            if not re.fullmatch("[A-Za-z0-9_-]{1,40}",name):
                p.error("Use letters, numbers, underscores or hyphens")
            if args.issue:
                key=secrets.token_hex(32)
                try:
                    db.execute("INSERT INTO nodes(name,key) VALUES(?,?)",(name,key))
                except sqlite3.IntegrityError:
                    p.error("Name already issued. Revoke before replacing.")
                print(key)
            else:
                db.execute("DELETE FROM nodes WHERE name=?",(name,))
    if not (args.issue or args.revoke):
        receiver=ThreadingHTTPServer((args.bind,9211),Receiver)
        dashboard=ThreadingHTTPServer(("127.0.0.1",9210),Dashboard)
        threading.Thread(target=receiver.serve_forever,daemon=True).start()
        print("CIVIC Network http://127.0.0.1:9210  Receiver",args.bind,9211,flush=True)
        try:
            dashboard.serve_forever()
        except KeyboardInterrupt:
            receiver.shutdown()
