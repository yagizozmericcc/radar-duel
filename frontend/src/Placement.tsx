import { useEffect, useMemo, useState } from "react";
import { CELLS, SIZE, cellName } from "./chain";
import { IconBack, IconBuoy, IconCheck, IconLock, IconShip, IconShuffle, IconSonar } from "./icons";
import { ACCENT, BOARD_SPAN, Board3D, CellState } from "./three/Board3D";
import { CameraRig, OceanGlows, scene } from "./three/Stage";
import { TOPBAR_H, useViewport } from "./useViewport";

type Props = {
  heading: string;
  busy: string | null;
  onConfirm: (bases: number[], decoy: number) => void;
  onCancel: () => void;
};

export function Placement({ heading, busy, onConfirm, onCancel }: Props) {
  const [bases, setBases] = useState<number[]>([]);
  const [decoy, setDecoy] = useState<number | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const { w, h, wide } = useViewport();

  const click = (c: number) => {
    if (busy) return;
    if (bases.includes(c)) return setBases(bases.filter((b) => b !== c));
    if (decoy === c) return setDecoy(null);
    if (bases.length < 3) return setBases([...bases, c]);
    if (decoy === null) return setDecoy(c);
  };

  const randomize = () => {
    const pool = Array.from({ length: CELLS }, (_, i) => i);
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    setBases(pool.slice(0, 3));
    setDecoy(pool[3]);
  };

  const done = bases.length === 3 && decoy !== null;
  const stage: Stage = bases.length < 3 ? "bases" : decoy === null ? "decoy" : "ready";
  const free = hover !== null && !bases.includes(hover) && decoy !== hover;

  const cells = useMemo<CellState[]>(
    () =>
      Array.from({ length: CELLS }, (_, c) => {
        if (bases.includes(c)) return { base: true };
        if (decoy === c) return { decoy: true };
        if (hover === c && !done && !busy) return { preview: bases.length < 3 ? "place-ship" : "place-buoy" };
        return {};
      }),
    [bases, decoy, hover, done, busy],
  );

  const panelW = Math.min(440, w * 0.4);
  const pad = wide ? { top: TOPBAR_H + 20, left: panelW + 60, right: 40, bottom: 40 } : { top: TOPBAR_H + 10, bottom: Math.min(420, h * 0.5) };

  return (
    <>
      <scene.In>
        <Board3D cells={cells} side="own" interactive={!busy} onCellClick={click} onHover={setHover} title="Your waters" subtitle="click a cell to place" />
        <OceanGlows value={[{ x: 0, z: 0, radius: 5.5, color: ACCENT.own, strength: 1 }]} />
        <CameraRig focus={[0, 0, -0.3]} extent={[BOARD_SPAN + 0.6, BOARD_SPAN + 1.4]} pad={pad} elevation={0.98} />
      </scene.In>

      <aside className="place-panel panel" style={wide ? { width: panelW } : undefined}>
        <button className="btn btn-link" onClick={onCancel} disabled={!!busy}>
          <IconBack size={16} /> Back to lobby
        </button>
        <div className="eyebrow">Deployment</div>
        <h2>{heading}</h2>
        <Stepper stage={stage} placed={bases.length} />

        <div className="slots">
          {[0, 1, 2].map((i) => (
            <div key={i} className={`slot ${bases[i] !== undefined ? "filled" : ""} ${bases.length === i ? "next" : ""}`}>
              <IconShip size={20} />
              <span>{bases[i] !== undefined ? cellName(bases[i]) : `Base ${i + 1}`}</span>
            </div>
          ))}
          <div className={`slot slot-decoy ${decoy !== null ? "filled" : ""} ${bases.length === 3 && decoy === null ? "next" : ""}`}>
            <IconBuoy size={20} />
            <span>{decoy !== null ? cellName(decoy) : "Decoy"}</span>
          </div>
        </div>

        <Coach stage={stage} hover={free && !busy ? hover : null} bases={bases} decoy={decoy} />

        <div className="place-actions">
          <button className="btn btn-ghost" onClick={randomize} disabled={!!busy} title="Random placement">
            <IconShuffle size={16} /> Random
          </button>
          <button className="btn btn-ghost" onClick={() => (setBases([]), setDecoy(null))} disabled={!!busy || (!bases.length && decoy === null)}>
            Reset
          </button>
          <button className="btn btn-primary grow" disabled={!done || !!busy} onClick={() => onConfirm(bases, decoy!)}>
            {busy ? (
              <>
                <span className="spinner" /> {busy}
              </>
            ) : (
              "Encrypt & deploy fleet"
            )}
          </button>
        </div>
      </aside>
    </>
  );
}

type Stage = "bases" | "decoy" | "ready";

const STEPS: { key: Stage; label: string }[] = [
  { key: "bases", label: "Bases" },
  { key: "decoy", label: "Decoy" },
  { key: "ready", label: "Encrypt" },
];

function Stepper({ stage, placed }: { stage: Stage; placed: number }) {
  const at = STEPS.findIndex((s) => s.key === stage);
  return (
    <ol className="stepper">
      {STEPS.map((s, i) => (
        <li key={s.key} className={i < at ? "is-done" : i === at ? "is-now" : ""}>
          <span className="stepper-dot">{i < at ? <IconCheck size={12} strokeWidth={3} /> : i + 1}</span>
          {s.label}
          {s.key === "bases" && i === at && <em>{placed}/3</em>}
        </li>
      ))}
    </ol>
  );
}

