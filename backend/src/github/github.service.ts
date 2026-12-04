import { BadRequestException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, createSign, timingSafeEqual } from 'crypto';

export interface PrRef {
  owner: string;
  repo: string;
  number: number;
}

export interface GitHubIssue {
  id: number;
  number: number;
  title: string;
  body: string | null;
  html_url: string;
  state: 'open' | 'closed';
  pull_request?: unknown;
  labels?: { name: string }[];
}

export interface PrFile {
  path: string;
  additions: number;
  deletions: number;
}

/** A merged pull request, normalised from GraphQL, REST or webhook payloads. */
export interface MergedPr {
  githubPrId: number;
  number: number;
  url: string;
  title: string;
  mergedAt: Date;
  updatedAt: Date;
  additions: number;
  deletions: number;
  baseRef: string;
  mergeCommitSha: string | null;
  authorId: number | null;
  authorLogin: string | null;
  authorIsBot: boolean;
  mergedById: number | null;
  files?: PrFile[];
  /** Present on search results, which span repositories. */
  repo?: { githubId: number; fullName: string; defaultBranch: string | null };
}

export interface GitHubRepoInfo {
  githubId: number;
  name: string;
  fullName: string;
  description: string | null;
  url: string;
  language: string | null;
  stars: number;
  forks: number;
  isArchived: boolean;
  isFork: boolean;
  pushedAt: Date | null;
  defaultBranch: string | null;
}

export interface GitHubOwnerInfo {
  login: string;
  type: 'Organization' | 'User';
  name: string | null;
  description: string | null;
  website: string | null;
  avatarUrl: string | null;
  /** Public, non-fork repos owned by the account, most stars first (up to 100). */
  repos: GitHubRepoInfo[];
}

/** Thrown when GitHub's rate limit (primary or secondary) stops a request. */
export class GitHubRateLimitError extends ServiceUnavailableException {
  constructor(readonly resetAt: Date) {
    super(`GitHub rate limit reached; retry after ${resetAt.toISOString()}`);
  }
}

export interface BountyCommand {
  amount: number;
  currency: 'USDC' | 'USDT';
  days?: number;
}

/**
 * Thin GitHub API client for one GitHub App, which provides both the webhooks
 * (installation, pull_request) and the user OAuth used to link accounts.
 *
 * Env:
 *   GITHUB_APP_ID, GITHUB_APP_PRIVATE_KEY (PEM; "\n" escapes allowed)
 *   GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET   (the App's OAuth credentials)
 *   GITHUB_WEBHOOK_SECRET
 *   GITHUB_API_URL  (optional; defaults to https://api.github.com, set for GitHub Enterprise)
 *   GITHUB_TOKEN    (read-only token for public data: project import, polling repos without
 *                    the App, and searching a new user's past PRs)
 */
@Injectable()
export class GitHubService {
  private tokenCache = new Map<number, { token: string; expiresAt: number }>();
  /** Budget of the shared GITHUB_TOKEN, from response headers. */
  private serverBudget = { remaining: Infinity, resetAt: 0, pausedUntil: 0 };

  constructor(private config: ConfigService) {}

  private get api(): string {
    return (this.config.get<string>('GITHUB_API_URL') || 'https://api.github.com').replace(/\/$/, '');
  }

