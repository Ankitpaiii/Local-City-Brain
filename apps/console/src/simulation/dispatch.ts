import type { Graph, Route, Pose } from "./roads";

export type Barrier = "auto" | "clear" | "flood" | "debris" | "waste" | "queue";
export type Options = {
  key: string;
  night: boolean;
  barrier: Barrier;
  position: number;
  fast: boolean;
  revision: number;
};
export function dispatch(graph: Graph, fast: boolean) {
  const spec = graph.trip(fast);
  if (!spec) return null;
  const { base, goal, pickup, ix } = spec;
  const patient = base.meters[pickup],
    hospital = base.at(base.length);
  let route = base,
    d = 0,
    picked = false,
    pause = 0,
    waiting = 0,
    green = 0,
    travelled = 0,
    rerouted = false;
  let obstacle: Pose | undefined,
    blocked = -1,
    at = Infinity,
    checked = false,
    noPath = false,
    actual: Barrier = "clear";
  let signal = Math.max(base.length * 0.77, base.meters[ix] + 42);
  signal = Math.min(base.length - 22, signal);
  let last = "",
    report = "",
    previous: Route | undefined;
  let stopAt = Infinity,
    alternate: Route | null = null,
    brake = 0,
    turn = 0,
    speed = 0;
  let turnStart: Pose | undefined;
  function place(type: Barrier, fraction: number) {
    actual = type === "auto" ? "flood" : type;
    checked = false;
    noPath = false;
    report = "";
    brake = 0;
    stopAt = Infinity;
    alternate = null;
    obstacle = undefined;
    blocked = -1;
    at = Infinity;
    if (actual === "clear") return;
    const target =
      type === "auto" && route === base && d < patient
        ? ix
        : route.index(route.length * fraction);
    const after = picked ? d : Math.max(patient, d);
    const candidates = route.edges
      .map((_, i) => i)
      .filter((i) => route.meters[i] > after + 12)
      .sort((a, b) => Math.abs(a - target) - Math.abs(b - target));
    let fallback:
      { at: number; p: Pose; edge: number; stop: number } | undefined;
    for (const chosen of candidates) {
      const m = (route.meters[chosen] + route.meters[chosen + 1]) / 2;
      const p = route.at(m);
      if (actual === "queue") {
        signal = m;
        green = waiting = 0;
        checked = true;
        report = "Priority requested";
      } else {
        const plan = graph.bypass(
          route,
          goal,
          fast,
          p,
          actual === "flood",
          after,
        );
        if (!plan) continue;
        stopAt = route.meters[plan.k];
        alternate = plan.alt;
        if (!alternate) {
          fallback ??= { at: m, p, edge: route.edges[chosen], stop: stopAt };
          continue;
        }
      }
      blocked = route.edges[chosen];
      at = m;
      obstacle = p;
      return;
    }
    if (fallback) {
      stopAt = fallback.stop;
      obstacle = fallback.p;
      blocked = fallback.edge;
      at = fallback.at;
      return;
    }
    report = "Too close to destination to place obstacle";
    stopAt = Infinity;
  }
  function step(dt: number, type: Barrier, fraction: number) {
    const key = type + ":" + fraction;
    if (last !== key) {
      last = key;
      place(type, fraction);
    }
    const arrived = d >= route.length;
    if (!picked && d >= patient) {
      pause += dt;
      if (pause >= 3) picked = true;
    }
    if (!checked && obstacle && picked && d >= stopAt) {
      brake += dt;
      if (brake >= 0.8) {
        checked = true;
        if (alternate) {
          turnStart = route.at(d - 0.001, -0.65);
          travelled += d;
          previous = route;
          route = alternate;
          d = 0;
          rerouted = true;
          turn = 1.7;
          green = waiting = 0;
          signal = Math.max(
            0,
            Math.min(route.length - 18, route.length * 0.74),
          );
          report =
            "Detour chosen · " +
            Math.round(travelled + route.length) +
            " m total";
          stopAt = Infinity;
        } else {
          noPath = true;
          report = "Road closed · clear obstacle to continue";
        }
      }
    }
    const stopped = !picked && d >= patient;
    const active =
      picked && !noPath && !turn && stopAt === Infinity && d >= signal - 55;
    if (active && !green) {
      waiting += dt;
      if (waiting >= 2.4) green = 0.001;
    }
    if (green) green += dt;
    if (turn) turn = Math.max(0, turn - dt);
    if (!stopped && !arrived && !noPath && !turn) {
      const limit = !picked
        ? patient
        : stopAt < Infinity
          ? stopAt
          : green
            ? route.length
            : Math.max(d, signal - 18);
      speed = Math.min(
        speed + dt * 5,
        green ? 12 : 14,
        Math.sqrt(Math.max(0, 10 * (limit - d))),
      );
      d = Math.min(limit, route.length, d + dt * speed);
      if (d >= limit) speed = 0;
    }
    const van = route.at(d, -0.65);
    if (turn && turnStart) {
      const u = 1 - turn / 1.7,
        f = u * u * (3 - 2 * u);
      const angle = van.angle - turnStart.angle;
      van.angle =
        turnStart.angle + Math.atan2(Math.sin(angle), Math.cos(angle)) * f;
      van.x = turnStart.x * (1 - f) + van.x * f;
      van.z = turnStart.z * (1 - f) + van.z * f;
    } else if (d === stopAt) Object.assign(van, route.at(d - 0.001, -0.65));
    const stage = arrived
      ? "Arrived at hospital"
      : noPath
        ? report
        : turn
          ? "Turning onto detour"
          : d === stopAt
            ? "Obstacle detected · stopped"
            : stopped
              ? "Picking up patient"
              : !picked
                ? "Driving to pickup"
                : active && !green
                  ? "Queue detected · requesting green"
                  : green && d < signal + 24
                    ? "Green corridor · vehicles clearing"
                    : rerouted
                      ? "Following detour"
                      : obstacle && !checked
                        ? "Approaching obstruction"
                        : "Transporting patient";
    return {
      route,
      previous,
      obstacle,
      actual,
      blocked,
      report,
      stage,
      green,
      waiting,
      signal,
      d,
      picked,
      patient: base.at(patient),
      hospital,
      van,
      remaining: Math.max(0, route.length - d),
      total: travelled + route.length,
      arrived,
      rerouted,
      noPath,
      pause,
    };
  }
  return { base, step };
}
