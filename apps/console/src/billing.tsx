import { useEffect, useState, useRef } from "react";
import { Zap, Droplets, Flame, MessageSquare, House } from "lucide-react";
import { api, role, localDemo, Zone } from "./client";
import type { Run } from "./workspace";
import "./billing.css";

const utilities = [
  {
    id: "D1",
    name: "Electricity",
    unit: "kWh",
    flow: "W",
    max: 4000,
    Icon: Zap,
  },
  {
    id: "D2",
    name: "Water",
    unit: "L",
    flow: "L/min",
    max: 30,
    Icon: Droplets,
  },
  { id: "D3", name: "Gas", unit: "m³", flow: "m³/h", max: 100, Icon: Flame },
];
type Plan = {
  rate: number;
  units: number;
  spend: number;
  recharge: number;
  days: number;
};
type Meter = {
  plan: Plan | null;
  balance: string;
  total: string;
  used: string;
  cost: string;
  notified: boolean;
  started?: boolean;
  flow: number;
  reading: number | null;
};
export type Report = {
  homes: { id: number; number: string; name: string; location:{site:string;building:number} }[];
  home: null | {
    id: number;
    number: string;
    name: string;
    phone: string;
    meters: Record<string, Meter>;
    sampled?: number;
  };
  endpoint: string | null;
  events: {
    id: string;
    at: number;
    meter: string;
    kind: string;
    text: string;
    status: string;
    ms: number | null;
  }[];
};
const money = (n: string | number) => "₹" + Number(n).toFixed(2);
const qty = (n: string | number) => Number(Number(n).toFixed(6)).toString();

type Props = { run: Run; zone?: Zone; login: () => void };
export function Billing(props: Props) {
  const [house, select] = useState(Number(new URLSearchParams(location.search).get("house")) || 1);
  return (
    <HouseBilling
      key={house + "-" + role("S4")}
      {...props}
      house={house}
      select={select}
    />
  );
}