  /**
   * Parses a `/bounty <amount> [USDC|USDT] [<n>d]` command from an issue comment, e.g.
   * "/bounty 250", "/bounty $1,500 usdt 14d". Returns null if the comment has no valid command.
   */
  static parseBountyCommand(text: string | null | undefined): BountyCommand | null {
    const line = text?.split(/\r?\n/).map((l) => l.trim()).find((l) => /^\/bounty\b/i.test(l));
    if (!line) return null;
    const m = line.match(/^\/bounty\s+\$?([\d,]+(?:\.\d{1,6})?)(?:\s+(usdc|usdt))?(?:\s+(\d{1,3})\s*d(?:ays?)?)?\s*$/i);
    if (!m) return null;
    const amount = Number(m[1].replace(/,/g, ''));
    const days = m[3] ? Number(m[3]) : undefined;
    if (!(amount > 0) || amount > 1_000_000_000) return null;
    if (days !== undefined && (days < 1 || days > 365)) return null;
    return { amount, currency: (m[2]?.toUpperCase() as 'USDC' | 'USDT') ?? 'USDC', days };
  }
  /** Parses https://github.com/<owner>/<repo>/pull/<n>[/files|/commits|…][?…][#…]. */
  static parsePrUrl(url: string | null | undefined): PrRef | null {
    if (!url) return null;
    const m = url.trim().match(/^https?:\/\/(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)(?:[/?#].*)?$/i);
    if (!m) return null;
    return { owner: m[1].toLowerCase(), repo: m[2].toLowerCase(), number: Number(m[3]) };
  }

  /** Checks X-Hub-Signature-256 against the raw request body. */
  verifyWebhookSignature(rawBody: Buffer | undefined, signature: string | undefined): boolean {
    const secret = this.config.get<string>('GITHUB_WEBHOOK_SECRET');
    if (!secret || !rawBody || !signature?.startsWith('sha256=')) return false;
    const expected = Buffer.from('sha256=' + createHmac('sha256', secret).update(rawBody).digest('hex'));
    const given = Buffer.from(signature);
    return expected.length === given.length && timingSafeEqual(expected, given);
  }

  /** Exchanges an OAuth `code` from the GitHub redirect for the user's identity. */
  async identifyUser(code: string): Promise<{ id: number; login: string }> {
    const clientId = this.config.get<string>('GITHUB_CLIENT_ID');
    const clientSecret = this.config.get<string>('GITHUB_CLIENT_SECRET');
    if (!clientId || !clientSecret) throw new ServiceUnavailableException('GitHub login is not configured');

    const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ client_id: clientId, client_secret: clientSecret, code }),
    });
    const token = await tokenRes.json();
    if (!token.access_token) {
      throw new BadRequestException(token.error_description || 'GitHub authorization failed');
    }

