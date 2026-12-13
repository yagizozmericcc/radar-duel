import { NET, shareLink } from "./network";
import { Contract, Signer } from "ethers";
import { useEffect, useMemo, useRef, useState } from "react";
import { BattleEvent } from "./BattleEvent";
import { Notice } from "./Notice";
import { CELLS, area, cellName, encryptCells, errorMessage, hasBit, maskCells } from "./chain";
import {
  IconBack,
  IconBolt,
  IconBot,
  IconClose,
  IconCopy,
  IconDive,
  IconEye,
  IconHourglass,
  IconLog,
  IconPlay,
  IconShield,
  IconShip,
  IconSonar,
  IconSwords,
  IconTorpedo,
  IconTrophy,
} from "./icons";
import { ACCENT, BOARD_SPAN, Board3D, CellState, Ping } from "./three/Board3D";
import { CameraRig, OceanGlows, scene } from "./three/Stage";
import { DRAW, STATUS, Scan, useGame } from "./useGame";
import { TOPBAR_H, useViewport } from "./useViewport";

type Mode = "sonar" | "torpedo" | "dive";
const COST: Record<Mode, number> = { sonar: 1, torpedo: 2, dive: 2 };
const MODES: { m: Mode; name: string; key: string; icon: JSX.Element }[] = [
  { m: "sonar", name: "Sonar", key: "1", icon: <IconSonar size={22} /> },
  { m: "torpedo", name: "Torpedo", key: "2", icon: <IconTorpedo size={22} /> },
  { m: "dive", name: "Dive", key: "3", icon: <IconDive size={22} /> },
];
const MAX_ROUNDS = 30;

/**
 * Every move goes through the same pipeline: sign & send → mined on Sepolia / Amoy → result decrypted.
 * While any step is open the board is locked, because the next move depends on the result.
 */
type PhaseKind = "sonar" | "torpedo" | "dive" | "end" | "claim" | "fleet";
type Act = { kind: PhaseKind; cell?: number; stage: 0 | 1 };
type Phase = { kind: PhaseKind; cell?: number; step: number; skipKey?: string };
const PHASE_STEPS: Record<PhaseKind, string[]> = {
  sonar: ["Send", "Onchain", "Decrypt"],
  torpedo: ["Fire", "Onchain", "KMS reveal"],
  dive: ["Encrypt", "Onchain", "Decrypt"],
  end: ["Send", "Onchain"],
  claim: ["Send", "Onchain"],
  fleet: ["Decrypt"],
};
const PHASE_TITLE: Record<PhaseKind, string> = {
  sonar: "Sonar",
  torpedo: "Torpedo",
  dive: "Silent dive",
  end: "Ending turn",
  claim: "Claiming",
  fleet: "Your fleet",
};
/** After this long without a decrypted result, offer to carry on without it. */
const SKIP_AFTER_S = 45;

/** What the hover card says about a cell. */
export type FactTone = "hit" | "decoy" | "miss" | "signal" | "clear" | "pending" | "own" | "base" | "ghost" | "ping";
export type Fact = { tone: FactTone; text: string; note?: string };
type Cell = CellState & { facts: Fact[] };
const TURN_TIMEOUT = 300;
const GAP = 2.4;

type OtherSeat = { address: string; label: string; onSwitch: () => void };
type Props = { contract: Contract; signer: Signer; account: string; otherSeat?: OtherSeat; id: bigint; onExit: () => void; onAudit?: () => void; onWatch?: () => void };

