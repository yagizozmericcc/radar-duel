import { useMemo, useState } from "react";
import { CELLS, cellName } from "./chain";
import { IconBack, IconBuoy, IconLock, IconShip, IconShuffle } from "./icons";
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
  const step = bases.length < 3 ? `Place your bases · ${bases.length}/3` : decoy === null ? "Place your decoy buoy" : "Fleet ready to deploy";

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
        <p className={`step ${done ? "step-done" : ""}`}>{step}</p>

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

        <ul className="legend">
          <li>
            <span className="legend-icon">
              <IconShip size={18} />
            </span>
            <span>
              <b>Base.</b> Lose all three and you lose the game.
            </span>
          </li>
          <li>
            <span className="legend-icon amber">
              <IconBuoy size={18} />
            </span>
            <span>
              <b>Decoy.</b> Answers enemy sonar exactly like a real base. Use it to bluff.
            </span>
          </li>
        </ul>

        <div className="privacy-note">
          <IconLock size={18} />
          <span>
            Positions are encrypted <b>in your browser</b> with Zama FHE before they are sent. Your opponent, validators and the game's author never see
            them.
          </span>
        </div>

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
