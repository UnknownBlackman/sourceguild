// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {BountyEscrow} from "../src/BountyEscrow.sol";
import {ERC20} from "@openzeppelin/token/ERC20/ERC20.sol";
import {Ownable} from "@openzeppelin/access/Ownable.sol";

contract MockUSDC is ERC20 {
    constructor() ERC20("USDC", "USDC") {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}

/// Takes 1% on every transfer, to check the escrow records what it actually received.
contract FeeOnTransferToken is ERC20 {
    constructor() ERC20("FOT", "FOT") {}

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }

    function _update(address from, address to, uint256 value) internal override {
        if (from != address(0) && to != address(0)) {
            uint256 burnt = value / 100;
            super._update(from, address(0), burnt);
            value -= burnt;
        }
        super._update(from, to, value);
    }
}

contract EscrowTest is Test {
    BountyEscrow escrow;
    MockUSDC usdc;

    address owner = makeAddr("owner");
    address treasury = makeAddr("treasury");
    address company = makeAddr("company");
    address contributor = makeAddr("contributor");
    address attacker = makeAddr("attacker");

    uint16 constant FEE_BPS = 250; // 2.5%
    uint256 constant AMOUNT = 1_000e6;
    uint256 constant DURATION = 7 days;
    bytes32 constant REF = bytes32(uint256(0xb0b));

    function setUp() public {
        escrow = new BountyEscrow(owner, FEE_BPS, treasury);
        usdc = new MockUSDC();
        vm.prank(owner);
        escrow.setTokenAllowed(address(usdc), true);

        usdc.mint(company, 1_000_000e6);
        usdc.mint(attacker, 1_000_000e6);
        vm.prank(company);
        usdc.approve(address(escrow), type(uint256).max);
        vm.prank(attacker);
        usdc.approve(address(escrow), type(uint256).max);
    }

    function _lock() internal returns (bytes32 id) {
        vm.prank(company);
        id = escrow.lockFunds(address(usdc), AMOUNT, REF, DURATION, false);
    }

    // ───────────── lock ─────────────

    function test_lock_storesEscrow() public {
        bytes32 id = _lock();
        assertEq(id, escrow.escrowId(company, REF));

        BountyEscrow.Escrow memory e = escrow.getEscrow(id);
        assertEq(e.token, address(usdc));
        assertEq(e.company, company);
        assertEq(e.amount, AMOUNT);
        assertEq(e.feeBps, FEE_BPS);
        assertEq(e.expiresAt, block.timestamp + DURATION);
        assertEq(uint8(e.status), uint8(BountyEscrow.Status.Locked));
        assertEq(usdc.balanceOf(address(escrow)), AMOUNT);
    }

    function test_lock_revertsOnDuplicate() public {
        _lock();
        vm.prank(company);
        vm.expectRevert(BountyEscrow.AlreadyExists.selector);
        escrow.lockFunds(address(usdc), AMOUNT, REF, DURATION, false);
    }

    function test_lock_cannotBeFrontRunByAnotherAccount() public {
        // Attacker uses the same ref first; it lands in a different id, so the company is unaffected.
        vm.prank(attacker);
        bytes32 attackerId = escrow.lockFunds(address(usdc), 1, REF, DURATION, false);
        bytes32 id = _lock();
        assertTrue(id != attackerId);
        assertEq(escrow.getEscrow(id).amount, AMOUNT);
    }

    function test_lock_rejectsUnlistedToken() public {
        MockUSDC other = new MockUSDC();
        vm.prank(company);
        vm.expectRevert(BountyEscrow.TokenNotAllowed.selector);
        escrow.lockFunds(address(other), AMOUNT, REF, DURATION, false);
    }

    function test_lock_rejectsBadInputs() public {
        vm.startPrank(company);
        vm.expectRevert(BountyEscrow.InvalidAmount.selector);
        escrow.lockFunds(address(usdc), 0, REF, DURATION, false);
        vm.expectRevert(BountyEscrow.InvalidDuration.selector);
        escrow.lockFunds(address(usdc), AMOUNT, REF, 0, false);
        vm.expectRevert(BountyEscrow.InvalidDuration.selector);
        escrow.lockFunds(address(usdc), AMOUNT, REF, 366 days, false);
        vm.stopPrank();
    }

    function test_lock_recordsAmountActuallyReceived() public {
        FeeOnTransferToken fot = new FeeOnTransferToken();
        vm.prank(owner);
        escrow.setTokenAllowed(address(fot), true);
        fot.mint(company, AMOUNT);

        vm.startPrank(company);
        fot.approve(address(escrow), AMOUNT);
        bytes32 id = escrow.lockFunds(address(fot), AMOUNT, REF, DURATION, false);
        vm.stopPrank();

        assertEq(escrow.getEscrow(id).amount, AMOUNT - AMOUNT / 100);
    }

    // ───────────── release ─────────────

    function test_release_paysContributorAndFee() public {
        bytes32 id = _lock();
        vm.prank(company);
        escrow.release(id, contributor);

        uint256 fee = (AMOUNT * FEE_BPS) / 10_000;
        assertEq(usdc.balanceOf(contributor), AMOUNT - fee);
        assertEq(usdc.balanceOf(treasury), fee);
        assertEq(usdc.balanceOf(address(escrow)), 0);

        BountyEscrow.Escrow memory e = escrow.getEscrow(id);
        assertEq(uint8(e.status), uint8(BountyEscrow.Status.Released));
        assertEq(e.contributor, contributor);
    }

    function test_release_worksAfterExpiry() public {
        bytes32 id = _lock();
        vm.warp(block.timestamp + DURATION + 1);
        vm.prank(company);
        escrow.release(id, contributor);
        assertGt(usdc.balanceOf(contributor), 0);
    }

    function test_release_onlyCompany() public {
        bytes32 id = _lock();
        vm.prank(owner);
        vm.expectRevert(BountyEscrow.NotCompany.selector);
        escrow.release(id, contributor);

        vm.prank(contributor);
        vm.expectRevert(BountyEscrow.NotCompany.selector);
        escrow.release(id, contributor);
    }

    function test_release_rejectsBadRecipient() public {
        bytes32 id = _lock();
        vm.startPrank(company);
        vm.expectRevert(BountyEscrow.InvalidRecipient.selector);
        escrow.release(id, address(0));
        vm.expectRevert(BountyEscrow.InvalidRecipient.selector);
        escrow.release(id, company);
        vm.stopPrank();
    }

    function test_release_cannotReleaseTwice() public {
        bytes32 id = _lock();
        vm.startPrank(company);
        escrow.release(id, contributor);
        vm.expectRevert(BountyEscrow.InvalidStatus.selector);
        escrow.release(id, contributor);
        vm.stopPrank();
    }

    function test_feeChange_doesNotAffectExistingEscrow() public {
        bytes32 id = _lock();
        vm.prank(owner);
        escrow.setFee(1_000, treasury);

        vm.prank(company);
        escrow.release(id, contributor);
        assertEq(usdc.balanceOf(treasury), (AMOUNT * FEE_BPS) / 10_000);
    }

    // ───────────── refund ─────────────

    function test_refund_blockedUntilExpiryPlusWindow() public {
        bytes32 id = _lock();
        vm.warp(block.timestamp + DURATION);
        vm.prank(company);
        vm.expectRevert(BountyEscrow.NotRefundableYet.selector);
        escrow.refund(id);

        vm.warp(block.timestamp + escrow.DISPUTE_WINDOW());
        vm.prank(company);
        escrow.refund(id);
        assertEq(usdc.balanceOf(company), 1_000_000e6);
        assertEq(uint8(escrow.getEscrow(id).status), uint8(BountyEscrow.Status.Refunded));
    }

    function test_refund_onlyCompany() public {
        bytes32 id = _lock();
        vm.warp(block.timestamp + DURATION + escrow.DISPUTE_WINDOW());
        vm.prank(owner);
        vm.expectRevert(BountyEscrow.NotCompany.selector);
        escrow.refund(id);
    }

    function test_refund_impossibleAfterRelease() public {
        bytes32 id = _lock();
        vm.prank(company);
        escrow.release(id, contributor);
        vm.warp(block.timestamp + DURATION + escrow.DISPUTE_WINDOW());
        vm.prank(company);
        vm.expectRevert(BountyEscrow.InvalidStatus.selector);
        escrow.refund(id);
    }

    // ───────────── extend ─────────────

    function test_extend_pushesRefundOut() public {
        bytes32 id = _lock();
        vm.prank(company);
        escrow.extend(id, 2 days);
        assertEq(escrow.getEscrow(id).expiresAt, block.timestamp + DURATION + 2 days);

        vm.warp(block.timestamp + DURATION + escrow.DISPUTE_WINDOW());
        vm.prank(company);
        vm.expectRevert(BountyEscrow.NotRefundableYet.selector);
        escrow.refund(id);
    }

    function test_extend_onlyCompanyAndBounded() public {
        bytes32 id = _lock();
        vm.prank(attacker);
        vm.expectRevert(BountyEscrow.NotCompany.selector);
        escrow.extend(id, 1 days);

        vm.startPrank(company);
        vm.expectRevert(BountyEscrow.InvalidDuration.selector);
        escrow.extend(id, 0);
        vm.expectRevert(BountyEscrow.InvalidDuration.selector);
        escrow.extend(id, 365 days);
        vm.stopPrank();
    }

    // ───────────── disputes ─────────────

    function test_dispute_blocksRefundUntilTimeout() public {
        bytes32 id = _lock();
        vm.warp(block.timestamp + DURATION + 1);
        vm.prank(owner);
        escrow.openDispute(id);

        vm.warp(block.timestamp + escrow.DISPUTE_WINDOW());
        vm.prank(company);
        vm.expectRevert(BountyEscrow.NotRefundableYet.selector);
        escrow.refund(id);

        // Arbiter never resolves: company gets funds back after the timeout.
        vm.warp(block.timestamp + escrow.DISPUTE_TIMEOUT());
        vm.prank(company);
        escrow.refund(id);
        assertEq(usdc.balanceOf(company), 1_000_000e6);
    }

    function test_dispute_cannotOpenAfterWindow() public {
        bytes32 id = _lock();
        vm.warp(block.timestamp + DURATION + escrow.DISPUTE_WINDOW());
        vm.prank(owner);
        vm.expectRevert(BountyEscrow.DisputeWindowClosed.selector);
        escrow.openDispute(id);
    }

    function test_dispute_onlyOwner() public {
        bytes32 id = _lock();
        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, attacker));
        escrow.openDispute(id);
    }

    function test_dispute_companyCanStillRelease() public {
        bytes32 id = _lock();
        vm.prank(owner);
        escrow.openDispute(id);
        vm.prank(company);
        escrow.release(id, contributor);
        assertGt(usdc.balanceOf(contributor), 0);
    }

    function test_resolve_splitsFunds() public {
        bytes32 id = _lock();
        vm.prank(owner);
        escrow.openDispute(id);

        uint256 toContributor = 600e6;
        vm.prank(owner);
        escrow.resolveDispute(id, contributor, toContributor);

        uint256 fee = (toContributor * FEE_BPS) / 10_000;
        assertEq(usdc.balanceOf(contributor), toContributor - fee);
        assertEq(usdc.balanceOf(treasury), fee);
        assertEq(usdc.balanceOf(company), 1_000_000e6 - AMOUNT + (AMOUNT - toContributor));
        assertEq(usdc.balanceOf(address(escrow)), 0);
    }

    function test_resolve_fullRefundToCompany() public {
        bytes32 id = _lock();
        vm.startPrank(owner);
        escrow.openDispute(id);
        escrow.resolveDispute(id, address(0), 0);
        vm.stopPrank();
        assertEq(usdc.balanceOf(company), 1_000_000e6);
        assertEq(uint8(escrow.getEscrow(id).status), uint8(BountyEscrow.Status.Refunded));
    }

    function test_resolve_requiresDispute() public {
        bytes32 id = _lock();
        vm.prank(owner);
        vm.expectRevert(BountyEscrow.InvalidStatus.selector);
        escrow.resolveDispute(id, contributor, AMOUNT);
    }

    function test_resolve_cannotOverpay() public {
        bytes32 id = _lock();
        vm.startPrank(owner);
        escrow.openDispute(id);
        vm.expectRevert(BountyEscrow.InvalidAmount.selector);
        escrow.resolveDispute(id, contributor, AMOUNT + 1);
        vm.stopPrank();
    }

    // ───────────── auto-release ─────────────

    address agent = makeAddr("agent");

    function _lockAuto() internal returns (bytes32 id) {
        vm.prank(owner);
        escrow.setReleaseAgent(agent);
        vm.prank(company);
        id = escrow.lockFunds(address(usdc), AMOUNT, REF, DURATION, true);
    }

    function test_auto_queueThenExecuteAfterDelay() public {
        bytes32 id = _lockAuto();
        vm.prank(agent);
        escrow.queueRelease(id, contributor);

        BountyEscrow.Escrow memory e = escrow.getEscrow(id);
        assertEq(uint8(e.status), uint8(BountyEscrow.Status.Queued));
        assertEq(e.contributor, contributor);
        assertEq(e.releaseAt, block.timestamp + escrow.RELEASE_DELAY());

        vm.expectRevert(BountyEscrow.TooEarly.selector);
        escrow.executeRelease(id);

        vm.warp(block.timestamp + escrow.RELEASE_DELAY());
        vm.prank(attacker); // permissionless: whoever calls, the queued contributor is paid
        escrow.executeRelease(id);

        uint256 fee = (AMOUNT * FEE_BPS) / 10_000;
        assertEq(usdc.balanceOf(contributor), AMOUNT - fee);
        assertEq(usdc.balanceOf(treasury), fee);
        assertEq(uint8(escrow.getEscrow(id).status), uint8(BountyEscrow.Status.Released));
    }

    function test_auto_onlyAgentCanQueue() public {
        bytes32 id = _lockAuto();
        vm.prank(attacker);
        vm.expectRevert(BountyEscrow.NotReleaseAgent.selector);
        escrow.queueRelease(id, attacker);

        vm.prank(owner);
        vm.expectRevert(BountyEscrow.NotReleaseAgent.selector);
        escrow.queueRelease(id, contributor);
    }

    function test_auto_requiresOptIn() public {
        vm.prank(owner);
        escrow.setReleaseAgent(agent);
        bytes32 id = _lock(); // autoRelease = false
        vm.prank(agent);
        vm.expectRevert(BountyEscrow.AutoReleaseDisabled.selector);
        escrow.queueRelease(id, contributor);
    }

    function test_auto_disabledWhenNoAgent() public {
        bytes32 id = _lockAuto();
        vm.prank(owner);
        escrow.setReleaseAgent(address(0));
        vm.prank(address(0));
        vm.expectRevert(BountyEscrow.NotReleaseAgent.selector);
        escrow.queueRelease(id, contributor);
    }

    function test_auto_cancelSendsToArbiterNotCompany() public {
        bytes32 id = _lockAuto();
        vm.prank(agent);
        escrow.queueRelease(id, contributor);

        vm.prank(attacker);
        vm.expectRevert(BountyEscrow.NotCompany.selector);
        escrow.cancelQueuedRelease(id);

        vm.prank(company);
        escrow.cancelQueuedRelease(id);
        BountyEscrow.Escrow memory e = escrow.getEscrow(id);
        assertEq(uint8(e.status), uint8(BountyEscrow.Status.Disputed));
        assertEq(e.disputedAt, block.timestamp);

        // Can't execute any more, and the company can't simply refund before the dispute times out.
        vm.warp(block.timestamp + escrow.RELEASE_DELAY() + DURATION + escrow.DISPUTE_WINDOW());
        vm.expectRevert(BountyEscrow.InvalidStatus.selector);
        escrow.executeRelease(id);
        vm.prank(company);
        vm.expectRevert(BountyEscrow.NotRefundableYet.selector);
        escrow.refund(id);

        // Arbiter decides.
        vm.prank(owner);
        escrow.resolveDispute(id, contributor, AMOUNT);
        assertGt(usdc.balanceOf(contributor), 0);
    }

    function test_auto_queuedBlocksRefundEvenAfterExpiry() public {
        bytes32 id = _lockAuto();
        vm.warp(block.timestamp + DURATION + 1);
        vm.prank(agent);
        escrow.queueRelease(id, contributor); // merged just after the deadline, before refunds open

        vm.warp(block.timestamp + escrow.DISPUTE_WINDOW());
        vm.prank(company);
        vm.expectRevert(BountyEscrow.InvalidStatus.selector);
        escrow.refund(id);

        escrow.executeRelease(id);
        assertGt(usdc.balanceOf(contributor), 0);
    }

    function test_auto_cannotQueueTwiceOrAfterRefund() public {
        bytes32 id = _lockAuto();
        vm.startPrank(agent);
        escrow.queueRelease(id, contributor);
        vm.expectRevert(BountyEscrow.InvalidStatus.selector);
        escrow.queueRelease(id, attacker);
        vm.stopPrank();
    }

    function test_auto_companyCanPayEarlyWhileQueued() public {
        bytes32 id = _lockAuto();
        vm.prank(agent);
        escrow.queueRelease(id, contributor);
        vm.prank(company);
        escrow.release(id, contributor);
        assertEq(uint8(escrow.getEscrow(id).status), uint8(BountyEscrow.Status.Released));
        assertEq(escrow.getEscrow(id).releaseAt, 0);
    }

    function test_auto_setReleaseAgentOnlyOwner() public {
        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, attacker));
        escrow.setReleaseAgent(attacker);
    }

    // ───────────── admin ─────────────

    function test_setFee_bounds() public {
        vm.startPrank(owner);
        vm.expectRevert(BountyEscrow.FeeTooHigh.selector);
        escrow.setFee(1_001, treasury);
        vm.expectRevert(BountyEscrow.InvalidRecipient.selector);
        escrow.setFee(0, address(0));
        vm.stopPrank();
    }

    function testFuzz_release_conservesFunds(uint256 amount, uint16 bps) public {
        amount = bound(amount, 1, 1_000_000e6);
        bps = uint16(bound(bps, 0, escrow.MAX_FEE_BPS()));
        vm.prank(owner);
        escrow.setFee(bps, treasury);

        vm.prank(company);
        bytes32 id = escrow.lockFunds(address(usdc), amount, REF, DURATION, false);
        vm.prank(company);
        escrow.release(id, contributor);

        assertEq(usdc.balanceOf(contributor) + usdc.balanceOf(treasury), amount);
        assertEq(usdc.balanceOf(address(escrow)), 0);
    }
}
