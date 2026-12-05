# SourceGuild

**Verifiable proof of open-source work in web3.**

SourceGuild checks every merged pull request in the web3 projects it tracks, turns it into XP, and gives contributors a public, portable record: a profile, a leaderboard rank, a README badge, Merkle proofs anchored on Base, and an optional soulbound Guild Pass. Paid bounties, escrowed in USDC/USDT and settled on merge, are part of the same record.

## How it works

1. **Projects are onboarded by admins.** Import GitHub orgs or repos one at a time, in bulk, or from the Electric Capital crypto-ecosystems taxonomy. Nothing earns XP until a project is listed.
2. **Contributors link a wallet and GitHub.** One check credits their merged PRs from the last two years in tracked repos. After that, webhooks (repos with the GitHub App) and polling (the rest) pick up new merges.
3. **Every merge is verified:** default branch, merged by someone else, not a bot, not trivial, with daily and historical caps. Then it's scored and written to an append-only XP ledger.
4. **Proofs are anchored.** On an admin-set interval, new contributions are batched into a Merkle tree and the root is written to `ContributionRegistry`. Anyone can check a contribution in the browser or against the contract.
5. **Show it off:** profile pages (`/u/<login>`), a leaderboard, a README badge, social share cards, and a soulbound Guild Pass NFT whose tier follows XP.

## Repository

```
backend/     NestJS API, Prisma (PostgreSQL), background workers
frontend/    React 19 + Vite, react-router, Reown AppKit / wagmi
contracts/
  onchainio-escrow/       BountyEscrow (Foundry)
  sourceguild-identity/   ContributionRegistry, GuildPass, SponsorPool (Foundry)
docs/        Setup and operations guides
```

## Getting started

Prerequisites: Node (see `.nvmrc`), PostgreSQL, [Foundry](https://book.getfoundry.sh) for contracts.

```bash
npm install
cp backend/env.example backend/.env       # fill in DATABASE_URL, JWT_SECRET, GitHub settings…
cp frontend/env.example frontend/.env
npm run prisma:migrate -w backend
npm run dev                               # frontend :3000, API :3001/api, docs :3001/api/docs
```

### Tests

```bash
npm test -w backend
cd contracts/sourceguild-identity && forge test
cd contracts/onchainio-escrow && forge test
```

## Guides

| Guide | What's in it |
| --- | --- |
| [docs/plan-verifiable-contributions.md](docs/plan-verifiable-contributions.md) | The design and the phases it was built in |
| [docs/onboarding-projects.md](docs/onboarding-projects.md) | Adding projects, seeding, verification rules, moderation |
| [docs/proofs.md](docs/proofs.md) | Merkle proofs and ContributionRegistry |
| [docs/guild-pass.md](docs/guild-pass.md) | The Guild Pass NFT, syncing and the sponsor pool |
| [docs/github-app.md](docs/github-app.md) | GitHub App, webhooks, bounty auto-release |
| [docs/deployment-checklist.md](docs/deployment-checklist.md) | Keys, contracts, env, first run, monitoring |

## License

MIT
