import { parseEther, parseUnits } from "ethers";
import deployments from "./deployment.json";

/**
 * Networks Radar Duel runs on. Both use Zama's FHEVM testnet stack (same relayer, same KMS
 * gateway); only the host-chain contracts differ. Ethereum Sepolia is the primary network;
 * Polygon Amoy is the fast lane (~1 s blocks instead of ~12 s).
 *
 * The active network is picked once per page load (URL `?net=` → last choice → Sepolia) and
 * switching reloads the page, so every module can read `NET` as a constant.
 */
export type NetKey = "sepolia" | "amoy";

export type Net = {
  key: NetKey;
  name: string;
  /** chip label */
  short: string;
  chainId: bigint;
  currency: string;
  rpc: string;
  explorer: string;
  explorerName: string;
  address: string;
  deployBlock: number;
  /** average block time, seconds */
  blockTime: number;
  /** how often providers look for new blocks / receipts, ms */
  pollMs: number;
  /** below this the game wallet asks for a top-up */
  minBalance: bigint;
  topUps: readonly string[];
  /** tip = max(suggested × tipPercent / 100, tipFloor) */
  tipFloor: bigint;
  tipPercent: bigint;
  /** where to get testnet funds */
  faucet: string;
  /** host-chain addresses for the relayer SDK (null: the SDK's built-in SepoliaConfig) */
  fhe: Record<string, string | number> | null;
  /** wallet_addEthereumChain params */
  addChain: Record<string, unknown>;
};

const env = import.meta.env;

export const NETWORKS: Record<NetKey, Net> = {
  sepolia: {
    key: "sepolia",
    name: "Ethereum Sepolia",
    short: "Sepolia",
    chainId: 11155111n,
    currency: "ETH",
    rpc: (env.VITE_SEPOLIA_RPC_URL as string) || "https://ethereum-sepolia-rpc.publicnode.com",
    explorer: "https://sepolia.etherscan.io",
    explorerName: "Etherscan",
    address: (env.VITE_CONTRACT_ADDRESS as string) || deployments.sepolia.address,
    deployBlock: deployments.sepolia.blockNumber,
    blockTime: 12,
    pollMs: 1000,
    minBalance: parseEther("0.003"),
    topUps: ["0.01", "0.03", "0.1"],
    // Sepolia's suggested tip is often a few wei; pay well above it to land in the next block.
    tipFloor: parseUnits("0.2", "gwei"),
    tipPercent: 200n,
    faucet: "https://cloud.google.com/application/web3/faucet/ethereum/sepolia",
    fhe: null,
    addChain: {
      chainId: "0xaa36a7",
      chainName: "Sepolia",
      nativeCurrency: { name: "Sepolia Ether", symbol: "ETH", decimals: 18 },
      rpcUrls: ["https://ethereum-sepolia-rpc.publicnode.com"],
      blockExplorerUrls: ["https://sepolia.etherscan.io"],
    },
  },
  amoy: {
    key: "amoy",
    name: "Polygon Amoy",
    short: "Amoy",
    chainId: 80002n,
    currency: "POL",
    rpc: (env.VITE_AMOY_RPC_URL as string) || "https://polygon-amoy-bor-rpc.publicnode.com",
    explorer: "https://amoy.polygonscan.com",
    explorerName: "PolygonScan",
    address: (env.VITE_AMOY_CONTRACT_ADDRESS as string) || deployments.amoy.address,
    deployBlock: deployments.amoy.blockNumber,
    blockTime: 1,
    pollMs: 400,
    // ~60 gwei per gas (30 gwei base + ~30 gwei tip): a turn costs ~0.1-0.15 POL, a full game
    // ~1-1.5 POL. The floor covers the fee reserve of the biggest call (createGame, ~2.3M gas limit
    // at an 89 gwei max fee ≈ 0.2 POL), so "low" never lets a move fail on funds.
    minBalance: parseEther("0.22"),
    topUps: ["0.3", "0.6", "1.2"],
    // Polygon PoS rejects tips under 25 gwei; blocks are 1 s, so no need to outbid anyone.
    tipFloor: parseUnits("25", "gwei"),
    tipPercent: 100n,
    faucet: "https://faucet.polygon.technology",
    // Zama host contracts on Amoy (fhevm-solidity 0.13 / @zama-fhe/sdk `polygonAmoy` preset).
    // The decryption / input-verification gateway contracts are shared with Sepolia.
    fhe: {
      aclContractAddress: "0xD99Cb9Fc3c42c87f2A4A12e8Fd60318d6bDdf985",
      kmsContractAddress: "0xCD1D89E311bce4C8DEa9a0857a0c9A4E153D4041",
      inputVerifierContractAddress: "0x6e5A7D8b0c645467Cba7e62D6624917085118631",
      verifyingContractAddressDecryption: "0x5D8BD78e2ea6bbE41f26dFe9fdaEAa349e077478",
      verifyingContractAddressInputVerification: "0x483b9dE06E4E4C7D35CCf5837A1668487406D955",
      chainId: 80002,
      gatewayChainId: 10901,
      relayerUrl: "https://relayer.testnet.zama.org",
    },
    addChain: {
      chainId: "0x13882",
      chainName: "Polygon Amoy",
      nativeCurrency: { name: "POL", symbol: "POL", decimals: 18 },
      rpcUrls: ["https://polygon-amoy-bor-rpc.publicnode.com", "https://rpc-amoy.polygon.technology"],
      blockExplorerUrls: ["https://amoy.polygonscan.com"],
    },
  },
};

const STORE = "radar-duel:net";
const isKey = (k: string | null): k is NetKey => k === "sepolia" || k === "amoy";

function pick(): NetKey {
  const fromUrl = new URLSearchParams(location.search).get("net");
  if (isKey(fromUrl)) {
    localStorage.setItem(STORE, fromUrl);
    return fromUrl;
  }
  const saved = localStorage.getItem(STORE);
  return isKey(saved) ? saved : "sepolia";
}

export const NET: Net = NETWORKS[pick()];

/** `&net=amoy` for links that must open on this network ("" on Sepolia, the default). */
export const netParam = (sep: "?" | "&" = "&") => (NET.key === "sepolia" ? "" : `${sep}net=${NET.key}`);

/** Switches the whole app to another network (reloads into the lobby). */
export function switchNetwork(key: NetKey) {
  if (key === NET.key) return;
  localStorage.setItem(STORE, key);
  location.href = `${location.pathname}?net=${key}`;
}

/** "0.0123 ETH" / "0.42 POL" */
export const money = (amount: string | number) => `${amount} ${NET.currency}`;

/** Absolute link to a game screen on this network: shareLink("watch", 3) → https://…/?watch=3&net=amoy */
export const shareLink = (kind: "game" | "watch" | "audit", id: bigint | number) =>
  `${location.origin}${location.pathname}?${kind}=${id}${netParam()}`;
