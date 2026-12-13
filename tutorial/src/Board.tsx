import type { ReactNode } from "react";
import { C, F } from "./theme";

/** Board geometry (SVG user units). */
export const TILE = 92;
export const GAP = 8;
export const GRID = TILE * 6 + GAP * 5; // 592
export const LABEL = 40;
export const BOARD = GRID + LABEL + 24;

export const cellName = (c: number) => `${"ABCDEF"[Math.floor(c / 6)]}${(c % 6) + 1}`;
export const area = (c: number) => {
  const r = Math.floor(c / 6);
  const col = c % 6;
  const out: number[] = [];
  for (let dr = -1; dr <= 1; dr++)
    for (let dc = -1; dc <= 1; dc++) {
      const rr = r + dr;
      const cc = col + dc;
      if (rr >= 0 && rr < 6 && cc >= 0 && cc < 6) out.push(rr * 6 + cc);
    }
  return out;
};
/** Center of a cell inside the board group. */
export const cellXY = (c: number): [number, number] => [
  LABEL + (c % 6) * (TILE + GAP) + TILE / 2,
  LABEL + Math.floor(c / 6) * (TILE + GAP) + TILE / 2,
];

export type Glow = "signal" | "clear" | "pending" | "preview" | "enemyPing";
export type Look = {
  base?: number; // opacity 0..1
  decoy?: number;
  glow?: Glow;
  glowK?: number; // 0..1 strength
  hit?: number; // 0..1 progress
  miss?: number;
  decoyHit?: number;
  select?: boolean;
  ghost?: number;
};

const GLOW: Record<Glow, string> = {
  signal: C.signal,
  clear: C.clear,
  pending: C.pending,
  preview: C.zama,
  enemyPing: C.red,
};

type Props = {
  side: "enemy" | "own";
  title: string;
  subtitle: string;
  look?: (c: number) => Look;
  /** 0..1, a shimmer of ciphertext over every tile (encryption moment). */
  cipher?: number;
  children?: ReactNode;
  scale?: number;
};

export function Board({ side, title, subtitle, look = () => ({}), cipher = 0, children, scale = 1 }: Props) {
  const accent = side === "enemy" ? C.red : C.green;
  return (
    <div style={{ width: BOARD * scale, display: "flex", flexDirection: "column", alignItems: "center", gap: 14 * scale }}>
      <div style={{ textAlign: "center" }}>
        <div style={{ fontFamily: F.label, fontWeight: 700, fontSize: 30 * scale, letterSpacing: "0.32em", color: accent, textTransform: "uppercase" }}>
          {title}
        </div>
        <div style={{ fontFamily: F.label, fontWeight: 600, fontSize: 17 * scale, letterSpacing: "0.22em", color: C.dim, textTransform: "uppercase", marginTop: 4 }}>
          {subtitle}
        </div>
      </div>
      <svg width={BOARD * scale} height={BOARD * scale} viewBox={`0 0 ${BOARD} ${BOARD}`} style={{ overflow: "visible" }}>
        <defs>
          <filter id={`glow-${side}`} x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="8" />
          </filter>
        </defs>
        {/* frame */}
        <rect x={LABEL - 18} y={LABEL - 18} width={GRID + 36} height={GRID + 36} rx="10" fill="rgba(8,16,24,0.92)" stroke={accent} strokeOpacity="0.55" strokeWidth="2" />
        {[0, 1, 2, 3].map((k) => {
          const x = k % 2 ? LABEL + GRID + 18 : LABEL - 18;
          const y = k > 1 ? LABEL + GRID + 18 : LABEL - 18;
          const dx = k % 2 ? -1 : 1;
          const dy = k > 1 ? -1 : 1;
          return <path key={k} d={`M${x} ${y + dy * 46}V${y}H${x + dx * 46}`} fill="none" stroke={accent} strokeWidth="5" />;
        })}
        {/* labels */}
        {Array.from({ length: 6 }, (_, i) => (
          <g key={i} fontFamily={F.label} fontWeight={700} fontSize="22" fill={accent} fillOpacity="0.85" textAnchor="middle">
            <text x={LABEL + i * (TILE + GAP) + TILE / 2} y={LABEL - 26}>
              {i + 1}
            </text>
            <text x={LABEL - 32} y={LABEL + i * (TILE + GAP) + TILE / 2 + 8}>
              {"ABCDEF"[i]}
            </text>
          </g>
        ))}
        {/* tiles */}
        {Array.from({ length: 36 }, (_, c) => {
          const l = look(c);
          const [cx, cy] = cellXY(c);
          const x = cx - TILE / 2;
          const y = cy - TILE / 2;
          const g = l.glow ? GLOW[l.glow] : null;
          const k = l.glowK ?? 1;
          return (
            <g key={c}>
              <rect x={x} y={y} width={TILE} height={TILE} rx="6" fill="#0d1b26" stroke={accent} strokeOpacity="0.22" strokeWidth="1.5" />
              {g && (
                <>
                  <rect x={x} y={y} width={TILE} height={TILE} rx="6" fill={g} fillOpacity={0.3 * k} stroke={g} strokeOpacity={0.95 * k} strokeWidth="2.5" />
                  <rect x={x} y={y} width={TILE} height={TILE} rx="6" fill={g} fillOpacity={0.22 * k} filter={`url(#glow-${side})`} />
                </>
              )}
              {cipher > 0 && !l.base && !l.decoy && (
                <text x={cx} y={cy + 6} textAnchor="middle" fontFamily={F.mono} fontSize="17" fill={C.zama} fillOpacity={cipher * 0.75}>
                  {cipherText(c)}
                </text>
              )}
              {l.select && <rect x={x - 4} y={y - 4} width={TILE + 8} height={TILE + 8} rx="9" fill="none" stroke={C.zama} strokeWidth="4" />}
              {!!l.ghost && <Ship cx={cx} cy={cy} opacity={l.ghost} ghost />}
              {!!l.base && <Ship cx={cx} cy={cy} opacity={l.base} />}
              {!!l.decoy && <Buoy cx={cx} cy={cy} opacity={l.decoy} />}
              {!!l.miss && <circle cx={cx} cy={cy} r={22 + 8 * (1 - l.miss)} fill="none" stroke="#cfe3ee" strokeOpacity={l.miss * 0.85} strokeWidth="4" />}
              {!!l.hit && <Burst cx={cx} cy={cy} p={l.hit} color={C.red} />}
              {!!l.decoyHit && <Burst cx={cx} cy={cy} p={l.decoyHit} color={C.zama} />}
            </g>
          );
        })}
        {children}
      </svg>
    </div>
  );
}