function HouseBilling({
  run,
  zone,
  login,
  house,
  select,
}: Props & { house: number; select: (id: number) => void }) {
  const [report, set] = useState<Report>(),
    [error, warn] = useState(""),
    [busy, wait] = useState(false);
  const [index, choose] = useState(0),
    [section, show] = useState("meter");
  const user = role("S4"),
    allowed = ["operator", "admin"].includes(user);
  const seq = useRef(0);
  async function load() {
    const n = ++seq.current;
    try {
      const result = await api<Report>("S4", "/billing?house=" + house);
      if (n === seq.current) {
        set(result);
        warn("");
      }
    } catch (e) {
      if (n === seq.current) warn((e as Error).message);
    }
  }
  useEffect(() => {
    if (!allowed) {
      set(undefined);
      return;
    }
    let closed = false,
      t: number;
    async function poll() {
      await load();
      if (!closed) t = window.setTimeout(poll, 1000);
    }
    poll();
    return () => {
      closed = true;
      seq.current++;
      clearTimeout(t);
    };
  }, [user]);
  function save(
    path: string,
    data: unknown,
    msg: string,
    after?: (response: any) => void,
  ) {
    if (busy) return;
    wait(true);
    run(async () => {
      try {
        const response = await api(
          "S4",
          path.startsWith("/billing/") && path !== "/billing/homes"
            ? path + "?house=" + house
            : path,
          data,
        );
        after?.(response);
        await load();
      } finally {
        wait(false);
      }
    }, msg);
  }
  if (!allowed)
    return (
      <div className="bill">
        <article>
          <House />
          <h2>S4 · Prepaid utilities</h2>
          <p>
            Operators can view usage. Administrators can register homes,
            configure plans and manage credit.
          </p>
          {localDemo("S4") ? <p>Select Operator or Admin below S4 in the sidebar to view billing.</p> :
            <button className="primary" onClick={login}>Sign in to S4</button>}
        </article>
      </div>
    );
  if (!report) return <p>{error || "Reading S4 meters…"}</p>;
  const { home, endpoint, events, homes } = report;
  const admin = user === "admin";
  const creating = !home || section === "add";
  const virtual = house !== 1;
  const picker = home && (
    <label className="billPicker">
      Household
      <select
        aria-label="Household"
        disabled={busy}
        value={house}
        onChange={(e) => select(Number(e.target.value))}
      >
        {homes.map((h) => (
          <option key={h.id} value={h.id}>
            Home {h.number} / {h.name}
          </option>
        ))}
      </select>
      <button type="button" onClick={()=>location.assign("/simulation?house="+house)}>Locate on map</button>
    </label>
  );
  const { id, name, unit, flow, max } = utilities[index];
  const m = home?.meters[id],
    plan = m?.plan;
  const stopped =
    error || zone?.offline
      ? "Gateway offline"
      : zone?.paused
        ? "Paused"
        : !home?.sampled
          ? "Waiting for sample"
          : Date.now() / 1000 - home.sampled > 5
            ? "Reading delayed"
            : "Live";
  if (!admin)
    return (
      <div className="bill">
        <div className="billHead">
          {picker}
          <b>S4 / Read only</b>
        </div>
        {error && <strong role="alert">{error}</strong>}
        {!home ? (
          <article>
            No households registered. Ask the S4 administrator to register a
            home.
          </article>
        ) : (
          <>
            <article>
              <h2>
                {home.name} / Home {home.number}
              </h2>
              <p>
                {stopped} /{" "}
                {virtual
                  ? "Independent virtual meters"
                  : "S4 meters and virtual gas flow"}
              </p>
            </article>
            <div className="billMeters">
              {utilities.map(({ id, name, unit, Icon, flow }) => {
                const v = home.meters[id];
                return (
                  <article key={id}>
                    <b>
                      <Icon />
                      {name}
                    </b>
                    <p>Current reading</p>
                    <strong>
                      {v.reading == null
                        ? "Unavailable"
                        : qty(v.reading) + " " + flow}
                    </strong>
                    <dl>
                      {v.started ? (
                        <>
                          <dt>Used since recharge</dt>
                          <dd>
                            {qty(v.used)} {unit}
                          </dd>
                          <dt>Total consumption</dt>
                          <dd>
                            {qty(v.total)} {unit}
                          </dd>
                          <dt>Spent this cycle</dt>
                          <dd>{money(v.cost)}</dd>
                          <dt>Prepaid balance</dt>
                          <dd>{money(v.balance)}</dd>
                        </>
                      ) : (
                        <dt>
                          {v.plan
                            ? "Awaiting first recharge"
                            : "No active plan"}
                        </dt>
                      )}
                    </dl>
                  </article>
                );
              })}
            </div>
          </>
        )}
      </div>
    );
  const change = (kind: string, amount: number) =>
    save(
      "/billing/" + id + "/change",
      { kind, amount, key: crypto.randomUUID() },
      "Meter updated",
    );
  const limit = (
    label: string,
    key: keyof Plan,
    min: string,
    step: string,
    max: number,
  ) => (
    <label>
      {label}
      <input
        name={key}
        type="number"
        required
        min={min}
        max={max}
        step={step}
        defaultValue={plan?.[key] ?? (key === "days" ? 3 : undefined)}
      />
    </label>
  );
  return (
    <div className="bill">
      <div className="billHead">
        <div>
          {picker}
          {home && (
            <small>
              {stopped} /{" "}
              {virtual
                ? "Independent virtual meters"
                : "S4 meters and virtual gas flow"}
            </small>
          )}
        </div>
        <div>
          {home && (
            <button
              onClick={() => show("meter")}
              aria-pressed={section === "meter"}
            >
              Meters
            </button>
          )}
          {home && <button onClick={() => show("add")}>+ Add household</button>}
          <button onClick={() => show(home ? "owner" : "add")}>
            <House />
            {home ? "Household" : "Register"}
          </button>
          {home && (
            <button
              onClick={() => show("sms")}
              aria-pressed={section === "sms"}
            >
              <MessageSquare />
              SMS · {endpoint ? "Enabled" : "Preview"}
            </button>
          )}
        </div>
      </div>
      {error && <strong role="alert">{error}</strong>}
      {(creating || section === "owner") && (
        <article key={creating ? "new" : "edit"}>
          <h2>{creating ? "Register household" : "Edit household"}</h2>
          <p>
            {creating
              ? home
                ? "New households start with independent virtual meters and SMS preview."
                : "The first household uses the S4 electricity and water sensors."
              : "Changing the phone resets SMS to preview and preserves this home's balances."}
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              save(
                creating ? "/billing/homes" : "/billing/owner",
                Object.fromEntries(new FormData(e.currentTarget)),
                "Household saved",
                (result) => {
                  show("meter");
                  select(result.id);
                },
              );
            }}
          >
            <label>
              House number
              <input
                name="number"
                required
                maxLength={32}
                placeholder="e.g. 102-B"
                defaultValue={creating ? (home ? "" : "01") : home?.number}
              />
            </label>
            <label>
              Owner name
              <input
                required
                name="name"
                maxLength={60}
                defaultValue={creating ? "" : home?.name}
              />
            </label>
            <label>
              Mobile with country code
              <input
                required
                name="phone"
                type="tel"
                pattern="[+][1-9][0-9]{7,14}"
                placeholder="+91…"
                defaultValue={creating ? "" : home?.phone}
              />
            </label>
            <button disabled={busy} className="primary">
              Save household
            </button>
          </form>
        </article>
      )}
      {home && section === "sms" && (
        <article>
          <h2>Traccar SMS Gateway</h2>
          <p>
            Recipient <b>{home.phone}</b> ·{" "}
            {endpoint || "Preview only. Nothing leaves this laptop."}
          </p>
          {endpoint && (
            <button
              disabled={busy}
              onClick={() => save("/billing/disable", {}, "SMS disabled")}
            >
              Disable SMS and remove key
            </button>
          )}
          {user !== "admin" ? (
            <button onClick={login}>Sign in as S4 admin to configure</button>
          ) : (
            <form
              autoComplete="off"
              onSubmit={(e) => {
                e.preventDefault();
                const form = e.currentTarget;
                save(
                  "/billing/gateway",
                  {
                    ...Object.fromEntries(new FormData(form)),
                    phone: home.phone,
                  },
                  "Live SMS enabled",
                  () => form.reset(),
                );
              }}
            >
              <label>
                Cloud or phone endpoint
                <input
                  name="url"
                  type="url"
                  required
                  defaultValue={endpoint || "https://www.traccar.org/sms/"}
                />
              </label>
              <label>
                Cloud token or local API key
                <input
                  name="token"
                  type="password"
                  autoComplete="new-password"
                  required
                />
              </label>
              <label className="billConsent">
                <input type="checkbox" required />I have permission to send real
                SMS to {home.phone}, including simulated alerts.
              </label>
              <button disabled={busy} className="primary">
                Enable live SMS
              </button>
            </form>
          )}
          <p>
            Use the phone’s private IPv4 URL only on a trusted network. HTTP is
            unencrypted. The key is stored in the local S4 database. Previous
            previews are never sent.
          </p>
        </article>
      )}
      {home && section === "meter" && m && (
        <>
          <div className="billMeters">
            {utilities.map(({ id, name, unit, Icon, flow }, j) => {
              const v = home.meters[id],
                p = v.plan;
              return (
                <button
                  key={id}
                  aria-pressed={index === j}
                  onClick={() => choose(j)}
                >
                  <b>
                    <Icon />
                    {name} · {id}
                  </b>
                  <small>
                    {v.reading == null
                      ? "No valid sample"
                      : Number(v.reading.toFixed(3)) + " " + flow}
                    {j === 2 ? " · virtual flow" : ""}
                  </small>
                  <strong>
                    {v.started
                      ? money(v.balance)
                      : p
                        ? "Add credit"
                        : "Set tariff"}
                  </strong>
                  <span>{v.started ? "Prepaid balance" : "Meter setup"}</span>
                  {p && (
                    <>
                      <progress
                        max={1}
                        value={Math.max(
                          Number(v.used) / p.units,
                          Number(v.cost) / p.spend,
                        )}
                      />
                      <span>
                        {qty(v.used)} / {p.units} {unit} · {money(v.cost)} /{" "}
                        {money(p.spend)}
                      </span>
                    </>
                  )}
                </button>
              );
            })}
          </div>
          <div key={id} className="billGrid">
            <article>
              <h2>{name} · Prepaid plan</h2>
              <p>
                One reminder per recharge at either limit or zero credit. Rates
                are in INR.
              </p>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  save(
                    "/billing/" + id + "/plan",
                    Object.fromEntries(new FormData(e.currentTarget)),
                    "Prepaid plan saved",
                  );
                }}
              >
                {limit("Rate per " + unit, "rate", "0.0001", "0.0001", 100000)}
                {limit(
                  "Usage limit (" + unit + ")",
                  "units",
                  "0.000001",
                  "0.000001",
                  1e8,
                )}
                {limit("Spend limit (₹)", "spend", "0.01", "0.01", 1e7)}
                {limit(
                  "Suggested recharge (₹)",
                  "recharge",
                  "0.01",
                  "0.01",
                  1e7,
                )}
                {limit("Recharge within (days)", "days", "1", "1", 90)}
                <button disabled={busy} className="primary">
                  Save plan
                </button>
              </form>
            </article>
            <article>
              <h2>Virtual meter controls</h2>
              <p>
                {id === "D3"
                  ? "Gas volume is simulated separately from D3’s leak alarm."
                  : virtual
                    ? "Set an independent reading for this household."
                    : "Flow changes use the same virtual sensor input as Velxio."}{" "}
                One simulation tick counts as one second.
              </p>
              {!plan ? (
                <p>Save a plan, then add prepaid credit to start metering.</p>
              ) : (
                <>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      change(
                        "credit",
                        Number(new FormData(e.currentTarget).get("credit")),
                      );
                    }}
                  >
                    <label>
                      Virtual credit (₹)
                      <input
                        required
                        type="number"
                        min=".01"
                        step=".01"
                        max="1000000"
                        name="credit"
                        defaultValue={plan.recharge}
                      />
                    </label>
                    <button disabled={busy}>Recharge</button>
                  </form>
                  {m.started && (
                    <>
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const amount = Number(
                            new FormData(e.currentTarget).get("usage"),
                          );
                          if (
                            !endpoint ||
                            confirm(
                              "This usage can trigger a real SMS to " +
                                home.phone +
                                ". Continue?",
                            )
                          )
                            change("usage", amount);
                        }}
                      >
                        <label>
                          Instant usage ({unit})
                          <input
                            required
                            type="number"
                            min=".000001"
                            step="any"
                            max="1000000"
                            name="usage"
                          />
                        </label>
                        <button disabled={busy}>Add usage</button>
                      </form>
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const value = Number(
                            new FormData(e.currentTarget).get("flow"),
                          );
                          if (virtual || id === "D3") change("flow", value);
                          else
                            save(
                              "/devices/" + id + "/analog",
                              { raw: Math.round((value * 1023) / max) },
                              "Sensor updated",
                            );
                        }}
                      >
                        <label>
                          Set {flow} (0–{max})
                          <input
                            required
                            name="flow"
                            type="number"
                            min="0"
                            step="any"
                            max={max}
                            defaultValue={
                              virtual || id === "D3" ? m.flow : undefined
                            }
                          />
                        </label>
                        <button disabled={busy}>Apply reading</button>
                        {!virtual &&
                          id !== "D3" &&
                          zone?.devices[id]?.analog != null && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                save(
                                  "/devices/" + id + "/analog",
                                  { raw: null },
                                  "Automatic readings restored",
                                )
                              }
                            >
                              Restore automatic
                            </button>
                          )}
                      </form>
                      <p>
                        Total since activation {qty(m.total)} {unit} ·{" "}
                        {m.notified ? "Reminder recorded" : "Monitoring limits"}
                      </p>
                    </>
                  )}
                  <small>
                    Recharge starts a new alert cycle. No real payments or
                    utility shutoffs. Usage continues at zero credit without
                    creating debt.
                  </small>
                </>
              )}
            </article>
          </div>
        </>
      )}
      {home && !creating && (
        <article>
          <h2>Activity & SMS</h2>
          <p>
            Accepted means the gateway accepted the request. Handset delivery is
            unverified.
          </p>
          {!events.length && <p>No activity yet.</p>}
          {events.map((e) => (
            <div className="billEvent" key={e.id}>
              <small>
                {new Date(e.at * 1000).toLocaleString()} · {e.meter}
              </small>
              <span>{e.text}</span>
              <b>
                {e.status || e.kind}
                {e.ms != null ? " · " + e.ms + " ms" : ""}
              </b>
            </div>
          ))}
        </article>
      )}
    </div>
  );
}
