import { useRef } from "react";
import * as T from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { useFrame } from "@react-three/fiber";
import { Device } from "./client";
const black = "#777670",
  metal = "#b2a89e",
  steel = "#d2d6d0",
  ivory = "#fff9eb",
  green = "#00df80",
  yellow = "#ffbd28",
  red = "#ec3631",
  pcb = "#b2a695";
const geometries = new Map<string, T.BufferGeometry>();
function geometry(key: string, make: () => T.BufferGeometry) {
  if (!geometries.has(key)) geometries.set(key, make());
  return geometries.get(key);
}
const boxes = (n: number, fn: (i: number) => React.ReactNode) =>
  Array.from({ length: n }, (_, i) => <group key={i}>{fn(i)}</group>);
export function Box({
  x = 0,
  y = 0,
  z = 0,
  w = 1,
  h = 1,
  l = 1,
  c = steel,
  r = 0.04,
  lit = false,
  angle = 0,
  alpha = 1,
}) {
  const g = geometry([w, h, l, r].join(","), () =>
    r ? new RoundedBoxGeometry(w, h, l, 1, r) : new T.BoxGeometry(w, h, l),
  );
  return (
    <mesh
      position={[x, y, z]}
      rotation={[0, angle, 0]}
      geometry={g}
      dispose={null}
    >
      <meshStandardMaterial
        color={c}
        metalness={0.17}
        roughness={0.55}
        emissive={lit ? c : "#000"}
        emissiveIntensity={lit ? 0.85 : 0}
        transparent={alpha < 1}
        opacity={alpha}
      />
    </mesh>
  );
}
function Tube({
  x = 0,
  y = 0,
  z = 0,
  r = 0.04,
  h = 1,
  c = black,
  lit = false,
  axis = 0,
  alpha = 1,
}) {
  const g = geometry(
    "tube" + [r, h],
    () => new T.CylinderGeometry(r, r, h, 32),
  );
  return (
    <mesh
      position={[x, y, z]}
      rotation={[axis === 1 ? 1.571 : 0, 0, axis === 2 ? 1.571 : 0]}
      geometry={g}
      dispose={null}
    >
      <meshStandardMaterial
        color={c}
        roughness={0.42}
        metalness={0.16}
        emissive={lit ? c : "#000"}
        emissiveIntensity={lit ? 1 : 0}
        opacity={alpha}
        transparent={alpha < 1}
      />
    </mesh>
  );
}
let tex: T.Texture;
export function Shade({ w = 2.6, l = 2.4, y = -0.18 }) {
  if (!tex) {
    const el = document.createElement("canvas");
    el.width = el.height = 128;
    const ctx = el.getContext("2d")!;
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, "#453d33a6");
    g.addColorStop(0.55, "#453d3360");
    g.addColorStop(1, "#453d3300");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    tex = new T.CanvasTexture(el);
  }
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0.04, y, 0.04]}>
      <planeGeometry args={[w, l]} />
      <meshBasicMaterial map={tex} transparent depthWrite={false} />
    </mesh>
  );
}
function Antenna({ x = 0.67, z = -0.47, h = 0.86 }) {
  return (
    <>
      <Tube x={x} z={z} y={h / 2} h={h} r={0.04} />
      <Tube x={x} z={z} h={0.14} y={0.07} r={0.085} c={metal} />
    </>
  );
}
function Rotor({ on }: { on: boolean }) {
  const ref = useRef<T.Group>(null);
  useFrame((_, dt) => {
    if (on && ref.current) ref.current.rotation.z += dt * 6;
  });
  return (
    <group ref={ref} position={[0.46, 0.36, 0.65]}>
      {boxes(3, (i) => (
        <group rotation={[0, 0, i * 2.094]}>
          <Box w={0.06} h={0.16} l={0.03} y={0.08} c={yellow} />
        </group>
      ))}
    </group>
  );
}
export function Board({ pi = false, radio = false, live = true }) {
  return (
    <group>
      <Shade y={-0.095} />
      <Box
        w={1.72}
        h={0.1}
        l={1.13}
        c={pi ? "#b38a4d" : radio ? "#b2a695" : "#8c8987"}
      />
      <Box
        w={0.65}
        l={0.69}
        h={0.13}
        y={0.11}
        x={-0.12}
        c={pi ? black : steel}
      />
      {pi ? (
        <>
          {boxes(6, (i) => (
            <Box
              x={-0.41 + i * 0.11}
              y={0.23}
              w={0.052}
              l={0.64}
              h={0.18}
              c={metal}
              r={0.004}
            />
          ))}
          {boxes(3, (i) => (
            <group position={[0.68, 0.18, -0.39 + i * 0.38]}>
              <Box w={0.48} h={0.32} l={0.32} c={steel} />
              <Box
                w={0.025}
                h={0.19}
                l={0.24}
                x={0.24}
                c={i ? "#b28156" : black}
              />
            </group>
          ))}
          <Box
            x={-0.67}
            y={0.14}
            z={0.39}
            w={0.37}
            h={0.22}
            l={0.37}
            c={black}
          />
        </>
      ) : (
        <>
          <Box w={0.31} h={0.15} l={0.33} y={0.09} x={0.77} c={metal} />
          {boxes(5, (i) => (
            <Box
              x={-0.79 + 0.07 * i}
              w={0.03}
              h={0.025}
              y={0.06}
              l={0.48}
              c={yellow}
              r={0}
            />
          ))}
          <Box x={0.44} w={0.19} l={0.35} h={0.1} y={0.08} c={black} />
          {radio && <Antenna />}
        </>
      )}
      {boxes(2, (n) =>
        boxes(14, (i) => (
          <Box
            x={-0.74 + i * 0.106}
            z={n ? 0.48 : -0.48}
            w={0.055}
            h={0.19}
            y={0.055}
            l={0.06}
            r={0}
            c={yellow}
          />
        )),
      )}
      <Box
        x={0.34}
        y={0.11}
        z={0.31}
        w={0.11}
        h={0.08}
        l={0.06}
        c={live ? green : black}
        lit={live}
      />
    </group>
  );
}
export function Model({
  d,
  gateway = false,
  live = true,
}: {
  d?: Device;
  gateway?: boolean;
  live?: boolean;
}) {
  const k = d?.manifest.kind,
    v = d?.result?.value || 0,
    on = !!d?.frame?.power;
  if (gateway)
    return (
      <group>
        <Shade />
        <Box w={1.94} l={1.27} h={0.43} y={0.08} c={black} r={0.095} />
        <Box w={1.91} l={1.25} h={0.17} y={0.25} c={steel} r={0.08} />
        {boxes(8, (i) => (
          <Box
            w={0.05}
            l={0.52}
            h={0.016}
            x={-0.71 + i * 0.082}
            y={0.34}
            c={black}
          />
        ))}
        {boxes(3, (i) => (
          <Box
            x={0.4 + i * 0.11}
            y={0.34}
            w={0.06}
            l={0.45}
            h={0.018}
            angle={0.38}
            c={pcb}
          />
        ))}
        <Box
          w={0.5}
          h={0.055}
          l={0.05}
          x={0.42}
          y={0.06}
          z={0.64}
          c={live ? green : red}
          lit
        />
        <Antenna x={0.78} h={1.02} />
      </group>
    );
  return (
    <group>
      <Shade />
      <Box h={0.22} y={-0.07} w={1.82} l={1.5} c="#d1ccc0" r={0.09} />
      <Box h={0.13} w={1.83} l={1.51} y={0.006} c={ivory} r={0.06} />
      <Shade y={0.08} w={1.9} l={1.48} />
      <Antenna h={k === 4 || k === 5 ? 1.18 : 0.89} />
      <Box
        x={0.82}
        y={0.084}
        z={0.37}
        w={0.05}
        h={0.025}
        l={0.23}
        c={on ? green : black}
        lit={on}
      />
      {k === 1 && (
        <>
          <Tube x={-0.29} r={0.51} h={1.02} y={0.61} c="#d7d9c5" alpha={0.43} />
          {[0.16, 1.11].map((y) => (
            <Tube key={y} x={-0.29} r={0.56} h={0.12} y={y} c={metal} />
          ))}
          <Tube x={-0.29} y={1.18} r={0.4} h={0.04} c={black} />
          {boxes(5, (i) => (
            <Box
              x={-0.55 + i * 0.13}
              y={1.21}
              h={0.05}
              w={0.052}
              l={0.55}
              c={metal}
            />
          ))}
          <Tube
            x={-0.29}
            r={0.485}
            h={0.008 * (d?.frame?.x || 0) + 0.01}
            y={0.21 + 0.004 * (d?.frame?.x || 0)}
            c="#99b8a6"
          />
          <Tube
            x={-0.29}
            z={0.35}
            y={0.24 + 0.008 * (d?.frame?.x || 0)}
            h={0.09}
            r={0.12}
            c={yellow}
          />
          <Box x={0.46} y={0.34} z={0.28} w={0.58} l={0.69} h={0.55} c={pcb} />
          <Tube axis={1} x={0.46} y={0.36} z={0.61} r={0.21} h={0.06} />
          <Rotor on={!!d?.feedback} />
          <Tube x={0.47} y={0.66} r={0.07} h={0.7} c={metal} />
          <Tube x={0.22} y={1} r={0.07} h={0.58} axis={2} c={metal} />
        </>
      )}
      {k === 2 && (
        <>
          <Box w={1.35} h={1.15} l={0.72} y={0.65} c={metal} />
          <Box w={1.23} h={1.04} l={0.04} z={0.38} y={0.65} c={steel} />
          <Box w={1.48} h={0.09} l={0.82} y={1.23} c={steel} />
          <Box
            x={0.47}
            z={0.42}
            w={0.055}
            h={0.23}
            l={0.06}
            y={0.65}
            c={black}
          />
          <mesh position={[0, 0.66, 0.43]}>
            <shapeGeometry
              args={[
                new T.Shape(
                  [
                    [-0.02, 0.39],
                    [-0.24, -0.045],
                    [-0.035, -0.045],
                    [-0.11, -0.39],
                    [0.24, 0.09],
                    [0.04, 0.09],
                    [0.18, 0.39],
                  ].map(([x, y]) => new T.Vector2(x, y)),
                ),
              ]}
            />
            <meshStandardMaterial
              color={yellow}
              side={T.DoubleSide}
              emissive={on ? yellow : black}
              emissiveIntensity={0.45}
            />
          </mesh>
          {boxes(5, (i) => (
            <Box
              x={-0.68}
              y={0.28 + i * 0.09}
              h={0.037}
              l={0.42}
              w={0.02}
              c={black}
            />
          ))}
        </>
      )}
      {k === 3 && (
        <>
          <Box w={1.55} h={0.12} y={0.14} l={1.49} c="#857a70" />
          {[-1, 1].map((x) => (
            <Box
              key={x}
              x={x * 0.66}
              y={0.21}
              h={0.02}
              l={1.49}
              w={0.065}
              c={yellow}
            />
          ))}
          {boxes(3, (i) => (
            <Box
              y={0.21}
              w={0.074}
              l={0.29}
              z={-0.5 + i * 0.5}
              h={0.02}
              c={ivory}
            />
          ))}
          <Tube x={-0.53} y={0.49} h={0.56} z={-0.32} />
          <Box
            x={-0.53}
            y={0.8}
            z={-0.32}
            w={0.54}
            h={0.38}
            l={0.13}
            c={black}
          />
          <Box
            x={-0.53}
            y={0.8}
            z={-0.24}
            w={0.4}
            h={0.12}
            l={0.05}
            c={!on ? black : v === 2 ? red : v ? yellow : green}
            lit={on}
          />
        </>
      )}
      {(k === 4 || k === 5 || k === 7) && (
        <>
          <Tube x={-0.25} y={0.17} h={0.17} r={0.21} />
          <Tube x={-0.25} y={0.85} h={1.46} r={0.067} c={black} />
          {k === 4 ? (
            <>
              <Box
                x={-0.25}
                y={1.28}
                w={0.51}
                l={0.44}
                h={1.13}
                c={black}
                r={0.1}
              />
              {boxes(3, (i) => {
                const active = on && i === (v === 1 ? 2 : v === 2 ? 1 : 0);
                return (
                  <group position={[-0.25, 1.62 - i * 0.34, 0.26]}>
                    <Tube axis={1} h={0.14} r={0.16} />
                    <Tube
                      axis={1}
                      h={0.04}
                      z={0.08}
                      r={0.123}
                      c={
                        active
                          ? [red, yellow, green][i]
                          : ["#632924", "#65502c", "#194636"][i]
                      }
                      lit={active}
                    />
                  </group>
                );
              })}
            </>
          ) : k === 5 ? (
            <>
              <Tube axis={2} x={0.01} y={1.54} h={0.62} r={0.055} />
              <Box
                x={0.42}
                y={1.53}
                w={0.71}
                h={0.16}
                l={0.36}
                c={metal}
                r={0.08}
              />
              <Box
                x={0.42}
                y={1.44}
                w={0.52}
                h={0.05}
                l={0.26}
                c={v ? "#ffda61" : black}
                lit={!!v}
              />
              <Tube
                x={0.4}
                y={0.088}
                r={0.48}
                h={0.014}
                c={yellow}
                lit
                alpha={v / 150}
              />
            </>
          ) : (
            <>
              {boxes(5, (i) => (
                <Tube
                  x={-0.25}
                  y={0.52 + i * 0.12}
                  r={0.32}
                  h={0.075}
                  c={ivory}
                />
              ))}
              <Tube axis={2} x={-0.25} y={1.45} h={0.98} r={0.035} />
              {[-0.7, 0.19].map((x) => (
                <Tube key={x} x={x} y={1.5} r={0.14} h={0.15} c={pcb} />
              ))}
              <group rotation={[0.32, 0, 0]}>
                <Box x={0.4} y={0.57} w={0.52} l={0.52} h={0.06} c="#96958d" />
              </group>
            </>
          )}
        </>
      )}
      {k === 6 && (
        <>
          <Tube r={0.58} h={0.35} y={0.27} />
          <Tube r={0.59} h={0.07} y={0.39} c={metal} />
          <Tube r={0.455} h={0.64} y={0.76} c={red} lit={!!v} alpha={0.82} />
          <mesh position={[0, 1.06, 0]} scale={[0.455, 0.21, 0.455]}>
            <sphereGeometry />
            <meshStandardMaterial color={red} emissive={v ? red : black} />
          </mesh>
          <Tube
            r={0.18}
            y={0.78}
            h={0.53}
            c={v ? yellow : "#94191b"}
            lit={!!v}
          />
        </>
      )}
      {k === 8 && (
        <>
          {[-0.46, 0.46].map((x) => (
            <Box key={x} x={x} y={0.45} w={0.28} h={0.8} l={0.79} c={metal} />
          ))}
          <Box y={0.88} w={1.66} h={0.21} l={0.88} c={steel} />
          {boxes(4, (i) => (
            <Box
              w={0.06}
              h={0.31}
              l={0.05}
              x={-0.72 + i * 0.48}
              y={1.1}
              z={0.39}
              c={yellow}
            />
          ))}
          <Box y={1.24} w={1.54} h={0.06} l={0.06} z={0.39} c={yellow} />
          <Box y={0.62} w={0.45} h={0.47} l={0.21} z={0.46} c={pcb} />
          <Tube
            axis={1}
            y={0.64}
            z={0.57}
            r={0.1}
            h={0.04}
            c={v ? red : green}
            lit={on}
          />
        </>
      )}
      {k && k>=10 && <group>
      <Box w={1.2} l={.68} h={1.14} y={.65} c={steel} r={.08}/>
      <Box w={.87} l={.06} h={.45} y={.8} z={.36} c={black}/>
      <Box w={.55} l={.08} h={.1} y={.8} z={.39} c={!on?black:v?red:green} lit/>
      {boxes(k-9,i=><Box w={.12} h={.13} l={.12} x={-.32+.26*i} y={.33} z={.34} c={pcb}/>)}</group>}
      {k === 9 && (
        <>
          <Box y={0.66} h={1} w={1} l={0.91} c={pcb} r={0.09} />
          <group position={[0, 1.19, -0.49]} rotation={[-(v ? 0.44 : 0), 0, 0]}>
            <Box w={1.15} l={1.06} z={0.5} h={0.14} c="#b2a695" />
          </group>
          {[-0.47, 0.47].map((x) => (
            <Tube key={x} x={x} y={0.2} z={-0.21} r={0.15} h={0.18} axis={2} />
          ))}
          <Box y={0.61} z={0.47} w={0.52} h={0.61} l={0.05} c={black} />
          <Box
            y={0.34 + (d?.frame?.x || 0) * 0.0026}
            z={0.51}
            w={0.42}
            h={0.0052 * (d?.frame?.x || 0) + 0.01}
            l={0.035}
            c={v ? yellow : green}
          />
        </>
      )}
    </group>
  );
}
