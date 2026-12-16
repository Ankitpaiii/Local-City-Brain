import { useState, useEffect } from "react";
import { api, role, localDemo, Device, Zone } from "../client";
import { Faults, Run } from "../workspace";
import type { Report as Bill } from "../billing";
import type { Report } from "../latency";
import areas from "./city.json";
import buildings from "../../../../profiles/buildings.json";
import "./live.css";

export type Area = keyof typeof areas;
export type Props = {
  devices: Device[];
  zones: Zone[];
  open: (d: Device) => void;
  run: Run;
  go: (url: string) => void;
  login: (z: string) => void;
};
export type Place = { site: string; building: number };
export function point(loc: Place) {
  return buildings[loc.site as Area]?.[loc.building];
}
export function useLocal<T>(z: string, path: string, enabled = true) {
  const [state, update] = useState<{ key: string; data: T }>();
  const key = z + path + role(z);
  useEffect(() => {
    if (!enabled) return;
    let stopped = false,
      task = 0;
    async function load() {
      try {
        const data = await api<T>(z, path);
        if (!stopped) update({ key, data });
      } catch {
        if (!stopped) update(undefined);
      }
      if (!stopped) task = window.setTimeout(load, 1200);
    }
    load();
    return () => {
      stopped = true;
      clearTimeout(task);
    };
  }, [key, enabled]);
  return enabled && state?.key === key ? state.data : undefined;
}

