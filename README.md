# Radar Duel: encrypted naval strategy

**Hide. Listen. Strike.** Radar Duel is a turn-based naval duel. Two commanders each hide a fleet, then spend a small energy budget on sonar, torpedoes and silent dives. The smart contract referees every move, yet it never sees either board. Fleet positions, sonar answers and dive destinations stay encrypted onchain with the **Zama Protocol (FHEVM)**.

Built for the **Zama Developer Program, Season 5: Confidential Gaming**.

| | |
|---|---|
| **Play** | https://radar-duel.yeo-studio.workers.dev |
| **Video (3 min)** | _TODO: video URL_ |
| **Network** | Ethereum Sepolia |
| **Contract** | `RadarDuel` at [`0x7Cb9110a2c54E56ef41F780448047030AEF4c9aF`](https://sepolia.etherscan.io/address/0x7Cb9110a2c54E56ef41F780448047030AEF4c9aF) |
| **Modes** | vs an onchain bot (one wallet is enough), or a 1v1 duel with a friend through an invite link |

---

## Try it in two minutes

1. Open the demo and connect a wallet on **Sepolia**. About 0.05 Sepolia ETH is plenty.
2. Load the **game wallet** with one confirmation (0.03 ETH is the default). After that, moves sign instantly with no wallet pop-ups. See [Instant moves](#instant-moves-one-confirmation-then-zero-pop-ups).
3. Pick **Play vs Bot**, hide 3 bases and 1 decoy (or press *Random*), and deploy.
4. Ping with **Sonar**, fire **Torpedoes**, **Dive** to escape, then **End turn**. The bot fires back immediately.
5. When the game ends, press **Inspect boards**. Both fleets are decrypted publicly so you can check every result.

You can also skip the game wallet: *Wallet → Main wallet* signs every move in your own wallet.

---

## Why this game needs FHE

| Secret | Who can read it | What breaks if it is public |
|---|---|---|
| Base and decoy positions | Only their owner (user decryption) | Every torpedo hits, and the game ends in 3 turns |
| Sonar answer ("any signal in this 3×3 area?") | **Only the player who pinged** | The opponent learns what you know and dives away |
| Dive destination | Only the owner | Escaping is pointless if everyone sees where you went |
| Bot fleet | Nobody, not even the deployer (onchain FHE randomness) | The player reads the bot's board from storage |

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

- **Bot fleet from onchain FHE randomness.** `FHE.randEuint8()` places three distinct cells and a decoy. They stay encrypted for the whole game, so nobody can know them, including the deployer.
- **The bot cannot cheat.** It fires at a pseudo-random cell it has not struck yet (`_botTarget`), using only public data. It has no access to your encrypted board.
- **Torpedo results are KMS-signed.** Each strike result goes through `FHE.makePubliclyDecryptable`. Then `resolveStrike` checks the Zama KMS signatures with `FHE.checkSignatures` before applying the result, so a forged result reverts. Anyone can submit the proof, and after 45 seconds either player can settle a pending strike, so a game cannot get stuck.
- **Cheating your own fleet only hurts you.** Out-of-grid indices are masked away, and duplicate indices merge into one base. Either way the cheater starts with *fewer* bases, so the contract needs no extra validation.
- **Full audit at the end.** When a game finishes, both fleets (initial and final positions) become publicly decryptable. The *Inspect boards* view replays this: it shows ghost markers where a base started and then dove away. Every `StrikeResolved` event can be checked against the revealed boards.

## Player experience

### Instant moves: one confirmation, then zero pop-ups

A typical turn against the bot used to need **5 wallet confirmations** (sonar, torpedo, settle strike, end turn, settle the bot's strike). Radar Duel now creates a **game wallet** in the browser (`frontend/src/session.ts`):

- The player funds it once from their main wallet. After that, every move signs instantly.
- Leftover ETH goes back to the main wallet with *Withdraw all*.
- The contract is unchanged. The game wallet is simply the player's address for that game. If a game was started with the other wallet, the UI offers *Switch & continue*.
- **Trade-off:** the game wallet's key lives in `localStorage`. That is fine for a testnet game, but it is not a custody solution. The panel says so, and *Main wallet* mode is always one click away.

### Every move has a visible pipeline

On Sepolia a move takes a block (~12 s), plus FHE decryption. The dock shows each move as **Send → Onchain → Decrypt** (for a torpedo, the last step is *KMS reveal*). The board stays locked until the result is in, because the next decision depends on it. If decryption takes more than 45 seconds, the player can choose to continue without the result.

### 3D, built for readability

- **Scene:** a persistent three.js / React Three Fiber scene: custom ocean and sky shaders, a radar sweep, ships, torpedo trails, explosions and sonar ping waves.
- **Colors:** sonar areas glow amber (*signal*), green (*clear*) or blue (*still decrypting*). Enemy pings on your own waters glow red.
- **Hover card:** hovering any cell explains it, for example *B2 · Miss · Signal in area (sonar R1, 3×3 around B1)*.
- **Battle log:** grouped by round, with per-event cards.

## Architecture

```
contracts/                        Hardhat + @fhevm/solidity 0.11
  contracts/RadarDuel.sol         game logic; each board is a 36-bit mask in a euint64
  test/RadarDuel.ts               10 tests: full PvP game, full bot game, dives, HCU limits
  tasks/RadarDuel.ts              radar:smoke, a live end-to-end game on Sepolia via the relayer
frontend/                         Vite + React 18 + ethers v6 + @zama-fhe/relayer-sdk
  src/chain.ts                    contract, FHE encrypt/decrypt, gas and fee handling
  src/session.ts                  game wallet: create, fund, withdraw, serialized nonces
  src/useGame.ts                  polling, user decryption, strike settlement, battle log
  src/GameView.tsx                HUD, move pipeline, hover card, game over and audit view
  src/three/                      3D scene: ocean, boards, ships, effects, camera rig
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
| Create vs bot (your fleet + random bot fleet) | 4 inputs, 4 random draws, shifts/ors | 6.2M | ~3.4M |
| Sonar | or, and, ne | 0.15M | ~0.62M |
| Torpedo | and, ne ×2, eq, 3 public decrypts | 0.39M | ~1.26M |
| Settle strike (`resolveStrike`) | KMS signature check | n/a | ~0.38M |
| End turn (bot fires back) | same as torpedo | 0.39M | ~1.49M |
| Dive | 2 inputs, shl ×2, and/xor/or, select | 0.94M | n/a |

A full turn against the bot uses about 4M gas, roughly 0.0008 ETH at the client's fee floor.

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
| Fairness | [Fairness: every result can be verified](#fairness-every-result-can-be-verified): FHE-random bot fleet, KMS-verified strikes, full reveal at the end |
| Functionality on Sepolia | Live contract above, `radar:smoke` task, [Running reliably on Sepolia](#running-reliably-on-sepolia) |
| Code quality | 10 contract tests (`npx hardhat test`), typed frontend (`tsc -b`), comments where a decision is not obvious |

## Run it locally

### Contracts

```bash
cd contracts
npm install
npx hardhat test                       # mock FHEVM: 10 passing

npx hardhat vars set MNEMONIC          # a funded Sepolia account
npx hardhat vars set SEPOLIA_RPC_URL   # optional; defaults to a public RPC
npm run deploy:sepolia
npx hardhat --network sepolia radar:smoke --turns 3   # live end-to-end game
```

### Frontend

```bash
cd frontend
npm install
npm run dev      # syncs the ABI, the Sepolia address and the relayer SDK bundle, then starts Vite
```

Open http://localhost:5173 and connect a Sepolia wallet. Optional environment variables:

| Variable | Default |
|---|---|
| `VITE_CONTRACT_ADDRESS` | the address in `src/deployment.json` |
| `VITE_SEPOLIA_RPC_URL` | `https://ethereum-sepolia-rpc.publicnode.com` (used by the game wallet) |

`npm run build` produces a static site in `frontend/dist`. The live demo runs on Cloudflare Workers static assets (`frontend/wrangler.jsonc`), and `npm run deploy` builds and deploys it.

## Known limitations

- **Game wallet key in `localStorage`.** Acceptable on testnet, but a production version would use a smart account with session keys.
- **Relayer SDK.** The frontend uses `@zama-fhe/relayer-sdk` 0.4. Zama has announced that the new Zama SDK replaces it, and migrating is the next infrastructure step.
- **Simple bot.** It fires at a random cell it has not struck yet. It uses no sonar, by design, so it can only use public information.

## License

BSD-3-Clause-Clear
