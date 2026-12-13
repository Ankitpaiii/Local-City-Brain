import * as T from "three";

type Point = [number, number];

// Four storeys of repeatable windows. Bake recesses, mullions and blinds into
// mipmapped textures so a distant tower costs no more draws than a low-rise.
function frontage(glass: boolean) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext("2d")!;
  function rect(x: number, y: number, w: number, h: number, c: string) {
    ctx.fillStyle = c;
    ctx.fillRect(x, y, w, h);
  }
  rect(0, 0, 512, 512, "#ffffff");
  for (let row = 0; row < 4; row++)
    for (let col = 0; col < 4; col++) {
      const x = col * 128,
        y = row * 128;
      const left = glass ? 3 : 23,
        top = glass ? 6 : 22,
        width = 128 - left * 2,
        height = glass ? 109 : 72;
      rect(x, y, 128, 5, "#c3c9cb");
      rect(x + left - 4, y + top - 4, width + 8, height + 8, "#c1cbd0");
      rect(x + left, y + top, width, height, "#384a56");
      const pane = ctx.createLinearGradient(0, y + top, 0, y + top + height);
      const n = (row * 17 + col * 7 + row * col) % 5;
      pane.addColorStop(
        0,
        ["#85abbf", "#91bbcd", "#748e9c", "#abc2ce", "#668b9d"][n],
      );
      pane.addColorStop(1, glass ? "#52748a" : "#334a59");
      ctx.fillStyle = pane;
      ctx.fillRect(x + left + 3, y + top + 3, width - 6, height - 6);
      if (n === 2 && !glass)
        rect(x + left + 4, y + top + 3, width - 8, 34, "#d4d8d5");
      rect(x + 62, y + top, 4, height, "#dee4e5");
      rect(x + left, y + top + 17, width, 3, "#445460");
      rect(x + left - 5, y + top + height + 3, width + 10, 4, "white");
      rect(x + left - 4, y + top + height + 7, width + 9, 4, "#a9b2b6");
      if (!glass && col % 2 === 1) {
        rect(x + 3, y + 85, 122, 20, "#7f949e");
        for (let k = 0; k < 122; k += 12)
          rect(x + 3 + k, y + 85, 2, 20, "#edf3f3");
        rect(x + 1, y + 103, 126, 9, "#fafafa");
        rect(x + 1, y + 112, 126, 6, "#b7bec0");
      }
    }
  const map = new T.CanvasTexture(canvas);
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

