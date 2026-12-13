import { BrowserProvider, Contract, ContractRunner, JsonRpcProvider, JsonRpcSigner, Log, Provider, Signer, TransactionRequest, TransactionResponse, hexlify, toBeHex, zeroPadValue } from "ethers";
import abi from "./abi.json";
import { NET } from "./network";

declare global {
  interface Window {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ethereum?: any;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    relayerSDK: any;
  }
}

export const CONTRACT_ADDRESS: string = NET.address;
export const DEPLOY_BLOCK: number = NET.deployBlock;
export const EXPLORER = NET.explorer;
export const RPC_URL = NET.rpc;
export const ZERO_HANDLE = "0x" + "0".repeat(64);
/** `pending.cell` of a bot torpedo whose target is still encrypted */
export const SECRET_CELL = 255;

// -------------------------------------------------------------------------------------------------
// Transaction speed & reliability
// -------------------------------------------------------------------------------------------------

/** How often providers check for new blocks / receipts (ethers defaults to 4s; Sepolia blocks are 12s, Amoy 1s). */
export const POLL_MS = NET.pollMs;

/**
 * FHE calls use slightly different gas from one block to the next (coprocessor / HCU accounting),
 * so the node's exact estimate can run out of gas. Unused gas is refunded, so pad generously.
 */
const GAS_PAD_PERCENT = 130n;

let reader: JsonRpcProvider | null = null;
/**
 * Public RPC for every read (estimates, fees, receipts, game state). The browser wallet only signs
 * and broadcasts, so a wallet whose RPC endpoint is slow or down does not break the game's reads.
 */
export const readProvider = () => (reader ??= new JsonRpcProvider(RPC_URL, Number(NET.chainId), { staticNetwork: true, pollingInterval: POLL_MS }));

/** Fills in a padded gas limit and an aggressive EIP-1559 fee, unless the caller set them. */
export async function prepareTx(provider: Provider, from: string, tx: TransactionRequest): Promise<TransactionRequest> {
  const out: TransactionRequest = { ...tx };
  const needsFee = out.gasPrice == null && out.maxFeePerGas == null && out.maxPriorityFeePerGas == null;
  const [gas, fee] = await Promise.all([
    out.gasLimit == null ? provider.estimateGas({ ...out, from }) : null,
    needsFee ? provider.getFeeData() : null,
  ]);
  if (gas != null) out.gasLimit = (gas * GAS_PAD_PERCENT) / 100n;
  if (fee?.maxFeePerGas != null && fee.maxPriorityFeePerGas != null) {
    // Priority fee: Sepolia's suggested tip is often a few wei, so it is doubled with a floor;
    // Polygon rejects anything under 25 gwei. See NET.tipPercent / NET.tipFloor.
    const scaled = (fee.maxPriorityFeePerGas * NET.tipPercent) / 100n;
    const tip = scaled > NET.tipFloor ? scaled : NET.tipFloor;
    out.maxPriorityFeePerGas = tip;
    out.maxFeePerGas = fee.maxFeePerGas - fee.maxPriorityFeePerGas + tip; // 2 × base fee + tip
  }
  return out;
}

/** EIP-1193 4100: the wallet has not authorized this site for the account or, in MetaMask's per-site permissions, the chain. */
function isUnauthorized(e: unknown, depth = 0): boolean {
  if (!e || typeof e !== "object" || depth > 6) return false;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const o = e as any;
  if (o.code === 4100 || (typeof o.message === "string" && /not been authorized/i.test(o.message))) return true;
  return ["error", "data", "originalError", "info", "cause"].some((k) => isUnauthorized(o[k], depth + 1));
}

/**
 * Runs a wallet request; if the wallet says this site is not authorized (for example the user moved
 * the wallet to Amoy by hand, so the site never got permission for that chain), asks for the
 * permission again, switches the wallet to the game's network, and retries once.
 */
