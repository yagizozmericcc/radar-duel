import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";

/* ------------------------------------------------------------------ helpers */

const easeOutBack = (x: number) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
};
const easeOutCubic = (x: number) => 1 - Math.pow(1 - x, 3);
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/** Bright (HDR) colour so that toneMapped={false} materials feed the bloom pass. */
export const hdr = (c: string, k = 2.2) => new THREE.Color(c).multiplyScalar(k);

const noRaycast = () => null;

/** Scales a group in with a small overshoot the first time it renders. */
function useSpawn(duration = 0.55) {
  const ref = useRef<THREE.Group>(null!);
  const t = useRef(0);
  useFrame((_, dt) => {
    if (t.current > duration) return;
    t.current += dt;
    ref.current.scale.setScalar(Math.max(0.0001, easeOutBack(clamp01(t.current / duration))));
  });
  return ref;
}

/** Drives a one-shot effect: returns progress 0..1 and calls onDone once at the end. */
function useLifetime(duration: number, onDone: () => void, tick: (t: number, p: number) => void) {
  const t0 = useRef<number | null>(null);
  const done = useRef(false);
  useFrame(({ clock }) => {
    if (done.current) return;
    if (t0.current === null) t0.current = clock.elapsedTime;
    const t = clock.elapsedTime - t0.current;
    if (t >= duration) {
      done.current = true;
      onDone();
      return;
    }
    tick(t, t / duration);
  });
}

const metal = { metalness: 0.65, roughness: 0.38 };

/* ------------------------------------------------------------------ warship */

type ShipProps = {
  accent: string;
  hostile?: boolean;
  ghost?: boolean;
  selected?: boolean;
  heading?: number;
};

export function Ship({ accent, hostile, ghost, selected, heading = 0.55 }: ShipProps) {
  const spawn = useSpawn();
  const body = useRef<THREE.Group>(null!);
  const dish = useRef<THREE.Mesh>(null!);
  const nav = useRef<THREE.MeshBasicMaterial>(null!);
  const ring = useRef<THREE.Group>(null);
  const phase = useMemo(() => Math.random() * 10, []);
  const glow = useMemo(() => hdr(accent, 2.4), [accent]);

  useFrame(({ clock }) => {
    const t = clock.elapsedTime + phase;
    body.current.position.y = Math.sin(t * 1.7) * 0.018;
    body.current.rotation.x = Math.sin(t * 1.3) * 0.05;
    body.current.rotation.z = Math.sin(t * 1.1) * 0.035;
    dish.current.rotation.y = t * 2.6;
    nav.current.opacity = Math.sin(t * 4) > 0.2 ? 1 : 0.12;
    if (ring.current) {
      ring.current.rotation.z = t * 1.4;
      ring.current.scale.setScalar(1 + Math.sin(t * 5) * 0.06);
    }
  });

  const hull = hostile ? "#4b2e35" : "#7d92a2";
  const upper = hostile ? "#33222a" : "#c3d1db";
  const dark = hostile ? "#1b1014" : "#34434f";
  const m = ghost ? { transparent: true, opacity: 0.3, depthWrite: false } : {};

  return (
    <group ref={spawn} scale={0.0001}>
      <group ref={body} rotation-y={heading}>
        {/* hull */}
        <mesh position-y={0.07} rotation-z={Math.PI / 2} scale={[0.55, 1, 0.95]} castShadow>
          <capsuleGeometry args={[0.12, 0.6, 6, 18]} />
          <meshStandardMaterial color={hull} {...metal} {...m} />
        </mesh>
        {/* deck house */}
        <mesh position={[-0.04, 0.16, 0]}>
          <boxGeometry args={[0.36, 0.07, 0.15]} />
          <meshStandardMaterial color={upper} {...metal} {...m} />
        </mesh>
        {/* bridge */}
        <mesh position={[-0.1, 0.24, 0]}>
          <boxGeometry args={[0.16, 0.09, 0.12]} />
          <meshStandardMaterial color={upper} {...metal} {...m} />
        </mesh>
        <mesh position={[-0.1, 0.255, 0]}>
          <boxGeometry args={[0.162, 0.018, 0.122]} />
          <meshBasicMaterial color={glow} toneMapped={false} {...m} />
        </mesh>
        {/* mast + radar */}
        <mesh position={[-0.12, 0.38, 0]}>
          <cylinderGeometry args={[0.008, 0.012, 0.22, 6]} />
          <meshStandardMaterial color={dark} {...metal} {...m} />
        </mesh>
        <mesh ref={dish} position={[-0.12, 0.465, 0]}>
          <boxGeometry args={[0.1, 0.012, 0.024]} />
          <meshStandardMaterial color={upper} {...metal} {...m} />
        </mesh>
        <mesh position={[-0.12, 0.5, 0]}>
          <sphereGeometry args={[0.02, 10, 8]} />
          <meshBasicMaterial ref={nav} color={glow} toneMapped={false} transparent />
        </mesh>
        {/* turrets */}
        <mesh position={[0.2, 0.15, 0]}>
          <cylinderGeometry args={[0.045, 0.05, 0.04, 14]} />
          <meshStandardMaterial color={upper} {...metal} {...m} />
        </mesh>
        <mesh position={[0.29, 0.155, 0]} rotation-z={Math.PI / 2}>
          <cylinderGeometry args={[0.008, 0.008, 0.16, 6]} />
          <meshStandardMaterial color={dark} {...metal} {...m} />
        </mesh>
        <mesh position={[-0.27, 0.14, 0]}>
          <cylinderGeometry args={[0.04, 0.045, 0.035, 14]} />
          <meshStandardMaterial color={upper} {...metal} {...m} />
        </mesh>
        <mesh position={[-0.35, 0.145, 0]} rotation-z={Math.PI / 2}>
          <cylinderGeometry args={[0.007, 0.007, 0.13, 6]} />
          <meshStandardMaterial color={dark} {...metal} {...m} />
        </mesh>
        {/* accent light strips */}
        {[-1, 1].map((s) => (
          <mesh key={s} position={[0, 0.1, s * 0.112]}>
            <boxGeometry args={[0.56, 0.01, 0.006]} />
            <meshBasicMaterial color={glow} toneMapped={false} {...m} />
          </mesh>
        ))}
      </group>
      {selected && (
        <group ref={ring} rotation-x={-Math.PI / 2} position-y={0.01}>
          <mesh raycast={noRaycast}>
            <ringGeometry args={[0.44, 0.48, 48, 1, 0, Math.PI * 1.6]} />
            <meshBasicMaterial color={glow} toneMapped={false} transparent side={THREE.DoubleSide} />
          </mesh>
        </group>
      )}
    </group>
  );
}

