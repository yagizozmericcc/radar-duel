import type { CSSProperties, ReactNode } from "react";
import { AbsoluteFill, Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { C, F, heading } from "./theme";

/** 0→1 ease-in starting at `from` frames, lasting `dur` frames. */
export const ramp = (frame: number, from: number, dur = 15) =>
  interpolate(frame, [from, from + dur], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.out(Easing.cubic) });

export function useEnter(delay = 0) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return spring({ frame: frame - delay, fps, config: { damping: 200 } });
}

export function Background() {
  const frame = useCurrentFrame();
  const drift = Math.sin(frame / 90) * 40;
  return (
    <AbsoluteFill
      style={{
        background: `radial-gradient(1100px 700px at ${70 + drift / 20}% 55%, rgba(30, 90, 110, 0.35), transparent 70%),
          radial-gradient(900px 600px at 15% 20%, rgba(120, 30, 50, 0.22), transparent 70%), ${C.bg}`,
      }}
    >
      <svg width="1920" height="1080" style={{ position: "absolute", opacity: 0.08 }}>
        {Array.from({ length: 24 }, (_, i) => (
          <line key={`v${i}`} x1={i * 84 + (frame % 84)} y1="0" x2={i * 84 + (frame % 84) - 300} y2="1080" stroke="#8cdcff" />
        ))}
      </svg>
    </AbsoluteFill>
  );
}

export function LogoMark({ size = 64, spin = 0 }: { size?: number; spin?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32">
      <rect width="32" height="32" rx="7" fill={C.zama} />
      <circle cx="16" cy="16" r="12" fill={C.ink} />
      <circle cx="16" cy="16" r="6.5" fill="none" stroke={C.zama} strokeOpacity="0.45" strokeWidth="1.2" />
      <path d="M16 16V4a12 12 0 0 1 10.39 6z" fill={C.zama} transform={`rotate(${spin} 16 16)`} />
      <rect x="8.2" y="17.6" width="3.6" height="3.6" rx="0.8" fill={C.zama} />
    </svg>
  );
}

export function Wordmark({ size = 56 }: { size?: number }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: size * 0.12 }}>
      <div style={{ ...heading(size), color: C.text }}>
        Radar <span style={{ color: C.zama }}>Duel</span>
      </div>
      <div style={{ fontFamily: F.label, fontWeight: 600, fontSize: size * 0.24, letterSpacing: "0.4em", color: C.dim, textTransform: "uppercase" }}>
        Encrypted naval strategy
      </div>
    </div>
  );
}

/** Left-hand caption: step index, title, optional energy cost and explanation. */
export function Caption({ index, title, cost, children, note }: { index: number; title: string; cost?: number; children: ReactNode; note?: string }) {
  const frame = useCurrentFrame();
  const a = ramp(frame, 0, 18);
  const b = ramp(frame, 8, 18);
  return (
    <div style={{ position: "absolute", left: 130, top: 250, width: 640, display: "flex", flexDirection: "column", gap: 26 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 18, opacity: a, transform: `translateY(${(1 - a) * 20}px)` }}>
        <span style={{ fontFamily: F.mono, fontSize: 26, color: C.faint }}>{String(index).padStart(2, "0")}</span>
        <span style={{ height: 2, width: 60, background: C.zama }} />
        {cost !== undefined && <Cost n={cost} />}
        {note && <span style={{ fontFamily: F.label, fontWeight: 600, fontSize: 20, letterSpacing: "0.16em", color: C.dim, textTransform: "uppercase" }}>{note}</span>}
      </div>
      <div style={{ ...heading(104), color: C.text, opacity: a, transform: `translateY(${(1 - a) * 30}px)` }}>{title}</div>
      <div style={{ fontFamily: F.body, fontSize: 34, lineHeight: 1.4, color: C.dim, opacity: b, transform: `translateY(${(1 - b) * 20}px)` }}>{children}</div>
    </div>
  );
}

export function Cost({ n }: { n: number }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 4, padding: "6px 12px", background: C.zama, color: C.ink, borderRadius: 4, fontFamily: F.label, fontWeight: 700, fontSize: 20, letterSpacing: "0.12em" }}>
      {Array.from({ length: n }, (_, i) => (
        <Bolt key={i} size={18} />
      ))}
      <span style={{ marginLeft: 6 }}>{n} ENERGY</span>
    </span>
  );
}

export function Bolt({ size = 18, color = "currentColor" }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24">
      <path d="M13 2 4 14h7l-1 8 9-12h-7z" fill={color} />
    </svg>
  );
}

