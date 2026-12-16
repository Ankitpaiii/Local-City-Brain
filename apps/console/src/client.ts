/// <reference types="vite/client" />
import { useEffect, useState } from "react";
export const publicDemo = import.meta.env.MODE === "share";
export type Fields = Record<string, string | number | boolean | null>;
export type Link = {
  source: string;
  target: string;
  relation: string;
  condition: string;
  hard: boolean;
  fresh: boolean;
  age: number | null;
  ttl: number;
  observed: Fields;
  owner: string;
  version: number;
  provenance: string;
  confidence: number;
};
export type Option = {
  name: string;
  reason: string;
  eligible: boolean;
  score: number | null;
  model: null | {
    path: number[][];
    severity: number;
    energy: number;
    switches: number;
    delay: number | null;
  };
};
export type Plan = {
  cascade?:{prediction?:{state:string;decision:string;score?:number;threshold?:number;horizon?:number;fresh?:number;upstream?:number};paths:{path:string[],condition:string,relation:string}[],eta:number|null,cause:string|null,window:number,faults:string[],mode:string,reason:string}
  trace: string;
  version: number;
  policy: number;
  ms: number;
  selected: string;
  options: Option[];
  causes: string[];
  affected: string[];
  unknown: string[];
  confidence: number;
  facts: Fields;
};
import type { Route } from "./journey";
export type Device = {
  route?: Route;
  muteUntil?:number;
  transmission?:string;
  remaining?:number;
  recovered?:boolean;
  analog?:number|null;
  brain?:{
    phase:string;reason:string;active:string|null;resource:string;gateway:string;
    rank:string[];unavailable:string[];rejected?:string[];suggested:string|null;
    checks:number;mode:string;service:boolean;risk:string|null;causes:string[];
    history:{tick:number;phase:string;reason:string;channel:string}[];
    stats:Record<string,{ok:number;fail:number}>
  };
  benchmark?:{tick:number;duration:number;injected:number;fault:string;results:Record<string,{availability:number;first:number|null;down:number}>};
  manifest: {
    id: string;
    kind: number;
    zone: string;
    name: string;
    metric: string;
    unit: string;
    location: string;
    owner: string;
    firmware: string;
    target: string;
    faults: string[];
    action: string;
    output: string;
  };
  frame: Record<string, number>;
  ms: number;
  at: number;
  policy: Record<string, number>;
  revision: number;
  history: number[];
  health: string;
  faults: string[];
  inputs: Fields;
  outputs: Fields;
  result: {
    value: number;
    mode: string;
    reason: string;
    permit: number;
    alert: number;
  };
  feedback: number;
  verified: boolean;
  trace: string;
  links: Link[];
  plan?: Plan;
  incidents: Fields[];
  seq: number;
};
export type Entry = {
  id: number;
  device: string;
  ts: number;
  tick: number;
  type: string;
  data: any;
};
export type Zone = {
  routes?: { home:string; failed:boolean; injected:boolean };
  epoch: string;
  zone: string;
  tick: number;
  paused: boolean;
  wan: boolean;
  watchdog: boolean;
  version: number;
  database: string;
  devices: Record<string, Device>;
  peers: Record<string, Fields>;
  events: Entry[];
  graph: Link[];
  transport: {
    chips?:Record<string,{ok:boolean,trace:string,ms:number,tx:number,rx:number,frame:string,board:string}>
    live: boolean;
    queued: number;
    sent: number;
    acks: number;
    retries: number;
    dropped: number;
    last?: { time: number; dest: string; id: string; origin: string };
  };
  radio: {
    loss: number;
    latency: number;
    partition: boolean;
    duplicate: boolean;
    queue: number;
    bandwidth: number;
  };
  metrics: Fields;
  recovery: number;
  actions: number;
  missed: number;
  duplicates: number;
  blocked: number;
  deliveries: number[];
  demo: boolean;
  offline?: boolean;
};
export const ids = publicDemo ? ["S1","S2","S3"] : ["S1","S2","S3","S4"],
  names = ["Water & Roads", "Energy & Environment", "Urban Operations","Home monitoring"];
const first = Number(location.port) - ((Number(location.port) - 1) % 100);
export const endpoint = (z: string) =>
  publicDemo ? location.origin + "/view/" + z :
  "http://127.0.0.1:" + (first + ids.indexOf(z)) + "/api/v1";
const demoTokens = new Map<string,string>();
export const localDemo = (z: string) => demoTokens.has(z);
const demoSockets = new Map<string,WebSocket>();
export function changeDemoRole(z: string, next: string) {
  const socket = demoSockets.get(z);
  if (socket?.readyState === WebSocket.OPEN) socket.send(next);
}
const roleKey = (z:string) => "civic.demoRole." + z;
export const role = (z: string) => localDemo(z) ? sessionStorage.getItem(roleKey(z)) || "operator" :
  sessionStorage.getItem(z + "role") || "Guest";
export function logout(z: string) {
  sessionStorage.removeItem(z);
  sessionStorage.removeItem(z + "role");
}
export async function api<T = any>(
  z: string,
  path: string,
  data?: unknown,
): Promise<T> {
  if (publicDemo) throw Error("Read-only public demo");
  const res = await fetch(endpoint(z) + path, {
    method: data === undefined ? "GET" : "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + (demoTokens.get(z) || sessionStorage.getItem(z) || ""),
    },
    body: JSON.stringify(data),
  });
  const x = await res.json();
  if (res.status === 401) logout(z);
  if (!res.ok)
    throw new Error(
      z +
        " · " +
        (typeof x.detail === "string" ? x.detail : "Check input values"),
    );
  if (path === "/login") {
    sessionStorage.setItem(z, x.token);
    sessionStorage.setItem(z + "role", x.role);
  }
  return x;
}
export function useCity() {
  const [city, set] = useState<Record<string, Zone>>({});
  useEffect(() => {
    let alive = true;
    const sockets = new Set<WebSocket>();
    function connect(z: string) {
      if (!alive) return;
      let seq = 0;
      const url = new URL(endpoint(z).replace("http", "ws") + "/stream");
      const saved = sessionStorage.getItem(roleKey(z));
      if (saved && !publicDemo) url.searchParams.set("demoRole",saved);
      const ws = new WebSocket(url);
      sockets.add(ws);
      ws.onmessage = (e) => {
        if (!alive) return;
        const m = JSON.parse(e.data);
        if (m.demoToken && m.demoRole) {
          demoSockets.set(z,ws);
          demoTokens.set(z,m.demoToken);
          sessionStorage.setItem(roleKey(z),m.demoRole);
        }
        if (m.type === "demoRole") {
          set(v=>({...v}));
          return;
        }
        if (m.seq !== seq++) {
          ws.close();
          return;
        }
        set((v) => ({
          ...v,
          [z]: m.type === "snapshot" ? m.data : { ...v[z], ...m.data },
        }));
      };
      ws.onclose = () => {
        sockets.delete(ws);
        if (alive) {
          demoSockets.delete(z);
          demoTokens.delete(z);
          logout(z);
          set((v) => (v[z] ? { ...v, [z]: { ...v[z], offline: true } } : v));
          setTimeout(() => connect(z), 2400);
        }
      };
    }
    ids.forEach(connect);
    return () => {
      alive = false;
      demoSockets.clear();
      demoTokens.clear();
      sockets.forEach((w) => w.close());
    };
  }, []);
  return city;
}
