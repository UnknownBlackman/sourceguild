# Deployment checklist

For taking SourceGuild to Base Sepolia, then Base mainnet. Work through it top to bottom. Every key here is a separate wallet; never reuse one for two roles.

## 1. Keys and roles

| Role | Holds | Used by | Notes |
| --- | --- | --- | --- |
| **Multisig** (Safe) | — | people | Owner/admin of every contract. Never a single key on mainnet |
| Deployer | a little ETH | `forge script` | Throwaway; can be emptied after deploy |
| Release agent (`RELEASE_AGENT_PRIVATE_KEY`) | a little ETH | escrow auto-release | Existing; see `docs/github-app.md` |
| Recorder (`RECORDER_PRIVATE_KEY`) | a little ETH | proof batches | Only `RECORDER_ROLE` on ContributionRegistry |
| Pass issuer (`PASS_ISSUER_PRIVATE_KEY`) | nothing | mint vouchers | Signs only; never sends transactions |
| Pass syncer (`PASS_SYNCER_PRIVATE_KEY`) | a little ETH | `syncBatch` | Topped up from SponsorPool by the multisig |
| `JWT_SECRET` | — | API | Long random string; rotating it signs everyone out |

Store private keys in your platform's secret manager, not in `.env` files on disk or in the repo.

## 2. Contracts

```bash
cd contracts/sourceguild-identity && forge test
```

1. **ContributionRegistry:** `REGISTRY_ADMIN=<multisig> RECORDER=<recorder>` with `script/DeployRegistry.s.sol`.
2. **GuildPass + SponsorPool:** `PASS_ADMIN=<multisig> PASS_ISSUER=<issuer> PASS_SYNCER=<syncer> PROFILE_BASE_URL=https://<frontend>/u/` with `script/DeployGuildPass.s.sol`.
3. Note each contract's address and **deploy block**.
4. Verify the sources on Basescan (`--verify` with an Etherscan API key) so anyone can read the contracts.
5. From the multisig, check the roles: `hasRole(RECORDER_ROLE, recorder)`, `hasRole(ISSUER_ROLE, issuer)`, `hasRole(SYNCER_ROLE, syncer)`, and that the deployer holds no admin role.
6. Fund the recorder and syncer with a small amount of ETH (Base gas is cheap; start with ~0.005 ETH each and watch the admin pages).

## 3. Backend environment

Start from `backend/env.example`. On top of what the escrow already needs:

- [ ] `DATABASE_URL`, `JWT_SECRET`, `CORS_ORIGIN`, `FRONTEND_URL`
- [ ] `CHAIN_ID` (84532 Sepolia, 8453 mainnet) and the matching RPC URL. Use a dedicated RPC provider, not the public endpoint, on mainnet
- [ ] `GITHUB_*` App credentials (`docs/github-app.md`) and `GITHUB_TOKEN` (read-only, public repos)
- [ ] `CONTRIBUTION_REGISTRY_ADDRESS`, `RECORDER_PRIVATE_KEY`
- [ ] `GUILD_PASS_ADDRESS`, `SPONSOR_POOL_ADDRESS`, `PASS_ISSUER_PRIVATE_KEY`, `PASS_SYNCER_PRIVATE_KEY`, `PASS_START_BLOCK`
- [ ] `PUBLIC_API_URL` (for share-card image links)
- [ ] `TRUST_PROXY=1` (or your proxy hop count) when behind a load balancer, so rate limits see real client IPs
- [ ] Optional: `RATE_LIMIT_PER_MINUTE` (default 300 per IP)

Running more than one API instance? Background workers aren't coordinated across instances. Run them on one instance and set these on the others: `CONTRIBUTION_SYNC_DISABLED=true`, `PROOF_BATCH_DISABLED=true`, `PASS_WORKER_DISABLED=true`, `ESCROW_SYNC_ENABLED=false`.

## 4. Database

- [ ] `npx prisma migrate deploy` (the Docker image does this on start unless `RUN_MIGRATIONS=false`)
- [ ] Backups enabled, with a restore you've tested once

## 5. Build and run

```bash
docker build -f backend/Dockerfile -t sourceguild-api .   # from the repository root
```

The frontend is a static Vite build (`npm run build -w frontend`). Configure the host to **serve `index.html` for every unknown path**, so links like `/u/alice` work. Frontend env: `VITE_API_URL`, `VITE_REOWN_PROJECT_ID`, `VITE_GITHUB_CLIENT_ID`, `VITE_ESCROW_CONTRACT`, token addresses, and the RPC URLs.

## 6. First run

1. Sign in with an admin wallet and set your user's `role` to `ADMIN` in the database.
2. **Admin → Projects → Settings:** review the proof batch interval, the sync interval, the history window and the per-repo cap.
3. Seed the import queue (`npm run seed:projects -w backend -- --file ... --dry-run` first; see `docs/onboarding-projects.md`) and list the projects you want.
4. Link your own GitHub and watch `/welcome` find your past PRs.
5. **Admin → Projects → Proofs:** click **Anchor now** once and open a contribution's **Verify** dialog. All three checks should pass.
6. Mint a Guild Pass from your profile, then check it in a wallet and on Basescan.

## 7. Watch

- **Admin → Projects:** repos with sync errors and pending history checks.
- **Proofs tab:** failed batches and the recorder's balance (it warns under 0.001 ETH).
- **Guild Pass tab:** passes waiting to sync and the syncer's balance. Top it up from the pool with the copied `fundSyncer` calldata.
- **Logs:** look for `GitHub budget low; pausing`. If it appears often, the `GITHUB_TOKEN` budget (5,000 requests/hour) is too small for the number of tracked repos. Install the GitHub App on the busiest repos (they move to webhooks) or raise `CONTRIBUTION_POLL_INTERVAL_MS`.

## 8. Mainnet

Repeat 2–6 on Base mainnet with the multisig, fresh hot wallets, and mainnet addresses. Old testnet proofs and passes stay on testnet; nothing migrates.
