import type { ReactNode } from "react";

/**
 * Bespoke tactical diagrams for the field manual. Each glyph draws the mechanic it explains
 * on a 4×4 slice of the board, in the brand yellow on ink.
 */

const Y = "#FFD208";
const INK = "#0b0b0b";
const CELL = 12;
const PITCH = 15;
const O = 4.5;

const at = (i: number) => O + i * PITCH;

function Grid({ skip = [] as [number, number][] }) {
  const out = [];
  for (let y = 0; y < 4; y++)
    for (let x = 0; x < 4; x++) {
      if (skip.some(([a, b]) => a === x && b === y)) continue;
      out.push(<rect key={`${x}${y}`} x={at(x)} y={at(y)} width={CELL} height={CELL} rx={1.5} fill="rgba(255,210,8,0.07)" stroke="rgba(255,210,8,0.26)" />);
    }
  return <>{out}</>;
}

/** tiny top-down hull used inside a cell */
const Hull = ({ x, y, color = INK }: { x: number; y: number; color?: string }) => (
  <path d={`M${at(x) + 2.5} ${at(y) + 6} l2.5 -2.5 h5 l1.5 2.5 l-1.5 2.5 h-5 z`} fill={color} />
);

const svg = (children: ReactNode) => (
  <svg viewBox="0 0 64 64" width="64" height="64" aria-hidden>
    {children}
  </svg>
);

export const GlyphSetup = () =>
  svg(
    <>
      <Grid skip={[[0, 0], [2, 1], [1, 3], [3, 2]]} />
      {([[0, 0], [2, 1], [1, 3]] as const).map(([x, y]) => (
        <g key={`${x}${y}`}>
          <rect x={at(x)} y={at(y)} width={CELL} height={CELL} rx={1.5} fill={Y} />
          <Hull x={x} y={y} />
        </g>
      ))}
      <rect x={at(3) + 0.75} y={at(2) + 0.75} width={CELL - 1.5} height={CELL - 1.5} rx={1.5} fill="none" stroke={Y} strokeWidth={1.5} strokeDasharray="2.5 2" />
      <circle cx={at(3) + 6} cy={at(2) + 6} r={2} fill={Y} />
    </>,
  );

export const GlyphEnergy = () =>
  svg(
    <>
      {[0, 1, 2, 3, 4].map((i) => (
        <rect
          key={i}
          x={7 + i * 10.5}
          y={20}
          width={8}
          height={36}
          rx={1.5}
          fill={i < 3 ? Y : "rgba(255,210,8,0.07)"}
          stroke={i < 3 ? Y : "rgba(255,210,8,0.32)"}
        />
      ))}
      {[0, 1, 2].map((i) => (
        <rect key={i} x={9 + i * 10.5} y={23} width={4} height={2} fill={INK} />
      ))}
      <path d="M44 6 h12 M50 0 v12" stroke={Y} strokeWidth={2.5} transform="translate(0 2)" />
      <path d="M7 60 h50" stroke="rgba(255,210,8,0.32)" />
    </>,
  );

export const GlyphSonar = () =>
  svg(
    <>
      <Grid skip={[[1, 2]]} />
      <rect x={at(0) - 2} y={at(1) - 2} width={PITCH * 3 + 1} height={PITCH * 3 + 1} rx={2.5} fill="rgba(255,210,8,0.16)" stroke={Y} strokeWidth={1.75} />
      <rect x={at(1)} y={at(2)} width={CELL} height={CELL} rx={1.5} fill={Y} />
      <circle cx={at(1) + 6} cy={at(2) + 6} r={2} fill={INK} />
      <path d={`M${at(1) + 6 - 13} ${at(2) + 6 - 13} a 18.4 18.4 0 0 1 26 0`} fill="none" stroke={Y} strokeWidth={1.75} strokeLinecap="round" />
      <path d={`M${at(1) + 6 - 20} ${at(2) + 6 - 20} a 28.3 28.3 0 0 1 40 0`} fill="none" stroke={Y} strokeWidth={1.75} strokeLinecap="round" opacity={0.45} />
    </>,
  );

export const GlyphTorpedo = () => {
  const cx = at(2) + 6;
  const cy = at(1) + 6;
  return svg(
    <>
      <Grid skip={[[2, 1]]} />
      <rect x={at(2)} y={at(1)} width={CELL} height={CELL} rx={1.5} fill={Y} />
      <path d={`M${cx - 3} ${cy - 3} l6 6 M${cx + 3} ${cy - 3} l-6 6`} stroke={INK} strokeWidth={2.2} strokeLinecap="round" />
      <circle cx={cx} cy={cy} r={11} fill="none" stroke={Y} strokeWidth={1.75} />
      <path d={`M${cx} 0 v${cy - 13} M${cx} ${cy + 13} V64 M0 ${cy} h${cx - 13} M${cx + 13} ${cy} H64`} stroke={Y} strokeWidth={1.5} />
    </>,
  );
};

export const GlyphDive = () =>
  svg(
    <>
      <Grid skip={[[0, 3], [3, 0]]} />
      <rect x={at(0) + 0.75} y={at(3) + 0.75} width={CELL - 1.5} height={CELL - 1.5} rx={1.5} fill="none" stroke={Y} strokeWidth={1.5} strokeDasharray="2.5 2" opacity={0.7} />
      <Hull x={0} y={3} color="rgba(255,210,8,0.45)" />
      <rect x={at(3)} y={at(0)} width={CELL} height={CELL} rx={1.5} fill={Y} />
      <Hull x={3} y={0} />
      <path d={`M${at(0) + 10} ${at(3) + 1} C 18 30, 30 20, ${at(3) - 3} ${at(0) + 9}`} fill="none" stroke={Y} strokeWidth={2} strokeDasharray="3 3" strokeLinecap="round" />
      <path d={`M${at(3) - 9} ${at(0) + 6} l6 3 -3 6`} fill="none" stroke={Y} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </>,
  );

export const GlyphVictory = () =>
  svg(
    <>
      {[0, 1, 2].map((i) => {
        const y = 10 + i * 17;
        return (
          <g key={i}>
            <path d={`M8 ${y + 5} l5 -5 h34 l8 5 -8 5 h-34 z`} fill={Y} />
            <rect x={20} y={y - 4} width={12} height={4} fill={Y} />
            <path d={`M6 ${y + 11} L58 ${y - 3}`} stroke={INK} strokeWidth={3.5} />
            <path d={`M6 ${y + 11} L58 ${y - 3}`} stroke={Y} strokeWidth={1.25} opacity={0.9} />
          </g>
        );
      })}
    </>,
  );
