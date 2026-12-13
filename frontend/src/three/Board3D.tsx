import { Html, Line } from "@react-three/drei";
import { ThreeEvent, useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { CELLS, SIZE } from "../chain";
import { Buoy, Explosion, IncomingTorpedo, MissMarker, PingWave, Reticle, Ship, Splash, Wreck, hdr } from "./Pieces";

export const STEP = 1.06;
export const BOARD_SPAN = STEP * SIZE + 1.0;
const HALF = BOARD_SPAN / 2;
const TILE_Y = 0.25;
const PIECE_Y = 0.29;

export const cellXZ = (c: number): [number, number] => [((c % SIZE) - 2.5) * STEP, (Math.floor(c / SIZE) - 2.5) * STEP];

export type CellState = {
  label?: string;
  /** a base is drawn here (own fleet, or a revealed enemy base) */
  base?: boolean;
  /** base drawn translucent (e.g. where an enemy base started before it dove) */
  ghost?: boolean;
  decoy?: boolean;
  hit?: boolean;
  decoyHit?: boolean;
  miss?: boolean;
  scan?: "signal" | "clear" | "unknown";
  incoming?: boolean;
  enemyPing?: boolean;
  diveFrom?: boolean;
  diveTarget?: boolean;
  preview?: "sonar" | "torpedo" | "place-ship" | "place-buoy";
};

export type Ping = { key: string; center: number };

export const ACCENT = { enemy: "#ff4d6a", own: "#3ee6a8" } as const;

const C = {
  tile: new THREE.Color("#0a1822"),
  tileMiss: new THREE.Color("#091218"),
  tileBurn: new THREE.Color("#1a0d08"),
  signal: new THREE.Color("#ffb648"),
  clear: new THREE.Color("#2fbf8a"),
  unknown: new THREE.Color("#4fa8ff"),
  sonar: new THREE.Color("#4fd8ff"),
  torpedo: new THREE.Color("#ff4d6a"),
  ember: new THREE.Color("#ff5a1f"),
  ping: new THREE.Color("#ff4d6a"),
};

const TILE_GEO = new THREE.BoxGeometry(0.94, 0.08, 0.94);
const TILE_EDGES = new THREE.EdgesGeometry(TILE_GEO);

/* ------------------------------------------------------------------ labels */

const labelCache = new Map<string, THREE.CanvasTexture>();
function labelTexture(text: string) {
  let tex = labelCache.get(text);
  if (tex) return tex;
  const cv = document.createElement("canvas");
  cv.width = cv.height = 128;
  const ctx = cv.getContext("2d")!;
  ctx.font = '600 76px ui-monospace, "SF Mono", Menlo, Consolas, monospace';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#ffffff";
  ctx.fillText(text, 64, 68);
  tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  labelCache.set(text, tex);
  return tex;
}

function Labels({ accent }: { accent: string }) {
  const color = useMemo(() => new THREE.Color(accent).lerp(new THREE.Color("#ffffff"), 0.35).multiplyScalar(0.9), [accent]);
  const edge = HALF - 0.29;
  return (
    <group position-y={0.212}>
      {Array.from({ length: SIZE }, (_, i) => {
        const p = (i - 2.5) * STEP;
        return (
          <group key={i}>
            <mesh position={[p, 0, -edge]} rotation-x={-Math.PI / 2} raycast={() => null}>
              <planeGeometry args={[0.48, 0.48]} />
              <meshBasicMaterial map={labelTexture(String(i + 1))} color={color} transparent toneMapped={false} depthWrite={false} />
            </mesh>
            <mesh position={[-edge, 0, p]} rotation-x={-Math.PI / 2} raycast={() => null}>
              <planeGeometry args={[0.48, 0.48]} />
              <meshBasicMaterial map={labelTexture("ABCDEF"[i])} color={color} transparent toneMapped={false} depthWrite={false} />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}

/* ------------------------------------------------------------------ radar sweep */

const sweepFrag = /* glsl */ `
uniform float uTime;
uniform vec3 uColor;
varying vec2 vUv;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0 || r < 0.002) discard;
  float a = atan(p.y, p.x);
  float lead = mod(uTime * 1.1, 6.2831853);
  float d = mod(lead - a + 6.2831853, 6.2831853);
  float trail = exp(-d * 2.6) * (1.0 - r * 0.25);
  float edge = smoothstep(0.03, 0.0, d) * 0.6;
  float rings = smoothstep(0.012, 0.0, abs(fract(r * 3.0 + 0.5) - 0.5) / 3.0) * 0.12;
  float cross = (smoothstep(0.006, 0.0, abs(p.x)) + smoothstep(0.006, 0.0, abs(p.y))) * 0.08;
  float alpha = trail * 0.32 + edge + (rings + cross) * smoothstep(1.0, 0.85, r);
  gl_FragColor = vec4(uColor * alpha, alpha);
}
`;
const sweepVert = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;

function RadarSweep({ color }: { color: string }) {
  const uniforms = useMemo(() => ({ uTime: { value: 0 }, uColor: { value: hdr(color, 1.4) } }), [color]);
  useFrame(({ clock }) => (uniforms.uTime.value = clock.elapsedTime));
  const r = STEP * 3.15;
  return (
    <mesh rotation-x={-Math.PI / 2} position-y={0.31} raycast={() => null} renderOrder={5}>
      <planeGeometry args={[r * 2, r * 2]} />
      <shaderMaterial
        vertexShader={sweepVert}
        fragmentShader={sweepFrag}
        uniforms={uniforms}
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
        toneMapped={false}
      />
    </mesh>
  );
}

/* ------------------------------------------------------------------ tile */

type FxKind = "boom" | "decoy" | "splash";

type TileProps = {
  c: number;
  s: CellState;
  accent: string;
  hostile: boolean;
  hovered: boolean;
  interactive: boolean;
  onOver: (c: number) => void;
  onOut: (c: number) => void;
  onPick: (c: number) => void;
};

function Tile({ c, s, accent, hostile, hovered, interactive, onOver, onOut, onPick }: TileProps) {
  const [x, z] = cellXZ(c);
  const mesh = useRef<THREE.Mesh>(null!);
  const mat = useRef<THREE.MeshStandardMaterial>(null!);
  const edge = useRef<THREE.LineBasicMaterial>(null!);
  const phase = useMemo(() => Math.random() * 6.28, []);
  const accentC = useMemo(() => new THREE.Color(accent), [accent]);
  const edgeC = useMemo(() => hdr(accent, 1.6), [accent]);
  const tmp = useMemo(() => ({ col: new THREE.Color(), glow: new THREE.Color(), edge: new THREE.Color() }), []);

  const [fx, setFx] = useState<{ id: number; kind: FxKind }[]>([]);
  const prev = useRef<CellState | null>(null);
  useEffect(() => {
    const p = prev.current;
    prev.current = s;
    if (!p) return;
    const add = (kind: FxKind) => setFx((f) => [...f, { id: Date.now() + Math.random(), kind }]);
    if (s.hit && !p.hit) add("boom");
    else if (s.decoyHit && !p.decoyHit) add("decoy");
    else if (s.miss && !p.miss) add("splash");
  }, [s.hit, s.decoyHit, s.miss]); // eslint-disable-line react-hooks/exhaustive-deps

  useFrame(({ clock }, dt) => {
    const t = clock.elapsedTime;
    const { col, glow } = tmp;
    col.copy(C.tile);
    glow.copy(accentC);
    let gi = 0.018;
    let lift = 0;
    let edgeOp = 0.22;
    let edgeK = 1;

    if (s.scan === "signal") {
      glow.copy(C.signal);
      gi = 0.22 + 0.12 * Math.sin(t * 4 + phase);
      edgeOp = 0.9;
      edgeK = 1.3;
    } else if (s.scan === "clear") {
      glow.copy(C.clear);
      gi = 0.05;
      edgeOp = 0.45;
    } else if (s.scan === "unknown") {
      glow.copy(C.unknown);
      gi = 0.1 + 0.08 * Math.sin(t * 7 + phase);
      edgeOp = 0.6 + 0.3 * Math.sin(t * 7 + phase);
    }
    if (s.enemyPing) {
      glow.copy(C.ping);
      gi = Math.max(gi, 0.08 + 0.07 * Math.sin(t * 5 + c * 0.7));
      edgeOp = Math.max(edgeOp, 0.55 + 0.35 * Math.sin(t * 5 + c * 0.7));
    }
    if (s.miss) {
      col.copy(C.tileMiss);
      gi *= 0.5;
    }
    if (s.hit || s.decoyHit) {
      col.copy(C.tileBurn);
      glow.copy(C.ember);
      gi = 0.14 + 0.08 * Math.sin(t * 9 + phase);
      edgeOp = 0.8;
    }
    if (s.diveTarget) {
      glow.copy(accentC);
      gi = Math.max(gi, 0.08 + 0.06 * Math.sin(t * 3 + c));
      edgeOp = 0.75;
    }
    if (s.preview === "sonar") {
      glow.copy(C.sonar);
      gi = 0.32;
      edgeOp = 1;
      edgeK = 1.4;
    } else if (s.preview === "torpedo") {
      glow.copy(C.torpedo);
      gi = 0.4;
      edgeOp = 1;
      edgeK = 1.5;
    }
    if (hovered && interactive) {
      lift = 0.07;
      edgeOp = 1;
      edgeK = Math.max(edgeK, 1.3);
      gi = Math.max(gi, 0.16);
    }

    const k = 1 - Math.exp(-Math.min(dt, 0.1) * 12);
    mat.current.color.lerp(col, k);
    mat.current.emissive.lerp(glow, k);
    mat.current.emissiveIntensity += (gi - mat.current.emissiveIntensity) * k;
    mesh.current.position.y += (TILE_Y + lift - mesh.current.position.y) * k;
    edge.current.opacity += (edgeOp - edge.current.opacity) * k;
    edge.current.color.lerp(tmp.edge.copy(glow).multiplyScalar(1.5 * edgeK), k);
  });

  const over = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    onOver(c);
  };
  const out = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    onOut(c);
  };
  const click = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    onPick(c);
  };

  const piece = s.hit ? (
    <Wreck />
  ) : s.decoyHit ? (
    <Buoy broken />
  ) : s.base ? (
    <group scale={1.25}>
      <Ship accent={accent} hostile={hostile} ghost={s.ghost} selected={s.diveFrom} />
    </group>
  ) : s.decoy ? (
    <Buoy />
  ) : s.preview === "place-ship" ? (
    <group scale={1.25}>
      <Ship accent={accent} ghost />
    </group>
  ) : s.preview === "place-buoy" ? (
    <Buoy ghost />
  ) : s.miss ? (
    <MissMarker />
  ) : null;

  return (
    <group position={[x, 0, z]}>
      <mesh ref={mesh} geometry={TILE_GEO} position-y={TILE_Y} onPointerOver={over} onPointerOut={out} onClick={click}>
        <meshStandardMaterial ref={mat} color={C.tile} emissive={accentC} emissiveIntensity={0.018} metalness={0.3} roughness={0.58} />
        <lineSegments geometry={TILE_EDGES} raycast={() => null}>
          <lineBasicMaterial ref={edge} color={edgeC} transparent opacity={0.22} toneMapped={false} />
        </lineSegments>
      </mesh>
      <group position-y={PIECE_Y}>
        {piece}
        {s.incoming && <IncomingTorpedo hostile={!hostile} />}
        {s.preview === "torpedo" && !s.incoming && <Reticle color="#ff4d6a" />}
        {fx.map((f) =>
          f.kind === "splash" ? (
            <Splash key={f.id} onDone={() => setFx((l) => l.filter((x) => x.id !== f.id))} />
          ) : (
            <Explosion key={f.id} decoy={f.kind === "decoy"} onDone={() => setFx((l) => l.filter((x) => x.id !== f.id))} />
          ),
        )}
      </group>
    </group>
  );
}

/* ------------------------------------------------------------------ board */

type BoardProps = {
  cells: CellState[];
  position?: [number, number, number];
  side: "enemy" | "own";
  interactive?: boolean;
  onCellClick?: (c: number) => void;
  onHover?: (c: number | null) => void;
  title?: string;
  subtitle?: string;
  pings?: Ping[];
  pingColor?: string;
  sweep?: boolean;
};

export function Board3D({ cells, position = [0, 0, 0], side, interactive = false, onCellClick, onHover, title, subtitle, pings, pingColor, sweep }: BoardProps) {
  const accent = ACCENT[side];
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    document.body.style.cursor = interactive && hover !== null ? "pointer" : "";
  }, [interactive, hover]);
  useEffect(() => () => void (document.body.style.cursor = ""), []);

  const hoverRef = useRef<number | null>(null);
  const over = (c: number) => {
    hoverRef.current = c;
    setHover(c);
    onHover?.(c);
  };
  const out = (c: number) => {
    if (hoverRef.current !== c) return;
    hoverRef.current = null;
    setHover(null);
    onHover?.(null);
  };
  const pick = (c: number) => interactive && onCellClick?.(c);

  // sonar waves for pings that appear while we are watching
  const seen = useRef<Set<string> | null>(null);
  const [waves, setWaves] = useState<Ping[]>([]);
  const pingKey = pings?.map((p) => p.key).join(",") ?? "";
  useEffect(() => {
    if (!pings) return;
    if (!seen.current) {
      seen.current = new Set(pings.map((p) => p.key));
      return;
    }
    const fresh = pings.filter((p) => !seen.current!.has(p.key));
    fresh.forEach((p) => seen.current!.add(p.key));
    if (fresh.length) setWaves((w) => [...w, ...fresh]);
  }, [pingKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const rim = useMemo(() => hdr(accent, 1.8), [accent]);
  const rimSoft = useMemo(() => new THREE.Color(accent).multiplyScalar(0.7), [accent]);
  const e = HALF - 0.05;
  const corner = 0.9;

  return (
    <group position={position}>
      {/* hull of the floating platform */}
      <mesh position-y={-0.2} receiveShadow onPointerOver={(ev) => ev.stopPropagation()}>
        <boxGeometry args={[BOARD_SPAN, 0.8, BOARD_SPAN]} />
        <meshStandardMaterial color="#071119" metalness={0.75} roughness={0.32} />
      </mesh>
      <mesh position-y={0.201} rotation-x={-Math.PI / 2} raycast={() => null}>
        <planeGeometry args={[STEP * SIZE + 0.12, STEP * SIZE + 0.12]} />
        <meshBasicMaterial color={new THREE.Color(accent).multiplyScalar(0.06)} />
      </mesh>

      {/* rim + corner brackets */}
      <Line
        points={[
          [-e, 0.205, -e],
          [e, 0.205, -e],
          [e, 0.205, e],
          [-e, 0.205, e],
          [-e, 0.205, -e],
        ]}
        color={rimSoft}
        lineWidth={1}
        transparent
        opacity={0.55}
      />
      {[
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ].map(([sx, sz], i) => (
        <Line
          key={i}
          points={[
            [sx * e, 0.21, sz * (e - corner)],
            [sx * e, 0.21, sz * e],
            [sx * (e - corner), 0.21, sz * e],
          ]}
          color={rim}
          lineWidth={2.5}
          toneMapped={false}
        />
      ))}

      <Labels accent={accent} />

      {Array.from({ length: CELLS }, (_, c) => (
        <Tile
          key={c}
          c={c}
          s={cells[c] ?? {}}
          accent={accent}
          hostile={side === "enemy"}
          hovered={hover === c}
          interactive={interactive}
          onOver={over}
          onOut={out}
          onPick={pick}
        />
      ))}

      {sweep && <RadarSweep color={accent} />}

      {waves.map((w) => {
        const [x, z] = cellXZ(w.center);
        return (
          <group key={w.key} position={[x, 0, z]}>
            <PingWave color={pingColor ?? "#4fd8ff"} half={STEP * 1.5} onDone={() => setWaves((l) => l.filter((p) => p.key !== w.key))} />
          </group>
        );
      })}

      {title && (
        <Html position={[0, 0.25, -HALF - 0.55]} center zIndexRange={[5, 0]} style={{ pointerEvents: "none" }}>
          <div className={`board-tag board-tag-${side}`}>
            <b>{title}</b>
            {subtitle && <span>{subtitle}</span>}
          </div>
        </Html>
      )}
    </group>
  );
}
