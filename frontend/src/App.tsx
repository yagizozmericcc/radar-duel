import { JsonRpcSigner } from "ethers";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { NetworkMenu } from "./NetworkMenu";
import { NET, NETWORKS, netParam, switchNetwork } from "./network";
import { CONTRACT_ADDRESS, EXPLORER, connectWallet, encryptCells, errorMessage, gameContract, getFhe } from "./chain";
import { AuditPage } from "./AuditPage";
import { GameView } from "./GameView";
import { SpectatorView } from "./SpectatorView";
import { Notice } from "./Notice";
import { IconBolt, IconBot, IconClose, IconEye, IconLink, IconPlay, IconShield, IconSwords, IconTrophy } from "./icons";
import { GlyphDive, GlyphEnergy, GlyphSetup, GlyphSonar, GlyphTorpedo, GlyphVictory } from "./RuleGlyphs";
import { LogoMark, Wordmark } from "./Logo";
import { Placement } from "./Placement";
import { MIN_BALANCE, PlayMode, Session, balanceOf, loadMode, loadSession, saveMode, topUp, withdrawAll } from "./session";
import { FundCard, LowFundsBanner, WalletChip, WalletPanel } from "./WalletPanel";
import { ATTRACT_GLOW, AttractScene } from "./three/Attract";
import { CameraRig, OceanGlows, Stage, scene } from "./three/Stage";
import { STATUS } from "./useGame";
import { TOPBAR_H, useViewport } from "./useViewport";

type Screen =
  | { name: "lobby" }
  | { name: "place"; vsBot: boolean; joinId?: bigint }
  | { name: "game"; id: bigint }
  | { name: "audit"; id: bigint }
  | { name: "watch"; id: bigint };

type GameSummary = { id: bigint; status: number; vsBot: boolean; winner: number; me: number; myTurn: boolean };

const urlId = (key: "game" | "audit" | "watch") => {
  const g = new URLSearchParams(location.search).get(key);
  return g && /^\d+$/.test(g) ? BigInt(g) : null;
};
const urlGame = () => urlId("game");
/** ?audit=ID opens the Proof of fair play page, ?watch=ID spectates a game. Neither needs a wallet. */
const initialScreen = (): Screen => {
  const audit = urlId("audit");
  if (audit !== null) return { name: "audit", id: audit };
  const watch = urlId("watch");
  if (watch !== null) return { name: "watch", id: watch };
  return { name: "lobby" };
};

