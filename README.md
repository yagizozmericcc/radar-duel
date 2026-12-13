# Radar Duel: encrypted naval strategy

**Hide. Listen. Strike.** Radar Duel is a turn-based naval duel. Two commanders each hide a fleet, then spend a small energy budget on sonar, torpedoes and silent dives. The smart contract referees every move, yet it never sees either board. Fleet positions, sonar answers and dive destinations stay encrypted onchain with the **Zama Protocol (FHEVM)**.

Built for the **Zama Developer Program, Season 5: Confidential Gaming**.

| | |
|---|---|
| **Play** | https://radar-duel.yeo-studio.workers.dev |
| **Docs** | https://radar-duel-docs.yeo-studio.workers.dev (screenshots, diagrams, roadmap) |
| **Video (3 min)** | _TODO: video URL_ |
| **Networks** | **Ethereum Sepolia** (primary), plus **Polygon Amoy** as a fast lane with ~1 s blocks. Switch in the top bar. |
| **Contract (Sepolia)** | `RadarDuel` at [`0xBAbd53156F1F7Aa38495F10354703f9501dcf31F`](https://sepolia.etherscan.io/address/0xBAbd53156F1F7Aa38495F10354703f9501dcf31F) |
| **Contract (Amoy)** | `RadarDuel` at [`0x6db1131C8d833CA0F167f7B8DBd24a93cA22Abf7`](https://amoy.polygonscan.com/address/0x6db1131C8d833CA0F167f7B8DBd24a93cA22Abf7) |
| **Spectate** | `https://radar-duel.yeo-studio.workers.dev/?watch=<game id>` follows any game live, no wallet needed (add `&net=amoy` for Amoy games) |
| **Proof of fair play** | `https://radar-duel.yeo-studio.workers.dev/?audit=<game id>` re-checks any game in the browser, no wallet needed |
| **Modes** | vs an onchain bot (one wallet is enough), or a 1v1 duel with a friend through an invite link |

---

## Try it in two minutes

1. Open the demo and connect a wallet on **Sepolia**. About 0.05 Sepolia ETH is plenty.
2. Load the **game wallet** with one confirmation (0.03 ETH is the default). After that, moves sign instantly with no wallet pop-ups. See [Instant moves](#instant-moves-one-confirmation-then-zero-pop-ups).
3. Pick **Play vs Bot**, hide 3 bases and 1 decoy (or press *Random*), and deploy.
4. Ping with **Sonar**, fire **Torpedoes**, **Dive** to escape, then **End turn**. The bot fires back immediately.
5. When the game ends, press **Verify fair play**. Both fleets are decrypted publicly, and the [Proof of fair play](#proof-of-fair-play-page) page replays every torpedo against them.

You can also skip the game wallet: *Wallet → Main wallet* signs every move in your own wallet.

Want it faster? Click the **Zama FHE · Sepolia** chip in the top bar and pick **Polygon Amoy**. Same game, same Zama FHE, blocks every ~1 s instead of ~12 s. You need test POL ([faucet](https://faucet.polygon.technology)); see [Two networks](#two-networks-sepolia-and-polygon-amoy).

---

## Why this game needs FHE

| Secret | Who can read it | What breaks if it is public |
|---|---|---|
| Base and decoy positions | Only their owner (user decryption) | Every torpedo hits, and the game ends in 3 turns |
| Sonar answer ("any signal in this 3×3 area?") | **Only the player who pinged** | The opponent learns what you know and dives away |
| Dive destination | Only the owner | Escaping is pointless if everyone sees where you went |
| Bot fleet | Nobody, not even the deployer (onchain FHE randomness) | The player reads the bot's board from storage |
| Bot's aim | Nobody, until the torpedo has landed | The player predicts the next shot and dives out of the way |

Commit-reveal cannot express this game. A contract cannot answer a sonar query on a committed board without opening it, and it cannot move a committed base without revealing the commitment. With FHE the contract computes on hidden state and reveals exactly one bit per action, and only to the player who is allowed to see it.

**Public on purpose:** where you pinged (not the answer), torpedo results (hit, miss or decoy), the fact that you dived (not where), and energy.

## Rules

- **Setup:** Hide **3 bases** and **1 decoy** on your 6×6 waters. Positions are encrypted in your browser before they are sent.
- **Energy:** You gain **+2** every turn, up to **5**. Spend it on any mix of actions, or save it for a combo.
- **Sonar (1 energy):** Asks "is there a signal (a base or the decoy) in this 3×3 area?". The opponent sees where you pinged. Only you can decrypt the answer.
- **Torpedo (2 energy):** Strikes one cell. The Zama KMS decrypts the result (hit, miss or decoy) publicly, and the contract verifies it onchain.
- **Dive (2 energy, 2 per game):** Secretly moves one of your bases. An invalid dive silently does nothing, so its outcome leaks nothing.
- **Victory:** Destroy all 3 enemy bases. After 30 rounds, whoever lost fewer bases wins.
- **Timeout (duels):** If your opponent is idle for 5 minutes, you can claim the win.

**Strategy.** Your opponent sees *where* you scan. If you ping the same area twice, they know you found something and may dive away. The decoy answers sonar like a real base, so place it to waste their torpedoes. A saved-up *Sonar + Torpedo + Torpedo* turn is strong, but every turn you wait gives the enemy time to find you.

## Fairness: every result can be verified

- **Bot fleet from onchain FHE randomness.** `FHE.randEuint16()` places three distinct cells and a decoy. The draws are 16-bit before the modulo, so no cell is favoured by more than 0.06%. They stay encrypted for the whole game, so nobody can know them, including the deployer.
- **The bot's aim is encrypted randomness too.** Each bot torpedo picks a uniformly random cell it has not struck yet, *inside FHE* (`_randomUnstruck`). The target is never public before the shot lands: `TorpedoFired` carries `255` (sealed), and the cell is decrypted by the KMS together with the result and checked in `resolveStrike`. A block-hash seed would let a player, or a validator, simulate `endTurn` and dive away from the next shot; encrypted randomness rules that out.
  The pick costs one encrypted comparison per *struck* cell, not one per open cell: with open cells o₀ < o₁ < … and struck cells s₀ < s₁ < …, the r-th open cell is `r + #{j : sⱼ − j ≤ r}`. The bot's first shot costs 1.2M HCU, and its 30th about 5M (limit 20M).
- **The bot cannot cheat.** It has no access to your encrypted board, and it uses no sonar.
- **Torpedo results are KMS-signed.** Each strike result goes through `FHE.makePubliclyDecryptable`. Then `resolveStrike` checks the Zama KMS signatures with `FHE.checkSignatures` before applying the result, so a forged result reverts. Anyone can submit the proof, and after 45 seconds either player can settle a pending strike, so a game cannot get stuck.
- **Cheating your own fleet only hurts you.** Out-of-grid indices are masked away, and duplicate indices merge into one base. Either way the cheater starts with *fewer* bases, so the contract needs no extra validation.
- **Full audit at the end.** When a game finishes, both fleets (initial and final positions) become publicly decryptable. *Inspect boards* shows them in the 3D view, with ghost markers where a base started and then dove away.

### Proof of fair play page

`?audit=<game id>` opens a report anyone can check, with or without a wallet (`frontend/src/audit.ts`, `AuditPage.tsx`). It reads the game and its event log from Sepolia, asks the Zama KMS to decrypt the revealed fleets, then replays the game in the browser:

| Check | How |
|---|---|
| Every torpedo result is KMS-signed | `StrikeResolved` is only emitted after `FHE.checkSignatures` accepted the KMS proof |
| Results match the revealed fleets | Each torpedo is replayed against the initial placement. The decoy and the "fleet destroyed" flag are always checked exactly. A hit after a silent dive is covered by the signature only, because the moved layout stays private by design |
| Fleets placed by the rules | 3 distinct on-grid bases and 1 decoy per side |
| Fleets only changed by hits and dives | Final fleet = initial − destroyed bases, or the same count after a dive |
| The right commander won | The last strike sank the loser's whole fleet |
| The bot aimed with encrypted randomness, never twice at one cell | Every bot `TorpedoFired` is sealed (`255`), and the revealed targets are all distinct |

Sonar answers are never revealed, not even in the report: that information belongs to the commander who pinged.

## Player experience

### Instant moves: one confirmation, then zero pop-ups

A typical turn against the bot used to need **5 wallet confirmations** (sonar, torpedo, settle strike, end turn, settle the bot's strike). Radar Duel now creates a **game wallet** in the browser (`frontend/src/session.ts`):

- The player funds it once from their main wallet. After that, every move signs instantly.
- Leftover ETH goes back to the main wallet with *Withdraw all*.
- The contract is unchanged. The game wallet is simply the player's address for that game. If a game was started with the other wallet, the UI offers *Switch & continue*.
- **Trade-off:** the game wallet's key lives in `localStorage`. That is fine for a testnet game, but it is not a custody solution. The panel says so, and *Main wallet* mode is always one click away.

### Spectator mode: watch without seeing

`?watch=<game id>` (or *Watch a game* in the lobby, or *Spectate* inside a game) follows a match live from any browser, with no wallet. Spectators see exactly what the chain makes public: whose turn it is, where each side pinged, every torpedo and its KMS-verified result, and that someone dived. They never see a fleet, a sonar answer or a dive destination, so they know *less* than either player and cannot help anyone cheat. When the game ends, both fleets appear on the boards and the [Proof of fair play](#proof-of-fair-play-page) report is one click away.

### Every move has a visible pipeline

On Sepolia a move takes a block (~12 s), plus FHE decryption; on Amoy the block is ~1 s, so decryption is most of the wait. The dock shows each move as **Send → Onchain → Decrypt** (for a torpedo, the last step is *KMS reveal*). The board stays locked until the result is in, because the next decision depends on it. If decryption takes more than 45 seconds, the player can choose to continue without the result.

### 3D, built for readability

- **Scene:** a persistent three.js / React Three Fiber scene: custom ocean and sky shaders, a radar sweep, ships, torpedo trails, explosions and sonar ping waves.
- **Colors:** sonar areas glow amber (*signal*), green (*clear*) or blue (*still decrypting*). Enemy pings on your own waters glow red.
- **Hover card:** hovering any cell explains it, for example *B2 · Miss · Signal in area (sonar R1, 3×3 around B1)*.
- **Battle log:** grouped by round, with per-event cards.

## Two networks: Sepolia and Polygon Amoy

Zama's FHEVM testnet runs on two host chains that share one relayer, one KMS and one gateway: Ethereum Sepolia and Polygon Amoy. Radar Duel is deployed on both. **Sepolia is the primary network.** Amoy is there because the game is turn-based and every move waits for a block: with ~1 s blocks, a move confirms about ten times sooner.

- **One contract, two chains.** `RadarDuelConfig` picks Zama's host contracts by `block.chainid`: the library's Ethereum config on Sepolia, and the Amoy addresses published in fhevm-solidity 0.13 on chain 80002. The game logic is identical.
- **Switching.** The top-bar chip opens a network menu. The choice is kept per browser, links carry it (`?watch=3&net=amoy`), and moving the wallet to the other chain moves the app along with it. Missing chains are added to the wallet automatically.
- **Per-network settings** live in `frontend/src/network.ts`: contract, RPC, explorer, relayer config, currency (ETH / POL), polling speed, game-wallet thresholds and fee policy. Polygon rejects priority fees below 25 gwei, so Amoy uses that floor instead of Sepolia's 0.2 gwei.

Measured on Amoy, through the game's own browser code (game wallet, encryption, fee policy):

| Step | Sepolia | Amoy |
|---|---|---|
| Transaction sent → mined | ~12 s or more (one block) | **1–2.7 s** |
| End turn, bot fires back (mined) | ~12 s or more | **2.0 s** |
| KMS public decryption of a strike | 4–7 s | 4.5–6.7 s (same KMS) |
| Gas: create vs bot / end turn / settle strike | 3.42M / 1.95M / 0.39M | 1.75M / 0.75M / 0.47M |

On Amoy gas costs ~60 gwei (30 gwei base fee + ~30 gwei tip), so a turn costs about 0.1–0.15 POL and a full game about 1–1.5 POL.

## Architecture

```
contracts/                        Hardhat + @fhevm/solidity 0.11
  contracts/RadarDuel.sol         game logic; each board is a 36-bit mask in a euint64
  test/RadarDuel.ts               11 tests: full PvP game, full bot game, encrypted bot aim, dives, HCU limits
  tasks/RadarDuel.ts              radar:smoke, a live end-to-end game on Sepolia via the relayer
  scripts/deploy-amoy.cjs         deploys to Polygon Amoy (the FHEVM Hardhat plugin only targets Sepolia)
frontend/                         Vite + React 18 + ethers v6 + @zama-fhe/relayer-sdk
  src/network.ts                  Sepolia / Amoy settings and switching
  src/chain.ts                    contract, FHE encrypt/decrypt, gas and fee handling
  src/session.ts                  game wallet: create, fund, withdraw, serialized nonces
  src/useGame.ts                  polling, user decryption, strike settlement, battle log
  src/GameView.tsx                HUD, move pipeline, hover card, game over and audit view
  src/audit.ts, AuditPage.tsx     Proof of fair play: replays any game against the revealed fleets
  src/SpectatorView.tsx           spectator mode: live read-only view of any game
  src/three/                      3D scene: ocean, boards, ships, effects, camera rig
docs-site/                        Docusaurus documentation with screenshots and diagrams (npm start)
tutorial/                         Remotion project for the 56 s how-to-play video on the home screen
                                  (npm run build renders it into frontend/public/tutorial/)
```

### Encryption flow

1. **Encrypt in the browser.** Fleet and dive cells are encrypted with `createEncryptedInput().add8()`.
2. **Private reads.** Your fleet and your sonar answers are decrypted with **user decryption** (EIP-712, authorized once per week). The contract calls `FHE.allow` only for the owner.
3. **Public, verified reads.** For torpedo results, the client runs `publicDecrypt`, then calls `resolveStrike(cleartexts, proof)`, which verifies the proof onchain.

### Cost per action

The HCU figures come from the test suite (per-transaction limit: 20M HCU). The gas figures were measured on Sepolia.

| Action | FHE work | HCU | Gas |
|---|---|---|---|
| Create vs bot (your fleet + random bot fleet) | 4 inputs, 4 random draws, shifts/ors | 6.8M | ~3.42M |
| Sonar | or, and, ne | 0.15M | ~0.62M |
| Torpedo | and, ne ×2, eq, 3 public decrypts | 0.39M | ~1.26M |
| Settle strike (`resolveStrike`) | KMS signature check | n/a | ~0.38M |
| End turn (bot fires back) | random draw, rank select over struck cells, shl, and ×2, not, eq, 4 public decrypts | 1.2M → ~5M | ~1.95M early game |
| Settle the bot's strike | KMS signature check over 4 values (incl. the target cell) | n/a | ~0.39M |
| Dive | 2 inputs, shl ×2, and/xor/or, select | 0.94M | ~0.81M |

A full turn against the bot uses about 4–6M gas, roughly 0.001 ETH at the client's fee floor. The bot's turn gets more expensive as it strikes more cells, up to an estimated 4.5M gas late in a long game.

### Running reliably on Sepolia

Live testing turned up issues that a local mock never shows. The client handles them as follows:

- **Gas padding.** Gas for FHE calls varies a little from block to block, and exact estimates sometimes ran out of gas. Every transaction gets the estimate **+30%**. Unused gas is refunded.
- **Fee floor.** Sepolia often suggests a priority fee of a few wei. The client pays at least **0.2 gwei** so moves land in the next block.
- **Faster polling.** Receipts are polled every 1 s instead of ethers' default 4 s, and game state every 2 s.
- **ACL propagation.** A permission granted onchain (`FHE.allow`, `makePubliclyDecryptable`) reaches Zama's gateway a few seconds later. In that window decryption is retried quietly, and the player sees an error only if it persists past 60 s.
- **One settlement per strike.** A browser-wide lock means two tabs or a remount never submit the same `resolveStrike` twice.

## How this maps to the judging criteria

| Criterion | Where to look |
|---|---|
| Gameplay and UX | [Rules](#rules), [Instant moves](#instant-moves-one-confirmation-then-zero-pop-ups), [move pipeline](#every-move-has-a-visible-pipeline), [3D](#3d-built-for-readability) |
| Confidentiality design | [Why this game needs FHE](#why-this-game-needs-fhe), [Encryption flow](#encryption-flow) |
| Fairness | [Fairness](#fairness-every-result-can-be-verified): FHE-random bot fleet *and* aim, KMS-verified strikes, and a [Proof of fair play](#proof-of-fair-play-page) page that replays any game |
| Functionality on Sepolia | Live contract above, `radar:smoke` task, [Running reliably on Sepolia](#running-reliably-on-sepolia); also live on [Polygon Amoy](#two-networks-sepolia-and-polygon-amoy) |
| Code quality | 11 contract tests (`npx hardhat test`), typed frontend (`tsc -b`), comments where a decision is not obvious |

## Run it locally

### Contracts

```bash
cd contracts
npm install
npx hardhat test                       # mock FHEVM: 11 passing

npx hardhat vars set MNEMONIC          # a funded Sepolia account
npx hardhat vars set SEPOLIA_RPC_URL   # optional; defaults to a public RPC
npm run deploy:sepolia
npx hardhat --network sepolia radar:smoke --turns 3   # live end-to-end game

npx hardhat vars set PRIVATE_KEY       # a funded Amoy account (test POL)
npm run deploy:amoy -- --deploy        # writes deployments/amoy/RadarDuel.json
```

### Frontend

```bash
cd frontend
npm install
npm run dev      # syncs the ABI, the Sepolia and Amoy addresses and the relayer SDK bundle, then starts Vite
```

Open http://localhost:5173 and connect a wallet (Sepolia by default; `?net=amoy` for Amoy). Optional environment variables:

| Variable | Default |
|---|---|
| `VITE_CONTRACT_ADDRESS` | the Sepolia address in `src/deployment.json` |
| `VITE_SEPOLIA_RPC_URL` | `https://ethereum-sepolia-rpc.publicnode.com` (used by the game wallet and spectators) |
| `VITE_AMOY_CONTRACT_ADDRESS` | the Amoy address in `src/deployment.json` |
| `VITE_AMOY_RPC_URL` | `https://polygon-amoy-bor-rpc.publicnode.com` |

`npm run build` produces a static site in `frontend/dist`. The live demo runs on Cloudflare Workers static assets (`frontend/wrangler.jsonc`), and `npm run deploy` builds and deploys it.

## Known limitations

- **Game wallet key in `localStorage`.** Acceptable on testnet, but a production version would use a smart account with session keys.
- **Relayer SDK.** The frontend uses `@zama-fhe/relayer-sdk` 0.4. Zama has announced that the new Zama SDK replaces it, and migrating is the next infrastructure step.
- **Simple bot.** It fires at an encrypted-random cell it has not struck yet. It uses no sonar and never dives, so it can only use public information.
- **Dive-dependent hits.** After a silent dive the exact layout at that moment stays private, so the fair-play report checks those hits through the KMS signature, the decoy and the fleet count, not cell by cell.

## License

BSD-3-Clause-Clear
