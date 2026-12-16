import { useEffect, useMemo, useRef, useState } from "react";
import type { Device, Link, Zone } from "./client";
import "./depmap.css";
import {RadioPath,radioHeight} from "./RadioPath";
import {useRouting,RecoveryLane, projectedBackup, pathFor, receivers} from "./RecoveryLane";
import storm from "../../../scenarios/storm.json";

/* Interactive dependency map: lab host -> platform -> zone stores -> Edge/Node -> devices -> city services.
   Live state comes from zone snapshots. What-if and storm are qualitative propagation
   models, not a second execution of the firmware. Neither sends commands to the lab. */

type Layer = "host" | "platform" | "store" | "runtime" | "device" | "outcome";
type Node = {
  id: string; name: string; sub: string; layer: Layer; c: number; r: number; zone?: string;
  kind: string; info?: string; dev?: string; d?: Device; res?: string;
};
type Edge = { i: number; from: string; to: string; rel: string; hard: boolean; cond: string; link?: Link };
type Eff = "root" | "trigger" | "down" | "restricted" | "responding" | "blind" | "local" | "reserve" | "risk" | "stale" | "ok";
type Seed = { id: string; fault: string };
type Opts = { brain: boolean; reserves: boolean; rain: boolean };
type Hit = { eff: Eff; hop: number; why: string };
type Result = { transfers:Map<string,{cause:string;reserve?:string}>; st: Map<string, Hit>; used: Map<number, Eff>; stale: Set<number>; notes: string[] };

const ZONES = ["S1", "S2", "S3","S4"];
const DEVREL = new Set(["requires", "informs", "conflicts"]);
const RESOURCES = ["Pump", "Power supply", "Road sensor", "Detector", "Lamp", "Alert relay", "Air sensor", "Vibration sensor", "Fill sensor"];
const SERVICES = ["Flood control", "Field power", "Safe routes", "Traffic flow", "Public lighting", "Emergency response", "Air quality", "Bridge safety", "Sanitation","Home electricity","Home water","Home gas"];
const EXTRA = new Set(["R1 failure", "R2 failure", "Backup feedback loss"]);
const FAILURES = new Set(["Power loss", "Detector fault", "Sensor dropout", "Stale meter", "Stuck float", "Pump jam", "Lamp fault", "Radio loss"]);
const SEV: Record<Eff, number> = { root: 9, down: 8, trigger: 7, restricted: 6, responding: 5, blind: 4, stale: 4, local: 3, reserve: 2, risk: 1, ok: 0 };
const FX: Record<Eff, string> = {
  root: "Failed", trigger: "Hazard", down: "Service lost", restricted: "Restricted", responding: "Responding", blind: "Blind / stale",
  stale: "Stale", local: "Local only", reserve: "On reserve", risk: "No watchdog", ok: "Healthy",
};
const OFX: Partial<Record<Eff, string>> = {
  down: "Service lost", restricted: "Reduced", responding: "Active response", blind: "Reduced visibility", reserve: "Kept on reserve", local: "Kept, local only",
};
const STORM = storm.events.map(e=>({tick:e.tick,id:e.device??"wan",fault:e.fault??e.action!}));
const LANES = ["Host", "Platform", "Zone stores", "Zone runtime"];
const W = 170, H = 58, CX = 224, RY = 82, PX = 30, PY = 52;
const col = (v: string) => `var(--dm-${v})`;

function cls(f: string) {
  if (["Power loss", "Battery depletion", "Grid outage"].includes(f)) return "down";
  if (f === "Pump jam" || f === "Lamp fault") return "output";
  if (["Sensor dropout", "Detector fault", "Stale meter", "Stuck float"].includes(f)) return "blind";
  if (f === "Radio loss") return "radio";
  if (f === "Stale peer alert") return "deaf";
  if (f === "Collected" || f === "Dry tank") return "none";
  return "alert";
}
const INFRA: Record<string, string> = { host: "Host crash", sup: "Supervisor exits", radio: "Radio partition", wan: "WAN offline" };
const infraFault = (id: string) => INFRA[id] || (id.startsWith("st") ? "Store lost" : id.startsWith("gw") ? "Gateway crash" : "Worker crash");

/* ---------- graph from live snapshots ---------- */
function build(zones: Zone[], devices: Device[], links: Link[]) {
  const N: Node[] = [];
  const E: Edge[] = [];
  const zs = ZONES.filter((z) => zones.some((x) => x.zone === z));
  const devs = devices.filter((d) => d.manifest);
  const ids = new Set(devs.map((d) => d.manifest.id));
  const dl = links.filter((l) => ids.has(l.source) && ids.has(l.target));
  // Ignore feedback edges for layout only. Keep them in the graph and simulation.
  const depth: Record<string, number> = {};
  const visiting = new Set<string>();
  const level = (id:string):number => {
    if (depth[id]!=null) return depth[id];
    visiting.add(id);
    const parents=dl.filter(l=>l.target===id && !visiting.has(l.source));
    const result=Math.max(0,...parents.map(l=>level(l.source)+1));
    visiting.delete(id);
    return depth[id]=result;
  };
  ids.forEach(level);
  const maxD = Math.max(0, ...Object.values(depth));
  const outCol = 5 + maxD;

  N.push({ id: "host", name: "Lab host", sub: "This computer", layer: "host", c: 0, r: 0, kind: "Physical host",
    info: "Runs every process of the lab. Loss of the physical host is outside the model: it takes the whole lab down." });
  N.push({ id: "sup", name: "Supervisor", sub: "scripts/lab.py", layer: "platform", c: 1, r: 0, kind: "Local orchestration",
    info: "Starts the Node adapters, FastAPI gateways and the radio. The watchdog restarts exited workers, waiting 8 s for gateways and radio." });
  N.push({ id: "radio", name: "Radio relay", sub: "LoRa · SX1262", layer: "platform", c: 1, r: 0, kind: "Virtual radio",
    info: "Carries signed device summaries between zones. Power still flows on the independent supply wire when radio is down." });
  N.push({ id: "wan", name: "WAN uplink", sub: "Optional", layer: "platform", c: 1, r: 0, kind: "External network",
    info: "Local policies stay active offline. S1 weather updates need WAN access." });
  const port = import.meta.env.MODE === "share" ? 0 : Number(location.port) - ((Number(location.port) - 1) % 100);
  zs.forEach((z) => {
    const k = ZONES.indexOf(z);
    N.push({ id: "st" + z, name: "Store " + z, sub: z + ".sqlite3 · WAL", layer: "store", c: 2, r: 0, zone: z, kind: "Zone store",
      info: "One SQLite WAL file per zone. One transaction serialises sampling, safety checks, feedback, history, intent completion and the new state." });
    N.push({ id: "gw" + z, name: "Edge " + z, sub: "Gateway G" + z[1] + (port ? " · :" + (port + k) : ""), layer: "runtime", c: 3, r: 0, zone: z,
      kind: "Edge gateway (FastAPI)", info: "PIRA planner, forecasts, operator sessions and this console. An absent gateway leaves the Node running its local safety logic." });
    N.push({ id: "nw" + z, name: "Node " + z, sub: "C++17 worker", layer: "runtime", c: 3, r: 0, zone: z, kind: "Node worker",
      info: "Python adapter plus native C++17 host. Runs the 1 s tick, interlocks and the Local Brain for every device in the zone. Devices in a worker share one failure domain." });
  });
  devs.forEach((d) => {
    const m = d.manifest;
    N.push({ id: m.id, name: m.id + " " + m.name, sub: m.location, layer: "device", c: 4 + depth[m.id], r: 0, zone: m.zone,
      kind: m.name + " device", d, res: d.brain?.resource || RESOURCES[m.kind - 1] || "Output" });
    N.push({ id: "o" + m.id, name: SERVICES[m.kind - 1] || m.output, sub: m.id + " · " + m.location, layer: "outcome", c: outCol, r: 0,
      dev: m.id, kind: "City service", info: "What residents lose or keep when " + m.id + " is affected." });
  });

  const add = (from: string, to: string, rel: string, hard: boolean, cond: string, link?: Link) => E.push({ i: E.length, from, to, rel, hard, cond, link });
  add("host", "sup", "hosts", true, "Runs process");
  zs.forEach((z) => add("host", "st" + z, "hosts", true, "Disk + process"));
  add("host", "radio", "hosts", true, "Runs process");
  zs.forEach((z) => { add("sup", "gw" + z, "supervises", false, "Watchdog restart"); add("sup", "nw" + z, "supervises", false, "Watchdog restart"); });
  add("sup", "radio", "supervises", false, "Watchdog restart");
  zs.forEach((z) => { add("st" + z, "gw" + z, "persists", true, "Zone state"); add("st" + z, "nw" + z, "persists", true, "Zone state"); });
  zs.forEach((z) => add("radio", "nw" + z, "carries", false, "Peer summaries"));
  zs.forEach((z) => add("wan", "gw" + z, "optional", false, "Optional uplink"));
  devs.forEach((d) => zs.includes(d.manifest.zone) && add("nw" + d.manifest.zone, d.manifest.id, "runs", true, "1 s tick + interlocks"));
  devs.forEach((d) => zs.includes(d.manifest.zone) && add("gw" + d.manifest.zone, d.manifest.id, "plans", false, "PIRA interventions"));
  dl.forEach((l) => add(l.source, l.target, l.relation, l.hard, l.condition, l));
  devs.forEach((d) => add(d.manifest.id, "o" + d.manifest.id, "serves", true, "Keeps service running"));

  // rows: spread every column over the same height, ordering by predecessor barycentre
  const cols = new Map<number, Node[]>();
  N.forEach((n) => cols.set(n.c, [...(cols.get(n.c) || []), n]));
  const rows = Math.max(9, ...[...cols.values()].map((v) => v.length));
  const zi = (n: Node) => (n.zone ? ZONES.indexOf(n.zone) : 1);
  const by = Object.fromEntries(N.map((n) => [n.id, n]));
  [...cols.keys()].sort((a, b) => a - b).forEach((c) => {
    const list = cols.get(c)!;
    const bary = (n: Node) => {
      if (n.layer === "outcome") return by[n.dev!].r;
      const p = E.filter((e) => e.to === n.id && (DEVREL.has(e.rel) || e.rel === "runs") && by[e.from].c < c).map((e) => by[e.from].r);
      return p.length && c > 3 ? p.reduce((a, b) => a + b, 0) / p.length + zi(n) * 0.01 : zi(n) * 10 + list.indexOf(n) * 0.1;
    };
    const keyed = list.map((n) => [bary(n), n] as const).sort((a, b) => a[0] - b[0]);
    keyed.forEach(([, n], i) => (n.r = ((i + 0.5) * rows) / list.length - 0.5));
  });
  return { N, E, by, rows, cols: outCol + 1, maxD };
}
type Model = ReturnType<typeof build>;