async function withWalletAuth<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (e) {
    if (!isUnauthorized(e)) throw e;
  }
  try {
    await window.ethereum.request({ method: "wallet_requestPermissions", params: [{ eth_accounts: {} }] });
  } catch {
    // older wallets: eth_requestAccounts below covers them
  }
  try {
    await switchWalletChain();
    await window.ethereum.request({ method: "eth_requestAccounts" });
  } catch {
    // reported below if the retry still fails
  }
  try {
    return await run();
  } catch (e) {
    throw isUnauthorized(e) ? new Error("WalletNotAuthorized") : e;
  }
}

/** Browser-wallet signer that hands the wallet our padded gas and faster fee as its suggestion. */
class FastBrowserSigner extends JsonRpcSigner {
  override async sendUncheckedTransaction(tx: TransactionRequest): Promise<string> {
    const prepared = await prepareTx(readProvider(), this.address, tx);
    return withWalletAuth(() => super.sendUncheckedTransaction(prepared));
  }

  override signTypedData(...args: Parameters<JsonRpcSigner["signTypedData"]>): Promise<string> {
    return withWalletAuth(() => super.signTypedData(...args));
  }

  /** The wallet signs and broadcasts; waiting for the transaction and its receipt uses public RPC. */
  override async sendTransaction(tx: TransactionRequest): Promise<TransactionResponse> {
    const hash = await this.sendUncheckedTransaction(tx);
    const reader = readProvider();
    for (let i = 0; i < 120; i++) {
      const sent = await reader.getTransaction(hash);
      if (sent) return sent;
      await new Promise((r) => setTimeout(r, POLL_MS));
    }
    throw new Error(`Transaction ${hash} was not seen on ${NET.name}. Check your wallet's activity.`);
  }
}

export async function connectWallet(): Promise<JsonRpcSigner> {
  if (!window.ethereum) throw new Error("No wallet found. Install MetaMask (or any EIP-1193 wallet) to play.");
  const provider = new BrowserProvider(window.ethereum, undefined, { pollingInterval: POLL_MS });
  await provider.send("eth_requestAccounts", []);
  const network = await provider.getNetwork();
  if (network.chainId !== NET.chainId) {
    await switchWalletChain();
    return connectWallet();
  }
  await ensureWalletRpc();
  const { address } = await provider.getSigner();
  return new FastBrowserSigner(provider, address);
}

const LOG_CHUNK = 9_000; // stay under the getLogs block-range cap of public RPCs (Amoy makes ~86k blocks a day)

/** Every event of one game (gameId is the first indexed topic of all RadarDuel events), oldest first. */
export async function gameLogs(provider: Provider, id: bigint, from: number): Promise<Log[]> {
  const filter = { address: CONTRACT_ADDRESS, topics: [null, zeroPadValue(toBeHex(id), 32)] };
  // Most games fit in one request. Ending at "latest" also matters behind load balancers: the node
  // answering getLogs can be a block behind the one that answered getBlockNumber.
  try {
    return await provider.getLogs({ ...filter, fromBlock: from, toBlock: "latest" });
  } catch {
    // Older games on fast chains (Amoy makes ~86k blocks a day) exceed public RPCs' range cap.
  }
  const latest = await provider.getBlockNumber();
  const ranges: [number, number][] = [];
  for (let b = from; b <= latest; b += LOG_CHUNK) ranges.push([b, Math.min(b + LOG_CHUNK - 1, latest)]);
  const chunks = await Promise.all(
    ranges.map(([fromBlock, toBlock], i) => provider.getLogs({ ...filter, fromBlock, toBlock: i === ranges.length - 1 ? "latest" : toBlock })),
  );
  return chunks.flat();
}

/** Resolves to whether the wallet's own RPC endpoint answers for the current chain. */
async function walletRpcAlive(): Promise<boolean> {
  const answer = window.ethereum.request({ method: "eth_blockNumber" }).then(
    () => true,
    () => false,
  );
  return Promise.race([answer, new Promise<boolean>((r) => setTimeout(() => r(false), 8000))]);
}

