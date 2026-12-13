import { useState, useEffect } from "react";
import { api, Device } from "./client";
import type { Run } from "./workspace";
import "./latency.css";
type Point = [number, number, number];
import { Journey, type Route } from "./journey";
type Row = {
  route?: Route;
  id: string;
  name: string;
  samples: Point[];
  packets: {
    seq: number;
    sent: number;
    tick: number;
    ms: number | null;
    output: number;
    alert: number;
    valid: number;
    available: number;
    warning: number;
  }[];
  pending: Reading[];
  copied: Reading[];
  batch: number;
  archived: number;
  changes?: { time: number; name: string; enabled: boolean }[];
  waiting: number;
  saved: number;
  start: number | null;
  end: number | null;
  muted: boolean;
  reconnect: number | null;
};
export type Report = { now: number; observer: string; rows: Row[] };
type Reading = [number, number, number, number, number];
const time = (t: number) => new Date(t * 1000).toLocaleTimeString();
const ms = (v: number | undefined | null) => (v == null ? "—" : v + " ms");
function p95(points: Point[]) {
  if (!points.length) return undefined;
  return points.map((p) => p[1]).sort((a, b) => a - b)[
    Math.ceil(points.length * 0.95) - 1
  ];
}
function Summary({ row: d, now }: { row: Row; now: number }) {
  const [budget, setBudget] = useState(1000);
  const last = d.samples.at(-1),
    previous = d.samples.at(-2),
    fresh = last && now - last[0] < 5 && !d.muted && (!d.end || last[2]>=d.end);
  const change = d.changes?.[0];
  const pause = !!d.start && (!change || d.muted || d.start > change.time);
  const start = pause
    ? d.start
    : change?.enabled
      ? change.time
      : d.changes?.find((e) => e.enabled && e.name === change?.name)?.time;
  const end = pause ? d.end : change && !change.enabled ? change.time : null;
  const event = pause ? "Transmission pause" : change?.name;
  const before = d.samples
    .filter((p) => !event || (start && p[2] < start))
    .slice(-30);
  const during = d.samples.filter(
    (p) => start && p[2] >= start && (!end || p[2] < end),
  );
  const after = d.samples.filter((p) => end && p[2] >= end).slice(0, 30);
  const baseline = p95(before),
    recovered = p95(after);
  const delta =
    baseline != null && recovered != null ? recovered - baseline : null;
  const live = p95(d.samples.slice(-10));
  const recent = d.samples.filter((p) => now - p[0] <= 150);
  const historical = p95(d.samples.slice(-20, -10));
  const first =
    end && after.length ? Math.round((after[0][0] - end) * 1000) : null;
  return (
    <>
      <div className="txSummary">
        <div>
          <small>Latest delivery</small>
          <strong>
            {fresh ? ms(last?.[1]) : d.muted ? "Paused" : "Awaiting packet"}
          </strong>
          <small>
            {fresh
              ? "Previous " + ms(previous?.[1])
              : "Last recorded " + ms(last?.[1])}
          </small>
        </div>
        <div>
          <small>Last {Math.min(10, d.samples.length)} packets · p95</small>
          <strong>{ms(live)}</strong>
          <small>
            {!fresh
              ? "No current measurement"
              : live! > budget
                ? "Over target"
                : "Within target"}{" "}
            ·{" "}
            <select
              aria-label="Delivery target"
              value={budget}
              onChange={(e) => setBudget(+e.target.value)}
            >
              {[250, 500, 750, 1000, 1500, 2000].map((v) => (
                <option value={v} key={v}>
                  {v} ms
                </option>
              ))}
            </select>
          </small>
        </div>
        {!event ? (
          <>
            <div>
              <small>Previous 10 · p95</small>
              <strong>{ms(historical)}</strong>
              <small>Earlier delivery window</small>
            </div>
            <div>
              <small>Slowest · last 150 s</small>
              <strong>
                {recent.length ? ms(Math.max(...recent.map((p) => p[1]))) : "—"}
              </strong>
              <small>{recent.length} receipts</small>
            </div>
          </>
        ) : (
          <>
            <div>
              <small>
                {pause ? "First fresh packet" : "First arrival after clearing"}
              </small>
              <strong>{ms(first)}</strong>
              <small>
                {end && end <= now
                  ? "Includes sampling wait"
                  : "Waiting for recovery"}
              </small>
            </div>
            <div>
              <small>Change in p95</small>
              <strong>
                {delta == null
                  ? "—"
                  : delta === 0
                    ? "Unchanged"
                    : Math.abs(delta) +
                      " ms " +
                      (delta > 0 ? "slower" : "faster")}
              </strong>
              <small>After vs before · {after.length} after</small>
            </div>
          </>
        )}
      </div>
      <p>
        {fresh
          ? "A lower delay is faster."
          : "No live delay is reported during silence."}{" "}
        The target is a demo setting. P95 is the delay that covers at least 95%
        of the measured packets.
      </p>
      {event && (
        <>
          <h4>{event} · Delivery comparison</h4>
          <div className="phaseGrid">
            {[before, during, after].map((pts, i) => (
              <div key={i}>
                <b>{["Before", "During", "After"][i]}</b>
                <strong>
                  {pts.length
                    ? ms(p95(pts)) + " p95"
                    : i === 2 && !end
                      ? "Pending"
                      : "No samples"}
                </strong>
                <small>
                  {pts.length} received {i === 1 ? "" : " · up to 30"}
                </small>
              </div>
            ))}
          </div>
          <small>
            Grouped by send time.{" "}
            {pause
              ? "The pause stops new packets while local sampling continues."
              : "An injected condition can change readings while packets continue to arrive."}{" "}
            {after.length > 0 && after.length < 20
              ? "Small sample · p95 currently equals the slowest packet."
              : ""}
          </small>
        </>
      )}
    </>
  );
}
function Ledger({
  row: d,
  now,
  observer,
  device,
}: {
  row: Row;
  now: number;
  observer: string;
  device?: Device;
}) {
  const [expanded,expand]=useState(false);
  const packets = d.packets || [],
    received = packets.filter((p) => p.ms != null).length,
    expired = packets.filter((p) => p.ms == null && now - p.sent > 8).length;
  const readings = (rows: Reading[]) =>
    rows.length ? (
      <table>
        <thead>
          <tr>
            <th>Tick</th>
            <th>Sampled</th>
            <th>{device?.manifest.metric}</th>
            <th>{device?.manifest.output}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([tick, t, v, valid, out]) => (
            <tr key={tick}>
              <td>{tick}</td>
              <td>{time(t)}</td>
              <td>{valid ? v + " " + device?.manifest.unit : "Invalid"}</td>
              <td>{out}</td>
            </tr>
          ))}
        </tbody>
      </table>
    ) : (
      <p>No readings in this list.</p>
    );
  return (
    <article className="panel ledger">
      <h3>
        {d.id} → {observer} · Packet delivery
      </h3>
      <p>
        Last 150 seconds · Sent counts unique updates scheduled for this observer. Retries
        count once.
      </p>
      <div className="txSummary">
        {[
          ["Sent", packets.length],
          ["Received", received],
          ["In flight", packets.length - received - expired],
          ["No receipt after 8 s", expired],
        ].map(([k, v]) => (
          <div key={k}>
            <small>{k}</small>
            <strong>{v}</strong>
          </div>
        ))}
      </div>
      <details onToggle={e=>expand(e.currentTarget.open)}>
        <summary>Inspect sent packets and their receipts</summary>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                {[
                  "Sequence",
                  "Sent",
                  "Delay",
                  "Output",
                  "Alarm",
                  "Valid",
                  "Supply",
                  "Advisory",
                ].map((k) => (
                  <th key={k}>{k}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {expanded && packets.map((p) => (
                <tr key={p.seq}>
                  <td>#{p.seq}</td>
                  <td>{time(p.sent)}</td>
                  <td>
                    {p.ms != null
                      ? ms(p.ms)
                      : now - p.sent > 8
                        ? "Expired"
                        : "In flight"}
                  </td>
                  <td>{p.output}</td>
                  {[p.alert, p.valid, p.available, p.warning].map((v, i) => (
                    <td key={i}>{v ? "Yes" : "No"}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
      <h3>Stored readings · {d.waiting} waiting</h3>
      <p>
        {d.archived} readings sampled in the last 150 seconds are archived at{" "}
        {observer}.{" "}
        {d.batch
          ? "Current batch limit is " + d.batch + " readings per sweep."
          : "Replay is waiting for a fresh delivery."}
      </p>
      <div className="readingGrid">
        <section>
          <b>Waiting · oldest 12</b>
          {readings(d.pending || [])}
        </section>
        <section>
          <b>Archived · latest 12</b>
          {readings(d.copied || [])}
        </section>
      </div>
      <h3>How live traffic stays ahead</h3>
      <p>
        <b>Live updates.</b> The relay prioritizes alarms and skips superseded
        state updates.{" "}
        {device?.brain
          ? "The simulated SX1262 gateway checks the compact radio frame. "
          : ""}
        The receiving worker verifies the signed update before counting a
        heartbeat.
      </p>
      <p>
        <b>History.</b> {d.route ? "After fresh delivery, a separate worker sends stored readings through a verified radio receiver. Up to 10 readings per batch, reduced to 8 at 800 ms and 2 at 1,500 ms, subject to bandwidth." : "A separate worker copies stored readings between local databases after fresh delivery."}
        Historical data never enters the live control queue.
      </p>
    </article>
  );
}
function Plot({ row, now }: { row: Row; now: number }) {
  const span = 150,
    left = now - span,
    x = (t: number) => Math.max(0, Math.min(900, ((t - left) * 900) / span));
  const pts = row.samples.filter((p) => p[0] >= left);
  const max = Math.max(
    1000,
    Math.ceil(Math.max(0, ...pts.map((p) => p[1])) / 500) * 500,
  );
  const y = (v: number) => 180 - (v * 160) / max;
  const start = row.start,
    end = row.end;
  return (
    <svg
      viewBox="0 0 970 222"
      width="100%"
      role="img"
      aria-label="Packet delay in milliseconds over the last 150 seconds"
    >
      <g transform="translate(61 0)">
        {start && end && end > left && (
          <rect
            x={x(start)}
            y="18"
            width={x(end) - x(start)}
            height="163"
            fill="#ffe4dc"
          />
        )}
        {[0, 0.5, 1].map((v) => (
          <g key={v}>
            <text x="-9" y={y(v * max) + 5} textAnchor="end">
              {max * v}
            </text>
            <path stroke="#e9e2d9" d={"M0 " + y(v * max) + "h900"} />
          </g>
        ))}
        {row.changes?.map((e) => (
          <g key={e.time}>
            <title>
              {e.name} {e.enabled ? "enabled" : "cleared"}
            </title>
            <path
              d={"M" + x(e.time) + " 18v162"}
              stroke={e.enabled ? "#c04419" : "#168077"}
              strokeWidth="2"
              strokeDasharray="4 4"
            />
          </g>
        ))}
        {[150, 120, 90, 60, 30, 0].map((v) => (
          <text
            key={v}
            y="209"
            x={x(now - v)}
            textAnchor={v === 0 ? "end" : v === 150 ? "start" : "middle"}
          >
            {v ? "−" + v + "s" : "Now"}
          </text>
        ))}
        {pts.map(([t, ms, sent], i) => {
          const prev = pts[i - 1],
            color = "#a55c19";
          return (
            <g key={t}>
              {prev &&
                t - prev[0] < 5 &&
                !(end && prev[2] < end && sent >= end) && (
                  <line
                    x1={x(prev[0])}
                    x2={x(t)}
                    y1={y(prev[1])}
                    y2={y(ms)}
                    stroke={color}
                    strokeWidth="2"
                  />
                )}
              <circle cx={x(t)} cy={y(ms)} r="3.4" fill={color}>
                <title>
                  {new Date(t * 1000).toLocaleTimeString()} · {ms} ms
                </title>
              </circle>
            </g>
          );
        })}
      </g>
    </svg>
  );
}
export function Transmission({
  zone,
  id,
  muted,
  run,
}: {
  zone: string;
  id: string;
  muted: boolean;
  run: Run;
}) {
  const [duration, choose] = useState(15);
  return (
    <div className="txControls">
      <select
        aria-label="Outage duration"
        disabled={muted}
        value={duration}
        onChange={(e) => choose(+e.target.value)}
      >
        {[15, 30, 60].map((n) => (
          <option key={n} value={n}>
            {n} seconds
          </option>
        ))}
      </select>
      <button
        className="primary"
        onClick={() =>
          run(
            () =>
              api(zone, "/devices/" + id + "/silence", {
                seconds: muted ? 0 : duration,
              }),
            muted ? "Resuming transmissions" : "Telemetry drill started",
          )
        }
      >
        {muted ? "Reconnect now" : "Pause transmission"}
      </button>
    </div>
  );
}
export function Latency({
  zone,
  run,
  devices,
  focus,
}: {
  zone: string;
  run: Run;
  devices: Device[];
  focus?: string;
}) {
  const [data, set] = useState<Report>(),
    [id, select] = useState(focus || ""),
    [offline, error] = useState(false);
  useEffect(() => {
    let stop = false,
      timer = 0;
    async function poll() {
      try {
        const result = await api<Report>(zone, "/latency");
        if (!stop) {
          set(result);
          error(false);
        }
      } catch {
        if (!stop) error(true);
      }
      if (!stop) timer = window.setTimeout(poll, 700);
    }
    poll();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [zone]);
  if (!data || offline)
    return (
      <article className="panel">
        {offline
          ? "Gateway unavailable · reconnecting…"
          : "Listening for packets…"}
      </article>
    );
  const { now, rows, observer } = data;
  const d =
    rows.find((r) => r.id === id) ||
    rows.find((r) => r.muted) ||
    rows.find((r) => r.end && now - r.end < 6) ||
    rows.find((r) =>
      devices.some((v) => v.manifest.id === r.id && v.faults.length),
    ) ||
    rows[0];
  const current = devices.find((v) => v.manifest.id === d?.id);
  if (!d) return null;
  const active = (r: Row) => now - (r.samples.at(-1)?.[0] || 0) < 5;

  return (
    <div className="latency">
      <article className="panel">
        <div className="row">
          <h3>
            {zone} → {observer} · Packet heartbeats
          </h3>
          <b>
            {rows.filter(active).length} / {rows.length} heard in 5 s
          </b>
        </div>
        <p>
          One spike per accepted packet. Green means heard within 5 seconds.
          Rust means silent for at least 5 seconds. Color describes contact
          only.
        </p>
        <div className="beats">
          {rows.map((r) => {
            const last = r.samples.at(-1);
            const device = devices.find((v) => v.manifest.id === r.id);
            return (
              <button
                key={r.id}
                aria-pressed={r === d}
                onClick={() => select(r.id)}
              >
                <b>
                  {r.id} {r.name}
                </b>
                {device?.faults.length ? (
                  <small className="txFault">{device.faults.join(", ")}</small>
                ) : null}
                <svg viewBox="0 0 240 36" aria-label="Last 30 seconds">
                  <path stroke="#dfd9cd" d="M0 20H240" />
                  {r.samples
                    .filter((p) => now - p[0] <= 30)
                    .map((p) => (
                      <path
                        key={p[0]}
                        d={
                          "M" +
                          (236 - (now - p[0]) * 8) +
                          " 20l2 -13 3 23 2 -10"
                        }
                        stroke={active(r) ? "#128275" : "#ba7454"}
                        fill="none"
                        strokeWidth="2"
                      />
                    ))}
                </svg>
                <small>
                  {r.muted
                    ? "Transmission paused"
                    : device?.transmission ||
                      (active(r) ? "Receiving" : "Silent")}{" "}
                  ·{" "}
                  {last
                    ? Math.max(0, now - last[0]).toFixed(1) + " s ago"
                    : "No packets"}
                </small>
              </button>
            );
          })}
        </div>
      </article>
      {d.route && <Journey key={d.id} route={d.route} zone={zone} run={run} id={d.id} />}
      <article className="panel">
        <div className="row">
          <h3>
            {d.id} {d.name} · Delivery latency (ms)
          </h3>
          <Transmission zone={zone} id={d.id} muted={d.muted} run={run} />
        </div>
        {current &&
          (current.faults.length > 0 ||
            current.transmission ||
            current.recovered) && (
            <div className="txNotice" role="status">
              <b>
                {d.id}{" "}
                {current.transmission ||
                  (current.recovered ? "Packets restored" : "Local fault")}
              </b>{" "}
              {current.faults.join(", ")} · {current.result.mode} ·{" "}
              {current.frame.valid && current.frame.power
                ? current.frame.x + " " + current.manifest.unit
                : "Reading unavailable"}
            </div>
          )}
        <Summary key={d.id} row={d} now={now} />
        <div className="chartKey">
          <b>● Packet delay</b>
          <b>┆ Fault enabled</b>
          <b>┆ Fault cleared</b>
          <b>▧ Transmission paused</b>
        </div>
        <Plot row={d} now={now} />
        {!!d.changes?.length && (
          <div className="txEvents">
            {d.changes.slice(0, 5).map((e) => (
              <small key={e.time}>
                {new Date(e.time * 1000).toLocaleTimeString()} {e.name}{" "}
                {e.enabled ? "enabled" : "cleared"}{" "}
              </small>
            ))}
          </div>
        )}
        <small>
          Last 150 seconds · Higher points mean longer delivery time. A gap
          means no measurements. Hover over a point to read the delay.
        </small>
      </article>
      <Ledger row={d} now={now} observer={observer} device={current} />
    </div>
  );
}
