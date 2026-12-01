// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/token/ERC20/IERC20.sol";
import "@openzeppelin/access/Ownable.sol";
import "@openzeppelin/utils/ReentrancyGuard.sol";

/**
 * NOTE: This is a local escrow for testing purposes. DO NOT use in production
 * @title Onchainio Escrow
 * @dev Escrow contract for holding bounty payments until work is completed and approved
 */
contract BountyEscrow is Ownable, ReentrancyGuard {
    struct Escrow {
        address token;
        uint256 amount;
        address company;
        address contributor;
        bool isLocked;
        bool isReleased;
        bool isRefunded;
        uint256 expirationTime;
    }

    mapping(uint256 => Escrow) public escrows;

    event FundsLocked(
        uint256 indexed bountyId,
        address indexed token,
        uint256 amount,
        address indexed company,
        uint256 expirationTime
    );

    event FundsReleased(
        uint256 indexed bountyId,
        address indexed recipient,
        uint256 amount
    );

    event FundsRefunded(
        uint256 indexed bountyId,
        address indexed company,
        uint256 amount
    );

    event BountyExtended(uint256 indexed bountyId, uint256 newExpirationTime);

    constructor() Ownable(msg.sender) {}

    /**
     * @dev Lock funds in escrow for a bounty
     * @param token ERC20 token address (USDC/USDT)
     * @param amount Amount to lock
     * @param bountyId Unique bounty identifier
     * @param duration Duration in seconds until refund is allowed
     */
    function lockFunds(
        address token,
        uint256 amount,
        uint256 bountyId,
        uint256 duration
    ) external nonReentrant {
        require(amount > 0, "Amount must be greater than 0");
        require(!escrows[bountyId].isLocked, "Bounty already has locked funds");

        // Transfer tokens from sender to this contract
        require(
            IERC20(token).transferFrom(msg.sender, address(this), amount),
            "Transfer failed"
        );

        uint256 expirationTime = block.timestamp + duration;

        escrows[bountyId] = Escrow({
            token: token,
            amount: amount,
            company: msg.sender,
            contributor: address(0),
            isLocked: true,
            isReleased: false,
            isRefunded: false,
            expirationTime: expirationTime
        });

        emit FundsLocked(bountyId, token, amount, msg.sender, expirationTime);
    }

    /**
     * @dev Release funds to contributor
     * @param bountyId Bounty identifier
     * @param recipient Contributor's wallet address
     */
    function releaseFunds(
        uint256 bountyId,
        address recipient
    ) external onlyOwner nonReentrant {
        Escrow storage escrow = escrows[bountyId];
        require(escrow.isLocked, "No funds locked for this bounty");
        require(!escrow.isReleased, "Funds already released");
        require(!escrow.isRefunded, "Funds already refunded");
        require(recipient != address(0), "Invalid recipient");

        escrow.contributor = recipient;
        escrow.isReleased = true;
        escrow.isLocked = false;

        require(
            IERC20(escrow.token).transfer(recipient, escrow.amount),
            "Transfer failed"
        );

        emit FundsReleased(bountyId, recipient, escrow.amount);
    }

    /**
     * @dev Refund funds to company if bounty is cancelled or expired
     * @param bountyId Bounty identifier
     */
    function refund(uint256 bountyId) external nonReentrant {
        Escrow storage escrow = escrows[bountyId];
        require(escrow.isLocked, "No funds locked for this bounty");
        require(!escrow.isReleased, "Funds already released");
        require(!escrow.isRefunded, "Funds already refunded");
        require(
            msg.sender == escrow.company || msg.sender == owner(),
            "Only company or owner can refund"
        );
        require(
            block.timestamp >= escrow.expirationTime,
            "Bounty has not expired yet"
        );

        escrow.isRefunded = true;
        escrow.isLocked = false;

        require(
            IERC20(escrow.token).transfer(escrow.company, escrow.amount),
            "Transfer failed"
        );

        emit FundsRefunded(bountyId, escrow.company, escrow.amount);
    }

    /**
     * @dev Extend bounty expiration time
     * @param bountyId Bounty identifier
     * @param extraTime Additional time in seconds to add to expiration
     */
    function extendBounty(
        uint256 bountyId,
        uint256 extraTime
    ) external nonReentrant {
        Escrow storage escrow = escrows[bountyId];
        require(escrow.isLocked, "No funds locked for this bounty");
        require(!escrow.isReleased, "Funds already released");
        require(!escrow.isRefunded, "Funds already refunded");
        require(msg.sender == escrow.company, "Only company can extend bounty");

        escrow.expirationTime += extraTime;

        emit BountyExtended(bountyId, escrow.expirationTime);
    }

    /**
     * @dev Get escrow details
     * @param bountyId Bounty identifier
     */
    function getEscrow(
        uint256 bountyId
    )
        external
        view
        returns (
            address token,
            uint256 amount,
            address company,
            address contributor,
            bool isLocked,
            bool isReleased,
            bool isRefunded,
            uint256 expirationTime
        )
    {
        Escrow memory escrow = escrows[bountyId];
        return (
            escrow.token,
            escrow.amount,
            escrow.company,
            escrow.contributor,
            escrow.isLocked,
            escrow.isReleased,
            escrow.isRefunded,
            escrow.expirationTime
        );
    }
}
