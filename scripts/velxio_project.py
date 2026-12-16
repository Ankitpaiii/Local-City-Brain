import copy, json, base64, hashlib
from pathlib import Path

root = Path(__file__).resolve().parents[1]
folder = root / "virtual-hardware"
project = json.loads((folder / "CIVIC-LoRa.vlx").read_text(encoding="utf8"))
project["name"] = "CIVIC | Cascade lab"
road = project["boards"][2]
parts = [c for c in project["components"] if "road" in c["id"]]
names = {c["id"] for c in parts} | {"esp-road"}
wires = [
    w
    for w in project["wires"]
    if w["start"]["componentId"] in names and w["end"]["componentId"] in names
]
profiles = json.loads((root / "profiles/manifests.json").read_text(encoding="utf8"))
for n, m in enumerate(profiles[3:]):
    code = m["id"]
    key = code.lower()
    dx = 875 * (n % 2)
    dy = 561 * (1 + n // 2 + int(n >= 6))

    def shift(obj):
        obj["x"] += dx
        obj["y"] += dy

    b = copy.deepcopy(road)
    shift(b)
    b.update(
        id="esp-" + key,
        name=code + "  " + m["name"],
        activeFileGroupId="group-esp-" + key,
    )
    project["boards"].append(b)
    for c in copy.deepcopy(parts):
        shift(c)
        c["id"] = c["id"].replace("road", key)
        p = c["properties"]
        if "label" in p:
            p["label"] = (
                code
                + " "
                + (
                    {
                        "led": ["Active", "Warning", "Invalid", "TX", "RX"][
                            int(c["id"][-1])
                        ]
                        if c["metadataId"] == "led"
                        else ""
                    }.get(c["metadataId"])
                    or (
                        "Fault"
                        if "button1" in c["id"]
                        else "Demand"
                        if "button0" in c["id"]
                        else m["metric"]
                    )
                )
            )
        if "attrs" in p:
            p["attrs"]["label"] = key
            p["chipName"] = "SX1262 " + code
        if code.startswith("D") and c["metadataId"]=="pushbutton":
            p["label"]=m["faults"][int(c["id"][-1])]
        project["components"].append(c)
    for w in copy.deepcopy(wires):
        for p in w["waypoints"]:
            shift(p)
        for end in ("start", "end"):
            w[end]["componentId"] = w[end]["componentId"].replace("road", key)
        w["id"] = key + "-" + w["id"]
        project["wires"].append(w)
    wire = copy.deepcopy(project["wires"][114])
    wire["id"] = "ant-" + key
    wire["waypoints"] = []
    wire["start"]["componentId"] = "radio-gateway"
    wire["end"]["componentId"] = "radio-" + key
    project["wires"].append(wire)
    files = copy.deepcopy(project["fileGroups"]["group-esp-road"][:3])
    condition = {
        "B1": "unsafe",
        "B2": "unsafe || x<=40 || demand",
        "B3": "unsafe || demand",
        "C1": "x>=60",
        "C2": "x>=6",
        "C3": "x>=85",
        "D1": "x>=75 || demand",
        "D2": "x>=50 || demand",
        "D3": "x>=30 || demand",
    }[code]
    files[0]["content"] = (
        """// Standalone indicator for """
        + code
        + """ . Full policy runs in CIVIC Node.
#include <Arduino.h>
#include <SPI.h>
#include "Radio.h"
civic::Radio radio;
civic::Peer road{};
void setup(){
 Serial.begin(115200);pinMode(13,INPUT_PULLUP);pinMode(14,INPUT_PULLUP);
 for(int i: {32,33,25,26,27}) pinMode(i,OUTPUT);
 radio.begin();
}
void loop(){
 uint32_t now=millis(); civic::Packet p{};
 int event=radio.poll(now,p);
 if(event==1 && p.source==civic::ROAD)road.accept(p,now);
 int x=analogRead(34)*100/4095;
 bool fault=!digitalRead(13), demand=!digitalRead(14);
 bool unsafe=!road.fresh(now)||(road.packet.flags&civic::ALERT);
 bool alert="""
        + condition
        + """;
 digitalWrite(32,!fault && """
        + ("!alert" if code == "B1" else "alert")
        + """);digitalWrite(33,alert);
 digitalWrite(25,fault);digitalWrite(27,event==1);
 delay(10);
}
"""
    )
    project["fileGroups"][b["activeFileGroupId"]] = files
# Split the virtual antenna medium by zone. The inter-zone relay is signed IPC.
project["wires"]=[w for w in project["wires"] if w["start"]["pinName"]!="ANT"]
gw=project["boards"][3]
gw["name"]="G1  S1 Gateway"
gparts=[c for c in project["components"] if "gateway" in c["id"]]
gwires=[w for w in project["wires"] if "gateway" in w["start"]["componentId"]]
for n,dx in [(2,-875),(3,0),(4,0)]:
    dy=3366 if n==4 else 2244
    key="gateway"+str(n)
    b=copy.deepcopy(gw)
    b.update(id="esp-"+key,name=f"G{n}  S{n} Gateway",activeFileGroupId="group-esp-"+key)
    b["x"]+=dx
    b["y"]+=dy
    project["boards"].append(b)
    project["fileGroups"][b["activeFileGroupId"]]=copy.deepcopy(project["fileGroups"][gw["activeFileGroupId"]])
    for c in copy.deepcopy(gparts):
        c["x"]+=dx
        c["y"]+=dy
        c["id"]=c["id"].replace("gateway",key)
        p=c["properties"]
        if "attrs" in p:
            p["attrs"]["label"]=key
            p["chipName"]=f"SX1262 G{n}"
        if "label" in p: p["label"]=p["label"].replace("G1",f"G{n}")
        project["components"].append(c)
    for w in copy.deepcopy(gwires):
        w["id"]=key+w["id"]
        for e in ("start","end"):
            w[e]["componentId"]=w[e]["componentId"].replace("gateway",key)
        for pt in w["waypoints"]:
            pt["x"]+=dx
            pt["y"]+=dy
        project["wires"].append(w)

def connect(key,a,p,b,q,color):
    def end(part,pin):
        return dict(componentId=part,pinName=pin,x=0,y=0)
    project["wires"].append(dict(id=key,start=end(a,p),end=end(b,q),color=color,waypoints=[]))

for m in profiles:
    code=m["id"]
    b=next(b for b in project["boards"] if b["name"].startswith(code))
    key=b["id"][4:]
    z=m["zone"][1]
    connect("ant-"+key,"radio-"+key,"ANT","radio-gateway"+("" if z=="1" else z),"ANT","#509e92")
    for j in [1,2]:
        rid=key+"-reserve"+str(j)
        # Alternate receivers are tuned by the runtime, not a wire between zones.
        primary=next(c for c in project["components"] if c["id"]=="radio-"+key)
        primary["properties"]["receivers"]=["G"+str(1+(int(z)-1+k)%4) for k in range(4)]
        primary["properties"]["relayPeers"] = [i for i in sorted(json.loads((root/"profiles/mesh.json").read_text())["points"]) if i!=code]
        spare=copy.deepcopy(primary)
        spare.update(id="radio-"+rid,x=b["x"]+485+(j-1)*145,y=b["y"]+275)
        spare["properties"]["attrs"]["label"]=rid
        spare["properties"]["chipName"]=code+" R"+str(j)
        project["components"].append(spare)
        connect(rid+"-air",spare["id"],"ANT","radio-gateway"+("" if z=="1" else z),"ANT","#da9543")
        x,y=b["x"]+235+(j-1)*112,b["y"]+270
        project["components"].extend([
            dict(id=rid,metadataId="led",x=x,y=y,properties=dict(color="cyan",label=code+" R"+str(j),brightness=1,value=False)),
            dict(id="r-"+rid,metadataId="resistor",x=x,y=y+67,properties=dict(value="330",power="0.25"))])
        connect(rid+"-in",b["id"],str(3+j),"r-"+rid,"2","#086ee0")
        connect(rid+"-out","r-"+rid,"1",rid,"A","#086ee0")
        connect(rid+"-gnd",rid,"C",b["id"],"GND","#536375")
for c in project["components"]:
    if c["metadataId"]=="led" and c["id"].startswith("gateway"):
        n=c["id"].split("-")[0][7:] or "1"
        c["properties"]["label"]="G"+n+" "+["Link","Reserve","Check","Queue","ACK"][int(c["id"][-1])]
src = project["components"][0]["properties"]["sourceC"]
(root / ".tools/sx.c").write_text(src, encoding="utf8")
for part in project["components"]:
    if part["metadataId"] == "custom-chip":
        p = part["properties"]
        assert p["sourceC"] == src
        wasm = folder / "sx1262.wasm"
        if wasm.exists():
            p["wasmBase64"] = base64.b64encode(wasm.read_bytes()).decode()
            p["sourceHash"] = hashlib.sha256(src.encode()).hexdigest()
ids = {x["id"] for x in project["boards"] + project["components"]}
assert all(
    w[e]["componentId"] in ids for w in project["wires"] for e in ("start", "end")
)
(folder / "CIVIC-Cascade.vlx").write_text(
    json.dumps(project, indent=2), encoding="utf8"
)
print(len(project["boards"]), len(project["components"]), len(project["wires"]))
