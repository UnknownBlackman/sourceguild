// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.20;

import {Script} from "forge-std/Script.sol";
import {BountyEscrow} from "../src/BountyEscrow.sol";

contract DeployScript is Script {
    BountyEscrow public bountyEscrow;

    function setUp() public {}

    function run() public {
        vm.startBroadcast();

        bountyEscrow = new BountyEscrow();

        vm.stopBroadcast();
    }
}