/**
 * Wallets broadcast through their own RPC endpoint. MetaMask's built-in Polygon Amoy endpoint
 * (rpc-amoy.polygon.technology) has been unreachable, which makes every wallet call fail with
 * "could not coalesce error". Offer the wallet a working endpoint, and explain if it still fails.
 */
async function ensureWalletRpc() {
  if (await walletRpcAlive()) return;
  try {
    await window.ethereum.request({ method: "wallet_addEthereumChain", params: [NET.addChain] });
  } catch {
    // declined, or the wallet does not let a site add an endpoint to a known network
  }
  if (await walletRpcAlive()) return;
  throw new Error(`WalletRpcDown`);
}

/** Asks the browser wallet to move to the active network, adding it first if the wallet does not know it. */
async function switchWalletChain() {
  const chainId = `0x${NET.chainId.toString(16)}`; // no leading zeros (EIP-695)
  try {
    await window.ethereum.request({ method: "wallet_switchEthereumChain", params: [{ chainId }] });
  } catch (e) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const code = (e as any)?.code ?? (e as any)?.data?.originalError?.code;
    if (code !== 4902) throw new Error(`Please switch your wallet to ${NET.name}.`);
    try {
      await window.ethereum.request({ method: "wallet_addEthereumChain", params: [NET.addChain] });
    } catch {
      throw new Error(`Please add ${NET.name} to your wallet and switch to it.`);
    }
  }
}

/** Works with a signer (to play) or a bare provider (read-only, e.g. the fair-play audit). */
export function gameContract(runner: ContractRunner) {
  return new Contract(CONTRACT_ADDRESS, abi, runner);
}

// -------------------------------------------------------------------------------------------------
// Zama FHE (relayer SDK)
// -------------------------------------------------------------------------------------------------

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let instancePromise: Promise<any> | null = null;

export function getFhe() {
  if (!instancePromise) {
    instancePromise = (async () => {
      // The UMD bundle resolves its .wasm files against the site root ("/tfhe_bg.wasm"), but the
      // sync script serves them from /relayer-sdk/. Point the SDK at the real files.
      await window.relayerSDK.initSDK({
        tfheParams: "/relayer-sdk/tfhe_bg.wasm",
        kmsParams: "/relayer-sdk/kms_lib_bg.wasm",
      });
      // Reads go through public RPC: it works without a wallet (spectators, audits) and does not
      // depend on which chain the wallet happens to be on.
      return window.relayerSDK.createInstance({ ...window.relayerSDK.SepoliaConfig, ...NET.fhe, network: NET.rpc });
    })().catch((e) => {
      instancePromise = null;
      throw e;
    });
  }
  return instancePromise;
}

/** Encrypts small integers (cell indices) in the browser. Nothing leaves the browser in clear. */
export async function encryptCells(user: string, cells: number[]) {
  const fhe = await getFhe();
  const input = fhe.createEncryptedInput(CONTRACT_ADDRESS, user);
  cells.forEach((c) => input.add8(c));
  const { handles, inputProof } = await input.encrypt();
  return { handles: handles.map((h: Uint8Array) => hexlify(h)), proof: hexlify(inputProof) };
}

type Credentials = { publicKey: string; privateKey: string; signature: string; start: number; days: number };

/** One wallet signature per week authorizes this browser to decrypt the player's own data. */
async function credentials(signer: Signer): Promise<Credentials> {
  const user = await signer.getAddress();
  const key = `radar-duel:cred:${NET.chainId}:${CONTRACT_ADDRESS}:${user}`.toLowerCase();
  const cached = localStorage.getItem(key);
  if (cached) {
    const c = JSON.parse(cached) as Credentials;
    if (c.start + c.days * 86400 - 3600 > Date.now() / 1000) return c;
  }
  const fhe = await getFhe();
  const { publicKey, privateKey } = fhe.generateKeypair();
  const start = Math.floor(Date.now() / 1000);
  const days = 7;
  const eip712 = fhe.createEIP712(publicKey, [CONTRACT_ADDRESS], start, days);
  const signature = await signer.signTypedData(
    eip712.domain,
    { UserDecryptRequestVerification: eip712.types.UserDecryptRequestVerification },
    eip712.message,
  );
  const c = { publicKey, privateKey, signature, start, days };
  localStorage.setItem(key, JSON.stringify(c));
  return c;
}