// One indexed buffer per surface type. Roofs and walls follow each actual
// footprint; the storey count and architectural details are simulated.
function surface() {
  const positions: number[] = [],
    colors: number[] = [],
    uv: number[] = [],
    indices: number[] = [];
  function vertex(
    x: number,
    y: number,
    z: number,
    c: T.Color,
    u = 0,
    v = 0,
    light = 1,
  ) {
    positions.push(x, y, z);
    colors.push(c.r * light, c.g * light, c.b * light);
    uv.push(u, v);
  }
  function wall(
    a: Point,
    b: Point,
    lo: number,
    hi: number,
    tint: T.Color,
    span: number,
    floors: number,
  ) {
    const i = positions.length / 3;
    vertex(a[0], lo, a[1], tint, 0, 0, 0.71);
    vertex(b[0], lo, b[1], tint, span, 0, 0.71);
    vertex(b[0], hi, b[1], tint, span, floors);
    vertex(a[0], hi, a[1], tint, 0, floors);
    indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  function finish(scene: T.Scene, map: T.Texture | null) {
    if (!indices.length) {
      map?.dispose();
      return;
    }
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
    g.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
    if (map) g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
    g.setIndex(indices);
    g.computeVertexNormals();
    const material = new T.MeshLambertMaterial({
      vertexColors: true,
      side: T.DoubleSide,
      map,
      shadowSide: T.DoubleSide,
    });
    const mesh = new T.Mesh(g, material);
    mesh.castShadow = mesh.receiveShadow = true;
    scene.add(mesh);
    positions.length = colors.length = uv.length = indices.length = 0;
  }
  return { positions, vertex, wall, indices, finish };
}
function instances(geometry: T.BufferGeometry) {
  const matrices: T.Matrix4[] = [],
    colors: T.Color[] = [];
  const object = new T.Object3D();
  function place(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: string,
    angle = 0,
  ) {
    object.position.set(x, y, z);
    object.scale.set(w, h, d);
    object.rotation.y = angle;
    object.updateMatrix();
    matrices.push(object.matrix.clone());
    colors.push(new T.Color(color));
  }
  function finish(scene: T.Scene) {
    if (!matrices.length) {
      geometry.dispose();
      return;
    }
    const mesh = new T.InstancedMesh(
      geometry,
      new T.MeshStandardMaterial({ flatShading: true }),
      matrices.length,
    );
    matrices.forEach((m, i) => {
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, colors[i]);
    });
    mesh.castShadow = mesh.receiveShadow = true;
    scene.add(mesh);
    matrices.length = colors.length = 0;
  }
  return { place, finish };
}
export function streetscape() {
  const masonry = surface(),
    office = surface(),
    roofs = surface();
  const boxes = instances(new T.BoxGeometry()),
    drums = instances(new T.CylinderGeometry(0.5, 0.5, 1, 10));
  const crowns = instances(new T.IcosahedronGeometry(1, 1));
  const paints = [
    "#f8f9f7",
    "#dfebf2",
    "#f3f4ef",
    "#d9e6df",
    "#fafafa",
    "#c9d4dc",
    "#eff2f7",
  ];
  const concrete = [
    "#dedfdd",
    "#c8cfd0",
    "#f3f5f4",
    "#b8c3ca",
    "#d9dcd9",
    "#ced6dd",
  ];
  const trim = new T.Color("#f3f6f6");
  function building(path: Point[], h: number, id: number) {
    const contour = path.map(([x, z]) => new T.Vector2(x, z));
    const faces = T.ShapeUtils.triangulateShape(contour, []);
    if (!faces.length) return;
    const start = roofs.positions.length / 3;
    const roof = new T.Color(concrete[id % concrete.length]);
    const glass = h > 24 && id % 3 !== 0;
    const paint = new T.Color(glass ? "#e4f0f7" : paints[id % paints.length]);
    const near = Math.hypot(...path[0]) < 550;
    for (const a of contour) roofs.vertex(a.x, h, a.y, roof);
    let best = 0,
      center: Point = path[0],
      angle = 0;
    for (const [i, a] of contour.entries()) {
      const b = contour[(i + 1) % contour.length],
        len = a.distanceTo(b);
      if (len < 0.01) continue;
      const from = path[i],
        to = path[(i + 1) % contour.length];
      if (len > best) {
        angle = Math.atan2(a.y - b.y, b.x - a.x);
        best = len;
      }
      const bays = Math.max(1, Math.round(len / (glass ? 2.7 : 3.6)));
      const wall = len < 1.65 ? roofs : glass ? office : masonry;
      wall.wall(from, to, 0, h, paint, bays / 4, h / 12.4);
    }
    let largest = 0;
    for (const [a, b, c] of faces) {
      roofs.indices.push(start + c, start + b, start + a);
      const A = contour[a],
        B = contour[b],
        C = contour[c];
      const area = Math.abs(
        (B.x - A.x) * (C.y - A.y) - (C.x - A.x) * (B.y - A.y),
      );
      if (area > largest) {
        largest = area;
        center = [(A.x + B.x + C.x) / 3, (A.y + B.y + C.y) / 3];
      }
    }
    if (!near || largest < 14) return;
    for (let i = 0; i < contour.length; i++) {
      const a = contour[i],
        b = contour[(i + 1) % contour.length];
      if (a.distanceToSquared(b) > 0.1)
        roofs.wall(
          path[i],
          path[(i + 1) % contour.length],
          h,
          h + 0.68,
          trim,
          0,
          0,
        );
    }
    const [x, z] = center;
    if (largest > 32) {
      boxes.place(x, h + 1.18, z, 3.2, 2.36, 2.6, "#d1d8dc", angle);
      boxes.place(x, h + 2.46, z, 3.5, 0.2, 2.9, "#f5f7fa", angle);
    }
    const top = h + (largest > 32 ? 2.56 : 0);
    if (id % 3 === 0) {
      drums.place(x, top + 0.74, z, 1.55, 1.48, 1.55, "#394953");
      drums.place(x, top + 1.51, z, 1.08, 0.12, 1.08, "#263c49");
    } else if (largest > 45) {
      boxes.place(x, top + 0.42, z, 1.9, 0.84, 1.12, "#8d9fa8", angle);
      drums.place(x, top + 0.87, z, 0.85, 0.08, 0.85, "#324351");
    }
  }
  function tree(x: number, z: number, seed: number) {
    const size = 2.3 + (seed % 13) * 0.16;
    const green = ["#467640", "#5b9048", "#73a653", "#3e7549", "#87ae56"];
    drums.place(x, 2, z, 0.42, 4, 0.42, "#665e53");
    crowns.place(
      x,
      3.7 + size * 0.42,
      z,
      size,
      size * 1.08,
      size,
      green[seed % 5],
      seed,
    );
    crowns.place(
      x + size * 0.52,
      4 + size * 0.68,
      z - size * 0.21,
      size * 0.78,
      size * 0.86,
      size * 0.8,
      green[(seed + 2) % 5],
      seed * 0.4,
    );
  }
  // A metre-scale occupancy mask keeps crowns off carriageways, including
  // adjacent lanes and intersections, without querying every road per tree.
  function plant(
    features: [string, Point[], unknown, number][],
    radius: number,
  ) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = radius * 2;
    const ctx = canvas.getContext("2d")!;
    ctx.translate(radius, radius);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const [kind, path] of features) {
      if (kind === "park" || !path.length) continue;
      ctx.beginPath();
      for (const [x, z] of path) ctx.lineTo(x, z);
      if (kind === "building" || kind === "water") ctx.fill();
      ctx.lineWidth = kind === "major" ? 19 : kind === "road" ? 11 : 6;
      ctx.stroke();
    }
    const pixels = ctx.getImageData(0, 0, radius * 2, radius * 2).data;
    const used = new Set<number>();
    function candidate(x: number, z: number, seed: number) {
      if (Math.hypot(x, z) >= radius - 1) return;
      const index =
        (Math.floor(z) + radius) * radius * 2 + Math.floor(x) + radius;
      const key = Math.floor(x / 5) * 4096 + Math.floor(z / 5);
      if (pixels[index * 4 + 3] || used.has(key)) return;
      used.add(key);
      tree(x, z, seed);
    }
    for (const [kind, path, , id] of features) {
      if (kind !== "road" && kind !== "major") continue;
      for (let i = 1; i < path.length; i++) {
        const [x, z] = path[i - 1],
          dx = path[i][0] - x,
          dz = path[i][1] - z;
        const length = Math.hypot(dx, dz);
        if (length < 5 || Math.hypot(x, z) > radius + length) continue;
        for (let at = (id + i * 7) % 13; at < length; at += 15) {
          const seed = id + i * 31 + at;
          if (kind === "road" && seed % 3 !== 0) continue;
          const side = (seed % 2 ? 1 : -1) * (kind === "major" ? 12 : 8);
          candidate(
            x + (dx * at + dz * side) / length,
            z + (dz * at - dx * side) / length,
            seed,
          );
        }
      }
    }
    // Small, irregular stands of trees on open plots.
    let seed = 373;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < radius * 0.65; i++) {
      const x = (random() * 2 - 1) * radius,
        z = (random() * 2 - 1) * radius;
      for (let j = 0; j < 7; j++)
        candidate(x + random() * 28, z + random() * 22, seed);
    }
  }
  function finish(scene: T.Scene) {
    masonry.finish(scene, frontage(false));
    office.finish(scene, frontage(true));
    roofs.finish(scene, null);
    boxes.finish(scene);
    drums.finish(scene);
    crowns.finish(scene);
  }
  return { building, plant, finish };
}

export function groundCover(width: number) {
  const c = document.createElement("canvas");
  c.width = c.height = 512;
  const context = c.getContext("2d")!;
  context.fillStyle = "#bbc4b1";
  context.fillRect(0, 0, 512, 512);
  let seed = 19;
  function rand() {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  }
  for (let i = 0; i < 6200; i++) {
    const x = rand() * 512,
      y = rand() * 512,
      r = i < 250 ? 8 + rand() * 65 : rand() * 4;
    context.fillStyle =
      rand() > 0.5 ? "rgba(106,144,85,.08)" : "rgba(241,243,239,.10)";
    for (const u of [x, x + (x > 256 ? -512 : 512)])
      for (const v of [y, y + (y > 256 ? -512 : 512)]) {
        context.beginPath();
        context.arc(u, v, r, 0, Math.PI * 2);
        context.fill();
      }
  }
  const map = new T.CanvasTexture(c);
  map.colorSpace = T.SRGBColorSpace;
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.repeat.set(width / 160, width / 160);
  return map;
}