    const user = await this.request<{ id: number; login: string }>('/user', token.access_token);
    return { id: user.id, login: user.login };
  }

  /** The user's permission on a repo, via the App installation: admin | maintain | write | triage | read | none. */
  async repoPermission(installationId: number, fullName: string, login: string): Promise<string> {
    const token = await this.installationToken(installationId);
    try {
      const res = await this.request<{ role_name?: string; permission: string }>(
        `/repos/${fullName}/collaborators/${encodeURIComponent(login)}/permission`,
        token,
      );
      return res.role_name ?? res.permission;
    } catch (e: any) {
      if (e?.githubStatus === 404) return 'none';
      throw e;
    }
  }

  async getIssue(installationId: number, fullName: string, number: number): Promise<GitHubIssue> {
    const token = await this.installationToken(installationId);
    return this.request<GitHubIssue>(`/repos/${fullName}/issues/${number}`, token);
  }

  /** Open issues (not PRs), most recently updated first. */
  async listOpenIssues(installationId: number, fullName: string): Promise<GitHubIssue[]> {
    const token = await this.installationToken(installationId);
    const items = await this.request<GitHubIssue[]>(
      `/repos/${fullName}/issues?state=open&sort=updated&per_page=50`,
      token,
    );
    return items.filter((i) => !i.pull_request);
  }

  /** Posts as the App's bot account. Requires the App's "Issues: write" permission. */
  async commentOnIssue(installationId: number, fullName: string, number: number, body: string): Promise<void> {
    const token = await this.installationToken(installationId);
    await this.request(`/repos/${fullName}/issues/${number}/comments`, token, { method: 'POST', body: { body } });
  }

  // ───────────────────────── public data (contributions) ─────────────────────────

  /**
   * Background workers should wait until this time: the shared token is rate-limited, or close
   * enough to its limit that the rest is kept for people (admin imports, account linking).
   */
  get serverTokenPausedUntil(): Date | null {
    const until = this.serverBudget.pausedUntil;
    return until > Date.now() ? new Date(until) : null;
  }

  static readonly RESERVE = 200;

  /** Records rate-limit headers for GITHUB_TOKEN and throws if this response was rate-limited. */
  private trackRateLimit(res: Response, token: string, json: any) {
    const remaining = Number(res.headers.get('x-ratelimit-remaining'));
    const reset = Number(res.headers.get('x-ratelimit-reset')) * 1000;
    const retryAfter = Number(res.headers.get('retry-after')) * 1000;
    const limited =
      res.status === 429 ||
      (res.status === 403 && (remaining === 0 || !!retryAfter || /rate limit/i.test(json?.message ?? ''))) ||
      json?.errors?.some?.((e: any) => e?.type === 'RATE_LIMITED');
    const resetAt = retryAfter ? Date.now() + retryAfter : reset || Date.now() + 60_000;

    if (token === this.config.get<string>('GITHUB_TOKEN')) {
      if (Number.isFinite(remaining)) this.serverBudget.remaining = remaining;
      if (reset) this.serverBudget.resetAt = reset;
      if (limited || (Number.isFinite(remaining) && remaining < GitHubService.RESERVE && reset)) {
        this.serverBudget.pausedUntil = Math.max(this.serverBudget.pausedUntil, resetAt);
      }
    }
    if (limited) throw new GitHubRateLimitError(new Date(resetAt));
  }

  /** True when public GitHub data can be read without an App installation. */
  get hasServerToken(): boolean {
    return !!this.config.get<string>('GITHUB_TOKEN');
  }

  /** Token for reading public data: the repo's App installation if any, otherwise GITHUB_TOKEN. */
  async readToken(installationId?: number | null): Promise<string> {
    if (installationId && this.config.get('GITHUB_APP_ID') && this.config.get('GITHUB_APP_PRIVATE_KEY')) {
      return this.installationToken(installationId);
    }
    const token = this.config.get<string>('GITHUB_TOKEN');
    if (!token) throw new ServiceUnavailableException('GITHUB_TOKEN is not configured');
    return token;
  }

  /** Parses "owner", "owner/repo" or a github.com URL to either. */
  static parseRepoTarget(input: string): { owner: string; repo?: string } | null {
    const t = input.trim().replace(/\.git$/, '').replace(/\/+$/, '');
    const m =
      t.match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/([A-Za-z0-9-]{1,39})(?:\/([\w.-]{1,100}))?(?:[/?#].*)?$/i) ??
      t.match(/^([A-Za-z0-9-]{1,39})(?:\/([\w.-]{1,100}))?$/);
    if (!m) return null;
    return { owner: m[1], repo: m[2] };
  }

  async getOwner(login: string, token: string): Promise<GitHubOwnerInfo | null> {
    const data = await this.graphql<any>(
      `query($login: String!) {
        repositoryOwner(login: $login) {
          __typename login avatarUrl
          ... on Organization { name description websiteUrl }
          ... on User { name bio websiteUrl }
          repositories(first: 100, privacy: PUBLIC, isFork: false, ownerAffiliations: OWNER,
                       orderBy: { field: STARGAZERS, direction: DESC }) {
            nodes { ${REPO_FIELDS} }
          }
        }
      }`,
      { login },
      token,
    );
    const o = data.repositoryOwner;
    if (!o) return null;
    return {
      login: o.login,
      type: o.__typename === 'Organization' ? 'Organization' : 'User',
      name: o.name ?? null,
      description: o.description ?? o.bio ?? null,
      website: o.websiteUrl ?? null,
      avatarUrl: o.avatarUrl ?? null,
      repos: (o.repositories?.nodes ?? []).filter(Boolean).map(toRepoInfo),
    };
  }

  async getRepo(fullName: string, token: string): Promise<GitHubRepoInfo | null> {
    const [owner, name] = fullName.split('/');
    const data = await this.graphql<any>(
      `query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { ${REPO_FIELDS} } }`,
      { owner, name },
      token,
    );
    return data.repository ? toRepoInfo(data.repository) : null;
  }

  /** One page of a repo's merged PRs, most recently updated first. */
  async mergedPrsPage(fullName: string, after: string | null, token: string) {
    const [owner, name] = fullName.split('/');
    const data = await this.graphql<any>(
      `query($owner: String!, $name: String!, $after: String) {
        repository(owner: $owner, name: $name) {
          defaultBranchRef { name }
          pullRequests(states: MERGED, first: 50, after: $after, orderBy: { field: UPDATED_AT, direction: DESC }) {
            pageInfo { hasNextPage endCursor }
            nodes { ${PR_FIELDS} }
          }
        }
      }`,
      { owner, name, after },
      token,
    );
    const repo = data.repository;
    if (!repo) throw new ServiceUnavailableException(`Repository ${fullName} not found`);
    return {
      defaultBranch: (repo.defaultBranchRef?.name as string) ?? null,
      prs: (repo.pullRequests.nodes ?? []).filter(Boolean).map(toMergedPr) as MergedPr[],
      next: repo.pullRequests.pageInfo.hasNextPage ? (repo.pullRequests.pageInfo.endCursor as string) : null,
    };
  }

  /** One page of a PR search (e.g. "is:pr is:merged author:alice user:org"). Results span repos. */
  async searchPrsPage(query: string, after: string | null, token: string) {
    const data = await this.graphql<any>(
      `query($q: String!, $after: String) {
        search(type: ISSUE, query: $q, first: 50, after: $after) {
          pageInfo { hasNextPage endCursor }
          nodes {
            ... on PullRequest {
              ${PR_FIELDS}
              repository { databaseId nameWithOwner defaultBranchRef { name } }
            }
          }
        }
      }`,
      { q: query, after },
      token,
    );
    const prs = (data.search.nodes ?? [])
      .filter((n: any) => n?.databaseId)
      .map((n: any) => ({
        ...toMergedPr(n),
        repo: {
          githubId: n.repository.databaseId,
          fullName: n.repository.nameWithOwner,
          defaultBranch: n.repository.defaultBranchRef?.name ?? null,
        },
      })) as MergedPr[];
    return { prs, next: data.search.pageInfo.hasNextPage ? (data.search.pageInfo.endCursor as string) : null };
  }

  /** Changed files of a PR (first 100), for classifying webhook PRs. */
  async prFiles(fullName: string, number: number, token: string): Promise<PrFile[]> {
    const files = await this.request<{ filename: string; additions: number; deletions: number }[]>(
      `/repos/${fullName}/pulls/${number}/files?per_page=100`,
      token,
    );
    return files.map((f) => ({ path: f.filename, additions: f.additions, deletions: f.deletions }));
  }

  private async graphql<T>(query: string, variables: Record<string, unknown>, token: string): Promise<T> {
    const res = await fetch(`${this.api}/graphql`, {
      method: 'POST',
      headers: { ...this.headers(token), 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, variables }),
    });
    const json = await res.json().catch(() => ({}));
    this.trackRateLimit(res, token, json);
    if (!res.ok || json.errors?.length) {
      const message = json.errors?.map((e: any) => e.message).join('; ') || json.message || res.statusText;
      throw Object.assign(new ServiceUnavailableException(`GitHub GraphQL failed: ${message}`), {
        githubStatus: res.status,
      });
    }
    return json.data as T;
  }

  static canMerge(permission: string): boolean {
    return ['admin', 'maintain', 'write'].includes(permission);
  }

  private async installationToken(installationId: number): Promise<string> {
    const cached = this.tokenCache.get(installationId);
    if (cached && cached.expiresAt - 60_000 > Date.now()) return cached.token;

    const res = await fetch(`${this.api}/app/installations/${installationId}/access_tokens`, {
      method: 'POST',
      headers: this.headers(this.appJwt()),
    });
    const json = await res.json();
    if (!res.ok) throw new ServiceUnavailableException(`GitHub installation token failed: ${json.message}`);
    this.tokenCache.set(installationId, { token: json.token, expiresAt: Date.parse(json.expires_at) });
    return json.token;
  }

  /** Short-lived RS256 JWT identifying the App itself. */
  private appJwt(): string {
    const appId = this.config.get<string>('GITHUB_APP_ID');
    const pem = this.config.get<string>('GITHUB_APP_PRIVATE_KEY')?.replace(/\\n/g, '\n');
    if (!appId || !pem) throw new ServiceUnavailableException('GitHub App is not configured');

    const now = Math.floor(Date.now() / 1000);
    const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const unsigned = `${enc({ alg: 'RS256', typ: 'JWT' })}.${enc({ iat: now - 60, exp: now + 540, iss: appId })}`;
    const signature = createSign('RSA-SHA256').update(unsigned).sign(pem, 'base64url');
    return `${unsigned}.${signature}`;
  }

  private headers(token: string) {
    return {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'sourceguild',
    };
  }

  private async request<T>(
    path: string,
    token: string,
    opts: { method?: string; body?: unknown } = {},
  ): Promise<T> {
    const res = await fetch(`${this.api}${path}`, {
      method: opts.method ?? 'GET',
      headers: { ...this.headers(token), ...(opts.body ? { 'Content-Type': 'application/json' } : {}) },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    const json = await res.json().catch(() => ({}));
    this.trackRateLimit(res, token, json);
    if (!res.ok) {
      throw Object.assign(new ServiceUnavailableException(`GitHub ${path} failed: ${json.message}`), {
        githubStatus: res.status, // not `status`: Nest would send that as our own HTTP status
      });
    }
    return json as T;
  }
}

const REPO_FIELDS = `databaseId name nameWithOwner description url primaryLanguage { name }
  stargazerCount forkCount isArchived isFork pushedAt defaultBranchRef { name }`;

const PR_FIELDS = `databaseId number url title mergedAt updatedAt additions deletions baseRefName
  mergeCommit { oid }
  author { __typename login ... on User { databaseId } }
  mergedBy { __typename ... on User { databaseId } }
  files(first: 100) { nodes { path additions deletions } }`;

function toRepoInfo(r: any): GitHubRepoInfo {
  return {
    githubId: r.databaseId,
    name: r.name,
    fullName: r.nameWithOwner,
    description: r.description ?? null,
    url: r.url,
    language: r.primaryLanguage?.name ?? null,
    stars: r.stargazerCount ?? 0,
    forks: r.forkCount ?? 0,
    isArchived: !!r.isArchived,
    isFork: !!r.isFork,
    pushedAt: r.pushedAt ? new Date(r.pushedAt) : null,
    defaultBranch: r.defaultBranchRef?.name ?? null,
  };
}

function toMergedPr(n: any): MergedPr {
  return {
    githubPrId: n.databaseId,
    number: n.number,
    url: n.url,
    title: n.title,
    mergedAt: new Date(n.mergedAt),
    updatedAt: new Date(n.updatedAt),
    additions: n.additions ?? 0,
    deletions: n.deletions ?? 0,
    baseRef: n.baseRefName,
    mergeCommitSha: n.mergeCommit?.oid ?? null,
    authorId: n.author?.databaseId ?? null,
    authorLogin: n.author?.login ?? null,
    authorIsBot: n.author?.__typename === 'Bot' || /\[bot\]$/i.test(n.author?.login ?? ''),
    mergedById: n.mergedBy?.databaseId ?? null,
    files: n.files?.nodes?.filter(Boolean).map((f: any) => ({ path: f.path, additions: f.additions, deletions: f.deletions })),
  };
}
