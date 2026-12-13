import { NET } from "./network";
import { useCallback, useEffect, useState } from "react";
import { Audit, AuditPlayer, Check, Fleet, Strike, auditLink, loadAudit } from "./audit";
import { CELLS, CONTRACT_ADDRESS, EXPLORER, cellName, errorMessage, hasBit } from "./chain";
import { IconBack, IconBot, IconCheck, IconClose, IconCopy, IconExternal, IconEye, IconLock, IconPlay, IconShield, IconSwords } from "./icons";
import { Notice } from "./Notice";
import { STATUS } from "./useGame";

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const playerName = (p: AuditPlayer, i: number) => (p.isBot ? "Bot" : `Commander ${i + 1}`);

type Props = { id: bigint; onBack: () => void; onOpen?: () => void; onAudit: (id: bigint) => void; onWatch: () => void };

export function AuditPage({ id, onBack, onOpen, onAudit, onWatch }: Props) {
  const [audit, setAudit] = useState<Audit | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [focus, setFocus] = useState<Strike | null>(null);
  const [copied, setCopied] = useState(false);
  const [other, setOther] = useState("");

  const load = useCallback(async () => {
    setError(null);
    setAudit(null);
    try {
      setAudit(await loadAudit(id));
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const copy = async () => {
    await navigator.clipboard.writeText(auditLink(id)).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <main className="page audit">
      <header className="audit-head">
        <button className="btn btn-link audit-back" onClick={onBack}>
          <IconBack size={16} /> Back
        </button>
        <div className="eyebrow">
          <IconShield size={16} /> Proof of fair play
        </div>
        <h1 className="hero-title hero-title-sm">
          Game <em>#{id.toString()}</em>
        </h1>
        <p className="audit-lede">
          Every result below is checked in your browser, straight from {NET.name} and the Zama KMS. No server, no trust in either
          commander, no trust in this website's game screen.
        </p>
        <div className="audit-actions">
          <button className="btn btn-primary btn-sm" onClick={copy}>
            {copied ? <IconCheck size={15} /> : <IconCopy size={15} />} {copied ? "Link copied" : "Copy proof link"}
          </button>
          {onOpen && (
            <button className="btn btn-ghost btn-sm" onClick={onOpen}>
              <IconPlay size={14} /> Open game
            </button>
          )}
          <button className="btn btn-ghost btn-sm" onClick={onWatch}>
            <IconEye size={14} /> Watch
          </button>
          <span className="audit-other">
            <input
              placeholder="Game ID"
              value={other}
              aria-label="Verify another game"
              onChange={(e) => setOther(e.target.value.replace(/\D/g, ""))}
              onKeyDown={(e) => e.key === "Enter" && other && onAudit(BigInt(other))}
            />
            <button className="btn btn-ghost btn-sm" disabled={!other} onClick={() => onAudit(BigInt(other))}>
              Verify
            </button>
          </span>
        </div>
      </header>

      {error && (
        <Notice
          message={error}
          placement="inline"
          action={
            <button className="btn btn-ghost btn-sm" onClick={load}>
              Retry
            </button>
          }
        />
      )}
      {!audit && !error && <Loading />}
      {audit && <Report audit={audit} focus={focus} setFocus={setFocus} />}
    </main>
  );
}

function Loading() {
  const steps = [`Reading the game from ${NET.name}`, "Collecting every torpedo and its signed result", "Asking the Zama KMS to reveal both fleets"];
  const [i, setI] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setI((n) => Math.min(n + 1, steps.length - 1)), 1600);
    return () => clearInterval(t);
  }, [steps.length]);
  return (
    <div className="panel audit-loading">
      <span className="spinner" />
      <div>
        <b>{steps[i]}…</b>
        <span className="dim">This takes a few seconds: the reveal is decrypted live, not cached.</span>
      </div>
    </div>
  );
}

