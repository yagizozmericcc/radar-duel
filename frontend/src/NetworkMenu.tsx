import { useEffect, useRef, useState } from "react";
import { IconLock } from "./icons";
import { NET, NETWORKS, NetKey, switchNetwork } from "./network";

const BLURB: Record<NetKey, string> = {
  sepolia: "Ethereum testnet · primary network",
  amoy: "Polygon testnet · fast lane",
};

/** Topbar chip: "Zama FHE · <network>". Opens a menu to move the whole app to another network. */
export function NetworkMenu() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", esc);
    };
  }, [open]);

  return (
    <div className="net-menu" ref={ref}>
      <button
        className={`zama-chip ${open ? "zama-chip-open" : ""}`}
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        title={`Fleet positions are encrypted with Zama fully homomorphic encryption · ${NET.name} · click to switch network`}
      >
        <span className="zama-chip-brand">
          <IconLock size={13} strokeWidth={2.4} />
          Zama FHE
        </span>
        <span className="zama-chip-net">
          <i />
          {NET.short}
          <svg className="zama-chip-caret" width="9" height="9" viewBox="0 0 10 10" aria-hidden>
            <path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
          </svg>
        </span>
      </button>
      {open && (
        <div className="net-pop panel" role="menu" aria-label="Network">
          <div className="net-pop-head">Play on</div>
          {Object.values(NETWORKS).map((n) => (
            <button
              key={n.key}
              role="menuitemradio"
              aria-checked={n.key === NET.key}
              className={`net-opt ${n.key === NET.key ? "on" : ""}`}
              onClick={() => (n.key === NET.key ? setOpen(false) : switchNetwork(n.key))}
            >
              <span className="net-opt-main">
                <b>{n.name}</b>
                <small>{BLURB[n.key]}</small>
              </span>
              <span className={`net-speed ${n.blockTime <= 2 ? "fast" : ""}`}>
                ~{n.blockTime}s<small>blocks</small>
              </span>
            </button>
          ))}
          <p className="net-pop-note">
            Each network has its own games and its own game wallet balance ({Object.values(NETWORKS)
              .map((n) => n.currency)
              .join(" / ")}). Same Zama FHE, same rules.
          </p>
        </div>
      )}
    </div>
  );
}