const rowOf = (c: number) => Math.floor(c / SIZE);
const colOf = (c: number) => c % SIZE;
/** How many sonar centers have this cell in their 3x3 area (4 in a corner, 6 on an edge, 9 in open water). */
const reach = (c: number) => {
  const span = (x: number) => (x === 0 || x === SIZE - 1 ? 2 : 3);
  return span(rowOf(c)) * span(colOf(c));
};
/** Two cells can show up in the same sonar ping. */
const sharePing = (a: number, b: number) => Math.max(Math.abs(rowOf(a) - rowOf(b)), Math.abs(colOf(a) - colOf(b))) <= 2;

const COPY: Record<Stage, { icon: JSX.Element; title: string; text: string }> = {
  bases: {
    icon: <IconShip size={20} />,
    title: "Hide 3 bases",
    text: "Click any cell. Lose all three and you lose the game, so spread them out: one sonar ping covers a 3×3 area.",
  },
  decoy: {
    icon: <IconBuoy size={20} />,
    title: "Now plant a decoy",
    text: "It answers sonar exactly like a base. Put it where a base looks believable and the enemy wastes torpedoes on it.",
  },
  ready: {
    icon: <IconLock size={19} />,
    title: "Ready to encrypt",
    text: "Your fleet is encrypted in this browser with Zama FHE. The chain, the bot and validators only ever see ciphertext.",
  },
};

export function Coach({ stage, hover, bases, decoy }: { stage: Stage; hover: number | null; bases: number[]; decoy: number | null }) {
  const copy = COPY[stage];
  return (
    <div className={`coach coach-${stage}`}>
      <div className="coach-main" key={stage}>
        <span className="coach-icon">{copy.icon}</span>
        <div>
          <b>{copy.title}</b>
          <p>{copy.text}</p>
        </div>
      </div>
      {stage === "ready" ? (
        <Cipher cells={[...bases, decoy!]} />
      ) : hover !== null ? (
        <CellScout cell={hover} stage={stage} bases={bases} />
      ) : (
        <div className="coach-hint">
          <IconSonar size={15} /> Hover a cell to see how easy it is to find
        </div>
      )}
    </div>
  );
}

function CellScout({ cell, stage, bases }: { cell: number; stage: Stage; bases: number[] }) {
  const n = reach(cell);
  const level = n === 4 ? { tone: "low", label: "Hard to find" } : n === 6 ? { tone: "mid", label: "On the edge" } : { tone: "high", label: "Open water" };
  const near = bases.filter((b) => sharePing(b, cell)).map(cellName);
  const note =
    stage === "bases"
      ? near.length
        ? { tone: "warn", text: `One ping could catch this and your base at ${near.join(", ")}.` }
        : bases.length
          ? { tone: "good", text: "No sonar ping can catch this together with your other bases." }
          : null
      : near.length
        ? { tone: "good", text: `Close to ${near.join(", ")}: a sonar signal here could be either.` }
        : { tone: "info", text: "Far from your bases: it draws fire to an empty corner of your waters." };
  return (
    <div className="scout" key={cell}>
      <div className="scout-head">
        <span className="scout-cell">{cellName(cell)}</span>
        <span className={`scout-level scout-${level.tone}`}>{level.label}</span>
      </div>
      <div className="scout-reach" title={`${n} of 9 possible sonar positions can reach ${cellName(cell)}`}>
        {Array.from({ length: 9 }, (_, i) => (
          <i key={i} className={i < n ? "on" : ""} />
        ))}
        <span>
          <b>{n}</b> sonar positions reach it
        </span>
      </div>
      {note && <p className={`scout-note scout-note-${note.tone}`}>{note.text}</p>}
    </div>
  );
}

const HEX = "0123456789abcdef";
const scramble = (len: number) => Array.from({ length: len }, () => HEX[Math.floor(Math.random() * 16)]).join("");

/** Illustration of what leaves the browser: cell names turn into ciphertext. */
function Cipher({ cells }: { cells: number[] }) {
  const [ticks, setTicks] = useState(0);
  useEffect(() => {
    setTicks(0);
    const t = setInterval(() => setTicks((n) => (n >= 14 ? (clearInterval(t), n) : n + 1)), 70);
    return () => clearInterval(t);
  }, [cells.join()]);
  const settled = useMemo(() => cells.map(() => scramble(12)), [cells.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="cipher">
      {cells.map((c, i) => (
        <div key={i} className="cipher-row" style={{ animationDelay: `${i * 60}ms` }}>
          <span className="cipher-kind">{i < 3 ? <IconShip size={14} /> : <IconBuoy size={14} />}</span>
          <span className="cipher-plain">{cellName(c)}</span>
          <span className="cipher-arrow">→</span>
          <code className={ticks >= 14 ? "is-set" : ""}>0x{ticks >= 14 ? settled[i] : scramble(12)}…</code>
        </div>
      ))}
      <span className="cipher-caption">
        <IconLock size={12} /> Only ciphertext leaves your browser
      </span>
    </div>
  );
}
