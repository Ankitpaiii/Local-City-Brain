import React, { useEffect, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Html, Line, OrbitControls } from "@react-three/drei";
import { RotateCcw, Plus, Minus, Radio, Boxes, Move3D } from "lucide-react";
import * as T from "three";
import { Model, Board, Box } from "./models";
import { Device, Zone, names, ids } from "./client";
export function Spark({
  points,
  big = false,
}: {
  points: number[];
  big?: boolean;
}) {
  const min = Math.min(...points),
    range = Math.max(0.001, Math.max(...points) - min);
  const path = points
    .map((p, i) =>
      [
        (100 * i) / Math.max(1, points.length - 1),
        23 - (20 * (p - min)) / range,
      ].join(","),
    )
    .join(" ");
  return (
    <svg
      className={big ? "chart" : "spark"}
      viewBox="0 0 100 26"
      preserveAspectRatio="none"
      aria-label="Telemetry history"
    >
      <polygon
        points={"0,26 " + path + " 100,26"}
        fill="currentColor"
        opacity={0.09}
      />
      <polyline
        points={path}
        vectorEffect="non-scaling-stroke"
        strokeWidth={1.8}
        fill="none"
        stroke="currentColor"
        strokeLinejoin="round"
      />
    </svg>
  );
}
export function Badge({ d, open }: { d: Device; open: () => void }) {
  const m = d.manifest;
  return (
    <button
      className={"badge " + d.health+(d.transmission?" txPaused":"")}
      title={[m.location, d.result?.mode, d.health, ...(d.faults || [])].join(
        " · ",
      )}
      aria-label={m.id + " " + m.name}
      onClick={open}
    >
      <strong>
        <i />
        {m.id} {m.name}
      </strong>
      <span>
        {d.transmission?"Local "+m.metric:m.metric}{" "}
        <b>
          {d.frame?.power && d.frame?.valid ? d.frame.x + " " + m.unit : "—"}
        </b>
      </span>
      <small>
        {d.transmission || (d.faults?.length
          ? d.faults.join(", ")
          : d.health === "healthy"
            ? d.result?.mode
            : d.health)}
        {d.transmission ? null : d.brain?.active ? <b className="reserveTag">{d.brain.active} · {d.brain.phase}</b> : <Spark points={d.history} />}
      </small>
    </button>
  );
}
const support = () => {
  try {
    return !!document.createElement("canvas").getContext("webgl2");
  } catch {
    return false;
  }
};
const webgl = support();
const colors = ["#f2acb2", "#d3dc91", "#f2cf83","#f8b992"];
type Overview = {
  city: Record<string, Zone>;
  open: (d: Device) => void;
  gateway: (z: string,id?:string) => void;
};
type Pos = [number, number, number];
function Packet({ a, b }: { a: Pos; b: Pos }) {
  const ref = useRef<T.Group>(null),
    ring = useRef<T.Mesh>(null),
    start = useRef(0);
  useFrame(({ clock }) => {
    if (!ref.current || !ring.current) return;
    start.current ||= clock.elapsedTime;
    const f = Math.min(1, (clock.elapsedTime - start.current) / 1.15);
    ref.current.position.lerpVectors(
      new T.Vector3(...a),
      new T.Vector3(...b),
      f,
    );
    ref.current.visible = ring.current.visible = f < 1;
    ring.current.scale.setScalar(1 + f * 1.5);
  });
  return (
    <>
      <group ref={ref}>
        <mesh>
          <sphereGeometry args={[4, 12, 8]} />
          <meshBasicMaterial color="#92704d" />
        </mesh>
      </group>
      <mesh ref={ring} position={a}>
        <ringGeometry args={[10, 11.6, 32]} />
        <meshBasicMaterial color="#92704d" transparent opacity={0.65} />
      </mesh>
    </>
  );
}
function Camera({
  target,
  ctrl,
}: {
  target: React.MutableRefObject<Pos | null>;
  ctrl: any;
}) {
  const { camera } = useThree();
  useFrame((_, dt) => {
    if (!target.current || !ctrl.current) return;
    const goal = new T.Vector3(...target.current),
      step = 1 - Math.exp(-dt * 7);
    const old = ctrl.current.target.clone();
    ctrl.current.target.lerp(goal, step);
    camera.position.add(ctrl.current.target.clone().sub(old));
    camera.zoom = T.MathUtils.lerp(camera.zoom, 2, step);
    camera.updateProjectionMatrix();
    ctrl.current.update();
  });
  return (
    <OrbitControls
      ref={ctrl}
      makeDefault
      minZoom={0.55}
      maxZoom={4}
      enableDamping
    />
  );
}
function City({
  city,
  open,
  gateway,
  target,
}: { target: React.MutableRefObject<Pos | null> } & Overview) {
  const { width: w, height: h } = useThree((v) => v.size);
  const col = w / ids.length,
    row = (h - 137) / 3,
    scale = Math.max(22, Math.min(col / 6.65, row / 2.54, 66));
  const [hover, set] = useState("");
  const gw = (n: number): Pos => [(n - (ids.length-1)/2) * col - col * 0.18, -h / 2 + 57, 0];
  const point = (n: number, j: number): Pos => [
    (n - (ids.length-1)/2) * col - col * 0.232,
    h / 2 - 54 - row * (j + 0.5) - scale * 0.31,
    0,
  ];
  function select(d: Device, p: Pos) {
    if (target.current) return;
    target.current = p;
    setTimeout(() => {
      open(d);
      target.current = null;
    }, 460);
  }
  return (
    <>
      {ids.map((z, n) => {
        const zone = city[z];
        if (!zone) return null;
        const port = gw(n),
          devices = Object.values(zone.devices).slice(0, 3);
        const last = zone.transport.last,
          alternate = devices.flatMap(d=>d.route?.packets||[]).find(p=>p.gateway && p.gateway!==zone.routes?.home && Date.now()/1000-p.sent<6)?.gateway,
          ok = !zone.routes?.failed && !zone.offline && zone.transport.live && !zone.radio.partition;
        const hue = ok ? (zone.radio.loss ? "#d79a37" : "#b5aa94") : "#df6256";
        const spine = port[0] - col * 0.225;
        return (
          <group key={z}>
            {n < ids.length-1 && (
              <Line
                points={[port, gw(n + 1)]}
                color={hue}
                lineWidth={2.6}
                dashed
                dashSize={6}
                gapSize={6}
              />
            )}
            {last && ok && Date.now() / 1000 - last.time < 2 && (
              <Packet
                key={last.id + last.dest}
                a={port}
                b={gw(ids.indexOf(last.dest))}
              />
            )}
            <Line
              points={[
                [spine, point(n, 0)[1], -72],
                [spine, port[1], -72],
                [port[0], port[1], -72],
              ]}
              color={hue}
              lineWidth={2}
            />
            {devices.map((d, j) => {
              const p = point(n, j),
                id = d.manifest.id;
              const inspect = () => select(d, p);
              const via=d.route?.packets.find(v=>v.gateway && Date.now()/1000-v.sent<6)?.gateway;
              const target=via && via!==zone.routes?.home ? ids.indexOf("S"+via[1]) : -1;
              return (
                <group key={id}>
                  {target>=0 && !d.transmission && <Line points={[p,gw(target)]} color="#cc8428" dashed dashSize={7} gapSize={4} lineWidth={3}/>}
                  <Line
                    points={[
                      [spine, p[1], -72],
                      [p[0], p[1], -72],
                    ]}
                    color={
                      d.transmission ? "#dd492a" : d.health === "healthy"
                        ? hue
                        : d.health === "warning"
                          ? "#da9c25"
                          : "#c44438"
                    }
                    dashed={!!d.transmission} dashSize={4} gapSize={4} lineWidth={d.transmission?4:2.6}
                  />
                  <mesh position={[spine, p[1], -71]}>
                    <circleGeometry args={[4, 16]} />
                    <meshBasicMaterial color={hue} />
                  </mesh>
                  <group
                    position={p}
                    rotation={[0.5, -0.59, 0]}
                    scale={scale * (hover === id ? 1.08 : 1)}
                    onClick={(e) => {
                      e.stopPropagation();
                      inspect();
                    }}
                    onPointerOver={(e) => {
                      e.stopPropagation();
                      set(id);
                    }}
                    onPointerOut={() => set("")}
                  >
                    <Model d={d} />
                  </group>
                  {d.brain && ["R1","R2"].map((r,k)=>{
                    const down=d.brain!.unavailable.includes(r)||d.brain!.rejected?.includes(r);
                    const active=d.brain!.active===r;
                    return <group key={r} position={[p[0]+scale*(0.45+k*0.72),p[1]-scale*0.55,scale]} scale={scale*0.32}
                      onClick={e=>{e.stopPropagation();gateway(z,id)}}>
                      <mesh><circleGeometry args={[1.08,32]}/><meshBasicMaterial color={down?"#ffa98d":active?"#76c886":"#e8dfce"}/></mesh>
                      <group position={[0,0,1]} rotation={[0.5,-0.59,0]}><Model d={d} /></group>
                    </group>
                  })}
                  <Html
                    center
                    zIndexRange={[4, 2]}
                    position={[p[0] + col * 0.405, p[1] + scale * 0.31, 2]}
                  >
                    <Badge d={d} open={inspect} />
                  </Html>
                  {hover === id && (
                    <Html
                      center
                      zIndexRange={[7, 6]}
                      position={[p[0], p[1] + scale * 1.32, 1]}
                    >
                      <span className="hint">
                        {d.manifest.location} · {d.health}
                      </span>
                    </Html>
                  )}
                </group>
              );
            })}
            <group
              position={port}
              rotation={[0.51, -0.52, 0]}
              scale={Math.min(scale * 0.77, 38)}
              onClick={(e) => {
                e.stopPropagation();
                gateway(z);
              }}
            >
              <Model gateway live={ok} />
            </group>
            <Html
              center
              position={[port[0] + col * 0.33, port[1] + 5, 0]}
              zIndexRange={[4, 2]}
            >
              <button className="gateway" onClick={() => gateway(z)}>
                <Radio size={17} color={hue} /> {Object.values(zone.devices)[0]?.brain?.gateway || z} Gateway{" "}
                <small>
                  {zone.offline
                    ? "Offline"
                    : zone.routes?.failed ? (alternate ? "Via "+alternate : "Receiver down") : !ok
                      ? "No link"
                      : zone.transport.queued + " queued"}
                </small>
              </button>
            </Html>
          </group>
        );
      })}
    </>
  );
}
function Lights() {
  return (
    <>
      <hemisphereLight intensity={1.7} color="#fffdf6" groundColor="#cfcbbe" />
      <directionalLight position={[4, 8, 6]} intensity={2.25} />
      <directionalLight
        position={[-4, 3, -1]}
        intensity={1.2}
        color="#fff3df"
      />
    </>
  );
}
function useNarrow() {
  const [small, set] = useState(innerWidth < 1050);
  useEffect(() => {
    const f = () => set(innerWidth < 1050);
    window.addEventListener("resize", f);
    return () => window.removeEventListener("resize", f);
  }, []);
  return small;
}
export function Lab(props: Overview) {
  const target = useRef<Pos | null>(null),
    ctrl = useRef<any>(null),
    small = useNarrow();
  const [flat, toggle] = useState(false);
  const simple = !webgl || flat || small;
  return (
    <section className={"lab " + (simple ? "simple" : "")}>
      <div className="boundaries" style={{gridTemplateColumns:"repeat("+ids.length+",1fr)"}}>
        {ids.map((z, n) => (
          <div className="boundary" key={z}>
            <h3>
              <em style={{ background: colors[n] }}>{z}</em>
              {names[n]}
            </h3>
            {simple && (
              <>
                {Object.values(props.city[z]?.devices || {}).map((d) => (
                  <Badge key={d.manifest.id} d={d} open={() => props.open(d)} />
                ))}
                <button onClick={() => props.gateway(z)}>{z} Gateway</button>
              </>
            )}
          </div>
        ))}
      </div>
      {!simple && (
        <Canvas
          orthographic
          camera={{ position: [0, 0, 950], zoom: 1, near: 0.1, far: 3000 }}
          dpr={[1, 1.6]}
          gl={{ antialias: true, alpha: true }}
        >
          <Lights />
          <Camera target={target} ctrl={ctrl} />
          <City {...props} target={target} />
        </Canvas>
      )}
      <div className="tools">
        {!simple && (
          <>
            {[1.2, 1 / 1.2, 0].map((v, i) => (
              <button
                key={i}
                title={["Zoom in", "Zoom out", "Reset camera"][i]}
                onClick={() => {
                  const c = ctrl.current;
                  if (!c) return;
                  if (!v) {
                    target.current = null;
                    c.reset();
                  } else {
                    c.object.zoom = T.MathUtils.clamp(
                      c.object.zoom * v,
                      0.55,
                      4,
                    );
                    c.object.updateProjectionMatrix();
                  }
                }}
              >
                {i === 0 ? <Plus /> : i === 1 ? <Minus /> : <RotateCcw />}
              </button>
            ))}
          </>
        )}
        {webgl && !small && (
          <button onClick={() => toggle(!flat)}>{flat ? "3D" : "2D"}</button>
        )}
      </div>
    </section>
  );
}
export function Focus({
  d,
  edge,
  part,
  choose,
}: {
  d: Device;
  edge: boolean;
  part: string;
  choose: (s: string) => void;
}) {
  const [exploded, set] = useState(false),
    control = useRef<any>(null);
  const components = edge
    ? ["Gateway", "SX1262"]
    : ["Device", "ESP32", "Sensors", "Supply", "SX1262"];
  return (
    <div className="focus">
      {webgl ? (
        <Canvas
          orthographic
          camera={{ position: [0, 1.7, 6], zoom: 88 }}
          dpr={[1, 1.5]}
        >
          <Lights />
          <OrbitControls ref={control} makeDefault minZoom={40} maxZoom={220} />
          <group
            rotation={[0.15, -0.55, 0]}
            position={[0, edge ? 0 : -0.38, 0]}
            scale={exploded ? 0.69 : 1}
          >
            {components.map((name, i) => {
              const p: Pos = exploded
                ? ([
                    [0, -0.46, 0],
                    [0, 1.52, 0],
                    [-1.65, 0.65, 0],
                    [1.6, 0.65, 0],
                    [0, 2.32, 0],
                  ][i] as Pos)
                : [0, 0, 0];
              if (!exploded && part !== name) return null;
              return (
                <group
                  key={name}
                  position={p}
                  onClick={(e) => {
                    e.stopPropagation();
                    choose(name);
                  }}
                >
                  {i === 0 ? (
                    edge ? (
                      <Board pi />
                    ) : (
                      <Model d={d} />
                    )
                  ) : name === "ESP32" || name === "SX1262" ? (
                    <Board radio={name === "SX1262"} live={!!d.frame.power} />
                  ) : (
                    <group>
                      <Box
                        c={name === "Supply" ? "#826e5f" : "#e67b44"}
                        w={0.9}
                        l={0.7}
                        h={0.45}
                      />
                      {[-0.28, 0.28].map((x) => (
                        <Box
                          key={x}
                          x={x}
                          h={0.22}
                          y={0.31}
                          w={0.14}
                          l={0.14}
                          c={x < 0 ? "#d42918" : "#ecbb29"}
                        />
                      ))}
                    </group>
                  )}
                  {exploded && (
                    <Html center zIndexRange={[5, 2]} position={[0, 0.2, 0.75]}>
                      <button className="tag" onClick={() => choose(name)}>
                        {name}
                      </button>
                    </Html>
                  )}
                </group>
              );
            })}
          </group>
        </Canvas>
      ) : (
        <div className="empty">
          2D · {part} · {d.result.mode}
        </div>
      )}
      <div className="tools">
        <button title="Reset camera" onClick={() => control.current?.reset()}>
          <RotateCcw />
        </button>
        <button onClick={() => set(!exploded)}>
          {exploded ? <Move3D /> : <Boxes />}
          {exploded ? "Assemble" : "Explode"}
        </button>
      </div>
      <div className="parts">
        {components.map((n) => (
          <button
            key={n}
            className={part === n ? "active" : ""}
            onClick={() => choose(n)}
          >
            {n}
          </button>
        ))}
      </div>
    </div>
  );
}
