import { trafficModel } from "./traffic";
import type { Hazard, Route } from "./roads";
import * as T from "three";
import { type Graph, type Pose, type Road } from "./roads";

// Pack all vehicle parts of each material into a single instanced draw.
export function batch(
  parent: T.Object3D,
  geometry: T.BufferGeometry,
  capacity: number,
  unlit = false,
  opacity = 1,
) {
  const mat = unlit ? new T.MeshBasicMaterial() : new T.MeshLambertMaterial();
  if (opacity < 1) {
    mat.transparent = true;
    mat.opacity = opacity;
    mat.depthWrite = false;
  }
  const mesh = new T.InstancedMesh(geometry, mat, capacity);
  const m = new T.Object3D(),
    colors = new Map<string, T.Color>();
  parent.add(mesh);
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  function put(
    p: Pose,
    y: number,
    w: number,
    h: number,
    l: number,
    tint: string,
    x = 0,
    z = 0,
    yaw = 0,
  ) {
    if (mesh.count >= capacity) return;
    const a = Math.cos(p.angle),
      b = Math.sin(p.angle);
    m.position.set(p.x + a * x + b * z, y, p.z - b * x + a * z);
    m.scale.set(w, h, l);
    m.rotation.y = p.angle + yaw;
    m.updateMatrix();
    if (!colors.has(tint)) colors.set(tint, new T.Color(tint));
    mesh.setMatrixAt(mesh.count, m.matrix);
    mesh.setColorAt(mesh.count++, colors.get(tint)!);
  }
  function finish() {
    for (const buffer of [mesh.instanceMatrix, mesh.instanceColor]) {
      if (!buffer || !mesh.count) continue;
      buffer.clearUpdateRanges();
      buffer.addUpdateRange(0, mesh.count * buffer.itemSize);
      buffer.needsUpdate = true;
    }
  }
  return { mesh, put, finish, reset: () => (mesh.count = 0) };
}
export const pose = (x: number, z: number, angle = 0): Pose => ({
  x,
  z,
  angle,
});
export function vehicles(scene: T.Scene, graph: Graph, close: boolean) {
  const body = batch(scene, new T.BoxGeometry(), 11500);
  const lights = batch(scene, new T.BoxGeometry(), 2900, true);
  const rubber = batch(
    scene,
    new T.CylinderGeometry(0.5, 0.5, 1, 10).rotateZ(Math.PI / 2),
    2800,
  );
  const paint = [
    "#ffffff",
    "#1979e6",
    "#ee4e39",
    "#ffbe25",
    "#c7d3da",
    "#22a49c",
    "#fbfcff",
    "#464b67",
  ];
  const box = body.put,
    flash = lights.put;
  let count = 0;
  function vehicle(
    p: Pose,
    seed: number,
    t: number,
    night: boolean,
    emergency = false,
    compact = false,
    braking = false,
  ) {
    count++;
    const bus = !emergency && !compact && seed % 8 === 0,
      bike = !emergency && !bus && seed % 5 === 1;
    const tint = emergency
      ? "#ffffff"
      : bus
        ? seed % 16
          ? "#188cd1"
          : "#38a476"
        : paint[seed % paint.length];
    const w = emergency ? 2.95 : bus ? 2.8 : bike ? 0.94 : 2.24;
    const l = emergency ? 6.5 : bus ? 10.8 : bike ? 2.6 : 4.9;
    const near = emergency || Math.hypot(p.x, p.z) < (close ? 260 : 480);
    if (bike) {
      box(p, 1, 0.76, 0.62, 2.1, tint);
      box(p, 1.66, 0.76, 1, 0.68, paint[(seed + 1) % paint.length]);
      box(p, 2.34, 0.59, 0.55, 0.59, "#132333");
      box(p, 1.52, 1.14, 0.13, 0.2, "#263138", 0, 0.85);
      for (const s of [-1, 1])
        rubber.put(p, 0.69, 0.3, 0.88, 0.88, "#141b21", 0, s * 0.9);
    } else {
      const tall = bus || emergency;
      box(p, 1.15, w, 1.24, l, tint);
      box(
        p,
        tall ? 2.37 : 2.01,
        w * 0.94,
        tall ? 1.28 : 0.82,
        l * (tall ? 0.98 : 0.66),
        "#203848",
        0,
        tall ? 0 : -0.17,
      );
      box(
        p,
        tall ? 3.1 : 2.47,
        w * 0.91,
        0.24,
        l * (tall ? 0.98 : 0.53),
        tint,
        0,
        tall ? 0 : -0.24,
      );
      if (near) {
        for (const side of [-1, 1]) {
          for (const end of [-1, 1])
            rubber.put(
              p,
              0.79,
              0.43,
              tall ? 1.14 : 0.91,
              tall ? 1.14 : 0.91,
              "#151c25",
              side * w * 0.45,
              end * l * 0.31,
            );
        }
        box(p, 1.26, w * 0.51, 0.4, 0.14, "#263441", 0, l * 0.5);
        if (bus) {
          for (let j = -4; j <= 4; j += 1.6)
            box(p, 2.35, w * 0.97, 1.32, 0.14, tint, 0, j);
          box(p, 3.37, 1.67, 0.32, 3.7, "#e7e9e5", 0, -1);
          box(p, 1.47, w + 0.05, 0.34, l * 0.98, "#fff1bc");
        } else if (!emergency) box(p, 2, w * 0.97, 0.78, 0.16, tint, 0, -0.28);
      }
      if (emergency) {
        box(p, 2.25, 3, 2.05, 4.1, "#ffffff", 0, -1.08);
        box(p, 1.55, 3.05, 0.49, l, "#df2332");
        for (const s of [-1, 1]) {
          flash(p, 2.45, 0.05, 0.35, 1.45, "#e31d35", 1.516 * s, -1.1);
          flash(p, 2.45, 0.06, 1.38, 0.35, "#e31d35", 1.516 * s, -1.1);
          flash(
            p,
            3.52,
            1.12,
            0.47,
            0.65,
            Math.floor(t * 5) % 2 === (s > 0 ? 1 : 0)
              ? s > 0
                ? "#005bff"
                : "#ff102b"
              : "#fafafa",
            s * 0.6,
            1.65,
          );
        }
        flash(p, 3.33, 2.24, 0.08, 0.62, "#e31d35", 0, -0.84);
        flash(p, 3.34, 0.62, 0.08, 2.15, "#e31d35", 0, -0.84);
      }
    }
    if (near || night || braking) {
      for (const s of bike ? [0] : [-1, 1]) {
        flash(
          p,
          1.32,
          0.46,
          0.24,
          0.22,
          night ? "#ffffc4" : "#ecf7fe",
          s * w * 0.34,
          l * 0.5,
        );
        flash(p, 1.32, 0.44, 0.23, 0.2, "#ff2c1a", s * w * 0.34, -l * 0.5);
      }
    }
  }
  const model = trafficModel(graph);
  function drive(
    t: number,
    night: boolean,
    heavy: boolean,
    hazards: Hazard[],
    focus: Pose,
    dt: number,
  ) {
    body.reset();
    rubber.reset();
    lights.reset();
    count = 0;
    const cars = model.update(dt, heavy, focus, hazards);
    for (const car of cars)
      vehicle(car.pose, car.id, t, night, false, false, car.braking);
    return cars;
  }
  function queue(
    road: Route,
    stop: number,
    n: number,
    advance: number,
    t: number,
    night: boolean,
  ) {
    let shown = 0;
    for (let i = 0; i < n; i++) {
      const d = stop - 5 - 7.6 * i + advance;
      if (d < 1 || d > road.length - 2) continue;
      if (model.blocked(road.edges[road.index(d)])) continue;
      const p = road.at(d, 2.25);
      vehicle(p, i * 3 + 2, t, night, false, true);
      shown++;
    }
    return shown;
  }
  return {
    drive,
    queue,
    vehicle,
    finish: () => {
      body.finish();
      rubber.finish();
      lights.finish();
      return count;
    },
  };
}
