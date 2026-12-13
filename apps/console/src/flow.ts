import { Conditions, points, siteIds } from "./route";
export type Sample = {
  id: string;
  at: number;
  speed: number;
  closed: boolean;
  delay: number;
};
type Flow = {
  currentSpeed: number;
  confidence: number;
  roadClosure: boolean;
  currentTravelTime: number;
  freeFlowTravelTime: number;
  coordinates: { coordinate: { latitude: number; longitude: number }[] };
};
export function match(id: string, f: Flow): Sample | null {
  const [x, z] = points[siteIds[id]];
  if (
    ![
      f.currentSpeed,
      f.confidence,
      f.currentTravelTime,
      f.freeFlowTravelTime,
    ].every((v) => Number.isFinite(v) && v >= 0) ||
    f.confidence < 0.7 ||
    typeof f.roadClosure !== "boolean"
  )
    return null;
  const line = f.coordinates.coordinate.map((p) => [
    (p.longitude - 77.621) * 10849 - x,
    (12.931 - p.latitude) * 11132 - z,
  ]);
  // Reject the nearest reported road when it lies outside a 12 m corridor.
  const near = line.some(([a, b], i) => {
    if (!i) return false;
    const [u, v] = line[i - 1],
      dx = a - u,
      dz = b - v;
    const t = Math.max(
      0,
      Math.min(1, -(u * dx + v * dz) / (dx * dx + dz * dz || 1)),
    );
    return Math.hypot(u + t * dx, v + t * dz) <= 1.2;
  });
  return near
    ? {
        id,
        at: Date.now() / 1000,
        speed: f.currentSpeed,
        closed: f.roadClosure,
        delay: Math.max(0, f.currentTravelTime - f.freeFlowTravelTime),
      }
    : null;
}
export async function sample(key: string) {
  const readings = await Promise.all(
    ["A3", "C2", "B1"].map(async (id) => {
      const [x, z] = points[siteIds[id]];
      const query = new URLSearchParams({
        key,
        point: [12.931 - z / 11132, 77.621 + x / 10849].join(","),
      });
      try {
        const res = await fetch(
          "https://api.tomtom.com/traffic/services/4/flowSegmentData/absolute/18/json?" +
            query,
          { cache: "no-store", signal: AbortSignal.timeout(10000) },
        );
        if (res.ok) return match(id, (await res.json()).flowSegmentData);
      } catch {}
      return null;
    }),
  );
  return readings.filter((s): s is Sample => s !== null);
}
export function applyTraffic(c: Conditions, samples: Sample[], now: number) {
  const fresh = samples.filter((s) => now - s.at < 120);
  for (const s of fresh) {
    const node = siteIds[s.id];
    if (s.closed) {
      c.closed.add(node);
      c.reason += " · TomTom closure near " + s.id;
    } else c.delay[node] = Math.max(c.delay[node] || 0, s.delay);
  }
  return fresh;
}
