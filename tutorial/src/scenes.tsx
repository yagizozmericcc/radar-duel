import type { ReactNode } from "react";
import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";
import { BOARD, Board, GRID, LABEL, Look, Ship, TILE, area, cellXY } from "./Board";
import { Bolt, Caption, Cursor, Em, Inset, Lock, LogoMark, Steps, Tag, Wordmark, pathAt, ramp, useEnter } from "./ui";
import { C, F, heading } from "./theme";

/** Right-hand stage that holds a board. */
const Stage = ({ children, top = 96 }: { children: ReactNode; top?: number }) => (
  <div style={{ position: "absolute", left: 1060, top, width: BOARD, display: "flex", flexDirection: "column", alignItems: "center", gap: 18, whiteSpace: "nowrap" }}>
    {children}
  </div>
);

/** A torpedo streak from `from` to `to` (board units), `p` 0..1. */
function Torpedo({ from, to, p }: { from: [number, number]; to: [number, number]; p: number }) {
  if (p <= 0 || p >= 1) return null;
  const x = from[0] + (to[0] - from[0]) * p;
  const y = from[1] + (to[1] - from[1]) * p;
  const tx = from[0] + (to[0] - from[0]) * Math.max(0, p - 0.35);
  const ty = from[1] + (to[1] - from[1]) * Math.max(0, p - 0.35);
  return (
    <g>
      <line x1={tx} y1={ty} x2={x} y2={y} stroke={C.zama} strokeOpacity="0.5" strokeWidth="6" strokeLinecap="round" />
      <circle cx={x} cy={y} r="16" fill={C.zama} fillOpacity="0.3" />
      <circle cx={x} cy={y} r="8" fill="#fff" />
    </g>
  );
}

/** Expanding sonar ring centred on a cell. */
function Ping({ cell, p, color = C.pending }: { cell: number; p: number; color?: string }) {
  if (p <= 0 || p >= 1) return null;
  const [cx, cy] = cellXY(cell);
  return <circle cx={cx} cy={cy} r={20 + (TILE * 1.6) * p} fill="none" stroke={color} strokeWidth="4" opacity={1 - p} />;
}

const FLEET = { bases: [7, 21, 24], decoy: 4 };

// ------------------------------------------------------------------------------------- intro
export function Intro() {
  const frame = useCurrentFrame();
  const a = useEnter(0);
  const words = ["Hide.", "Listen.", "Strike."];
  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", gap: 48 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 36, transform: `scale(${0.9 + 0.1 * a})`, opacity: a }}>
        <LogoMark size={150} spin={frame * 4} />
        <Wordmark size={110} />
      </div>
      <div style={{ display: "flex", gap: 34 }}>
        {words.map((w, i) => {
          const k = ramp(frame, 25 + i * 12, 14);
          return (
            <span key={w} style={{ ...heading(64), color: i === 2 ? C.zama : C.text, opacity: k, transform: `translateY(${(1 - k) * 24}px)` }}>
              {w}
            </span>
          );
        })}
      </div>
      <div style={{ opacity: ramp(frame, 65), fontFamily: F.label, fontWeight: 700, fontSize: 30, letterSpacing: "0.34em", color: C.dim, textTransform: "uppercase" }}>
        How to play · in under a minute
      </div>
    </AbsoluteFill>
  );
}

