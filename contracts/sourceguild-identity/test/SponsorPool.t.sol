// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {Ownable} from "@openzeppelin/access/Ownable.sol";
import {SponsorPool} from "../src/SponsorPool.sol";

contract SponsorPoolTest is Test {
    SponsorPool pool;
    address owner = makeAddr("owner");
    address syncer = makeAddr("syncer");
    address donor = makeAddr("donor");

    function setUp() public {
        pool = new SponsorPool(owner, syncer);
        vm.deal(donor, 10 ether);
    }

    function test_DonateAndReceive() public {
        vm.expectEmit(true, false, false, true);
        emit SponsorPool.Donated(donor, 1 ether, 1 ether);
        vm.prank(donor);
        pool.donate{value: 1 ether}();

        vm.prank(donor);
        (bool ok,) = address(pool).call{value: 0.5 ether}("");
        assertTrue(ok);

        assertEq(pool.totalDonated(), 1.5 ether);
        assertEq(pool.donatedBy(donor), 1.5 ether);
        assertEq(address(pool).balance, 1.5 ether);
    }

    function test_RejectsZeroDonation() public {
        vm.expectRevert(SponsorPool.ZeroAmount.selector);
        vm.prank(donor);
        pool.donate();
    }

    function test_OwnerFundsSyncer() public {
        vm.prank(donor);
        pool.donate{value: 2 ether}();

        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, donor));
        vm.prank(donor);
        pool.fundSyncer(1 ether);

        vm.prank(owner);
        pool.fundSyncer(0.25 ether);
        assertEq(syncer.balance, 0.25 ether);
        assertEq(address(pool).balance, 1.75 ether);
    }

    function test_OwnerChangesSyncer() public {
        address next = makeAddr("next");
        vm.deal(address(pool), 1 ether);
        vm.prank(owner);
        pool.setSyncer(next);
        vm.prank(owner);
        pool.fundSyncer(0.1 ether);
        assertEq(next.balance, 0.1 ether);
    }

    function test_NoSyncerNoFunding() public {
        SponsorPool p = new SponsorPool(owner, address(0));
        vm.deal(address(p), 1 ether);
        vm.expectRevert(SponsorPool.NoSyncer.selector);
        vm.prank(owner);
        p.fundSyncer(1);
    }
}
