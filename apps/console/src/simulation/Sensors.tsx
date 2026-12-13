import type { Device } from "../client";
import * as T from "three";
import areas from "./city.json";
import { lines } from "./metro";
import locations from "./locations.json";
import "./sensors.css";

export type Reading = Device;
type Area = keyof typeof areas;
const placement: Record<string, Area> = {
  A1: "B2",
  A2: "A1",
  A3: "D2",
  B1: "A2",
  B2: "C4",
  B3: "C3",
  C1: "C1",
  C2: "D3",
  C3: "A3",
  D1: "B2",
  D2: "B2",
  D3: "B2",
};
export function nearestArea([lon, lat]: number[]) {
  const distance = (key: Area) =>
    Math.hypot(
      (Number(areas[key][1]) - lon) * 108500,
      (Number(areas[key][2]) - lat) * 111200,
    );
  return (Object.keys(areas) as Area[]).sort(
    (a, b) => distance(a) - distance(b),
  )[0];
}
export function locationOf(id: string, scope?: Area) {
  if (scope)
    return {
      area: scope,
      name: String(areas[scope][0]),
      point: (locations[scope] as Record<string, number[]>)[id],
    };

  const area = placement[id];
  if (!area) return;
  const [name, x, y] = areas[area];
  const [lon, lat] =
    id === "B1" ? lines[2].stops[4].point : [Number(x), Number(y)];
  return { area, name: String(name), point: [lon + 0.00029, lat - 0.00018] };
}
export const valid = (d: Reading) =>
  !d.transmission &&
  d.health !== "offline" &&
  Boolean(d.frame.valid) &&
  Number.isFinite(d.frame.x);