function Report({ audit, focus, setFocus }: { audit: Audit; focus: Strike | null; setFocus: (s: Strike | null) => void }) {
  const { players, fleets, strikes, checks } = audit;
  const finished = audit.status === STATUS.Finished;
  const failed = checks.filter((c) => c.state === "fail").length;
  const passed = checks.filter((c) => c.state === "ok").length;
  const verdict = failed
    ? { tone: "fail", title: "Something does not add up", body: `${failed === 1 ? "One check" : `${failed} checks`} failed. See the details below.` }
    : finished
      ? {
          tone: "ok",
          title: "Fair game, verified",
          body: `${passed} checks passed. Both fleets were revealed and every torpedo was replayed against them.`,
        }
      : {
          tone: "wait",
          title: audit.status === STATUS.Waiting ? "Waiting for an opponent" : "Game in progress",
          body: `${strikes.length === 1 ? "1 torpedo result" : `${strikes.length} torpedo results`} signed so far. Both fleets are revealed, and fully checked, when the game ends.`,
        };
  const winnerName =
    audit.winner === 0 || audit.winner === 1 ? playerName(players[audit.winner], audit.winner) : audit.winner === 2 ? "Draw" : null;

  return (
    <>
      <section className={`audit-verdict audit-verdict-${verdict.tone}`}>
        <span className="audit-verdict-icon">{verdict.tone === "ok" ? <IconShield size={30} /> : verdict.tone === "fail" ? <IconClose size={28} /> : <IconLock size={26} />}</span>
        <div>
          <h2>{verdict.title}</h2>
          <p>{verdict.body}</p>
        </div>
        <dl className="audit-facts">
          <div>
            <dt>Mode</dt>
            <dd>
              {audit.vsBot ? <IconBot size={15} /> : <IconSwords size={15} />} {audit.vsBot ? "vs Bot" : "Duel"}
            </dd>
          </div>
          <div>
            <dt>{finished ? "Winner" : "Status"}</dt>
            <dd>{finished ? (winnerName ?? "None") : audit.ending}</dd>
          </div>
          <div>
            <dt>Rounds</dt>
            <dd>{audit.status === STATUS.Waiting ? "–" : audit.rounds}</dd>
          </div>
          <div>
            <dt>Torpedoes</dt>
            <dd>{strikes.length}</dd>
          </div>
        </dl>
        {finished && <div className="audit-ending">{audit.ending}</div>}
      </section>

      <section className="audit-grid">
        <div className="audit-boards">
          {players.map((p, i) => (
            <AuditBoard
              key={i}
              index={i}
              player={p}
              fleet={fleets?.[i] ?? null}
              strikes={strikes.filter((s) => s.attacker === 1 - i)}
              winner={finished && audit.winner === i}
              focus={focus && focus.attacker === 1 - i ? focus.cell : null}
            />
          ))}
          <Legend revealed={!!fleets} />
        </div>
        <div className="panel audit-checks">
          <div className="panel-head">
            <h3>Checks</h3>
            <span className="dim">{passed} passed</span>
          </div>
          {checks.map((c) => (
            <CheckRow key={c.id} check={c} />
          ))}
        </div>
      </section>

      <section className="panel audit-strikes">
        <div className="panel-head">
          <h3>Every torpedo, checked</h3>
          <span className="dim">hover a row to find it on the boards</span>
        </div>
        {strikes.length === 0 ? (
          <div className="empty">No torpedo has been resolved yet.</div>
        ) : (
          <div className="audit-table-wrap">
            <table className="audit-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Round</th>
                  <th>Shooter</th>
                  <th>Target</th>
                  <th>KMS result</th>
                  <th>Replay</th>
                  <th>Tx</th>
                </tr>
              </thead>
              <tbody>
                {strikes.map((s) => (
                  <tr
                    key={s.n}
                    className={focus?.n === s.n ? "is-focus" : ""}
                    onMouseEnter={() => setFocus(s)}
                    onMouseLeave={() => setFocus(null)}
                  >
                    <td className="mono dim">{s.n}</td>
                    <td className="mono">{s.round}</td>
                    <td>{playerName(players[s.attacker], s.attacker)}</td>
                    <td className="mono">
                      {cellName(s.cell)}
                      {s.sealed && (
                        <span className="audit-sealed" title="Target picked with FHE randomness and kept encrypted until the KMS revealed it">
                          <IconLock size={11} strokeWidth={2.4} /> sealed aim
                        </span>
                      )}
                    </td>
                    <td>
                      <ResultChip s={s} />
                    </td>
                    <td>
                      <VerdictChip s={s} />
                    </td>
                    <td>
                      <a className="audit-tx" href={`${EXPLORER}/tx/${s.tx}`} target="_blank" rel="noreferrer">
                        {s.tx.slice(0, 8)}… <IconExternal size={12} />
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="audit-how">
        <div className="eyebrow">How the proof works</div>
        <ol>
          <li>
            <b>Sealed placement</b>
            <span>
              Fleets are encrypted in the browser and stored onchain as FHE ciphertexts. The contract computes every sonar and torpedo
              on them without ever seeing a position.
            </span>
          </li>
          <li>
            <b>Signed results</b>
            <span>
              Each torpedo result is decrypted by the Zama KMS threshold network. The contract only accepts it with a valid signature
              (<code>FHE.checkSignatures</code>), so no player can lie about a hit.
            </span>
          </li>
          <li>
            <b>Open replay</b>
            <span>
              When the game ends the contract makes both starting fleets public. This page decrypts them and replays every shot, right
              here in your browser.
            </span>
          </li>
        </ol>
        <a className="audit-contract" href={`${EXPLORER}/address/${CONTRACT_ADDRESS}`} target="_blank" rel="noreferrer">
          RadarDuel contract {short(CONTRACT_ADDRESS)} on {NET.name} <IconExternal size={13} />
        </a>
      </section>
    </>
  );
}

function CheckRow({ check }: { check: Check }) {
  const icon =
    check.state === "ok" ? <IconCheck size={15} strokeWidth={2.6} /> : check.state === "fail" ? <IconClose size={15} strokeWidth={2.6} /> : check.state === "warn" ? "!" : check.state === "wait" ? <IconLock size={13} /> : "i";
  return (
    <div className={`audit-check audit-check-${check.state}`}>
      <span className="audit-check-icon">{icon}</span>
      <div>
        <b>{check.title}</b>
        <p>{check.detail}</p>
      </div>
    </div>
  );
}

function ResultChip({ s }: { s: Strike }) {
  const kind = s.hit ? "hit" : s.decoyHit ? "decoy" : "miss";
  return (
    <span className={`audit-result audit-result-${kind}`}>
      {kind === "hit" ? "Hit" : kind === "decoy" ? "Decoy" : "Miss"}
      {s.destroyed && <em>fleet sunk</em>}
    </span>
  );
}

function VerdictChip({ s }: { s: Strike }) {
  const label = { ok: "Matches", kms: "Signed", fail: "Mismatch", wait: "At reveal" }[s.verdict];
  return (
    <span className={`audit-verdict-chip audit-verdict-chip-${s.verdict}`} title={s.note}>
      {s.verdict === "ok" && <IconCheck size={12} strokeWidth={2.8} />}
      {s.verdict === "fail" && <IconClose size={12} strokeWidth={2.8} />}
      {s.verdict === "kms" && <IconShield size={12} strokeWidth={2.2} />}
      {s.verdict === "wait" && <IconLock size={11} strokeWidth={2.4} />}
      {label}
    </span>
  );
}

type BoardProps = { index: number; player: AuditPlayer; fleet: Fleet | null; strikes: Strike[]; winner: boolean; focus: number | null };

function AuditBoard({ index, player, fleet, strikes, winner, focus }: BoardProps) {
  const shotAt = new Map<number, number>();
  for (const s of strikes) shotAt.set(s.cell, s.n);
  const lost = player.basesLost;
  return (
    <div className={`panel audit-board ${winner ? "is-winner" : ""}`}>
      <div className="audit-board-head">
        <span className="audit-board-name">
          {player.isBot ? <IconBot size={16} /> : null}
          {playerName(player, index)}
          {winner && <span className="tag tag-win">Winner</span>}
        </span>
        {player.isBot ? (
          <span className="dim mono">onchain bot</span>
        ) : (
          <a className="mono audit-addr" href={`${EXPLORER}/address/${player.addr}`} target="_blank" rel="noreferrer">
            {short(player.addr)}
          </a>
        )}
      </div>
      <div className="audit-grid6" role="grid" aria-label={`${playerName(player, index)} board`}>
        {Array.from({ length: CELLS }, (_, c) => {
          const hit = hasBit(player.hitCells, c);
          const decoyHit = hasBit(player.decoyCells, c);
          const struck = hasBit(player.struck, c);
          const base = !!fleet && hasBit(fleet.finalBases, c);
          const start = !!fleet && hasBit(fleet.initialBases, c);
          const decoy = !!fleet && hasBit(fleet.initialDecoy, c);
          const cls = [
            "ag-cell",
            base && "is-base",
            start && !base && !hit && "is-moved",
            decoy && "is-decoy",
            hit && "is-hit",
            decoyHit && "is-decoyhit",
            struck && !hit && !decoyHit && "is-miss",
            focus === c && "is-focus",
          ]
            .filter(Boolean)
            .join(" ");
          const facts = [
            hit && "base destroyed",
            decoyHit && "decoy destroyed",
            struck && !hit && !decoyHit && "miss",
            base && !hit && "base (final)",
            start && !base && !hit && "base dived away",
            decoy && !decoyHit && "decoy",
          ].filter(Boolean);
          return (
            <div key={c} className={cls} title={`${cellName(c)}${facts.length ? ` · ${facts.join(" · ")}` : ""}`}>
              {(base || hit || (start && !base)) && <i className="ag-base" />}
              {decoy && <i className="ag-decoy" />}
              {(hit || decoyHit) && <i className="ag-x" />}
              {struck && !hit && !decoyHit && <i className="ag-dot" />}
              {shotAt.has(c) && <span className="ag-n">{shotAt.get(c)}</span>}
            </div>
          );
        })}
      </div>
      <div className="audit-board-foot">
        <span>
          <b>{3 - lost}</b> of 3 bases left
        </span>
        <span>
          <b>{player.divesUsed}</b> dive{player.divesUsed === 1 ? "" : "s"}
        </span>
        <span>
          <b>{player.sonar.length}</b> sonar
        </span>
      </div>
    </div>
  );
}

function Legend({ revealed }: { revealed: boolean }) {
  return (
    <div className="audit-legend">
      {revealed && (
        <>
          <span>
            <i className="ag-cell is-base">
              <i className="ag-base" />
            </i>
            base
          </span>
          <span>
            <i className="ag-cell is-moved">
              <i className="ag-base" />
            </i>
            dived away
          </span>
          <span>
            <i className="ag-cell is-decoy">
              <i className="ag-decoy" />
            </i>
            decoy
          </span>
        </>
      )}
      <span>
        <i className="ag-cell is-hit">
          <i className="ag-base" />
          <i className="ag-x" />
        </i>
        destroyed
      </span>
      <span>
        <i className="ag-cell is-miss">
          <i className="ag-dot" />
        </i>
        miss
      </span>
      {!revealed && <span className="dim">Fleets appear here when the game ends.</span>}
    </div>
  );
}


