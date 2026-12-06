// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {IAccessControl} from "@openzeppelin/access/IAccessControl.sol";
import {ContributionRegistry} from "../src/ContributionRegistry.sol";

contract ContributionRegistryTest is Test {
    ContributionRegistry reg;
    address admin = makeAddr("admin");
    address recorder = makeAddr("recorder");
    address stranger = makeAddr("stranger");

    // Three contributions → leaves.
    bytes32 a;
    bytes32 b;
    bytes32 c;

    function setUp() public {
        reg = new ContributionRegistry(admin, recorder);
        a = reg.leafOf(1001, 900, 1, bytes20(hex"aa"), 11, 1_760_000_000, 20);
        b = reg.leafOf(1002, 900, 2, bytes20(hex"bb"), 11, 1_760_000_100, 30);
        c = reg.leafOf(1003, 901, 7, bytes20(hex"cc"), 12, 1_760_000_200, 15);
    }

    /// Sorted-pair hashing, as OpenZeppelin's MerkleProof / StandardMerkleTree do.
    function _pair(bytes32 x, bytes32 y) internal pure returns (bytes32) {
        return x < y ? keccak256(abi.encode(x, y)) : keccak256(abi.encode(y, x));
    }

    /// Root of a 3-leaf tree ((a,b),c) with each leaf's proof.
    function _tree() internal view returns (bytes32 root, bytes32[] memory pa, bytes32[] memory pc) {
        bytes32 ab = _pair(a, b);
        root = _pair(ab, c);
        pa = new bytes32[](2);
        pa[0] = b;
        pa[1] = c;
        pc = new bytes32[](1);
        pc[0] = ab;
    }

    function test_AnchorAndVerify() public {
        (bytes32 root, bytes32[] memory pa, bytes32[] memory pc) = _tree();

        vm.expectEmit(true, true, false, true);
        emit ContributionRegistry.BatchAnchored(root, 1, 3, uint64(block.timestamp));
        vm.prank(recorder);
        reg.anchor(root, 3);

        assertTrue(reg.isAnchored(root));
        ContributionRegistry.Batch memory batch = reg.batches(root);
        assertEq(batch.count, 3);
        assertEq(batch.index, 1);
        assertEq(batch.anchoredAt, block.timestamp);
        assertEq(reg.batchCount(), 1);

        assertTrue(reg.verify(pa, root, a));
        assertTrue(reg.verify(pc, root, c));
        assertTrue(reg.verifyContribution(pa, root, 1001, 900, 1, bytes20(hex"aa"), 11, 1_760_000_000, 20));
    }

    function test_RejectsTamperedFields() public {
        (bytes32 root, bytes32[] memory pa,) = _tree();
        vm.prank(recorder);
        reg.anchor(root, 3);
        // Same PR, inflated XP.
        assertFalse(reg.verifyContribution(pa, root, 1001, 900, 1, bytes20(hex"aa"), 11, 1_760_000_000, 2000));
        // Someone else's author id.
        assertFalse(reg.verifyContribution(pa, root, 1001, 900, 1, bytes20(hex"aa"), 99, 1_760_000_000, 20));
    }

    function test_UnanchoredRootDoesNotVerify() public view {
        (bytes32 root, bytes32[] memory pa,) = _tree();
        assertFalse(reg.verify(pa, root, a));
    }

    function test_OnlyRecorderAnchors() public {
        vm.expectRevert(
            abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, stranger, reg.RECORDER_ROLE())
        );
        vm.prank(stranger);
        reg.anchor(keccak256("root"), 1);
    }

    function test_RootAnchoredOnce() public {
        bytes32 root = keccak256("root");
        vm.startPrank(recorder);
        reg.anchor(root, 1);
        vm.expectRevert(abi.encodeWithSelector(ContributionRegistry.AlreadyAnchored.selector, root));
        reg.anchor(root, 5);
        vm.stopPrank();
    }

    function test_RejectsEmptyOrZero() public {
        vm.startPrank(recorder);
        vm.expectRevert(ContributionRegistry.ZeroRoot.selector);
        reg.anchor(bytes32(0), 1);
        vm.expectRevert(ContributionRegistry.EmptyBatch.selector);
        reg.anchor(keccak256("root"), 0);
        vm.stopPrank();
    }

    function test_AdminRotatesRecorder() public {
        address next = makeAddr("next");
        bytes32 role = reg.RECORDER_ROLE();
        vm.startPrank(admin);
        reg.revokeRole(role, recorder);
        reg.grantRole(role, next);
        vm.stopPrank();

        vm.expectRevert();
        vm.prank(recorder);
        reg.anchor(keccak256("x"), 1);

        vm.prank(next);
        reg.anchor(keccak256("x"), 1);
        assertEq(reg.batchCount(), 1);
    }

    function test_RecorderOptionalAtDeploy() public {
        ContributionRegistry r = new ContributionRegistry(admin, address(0));
        assertFalse(r.hasRole(r.RECORDER_ROLE(), address(0)));
        assertTrue(r.hasRole(r.DEFAULT_ADMIN_ROLE(), admin));
    }

    function testFuzz_IndexesIncrease(bytes32 r1, bytes32 r2) public {
        vm.assume(r1 != 0 && r2 != 0 && r1 != r2);
        vm.startPrank(recorder);
        reg.anchor(r1, 1);
        reg.anchor(r2, 2);
        vm.stopPrank();
        assertEq(reg.batches(r1).index, 1);
        assertEq(reg.batches(r2).index, 2);
    }
}
