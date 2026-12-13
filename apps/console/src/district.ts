import * as T from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import {
  points,
  siteIds,
  start,
  end,
  duration,
  distance,
  plan,
  Conditions,
} from "./route";
import { geography } from "./geography";
export const sites: Record<string, number[]> = Object.fromEntries(
  Object.entries(siteIds).map(([id, n]) => [
    id,
    [points[n][0], 1, points[n][1]],
  ]),
);
Object.assign(sites,{D1:[-55,1,-11],D2:[-32,1,-10],D3:[-9,1,-9]});
export function mount(
  el: HTMLDivElement,
  state: () => Conditions,
  report: (path: string[], eta: number, done: boolean) => void,
) {
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.6));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  const canvas = renderer.domElement;
  el.prepend(canvas);
  const scene = new T.Scene(),
    camera = new T.OrthographicCamera(-60, 60, 40, -40, 0.1, 500);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.maxPolarAngle = 1.17;
  controls.minZoom = 0.87;
  controls.maxZoom = 6;
  controls.screenSpacePanning = false;
  const map = geography(scene, el);
  let tracking = false;
  function reset(top = false) {
    tracking = false;
    map.buildings.visible = !top;
    camera.position.set(
      ...((top ? [-9, 120, 5.01] : [-6, 100, 98]) as [number, number, number]),
    );
    controls.target.set(-9, 0, 5);
    camera.zoom = 1;
    camera.updateProjectionMatrix();
    controls.update();
  }
  reset();
  const resize = new ResizeObserver(() => {
    const w = el.clientWidth,
      h = el.clientHeight;
    if (!w || !h) return;
    const half = Math.max(61, (45 * w) / h);
    camera.left = -half;
    camera.right = half;
    camera.top = (half * h) / w;
    camera.bottom = -camera.top;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  });
  resize.observe(el);
  scene.add(new T.HemisphereLight(0xfffafa, 0xf4dfcc, 2));
  const sun = new T.DirectionalLight(0xfff4dd, 2.2);
  sun.position.set(-32, 55, 23);
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, {
    left: -65,
    right: 65,
    top: 58,
    bottom: -58,
    near: 0.5,
    far: 155,
  });
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.normalBias = 0.035;
  scene.add(sun);
  const cube = new T.BoxGeometry(),
    white = "#ffffff",
    glass = "#455454",
    red = "#fe381f";
  const van = new T.Group();
  scene.add(van);
  van.scale.setScalar(0.5);
  function part(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    l: number,
    color: string,
  ) {
    const m = new T.Mesh(cube, new T.MeshStandardMaterial({ color }));
    m.position.set(x, y, z);
    m.scale.set(w, h, l);
    m.castShadow = true;
    van.add(m);
    return m;
  }
  part(-0.52, 1.38, 0, 3.05, 2.06, 1.93, white);
  part(1.54, 0.97, 0, 1.27, 1.22, 1.86, white);
  part(1.4, 1.84, 0, 0.96, 0.64, 1.8, glass);
  for (const s of [-1, 1]) {
    part(0, 0.96, s * 0.98, 4, 0.25, 0.04, red);
    for (const x of [-1.24, 1.39])
      part(x, 0.55, s * 0.92, 0.69, 0.68, 0.28, "#494643");
    for (const [w, h] of [
      [0.9, 0.25],
      [0.25, 0.9],
    ])
      part(-0.48, 1.74, s * 0.98, w, h, 0.04, red);
  }
  for (const [w, l] of [
    [1.28, 0.35],
    [0.35, 1.28],
  ])
    part(-0.55, 2.43, 0, w, 0.07, l, red);
  const light = part(1.05, 2.28, 0, 0.45, 0.24, 1.48, red);
  const halo = new T.Mesh(
    new T.RingGeometry(2.7, 3.05, 48),
    new T.MeshBasicMaterial({ color: "#ec3922", transparent: true }),
  );
  halo.rotation.x = -Math.PI / 2;
  halo.position.y = 0.34;
  van.add(halo);
  const barrier = new T.Mesh(
    cube,
    new T.MeshStandardMaterial({ color: "#e1391b" }),
  );
  barrier.position.fromArray(sites.A3);
  barrier.scale.set(0.5, 1.6, 4.4);
  scene.add(barrier);
  const pathMat = new T.MeshBasicMaterial({
      color: "#ff5427",
      depthTest: false,
      depthWrite: false,
    }),
    route = new T.Group();
  scene.add(route);
  const pins = Array.from(el.querySelectorAll<HTMLElement>("[data-site]"));
  const vec = new T.Vector3();
  let node = start,
    next = "",
    progress = 0,
    playing = false,
    prev = 0,
    frame = 0,
    last = "",
    update = 0,
    heading = 0;
  function clear() {
    for (const o of [...route.children]) {
      (o as T.Mesh).geometry.dispose();
      route.remove(o);
    }
  }
  function animate(ms: number) {
    const dt = Math.min(0.1, (ms - prev) / 1000);
    prev = ms;
    const c = state();
    barrier.visible = c.closed.has(siteIds.A3);
    halo.material.opacity = 0.62 + 0.3 * Math.sin(ms / 260);
    if (playing && node !== end) {
      if (!next) next = plan(node, c).path[1] || "";
      if (next && !c.closed.has(next)) {
        const [x, z] = points[node],
          [u, v] = points[next];
        const time = duration(node, next, c);
        progress = Math.min(1, progress + (dt * 6) / time);
        heading = -Math.atan2(v - z, u - x);
        van.rotation.y +=
          Math.atan2(
            Math.sin(heading - van.rotation.y),
            Math.cos(heading - van.rotation.y),
          ) * Math.min(1, dt * 12);
        if (progress >= 1) {
          node = next;
          next = "";
          progress = 0;
        }
      }
    }
    const [x, z] = points[node],
      [u, v] = points[next || node];
    van.position.set(x + (u - x) * progress, 0.65, z + (v - z) * progress);
    light.material.emissive.setHex(
      playing && node !== end && Math.floor(ms / 300) % 2 ? 0xff3620 : 0,
    );
    if (ms - update > 180) {
      update = ms;
      const p = c.closed.has(next)
          ? { path: [], seconds: Infinity }
          : plan(next || node, c),
        ids = next && p.path.length ? [node, ...p.path] : p.path,
        key = ids.join();
      if (key !== last) {
        last = key;
        clear();
        for (let j = 1; j < ids.length; j++) {
          const a = points[ids[j - 1]],
            b = points[ids[j]];
          const m = new T.Mesh(
            new T.BoxGeometry(distance(ids[j - 1], ids[j]) + 0.28, 0.055, 0.46),
            pathMat,
          );
          m.rotation.y = -Math.atan2(b[1] - a[1], b[0] - a[0]);
          m.renderOrder = 1;
          m.position.set((a[0] + b[0]) / 2, 0.31, (a[1] + b[1]) / 2);
          route.add(m);
        }
      }
      report(
        ids,
        p.seconds + (next ? (1 - progress) * duration(node, next, c) : 0),
        node === end,
      );
    }
    if (tracking) {
      vec
        .copy(van.position)
        .sub(controls.target)
        .multiplyScalar(Math.min(1, dt * 6));
      controls.target.add(vec);
      camera.position.add(vec);
      camera.zoom += (2.6 - camera.zoom) * Math.min(1, dt * 5);
      camera.updateProjectionMatrix();
    }
    controls.update();
    renderer.render(scene, camera);
    for (const pin of pins) {
      const id = pin.dataset.site!;
      const [a, b, d] = sites[id] || [points[end][0], 1, points[end][1]];
      vec.set(a, b + 0.75, d).project(camera);
      pin.style.transform =
        "translate(" +
        ((vec.x + 1) * canvas.clientWidth) / 2 +
        "px," +
        ((1 - vec.y) * canvas.clientHeight) / 2 +
        "px) translate(-50%,-100%)";
    }
    frame = requestAnimationFrame(animate);
  }
  frame = requestAnimationFrame(animate);
  controls.addEventListener("start", () => (tracking = false));
  return {
    reset,
    follow: () => (tracking = true),
    zoom: (k: number) => {
      tracking = false;
      camera.zoom = T.MathUtils.clamp(camera.zoom * k, 0.87, 6);
      camera.updateProjectionMatrix();
    },
    play: (v: boolean) => (playing = v),
    restart: () => {
      node = start;
      next = "";
      progress = 0;
      playing = false;
      van.rotation.y = 0;
      last = "";
    },
    dispose: () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      controls.dispose();
      scene.traverse((o) => {
        if (o instanceof T.Mesh) {
          o.geometry.dispose();
          o.material.dispose();
          if (o instanceof T.InstancedMesh) o.dispose();
        }
      });
      map.dispose();
      sun.shadow.dispose();
      pathMat.dispose();
      renderer.dispose();
      canvas.remove();
    },
  };
}
