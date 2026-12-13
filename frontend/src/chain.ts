import { BrowserProvider, Contract, ContractRunner, JsonRpcSigner, Provider, Signer, TransactionRequest, hexlify, parseUnits } from "ethers";
import abi from "./abi.json";
import deployment from "./deployment.json";

declare global {
  interface Window {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ethereum?: any;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    relayerSDK: any;
  }
}

export const CONTRACT_ADDRESS: string = (import.meta.env.VITE_CONTRACT_ADDRESS as string) || deployment.address;
export const DEPLOY_BLOCK: number = deployment.blockNumber || 0;
export const SEPOLIA_CHAIN_ID = 11155111n;
export const EXPLORER = "https://sepolia.etherscan.io";
export const SEPOLIA_RPC_URL: string = (import.meta.env.VITE_SEPOLIA_RPC_URL as string) || "https://ethereum-sepolia-rpc.publicnode.com";
export const ZERO_HANDLE = "0x" + "0".repeat(64);
/** `pending.cell` of a bot torpedo whose target is still encrypted */
export const SECRET_CELL = 255;

// -------------------------------------------------------------------------------------------------
// Transaction speed & reliability
// -------------------------------------------------------------------------------------------------

/** How often providers check for new blocks / receipts (ethers defaults to 4s; Sepolia blocks are 12s). */
export const POLL_MS = 1000;

/**
 * Priority fee floor. Sepolia's suggested tip is often a few wei; we pay well above it so moves
 * land in the next block even when the network is busy. ~4M gas per turn × 0.2 gwei ≈ 0.0008 ETH.
 */
const TIP_FLOOR = parseUnits("0.2", "gwei");

/**
 * FHE calls use slightly different gas from one block to the next (coprocessor / HCU accounting),
 * so the node's exact estimate can run out of gas. Unused gas is refunded, so pad generously.
 */
const GAS_PAD_PERCENT = 130n;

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
    const tip = fee.maxPriorityFeePerGas * 2n > TIP_FLOOR ? fee.maxPriorityFeePerGas * 2n : TIP_FLOOR;
    out.maxPriorityFeePerGas = tip;
    out.maxFeePerGas = fee.maxFeePerGas - fee.maxPriorityFeePerGas + tip; // 2 × base fee + tip
  }
  return out;
}

/** Browser-wallet signer that hands the wallet our padded gas and faster fee as its suggestion. */
class FastBrowserSigner extends JsonRpcSigner {
  override async sendUncheckedTransaction(tx: TransactionRequest): Promise<string> {
    return super.sendUncheckedTransaction(await prepareTx(this.provider, this.address, tx));
  }
}

export async function connectWallet(): Promise<JsonRpcSigner> {
  if (!window.ethereum) throw new Error("No wallet found. Install MetaMask (or any EIP-1193 wallet) to play.");
  const provider = new BrowserProvider(window.ethereum, undefined, { pollingInterval: POLL_MS });
  await provider.send("eth_requestAccounts", []);
  const network = await provider.getNetwork();
  if (network.chainId !== SEPOLIA_CHAIN_ID) {
    try {
      await window.ethereum.request({ method: "wallet_switchEthereumChain", params: [{ chainId: "0xaa36a7" }] });
    } catch {
      throw new Error("Please switch your wallet to the Sepolia network.");
    }
    return connectWallet();
  }
  const { address } = await provider.getSigner();
  return new FastBrowserSigner(provider, address);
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
      // Without a browser wallet (e.g. someone auditing a finished game) public RPC is enough.
      return window.relayerSDK.createInstance({ ...window.relayerSDK.SepoliaConfig, network: window.ethereum ?? SEPOLIA_RPC_URL });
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
  const key = `radar-duel:cred:${CONTRACT_ADDRESS}:${user}`.toLowerCase();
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

export function errorMessage(e: unknown): string {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const err = e as any;
  const name = err?.revert?.name || err?.info?.error?.data?.message;
  if (name) return name;
  if (err?.code === "ACTION_REJECTED") return "Transaction rejected in wallet.";
  return err?.shortMessage || err?.reason || err?.message || String(e);
}
