// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {GuildPass} from "../src/GuildPass.sol";
import {SponsorPool} from "../src/SponsorPool.sol";

/**
 * Deploys GuildPass and SponsorPool.
 *
 * Env:
 *   PASS_ADMIN        manages roles and tier labels; owns the pool. Use the multisig (defaults to the deployer)
 *   PASS_ISSUER       address of PASS_ISSUER_PRIVATE_KEY (signs mint vouchers; needs no ETH)
 *   PASS_SYNCER       address of PASS_SYNCER_PRIVATE_KEY (sends syncBatch; funded from the pool)
 *   PROFILE_BASE_URL  e.g. https://sourceguild.xyz/u/  (the pass's external_url is this + GitHub login)
 *
 *   forge script script/DeployGuildPass.s.sol --rpc-url base_sepolia --account <keystore> --broadcast
 */
contract DeployGuildPass is Script {
    function run() public returns (GuildPass pass, SponsorPool pool) {
        vm.startBroadcast();
        (, address deployer,) = vm.readCallers();
        address admin = vm.envOr("PASS_ADMIN", deployer);
        address issuer = vm.envOr("PASS_ISSUER", address(0));
        address syncer = vm.envOr("PASS_SYNCER", address(0));
        string memory baseUrl = vm.envOr("PROFILE_BASE_URL", string("https://sourceguild.xyz/u/"));

        pass = new GuildPass(admin, issuer, syncer, baseUrl);
        pool = new SponsorPool(admin, syncer);
        vm.stopBroadcast();

        console.log("GuildPass:", address(pass));
        console.log("SponsorPool:", address(pool));
        console.log("admin:", admin);
        console.log("issuer:", issuer);
        console.log("syncer:", syncer);
        console.log("deploy block:", block.number);
    }
}
