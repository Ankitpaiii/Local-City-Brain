import { lazy, Suspense, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Home,
  Workflow,
  Cpu,
  FlaskConical,
  ScrollText,
  Settings2,
  Building2,
  ChevronRight,
  ChevronDown,
  Wifi,
  TriangleAlert,
  OctagonAlert,
  Play,
  Pause,
  RotateCcw,
  StepForward,
  CloudOff,
  Radio,
  LogIn,
  Check,
  Download,
  X,
  Activity,
  MousePointerClick,
  Clock3,
  ReceiptText,
} from "lucide-react";
import {
  api,
  Device,
  Zone,
  role,
  localDemo, changeDemoRole,
  logout,
  useCity,
  ids,
  names,
  Link,
  endpoint,
} from "./client";
import {
  Data,
  Events,
  Faults,
  Impact,
  Workspace,
  Run,
  modules,
  icons,
} from "./workspace";
import { Badge, Lab, Spark } from "./scene";
import { Brain } from "./brain";
import { DepMap } from "./depmap";
import { BrainCircuit,MapPinned } from "lucide-react";
import {Billing} from "./billing";
import {Latency} from "./latency";
import {Forecast} from "./forecast";
import {City} from "./city";
import "./style.css";
const Bengaluru = lazy(()=>import("./simulation/City"));
const pages = [
  "Overview",
  "Dependency Map",
  "Devices",
  "Scenarios",
  "Observability",
  "Events",
  "Settings",
  "Local Brain",
  "3D District","AI Predictions","Latency","Billing","3D City",
];
const symbols = [
  Home,
  Workflow,
  Cpu,
  FlaskConical,
  Activity,
  ScrollText,
  Settings2,
  BrainCircuit,
  MapPinned,BrainCircuit,Wifi,ReceiptText,MapPinned,
];
const slugs = [
  "",
  "map",
  "devices",
  "scenarios",
  "metrics",
  "events",
  "settings",
  "brain",
  "district","forecast","latency","billing","simulation",
];
const descriptions = [
  "Read sensors, run local policies and verify actuator feedback.",
  "Trace dependencies and compare responses on the local gateway.",
  "Configure devices, simulate faults and review audit history.",
];
function Access({ z, run, close }: { z: string; run: Run; close: () => void }) {
  const [r, set] = useState("operator"),
    [pw, password] = useState("");
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        run(async () => {
          await api(z, "/login", { role: r, password: pw });
          close();
        }, "Signed in to " + z);
      }}
    >
      <h3>
        {z} · {role(z)}
      </h3>
      <p>
        Read-only guest access is local. Find the generated {z} password in{" "}
        <code>{Number(location.port)>=9201 && Number(location.port)<=9204 ? ".test-velxio" : ".run"}/credentials.json</code>.
      </p>
      <label>
        Local role
        <select value={r} onChange={(e) => set(e.target.value)}>
          {["viewer", "operator", "admin"].map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      </label>
      <label>
        Password
        <input
          type="password"
          value={pw}
          onChange={(e) => password(e.target.value)}
          required
        />
      </label>
      <div className="row">
        <button className="primary">Sign in</button>
        <button
          type="button"
          onClick={() =>
            run(async () => {
              await api(z, "/logout", {});
              logout(z);
              close();
            }, "Signed out")
          }
        >
          Sign out
        </button>
      </div>
    </form>
  );
}
function Transport({ z, run }: { z: Zone; run: Run }) {
  const [r, set] = useState(z.radio);
  return (
    <div className="panel">
      <h3>Virtual radio · {z.zone}</h3>
      <div className="formgrid">
        {(["latency", "loss", "queue", "bandwidth"] as const).map((k, i) => (
          <label key={k}>
            {["Latency · ms", "Loss · %", "Queue · frames", "Rate · B/s"][i]}
            <input
              type="number"
              value={r[k]}
              onChange={(e) => set({ ...r, [k]: Number(e.target.value) })}
            />
          </label>
        ))}
      </div>
      {(["partition", "duplicate"] as const).map((k) => (
        <label key={k}>
          <input
            type="checkbox"
            checked={r[k]}
            onChange={() => set({ ...r, [k]: !r[k] })}
          />
          {k}
        </label>
      ))}
      <button
        onClick={() => run(() => api(z.zone, "/transport", r), "Radio updated")}
      >
        Apply radio settings
      </button>
    </div>
  );
}
function Registration({ z, run }: { z: Zone; run: Run }) {
  const profiles = Object.keys(z.devices).filter((i) => i.length === 2);
  const [profile, set] = useState(profiles[0]),
    [id, edit] = useState(""),
    [location, place] = useState(""),
    [proposals, list] = useState<Link[]>([]);
  useEffect(() => {
    api<Link[]>(z.zone, "/proposals")
      .then(list)
      .catch(() => list([]));
  }, [z.zone, z.version, Object.keys(z.devices).length]);
  return (
    <div className="panel">
      <h3>Register virtual device</h3>
      <p>
        Admin · New instances appear in Devices. Approve suggested links here.
      </p>
      <label>
        Profile
        <select value={profile} onChange={(e) => set(e.target.value)}>
          {profiles.map((i) => (
            <option key={i} value={i}>
              {i} {z.devices[i].manifest.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Stable ID
        <input
          value={id}
          placeholder={profile + "X"}
          onChange={(e) => edit(e.target.value.toUpperCase())}
        />
      </label>
      <label>
        Location
        <input value={location} onChange={(e) => place(e.target.value)} />
      </label>
      <button
        onClick={() =>
          run(
            () => api(z.zone, "/devices", { id, profile, location }),
            "Device registered",
          )
        }
      >
        Register
      </button>
      {proposals.map((e) => (
        <button
          key={e.source + e.target}
          onClick={() =>
            run(
              () => api(z.zone, "/approve/" + e.source + "/" + e.target, {}),
              "Edge approved",
            )
          }
        >
          Approve {e.source} → {e.target} · {e.relation}
        </button>
      ))}
    </div>
  );
}
import { publicDemo } from "./client";
function App() {
  const city = useCity(),
    [path, route] = useState(location.pathname),
    [system, select] = useState(ids[(Number(location.port) - 1) % 100] || "S1"),
    [tab, initial] = useState(0),
    [dialog, access] = useState(false),
    [notice, say] = useState(""),
    [menu, toggle] = useState(false);
  const parts = path.split("/"),
    page = publicDemo && [3,6].includes(slugs.indexOf(parts[1])) ? 0 : slugs.indexOf(parts[1]),
    selected = city[parts[2]]?.devices[parts[4]],
    current = city[system],
    zones = ids.map((z) => city[z]).filter(Boolean);
  const devices = zones
    .flatMap((z) =>
      Object.values(z.devices).map((d) =>
        z.offline ? { ...d, health: "offline" } : d,
      ),
    )
    .filter((d) => d.result);
  const online = zones.filter((z) => !z.offline),
    warnings = devices.filter((d) => d.health === "warning").length,
    critical = devices.filter((d) =>
      ["critical", "offline"].includes(d.health),
    ).length;
  const radio = online.filter(
    (z) => z.transport.live && !z.radio.partition,
  ).length;
  function go(url: string) {
    if (url === "/billing") select("S4");
    history.pushState({}, "", url);
    route(url);
    toggle(false);
    window.scrollTo(0, 0);
  }
  function show(d: Device, n = 0) {
    const m = d.manifest;
    initial(n);
    select(m.zone);
    go("/systems/" + m.zone + "/devices/" + m.id);
  }
  function nav(i: number) {
    go(i===10 && selected ? "/latency/"+system+"/"+selected.manifest.id : "/"+slugs[i]);
  }
  useEffect(() => {
    window.onpopstate = () => route(location.pathname);
    if (parts[2]) select(parts[2]);
    if (page === 11) select("S4");
    return () => {
      window.onpopstate = null;
    };
  }, [path]);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => say(""), 4600);
    return () => clearTimeout(t);
  }, [notice]);
  const run: Run = async (fn, msg) => {
    try {
      await fn();
      if (msg) say(msg);
    } catch (e) {
      const message = (e as Error).message;
      say(message);
      if (message.includes("Sign in") && !localDemo(system)) {
        select(message.slice(0, 2));
        access(true);
      }
    }
  };
  const scenario = (a: string) =>
    run(() => api(system, "/scenarios/" + a, {}), system + " · " + a);
  const all = (a: string) =>
    run(async () => {
      if (ids.some((z) => !["admin", "operator"].includes(role(z))))
        throw Error("Sign into each system before a city-wide change.");
      await Promise.all(ids.map((z) => api(z, "/scenarios/" + a, {})));
    }, "All systems · " + a);
  const graph = zones.flatMap((z) =>
    z.graph
      .filter((e) => e.owner === z.zone)
      .map((e) => {
        const observation=z.devices[e.target]?.links?.find(l=>l.source===e.source && l.relation===e.relation);
        return {...observation,...e,age:observation?.age??null,
          fresh:!!observation?.fresh && !z.offline && z.watchdog};
      }),
  );
  const device = devices.find((d) => d.manifest.zone === system) || devices[0];
  return (
    <>
      <header>
        <button className="brand" aria-label="CIVIC" onClick={() => nav(0)}>
          <img alt="" src={new URL("./civic.svg", import.meta.url).href} />
          <svg aria-hidden="true" viewBox="0 0 104 26" fill="currentColor">
            <path id="civic-letter-c" d="M24 5.8 19.7 9A7.45 7.45 0 1 0 19.7 17L24 20.2A12.8 12.8 0 1 1 24 5.8Z" />
            <path d="M29 1h5.6v24H29zM39 1h6.2L52 18.1 58.8 1H65L54.9 25h-5.8zM69.4 1H75v24h-5.6z" />
            <use href="#civic-letter-c" x="79" />
          </svg>
        </button>
        <div className="title">
          <h2>Local City Brain</h2>
          <small>Local intelligence for city infrastructure</small>
        </div>
        <div className="stats">
          {[Cpu, Wifi, TriangleAlert, OctagonAlert].map((Icon, i) => (
            <button key={i} onClick={() => nav([2, 1, 1, 5][i])}>
              <Icon />
              <span>
                <b>{[devices.length, radio + " / "+ids.length, warnings, critical][i]}</b>
                <small>
                  {["Devices", "Radio links", "Warnings", "Critical"][i]}
                </small>
              </span>
            </button>
          ))}
        </div>
        <button className="sim" onClick={() => publicDemo ? nav(1) : toggle(!menu)}>
          {current?.paused ? <Pause /> : <Play />}
          <span>
            <b>{publicDemo ? "Live demo · View only" : "Simulation"}</b>
            <small>
              {system} ·{" "}
              {current?.offline
                ? "Offline"
                : current?.paused
                  ? "Paused"
                  : current
                    ? "T+" + current.tick + " s"
                    : "Connecting"}
            </small>
          </span>
          <ChevronDown />
        </button>
        {menu && (
          <div className="popup panel">
            <h3>{system} simulation</h3>
            {["play", "pause", "step", "reset"].map((a) => (
              <button
                key={a}
                onClick={() => {
                  scenario(a);
                  toggle(false);
                }}
              >
                {a}
              </button>
            ))}
            <button onClick={() => nav(3)}>Scenario lab</button>
          </div>
        )}
      </header>
      <nav>
        {[0, 1, 9, 2, 3, 5, 6, 10, 11, 12].map((i) => {
          if (publicDemo && [3,6,9,10,11,12].includes(i)) return null;
          const name = pages[i];
          const Icon = symbols[i];
          return (
            <button
              key={i}
              className={page === i || (page < 0 && i === 2) ? "active" : ""}
              onClick={() => nav(i)}
            >
              <Icon />
              {name}
            </button>
          );
        })}
        <div className="bottom">
          <div className="virtual">{localDemo(system) ? "LOCAL DEMO" : "VIRTUAL HARDWARE"}</div>
          <label>
            <Building2 />
            <select
              aria-label="Local system"
              disabled={page===11 && !localDemo("S4")}
              value={system}
              onChange={(e) => {
                select(e.target.value);
                if(page===10)go("/latency/"+e.target.value);
                if(page===7)go("/brain/"+e.target.value);
                if (selected || page===11) nav(2);
              }}
            >
              {ids.map((z) => (
                <option key={z} value={z}>
                  {z} · Civic Lab
                </option>
              ))}
            </select>
          </label>
          {localDemo(system) && <label>
            <LogIn />
            <select aria-label="Demo role" value={role(system)}
              onChange={e=>changeDemoRole(system,e.target.value)}>
              <option value="viewer">Viewer</option>
              <option value="operator">Operator</option>
              <option value="admin">Admin</option>
            </select>
          </label>}
          <small>
            {current?.offline
              ? "Edge offline"
              : current?.wan
                ? "WAN online"
                : "WAN offline"}{" "}
            ·{" "}
            {current?.routes?.failed ? "Receiver down" : current?.transport.live && !current.radio.partition
              ? "Radio live"
              : "Radio down"}
          </small>
          {!publicDemo && !localDemo(system) && <button onClick={() => access(true)}>
            <LogIn />
            {role(system) === "Guest" ? "Sign in" : role(system)}
          </button>}
        </div>
      </nav>
      <main key={ids.map(role).join("-")} className={page === 0 ? "home" : ""}>
        {page!==10 && page!==1 && page>=0 && devices.filter(d=>d.transmission||d.recovered).map(d=><button className={"txNotice"+(d.recovered?" restored":"")} key={d.manifest.id} onClick={()=>go("/latency/"+d.manifest.zone+"/"+d.manifest.id)}>
          <b>{d.manifest.id} {d.manifest.name}</b> {d.transmission||"Packets restored"} {d.remaining!=null?d.remaining+" s":""} · View latency
        </button>)}
        {!zones.length ? (
          <div className="empty">Connecting to local Edge processes…</div>
        ) : page === 0 ? (
          <>
            <Lab
              city={city}
              open={(d) => show(d)}
              gateway={(z,id) => {
                const d = id ? city[z].devices[id] : Object.values(city[z].devices)[0];
                if (d?.result) show(d, 1);
              }}
            />
            <div className="legend">
              <span>
                <MousePointerClick /> Select a device to inspect
              </span>
              <span className="healthy">
                <i />
                Healthy
              </span>
              <span className="warning">
                <i />
                Degraded
              </span>
              <span className="critical">
                <i />
                Failed
              </span>
              <span>━ Wiring</span>
              <span>┄ Radio</span>
            </div>
            <div className="modules">
              {modules.map((name, i) => {
                const Icon = icons[i];
                return (
                  <button key={name} onClick={() => device && show(device, i)}>
                    <div className="moduleicon">
                      <Icon />
                    </div>
                    <div>
                      <strong>{name}</strong>
                      <small>
                        {
                          [
                            "Embedded firmware",
                            "Intelligence runtime",
                            "Management software",
                          ][i]
                        }
                      </small>
                      <p>{descriptions[i]}</p>
                    </div>
                    <ChevronRight />
                  </button>
                );
              })}
            </div>
          </>
        ) : page < 0 ? (
          selected?.result ? (
            <Workspace
              key={selected.manifest.id + tab}
              initial={tab}
              back={() => nav(0)}
              devices={devices}
              d={selected}
              z={city[parts[2]]}
              run={run}
            />
          ) : (
            <p>Waiting for this device. Check the owning gateway.</p>
          )
        ) : (
          <>
            <div className="row">
              <h1>{pages[page]}</h1>
              {!publicDemo && !localDemo(system) && <button onClick={() => access(true)}>
                {system} · {role(system)}
              </button>}
            </div>
            {page===7 && !publicDemo && <Brain zones={zones} system={system} id={parts[3]} run={run} choose={d=>go("/brain/"+d.manifest.zone+"/"+d.manifest.id)} inspect={d=>show(d,1)}/>}
            {page===12 && !publicDemo && <Suspense fallback={<p>Loading Bengaluru...</p>}><Bengaluru devices={devices} zones={zones} open={d=>show(d)} run={run} go={go} login={z=>{select(z);access(true)}}/></Suspense>}
            {page===11 && !publicDemo && <Billing run={run} zone={city.S4} login={()=>{select("S4");access(true)}}/>}
            {page===10 && !publicDemo && <Latency key={system+parts[3]} zone={system} run={run} focus={parts[3]} devices={devices}/>}
            {page===9 && !publicDemo && <Forecast devices={devices} open={d=>show(d)}/>}
            {page===8 && !publicDemo && <City devices={devices} zones={zones} open={d=>show(d)} run={run}/>}
            {page === 1 && (
              <DepMap zones={zones} devices={devices} links={graph} open={(d) => show(d)} />
            )}
            {page === 2 && (
              <div className="grid">
                {devices.map((d) => (
                  <div key={d.manifest.id} className="panel">
                    <Badge d={d} open={() => show(d)} />
                    <p>
                      {d.manifest.owner} · {d.result.mode}
                    </p>
                    <Spark points={d.history} big />
                    <div className="row">
                      {modules.map((n, i) => (
                        <button key={n} onClick={() => show(d, i)}>
                          {n.slice(6)}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
            {page === 3 && !current && (
              <p>Select an online system in the navigation bar.</p>
            )}
            {page === 3 && current && (
              <>
                <div className="panel">
                  <h3>Storm drill · all systems</h3>
                  <p>
                    Resets the lab, disconnects WAN at 3 s, adds rainfall at 5 s
                    and overload at 8 s. {!localDemo(system) && "Sign in separately on each system."}
                  </p>
                  <div className="row">
                    {["storm", "pause", "play", "step", "reset"].map((a) => (
                      <button key={a} onClick={() => all(a)}>
                        {a === "storm" ? "Run storm" : a + " all"}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="grid">
                  <div className="panel">
                    <h3>
                      {system} · T+{current.tick} s
                    </h3>
                    <p>Local clock & failure controls</p>
                    <div className="faults">
                      {[
                        "pause",
                        "play",
                        "step",
                        "reset",
                        current.wan ? "offline" : "online",
                        "crash",
                        "cycle",
                      ].filter(a=>!localDemo(system) || role(system)==="admin" || !["crash","cycle"].includes(a)).map((a, i) => (
                        <button key={a} onClick={() => scenario(a)}>
                          {i === 4
                            ? "WAN " + a
                            : i === 5
                              ? "Crash gateway · 8 s"
                              : i === 6
                                ? "Graph cycle"
                                : a}
                        </button>
                      ))}
                    </div>
                  </div>
                  <Transport
                    key={system + current.epoch}
                    z={current}
                    run={run}
                  />
                  {Object.values(current.devices).map((d) => (
                    <div className="panel" key={d.manifest.id}>
                      <h3>
                        {d.manifest.id} · {d.manifest.name}
                      </h3>
                    <Faults d={d} run={run} />
                    {d.result&&d.faults.length>0&&<Impact d={d} z={current}/>}
                      <p>{d.result?.mode}</p>
                      <button onClick={() => show(d)}>
                        Inspect trace <ChevronRight />
                      </button>
                    </div>
                  ))}
                </div>
              </>
            )}
            {page === 4 && (
              <>
                <p>
                  Measured process timings and virtual transport counters.
                  Hardware latency is unmeasured.
                </p>
                <div className="grid">
                  {zones.map((z) => (
                    <div key={z.zone} className="panel">
                      <h3>
                        {z.zone} ·{" "}
                        {z.offline
                          ? "Offline"
                          : z.paused
                            ? "Paused"
                            : "Running"}
                      </h3>
                      <Data
                        x={{
                          "Clock (s)": z.tick,
                          "PIRA samples": z.metrics.samples,
                          "p50 (ms)": z.metrics.p50,
                          "p95 (ms)": z.metrics.p95,
                          "Output changes": z.actions,
                          "Blocked intents": z.blocked,
                          "Missed frames":
                            z.missed + (z.transport.dropped || 0),
                          Duplicates: z.duplicates,
                          "Last delivery (ms)": z.deliveries.at(-1) ?? null,
                          "Last alert (ms)":
                            z.events.find(
                              (e) =>
                                e.type === "Radio received" &&
                                e.data.summary?.alert,
                            )?.data.delay ?? null,
                          "Recovery (s)": z.recovery,
                          Queue: z.transport.queued,
                          "Inbox writes": z.transport.acks,
                          "Graph version": z.version,
                        }}
                      />
                      {Object.values(z.devices).map((d) => (
                        <p key={d.manifest.id}>
                          {d.manifest.name} · {d.result?.mode} · {d.ms} ms
                        </p>
                      ))}
                    </div>
                  ))}
                </div>
              </>
            )}
            {page === 5 && (
              <div className="panel">
                <div className="row">
                  {!publicDemo && zones.map((z) => (
                    <a
                      key={z.zone}
                      href={endpoint(z.zone) + "/export"}
                      download
                    >
                      <Download />
                      {z.zone} JSON
                    </a>
                  ))}
                </div>
                <Events
                  rows={zones
                    .flatMap((z) => z.events)
                    .sort((a, b) => b.ts - a.ts)}
                />
              </div>
            )}
            {page === 6 && !current && (
              <p>Select an online system in the navigation bar.</p>
            )}
            {page === 6 && current && (
              <div className="grid">
                {!localDemo(system) && <div className="panel">
                  <Access
                    z={system}
                    run={run}
                    close={() => say("Session updated")}
                  />
                </div>}
                {(!localDemo(system) || role(system)==="admin") && <Registration key={system} z={current} run={run} />}
                <Transport key={system} z={current} run={run} />
              </div>
            )}
          </>
        )}
      </main>
      {dialog && (
        <div className="overlay">
          <div className="panel">
            <button
              aria-label="Close"
              className="close"
              onClick={() => access(false)}
            >
              <X />
            </button>
            <Access z={system} run={run} close={() => access(false)} />
          </div>
        </div>
      )}
      {notice && (
        <div className="toast" role="status" onClick={() => say("")}>
          {notice}
        </div>
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
