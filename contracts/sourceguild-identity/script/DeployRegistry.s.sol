// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {ContributionRegistry} from "../src/ContributionRegistry.sol";

/**
 * Deploys ContributionRegistry.
 *
 * Env:
 *   REGISTRY_ADMIN   manages roles; use the multisig in production (defaults to the deployer)
 *   RECORDER         backend hot wallet that anchors batch roots (RECORDER_PRIVATE_KEY's address)
 *
 *   forge script script/DeployRegistry.s.sol --rpc-url base_sepolia --account <keystore> --broadcast
 */
contract DeployRegistry is Script {
    function run() public returns (ContributionRegistry reg) {
        vm.startBroadcast();
        (, address deployer,) = vm.readCallers();
        address admin = vm.envOr("REGISTRY_ADMIN", deployer);
        address recorder = vm.envOr("RECORDER", address(0));
        reg = new ContributionRegistry(admin, recorder);
        vm.stopBroadcast();

        console.log("ContributionRegistry:", address(reg));
        console.log("admin:", admin);
        console.log("recorder:", recorder);
        console.log("deploy block:", block.number);
    }
}
