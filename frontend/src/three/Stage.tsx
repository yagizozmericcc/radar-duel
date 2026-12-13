import { Sparkles, Stars } from "@react-three/drei";
import { Canvas, useFrame } from "@react-three/fiber";
import { Bloom, EffectComposer, Vignette } from "@react-three/postprocessing";
import { Suspense } from "react";
import * as THREE from "three";
import tunnel from "tunnel-rat";
import { Glow, Ocean, Sky } from "./Environment";

/** Screens render their 3D content into this tunnel; the one persistent canvas renders it. */
export const scene = tunnel();

/* ------------------------------------------------------------------ ocean glows */

const glowStore: { current: Glow[] } = { current: [] };

/** Declares the coloured glows the ocean should show under the current scene. */
export function OceanGlows({ value }: { value: Glow[] }) {
  glowStore.current = value;
  return null;
}

/* ------------------------------------------------------------------ camera rig */

export type Pad = { top: number; right: number; bottom: number; left: number };
const KEYS = ["top", "right", "bottom", "left"] as const;

type RigProps = {
  focus: [number, number, number];
  /** world-space width and depth that must stay in view */
  extent: [number, number];
  pad?: Partial<Pad>;
  /** camera elevation in radians */
  elevation?: number;
  orbit?: boolean;
  parallax?: boolean;
};

const rig = {
  init: false,
  pad: { top: 0, right: 0, bottom: 0, left: 0 } as Pad,
  focus: new THREE.Vector3(),
  el: 0.9,
  az: 0,
  dist: 30,
  px: 0,
  py: 0,
};
const tmp = new THREE.Vector3();
const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Glides the camera so the requested area fits the screen space left free by the HUD. */
export function CameraRig({ focus, extent, pad: padIn, elevation = 0.95, orbit, parallax }: RigProps) {
  useFrame((state, dt) => {
    const cam = state.camera as THREE.PerspectiveCamera;
    const { width: W, height: H } = state.size;
    const pad: Pad = { top: 0, right: 0, bottom: 0, left: 0, ...padIn };
    const k = 1 - Math.exp(-Math.min(dt, 0.1) * 2.4);

    if (!rig.init) {
      rig.pad = { ...pad };
      rig.focus.set(...focus);
      rig.el = elevation + 0.3;
    }
    for (const key of KEYS) rig.pad[key] += (pad[key] - rig.pad[key]) * k;
    rig.focus.lerp(tmp.set(...focus), k);
    rig.el += (elevation - rig.el) * k;
    if (orbit) rig.az += dt * 0.045;
    else {
      rig.az = wrapAngle(rig.az);
      rig.az += -rig.az * k;
    }
    const pk = 1 - Math.exp(-dt * 3);
    rig.px += ((parallax ? state.pointer.x : 0) - rig.px) * pk;
    rig.py += ((parallax ? state.pointer.y : 0) - rig.py) * pk;

    const availW = Math.max(160, W - rig.pad.left - rig.pad.right);
    const availH = Math.max(160, H - rig.pad.top - rig.pad.bottom);
    const vt = Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2);
    const ht = vt * (W / H);
    const projH = extent[1] * Math.sin(rig.el) + 1.4 * Math.cos(rig.el);
    const want = Math.max(extent[0] / (2 * ht * (availW / W)), projH / (2 * vt * (availH / H))) * 1.08;

    if (!rig.init) {
      rig.dist = want * 1.9;
      rig.init = true;
    }
    rig.dist += (want - rig.dist) * k;

    const az = rig.az + rig.px * 0.06;
    const el = rig.el + rig.py * 0.025;
    cam.position.set(
      rig.focus.x + Math.sin(az) * Math.cos(el) * rig.dist,
      rig.focus.y + Math.sin(el) * rig.dist,
      rig.focus.z + Math.cos(az) * Math.cos(el) * rig.dist,
    );
    cam.lookAt(rig.focus);
    cam.setViewOffset(W, H, (rig.pad.right - rig.pad.left) / 2, (rig.pad.bottom - rig.pad.top) / 2, W, H);
    cam.updateProjectionMatrix();
  });
  return null;
}

/* ------------------------------------------------------------------ stage */

export function Stage() {
  return (
    <div className="stage" aria-hidden>
      <Canvas
        dpr={[1, 2]}
        camera={{ fov: 36, near: 0.1, far: 1200, position: [0, 30, 30] }}
        gl={{ antialias: false, powerPreference: "high-performance" }}
      >
        <color attach="background" args={["#02060c"]} />
        <Sky />
        <Ocean glows={glowStore} />
        <ambientLight intensity={0.35} color="#7fa8c9" />
        <hemisphereLight args={["#9ccfff", "#03121c", 0.55]} />
        <directionalLight position={[-8, 14, -10]} intensity={1.5} color="#d6e8ff" />
        <directionalLight position={[10, 5, 12]} intensity={0.45} color="#3ee6a8" />
        <Stars radius={260} depth={60} count={2600} factor={5} saturation={0} fade speed={0.4} />
        <Sparkles count={70} scale={[34, 5, 24]} size={2.2} speed={0.25} opacity={0.35} color="#8fefff" position={[0, 2.5, 0]} />
        <Suspense fallback={null}>
          <scene.Out />
        </Suspense>
        <EffectComposer multisampling={4}>
          <Bloom mipmapBlur intensity={0.9} luminanceThreshold={0.62} luminanceSmoothing={0.18} />
          <Vignette offset={0.22} darkness={0.72} />
        </EffectComposer>
      </Canvas>
    </div>
  );
}
