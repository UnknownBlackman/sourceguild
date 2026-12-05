# Onboarding projects and verified contributions

Merged PRs by SourceGuild users in **listed** projects become verified contributions and earn XP. Admins choose which projects count.

## Setup

Set `GITHUB_TOKEN` on the backend. It should be a read-only token (a fine-grained token with public-repository read access is enough). It's used for:

- importing projects (org/repo metadata),
- polling repos that don't have the SourceGuild GitHub App installed,
- the one-time search of a new user's past PRs.

Without it, only repos with the App installed sync (through webhooks), and onboarding checks wait until a token is configured.

Optional tuning (env):

| Variable | Default | Meaning |
| --- | --- | --- |
| `CONTRIBUTION_SYNC_TICK_MS` | 30000 | How often the worker looks for pending checks |
| `CONTRIBUTION_POLL_INTERVAL_MS` | 900000 | How often repos without the App are polled |
| `CONTRIBUTION_SYNC_DISABLED` | false | Turn the worker off (e.g. on extra API replicas) |

The history window (`xp.historyYears`, default 2) and the per-repo cap on XP from past work (`xp.historicalCapPerRepo`, default 500) are in **Admin → Projects → Settings**.

## Adding projects

In **Admin → Projects**:

- **One:** paste `https://github.com/<org>`, `<org>` or `<org>/<repo>`. Pick a tier (1 = 1.5× XP, 2 = 1×, 3 = 0.7×) and ecosystems. Tick "List now" to skip the queue.
- **Bulk:** one org or repo per line, up to 100. These go to the **Import queue**.

When you import an org, its public, non-fork repos are added. Repos start tracked if they aren't archived and were pushed to in the last year. Expand a project to change which repos are tracked.

Nothing earns XP until a project is **listed**.

## Seeding from the crypto ecosystems taxonomy

```bash
uvx open-dev-data export -e Ethereum ethereum.jsonl
cd backend
npm run seed:projects -- --file ../ethereum.jsonl --limit 200 --min-stars 200 --dry-run
npm run seed:projects -- --file ../ethereum.jsonl --limit 200 --min-stars 200
```

The script groups the taxonomy by GitHub owner and checks each one on GitHub. It skips owners with too few stars or no recent activity, and writes the rest **unlisted**. Only repos the taxonomy lists start tracked. Review them in the Import queue and list the ones you want. Run `npx ts-node prisma/seed-projects.ts` without arguments to see all options.

## What happens after listing

1. **Repo history check (once per repo):** the worker reads the repo's merged PRs from the last 2 years and credits those by existing SourceGuild users.
2. **Live updates:** repos with the App installed get webhooks on merge. Other repos are polled every 15 minutes.
3. **New users:** when someone links GitHub, one search over all tracked repos credits their past PRs (last 2 years).

A PR counts when it was merged into the default branch by someone other than its author (unless the project is marked "solo maintainer"), the author isn't a bot, and it isn't trivially small. Docs-only PRs need at least 10 changed lines, and lockfiles and build output aren't counted. Up to 5 PRs per user, per repo, per day earn XP. Past PRs found by the one-time checks are also capped per repo. PRs past the cap are still recorded, but earn 0 XP.

## Moderation

**Admin → Projects → Contributions** lets you search by GitHub login, wallet, repo or PR. **Void** reverses the XP with a ledger entry that records your reason, and **Restore** gives it back. Every XP change stays in the ledger.
