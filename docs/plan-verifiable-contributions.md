# Plan: SourceGuild as a verifiable contribution layer for web3 open source

Status: **draft v3, awaiting approval**. This version includes both rounds of review comments. Nothing has been built yet.

## 1. What changes

SourceGuild stops being "a bounty marketplace" and becomes **the place where web3 open-source work gets verified and shown**:

| Today | After |
| --- | --- |
| XP only from paid bounties (`ReputationService.addPointsForCompletion`) | XP from **every merged PR a SourceGuild user makes** in an admin-listed web3 project. Bounties are one XP source among several |
| Repos only appear when a maintainer installs the GitHub App | Admins **list projects on day 1** with no install. Installing the App upgrades a project to real-time webhooks |
| New users start at 0 | When an established contributor links GitHub, **one check** runs against the tracked repos and credits their past work |
| Badges are strings in `Reputation.badges` | An **optional, soulbound, dynamic NFT** (placeholder name: "Guild Pass") whose tier follows XP, plus embeddable badges for GitHub READMEs and profiles |
| Proof means "trust our database" | Each contribution is a **leaf in a Merkle root anchored on-chain**, on a schedule the admin sets |
| Leaderboard endpoint exists but isn't shown in the UI | A first-class leaderboard: all-time, 30 days, per project, per ecosystem |

The bounty flow (escrow, auto-release, disputes, issue bounties) stays as it is. It moves to a secondary "Bounties" tab and feeds XP into the same ledger.

> **Placeholder names.** "Guild Pass" (the NFT), "XP" (points) and the tier names below are working names. Each is defined once (contract constants, a shared frontend constants file, and backend config) so renaming later touches very little code.

## 2. Core concepts

- **Project**: an onboarded web3 open-source organisation (reuses `Organization`) with one or more tracked repos (reuses `Repository`). **Only admin-listed projects earn XP.** Installing the GitHub App is optional and does not by itself make a project count.
- **Contribution**: a merged PR in a tracked repo, **authored by a SourceGuild user with a linked GitHub account**, that passes the verification rules. PRs by people who aren't on SourceGuild are skipped and not stored.
- **XP ledger**: append-only `XpEvent` rows (contribution, bounty, manual adjustment), each tied to a user. `Reputation` becomes a cache computed from the ledger, so we can recompute and audit it.
- **Proof batch**: on an **interval the admin sets**, new contributions are hashed into a Merkle tree and the root is posted to a `ContributionRegistry` contract. A contribution's proof is its leaf, the Merkle path and the transaction that anchored the root.
- **Guild Pass**: one soulbound ERC-721 per user (ERC-5192 locked, ERC-4906 metadata updates). It is **optional and minted once**. Onboarding offers it with a "Skip for now" choice. Users earn XP without it and can mint later from their profile whenever they want to show their record on-chain. Its tier and XP live on-chain and are kept in sync by the platform. The image is rendered from that on-chain state.

## 3. Verification rules (what earns XP)

A merged PR counts when all of these hold. The existing auto-release checks are reused and generalised:

1. The repo is tracked, belongs to an **admin-listed** project, and the PR was merged into the default branch.
2. The PR author's GitHub id belongs to a SourceGuild user.
3. It was merged by someone other than the author (no self-merge), unless the project is flagged "solo-maintainer".
4. It passes an anti-spam floor: not purely whitespace or typo-only, above a minimum diff size, and limited per repo per day per author (e.g. the first 5 count).
5. It is not voided by an admin.

**XP formula (first version, tunable in config):**
`xp = base(kind) × projectWeight × sizeFactor`
- `base`: code 20, docs 10, tests 15. Bounty completion keeps its current 100 + 10 per $100 as a separate event.
- `projectWeight`: set by the admin per project tier (Tier 1 = 1.5, Tier 2 = 1.0, Tier 3 = 0.7).
- `sizeFactor`: log-scaled on lines changed, clamped to 0.5–2.0, so huge generated diffs don't dominate.
- Historical contributions, found by the one-time checks, only count if they were **merged in the last 2 years** (`xp.historyYears`, default 2). They earn the same XP but are capped per repo (`xp.historicalCapPerRepo`, an admin setting with a starting default of 500 XP), so long-time contributors don't flatten the leaderboard on day 1. The "30 days" board shows only new activity.

