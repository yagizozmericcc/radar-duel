import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BOT_ADDRESS } from "./audit";
import { BattleEvent } from "./BattleEvent";
import {
  CELLS,
  area,
  cellName,
  errorMessage,
  gameContract,
  hasBit,
} from "./chain";
import { CellCard, Fact, TurnBadge } from "./GameView";
import {
  IconBack,
  IconBolt,
  IconBot,
  IconCheck,
  IconClose,
  IconCopy,
  IconDive,
  IconEye,
  IconLog,
  IconShield,
  IconShip,
  IconSonar,
  IconSwords,
} from "./icons";
import { sessionProvider } from "./session";
import { NET, shareLink } from "./network";
import { ACCENT, BOARD_SPAN, Board3D, CellState, Ping } from "./three/Board3D";
import { CameraRig, OceanGlows, scene } from "./three/Stage";
import {
  DRAW,
  GameState,
  LogEntry,
  Reveal,
  STATUS,
  readGame,
  readLog,
  readReveal,
} from "./useGame";
import { TOPBAR_H, useViewport } from "./useViewport";

/**
 * Spectator mode: anyone can follow a game live with nothing but its id, no wallet.
 *
 * A spectator sees exactly what the chain makes public: whose turn it is, where each side pinged
 * (never the sonar answer), every torpedo and its KMS-verified result, that someone dived (never
 * where), and both fleets once the game is over. Spectators know less than the players.
 */

/** Spectators read every ~2 blocks on Sepolia, a little slower than real time on Amoy. */
const POLL_MS = NET.blockTime <= 2 ? 1500 : 2500;
const MAX_ROUNDS = 30;
const TURN_TIMEOUT = 300;
const GAP = 2.4;
const PING_COLOR = ["#3ee6a8", "#ff4d6a"] as const;

type Cell = CellState & { facts: Fact[] };

export const watchLink = (id: bigint) => shareLink("watch", id);

