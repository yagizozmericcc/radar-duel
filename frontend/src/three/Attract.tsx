import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { area } from "../chain";
import { ACCENT, Board3D, CellState } from "./Board3D";
import { Ship } from "./Pieces";

/** Scripted salvo the attract-mode board plays on a loop. */
const SALVO: { cell: number; result: "hit" | "decoy" | "miss" }[] = [
  { cell: 28, result: "hit" },
  { cell: 9, result: "miss" },
  { cell: 21, result: "decoy" },
  { cell: 33, result: "miss" },
  { cell: 16, result: "hit" },
  { cell: 4, result: "miss" },
];
const STEPS = SALVO.length * 2 + 3;

function demoCells(step: number): CellState[] {
  const cells: CellState[] = Array.from({ length: 36 }, () => ({}));
  area(22).forEach((c) => (cells[c].scan = "signal"));
  area(7).forEach((c) => (cells[c].scan = "clear"));
  const s = step % STEPS;
  const shot = Math.floor(s / 2);
  SALVO.forEach((x, i) => {
    const resolved = i < shot || (i === shot && s % 2 === 1);
    if (resolved) {
      if (x.result === "hit") cells[x.cell].hit = true;
      else if (x.result === "decoy") cells[x.cell].decoyHit = true;
      else cells[x.cell].miss = true;
    } else if (i === shot) cells[x.cell].incoming = true;
  });
  return cells;
}

function SailingShip({ z, speed, offset, scale }: { z: number; speed: number; offset: number; scale: number }) {
  const g = useRef<THREE.Group>(null!);
  useFrame(({ clock }) => {
    const span = 120;
    g.current.position.x = (((clock.elapsedTime * speed + offset) % span) + span) % span - span / 2;
  });
  return (
    <group ref={g} position={[0, 0.02, z]} scale={scale}>
      <Ship accent="#8fefff" heading={0} />
    </group>
  );
}

export function AttractScene({ position = [0, 0, 0] as [number, number, number] }) {
  const [step, setStep] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setStep((s) => s + 1), 2300);
    return () => clearInterval(t);
  }, []);
  const cells = useMemo(() => demoCells(step), [step]);
  return (
    <>
      <Board3D cells={cells} position={position} side="enemy" sweep />
      <SailingShip z={-22} speed={1.1} offset={10} scale={3.2} />
      <SailingShip z={-34} speed={0.8} offset={70} scale={3.6} />
      <SailingShip z={-48} speed={0.6} offset={35} scale={4} />
    </>
  );
}

export const ATTRACT_GLOW = { x: 0, z: 0, radius: 5.5, color: ACCENT.enemy, strength: 0.9 };
