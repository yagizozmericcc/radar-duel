import { Log, toBeHex, zeroPadValue } from "ethers";
import { CELLS, CONTRACT_ADDRESS, SECRET_CELL, ZERO_HANDLE, gameContract, hasBit, publicDecrypt } from "./chain";
import { sessionProvider } from "./session";
import { STATUS } from "./useGame";

/**
 * Proof of fair play.
 *
 * Everything here is recomputed in the viewer's browser from public chain data:
 *  - the game's event log (every torpedo, its KMS-verified result, every dive and sonar ping),
 *  - both fleets, which the contract makes publicly decryptable when the game ends.
 * The game is then replayed against the revealed placements, so nobody has to trust the frontend
 * that played it, the opponent, or us.
 */

export const BOT_ADDRESS = "0x0000000000000000000000000000000000000B07";
const LOG_CHUNK = 9_000; // stay under the getLogs block-range cap of public RPCs

export type CheckState = "ok" | "fail" | "warn" | "info" | "wait";
export type Check = { id: string; state: CheckState; title: string; detail: string };

export type Strike = {
  n: number;
  attacker: number;
  cell: number;
  hit: boolean;
  decoyHit: boolean;
  destroyed: boolean;
  /** bot shot whose target stayed encrypted until the KMS revealed it */
  sealed: boolean;
  round: number;
  block: number;
  tx: string;
  /** the target had dived before this strike, so its exact layout at that moment is private */
  afterDive: boolean;
  verdict: "ok" | "fail" | "kms" | "wait";
  note: string;
};

export type Fleet = { initialBases: bigint; initialDecoy: bigint; finalBases: bigint };

export type AuditPlayer = {
  addr: string;
  isBot: boolean;
  basesLost: number;
  divesUsed: number;
  hitCells: bigint;
  decoyCells: bigint;
  struck: bigint;
  sonar: number[];
};

export type Audit = {
  id: bigint;
  status: number;
  vsBot: boolean;
  winner: number;
  rounds: number;
  startBlock: number;
  players: [AuditPlayer, AuditPlayer];
  strikes: Strike[];
  fleets: [Fleet, Fleet] | null;
  checks: Check[];
  ending: string;
};

const popcount = (x: bigint) => {
  let n = 0;
  for (let v = x; v; v >>= 1n) n += Number(v & 1n);
  return n;
};
const bit = (c: number) => 1n << BigInt(c);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

async function gameLogs(id: bigint, from: number): Promise<Log[]> {
  const provider = sessionProvider();
  const latest = await provider.getBlockNumber();
  const topics = [null, zeroPadValue(toBeHex(id), 32)];
  const ranges: [number, number][] = [];
  for (let b = from; b <= latest; b += LOG_CHUNK) ranges.push([b, Math.min(b + LOG_CHUNK - 1, latest)]);
  const chunks = await Promise.all(
    ranges.map(([fromBlock, toBlock]) => provider.getLogs({ address: CONTRACT_ADDRESS, fromBlock, toBlock, topics })),
  );
  return chunks.flat();
}

/** Loads everything public about a game. `fleets` is null until the game is finished. */
export async function loadAudit(id: bigint): Promise<Audit> {
  const contract = gameContract(sessionProvider());
  const [g, p0, p1, s0, s1] = await Promise.all([
    contract.getGame(id),
    contract.getPlayer(id, 0),
    contract.getPlayer(id, 1),
    contract.getScans(id, 0),
    contract.getScans(id, 1),
  ]);
  const status = Number(g.status);
  if (status === STATUS.None) throw new Error(`There is no game #${id} on this contract.`);

  const startBlock = Number(g.startBlock);
  const logs = startBlock ? await gameLogs(id, startBlock) : [];

  // Replay the log in order: rounds, dives and torpedo results.
  const sealedShots: boolean[] = [];
  const dives = [0, 0];
  let round = 1;
  const strikes: Strike[] = [];
  for (const l of logs) {
    const ev = contract.interface.parseLog(l);
    if (!ev) continue;
    const a = ev.args;
    switch (ev.name) {
      case "TurnStarted":
        round = Math.floor(Number(a.round) / 2) + 1;
        break;
      case "Dived":
        dives[Number(a.player)]++;
        break;
      case "TorpedoFired":
        sealedShots.push(Number(a.cell) === SECRET_CELL);
        break;
      case "StrikeResolved": {
        const attacker = Number(a.attacker);
        strikes.push({
          n: strikes.length + 1,
          attacker,
          cell: Number(a.cell),
          hit: a.hit,
          decoyHit: a.decoyHit,
          destroyed: a.fleetDestroyed,
          sealed: sealedShots[strikes.length] ?? false,
          round,
          block: l.blockNumber,
          tx: l.transactionHash,
          afterDive: dives[1 - attacker] > 0,
          verdict: "wait",
          note: "",
        });
        break;
      }
    }
  }

  const raw = [p0, p1];
  const scans = [s0, s1];
  const players = raw.map((p, i) => ({
    addr: p.addr as string,
    isBot: (p.addr as string).toLowerCase() === BOT_ADDRESS.toLowerCase(),
    basesLost: Number(p.basesLost),
    divesUsed: 2 - Number(p.divesLeft),
    hitCells: BigInt(p.hitCells),
    decoyCells: BigInt(p.decoyCells),
    struck: BigInt(p.struck),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    sonar: [...scans[i]].map((s: any) => Number(s.center)),
  })) as [AuditPlayer, AuditPlayer];

  // Both fleets become publicly decryptable when the game ends.
  let fleets: [Fleet, Fleet] | null = null;
  if (status === STATUS.Finished) {
    const handles = raw.flatMap((p) => [p.initialBases, p.initialDecoy, p.bases] as string[]);
    if (handles.every((h) => h.toLowerCase() !== ZERO_HANDLE)) {
      const { clear } = await publicDecrypt(handles, 8);
      const v = (h: string) => BigInt((clear[h.toLowerCase()] as bigint) ?? 0n);
      fleets = raw.map((p) => ({ initialBases: v(p.initialBases), initialDecoy: v(p.initialDecoy), finalBases: v(p.bases) })) as [Fleet, Fleet];
    }
  }

  const audit: Audit = {
    id,
    status,
    vsBot: g.vsBot,
    winner: Number(g.winner),
    rounds: Math.floor(Number(g.round) / 2) + 1,
    startBlock,
    players,
    strikes,
    fleets,
    checks: [],
    ending: "",
  };
  verify(audit, Number(g.round));
  return audit;
}