/* ------------------------------------------------------------------ decoy buoy */

export function Buoy({ broken, ghost }: { broken?: boolean; ghost?: boolean }) {
  const spawn = useSpawn();
  const body = useRef<THREE.Group>(null!);
  const lamp = useRef<THREE.MeshBasicMaterial>(null!);
  const phase = useMemo(() => Math.random() * 10, []);
  const on = useMemo(() => hdr("#ffbe55", 2.6), []);
  const off = useMemo(() => new THREE.Color("#3a2a12"), []);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime + phase;
    if (!broken) {
      body.current.position.y = Math.sin(t * 2) * 0.025;
      body.current.rotation.z = Math.sin(t * 1.6) * 0.08;
      body.current.rotation.x = Math.sin(t * 1.3) * 0.06;
    }
    lamp.current.color.copy(broken ? off : Math.sin(t * 3) > 0 ? on : off);
  });
  const m = ghost ? { transparent: true, opacity: 0.32, depthWrite: false } : {};
  return (
    <group ref={spawn} scale={0.0001}>
      <group ref={body} rotation={broken ? [0.2, 0.4, 1.2] : [0, 0, 0]} position-y={broken ? 0.06 : 0}>
        <mesh position-y={0.05}>
          <cylinderGeometry args={[0.16, 0.18, 0.08, 22]} />
          <meshStandardMaterial color="#26343e" {...metal} {...m} />
        </mesh>
        <mesh position-y={0.19}>
          <cylinderGeometry args={[0.07, 0.13, 0.2, 22]} />
          <meshStandardMaterial color={broken ? "#4a3318" : "#f0a73c"} metalness={0.3} roughness={0.5} {...m} />
        </mesh>
        <mesh position-y={0.2}>
          <cylinderGeometry args={[0.108, 0.112, 0.04, 22]} />
          <meshStandardMaterial color={broken ? "#555" : "#eef3f6"} metalness={0.2} roughness={0.5} {...m} />
        </mesh>
        <mesh position-y={0.37}>
          <cylinderGeometry args={[0.012, 0.012, 0.16, 8]} />
          <meshStandardMaterial color="#26343e" {...metal} {...m} />
        </mesh>
        <mesh position-y={0.47}>
          <sphereGeometry args={[0.045, 16, 12]} />
          <meshBasicMaterial ref={lamp} toneMapped={false} {...m} />
        </mesh>
        {[1, -1].map((s) => (
          <mesh key={s} position-y={0.56} rotation-z={(s * Math.PI) / 4}>
            <boxGeometry args={[0.12, 0.018, 0.018]} />
            <meshStandardMaterial color="#26343e" {...metal} {...m} />
          </mesh>
        ))}
      </group>
    </group>
  );
}

