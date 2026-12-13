import { NET } from "./network";
import { ReactNode, useEffect, useRef } from "react";

/**
 * Game notifications: one component for every error, warning and status message.
 * Raw messages (wallet errors, contract custom errors, relayer errors) are turned into a kind,
 * a short label and a sentence a player understands; the raw text stays as a small detail line.
 */
export type NoticeKind = "error" | "warn" | "cancel" | "retry";
type Described = { kind: NoticeKind; label: string; body: string; detail?: string };

const CONTRACT_ERRORS: Record<string, [NoticeKind, string, string]> = {
  NotYourTurn: ["warn", "Not your turn", "Wait for your opponent to finish their turn."],
  NotEnoughEnergy: ["warn", "Not enough energy", "You gain +2 energy at the start of each turn."],
  StrikePending: ["warn", "Torpedo in the water", "Wait until the last strike is revealed."],
  NoStrikePending: ["cancel", "Already settled", "That strike was already resolved."],
  NoDivesLeft: ["warn", "No dives left", "Each commander can dive twice per game."],
  InvalidCell: ["error", "Invalid cell", "Pick a cell on the 6×6 grid."],
  WrongStatus: ["warn", "Game not active", "This game has not started yet, or it is already over."],
  CannotJoinOwnGame: ["warn", "That's your own duel", "Send the invite link to a friend instead."],
  TimeoutNotReached: ["warn", "Too early", "Your opponent still has time left on their turn."],
  NotAllowed: ["error", "Not allowed", "Only the waiting player can claim a timeout."],
};

export function describe(message: string): Described {
  const m = message.trim();
  const known = Object.keys(CONTRACT_ERRORS).find((k) => m === k || m.includes(`${k}(`) || m.endsWith(` ${k}`));
  if (known) {
    const [kind, label, body] = CONTRACT_ERRORS[known];
    return { kind, label, body };
  }
  if (/rejected in wallet|user rejected|user denied/i.test(m))
    return { kind: "cancel", label: "Cancelled", body: "You declined in your wallet. Nothing was sent." };
  if (/insufficient funds/i.test(m))
    return { kind: "warn", label: `Not enough ${NET.currency}`, body: "Top up the wallet that signs your moves, then try again.", detail: m };
  if (/retrying/i.test(m)) {
    const [head, ...rest] = m.split(":");
    return { kind: "retry", label: "Retrying", body: `${head.replace(/, retrying$/i, "")}.`, detail: rest.join(":").trim() || undefined };
  }
  if (/^Decryption failed/i.test(m))
    return { kind: "error", label: "Decryption failed", body: "Your private data could not be decrypted right now.", detail: m.replace(/^Decryption failed:\s*/i, "") };
  if (/^FHE init failed/i.test(m))
    return { kind: "error", label: "Encryption offline", body: "The Zama FHE library failed to load. Reload the page.", detail: m.replace(/^FHE init failed:\s*/i, "") };
  if (m.startsWith("NotEnoughToLoad:")) {
    const [, have, want] = m.split(":");
    return {
      kind: "warn",
      label: `Not enough ${NET.currency}`,
      body: `Your wallet has ${Number(have).toFixed(3)} ${NET.currency}, not enough to load ${want} plus the fee. Pick a smaller amount, or get free test ${NET.currency} from ${NET.faucet.replace(/^https:\/\//, "")}.`,
    };
  }
  if (m === "WalletNotAuthorized")
    return {
      kind: "warn",
      label: "Wallet permission needed",
      body: `Your wallet hasn't allowed this site to use your account on ${NET.name}. Open the wallet, connect this site to your account and to ${NET.name}, then try again.`,
    };
  if (m === "WalletRpcDown")
    return {
      kind: "warn",
      label: "Your wallet can't reach the network",
      body: `Your wallet's ${NET.short} RPC endpoint is not answering. In the wallet's network settings, set the ${NET.name} RPC URL to ${NET.rpc}, then connect again.`,
    };
  if (/network|failed to fetch|timeout|could not coalesce|ECONN|503|502/i.test(m))
    return { kind: "retry", label: "Network hiccup", body: `${NET.short} or the Zama relayer did not answer. Try again in a moment.`, detail: m };
  if (/out of gas|execution reverted|CALL_EXCEPTION/i.test(m))
    return { kind: "error", label: "Transaction failed", body: "The network rejected this move. Your energy was not spent.", detail: m };
  if (/nonce|underpriced|replacement|fee cap|gas price/i.test(m))
    return { kind: "retry", label: "Wallet error", body: "Your wallet could not send this transaction. Try again in a moment.", detail: m };
  return { kind: "error", label: "Something went wrong", body: m };
}

type Props = {
  /** A raw message to classify, or pass kind/label/body directly. */
  message?: string;
  kind?: NoticeKind;
  label?: string;
  body?: ReactNode;
  action?: ReactNode;
  placement?: "top" | "inline";
  onClose?: () => void;
};

const AUTO_CLOSE_MS: Partial<Record<NoticeKind, number>> = { cancel: 4000 };

export function Notice({ message, placement = "inline", onClose, action, ...over }: Props) {
  const d = message ? describe(message) : undefined;
  const kind = over.kind ?? d?.kind ?? "error";
  const label = over.label ?? d?.label ?? "";
  const body = over.body ?? d?.body;
  const detail = d?.detail;
  const auto = onClose ? AUTO_CLOSE_MS[kind] : undefined;
  // Parents re-render often (the game clock ticks every second); keep the timer tied to the message only.
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!auto) return;
    const t = setTimeout(() => close.current?.(), auto);
    return () => clearTimeout(t);
  }, [auto, message]);

  return (
    <div key={message ?? label} className={`notice notice-${kind} ${placement === "top" ? "notice-top" : ""}`} role={kind === "error" ? "alert" : "status"}>
      <span className="notice-icon" aria-hidden>
        <Glyph kind={kind} />
      </span>
      <span className="notice-text">
        <b>{label}</b>
        {body && <span>{body}</span>}
        {detail && (
          <code title={detail}>{detail}</code>
        )}
      </span>
      {action && <span className="notice-action">{action}</span>}
      {onClose && (
        <button className="notice-close" onClick={onClose} aria-label="Dismiss">
          <svg width="12" height="12" viewBox="0 0 12 12">
            <path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="square" />
          </svg>
        </button>
      )}
      {auto && <span className="notice-timer" style={{ animationDuration: `${auto}ms` }} />}
    </div>
  );
}

function Glyph({ kind }: { kind: NoticeKind }) {
  switch (kind) {
    case "retry":
      return <span className="notice-spin" />;
    case "cancel":
      return (
        <svg width="18" height="18" viewBox="0 0 18 18">
          <path d="M7 4L3 8l4 4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square" />
          <path d="M3 8h8a4 4 0 0 1 0 8H8" fill="none" stroke="currentColor" strokeWidth="2" />
        </svg>
      );
    case "warn":
      return (
        <svg width="18" height="18" viewBox="0 0 18 18">
          <path d="M9 2l8 14H1z" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="miter" />
          <path d="M9 7v4M9 13v1.5" stroke="currentColor" strokeWidth="2" />
        </svg>
      );
    default:
      return (
        <svg width="18" height="18" viewBox="0 0 18 18">
          <path d="M9 3v8M9 13.5V15" stroke="currentColor" strokeWidth="2.6" />
        </svg>
      );
  }
}