/** Replays every strike against the revealed fleets and fills in `strikes[].verdict` and `checks`. */
function verify(a: Audit, rawRound: number) {
  const { fleets, strikes, players } = a;
  const name = (i: number) => (players[i].isBot ? "Bot" : `Player ${i + 1}`);

  // --- per-strike replay
  const bases = fleets ? fleets.map((f) => f.initialBases) : [];
  const decoy = fleets ? fleets.map((f) => f.initialDecoy) : [];
  const hits = [0, 0];
  for (const s of strikes) {
    const t = 1 - s.attacker;
    if (s.hit) hits[t]++;
    if (!fleets) {
      s.verdict = "wait";
      s.note = "Fleets are revealed when the game ends";
      continue;
    }
    const b = bit(s.cell);
    const problems: string[] = [];
    // Decoys never move, so the decoy result is always checkable.
    if (hasBit(decoy[t], s.cell) !== s.decoyHit) problems.push(s.decoyHit ? "no decoy was there" : "a decoy was there");
    decoy[t] &= ~b;
    // Dives keep the number of bases, so "fleet destroyed" is always checkable too.
    const shouldSink = hits[t] === popcount(fleets[t].initialBases);
    if (shouldSink !== s.destroyed) problems.push(s.destroyed ? "bases were left" : "no bases were left");
    if (!s.afterDive) {
      if (hasBit(bases[t], s.cell) !== s.hit) problems.push(s.hit ? "no base was there" : "a base was there");
      bases[t] &= ~b;
    }
    if (problems.length) {
      s.verdict = "fail";
      s.note = `Mismatch: ${problems.join(", ")}`;
    } else if (s.afterDive) {
      s.verdict = "kms";
      s.note = `${name(t)} had dived, so their exact layout at this moment stays private. Decoy and fleet count check out; the hit is covered by the KMS signature.`;
    } else {
      s.verdict = "ok";
      s.note = s.hit ? "A base was there in the revealed fleet" : s.decoyHit ? "The decoy was there in the revealed fleet" : "Open water in the revealed fleet";
    }
  }

  // --- how the game ended
  const last = strikes[strikes.length - 1];
  if (a.status !== STATUS.Finished) a.ending = a.status === STATUS.Waiting ? "Waiting for an opponent" : "In progress";
  else if (last?.destroyed) a.ending = `${name(last.attacker)} destroyed the last enemy base`;
  else if (rawRound >= 60) a.ending = "Turn limit reached: fewer bases lost wins";
  else a.ending = "Won on timeout: the opponent stopped playing";

  const checks: Check[] = [];
  const wait = (id: string, title: string): Check => ({ id, state: "wait", title, detail: "Both fleets are revealed when the game ends." });

  // 1. Every torpedo result was accepted onchain only with a valid Zama KMS signature.
  checks.push({
    id: "kms",
    state: strikes.length ? "ok" : "info",
    title: "Every torpedo result is signed by the Zama KMS",
    detail: strikes.length
      ? `${strikes.length === 1 ? "The result was" : `All ${strikes.length} results were`} decrypted by the Zama KMS and accepted onchain only after FHE.checkSignatures verified the threshold signature. Nobody, including the players, could forge a hit or a miss.`
      : "No torpedo has been resolved yet.",
  });

  if (!fleets) {
    checks.push(wait("replay", "Results replayed against the revealed fleets"));
    checks.push(wait("placement", "Fleets placed by the rules"));
    checks.push(wait("integrity", "Fleets only changed by hits and dives"));
  } else {
    // 2. Replay
    const failed = strikes.filter((s) => s.verdict === "fail");
    const exact = strikes.filter((s) => s.verdict === "ok").length;
    const partial = strikes.length - exact - failed.length;
    checks.push({
      id: "replay",
      state: failed.length ? "fail" : "ok",
      title: "Results replayed against the revealed fleets",
      detail: failed.length
        ? `${plural(failed.length, "torpedo result")} ${failed.length === 1 ? "does" : "do"} not match the revealed fleets: ${failed.map((s) => `#${s.n}`).join(", ")}.`
        : `${exact} of ${strikes.length} results match the revealed fleets exactly.` +
          (partial ? ` ${partial} came after a silent dive: decoy and fleet count match, and the KMS signature covers the rest.` : ""),
    });

    // 3. Placement: three distinct on-grid bases and one decoy. Anything else would only shrink the cheater's own fleet.
    const odd = fleets
      .map((f, i) => ({ i, b: popcount(f.initialBases & ((1n << BigInt(CELLS)) - 1n)), d: popcount(f.initialDecoy) }))
      .filter((x) => x.b !== 3 || x.d !== 1);
    checks.push({
      id: "placement",
      state: odd.length ? "warn" : "ok",
      title: "Fleets placed by the rules",
      detail: odd.length
        ? odd.map((x) => `${name(x.i)} placed ${plural(x.b, "base")} and ${plural(x.d, "decoy")}.`).join(" ") +
          " Duplicate or off-grid cells collapse onchain, which can only weaken the player who sent them."
        : "Both commanders hid exactly 3 bases on distinct cells and 1 decoy.",
    });

    // 4. Integrity: dives move bases, never add or remove them.
    const broken = fleets
      .map((f, i) => {
        const expected = popcount(f.initialBases) - players[i].basesLost;
        if (popcount(f.finalBases) !== expected) return `${name(i)} ends with ${plural(popcount(f.finalBases), "base")}, expected ${expected}.`;
        if (players[i].divesUsed === 0 && f.finalBases !== (f.initialBases & ~players[i].hitCells))
          return `${name(i)} never dived but the final fleet differs from the initial one.`;
        return null;
      })
      .filter(Boolean);
    checks.push({
      id: "integrity",
      state: broken.length ? "fail" : "ok",
      title: "Fleets only changed by hits and dives",
      detail: broken.length
        ? broken.join(" ")
        : "Final fleets equal the initial ones minus destroyed bases" +
          (players.some((p) => p.divesUsed) ? ", with dived bases moved but never created or removed." : "."),
    });

    // 5. Winner
    if (a.status === STATUS.Finished && last?.destroyed) {
      const ok = a.winner === last.attacker;
      checks.push({
        id: "winner",
        state: ok ? "ok" : "fail",
        title: "The right commander won",
        detail: ok
          ? `${name(a.winner)} sank all ${popcount(fleets[1 - a.winner].initialBases)} enemy bases.`
          : `The last strike sank the fleet, but the recorded winner is ${a.winner}.`,
      });
    }
  }

  // 6. Bot fairness
  if (a.vsBot) {
    const botShots = strikes.filter((s) => s.attacker === 1);
    const sealed = botShots.filter((s) => s.sealed).length;
    checks.push({
      id: "bot-aim",
      state: !botShots.length ? "info" : sealed === botShots.length ? "ok" : "warn",
      title: "The bot aimed with encrypted randomness",
      detail: !botShots.length
        ? "The bot has not fired yet."
        : sealed === botShots.length
          ? `${botShots.length === 1 ? "The bot's torpedo" : `All ${botShots.length} bot torpedoes`} picked a target with FHE.randEuint16. The target stayed encrypted until the KMS revealed it with the result, so it could not be predicted or steered.`
          : `${botShots.length - sealed} of ${botShots.length} bot shots were fired by an older contract version with public aim.`,
    });
    const cells = botShots.map((s) => s.cell);
    const repeats = cells.length - new Set(cells).size;
    if (botShots.length) {
      checks.push({
        id: "bot-repeat",
        state: repeats && cells.length <= CELLS ? "fail" : "ok",
        title: "The bot never fired twice at the same cell",
        detail: repeats ? `${plural(repeats, "repeated target")}.` : `${plural(cells.length, "shot")}, ${plural(cells.length, "different cell")}.`,
      });
    }
    if (fleets) {
      checks.push({
        id: "bot-fleet",
        state: "info",
        title: "The bot's fleet came from FHE randomness",
        detail: "Placed with FHE.randEuint16 inside the contract: no player, validator or deployer ever saw it before this reveal.",
      });
    }
  }

  // 7. Sonar answers stay private, by design.
  const pings = players[0].sonar.length + players[1].sonar.length;
  checks.push({
    id: "sonar",
    state: "info",
    title: "Sonar answers stay private",
    detail: pings
      ? `${plural(pings, "sonar ping")}. Each answer was encrypted for the commander who sent it and is never revealed, not even after the game.`
      : "No sonar pings in this game.",
  });

  a.checks = checks;
}

export const auditLink = (id: bigint) => `${location.origin}${location.pathname}?audit=${id}`;