/* ------------------------------------------------------------------ fire & wreck */

export function FireFx({ scale = 1 }: { scale?: number }) {
  const flames = useRef<THREE.Mesh[]>([]);
  const smoke = useRef<THREE.Mesh[]>([]);
  const seeds = useMemo(
    () =>
      Array.from({ length: 6 }, () => ({
        x: (Math.random() - 0.5) * 0.32,
        z: (Math.random() - 0.5) * 0.2,
        s: 0.6 + Math.random() * 0.6,
        p: Math.random() * 10,
      })),
    [],
  );
  const puffs = useMemo(
    () => Array.from({ length: 7 }, (_, i) => ({ off: i / 7, x: (Math.random() - 0.5) * 0.15, z: (Math.random() - 0.5) * 0.15 })),
    [],
  );
  const hot = useMemo(() => [hdr("#ff6a1a", 3), hdr("#ffd25a", 2.6)], []);

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    seeds.forEach((s, i) => {
      const m = flames.current[i];
      if (!m) return;
      const f = 0.75 + 0.35 * Math.sin(t * 13 + s.p) + 0.15 * Math.sin(t * 23 + s.p * 2);
      m.scale.set(s.s * 0.11 * f, s.s * 0.32 * f, s.s * 0.11 * f);
      m.position.set(s.x, 0.12 + s.s * 0.15 * f, s.z);
    });
    puffs.forEach((s, i) => {
      const m = smoke.current[i];
      if (!m) return;
      const p = (t * 0.33 + s.off) % 1;
      m.position.set(s.x + p * 0.3, 0.3 + p * 1.7, s.z - p * 0.2);
      m.scale.setScalar(0.08 + p * 0.34);
      (m.material as THREE.MeshBasicMaterial).opacity = (1 - p) * 0.5 * Math.min(1, p * 6);
    });
  });

  return (
    <group scale={scale}>
      {seeds.map((_, i) => (
        <mesh key={i} ref={(el) => el && (flames.current[i] = el)} raycast={noRaycast}>
          <coneGeometry args={[1, 1, 10]} />
          <meshBasicMaterial
            color={hot[i % 2]}
            toneMapped={false}
            transparent
            opacity={0.9}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
          />
        </mesh>
      ))}
      {puffs.map((_, i) => (
        <mesh key={i} ref={(el) => el && (smoke.current[i] = el)} raycast={noRaycast}>
          <sphereGeometry args={[1, 12, 10]} />
          <meshBasicMaterial color="#20262c" transparent depthWrite={false} />
        </mesh>
      ))}
    </group>
  );
}