/** Highlighted phrase in a caption. */
export const Em = ({ children, color = C.text }: { children: ReactNode; color?: string }) => <b style={{ color, fontWeight: 600 }}>{children}</b>;

/** Brand tag like the in-game result badges. */
export function Tag({ children, color, solid, style }: { children: ReactNode; color: string; solid?: boolean; style?: CSSProperties }) {
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 10,
        padding: "8px 16px",
        borderRadius: 5,
        border: `2px solid ${color}`,
        background: solid ? color : "rgba(11,11,11,0.85)",
        color: solid ? C.ink : color,
        fontFamily: F.label,
        fontWeight: 700,
        fontSize: 24,
        letterSpacing: "0.16em",
        textTransform: "uppercase",
        ...style,
      }}
    >
      {children}
    </span>
  );
}

/** The in-game move pipeline: Send → Onchain → Decrypt. `p` runs 0..steps.length. */
export function Steps({ labels, p }: { labels: string[]; p: number }) {
  return (
    <div style={{ display: "flex", gap: 8, width: 520 }}>
      {labels.map((l, i) => {
        const done = p >= i + 1;
        const on = !done && p >= i;
        const color = done ? C.zama : on ? C.text : C.faint;
        return (
          <div key={l} style={{ flex: 1, display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, fontFamily: F.label, fontWeight: 700, fontSize: 18, letterSpacing: "0.14em", color, textTransform: "uppercase" }}>
              <span
                style={{
                  width: 22,
                  height: 22,
                  display: "grid",
                  placeItems: "center",
                  borderRadius: 3,
                  border: `1.5px solid ${color}`,
                  background: done ? C.zama : "transparent",
                  color: done ? C.ink : color,
                  fontFamily: F.mono,
                  fontSize: 13,
                }}
              >
                {done ? "✓" : i + 1}
              </span>
              {l}
            </div>
            <div style={{ height: 4, background: "rgba(140,220,255,0.18)", overflow: "hidden" }}>
              <div style={{ height: "100%", width: `${Math.max(0, Math.min(1, p - i)) * 100}%`, background: C.zama }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Mouse pointer with a click ripple at `clickAt` (frame). */
export function Cursor({ x, y, clickAt, frame }: { x: number; y: number; clickAt?: number; frame: number }) {
  const k = clickAt !== undefined ? ramp(frame, clickAt, 14) : 0;
  const pressed = clickAt !== undefined && frame >= clickAt && frame < clickAt + 5;
  return (
    <g transform={`translate(${x} ${y})`}>
      {clickAt !== undefined && frame >= clickAt && <circle r={10 + 40 * k} fill="none" stroke={C.zama} strokeWidth="3" opacity={1 - k} />}
      <g transform={`scale(${pressed ? 0.88 : 1})`}>
        <path d="M0 0 L0 34 L9 26 L15 40 L21 37 L15 24 L27 24 Z" fill="#fff" stroke={C.ink} strokeWidth="2.5" strokeLinejoin="round" />
      </g>
    </g>
  );
}

/** Interpolates a pointer along waypoints: [[frame, x, y], ...]. */
export function pathAt(frame: number, pts: [number, number, number][]): [number, number] {
  const f = pts.map((p) => p[0]);
  const opts = { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.inOut(Easing.cubic) } as const;
  return [interpolate(frame, f, pts.map((p) => p[1]), opts), interpolate(frame, f, pts.map((p) => p[2]), opts)];
}

/** Small "what the opponent sees" panel. */
export function Inset({ title, children, style }: { title: string; children: ReactNode; style?: CSSProperties }) {
  return (
    <div
      style={{
        padding: "18px 22px",
        borderRadius: 10,
        border: `1.5px solid ${C.stroke}`,
        background: "rgba(11,11,11,0.88)",
        display: "flex",
        flexDirection: "column",
        gap: 10,
        ...style,
      }}
    >
      <div style={{ fontFamily: F.label, fontWeight: 700, fontSize: 17, letterSpacing: "0.2em", color: C.red, textTransform: "uppercase" }}>{title}</div>
      <div style={{ fontFamily: F.body, fontSize: 24, color: C.text, display: "flex", flexDirection: "column", gap: 6 }}>{children}</div>
    </div>
  );
}

export function Lock({ size = 22, color = C.zama }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" style={{ display: "inline-block", verticalAlign: "-3px" }}>
      <rect x="5" y="10" width="14" height="10" rx="2" fill="none" stroke={color} strokeWidth="2.2" />
      <path d="M8 10V7a4 4 0 0 1 8 0v3" fill="none" stroke={color} strokeWidth="2.2" />
    </svg>
  );
}
