import { task } from "hardhat/config";
import type { TaskArguments } from "hardhat/types";

/**
 * End-to-end smoke test on a live network: plays a game against the bot through the real
 * Zama relayer (encrypted inputs, user decryption of sonar, public decryption of torpedoes).
 *
 *   npx hardhat --network sepolia radar:smoke [--turns 3]
 *
 * Public RPCs are often load-balanced and may serve stale state, so this script tracks the nonce
 * locally, sets an explicit gas limit (no estimation against a stale node) and polls reads.
 */
task("radar:smoke", "Plays a few turns against the onchain bot via the Zama relayer")
  .addOptionalParam("turns", "Number of player turns to play", "2")
  .setAction(async function (args: TaskArguments, hre) {
    const { ethers, deployments, fhevm } = hre;
    await fhevm.initializeCLIApi();
    const { FhevmType } = await import("@fhevm/hardhat-plugin");
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

    const { address } = await deployments.get("RadarDuel");
    const [signer] = await ethers.getSigners();
    const game = (await ethers.getContractAt("RadarDuel", address)).connect(signer);
    console.log(`RadarDuel ${address} — player ${signer.address}`);

    let nonce = 0;
    for (let i = 0; i < 3; i++) nonce = Math.max(nonce, await ethers.provider.getTransactionCount(signer.address, "pending"));

    type Overrides = { nonce: number; gasLimit: number };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const send = async (label: string, fn: (o: Overrides) => Promise<any>, gasLimit = 1_500_000) => {
      for (let attempt = 0; ; attempt++) {
        try {
          const tx = await fn({ nonce, gasLimit });
          nonce++;
          const receipt = await tx.wait();
          if (receipt.status !== 1) throw new Error(`${label} reverted`);
          console.log(`  ${label} ✓ (${tx.hash})`);
          return receipt;
        } catch (e) {
          const msg = String((e as Error)?.message ?? e);
          if (msg.includes("nonce too low") || msg.includes("already known")) {
            nonce++;
            continue;
          }
          if (attempt >= 8) throw e;
          await sleep(4000);
        }
      }
    };

    const enc = await fhevm.createEncryptedInput(address, signer.address).add8(0).add8(7).add8(35).add8(20).encrypt();
    const receipt = await send(
      "createGame(vs bot)",
      (o) => game.createGame(true, enc.handles[0], enc.handles[1], enc.handles[2], enc.handles[3], enc.inputProof, o),
      5_000_000,
    );
    const created = receipt.logs
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .map((l: any) => {
        try {
          return game.interface.parseLog(l);
        } catch {
          return null;
        }
      })
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .find((e: any) => e?.name === "GameCreated");
    const id: bigint = created!.args.gameId;
    console.log(`created game #${id} vs bot`);

    const resolve = async (attacker: bigint) => {
      let p = (await game.getGame(id)).pending;
      while (!p.active || p.attacker !== attacker) {
        await sleep(3000);
        p = (await game.getGame(id)).pending;
      }
      for (let i = 0; ; i++) {
        try {
          const handles = [p.hit, p.decoyHit, p.fleetDestroyed];
          if (p.cellHidden) handles.push(p.secretCell); // bot shots: the target cell is encrypted too
          const res = await fhevm.publicDecrypt(handles);
          const where = p.cellHidden ? "encrypted cell" : `cell ${p.cell}`;
          console.log(`  ${attacker === 0n ? "player" : "bot"} torpedo at ${where}: KMS says`, Object.values(res.clearValues));
          await send("resolveStrike", (o) => game.resolveStrike(id, res.abiEncodedClearValues, res.decryptionProof, o));
          return;
        } catch (e) {
          if (i >= 20) throw e;
          await sleep(4000);
        }
      }
    };

    for (let turn = 0; turn < Number(args.turns); turn++) {
      console.log(`turn ${turn + 1}`);
      if (turn === 0) {
        await send("sonar(C3)", (o) => game.sonar(id, 14, o));
        let scans = await game.getScans(id, 0);
        while (scans.length === 0) {
          await sleep(3000);
          scans = await game.getScans(id, 0);
        }
        let v: boolean | undefined;
        for (let i = 0; v === undefined; i++) {
          try {
            v = await fhevm.userDecryptEbool(scans[0].result, address, signer);
          } catch (e) {
            if (i >= 10) throw e; // ACL is read through the RPC, which may lag a block behind
            await sleep(4000);
          }
        }
        console.log(`  sonar around C3 -> ${v ? "SIGNAL" : "clear"} (only this wallet could decrypt it)`);
      } else {
        await send(`torpedo(cell ${turn * 5})`, (o) => game.torpedo(id, turn * 5, o));
        await resolve(0n);
      }
      // the bot aims with FHE randomness inside endTurn: ~2M gas early, up to ~4.5M late in the game
      await send("endTurn (bot fires back)", (o) => game.endTurn(id, o), 6_000_000);
      await resolve(1n);
    }

    let me = await game.getPlayer(id, 0);
    for (let i = 0; i < 5; i++) {
      try {
        const bases = await fhevm.userDecryptEuint(FhevmType.euint64, me.bases, address, signer);
        console.log(`my fleet mask (decrypted locally): 0x${bases.toString(16)}`);
        break;
      } catch {
        await sleep(3000);
        me = await game.getPlayer(id, 0);
      }
    }
    console.log("smoke test OK");
  });
