// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable, Ownable2Step} from "@openzeppelin/access/Ownable2Step.sol";
import {Address} from "@openzeppelin/utils/Address.sol";

/**
 * @title SourceGuild Sponsor Pool
 * @notice Anyone can donate ETH to cover the gas of keeping Guild Passes in sync. Donations are
 *         public on-chain. The owner (a multisig) tops up the syncer hot wallet from the pool, so the
 *         hot wallet never holds much at once.
 */
contract SponsorPool is Ownable2Step {
    address public syncer;
    uint256 public totalDonated;
    mapping(address donor => uint256) public donatedBy;

    event Donated(address indexed donor, uint256 amount, uint256 totalDonated);
    event SyncerFunded(address indexed syncer, uint256 amount);
    event SyncerUpdated(address syncer);

    error ZeroAmount();
    error NoSyncer();

    constructor(address owner_, address syncer_) Ownable(owner_) {
        syncer = syncer_;
        emit SyncerUpdated(syncer_);
    }

    function donate() public payable {
        if (msg.value == 0) revert ZeroAmount();
        totalDonated += msg.value;
        donatedBy[msg.sender] += msg.value;
        emit Donated(msg.sender, msg.value, totalDonated);
    }

    receive() external payable {
        donate();
    }

    /// @notice Sends `amount` to the syncer wallet for gas.
    function fundSyncer(uint256 amount) external onlyOwner {
        if (syncer == address(0)) revert NoSyncer();
        if (amount == 0) revert ZeroAmount();
        Address.sendValue(payable(syncer), amount);
        emit SyncerFunded(syncer, amount);
    }

    function setSyncer(address syncer_) external onlyOwner {
        syncer = syncer_;
        emit SyncerUpdated(syncer_);
    }
}
