import { Contract, Signer } from "ethers";
import { useCallback, useEffect, useRef, useState } from "react";
import { ZERO_HANDLE, cellName, errorMessage, gameLogs, publicDecrypt, userDecrypt } from "./chain";

export const STATUS = { None: 0, Waiting: 1, Active: 2, Finished: 3 } as const;
export const DRAW = 2;

export type PlayerState = {
  addr: string;
  bases: string;
  decoy: string;
  initialBases: string;
  initialDecoy: string;
  energy: number;
  divesLeft: number;
  basesLost: number;
  decoyLost: boolean;
  struck: bigint;
  hitCells: bigint;
  decoyCells: bigint;
};

export type Scan = { center: number; round: number; result: string };

export type GameState = {
  id: bigint;
  status: number;
  vsBot: boolean;
  turn: number;
  winner: number;
  round: number;
  lastActionAt: number;
  startBlock: number;
  pending: {
    active: boolean;
    attacker: number;
    /** SECRET_CELL (255) while a bot torpedo's target is still encrypted */
    cell: number;
    hit: string;
    decoyHit: string;
    fleetDestroyed: string;
    cellHidden: boolean;
    secretCell: string;
  };
  players: [PlayerState, PlayerState];
  scans: [Scan[], Scan[]];
};

export type LogEntry = {
  key: string;
  block: number;
  /** plain-text summary (tooltips, accessibility) */
  text: string;
  tone: "me" | "enemy" | "neutral";
  kind: "sonar" | "strike" | "dive" | "turn" | "over";
  /** display name of the acting side: "You", "Bot" or "Enemy" */
  actor?: string;
  cell?: string;
  result?: "hit" | "miss" | "decoy";
  /** 1-based round, counted the same way as the HUD */
  round?: number;
};

export type Reveal = { initialBases: bigint; initialDecoy: bigint; finalBases: bigint }[];

/* eslint-disable @typescript-eslint/no-explicit-any */
const toPlayer = (p: any): PlayerState => ({
  addr: p.addr,
  bases: p.bases,
  decoy: p.decoy,
  initialBases: p.initialBases,
  initialDecoy: p.initialDecoy,
  energy: Number(p.energy),
  divesLeft: Number(p.divesLeft),
  basesLost: Number(p.basesLost),
  decoyLost: p.decoyLost,
  struck: BigInt(p.struck),
  hitCells: BigInt(p.hitCells),
  decoyCells: BigInt(p.decoyCells),
});
const toScans = (s: any[]): Scan[] => s.map((x) => ({ center: Number(x.center), round: Number(x.round), result: x.result }));

/**
 * Newest turn first, but each turn keeps its divider on top of its own events (a plain reverse
 * would put every divider above the previous turn's events).
 */
function newestFirst(entries: LogEntry[]): LogEntry[] {
  const groups: LogEntry[][] = [];
  for (const e of entries) {
    if (e.kind === "turn" || e.kind === "over" || !groups.length) groups.push([e]);
    else groups[groups.length - 1].push(e);
  }
  return groups.reverse().flatMap((g) => (g[0].kind === "turn" || g[0].kind === "over" ? [g[0], ...g.slice(1).reverse()] : g.reverse()));
}

/** Reads everything public about a game (works with a signer or a read-only provider). */
export async function readGame(contract: Contract, id: bigint): Promise<GameState> {
  const [g, p0, p1, s0, s1] = await Promise.all([
    contract.getGame(id),
    contract.getPlayer(id, 0),
    contract.getPlayer(id, 1),
    contract.getScans(id, 0),
    contract.getScans(id, 1),
  ]);
  return {
    id,
    status: Number(g.status),
    vsBot: g.vsBot,
    turn: Number(g.turn),
    winner: Number(g.winner),
    round: Number(g.round),
    lastActionAt: Number(g.lastActionAt),
    startBlock: Number(g.startBlock),
    pending: {
      active: g.pending.active,
      attacker: Number(g.pending.attacker),
      cell: Number(g.pending.cell),
      hit: g.pending.hit,
      decoyHit: g.pending.decoyHit,
      fleetDestroyed: g.pending.fleetDestroyed,
      cellHidden: g.pending.cellHidden,
      secretCell: g.pending.secretCell,
    },
    players: [toPlayer(p0), toPlayer(p1)],
    scans: [toScans(s0), toScans(s1)],
  };
}

/**
 * The game's battle log, newest turn first. One getLogs call: every event has gameId as its first
 * indexed topic. `who` names a seat ("You", "Bot", "Commander 1"…), `tone` colours it.
 */
