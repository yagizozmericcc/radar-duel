// Copies the Zama relayer SDK bundle into /public and the contract ABI + Sepolia address into /src.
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

const deployment = join(contracts, "deployments", "sepolia", "RadarDuel.json");
if (existsSync(deployment)) {
  const { address, receipt } = JSON.parse(readFileSync(deployment, "utf8"));
  writeFileSync(join(root, "src", "deployment.json"), JSON.stringify({ address, blockNumber: receipt?.blockNumber ?? 0 }, null, 2));
} else if (!existsSync(join(root, "src", "deployment.json"))) {
  writeFileSync(join(root, "src", "deployment.json"), JSON.stringify({ address: "", blockNumber: 0 }, null, 2));
}
console.log("synced relayer SDK, ABI and deployment");
