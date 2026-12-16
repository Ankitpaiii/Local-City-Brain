import {Transmission} from "./latency";
import { useState, useEffect } from "react";
import {
  ReactFlow,
  Background,
  Controls,
  MarkerType,
  Position,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  ArrowLeft,
  Download,
  Activity,
  Cpu,
  Layers3,
  Monitor,
  ChevronRight,
  CheckCircle2,
} from "lucide-react";
import {
  api,
  Device,
  Plan,
  Fields,
  Zone,
  Entry,
  Link,
  role,
  endpoint,
} from "./client";
import { Focus, Spark } from "./scene";
import { localDemo, publicDemo } from "./client";
export const modules = ["CIVIC Node", "CIVIC Edge", "CIVIC Console"];
export const icons = [Cpu, Layers3, Monitor];
export type Run = (fn: () => Promise<unknown>, message?: string) => void;
export const stamp = (t: number) =>
  t ? new Date(t * 1000).toLocaleTimeString() : "—";
export function Data({ x }: { x: Fields }) {
  return (
    <dl>
      {Object.entries(x).map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>
            {v === null
              ? "Unknown"
              : typeof v === "boolean"
                ? v
                  ? "Yes"
                  : "No"
                : String(v)}
          </dd>
        </div>
      ))}
    </dl>
  );
}
export function Events({ rows }: { rows: Entry[] }) {
  const [all, set] = useState(false),
    [step, jump] = useState<number | null>(null),
    [playing, play] = useState(false),
    [tape, record] = useState<Entry[]>([]);
  const visible = rows.filter((r) => all || r.type !== "Decision");
  useEffect(() => {
    if (!playing || step === null) return;
    if (step >= tape.length - 1) {
      play(false);
      return;
    }
    const timer = setTimeout(() => jump(step + 1), 950);
    return () => clearTimeout(timer);
  }, [playing, step, tape]);
  function replay() {
    record(visible.slice(0, 40).reverse());
    jump(0);
    play(true);
  }
  return (
    <>
      <div className="row">
        <button
          disabled={!visible.length && step === null}
          onClick={() => {
            if (step !== null) {
              jump(null);
              play(false);
            } else replay();
          }}
        >
          {step === null ? "Replay" : "Back to live"}
        </button>
        <label>
          <input
            type="checkbox"
            checked={all}
            onChange={(e) => set(e.target.checked)}
          />{" "}
          Decisions
        </label>
      </div>
      {step !== null && (
        <div className="row">
          <button onClick={() => play(!playing)}>
            {playing ? "Pause" : "Play"}
          </button>
          <input
            type="range"
            min={0}
            max={tape.length - 1}
            value={step}
            onChange={(e) => {
              play(false);
              jump(+e.target.value);
            }}
          />
        </div>
      )}
      {(step === null ? visible : tape.slice(0, step + 1).reverse()).map(
        (r, n) => (
          <details
            key={r.device + "-" + r.id}
            open={step !== null && n === 0 ? true : undefined}
          >
            <summary>
              {r.device} · {r.type}{" "}
              <small>
                T+{r.tick}s · {stamp(r.ts)}
              </small>
            </summary>
            <pre>{JSON.stringify(r.data, null, 2)}</pre>
          </details>
        ),
      )}
      {!visible.length && (
        <p>
          No recent transitions. Include decisions to see policy evaluations.
        </p>
      )}
    </>
  );
}
export function Faults({ d, run }: { d: Device; run: Run }) {
  return (
    <div className="faults">
      {d.manifest.zone==="S4" && d.analog!=null && <button onClick={()=>run(()=>api("S4","/devices/"+d.manifest.id+"/analog",{raw:null}),"Automatic readings restored")}>ADC {d.analog} · Restore automatic readings</button>}
      {d.manifest.faults.map((name) => {
        const on = d.faults.includes(name);
        return (
          <button
            key={name}
            aria-pressed={on}
            className={on ? "danger" : ""}
            onClick={() =>
              run(
                () =>
                  api(
                    d.manifest.zone,
                    "/devices/" + d.manifest.id + "/faults",
                    { name, enabled: !on },
                  ),
                name + (on ? " cleared" : " enabled"),
              )
            }
          >
            {name} {on ? "· On" : ""}
          </button>
        );
      })}
    </div>
  );
}
function relation(e: Link) {
  return {
    Condition: e.condition,
    Relation: e.relation,
    Gate: e.hard ? "Hard" : "Soft",
    Owner: e.owner,
    Source: e.provenance,
    "Trust (configured)": e.confidence,
    Version: e.version,
    "Age (s)": e.age ?? null,
    "TTL (s)": e.ttl,
    Status: e.fresh ? "Fresh" : "Stale or unknown",
  };
}
export function Diagram({
  devices,
  links,
  d,
  city = false,
  edge = false,
}: {
  devices: Device[];
  links: Link[];
  d?: Device;
  city?: boolean;
  edge?: boolean;
}) {
  const [chosen, pick] = useState(""),
    [extend, expand] = useState(false);
  const m = d?.manifest;
  const steps =
    d && m
      ? [
          [
            m.metric,
            d.frame.x + " " + m.unit,
            "Sampled by the virtual sensor adapter",
          ],
          [
            "Validation",
            d.frame.valid ? "Valid" : "Invalid",
            "Supply, validity and sample freshness",
          ],
          [
            "Local policy",
            d.result.mode,
            "Native transition · revision " + d.revision,
          ],
          [
            "Safety gate",
            d.result.permit ? "Eligible" : "Guarded",
            d.result.reason,
          ],
          [m.output, d.result.value, "Single owner · " + m.owner],
          [
            "Feedback",
            d.verified ? "Verified" : "Unverified",
            "Readback · " + d.feedback,
          ],
          [
            "Peer event",
            "Seq " + d.seq,
            "Authenticated state summaries · 8 s TTL",
          ],
        ]
      : [];
  const dep = city || edge || !d;
  const layout: Record<string, [number, number]> = {
    A2: [0, 30],
    A1: [245, 175],
    A3: [495, 175],
    B2: [790, 0],
    B1: [790, 110],
    B3: [790, 292],
    C2: [0, 280],
    C1: [250, 370],
    C3: [0, 390], D1:[1050,30],D2:[1050,160],D3:[1050,310],
  };
  const focus = m?.id;
  const shown = dep
    ? links
    : extend
      ? links.filter((e) => [e.source, e.target].includes(focus!))
      : [];
  const keys = Array.from(
    new Set([
      ...devices.map((x) => x.manifest.id).filter((id) => city || id === focus),
      ...shown.flatMap((e) => [e.source, e.target]),
    ]),
  );
  const nodes = dep
    ? keys.map((id, j) => {
        const item = devices.find((x) => x.manifest.id === id);
        const column = city
          ? ["A2", "C1", "C2", "C3"].includes(id)
            ? 0
            : id === "A1"
              ? 1
              : id === "A3"
                ? 2
                : 3
          : id === focus
            ? 1
            : shown.some((e) => e.source === id)
              ? 0
              : 2;
        const siblings = keys
          .slice(0, j)
          .filter((a) =>
            city
              ? (["A2", "C1", "C2", "C3"].includes(a)
                  ? 0
                  : a === "A1"
                    ? 1
                    : a === "A3"
                      ? 2
                      : 3) === column
              : column === 0
                ? shown.some((e) => e.source === a)
                : shown.some((e) => e.target === a),
          );
        return {
          id,
          x: city ? (layout[id]?.[0] ?? 1030) : column * 215,
          y: city
            ? (layout[id]?.[1] ?? (j - 9) * 105)
            : (column === 1 || (city && column === 2) ? 100 : 0) +
              siblings.length * 102,
          label: id + " " + (item?.manifest.name || ""),
          value: item?.result?.mode || "Unknown",
          desc: item?.trace || "No live observation",
        };
      })
    : steps.map(([label, value, desc], j) => ({
        id: String(j),
        x: [0, 180, 360, 360, 180, 0, 540][j],
        y: [0, 0, 0, 130, 130, 130, 0][j],
        label,
        value,
        desc,
      }));
  if (!dep && extend)
    keys
      .filter((id) => id !== focus)
      .forEach((id, j) =>
        nodes.push({
          id,
          x: 180 * j,
          y: 260,
          label: id,
          value:
            devices.find((x) => x.manifest.id === id)?.result?.mode ||
            "Unknown",
          desc: "Immediate dependency",
        }),
      );
  const pairs = dep
    ? []
    : [
        ["0", "1"],
        ["1", "2"],
        ["2", "3"],
        ["3", "4"],
        ["4", "5"],
        ["2", "6"],
      ];
  const edges = [
    ...pairs.map(([source, target]) => ({
      source,
      target,
      link: undefined as Link | undefined,
    })),
    ...shown.map((e) => ({
      source: e.source === focus && !dep ? "6" : e.source,
      target: e.target === focus && !dep ? "6" : e.target,
      link: e,
    })),
  ];
  const link = edges.find((e) => e.source + "-" + e.target === chosen);
  const node = nodes.find((n) => n.id === chosen);
  return (
    <div className="panel diagram">
      <div className="row">
        <h3>{dep ? "Dependency map" : "Execution path"}</h3>
        {!dep && (
          <button onClick={() => expand(!extend)}>
            {extend ? "Collapse" : "Peers"}
          </button>
        )}
      </div>
      <div style={{ height: city ? 500 : extend ? 350 : 266 }}>
        <ReactFlow
          key={String(extend) + keys.length}
          fitView
          fitViewOptions={{ padding: 0.12, maxZoom: 1.15 }}
          minZoom={0.25}
          nodesDraggable={false}
          nodesConnectable={false}
          proOptions={{ hideAttribution: true }}
          onNodeClick={(_, n) => pick(n.id)}
          onEdgeClick={(_, e) => pick(e.id)}
          onPaneClick={() => pick("")}
          nodes={nodes.map((n) => ({
            id: n.id,
            position: { x: n.x, y: n.y },
            sourcePosition:
              !dep && ["3", "4"].includes(n.id)
                ? Position.Left
                : Position.Right,
            targetPosition:
              !dep && n.id === "3"
                ? Position.Top
                : !dep && ["4", "5"].includes(n.id)
                  ? Position.Right
                  : Position.Left,
            style: {
              opacity:
                node &&
                chosen !== n.id &&
                !edges.some(
                  (e) =>
                    [e.source, e.target].includes(chosen) &&
                    [e.source, e.target].includes(n.id),
                )
                  ? 0.4
                  : 1,
              borderColor: chosen === n.id ? "#92704d" : "#e4e2dd",
              borderRadius: 12,
            },
            data: {
              label: (
                <>
                  <strong>{n.label}</strong>
                  <span>{n.value}</span>
                  {d && !dep && (
                    <small>
                      {stamp(d.at)} · {d.health}
                    </small>
                  )}
                </>
              ),
            },
          }))}
          edges={edges.map((e) => ({
            id: e.source + "-" + e.target,
            source: e.source,
            target: e.target,
            label: e.link?.relation,
            animated: !!d?.trace && !e.link && Date.now() / 1000 - d.at < 2,
            markerEnd: { type: MarkerType.ArrowClosed, color: "#a39276" },
            style: {
              stroke: e.link && !e.link.fresh ? "#c48328" : "#a39276",
              strokeWidth: 2,
              strokeDasharray: e.link ? "5 4" : undefined,
            },
          }))}
        >
          <Background gap={18} color="#e4e2dd" />
          <Controls showInteractive={false} />
        </ReactFlow>
      </div>
      {node && (
        <>
          <p>
            <b>{node.label}</b> · {node.desc}
          </p>
          {d && (
            <>
              <Spark points={d.history} big />
              <small>
                {m?.metric} · {m?.unit} · {d.history.length} samples ·{" "}
                {m?.owner}
              </small>
            </>
          )}
        </>
      )}
      {link &&
        (link.link ? (
          <Data x={relation(link.link)} />
        ) : (
          <p>
            {nodes.find((n) => n.id === link.source)?.label} →{" "}
            {nodes.find((n) => n.id === link.target)?.label} ·{" "}
            {nodes.find((n) => n.id === link.target)?.desc}
          </p>
        ))}
      {d && (
        <small>
          Trace {d.trace} · {d.ms} ms · {d.result.reason}
        </small>
      )}
    </div>
  );
}
export function Impact({ d, z }: { d: Device; z: Zone }) {
  const p = d.plan,
    c = p?.cascade,
    chip = z.transport.chips?.[d.manifest.id];
  if (!p || !c) return null;
  const pending = c.faults.join() !== d.faults.join();
  return (
    <article aria-label="Cascade analysis">
      <h3>Dependency impact</h3>
      {!publicDemo && <button onClick={()=>location.assign("/simulation?device="+d.manifest.id)}>Locate in 3D City</button>}
      <p>
        {pending
          ? "Waiting for the next observation…"
          : c.cause
            ? c.cause + (c.eta ? " · forecast +" + c.eta + " s" : " · observed")
            : "No threshold crossing predicted within " + c.window + " s"}
      </p>
      {c.prediction && !pending && <p>
        <b>Unified forecast / {d.transmission || z.offline ? "Telemetry unavailable" : c.prediction.decision}</b>
        {!d.transmission && !z.offline && c.prediction.score != null && <>
          <br/>Next {c.prediction.horizon} s / score {c.prediction.score.toFixed(3)} / watch at {c.prediction.threshold?.toFixed(3)}
          <br/>{c.prediction.upstream} alerts across {c.prediction.fresh} fresh inputs. Synthetic training, uncalibrated score.
        </>}
      </p>}
      {c.paths.map((row) => (
        <div key={row.path.join()}>
          <b>{row.path.join(" → ")}</b> · {row.condition}
        </div>
      ))}
      {!c.paths.length && (
        <small>No downstream dependency. Local response only.</small>
      )}
      {d.links.map((e) => (
        <small key={e.source}>
          {e.source} → {d.manifest.id} · {e.condition} ·{" "}
          {e.fresh ? "fresh" : "unknown"}
        </small>
      ))}
      <p>
        Node · {c.mode} — {c.reason}
        <br />
        PIRA · {p.selected}
      </p>
      <small>{p.trace} · potential paths, not confirmed delivery</small>
      {chip && (
        <details>
          <summary>
            SX1262 · {chip.ok ? "RX verified" : "Frame failed"} · {chip.ms} ms
          </summary>
          <Data
            x={{
              Board: chip.board,
              Trace: chip.trace,
              "TX IRQ": chip.tx,
              "RX IRQ": chip.rx,
              Frame: chip.frame,
            }}
          />
        </details>
      )}
      {chip && !publicDemo && (
        <a
          href={"http://127.0.0.1:5178/editor?civic=cascade&device="+d.manifest.id.slice(0,2)}
          target="_blank"
          rel="noreferrer"
        >
          Open Velxio circuit
        </a>
      )}
    </article>
  );
}
function Configuration({ d, run, z }: { d: Device; run: Run; z: Zone }) {
  const [values, set] = useState(d.policy);
  return (
    <div className="stack">
      <div className="panel">
        {publicDemo ? (
          <p>Public demo · Configuration is read-only</p>
        ) : (
          <>
            <h3>Fault controls</h3>
            <Faults d={d} run={run} />
          </>
        )}
        <Impact d={d} z={z} />
        <h3>
          {d.manifest.metric} · {d.manifest.unit}
        </h3>
        <Spark points={d.history} big />
        <small>Last {d.history.length} virtual samples</small>
      </div>
      <div className="panel">
        <h3>Policy · v{d.revision}</h3>
        <p>
          Admin ·{" "}
          {
            [
              "Level in cm, rates in cm/s",
              "Load and banks in W",
              "Depth in cm",
              "Low and maximum in seconds, high in vehicles",
              "Output in %, dark in lux",
              "Severity levels",
              "Particles in µg/m³, heat in °C, humidity in %",
              "Vibration in mm/s, tilt in degrees",
              "Fill in %", "Demand in W", "Water flow in L/min", "Simulated gas index in %",
            ][d.manifest.kind - 1]
          }
          . Dwell in seconds. Demonstration limits only.
        </p>
        <div className="formgrid">
          {Object.entries(values).map(([key, v]) => (
            <label key={key}>
              {key}
              <input
                type="number"
                readOnly={publicDemo || (localDemo(z.zone) && role(z.zone)!=="admin")}
                value={v}
                onChange={(e) =>
                  set({ ...values, [key]: Number(e.target.value) })
                }
              />
            </label>
          ))}
        </div>
        <div className="row">
          {!publicDemo && (!localDemo(z.zone) || role(z.zone)==="admin") &&
            ["validate", "update"].map((op) => (
              <button
                key={op}
                onClick={() =>
                  run(
                    () =>
                      api(
                        z.zone,
                        "/devices/" + d.manifest.id + "/policy/" + op,
                        {
                          values,
                        },
                      ),
                    op === "validate" ? "Policy valid" : "Policy saved",
                  )
                }
              >
                {op === "update" ? "Apply policy" : "Validate"}
              </button>
            ))}
        </div>
      </div>
      <div className="panel">
        <h3>Deployment & audit</h3>
        <p>{role(z.zone)} · Native host · ESP-IDF design only</p>
        <details>
          <summary>Manifest</summary>
          <pre>{JSON.stringify(d.manifest, null, 2)}</pre>
        </details>
        {!publicDemo && (
          <a
            href={endpoint(z.zone) + "/export"}
            target="_blank"
            download="events.json"
          >
            <Download size={16} /> Export {z.zone} logs
          </a>
        )}
        <Events rows={z.events.filter((e) => e.device === d.manifest.id)} />
      </div>
    </div>
  );
}
function Compare({ p, d }: { p: Plan; d: Device }) {
  return (
    <>
      {p.options.map((o) => (
        <article key={o.name}>
          <strong>{o.name}</strong>
          <p>
            {o.eligible ? "Eligible" : "Blocked"} · {o.reason}
          </p>
          {o.model && (
            <>
              <Data
                x={{
                  Score: o.score,
                  "Mean severity": o.model.severity,
                  "Output changes": o.model.switches,
                  "First change": o.model.delay ? o.model.delay + " s" : "None",
                }}
              />
              <small>
                {d.manifest.metric} at +6 s · {o.model.path.at(-1)![0]}{" "}
                {d.manifest.unit}
              </small>
            </>
          )}
        </article>
      ))}
      <div className="compare">
        {p.options.map((o) => (
          <div key={o.name}>
            <b>{o.name}</b>
            {o.model ? (
              o.model.path.map(([x, v], i) => (
                <small key={i}>
                  +{i + 1}s · {x} → {v}
                </small>
              ))
            ) : (
              <small>Blocked</small>
            )}
          </div>
        ))}
      </div>
      <p>
        Six one-second steps from the same snapshot. Each pair shows input →
        output. Faults persist. Local safeguards stay active.
      </p>
    </>
  );
}
export function Workspace({
  d,
  z,
  devices,
  run,
  back,
  initial,
}: {
  d: Device;
  z: Zone;
  devices: Device[];
  run: Run;
  back: () => void;
  initial: number;
}) {
  const [tab, set] = useState(initial),
    [drawer, show] = useState("Actions"),
    [part, choose] = useState(initial === 1 ? "Gateway" : "Device");
  const [preview, freeze] = useState<Plan | null>(null);
  const m = d.manifest,
    p = preview || d.plan,
    base = "/devices/" + m.id;
  const edge = tab === 1,
    scoped = z.graph
      .filter((e) => [e.source, e.target].includes(m.id))
      .map(
        (e) =>
          devices
            .find((x) => x.manifest.id === e.target)
            ?.links?.find((row) => row.source === e.source) ?? e,
      );
  return (
    <section className="work">
      <div className="row">
        <button onClick={back}>
          <ArrowLeft /> Overview
        </button>
        <span className={"status " + (z.offline ? "offline" : d.health)}>
          <i />
          {z.offline ? "Gateway offline" : d.transmission || d.health}
        </span>
      </div>
      <h1>
        {m.id} {m.name}
      </h1>
      <p>
        {m.owner} · {m.firmware} · {m.target} · {stamp(d.at)} ·{" "}
        {d.frame.power ? "Powered" : "No supply"} ·{" "}
        {d.transmission ? "Local readings only" : z.transport.live && !z.radio.partition
          ? "Radio live"
          : "Radio unavailable"}
      </p>
      {!publicDemo && <div className={d.transmission?"txNotice":"txLine"}>
        <b>{d.transmission || (d.recovered?"Packets restored":"Telemetry")}</b>
        {d.route && <span>{d.route.home} {d.route.failed?"unavailable":"preferred"} · Last attempt {d.route.packets.find(p=>p.attempts.length)?.gateway || "unconfirmed"}</span>}
        {d.remaining!=null && <span>{d.remaining}s left · Sampling locally</span>}
        <Transmission zone={m.zone} id={m.id} muted={!!d.muteUntil} run={run}/>
        <a href={"/latency/"+m.zone+"/"+m.id}>View latency</a>
      </div>}
      <div className="tabs">
        {modules.map((name, i) => {
          const Icon = icons[i];
          return (
            <button
              key={name}
              className={tab === i ? "active" : ""}
              onClick={() => {
                set(i);
                choose(i === 1 ? "Gateway" : "Device");
              }}
            >
              <Icon />
              {name}
            </button>
          );
        })}
      </div>
      <div className="workspace">
        <div className="stack">
          {tab === 2 ? (
            <Configuration d={d} run={run} z={z} />
          ) : (
            <>
              <div className="panel equipment">
                <Focus d={d} edge={edge} part={part} choose={choose} />
                <div>
                  <h3>
                    {part === "Device"
                      ? m.name
                      : part === "Gateway"
                        ? z.zone + " · Raspberry Pi"
                        : part}
                  </h3>
                  {part === "Device" ? (
                    <>
                      <Data x={d.outputs} />
                      <Spark points={d.history} />
                    </>
                  ) : part === "Gateway" ? (
                    <Data
                      x={{
                        Runtime: "Edge · Python",
                        Database: z.database,
                        Graph: z.version,
                        "PIRA ms": p?.ms ?? null,
                        Peers: Object.keys(z.peers).length,
                      }}
                    />
                  ) : part === "SX1262" ? (
                    <Data
                      x={{
                        Protocol: "Virtual radio v1",
                        Sequence: d.seq,
                        Queued: z.transport.queued,
                        "Inbox writes": z.transport.acks,
                        Receiver: d.route?.packets.find(p=>p.gateway)?.gateway || null,
                        Retries: z.transport.retries,
                      }}
                    />
                  ) : part === "Supply" ? (
                    <Data x={{ Powered: !!d.frame.power, Owner: m.owner }} />
                  ) : part === "Sensors" ? (
                    <Data x={d.inputs} />
                  ) : (
                    <Data
                      x={{
                        Runtime: "Native C++17",
                        Policy: d.revision,
                        Watchdog: z.watchdog ? "Responding" : "Stale",
                        Events: z.database,
                        Target: "ESP-IDF stub",
                      }}
                    />
                  )}
                </div>
              </div>
              <Diagram
                devices={devices}
                links={scoped}
                d={d}
                city={false}
                edge={edge}
              />
              {edge ? (
                <div className="panel">
                  <h3>Peer observations · graph v{z.version}</h3>
                  {d.links.map((e) => (
                    <details key={e.source}>
                      <summary>
                        {e.source} → {m.id} ·{" "}
                        {e.fresh ? "Fresh" : "Unknown or stale"}
                      </summary>
                      <Data x={relation(e)} />
                      <Data x={e.observed} />
                    </details>
                  ))}
                  <Events
                    rows={z.events.filter(
                      (e) =>
                        e.type === "Radio received" &&
                        d.links.some((l) => l.source === e.device),
                    )}
                  />
                </div>
              ) : (
                <div className="panel">
                  <h3>Sensor manager</h3>
                  <Data x={d.inputs} />
                  <h3>Local interlocks</h3>
                  <p>
                    {d.result.reason} · {d.result.mode}
                  </p>
                  <Data x={d.policy} />
                  {d.incidents.map((x) => (
                    <Data key={String(x.id)} x={x} />
                  ))}
                </div>
              )}
            </>
          )}
        </div>
        <aside className="panel drawer">
          <div className="tabs">
            {["Actions", "Analysis", "Events"].map((name) => (
              <button
                className={drawer === name ? "active" : ""}
                key={name}
                onClick={() => show(name)}
              >
                {name}
              </button>
            ))}
          </div>
          {drawer === "Events" ? (
            <Events rows={z.events.filter((e) => e.device === m.id)} />
          ) : !p ? (
            <p>Waiting for Edge evaluation…</p>
          ) : drawer === "Actions" ? (
            <>
              <small>
                {preview ? "Frozen preview" : "Automatic · PIRA"} · {p.trace}
              </small>
              <h3>{p.selected}</h3>
              <div className="row">
                <button
                  onClick={() =>
                    preview
                      ? freeze(null)
                      : run(async () =>
                          freeze(
                            publicDemo
                              ? p
                              : await api(z.zone, base + "/preview", {}),
                          ),
                        )
                  }
                >
                  {preview ? "Return to live" : "Preview"}
                </button>
                <button
                  className="primary"
                  disabled={
                    publicDemo ||
                    !!preview ||
                    !p.options[1].eligible ||
                    !!z.offline
                  }
                  title={
                    preview
                      ? "Return to live before execution"
                      : p.options[1].reason
                  }
                  onClick={() =>
                    run(
                      () =>
                        api(z.zone, base + "/execute", {
                          id: crypto.randomUUID(),
                        }),
                      "Intent queued for Node verification",
                    )
                  }
                >
                  {publicDemo ? "View only" : "Execute"}
                </button>
              </div>
              <Compare p={p} d={d} />
              <h3>Latest feedback</h3>
              <Impact d={d} z={z} />
              <p>
                {d.verified ? "Verified" : "Unverified"} · {d.feedback} ·{" "}
                {d.result.mode}
              </p>
              <details>
                <summary>Action timeline</summary>
                <Events
                  rows={z.events.filter(
                    (e) =>
                      e.device === m.id &&
                      [
                        "Intent",
                        "Verified",
                        "Failed",
                        "Rejected",
                        "Safe shutdown",
                        "Local transition",
                      ].includes(e.type),
                  )}
                />
              </details>
              {!publicDemo && (
                <button
                  onClick={() =>
                    run(
                      () => api(z.zone, "/scenarios/reset", {}),
                      z.zone + " reset",
                    )
                  }
                >
                  Reset {z.zone} scenario
                </button>
              )}
            </>
          ) : (
            <>
              <h3>PIRA trace</h3>
              <small>
                {p.trace} · Graph {p.version} · Policy {p.policy}
              </small>
              <h4>Observed</h4>
              <Data x={p.facts} />
              <h4>Cause hypotheses</h4>
              <p>{p.causes.join(" → ") || "No anomaly identified"}</p>
              <Data
                x={{
                  "Fresh input coverage": p.confidence,
                  Unknown: p.unknown.join(", ") || "None",
                  Downstream: p.affected.join(", ") || "None",
                  "Measured ms": p.ms,
                }}
              />
              <h4>Predictions</h4>
              <Compare p={p} d={d} />
            </>
          )}
        </aside>
      </div>
    </section>
  );
}