/* ---------- cascade engine ---------- */
function simulate(M: Model, seeds: Seed[], o: Opts): Result {
  const { E, by } = M;
  const OUT = (id: string) => E.filter((e) => e.from === id), IN = (id: string) => E.filter((e) => e.to === id);
  const cross = (e: Edge) => DEVREL.has(e.rel) && by[e.from].zone !== by[e.to].zone;
  const st = new Map<string, Hit>(), used = new Map<number, Eff>(), stale = new Set<number>(), notes: string[] = [];
  const q: { id: string; s: string; hop: number; flood?: boolean }[] = [];
  const set = (id: string, eff: Eff, hop: number, why: string, via?: number) => {
    const p = st.get(id);
    if (p && SEV[p.eff] >= SEV[eff]) return false;
    st.set(id, { eff, hop: p ? Math.min(p.hop, hop) : hop, why });
    if (via != null) used.set(via, eff);
    return true;
  };
  const transfers:Result["transfers"]=new Map();
  const transfer = (n:Node,cause:string) => {
    if(!n.d)return;
    const faults=seeds.filter(x=>x.id===n.id).map(x=>x.fault);
    const reserve=o.brain?projectedBackup(n.d,faults,o.reserves):undefined;
    transfers.set(n.id,{cause,reserve});
    return reserve;
  };
  const pumpOff = new Set<string>();
  const floods = (id: string, hop: number) => {
    if (by[id]?.d?.manifest.kind === 1 && o.rain && !pumpOff.has(id)) { pumpOff.add(id); q.push({ id, s: "alert", hop, flood: true }); }
  };
  const outages=seeds.filter(s=>receivers.includes(s.id)).map(s=>s.id);
  const blackout=outages.length===receivers.length;
  if(blackout){
    E.filter(cross).forEach(e=>stale.add(e.i));
    notes.push("No receiver is available. Local workers retain samples while radio summaries expire.");
  }
  for (const sd of seeds) {
    const n = by[sd.id];
    if (!n) continue;
    if (n.layer !== "device") {
      set(n.id, "root", 0, sd.fault);
      if (n.id === "wan") { notes.push("WAN offline changes nothing: every zone runs local-first with no network services."); continue; }
      if (n.id === "radio") {
        E.filter(cross).forEach((e) => {
          stale.add(e.i);
          set(e.to, "blind", 1, e.rel === "requires"
            ? `Power still flows on the supply wire, but the hard "${e.cond}" link from ${e.from} is stale, so Edge interventions are blocked.`
            : e.hard ? `Hard "${e.cond}" link from ${e.from} is stale: Edge interventions blocked.` : `No "${e.cond}" from ${e.from} (cross-zone summary lost).`, e.i);
        });
        notes.push("Same-zone links stay fresh because local summaries never touch the radio.");
        continue;
      }
      q.push({ id: n.id, s: "down", hop: 0 });
      if (n.id.startsWith("gw")) notes.push("The watchdog restarts a gateway after about 8 s; zone state survives, sessions are revoked.");
      if (n.id.startsWith("nw")) notes.push("The watchdog restarts an exited worker; zone state in SQLite survives.");
      continue;
    }
    if(EXTRA.has(sd.fault))continue;
    const c = cls(sd.fault);
    const kind = n.d!.manifest.kind;
    if(kind===2 && (sd.fault==="Battery depletion" || sd.fault==="Grid outage")){
      const both=seeds.some(x=>x.id===n.id && x.fault===(sd.fault==="Grid outage"?"Battery depletion":"Grid outage"));
      if (!both) {
        set(n.id,"responding",0,sd.fault==="Grid outage"?"Battery supplies the load until depleted.":"Grid still supplies the load.");
        continue;
      }
    }
    if (FAILURES.has(sd.fault) || (kind === 2 && c === "down")) {
      const cause=kind===2&&sd.fault!=="Power loss"?"Grid outage + battery depleted":sd.fault;
      const reserve=transfer(n,cause);
      if(reserve){
        set(n.id,"reserve",0,cause+" → "+reserve+" would take over "+n.res!.toLowerCase()+".");
        continue;
      }
    }
    if (c === "none") { set(n.id, "ok", 0, sd.fault + ": no downstream effect."); continue; }
    if (c === "alert") { set(n.id, "trigger", 0, sd.fault); q.push({ id: n.id, s: "alert", hop: 0 }); continue; }
    set(n.id, "root", 0, sd.fault + (transfers.has(n.id) && o.brain ? " · no verified reserve, Local Brain escalates" : ""));
    if (c === "down") q.push({ id: n.id, s: "down", hop: 0 });
    else if (c === "output") { q.push({ id: n.id, s: "output", hop: 0 }); floods(n.id, 0); }
    else if (c === "blind") q.push({ id: n.id, s: "blind", hop: 0 });
    else if (c === "radio" || c === "deaf") {
      IN(n.id).filter(e=>c==="radio"?cross(e):DEVREL.has(e.rel)).forEach(e=>stale.add(e.i));
      if(c==="radio") OUT(n.id).filter(cross).forEach((e) => { stale.add(e.i); set(e.to, "blind", 1, `Cannot hear ${n.id} ("${e.cond}") over radio.`, e.i); });
      OUT(n.id).filter(e=>e.rel==="serves").forEach(e=>set(e.to,"blind",1,"Peer observations unavailable",e.i));
    }
  }
  let guard = 0;
  while (q.length && guard++ < 2000) {
    const { id, s, hop, flood } = q.shift()!;
    if (s === "down") floods(id, hop);
    for (const e of OUT(id)) {
      const t = e.to, tn = by[t], h = hop + 1;
      if (e.rel === "serves") {
        if (flood) continue;
        const lost = s === "down" || s === "output";
        set(t, lost ? "down" : s === "alert" ? "responding" : "blind", h, (lost ? "Lost: " : s === "alert" ? "Responding: " : "Degraded: ") + tn.name.toLowerCase(), e.i);
        continue;
      }
      if(stale.has(e.i) && cross(e) && e.rel!=="requires" && !flood) continue;
      if (s === "down") {
        if (e.rel === "hosts" || e.rel === "persists") { if (set(t, "down", h, `Lost its ${e.cond.toLowerCase()} (${by[id].name}).`, e.i)) q.push({ id: t, s: "down", hop: h }); }
        else if (e.rel === "supervises") set(t, "risk", h, "Keeps running, but nothing restarts it if it exits.", e.i);
        else if (e.rel === "runs") { if (set(t, "down", h, `No tick: ${by[id].name} is gone and devices in a worker share a failure domain. Local Brain runs inside the worker, so it cannot help.`, e.i)) q.push({ id: t, s: "down", hop: h }); }
        else if (e.rel === "plans") set(t, "local", h, "Edge gone: the Node keeps its local safety logic; no PIRA interventions until restart.", e.i);
        else if (e.rel === "requires") {
          const reserve=transfer(tn,"Supply interrupted by "+id);
          if (reserve) set(t, "reserve", h, "Supply interrupted → "+reserve+" would take over "+tn.res!.toLowerCase()+".", e.i);
          else if (set(t, "down", h, `No power on the supply wire from ${id}${o.brain ? " and no verified reserve." : "."}`, e.i)) q.push({ id: t, s: "down", hop: h });
        }
        else if (e.rel === "informs") set(t, "blind", h, `Lost "${e.cond}" input from ${id}.`, e.i);
        else if (e.rel === "conflicts") set(t, "blind", h, `Hard "${e.cond}" link stale: Edge interventions blocked.`, e.i);
      } else if (s === "blind") {
        if (e.rel === "requires" || e.rel === "conflicts") set(t, "blind", h, `Hard "${e.cond}" link from ${id} is invalid: Edge interventions blocked, local control continues.`, e.i);
        else if (e.rel === "informs") set(t, "blind", h, `"${e.cond}" from ${id} is invalid.`, e.i);
      } else if (s === "alert") {
        if (e.rel === "informs") {
          const k = tn.d?.manifest.kind;
          const why = flood && k === 3 ? "Canal overflows toward the crossing → road posts a hazard advisory."
            : k === 6 ? `${e.cond} from ${id} raises incident severity → beacon.`
            : k === 5 ? `${e.cond} → raises brightness on the avenue.`
            : `${e.cond} from ${id} → ${(tn.d?.manifest.action || "respond").toLowerCase()}.`;
          if (set(t, "responding", h, why, e.i)) q.push({ id: t, s: "alert", hop: h });
        } else if (e.rel === "conflicts") set(t, "restricted", h, "Route through the hazard withheld; no conflicting priority is granted.", e.i);
      }
    }
  }
  if (pumpOff.size) notes.push("Rain keeps falling while the pump is off. Water rises toward the critical level.");
  for(const seed of seeds){
    const d=by[seed.id]?.d;
    if(d?.manifest.kind===1 && seed.fault==="Rainfall"){
      notes.push(d.policy.inflow>d.policy.outflow
        ? "Rainfall: inflow exceeds the configured pumping rate. The graph shows potential downstream responses."
        : "Rainfall: pumping capacity can match inflow. The graph shows exposure if a flood alert occurs.");
    }
  }
  if(blackout)for(const n of M.N)if(n.d)set(n.id,"local",0,"Radio receivers offline. Local control only.");
  for(const e of E.filter(e=>e.rel==="serves")){
    const hit=st.get(e.from);
    if(hit && ["reserve","restricted","local","blind","responding"].includes(hit.eff))
      set(e.to,hit.eff,hit.hop+1,hit.why,e.i);
  }
  for(const n of M.N)if(n.d && st.get(n.id)?.eff==="down" && !st.get(n.id)?.why.startsWith("No power"))transfers.delete(n.id);
  return { st, used, stale, notes, transfers };
}
const score = (M: Model, r: Result) => {
  let lost = 0, deg = 0, res = 0, aff = 0;
  r.st.forEach((v, k) => {
    const n = M.by[k];
    if (n.layer === "outcome") { if(v.eff==="down") lost++; else if(v.eff!=="reserve") deg++; }
    else if (v.eff === "reserve") res++;
    else if (v.eff !== "root" && v.eff !== "trigger" && v.eff !== "ok") aff++;
  });
  return { lost, deg, res, aff };
};
const closure = (E: Edge[], id: string, dir: "up" | "down") => {
  const out = new Set<string>(), s = [id];
  while (s.length) {
    const c = s.pop()!;
    for (const e of E) {
      const nx = dir === "down" ? (e.from === c ? e.to : null) : (e.to === c ? e.from : null);
      if (nx && !out.has(nx)) { out.add(nx); s.push(nx); }
    }
  }
  return out;
};