// ------------------------------------------------------------------------------------- setup
export function Setup() {
  const f = useCurrentFrame();
  const order = [...FLEET.bases, FLEET.decoy];
  const clicks = [34, 58, 82, 106];
  const pts: [number, number, number][] = [[0, GRID + 60, GRID + 40]];
  order.forEach((c, i) => {
    const [x, y] = cellXY(c);
    pts.push([clicks[i] - 2, x + 6, y + 4]);
  });
  pts.push([140, GRID + 80, GRID + 60]);
  const [cx, cy] = pathAt(f, pts);
  const lastClick = [...clicks].reverse().find((t) => f >= t);
  const enc = ramp(f, 128, 26);
  const scanY = interpolate(f, [128, 160], [LABEL - 18, LABEL + GRID + 18], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const look = (c: number): Look => {
    const i = order.indexOf(c);
    if (i < 0) return {};
    const k = ramp(f, clicks[i], 10);
    return c === FLEET.decoy ? { decoy: k } : { base: k };
  };
  return (
    <AbsoluteFill>
      <Caption index={1} title="Hide your fleet">
        Place <Em>3 bases</Em> and <Em>1 decoy</Em> on your 6×6 waters. They are <Em color={C.zama}>encrypted in your browser</Em> before they ever leave it.
      </Caption>
      <Stage>
        <Board side="own" title="Your waters" subtitle="Only you can see this" look={look} cipher={enc * (f < 175 ? 1 : 0.45)}>
          {f >= 128 && f <= 162 && <rect x={LABEL - 18} y={scanY - 3} width={GRID + 36} height="6" fill={C.zama} opacity="0.9" />}
          {f < 150 && <Cursor x={cx} y={cy} frame={f} clickAt={lastClick} />}
        </Board>
        <div style={{ opacity: ramp(f, 150), transform: `translateY(${(1 - ramp(f, 150)) * 14}px)` }}>
          <Tag color={C.zama} solid>
            <Lock color={C.ink} /> Encrypted · only you can decrypt it
          </Tag>
        </div>
      </Stage>
    </AbsoluteFill>
  );
}

// ------------------------------------------------------------------------------------- energy
export function Energy() {
  const f = useCurrentFrame();
  const turns = [
    { at: 18, label: "Turn 1", gain: "+2" },
    { at: 50, label: "Turn 2", gain: "+2" },
    { at: 82, label: "Turn 3", gain: "+2 → max 5" },
  ];
  const lit = f >= 82 ? 5 : f >= 50 ? 4 : f >= 18 ? 2 : 0;
  const shown = turns.filter((t) => f >= t.at).pop();
  const costs: [string, number][] = [
    ["Sonar", 1],
    ["Torpedo", 2],
    ["Dive", 2],
  ];
  return (
    <AbsoluteFill>
      <Caption index={2} title="Energy">
        Gain <Em color={C.zama}>+2 energy</Em> every turn, up to <Em>5</Em>. Spend it on any mix of actions, or save it for a combo turn.
      </Caption>
      <div style={{ position: "absolute", left: 1080, top: 230, width: 640, display: "flex", flexDirection: "column", gap: 34 }}>
        <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between" }}>
          <span style={{ fontFamily: F.label, fontWeight: 700, fontSize: 30, letterSpacing: "0.2em", color: C.dim, textTransform: "uppercase" }}>
            <Bolt size={26} color={C.zama} /> Energy <b style={{ color: C.zama, fontSize: 42 }}>{lit}</b> / 5
          </span>
          {shown && (
            <span key={shown.label} style={{ fontFamily: F.label, fontWeight: 700, fontSize: 26, letterSpacing: "0.14em", color: C.text, textTransform: "uppercase", opacity: ramp(f, shown.at, 8) }}>
              {shown.label} <span style={{ color: C.zama }}>{shown.gain}</span>
            </span>
          )}
        </div>
        <div style={{ display: "flex", gap: 14 }}>
          {Array.from({ length: 5 }, (_, i) => {
            const on = i < lit;
            const at = i < 2 ? 18 : i < 4 ? 50 : 82;
            const k = on ? ramp(f, at + (i % 2) * 4, 10) : 0;
            return (
              <div
                key={i}
                style={{
                  flex: 1,
                  height: 150,
                  borderRadius: 6,
                  border: `2px solid ${on ? C.zama : "rgba(140,220,255,0.25)"}`,
                  background: on ? `rgba(255,210,8,${0.25 + 0.75 * k})` : "transparent",
                  transform: `scaleY(${0.85 + 0.15 * (on ? k : 1)})`,
                }}
              />
            );
          })}
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          {costs.map(([name, n], i) => {
            const k = ramp(f, 104 + i * 8, 12);
            return (
              <div
                key={name}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  padding: "16px 22px",
                  borderRadius: 8,
                  border: `1.5px solid ${C.stroke}`,
                  background: "rgba(11,11,11,0.7)",
                  opacity: k,
                  transform: `translateX(${(1 - k) * 30}px)`,
                }}
              >
                <span style={{ fontFamily: F.label, fontWeight: 700, fontSize: 28, letterSpacing: "0.16em", color: C.text, textTransform: "uppercase" }}>{name}</span>
                <span style={{ display: "flex", gap: 4, color: C.zama }}>
                  {Array.from({ length: n }, (_, j) => (
                    <Bolt key={j} size={30} />
                  ))}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </AbsoluteFill>
  );
}

// ------------------------------------------------------------------------------------- sonar
const SONAR_AT = 15; // C4
export function Sonar() {
  const f = useCurrentFrame();
  const click = 48;
  const [tx, ty] = cellXY(SONAR_AT);
  const [cx, cy] = pathAt(f, [
    [0, GRID + 40, GRID + 60],
    [40, tx + 8, ty + 6],
    [click + 30, tx + 8, ty + 6],
    [click + 60, GRID + 60, GRID + 70],
  ]);
  const steps = interpolate(f, [click + 4, click + 96], [0, 3], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const answered = f >= click + 100;
  const inArea = area(SONAR_AT);
  const look = (c: number): Look => {
    if (!inArea.includes(c)) return {};
    if (f < click) return { glow: "preview", glowK: ramp(f, 26, 12) * 0.6 };
    if (!answered) return { glow: "pending", glowK: 0.55 + 0.35 * Math.sin(f / 4) };
    return { glow: "signal", glowK: ramp(f, click + 100, 10) };
  };
  return (
    <AbsoluteFill>
      <Caption index={3} title="Sonar" cost={1}>
        Is anything inside this <Em>3×3 area</Em>? The enemy sees <Em>where</Em> you pinged. Only <Em color={C.zama}>you</Em> learn the answer.
      </Caption>
      <div style={{ position: "absolute", left: 130, top: 760, opacity: ramp(f, click + 40), transform: `translateY(${(1 - ramp(f, click + 40)) * 16}px)` }}>
        <Inset title="What the bot sees">
          <span>
            You pinged <b>C4</b>
          </span>
          <span style={{ color: C.dim }}>
            Answer: <Lock size={20} /> encrypted
          </span>
        </Inset>
      </div>
      <Stage>
        <Board side="enemy" title="Bot waters" subtitle="Hidden by FHE" look={look}>
          <Ping cell={SONAR_AT} p={interpolate(f, [click, click + 30], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })} />
          <Ping cell={SONAR_AT} p={interpolate(f, [click + 10, click + 40], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })} />
          {f < click + 60 && <Cursor x={cx} y={cy} frame={f} clickAt={click} />}
        </Board>
        <div style={{ height: 70, display: "flex", alignItems: "center" }}>
          {f >= click && !answered && <Steps labels={["Send", "Onchain", "Decrypt"]} p={steps} />}
          {answered && (
            <div style={{ opacity: ramp(f, click + 100, 8) }}>
              <Tag color={C.signal}>Signal · something is in this area</Tag>
            </div>
          )}
        </div>
      </Stage>
    </AbsoluteFill>
  );
}

// ------------------------------------------------------------------------------------- torpedo
export function TorpedoScene() {
  const f = useCurrentFrame();
  const HIT = 22; // D5
  const MISS = 14; // C3
  const c1 = 34;
  const c2 = 150;
  const [hx, hy] = cellXY(HIT);
  const [mx, my] = cellXY(MISS);
  const [cx, cy] = pathAt(f, [
    [0, GRID + 40, GRID + 60],
    [30, hx + 8, hy + 6],
    [c1 + 20, hx + 8, hy + 6],
    [c2 - 6, mx + 8, my + 6],
    [c2 + 30, GRID + 60, GRID + 70],
  ]);
  const steps = interpolate(f, [c1 + 4, c1 + 80], [0, 3], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const hitAt = c1 + 82;
  const missAt = c2 + 26;
  const look = (c: number): Look => {
    const l: Look = area(SONAR_AT).includes(c) ? { glow: "signal", glowK: 0.45 } : {};
    if (c === HIT && f >= hitAt) l.hit = ramp(f, hitAt, 12);
    if (c === MISS && f >= missAt) l.miss = ramp(f, missAt, 10);
    return l;
  };
  const from: [number, number] = [GRID / 2 + LABEL, GRID + 160];
  return (
    <AbsoluteFill>
      <Caption index={4} title="Torpedo" cost={2}>
        Strike one cell. The <Em color={C.zama}>Zama KMS</Em> decrypts hit or miss <Em>publicly</Em>, and the contract <Em>verifies</Em> it onchain.
      </Caption>
      <Stage>
        <Board side="enemy" title="Bot waters" subtitle="Hidden by FHE" look={look}>
          <Torpedo from={from} to={[hx, hy]} p={interpolate(f, [c1, c1 + 22], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })} />
          <Torpedo from={from} to={[mx, my]} p={interpolate(f, [c2, c2 + 22], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })} />
          {f < c2 + 30 && <Cursor x={cx} y={cy} frame={f} clickAt={f >= c2 ? c2 : c1} />}
        </Board>
        <div style={{ height: 70, display: "flex", alignItems: "center", gap: 16 }}>
          {f >= c1 && f < hitAt && <Steps labels={["Fire", "Onchain", "KMS reveal"]} p={steps} />}
          {f >= hitAt && (
            <div style={{ opacity: ramp(f, hitAt, 8) }}>
              <Tag color={C.red} solid>
                Hit · base destroyed
              </Tag>
            </div>
          )}
          {f >= missAt + 6 && (
            <div style={{ opacity: ramp(f, missAt + 6, 8) }}>
              <Tag color="#cfe3ee">Miss</Tag>
            </div>
          )}
        </div>
      </Stage>
    </AbsoluteFill>
  );
}

// ------------------------------------------------------------------------------------- decoy
export function Decoy() {
  const f = useCurrentFrame();
  const PING = 10; // B5
  const hitAt = 92;
  const [dx, dy] = cellXY(FLEET.decoy);
  const look = (c: number): Look => {
    const l: Look = {};
    if (FLEET.bases.includes(c)) l.base = 1;
    if (c === FLEET.decoy) l.decoy = f < hitAt ? 1 : 1 - ramp(f, hitAt, 10) * 0.6;
    if (area(PING).includes(c) && f >= 14) {
      l.glow = "enemyPing";
      l.glowK = ramp(f, 14, 10) * 0.7;
    }
    if (c === FLEET.decoy && f >= hitAt) l.decoyHit = ramp(f, hitAt, 12);
    return l;
  };
  return (
    <AbsoluteFill>
      <Caption index={5} title="The decoy">
        Your decoy <Em>answers sonar like a real base</Em>. It baits enemy torpedoes away from your fleet.
      </Caption>
      <div style={{ position: "absolute", left: 130, top: 760, opacity: ramp(f, 30), transform: `translateY(${(1 - ramp(f, 30)) * 16}px)` }}>
        <Inset title="Your opponent">
          <span>Pings B5 and hears a signal…</span>
          <span style={{ color: C.dim }}>…then fires at A5.</span>
        </Inset>
      </div>
      <Stage>
        <Board side="own" title="Your waters" subtitle="Only you can see this" look={look}>
          <Ping cell={PING} color={C.red} p={interpolate(f, [12, 40], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })} />
          <Torpedo from={[dx + 140, -120]} to={[dx, dy]} p={interpolate(f, [66, hitAt], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })} />
        </Board>
        <div style={{ height: 70, display: "flex", alignItems: "center" }}>
          {f >= hitAt + 4 && (
            <div style={{ opacity: ramp(f, hitAt + 4, 8) }}>
              <Tag color={C.zama} solid>
                Decoy hit · your bases are safe
              </Tag>
            </div>
          )}
        </div>
      </Stage>
    </AbsoluteFill>
  );
}

