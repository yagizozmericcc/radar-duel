import { NET } from "./network";
import { formatEther } from "ethers";
import { useState } from "react";
import { Notice } from "./Notice";
import { IconBolt, IconClose, IconCopy, IconLock } from "./icons";
import { PlayMode, Session, TOP_UPS } from "./session";

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const eth = (b: bigint | null) => (b === null ? "…" : Number(formatEther(b)).toFixed(4));

type ChipProps = {
  mode: PlayMode;
  address: string;
  balance: bigint | null;
  low: boolean;
  fheReady: boolean;
  open: boolean;
  onClick: () => void;
};

export function WalletChip({ mode, address, balance, low, fheReady, open, onClick }: ChipProps) {
  return (
    <button
      className={`wallet-chip ${low ? "wallet-chip-low" : ""} ${open ? "wallet-chip-open" : ""}`}
      onClick={onClick}
      title={fheReady ? "FHE engine ready" : "Loading FHE engine…"}
    >
      <span className={`fhe-dot ${fheReady ? "ok" : ""}`} />
      {mode === "session" ? (
        <>
          <span className="wallet-chip-kind">
            <IconBolt size={12} /> Instant
          </span>
          <span className="wallet-chip-bal">{eth(balance)} {NET.currency}</span>
        </>
      ) : (
        <span>{short(address)}</span>
      )}
      <svg className="wallet-chip-caret" width="10" height="10" viewBox="0 0 10 10" aria-hidden>
        <path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    </button>
  );
}

type PanelProps = {
  owner: string;
  session: Session;
  mode: PlayMode;
  balance: bigint | null;
  busy: string | null;
  onTopUp: (amount: string) => void;
  onWithdraw: () => void;
  onMode: (m: PlayMode) => void;
  onClose: () => void;
};

export function WalletPanel({ owner, session, mode, balance, busy, onTopUp, onWithdraw, onMode, onClose }: PanelProps) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    navigator.clipboard.writeText(session.address);
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };
  return (
    <div className="wallet-panel panel" role="dialog" aria-label="Game wallet">
      <div className="panel-head">
        <h3>Wallet</h3>
        <button className="icon-btn" onClick={onClose} aria-label="Close">
          <IconClose size={16} />
        </button>
      </div>

      <div className="seg" role="radiogroup" aria-label="Play with">
        <button className={mode === "session" ? "on" : ""} onClick={() => mode !== "session" && onMode("session")} role="radio" aria-checked={mode === "session"}>
          <b>Instant moves</b>
          <span>game wallet · no pop-ups</span>
        </button>
        <button className={mode === "main" ? "on" : ""} onClick={() => mode !== "main" && onMode("main")} role="radio" aria-checked={mode === "main"}>
          <b>Main wallet</b>
          <span>confirm every move</span>
        </button>
      </div>

      <div className="wallet-balance">
        <span className="wallet-label">Game wallet</span>
        <div className="wallet-balance-row">
          <b>{eth(balance)}</b>
          <span>{NET.currency}</span>
        </div>
        <button className="wallet-addr" onClick={copy} title="Copy address">
          {short(session.address)} <IconCopy size={12} /> {copied && <em>copied</em>}
        </button>
      </div>

      <div className="wallet-label">Top up from <code>{short(owner)}</code></div>
      <div className="wallet-topups">
        {TOP_UPS.map((a) => (
          <button key={a} className="btn btn-primary btn-sm" disabled={!!busy} onClick={() => onTopUp(a)}>
            +{a}
          </button>
        ))}
      </div>
      <button className="btn btn-ghost btn-sm wallet-withdraw" disabled={!!busy || !balance} onClick={onWithdraw}>
        Withdraw all to main wallet
      </button>

      {busy && (
        <div className="wallet-busy">
          <span className="spinner" /> {busy}
        </div>
      )}

      <p className="wallet-note">
        <IconLock size={12} /> The game wallet's key is stored in this browser only ({NET.name} testnet). Withdraw before clearing browser data.
      </p>
    </div>
  );
}

export function FundCard({ address, busy, onTopUp, onUseMain }: { address: string; busy: string | null; onTopUp: (a: string) => void; onUseMain: () => void }) {
  const [amount, setAmount] = useState<string>(TOP_UPS[NET.key === "amoy" ? 0 : 1]);
  return (
    <div className="fund-card panel">
      <div className="eyebrow">One-time setup</div>
      <h3>Turn on instant moves</h3>
      <p>
        Load your game wallet once. After that every sonar, torpedo and end of turn signs instantly: <b>no wallet pop-ups</b>. Leftovers can be withdrawn
        any time.
      </p>
      <div className="fund-amounts" role="radiogroup" aria-label="Amount">
        {TOP_UPS.map((a) => (
          <button key={a} className={amount === a ? "on" : ""} onClick={() => setAmount(a)} role="radio" aria-checked={amount === a}>
            {a} {NET.currency}
          </button>
        ))}
      </div>
      <div className="fund-actions">
        <button className="btn btn-primary" disabled={!!busy} onClick={() => onTopUp(amount)}>
          {busy ? (
            <>
              <span className="spinner" /> {busy}
            </>
          ) : (
            `Load ${amount} ${NET.currency}`
          )}
        </button>
        <button className="btn btn-link" onClick={onUseMain} disabled={!!busy}>
          Play with my main wallet instead
        </button>
      </div>
      <div className="fund-to">
        to game wallet {short(address)} ·{" "}
        <a href={NET.faucet} target="_blank" rel="noreferrer">
          free test {NET.currency}
        </a>
      </div>
    </div>
  );
}

export function LowFundsBanner({ onOpen }: { onOpen: () => void }) {
  return (
    <Notice
      kind="warn"
      label="Game wallet almost empty"
      body="Moves will fail until you top it up."
      placement="top"
      action={
        <button className="btn btn-primary btn-sm" onClick={onOpen}>
          Top up
        </button>
      }
    />
  );
}