/* ---------- live overlay ---------- */
function live(M: Model, zones: Zone[]): Map<string, Hit> {
  const m = new Map<string, Hit>();
  const zone = (z?: string) => zones.find((x) => x.zone === z);
  M.N.forEach((n) => {
    if (n.layer === "device" && n.d) {
      const d = n.d, z = zone(n.zone);
      if (z?.offline || !z?.watchdog) m.set(n.id, { eff: "stale", hop: 0, why: "Live observations unavailable. Showing the last sample." });
      else if (d.transmission) m.set(n.id,{eff:"blind",hop:0,why:d.transmission+". Local policy and packet delivery are tracked separately."});
      else if (d.health === "offline") m.set(n.id,{eff:"down",hop:0,why:d.result.reason || "Device supply unavailable"});
      else if (d.brain?.phase==="Verifying") m.set(n.id,{eff:"responding",hop:0,why:d.brain.reason});
      else if (d.brain?.service===false) m.set(n.id,{eff:"down",hop:0,why:d.brain.reason});
      else if (d.route?.failed) {
        const rx=d.route.packets.find(p=>p.gateway && p.gateway!==d.route?.home && Date.now()/1000-p.sent<6);
        m.set(n.id,{eff:rx?"reserve":"blind",hop:0,why:d.route.home+" unavailable. "+(rx?"Last radio receipt via "+rx.gateway:"Awaiting another receiver.")});
      }
      else if (d.brain?.active) m.set(n.id, { eff: "reserve", hop: 0, why: `Local Brain on ${d.brain.active}: ${d.brain.reason}` });
      else if (d.health === "critical") m.set(n.id, { eff: d.verified && d.frame.valid ? "trigger":"down", hop: 0, why: d.result?.reason || d.result?.mode });
      else if (d.health === "warning") m.set(n.id, { eff: "responding", hop: 0, why: d.result?.reason || d.result?.mode });
    }
    if ((n.layer === "runtime" || n.layer === "store") && zone(n.zone)?.offline) m.set(n.id, { eff: "stale", hop: 0, why: "Gateway disconnected. Process state unknown." });
    else if(n.id.startsWith("gw") && zone(n.zone)?.routes?.failed) m.set(n.id,{eff:"down",hop:0,why:"Radio receiver unavailable. Local API remains reachable."});
    else if(n.id.startsWith("nw") && !zone(n.zone)?.watchdog) m.set(n.id,{eff:"stale",hop:0,why:"Worker heartbeat expired"});
    if(n.dev && m.has(n.dev)) m.set(n.id,{...m.get(n.dev)!,hop:1});
  });
  if (zones.some((z) => !z.offline && (z.radio?.partition || !z.transport?.live))) m.set("radio", { eff: "blind", hop: 0, why: "Partition or transport down" });
  if (zones.some((z) => !z.offline && !z.wan)) m.set("wan", { eff: "local", hop: 0, why: "WAN offline: no impact by design" });
  return m;
}

