# On-chain proofs of contributions

Every verified contribution goes into a Merkle tree, and the tree's root is anchored in the `ContributionRegistry` contract on Base. Anyone can then check a contribution against the chain without trusting SourceGuild's database.

## How it works

1. On the interval set in **Admin → Projects → Settings** (`proofs.batchIntervalHours`, default 168h = weekly, minimum 24h), the backend takes every valid contribution that isn't in a batch yet. Admins can also click **Anchor now** in **Admin → Projects → Proofs**.
2. It builds an OpenZeppelin `StandardMerkleTree` with one leaf per contribution:

   ```
   leaf = keccak256(bytes.concat(keccak256(abi.encode(
            uint256 githubPrId, uint256 repoGithubId, uint256 prNumber, bytes20 mergeCommit,
            uint256 authorGithubId, uint64 mergedAt, uint32 xp))))
   ```

   It stores the batch and each contribution's leaf **before** sending anything.
3. The recorder wallet calls `anchor(root, count)`. If the transaction fails, the batch is marked FAILED and retried hourly, or from the admin page. Batches interrupted by a crash are finished on the next run. The contract rejects a root it already has, so a batch can never be anchored twice.
4. Each contribution gets a **Verify** button. It loads the proof from `GET /api/proofs/contribution/:id` and checks it in the browser: it recomputes the leaf from the fields, folds the proof up to the root, and calls `verify(proof, root, leaf)` on the registry.

Only public GitHub data goes on-chain. A contribution voided after anchoring stays provable (it was recorded), but the API and UI show it as voided and it no longer earns XP.

## Deploy the registry

```bash
cd contracts/sourceguild-identity
forge test
```

Create the recorder hot wallet and fund it with a little ETH for gas. Its only power is anchoring roots. Then deploy:

```bash
REGISTRY_ADMIN=<multisig> RECORDER=<recorder address> \
  forge script script/DeployRegistry.s.sol --rpc-url base_sepolia --account <keystore> --broadcast
```

(`BASE_SEPOLIA_RPC_URL` / `BASE_RPC_URL` set the RPC endpoints in `foundry.toml`.)

## Configure

Backend:

| Variable | Meaning |
| --- | --- |
| `CONTRIBUTION_REGISTRY_ADDRESS` | The deployed registry |
| `RECORDER_PRIVATE_KEY` | The recorder hot wallet; without it proofs can be read but not anchored |
| `CHAIN_ID`, `BASE_RPC_URL` / `BASE_TESTNET_RPC_URL` | Shared with the escrow (8453 Base, 84532 Base Sepolia) |
| `PROOF_BATCH_TICK_MS` | How often the worker checks whether a batch is due (default 5 min) |
| `PROOF_BATCH_DISABLED` | `true` to turn the worker off (e.g. on extra API replicas) |

Frontend (optional): `VITE_BASE_SEPOLIA_RPC_URL`, `VITE_BASE_RPC_URL` for the browser's on-chain check, or `VITE_PROOF_RPC_URL` for any other chain (e.g. a local Anvil).

## Operations

- **Admin → Projects → Proofs** shows waiting contributions, the next batch time, the recorder's balance (it warns under 0.001 ETH) and recent batches with their transactions.
- **Rotating the recorder:** from the admin (multisig), `revokeRole(RECORDER_ROLE, old)` then `grantRole(RECORDER_ROLE, new)`, and update `RECORDER_PRIVATE_KEY`.
- **Moving to a new registry:** existing proofs keep pointing at the registry each batch was anchored in (stored per batch), so old proofs stay checkable.
