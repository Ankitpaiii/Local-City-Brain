import * as T from "three";
import { batch, pose } from "./vehicles";
import type { Graph, Pose } from "./roads";

function radial() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const c = canvas.getContext("2d")!,
    g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, "#fff");
  g.addColorStop(0.35, "#ffffff9c");
  g.addColorStop(1, "#ffffff00");
  c.fillStyle = g;
  c.fillRect(0, 0, 64, 64);
  return new T.CanvasTexture(canvas);
}

export function lighting(scene: T.Scene, graph: Graph) {
  const poles = batch(scene, new T.BoxGeometry(), 36000);
  const light = batch(scene, new T.BoxGeometry(), 12000, true);
  const pools = batch(
    scene,
    new T.PlaneGeometry().rotateX(-Math.PI / 2),
    12000,
    true,
    0.72,
  );
  const bulbs = batch(
    scene,
    new T.PlaneGeometry().rotateX(-Math.PI / 2),
    12000,
    true,
    0.94,
  );
  for (const b of [pools, bulbs]) {
    b.mesh.material.map = radial();
    b.mesh.material.blending = T.AdditiveBlending;
  }
  const used = new Set<string>();
  for (const { road, major } of graph.lanes) {
    const n = Math.ceil(road.length / (major ? 26 : 35));
    for (let i = 0; i < n; i++) {
      const d = ((i + 0.5) * road.length) / n;
      const p = road.at(d, major ? 7.7 : 3.75);
      const key = Math.round(p.x / 9) + "/" + Math.round(p.z / 9);
      if (used.has(key) || Math.hypot(p.x, p.z) > 1200) continue;
      used.add(key);
      const h = major ? 8 : 6;
      poles.put(p, h / 2, 0.19, h, 0.19, "#435160");
      poles.put(p, h, 2.15, 0.17, 0.17, "#627080", -1);
      poles.put(p, h - 0.17, 1.32, 0.27, 0.64, "#303b4d", -2);
      light.put(p, h - 0.36, 1.3, 0.22, 0.59, "#fff5ce", -2);
      pools.put(
        p,
        0.57,
        major ? 19 : 12,
        1,
        major ? 29 : 22,
        "#ffd385",
        major ? -5 : -3,
      );
      bulbs.put(p, h + 0.07, 5, 1, 5, "#ffe6ab", -2);
    }
  }
  for (const b of [light, pools, bulbs, poles]) b.finish();
  return (on: boolean, power: boolean) => {
    for (const b of [light, pools, bulbs]) b.mesh.visible = on && power;
  };
}

export function atmosphere(scene: T.Scene) {
  const offsets = Float32Array.from({ length: 3500 * 3 }, () => Math.random());
  const streaks = new Float32Array(3500 * 6);
  const geo = new T.BufferGeometry();
  const pos = new T.BufferAttribute(streaks, 3);
  geo.setAttribute("position", pos);
  const drops = new T.LineSegments(
    geo,
    new T.LineBasicMaterial({
      color: "#dff7ff",
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
    }),
  );
  drops.frustumCulled = false;
  scene.add(drops);
  const clouds = batch(scene, new T.IcosahedronGeometry(1, 1), 68, true, 0.42);
  const smoke = batch(scene, new T.IcosahedronGeometry(1, 1), 180, true, 0.27);
  function weather(
    time: number,
    rain: boolean,
    smog: boolean,
    center: Pose,
    camera: T.Camera,
    emitters: Pose[],
    night: boolean,
  ) {
    drops.visible = rain;
    clouds.mesh.visible = rain;
    smoke.mesh.visible = smog;
    if (rain) {
      const height = camera.position.y;
      for (let i = 0; i < 3500; i++) {
        const k = i * 6;
        const x = center.x + ((offsets[i * 3] * 250 + time * 7) % 250) - 125;
        const z = center.z + ((offsets[i * 3 + 1] * 250) % 250) - 125;
        const y =
          ((((offsets[i * 3 + 2] * 230 - time * 83) % 230) + 230) % 230) +
          Math.max(0, height * 0.32 - 60);
        streaks[k] = x;
        streaks[k + 1] = y;
        streaks[k + 2] = z;
        streaks[k + 3] = x - 0.63;
        streaks[k + 4] = y + 5;
        streaks[k + 5] = z;
      }
      pos.needsUpdate = true;
      clouds.reset();
      for (let i = 0; i < 36; i++) {
        const x = center.x + ((i * 83 + time * 4) % 700) - 350,
          z = center.z - 95 - ((i * 31) % 190);
        clouds.put(
          pose(x, z),
          Math.max(77, height * 0.8) + (i % 4) * 7,
          58 + (i % 5) * 10,
          13 + (i % 3) * 7,
          50,
          night ? "#45516b" : "#677d8d",
        );
      }
      // A low bank along the far side of the underpass stays visible during the close view.
      for (let i = 0; i < 24; i++) {
        const x = ((i * 13 + time * 1.7) % 132) - 66;
        clouds.put(
          pose(center.x + x, center.z - 16 + Math.sin(i) * 6),
          25 + Math.sin(i * 17) * 2,
          10 + (i % 6),
          4 + (i % 4),
          9,
          night ? "#536781" : i % 2 ? "#8494a3" : "#b4c2ce",
        );
      }
      clouds.finish();
    }
    if (smog) {
      smoke.reset();
      for (let i = 0; i < emitters.length; i++) {
        const p = emitters[i];
        for (let j = 0; j < 8; j++) {
          const u = (time * 0.34 + j / 8 + i * 0.08) % 1,
            r = 0.42 + u * 3.9;
          smoke.put(
            p,
            1.25 + u * 10,
            r,
            r * 0.78,
            r,
            "#48505a",
            u * 3,
            -3 - u * 8,
          );
        }
      }
      smoke.finish();
    }
  }
  return weather;
}
