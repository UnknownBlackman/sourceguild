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
 */
@Injectable()
export class GitHubService {
  private tokenCache = new Map<number, { token: string; expiresAt: number }>();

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
    const json = await res.json();
    if (!res.ok) {
      throw Object.assign(new ServiceUnavailableException(`GitHub ${path} failed: ${json.message}`), {
        githubStatus: res.status, // not `status`: Nest would send that as our own HTTP status
      });
    }
    return json as T;
  }
}