**Levels and tiers:** keep the existing `LEVELS` curve. NFT tiers map onto five level bands: 1–3, 4–5, 6–7, 8–9 and 10. For now they use placeholder labels (Tier I–V). We'll pick real names later, and the labels live in config and in the contract's SVG table.

## 4. Data model changes (`backend/prisma/schema.prisma`)

```prisma
model Organization {            // = Project
  // + new
  listed        Boolean  @default(false)   // admin-listed → tracked, earns XP, shown publicly
  tier          Int      @default(2)       // 1..3 → projectWeight
  ecosystems    String[]                   // "ethereum", "solana", "base", …
  chains        String[]
  onboardedById String?
  featured      Boolean  @default(false)
  soloMaintainer Boolean @default(false)
}

model Repository {
  // + new
  tracked        Boolean   @default(true)
  defaultBranch  String?
  syncCursor     DateTime? // last PR merged_at seen by the poller
  lastSyncError  String?
}

model Contribution {             // only ever for SourceGuild users
  id             String   @id @default(uuid())
  userId         String
  repositoryId   String
  githubPrId     BigInt   @unique
  prNumber       Int
  prUrl          String
  title          String
  authorGithubId Int
  mergedById     Int?
  mergedAt       DateTime
  mergeCommitSha String
  additions      Int
  deletions      Int
  kind           ContributionKind     // CODE | DOCS | TESTS
  xp             Int
  status         ContributionStatus @default(VALID) // VALID | VOIDED
  voidReason     String?
  source         ContributionSource   // WEBHOOK | POLL | ONBOARDING_CHECK | REPO_LISTED_CHECK
  leafHash       String?  @unique
  proofBatchId   String?
  bountyId       String?  // set when the PR also closed a bounty
  createdAt      DateTime @default(now())
  @@index([userId]) @@index([mergedAt]) @@index([repositoryId])
}

model XpEvent {
  id             String   @id @default(uuid())
  userId         String
  source         XpSource         // CONTRIBUTION | BOUNTY | MANUAL
  amount         Int
  contributionId String?  @unique
  bountyId       String?
  note           String?
  createdAt      DateTime @default(now())
  @@index([userId, createdAt])
}

model ProofBatch {
  id         String   @id @default(uuid())
  merkleRoot String   @unique
  count      Int
  chainId    Int
  txHash     String?
  status     BatchStatus      // PENDING | ANCHORED | FAILED
  createdAt  DateTime @default(now())
}

model GuildPass {
  id            String   @id @default(uuid())
  userId        String   @unique
  chainId       Int
  tokenId       String
  owner         String
  onchainXp     Int      @default(0)
  onchainTier   Int      @default(0)
  lastSyncTx    String?
  lastSyncedAt  DateTime?
  updatedAt     DateTime @updatedAt
}

model User {
  // + new
  onboardingCheckAt     DateTime?  // the one-time check against tracked repos has run
  onboardingCheckStatus String?    // PENDING | RUNNING | DONE | FAILED
}

model Reputation {   // becomes a cache over XpEvent
  // + new
  contributions  Int      @default(0)
  projectsCount  Int      @default(0)
}

/// Admin-editable runtime settings (key → JSON value).
model PlatformSetting {
  key        String   @id     // e.g. "proofs.batchIntervalHours", "pass.syncIntervalHours"
  value      Json
  updatedById String?
  updatedAt  DateTime @updatedAt
}

model SponsorDonation {          // indexed from the SponsorPool contract
  id        String   @id @default(uuid())
  txHash    String   @unique
  donor     String
  amountWei Decimal  @db.Decimal(78, 0)
  userId    String?             // matched when the donor wallet is a SourceGuild user
  createdAt DateTime @default(now())
}
```

Migration: each user's existing `Reputation.points` becomes one `MIGRATION` XpEvent, so current users keep their XP. Time-window totals (30 days) are computed from the ledger rather than stored, because a stored value would go stale.

_Phase 1 status: done (migration `20261204120000_contribution_ledger`, `xp/`, `settings/`)._

## 5. Smart contracts (new Foundry project `contracts/sourceguild-identity/`)

Target: **Base**, with Base Sepolia first since the escrow is already deployed there. Other chains can come later. Contracts avoid Base-specific assumptions, so a later deploy elsewhere only needs a `chainId` in config.

