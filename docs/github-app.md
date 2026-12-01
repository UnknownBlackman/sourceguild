# GitHub App setup

SourceGuild uses one GitHub App for two things:

- **Webhooks**: learning which repos it is installed on, and when PRs are merged.
- **"Connect GitHub"**: proving which GitHub account a contributor owns, so a merged PR can be matched to the person who submitted it.
- **Issue bounties**: maintainers can create bounties with a `/bounty` comment, and the bot posts updates on the issue.

## 1. Register the App

GitHub → Settings → Developer settings → GitHub Apps → **New GitHub App**

| Setting | Value |
| --- | --- |
| Homepage URL | your frontend URL |
| Callback URL | `https://<frontend>/?view=github-callback` (add `http://localhost:3000/?view=github-callback` for dev) |
| Request user authorization (OAuth) during installation | off |
| Webhook URL | `https://<backend>/api/github/webhook` |
| Webhook secret | a long random string → `GITHUB_WEBHOOK_SECRET` |
| Repository permissions | **Pull requests: Read-only**, **Issues: Read and write**, **Metadata: Read-only** |
| Subscribe to events | **Pull request**, **Issue comment** (installation events are always sent) |
| Where can this App be installed | Any account |

After creating it:

- **App ID** → `GITHUB_APP_ID`
- **Client ID** → `GITHUB_CLIENT_ID` (backend) and `VITE_GITHUB_CLIENT_ID` (frontend)
- **Generate a client secret** → `GITHUB_CLIENT_SECRET`
- **Generate a private key** → `GITHUB_APP_PRIVATE_KEY` (the PEM file's contents)

Set `FRONTEND_URL` on the backend too, so the bot's links point at your app.

For local webhooks, forward deliveries with a tunnel (e.g. `smee.io` or `cloudflared`).

## 2. Release agent

Auto-release needs a hot wallet that the escrow trusts to *queue* payouts:

1. Create a fresh key and put it in `RELEASE_AGENT_PRIVATE_KEY`. Fund it with a little ETH for gas, and never store bounty funds in it.
2. From the escrow owner (multisig), call `setReleaseAgent(<agent address>)`, or set `RELEASE_AGENT` when deploying.

The agent can only queue payouts on escrows whose company opted in. Each queued payout waits 24 hours, and during that time the company can cancel it, which sends the case to the arbiter. If the key leaks, call `setReleaseAgent(0x0)` from the owner and cancel any suspicious queued payouts.

## 3. Flow

1. A maintainer installs the App on a repo. The repo then appears in "Post Bounty".
2. The company posts a bounty on that repo (they need write access to it) and leaves **Pay automatically when the PR is merged** checked.
3. The contributor connects GitHub and submits a PR URL from that repo.
4. A maintainer merges the PR into the default branch. The backend checks that:
   - the PR author is the submitter's linked GitHub account,
   - the PR was not merged by its own author,
   - the merge target is the default branch.

   If all three pass, it queues the payout on-chain.
5. After 24 hours the backend executes the payout (anyone can). The chain sync then approves the submission, records the payment, and awards reputation.

## Bounties from issues

- **From GitHub:** a maintainer comments on an issue:

  ```
  /bounty 250            # 250 USDC, 14-day duration once funded
  /bounty $1,500 usdt 30d
  ```

  The bot creates a **draft** bounty and replies with a link. The maintainer opens it, connects their wallet and funds it. The bounty then goes live, and the bot announces it on the issue. It comments again when the bounty is paid.

  Only users with write access whose GitHub account is linked on SourceGuild can create bounties this way, and each issue can have one active bounty.
- **From the app:** pick a connected repository in "Post Bounty", then pick an open issue. The title and description are filled in from it.

## Bounties that aren't code

When posting, choose a type of work: Code, Docs, Design, Content, Audit or Other.

- **Code and Docs** are pull requests. On a connected repo they get the merge-verified flow above, including auto-pay. Docs that live in a repo are just PRs.
- **Design, Content, Audit and Other** aren't tied to a repo. Contributors submit a link to the deliverable (a Figma file, a published doc, an article, a report). The creator reviews it and accepts it, which pays from their wallet. If they reject unfairly or never respond, the contributor can raise a dispute, the same as for code.