// ------------------------------------------------------------------------------------- dive
export function Dive() {
  const f = useCurrentFrame();
  const FROM = 21; // D4
  const TO = 35; // F6
  const pick = 40;
  const drop = 78;
  const [fx, fy] = cellXY(FROM);
  const [tx, ty] = cellXY(TO);
  const [cx, cy] = pathAt(f, [
    [0, GRID + 40, GRID + 60],
    [pick - 4, fx + 8, fy + 6],
    [drop - 6, tx + 8, ty + 6],
    [drop + 40, GRID + 60, GRID + 80],
  ]);
  const move = interpolate(f, [drop, drop + 30], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const mx = fx + (tx - fx) * move;
  const my = fy + (ty - fy) * move - Math.sin(move * Math.PI) * 60;
  const look = (c: number): Look => {
    const l: Look = {};
    if (FLEET.bases.includes(c) && c !== FROM) l.base = 1;
    if (c === FROM) {
      l.base = f < drop ? 1 : 0;
      l.select = f >= pick && f < drop;
    }
    if (c === TO && f >= drop + 30) l.base = 1;
    if (c === FLEET.decoy) l.decoy = 0.4;
    if (area(FROM).includes(c)) {
      l.glow = "enemyPing";
      l.glowK = 0.6 * (1 - ramp(f, drop + 30, 20) * 0.6);
    }
    return l;
  };
  return (
    <AbsoluteFill>
      <Caption index={6} title="Silent dive" cost={2} note="2 per game">
        The enemy is closing in? Secretly move a base. They learn <Em>that</Em> you moved, but <Em color={C.zama}>never where</Em>.
      </Caption>
      <div style={{ position: "absolute", left: 130, top: 760, opacity: ramp(f, drop + 40), transform: `translateY(${(1 - ramp(f, drop + 40)) * 16}px)` }}>
        <Inset title="What the bot sees">
          <span>Enemy performed a silent dive</span>
          <span style={{ color: C.dim }}>
            From <Lock size={20} /> to <Lock size={20} />
          </span>
        </Inset>
      </div>
      <Stage>
        <Board side="own" title="Your waters" subtitle="Only you can see this" look={look}>
          {f >= pick && f < drop && <path d={`M${fx} ${fy} Q${(fx + tx) / 2} ${Math.min(fy, ty) - 80} ${tx} ${ty}`} fill="none" stroke={C.zama} strokeWidth="3" strokeDasharray="10 8" opacity="0.8" />}
          {move > 0 && move < 1 && <Ship cx={mx} cy={my} />}
          {f < drop + 40 && <Cursor x={cx} y={cy} frame={f} clickAt={f >= drop ? drop : pick} />}
        </Board>
        <div style={{ height: 70 }} />
      </Stage>
    </AbsoluteFill>
  );
}

// ------------------------------------------------------------------------------------- victory
export function Victory() {
  const f = useCurrentFrame();
  const BASES = [22, 3, 31];
  const DECOY = 17;
  const GHOST = 13; // an enemy base started here, then dove to 31 (a human opponent; the bot never dives)
  const last = 18;
  const revealAt = 92;
  const look = (c: number): Look => {
    const l: Look = {};
    if (c === 22 || c === 3) l.hit = 1;
    if (c === 31 && f >= last) l.hit = ramp(f, last, 12);
    if (BASES.includes(c) && f >= revealAt) l.base = ramp(f, revealAt, 14) * 0.9;
    if (c === DECOY && f >= revealAt) l.decoy = ramp(f, revealAt + 6, 14);
    if (c === GHOST && f >= revealAt) l.ghost = ramp(f, revealAt + 12, 14);
    if ([14].includes(c)) l.miss = 1;
    return l;
  };
  const win = useEnter(last + 18);
  return (
    <AbsoluteFill>
      <Caption index={7} title="Victory">
        Sink all <Em>3 enemy bases</Em> to win. After 30 rounds, <Em>fewer losses</Em> wins. Then both fleets are <Em color={C.zama}>revealed</Em>, so anyone can audit the game.
      </Caption>
      <div style={{ position: "absolute", left: 130, top: 790, opacity: ramp(f, revealAt + 20), transform: `translateY(${(1 - ramp(f, revealAt + 20)) * 16}px)` }}>
        <Inset title="Final reveal" style={{ borderColor: "rgba(255,210,8,0.4)" }}>
          <span>Initial and final positions decrypted publicly</span>
          <span style={{ color: C.dim }}>Every hit and miss can be checked against them ✓</span>
        </Inset>
      </div>
      <Stage>
        <Board side="enemy" title="Enemy waters" subtitle={f >= revealAt ? "Revealed" : "Hidden by FHE"} look={look}>
          {f >= last + 18 && f < revealAt && (
            <g transform={`translate(${LABEL + GRID / 2} ${LABEL + GRID / 2}) scale(${0.7 + 0.3 * win})`} opacity={Math.min(1, win) * (1 - ramp(f, revealAt - 10, 10))}>
              <rect x="-250" y="-62" width="500" height="124" rx="8" fill={C.zama} />
              <text textAnchor="middle" y="24" fontFamily={F.display} fontWeight={900} fontSize="70" style={{ fontStretch: "125%" }} fill={C.ink}>
                VICTORY
              </text>
            </g>
          )}
        </Board>
        <div style={{ height: 70, display: "flex", alignItems: "center", gap: 14, opacity: ramp(f, revealAt + 10) }}>
          <Tag color={C.green}>Base</Tag>
          <Tag color={C.zama}>Decoy</Tag>
          <Tag color={C.dim}>Started here, then dove</Tag>
        </div>
      </Stage>
    </AbsoluteFill>
  );
}

// ------------------------------------------------------------------------------------- outro
export function Outro() {
  const f = useCurrentFrame();
  const a = useEnter(0);
  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", gap: 44 }}>
      <LogoMark size={110} spin={f * 4} />
      <div style={{ ...heading(110), color: C.text, textAlign: "center", opacity: a, transform: `translateY(${(1 - a) * 30}px)` }}>
        Ready, <span style={{ color: C.zama }}>commander?</span>
      </div>
      <div style={{ fontFamily: F.body, fontSize: 36, color: C.dim, textAlign: "center", maxWidth: 1200, lineHeight: 1.45, opacity: ramp(f, 14) }}>
        Connect a Sepolia wallet and load your game wallet once. <span style={{ color: C.text }}>Every move after that is instant.</span>
      </div>
      <div style={{ display: "flex", gap: 22, opacity: ramp(f, 30), transform: `translateY(${(1 - ramp(f, 30)) * 16}px)` }}>
        <Tag color={C.zama} solid style={{ fontSize: 30, padding: "16px 30px" }}>
          ▶ Play vs Bot
        </Tag>
        <Tag color={C.zama} style={{ fontSize: 30, padding: "16px 30px" }}>
          Duel a friend
        </Tag>
      </div>
      <div style={{ fontFamily: F.label, fontWeight: 700, fontSize: 24, letterSpacing: "0.3em", color: C.faint, textTransform: "uppercase", opacity: ramp(f, 46) }}>
        Live on Sepolia · Zama Protocol
      </div>
    </AbsoluteFill>
  );
}