1. **`ContributionRegistry.sol`**: `anchor(bytes32 root, uint32 count)`, callable by a `RECORDER` role. Stores `root → (timestamp, count)` and emits `BatchAnchored`. Has a pure `verify(leaf, proof, root)` helper. Leaf = `keccak256(abi.encode(chainId, repoGithubId, prNumber, mergeCommitSha, authorGithubId, xp))`. It holds no personal data beyond public GitHub ids.
2. **`GuildPass.sol`**: ERC-721 + ERC-5192 (soulbound: transfers revert, `locked()` is true) + ERC-4906.
   - `mint(to, githubId, xp, tier, deadline, sig)`: **the user pays gas** and submits an EIP-712 voucher signed by the backend `ISSUER`. It can be minted only once per wallet and once per GitHub id.
   - `syncBatch(uint256[] tokenIds, uint32[] xp, uint8[] tiers)`: callable by a `SYNCER` role. **The platform pays for syncs** and batches many passes into one transaction. Emits `MetadataUpdate` / `BatchMetadataUpdate` so wallets and marketplaces refresh.
   - `tokenURI` → on-chain SVG of tier, XP, level and GitHub login, plus a link to the off-chain profile. It renders even if our API is down. Tier labels are a settable table, so renaming them needs no redeploy.
   - Admin: `revoke(tokenId)` for fraud (burns the token). Roles are managed through the existing multisig owner.
3. **`SponsorPool.sol`**: lets anyone **donate to sponsor sync gas**. `donate()` is payable and emits `Donated(donor, amount)`. `fundSyncer(amount)` is callable only by the owner and sends ETH to the `SYNCER` hot wallet. The minimal design keeps donations transparent on-chain and the syncer key never holds much at once.
4. Foundry tests: voucher replay, wrong signer, double mint, soulbound transfer revert, syncer-only batch sync, Merkle verify, donation and withdrawal access control.

EAS attestations are **deferred**. They can be added on top of the pass later without changing the model.

## 6. Backend (NestJS)

New modules, following the patterns already in `github/` and `escrow-sync/`:

| Module | Responsibility |
| --- | --- |
| `settings/` | `PlatformSetting` store with typed getters and defaults, plus admin `GET/PUT /admin/settings`. Workers read intervals from here on each tick, so a change applies without a restart |
| `projects/` | Admin CRUD for projects and repos: add by org or repo URL, bulk import, tier, ecosystems, listed/active, sync status. Public list and detail with stats |
| `contributions/` | `ContributionIngestService`: verifies and scores PRs, idempotent on `githubPrId`, and **drops any PR whose author isn't a SourceGuild user** (lookup by `User.githubId`). Fed by four triggers, listed below |
| `xp/` (replaces `reputation/` internals) | Writes `XpEvent`s, recomputes the `Reputation` cache, levels and tiers. `SubmissionsService` and the escrow sync call it instead of `addPointsForCompletion` |
| `proofs/` | Batcher worker: runs on the **admin-set interval** (`proofs.batchIntervalHours`; default 168h = weekly, minimum 24h), and the admin can also click "Anchor now". It builds a Merkle tree (`@openzeppelin/merkle-tree`) of contributions not yet anchored and anchors the root through the RECORDER hot wallet (same pattern as the release agent). It skips the run if nothing is new. `GET /proofs/contribution/:id` returns the leaf, path, root and tx |
| `passport/` | Issues EIP-712 mint vouchers. Indexes `GuildPass` and `SponsorPool` events (reusing the `ChainCursor` approach). Runs the **sync worker**, described below. Serves `GET /passport/:login` (JSON), `/badge/:login.svg` (README badge) and `/passport/:login/card.png` (OG image) |
| `leaderboard/` | `GET /leaderboard?window=all|30d&project=&ecosystem=`. Uses the `Reputation` cache for all-time and an aggregate over `XpEvent` for time windows, with a 5-minute in-memory cache |

**Ingestion triggers** (all only for SourceGuild users):
1. **Webhook**: the existing `pull_request` handler in `github-webhook.service.ts` is generalised to record any merged PR on a listed repo, not only bounty PRs.
2. **Poller**: for listed repos without the App, a setInterval worker like `auto-release.service.ts` reads the REST `pulls?state=closed&sort=updated` endpoint with a per-repo cursor, using a server token.
3. **Onboarding check (once per user)**: when a user links GitHub, one job runs a GraphQL search of `is:pr is:merged author:<login>` limited to the tracked orgs and repos and to PRs merged in the last 2 years, and credits the results. `User.onboardingCheckAt` makes sure it runs only once, and after that the webhook and poller keep the user current.
4. **Repo-listed check (once per repo)**: when an admin lists a new repo, one job walks its last 2 years of merged PRs and keeps only PRs by existing SourceGuild users. This way, users who joined before a project was listed still get credit for their past work there.