export function Wreck() {
  const spawn = useSpawn(0.4);
  const ember = useMemo(() => hdr("#ff4a10", 1.6), []);
  const charred = { color: "#28221f", metalness: 0.4, roughness: 0.85 };
  return (
    <group ref={spawn} scale={0.0001}>
      <group rotation-y={0.55}>
        <group position={[0.15, 0.03, 0]} rotation={[0.35, 0, -0.32]}>
          <mesh rotation-z={Math.PI / 2} scale={[0.55, 1, 0.95]}>
            <capsuleGeometry args={[0.12, 0.2, 6, 14]} />
            <meshStandardMaterial {...charred} />
          </mesh>
          <mesh position={[-0.1, 0.08, 0]}>
            <boxGeometry args={[0.12, 0.08, 0.13]} />
            <meshStandardMaterial {...charred} />
          </mesh>
        </group>
        <group position={[-0.17, 0.02, 0.02]} rotation={[-0.3, 0, 0.42]}>
          <mesh rotation-z={Math.PI / 2} scale={[0.55, 1, 0.95]}>
            <capsuleGeometry args={[0.12, 0.18, 6, 14]} />
            <meshStandardMaterial {...charred} />
          </mesh>
        </group>
        <mesh position={[0, 0.05, 0.1]}>
          <boxGeometry args={[0.4, 0.01, 0.01]} />
          <meshBasicMaterial color={ember} toneMapped={false} />
        </mesh>
      </group>
      <mesh rotation-x={-Math.PI / 2} position-y={0.005} raycast={noRaycast}>
        <circleGeometry args={[0.42, 32]} />
        <meshBasicMaterial color="#0b0604" transparent opacity={0.75} depthWrite={false} />
      </mesh>
      <FireFx />
    </group>
  );
}

/* ------------------------------------------------------------------ miss marker */

export function MissMarker() {
  const spawn = useSpawn(0.4);
  return (
    <group ref={spawn} scale={0.0001}>
      <mesh position-y={0.08}>
        <cylinderGeometry args={[0.045, 0.055, 0.16, 16]} />
        <meshStandardMaterial color="#e3edf2" emissive="#9fd8ff" emissiveIntensity={0.25} roughness={0.4} />
      </mesh>
      <mesh position-y={0.17}>
        <sphereGeometry args={[0.045, 14, 10]} />
        <meshStandardMaterial color="#e3edf2" emissive="#9fd8ff" emissiveIntensity={0.25} roughness={0.4} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position-y={0.005} raycast={noRaycast}>
        <ringGeometry args={[0.2, 0.23, 40]} />
        <meshBasicMaterial color="#bfe6ff" transparent opacity={0.35} depthWrite={false} />
      </mesh>
    </group>
  );
}

/* ------------------------------------------------------------------ targeting */

export function Reticle({ color, size = 1 }: { color: string; size?: number }) {
  const spin = useRef<THREE.Group>(null!);
  const glow = useMemo(() => hdr(color, 2.2), [color]);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    spin.current.rotation.z = -t * 1.6;
    spin.current.scale.setScalar(size * (1 + Math.sin(t * 6) * 0.05));
  });
  const mat = <meshBasicMaterial color={glow} toneMapped={false} transparent opacity={0.95} depthWrite={false} side={THREE.DoubleSide} />;
  return (
    <group rotation-x={-Math.PI / 2} position-y={0.012}>
      <group ref={spin}>
        <mesh raycast={noRaycast}>
          <ringGeometry args={[0.34, 0.37, 48]} />
          {mat}
        </mesh>
        {[0, 1, 2, 3].map((i) => {
          const a = (i * Math.PI) / 2;
          return (
            <mesh key={i} position={[Math.cos(a) * 0.43, Math.sin(a) * 0.43, 0]} rotation-z={a} raycast={noRaycast}>
              <planeGeometry args={[0.13, 0.028]} />
              {mat}
            </mesh>
          );
        })}
      </group>
      <mesh raycast={noRaycast}>
        <circleGeometry args={[0.045, 16]} />
        {mat}
      </mesh>
    </group>
  );
}

