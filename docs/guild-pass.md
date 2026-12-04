# Guild Pass and sponsor pool

The Guild Pass is an optional, soulbound NFT that shows a contributor's verified record: tier, level and XP. "Guild Pass" and the tier names are placeholders. Admins can rename tiers on-chain with `setTierLabel`, and the backend's labels live in `backend/src/xp/xp.constants.ts`.

## How it works

- **Minting (user pays gas, once):**
  1. The user clicks **Mint now**, during onboarding or later on their profile.
  2. The backend signs an EIP-712 voucher (`POST /api/passport/me/voucher`). It contains the user's wallet, GitHub id and login, and current XP, level and tier, and it's valid for 30 minutes.
  3. The user's wallet sends `mint(voucher, signature)`.
  4. The contract allows one pass per wallet and one per GitHub account.
- **Soulbound:** transfers and approvals revert (ERC-5192). Holders can burn their pass and mint again later. The admin can `revoke` one.
- **Syncing (platform pays):**
  - On the interval set in **Admin → Projects → Settings** (`pass.syncIntervalHours`), the backend calls `syncBatch` from the syncer wallet for passes whose tier or level changed.
  - XP-only changes wait until the on-chain value is older than `pass.xpStaleDays`, which keeps gas low.
  - Each update emits ERC-4906 `MetadataUpdate`, so wallets and marketplaces refresh.
- **Artwork:** `tokenURI` returns JSON and an SVG built on-chain from the stored state.
- **Sponsor pool:**
  - Anyone can `donate()` ETH, and donations are public (`/sponsor` page).
  - The pool's owner (multisig) calls `fundSyncer(amount)` to top up the syncer wallet. The hot wallet never holds much.
  - **Admin → Projects → Guild Pass** shows balances and has a button that copies the `fundSyncer` calldata for the multisig.
- **Share card:** `GET /api/passport/<login>/card.png` renders a 1200×630 card. `GET /api/share/u/<login>` serves Open Graph tags for social sites, then redirects to the profile. Profiles show both links to their owner.

## Deploy

```bash
cd contracts/sourceguild-identity
forge test

PASS_ADMIN=<multisig> PASS_ISSUER=<issuer address> PASS_SYNCER=<syncer address> \
PROFILE_BASE_URL=https://<frontend>/u/ \
  forge script script/DeployGuildPass.s.sol --rpc-url base_sepolia --account <keystore> --broadcast
```

You need three keys:

| Key | Holds ETH? | Power |
| --- | --- | --- |
| Admin (multisig) | yes | roles, tier labels, revoke, pool owner |
| Issuer (`PASS_ISSUER_PRIVATE_KEY`) | no | signs mint vouchers only |
| Syncer (`PASS_SYNCER_PRIVATE_KEY`) | a little, from the pool | `syncBatch` only |

## Configure the backend

| Variable | Meaning |
| --- | --- |
| `GUILD_PASS_ADDRESS`, `SPONSOR_POOL_ADDRESS` | Deployed contracts |
| `PASS_ISSUER_PRIVATE_KEY` | Without it, minting stays closed |
| `PASS_SYNCER_PRIVATE_KEY` | Without it, passes aren't synced |
| `PASS_START_BLOCK` | Deploy block; the indexer starts here on first run |
| `PASS_CONFIRMATIONS` (2), `PASS_LOG_RANGE` (2000), `PASS_INDEX_INTERVAL_MS` (30000) | Indexer tuning |
| `PUBLIC_API_URL` | Absolute API URL for share-card image links, e.g. `https://api.sourceguild.xyz/api` |
| `FRONTEND_URL` | Where share links redirect |

The share card needs fonts on the server. The backend Dockerfile installs `font-dejavu`.

## Rotating keys

From the admin: `revokeRole(ISSUER_ROLE | SYNCER_ROLE, old)`, then `grantRole(..., new)`, then update the env var. For the pool, call `setSyncer(new)`. A leaked issuer key can only mint passes with made-up XP to fresh wallets. Revoke the role, then `revoke` any bad passes. Passes are indexed with their mint transaction, so you can find them.