export async function readLog(
  contract: Contract,
  state: GameState,
  who: (i: number) => string,
  tone: (i: number) => LogEntry["tone"],
): Promise<LogEntry[]> {
  if (!state.startBlock) return [];
  const provider = contract.runner!.provider!;
  const logs = await gameLogs(provider, state.id, state.startBlock);
  const entries: LogEntry[] = [];
  for (const l of logs) {
    const ev = contract.interface.parseLog(l);
    if (!ev) continue;
    const key = `${l.transactionHash}:${l.index}`;
    const a = ev.args;
    const base = { key, block: l.blockNumber };
    switch (ev.name) {
      case "SonarPing": {
        const p = Number(a.player);
        const cell = cellName(Number(a.center));
        entries.push({ ...base, kind: "sonar", tone: tone(p), actor: who(p), cell, text: `${who(p)} pinged sonar around ${cell}` });
        break;
      }
      case "StrikeResolved": {
        const p = Number(a.attacker);
        const cell = cellName(Number(a.cell));
        const result = a.hit ? "hit" : a.decoyHit ? "decoy" : "miss";
        const res = a.hit ? "HIT, base destroyed" : a.decoyHit ? "hit a decoy" : "miss";
        entries.push({ ...base, kind: "strike", tone: tone(p), actor: who(p), cell, result, text: `${who(p)} torpedoed ${cell}: ${res}` });
        break;
      }
      case "Dived": {
        const p = Number(a.player);
        entries.push({ ...base, kind: "dive", tone: tone(p), actor: who(p), text: `${who(p)} performed a silent dive` });
        break;
      }
      case "TurnStarted": {
        const p = Number(a.player);
        const round = Math.floor(Number(a.round) / 2) + 1;
        const turn = who(p) === "You" ? "Your turn" : `${who(p)}'s turn`;
        entries.push({ ...base, kind: "turn", tone: "neutral", actor: who(p), round, text: `Round ${round} · ${turn}` });
        break;
      }
      case "GameOver":
        entries.push({ ...base, kind: "over", tone: "neutral", text: "Game over" });
        break;
    }
  }
  return newestFirst(entries);
}

/** Publicly decrypts both fleets of a finished game. */
export async function readReveal(players: PlayerState[]): Promise<Reveal> {
  const handles = players.flatMap((p) => [p.initialBases, p.initialDecoy, p.bases]);
  const { clear } = await publicDecrypt(handles);
  const v = (h: string) => BigInt((clear[h.toLowerCase()] as bigint) ?? 0n);
  return players.map((p) => ({ initialBases: v(p.initialBases), initialDecoy: v(p.initialDecoy), finalBases: v(p.bases) }));
}

/** How long a freshly created handle may be unknown to Zama's gateway before we report it. */
const PROPAGATION_GRACE_MS = 60_000;
const isPropagationLag = (msg: string) => /not (authorized|allowed)|not.*decrypt/i.test(msg);

/**
 * Claims the right to settle one strike in this browser for a minute, across tabs and remounts,
 * so the same strike is never submitted twice (the second copy would revert with NoStrikePending).
 */
const LOCK_MS = 60_000;
function claimStrike(id: bigint, hitHandle: string): { release: () => void } | null {
  const key = `radar-duel:settle:${id}:${hitHandle.toLowerCase()}`;
  const now = Date.now();
  try {
    if (now - Number(localStorage.getItem(key) ?? 0) < LOCK_MS) return null;
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k?.startsWith("radar-duel:settle:") && now - Number(localStorage.getItem(k)) > LOCK_MS) localStorage.removeItem(k);
    }
    localStorage.setItem(key, String(now));
  } catch {
    /* storage unavailable: fall back to the in-component guard */
  }
  return { release: () => localStorage.removeItem(key) };
}