export function IncomingTorpedo({ hostile }: { hostile?: boolean }) {
  const g = useRef<THREE.Group>(null!);
  const flame = useRef<THREE.Mesh>(null!);
  const color = hostile ? "#ff4d6a" : "#ffb648";
  const glow = useMemo(() => hdr(color, 2.4), [color]);
  const exhaust = useMemo(() => hdr("#ff9a3c", 3), []);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    g.current.position.y = 1.65 + Math.sin(t * 2.2) * 0.08;
    g.current.rotation.y = t * 2.2;
    flame.current.scale.set(1, 0.8 + Math.sin(t * 30) * 0.25, 1);
  });
  return (
    <group>
      <group ref={g} position-y={1.65}>
        <mesh>
          <cylinderGeometry args={[0.055, 0.055, 0.42, 18]} />
          <meshStandardMaterial color="#c7d2da" metalness={0.85} roughness={0.25} />
        </mesh>
        <mesh position-y={-0.28} rotation-x={Math.PI}>
          <coneGeometry args={[0.055, 0.15, 18]} />
          <meshBasicMaterial color={glow} toneMapped={false} />
        </mesh>
        {[0, 1, 2, 3].map((i) => (
          <mesh key={i} position-y={0.16} rotation-y={(i * Math.PI) / 2}>
            <boxGeometry args={[0.19, 0.09, 0.01]} />
            <meshStandardMaterial color="#56636d" metalness={0.7} roughness={0.35} />
          </mesh>
        ))}
        <mesh ref={flame} position-y={0.33} raycast={noRaycast}>
          <coneGeometry args={[0.045, 0.2, 12]} />
          <meshBasicMaterial color={exhaust} toneMapped={false} transparent opacity={0.9} blending={THREE.AdditiveBlending} depthWrite={false} />
        </mesh>
      </group>
      <mesh position-y={0.8} raycast={noRaycast}>
        <cylinderGeometry args={[0.008, 0.008, 1.6, 6]} />
        <meshBasicMaterial color={glow} toneMapped={false} transparent opacity={0.45} blending={THREE.AdditiveBlending} depthWrite={false} />
      </mesh>
      <Reticle color={color} />
    </group>
  );
}

/* ------------------------------------------------------------------ one-shot effects */

export function Explosion({ onDone, decoy }: { onDone: () => void; decoy?: boolean }) {
  const ball = useRef<THREE.Mesh>(null!);
  const ballMat = useRef<THREE.MeshBasicMaterial>(null!);
  const ring = useRef<THREE.Mesh>(null!);
  const ringMat = useRef<THREE.MeshBasicMaterial>(null!);
  const column = useRef<THREE.Mesh>(null!);
  const columnMat = useRef<THREE.MeshBasicMaterial>(null!);
  const debris = useRef<THREE.Mesh[]>([]);
  const parts = useMemo(
    () =>
      Array.from({ length: 16 }, () => ({
        v: new THREE.Vector3((Math.random() - 0.5) * 3.2, 2 + Math.random() * 2.8, (Math.random() - 0.5) * 3.2),
        r: new THREE.Vector3(Math.random() * 8, Math.random() * 8, Math.random() * 8),
      })),
    [],
  );
  const scale = decoy ? 0.7 : 1;
  const hot = useMemo(() => hdr("#fff0c0", 4), []);
  const warm = useMemo(() => hdr(decoy ? "#ffc04a" : "#ff5a1f", 3), [decoy]);
  const shock = useMemo(() => hdr(decoy ? "#ffc04a" : "#ff8a3c", 2.5), [decoy]);

  useLifetime(1.9, onDone, (t, p) => {
    const fb = clamp01(t / 0.35);
    ball.current.scale.setScalar(scale * (0.15 + easeOutCubic(fb) * 0.85));
    ballMat.current.color.copy(hot).lerp(warm, clamp01(t / 0.4));
    ballMat.current.opacity = Math.max(0, 1 - t / 0.9);
    ring.current.scale.setScalar(scale * (0.2 + easeOutCubic(p) * 2.6));
    ringMat.current.opacity = (1 - p) * 0.9;
    column.current.scale.set(scale, scale * (0.2 + easeOutCubic(clamp01(t / 0.3)) * 2.4), scale);
    columnMat.current.opacity = Math.max(0, 0.8 - t / 0.7);
    parts.forEach((d, i) => {
      const m = debris.current[i];
      if (!m) return;
      const y = 0.2 + d.v.y * t - 3.2 * t * t;
      m.visible = y > -0.05;
      m.position.set(d.v.x * t * 0.55 * scale, y * scale, d.v.z * t * 0.55 * scale);
      m.rotation.set(d.r.x * t, d.r.y * t, d.r.z * t);
      m.scale.setScalar(Math.max(0.001, 1 - p));
    });
  });

  return (
    <group>
      <mesh ref={ball} position-y={0.3} raycast={noRaycast}>
        <icosahedronGeometry args={[0.6, 2]} />
        <meshBasicMaterial ref={ballMat} toneMapped={false} transparent blending={THREE.AdditiveBlending} depthWrite={false} />
      </mesh>
      <mesh ref={column} position-y={0.6} raycast={noRaycast}>
        <cylinderGeometry args={[0.12, 0.22, 0.5, 16, 1, true]} />
        <meshBasicMaterial ref={columnMat} color={warm} toneMapped={false} transparent blending={THREE.AdditiveBlending} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
      <mesh ref={ring} rotation-x={-Math.PI / 2} position-y={0.03} raycast={noRaycast}>
        <ringGeometry args={[0.42, 0.5, 64]} />
        <meshBasicMaterial ref={ringMat} color={shock} toneMapped={false} transparent blending={THREE.AdditiveBlending} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
      {parts.map((_, i) => (
        <mesh key={i} ref={(el) => el && (debris.current[i] = el)} raycast={noRaycast}>
          <boxGeometry args={[0.05, 0.05, 0.05]} />
          <meshBasicMaterial color={i % 3 === 0 ? hot : warm} toneMapped={false} />
        </mesh>
      ))}
    </group>
  );
}