export function Inspector({
  props,
  d,
  bill,
  site,
  locate,
  house,
  choose,
  placing,
  place,
  preview,
  select,
  active,
}: {
  props: Props;
  d?: Device;
  bill?: Bill;
  site: Area;
  locate: (loc: Place) => void;
  house: number;
  choose: (h: number) => void;
  placing: boolean;
  place: (b: boolean) => void;
  preview: Place;
  select: (id: string) => void;
  active: boolean;
}) {
  const { run, login, go, open, devices, zones } = props;
  const z = d?.manifest.zone || "S1",
    id = d?.manifest.id;
  const lat = useLocal<Report>(z, "/latency", !!d);
  const row = lat?.rows.find((r) => r.id === id),
    last = row?.samples.at(-1);
  const current =
    row &&
    last &&
    lat &&
    lat.now - last[0] < 5 &&
    !row.muted &&
    (!row.end || last[2] >= row.end) &&
    !d?.transmission &&
    d?.health !== "offline";
  const me = bill?.homes.find((h) => h.id === house);
  const hidden = !d && !active;
  if (hidden) return null;
  const can = (zone: string) => ["admin", "operator"].includes(role(zone));
  const upstream = d?.links || [];
  const downstream = devices.filter((x) =>
    x.links.some((e) => e.source === id),
  );
  return (
    <aside className="city-inspector">
      <div className="live-row">
        <b>{d ? id + " " + d.manifest.name : "S4 households"}</b>
        <button onClick={() => select("")}>Close</button>
      </div>
      {d ? (
        <>
          <div className="live-row">
            <strong>{d.transmission || d.health}</strong>
            <span>
              {z} /{" "}
              {d.frame.valid &&
              d.frame.power &&
              !d.transmission &&
              d.health !== "offline"
                ? d.frame.x + " " + d.manifest.unit
                : "Unavailable"}
            </span>
          </div>
          <p>
            {d.faults.join(", ") || "No injected faults"} · {d.result.mode}
          </p>
          <p>{d.result.reason}</p>
          {d.brain?.active && <b>Backup {d.brain.active} active</b>}
          <p>
            Delivery {current ? last[1] + " ms" : "No fresh packet"} ·{" "}
            {row?.waiting ?? "—"} waiting
          </p>
          <div className="live-row">
            <button onClick={() => go("/latency/" + z + "/" + id)}>
              Latency
            </button>
            <button onClick={() => open(d)}>Device</button>
            <button onClick={() => go("/map")}>Dependencies</button>
          </div>
          {upstream.length > 0 && (
            <p>
              Inputs ·{" "}
              {upstream
                .map((e) => e.source + (e.fresh ? " live" : " stale"))
                .join(", ")}
            </p>
          )}
          {downstream.length > 0 && (
            <p>Feeds · {downstream.map((x) => x.manifest.id).join(", ")}</p>
          )}
          {can(z) ? (
            <>
              <b>Live fault controls</b>
              <Faults d={d} run={run} />
              <button
                disabled={!row}
                onClick={() =>
                  run(
                    () =>
                      api(z, "/devices/" + id + "/silence", {
                        seconds: row?.muted ? 0 : 15,
                      }),
                    "Transmission updated",
                  )
                }
              >
                {row?.muted ? "Reconnect" : "Pause transmission 15 s"}
              </button>
            </>
          ) : (
            <button disabled={localDemo(z)} onClick={() => login(z)}>
              {localDemo(z) ? "Select Operator or Admin for" : "Sign in to"} {z} to inject faults
            </button>
          )}
          <p>
            Neighbourhoods show the same lab channels. Faults affect the whole
            lab.
          </p>
        </>
      ) : !can("S4") ? (
        <button disabled={localDemo("S4")} onClick={() => login("S4")}>
          {localDemo("S4") ? "Select Operator or Admin for S4" : "Sign in to S4"} for household pins
        </button>
      ) : !bill ? (
        <p>Waiting for S4 billing…</p>
      ) : (
        <>
          {bill.homes.length > 0 && (
            <select
              aria-label="Map household"
              value={house}
              onChange={(e) => choose(Number(e.target.value))}
            >
              {bill.homes.map((h) => (
                <option key={h.id} value={h.id}>
                  Home {h.number} / {h.name}
                </option>
              ))}
            </select>
          )}
          {me && bill.home && (
            <>
              <p>
                Simulated placement · {areas[me.location.site as Area][0]} /
                Building {me.location.building + 1}
              </p>
              <button onClick={() => locate(me.location)}>Find home</button>
              {role("S4") === "admin" && (
                <>
                  <button onClick={() => place(!placing)}>
                    {placing ? "Cancel move" : "Move pin"}
                  </button>
                  {placing && (
                    <>
                      <p>
                        Choose a neighbourhood above, then a mapped building.
                      </p>
                      <input
                        aria-label="Building"
                        type="range"
                        min={0}
                        max={buildings[site].length - 1}
                        value={preview.building}
                        onChange={(e) =>
                          locate({ site, building: Number(e.target.value) })
                        }
                      />
                      <button
                        onClick={() =>
                          run(async () => {
                            await api(
                              "S4",
                              "/billing/location?house=" + house,
                              preview,
                            );
                            place(false);
                          }, "Home location saved")
                        }
                      >
                        Save building {preview.building + 1}
                      </button>
                    </>
                  )}
                </>
              )}
              <p>
                {house === 1
                  ? "S4 meters and virtual gas flow"
                  : "Independent virtual meters"}
              </p>
              {["Electricity", "Water", "Gas"].map((label, j) => {
                const m = bill.home!.meters["D" + (j + 1)];
                return (
                  <div key={label} className="meter-line">
                    <b>{label}</b>
                    <div>
                      {m.reading == null ? "—" : Number(m.reading.toFixed(3))}{" "}
                      {["W", "L/min", "m³/h"][j]}
                    </div>
                    {m.started ? (
                      <small>
                        {Number(m.used).toFixed(4)} {["kWh", "L", "m³"][j]} used
                        · ₹{Number(m.cost).toFixed(2)} spent · ₹
                        {Number(m.balance).toFixed(2)} left
                      </small>
                    ) : (
                      "No active plan"
                    )}
                  </div>
                );
              })}
            </>
          )}
          <button onClick={() => location.assign("/billing?house=" + house)}>
            Open billing
          </button>
        </>
      )}
      {zones
        .filter((x) => x.offline)
        .map((x) => (
          <p key={x.zone}>{x.zone} gateway offline</p>
        ))}
    </aside>
  );
}
