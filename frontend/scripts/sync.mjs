// Copies the Zama relayer SDK bundle into /public and the contract ABI + per-network addresses into /src.
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const contracts = join(root, "..", "contracts");

mkdirSync(join(root, "public", "relayer-sdk"), { recursive: true });
const sdk = join(root, "node_modules", "@zama-fhe", "relayer-sdk", "bundle");
cpSync(sdk, join(root, "public", "relayer-sdk"), { recursive: true });
// .cjs is not always served with a JavaScript MIME type, so also expose it as .js
cpSync(join(sdk, "relayer-sdk-js.umd.cjs"), join(root, "public", "relayer-sdk", "relayer-sdk-js.umd.js"));

const artifact = join(contracts, "artifacts", "contracts", "RadarDuel.sol", "RadarDuel.json");
if (existsSync(artifact)) {
  const { abi } = JSON.parse(readFileSync(artifact, "utf8"));
  writeFileSync(join(root, "src", "abi.json"), JSON.stringify(abi, null, 2));
}

// One entry per network the game is deployed on (contracts/deployments/<network>/RadarDuel.json).
const out = join(root, "src", "deployment.json");
const current = existsSync(out) ? JSON.parse(readFileSync(out, "utf8")) : {};
for (const net of ["sepolia", "amoy"]) {
  const file = join(contracts, "deployments", net, "RadarDuel.json");
  if (existsSync(file)) {
    const { address, receipt } = JSON.parse(readFileSync(file, "utf8"));
    current[net] = { address, blockNumber: receipt?.blockNumber ?? 0 };
  } else current[net] ??= { address: "", blockNumber: 0 };
}
writeFileSync(out, JSON.stringify(current, null, 2));
console.log("synced relayer SDK, ABI and deployments:", Object.keys(current).join(", "));