/* ---------- component ---------- */
export function DepMap({ zones, devices, links, open }: { zones: Zone[]; devices: Device[]; links: Link[]; open: (d: Device) => void }) {
  const M = useMemo(() => build(zones, devices, links), [zones,devices,links]);
  const [mode, setMode] = useState<"live" | "whatif" | "storm">("live");
  const [sel, setSel] = useState<string | null>("A2");
  const [edgeKey, setEdgeSel] = useState<string | null>(null);
  const edgeId=(e:Edge)=>[e.from,e.rel,e.to].join(":");
  const edgeSel=M.E.find(e=>edgeId(e)===edgeKey)?.i;
  const [seeds, setSeeds] = useState<Seed[]>([]);
  const [o, setO] = useState<Opts>({ brain: true, reserves: true, rain: true });
  const [hideL, setHideL] = useState<Set<Layer>>(new Set());
  const [zoneF, setZoneF] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [flow, setFlow] = useState(true);
  const [labels, setLabels] = useState(true);
  const [spofOn, setSpofOn] = useState(true);
  const [trace, setTrace] = useState(false);
  const [full, setFull] = useState(false);
  const [present, setPresent] = useState(false);
  const [reveal, setReveal] = useState(99);
  const [tick, setTick] = useState(12);
  const [playing, setPlaying] = useState(false);
  const [T, setT] = useState({ x: 0, y: 0, k: 1 });
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ x: number; y: number; tx: number; ty: number; moved: boolean } | null>(null);
  const wave = useRef<ReturnType<typeof setInterval>>();
  const { N, E, by } = M;
  const compact = !full;
  // Preserve the graph's topological order and pair each outcome with its owner.
  const columns = Array.from({length: M.maxD + 1}, (_, i) =>
    N.filter(n => n.c === i + 4 && n.layer === "device").sort((a,b) => a.r - b.r));
  const pairHeight = hideL.has("outcome") || hideL.has("device") ? 82 : 136;
  const gridHeight = Math.max(1, ...columns.map(c => c.length)) * pairHeight;
  const CW = (compact ? PX * 2 + M.maxD * CX + W : PX * 2 + (M.cols - 1) * CX + W) + 26, CH = compact ? PY + gridHeight + 8 : PY + (M.rows - 1) * RY + H + 60;
  const pos = (n: Node) => {
    if (!compact) return { x: PX + n.c * CX, y: PY + n.r * RY };
    const owner = n.dev ? by[n.dev] : n;
    const lane = columns[owner.c - 4];
    const center = (lane.indexOf(owner) + .5) * gridHeight / lane.length;
    const offset = n.dev && !hideL.has("device") ? H + 6 : 0;
    return { x: PX + (owner.c - 4) * CX, y: PY + center - pairHeight / 2 + offset };
  };
  const cross = (e: Edge) => DEVREL.has(e.rel) && by[e.from].zone !== by[e.to].zone;
  const worst = (id: string) => (by[id].layer === "device" ? "Power loss" : infraFault(id));
  const presets = useMemo(() => {
    const has = (id: string) => !!by[id];
    const p: [string, Seed[]][] = [["Storm (storm.json)", STORM.filter((s) => has(s.id)).map(({ id, fault }) => ({ id, fault }))]];
    if (has("A2") && has("A1")) p.push(["Grid collapse in rain", [{ id: "A2", fault: "Grid outage" }, { id: "A2", fault: "Battery depletion" }, { id: "A1", fault: "Rainfall" }]]);
    p.push(["Radio partition", [{ id: "radio", fault: "Radio partition" }]]);
    if (has("gwS1")) p.push(["S1 Edge API crash", [{ id: "gwS1", fault: "Gateway crash" }]]);
    if (has("stS2")) p.push(["Store S2 lost", [{ id: "stS2", fault: "Store lost" }]]);
    p.push(["Host crash", [{ id: "host", fault: "Host crash" }]]);
    return p;
  }, [M]);
  const blast = useMemo(() => {
    const b: Record<string, { off: ReturnType<typeof score>; on: ReturnType<typeof score>; downs: number }> = {};
    N.forEach((n) => {
      if (n.layer === "outcome") return;
      const sd = [{ id: n.id, fault: worst(n.id) }];
      const off = simulate(M, sd, { brain: false, reserves: true, rain: true }), on = simulate(M, sd, { brain: true, reserves: true, rain: true });
      b[n.id] = { off: score(M, off), on: score(M, on), downs: [...off.st].filter(([k, v]) => v.eff === "down" && by[k].layer !== "outcome").length };
    });
    return b;
  }, [M]); // eslint-disable-line react-hooks/exhaustive-deps
  const SPOF = useMemo(() => new Set(N.filter((n) => blast[n.id]?.downs >= 2).map((n) => n.id)), [blast]); // eslint-disable-line react-hooks/exhaustive-deps
  const LONG = useMemo(() => {
    let best: string[] = [];
    const dfs = (p: string[]) => {
      const c = p[p.length - 1];
      if (p.length > best.length) best = p;
      E.filter((e) => DEVREL.has(e.rel) && e.from === c && !p.includes(e.to)).forEach((e) => dfs([...p, e.to]));
    };
    N.filter((n) => n.layer === "device").forEach((n) => dfs([n.id]));
    return best;
  }, [M]); // eslint-disable-line react-hooks/exhaustive-deps

  const R: Result | null = useMemo(() => {
    if (mode === "whatif" && seeds.length) return simulate(M, seeds, o);
    if (mode === "storm") { const sd = STORM.filter((e) => e.tick <= tick && by[e.id]).map(({ id, fault }) => ({ id, fault })); return sd.length ? simulate(M, sd, o) : null; }
    return null;
  }, [M, mode, seeds, o, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  const L = mode === "live" ? live(M, zones) : null;

  const radioSpace=mode==="storm"?0:radioHeight;
  const graphHeight=CH+radioSpace;
  /* pan / zoom */
  const fit = () => {
    const s = svg.current; if (!s) return;
    const w = s.clientWidth, h = s.clientHeight, right = compact || w < 760 || !s.closest(".dm-stage")?.querySelector(".dm-panel") ? 0 : 392;
    if(!w || !h)return;
    const k = compact ? Math.min(w / CW, h / graphHeight, 1.25) : Math.max(.05,Math.min((w - right - 20) / CW, (h - 50) / graphHeight, 1.4));
    setT({ k, x: (w - right - CW * k) / 2, y: Math.max(0, (h - (compact ? 0 : 50) - graphHeight * k) / 2) });
  };
  useEffect(() => {
    const s = svg.current; if (!s) return;
    const ro = new ResizeObserver(() => fit()); ro.observe(s);
    const wheel = (e: WheelEvent) => { e.preventDefault(); const r = s.getBoundingClientRect(); zoom(e.deltaY < 0 ? 1.12 : 1 / 1.12, e.clientX - r.left, e.clientY - r.top); };
    if (!compact) s.addEventListener("wheel", wheel, { passive: false });
    return () => { ro.disconnect(); s.removeEventListener("wheel", wheel); };
  }, [CW, graphHeight, compact, present, mode!=="live" || !!(sel && by[sel]) || edgeSel!=null]); // eslint-disable-line react-hooks/exhaustive-deps
  const zoom = (f: number, cx?: number, cy?: number) => setT((t) => {
    const s = svg.current!;
    const right=!compact && s.clientWidth>=760 && s.closest(".dm-stage")?.querySelector(".dm-panel")?392:0;
    cx ??= (s.clientWidth-right)/2; cy ??= s.clientHeight / 2;
    const k = Math.min(3, Math.max(0.05, t.k * f));
    return { k, x: cx - ((cx - t.x) * k) / t.k, y: cy - ((cy - t.y) * k) / t.k };
  });
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { if (present) setPresent(false); else { setSel(null); setEdgeSel(null); setTrace(false); } } };
    window.addEventListener("keydown", key); return () => window.removeEventListener("keydown", key);
  }, [present]);
  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => setTick((t) => { if (t >= 12) { setPlaying(false); return 12; } return t + 1; }), 700);
    return () => clearInterval(id);
  }, [playing]);
  useEffect(() => () => clearInterval(wave.current), []);
  const replay = (r = R) => {
    if (!r) return;
    const max = Math.max(0, ...[...r.st.values()].map((v) => v.hop));
    clearInterval(wave.current);
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return setReveal(99);
    setReveal(0);
    let h = 0;
    wave.current = setInterval(() => { h++; setReveal(h); if (h >= max) { clearInterval(wave.current); setReveal(99); } }, 600);
  };
  const runSeeds = (s: Seed[]) => { setSeeds(s); replay(simulate(M, s, o)); };
  const switchMode = (m: typeof mode) => { clearInterval(wave.current); setMode(m); setEdgeSel(null); setPlaying(false); setReveal(99); if (m !== "live" && sel && by[sel]?.layer === "outcome") setSel(null); };

  const select = (id: string | null) => { if (id && by[id]?.c < 4) setFull(true); setSel(id); setEdgeSel(null); };
  const onUp = (e: React.PointerEvent) => {
    const was = drag.current?.moved; drag.current = null; svg.current?.classList.remove("drag");
    if (was) return;
    const t = document.elementFromPoint(e.clientX, e.clientY) as Element | null;
    const g = t?.closest("[data-id]"), ed = t?.closest("[data-e]");
    if (g) select(g.getAttribute("data-id"));
    else if (ed && mode === "live") { setEdgeSel(ed.getAttribute("data-e")); setSel(null); }
    else if (mode === "live") select(null);
  };

  const down=seeds.filter(x=>receivers.includes(x.id)).map(x=>x.id);
  const chosen=sel?by[sel]:undefined;
  const focus=chosen?.d || (chosen?.dev?by[chosen.dev]?.d:undefined)
    || devices.find(d=>chosen?.zone===d.manifest.zone)
    || devices.find(d=>R?.transfers.has(d.manifest.id))
    || devices.find(d=>mode==="live" && (d.route?.failed||d.brain?.active)) || devices[0];
  const preview=mode==="whatif";
  const backup=(d:Device)=>preview?R?.transfers.get(d.manifest.id)?.reserve:d.brain?.active;
  const blocked=(d:Device)=>{
    const {zone,id}=d.manifest;
    if(seeds.some(x=>["host","nw"+zone,"st"+zone,"radio"].includes(x.id)))return "Source or relay offline";
    if(seeds.some(x=>x.id===id&&["Power loss","Radio loss"].includes(x.fault))&&!backup(d))return "No working transmitter";
    if(R?.st.get(id)?.eff==="down")return "Service down";
    if(d.manifest.kind===2&&R?.transfers.has(id)&&!backup(d))return "Supply unavailable";
  };
  const excluded=preview?devices.filter(d=>blocked(d)||seeds.some(s=>s.id===d.manifest.id&&["Power loss","Radio loss","Detector fault","Sensor dropout","Stale meter"].includes(s.fault))).map(d=>d.manifest.id):[];
  const routing=useRouting(mode==="storm"?undefined:focus,mode!=="live",down,excluded,preview&&focus?blocked(focus):undefined,L?.get(focus?.manifest.id)?.eff==="stale");
  const radioNodes=mode==="storm"||!focus?[]:[focus.manifest.id,...routing.gateway?routing.via:[]];
  const comparisonSeeds=preview?seeds:devices.flatMap(d=>d.faults.map(fault=>({id:d.manifest.id,fault})));
  const estimate=(brain:boolean)=>score(M,simulate(M,comparisonSeeds,{...o,brain,reserves:!preview||o.reserves})).lost;
  const protection=mode==="storm"||!comparisonSeeds.length?null:
    <span>Estimated services lost with these {preview?"scenario":"reported device"} faults · Auto off <b>{estimate(false)}</b> / on <b>{estimate(true)}</b></span>;
  /* ---------- map ---------- */
  const q = query.trim().toLowerCase();
  const up = mode === "live" && sel ? closure(E, sel, "up") : null;
  const dn = mode === "live" && sel ? closure(E, sel, "down") : null;
  const tr = trace ? new Set(LONG) : null;
  const trE = trace ? new Set(E.filter((e) => DEVREL.has(e.rel) && LONG.indexOf(e.to) === LONG.indexOf(e.from) + 1 && LONG.includes(e.from)).map((e) => e.i)) : null;
  const shown = (id: string) => { const v = R ? R.st.get(id) : L?.get(id); return v && (!R || v.hop <= reveal) ? v : null; };
  const vis = (n: Node) => !hideL.has(n.layer) && (!compact || n.c >= 4);
  const dim = (n: Node) =>
    (q && !(n.name + " " + n.sub + " " + (n.zone || "")).toLowerCase().includes(q)) ||
    (zoneF && n.zone && n.zone !== zoneF) || (zoneF && n.layer === "outcome" && by[n.dev!].zone !== zoneF) ||
    (!q && !zoneF && !tr && up && n.id !== sel && !up.has(n.id) && !dn!.has(n.id)) ||
    (tr && !tr.has(n.id) && !(n.layer === "outcome" && tr.has(n.dev!)));
  const lanes = [...LANES, ...Array.from({ length: M.maxD + 1 }, (_, i) => (M.maxD === 3 ? ["Sensors & supply", "Primary control", "Field relay", "Responders"][i] : i ? "Cascade step " + i : "Sources")), "City services"];

  // Route links that skip stages through open rows between the paired cards.
  const tracks: number[] = [];
  const edges = E.map((e) => {
    const a = by[e.from], b = by[e.to];
    if ((compact && e.rel === "serves") || !vis(a) || !vis(b)) return null;
    const p = pos(a), r = pos(b), x1 = p.x + W, y1 = p.y + H / 2, x2 = r.x, y2 = r.y + H / 2, dx = Math.max(40, (x2 - x1) * 0.5);
    let labelY = (y1 + y2) / 2 - 5;
    let d = `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}`;
    if (compact && DEVREL.has(e.rel) && b.c > a.c + 1) {
      const obstacles = N.filter(n => vis(n) && (n.dev ? by[n.dev] : n).c > a.c &&
        (n.dev ? by[n.dev] : n).c < b.c).map(n => pos(n).y);
      let best = Infinity;
      for (let y = PY; y < CH - 8; y += 4) {
        if (obstacles.some(top => y > top - 9 && y < top + H + 16)) continue;
        const cost = Math.abs(y - (y1 + y2)/2) + tracks.filter(t => Math.abs(t-y) < 19).length * CH;
        if (cost < best) { best = cost; labelY = y; }
      }
      if (isFinite(best)) {
        tracks.push(labelY);
        d = `M${x1},${y1} C${x1+40},${y1} ${x1+14},${labelY} ${x1+54},${labelY} H${x2-54} C${x2-14},${labelY} ${x2-40},${y2} ${x2},${y2}`;
        labelY -= 4;
      }
    }
    let c = "dm-e" + (DEVREL.has(e.rel) ? " dev" : "") + (e.hard ? "" : " soft");
    let stroke: string | undefined;
    const fx = R?.used.get(e.i), tv = shown(e.to);
    const isStale = R ? R.stale.has(e.i) : mode === "live" && e.link && !e.link.fresh;
    const interrupted=mode==="live" ? e.link && a.d?.transmission :
      preview && cross(e) && (down.length===4 || (a.d&&blocked(a.d)));
    if(interrupted) c+=" interrupted"+(isStale?" stale":"");
    else if (isStale) c += " stale";
    else if (fx && tv) { c += " fx"; stroke = col(fx); }
    else if (up && (e.to === sel || up.has(e.to)) && (e.from === sel || up.has(e.from))) c += " hi up";
    else if (dn && dn.has(e.to) && (e.from === sel || dn.has(e.from))) c += " hi dn";
    else if (trE?.has(e.i)) c += " hi dn";
    else if (dim(a) || dim(b) || (R && seeds.some(s=>!receivers.includes(s.id)))) c += " dim";
    else if (preview&&down.length) c+=" radioContext";
    const moving = flow && !interrupted && !c.includes("dim") && !c.includes("stale") && (!e.hard || c.includes("fx") || c.includes("hi"));
    if (moving) c += " flow";
    const dash = flow && e.hard && moving ? "10 6" : undefined;
    return (
      <g key={edgeId(e)}>
        <path className={c} d={d} style={{ stroke, strokeDasharray: dash }} />
        <path d={d} data-e={edgeId(e)} stroke="transparent" strokeWidth={12} fill="none" style={{ cursor: mode==="live"?"pointer":"inherit" }}
          tabIndex={mode==="live"?0:-1} role="button" aria-label={a.name+" → "+b.name}
          onKeyDown={ev=>{if(mode==="live" && ["Enter"," "].includes(ev.key)){ev.preventDefault();setSel(null);setEdgeSel(edgeId(e))}}}/>
        {labels && DEVREL.has(e.rel) && <text className={"dm-el" + (c.includes("dim") ? " dim" : "")} x={(x1 + x2) / 2} y={labelY} textAnchor="middle">{e.rel}</text>}
      </g>
    );
  });
  const nodes = N.map((n) => {
    if (!vis(n)) return null;
    const p = pos(n), v = shown(n.id);
    const service = compact && n.layer === "outcome";
    let c = "dm-n " + n.layer;
    let sub = n.layer === "device" && n.d?.result ? n.d.result.mode : n.sub;
    if (v) { c += " fx" + (v.eff === "blind" || v.eff === "stale" ? " blindfx" : ""); sub = n.layer === "outcome" ? OFX[v.eff] || FX[v.eff] : FX[v.eff]; }
    if(mode==="live" && n.d?.faults.length){sub=n.d.faults.join(", ");c+=" activeFault"}
    if(mode==="live" && n.d?.transmission){sub=n.d.transmission;c+=" interrupted"}
    if(n.d && mode!=="storm"){
      const d=n.d, r=backup(d), home="G"+n.zone?.slice(1);
      const last=d.route?.packets.find(p=>p.gateway&&Date.now()/1000-p.sent<6);
      const alt=preview?(!blocked(d)&&down.includes(home)?pathFor(n.zone!,down,d.route?.mesh,excluded).gateway:undefined):
        (!d.transmission&&v?.eff!=="stale"&&last?.gateway!==home?last?.gateway:undefined);
      const noPath=preview?!!blocked(d)||down.length===4:d.route?.failed&&!alt&&!d.transmission&&v?.eff!=="stale";
      if(alt||noPath||r&&v?.eff==="reserve"){
        sub=[r&&v?.eff!=="stale"?r+(preview?" projected":" "+d.brain?.phase):"",alt?[...(preview?pathFor(n.zone!,down,d.route?.mesh,excluded).via:last?.hops?.slice(0,-1).map(h=>h.to)||[]),alt].join(" → "):noPath?(preview?"No route":"Awaiting RX"):""].filter(Boolean).join(" · ");
      }
    }
    const hopIndex=radioNodes.indexOf(n.id);
    if(hopIndex>0&&routing.gateway)sub="Relay → "+(radioNodes[hopIndex+1]||routing.gateway);
    if(hopIndex===0&&routing.gateway&&routing.pin)sub="Pinned → "+(radioNodes[1]||routing.gateway);
    const lines = compact && !service && String(sub).length > 20
      ? String(sub).match(/.{1,20}(?:\s|$)|.{1,20}/g)?.slice(0,2) : null;
    if (!radioNodes.includes(n.id)&&dim(n) && (!v || q || zoneF || trace)) c += " dim";
    if (sel === n.id) c += " sel";
    return (
      <g key={n.id} className={c} style={v ? ({ "--fx": col(v.eff) } as React.CSSProperties) : undefined} data-id={n.id}
        transform={`translate(${p.x},${p.y})`} tabIndex={0} role="button" aria-label={n.name}
        onKeyDown={(e) => {if(["Enter"," "].includes(e.key)){e.preventDefault();select(n.id)}}}>
        {spofOn && SPOF.has(n.id) && !v && <rect className="dm-spof" x={-5} y={-5} width={W + 10} height={H + 10} rx={13} />}
        {v && v.eff === "root" && R && <rect className="dm-pulse" x={-4} y={-4} width={W + 8} height={H + 8} rx={13} fill="none" stroke={col("root")} strokeWidth={2} />}
        <title>{n.name} - {sub}</title>
        <rect className="box" width={W} height={service ? 48 : H} rx={10} />
        {n.zone && <><rect x={W - 34} y={8} width={26} height={17} rx={8.5} fill={col(n.zone)} /><text className="zt" x={W - 21} y={20.5} textAnchor="middle">{n.zone}</text></>}
        {n.d && mode!=="storm" && (focus===n.d||backup(n.d)) && v?.eff!=="stale" &&
          ["R1","R2"].map((key,j)=>{
            const active=backup(n.d!)===key;
            const unavailable=preview?!o.reserves||seeds.some(x=>x.id===n.id&&(x.fault===key+" failure"||x.fault==="Backup feedback loss")):
              n.d?.brain?.unavailable.includes(key)||n.d?.brain?.rejected?.includes(key);
            const tone=unavailable?"#ab3825":active?(preview||n.d?.brain?.phase==="Verifying"?"#ad610a":"#147549"):"#776e61";
            return <g key={key} transform={`translate(${W+3},${j?H-19:0})`}>
              <title>{key} · {unavailable?"Unavailable":active?preview?"Projected":"Selected":"Standby"}</title>
              <rect width={26} height={18} rx={5} fill={active||unavailable?tone:"#fff"} stroke={tone}/>
              <text x={13} y={13} textAnchor="middle" style={{fontSize:11,fontWeight:700,fill:active||unavailable?"#fff":tone}}>{key}</text>
            </g>
          })}
        <text className="t" x={10} y={service ? 19 : 24}>{n.name}</text>
        <text className="s" x={10} y={service ? 37 : lines ? 39 : 45}>{lines
          ? lines.map((line,i)=><tspan key={i} x={10} dy={i ? 14 : 0}>{line}</tspan>)
          : String(sub).slice(0,24)}</text>
      </g>
    );
  });

  /* ---------- panels ---------- */
  const nm = (id: string) => by[id]?.name || id;
  const LinkBtn = ({ e, other }: { e: Edge; other: string }) => (
    <button onClick={() => select(other)}>{nm(other)} <small>{e.rel}{e.hard ? " · hard" : ""}{e.link && !e.link.fresh ? " · stale" : ""}</small></button>
  );
  const effects = (r: Result) => (
    <div className="dm-eff">
      {[...r.st].sort((x, y) => x[1].hop - y[1].hop || SEV[y[1].eff] - SEV[x[1].eff]).map(([k, v]) => (
        <div key={k} onClick={() => select(k)}>
          <i style={{ background: col(v.eff) }} />
          <span><b>{nm(k)}</b> · {by[k].layer === "outcome" ? OFX[v.eff] || FX[v.eff] : FX[v.eff]} <small>hop {v.hop} · {v.why}</small></span>
        </div>
      ))}
    </div>
  );
  const Toggle = ({ k, label }: { k: keyof Opts; label: string }) => (
    <label className="dm-tg"><input type="checkbox" checked={o[k]} onChange={(e) => setO({ ...o, [k]: e.target.checked })} /> {label}</label>
  );
  let panel: JSX.Element | null = null;
  if (mode === "whatif") {
    const n = sel ? by[sel] : null;
    const s = R && score(M, R), alt = R && score(M, simulate(M, seeds, { ...o, brain: !o.brain }));
    panel = (
      <>
        <div><h2>What if…</h2><p className="dm-muted">Break one or more components. Power travels over <b>requires</b>, warnings over <b>informs</b>, route restriction over <b>conflicts</b>, and the Local Brain moves to reserve. Nothing is sent to the lab.</p></div>
        <div><h3>Scenarios</h3><div className="dm-faults">{presets.map(([name, sd]) => <button key={name} onClick={() => { select(null); runSeeds(sd); }}>{name}</button>)}</div></div>
        <div className="dm-pills"><Toggle k="brain" label="Local Brain on Auto" /><Toggle k="reserves" label="Allow reserves" /><Toggle k="rain" label="Raining" /></div>
        {n && n.layer !== "outcome" ? (
          <div><h3>Fail {n.name}</h3><div className="dm-faults">
            {(n.layer === "device" ? Array.from(new Set([...n.d!.manifest.faults,...EXTRA])) : [infraFault(n.id)]).map((f) => {
              const on = seeds.some((x) => x.id === n.id && x.fault === f);
              return <button key={f} className={on ? "on" : ""} onClick={() => runSeeds(on ? seeds.filter((x) => !(x.id === n.id && x.fault === f)) : [...seeds, { id: n.id, fault: f }])}>{f}</button>;
            })}
          </div></div>
        ) : <div className="dm-banner info">Click any component on the map to choose how it fails, or start from a scenario.</div>}
        {R && s && alt && (
          <>
            <div><h3>Failures injected</h3><div className="dm-seeds">{seeds.map((x, i) => <button key={i} onClick={() => setSeeds(seeds.filter((_, j) => j !== i))}>{by[x.id]?.layer === "device" ? x.id : nm(x.id)}: {x.fault} ✕</button>)}</div></div>
            <div className="dm-big"><div><b style={{ color: col("root") }}>{s.lost}</b><span>city services lost</span></div><div><b>{s.deg}</b><span>responding or degraded</span></div><div><b style={{ color: col("reserve") }}>{s.res}</b><span>held on reserve</span></div></div>
            <div className={"dm-banner " + (o.brain && alt.lost > s.lost ? "ok" : "info")}>
              {o.brain ? <>With Local Brain off this would lose <b>{alt.lost}</b> service{alt.lost === 1 ? "" : "s"}{alt.lost > s.lost ? ` — the Brain saves ${alt.lost - s.lost}.` : ". Same number of services lost."}</>
                : <>With Local Brain on Auto this would lose <b>{alt.lost}</b>{s.lost > alt.lost ? ` — ${s.lost - alt.lost} fewer.` : ". Same number of services lost."}</>}
            </div>
            {R.notes.map((t) => <p key={t} className="dm-muted">{t}</p>)}
            <div className="dm-pills"><button onClick={() => replay()}>▶ Replay propagation</button><button onClick={() => setSeeds([])}>Clear all</button></div>
            {effects(R)}
          </>
        )}
      </>
    );
  } else if (mode === "storm") {
    const s = R && score(M, R);
    panel = (
      <>
        <div><h2>Storm replay</h2><p className="dm-muted">scenarios/storm.json, seed {storm.seed}. This timeline models possible effects. Use Scenarios to run the actual policies.</p></div>
        <div className="dm-eff">{STORM.map((e) => <div key={e.tick}><i style={{ background: e.tick <= tick ? col("root") : "var(--dm-line)" }} /><span><b>T+{e.tick} s · {e.id === "wan" ? "WAN" : e.id}</b> {e.fault}</span></div>)}</div>
        {R && s ? <><div className="dm-big"><div><b style={{ color: col("root") }}>{s.lost}</b><span>services lost</span></div><div><b>{s.deg}</b><span>responding or degraded</span></div></div>
          {R.notes.map((t) => <p key={t} className="dm-muted">{t}</p>)}{effects(R)}</> : <p className="dm-muted">Nothing has happened yet at T+{tick} s.</p>}
      </>
    );
  } else if (edgeSel != null && E[edgeSel]) {
    const e = E[edgeSel], a = by[e.from], b = by[e.to], l = e.link;
    panel = (
      <>
        <button className="dm-x" onClick={() => setEdgeSel(null)} aria-label="Close">✕</button>
        <div><h2>{a.name} → {b.name}</h2><p className="dm-muted">{e.cond}</p></div>
        <div className="dm-kv">
          <span>Relation</span><b>{e.rel}</b><span>Strength</span><b>{e.hard ? "Hard" : "Soft"}</b>
          {mode==="live" && a.d?.transmission && <><span>Source</span><b>{a.d.transmission}</b></>}
          {l && <><span>Provenance</span><b>{l.provenance}</b><span>Observation</span><b style={{ color: l.fresh ? undefined : col("responding") }}>{l.fresh ? "Fresh" : "Stale or unknown"}{l.age != null ? ` · age ${l.age} / ${l.ttl} ticks` : ""}</b>
            <span>Confidence</span><b>{l.confidence}</b><span>Owner</span><b>{l.owner} · v{l.version}</b>
            <span>Transport</span><b>{cross(e) ? `Radio, ${a.zone} → ${b.zone}` : `Local summary inside ${a.zone}`}{e.rel === "requires" ? " · power on the supply wire" : ""}</b></>}
        </div>
        <p className="dm-muted">{e.rel === "requires" ? `If ${a.id} has no supply, ${b.id} loses power. A stale or unavailable observation blocks Edge interventions on ${b.id}.`
          : e.rel === "conflicts" ? `When ${a.id} alerts, ${b.id} may not grant a priority that sends traffic into the hazard. Stale data blocks interventions.`
          : e.rel === "informs" ? `A fresh alert from ${a.id} makes ${b.id} respond. Soft: it can warn, never veto.`
          : e.hard ? `Hard: ${b.name} cannot run without it.` : `Soft: losing it degrades but does not stop ${b.name}.`}</p>
        <div className="dm-pills"><button onClick={() => select(e.from)}>Open {a.name}</button><button onClick={() => select(e.to)}>Open {b.name}</button></div>
      </>
    );
  } else if (sel && by[sel]) {
    const n = by[sel], b = blast[sel], d = n.d, lv = L?.get(sel);
    panel = (
      <>
        <button className="dm-x" onClick={() => select(null)} aria-label="Close">✕</button>
        <div><h2>{n.name}</h2><p className="dm-muted">{n.kind}{n.zone ? " · zone " + n.zone : ""}</p></div>
        <div className="dm-pills">
          {n.zone && <span className="dm-pill" style={{ color: col(n.zone), borderColor: col(n.zone) }}>{n.zone}</span>}
          <span className="dm-pill">{n.layer}</span>
          {lv && <span className="dm-pill" style={{ color: col(lv.eff), borderColor: col(lv.eff) }}>{FX[lv.eff]}</span>}
          {SPOF.has(sel) && <span className="dm-pill" style={{ color: col("root"), borderColor: col("root") }}>single point of failure</span>}
        </div>
        {d ? (
          <div className="dm-kv">
            <span>Location</span><b>{d.manifest.location}</b>
            {mode==="live" && d.transmission && <><span>Transmission</span><b>{d.transmission}</b></>}
            <span>Now</span><b>{d.result?.mode} · {d.health}</b>
            <span>Measures</span><b>{d.manifest.metric} {d.frame?.valid && d.frame.power ? `${d.frame.x} ${d.manifest.unit}` : "unavailable"}</b>
            <span>Output</span><b>{d.manifest.output} · {d.feedback}</b>
            <span>Edge action</span><b>{d.manifest.action}</b>
            <span>Local Brain</span><b>{d.brain ? `${d.brain.phase}${d.brain.active ? " on " + d.brain.active : ""} · ${d.brain.resource}` : "No reserve telemetry"}</b>
            {d.faults?.length > 0 && <><span>Active faults</span><b style={{ color: col("root") }}>{d.faults.join(", ")}</b></>}
            <span>Policy</span><b>{Object.entries(d.policy || {}).map(([k, v]) => k + " " + v).join(" · ")}</b>
          </div>
        ) : n.info && <p>{n.info}</p>}
        {lv?.why && <div className="dm-banner info">{lv.why}</div>}
        {b && (
          <div><h3>Blast radius if it {n.layer === "device" ? "loses power" : "fails"}</h3>
            <div className="dm-big"><div><b style={{ color: col("root") }}>{b.off.lost}</b><span>services lost, Local Brain off</span></div><div><b style={{ color: col("reserve") }}>{b.on.lost}</b><span>services lost, Local Brain on</span></div><div><b>{b.off.aff}</b><span>components touched</span></div></div>
          </div>
        )}
        {SPOF.has(sel) && <div className="dm-banner">{b.downs} other components lose service when this fails{n.layer === "device" ? " and Local Brain is off" : ""}.</div>}
        <div className="dm-links">
          <div><h3>Needs</h3>{E.filter((e) => e.to === sel).map((e) => <LinkBtn key={e.i} e={e} other={e.from} />)}{!E.some((e) => e.to === sel) && <p className="dm-muted">Nothing</p>}</div>
          <div><h3>Needed by</h3>{E.filter((e) => e.from === sel).map((e) => <LinkBtn key={e.i} e={e} other={e.to} />)}{!E.some((e) => e.from === sel) && <p className="dm-muted">Nothing</p>}</div>
        </div>
        <div className="dm-pills">
          {n.layer !== "outcome" && <button className="on" onClick={() => switchMode("whatif")}>What if it fails…</button>}
          {d && <button onClick={() => open(d)}>Open workspace</button>}
        </div>
      </>
    );
  }

  const comps = N.filter((n) => n.layer !== "outcome").length;
  const dl = E.filter((e) => DEVREL.has(e.rel));
  const s = R && score(M, R);
  const liveStale = dl.filter((e) => e.link && !e.link.fresh).length;
  const legend: Eff[] = R ? (["root", "trigger", "down", "restricted", "responding", "blind", "local", "reserve", "risk"] as Eff[]).filter((k) => [...R.st.values()].some((v) => v.eff === k))
    : L ? ([...new Set([...L.values()].map((v) => v.eff))] as Eff[]) : [];

  return (
    <div className={"dm" + (compact ? " compact" : "") + (present ? " present" : "")}>
      <div className="dm-head">
        <p>{compact ? "Follow dependencies from left to right. Each service sits below its device." : "Follow the lab host through gateways and devices to city services."} Select a card or link for details.</p>
        <div className="dm-tabs" role="tablist" aria-label="Map mode">
          {(["live", "whatif", "storm"] as const).map((m) => (
            <button key={m} role="tab" aria-selected={mode === m} className={mode === m ? "on" : ""} onClick={() => switchMode(m)}>{{ live: "Live", whatif: "What-if", storm: "Storm replay" }[m]}</button>
          ))}
        </div>
      </div>
      {mode==="live" && devices.filter(d=>d.transmission||d.recovered||d.faults.length).map(d=><button key={d.manifest.id} className={"txNotice"+(d.recovered?" restored":"")} onClick={()=>select(d.manifest.id)}>
        <b>{d.manifest.id} {d.manifest.name}</b> {d.transmission || (d.recovered?"Packets restored":"Active fault")} {d.faults.join(", ")} {d.remaining!=null?d.remaining+" s":""}
        {links.some(l=>l.source===d.manifest.id) && " · Feeds "+links.filter(l=>l.source===d.manifest.id).map(l=>l.target+(l.fresh?" (fresh)":" (stale)")).join(", ")}
      </button>)}
      <section className="dm-stats" aria-label="Map summary">
        <div><span>Components</span><b>{comps}</b></div>
        <div><span>Device links</span><b>{dl.length}</b> <small>{dl.filter((e) => e.hard).length} hard</small></div>
        <div><span>Cross-zone (radio)</span><b>{dl.filter(cross).length}</b></div>
        <div><span>Single points of failure</span><b className="warn">{SPOF.size}</b></div>
        <div><span>Longest cascade</span><b>{LONG.length}</b> <small>devices</small></div>
        {mode === "live" && <div><span>Stale links now</span><b className={liveStale ? "warn" : ""}>{liveStale}</b></div>}
        {s && <><div><span>City services lost</span><b className={s.lost ? "warn" : ""}>{s.lost}</b></div><div><span>Components affected</span><b>{s.aff}</b></div><div><span>Held by Local Brain</span><b style={{ color: col("reserve") }}>{s.res}</b></div></>}
      </section>
      <div className="dm-bar">
        <div className="dm-tabs" aria-label="Layout">
          <button aria-pressed={compact} className={compact ? "on" : ""} onClick={()=>setFull(false)}>Device view</button>
          <button aria-pressed={full} className={full ? "on" : ""} onClick={()=>setFull(true)}>Full network</button>
        </div>
        <label className="dm-search"><input placeholder="Find a component" aria-label="Find a component" value={query} onChange={(e) => { const value=e.target.value; setQuery(value);
          if (value.trim() && N.some(n=>n.c<4 && n.name.toLowerCase().includes(value.toLowerCase())) &&
              !N.some(n=>n.c>=4 && n.name.toLowerCase().includes(value.toLowerCase()))) setFull(true);
        }} /></label>
        <div className="dm-pills">
          {([["host", "Host"], ["platform", "Platform"], ["store", "Stores"], ["runtime", "Runtime"], ["device", "Devices"], ["outcome", "City services"]] as [Layer, string][]).filter(([k])=>full || k==="device" || k==="outcome").map(([k, l]) => (
            <button key={k} className={"dm-chip" + (hideL.has(k) ? " off" : "")} onClick={() => { const n = new Set(hideL); n.has(k) ? n.delete(k) : n.add(k); setHideL(n); }}>{l}</button>
          ))}
          {ZONES.map((z) => <button key={z} className={"dm-chip" + (zoneF === z ? " on" : "")} onClick={() => setZoneF(zoneF === z ? null : z)}><i style={{ background: col(z) }} />{z}</button>)}
        </div>
        <div className="dm-grow" />
        <label className="dm-tg"><input type="checkbox" checked={flow} onChange={(e) => setFlow(e.target.checked)} /> Live flow</label>
        <label className="dm-tg"><input type="checkbox" checked={labels} onChange={(e) => setLabels(e.target.checked)} /> Link labels</label>
        <label className="dm-tg"><input type="checkbox" checked={spofOn} onChange={(e) => setSpofOn(e.target.checked)} /> Single points of failure</label>
        <button className={trace ? "on" : ""} onClick={() => setTrace(!trace)}>Trace longest cascade</button>
        <button onClick={() => setPresent(!present)}>{present ? "Exit" : "Present"}</button>
      </div>
      {mode!=="storm" && focus && <RecoveryLane routing={routing} excluded={excluded} comparison={protection} key={mode+focus.manifest.id}
        d={focus} devices={devices} choose={select} preview={preview} flow={flow}
        stale={L?.get(focus.manifest.id)?.eff==="stale"}
        down={down} toggle={id=>runSeeds(down.includes(id)?seeds.filter(x=>x.id!==id):[...seeds,{id,fault:"Receiver offline"}])}
        faults={seeds.filter(x=>x.id===focus.manifest.id).map(x=>x.fault)}
        reserves={o.reserves} auto={o.brain} blocked={preview?blocked(focus):undefined}
        {...R?.transfers.get(focus.manifest.id)} />}
      {mode === "storm" && (
        <div className="dm-timebar">
          <button onClick={() => { if (!playing && tick >= 12) setTick(0); setPlaying(!playing); }}>{playing ? "❚❚ Pause" : "▶ Play"}</button>
          <div className="dm-track">
            {STORM.map((e) => <span key={e.tick} className="dm-mk" style={{ left: (e.tick / 12) * 100 + "%" }}>{e.id === "wan" ? "WAN" : e.id}</span>)}
            <input type="range" min={0} max={12} value={tick} aria-label="Simulated tick" onChange={(e) => { setPlaying(false); setTick(Number(e.target.value)); }} />
          </div>
          <b>T+{tick} s</b>
        </div>
      )}
      <div className="dm-stage">
        <div className="dm-canvas">
        <svg ref={svg} role="img" aria-label="Dependency graph"
          onPointerDown={(e) => {
            if(!e.isPrimary||e.button!==0)return;
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = { x: e.clientX, y: e.clientY, tx: T.x, ty: T.y, moved: false };
          }}
          onLostPointerCapture={()=>{drag.current=null;svg.current?.classList.remove("drag")}}
          onPointerMove={(e) => {
            const g = drag.current; if (!g) return;
            const dx = e.clientX - g.x, dy = e.clientY - g.y;
            if (!g.moved && Math.hypot(dx, dy) > 4) { g.moved = true; svg.current!.classList.add("drag"); svg.current!.setPointerCapture(e.pointerId); }
            if (g.moved) setT((t) => ({ ...t, x: g.tx + dx, y: g.ty + dy }));
          }}
          onPointerUp={e=>{if(e.isPrimary && drag.current)onUp(e)}}>
          <g transform={`translate(${T.x},${T.y}) scale(${T.k}) translate(0,${radioSpace})`}>
            {(compact ? lanes.slice(4,-1) : lanes).map((l, i) => <g key={i}><rect className="dm-laneb" x={PX + i * CX - 12} y={8} width={W + 24} height={CH - 16} rx={14} /><text className="dm-lane" x={PX + i * CX} y={32}>{l}</text></g>)}
            {edges}
            {nodes}
            {focus&&mode!=="storm"&&<RadioPath source={focus.manifest.id} routing={routing} preview={preview}
              down={down} width={CW} cardWidth={W} flow={flow} blocked={preview?blocked(focus):undefined}
              position={id=>by[id]?.layer==="device"&&vis(by[id])?pos(by[id]):undefined}/>}
          </g>
        </svg>
        </div>
        <div className="dm-zoom"><button aria-label="Zoom in" onClick={() => zoom(1.2)}>+</button><button aria-label="Zoom out" onClick={() => zoom(1 / 1.2)}>−</button><button aria-label="Fit to screen" onClick={fit}>⤢</button></div>
        <div className="dm-legend">
          {mode!=="storm"&&<><span><i className="ln" style={{borderColor:"#087361"}}/>radio path</span><span><i className="ln soft" style={{borderColor:"#be4229"}}/>failed link</span></>}
          <span><i className="ln" />hard</span><span><i className="ln soft" />soft</span>
          {(R ? R.stale.size > 0 : liveStale > 0) && <span><i className="ln stale" />stale link</span>}
          {legend.map((k) => <span key={k}><i style={{ background: col(k) }} />{FX[k]}</span>)}
          {spofOn && !R && <span><i style={{ border: "1.5px dashed var(--dm-root)" }} />single point of failure</span>}
          {ZONES.map((z) => <span key={z}><i style={{ background: col(z), borderRadius: "50%" }} />{z}</span>)}
        </div>
        {trace && (
          <div className="dm-trace">
            {LONG.map((id, i) => {
              const e = i ? E.find((x) => x.from === LONG[i - 1] && x.to === id) : null;
              return <span key={id}>{e && <em>— {e.rel} → </em>}<b>{nm(id)}</b></span>;
            })}
            <em>· {LONG.length} devices across {new Set(LONG.map((id) => by[id].zone)).size} zones, {LONG.slice(1).filter((id, i) => by[id].zone !== by[LONG[i]].zone).length} radio hops</em>
          </div>
        )}
        {panel && <aside key={mode==="live"?edgeKey||sel:mode} className="dm-panel">{panel}</aside>}
      </div>
    </div>
  );
}