function useSpectate(id: bigint) {
  const contract = useMemo(() => gameContract(sessionProvider()), []);
  const [game, setGame] = useState<GameState | null>(null);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [reveal, setReveal] = useState<Reveal | null>(null);
  const [error, setError] = useState<string | null>(null);
  const revealing = useRef(false);

  const tick = useCallback(async () => {
    try {
      const state = await readGame(contract, id);
      if (state.status === STATUS.None) {
        setError(`There is no game #${id} yet.`);
        return;
      }
      setError(null);
      setGame(state);
      const name = seatName(state);
      // short labels keep log rows on one line ("Cmdr 1 · Torpedo · A6 · Decoy")
      const short = (i: number) => (name(i) === "Bot" ? "Bot" : `Cmdr ${i + 1}`);
      readLog(contract, state, short, (i) => (i === 0 ? "me" : "enemy"))
        .then(setLog)
        .catch(() => {});
      if (state.status === STATUS.Finished && !revealing.current) {
        revealing.current = true;
        readReveal(state.players)
          .then(setReveal)
          .catch(() => (revealing.current = false)); // retry on the next poll
      }
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [contract, id]);

  useEffect(() => {
    tick();
    const t = setInterval(tick, POLL_MS);
    return () => clearInterval(t);
  }, [tick]);

  return { game, log, reveal, error };
}

const seatName = (g: GameState) => (i: number) =>
  g.vsBot &&
  i === 1 &&
  g.players[1].addr.toLowerCase() === BOT_ADDRESS.toLowerCase()
    ? "Bot"
    : `Commander ${i + 1}`;
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

type Props = { id: bigint; onExit: () => void; onAudit: () => void };

export function SpectatorView({ id, onExit, onAudit }: Props) {
  const { game, log, reveal, error } = useSpectate(id);
  const { w, h, wide } = useViewport();
  const [hover, setHover] = useState<{ board: number; cell: number } | null>(
    null,
  );
  const [logOpen, setLogOpen] = useState(() => window.innerWidth >= 1440);
  const [copied, setCopied] = useState(false);
  const [now, setNow] = useState(Date.now() / 1000);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now() / 1000), 1000);
    return () => clearInterval(t);
  }, []);

  // ------------------------------------------------------------------ layout (same stage as a game)
  const stacked = !wide && h > w;
  const gap = stacked ? 3.8 : GAP;
  const pos: [number, number, number][] = stacked
    ? [
        [0, 0, -(BOARD_SPAN + gap) / 2],
        [0, 0, (BOARD_SPAN + gap) / 2],
      ]
    : [
        [-(BOARD_SPAN + gap) / 2, 0, 0],
        [(BOARD_SPAN + gap) / 2, 0, 0],
      ];
  const extent: [number, number] = stacked
    ? [BOARD_SPAN + 0.4, BOARD_SPAN * 2 + gap + 1.2]
    : [BOARD_SPAN * 2 + gap + 0.4, BOARD_SPAN + 1.2];
  const logW = logOpen && wide ? 340 : 0;
  const pad = {
    top: TOPBAR_H + (wide ? 72 : 112),
    bottom: wide ? 176 : 250,
    left: 24,
    right: 24 + logW,
  };

  const copy = async () => {
    await navigator.clipboard.writeText(watchLink(id)).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  if (!game) {
    return (
      <>
        <scene.In>
          <CameraRig
            focus={[0, 0, 0]}
            extent={extent}
            pad={pad}
            elevation={1.0}
          />
          <OceanGlows value={[]} />
        </scene.In>
        <div className="center-msg panel">
          {error ? (
            <>
              {error}
              <button className="btn btn-ghost btn-sm" onClick={onExit}>
                Back
              </button>
            </>
          ) : (
            <>
              <span className="spinner" /> Tuning in to game #{id.toString()}…
            </>
          )}
        </div>
      </>
    );
  }

  const name = seatName(game);
  const finished = game.status === STATUS.Finished;
  const waiting = game.status === STATUS.Waiting;
  const p = game.pending;

  const boardCells = (i: number): Cell[] => {
    const pl = game.players[i];
    const shooter = name(1 - i);
    const recent = new Set(
      game.scans[1 - i]
        .filter((s) => game.round - s.round <= 2)
        .flatMap((s) => area(s.center)),
    );
    return Array.from({ length: CELLS }, (_, c) => {
      const s: Cell = { label: cellName(c), facts: [] };
      if (reveal) {
        const r = reveal[i];
        const start = hasBit(r.initialBases, c);
        const end = hasBit(r.finalBases, c);
        if (end) {
          s.base = true;
          if (!hasBit(pl.hitCells, c))
            s.facts.push({
              tone: "base",
              text: start ? "Base" : "Base dove here",
              note: "revealed",
            });
        } else if (start) {
          s.base = true;
          s.ghost = !hasBit(pl.hitCells, c);
          if (s.ghost)
            s.facts.push({
              tone: "ghost",
              text: "Base started here",
              note: "then dove away",
            });
        }
        if (hasBit(r.initialDecoy, c)) {
          s.decoy = true;
          if (!hasBit(pl.decoyCells, c))
            s.facts.push({ tone: "decoy", text: "Decoy", note: "revealed" });
        }
      }
      if (hasBit(pl.hitCells, c)) {
        s.hit = true;
        s.facts.push({
          tone: "hit",
          text: "Base destroyed",
          note: `by ${shooter}`,
        });
      } else if (hasBit(pl.decoyCells, c)) {
        s.decoyHit = true;
        s.facts.push({
          tone: "decoy",
          text: "Decoy destroyed",
          note: `${shooter} was fooled`,
        });
      } else if (hasBit(pl.struck, c)) {
        s.miss = !s.base && !s.decoy;
        s.facts.push({
          tone: "miss",
          text: `${shooter} missed`,
          note: "open water",
        });
      }
      if (recent.has(c) && !finished) {
        s.enemyPing = true;
        s.facts.push({
          tone: "ping",
          text: `${shooter}'s sonar swept here`,
          note: "answer encrypted",
        });
      }
      if (p.active && p.attacker === 1 - i && !p.cellHidden && p.cell === c) {
        s.incoming = true;
        s.facts.push({ tone: "pending", text: "Torpedo in the water" });
      }
      return s;
    });
  };
  const boards = [boardCells(0), boardCells(1)];
  const pings: Ping[][] = [0, 1].map((i) =>
    game.scans[1 - i].map((s, k) => ({ key: `${i}-${k}`, center: s.center })),
  );

  const timeLeft = Math.max(0, game.lastActionAt + TURN_TIMEOUT - now);
  const status = (() => {
    if (waiting)
      return { text: "Waiting for a second commander to join", tone: "wait" };
    if (finished)
      return game.winner === DRAW
        ? { text: "Draw", tone: "end" }
        : { text: `${name(game.winner)} wins`, tone: "win" };
    if (p.active)
      return p.cellHidden
        ? {
            text: `${name(p.attacker)}'s torpedo is in the water · aim sealed by FHE, Zama KMS is revealing it`,
            tone: "pending",
          }
        : {
            text: `${name(p.attacker)} fired at ${cellName(p.cell)} · Zama KMS is revealing the result`,
            tone: "pending",
          };
    return { text: `${name(game.turn)} is thinking`, tone: "wait" };
  })();
  const turnTimer =
    !game.vsBot && game.status === STATUS.Active && !p.active
      ? timeLeft / TURN_TIMEOUT
      : null;
  const lastLog = log.find((l) => l.tone !== "neutral");
  const hovered = hover && (
    <CellCard
      cell={hover.cell}
      side={hover.board === 0 ? "own" : "enemy"}
      facts={boards[hover.board][hover.cell].facts}
      enemyName={name(1)}
      ownName={`${name(0)} waters`}
    />
  );
  const active = (i: number) =>
    game.status === STATUS.Active &&
    (p.active ? p.attacker === i : game.turn === i);

  return (
    <>
      <scene.In>
        {[0, 1].map((i) => (
          <Board3D
            key={i}
            cells={boards[i]}
            position={pos[i]}
            side={i === 0 ? "own" : "enemy"}
            sweep={!finished && active(1 - i)}
            onHover={(c) => setHover(c === null ? null : { board: i, cell: c })}
            title={`${name(i)} waters`}
            subtitle={reveal ? "fleet revealed" : "fleet hidden by FHE"}
            pings={pings[i]}
            pingColor={PING_COLOR[1 - i]}
          />
        ))}
        <OceanGlows
          value={[0, 1].map((i) => ({
            x: pos[i][0],
            z: pos[i][2],
            radius: 5.2,
            color: i === 0 ? ACCENT.own : ACCENT.enemy,
            strength: active(1 - i) ? 1.3 : 0.7,
          }))}
        />
        <CameraRig
          focus={[0, 0, stacked ? 0 : -0.3]}
          extent={extent}
          pad={pad}
          elevation={stacked ? 1.12 : 0.98}
        />
      </scene.In>

      {/* ---------------------------------------------------------------- top HUD */}
      <div className="hud-top" style={{ right: 16 + logW }}>
        <div className="hud-left">
          <button className="btn btn-ghost btn-sm" onClick={onExit}>
            <IconBack size={16} /> Exit
          </button>
          <div className="hud-meta">
            <span className="hud-game">
              {game.vsBot ? <IconBot size={15} /> : <IconSwords size={15} />}{" "}
              Game #{id.toString()}
            </span>
            <span className="hud-round">
              Round{" "}
              <b>{Math.min(Math.floor(game.round / 2) + 1, MAX_ROUNDS)}</b>/
              {MAX_ROUNDS}
            </span>
          </div>
          <span className={`live-chip ${finished ? "live-chip-off" : ""}`}>
            <i /> {finished ? "Replay" : "Live"} <span>· spectating</span>
          </span>
        </div>

        <div className="hud-center">
          <TurnBadge tone={status.tone} text={status.text} timer={turnTimer} />
          {lastLog && (
            <div key={lastLog.key} className="ticker">
              <BattleEvent e={lastLog} variant="ticker" spectator />
            </div>
          )}
        </div>

        <div className="hud-right">
          {[0, 1].map((i) => (
            <div key={i} className="fleet-score">
              <span className={`fleet-label ${i === 0 ? "own" : "enemy"}`}>
                {name(i) === "Bot" ? "Bot" : `Cmdr ${i + 1}`}
              </span>
              <span className="fleet-ships">
                {[0, 1, 2].map((k) => (
                  <IconShip
                    key={k}
                    size={18}
                    className={
                      k < 3 - game.players[i].basesLost
                        ? `alive ${i === 0 ? "own" : "enemy"}`
                        : "sunk"
                    }
                  />
                ))}
              </span>
            </div>
          ))}
          {!logOpen && (
            <button
              className="btn btn-ghost btn-sm"
              onClick={() => setLogOpen(true)}
            >
              <IconLog size={16} /> <span className="hide-narrow">Log</span>
            </button>
          )}
        </div>
      </div>

      {/* ---------------------------------------------------------------- dock */}
      <div
        className="dock"
        style={{
          marginLeft: -logW / 2,
          width: `min(1060px, calc(100vw - ${32 + logW}px))`,
        }}
      >
        {hovered}
        <div className="dock-bar panel spectate-bar">
          <Seat game={game} index={0} name={name(0)} active={active(0)} />
          <div className="spectate-mid">
            {finished ? (
              <>
                <b>
                  <IconCheck size={15} strokeWidth={2.6} />{" "}
                  {reveal ? "Both fleets revealed" : "Revealing both fleets…"}
                </b>
                <span>
                  Every torpedo can now be replayed against the revealed
                  placements.
                </span>
              </>
            ) : (
              <>
                <b>
                  <IconEye size={15} /> You see what the chain sees
                </b>
                <span>
                  Where they ping and every torpedo result. Never what sonar
                  told them, never where they dive.
                </span>
              </>
            )}
            <div className="spectate-actions">
              <button className="btn btn-ghost btn-sm" onClick={copy}>
                {copied ? <IconCheck size={14} /> : <IconCopy size={14} />}{" "}
                {copied ? "Link copied" : "Share"}
              </button>
              {finished && (
                <button className="btn btn-primary btn-sm" onClick={onAudit}>
                  <IconShield size={14} /> Proof of fair play
                </button>
              )}
            </div>
          </div>
          <Seat game={game} index={1} name={name(1)} active={active(1)} />
        </div>
      </div>

      {/* ---------------------------------------------------------------- log drawer */}
      {logOpen && (
        <aside className={`log-drawer panel ${wide ? "" : "log-overlay"}`}>
          <div className="panel-head">
            <h3>
              <IconLog size={16} /> Battle log
            </h3>
            <button
              className="icon-btn"
              onClick={() => setLogOpen(false)}
              aria-label="Close log"
            >
              <IconClose size={16} />
            </button>
          </div>
          <div className="log-list">
            {log.length === 0 && <div className="empty">No activity yet.</div>}
            {log.slice(0, 80).map((l) => (
              <BattleEvent key={l.key} e={l} variant="log" spectator />
            ))}
          </div>
          <div className="log-legend">
            <span>
              <i className="sw sw-ping" /> recent sonar
            </span>
            <span>
              Sonar answers stay encrypted for the commander who pinged.
            </span>
          </div>
        </aside>
      )}
    </>
  );
}

