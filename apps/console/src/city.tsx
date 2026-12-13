import { sample, applyTraffic, Sample } from "./flow";
import { useEffect, useRef, useState } from "react";
import { Device, Zone } from "./client";
import { mount, sites } from "./district";
import { conditions, siteIds } from "./route";
import { Faults, Run } from "./workspace";
import "./city.css";
export function City({
  devices,
  zones,
  open,
  run,
}: {
  devices: Device[];
  zones: Zone[];
  open: (d: Device) => void;
  run: Run;
}) {
  const host = useRef<HTMLDivElement>(null),
    engine = useRef<ReturnType<typeof mount>>(),
    last = useRef(0);
  const [, clock] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => clock((t) => t + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  const [id, select] = useState("A3"),
    [signal, cloud] = useState(true),
    [block, close] = useState(false),
    [running, start] = useState(false),
    [trip, set] = useState({ path: [] as string[], eta: 0, done: false }),
    [error, fail] = useState(false);
  const d = devices.find((x) => x.manifest.id === id),
    a = devices.find((x) => x.manifest.id === "A3");
  const now = Date.now() / 1000;
  if (
    !a?.transmission && a?.frame?.valid &&
    a.frame.power &&
    a.result.value === 0 &&
    a.health !== "offline"
  )
    last.current = a.at;
  else if (a?.frame?.valid && a.result.value > 0) last.current = 0;
  const c = conditions(devices, zones, signal, block, now, last.current);
  const [samples, save] = useState<Sample[] | null>(null),
    [busy, loading] = useState(false);
  const traffic = applyTraffic(c, samples || [], now);
  const state = useRef(c);
  state.current = c;
  useEffect(() => {
    try {
      const app = mount(
        host.current!,
        () => state.current,
        (path, eta, done) => {
          set((old) =>
            old.path.join() === path.join() &&
            old.eta === Math.ceil(eta) &&
            old.done === done
              ? old
              : { path, eta: Math.ceil(eta), done },
          );
          if (done) start(false);
        },
      );
      engine.current = app;
      return () => app.dispose();
    } catch (e) {
      console.error(e);
      fail(true);
    }
  }, []);
  const route = !isFinite(trip.eta)
    ? "Hold for clearance"
    : trip.path.includes(siteIds.A3)
      ? "Via A3"
      : trip.path.includes(siteIds.C2)
        ? "Via C2"
        : "Hospital approach";
  return (
    <div className="cityWrap">
      <div className="town" ref={host}>
        {Object.keys(sites).map((k) => {
          const x = devices.find((v) => v.manifest.id === k);
          return (
            <button
              key={k}
              data-site={k}
              className={"townPin " + (x?.health || "offline")}
              aria-pressed={id === k}
              onClick={() => select(k)}
              title={x?.manifest.name}
            >
              <i />
              {k} {x?.transmission||x?.manifest.name}
            </button>
          );
        })}
        <span className="townPin hospital" data-site="hospital">
          ✚ St. John’s
        </span>
        <div className="townTitle">
          <strong>Koramangala · Bengaluru</strong>
          <small>
            <span data-photo="">Loading imagery</span> · Estimated heights
          </small>
        </div>
        <div className="credits">
          <a
            href="https://www.arcgis.com/home/item.html?id=10df2279f9684e4a9f6a7f08febac2a9"
            target="_blank"
            rel="noreferrer"
          >
            Esri World Imagery · Maxar
          </a>{" "}
          ·{" "}
          <a
            href="https://www.openstreetmap.org/copyright"
            target="_blank"
            rel="noreferrer"
          >
            © OpenStreetMap contributors
          </a>
        </div>
        <div className="townTools">
          <button onClick={() => engine.current?.follow()}>Follow</button>
          <button onClick={() => engine.current?.reset()}>3D view</button>
          <button onClick={() => engine.current?.reset(true)}>Top view</button>
          <button
            aria-label="Zoom in"
            onClick={() => engine.current?.zoom(1.25)}
          >
            +
          </button>
          <button
            aria-label="Zoom out"
            onClick={() => engine.current?.zoom(0.8)}
          >
            −
          </button>
        </div>
        {error && (
          <p>
            WebGL is unavailable. Enable hardware acceleration to view the
            district.
          </p>
        )}
      </div>
      <div className="townSide">
        <article className="panel">
          <h3>Ambulance drill</h3>
          <div className="townRoute">
            <strong>{trip.done ? "Arrived at hospital" : route}</strong>
            <b>{isFinite(trip.eta) ? trip.eta + " s" : "—"}</b>
          </div>
          <small>
            Modelled ETA · 6× playback ·{" "}
            {traffic.length
              ? traffic.length + " traffic samples"
              : "No live traffic"}
          </small>
          <div className="townBtns">
            <button
              className="primary"
              disabled={error || trip.done || !a}
              onClick={() => {
                engine.current?.play(!running);
                start(!running);
              }}
            >
              {running ? "Pause" : "Dispatch"}
            </button>
            <button
              onClick={() => {
                engine.current?.restart();
                start(false);
              }}
            >
              Restart
            </button>
          </div>
          <p>{c.reason}</p>
          <small>
            {c.cloud ? "Cloud connected" : "Cloud unavailable"} · Replans at
            road nodes. Holds if the next node closes mid-segment.
          </small>
          <details>
            <summary>TomTom traffic</summary>
            <p>
              Check nearby roads at A3, C2 and B1. Matched delays and closures
              inform this drill for two minutes. Three requests per check.
            </p>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const input = e.currentTarget.elements.namedItem(
                  "key",
                ) as HTMLInputElement;
                const key = input.value.trim();
                if (!key) return;
                loading(true);
                save(await sample(key));
                loading(false);
              }}
            >
              <input
                style={{ width: "100%" }}
                type="password"
                name="key"
                aria-label="TomTom API key"
                placeholder="TomTom API key"
                autoComplete="off"
                required
              />
              <button disabled={busy}>
                {busy ? "Checking..." : "Check traffic"}
              </button>
            </form>
            {samples && !traffic.length && (
              <p>
                {samples.length
                  ? "Samples expired"
                  : "No reliable matches. Check key or coverage."}
              </p>
            )}
          </details>
          {traffic.map((t) => (
            <p key={t.id}>
              TomTom {t.id} ·{" "}
              {t.closed ? "Closed" : t.speed + " km/h (+" + t.delay + " s)"} ·{" "}
              {Math.max(0, Math.floor(now - t.at))}s ago
            </p>
          ))}
          <h4>Route drill · local to this view</h4>
          <div className="townBtns">
            <button aria-pressed={!signal} onClick={() => cloud(!signal)}>
              {signal ? "Drop cloud" : "Restore cloud"}
            </button>
            <button aria-pressed={block} onClick={() => close(!block)}>
              {block ? "Clear road" : "Block road"}
            </button>
          </div>
        </article>
        <article className="panel">
          <h3>Lab sensors</h3>
          <p>
            Illustrative placement ·{" "}
            {sites[id] &&
              (12.931 - sites[id][2] / 11132).toFixed(5) +
                ", " +
                (77.621 + sites[id][0] / 10849).toFixed(5)}
          </p>
          <select
            aria-label="Sensor site"
            value={id}
            onChange={(e) => select(e.target.value)}
          >
            {devices.map((x) => (
              <option key={x.manifest.id} value={x.manifest.id}>
                {x.manifest.id} {x.manifest.name} · {x.manifest.zone}
              </option>
            ))}
          </select>
          {d && (
            <>
              <h3>{d.result.mode}</h3>
              <p>
                {d.manifest.metric} ·{" "}
                {d.frame.valid && d.frame.power && now - d.at < 5
                  ? d.frame.x + " " + d.manifest.unit
                  : "Unavailable"}
              </p>
              <small>
                {d.brain?.phase} {d.brain?.active} · {d.result.reason}
              </small>
              <p>
                <button onClick={() => open(d)}>Open workspace ↗</button>
              </p>
              <details>
                <summary>Live lab faults · {d.manifest.zone}</summary>
                <Faults d={d} run={run} />
              </details>
            </>
          )}
        </article>
      </div>
    </div>
  );
}
