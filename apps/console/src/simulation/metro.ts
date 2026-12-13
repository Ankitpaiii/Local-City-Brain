import * as T from "three";
import network from "./metro.json" with { type: "json" };
export const colors: Record<string, string> = {
  Purple: "#bc86ff",
  Green: "#55e483",
  Yellow: "#ffce31",
  Pink: "#ff75b3",
};
export type XY = [number, number];
type Stop = {
  name: string;
  index: number;
  m: number;
  arrival: number;
  key: string;
  point: XY;
};
const dwell = 18,
  acceleration = 1.05,
  cruise = 18,
  headway = 100;
export const short = (s: string) =>
  s.includes("Majestic")
    ? "Majestic"
    : s
        .replace("Rashtreeya Vidyalaya Road", "RV Road")
        .replace("Mahatma Gandhi Road", "MG Road")
        .replace("Delta Electronics ", "")
        .replace("Infosys Foundation ", "")
        .split(" (")[0];
function leg(length: number) {
  const speed = Math.min(cruise, Math.sqrt(acceleration * length));
  const ramp = speed / acceleration,
    duration = length / speed + ramp;
  return {
    duration,
    at: (seconds: number) =>
      seconds <= ramp
        ? (acceleration * seconds * seconds) / 2
        : seconds >= duration - ramp
          ? length - (acceleration * (duration - seconds) ** 2) / 2
          : speed * (seconds - ramp / 2),
  };
}
function compile(l: (typeof network)[number], id: number) {
  const points = l.points as XY[],
    meters = [0];
  for (let i = 1; i < points.length; i++)
    meters.push(
      meters[i - 1] +
        Math.hypot(
          (points[i][0] - points[i - 1][0]) * 108500,
          (points[i][1] - points[i - 1][1]) * 111200,
        ),
    );
  const stops: Stop[] = [],
    legs: ReturnType<typeof leg>[] = [];
  for (const [index, name] of l.stops as [number, string][]) {
    const m = meters[index],
      last = stops.at(-1);
    if (last) legs.push(leg(m - last.m));
    stops.push({
      index,
      name,
      m,
      key: l.name + stops.length,
      point: points[index],
      arrival: last ? last.arrival + dwell + legs.at(-1)!.duration : 0,
    });
  }
  const duration = stops.at(-1)!.arrival + dwell;
  function train(t: number) {
    if (t < 0 || t > duration) return null;
    let lo = 0,
      hi = stops.length;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (stops[mid].arrival <= t) lo = mid;
      else hi = mid;
    }
    const station = stops[lo],
      run = t - station.arrival - dwell;
    return run <= 0 || lo === stops.length - 1
      ? { m: station.m, station, stopped: true }
      : {
          m: station.m + legs[lo].at(run),
          station: stops[lo + 1],
          stopped: false,
        };
  }
  const anchor = stops[[18, 16, 4, 4][id]].arrival;
  function each(time: number, fn: (m: number, dir: number) => void) {
    for (const dir of [1, -1]) {
      const shift = dir === 1 ? anchor - 6 : duration - anchor + 24;
      const phase = (time + shift) % headway;
      for (let t = phase; t <= duration; t += headway) {
        const state = train(dir === 1 ? t : duration - t);
        if (state) fn(state.m, dir);
      }
    }
  }
  function next(stop: Stop, time: number, dir: number) {
    const dt =
      dir === 1
        ? stop.arrival - (anchor - 6)
        : duration - stop.arrival - dwell - (duration - anchor + 24);
    const eta = (((dt - time) % headway) + headway) % headway;
    return eta === 0 || eta >= headway - dwell
      ? "At platform"
      : Math.ceil(eta) + " s";
  }
  return {
    id,
    name: l.name,
    color: colors[l.name],
    points,
    meters,
    stops,
    train,
    duration,
    each,
    next,
    tunnels: new Set(l.tunnels),
  };
}
export const lines = network.map(compile);
export function nearest(lon: number, lat: number) {
  let min = Infinity,
    result = [0, 0];
  for (const line of lines)
    line.stops.forEach(({ point: [x, y] }, j) => {
      const d = Math.hypot((lon - x) * 108500, (lat - y) * 111200);
      if (d < min) {
        result = [line.id, j];
        min = d;
      }
    });
  return result;
}
type Project = (p: number[]) => number[];
type Pose = { x: number; z: number; angle: number };
function track(l: (typeof lines)[number], xy: Project) {
  const ps = l.points.map(xy),
    ms = l.meters;
  function pose(m: number, offset = 0): Pose {
    let lo = 0,
      hi = ms.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (ms[mid] <= m) lo = mid;
      else hi = mid;
    }
    const [x, z] = ps[lo],
      dx = ps[hi][0] - x,
      dz = ps[hi][1] - z,
      len = ms[hi] - ms[lo];
    return {
      x: x + ((m - ms[lo]) * dx + offset * dz) / len,
      z: z + ((m - ms[lo]) * dz - offset * dx) / len,
      angle: Math.atan2(dx, dz),
    };
  }
  return { ps, pose };
}
// Batch the viaduct, platforms and train details into shared GPU buffers.
function batch(scene: T.Scene, size: number, dynamic = false, unlit = false) {
  const mesh = new T.InstancedMesh(
    new T.BoxGeometry(),
    unlit ? new T.MeshBasicMaterial() : new T.MeshLambertMaterial(),
    size,
  );
  const obj = new T.Object3D(),
    color = new T.Color();
  mesh.count = 0;
  mesh.frustumCulled = false;
  scene.add(mesh);
  if (dynamic) mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  function box(
    p: Pose,
    h: number,
    w: number,
    y: number,
    len: number,
    c: string,
    lateral = 0,
    along = 0,
  ) {
    const i = mesh.count++,
      a = Math.sin(p.angle),
      b = Math.cos(p.angle);
    if (i >= size) throw Error("Metro geometry capacity exceeded");
    obj.position.set(
      p.x + lateral * b + along * a,
      h,
      p.z - lateral * a + along * b,
    );
    obj.rotation.y = p.angle;
    obj.scale.set(w, y, len);
    obj.updateMatrix();
    mesh.setMatrixAt(i, obj.matrix);
    mesh.setColorAt(i, color.set(c));
  }
  function update() {
    for (const [buf, stride] of [
      [mesh.instanceMatrix, 16],
      [mesh.instanceColor, 3],
    ] as const) {
      if (!buf) continue;
      buf.clearUpdateRanges();
      if (mesh.count) buf.addUpdateRange(0, mesh.count * stride);
      buf.needsUpdate = true;
    }
  }
  return {
    box,
    update,
    clear: () => {
      mesh.count = 0;
    },
  };
}
export function metroScene(
  scene: T.Scene,
  xy: Project,
  overview: boolean,
  focus: number,
  reach: number,
) {
  const tracks = lines.map((l) => ({ ...track(l, xy), l }));
  const fixed = batch(scene, overview ? 4200 : 5800, false, overview);
  const moving = batch(scene, overview ? 1600 : 4800, true, overview);
  const { box } = fixed;
  const markers: { point: T.Vector3; line: number; stop: number }[] = [];
  for (const { l, ps, pose } of tracks) {
    const color = l.color;
    for (let i = 1; i < ps.length; i++) {
      const start = l.meters[i - 1],
        len = l.meters[i] - start,
        p = pose(start + len / 2);
      if (!overview && Math.hypot(p.x, p.z) > reach + len / 2) continue;
      if (overview) {
        box(p, 10, 440, 14, len + 245, "#0c1720");
        box(p, 26, focus === l.id ? 340 : 270, 14, len + 160, color);
      } else {
        const underground = l.tunnels.has(i - 1);
        box(p, 12, 10, 1.6, len + 1.2, underground ? "#293642" : "#778b92");
        for (const side of [-1, 1]) {
          box(p, 13, 0.85, 1, len + 0.5, color, side * 4.7);
          for (const r of [-0.78, 0.78])
            box(p, 12.98, 0.18, 0.28, len + 0.3, "#e2e7e9", side * 2.25 + r);
        }
        if (!underground)
          for (let m = Math.ceil(start / 28) * 28; m < start + len; m += 28) {
            const pillar = pose(m);
            box(pillar, 5.3, 2.2, 12, 2.2, "#b1bdba");
            box(pillar, 10, 7.6, 2.2, 2.8, "#95a3aa");
          }
      }
    }
    l.stops.forEach((s, j) => {
      const p = pose(s.m);
      if (!overview && Math.hypot(p.x, p.z) > reach) return;
      markers.push({
        point: new T.Vector3(p.x, overview ? 80 : 23, p.z),
        line: l.id,
        stop: j,
      });
      if (overview) {
        box(p, 43, 400, 20, 400, "#0b1c25");
        box(p, 61, 236, 22, 236, "#ffffff");
        return;
      }
      // Side platforms leave the through tracks visible from above.
      box(p, 9, 24, 5, 132, "#536975");
      for (const side of [-1, 1]) {
        box(p, 13, 7.4, 2.6, 130, "#d3d9d6", side * 8);
        box(p, 14.4, 0.36, 0.12, 130, "#ffd468", side * 4.75);
        box(p, 18.8, 8, 0.6, 129, "#dee6e6", side * 8.5);
        box(p, 18, 1, 1.4, 130, color, side * 12);
        box(p, 16.2, 0.4, 2.9, 128, "#275066", side * 11.5);
        for (let z = -60; z <= 60; z += 10) {
          box(p, 16.4, 0.45, 5, 0.5, "#65818d", side * 6.5, z);
          box(p, 19.28, 6, 0.35, 8.6, "#7896a5", side * 8.5, z);
        }
        for (let z = -48; z <= 48; z += 24)
          box(p, 5, 2.3, 10, 3, "#a4b4ba", side * 8, z);
      }
    });
  }
  fixed.update();
  function update(time: number) {
    moving.clear();
    for (const { l, pose } of tracks)
      l.each(time, (m, dir) => {
        const center = pose(m);
        if (!overview && Math.hypot(center.x, center.z) > reach + 80) return;
        if (overview) {
          if (focus !== -1 && focus !== l.id) return;
          moving.box(center, 100, 200, 50, 360, "#06121c");
          moving.box(center, 135, 128, 25, 254, "#f4fcff");
          moving.box(center, 150, 90, 24, 80, l.color, 0, dir * 93);
          return;
        }
        for (let car = 0; car < 6; car++) {
          const pos = pose(m + dir * (2.5 - car) * 20, dir * 2.25);
          const b = moving.box;
          b(pos, 14.96, 3.16, 3.25, 19.6, "#f5f7ee");
          b(pos, 15.38, 3.24, 1.16, 19.65, "#102d41");
          b(pos, 14.5, 3.26, 0.52, 19.68, l.color);
          b(pos, 16.64, 2.4, 0.24, 15, l.color);
          for (const z of [-6, -2, 2, 6])
            b(pos, 15, 3.28, 2.35, 1.25, "#c6d4d7", 0, z);
          if (car === 0 || car === 5) {
            const end = dir * (car === 0 ? 1 : -1);
            b(pos, 15, 3.25, 3.12, 1.6, l.color, 0, end * 9.25);
            b(pos, 15.54, 2.92, 1.64, 0.4, "#10212e", 0, end * 10);
            for (const side of [-1, 1])
              b(
                pos,
                14.38,
                0.54,
                0.3,
                0.2,
                car === 0 ? "#ffffdf" : "#ff593b",
                side,
                end * 10.13,
              );
          }
        }
      });
    moving.update();
  }
  return {
    update,
    markers,
    angle: (line: number, j: number) =>
      tracks[line].pose(lines[line].stops[j].m).angle,
  };
}
