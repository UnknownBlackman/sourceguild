import { BadRequestException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, createSign, timingSafeEqual } from 'crypto';

const API = 'https://api.github.com';

export interface PrRef {
  owner: string;
  repo: string;
  number: number;
}

/**
 * Thin GitHub API client for one GitHub App, which provides both the webhooks
 * (installation, pull_request) and the user OAuth used to link accounts.
 *
 * Env:
 *   GITHUB_APP_ID, GITHUB_APP_PRIVATE_KEY (PEM; "\n" escapes allowed)
 *   GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET   (the App's OAuth credentials)
 *   GITHUB_WEBHOOK_SECRET
 */
@Injectable()
export class GitHubService {
  private tokenCache = new Map<number, { token: string; expiresAt: number }>();

  constructor(private config: ConfigService) {}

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
      if (e?.status === 404) return 'none';
      throw e;
    }
  }

  static canMerge(permission: string): boolean {
    return ['admin', 'maintain', 'write'].includes(permission);
  }

  private async installationToken(installationId: number): Promise<string> {
    const cached = this.tokenCache.get(installationId);
    if (cached && cached.expiresAt - 60_000 > Date.now()) return cached.token;

    const res = await fetch(`${API}/app/installations/${installationId}/access_tokens`, {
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

  private async request<T>(path: string, token: string): Promise<T> {
    const res = await fetch(`${API}${path}`, { headers: this.headers(token) });
    const json = await res.json();
    if (!res.ok) {
      throw Object.assign(new ServiceUnavailableException(`GitHub ${path} failed: ${json.message}`), {
        status: res.status,
      });
    }
    return json as T;
  }
}
