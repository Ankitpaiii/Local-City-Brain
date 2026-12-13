import type { Device, Zone } from "./client";
import data from "./koramangala.json" with { type: "json" };
export const points: Record<string, number[]> = data.nodes,
  siteIds: Record<string, string> = data.sites,
  start = data.start,
  end = data.end;
export const distance = (a: string, b: string) =>
  Math.hypot(points[a][0] - points[b][0], points[a][1] - points[b][1]);
const links = new Map<string, Map<string, number>>();
for (const [a, b, k] of data.links) {
  if (!links.has(a)) links.set(a, new Map());
  links.get(a)!.set(b, distance(a, b) * (k === "residential" ? 1.35 : 1));
}
export const duration = (a: string, b: string, c: Conditions) =>
  links.get(a)!.get(b)! + (c.delay[b] || 0);
export type Conditions = {
  closed: Set<string>;
  delay: Record<string, number>;
  reason: string;
  cloud: boolean;
};
export function conditions(
  devices: Device[],
  zones: Zone[],
  signal: boolean,
  block: boolean,
  now: number,
  lastClear: number,
): Conditions {
  const get = (id: string) => devices.find((d) => d.manifest.id === id);
  const a = get("A3"),
    f = get("A1"),
    c = get("C2"),
    t = get("B1");
  const z = zones.find((x) => x.zone === "S1");
  const good = (d?: Device) =>
    !!(
      !d?.transmission && d?.frame?.power &&
      d.frame.valid &&
      d.health !== "offline" &&
      now - d.at < 5
    );
  const cloud = !!(
    signal &&
    z?.wan &&
    !z.offline &&
    z.transport.live &&
    !z.radio.partition
  );
  const closed = new Set<string>(),
    delay: Record<string, number> = {};
  const flood = good(f) && !!f?.result.alert;
  const restricted = good(a) && (a?.result.value === 2 || a?.frame.blocked);
  const caution = good(a) && a?.result.value === 1;
  const recent = now - lastClear < 8;
  let reason = "";
  if (block || restricted || flood) {
    closed.add(siteIds.A3);
    reason = block
      ? "Drill obstruction"
      : restricted
        ? "A3 local restriction"
        : "A1 flood alarm";
  } else if (caution) {
    delay[siteIds.A3] = 24;
    reason = "A3 caution · slower crossing";
  } else if (good(a)) {
    reason = cloud
      ? "A3 reports clear"
      : "Cloud signal lost · A3 local reading clear";
  } else if (recent && good(f) && !f?.result.alert) {
    delay[siteIds.A3] = 3;
    reason = "A3 unavailable · recent clearance and no A1 alarm";
  } else {
    delay[siteIds.A3] = 45;
    reason = "No recent road clearance · inspection delay";
  }
  if (good(c) && c?.result.alert) {
    closed.add(siteIds.C2);
    reason += " · C2 structure alarm";
  }
  if (!good(c)) delay[siteIds.C2] = 12;
  if (good(t)) delay[siteIds.B1] = Math.min(40, (t?.frame.x || 0) / 3);
  return { closed, delay, reason, cloud };
}

export function plan(origin: string, c: Conditions) {
  const cost: Record<string, number> = { [origin]: 0 },
    prev: Record<string, string> = {},
    queue = new Set([origin]);
  while (queue.size) {
    let u = "";
    for (const id of queue) if (!u || cost[id] < cost[u]) u = id;
    if (u === end) {
      const path = [end];
      while (prev[path[0]]) path.unshift(prev[path[0]]);
      return { path, seconds: cost[end] };
    }
    queue.delete(u);
    for (const v of links.get(u)?.keys() || []) {
      if (c.closed.has(v)) continue;
      const t = cost[u] + duration(u, v, c);
      if (t < (cost[v] ?? Infinity)) {
        cost[v] = t;
        prev[v] = u;
        queue.add(v);
      }
    }
  }
  return { path: [], seconds: Infinity };
}
