import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { FhevmType } from "@fhevm/hardhat-plugin";
import { expect } from "chai";
import { ethers, fhevm } from "hardhat";
import { RadarDuel, RadarDuel__factory } from "../types";

const cell = (row: number, col: number) => row * 6 + col;
const popcount = (x: bigint) => x.toString(2).split("").filter((c) => c === "1").length;

describe("RadarDuel", function () {
  let alice: HardhatEthersSigner;
  let bob: HardhatEthersSigner;
  let game: RadarDuel;
  let address: string;

  before(async function () {
    [, alice, bob] = await ethers.getSigners();
  });

  beforeEach(async function () {
    if (!fhevm.isMock) this.skip();
    const factory = (await ethers.getContractFactory("RadarDuel")) as RadarDuel__factory;
    game = await factory.deploy();
    address = await game.getAddress();
  });

  async function fleet(signer: HardhatEthersSigner, bases: number[], decoy: number) {
    const input = fhevm.createEncryptedInput(address, signer.address);
    bases.forEach((b) => input.add8(b));
    input.add8(decoy);
    return input.encrypt();
  }

  async function createPvp(aliceBases: number[], aliceDecoy: number, bobBases: number[], bobDecoy: number) {
    const a = await fleet(alice, aliceBases, aliceDecoy);
    await (await game.connect(alice).createGame(false, a.handles[0], a.handles[1], a.handles[2], a.handles[3], a.inputProof)).wait();
    const id = await game.gameCount();
    const b = await fleet(bob, bobBases, bobDecoy);
    await (await game.connect(bob).joinGame(id, b.handles[0], b.handles[1], b.handles[2], b.handles[3], b.inputProof)).wait();
    return id;
  }

  /** Mirrors the frontend: public-decrypt the pending strike and finalize it onchain. */
  async function resolve(id: bigint) {
    const p = (await game.getGame(id)).pending;
    const handles = [p.hit, p.decoyHit, p.fleetDestroyed];
    if (p.cellHidden) handles.push(p.secretCell);
    const res = await fhevm.publicDecrypt(handles);
    const tx = await game.resolveStrike(id, res.abiEncodedClearValues, res.decryptionProof);
    const receipt = await tx.wait();
    const ev = receipt!.logs
      .map((l) => {
        try {
          return game.interface.parseLog(l);
        } catch {
          return null;
        }
      })
      .find((e) => e?.name === "StrikeResolved")!;
    return {
      cell: Number(ev.args.cell),
      hit: ev.args.hit as boolean,
      decoyHit: ev.args.decoyHit as boolean,
      destroyed: ev.args.fleetDestroyed as boolean,
    };
  }

  async function lastScan(id: bigint, idx: number, signer: HardhatEthersSigner) {
    const scans = await game.getScans(id, idx);
    return fhevm.userDecryptEbool(scans[scans.length - 1].result, address, signer);
  }

  it("computes the 3x3 sonar area with clipping", async function () {
    expect(popcount(await game.areaMask(cell(0, 0)))).to.eq(4);
    expect(popcount(await game.areaMask(cell(2, 0)))).to.eq(6);
    expect(popcount(await game.areaMask(cell(3, 3)))).to.eq(9);
    expect(popcount(await game.areaMask(cell(5, 5)))).to.eq(4);
  });

  it("lets each player decrypt only their own fleet", async function () {
    const id = await createPvp([0, 7, 35], 20, [1, 2, 3], 4);
    const a = await game.getPlayer(id, 0);
    const mask = await fhevm.userDecryptEuint(FhevmType.euint64, a.bases, address, alice);
    expect(mask).to.eq((1n << 0n) | (1n << 7n) | (1n << 35n));
    await expect(fhevm.userDecryptEuint(FhevmType.euint64, a.bases, address, bob)).to.be.rejected;
  });

  it("sonar finds bases and decoys, privately", async function () {
    const id = await createPvp([0, 1, 2], 3, [cell(0, 0), cell(5, 5), cell(5, 4)], cell(2, 3));

    await (await game.connect(alice).sonar(id, cell(1, 1))).wait(); // covers (0,0)
    expect(await lastScan(id, 0, alice)).to.eq(true);

    await (await game.connect(alice).sonar(id, cell(3, 0))).wait(); // empty area
    expect(await lastScan(id, 0, alice)).to.eq(false);

    // Bob cannot read Alice's scan
    const scans = await game.getScans(id, 0);
    await expect(fhevm.userDecryptEbool(scans[0].result, address, bob)).to.be.rejected;

    // Out of energy (2 per turn, 1 per sonar)
    await expect(game.connect(alice).sonar(id, 0)).to.be.revertedWithCustomError(game, "NotEnoughEnergy");
  });

  it("detects the decoy as a sonar signal and as a decoy hit", async function () {
    const id = await createPvp([0, 1, 2], 3, [cell(5, 5), cell(5, 4), cell(5, 3)], cell(0, 0));
    await (await game.connect(alice).sonar(id, cell(0, 0))).wait();
    expect(await lastScan(id, 0, alice)).to.eq(true);
    await (await game.connect(alice).endTurn(id)).wait();
    await (await game.connect(bob).endTurn(id)).wait();

    // Alice has 1 + 2 = 3 energy now
    await (await game.connect(alice).torpedo(id, cell(0, 0))).wait();
    const r = await resolve(id);
    expect(r).to.deep.eq({ cell: cell(0, 0), hit: false, decoyHit: true, destroyed: false });
    expect((await game.getPlayer(id, 1)).decoyLost).to.eq(true);
    expect((await game.getPlayer(id, 1)).decoyCells).to.eq(1n << BigInt(cell(0, 0)));
  });

  it("plays a full PvP game to victory", async function () {
    const id = await createPvp([0, 1, 2], 3, [10, 20, 30], 5);

    // Alice: torpedo 10 (hit). Bob: torpedo 35 (miss). Alice: 20. Bob: 34. Alice: 30 -> win.
    const plan: [HardhatEthersSigner, number, boolean][] = [
      [alice, 10, true],
      [bob, 35, false],
      [alice, 20, true],
      [bob, 34, false],
    ];
    for (const [s, c, expected] of plan) {
      await (await game.connect(s).torpedo(id, c)).wait();
      expect((await resolve(id)).hit).to.eq(expected);
      await (await game.connect(s).endTurn(id)).wait();
    }
    await (await game.connect(alice).torpedo(id, 30)).wait();
    expect(await resolve(id)).to.deep.eq({ cell: 30, hit: true, decoyHit: false, destroyed: true });

    const g = await game.getGame(id);
    expect(g.status).to.eq(3n); // Finished
    expect(g.winner).to.eq(0n);
    expect((await game.getPlayer(id, 1)).basesLost).to.eq(3n);

    // Both boards are revealed for verification
    const bobInitial = (await game.getPlayer(id, 1)).initialBases;
    expect(await fhevm.publicDecryptEuint(FhevmType.euint64, bobInitial)).to.eq((1n << 10n) | (1n << 20n) | (1n << 30n));
  });

  it("enforces turns and pending strikes", async function () {
    const id = await createPvp([0, 1, 2], 3, [10, 20, 30], 5);
    await expect(game.connect(bob).sonar(id, 0)).to.be.revertedWithCustomError(game, "NotYourTurn");
    await (await game.connect(alice).torpedo(id, 7)).wait();
    await expect(game.connect(alice).endTurn(id)).to.be.revertedWithCustomError(game, "StrikePending");
    await resolve(id);
    await expect(resolve(id)).to.be.rejected;
  });

  it("dive moves a base secretly; invalid dives change nothing", async function () {
    const id = await createPvp([0, 1, 2], 3, [10, 20, 30], 5);
    await (await game.connect(alice).endTurn(id)).wait();

    // Bob (4 energy... 2 this turn) dives 10 -> 11
    let input = await fhevm.createEncryptedInput(address, bob.address).add8(10).add8(11).encrypt();
    await (await game.connect(bob).dive(id, input.handles[0], input.handles[1], input.inputProof)).wait();
    let bases = await fhevm.userDecryptEuint(FhevmType.euint64, (await game.getPlayer(id, 1)).bases, address, bob);
    expect(bases).to.eq((1n << 11n) | (1n << 20n) | (1n << 30n));
    await (await game.connect(bob).endTurn(id)).wait();
    await (await game.connect(alice).endTurn(id)).wait();

    // Invalid: no base at 0 -> nothing changes, still costs a dive
    input = await fhevm.createEncryptedInput(address, bob.address).add8(0).add8(1).encrypt();
    await (await game.connect(bob).dive(id, input.handles[0], input.handles[1], input.inputProof)).wait();
    bases = await fhevm.userDecryptEuint(FhevmType.euint64, (await game.getPlayer(id, 1)).bases, address, bob);
    expect(bases).to.eq((1n << 11n) | (1n << 20n) | (1n << 30n));
    expect((await game.getPlayer(id, 1)).divesLeft).to.eq(0n);
  });

  it("caps energy at 5", async function () {
    const id = await createPvp([0, 1, 2], 3, [10, 20, 30], 5);
    for (let i = 0; i < 4; i++) {
      await (await game.connect(alice).endTurn(id)).wait();
      await (await game.connect(bob).endTurn(id)).wait();
    }
    expect((await game.getPlayer(id, 0)).energy).to.eq(5n);
  });

  it("plays a full game against the onchain bot", async function () {
    const a = await fleet(alice, [0, 1, 2], 3);
    await (await game.connect(alice).createGame(true, a.handles[0], a.handles[1], a.handles[2], a.handles[3], a.inputProof)).wait();
    const id = await game.gameCount();

    let target = 0;
    const botShots: number[] = [];
    for (let turn = 0; turn < 40; turn++) {
      await (await game.connect(alice).torpedo(id, target++)).wait();
      if ((await resolve(id)).destroyed) break;
      await (await game.connect(alice).endTurn(id)).wait(); // bot fires immediately
      const pending = (await game.getGame(id)).pending;
      expect(pending.active).to.eq(true);
      // the bot's target stays encrypted until the strike is resolved
      expect(pending.cellHidden).to.eq(true);
      expect(pending.cell).to.eq(255n);
      const shot = await resolve(id);
      expect(shot.cell).to.be.lt(36);
      expect(botShots).to.not.include(shot.cell); // never fires twice at the same cell
      botShots.push(shot.cell);
      const struck = (await game.getPlayer(id, 0)).struck;
      expect(popcount(struck)).to.eq(botShots.length);
      if (shot.destroyed || (await game.getGame(id)).status !== 2n) break; // sunk, or turn limit reached
    }
    expect(botShots.length).to.be.gt(0);

    const g = await game.getGame(id);
    expect(g.status).to.eq(3n);
    const botInitial = await fhevm.publicDecryptEuint(FhevmType.euint64, (await game.getPlayer(id, 1)).initialBases);
    expect(popcount(botInitial)).to.eq(3); // three distinct cells
    expect(botInitial >> 36n).to.eq(0n); // all on the grid
  });

  it("the bot's encrypted aim never repeats a cell and covers the board", async function () {
    // Bases in the bottom-right corner, so the bot keeps shooting for a long time.
    const a = await fleet(alice, [33, 34, 35], 32);
    await (await game.connect(alice).createGame(true, a.handles[0], a.handles[1], a.handles[2], a.handles[3], a.inputProof)).wait();
    const id = await game.gameCount();
    const shots: number[] = [];
    let maxHcu = 0;
    let maxGas = 0;
    while ((await game.getGame(id)).status === 2n) {
      const receipt = await (await game.connect(alice).endTurn(id)).wait();
      maxHcu = Math.max(maxHcu, Number(fhevm.computeTransactionHCU(receipt!).globalHCU));
      maxGas = Math.max(maxGas, Number(receipt!.gasUsed));
      if ((await game.getGame(id)).status !== 2n) break; // turn limit reached
      const shot = await resolve(id);
      expect(shots).to.not.include(shot.cell);
      expect(shot.cell).to.be.within(0, 35);
      shots.push(shot.cell);
    }
    expect(shots.length).to.be.gte(3);
    expect(popcount((await game.getPlayer(id, 0)).struck)).to.eq(shots.length);
    console.log(`      bot fired ${shots.length} distinct shots, max endTurn HCU ${maxHcu}, gas ${maxGas}`);
    expect(maxHcu).to.be.lt(20_000_000);
  });

  it("stays within the per-transaction HCU limits of the Zama coprocessor", async function () {
    const MAX_HCU = 20_000_000;
    const MAX_DEPTH = 5_000_000;
    const check = (name: string, receipt: unknown) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const info = fhevm.computeTransactionHCU(receipt as any);
      console.log(`      ${name.padEnd(18)} HCU ${String(info.globalHCU).padStart(9)}  depth ${String(info.maxHCUDepth).padStart(8)}  gas ${(receipt as { gasUsed: bigint }).gasUsed}`);
      expect(info.globalHCU).to.be.lt(MAX_HCU);
      expect(info.maxHCUDepth).to.be.lt(MAX_DEPTH);
    };

    const a = await fleet(alice, [0, 1, 2], 3);
    check("createGame(bot)", await (await game.connect(alice).createGame(true, a.handles[0], a.handles[1], a.handles[2], a.handles[3], a.inputProof)).wait());
    check("sonar", await (await game.connect(alice).sonar(1, 7)).wait());
    check("endTurn+bot fire", await (await game.connect(alice).endTurn(1)).wait());
    await resolve(1n);
    const d = await fhevm.createEncryptedInput(address, alice.address).add8(0).add8(9).encrypt();
    check("dive", await (await game.connect(alice).dive(1, d.handles[0], d.handles[1], d.inputProof)).wait());
    await (await game.connect(alice).endTurn(1)).wait();
    await resolve(1n);
    check("torpedo", await (await game.connect(alice).torpedo(1, 5)).wait());
  });
});
