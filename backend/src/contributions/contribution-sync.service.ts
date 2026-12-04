import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ContributionSource, OnboardingCheckStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { GitHubRateLimitError, GitHubService, MergedPr } from '../github/github.service';
import { ContributionIngestService, TrackedRepo } from './contribution-ingest.service';

const SEARCH_QUERY_MAX = 256; // GitHub search query length limit
const MAX_SEARCH_PAGES = 20; // search returns at most 1000 results
const MAX_REPO_PAGES = 400;
const POLL_OVERLAP_MS = 10 * 60_000;
const MAX_ONBOARDING_FAILURES = 5;

/**
 * Background worker for contributions that don't arrive by webhook:
 *  - onboarding check: once per user, after GitHub is linked, searches their merged PRs
 *    in tracked repos (last `xp.historyYears`);
 *  - repo-listed check: once per repo, when it becomes tracked on a listed project, walks its
 *    merged PRs and keeps those by existing SourceGuild users;
 *  - polling: repos without the GitHub App installed, for PRs merged since the last poll.
 * Everything goes through ContributionIngestService, which is idempotent per PR.
 *
 * Env: CONTRIBUTION_SYNC_TICK_MS (default 30000), CONTRIBUTION_POLL_INTERVAL_MS (default 900000),
 *      CONTRIBUTION_SYNC_DISABLED=true to turn it off.
 */
