import * as T from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { roads, type Pose, type Point, type Road, type Route } from "./roads";
import { type Reading, locationOf } from "./Sensors";
import { lighting, atmosphere } from "./weather";
import { dispatch, type Options, type Barrier } from "./dispatch";
import { batch, pose, vehicles } from "./vehicles";
import areas from "./city.json";
import { lines } from "./metro";
export type Report = {
  phase: string;
  detail: string;
  count: number;
  queue: number;
  green: boolean;
  remaining: number;
};
export function createDemo(
  scene: T.Scene,
  features: any[],
  xy: (a: number[]) => number[],
  area: keyof typeof areas,
  close: boolean,
  overview: boolean,
  controls: OrbitControls,
  camera: T.PerspectiveCamera,
  renderer: T.WebGLRenderer,
  sun: T.DirectionalLight,
  sky: T.HemisphereLight,
  base: string,
  el: HTMLElement,
  reset: () => void,
  notify: (r: Report) => void,
) {
  const graph = roads(overview ? [] : features);
  const fleet = vehicles(scene, graph, close);
  const lamps = lighting(scene, graph);
  const weather = atmosphere(scene);
  const block = batch(scene, new T.BoxGeometry(), 1100);
  const rocks = batch(scene, new T.IcosahedronGeometry(1, 0), 590);
  const bright = batch(scene, new T.BoxGeometry(), 340, true);
  const balls = batch(scene, new T.SphereGeometry(1, 10, 6), 180, true);
  const water = batch(
    scene,
    new T.CircleGeometry(1, 40).rotateX(-Math.PI / 2),
    40,
    true,
    0.77,
  );
  const routeLine = batch(scene, new T.BoxGeometry(), 2400, true, 0.86);
  routeLine.mesh.material.depthTest = false;
  routeLine.mesh.renderOrder = 4;
  const b = block.put,
    glow = bright.put;
  const zero = pose(0, 0);
  const labels = new Map<string, HTMLSpanElement>(),
    v = new T.Vector3();
  function label(
    id: string,
    p: Pose,
    h: number,
    text: string,
    color: string,
    shift = 0,
  ) {
    let tag = labels.get(id);
    if (!tag) {
      tag = document.createElement("span");
      tag.className = "scene-tag";
      tag.dataset.tag = id;
      labels.set(id, tag);
      el.appendChild(tag);
    }
    v.set(p.x, h, p.z).project(camera);
    tag.hidden =
      Math.abs(v.x) > 0.99 || Math.abs(v.y) > 0.98 || Math.abs(v.z) > 1;
    if (tag.hidden) return;
    tag.style.left =
      Math.min(
        el.clientWidth - 70,
        Math.max(70, ((v.x + 1) * el.clientWidth) / 2),
      ) + "px";
    tag.style.top = ((1 - v.y) * el.clientHeight) / 2 + shift + "px";
    tag.style.borderColor = color;
    if (tag.textContent !== text) tag.textContent = text;
  }
  const relevant = graph.lanes
    .map((l) => l.road)
    .sort((a, b) => b.length - a.length);
  function nearest(p: Point) {
    let min = Infinity,
      found = pose(...p);
    for (const lane of relevant)
      for (let i = 0; i < lane.points.length - 1; i++) {
        const [x, z] = lane.points[i],
          d = Math.hypot(x - p[0], z - p[1]);
        if (d < min) {
          min = d;
          found = lane.at(lane.meters[i]);
        }
      }
    return found;
  }
  const spots: Record<string, Pose> = {};
  for (const id of ["A1", "A2", "A3", "B1", "B2", "B3", "C1", "C2", "C3"]) {
    const target = xy(locationOf(id, area)!.point);
    spots[id] = nearest(close ? [0, 0] : [target[0], target[1]]);
  }
  const metroPoints = lines
    .flatMap((line) => line.points.map(xy))
    .filter(([x, z]) => Math.hypot(x, z) < (close ? 230 : 600))
    .sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
  const low = metroPoints[0] ? nearest(metroPoints[0] as Point) : spots.A1;
  let program = "",
    lastTime = 0,
    elapsed = 0,
    signalClock = 0,
    lastNotice = "",
    lastNotify = -1;
  let journey: ReturnType<typeof dispatch> = null,
    track: Route | null = null;
  let nightState = "",
    focus = zero,
    cam = new T.Vector3();
  const center = (p: Pose, span: number) => {
    const fit = span * Math.max(1, 0.84 / camera.aspect);
    controls.target.set(p.x, 2, p.z);
    camera.position.set(p.x + 0.22 * fit, fit * 0.77, p.z + fit);
    controls.update();
    cam.copy(controls.target);
  };
  function drawRoute(route: Route) {
    for (let i = 1; i < route.points.length; i++) {
      const [x, z] = route.points[i - 1],
        [u, v] = route.points[i];
      const p = pose((x + u) / 2, (z + v) / 2, Math.atan2(u - x, v - z)),
        len = Math.hypot(u - x, v - z);
      routeLine.put(p, 0.76, 1.35, 0.09, len + 0.18, "#00eacc");
    }
  }
  function drain(p: Pose, depth: number, t: number) {
    b(p, 0.51, 5, 0.28, 3.8, "#485b66", 3);
    for (let i = -3; i <= 3; i++)
      b(p, 0.68, 0.34, 0.13, 3.2, "#152535", 3 + i * 0.58);
    const r = Math.min(1, depth / 26);
    if (r > 0) {
      water.put(p, 0.78 + r * 0.51, 3 + 7 * r, 1, 5 + 17 * r, "#159adb");
      for (let i = 0; i < 13; i++)
        glow(
          p,
          1 + r * 0.51,
          1.2 + 0.5 * Math.sin(t + i),
          0.04,
          0.1,
          "#a7e5ff",
          Math.sin(i * 7) * (2 + r * 5),
          (((t * 2 + i * 3.8) % 19) - 9) * r,
        );
    }
  }
  function barrier(p: Pose, type: Barrier, t: number) {
    if (type === "clear" || type === "auto") return;
    if (type === "flood") drain(p, 42, t);
    if (type === "debris" || type === "waste") {
      const garbage = type === "waste";
      if (garbage) {
        b(p, 1.74, 3.5, 2.8, 2.6, "#188560", 2);
        b(p, 3.21, 3.8, 0.32, 2.8, "#4ed598", 2);
      }
      for (let j = 0; j < 46; j++) {
        const r = 0.5 + (j % 7) * 0.12;
        const x = Math.sin(j * 5.4) * 4,
          z = Math.cos(j * 2.3) * 6;
        rocks.put(
          p,
          0.6 + r + (1 - Math.abs(x / 5)) * (j % 4) * 0.58,
          r,
          r * 1.1,
          r * 1.25,
          garbage
            ? ["#183340", "#896843", "#e4bd71", "#29383d", "#32835a"][j % 5]
            : ["#7c7972", "#b9a07c", "#71675e", "#ceae75"][j % 4],
          x,
          z,
          j,
        );
      }
    }
    if (type !== "queue") {
      for (let i = -4; i <= 4; i++)
        b(p, 1.65, 1.03, 1, 0.32, i % 2 ? "#f75025" : "#fffdf2", i, -8);
      for (const x of [-3, 3]) b(p, 1, 0.22, 2, 0.25, "#40494d", x, -8);
    }
  }
  function signal(p: Pose, green: boolean, amber = false) {
    b(p, 4, 0.5, 8, 0.5, "#394550", 4);
    b(p, 7, 2.3, 5, 1.75, "#102333", 4);
    for (let j = 0; j < 3; j++)
      balls.put(
        p,
        8.52 - j * 1.55,
        0.79,
        0.79,
        0.79,
        j === (green ? 2 : amber ? 1 : 0)
          ? ["#ff2315", "#ffc323", "#11ff66"][j]
          : "#3d4c55",
        4,
        -0.94,
      );
  }
  function person(p: Pose, x: number) {
    b(p, 2.15, 1.18, 1.72, 0.82, "#ffbd28", x);
    balls.put(p, 3.43, 0.52, 0.56, 0.52, "#935d43", x);
    for (const j of [-1, 1])
      b(p, 0.92, 0.42, 1.15, 0.54, "#2a455a", x + j * 0.34);
  }

  const groups = [block, rocks, bright, balls, water, routeLine];
  let stop = 0;
  let nearby: Road[] = [];
  const drains = metroPoints.slice(1, 7).map((p) => nearest(p as Point));
  return (time: number, cfg: Options, rows: Reading[]) => {
    const dt = Math.max(0, Math.min(0.25, time - lastTime));
    lastTime = time;
    const [id, fault] = cfg.key.split("|");
    const night = cfg.night,
      manual = !["clear", "auto"].includes(cfg.barrier);
    const rain = [
      "Rainfall",
      "Pump jam",
      "Stuck float",
      "Rising water",
    ].includes(fault);
    const smoke = fault === "Pollution";
    const ambulance =
      (id === "B3" &&
        ["Emergency request", "Duplicate alert"].includes(fault)) ||
      (id === "B1" && fault === "Emergency request");
    const traffic = id === "B1" || smoke;
    const active = !!id || manual;
    const code = cfg.key + cfg.revision + (!ambulance && manual);
    if (program !== code) {
      program = code;
      elapsed = 0;
      signalClock = 0;
      lastNotify = -1;
      journey =
        (manual || ambulance || traffic) && !overview
          ? dispatch(graph, cfg.fast)
          : null;
      track = journey?.base ?? null;
      stop = (track?.length ?? 0) * 0.62;
      focus =
        ambulance && track
          ? track.at(0)
          : traffic && track
            ? track.at(stop - 16)
            : rain || id === "A1"
              ? low
              : (spots[id] ?? track?.at(stop) ?? zero);
      nearby =
        !manual &&
        (fault === "Overflow" ||
          fault === "Vibration" ||
          fault === "Tilt" ||
          fault === "Obstruction")
          ? relevant
              .filter((r) => {
                const p = r.at(r.length * 0.42);
                return Math.hypot(p.x - focus.x, p.z - focus.z) < 90;
              })
              .slice(0, 5)
          : [];
      if (active) center(focus, ambulance ? 87 : traffic ? 76 : rain ? 68 : 50);
      else if (lastNotice) reset();
    }
    elapsed += dt;
    const row = rows.find((d) => d.manifest.id === id);
    const power = !(
      (id === "A2" && (fault === "Grid outage" || row?.health === "offline")) ||
      (id === "B2" && ["Lamp fault", "Power loss"].includes(fault))
    );
    if (nightState !== String(night) + rain + power) {
      nightState = String(night) + rain + power;
      sun.intensity = night ? 0.12 : rain ? 0.52 : 2.12;
      sky.intensity = night ? 0.53 : rain ? 1.3 : 1.73;
      sky.color.set(night ? 0x698acb : 0xf6fbff);
      sky.groundColor.set(night ? 0x435984 : 0xe3e8ef);
      const bg = night ? "#0b1831" : rain ? "#95aab8" : base;
      renderer.setClearColor(bg);
      scene.fog?.color.set(bg);
      lamps(night, power);
      for (const mesh of scene.children)
        if (mesh.name === "asphalt" && mesh instanceof T.Mesh)
          mesh.material.emissive.set(
            night && power ? (overview ? "#e9c478" : "#454c57") : "#000000",
          );
    }
    for (const tag of labels.values()) tag.hidden = true;
    for (const group of groups) group.reset();
    let phase = fault || "Obstacle",
      detail = "",
      queue = 0,
      green = false,
      remaining = 0;
    const emitters: Pose[] = [];
    const run = ambulance
      ? journey?.step(dt, cfg.barrier, cfg.position)
      : undefined;
    const type: Barrier =
      run?.actual ??
      (manual
        ? cfg.barrier
        : (id === "C2" && ["Tilt", "Vibration"].includes(fault)) ||
            fault === "Obstruction"
          ? "debris"
          : fault === "Overflow"
            ? "waste"
            : "clear");
    const obstacle = run
      ? run.obstacle
      : manual && track
        ? track.at(track.length * cfg.position)
        : type !== "clear"
          ? focus
          : undefined;
    if (
      manual &&
      !run &&
      obstacle &&
      !traffic &&
      focus !== obstacle &&
      Math.hypot(focus.x - obstacle.x, focus.z - obstacle.z) > 1
    ) {
      focus = obstacle;
      center(focus, 65);
    }
    if (run) {
      focus = run.van;
      const delta = new T.Vector3(focus.x, 2, focus.z)
        .sub(cam)
        .multiplyScalar(1 - Math.exp(-5 * dt));
      controls.target.add(delta);
      camera.position.add(delta);
      cam.add(delta);
      controls.update();
      camera.updateMatrixWorld();
    }
    const hazards: { p: Pose; flood: boolean }[] = [];
    if (obstacle && type !== "queue")
      hazards.push({ p: obstacle, flood: type === "flood" });
    if (
      !run &&
      !manual &&
      obstacle &&
      (type === "waste" || type === "debris")
    ) {
      for (const road of nearby) {
        const p = road.at(road.length * 0.42);
        if (Math.hypot(p.x - obstacle.x, p.z - obstacle.z) > 16)
          hazards.push({ p, flood: false });
      }
    }
    const extra = hazards.slice(1);
    if (rain)
      for (const p of [focus, spots.A3, spots.A1, ...drains])
        hazards.push({ p, flood: true });
    const cars = fleet.drive(
      time,
      night,
      traffic || !!run || type === "queue",
      hazards,
      focus,
      dt,
    );
    if (obstacle) {
      barrier(obstacle, type, time);
      const name = {
        clear: "",
        auto: "",
        queue: "Traffic jam",
        debris: "Construction",
        waste: "Waste pile",
        flood: "Flooded road",
      }[type];
      label("block", obstacle, 11, name, "#ff8045", 17);
      for (const h of extra) barrier(h.p, type, time);
      if (type === "queue" && track && !run && !traffic)
        queue = fleet.queue(
          track,
          track.length * cfg.position,
          18,
          0,
          time,
          night,
        );
    }
    if (run) {
      phase = run.stage;
      remaining = Math.round(run.remaining);
      detail = run.report || "Trip " + Math.round(run.total) + " m";
      drawRoute(run.route);
      fleet.vehicle(run.van, 0, time, night, true);
      label("van", run.van, 6, "Ambulance", "#ff4054");
      if (!run.picked) {
        person(run.patient, -4 + run.pause);
        label("pickup", run.patient, 13, "Pickup", "#ffc343", -12);
      }
      const h = run.hospital;
      b(h, 5, 12, 10, 10, "#e9f4fa", 9);
      for (const j of [0, 1])
        glow(h, 11, j ? 1 : 6, 0.36, j ? 6 : 1, "#ef2345", 9);
      label("hospital", h, 15, "Hospital", "#2dbe9f");
      const p = run.route.at(run.signal);
      green = !!run.green;
      signal(p, green, run.waiting > 1.6);
      const advance = run.green * 16;
      const n = Math.min(10, Math.floor(run.signal / 8));
      const shown = fleet.queue(run.route, run.signal, n, advance, time, night);
      queue = Math.max(0, shown - Math.floor(advance / 7.6));
      if (type === "queue" && run.obstacle && !run.report)
        fleet.queue(
          journey!.base,
          journey!.base.length * cfg.position,
          7,
          0,
          time,
          night,
        );
      if (Math.hypot(p.x - focus.x, p.z - focus.z) < 95)
        label(
          "signal",
          p,
          12,
          green ? "Priority green" : "Red · " + queue + " waiting",
          green ? "#20e3a4" : "#ff514e",
          -11,
        );
    } else if (traffic && track) {
      if (manual) {
        stop = track.length * cfg.position;
        const target = track.at(stop - 16);
        if (Math.hypot(target.x - focus.x, target.z - focus.z) > 1) {
          focus = target;
          center(focus, 76);
        }
      }
      const p = track.at(stop);
      const cycle = elapsed % 23;
      green = smoke
        ? cycle > 15
        : row?.feedback === 1 && row.health !== "offline";
      signalClock = green ? signalClock + dt : 0;
      const advance = signalClock * 11;
      const n = Math.min(
        Math.floor(stop / 8),
        smoke ? 16 : Math.max(7, Math.round(row?.frame.x || 0)),
      );
      signal(p, green, smoke ? cycle > 14 : row?.feedback === 2);
      if (!hazards.length) fleet.queue(track, stop, n, advance, time, night);
      queue = Math.max(0, n - Math.floor(advance / 7.6));
      if (hazards.length) {
        const local = cars.filter(
          (c) => Math.hypot(c.pose.x - p.x, c.pose.z - p.z) < 85,
        );
        queue = local.filter((c) => c.braking).length;
        emitters.push(...local.slice(0, 18).map((c) => c.pose));
      } else
        for (let i = 0; i < Math.min(n, 18); i++)
          if (stop - 5 - i * 7.6 + advance < track.length)
            emitters.push(track.at(stop - 5 - i * 7.6 + advance, 2.25));
      if (fault === "Pedestrian demand") person(p, (cycle % 12) - 6);
      label(
        "light",
        p,
        12,
        green ? "Green · clearing" : "Red · " + queue + " queued",
        green ? "#20e3a4" : "#ff514e",
      );
    } else if (id && !ambulance) {
      if (id === "A1" || rain) {
        const depth = rain
          ? Math.max(0,...rows.filter(r=>r.manifest.id==="A3"&&r.frame.valid&&r.frame.power&&!r.transmission).map(r=>r.frame.x))
          : 0;
        drain(focus, depth, time);
        if (rain)
          for (const p of [spots.A3, spots.A1, ...drains])
            drain(p, depth, time);
        detail = rain
          ? (metroPoints.length ? "Metro drainage" : "Road drainage") +
            " · ponding"
          : "Drain inlet";
      }
      if (id === "A2") {
        b(focus, 3.5, 6, 7, 5, "#8798a1");
        for (let i = -2; i <= 2; i++) b(focus, 3, 0.56, 4, 5.35, "#344250", i);
        glow(
          focus,
          6.6,
          5,
          0.7,
          5.2,
          !power
            ? "#ff402a"
            : fault === "Overload" && time % 1 < 0.6
              ? "#ffac33"
              : "#41efb1",
        );
        detail = power ? "Substation" : "Supply interrupted";
      }
      if (id === "B2") {
        b(focus, 5, 0.46, 10, 0.46, "#495966", 3);
        b(focus, 10, 4, 0.4, 0.65, "#344451", 1.25);
        const on = power && (night || fault === "Motion");
        glow(focus, 9.7, 2, 0.5, 1.2, on ? "#fff3aa" : "#212631");
        if (on) water.put(focus, 0.52, 4, 1, 6, "#ffdc83");
        if (fault === "Motion") person(focus, Math.sin(time) * 4);
        detail = on ? "Lamp on" : "Lamp off";
      }
      if (id === "C3" && fault === "Collected") {
        b(focus, 1.6, 3.4, 3, 3, "#167253");
        b(focus, 3.2, 3.6, 0.22, 3.2, "#49ba83");
        detail = "Bin emptied";
      }
      if (
        id === "C1" ||
        id === "B3" ||
        fault === "Sensor dropout" ||
        fault === "Power loss"
      ) {
        b(focus, 3, 0.4, 6, 0.4, "#526779");
        b(focus, 6.5, 2, 2, 1.8, "#e4edee");
        const lost =
          fault === "Sensor dropout" ||
          fault === "Power loss" ||
          fault === "Radio loss";
        glow(
          focus,
          7.8,
          1.7,
          0.6,
          1.7,
          lost ? "#303642" : fault === "Heat" ? "#ff523a" : "#21c4d0",
        );
        if (lost)
          detail =
            fault === "Radio loss"
              ? "Radio disconnected"
              : "Device unavailable";
        if (id === "C1" && !lost)
          for (let i = 0; i < 22; i++) {
            const u = (elapsed * 0.4 + i * 0.21) % 1;
            balls.put(
              focus,
              1 + u * 9,
              0.18,
              0.5,
              0.18,
              fault === "Heat" ? "#ff7726" : "#33baf2",
              Math.sin(i) * 4,
              Math.cos(i) * 4,
            );
          }
      }
      if (!obstacle)
        label(
          "fault",
          focus,
          14,
          fault,
          row?.health === "healthy" ? "#38e9be" : "#ff9050",
        );
    }
    weather(time, rain, smoke, focus, camera, emitters, night);
    for (const group of groups) group.finish();
    const count = fleet.finish();
    if (
      lastNotice !== phase ||
      (active && Math.floor(elapsed * 2) !== lastNotify)
    ) {
      lastNotify = Math.floor(elapsed * 2);
      lastNotice = phase;
      notify({ phase, detail, count, queue, green, remaining });
    }
  };
}