**Guild Pass sync worker**: the platform pays for syncs, so they are kept cheap:
- It runs on an admin-set interval (`pass.syncIntervalHours`, default 24h).
- It syncs only passes whose **tier changed**, plus passes whose on-chain XP is older than a staleness threshold (`pass.xpStaleDays`, default 30). It batches them into `syncBatch` calls.
- It shows the syncer wallet balance, the SponsorPool balance and a low-balance alert in the admin dashboard. If both run dry, syncs pause, and off-chain profiles and badges still show live XP.
- A **"Sponsor syncs"** page lets anyone donate. Donors are listed, and donors who are SourceGuild users can get a profile mark.

**GitHub API budget**: use GraphQL (`pullRequests(states: MERGED)` with additions, deletions and mergedBy in one query) and respect the rate-limit headers. Onboarding and repo-listed checks are resumable jobs. Because only SourceGuild users' PRs are stored, the database stays small. The repo-listed check still has to read the full PR history once per repo.

**Security / abuse**: an admin `void` endpoint (recomputes XP, and the next sync picks up the change), per-author daily caps and a bot denylist. The issuer key only signs mint vouchers. The syncer key only holds small top-ups from SponsorPool. Every key can be rotated by the owner (multisig).

## 7. Admin dashboard (frontend `AdminProjects` / `AdminSettings` + backend `projects/`, `settings/`)

Extends the existing admin area (`AdminDisputes`, `AdminGuard`):

- **Add project**: paste a GitHub org or repo URL. The backend fetches metadata (description, avatar, repos, stars). The admin picks which repos to track and sets tier, ecosystems and chains.
- **Bulk import**: paste `org` or `org/repo` lines, or upload a CSV.
- **Seed list**: a script, `backend/prisma/seed-projects.ts`, builds a starter list from the open-source Electric Capital `crypto-ecosystems` taxonomy, filtered by activity (recent commits, stars, contributors). The script writes candidates as **unlisted**. The admin reviews them in an **"Import queue"** view and lists them with one click, one at a time or in bulk.
- **Project table**: status (listed, App-connected or poll-only), last sync, check progress, contributions, contributors and errors, with actions to re-sync, pause or delist.
- **Contribution moderation**: search by user, repo or PR. Void or restore, with a reason.
- **Proofs**: the **batch interval** setting, an "Anchor now" button, recent roots with tx links, failed anchors and retry.
- **Guild Pass**: the sync interval and staleness settings, syncer and SponsorPool balances, a "Fund syncer" action that triggers the multisig `fundSyncer`, and recent donations.
- **XP config** (later): edit weights and caps without a deploy.

## 8. Frontend (Vite + React)

Positioning: the landing page and navigation lead with **Verify → Showcase → Earn**.

- **Nav**: Projects · Leaderboard · Bounties · (Admin) · Profile.
- **Landing** (rewrite): "Verifiable proof of your open-source work in web3". Shows live stats (projects, verified PRs, contributors), a top-contributors strip and the CTA "Connect GitHub to see your XP". Bounties appear as one section further down.
- **Projects** (new): a grid of listed projects with filters (ecosystem, language, tier). The project page shows repos, top contributors, recent verified PRs and open bounties.
- **Leaderboard** (new): time windows, project and ecosystem filters, and the user's own rank pinned.
- **Onboarding flow** (new): connect wallet → link GitHub → "checking tracked projects…" progress → reveal XP, level and tier → **"Mint your Guild Pass now?"** with two equal choices, **Mint now** (user pays gas) or **Skip for now** → land on the profile. Skipping is never penalised, and the mint option stays on the profile.
- **Public profile** (rework `Profile`, route `/u/<login>`): XP, level and tier, a contribution heatmap and list. Each PR links to a "Verify" modal that shows the leaf, Merkle path, root and anchoring tx, checked client-side with viem against the registry. PRs not yet anchored show "pending next batch". The profile also lists projects contributed to and bounties earned.
- **Share / attach** (on the profile):
  - "Add to GitHub README": a copy-paste markdown snippet for `/badge/<login>.svg` linking to the profile. Works **without minting**.
  - Share card (OG image) for X and Farcaster, plus a profile URL for a GitHub bio. Works without minting.
  - **"Mint your Guild Pass"** (optional, one time, user pays gas): afterwards the pass shows in any wallet that renders NFTs and updates as the platform syncs it.
  - Later: an ENS text record helper and a Farcaster frame.
