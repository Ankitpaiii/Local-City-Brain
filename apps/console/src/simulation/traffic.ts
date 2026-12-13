import type { Graph, Edge, Pose, Hazard } from "./roads";

type Driver = {
  id: number;
  edge: Edge;
  d: number;
  speed: number;
  turn: number;
  wait: number;
  pose: Pose;
  old: Pose;
  history: number[];
  avoid: Set<number>;
  braking: boolean;
};

// Keep a car on connected directed edges. A blocked continuation makes the
// driver return to the last fork and avoid the blocked branch on the next pass.
export function trafficModel(g: Graph) {
  const drivers: Driver[] = [];
  let serial = 0;
  let closed = new Set<number>(),
    last = "",
    lastHeavy = false,
    center: Pose | undefined;
  const key = (e: Edge) => e.id * 2 + Number(e.a > e.b);
  function position(e: Edge, d: number): Pose {
    const [x, z] = g.coords[e.a],
      [u, v] = g.coords[e.b];
    const angle = Math.atan2(u - x, v - z),
      side = e.major ? 2.4 : 1.32;
    return {
      x: x + Math.sin(angle) * d + Math.cos(angle) * side,
      z: z + Math.cos(angle) * d - Math.sin(angle) * side,
      angle,
    };
  }
  const reverse = (e: Edge) => g.adj[e.b].find((a) => a.id === e.id)!;
  function update(dt: number, heavy: boolean, focus: Pose, hazards: Hazard[]) {
    const signature = hazards
      .map((h) => [h.p.x, h.p.z, h.p.angle, h.flood].join(","))
      .join("/");
    const changed = signature !== last;
    if (changed) {
      closed = g.closures(hazards, 9);
      last = signature;
      for (const car of drivers) car.avoid.clear();
    }
    const moved =
      !center || Math.hypot(center.x - focus.x, center.z - focus.z) > 190;
    if (changed || moved || lastHeavy !== heavy) {
      center = { ...focus };
      lastHeavy = heavy;
      const limit = heavy ? 470 : 275;
      // A freshly placed obstruction can cover a vehicle that was already
      // there. Reposition only such vehicles, and recycle distant traffic.
      const used = new Set<number>();
      for (let i = drivers.length - 1; i >= 0; i--) {
        const car = drivers[i];
        if (
          closed.has(car.edge.id) ||
          Math.hypot(car.pose.x - focus.x, car.pose.z - focus.z) > 720
        )
          drivers.splice(i, 1);
        else used.add(car.edge.id);
      }
      const hints = new Map<number, Edge>();
      for (const id of closed) {
        const edge = g.edges[id];
        for (const n of [edge.a, edge.b]) {
          for (let out of g.adj[n]) {
            if (closed.has(out.id)) continue;
            let length = out.len;
            while (length < 27) {
              const next = g.adj[out.b].find(
                (e) => e.id !== out.id && !closed.has(e.id),
              );
              if (!next) break;
              out = next;
              length += out.len;
            }
            hints.set(out.id, reverse(out));
          }
        }
      }
      const candidates = g.edges
        .filter((e) => !closed.has(e.id) && !used.has(e.id) && e.len > 4)
        .map((e) => {
          const [x, z] = g.coords[e.a];
          const dist = Math.hypot(x - focus.x, z - focus.z);
          const score =
            dist * (e.major ? 0.63 : 1) * (1 + ((e.id * 73) % 101) * 0.022) -
            (hints.has(e.id) ? 1500 : 0);
          return { e, score, dist };
        })
        .filter((a) => a.dist < 740)
        .sort((a, b) => a.score - b.score);
      const occupied = drivers.map((c) => c.pose);
      for (const { e } of candidates) {
        if (drivers.length >= limit && !hints.has(e.id)) break;
        const edge = hints.get(e.id) ?? (e.id % 3 ? e : reverse(e));
        const d = e.len * 0.35,
          p = position(edge, d);
        if (
          occupied.some(
            (q) => Math.hypot(q.x - p.x, q.z - p.z) < (heavy ? 10 : 16),
          )
        )
          continue;
        occupied.push(p);
        drivers.push({
          edge,
          d,
          id: serial++,
          speed: heavy ? 3 : 6,
          turn: 0,
          wait: 0,
          pose: p,
          old: p,
          history: [],
          avoid: new Set(),
          braking: false,
        });
      }
    }
    const ahead = new Map<number, number[]>();
    for (const car of drivers) {
      const k = key(car.edge);
      if (!ahead.has(k)) ahead.set(k, []);
      ahead.get(k)!.push(car.d);
    }
    for (const car of drivers) {
      const e = car.edge,
        remaining = e.len - car.d;
      const forward = g.adj[e.b].filter((a) => a.id !== e.id);
      const clear = forward.filter(
        (a) => !closed.has(a.id) && !car.avoid.has(a.id),
      );
      const returning = car.avoid.size > 0;
      const back = car.history.at(-1);
      const branch = clear.filter((a) => a.id !== back);
      const escape = returning && branch.length > 0;
      const blocked = forward.some((a) => closed.has(a.id));
      const canTurn =
        (blocked && !returning && car.history.length > 0) || !clear.length;
      const next = canTurn
        ? reverse(e)
        : escape
          ? branch[0]
          : (clear.find((a) => a.id === back) ??
            clear[(car.id + e.id) % clear.length]);
      const gap = 10 + (car.id % 8 === 0 ? 3 : 0);
      let free = Infinity;
      for (const x of ahead.get(key(e)) ?? [])
        if (x > car.d) free = Math.min(free, x - car.d - gap);
      if (!canTurn)
        for (const x of ahead.get(key(next)) ?? [])
          free = Math.min(free, remaining + x - gap);
      const target = Math.min(
        heavy ? 5 : e.major ? 11 : 8,
        Math.sqrt(
          8 * Math.max(0, Math.min(free, canTurn ? remaining : Infinity)),
        ),
      );
      car.braking = target < car.speed || car.turn > 0 || car.wait > 0;
      car.speed = Math.max(
        0,
        Math.min(car.speed + dt * 3, Math.max(car.speed - dt * 5, target)),
      );
      if (!car.turn)
        car.d = Math.min(
          e.len,
          car.d + Math.min(Math.max(0, free), car.speed * dt),
        );
      if (car.d >= e.len && !car.turn) {
        if (canTurn) {
          car.speed = 0;
          car.wait += dt;
          if (car.wait < 0.65) continue;
          // Wait if the opposing lane is occupied, or this is an isolated stub.
          if (
            (car.avoid.has(e.id) && !clear.length) ||
            (ahead.get(key(next)) ?? []).some((x) => x < gap)
          )
            continue;
          car.turn = 1.9;
          car.old = position(e, e.len);
          if (blocked || returning) car.avoid.add(e.id);
        } else if (escape) {
          car.history = [];
          car.avoid.clear();
        } else if (returning && next.id === back) {
          car.history.pop();
          car.avoid.add(e.id);
        } else {
          car.history.push(e.id);
          if (car.history.length > 80) car.history.shift();
        }
        car.edge = next;
        car.d = 0;
        car.wait = 0;
      }
      const p = position(car.edge, car.d);
      if (car.turn) {
        car.speed = 0;
        car.turn = Math.max(0, car.turn - dt);
        const u = (1 - car.turn / 1.9) * Math.PI,
          r = car.edge.major ? 2.4 : 1.32,
          a = car.old.angle;
        p.angle = a - u;
        p.x = car.old.x + r * (Math.cos(a - u) - Math.cos(a));
        p.z = car.old.z - r * (Math.sin(a - u) - Math.sin(a));
      } else {
        // Ease heading and lane offset through ordinary bends.
        const f = 1 - Math.exp(-dt * 13),
          diff = p.angle - car.pose.angle;
        p.angle =
          car.pose.angle + Math.atan2(Math.sin(diff), Math.cos(diff)) * f;
        p.x = car.pose.x + f * (p.x - car.pose.x);
        p.z = car.pose.z + f * (p.z - car.pose.z);
      }
      car.pose = p;
    }
    return drivers;
  }
  return { update, blocked: (e: number) => closed.has(e) };
}
