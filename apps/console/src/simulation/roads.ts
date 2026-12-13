// Metric coordinates on the map's XZ plane. Shared OSM vertices form junctions.
// Routes are illustrative and bidirectional; there is no turn or one-way data in these tiles.
export type Point = [number, number];
export type Edge = {
  a: number;
  b: number;
  len: number;
  major: boolean;
  id: number;
};
export const distance = (a: Point, b: Point) =>
  Math.hypot(b[0] - a[0], b[1] - a[1]);
export const mix = (a: Point, b: Point, u: number): Point => [
  a[0] + (b[0] - a[0]) * u,
  a[1] + (b[1] - a[1]) * u,
];
export type Pose = { x: number; z: number; angle: number };
export function path(points: Point[]) {
  const meters = [0];
  for (let i = 1; i < points.length; i++)
    meters.push(meters[i - 1] + distance(points[i - 1], points[i]));
  const length = meters[meters.length - 1];
  function index(d: number) {
    let lo = 0,
      hi = points.length - 1;
    while (hi - lo > 1) {
      const k = (lo + hi) >> 1;
      if (meters[k] <= d) lo = k;
      else hi = k;
    }
    return lo;
  }
  function at(d: number, side = 0): Pose {
    d = Math.max(0, Math.min(length, d));
    const i = index(d),
      p = points[i],
      q = points[i + 1],
      angle = Math.atan2(q[0] - p[0], q[1] - p[1]);
    return {
      x: p[0] + (d - meters[i]) * Math.sin(angle) + side * Math.cos(angle),
      z: p[1] + (d - meters[i]) * Math.cos(angle) - side * Math.sin(angle),
      angle,
    };
  }
  return { points, length, at, index, meters };
}
export type Road = ReturnType<typeof path>;
export type Route = Road & { ids: number[]; edges: number[]; cost: number };
export function roads(features: any[]) {
  const coords: Point[] = [],
    nodes = new Map<string, number>(),
    adj: Edge[][] = [],
    edges: Edge[] = [];
  const lanes: { road: Road; major: boolean; seed: number }[] = [];
  function node(p: Point) {
    const key = Math.round(p[0] * 10) + "," + Math.round(p[1] * 10);
    const found = nodes.get(key);
    if (found !== undefined) return found;
    const n = coords.length;
    coords.push(p);
    nodes.set(key, n);
    adj.push([]);
    return n;
  }
  for (const [kind, ps, , seed] of features) {
    const major = kind === "major";
    if (!major && kind !== "road") continue;
    const points: Point[] = [ps[0]];
    for (let i = 1; i < ps.length; i++) {
      const a = ps[i - 1],
        b = ps[i],
        len = distance(a, b);
      if (len < 0.2) continue;
      points.push(b);
      const steps = Math.ceil(len / 18);
      let u = node(a);
      for (let j = 1; j <= steps; j++) {
        const v = node(mix(a, b, j / steps));
        if (u !== v && !adj[u].some((e) => e.b === v)) {
          const edge = {
            a: u,
            b: v,
            major,
            id: edges.length,
            len: distance(coords[u], coords[v]),
          };
          edges.push(edge);
          adj[u].push(edge);
          adj[v].push({ ...edge, a: v, b: u });
        }
        u = v;
      }
    }
    if (points.length > 1) lanes.push({ road: path(points), major, seed });
  }
  // Sweep each undirected road segment against the full rotated obstacle.
  // Padding covers lane offset, steering and the nose of the vehicle.
  function closures(hazards: Hazard[], pad = 9) {
    const closed = new Set<number>();
    for (const { p, flood } of hazards) {
      const c = Math.cos(p.angle),
        s = Math.sin(p.angle);
      const w = (flood ? 10 : 5.6) + pad,
        l = (flood ? 22 : 8.6) + pad;
      for (const e of edges) {
        if (closed.has(e.id)) continue;
        const [x, z] = coords[e.a],
          [u, v] = coords[e.b];
        if (Math.abs(x - p.x) > l + w + 18 || Math.abs(z - p.z) > l + w + 18)
          continue;
        const a = (x - p.x) * c - (z - p.z) * s,
          b = (x - p.x) * s + (z - p.z) * c;
        const dx = (u - x) * c - (v - z) * s,
          dz = (u - x) * s + (v - z) * c;
        if (
          Math.abs(a + dx / 2) > w + Math.abs(dx / 2) ||
          Math.abs(b + dz / 2) > l + Math.abs(dz / 2)
        )
          continue;
        if (Math.abs(a * dz - b * dx) <= w * Math.abs(dz) + l * Math.abs(dx))
          closed.add(e.id);
      }
    }
    return closed;
  }
  function bypass(
    route: Route,
    goal: number,
    fast: boolean,
    p: Pose,
    flood: boolean,
    after: number,
  ) {
    const closed = closures([{ p, flood }], 6);
    const k = route.edges.findIndex(
      (id, i) => route.meters[i + 1] > after && closed.has(id),
    );
    if (k < 1 || route.meters[k] < after + 3) return null;
    const alt = search(route.ids[k], goal, closed, fast).to(goal);
    return { k, alt, closed };
  }
  // Binary-heap Dijkstra. Closure costs are applied to the graph before search.
  function search(
    start: number,
    goal = -1,
    blocked: number | ReadonlySet<number> = -1,
    fast = true,
    traffic = false,
  ) {
    const costs = new Float64Array(coords.length).fill(Infinity),
      via = new Int32Array(coords.length).fill(-1),
      prev = new Int32Array(coords.length).fill(-1);
    costs[start] = 0;
    const heap = [[0, start]];
    while (heap.length) {
      const [cost, u] = heap[0],
        tail = heap.pop()!;
      if (heap.length) {
        let k = 0;
        while (2 * k + 1 < heap.length) {
          let j = 2 * k + 1;
          if (j + 1 < heap.length && heap[j + 1][0] < heap[j][0]) j++;
          if (heap[j][0] >= tail[0]) break;
          heap[k] = heap[j];
          k = j;
        }
        heap[k] = tail;
      }
      if (cost !== costs[u]) continue;
      if (u === goal) break;
      for (const e of adj[u]) {
        const congested =
          typeof blocked === "number" ? e.id === blocked : blocked.has(e.id);
        if (congested && !traffic) continue;
        const next =
          cost +
          (fast ? e.len / (e.major ? 12 : 8) + (congested ? 60 : 0) : e.len);
        if (next >= costs[e.b]) continue;
        costs[e.b] = next;
        prev[e.b] = u;
        via[e.b] = e.id;
        let k = heap.length;
        while (k > 0) {
          const parent = (k - 1) >> 1;
          if (heap[parent][0] <= next) break;
          heap[k] = heap[parent];
          k = parent;
        }
        heap[k] = [next, e.b];
      }
    }
    function to(v: number): Route | null {
      if (!Number.isFinite(costs[v]) || v === start) return null;
      const ids = [v],
        edgeIds: number[] = [];
      for (let n = v; n !== start; n = prev[n]) {
        edgeIds.push(via[n]);
        ids.push(prev[n]);
      }
      ids.reverse();
      edgeIds.reverse();
      return {
        ...path(ids.map((i) => coords[i])),
        ids,
        edges: edgeIds,
        cost: costs[v],
      };
    }
    return { costs, to };
  }
  const origin: Point = [0, 0];
  function trip(fast: boolean) {
    const starts = coords
      .map((p, i) => ({
        i,
        score:
          distance(p, origin) +
          (adj[i].some((e) => e.major) ? 0 : 130) +
          (adj[i].length >= 3 ? 0 : 50),
      }))
      .sort((a, b) => a.score - b.score);
    for (const { i } of starts.slice(0, 60)) {
      const initial = search(i, -1, -1, fast);
      const ends = coords
        .map((p, j) => ({
          j,
          score:
            Math.abs(initial.costs[j] - (fast ? 42 : 425)) +
            distance(p, origin) * (fast ? 0.02 : 0.2),
        }))
        .filter(
          (o) => Number.isFinite(o.score) && o.j !== i && adj[o.j].length >= 2,
        )
        .sort((a, b) => a.score - b.score);
      for (const { j } of ends.slice(0, 14)) {
        const base = initial.to(j)!;
        if (base.length < 200 || base.edges.length < 8) continue;
        const pickup = base.index(base.length * 0.18);
        for (const f of [0.48, 0.57, 0.38, 0.65]) {
          const ix = base.index(base.length * f);
          const from = Math.max(pickup + 1, base.index(base.meters[ix] - 90));
          if (from >= ix) continue;
          const alt = bypass(
            base,
            j,
            fast,
            base.at((base.meters[ix] + base.meters[ix + 1]) / 2),
            true,
            base.meters[pickup],
          )?.alt;
          if (alt && alt.length < base.length * 1.85)
            return { base, from, pickup, ix, goal: j };
        }
      }
    }
    return null;
  }
  return { lanes, coords, edges, adj, closures, bypass, search, trip };
}
export type Graph = ReturnType<typeof roads>;

export type Hazard = { p: Pose; flood: boolean };
