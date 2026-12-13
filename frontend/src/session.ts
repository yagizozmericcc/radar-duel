import {
  NonceManager,
  Signer,
  TransactionRequest,
  TransactionResponse,
  Wallet,
  formatEther,
  parseEther,
} from "ethers";
import { prepareTx, readProvider } from "./chain";
import { NET } from "./network";

/**
 * Game wallet ("session wallet").
 *
 * A throwaway key generated in this browser plays the game on the user's behalf, so moves,
 * strike settlements and end-of-turn transactions sign instantly instead of opening a wallet
 * pop-up each time. The user's main wallet only funds it (one confirmation) and receives the
 * leftovers on withdraw. Testnet only: the key lives in localStorage. The same key is used on every
 * network (same address), each with its own balance.
 */

/** The game wallet reads and broadcasts through the public RPC (see readProvider). */
export const sessionProvider = readProvider;

/** Below this balance the game wallet is considered empty and asks for a top-up. */
export const MIN_BALANCE = NET.minBalance;
export const TOP_UPS = NET.topUps;

const keyFor = (owner: string) => `radar-duel:session:${owner.toLowerCase()}`;
const modeKey = (owner: string) => `radar-duel:mode:${owner.toLowerCase()}`;

export type PlayMode = "session" | "main";
export const loadMode = (owner: string): PlayMode => (localStorage.getItem(modeKey(owner)) === "main" ? "main" : "session");
export const saveMode = (owner: string, m: PlayMode) => localStorage.setItem(modeKey(owner), m);

/**
 * Sends transactions one at a time with locally tracked nonces, so a background strike
 * settlement and a move fired at the same moment cannot collide. If a send fails before it is
 * broadcast (for example the call would revert), the nonce counter is re-synced from the chain.
 */
class SessionSigner extends NonceManager {
  #queue: Promise<unknown> = Promise.resolve();

  override sendTransaction(tx: TransactionRequest): Promise<TransactionResponse> {
    const run = this.#queue.then(async () => super.sendTransaction(await prepareTx(this.provider!, await this.getAddress(), tx)));
    this.#queue = run.catch(() => this.reset());
    return run;
  }
}

export type Session = { signer: Signer; address: string };

export function loadSession(owner: string): Session {
  let pk = localStorage.getItem(keyFor(owner));
  if (!pk) {
    pk = Wallet.createRandom().privateKey;
    localStorage.setItem(keyFor(owner), pk);
  }
  const wallet = new Wallet(pk, sessionProvider());
  return { signer: new SessionSigner(wallet), address: wallet.address };
}

export const balanceOf = (address: string) => sessionProvider().getBalance(address);

/** Moves `amount` testnet ETH / POL from the main wallet into the game wallet (one wallet confirmation). */
export async function topUp(main: Signer, to: string, amount: string) {
  const value = parseEther(amount);
  const from = await main.getAddress();
  const p = readProvider();
  const [have, fee] = await Promise.all([p.getBalance(from), prepareTx(p, from, { to, value, gasLimit: 21000n })]);
  if (have < value + 21000n * (fee.maxFeePerGas as bigint))
    throw new Error(`NotEnoughToLoad:${formatEther(have)}:${amount}`);
  const tx = await main.sendTransaction({ to, value });
  await tx.wait();
}

/** Sends everything left in the game wallet, minus gas, back to the main wallet. */
export async function withdrawAll(session: Session, to: string) {
  const p = sessionProvider();
  const gasLimit = 21000n;
  const [balance, fee] = await Promise.all([p.getBalance(session.address), prepareTx(p, session.address, { to, gasLimit })]);
  const maxFeePerGas = fee.maxFeePerGas as bigint;
  const maxPriorityFeePerGas = fee.maxPriorityFeePerGas as bigint;
  const value = balance - gasLimit * maxFeePerGas;
  if (value <= 0n) throw new Error("Game wallet balance is too low to cover the withdrawal fee.");
  const tx = await session.signer.sendTransaction({ to, value, gasLimit, maxFeePerGas, maxPriorityFeePerGas });
  await tx.wait();
}