export function GameView({ contract, signer, account, otherSeat, id, onExit, onAudit, onWatch }: Props) {
  const { game, me, secrets, log, reveal, notice, setNotice, refresh } = useGame(contract, signer, account, id);
  const [mode, setMode] = useState<Mode>("torpedo");
  const [diveFrom, setDiveFrom] = useState<number | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [act, setAct] = useState<Act | null>(null);
  const [skipped, setSkipped] = useState<string | null>(null);
  const waitStart = useRef<{ key: string; at: number } | null>(null);
  const [now, setNow] = useState(Date.now() / 1000);
  const [hoverEnemy, setHoverEnemy] = useState<number | null>(null);
  const [hoverOwn, setHoverOwn] = useState<number | null>(null);
  const { w, h, wide } = useViewport();
  const [logOpen, setLogOpen] = useState(() => window.innerWidth >= 1440);
  const [showResult, setShowResult] = useState(true);
  const [watchCopied, setWatchCopied] = useState(false);
  const shareWatch = async () => {
    await navigator.clipboard.writeText(shareLink("watch", id)).catch(() => {});
    setWatchCopied(true);
    setTimeout(() => setWatchCopied(false), 1800);
  };

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now() / 1000), 1000);
    return () => clearInterval(t);
  }, []);

  const view = useMemo(() => {
    if (!game || me < 0) return null;
    const mine = game.players[me];
    const enemy = game.players[1 - me];
    const basesMask = secrets[mine.bases.toLowerCase()] as bigint | undefined;
    const decoyMask = secrets[mine.decoy.toLowerCase()] as bigint | undefined;
    return { mine, enemy, basesMask, decoyMask };
  }, [game, me, secrets]);

  const myTurn = !!game && game.status === STATUS.Active && game.turn === me && !game.pending.active;

  // What the current move is still waiting for (see PHASE_STEPS).
  const phase = ((): Phase | null => {
    if (!game || !view || game.status !== STATUS.Active) return null;
    if (act) return { kind: act.kind, cell: act.cell, step: act.stage };
    if (game.pending.active && game.pending.attacker === me) return { kind: "torpedo", cell: game.pending.cell, step: 2 };
    if (game.turn !== me) return null;
    const unread = game.scans[me].find((x) => secrets[x.result.toLowerCase()] === undefined);
    if (unread && skipped !== unread.result) return { kind: "sonar", cell: unread.center, step: 2, skipKey: unread.result };
    if ((view.basesMask === undefined || view.decoyMask === undefined) && skipped !== view.mine.bases) {
      const dived = view.mine.divesLeft < 2;
      return { kind: dived ? "dive" : "fleet", step: dived ? 2 : 0, skipKey: view.mine.bases };
    }
    return null;
  })();
  const canAct = myTurn && !busy && !phase;
  // How long the current decryption has been running (drives the "continue anyway" escape hatch).
  if (!phase?.skipKey) waitStart.current = null;
  else if (waitStart.current?.key !== phase.skipKey) waitStart.current = { key: phase.skipKey, at: now };
  const waitedS = waitStart.current ? now - waitStart.current.at : 0;
  const finished = game?.status === STATUS.Finished;
  const canAfford = (m: Mode) => !!view && view.mine.energy >= COST[m] && (m !== "dive" || view.mine.divesLeft > 0);

  const send = async (kind: PhaseKind, cell: number | undefined, label: string, fn: () => Promise<{ wait: () => Promise<unknown> }>) => {
    setAct({ kind, cell, stage: 0 });
    setBusy(label);
    setNotice(null);
    try {
      const tx = await fn();
      setAct({ kind, cell, stage: 1 });
      setBusy(`Waiting for the next ${NET.short} block (~${NET.blockTime}s)…`);
      await tx.wait();
      await refresh(); // pulls the new state, so the "decrypt" step takes over without a gap
    } catch (e) {
      setNotice(errorMessage(e));
    } finally {
      setBusy(null);
      setAct(null);
    }
  };

  const endTurn = () => canAct && send("end", undefined, "Ending turn…", () => contract.endTurn(id));

  // keyboard: 1/2/3 select an action, E ends the turn, Esc cancels a dive
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === "INPUT" || e.metaKey || e.ctrlKey) return;
      const m = MODES.find((x) => x.key === e.key);
      if (m && canAfford(m.m) && !phase) {
        setMode(m.m);
        setDiveFrom(null);
      }
      if (e.key.toLowerCase() === "e") endTurn();
      if (e.key === "Escape") setDiveFrom(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // ------------------------------------------------------------------ layout
  const stacked = !wide && h > w;
  const gap = stacked ? 3.8 : GAP;
  const enemyPos: [number, number, number] = stacked ? [0, 0, -(BOARD_SPAN + gap) / 2] : [-(BOARD_SPAN + gap) / 2, 0, 0];
  const ownPos: [number, number, number] = stacked ? [0, 0, (BOARD_SPAN + gap) / 2] : [(BOARD_SPAN + gap) / 2, 0, 0];
  const extent: [number, number] = stacked ? [BOARD_SPAN + 0.4, BOARD_SPAN * 2 + gap + 1.2] : [BOARD_SPAN * 2 + gap + 0.4, BOARD_SPAN + 1.2];
  const logW = logOpen && wide ? 340 : 0;
  const pad = { top: TOPBAR_H + (wide ? 72 : 112), bottom: wide ? 176 : 250, left: 24, right: 24 + logW };

  if (!game || !view) {
    return (
      <>
        <scene.In>
          <CameraRig focus={[0, 0, 0]} extent={extent} pad={pad} elevation={1.0} />
          <OceanGlows value={[]} />
        </scene.In>
        <div className="center-msg panel">
          {!game ? (
            <>
              <span className="spinner" /> Loading game #{id.toString()}…
            </>
          ) : otherSeat && game.players.some((p) => p.addr.toLowerCase() === otherSeat.address.toLowerCase()) ? (
            <>
              Game #{id.toString()} was started with {otherSeat.label}.
              <button className="btn btn-primary btn-sm" onClick={otherSeat.onSwitch}>
                Switch &amp; continue
              </button>
            </>
          ) : (
            <>
              You are not a player in game #{id.toString()}.
              {onWatch && (
                <button className="btn btn-primary btn-sm" onClick={onWatch}>
                  <IconEye size={15} /> Watch as spectator
                </button>
              )}
              <button className="btn btn-ghost btn-sm" onClick={onExit}>
                Back to lobby
              </button>
            </>
          )}
        </div>
      </>
    );
  }

  const { mine, enemy, basesMask, decoyMask } = view;
  const enemyName = game.vsBot ? "Bot" : "Enemy";
  const timeLeft = Math.max(0, game.lastActionAt + TURN_TIMEOUT - now);

  const onEnemyCell = (c: number) => {
    if (!canAct) return;
    if (mode === "sonar" && canAfford("sonar")) send("sonar", c, `Sending sonar to ${cellName(c)}…`, () => contract.sonar(id, c));
    if (mode === "torpedo" && canAfford("torpedo")) send("torpedo", c, `Firing at ${cellName(c)}…`, () => contract.torpedo(id, c));
  };

  const onOwnCell = async (c: number) => {
    if (!canAct || mode !== "dive" || !canAfford("dive")) return;
    if (diveFrom === null) {
      if (basesMask !== undefined && hasBit(basesMask, c)) setDiveFrom(c);
      return;
    }
    if (c === diveFrom) return setDiveFrom(null);
    const from = diveFrom;
    setDiveFrom(null);
    await send("dive", undefined, "Encrypting your dive…", async () => {
      const enc = await encryptCells(account, [from, c]);
      setBusy("Confirm the dive in your wallet…");
      return contract.dive(id, enc.handles[0], enc.handles[1], enc.proof);
    });
  };

  // Latest scan of mine covering each enemy cell
  const scanAt = (c: number): Scan | undefined => {
    const list = game.scans[me];
    for (let i = list.length - 1; i >= 0; i--) if (area(list[i].center).includes(c)) return list[i];
    return undefined;
  };
  // Enemy pings on my waters in the last 2 rounds
  const recentEnemyPings = game.scans[1 - me].filter((s) => game.round - s.round <= 2);
  const enemyPingCells = new Set(recentEnemyPings.flatMap((s) => area(s.center)));
  const aiming = canAct && canAfford(mode);

  const enemyCells: Cell[] = Array.from({ length: CELLS }, (_, c) => {
    const s: Cell = { label: cellName(c), facts: [] };
    if (finished && reveal) {
      const r = reveal[1 - me];
      const start = hasBit(r.initialBases, c);
      const end = hasBit(r.finalBases, c);
      if (end) s.base = true;
      else if (start) {
        s.base = true;
        s.ghost = !hasBit(enemy.hitCells, c);
        if (s.ghost) s.facts.push({ tone: "ghost", text: "Base started here", note: "then dove away" });
      }
      if (end && !start) s.facts.push({ tone: "base", text: "Base dove here" });
      if (hasBit(r.initialDecoy, c)) s.decoy = true;
    }
    if (hasBit(enemy.hitCells, c)) {
      s.hit = true;
      s.facts.push({ tone: "hit", text: "Base destroyed" });
    } else if (hasBit(enemy.decoyCells, c)) {
      s.decoyHit = true;
      s.facts.push({ tone: "decoy", text: "Decoy destroyed" });
    } else if (hasBit(enemy.struck, c)) {
      s.miss = !s.base && !s.decoy;
      s.facts.push({ tone: "miss", text: "Miss", note: "open water" });
    }
    const scan = scanAt(c);
    if (scan && !finished) {
      const v = secrets[scan.result.toLowerCase()];
      s.scan = v === true ? "signal" : v === false ? "clear" : "unknown";
      const note = `sonar R${scan.round + 1} · 3×3 around ${cellName(scan.center)}`;
      s.facts.push(
        v === true
          ? { tone: "signal", text: "Signal in area", note }
          : v === false
            ? { tone: "clear", text: "Area clear", note }
            : { tone: "pending", text: "Decrypting sonar", note },
      );
    }
    if (game.pending.active && game.pending.attacker === me && game.pending.cell === c) {
      s.incoming = true;
      s.facts.push({ tone: "pending", text: "Torpedo in the water" });
    }
    // Instant feedback while the move is still being sent / mined
    if (act?.kind === "torpedo" && act.cell === c) s.incoming = true;
    if (act?.kind === "sonar" && act.cell !== undefined && area(act.cell).includes(c)) {
      s.scan = "unknown";
      s.facts.push({ tone: "pending", text: "Sonar on its way" });
    }
    if (aiming && hoverEnemy !== null) {
      if (mode === "sonar" && area(hoverEnemy).includes(c)) s.preview = "sonar";
      if (mode === "torpedo" && hoverEnemy === c) s.preview = "torpedo";
    }
    return s;
  });

  const ownCells: Cell[] = Array.from({ length: CELLS }, (_, c) => {
    const s: Cell = { label: cellName(c), facts: [] };
    if (basesMask !== undefined && hasBit(basesMask, c)) {
      s.base = true;
      if (!hasBit(mine.hitCells, c)) s.facts.push({ tone: "own", text: "Your base" });
    }
    if (decoyMask !== undefined && hasBit(decoyMask, c)) {
      s.decoy = !s.base;
      if (!hasBit(mine.decoyCells, c)) s.facts.push({ tone: "own", text: "Your decoy" });
    }
    if (hasBit(mine.hitCells, c)) {
      s.hit = true;
      s.facts.push({ tone: "hit", text: "Base destroyed" });
    } else if (hasBit(mine.decoyCells, c)) {
      s.decoyHit = true;
      s.facts.push({ tone: "decoy", text: "Decoy destroyed" });
    } else if (hasBit(mine.struck, c)) {
      s.miss = !s.base && !s.decoy;
      s.facts.push({ tone: "miss", text: `${enemyName} missed` });
    }
    if (enemyPingCells.has(c) && !finished) {
      s.enemyPing = true;
      s.facts.push({ tone: "ping", text: "Enemy sonar swept here", note: "last 2 rounds" });
    }
    if (game.pending.active && game.pending.attacker !== me && game.pending.cell === c) {
      s.incoming = true;
      s.facts.push({ tone: "pending", text: "Torpedo incoming" });
    }
    if (diveFrom === c) s.diveFrom = true;
    if (mode === "dive" && diveFrom !== null && canAct && c !== diveFrom && !(basesMask && hasBit(basesMask, c))) s.diveTarget = true;
    return s;
  });

  const myPings: Ping[] = game.scans[me].map((s, i) => ({ key: `m${i}`, center: s.center }));
  const theirPings: Ping[] = game.scans[1 - me].map((s, i) => ({ key: `e${i}`, center: s.center }));

  const status = (() => {
    if (game.status === STATUS.Waiting) return { text: "Waiting for an opponent to join", tone: "wait" };
    if (finished) return game.winner === DRAW ? { text: "Draw", tone: "end" } : game.winner === me ? { text: "Victory", tone: "win" } : { text: "Defeat", tone: "loss" };
    if (phase) {
      const cell = phase.cell !== undefined ? ` ${cellName(phase.cell)}` : "";
      const verb = ["Sending", "Confirming onchain", phase.kind === "torpedo" ? "Zama KMS revealing the result" : "Decrypting"][phase.step];
      return { text: `${PHASE_TITLE[phase.kind]}${cell} · ${verb}`, tone: "pending", busy: true };
    }
    if (game.pending.active && game.pending.cellHidden)
      return { text: `${enemyName}'s torpedo is in the water · aim encrypted, Zama KMS is revealing where it lands`, tone: "pending" };
    if (game.pending.active) return { text: `${enemyName}'s torpedo is in the water · Zama KMS is decrypting the result`, tone: "pending" };
    return myTurn ? { text: "Your turn", tone: "go" } : { text: `${enemyName}'s turn`, tone: "wait" };
  })();

  const inviteLink = shareLink("game", id);
  const myBasesLeft = 3 - mine.basesLost;
  const enemyBasesLeft = 3 - enemy.basesLost;
  const hovered =
    hoverEnemy !== null
      ? { cell: hoverEnemy, side: "enemy" as const, facts: enemyCells[hoverEnemy].facts }
      : hoverOwn !== null
        ? { cell: hoverOwn, side: "own" as const, facts: ownCells[hoverOwn].facts }
        : null;
  const hoverCard = hovered && <CellCard {...hovered} enemyName={enemyName} />;

  const help =
    mode === "sonar"
      ? "Click an enemy cell: is there any signal in the 3×3 area? Only you will know the answer."
      : mode === "torpedo"
        ? "Click an enemy cell to fire. The result is decrypted publicly and verified onchain."
        : diveFrom === null
          ? "Pick one of your ships, then a destination. The enemy only sees that you dived."
          : `Moving ${cellName(diveFrom)} → pick a destination (Esc to cancel)`;

  const lastLog = log.find((l) => l.tone !== "neutral");
  const turnTimer = !game.vsBot && game.status === STATUS.Active && !game.pending.active ? timeLeft / TURN_TIMEOUT : null;

  return (
    <>
      <scene.In>
        <Board3D
          cells={enemyCells}
          position={enemyPos}
          side="enemy"
          sweep={!finished}
          interactive={canAct && mode !== "dive"}
          onCellClick={onEnemyCell}
          onHover={setHoverEnemy}
          title={`${enemyName} waters`}
          subtitle={finished ? "revealed" : "hidden by FHE"}
          pings={myPings}
          pingColor="#4fd8ff"
        />
        <Board3D
          cells={ownCells}
          position={ownPos}
          side="own"
          interactive={canAct && mode === "dive"}
          onCellClick={onOwnCell}
          onHover={setHoverOwn}
          title="Your waters"
          subtitle={basesMask === undefined ? "decrypting your fleet…" : "only you can see this"}
          pings={theirPings}
          pingColor="#ff4d6a"
        />
        <OceanGlows
          value={[
            { x: enemyPos[0], z: enemyPos[2], radius: 5.2, color: ACCENT.enemy, strength: myTurn && mode !== "dive" ? 1.3 : 0.7 },
            { x: ownPos[0], z: ownPos[2], radius: 5.2, color: ACCENT.own, strength: myTurn && mode === "dive" ? 1.3 : 0.7 },
          ]}
        />
        <CameraRig focus={[0, 0, stacked ? 0 : -0.3]} extent={extent} pad={pad} elevation={stacked ? 1.12 : 0.98} />
      </scene.In>

      {/* ---------------------------------------------------------------- top HUD */}
      <div className="hud-top" style={{ right: 16 + logW }}>
        <div className="hud-left">
          <button className="btn btn-ghost btn-sm" onClick={onExit}>
            <IconBack size={16} /> Lobby
          </button>
          <div className="hud-meta">
            <span className="hud-game">
              {game.vsBot ? <IconBot size={15} /> : <IconSwords size={15} />} Game #{id.toString()}
            </span>
            <span className="hud-round">
              Round <b>{Math.min(Math.floor(game.round / 2) + 1, MAX_ROUNDS)}</b>/{MAX_ROUNDS}
            </span>
          </div>
        </div>

        <div className="hud-center">
          <TurnBadge tone={status.tone} text={status.text} timer={turnTimer} busy={"busy" in status} />
          {lastLog && (
            <div key={lastLog.key} className="ticker">
              <BattleEvent e={lastLog} variant="ticker" />
            </div>
          )}
        </div>

        <div className="hud-right">
          <div className="fleet-score">
            <span className="fleet-label enemy">{enemyName}</span>
            <span className="fleet-ships">
              {[0, 1, 2].map((i) => (
                <IconShip key={i} size={18} className={i < enemyBasesLeft ? "alive enemy" : "sunk"} />
              ))}
            </span>
          </div>
          <div className="fleet-score">
            <span className="fleet-label own">You</span>
            <span className="fleet-ships">
              {[0, 1, 2].map((i) => (
                <IconShip key={i} size={18} className={i < myBasesLeft ? "alive own" : "sunk"} />
              ))}
            </span>
          </div>
          <button className="btn btn-ghost btn-sm" onClick={shareWatch} title="Copy a link anyone can use to watch this game live">
            <IconEye size={16} /> <span className="hide-narrow">{watchCopied ? "Copied" : "Spectate"}</span>
          </button>
          {!logOpen && (
            <button className="btn btn-ghost btn-sm" onClick={() => setLogOpen(true)}>
              <IconLog size={16} /> <span className="hide-narrow">Log</span>
            </button>
          )}
        </div>
      </div>

      {game.status === STATUS.Waiting && (
        <div className="invite panel" style={{ marginLeft: -logW / 2 }}>
          <div className="eyebrow">Invite your opponent</div>
          <div className="invite-row">
            <code>{inviteLink}</code>
            <button className="btn btn-primary btn-sm" onClick={() => navigator.clipboard.writeText(inviteLink)}>
              <IconCopy size={15} /> Copy link
            </button>
          </div>
        </div>
      )}

      {/* ---------------------------------------------------------------- dock */}
      {!finished && game.status !== STATUS.Waiting && (
        <div className="dock" style={{ marginLeft: -logW / 2, width: `min(1060px, calc(100vw - ${32 + logW}px))` }}>
          {hoverCard}
          {notice && <Notice message={notice} onClose={() => setNotice(null)} />}
          <div className={`dock-bar panel ${phase ? "dock-locked" : ""}`}>
            <div className="reactor" title="Reactor energy: +2 every turn, max 5">
              <div className="reactor-head">
                <IconBolt size={14} /> Energy <b>{mine.energy}</b>/5
              </div>
              <div className="reactor-cells">
                {Array.from({ length: 5 }, (_, i) => (
                  <span key={i} className={`cell-pip ${i < mine.energy ? "on" : ""} ${canAct && mode && i >= mine.energy - COST[mode] && i < mine.energy ? "spend" : ""}`} />
                ))}
              </div>
              <div className="reactor-sub">+2 per turn</div>
            </div>

            <div className="actions">
              {MODES.map(({ m, name, key, icon }) => (
                <button
                  key={m}
                  className={`action action-${m} ${mode === m ? "active" : ""}`}
                  disabled={!canAfford(m) || !!phase}
                  onClick={() => (setMode(m), setDiveFrom(null))}
                >
                  <span className="action-key">{key}</span>
                  <span className="action-icon">{icon}</span>
                  <span className="action-name">{name}</span>
                  <span className="action-cost">
                    {Array.from({ length: COST[m] }, (_, i) => (
                      <IconBolt key={i} size={11} />
                    ))}
                    {m === "dive" && <em>{mine.divesLeft} left</em>}
                  </span>
                </button>
              ))}
            </div>

            {phase ? (
              <PhaseProgress
                steps={PHASE_STEPS[phase.kind]}
                step={phase.step}
                text={phaseText(phase, busy, enemyName)}
                onSkip={phase.skipKey && waitedS > SKIP_AFTER_S ? () => setSkipped(phase.skipKey!) : undefined}
              />
            ) : (
              <div className="dock-help">{help}</div>
            )}

            <div className="dock-end">
              <button className="btn btn-primary btn-end" disabled={!canAct} onClick={endTurn}>
                End turn <kbd>E</kbd>
              </button>
              {!game.vsBot && game.status === STATUS.Active && !myTurn && !game.pending.active && (
                <button className="btn btn-ghost btn-sm" disabled={timeLeft > 0 || !!busy} onClick={() => send("claim", undefined, "Claiming…", () => contract.claimTimeout(id))}>
                  {timeLeft > 0 ? `Claim timeout in ${Math.ceil(timeLeft)}s` : "Claim victory (opponent idle)"}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ---------------------------------------------------------------- log drawer */}
      {logOpen && (
        <aside className={`log-drawer panel ${wide ? "" : "log-overlay"}`}>
          <div className="panel-head">
            <h3>
              <IconLog size={16} /> Battle log
            </h3>
            <button className="icon-btn" onClick={() => setLogOpen(false)} aria-label="Close log">
              <IconClose size={16} />
            </button>
          </div>
          <div className="log-list">
            {log.length === 0 && <div className="empty">No activity yet.</div>}
            {log.slice(0, 60).map((l) => (
              <BattleEvent key={l.key} e={l} variant="log" />
            ))}
          </div>
          <div className="log-legend">
            <span>
              <i className="sw sw-signal" /> signal
            </span>
            <span>
              <i className="sw sw-clear" /> clear
            </span>
            <span>
              <i className="sw sw-unknown" /> decrypting
            </span>
            <span>
              <i className="sw sw-ping" /> enemy sonar
            </span>
          </div>
        </aside>
      )}

      {/* ---------------------------------------------------------------- game over */}
      {finished &&
        (showResult ? (
          <div className="gameover-backdrop">
            <div className={`gameover panel gameover-${status.tone}`}>
              <div className="eyebrow">Game #{id.toString()} · final report</div>
              <h2>{status.text}</h2>
              <p>
                Both fleets have been publicly decrypted so anyone can verify the whole game.
                {reveal
                  ? ` The ${enemyName.toLowerCase()} hid bases at ${maskCells(reveal[1 - me].initialBases).map(cellName).join(", ")} and a decoy at ${maskCells(reveal[1 - me].initialDecoy).map(cellName).join(", ")}.`
                  : " Revealing…"}
              </p>
              <div className="gameover-actions">
                <button className="btn btn-ghost" onClick={() => setShowResult(false)}>
                  <IconEye size={16} /> Inspect boards
                </button>
                {onAudit && (
                  <button className="btn btn-ghost" onClick={onAudit}>
                    <IconShield size={16} /> Verify fair play
                  </button>
                )}
                <button className="btn btn-primary" onClick={onExit}>
                  Back to lobby
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="dock">
            <div className="dock-bar panel dock-compact">
              <TurnBadge tone={status.tone} text={status.text} small busy={"busy" in status} />
              {hoverCard}
              <button className="btn btn-ghost btn-sm" onClick={() => setShowResult(true)}>
                Report
              </button>
              {onAudit && (
                <button className="btn btn-ghost btn-sm" onClick={onAudit}>
                  <IconShield size={14} /> Proof
                </button>
              )}
              <button className="btn btn-primary btn-sm" onClick={onExit}>
                Back to lobby
              </button>
            </div>
          </div>
        ))}
    </>
  );
}

const FLAG: Record<string, JSX.Element> = {
  go: <IconPlay size={16} />,
  wait: <IconHourglass size={16} />,
  pending: <IconTorpedo size={17} />,
  win: <IconTrophy size={17} />,
  loss: <IconClose size={17} />,
  end: <IconSwords size={16} />,
};

/** Turn indicator: a flat brand tag. Solid yellow when it is your move, outlined while you wait. */
export function TurnBadge({ tone, text, timer = null, small, busy }: { tone: string; text: string; timer?: number | null; small?: boolean; busy?: boolean }) {
  return (
    <div key={tone} className={`turn-badge turn-${tone} ${small ? "turn-small" : ""}`} role="status">
      <span className="turn-flag">{busy ? <span className="spinner" /> : FLAG[tone]}</span>
      <span className="turn-text">{text}</span>
      {tone === "wait" && (
        <span className="turn-dots" aria-hidden>
          <i />
          <i />
          <i />
        </span>
      )}
      {timer !== null && <span className="turn-timer" style={{ transform: `scaleX(${timer})` }} />}
    </div>
  );
}

function phaseText(p: Phase, busy: string | null, enemyName: string): string {
  if (p.step < 2 && busy) return busy;
  const cell = p.cell !== undefined ? cellName(p.cell) : "";
  switch (p.kind) {
    case "sonar":
      return `Decrypting the sonar sweep around ${cell}. Only you can read the answer.`;
    case "torpedo":
      return `Torpedo at ${cell} is in the water. Zama KMS is revealing hit or miss for both players.`;
    case "dive":
      return "Decrypting your new fleet positions.";
    case "fleet":
      return "Decrypting your fleet positions.";
    default:
      return `${enemyName} is up next.`;
  }
}

/** Step tracker shown in the dock while a move is in flight. */
function PhaseProgress({ steps, step, text, onSkip }: { steps: string[]; step: number; text: string; onSkip?: () => void }) {
  return (
    <div className="phase" role="status" aria-live="polite">
      <ol className="phase-steps">
        {steps.map((label, i) => (
          <li key={label} className={i < step ? "done" : i === step ? "on" : ""}>
            <i>{i < step ? "✓" : i + 1}</i>
            {label}
          </li>
        ))}
      </ol>
      <div className="phase-text">
        <span className="spinner" />
        <span>{text}</span>
      </div>
      {onSkip && (
        <button className="btn btn-link phase-skip" onClick={onSkip}>
          Taking long? Continue without the result
        </button>
      )}
    </div>
  );
}

/** Hover card for a board cell: coordinate, which waters, then one tag per known fact. */
export function CellCard({ cell, side, facts, enemyName, ownName = "Your waters" }: { cell: number; side: "enemy" | "own"; facts: Fact[]; enemyName: string; ownName?: string }) {
  return (
    <div className={`cell-card cell-card-${side}`} role="status">
      <span className="cell-card-id">
        <b>{cellName(cell)}</b>
        <small>{side === "enemy" ? `${enemyName} waters` : ownName}</small>
      </span>
      <span className="cell-card-facts">
        {facts.length ? (
          facts.map((f) => (
            <span key={f.text} className={`fact fact-${f.tone}`}>
              <i />
              <span>{f.text}</span>
              {f.note && <em>{f.note}</em>}
            </span>
          ))
        ) : (
          <span className="fact fact-none">
            <i />
            <span>{side === "enemy" ? "Unexplored" : "Open water"}</span>
            <em>{side === "enemy" ? "hidden by FHE" : "nothing here"}</em>
          </span>
        )}
      </span>
    </div>
  );
}