export function useGame(contract: Contract, signer: Signer, account: string, id: bigint) {
  const [game, setGame] = useState<GameState | null>(null);
  const [secrets, setSecrets] = useState<Record<string, bigint | boolean>>({});
  const [log, setLog] = useState<LogEntry[]>([]);
  const [reveal, setReveal] = useState<Reveal | null>(null);
  const [resolving, setResolving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const decrypting = useRef(false);
  const decryptRetryAt = useRef(0);
  const decryptFailingSince = useRef<number | null>(null);
  const resolvingRef = useRef(false);
  const revealing = useRef(false);
  const secretsRef = useRef(secrets);
  secretsRef.current = secrets;

  const me = game ? game.players.findIndex((p) => p.addr.toLowerCase() === account.toLowerCase()) : -1;

  const refresh = useCallback(async () => {
    const state = await readGame(contract, id);
    setGame(state);
    return state;
  }, [contract, id]);

  const refreshLog = useCallback(
    async (state: GameState, myIndex: number) => {
      const who = (i: number) => (i === myIndex ? "You" : state.vsBot && i === 1 ? "Bot" : "Enemy");
      const tone = (i: number): LogEntry["tone"] => (i === myIndex ? "me" : "enemy");
      setLog(await readLog(contract, state, who, tone));
    },
    [contract],
  );

  const decryptMine = useCallback(
    async (state: GameState, myIndex: number) => {
      if (myIndex < 0 || decrypting.current) return;
      const mine = state.players[myIndex];
      const wanted = [mine.bases, mine.decoy, ...state.scans[myIndex].map((s) => s.result)]
        .map((h) => h.toLowerCase())
        .filter((h) => h !== ZERO_HANDLE && !(h in secretsRef.current));
      if (!wanted.length) return;
      if (Date.now() < decryptRetryAt.current) return;
      decrypting.current = true;
      try {
        const res = await userDecrypt(signer, wanted);
        setSecrets((s) => ({ ...s, ...res }));
        decryptFailingSince.current = null;
      } catch (e) {
        const msg = errorMessage(e);
        const since = (decryptFailingSince.current ??= Date.now());
        decryptRetryAt.current = Date.now() + 3000;
        // Permissions granted onchain reach Zama's gateway a few seconds later, so a brand-new
        // handle is briefly "not authorized". Retry quietly; only report a failure that persists.
        if (!isPropagationLag(msg) || Date.now() - since > PROPAGATION_GRACE_MS) setNotice(`Decryption failed: ${msg}`);
      } finally {
        decrypting.current = false;
      }
    },
    [signer],
  );

  const resolvePending = useCallback(
    async (state: GameState, myIndex: number) => {
      const p = state.pending;
      if (!p.active || resolvingRef.current) return;
      // The attacker resolves their own strike; in bot games the human resolves the bot's strike too.
      // After 45s anybody may resolve, so a game can never get stuck.
      const stale = Date.now() / 1000 - state.lastActionAt > 45;
      const mine = p.attacker === myIndex || (state.vsBot && myIndex === 0) || (myIndex >= 0 && stale);
      if (!mine) return;
      // The ref only guards this component; the lock also covers a second tab or a remount.
      const lock = claimStrike(id, p.hit);
      if (!lock) return;
      resolvingRef.current = true;
      setResolving(true);
      try {
        let res: Awaited<ReturnType<typeof publicDecrypt>>;
        try {
          const handles = [p.hit, p.decoyHit, p.fleetDestroyed];
          // Bot torpedoes aim with encrypted randomness: the target cell is decrypted with the result.
          if (p.cellHidden) handles.push(p.secretCell);
          res = await publicDecrypt(handles);
        } catch (e) {
          // Same propagation delay as above: the strike result becomes decryptable a few seconds
          // after the torpedo lands. Retry on the next poll; report only if it keeps failing.
          lock.release();
          const age = Date.now() - state.lastActionAt * 1000;
          if (age > PROPAGATION_GRACE_MS) setNotice(`Strike result not decryptable yet, retrying: ${errorMessage(e)}`);
          return;
        }
        const tx = await contract.resolveStrike(id, res.abi, res.proof);
        await tx.wait();
      } catch (e) {
        lock.release(); // let the next poll retry
        // Lost a race with another settlement of the same strike: nothing to report.
        const now = await contract.getGame(id).catch(() => null);
        const settled = now && (!now.pending.active || String(now.pending.hit).toLowerCase() !== p.hit.toLowerCase());
        if (!settled && !errorMessage(e).includes("NoStrikePending")) {
          setNotice(`Strike settlement failed, retrying: ${errorMessage(e)}`);
        }
      } finally {
        resolvingRef.current = false;
        setResolving(false);
      }
    },
    [contract, id],
  );

  const revealBoards = useCallback(async (state: GameState) => {
    if (revealing.current) return;
    revealing.current = true;
    try {
      setReveal(await readReveal(state.players));
    } catch {
      revealing.current = false; // retry on next poll
    }
  }, []);

  const tick = useCallback(async () => {
    try {
      const state = await refresh();
      const myIndex = state.players.findIndex((p) => p.addr.toLowerCase() === account.toLowerCase());
      refreshLog(state, myIndex).catch(() => {});
      decryptMine(state, myIndex);
      if (state.status === STATUS.Active) resolvePending(state, myIndex);
      if (state.status === STATUS.Finished && !reveal) revealBoards(state);
    } catch (e) {
      setNotice(errorMessage(e));
    }
  }, [refresh, refreshLog, decryptMine, resolvePending, revealBoards, account, reveal]);

  useEffect(() => {
    tick();
    const t = setInterval(tick, 2000);
    return () => clearInterval(t);
  }, [tick]);

  return { game, me, secrets, log, reveal, resolving, notice, setNotice, refresh: tick };
}