export function Splash({ onDone }: { onDone: () => void }) {
  const drops = useRef<THREE.Mesh[]>([]);
  const ring = useRef<THREE.Mesh>(null!);
  const ringMat = useRef<THREE.MeshBasicMaterial>(null!);
  const parts = useMemo(
    () =>
      Array.from({ length: 18 }, () => {
        const a = Math.random() * Math.PI * 2;
        const s = 0.3 + Math.random() * 0.7;
        return { vx: Math.cos(a) * s, vz: Math.sin(a) * s, vy: 2.4 + Math.random() * 1.8 };
      }),
    [],
  );
  const water = useMemo(() => hdr("#bfeaff", 1.8), []);
  useLifetime(1.4, onDone, (t, p) => {
    ring.current.scale.setScalar(0.2 + easeOutCubic(p) * 1.8);
    ringMat.current.opacity = (1 - p) * 0.8;
    parts.forEach((d, i) => {
      const m = drops.current[i];
      if (!m) return;
      const y = d.vy * t - 4.5 * t * t;
      m.visible = y > -0.02;
      m.position.set(d.vx * t, y, d.vz * t);
      m.scale.setScalar(Math.max(0.001, 1 - p * 0.8));
    });
  });
  return (
    <group>
      <mesh ref={ring} rotation-x={-Math.PI / 2} position-y={0.02} raycast={noRaycast}>
        <ringGeometry args={[0.42, 0.48, 48]} />
        <meshBasicMaterial ref={ringMat} color={water} toneMapped={false} transparent depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
      {parts.map((_, i) => (
        <mesh key={i} ref={(el) => el && (drops.current[i] = el)} raycast={noRaycast}>
          <sphereGeometry args={[0.035, 8, 6]} />
          <meshBasicMaterial color={water} toneMapped={false} transparent opacity={0.9} />
        </mesh>
      ))}
    </group>
  );
}

export function PingWave({ color, half, onDone }: { color: string; half: number; onDone: () => void }) {
  const rings = useRef<THREE.Mesh[]>([]);
  const square = useRef<THREE.MeshBasicMaterial>(null!);
  const glow = useMemo(() => hdr(color, 2.2), [color]);
  const diag = half * Math.SQRT2;
  useLifetime(2.2, onDone, (t) => {
    rings.current.forEach((m, i) => {
      if (!m) return;
      const p = clamp01((t - i * 0.25) / 1.4);
      m.scale.setScalar(0.05 + easeOutCubic(p) * diag);
      (m.material as THREE.MeshBasicMaterial).opacity = p <= 0 ? 0 : (1 - p) * 0.9;
    });
    square.current.opacity = t < 1.6 ? (0.6 + 0.4 * Math.sin(t * 18)) * (1 - t / 1.6) : 0;
  });
  return (
    <group rotation-x={-Math.PI / 2} position-y={0.36}>
      {[0, 1, 2].map((i) => (
        <mesh key={i} ref={(el) => el && (rings.current[i] = el)} raycast={noRaycast}>
          <ringGeometry args={[0.96, 1, 72]} />
          <meshBasicMaterial color={glow} toneMapped={false} transparent opacity={0} depthWrite={false} side={THREE.DoubleSide} />
        </mesh>
      ))}
      <mesh rotation-z={Math.PI / 4} raycast={noRaycast}>
        <ringGeometry args={[diag - 0.06, diag, 4, 1]} />
        <meshBasicMaterial ref={square} color={glow} toneMapped={false} transparent opacity={0} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
}
