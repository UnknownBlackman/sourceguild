// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {IERC20} from "@openzeppelin/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/access/Ownable2Step.sol";
import {ReentrancyGuard} from "@openzeppelin/utils/ReentrancyGuard.sol";

/**
 * @title SourceGuild Bounty Escrow
 * @notice Holds bounty rewards until the funding company approves a contributor.
 *
 * Trust model:
 *  - The company that funded a bounty is the only party that can release it, and
 *    approving a contributor IS the payout (one transaction).
 *  - The company can reclaim funds only after the bounty expires plus a
 *    DISPUTE_WINDOW, giving contributors who submitted in time a window to escalate.
 *  - The owner (platform arbiter) cannot move funds except to resolve a dispute it
 *    opened. Unresolved disputes time out after DISPUTE_TIMEOUT, after which the
 *    company can refund, so the arbiter can never lock funds forever.
 *  - Escrow ids are derived from (company, ref), so nobody can pre-claim or
 *    grief another company's bounty id.
 */
contract BountyEscrow is Ownable2Step, ReentrancyGuard {
    using SafeERC20 for IERC20;

    enum Status {
        None,
        Locked,
        Disputed,
        Released,
        Refunded
    }

    struct Escrow {
        address token;
        uint16 feeBps; // fee snapshot at lock time
        Status status;
        address company;
        uint64 expiresAt;
        address contributor;
        uint64 disputedAt;
        uint256 amount;
    }

    uint16 public constant MAX_FEE_BPS = 1_000; // 10%
    uint256 public constant MAX_DURATION = 365 days;
    uint256 public constant DISPUTE_WINDOW = 3 days;
    uint256 public constant DISPUTE_TIMEOUT = 30 days;

    mapping(bytes32 => Escrow) private _escrows;
    mapping(address => bool) public allowedTokens;

    uint16 public feeBps;
    address public feeRecipient;

    event FundsLocked(
        bytes32 indexed id,
        bytes32 indexed ref,
        address indexed company,
        address token,
        uint256 amount,
        uint256 expiresAt
    );
    event FundsReleased(bytes32 indexed id, address indexed contributor, uint256 payout, uint256 fee);
    event FundsRefunded(bytes32 indexed id, address indexed company, uint256 amount);
    event BountyExtended(bytes32 indexed id, uint256 newExpiresAt);
    event DisputeOpened(bytes32 indexed id);
    event DisputeResolved(
        bytes32 indexed id, address indexed contributor, uint256 contributorPayout, uint256 companyRefund, uint256 fee
    );
    event TokenAllowed(address indexed token, bool allowed);
    event FeeUpdated(uint16 feeBps, address feeRecipient);

    error TokenNotAllowed();
    error InvalidAmount();
    error InvalidDuration();
    error AlreadyExists();
    error NotCompany();
    error InvalidStatus();
    error InvalidRecipient();
    error NotRefundableYet();
    error DisputeWindowClosed();
    error FeeTooHigh();

    constructor(address initialOwner, uint16 initialFeeBps, address initialFeeRecipient) Ownable(initialOwner) {
        _setFee(initialFeeBps, initialFeeRecipient);
    }

    // ───────────────────────────── views ─────────────────────────────

    /// @notice The escrow id for a company's bounty reference (e.g. the backend UUID as bytes32).
    function escrowId(address company, bytes32 ref) public pure returns (bytes32) {
        return keccak256(abi.encode(company, ref));
    }

    function getEscrow(bytes32 id) external view returns (Escrow memory) {
        return _escrows[id];
    }

    // ─────────────────────────── company flow ───────────────────────────

    /**
     * @notice Lock `amount` of `token` for a bounty. Caller becomes the bounty's company.
     * @param ref Off-chain bounty reference; the escrow id is escrowId(msg.sender, ref).
     * @param duration Seconds until the bounty expires.
     */
    function lockFunds(address token, uint256 amount, bytes32 ref, uint256 duration)
        external
        nonReentrant
        returns (bytes32 id)
    {
        if (!allowedTokens[token]) revert TokenNotAllowed();
        if (amount == 0) revert InvalidAmount();
        if (duration == 0 || duration > MAX_DURATION) revert InvalidDuration();

        id = escrowId(msg.sender, ref);
        Escrow storage e = _escrows[id];
        if (e.status != Status.None) revert AlreadyExists();

        // Record what was actually received (defends against fee-on-transfer tokens).
        uint256 before = IERC20(token).balanceOf(address(this));
        IERC20(token).safeTransferFrom(msg.sender, address(this), amount);
        uint256 received = IERC20(token).balanceOf(address(this)) - before;
        if (received == 0) revert InvalidAmount();

        uint64 expiresAt = uint64(block.timestamp + duration);
        e.token = token;
        e.feeBps = feeBps;
        e.status = Status.Locked;
        e.company = msg.sender;
        e.expiresAt = expiresAt;
        e.amount = received;

        emit FundsLocked(id, ref, msg.sender, token, received, expiresAt);
    }

    /// @notice Approve `contributor` and pay them in one step. Allowed while locked or disputed.
    function release(bytes32 id, address contributor) external nonReentrant {
        Escrow storage e = _escrows[id];
        if (msg.sender != e.company) revert NotCompany();
        if (e.status != Status.Locked && e.status != Status.Disputed) revert InvalidStatus();
        if (contributor == address(0) || contributor == e.company) revert InvalidRecipient();

        e.status = Status.Released;
        e.contributor = contributor;

        (uint256 payout, uint256 fee) = _split(e.amount, e.feeBps);
        _payFee(e.token, fee);
        IERC20(e.token).safeTransfer(contributor, payout);

        emit FundsReleased(id, contributor, payout, fee);
    }

    /// @notice Reclaim funds after expiry + DISPUTE_WINDOW, or after a dispute times out.
    function refund(bytes32 id) external nonReentrant {
        Escrow storage e = _escrows[id];
        if (msg.sender != e.company) revert NotCompany();

        if (e.status == Status.Locked) {
            if (block.timestamp < uint256(e.expiresAt) + DISPUTE_WINDOW) revert NotRefundableYet();
        } else if (e.status == Status.Disputed) {
            if (block.timestamp < uint256(e.disputedAt) + DISPUTE_TIMEOUT) revert NotRefundableYet();
        } else {
            revert InvalidStatus();
        }

        e.status = Status.Refunded;
        IERC20(e.token).safeTransfer(e.company, e.amount);

        emit FundsRefunded(id, e.company, e.amount);
    }

    function extend(bytes32 id, uint256 extraTime) external {
        Escrow storage e = _escrows[id];
        if (msg.sender != e.company) revert NotCompany();
        if (e.status != Status.Locked) revert InvalidStatus();

        uint256 newExpiresAt = uint256(e.expiresAt) + extraTime;
        if (extraTime == 0 || newExpiresAt > block.timestamp + MAX_DURATION) revert InvalidDuration();
        e.expiresAt = uint64(newExpiresAt);

        emit BountyExtended(id, newExpiresAt);
    }

    // ─────────────────────────── arbiter flow ───────────────────────────

    /// @notice Freeze a bounty's refund path. Only before the company could refund.
    function openDispute(bytes32 id) external onlyOwner {
        Escrow storage e = _escrows[id];
        if (e.status != Status.Locked) revert InvalidStatus();
        if (block.timestamp >= uint256(e.expiresAt) + DISPUTE_WINDOW) revert DisputeWindowClosed();

        e.status = Status.Disputed;
        e.disputedAt = uint64(block.timestamp);

        emit DisputeOpened(id);
    }

    /**
     * @notice Settle a dispute: pay `contributorAmount` (gross, before fee) to `contributor`
     *         and return the rest to the company.
     */
    function resolveDispute(bytes32 id, address contributor, uint256 contributorAmount)
        external
        onlyOwner
        nonReentrant
    {
        Escrow storage e = _escrows[id];
        if (e.status != Status.Disputed) revert InvalidStatus();
        if (contributorAmount > e.amount) revert InvalidAmount();
        if (contributorAmount > 0 && (contributor == address(0) || contributor == e.company)) {
            revert InvalidRecipient();
        }

        uint256 companyRefund = e.amount - contributorAmount;
        e.contributor = contributor;
        e.status = contributorAmount > 0 ? Status.Released : Status.Refunded;

        (uint256 payout, uint256 fee) = _split(contributorAmount, e.feeBps);
        _payFee(e.token, fee);
        if (payout > 0) IERC20(e.token).safeTransfer(contributor, payout);
        if (companyRefund > 0) IERC20(e.token).safeTransfer(e.company, companyRefund);

        emit DisputeResolved(id, contributor, payout, companyRefund, fee);
    }

    // ──────────────────────────── admin ────────────────────────────

    function setTokenAllowed(address token, bool allowed) external onlyOwner {
        if (token == address(0)) revert TokenNotAllowed();
        allowedTokens[token] = allowed;
        emit TokenAllowed(token, allowed);
    }

    /// @notice Applies to escrows locked after this call only.
    function setFee(uint16 newFeeBps, address newFeeRecipient) external onlyOwner {
        _setFee(newFeeBps, newFeeRecipient);
    }

    // ─────────────────────────── internal ───────────────────────────

    function _setFee(uint16 newFeeBps, address newFeeRecipient) internal {
        if (newFeeBps > MAX_FEE_BPS) revert FeeTooHigh();
        // Always non-zero: older escrows keep their fee snapshot and must still be payable.
        if (newFeeRecipient == address(0)) revert InvalidRecipient();
        feeBps = newFeeBps;
        feeRecipient = newFeeRecipient;
        emit FeeUpdated(newFeeBps, newFeeRecipient);
    }

    function _split(uint256 gross, uint16 bps) internal pure returns (uint256 payout, uint256 fee) {
        fee = (gross * bps) / 10_000;
        payout = gross - fee;
    }

    function _payFee(address token, uint256 fee) internal {
        if (fee > 0) IERC20(token).safeTransfer(feeRecipient, fee);
    }
}