/** One commander's public stats: energy, dives, sonar pings, and whether it is their move. */
function Seat({
  game,
  index,
  name,
  active,
}: {
  game: GameState;
  index: number;
  name: string;
  active: boolean;
}) {
  const pl = game.players[index];
  const joined = pl.addr !== "0x0000000000000000000000000000000000000000";
  const bot = name === "Bot";
  return (
    <div
      className={`seat seat-${index === 0 ? "own" : "enemy"} ${active ? "is-active" : ""}`}
    >
      <div className="seat-head">
        <b>
          {bot && <IconBot size={15} />} {name}
        </b>
        <span className="seat-addr">
          {bot ? "onchain bot" : joined ? short(pl.addr) : "not joined"}
        </span>
      </div>
      {bot ? (
        <div className="seat-stats seat-bot">
          One torpedo per turn, aim sealed by FHE
        </div>
      ) : (
        <div className="seat-stats">
          <span className="seat-energy" title="Energy: +2 every turn, max 5">
            <IconBolt size={12} />
            {Array.from({ length: 5 }, (_, k) => (
              <i key={k} className={k < pl.energy ? "on" : ""} />
            ))}
          </span>
          <span title="Silent dives left">
            <IconDive size={13} /> {pl.divesLeft}
          </span>
          <span title="Sonar pings sent">
            <IconSonar size={13} /> {game.scans[index].length}
          </span>
        </div>
      )}
      {active && (
        <span className="seat-turn">
          {game.pending.active ? "torpedo in the water" : "to move"}
        </span>
      )}
    </div>
  );
}
