/**
 * Radar Duel mark: a radar scope on a yellow tile — sweep wedge, range ring and one contact.
 */
export function LogoMark({ size = 36 }: { size?: number }) {
  return (
    <svg className="logo-mark" width={size} height={size} viewBox="0 0 32 32" aria-hidden>
      <rect width="32" height="32" rx="7" fill="#FFD208" />
      <circle cx="16" cy="16" r="12" fill="#0b0b0b" />
      <circle cx="16" cy="16" r="6.5" fill="none" stroke="#FFD208" strokeOpacity="0.45" strokeWidth="1.2" />
      <path className="logo-sweep" d="M16 16V4a12 12 0 0 1 10.39 6z" fill="#FFD208" />
      <rect className="logo-blip" x="8.2" y="17.6" width="3.6" height="3.6" rx="0.8" fill="#FFD208" />
    </svg>
  );
}

export function Wordmark() {
  return (
    <span className="wordmark">
      <b>
        Radar <em>Duel</em>
      </b>
      <small>Encrypted naval strategy</small>
    </span>
  );
}
