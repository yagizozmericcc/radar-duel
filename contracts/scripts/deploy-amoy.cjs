// Deploys RadarDuel to Polygon Amoy and records it in deployments/amoy (the frontend's sync script
// reads it from there). @fhevm/hardhat-plugin only accepts Sepolia, mainnet and local networks, so
// this deploys the compiled Hardhat artifact with plain ethers instead of `hardhat deploy`.
//
//   npm run deploy:amoy              # estimate only
//   npm run deploy:amoy -- --deploy  # deploy
//
// Key: PRIVATE_KEY env var, else `npx hardhat vars get PRIVATE_KEY`. RPC: AMOY_RPC_URL env var or a public node.
const { execSync } = require("node:child_process");
const { mkdirSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const { ContractFactory, JsonRpcProvider, Wallet, formatEther } = require("ethers");

const root = join(__dirname, "..");
const art = require(join(root, "artifacts", "contracts", "RadarDuel.sol", "RadarDuel.json"));
const rpc = process.env.AMOY_RPC_URL || "https://polygon-amoy-bor-rpc.publicnode.com";

function privateKey() {
  const k = process.env.PRIVATE_KEY || execSync("npx hardhat vars get PRIVATE_KEY", { cwd: root, stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  return k.startsWith("0x") ? k : `0x${k}`;
}

(async () => {
  const provider = new JsonRpcProvider(rpc, 80002, { staticNetwork: true });
  const wallet = new Wallet(privateKey(), provider);
  const factory = new ContractFactory(art.abi, art.bytecode, wallet);
  const gas = await provider.estimateGas({ ...(await factory.getDeployTransaction()), from: wallet.address });
  const fee = await provider.getFeeData();
  console.log(`deployer ${wallet.address}, balance ${formatEther(await provider.getBalance(wallet.address))} POL`);
  console.log(`deploy gas ${gas}, at most ${formatEther(gas * fee.maxFeePerGas)} POL`);
  if (!process.argv.includes("--deploy")) return console.log("estimate only; pass --deploy to deploy");

  const contract = await factory.deploy({ gasLimit: (gas * 12n) / 10n });
  const tx = contract.deploymentTransaction();
  const receipt = await tx.wait();
  const address = await contract.getAddress();
  const dir = join(root, "deployments", "amoy");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, ".chainId"), "80002");
  writeFileSync(
    join(dir, "RadarDuel.json"),
    JSON.stringify(
      {
        address,
        abi: art.abi,
        transactionHash: tx.hash,
        receipt: { from: receipt.from, contractAddress: address, blockNumber: receipt.blockNumber, transactionHash: tx.hash, gasUsed: receipt.gasUsed.toString(), status: receipt.status },
        args: [],
        numDeployments: 1,
        bytecode: art.bytecode,
        deployedBytecode: art.deployedBytecode,
      },
      null,
      2,
    ),
  );
  console.log(`RadarDuel deployed to ${address} (block ${receipt.blockNumber}, gas ${receipt.gasUsed}); run npm run sync in frontend/`);
})().catch((e) => {
  console.error(e.shortMessage || e.message);
  process.exit(1);
});
