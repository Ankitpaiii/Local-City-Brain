import { createDemo, type Report } from "./world";
import { Inspector, Props, point, Place, useLocal } from "./Live";
import { role } from "../client";
import type { Report as Latency } from "../latency";
import type { Report as Bill } from "../billing";
const defaults: Options = {
  key: "",
  night: false,
  fast: true,
  position: 0.48,
  barrier: "clear",
  revision: 0,
};
import type { Options } from "./dispatch";
import { streetscape, groundCover } from "./Streetscape";
import { useEffect, useRef, useState } from "react";
import * as T from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { Line2 } from "three/examples/jsm/lines/Line2.js";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { LineGeometry } from "three/examples/jsm/lines/LineGeometry.js";

import { lines, metroScene, short } from "./metro";
import areas from "./city.json";
import routes from "./routes.json";
import "./simulation.css";
import { nearestArea, sensorScene } from "./Sensors";
type Area = keyof typeof areas;
export default function SimulationMap(props: Props) {
  const requested = new URLSearchParams(window.location.search).get("area");
  const initial =
    requested && Object.hasOwn(areas, requested) ? (requested as Area) : null;
  const [site, setSite] = useState<Area>(initial ?? "B2"),
    [mode, view] = useState<"city" | "area" | "station">("area"),
    [line, choose] = useState(2),
    [stop, visit] = useState(4),
    [route, change] = useState<"base" | "alternate" | "off">("off");
  const metro = lines[line],
    station = metro.stops[stop],
    overview = mode === "city",
    close = mode === "station";
  const geo = route === "off" ? null : routes[route];
  const [readings, showReadings] = useState(true);
  const [sensor, select] = useState(
    new URLSearchParams(location.search).get("device") || "",
  );
  const [options, configure] = useState<Options>(defaults);
  const [report, notify] = useState<Report>();
  const rows = props.devices;
  const [heat, setHeat] = useState(false);
  const [delay, setDelay] = useState(false);
  const reports = [
    useLocal<Latency>("S1", "/latency", heat && delay),
    useLocal<Latency>("S2", "/latency", heat && delay),
    useLocal<Latency>("S3", "/latency", heat && delay),
    useLocal<Latency>("S4", "/latency", heat && delay),
  ];
  const delays: Record<string, number> = {};
  for (const report of reports)
    if (report)
      for (const row of report.rows) {
        const last = row.samples.at(-1);
        if (
          last &&
          !row.muted &&
          report.now - last[0] < 5 &&
          (!row.end || last[2] >= row.end)
        )
          delays[row.id] = last[1];
      }
  const [house, setHouse] = useState(
    Number(new URLSearchParams(location.search).get("house")) || 1,
  );
  const [placing, place] = useState(false),
    [building, setBuilding] = useState(0);
  const authenticated = ["admin", "operator"].includes(role("S4"));
  const bill = useLocal<Bill>("S4", "/billing?house=" + house, authenticated);
  const first = bill?.homes.find((h) => h.id === 1)?.location || {
    site: "B2",
    building: 0,
  };
  useEffect(() => {
    if (sensor.startsWith("D") && bill) {
      setSite(first.site as Area);
      view("area");
    }
  }, [first.site, !!bill]);
  const address = bill?.homes.find((h) => h.id === house)?.location;
  const preview = { site, building };
  const homes = sensor === "homes";
  const locate = (loc: Place) => {
    if (!placing && (loc.site !== site || mode !== "area")) {
      setSite(loc.site as Area);
      view("area");
      change("off");
    }
    setBuilding(loc.building);
  };
  const chooseHouse = (id: number) => {
    place(false);
    select("homes");
    setHouse(id);
  };
  useEffect(() => {
    if (homes && address && !placing) locate(address);
  }, [house, homes, address?.site, address?.building, placing]);
  useEffect(() => {
    if (new URLSearchParams(location.search).has("house")) select("homes");
  }, []);
  const selected = rows.find((d) => d.manifest.id === sensor);
  const affected = rows.filter(
    (d) => d.faults.length || d.transmission || d.health === "offline",
  );
  const incident =
    selected?.faults.length && !selected.manifest.id.startsWith("D")
      ? selected
      : affected.find((d) => d.faults.length && !d.manifest.id.startsWith("D"));
  const key =
    mode === "area" &&
    !homes &&
    incident &&
    !incident.manifest.id.startsWith("D") &&
    !incident.transmission &&
    (incident.health !== "offline" || incident.faults.includes("Power loss"))
      ? incident.manifest.id + "|" + incident.faults[0]
      : "";
  const active = !!key;
  useEffect(() => notify(undefined), [key]);
  const config = useRef(options);
  const has = (id: string, f: string) =>
    rows.some((d) => d.manifest.id === id && d.faults.includes(f));
  config.current = {
    ...options,
    key,
    barrier: !active
      ? "clear"
      : has("A3", "Rising water")
        ? "flood"
        : has("A3", "Obstruction")
          ? "debris"
          : has("C3", "Overflow")
            ? "waste"
            : has("B1", "Congestion")
              ? "queue"
              : "clear",
  };
  const trigger = useRef((id: string) => {});
  trigger.current = (id) => {
    place(false);
    select(id);
  };
  const liveData = {
    rows,
    sensor,
    heat,
    delays: heat && delay ? delays : undefined,
    readings,
    homes: bill?.homes || [],
    placing,
    preview,
    house,
  };
  const sensorData = useRef(liveData);
  sensorData.current = liveData;

  const clock = useRef(0);
  const mount = useRef<HTMLDivElement>(null);
  const [err, error] = useState("");
  function changeArea(key: Area) {
    showReadings(true);
    change("off");
    if (!homes) select("");
    setBuilding(0);
    setSite(key);
    view("area");
  }
  const at = overview ? "overview" : close ? "stations/" + station.key : site;
  function focus(i: number, j: number) {
    showReadings(false);
    change("off");
    select("");
    setSite(nearestArea(lines[i].stops[j].point));
    choose(i);
    visit(j);
    view("station");
  }
  useEffect(() => {
    let stop = false,
      el = mount.current!,
      frame = 0;
    const [lon, lat] = overview
      ? [77.625, 12.975]
      : close
        ? station.point
        : (areas[site].slice(1) as number[]);
    const xy = ([x, y]: number[]) => [(x - lon) * 108500, (lat - y) * 111200];
    const scene = new T.Scene(),
      scale = overview ? 41000 : close ? 234 : 760;
    const camera = new T.PerspectiveCamera(44, 1, overview ? 10 : 0.5, 180000);
    const canvas = document.createElement("canvas");
    let renderer: T.WebGLRenderer, controls: OrbitControls;
    const features: any[] = [];
    let demo: ReturnType<typeof createDemo> | undefined;
    const sky = new T.HemisphereLight(0xf6fbff, 0xe3e8ef, 1.73);
    const base = overview ? "#e3e9e5" : "#d8edf8";
    const sun = new T.DirectionalLight(0xffffff, 2.12);
    error("");
    try {
      renderer = new T.WebGLRenderer({
        canvas,
        antialias: true,
        alpha: false,
      });
      renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
      renderer.setClearColor(base);
      if (!overview) scene.fog = new T.Fog(base, scale * 1.24, scale * 2.8);
      controls = new OrbitControls(camera, canvas);
      controls.enableDamping = true;
      controls.maxPolarAngle = 1.48;
      controls.minDistance = 20;
      controls.maxDistance = scale * (overview ? 3.3 : 2.5);
      scene.add(sky);
      sun.position.set(-620, 900, 440);
      scene.add(sun);
      if (!overview) {
        const ground = new T.Mesh(
          new T.PlaneGeometry(scale * 10, scale * 10),
          new T.MeshLambertMaterial({ map: groundCover(scale * 10) }),
        );
        ground.rotation.x = -Math.PI / 2;
        ground.position.y = -0.12;
        ground.receiveShadow = true;
        scene.add(ground);
        // Buildings and sunlight are fixed. Cache one shadow pass per loaded tile.
        const extent = close ? 340 : 840;
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = T.PCFSoftShadowMap;
        renderer.shadowMap.autoUpdate = false;
        sun.castShadow = true;
        sun.shadow.mapSize.set(1536, 1536);
        sun.shadow.camera = new T.OrthographicCamera(
          -extent,
          extent,
          extent,
          -extent,
          1,
          2400,
        );
        sun.shadow.normalBias = 0.45;
        sun.shadow.bias = -0.00025;
        sun.shadow.intensity = 0.6;
      }
    } catch {
      error("Enable WebGL 2 to view the 3D map.");
      return;
    }
    el.appendChild(canvas);
    const updateSensors = close
      ? null
      : sensorScene(
          scene,
          el,
          xy,
          overview,
          700,
          overview ? undefined : site,
          (id) => trigger.current(id),
          !overview && first.site === site ? point(first) : undefined,
        );
    const homeButtons = new Map<number, HTMLButtonElement>();
    const homePos = new T.Vector3();
    const rail = metroScene(scene, xy, overview, -1, close ? 520 : 1150);
    const angle = close
      ? rail.angle(metro.id, metro.stops.indexOf(station)) + 1
      : 0;

    const reset = () => {
      const span = overview
        ? scale * Math.max(1, 1.22 / camera.aspect)
        : close
          ? scale
          : scale * Math.max(1, 1.05 / camera.aspect);
      const radius = span * (overview ? 0.14 : close ? 0.83 : 0.8);
      camera.position.set(
        radius * Math.sin(angle),
        span * (overview ? 1.1 : close ? 0.47 : 0.56),
        radius * Math.cos(angle),
      );
      controls.target.set(0, close ? 10 : 0, 0);
      controls.update();
    };
    const labels: { e: HTMLButtonElement; point: T.Vector3 }[] = [];
    function label(
      name: string,
      point: T.Vector3,
      color: string,
      click: () => void,
    ) {
      const e = document.createElement("button");
      e.className = "sim-marker";
      e.textContent = name;
      e.style.borderColor = color;
      e.onclick = click;
      el.appendChild(e);
      labels.push({ e, point });
    }
    for (const m of rail.markers) {
      const l = lines[m.line],
        s = l.stops[m.stop];
      if (!overview && (!close || s !== station)) continue;
      if (overview && geo) continue;
      label(short(s.name), m.point, l.color, () => focus(m.line, m.stop));
    }
    if (overview && geo)
      for (const k of Object.keys(areas) as Area[]) {
        if (overview ? !geo || !["A2", "D2"].includes(k) : k !== site) continue;
        const [x, z] = xy(areas[k].slice(1) as number[]);
        label(
          String(areas[k][0]),
          new T.Vector3(x, overview ? 100 : 30, z),
          "#36eac9",
          () => {
            changeArea(k);
          },
        );
      }
    const path = geo?.points.map(xy) ?? [],
      dist = [0];
    for (let i = 1; i < path.length; i++)
      dist.push(
        dist[i - 1] +
          Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]),
      );
    const beacon = new T.Mesh(
      new T.SphereGeometry(overview ? 250 : 3.8, 16, 10),
      new T.MeshBasicMaterial({
        color: "#fff",
        depthTest: false,
        transparent: true,
        fog: false,
      }),
    );
    if (geo) {
      for (const [linewidth, color] of [
        [9, 0x072433],
        [4, 0x00ffdf],
      ]) {
        const mat = new LineMaterial({
          color,
          linewidth,
          transparent: true,
          depthTest: false,
          depthWrite: false,
          fog: false,
        });
        const strip = new Line2(
          new LineGeometry().setPositions(
            path.flatMap(([x, z]) => [x, overview ? 110 : 2, z]),
          ),
          mat,
        );
        strip.renderOrder = 10 - linewidth;
        scene.add(strip);
      }
      beacon.renderOrder = 9;
      scene.add(beacon);
    }
    const palette: Record<string, string> = {
      major: "#b5bdc0",
      road: "#898f93",
      building: "#ddd1bb",
      water: "#65b9db",
      park: "#91be74",
      walk: "#b7bdbf",
      rail: "#88837d",
    };
    const geometries: any = {};
    function add(color: string, g: T.BufferGeometry) {
      if (g.index) g = g.toNonIndexed();
      g.deleteAttribute("uv");
      (geometries[color] ??= []).push(g);
    }
    function line(
      p: number[],
      q: number[],
      width: number,
      color: string,
      y: number,
    ) {
      const dx = q[0] - p[0],
        dz = q[1] - p[1],
        len = Math.hypot(dx, dz);
      if (!len) return;
      add(
        color,
        new T.PlaneGeometry(width, len + 0.25)
          .rotateX(-Math.PI / 2)
          .rotateY(Math.atan2(dx, dz))
          .translate((p[0] + q[0]) / 2, y, (p[1] + q[1]) / 2),
      );
    }
    async function load() {
      error("");
      {
        const res = await fetch("/assets/bengaluru/" + at + ".json", {
          signal: abort.signal,
        });
        if (!res.ok) throw Error("Map unavailable");
        const list = await res.json();
        if (stop) return;
        for (const [kind, coords, info, id] of list) {
          const ps = coords.map(xy),
            [x, z] = ps[0];
          if (!overview && Math.hypot(x, z) > 1100) continue;
          if (overview && kind === "water" && ps.length < 24) continue;
          if (kind === "building" && ps.length < 4) continue;
          features.push([kind, ps, info, id]);
        }
      }
      const city = streetscape();
      if (!overview) city.plant(features, close ? 440 : 790);

      for (const [kind, ps, info, id] of features) {
        const color = palette[kind];
        if (["water", "park", "building"].includes(kind)) {
          if (ps.length > 5000) continue;

          if (kind === "building") {
            const h = Math.min(
              98,
              (Number(info) || 2 + (id % 5) + (id % 17 === 0 ? 10 : 0)) * 3.1,
            );
            city.building(ps, h, id);
          } else
            add(
              color,
              new T.ShapeGeometry(
                new T.Shape(ps.map(([x, z]: number[]) => new T.Vector2(x, -z))),
              )
                .rotateX(-Math.PI / 2)
                .translate(0, 0.03, 0),
            );
          continue;
        }
        const width = overview
          ? kind === "route" || kind === "blocked"
            ? 145
            : kind === "major"
              ? 26
              : 12
          : kind === "major"
            ? 14
            : kind === "walk"
              ? 1.6
              : 6;
        for (let j = 1; j < ps.length; j++) {
          const p = ps[j - 1],
            q = ps[j],
            len = Math.hypot(p[0] - q[0], p[1] - q[1]);
          line(
            p,
            q,
            width,
            color,
            kind === "route" || kind === "blocked"
              ? 15
              : kind === "major"
                ? 0.24
                : 0.13,
          );
          if (!overview && kind === "major" && len > 4) {
            line(p, q, width - 2, "#626a71", 0.3);
            for (let d = 0; d < len; d += 10) {
              const at = (a: number) => [
                p[0] + ((q[0] - p[0]) * a) / len,
                p[1] + ((q[1] - p[1]) * a) / len,
              ];
              line(at(d), at(Math.min(d + 4, len)), 0.28, "#fafbfa", 0.4);
            }
          }
        }
      }
      for (const [color, gs] of Object.entries(geometries) as any) {
        const g = mergeGeometries(gs);
        if (g) {
          const mesh = new T.Mesh(
            g,
            new T.MeshStandardMaterial({
              color,
              side: T.DoubleSide,
              roughness: 0.92,
            }),
          );

          if (color === palette.major || color === palette.road)
            mesh.name = "asphalt";
          mesh.receiveShadow = !overview;
          scene.add(mesh);
        }
        gs.forEach((x: any) => x.dispose());
        gs.length = 0;
      }
      if (!overview) {
        city.finish(scene);
        renderer.shadowMap.needsUpdate = true;
      }
      demo = createDemo(
        scene,
        features,
        xy,
        site,
        close,
        overview,
        controls,
        camera,
        renderer,
        sun,
        sky,
        base,
        el,
        reset,
        notify,
      );
    }
    const abort = new AbortController();
    load().catch((e) => {
      if (!stop) error(e.message);
    });
    let last = 0,
      prev = performance.now(),
      initialized = false;
    function draw(now: number) {
      frame = requestAnimationFrame(draw);
      if (now - last < 16) return;
      last = now;
      const W = el.clientWidth,
        H = el.clientHeight;
      if (!W || !H) return;
      if (canvas.style.width !== W + "px" || canvas.style.height !== H + "px") {
        renderer.setSize(W, H);
        camera.aspect = W / H;
        camera.updateProjectionMatrix();
        if (!initialized || ((overview || !close) && !config.current.key))
          reset();
        initialized = true;
      }
      clock.current += Math.max(0, Math.min(0.25, (now - prev) / 1000));
      prev = now;
      const time = clock.current;

      rail.update(time);
      if (geo) {
        const d = dist.at(-1)! * ((time / (geo.minutes * 60)) % 1);
        let i = 1;
        while (dist[i] <= d && i < dist.length - 1) i++;
        const [x, z] = path[i - 1],
          u = (d - dist[i - 1]) / (dist[i] - dist[i - 1] || 1);
        beacon.position.set(
          x + u * (path[i][0] - x),
          overview ? 110 : 2,
          z + u * (path[i][1] - z),
        );
      }
      demo?.(time, config.current, sensorData.current.rows);
      controls.update();
      renderer.render(scene, camera);
      const live = sensorData.current;
      const reserved: number[][] = [];
      const visibleHomes = new Set<number>();
      for (const [id, pin] of homeButtons)
        if (!live.homes.some((h) => h.id === id)) {
          pin.remove();
          homeButtons.delete(id);
        }
      for (const h of live.homes) {
        const loc =
          live.placing && live.house === h.id ? live.preview : h.location;
        if (close || (!overview && loc.site !== site)) continue;
        const coords = point(loc);
        if (!coords) continue;
        const [x, z] = xy(coords);
        homePos.set(x, coords[2] + 3, z).project(camera);
        if (
          Math.max(
            Math.abs(homePos.x),
            Math.abs(homePos.y),
            Math.abs(homePos.z),
          ) >= 1
        )
          continue;
        let pin = homeButtons.get(h.id);
        if (!pin) {
          pin = document.createElement("button");
          pin.className = "civic-roof";
          pin.onclick = () => chooseHouse(h.id);
          el.appendChild(pin);
          homeButtons.set(h.id, pin);
        }
        pin.hidden = false;
        visibleHomes.add(h.id);
        const text = "Home " + h.number;
        if (pin.textContent !== text) pin.textContent = text;
        reserved.push([
          ((homePos.x + 1) * W) / 2,
          ((1 - homePos.y) * H) / 2 - 10,
        ]);
        pin.style.zIndex = h.id === live.house ? "5" : "4";
        pin.style.left = ((homePos.x + 1) * W) / 2 + "px";
        pin.style.top = ((1 - homePos.y) * H) / 2 + "px";
      }
      for (const [id, pin] of homeButtons)
        if (!visibleHomes.has(id)) pin.hidden = true;
      updateSensors?.(
        camera,
        W,
        H,
        time,
        live.rows,
        live.sensor,
        live.readings,
        live.heat,
        reserved,
        live.delays,
      );
      const occupied: number[][] = [];
      const v = new T.Vector3();
      for (const { e, point } of labels) {
        v.copy(point).project(camera);
        const x = ((v.x + 1) * W) / 2,
          y = ((1 - v.y) * H) / 2 - (overview ? 8 : 26);
        const width = Math.min(90, 10 + e.textContent!.length * 3.55);
        e.hidden =
          Math.abs(v.z) > 1 ||
          x < width ||
          x > W - width ||
          y < 30 ||
          y > H - 26 ||
          occupied.some(
            ([a, b, w]) => Math.abs(a - x) < w + width && Math.abs(b - y) < 28,
          );
        if (e.hidden) continue;
        occupied.push([x, y, width]);
        e.style.left = x + "px";
        e.style.top = y + "px";
      }
    }
    frame = requestAnimationFrame(draw);
    return () => {
      stop = true;
      abort.abort();
      cancelAnimationFrame(frame);
      controls.dispose();
      scene.traverse((n: any) => {
        n.geometry?.dispose();
        n.material?.map?.dispose();
        n.material?.dispose();
        if (n.isInstancedMesh) n.dispose();
      });
      sun.shadow.dispose();
      renderer.dispose();
      el.replaceChildren();
    };
  }, [at, geo, first.site, first.building]);
  function navigate(key: string) {
    if (!Object.hasOwn(areas, key))
      configure({ ...defaults, night: options.night });
    if (!Object.hasOwn(areas, key)) place(false);
    notify(undefined);
    if (Object.hasOwn(areas, key)) {
      changeArea(key as Area);
      return;
    }
    for (const l of lines) {
      const i = l.stops.findIndex((s) => s.key === key);
      if (i >= 0) {
        focus(l.id, i);
        return;
      }
    }
    showReadings(false);
    select("");
    view("city");
    change(key === "base" || key === "alternate" ? key : "off");
  }
  return (
    <section
      className={
        "sim-map" +
        (readings ? " show-readings" : "") +
        (active ? " demonstrating" : "") +
        (heat ? " thermal" : "")
      }
      aria-label="Bengaluru 3D city"
    >
      <div className="sim-view" ref={mount} />
      <div className="city-tools" role="group" aria-label="Map controls">
        <button
          aria-pressed={overview && !geo}
          onClick={() => navigate("city")}
        >
          City overview
        </button>
        <button
          aria-pressed={readings}
          onClick={() => {
            if (close) {
              changeArea(site);
            } else showReadings(!readings);
          }}
        >
          Sensors
        </button>
        <select
          aria-label="Neighbourhood"
          value={mode === "area" ? site : ""}
          onChange={(e) => navigate(e.target.value)}
        >
          <option value="" disabled>
            Neighbourhood
          </option>
          <optgroup label="Neighbourhoods">
            {Object.entries(areas).map(([key, a]) => (
              <option key={key} value={key}>
                {a[0]}
              </option>
            ))}
          </optgroup>
          {lines.map((l) => (
            <optgroup key={l.name} label={l.name + " Line"}>
              {l.stops.map((s) => (
                <option key={s.key} value={s.key}>
                  {short(s.name)}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        <select
          aria-label="Road route"
          value={route}
          onChange={(e) => navigate(e.target.value)}
        >
          <option value="off">Road route off</option>
          <option value="base">Primary route</option>
          <option value="alternate">Alternate route</option>
        </select>
      </div>
      <div className="city-live">
        <button onClick={() => props.go("/")}>Back to CIVIC</button>
        <select
          aria-label="Live sensor"
          value={homes ? "" : sensor}
          onChange={(e) => {
            const id = e.target.value;
            if (id.startsWith("D")) changeArea(first.site as Area);
            else if (mode !== "area") changeArea(site);
            showReadings(true);
            place(false);
            select(id);
          }}
        >
          <option value="">Sensors ({rows.length})</option>
          {rows.map((d) => (
            <option key={d.manifest.id} value={d.manifest.id}>
              {d.manifest.id} {d.manifest.name} /{" "}
              {d.transmission || d.faults.join(", ") || d.health}
            </option>
          ))}
        </select>
        <button
          onClick={() => {
            showReadings(true);
            setHeat(!heat);
          }}
          aria-pressed={heat}
        >
          Heat map
        </button>
        {heat && (
          <select
            aria-label="Heat layer"
            value={delay ? "latency" : "health"}
            onChange={(e) => setDelay(e.target.value === "latency")}
          >
            <option value="health">Health</option>
            <option value="latency">Latency</option>
          </select>
        )}
        <button onClick={() => chooseHouse(house)}>Homes</button>
        {active && key.endsWith("Emergency request") && (
          <select
            aria-label="Route optimization"
            value={options.fast ? "fast" : "short"}
            onChange={(e) =>
              configure({
                ...options,
                fast: e.target.value === "fast",
                revision: options.revision + 1,
              })
            }
          >
            <option value="fast">Fastest</option>
            <option value="short">Shortest</option>
          </select>
        )}
        {active && config.current.barrier !== "clear" && (
          <input
            aria-label="Obstacle position"
            type="range"
            style={{ width: 100 }}
            min={30}
            max={85}
            value={options.position * 100}
            onChange={(e) =>
              configure({ ...options, position: Number(e.target.value) / 100 })
            }
          />
        )}
        <button
          onClick={() => configure({ ...options, night: !options.night })}
        >
          {options.night ? "Day" : "Night"}
        </button>
      </div>
      <div className="city-status">
        {props.zones
          .filter((z) => z.offline || z.paused)
          .map((z) => (
            <strong key={z.zone}>
              {z.zone} {z.offline ? "offline" : "paused"}
            </strong>
          ))}
        {affected.map((d) => (
          <button
            key={d.manifest.id}
            onClick={() => trigger.current(d.manifest.id)}
          >
            {d.manifest.id} /{" "}
            {d.transmission || d.faults.join(", ") || d.health}
          </button>
        ))}
        {active && report && (
          <span>
            Simulation / {report.phase} {report.detail}
          </span>
        )}
        {heat && delay && (
          <span>
            Delivery / green under 250 ms, amber under 1 s, red 1 s or more,
            grey no fresh packet
          </span>
        )}
        {heat && !delay && (
          <span>
            Health / green normal, amber warning, red fault or offline, grey
            unknown
          </span>
        )}
      </div>
      <Inspector
        props={props}
        d={selected}
        bill={bill}
        site={site}
        locate={locate}
        house={house}
        choose={chooseHouse}
        placing={placing}
        place={place}
        preview={preview}
        select={(id) => trigger.current(id)}
        active={homes}
      />
      {err && <strong role="alert">{err}</strong>}
      <a
        href="https://www.openstreetmap.org/copyright"
        target="_blank"
        rel="noreferrer"
      >
        © OpenStreetMap contributors · ODbL
      </a>
    </section>
  );
}