const HEX = "0123456789abcdef";
function cipherText(c: number) {
  let s = "";
  let x = Math.imul(c + 7, 2654435761) >>> 0;
  for (let i = 0; i < 4; i++) {
    x = (Math.imul(x, 1103515245) + 12345) >>> 0;
    s += HEX[(x >>> 16) % 16];
  }
  return s;
}

export function Ship({ cx, cy, opacity = 1, ghost }: { cx: number; cy: number; opacity?: number; ghost?: boolean }) {
  const s = 0.5 + 0.5 * Math.min(1, opacity * 1.4);
  return (
    <g transform={`translate(${cx} ${cy}) scale(${s}) rotate(-24)`} opacity={opacity}>
      <path
        d="M-36 6 L-28 -6 H30 L38 6 L30 12 H-30 Z"
        fill={ghost ? "none" : "#1f3a46"}
        stroke={ghost ? C.dim : C.green}
        strokeWidth="2.5"
        strokeDasharray={ghost ? "6 5" : undefined}
      />
      {!ghost && <path d="M-24 2 H24" stroke={C.green} strokeWidth="2" strokeOpacity="0.8" />}
      <path d="M-8 -6 V-16 H10 V-6 M2 -16 V-24" fill={ghost ? "none" : "#2a4d5c"} stroke={ghost ? C.dim : C.green} strokeWidth="2.5" />
    </g>
  );
}

export function Buoy({ cx, cy, opacity = 1 }: { cx: number; cy: number; opacity?: number }) {
  return (
    <g transform={`translate(${cx} ${cy})`} opacity={opacity}>
      <ellipse cx="0" cy="14" rx="20" ry="7" fill="#000" fillOpacity="0.35" />
      <path d="M-14 10 Q0 22 14 10 L10 -2 H-10 Z" fill={C.zama} stroke={C.ink} strokeWidth="2" />
      <path d="M0 -2 V-24" stroke={C.zama} strokeWidth="4" />
      <circle cx="0" cy="-26" r="5" fill={C.zama} />
    </g>
  );
}

export function Burst({ cx, cy, p, color }: { cx: number; cy: number; p: number; color: string }) {
  const r = 14 + 30 * p;
  return (
    <g transform={`translate(${cx} ${cy})`}>
      <circle r={r + 18 * (1 - p)} fill={color} fillOpacity={0.25 * (1 - p) + 0.12} />
      {Array.from({ length: 8 }, (_, i) => {
        const a = (i / 8) * Math.PI * 2;
        return (
          <line
            key={i}
            x1={Math.cos(a) * r * 0.45}
            y1={Math.sin(a) * r * 0.45}
            x2={Math.cos(a) * r}
            y2={Math.sin(a) * r}
            stroke={color}
            strokeWidth="5"
            strokeLinecap="round"
            opacity={Math.min(1, p * 2)}
          />
        );
      })}
      <path d="M-14 -14 L14 14 M14 -14 L-14 14" stroke={color} strokeWidth="7" strokeLinecap="round" opacity={Math.min(1, p * 1.6)} />
    </g>
  );
}