/** Decrypts handles the player is allowed to see (own fleet, own sonar results). */
export async function userDecrypt(signer: Signer, handles: string[]): Promise<Record<string, bigint | boolean>> {
  const list = [...new Set(handles.filter((h) => h && h !== ZERO_HANDLE))];
  if (!list.length) return {};
  const fhe = await getFhe();
  const c = await credentials(signer);
  const user = await signer.getAddress();
  const res = await fhe.userDecrypt(
    list.map((handle) => ({ handle, contractAddress: CONTRACT_ADDRESS })),
    c.privateKey,
    c.publicKey,
    c.signature.replace("0x", ""),
    [CONTRACT_ADDRESS],
    user,
    c.start,
    c.days,
  );
  const out: Record<string, bigint | boolean> = {};
  for (const [k, v] of Object.entries(res)) out[k.toLowerCase()] = v as bigint | boolean;
  return out;
}

/** Public decryption through the Zama KMS. Returns cleartexts + proof that the contract verifies. */
export async function publicDecrypt(handles: string[], attempts = 20) {
  const fhe = await getFhe();
  let lastError: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fhe.publicDecrypt(handles);
      const clear: Record<string, bigint | boolean | string> = {};
      for (const [k, v] of Object.entries(res.clearValues)) clear[k.toLowerCase()] = v as bigint | boolean | string;
      return { clear, abi: res.abiEncodedClearValues as string, proof: res.decryptionProof as string };
    } catch (e) {
      lastError = e;
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
  throw lastError;
}

// -------------------------------------------------------------------------------------------------
// Board helpers
// -------------------------------------------------------------------------------------------------
export const SIZE = 6;
export const CELLS = 36;
export const cellName = (c: number) => `${"ABCDEF"[Math.floor(c / SIZE)]}${(c % SIZE) + 1}`;
export const hasBit = (mask: bigint, c: number) => ((mask >> BigInt(c)) & 1n) === 1n;
export const maskCells = (mask: bigint) => Array.from({ length: CELLS }, (_, i) => i).filter((c) => hasBit(mask, c));

export function area(center: number): number[] {
  const r = Math.floor(center / SIZE);
  const c = center % SIZE;
  const out: number[] = [];
  for (let dr = -1; dr <= 1; dr++)
    for (let dc = -1; dc <= 1; dc++) {
      const rr = r + dr;
      const cc = c + dc;
      if (rr >= 0 && rr < SIZE && cc >= 0 && cc < SIZE) out.push(rr * SIZE + cc);
    }
  return out;
}

/** Messages that say nothing about the cause; look deeper when the top-level error is one of these. */
const VAGUE = /could not coalesce|internal json-rpc error|unknown error|^error$/i;

/** The most specific message inside a nested wallet / RPC error (MetaMask wraps the node's reply). */
function innerMessage(err: unknown, depth = 0): string | null {
  if (!err || typeof err !== "object" || depth > 6) return null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const o = err as any;
  for (const k of ["data", "originalError", "error", "info", "cause"]) {
    const deeper = innerMessage(o[k], depth + 1);
    if (deeper) return deeper;
  }
  const own = typeof o.message === "string" ? o.message : typeof o.data === "string" && !o.data.startsWith("0x") ? o.data : null;
  return own && !VAGUE.test(own) ? own : null;
}

export function errorMessage(e: unknown): string {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const err = e as any;
  const name = err?.revert?.name || err?.info?.error?.data?.message;
  if (name) return name;
  if (err?.code === "ACTION_REJECTED" || err?.code === 4001 || err?.error?.code === 4001) return "Transaction rejected in wallet.";
  if (isUnauthorized(err)) return "WalletNotAuthorized";
  const top: string = err?.shortMessage || err?.reason || err?.message || String(e);
  if (!VAGUE.test(top)) return top;
  const inner = innerMessage(err);
  return inner ?? top;
}
