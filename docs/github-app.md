# GitHub App setup

SourceGuild uses one GitHub App for two things:

- **Webhooks**: learning which repos it is installed on, and when PRs are merged.
- **"Connect GitHub"**: proving which GitHub account a contributor owns, so a merged PR can be matched to the person who submitted it.

## 1. Register the App

GitHub → Settings → Developer settings → GitHub Apps → **New GitHub App**

| Setting | Value |
| --- | --- |
| Homepage URL | your frontend URL |
| Callback URL | `https://<frontend>/?view=github-callback` (add `http://localhost:3000/?view=github-callback` for dev) |
| Request user authorization (OAuth) during installation | off |
| Webhook URL | `https://<backend>/api/github/webhook` |
| Webhook secret | a long random string → `GITHUB_WEBHOOK_SECRET` |
| Repository permissions | **Pull requests: Read-only**, **Metadata: Read-only** |
| Subscribe to events | **Pull request** (installation events are always sent) |
| Where can this App be installed | Any account |

After creating it:

- **App ID** → `GITHUB_APP_ID`
- **Client ID** → `GITHUB_CLIENT_ID` (backend) and `VITE_GITHUB_CLIENT_ID` (frontend)
- **Generate a client secret** → `GITHUB_CLIENT_SECRET`
- **Generate a private key** → `GITHUB_APP_PRIVATE_KEY` (the PEM file's contents)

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