@Injectable()
export class ContributionSyncService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(ContributionSyncService.name);
  private timer?: NodeJS.Timeout;
  private running = false;
  private lastPollAt = 0;
  /** Per user/repo retry backoff after failures (in memory; resets on restart). */
  private backoff = new Map<string, { until: number; failures: number }>();

  constructor(
    private config: ConfigService,
    private prisma: PrismaService,
    private settings: SettingsService,
    private github: GitHubService,
    private ingest: ContributionIngestService,
  ) {}

  async onApplicationBootstrap() {
    if (this.config.get('CONTRIBUTION_SYNC_DISABLED') === 'true') {
      this.logger.log('Contribution sync disabled (CONTRIBUTION_SYNC_DISABLED=true)');
      return;
    }
    if (!this.github.hasServerToken) {
      this.logger.warn('GITHUB_TOKEN not set: onboarding checks and polling are off; App-installed repos still sync');
    }
    // A restart mid-check leaves users RUNNING; run them again.
    await this.prisma.user
      .updateMany({ where: { onboardingCheckStatus: OnboardingCheckStatus.RUNNING }, data: { onboardingCheckStatus: OnboardingCheckStatus.PENDING } })
      .catch((e) => this.logger.warn(`Resetting running checks failed: ${e?.message}`));

    const interval = Number(this.config.get('CONTRIBUTION_SYNC_TICK_MS')) || 30_000;
    this.timer = setInterval(() => this.tick().catch((e) => this.logger.warn(`tick failed: ${e?.message}`)), interval);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async tick() {
    if (this.running) return;
    const paused = this.github.serverTokenPausedUntil;
    if (paused) {
      this.logger.debug(`GitHub budget low; pausing until ${paused.toISOString()}`);
      return;
    }
    this.running = true;
    try {
      await this.runOnboardingChecks();
      await this.runRepoListedChecks();
      const pollEvery = Number(this.config.get('CONTRIBUTION_POLL_INTERVAL_MS')) || 15 * 60_000;
      if (Date.now() - this.lastPollAt >= pollEvery) {
        this.lastPollAt = Date.now();
        await this.pollRepos();
      }
    } finally {
      this.running = false;
    }
  }

  // ───────────────────────── onboarding check (once per user) ─────────────────────────

  async runOnboardingChecks(limit = 3) {
    if (!this.github.hasServerToken) return; // cross-repo search needs GITHUB_TOKEN
    const users = await this.prisma.user.findMany({
      where: { onboardingCheckStatus: OnboardingCheckStatus.PENDING, githubId: { not: null }, githubLogin: { not: null } },
      orderBy: { updatedAt: 'asc' },
      take: 20,
      select: { id: true },
    });
    for (const u of users.filter((u) => this.ready(`user:${u.id}`)).slice(0, limit)) {
      await this.onboardingCheck(u.id);
    }
  }

  async onboardingCheck(userId: string) {
    const claimed = await this.prisma.user.updateMany({
      where: { id: userId, onboardingCheckStatus: OnboardingCheckStatus.PENDING },
      data: { onboardingCheckStatus: OnboardingCheckStatus.RUNNING },
    });
    if (claimed.count === 0) return null;

    const key = `user:${userId}`;
    try {
      const user = await this.prisma.user.findUniqueOrThrow({
        where: { id: userId },
        select: { id: true, githubId: true, githubLogin: true },
      });
      const result = await this.checkUserHistory(user);
      await this.prisma.user.update({
        where: { id: userId },
        data: { onboardingCheckStatus: OnboardingCheckStatus.DONE, onboardingCheckAt: new Date() },
      });
      this.backoff.delete(key);
      this.logger.log(`Onboarding check for ${user.githubLogin}: ${result.recorded} contributions, ${result.xp} XP`);
      return result;
    } catch (e: any) {
      if (e instanceof GitHubRateLimitError) {
        // Not the user's fault: put them back in the queue without counting a failure.
        await this.prisma.user.update({ where: { id: userId }, data: { onboardingCheckStatus: OnboardingCheckStatus.PENDING } });
        this.logger.warn(`Onboarding check for ${userId} paused by GitHub rate limit until ${e.resetAt.toISOString()}`);
        return null;
      }
      const failures = this.fail(key);
      const status = failures >= MAX_ONBOARDING_FAILURES ? OnboardingCheckStatus.FAILED : OnboardingCheckStatus.PENDING;
      await this.prisma.user.update({ where: { id: userId }, data: { onboardingCheckStatus: status } });
      this.logger.warn(`Onboarding check for ${userId} failed (${failures}x): ${e?.message}`);
      return null;
    }
  }

  private async checkUserHistory(user: { id: string; githubId: number | null; githubLogin: string | null }) {
    const result = { recorded: 0, xp: 0 };
    if (!user.githubId || !user.githubLogin) return result;

    const repos = await this.trackedRepos();
    if (!repos.length) return result;
    const byGithubId = new Map(repos.map((r) => [r.githubId, r]));
    const owners = [...new Set(repos.map((r) => r.fullName.split('/')[0].toLowerCase()))];

    const since = (await this.horizon()).toISOString().slice(0, 10);
    const base = `is:pr is:merged author:${user.githubLogin} merged:>=${since}`;
    const token = await this.github.readToken();

    for (const query of ContributionSyncService.chunkQueries(base, owners.map((o) => `user:${o}`))) {
      let after: string | null = null;
      for (let page = 0; page < MAX_SEARCH_PAGES; page++) {
        const res = await this.github.searchPrsPage(query, after, token);
        for (const pr of res.prs) {
          const repo = pr.repo && byGithubId.get(pr.repo.githubId);
          if (!repo || pr.authorId !== user.githubId) continue; // search matched by login; trust ids only
          const r = await this.ingest.ingest(pr, {
            repo,
            source: ContributionSource.ONBOARDING_CHECK,
            defaultBranch: pr.repo?.defaultBranch,
            userId: user.id,
          });
          if (r.recorded) {
            result.recorded++;
            result.xp += r.xp;
          }
        }
        if (!res.next) break;
        after = res.next;
      }
    }
    return result;
  }

  /** Splits `user:` qualifiers across as few queries as fit GitHub's 256-character limit. */
  static chunkQueries(base: string, qualifiers: string[], max = SEARCH_QUERY_MAX): string[] {
    const queries: string[] = [];
    let current = base;
    for (const q of qualifiers) {
      if (current !== base && current.length + 1 + q.length > max) {
        queries.push(current);
        current = base;
      }
      current += ` ${q}`;
    }
    if (current !== base) queries.push(current);
    return queries;
  }

  // ───────────────────────── repo-listed check (once per repo) ─────────────────────────

  async runRepoListedChecks(limit = 1) {
    const repos = await this.prisma.repository.findMany({
      where: { listedCheckAt: null, tracked: true, isActive: true, organization: { listed: true } },
      include: { organization: true },
      orderBy: { updatedAt: 'asc' },
      take: 10,
    });
    const runnable = repos.filter((r) => (r.installationId || this.github.hasServerToken) && this.ready(`repo:${r.id}`));
    for (const repo of runnable.slice(0, limit)) {
      await this.repoListedCheck(repo);
    }
  }

  async repoListedCheck(repo: TrackedRepo) {
    const startedAt = new Date();
    const key = `repo:${repo.id}`;
    try {
      const users = await this.linkedUsers();
      let recorded = 0;
      const { defaultBranch } = await this.walkMergedPrs(repo, await this.horizon(), async (pr, branch) => {
        const userId = pr.authorId ? users.get(pr.authorId) : undefined;
        if (!userId) return;
        const r = await this.ingest.ingest(pr, {
          repo,
          source: ContributionSource.REPO_LISTED_CHECK,
          defaultBranch: branch,
          userId,
        });
        if (r.recorded) recorded++;
      });
      await this.prisma.repository.update({
        where: { id: repo.id },
        data: { listedCheckAt: startedAt, syncCursor: startedAt, defaultBranch, lastSyncError: null },
      });
      this.backoff.delete(key);
      this.logger.log(`Listed check for ${repo.fullName}: ${recorded} contributions`);
    } catch (e: any) {
      this.fail(key, e);
      await this.recordError(repo.id, e);
    }
  }

  // ───────────────────────── polling (repos without the App) ─────────────────────────

  async pollRepos() {
    if (!this.github.hasServerToken) return;
    const repos = await this.prisma.repository.findMany({
      where: {
        tracked: true,
        isActive: true,
        installationId: null,
        listedCheckAt: { not: null },
        organization: { listed: true },
      },
      include: { organization: true },
    });
    if (!repos.length) return;
    const users = await this.linkedUsers();

    for (const repo of repos.filter((r) => this.ready(`repo:${r.id}`))) {
      const startedAt = new Date();
      const cursor = repo.syncCursor ?? repo.listedCheckAt!;
      try {
        const { defaultBranch } = await this.walkMergedPrs(
          repo,
          new Date(cursor.getTime() - POLL_OVERLAP_MS),
          async (pr, branch) => {
            const userId = pr.authorId ? users.get(pr.authorId) : undefined;
            if (userId) await this.ingest.ingest(pr, { repo, source: ContributionSource.POLL, defaultBranch: branch, userId });
          },
        );
        await this.prisma.repository.update({
          where: { id: repo.id },
          data: { syncCursor: startedAt, defaultBranch, lastSyncError: null },
        });
        this.backoff.delete(`repo:${repo.id}`);
      } catch (e: any) {
        this.fail(`repo:${repo.id}`, e);
        await this.recordError(repo.id, e);
        if (e instanceof GitHubRateLimitError) break; // the rest would fail the same way
      }
    }
  }

  // ───────────────────────── helpers ─────────────────────────

  /** Visits merged PRs, newest update first, until one was last updated before `stopBefore`. */
  private async walkMergedPrs(
    repo: TrackedRepo,
    stopBefore: Date,
    visit: (pr: MergedPr, defaultBranch: string | null) => Promise<void>,
  ) {
    const token = await this.github.readToken(repo.installationId);
    let after: string | null = null;
    let defaultBranch = repo.defaultBranch;
    for (let page = 0; page < MAX_REPO_PAGES; page++) {
      const res = await this.github.mergedPrsPage(repo.fullName, after, token);
      defaultBranch = res.defaultBranch ?? defaultBranch;
      for (const pr of res.prs) {
        // A PR's updatedAt is never earlier than its mergedAt, so nothing older can follow.
        if (pr.updatedAt < stopBefore) return { defaultBranch };
        if (pr.mergedAt >= stopBefore) await visit(pr, defaultBranch);
      }
      if (!res.next) break;
      after = res.next;
    }
    return { defaultBranch };
  }

  private trackedRepos() {
    return this.prisma.repository.findMany({
      where: { tracked: true, isActive: true, organization: { listed: true } },
      include: { organization: true },
    });
  }

  /** GitHub id → SourceGuild user id, for everyone with GitHub linked. */
  private async linkedUsers() {
    const users = await this.prisma.user.findMany({
      where: { githubId: { not: null } },
      select: { id: true, githubId: true },
    });
    return new Map(users.map((u) => [u.githubId!, u.id]));
  }

  private async horizon() {
    const years = await this.settings.get('xp.historyYears');
    const d = new Date();
    d.setUTCFullYear(d.getUTCFullYear() - years);
    return d;
  }

  private ready(key: string) {
    const b = this.backoff.get(key);
    return !b || b.until <= Date.now();
  }

  /** Records a failure; retries back off 10 minutes per failure, up to 6 hours. Rate limits don't count. */
  private fail(key: string, e?: unknown) {
    if (e instanceof GitHubRateLimitError) {
      this.backoff.set(key, { failures: this.backoff.get(key)?.failures ?? 0, until: e.resetAt.getTime() });
      return this.backoff.get(key)!.failures;
    }
    const failures = (this.backoff.get(key)?.failures ?? 0) + 1;
    this.backoff.set(key, { failures, until: Date.now() + Math.min(failures * 10, 360) * 60_000 });
    return failures;
  }

  private async recordError(repositoryId: string, e: any) {
    const message = String(e?.message ?? e).slice(0, 500);
    this.logger.warn(`Sync for repository ${repositoryId} failed: ${message}`);
    await this.prisma.repository.update({ where: { id: repositoryId }, data: { lastSyncError: message } }).catch(() => undefined);
  }
}