- **Sponsor syncs** (new, small page): donate to SponsorPool, see the donor list and the pool balance.
- **Bounties**: today's `Marketplace`, `BountyDetail`, `PostBounty` and `Dashboard`, grouped under "Bounties". The behaviour stays the same, and bounty completions show as XP events.

Routing: add `react-router` so profile and project links (`/u/<login>`, `/p/<project>`) can be shared. Existing `?view=` URLs redirect to the new routes, including the GitHub OAuth callback.

## 9. Delivery phases

Each phase is shippable on its own:

1. **Data foundation**: Prisma migration (§4), the `XpEvent` ledger, `Reputation` as a cache, the `settings/` module, and bounty XP moved onto the ledger. Tests.
2. **Project onboarding and ingestion**: `projects/` module, admin Projects dashboard and import queue, the `crypto-ecosystems` seed script, webhook generalisation, poller, onboarding check, repo-listed check, verification rules and scoring. Tests with recorded GitHub fixtures. _Done: `projects/`, `contributions/` (ingest, sync worker, moderation), Admin → Projects page, `npm run seed:projects`. See `docs/onboarding-projects.md`._
3. **Contributor experience**: react-router, new landing and nav, Projects pages, Leaderboard, onboarding flow, public profile with contributions, README badge SVG, OG share card. *This is the earliest point where the repositioning is visible.* _Done: react-router, new landing and nav, Projects, Leaderboard (all-time/30d, project and ecosystem filters), public profile `/u/<login>`, onboarding `/welcome` (mint step waits for Phase 5), README badge `/api/badge/<login>.svg`. The OG share image moved to Phase 5 with the pass art._
4. **On-chain proofs**: `ContributionRegistry` and Foundry tests, deploy to Base Sepolia, batcher on the admin-set interval, proof endpoint, client-side "Verify" modal. _Done: `ContributionRegistry` (contracts/sourceguild-identity), batcher and recorder (`proofs/`), admin Proofs tab, Verify dialog that checks proofs in the browser and on-chain. See `docs/proofs.md`. Not yet deployed to Base Sepolia._
5. **Guild Pass and sponsorship**: `GuildPass` and `SponsorPool` contracts and tests, voucher signer, optional mint UI, sync worker, Sponsor page, admin balances. _Done: `GuildPass` (soulbound, EIP-712 vouchers, on-chain SVG) and `SponsorPool`, voucher issuance, event indexer, sync worker, mint in onboarding and on profiles, `/sponsor`, admin Guild Pass tab, PNG share card and share links. See `docs/guild-pass.md`. Not yet deployed._
6. **Hardening**: moderation tools, rate-limit tuning, docs (`docs/onboarding-projects.md`, `docs/guild-pass.md`), Base mainnet deployment checklist. _Done: GitHub rate-limit awareness (workers pause near the limit and on 403/429), API rate limiting, admin Users tab (XP adjust, re-run history check, void all), fixed Docker image, `docs/deployment-checklist.md`, rewritten README._

## 10. Decisions so far

| Topic | Decision |
| --- | --- |
| Which contributions are stored | Only SourceGuild users' PRs. New users get one check against the tracked repos |
| Proof batch interval | Admin-set (default weekly, minimum 24h), plus "Anchor now" |
| Guild Pass | Optional and minted once. Onboarding offers "Mint now" or "Skip for now", and the profile keeps the option |
| Chain | Base (Base Sepolia first). Other chains later |
| History horizon | Last 2 years, with a per-repo cap on historical XP (admin setting) |
| Repo-listed check | Yes: listing a repo credits existing users' past PRs there (within 2 years) |
| Gas | The user pays to mint. The platform pays for syncs, and anyone can donate through SponsorPool |
| XP scope | Admin-listed projects only |
| EAS | Deferred |
| Names (Guild Pass, XP, tier labels) | Placeholders, to rename later |
| Day-1 projects | Seed from `crypto-ecosystems`, with admin review before listing |

## 11. Still open

Nothing is blocking. Tier names, the "Guild Pass" and "XP" names, and the historical XP cap value can be tuned later without code changes beyond config.
