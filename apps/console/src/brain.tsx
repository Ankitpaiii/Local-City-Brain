import { api, Device, Zone } from "./client";
import { Faults, Run } from "./workspace";
import {
  Radio,
  Cpu,
  ArrowUpRight,
  ShieldCheck,
  Zap,
  History,
  ChartNoAxesColumn,
} from "lucide-react";
import "./brain.css";

function reserve(d: Device, r: string) {
  const b = d.brain!;
  if (b.unavailable.includes(r) || b.rejected?.includes(r)) return "failed";
  return b.active === r ? "active" : "ready";
}
export function Brain({
  zones,
  system,
  id,
  run,
  choose,
  inspect,
}: {
  zones: Zone[];
  system: string;
  id?: string;
  run: Run;
  choose: (d: Device) => void;
  inspect: (d: Device) => void;
}) {
  const z = zones.find((z) => z.zone === system);
  const d = z && (z.devices[id || ""] || Object.values(z.devices)[0]);
  if (!z || !d?.brain) return <p>Waiting for the {system} Local Brain…</p>;
  const b = d.brain,
    m = d.manifest,
    report = d.benchmark,
    c = d.plan?.cascade;
  const command = (action: string) =>
    run(
      () => api(system, "/devices/" + m.id + "/brain", { action }),
      action === "Benchmark" ? "Replay complete" : system + " · " + action,
    );
  return (
    <section className="brain">
      <div className="fleet">
        {zones.map((zone) => (
          <section className="panel" key={zone.zone}>
            <h3>
              <Radio size={18} />
              {zone.zone} · G{zone.zone[1]}{" "}
              <small>
                {zone.offline
                  ? "Offline"
                  : zone.routes?.failed ? "Receiver down" : zone.radio.partition
                    ? "Isolated"
                    : zone.transport.live
                      ? "Connected"
                      : "Radio down"}
              </small>
            </h3>
            {Object.values(zone.devices)
              .filter((x) => x.brain)
              .map((x) => (
                <button
                  key={x.manifest.id}
                  aria-pressed={x === d}
                  onClick={() => choose(x)}
                >
                  <Cpu size={23} />
                  <span>
                    {x.manifest.id} {x.manifest.name}
                    <small>
                      {zone.offline ? "Last known" : x.transmission || x.brain!.phase}
                    </small>
                  </span>
                  {["R1", "R2"].map((r) => (
                    <em key={r} className={reserve(x, r)} title={reserve(x, r)}>
                      {r}
                    </em>
                  ))}
                </button>
              ))}
          </section>
        ))}
      </div>
      <div className="brainKey">
        Gold · standby　 Green · in use　 Orange · unavailable
        <a
          target="_blank"
          rel="noopener"
          href={"http://127.0.0.1:5178/editor?civic=cascade&device=" + m.id}
        >
          Open {m.id} in Velxio <ArrowUpRight size={15} />
        </a>
      </div>
      {z.offline ? (
        <p>Gateway offline. Last known values shown.</p>
      ) : (
        <>
          <div className="brainBar">
            <strong>
              {system} · {b.gateway} controls
            </strong>
            <button
              onClick={() => command(b.mode === "Auto" ? "Observe" : "Auto")}
            >
              {b.mode === "Auto"
                ? "Pause automatic transfers"
                : "Enable automatic transfers"}
            </button>
            <button
              onClick={() =>
                command(z.radio.partition ? "Reconnect" : "Disconnect")
              }
            >
              {z.radio.partition ? "Reconnect" : "Isolate"} {b.gateway}
            </button>
            <small>
              {z.paused ? "Simulation paused" : b.mode + " · T+" + z.tick}
            </small>
          </div>
          {d.route && <div className="brainBar">
            <button onClick={()=>command(d.route?.injected?"Restore gateway":"Fail gateway")}>{d.route.injected?"Restore":"Fail"} {b.gateway}</button>
            <a href={"/latency/"+system+"/"+m.id}>Packet journey</a>
          </div>}
          <div className="brainGrid">
            <article className="panel">
              <h3>
                <ShieldCheck /> {m.id} {m.name} <small>{b.phase}</small>
              </h3>
              <p>
                {b.reason} · {d.result.mode} · {d.result.reason}
              </p>
              <div className="hardware">
                <div>
                  <Cpu size={38} />
                  Primary
                  <small>
                    {b.causes.length
                      ? "Impaired"
                      : b.active
                        ? "Testing"
                        : "Selected"}
                  </small>
                </div>
                {["R1", "R2"].map((r) => (
                  <div key={r} className={reserve(d, r)}>
                    <Cpu size={21} />
                    {r} · {b.resource}
                    <small>{reserve(d, r)}</small>
                  </div>
                ))}
              </div>
              <p>
                {b.active
                  ? b.active + " · " + b.checks + "/2 checks"
                  : "Primary"}{" "}
                · {b.service ? "I/O verified" : "I/O unavailable"} · Output{" "}
                {d.feedback}
              </p>
              <h4>Inject or clear a fault</h4>
              <Faults d={d} run={run} />
            </article>
            <article className="panel">
              <h3>
                <Zap /> Cascade forecast
              </h3>
              <p>
                {c?.cause || "No predicted threshold crossing"}{" "}
                {c?.eta != null && "· " + c.eta + " ticks"}{" "}
              </p>
              {c?.paths.map((x) => (
                <div key={x.path.join()} className="path">
                  {x.path.join(" → ")} <small>{x.condition}</small>
                </div>
              ))}
              {!c?.paths.length && (
                <small>No downstream links registered</small>
              )}
              <p>
                <button onClick={() => inspect(d)}>
                  Inspect PIRA decision <ArrowUpRight size={15} />
                </button>
              </p>
              <h4>Reserve preference · {b.suggested || "none available"}</h4>
              {b.rank.map((r) => (
                <div key={r} className="path">
                  {r}{" "}
                  <small>
                    {b.stats[r].ok} verified transfers · {b.stats[r].fail}{" "}
                    failures
                  </small>
                </div>
              ))}
              <small>
                Ranked by past outcomes. Unavailable channels are skipped.
              </small>
            </article>
            <article className="panel">
              <h3>
                <History /> Transfer history
              </h3>
              <div className="transfers">
                {b.history.map((x, j) => (
                  <div key={j}>
                    <b>
                      T+{x.tick} · {x.channel} · {x.phase}
                    </b>
                    <small>{x.reason}</small>
                  </div>
                ))}
              </div>
            </article>
            <article className="panel">
              <h3>
                <ChartNoAxesColumn /> Paired replay
              </h3>
              <p>
                Compare the same simulated fault with transfers off and on. The
                replay uses a copy of {m.id} and leaves live outputs unchanged.
              </p>
              <button className="primary" onClick={() => command("Benchmark")}>
                Run benchmark
              </button>
              {report && (
                <>
                  <p>
                    {report.fault} for {report.injected} of {report.duration}{" "}
                    ticks · T+{report.tick}
                  </p>
                  {Object.entries(report.results).map(([key, row]) => (
                    <div key={key} className="replay">
                      <strong>
                        {key} · {row.availability}% I/O availability
                      </strong>
                      <progress max="100" value={row.availability} />
                      <small>
                        {row.down} unavailable ticks · First valid sample{" "}
                        {row.first ?? "—"}
                      </small>
                    </div>
                  ))}
                </>
              )}
            </article>
          </div>
        </>
      )}
    </section>
  );
}
