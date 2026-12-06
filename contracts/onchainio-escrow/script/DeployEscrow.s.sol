// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.20;

import {Script, console} from "forge-std/Script.sol";
import {BountyEscrow} from "../src/BountyEscrow.sol";

/**
 * Env:
 *   ESCROW_OWNER          arbiter/admin (use a multisig in production; defaults to the deployer)
 *   FEE_BPS               platform fee in basis points (default 0, max 1000)
 *   FEE_RECIPIENT         where fees go (defaults to ESCROW_OWNER)
 *   USDC_ADDRESS          allowed token (optional)
 *   USDT_ADDRESS          allowed token (optional)
 *   RELEASE_AGENT         backend hot wallet allowed to queue auto-releases on PR merge (optional)
 *
 * The deployer must be ESCROW_OWNER for the token allowlist calls below to succeed;
 * otherwise allowlist tokens from the owner account afterwards.
 */
contract DeployScript is Script {
    function run() public returns (BountyEscrow escrow) {
        vm.startBroadcast();
        (, address deployer,) = vm.readCallers();

        address owner = vm.envOr("ESCROW_OWNER", deployer);
        uint16 feeBps = uint16(vm.envOr("FEE_BPS", uint256(0)));
        address feeRecipient = vm.envOr("FEE_RECIPIENT", owner);
        address usdc = vm.envOr("USDC_ADDRESS", address(0));
        address usdt = vm.envOr("USDT_ADDRESS", address(0));
        address agent = vm.envOr("RELEASE_AGENT", address(0));

        escrow = new BountyEscrow(owner, feeBps, feeRecipient);

        if (owner == deployer) {
            if (usdc != address(0)) escrow.setTokenAllowed(usdc, true);
            if (usdt != address(0)) escrow.setTokenAllowed(usdt, true);
            if (agent != address(0)) escrow.setReleaseAgent(agent);
        }

        vm.stopBroadcast();
        console.log("BountyEscrow deployed at", address(escrow));
    }
}