function reading(d: Reading) {
  return valid(d) ? d.frame.x + " " + d.manifest.unit : "Unavailable";
}
function tone(d: Reading) {
  return d.faults.length || d.transmission || d.health === "offline"
    ? "#ff5947"
    : !valid(d)
      ? "#b5bcc8"
      : d.health === "healthy"
        ? "#54f2cf"
        : d.health === "warning"
          ? "#ffcb60"
          : "#ff796c";
}
function relationships(rows: Reading[]) {
  const online = new Set(rows.filter(valid).map((d) => d.manifest.id));
  return rows.flatMap((d) =>
    d.links.map((e) => ({
      ...e,
      fresh: !!(e.fresh && online.has(e.source) && online.has(e.target)),
    })),
  );
}
export function sensorScene(
  scene: T.Scene,
  el: HTMLElement,
  xy: (p: number[]) => number[],
  overview: boolean,
  reach: number,
  scope: Area | undefined,
  select: (id: string) => void,
  home?: number[],
) {
  const group = new T.Group();
  scene.add(group);
  const pins = Object.keys(placement).flatMap((id) => {
    const utility = id.startsWith("D");
    if (utility && !home) return [];
    const [x, z] = xy(utility ? home! : locationOf(id, scope)!.point);
    const offset = utility ? (Number(id[1]) - 2) * 19 : 0;
    if (!overview && Math.hypot(x, z) > reach) return [];
    const marker = new T.Group();
    marker.position.set(x + offset, utility ? home![2] : 0, z);
    group.add(marker);
    const scale = overview ? 65 : 1;
    marker.scale.setScalar(scale);
    const pole = new T.Mesh(
      new T.CylinderGeometry(0.19, 0.32, 10, 8),
      new T.MeshLambertMaterial({ color: "#dbe3eb" }),
    );
    pole.position.y = 5;
    marker.add(pole);
    const light = new T.Mesh(
      new T.SphereGeometry(1.65, 12, 10),
      new T.MeshBasicMaterial(),
    );
    light.position.y = 11;
    marker.add(light);
    const lamps: T.Mesh<T.SphereGeometry, T.MeshBasicMaterial>[] = [];
    if (id === "B1" && !overview) {
      light.visible = false;
      const box = new T.Mesh(
        new T.BoxGeometry(2.2, 5.8, 2.2),
        new T.MeshLambertMaterial({ color: "#132431" }),
      );
      box.position.y = 9;
      marker.add(box);
      for (let i = 0; i < 3; i++) {
        const lamp = new T.Mesh(
          new T.SphereGeometry(0.72, 12, 10),
          new T.MeshBasicMaterial(),
        );
        lamp.position.set(0, 10.8 - 1.8 * i, 1);
        box.add(lamp);
        lamp.position.y -= 9;
        lamps.push(lamp);
      }
    }
    const button = document.createElement("button");
    button.className = "sensor-pin";
    button.dataset.key = (scope ?? "gateway") + "-" + id;
    button.onclick = () => select(id);
    el.appendChild(button);
    return [
      {
        id,
        marker,
        button,
        light,
        lamps,
        point: new T.Vector3(
          x + offset,
          utility ? home![2] + 13 : 13 * scale,
          z,
        ),
      },
    ];
  });
  const links = new Map<
    string,
    {
      arc: T.Line<T.BufferGeometry, T.LineBasicMaterial>;
      dot: T.Mesh;
      curve: T.QuadraticBezierCurve3;
    }
  >();
  let last: Reading[] | undefined;
  const p = new T.Vector3();
  return (
    camera: T.Camera,
    w: number,
    h: number,
    time: number,
    rows: Reading[],
    selected: string,
    visible: boolean,
    heat: boolean,
    reserved: number[][],
    delays?: Record<string, number>,
  ) => {
    group.visible = visible;
    if (!visible) {
      for (const pin of pins) pin.button.hidden = true;
      return;
    }
    if (rows !== last) {
      last = rows;
      for (const { id, button, light, lamps, marker } of pins) {
        const d = rows.find((r) => r.manifest.id === id);
        marker.visible = !!d;
        if (!d) continue;
        const ms = valid(d) ? delays?.[id] : undefined;
        const color = !delays
          ? tone(d)
          : ms == null
            ? "#b5bcc8"
            : ms >= 1000
              ? "#ff5947"
              : ms >= 250
                ? "#ffcb60"
                : "#54f2cf";
        light.material.color.set(color);
        const phase = !valid(d)
          ? -1
          : d.feedback === 1
            ? 2
            : d.feedback === 2
              ? 1
              : 0;
        lamps.forEach((l, i) =>
          l.material.color.set(
            i === phase ? ["#ff362e", "#ffc43e", "#38ff92"][i] : "#36424e",
          ),
        );
        button.style.setProperty("--signal", color);
        button.dataset.status =
          d.transmission || d.faults.join(", ") || d.health;
        button.textContent =
          id +
          " " +
          d.manifest.name +
          " · " +
          (delays ? (ms == null ? "No packet" : ms + " ms") : reading(d));
        button.dataset.id = id;
        button.title =
          d.manifest.name +
          " · " +
          locationOf(id, scope)!.name +
          " · " +
          reading(d);
      }
      if (overview || scope) {
        links.forEach((l) => {
          l.arc.visible = l.dot.visible = false;
        });
        for (const edge of relationships(rows)) {
          const key = edge.source + "-" + edge.target;
          const a = pins.find((m) => m.id === edge.source),
            b = pins.find((m) => m.id === edge.target);
          if (!a || !b) continue;
          let item = links.get(key);
          if (!item) {
            const mid = a.point.clone().lerp(b.point, 0.5);
            mid.y += overview ? 2800 : 68;
            mid.z -= overview ? 1100 : 20;
            const curve = new T.QuadraticBezierCurve3(a.point, mid, b.point);
            const arc = new T.Line(
              new T.BufferGeometry().setFromPoints(curve.getPoints(40)),
              new T.LineBasicMaterial({ transparent: true, opacity: 0.88 }),
            );
            const dot = new T.Mesh(
              new T.SphereGeometry(overview ? 150 : 3.2, 8, 6),
              new T.MeshBasicMaterial({ color: "#fff" }),
            );
            group.add(arc, dot);
            item = { arc, dot, curve };
            links.set(key, item);
          }
          item.arc.visible = true;
          item.arc.material.color.set(edge.fresh ? "#00796d" : "#bd3728");
          item.dot.visible = edge.fresh;
        }
      }
    }
    for (const { id, button, point, marker } of pins) {
      p.copy(point).project(camera);
      button.hidden =
        !marker.visible ||
        Math.abs(p.z) > 1 ||
        Math.abs(p.x) > 1 ||
        Math.abs(p.y) > 1;
      if (button.hidden) continue;
      button.classList.toggle("picked", selected === id);
      button.style.zIndex = selected === id ? "2" : "0";
      const x = ((p.x + 1) * w) / 2,
        y = ((1 - p.y) * h) / 2;
      button.classList.toggle("hot", heat);
      // Separate projected labels without moving their 3D anchor or dependency arcs.
      const margin = w < 780 && selected !== id ? 32 : 94;
      const left = Math.max(margin, Math.min(w - margin, x));
      const top = Math.max(36, Math.min(h - 22, y));
      let label = top;
      for (let j = 0; j < 25; j++) {
        const candidate = top + Math.ceil(j / 2) * (j % 2 ? 36 : -36);
        if (candidate < 32 || candidate > h - 12) continue;
        if (
          !reserved.some(
            ([a, b]) =>
              Math.abs(a - left) < 2 * margin && Math.abs(b - candidate) < 34,
          )
        ) {
          label = candidate;
          break;
        }
      }
      reserved.push([left, label]);
      button.style.left = left + "px";
      button.style.top = label + "px";
      button.style.setProperty("--leader", Math.abs(label - top) + "px");
      button.classList.toggle("above", label < top);
    }
    links.forEach(({ dot, curve }) => {
      if (dot.visible) curve.getPoint((time * 0.45) % 1, dot.position);
    });
  };
}
