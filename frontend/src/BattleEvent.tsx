import { IconBuoy, IconDive, IconLock, IconSonar, IconTorpedo } from "./icons";
import type { LogEntry } from "./useGame";

const VERB = { sonar: "Sonar sweep", strike: "Torpedo", dive: "Silent dive" } as const;
const RESULT = { hit: "Hit", miss: "Miss", decoy: "Decoy" } as const;

/**
 * One battle event as a structured line: who · what · where · outcome.
 * `ticker` is the single headline under the turn badge, `log` is a compact row in the battle log.
 */
export function BattleEvent({ e, variant, spectator }: { e: LogEntry; variant: "ticker" | "log"; spectator?: boolean }) {
  if (e.kind === "turn" || e.kind === "over") {
    const mine = e.actor === "You";
    return (
      <div className={`ev-divider ${e.kind === "over" ? "ev-divider-over" : ""}`}>
        {e.kind === "over" ? (
          <b>Game over</b>
        ) : (
          <>
            <span>R{String(e.round).padStart(2, "0")}</span>
            <b className={mine ? "mine" : ""}>{mine ? "Your turn" : `${e.actor}'s turn`}</b>
          </>
        )}
      </div>
    );
  }

  const side = e.tone === "me" ? "me" : "enemy";
  const icon =
    e.kind === "sonar" ? <IconSonar size={15} /> : e.kind === "strike" ? <IconTorpedo size={15} /> : <IconDive size={15} />;

  return (
    <div className={`ev ev-${variant} ev-${side} ev-${e.kind} ${e.result ? `ev-r-${e.result}` : ""}`} title={e.text}>
      <span className="ev-icon">{icon}</span>
      <span className="ev-actor">{e.actor}</span>
      <span className="ev-verb">{VERB[e.kind]}</span>
      {e.cell && (
        <span className="ev-cell">
          {e.cell}
          {e.kind === "sonar" && <small>±1</small>}
        </span>
      )}
      {e.kind === "dive" && (
        <span className="ev-hidden">
          <IconLock size={11} strokeWidth={2.4} /> position encrypted
        </span>
      )}
      {e.kind === "sonar" && (
        <span className="ev-hidden">
          <IconLock size={11} strokeWidth={2.4} /> {side === "me" && !spectator ? "result only you see" : "result hidden"}
        </span>
      )}
      {e.result && (
        <span className="ev-result">
          {e.result === "decoy" && <IconBuoy size={12} strokeWidth={2.2} />}
          {RESULT[e.result]}
        </span>
      )}
    </div>
  );
}
