// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "@openzeppelin/access/AccessControl.sol";
import {MerkleProof} from "@openzeppelin/utils/cryptography/MerkleProof.sol";

/**
 * @title SourceGuild Contribution Registry
 * @notice Anchors Merkle roots of verified open-source contributions, so anyone can prove a
 *         contribution was recorded by SourceGuild without trusting its database.
 *
 * Each leaf is one merged pull request, encoded as in OpenZeppelin's StandardMerkleTree
 * (double-hashed, sorted pairs):
 *
 *   leaf = keccak256(bytes.concat(keccak256(abi.encode(
 *            uint256 githubPrId, uint256 repoGithubId, uint256 prNumber, bytes20 mergeCommit,
 *            uint256 authorGithubId, uint64 mergedAt, uint32 xp))))
 *
 * Only public GitHub data goes on-chain: ids, the merge commit, a timestamp and the XP awarded.
 * The backend's recorder wallet anchors roots; the admin (a multisig) manages roles.
 */
contract ContributionRegistry is AccessControl {
    bytes32 public constant RECORDER_ROLE = keccak256("RECORDER_ROLE");

    struct Batch {
        uint64 anchoredAt; // block timestamp; 0 = never anchored
        uint32 count; // contributions in the batch
        uint32 index; // 1-based order of anchoring
    }

    mapping(bytes32 root => Batch) private _batches;
    uint32 public batchCount;

    event BatchAnchored(bytes32 indexed root, uint32 indexed index, uint32 count, uint64 anchoredAt);

    error ZeroRoot();
    error EmptyBatch();
    error AlreadyAnchored(bytes32 root);

    constructor(address admin, address recorder) {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        if (recorder != address(0)) _grantRole(RECORDER_ROLE, recorder);
    }

    /// @notice Records a batch root. Each root can be anchored once.
    function anchor(bytes32 root, uint32 count) external onlyRole(RECORDER_ROLE) {
        if (root == bytes32(0)) revert ZeroRoot();
        if (count == 0) revert EmptyBatch();
        if (_batches[root].anchoredAt != 0) revert AlreadyAnchored(root);

        uint32 index = ++batchCount;
        uint64 anchoredAt = uint64(block.timestamp);
        _batches[root] = Batch(anchoredAt, count, index);
        emit BatchAnchored(root, index, count, anchoredAt);
    }

    function batches(bytes32 root) external view returns (Batch memory) {
        return _batches[root];
    }

    function isAnchored(bytes32 root) public view returns (bool) {
        return _batches[root].anchoredAt != 0;
    }

    /// @notice The leaf for a contribution, matching the backend's tree.
    function leafOf(
        uint256 githubPrId,
        uint256 repoGithubId,
        uint256 prNumber,
        bytes20 mergeCommit,
        uint256 authorGithubId,
        uint64 mergedAt,
        uint32 xp
    ) public pure returns (bytes32) {
        return keccak256(
            bytes.concat(
                keccak256(abi.encode(githubPrId, repoGithubId, prNumber, mergeCommit, authorGithubId, mergedAt, xp))
            )
        );
    }

    /// @notice True if `leaf` is in the tree with `root`, and that root was anchored here.
    function verify(bytes32[] calldata proof, bytes32 root, bytes32 leaf) public view returns (bool) {
        return isAnchored(root) && MerkleProof.verifyCalldata(proof, root, leaf);
    }

    /// @notice `verify` from the contribution's fields.
    function verifyContribution(
        bytes32[] calldata proof,
        bytes32 root,
        uint256 githubPrId,
        uint256 repoGithubId,
        uint256 prNumber,
        bytes20 mergeCommit,
        uint256 authorGithubId,
        uint64 mergedAt,
        uint32 xp
    ) external view returns (bool) {
        return verify(proof, root, leafOf(githubPrId, repoGithubId, prNumber, mergeCommit, authorGithubId, mergedAt, xp));
    }
}
