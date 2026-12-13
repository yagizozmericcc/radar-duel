import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";

export const MOON_DIR = new THREE.Vector3(-0.35, 0.34, -1).normalize();
export const HORIZON = "#0a1f2c";

export type Glow = { x: number; z: number; radius: number; color: string; strength?: number };

const MAX_GLOWS = 3;

const oceanVert = /* glsl */ `
uniform float uTime;
varying vec3 vWorld;

float swell(vec2 p, float t) {
  float h = 0.0;
  h += 0.16 * sin(dot(p, vec2(0.13, 0.07)) + t * 0.6);
  h += 0.09 * sin(dot(p, vec2(-0.09, 0.17)) + t * 0.8);
  h += 0.05 * sin(dot(p, vec2(0.21, -0.19)) + t * 1.1);
  return h;
}

void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  wp.y += swell(wp.xz, uTime);
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const oceanFrag = /* glsl */ `
uniform float uTime;
uniform vec3 uDeep;
uniform vec3 uShallow;
uniform vec3 uSky;
uniform vec3 uHorizon;
uniform vec3 uMoonDir;
uniform vec3 uGlowPos[${MAX_GLOWS}];
uniform vec3 uGlowColor[${MAX_GLOWS}];
uniform float uFogNear;
uniform float uFogFar;
varying vec3 vWorld;

vec2 wave(vec2 p, vec2 k, float a, float s, float t) {
  return a * k * cos(dot(p, k) + t * s);
}

vec2 slope(vec2 p, float t, float detail) {
  vec2 g = vec2(0.0);
  g += wave(p, vec2(0.13, 0.07), 0.16, 0.6, t);
  g += wave(p, vec2(-0.09, 0.17), 0.09, 0.8, t);
  g += wave(p, vec2(0.21, -0.19), 0.05, 1.1, t);
  g += detail * wave(p, vec2(1.3, 0.6), 0.03, 2.1, t);
  g += detail * wave(p, vec2(-0.7, 1.5), 0.025, 2.6, t);
  g += detail * wave(p, vec2(2.3, -1.9), 0.014, 3.3, t);
  g += detail * wave(p, vec2(-3.1, -2.2), 0.009, 4.0, t);
  g += detail * wave(p, vec2(4.7, 3.9), 0.005, 5.1, t);
  return g;
}

void main() {
  float dist = length(cameraPosition - vWorld);
  float detail = 1.0 - smoothstep(25.0, 90.0, dist);
  vec2 g = slope(vWorld.xz, uTime, detail);
  vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
  vec3 v = normalize(cameraPosition - vWorld);
  float fres = pow(1.0 - max(dot(n, v), 0.0), 4.0);

  vec3 col = mix(uDeep, uShallow, clamp(vWorld.y * 2.2 + 0.45, 0.0, 1.0));
  vec3 r = reflect(-v, n);
  vec3 skyCol = mix(uHorizon, uSky, smoothstep(0.0, 0.45, r.y));
  col = mix(col, skyCol, 0.12 + 0.88 * fres);

  vec3 h = normalize(uMoonDir + v);
  float spec = pow(max(dot(n, h), 0.0), 700.0);
  col += vec3(0.75, 0.9, 1.0) * spec * 1.3 * (0.35 + 0.65 * detail);

  for (int i = 0; i < ${MAX_GLOWS}; i++) {
    vec2 d = abs(vWorld.xz - uGlowPos[i].xz);
    float rad = max(uGlowPos[i].y, 0.001);
    float sd = sqrt(sqrt(d.x * d.x * d.x * d.x + d.y * d.y * d.y * d.y + 1e-6)) / rad;
    col += uGlowColor[i] * exp(-sd * sd) * (0.55 + 0.45 * fres);
  }

  float fog = smoothstep(uFogNear, uFogFar, dist);
  col = mix(col, uHorizon, fog);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/** `glows` is read every frame, so callers can swap its contents without re-rendering. */
export function Ocean({ glows }: { glows: { current: Glow[] } }) {
  const geometry = useMemo(() => {
    const g = new THREE.PlaneGeometry(1200, 1200, 300, 300);
    g.rotateX(-Math.PI / 2);
    return g;
  }, []);

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uDeep: { value: new THREE.Color("#010a12") },
      uShallow: { value: new THREE.Color("#0b3446") },
      uSky: { value: new THREE.Color("#123754") },
      uHorizon: { value: new THREE.Color(HORIZON) },
      uMoonDir: { value: MOON_DIR },
      uGlowPos: { value: Array.from({ length: MAX_GLOWS }, () => new THREE.Vector3(0, 1, 0)) },
      uGlowColor: { value: Array.from({ length: MAX_GLOWS }, () => new THREE.Color(0, 0, 0)) },
      uFogNear: { value: 45 },
      uFogFar: { value: 190 },
    }),
    [],
  );

  const target = useMemo(() => new THREE.Color(), []);
  const pos = useMemo(() => new THREE.Vector3(), []);

  useFrame(({ clock }, dt) => {
    uniforms.uTime.value = clock.elapsedTime;
    const k = 1 - Math.exp(-Math.min(dt, 0.1) * 2.5);
    for (let i = 0; i < MAX_GLOWS; i++) {
      const g = glows.current[i];
      if (g) {
        target.set(g.color).multiplyScalar(0.16 * (g.strength ?? 1));
        uniforms.uGlowPos.value[i].lerp(pos.set(g.x, g.radius, g.z), k);
      } else {
        target.setRGB(0, 0, 0);
      }
      uniforms.uGlowColor.value[i].lerp(target, k);
    }
  });

  return (
    <mesh geometry={geometry} raycast={() => null} renderOrder={-1}>
      <shaderMaterial vertexShader={oceanVert} fragmentShader={oceanFrag} uniforms={uniforms} />
    </mesh>
  );
}

const skyVert = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww;
}
`;

const skyFrag = /* glsl */ `
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uBand;
uniform vec3 uMoonDir;
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  float y = d.y;
  vec3 col = mix(uHorizon, uZenith, pow(smoothstep(-0.02, 0.65, y), 0.7));
  col += uBand * exp(-max(y, 0.0) * 16.0) * 0.9;
  float m = dot(d, uMoonDir);
  col += vec3(0.95, 0.97, 1.0) * smoothstep(0.99905, 0.9994, m) * 2.2;
  col += vec3(0.3, 0.5, 0.75) * pow(max(m, 0.0), 80.0) * 0.55;
  col += vec3(0.15, 0.3, 0.45) * pow(max(m, 0.0), 8.0) * 0.18;
  if (y < 0.0) col = uHorizon;
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export function Sky() {
  const ref = useRef<THREE.Mesh>(null!);
  const uniforms = useMemo(
    () => ({
      uZenith: { value: new THREE.Color("#01040a") },
      uHorizon: { value: new THREE.Color(HORIZON) },
      uBand: { value: new THREE.Color("#165e6e") },
      uMoonDir: { value: MOON_DIR },
    }),
    [],
  );
  useFrame(({ camera }) => ref.current.position.copy(camera.position));
  return (
    <mesh ref={ref} raycast={() => null} renderOrder={-2} frustumCulled={false}>
      <sphereGeometry args={[500, 32, 16]} />
      <shaderMaterial
        vertexShader={skyVert}
        fragmentShader={skyFrag}
        uniforms={uniforms}
        side={THREE.BackSide}
        depthWrite={false}
      />
    </mesh>
  );
}
