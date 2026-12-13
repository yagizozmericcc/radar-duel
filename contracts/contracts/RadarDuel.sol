// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity ^0.8.24;

import {FHE, ebool, euint8, euint64, externalEuint8} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {CoprocessorConfig} from "@fhevm/solidity/lib/Impl.sol";

/// @notice Points FHE at Zama's host contracts for the current chain: Ethereum Sepolia via the
///         library, and Polygon Amoy (80002) with the addresses published in fhevm-solidity 0.13.
abstract contract RadarDuelConfig {
    constructor() {
        if (block.chainid == 80002) {
            FHE.setCoprocessor(
                CoprocessorConfig({
                    ACLAddress: 0xD99Cb9Fc3c42c87f2A4A12e8Fd60318d6bDdf985,
                    CoprocessorAddress: 0x89420269f61e4db00545cd99da0aEcA7fF0912f9,
                    KMSVerifierAddress: 0xCD1D89E311bce4C8DEa9a0857a0c9A4E153D4041
                })
            );
        } else {
            FHE.setCoprocessor(ZamaConfig.getEthereumCoprocessorConfig());
        }
    }
}

/// @title Radar Duel
/// @notice A two-player hidden-information strategy game on a 6x6 grid.
///         Each commander hides 3 bases and 1 decoy. Positions are encrypted with FHE and are never
///         visible to the opponent, to validators, or to the contract owner.
///         - Sonar (1 energy): asks "is there any signal in this 3x3 area?". The answer is encrypted and
///           only the player who pinged can decrypt it.
///         - Torpedo (2 energy): strikes one cell. Hit / miss / decoy is publicly decrypted and verified onchain.
///         - Dive (2 energy, 2 per game): secretly relocates one of your own bases.
///         The first commander to destroy every enemy base wins.
/// @dev Boards are stored as 36-bit masks inside a euint64 (bit i = row * 6 + col).
contract RadarDuel is RadarDuelConfig {
    // ---------------------------------------------------------------------------------------------
    // Rules
    // ---------------------------------------------------------------------------------------------
    uint8 public constant SIZE = 6;
    uint8 public constant CELLS = 36;
    uint64 public constant GRID_MASK = (uint64(1) << 36) - 1;
    uint8 public constant BASES = 3;
    uint8 public constant ENERGY_PER_TURN = 2;
    uint8 public constant MAX_ENERGY = 5;
    uint8 public constant SONAR_COST = 1;
    uint8 public constant TORPEDO_COST = 2;
    uint8 public constant DIVE_COST = 2;
    uint8 public constant MAX_DIVES = 2;
    /// @notice Turn limit per player. When reached, the commander who lost fewer bases wins.
    uint16 public constant MAX_ROUNDS = 30;
    uint256 public constant TURN_TIMEOUT = 5 minutes;
    /// @notice Pseudo address used for the onchain bot opponent.
    address public constant BOT = address(0xB07);

    uint8 public constant NO_WINNER = 255;
    uint8 public constant DRAW = 2;
    /// @notice `PendingStrike.cell` / `TorpedoFired.cell` value for a bot torpedo whose target is still encrypted.
    uint8 public constant SECRET_CELL = 255;

    enum Status {
        None,
        WaitingForOpponent,
        Active,
        Finished
    }

    struct Player {
        address addr;
        euint64 bases; // live bases (encrypted)
        euint64 decoy; // live decoy (encrypted)
        euint64 initialBases; // placement at game start, revealed at the end for verification
        euint64 initialDecoy;
        uint8 energy;
        uint8 divesLeft;
        uint8 basesLost;
        bool decoyLost;
        uint64 struck; // cells of THIS player's board that received a torpedo
        uint64 hitCells; // cells of THIS player's board where a base was destroyed
        uint64 decoyCells; // cells of THIS player's board where the decoy was destroyed
    }

    struct PendingStrike {
        bool active;
        uint8 attacker;
        uint8 cell;
        ebool hit;
        ebool decoyHit;
        ebool fleetDestroyed;
        // Bot shots: the target cell is drawn with encrypted randomness and only revealed on resolution.
        bool cellHidden;
        euint8 secretCell;
    }

    struct Game {
        Status status;
        bool vsBot;
        uint8 turn; // index of the player whose turn it is
        uint8 winner;
        uint16 round; // increments every time a turn ends
        uint64 lastActionAt;
        uint64 startBlock; // lets frontends fetch the game's event log cheaply
        PendingStrike pending;
    }

    struct Scan {
        uint8 center;
        uint16 round;
        ebool result;
    }

    uint256 public gameCount;
    mapping(uint256 => Game) private _games;
    mapping(uint256 => Player[2]) private _players;
    mapping(uint256 => mapping(uint8 => Scan[])) private _scans;
    mapping(address => uint256[]) private _gamesOf;

    // ---------------------------------------------------------------------------------------------
    // Events
    // ---------------------------------------------------------------------------------------------
    event GameCreated(uint256 indexed gameId, address indexed creator, bool vsBot);
    event GameStarted(uint256 indexed gameId, address indexed player0, address indexed player1);
    event SonarPing(uint256 indexed gameId, uint8 indexed player, uint8 center, bytes32 result);
    event TorpedoFired(uint256 indexed gameId, uint8 indexed attacker, uint8 cell);
    event StrikeResolved(
        uint256 indexed gameId,
        uint8 indexed attacker,
        uint8 cell,
        bool hit,
        bool decoyHit,
        bool fleetDestroyed
    );
    event Dived(uint256 indexed gameId, uint8 indexed player);
    event TurnStarted(uint256 indexed gameId, uint8 indexed player, uint16 round);
    event GameOver(uint256 indexed gameId, uint8 winner);

    // ---------------------------------------------------------------------------------------------
    // Errors
    // ---------------------------------------------------------------------------------------------
    error InvalidGame();
    error NotYourTurn();
    error WrongStatus();
    error StrikePending();
    error NoStrikePending();
    error NotEnoughEnergy();
    error NoDivesLeft();
    error InvalidCell();
    error CannotJoinOwnGame();
    error TimeoutNotReached();
    error NotAllowed();

    // ---------------------------------------------------------------------------------------------
    // Lobby
    // ---------------------------------------------------------------------------------------------

    /// @notice Creates a game and places the creator's fleet.
    /// @param b0 b1 b2 encrypted cell indices (0..35) of the three bases
    /// @param d encrypted cell index of the decoy
    function createGame(
        bool vsBot,
        externalEuint8 b0,
        externalEuint8 b1,
        externalEuint8 b2,
        externalEuint8 d,
        bytes calldata proof
    ) external returns (uint256 gameId) {
        gameId = ++gameCount;
        Game storage g = _games[gameId];
        g.winner = NO_WINNER;
        g.vsBot = vsBot;

        _placeFleet(_players[gameId][0], msg.sender, b0, b1, b2, d, proof);
        _gamesOf[msg.sender].push(gameId);
        emit GameCreated(gameId, msg.sender, vsBot);

        if (vsBot) {
            _placeBotFleet(_players[gameId][1]);
            _start(gameId);
        } else {
            g.status = Status.WaitingForOpponent;
        }
    }

    /// @notice Joins an open game and places the joiner's fleet.
    function joinGame(
        uint256 gameId,
        externalEuint8 b0,
        externalEuint8 b1,
        externalEuint8 b2,
        externalEuint8 d,
        bytes calldata proof
    ) external {
        Game storage g = _games[gameId];
        if (g.status != Status.WaitingForOpponent) revert WrongStatus();
        if (_players[gameId][0].addr == msg.sender) revert CannotJoinOwnGame();

        _placeFleet(_players[gameId][1], msg.sender, b0, b1, b2, d, proof);
        _gamesOf[msg.sender].push(gameId);
        _start(gameId);
    }

    // ---------------------------------------------------------------------------------------------
    // Actions
    // ---------------------------------------------------------------------------------------------

    /// @notice Pings a 3x3 area centered on `center` of the opponent's board.
    ///         The encrypted answer can only be decrypted by the caller.
    function sonar(uint256 gameId, uint8 center) external {
        uint8 me = _beginAction(gameId, SONAR_COST);
        if (center >= CELLS) revert InvalidCell();

        Player storage enemy = _players[gameId][1 - me];
        euint64 signals = FHE.or(enemy.bases, enemy.decoy);
        ebool found = FHE.ne(FHE.and(signals, _areaMask(center)), uint64(0));

        FHE.allowThis(found);
        FHE.allow(found, msg.sender);

        _scans[gameId][me].push(Scan({center: center, round: _games[gameId].round, result: found}));
        emit SonarPing(gameId, me, center, FHE.toBytes32(found));
    }

    /// @notice Fires a torpedo at `cell` on the opponent's board.
    ///         The result is made publicly decryptable and must be finalized with `resolveStrike`.
    function torpedo(uint256 gameId, uint8 cell) external {
        uint8 me = _beginAction(gameId, TORPEDO_COST);
        if (cell >= CELLS) revert InvalidCell();
        _fire(gameId, me, cell);
    }

    /// @notice Secretly moves one of your bases from `from` to `to`.
    ///         An invalid move (no base at `from`, or `to` occupied / off-grid) silently does nothing,
    ///         so the opponent cannot learn anything from the outcome.
    function dive(uint256 gameId, externalEuint8 from, externalEuint8 to, bytes calldata proof) external {
        uint8 me = _beginAction(gameId, DIVE_COST);
        Player storage p = _players[gameId][me];
        if (p.divesLeft == 0) revert NoDivesLeft();
        p.divesLeft -= 1;

        euint64 one = FHE.asEuint64(1);
        euint64 fromBit = FHE.shl(one, FHE.fromExternal(from, proof));
        euint64 toBit = FHE.and(FHE.shl(one, FHE.fromExternal(to, proof)), GRID_MASK);

        ebool hasBase = FHE.ne(FHE.and(p.bases, fromBit), uint64(0));
        ebool targetFree = FHE.eq(FHE.and(p.bases, toBit), uint64(0));
        ebool onGrid = FHE.ne(toBit, uint64(0));
        ebool valid = FHE.and(FHE.and(hasBase, targetFree), onGrid);

        euint64 moved = FHE.or(FHE.xor(p.bases, fromBit), toBit);
        p.bases = FHE.select(valid, moved, p.bases);
        FHE.allowThis(p.bases);
        FHE.allow(p.bases, msg.sender);

        emit Dived(gameId, me);
    }

    /// @notice Ends the caller's turn. In bot games the bot immediately fires back.
    function endTurn(uint256 gameId) external {
        Game storage g = _games[gameId];
        if (g.status != Status.Active) revert WrongStatus();
        if (g.pending.active) revert StrikePending();
        if (_players[gameId][g.turn].addr != msg.sender) revert NotYourTurn();
        _nextTurn(gameId);
    }

    /// @notice Finalizes a pending torpedo strike with the KMS-signed public decryption.
    ///         Anyone can call it (the frontend does it automatically).
    /// @param cleartexts abi.encode(bool hit, bool decoyHit, bool fleetDestroyed), plus `uint8 cell` when the
    ///        strike's cell is hidden (bot torpedoes)
    function resolveStrike(uint256 gameId, bytes calldata cleartexts, bytes calldata decryptionProof) external {
        Game storage g = _games[gameId];
        PendingStrike memory s = g.pending;
        if (!s.active) revert NoStrikePending();

        bytes32[] memory handles = new bytes32[](s.cellHidden ? 4 : 3);
        handles[0] = FHE.toBytes32(s.hit);
        handles[1] = FHE.toBytes32(s.decoyHit);
        handles[2] = FHE.toBytes32(s.fleetDestroyed);
        if (s.cellHidden) handles[3] = FHE.toBytes32(s.secretCell);
        FHE.checkSignatures(handles, cleartexts, decryptionProof);

        bool hit;
        bool decoyHit;
        bool destroyed;
        uint8 cell = s.cell;
        if (s.cellHidden) {
            (hit, decoyHit, destroyed, cell) = abi.decode(cleartexts, (bool, bool, bool, uint8));
        } else {
            (hit, decoyHit, destroyed) = abi.decode(cleartexts, (bool, bool, bool));
        }
        delete g.pending;

        Player storage target = _players[gameId][1 - s.attacker];
        uint64 bit = uint64(1) << cell;
        if (s.cellHidden) target.struck |= bit;
        if (hit) {
            target.basesLost += 1;
            target.hitCells |= bit;
        }
        if (decoyHit) {
            target.decoyLost = true;
            target.decoyCells |= bit;
        }
        emit StrikeResolved(gameId, s.attacker, cell, hit, decoyHit, destroyed);

        g.lastActionAt = uint64(block.timestamp);
        if (destroyed) {
            _finish(gameId, s.attacker);
        } else if (g.vsBot && s.attacker == 1) {
            // the bot's turn is a single torpedo
            _nextTurn(gameId);
        }
    }

    /// @notice Claims victory when the opponent has not acted for TURN_TIMEOUT.
    function claimTimeout(uint256 gameId) external {
        Game storage g = _games[gameId];
        if (g.status != Status.Active || g.vsBot) revert WrongStatus();
        if (g.pending.active) revert StrikePending();
        uint8 waiting = 1 - g.turn;
        if (_players[gameId][waiting].addr != msg.sender) revert NotAllowed();
        if (block.timestamp <= g.lastActionAt + TURN_TIMEOUT) revert TimeoutNotReached();
        _finish(gameId, waiting);
    }

    // ---------------------------------------------------------------------------------------------
    // Views
    // ---------------------------------------------------------------------------------------------

    function getGame(uint256 gameId) external view returns (Game memory) {
        return _games[gameId];
    }

    function getPlayer(uint256 gameId, uint8 index) external view returns (Player memory) {
        return _players[gameId][index];
    }

    function getScans(uint256 gameId, uint8 index) external view returns (Scan[] memory) {
        return _scans[gameId][index];
    }

    function gamesOf(address account) external view returns (uint256[] memory) {
        return _gamesOf[account];
    }

    /// @notice 3x3 area mask around `center`, clipped to the grid.
    function areaMask(uint8 center) external pure returns (uint64) {
        return _areaMask(center);
    }

    // ---------------------------------------------------------------------------------------------
    // Internals
    // ---------------------------------------------------------------------------------------------

    function _placeFleet(
        Player storage p,
        address owner,
        externalEuint8 b0,
        externalEuint8 b1,
        externalEuint8 b2,
        externalEuint8 d,
        bytes calldata proof
    ) private {
        // Indices outside the grid are discarded, and duplicates collapse into one base.
        // Both only make the cheater's own fleet smaller, so no extra validation is needed.
        euint64 bases = FHE.or(
            FHE.or(_bit(FHE.fromExternal(b0, proof)), _bit(FHE.fromExternal(b1, proof))),
            _bit(FHE.fromExternal(b2, proof))
        );
        bases = FHE.and(bases, GRID_MASK);
        euint64 decoy = FHE.and(_bit(FHE.fromExternal(d, proof)), GRID_MASK);
        _setFleet(p, owner, bases, decoy);
    }

    /// @dev Three distinct random cells for the bot, plus a random decoy. Nobody can see them.
    ///      Draws are 16-bit before the modulo, so the bias towards low cells is below 0.06%.
    function _placeBotFleet(Player storage p) private {
        euint8 c0 = _randBelow(CELLS);
        euint8 c1 = FHE.rem(FHE.add(c0, FHE.add(_randBelow(CELLS - 1), 1)), CELLS);
        euint8 c2 = FHE.rem(FHE.add(c0, FHE.add(_randBelow(CELLS - 1), 1)), CELLS);
        // c2 != c0 by construction. Nudge it past c1 (and then past c0) if needed.
        c2 = FHE.select(FHE.eq(c2, c1), FHE.rem(FHE.add(c2, 1), CELLS), c2);
        c2 = FHE.select(FHE.eq(c2, c0), FHE.rem(FHE.add(c2, 1), CELLS), c2);

        euint64 bases = FHE.or(FHE.or(_bit(c0), _bit(c1)), _bit(c2));
        euint64 decoy = _bit(_randBelow(CELLS));
        _setFleet(p, BOT, bases, decoy);
    }

    function _setFleet(Player storage p, address owner, euint64 bases, euint64 decoy) private {
        p.addr = owner;
        p.bases = bases;
        p.decoy = decoy;
        p.initialBases = bases;
        p.initialDecoy = decoy;
        p.divesLeft = MAX_DIVES;
        FHE.allowThis(bases);
        FHE.allowThis(decoy);
        if (owner != BOT) {
            FHE.allow(bases, owner);
            FHE.allow(decoy, owner);
        }
    }

    function _bit(euint8 index) private returns (euint64) {
        return FHE.shl(FHE.asEuint64(1), index);
    }

    /// @dev Encrypted uniform-ish random value in [0, n), n <= 255.
    function _randBelow(uint8 n) private returns (euint8) {
        return FHE.asEuint8(FHE.rem(FHE.randEuint16(), uint16(n)));
    }

    function _start(uint256 gameId) private {
        Game storage g = _games[gameId];
        g.status = Status.Active;
        g.turn = 0;
        g.lastActionAt = uint64(block.timestamp);
        g.startBlock = uint64(block.number);
        _players[gameId][0].energy = ENERGY_PER_TURN;
        emit GameStarted(gameId, _players[gameId][0].addr, _players[gameId][1].addr);
        emit TurnStarted(gameId, 0, 0);
    }

    /// @dev Checks that the caller can act now and spends `cost` energy. Returns the caller's index.
    function _beginAction(uint256 gameId, uint8 cost) private returns (uint8 me) {
        Game storage g = _games[gameId];
        if (g.status != Status.Active) revert WrongStatus();
        if (g.pending.active) revert StrikePending();
        me = g.turn;
        Player storage p = _players[gameId][me];
        if (p.addr != msg.sender) revert NotYourTurn();
        if (p.energy < cost) revert NotEnoughEnergy();
        p.energy -= cost;
        g.lastActionAt = uint64(block.timestamp);
    }

    function _fire(uint256 gameId, uint8 attacker, uint8 cell) private {
        Player storage target = _players[gameId][1 - attacker];
        uint64 bit = uint64(1) << cell;

        ebool hit = FHE.ne(FHE.and(target.bases, bit), uint64(0));
        ebool decoyHit = FHE.ne(FHE.and(target.decoy, bit), uint64(0));
        target.bases = FHE.and(target.bases, ~bit);
        target.decoy = FHE.and(target.decoy, ~bit);
        ebool destroyed = FHE.eq(target.bases, uint64(0));

        FHE.allowThis(target.bases);
        FHE.allowThis(target.decoy);
        if (target.addr != BOT) {
            FHE.allow(target.bases, target.addr);
            FHE.allow(target.decoy, target.addr);
        }

        FHE.makePubliclyDecryptable(hit);
        FHE.makePubliclyDecryptable(decoyHit);
        FHE.makePubliclyDecryptable(destroyed);

        target.struck |= bit;
        _games[gameId].pending = PendingStrike({
            active: true,
            attacker: attacker,
            cell: cell,
            hit: hit,
            decoyHit: decoyHit,
            fleetDestroyed: destroyed,
            cellHidden: false,
            secretCell: euint8.wrap(0)
        });
        emit TorpedoFired(gameId, attacker, cell);
    }

    function _nextTurn(uint256 gameId) private {
        Game storage g = _games[gameId];
        g.round += 1;
        g.lastActionAt = uint64(block.timestamp);

        if (g.round >= MAX_ROUNDS * 2) {
            uint8 lost0 = _players[gameId][0].basesLost;
            uint8 lost1 = _players[gameId][1].basesLost;
            _finish(gameId, lost0 == lost1 ? DRAW : (lost0 < lost1 ? 0 : 1));
            return;
        }

        g.turn = 1 - g.turn;
        Player storage p = _players[gameId][g.turn];
        uint8 e = p.energy + ENERGY_PER_TURN;
        p.energy = e > MAX_ENERGY ? MAX_ENERGY : e;
        emit TurnStarted(gameId, g.turn, g.round);

        if (g.vsBot && g.turn == 1) {
            _botFire(gameId);
        }
    }

    /// @dev The bot fires at a cell it has not struck yet, chosen with FHE randomness: nobody (player,
    ///      validator, or the bot's own transaction sender) can predict or steer the target before the
    ///      torpedo is in the water. The cell is revealed with the strike result and checked against the
    ///      KMS signature in `resolveStrike`.
    function _botFire(uint256 gameId) private {
        Player storage target = _players[gameId][0];
        euint8 cell = _randomUnstruck(target.struck);

        euint64 bit = _bit(cell);
        ebool hit = FHE.ne(FHE.and(target.bases, bit), uint64(0));
        ebool decoyHit = FHE.ne(FHE.and(target.decoy, bit), uint64(0));
        euint64 keep = FHE.not(bit);
        target.bases = FHE.and(target.bases, keep);
        target.decoy = FHE.and(target.decoy, keep);
        ebool destroyed = FHE.eq(target.bases, uint64(0));

        FHE.allowThis(target.bases);
        FHE.allowThis(target.decoy);
        FHE.allow(target.bases, target.addr);
        FHE.allow(target.decoy, target.addr);

        FHE.makePubliclyDecryptable(hit);
        FHE.makePubliclyDecryptable(decoyHit);
        FHE.makePubliclyDecryptable(destroyed);
        FHE.makePubliclyDecryptable(cell);

        _games[gameId].pending = PendingStrike({
            active: true,
            attacker: 1,
            cell: SECRET_CELL,
            hit: hit,
            decoyHit: decoyHit,
            fleetDestroyed: destroyed,
            cellHidden: true,
            secretCell: cell
        });
        emit TorpedoFired(gameId, 1, SECRET_CELL);
    }

    /// @dev Encrypted, uniformly random cell among those not in `struck` (any cell if all are struck).
    ///      With the open cells o_0 < o_1 < ... and the struck cells s_0 < s_1 < ..., the r-th open cell is
    ///      o_r = r + #{j : k_j <= r} where k_j = s_j - j is the number of open cells below s_j.
    ///      That costs one encrypted comparison per struck cell, instead of one per open cell.
    function _randomUnstruck(uint64 struck) private returns (euint8) {
        uint8 n = CELLS;
        for (uint8 c = 0; c < CELLS; c++) {
            if (struck & (uint64(1) << c) != 0) n--;
        }
        if (n == 0) return _randBelow(CELLS); // bases may have dived back into struck cells

        euint8 r = _randBelow(n);
        euint8[] memory terms = new euint8[](CELLS);
        uint8 count;
        uint8 always; // struck cells below the first open cell always shift the pick
        uint8 j;
        for (uint8 c = 0; c < CELLS; c++) {
            if (struck & (uint64(1) << c) == 0) continue;
            uint8 k = c - j;
            j++;
            if (k == 0) always++;
            else if (k < n) terms[count++] = FHE.asEuint8(FHE.ge(r, k));
            // k == n: struck cells after the last open cell never shift the pick
        }
        // balanced sum keeps the dependency depth logarithmic
        for (uint8 width = count; width > 1; width = (width + 1) / 2) {
            uint8 half = width / 2;
            for (uint8 i = 0; i < half; i++) terms[i] = FHE.add(terms[2 * i], terms[2 * i + 1]);
            if (width % 2 == 1) terms[half] = terms[width - 1];
        }
        euint8 cell = count == 0 ? r : FHE.add(r, terms[0]);
        return always == 0 ? cell : FHE.add(cell, always);
    }

    function _finish(uint256 gameId, uint8 winner) private {
        Game storage g = _games[gameId];
        g.status = Status.Finished;
        g.winner = winner;
        delete g.pending;

        // Reveal both boards so anyone can verify the whole game afterwards.
        for (uint8 i = 0; i < 2; i++) {
            Player storage p = _players[gameId][i];
            FHE.makePubliclyDecryptable(p.initialBases);
            FHE.makePubliclyDecryptable(p.initialDecoy);
            FHE.makePubliclyDecryptable(p.bases);
        }
        emit GameOver(gameId, winner);
    }

    function _areaMask(uint8 center) private pure returns (uint64 mask) {
        int8 row = int8(center / SIZE);
        int8 col = int8(center % SIZE);
        for (int8 dr = -1; dr <= 1; dr++) {
            for (int8 dc = -1; dc <= 1; dc++) {
                int8 r = row + dr;
                int8 c = col + dc;
                if (r >= 0 && r < int8(SIZE) && c >= 0 && c < int8(SIZE)) {
                    mask |= uint64(1) << uint8(r * int8(SIZE) + c);
                }
            }
        }
    }
}
