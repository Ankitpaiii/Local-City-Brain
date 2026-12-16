import { useState } from "react";
import { api } from "./client";
import type { Run } from "./workspace";

type Event = { at: number; status: string };
import type {Mesh,Hop} from "../../../virtual-hardware/meshView";
type Packet = {
  hops?:Hop[];
  selection?:string;
  id: string;
  seq: number;
  tick: number;
  sent: number;
  scheduled?: number;
  status: string;
  channel: string;
  board?: string;
  gateway?: string;
  frame?: string;
  tx?: number;
  rx?: number;
  attempts: (Event & { gateway: string; via?:string[];cost?:number; atRx?: number; pid?: number })[];
  peers: Record<string, Event & { events: Event[]; ms?: number }>;
};
export type Route = {
  mesh?:Mesh;
  home: string;
  failed: boolean;
  injected: boolean;
  packets: Packet[];
  archive?: {
    ok: boolean;
    dest: string;
    count: number;
    first: number;
    last: number;
    gateway: string;
    channel: string;
    bytes: number;
    at: number;
  };
};
const clock = (t: number) => new Date(1000 * t).toISOString().slice(11, 23);
export function Journey({
  route: r,
  zone,
  id,
  run,
}: {
  route: Route;
  zone: string;
  id: string;
  run: Run;
}) {
  const [pin, setPin] = useState("");
  const packet =
    r.packets.find((p) => p.id === pin) ||
    r.packets.find((p) => p.attempts.length) ||
    r.packets[0];
  const a = r.archive;
  const action = r.injected ? "Restore gateway" : "Fail gateway";
  return (
    <article className="panel journey">
      <div className="row">
        <h3>{id} · Packet journey</h3>
        <button
          onClick={() =>
            run(
              () => api(zone, "/devices/" + id + "/brain", { action }),
              action + " · " + r.home,
            )
          }
        >
          {r.injected ? "Restore" : "Fail"} {r.home}
        </button>
      </div>
      <p>
        {r.home} {r.failed ? "unavailable" : "preferred"} · Failure affects all{" "}
        {zone} transmitters. The zone keeps sampling.
      </p>
      {packet && !pin && Date.now() / 1000 - packet.sent > 5 && (
        <p role="status">
          Last routed packet is {Math.floor(Date.now() / 1000 - packet.sent)} s
          old. Waiting for fresh traffic.
        </p>
      )}
      <label>
        Follow a packet{" "}
        <select value={pin} onChange={(e) => setPin(e.target.value)}>
          <option value="">Live · latest routed packet</option>
          {r.packets.map((p) => (
            <option key={p.id} value={p.id}>
              #{p.seq} · {clock(p.sent)} · {p.channel} · {p.gateway || p.status}
            </option>
          ))}
        </select>
      </label>
      {pin && packet?.id !== pin ? (
        <p>
          Packet outside this window.{" "}
          <button onClick={() => setPin("")}>Resume live</button>
        </p>
      ) : packet ? (
        <>
          <div className="pathStrip">
            <div>
              <small>Source · #{packet.seq}</small>
              <strong>
                {id} / {packet.channel}
              </strong>
              <small>{clock(packet.sent)} UTC</small>
            </div>
            <div>{packet.selection}</div>
            {packet.hops?.map(h=><div key={h.source}>{clock(h.at)} · {h.source} → {h.to} · {h.ms} ms · TX {h.tx} RX {h.rx} · {h.digest}</div>)}
            {packet.attempts.map((h) => (
              <div key={h.gateway} className={h.atRx ? "pass" : "fail"}>
                <small>Receiver {h.pid && "· PID " + h.pid}</small>
                <strong>
                  {h.gateway} · {h.status}
                </strong>
                <small>
                  +{Math.round(((h.atRx || h.at) - packet.sent) * 1000)} ms
                </small>
              </div>
            ))}
            {!packet.attempts.length && <div>{packet.status}</div>}
            {Object.entries(packet.peers).map(([z, v]) => (
              <div
                key={z}
                className={
                  v.status === "ACK"
                    ? "pass"
                    : v.status === "Inbox"
                      ? ""
                      : "fail"
                }
              >
                <small>Peer {z}</small>
                <strong>{v.status}</strong>
                <small>{v.ms != null ? v.ms + " ms" : clock(v.at)}</small>
              </div>
            ))}
          </div>
          <details>
            <summary>Inspect {packet.id} · frame and timestamps</summary>
            <p>
              {packet.board}{" "}
              {packet.frame &&
                "· " +
                  packet.frame +
                  " · TX IRQ " +
                  packet.tx +
                  " / RX IRQ " +
                  packet.rx}
            </p>
            <div>
              {clock(packet.sent)} UTC · Published at tick {packet.tick}
            </div>
            {packet.scheduled && (
              <div>{clock(packet.scheduled)} · Relay scheduled</div>
            )}
            <div>{packet.selection}</div>
            {packet.hops?.map(h=><div key={h.source}>{clock(h.at)} · {h.source} → {h.to} · {h.ms} ms · TX {h.tx} RX {h.rx} · {h.digest}</div>)}
            {packet.attempts.map((h) => (
              <div key={h.gateway}>
                {clock(h.at)} · {h.gateway} {h.status}{" "}
                {h.atRx && "at " + clock(h.atRx)}
              </div>
            ))}
            {Object.entries(packet.peers).map(([z, v]) => (
              <div key={z}>
                {z} ·{" "}
                {v.events.map((e) => clock(e.at) + " " + e.status).join(" → ")}{" "}
                {v.ms != null && " → " + clock(v.at) + " " + v.status}
              </div>
            ))}
          </details>
          <p>
            RX confirms a matching virtual radio frame. ACK means the peer
            accepted the signed update. Inbox means acceptance is pending.
          </p>
        </>
      ) : (
        <p>Waiting for a transmission…</p>
      )}
      {a && (
        <div>
          Latest archive attempt · {clock(a.at)} UTC ·{" "}
          {a.ok
            ? a.count +
              " readings via " +
              a.channel +
              " → " +
              a.gateway +
              " → " +
              a.dest +
              " · " +
              a.bytes +
              " bytes"
            : "Deferred"}{" "}
          · ticks {a.first}–{a.last}
        </div>
      )}
    </article>
  );
}
