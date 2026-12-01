// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "forge-std/Test.sol";
import "../src/BountyEscrow.sol";
import "@openzeppelin/token/ERC20/ERC20.sol";

contract MockUSDC is ERC20 {
    constructor() ERC20("USDC", "USDC") {
        _mint(msg.sender, 1000000 * 10 ** 6);
    }
}

contract EscrowTest is Test {
    BountyEscrow public escrow;
    MockUSDC public token;
    address public company = address(1);
    address public contributor = address(2);

    function setUp() public {
        vm.startPrank(company);
        token = new MockUSDC();
        escrow = new BountyEscrow();
        // Approve escrow
        token.approve(address(escrow), type(uint256).max);
        vm.stopPrank();
    }

    function testLockFunds() public {
        uint256 bountyId = 12345;
        uint256 amount = 1000 * 10 ** 6;
        uint256 duration = 1 days;

        vm.startPrank(company);
        escrow.lockFunds(address(token), amount, bountyId, duration);

        (
            address _token,
            uint256 _amount,
            address _company,
            ,
            bool _isLocked,
            ,
            ,

        ) = escrow.getEscrow(bountyId);

        assertEq(_token, address(token));
        assertEq(_amount, amount);
        assertEq(_company, company);
        assertTrue(_isLocked);
        vm.stopPrank();
    }

    function testReleaseFunds() public {
        uint256 bountyId = 12345;
        uint256 amount = 1000 * 10 ** 6;

        vm.startPrank(company);
        escrow.lockFunds(address(token), amount, bountyId, 1 days);
        escrow.releaseFunds(bountyId, contributor);

        (, , , address _contributor, , bool _isReleased, , ) = escrow.getEscrow(
            bountyId
        );

        assertEq(_contributor, contributor);
        assertTrue(_isReleased);
        assertEq(token.balanceOf(contributor), amount);
        vm.stopPrank();
    }
}
