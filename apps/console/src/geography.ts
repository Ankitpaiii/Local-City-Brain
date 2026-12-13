import * as T from "three";
import data from "./koramangala.json" with { type: "json" };
import { points } from "./route";

// Local units are ten metres. Match Web Mercator at the centre latitude.
export function geography(scene: T.Scene, host: HTMLElement) {
  const n = 2 ** 17,
    x = ((data.lon + 180) * n) / 360,
    y =
      ((1 - Math.asinh(Math.tan((data.lat * Math.PI) / 180)) / Math.PI) * n) /
      2;
  const count = 8,
    i0 = Math.round(x) - 4,
    j0 = Math.round(y) - 4,
    step = (360 / n) * 10849,
    left = (i0 - x) * step,
    top = (j0 - y) * step,
    size = count * step;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = count * 256;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#dddcd3";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 4;
  ctx.beginPath();
  for (const [a, b] of data.links) {
    ctx.moveTo(
      ((points[a][0] - left) * 256) / step,
      ((points[a][1] - top) * 256) / step,
    );
    ctx.lineTo(
      ((points[b][0] - left) * 256) / step,
      ((points[b][1] - top) * 256) / step,
    );
  }
  ctx.stroke();
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  const ground = new T.Mesh(
    new T.PlaneGeometry(size, size),
    new T.MeshBasicMaterial({ map }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(left + size / 2, 0, top + size / 2);
  scene.add(ground);
  const verts: number[] = [],
    uv: number[] = [],
    colors: number[] = [];
  function vertex(p: T.Vector2, h: number, c: number) {
    verts.push(p.x, h, p.y);
    uv.push((p.x - left) / size, 1 - (p.y - top) / size);
    colors.push(c, c, c);
  }
  for (const [outline, floors] of data.buildings as [
    number[][],
    number | null,
  ][]) {
    const ring = outline.map(([x, y]) => new T.Vector2(x, y));
    if (ring[0].equals(ring[ring.length - 1])) ring.pop();
    const h = (floors || 2) * 0.33;
    for (const tri of T.ShapeUtils.triangulateShape(ring, []))
      for (const i of tri) vertex(ring[i], h, 1);
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length],
        shade = 0.42 + (0.22 * Math.abs(a.y - b.y)) / (a.distanceTo(b) || 1);
      // Sample slightly toward the wall midpoint to avoid pulling road pixels up tall facades.
      const middle = a.clone().lerp(b, 0.5);
      const inset = (p: T.Vector2) => p.clone().lerp(middle, 0.65);
      const wall = (p: T.Vector2, y: number, c: number) => {
        vertex(p, y, c);
        const q = inset(p);
        uv.splice(-2, 2, (q.x - left) / size, 1 - (q.y - top) / size);
      };
      wall(a, 0, 0.16);
      wall(b, 0, 0.16);
      wall(b, h, shade);
      wall(a, 0, 0.16);
      wall(a, h, shade);
      wall(b, h, shade);
    });
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(verts, 3));
  geo.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  geo.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  const buildings = new T.Mesh(
    geo,
    new T.MeshBasicMaterial({ map, side: T.DoubleSide, vertexColors: true }),
  );
  scene.add(buildings);
  const label = host.querySelector<HTMLElement>("[data-photo]")!;
  let loaded = 0,
    failed = 0,
    timer = 0;
  const images: HTMLImageElement[] = [];
  function update() {
    label.textContent =
      loaded === count * count
        ? "Aerial imagery"
        : failed + loaded === count * count
          ? loaded
            ? "Partial aerial coverage"
            : "Offline street map"
          : "Loading imagery";
    if (!timer)
      timer = window.setTimeout(() => {
        map.needsUpdate = true;
        timer = 0;
      }, 120);
  }
  for (let j = 0; j < count; j++)
    for (let i = 0; i < count; i++) {
      const img = new Image();
      images.push(img);
      img.crossOrigin = "anonymous";
      img.onload = () => {
        ctx.drawImage(img, i * 256, j * 256, 256, 256);
        loaded++;
        update();
      };
      img.onerror = () => {
        failed++;
        update();
      };
      img.src =
        "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/17/" +
        (j0 + j) +
        "/" +
        (i0 + i);
    }
  return {
    buildings,
    dispose() {
      for (const img of images) img.onload = img.onerror = null;
      clearTimeout(timer);
      map.dispose();
    },
  };
}