export default function App() {
  // The connected browser wallet (MetaMask etc.) owns and funds the game wallet.
  const [main, setMain] = useState<JsonRpcSigner | null>(null);
  const [owner, setOwner] = useState("");
  const [session, setSession] = useState<Session | null>(null);
  const [mode, setPlayMode] = useState<PlayMode>("session");
  const [balance, setBalance] = useState<bigint | null>(null);
  const [walletOpen, setWalletOpen] = useState(false);
  const [walletBusy, setWalletBusy] = useState<string | null>(null);

  // Whoever actually plays: the game wallet (no pop-ups) or the main wallet (a pop-up per move).
  const signer = mode === "session" ? (session?.signer ?? null) : main;
  const account = mode === "session" ? (session?.address ?? "") : owner;
  const contract = useMemo(() => (signer ? gameContract(signer) : null), [signer]);
  const needsFunds = mode === "session" && balance !== null && balance < MIN_BALANCE;
  const [screen, setScreen] = useState<Screen>(initialScreen);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [games, setGames] = useState<GameSummary[]>([]);
  const [joinInput, setJoinInput] = useState("");
  const [watchInput, setWatchInput] = useState("");
  const [fheReady, setFheReady] = useState(false);
  const [connecting, setConnecting] = useState(false);

  const connect = async () => {
    setError(null);
    setConnecting(true);
    try {
      const s = await connectWallet();
      const addr = await s.getAddress();
      setMain(s);
      setOwner(addr);
      setSession(loadSession(addr));
      setPlayMode(loadMode(addr));
      getFhe()
        .then(() => setFheReady(true))
        .catch((e) => setError(`FHE init failed: ${errorMessage(e)}`));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setConnecting(false);
    }
  };

  const refreshBalance = useCallback(async () => {
    if (!session) return;
    setBalance(await balanceOf(session.address));
  }, [session]);

  useEffect(() => {
    if (!session) return;
    refreshBalance().catch(() => {});
    const t = setInterval(() => refreshBalance().catch(() => {}), 12000);
    return () => clearInterval(t);
  }, [session, refreshBalance]);

  const walletAction = async (label: string, fn: () => Promise<void>) => {
    setError(null);
    setWalletBusy(label);
    try {
      await fn();
      await refreshBalance();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setWalletBusy(null);
    }
  };
  const fund = (amount: string) =>
    main && session && walletAction("Confirm the top-up in your wallet…", () => topUp(main, session.address, amount));
  const withdraw = () => session && walletAction("Withdrawing to your wallet…", () => withdrawAll(session, owner));
  const switchMode = (m: PlayMode, stay = false) => {
    saveMode(owner, m);
    setPlayMode(m);
    if (!stay) go({ name: "lobby" });
  };
  // A game started with the other wallet: offer to switch to it instead of "not a player".
  const otherSeat =
    mode === "session"
      ? { address: owner, label: "your main wallet", onSwitch: () => switchMode("main", true) }
      : session && { address: session.address, label: "your game wallet", onSwitch: () => switchMode("session", true) };

  useEffect(() => {
    if (!window.ethereum) return;
    const reload = () => location.reload();
    // Switching the wallet to the other supported network moves the app along with it.
    const chainChanged = (hex: string) => {
      const next = Object.values(NETWORKS).find((n) => n.chainId === BigInt(hex));
      if (next && next.key !== NET.key) switchNetwork(next.key);
      else reload();
    };
    window.ethereum.on?.("accountsChanged", reload);
    window.ethereum.on?.("chainChanged", chainChanged);
    return () => {
      window.ethereum.removeListener?.("accountsChanged", reload);
      window.ethereum.removeListener?.("chainChanged", chainChanged);
    };
  }, []);

  const go = useCallback((s: Screen) => {
    setScreen(s);
    const url = s.name === "lobby" || s.name === "place" ? location.pathname : `?${s.name}=${s.id}${netParam()}`;
    history.replaceState(null, "", url);
    window.scrollTo({ top: 0 });
  }, []);

  // Deep link: ?game=ID → open, or join if it's waiting for an opponent
  useEffect(() => {
    const id = urlGame();
    if (!contract || id === null) return;
    (async () => {
      const g = await contract.getGame(id);
      const p0 = await contract.getPlayer(id, 0);
      if (Number(g.status) === STATUS.Waiting && p0.addr.toLowerCase() !== account.toLowerCase()) {
        setScreen({ name: "place", vsBot: false, joinId: id });
      } else if (Number(g.status) !== STATUS.None) {
        setScreen({ name: "game", id });
      }
    })().catch(() => {});
  }, [contract, account]);

  const loadGames = useCallback(async () => {
    if (!contract || !account) return;
    const ids: bigint[] = [...(await contract.gamesOf(account))].reverse().slice(0, 10);
    const list = await Promise.all(
      ids.map(async (id) => {
        const [g, p0] = await Promise.all([contract.getGame(id), contract.getPlayer(id, 0)]);
        const me = p0.addr.toLowerCase() === account.toLowerCase() ? 0 : 1;
        return {
          id,
          status: Number(g.status),
          vsBot: g.vsBot,
          winner: Number(g.winner),
          me,
          myTurn: Number(g.status) === STATUS.Active && Number(g.turn) === me,
        };
      }),
    );
    setGames(list);
  }, [contract, account]);

  useEffect(() => {
    if (screen.name === "lobby") loadGames().catch(() => {});
  }, [screen, loadGames]);

  const deployFleet = async (bases: number[], decoy: number) => {
    if (!contract || screen.name !== "place") return;
    setError(null);
    try {
      setBusy("Encrypting fleet in your browser…");
      const enc = await encryptCells(account, [...bases, decoy]);
      setBusy("Confirm in your wallet…");
      const [b0, b1, b2, d] = enc.handles;
      const tx =
        screen.joinId !== undefined
          ? await contract.joinGame(screen.joinId, b0, b1, b2, d, enc.proof)
          : await contract.createGame(screen.vsBot, b0, b1, b2, d, enc.proof);
      setBusy("Deploying fleet onchain…");
      const receipt = await tx.wait();
      let id = screen.joinId;
      if (id === undefined) {
        for (const l of receipt.logs) {
          const ev = contract.interface.parseLog(l);
          if (ev?.name === "GameCreated") id = ev.args.gameId;
        }
      }
      go({ name: "game", id: id! });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const kind =
    screen.name === "audit" ? "audit" : screen.name === "watch" ? "watch" : !owner ? "intro" : screen.name === "game" && contract && signer ? "game" : screen.name === "place" ? "place" : "lobby";

  return (
    <>
      <Stage />
      <div className={`app screen-${kind}`}>
        <header className="topbar">
          <button className="brand" onClick={() => go({ name: "lobby" })}>
            <LogoMark />
            <Wordmark />
          </button>
          <div className="topbar-right">
            <NetworkMenu />
            {owner ? (
              <WalletChip
                mode={mode}
                address={account}
                balance={balance}
                low={needsFunds}
                fheReady={fheReady}
                open={walletOpen}
                onClick={() => setWalletOpen((o) => !o)}
              />
            ) : (
              <button className="btn btn-primary btn-sm" onClick={connect} disabled={connecting}>
                {connecting ? "Connecting…" : "Connect wallet"}
              </button>
            )}
          </div>
        </header>

        {walletOpen && session && (
          <WalletPanel
            owner={owner}
            session={session}
            mode={mode}
            balance={balance}
            busy={walletBusy}
            onTopUp={fund}
            onWithdraw={withdraw}
            onMode={(m) => switchMode(m)}
            onClose={() => setWalletOpen(false)}
          />
        )}
        {needsFunds && kind !== "lobby" && kind !== "intro" && <LowFundsBanner onOpen={() => setWalletOpen(true)} />}

        {error && <Notice message={error} placement="top" onClose={() => setError(null)} />}
        {!CONTRACT_ADDRESS && (
          <Notice kind="error" label="Not configured" body="No contract address. Deploy the contract, then run npm run sync." placement="top" />
        )}

        {kind === "intro" && (
          <>
            <AttractStage />
            <Intro onConnect={connect} connecting={connecting} />
          </>
        )}
        {kind === "lobby" && (
          <>
            <AttractStage />
            <main className="page">
              <section className="hero">
                <div className="eyebrow">
                  <span className="pulse-dot" /> Command deck
                </div>
                <h1 className="hero-title hero-title-sm">
                  Choose your <em>engagement</em>
                </h1>
                {needsFunds && session && (
                  <FundCard address={session.address} busy={walletBusy} onTopUp={fund} onUseMain={() => switchMode("main")} />
                )}
                <div className={`mode-cards ${needsFunds ? "mode-cards-locked" : ""}`}>
                  <button className="mode-card" onClick={() => go({ name: "place", vsBot: true })}>
                    <span className="mode-icon">
                      <IconBot size={26} />
                    </span>
                    <span className="mode-body">
                      <b>Play vs Bot</b>
                      <span>Its fleet and its aim come from onchain FHE randomness. Nobody, not even the deployer, knows where it hides or where it shoots next.</span>
                    </span>
                    <span className="mode-go">→</span>
                  </button>
                  <button className="mode-card" onClick={() => go({ name: "place", vsBot: false })}>
                    <span className="mode-icon mode-icon-red">
                      <IconSwords size={26} />
                    </span>
                    <span className="mode-body">
                      <b>Create a duel</b>
                      <span>Hide your fleet, then send the invite link to a friend.</span>
                    </span>
                    <span className="mode-go">→</span>
                  </button>
                  <div className="mode-card mode-card-join">
                    <span className="mode-icon mode-icon-amber">
                      <IconLink size={26} />
                    </span>
                    <span className="mode-body">
                      <b>Join a duel</b>
                      <span className="join-row">
                        <input
                          placeholder="Game ID"
                          value={joinInput}
                          onChange={(e) => setJoinInput(e.target.value.replace(/\D/g, ""))}
                          onKeyDown={(e) => e.key === "Enter" && joinInput && go({ name: "place", vsBot: false, joinId: BigInt(joinInput) })}
                        />
                        <button className="btn btn-ghost btn-sm" disabled={!joinInput} onClick={() => go({ name: "place", vsBot: false, joinId: BigInt(joinInput) })}>
                          Join
                        </button>
                      </span>
                    </span>
                  </div>
                </div>
                <div className="mode-cards">
                  <div className="mode-card mode-card-join mode-card-watch">
                    <span className="mode-icon mode-icon-watch">
                      <IconEye size={26} />
                    </span>
                    <span className="mode-body">
                      <b>Watch a game</b>
                      <span>Follow any match live. You see every shot, never a hidden fleet.</span>
                      <span className="join-row">
                        <input
                          placeholder="Game ID"
                          value={watchInput}
                          onChange={(e) => setWatchInput(e.target.value.replace(/\D/g, ""))}
                          onKeyDown={(e) => e.key === "Enter" && watchInput && go({ name: "watch", id: BigInt(watchInput) })}
                        />
                        <button className="btn btn-ghost btn-sm" disabled={!watchInput} onClick={() => go({ name: "watch", id: BigInt(watchInput) })}>
                          Watch
                        </button>
                      </span>
                    </span>
                  </div>
                </div>

                <div className="panel games-panel">
                  <div className="panel-head">
                    <h3>Your games</h3>
                    <span className="dim">{games.length ? `${games.length} recent` : ""}</span>
                  </div>
                  {games.length === 0 && <div className="empty">No games yet. Your first battle is one click away.</div>}
                  {games.map((g) => {
                    const tag =
                      g.status === STATUS.Waiting
                        ? { t: "Waiting for opponent", c: "" }
                        : g.status === STATUS.Active
                          ? g.myTurn
                            ? { t: "Your turn", c: "go" }
                            : { t: "Opponent's turn", c: "" }
                          : g.winner === 2
                            ? { t: "Draw", c: "" }
                            : g.winner === g.me
                              ? { t: "Victory", c: "win" }
                              : { t: "Defeat", c: "loss" };
                    return (
                      <div key={g.id.toString()} className="game-row-wrap">
                      <button className="game-row" onClick={() => go({ name: "game", id: g.id })}>
                        <span className="game-row-id">#{g.id.toString()}</span>
                        <span className="game-row-kind">
                          {g.vsBot ? <IconBot size={16} /> : <IconSwords size={16} />}
                          {g.vsBot ? "vs Bot" : "Duel"}
                        </span>
                        <span className={`tag tag-${tag.c}`}>
                          {tag.c === "win" && <IconTrophy size={13} />}
                          {tag.t}
                        </span>
                      </button>
                      {g.status === STATUS.Finished && (
                        <button className="game-row-proof" title="Proof of fair play" onClick={() => go({ name: "audit", id: g.id })}>
                          <IconShield size={15} /> Proof
                        </button>
                      )}
                      </div>
                    );
                  })}
                </div>
              </section>
              <Rules />
              <Footer />
            </main>
          </>
        )}
        {kind === "place" && screen.name === "place" && (
          <Placement
            heading={screen.joinId !== undefined ? `Join duel #${screen.joinId}` : screen.vsBot ? "New game vs Bot" : "New duel"}
            busy={busy}
            onConfirm={deployFleet}
            onCancel={() => go({ name: "lobby" })}
          />
        )}
        {kind === "game" && screen.name === "game" && contract && signer && (
          <GameView
            key={screen.id.toString()}
            contract={contract}
            signer={signer}
            account={account}
            otherSeat={otherSeat || undefined}
            id={screen.id}
            onExit={() => go({ name: "lobby" })}
            onAudit={() => go({ name: "audit", id: screen.id })}
            onWatch={() => go({ name: "watch", id: screen.id })}
          />
        )}
        {kind === "watch" && screen.name === "watch" && (
          <SpectatorView
            key={screen.id.toString()}
            id={screen.id}
            onExit={() => go({ name: "lobby" })}
            onAudit={() => go({ name: "audit", id: screen.id })}
          />
        )}
        {kind === "audit" && screen.name === "audit" && (
          <AuditPage
            key={screen.id.toString()}
            id={screen.id}
            onBack={() => go({ name: "lobby" })}
            onOpen={contract ? () => go({ name: "game", id: screen.id }) : undefined}
            onAudit={(id) => go({ name: "audit", id })}
            onWatch={() => go({ name: "watch", id: screen.id })}
          />
        )}
      </div>
    </>
  );
}

function AttractStage() {
  const { w, wide } = useViewport();
  const left = wide ? Math.min(680, w * 0.48) : 0;
  return (
    <scene.In>
      <AttractScene />
      <OceanGlows value={[ATTRACT_GLOW]} />
      <CameraRig focus={[0, 0, 0]} extent={wide ? [9, 9] : [8, 13]} pad={{ top: TOPBAR_H, left }} elevation={wide ? 0.62 : 0.8} orbit parallax />
    </scene.In>
  );
}

function Intro({ onConnect, connecting }: { onConnect: () => void; connecting: boolean }) {
  return (
    <main className="page">
      <section className="hero">
        <div className="eyebrow">
          <span className="pulse-dot" /> Live on {NET.short} · Zama Protocol
        </div>
        <h1 className="hero-title">
          Hide.
          <br />
          Listen.
          <br />
          <em>Strike.</em>
        </h1>
        <p className="hero-sub">
          A turn-based duel of hidden fleets. Your positions, sonar readings and escapes stay <b>encrypted onchain</b> with fully homomorphic
          encryption. The smart contract referees every shot without ever seeing the board.
        </p>
        <div className="hero-cta">
          <button className="btn btn-primary btn-xl" onClick={onConnect} disabled={connecting}>
            {connecting ? "Connecting…" : "Connect wallet to play"}
          </button>
          <a className="btn btn-ghost btn-xl" href="#rules">
            <IconPlay size={16} /> Watch how to play
          </a>
        </div>
        <div className="hero-facts">
          <div>
            <b>6×6</b>
            <span>encrypted waters</span>
          </div>
          <div>
            <b>3 + 1</b>
            <span>bases and a decoy</span>
          </div>
          <div>
            <b>0</b>
            <span>positions the contract ever sees</span>
          </div>
        </div>
      </section>
      <Rules />
      <Footer />
    </main>
  );
}

const RULES = [
  { glyph: <GlyphSetup />, title: "Setup", text: "Hide 3 bases and 1 decoy on your 6×6 waters. Positions are encrypted in your browser before they leave it." },
  { glyph: <GlyphEnergy />, title: "Energy", text: "Gain +2 energy per turn, up to 5. Spend it on any mix of actions, or bank it for a big combo turn." },
  { glyph: <GlyphSonar />, title: "Sonar", cost: "1", text: "Is there a signal in a 3×3 area? The enemy sees where you pinged, but only you learn the answer." },
  { glyph: <GlyphTorpedo />, title: "Torpedo", cost: "2", text: "Strike one cell. Hit, miss or decoy is decrypted publicly by the Zama KMS and verified onchain." },
  { glyph: <GlyphDive />, title: "Dive", cost: "2", note: "2 per game", text: "Secretly move one of your bases. The enemy learns that you moved, never where." },
  { glyph: <GlyphVictory />, title: "Victory", text: "Sink all 3 enemy bases. After 30 rounds, fewer losses wins. Both fleets are revealed at the end." },
];

function Rules() {
  return (
    <section className="rules" id="rules">
      <div className="section-head">
        <div className="eyebrow">Field manual</div>
        <h2>How to play</h2>
      </div>
      <TutorialVideo />
      <div className="rules-grid">
        {RULES.map((r, i) => (
          <div className="rule-card" key={r.title}>
            <div className="rule-top">
              <span className="rule-glyph">{r.glyph}</span>
              <span className="rule-index">{String(i + 1).padStart(2, "0")}</span>
            </div>
            <div className="rule-title">
              <b>{r.title}</b>
              {r.cost && (
                <span className="rule-cost">
                  {r.cost}
                  <IconBolt size={11} />
                </span>
              )}
              {r.note && <span className="rule-note">{r.note}</span>}
            </div>
            <p>{r.text}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

/** The one-minute tutorial (rendered with Remotion, see /tutorial). Loads only when played. */
function TutorialVideo() {
  const ref = useRef<HTMLVideoElement>(null);
  const [started, setStarted] = useState(false);
  return (
    <div className="tutorial">
      <div className={`tutorial-frame ${started ? "is-started" : ""}`}>
        <video
          ref={ref}
          src="/tutorial/how-to-play.mp4"
          poster="/tutorial/poster.jpg"
          preload="none"
          playsInline
          controls={started}
          onPlay={() => setStarted(true)}
          aria-label="How to play Radar Duel, one-minute tutorial"
        />
        {!started && (
          <button className="tutorial-play" onClick={() => ref.current?.play()}>
            <span className="tutorial-play-icon">
              <IconPlay size={26} />
            </span>
            <span className="tutorial-play-text">
              <b>Watch the tutorial</b>
              <small>Setup · Sonar · Torpedo · Dive · 0:56</small>
            </span>
          </button>
        )}
      </div>
    </div>
  );
}

function Footer() {
  return (
    <footer className="footer">
      Contract{" "}
      <a href={`${EXPLORER}/address/${CONTRACT_ADDRESS}`} target="_blank" rel="noreferrer">
        {CONTRACT_ADDRESS ? `${CONTRACT_ADDRESS.slice(0, 8)}…${CONTRACT_ADDRESS.slice(-4)}` : "—"}
      </a>{" "}
      on {NET.name} · Built with the Zama Protocol
    </footer>
  );
}
