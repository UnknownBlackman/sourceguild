import { Injectable, Logger } from '@nestjs/common';
import { BountyStatus, ContributionSource, NotificationType, SubmissionStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { SubmissionsService } from '../submissions/submissions.service';
import { GitHubService } from './github.service';
import type { TrackedRepo } from '../contributions/contribution-ingest.service';
import { AutoReleaseService } from './auto-release.service';
import { IssueBountyService } from './issue-bounty.service';
import { ContributionIngestService } from '../contributions/contribution-ingest.service';

/** The subset of GitHub webhook payloads we rely on. */
interface RepoPayload {
  id: number;
  name: string;
  full_name: string;
  html_url: string;
  description?: string | null;
  language?: string | null;
  stargazers_count?: number;
  forks_count?: number;
  default_branch?: string;
  owner?: { login: string; type?: string; avatar_url?: string };
}

@Injectable()
export class GitHubWebhookService {
  private readonly logger = new Logger(GitHubWebhookService.name);

  constructor(
    private prisma: PrismaService,
    private notifications: NotificationsService,
    private submissions: SubmissionsService,
    private autoRelease: AutoReleaseService,
    private issueBounties: IssueBountyService,
    private ingest: ContributionIngestService,
    private github: GitHubService,
  ) {}

  async handle(event: string, payload: any): Promise<string> {
    switch (event) {
      case 'ping':
        return 'pong';
      case 'installation':
        return this.onInstallation(payload);
      case 'installation_repositories':
        return this.onInstallationRepositories(payload);
      case 'pull_request':
        return this.onPullRequest(payload);
      case 'issue_comment':
        return this.issueBounties.onIssueComment(payload);
      default:
        return `ignored ${event}`;
    }
  }

  // ───────────────────────── installations ─────────────────────────

  private async onInstallation(payload: any): Promise<string> {
    const installationId: number = payload.installation.id;
    if (payload.action === 'deleted' || payload.action === 'suspend') {
      await this.prisma.repository.updateMany({ where: { installationId }, data: { installationId: null } });
      return `uninstalled ${installationId}`;
    }
    if (payload.action === 'created' || payload.action === 'unsuspend') {
      const account = payload.installation.account;
      for (const repo of payload.repositories ?? []) {
        await this.upsertRepository({ ...repo, owner: account }, installationId);
      }
      return `installed ${installationId}`;
    }
    return `ignored installation.${payload.action}`;
  }

  private async onInstallationRepositories(payload: any): Promise<string> {
    const installationId: number = payload.installation.id;
    const account = payload.installation.account;
    for (const repo of payload.repositories_added ?? []) {
      await this.upsertRepository({ ...repo, owner: account }, installationId);
    }
    const removed = (payload.repositories_removed ?? []).map((r: RepoPayload) => r.id);
    if (removed.length) {
      await this.prisma.repository.updateMany({
        where: { githubId: { in: removed } },
        data: { installationId: null },
      });
    }
    return `repos +${payload.repositories_added?.length ?? 0} -${removed.length}`;
  }

  private async upsertRepository(repo: RepoPayload, installationId: number) {
    const login = repo.owner?.login ?? repo.full_name.split('/')[0];
    const org = await this.prisma.organization.upsert({
      where: { slug: login.toLowerCase() },
      update: { githubOrg: login },
      create: { name: login, slug: login.toLowerCase(), githubOrg: login, logo: repo.owner?.avatar_url },
    });
    const data = {
      name: repo.name,
      fullName: repo.full_name,
      url: repo.html_url ?? `https://github.com/${repo.full_name}`,
      description: repo.description ?? undefined,
      language: repo.language ?? undefined,
      defaultBranch: repo.default_branch ?? undefined,
      installationId,
      isActive: true,
    };
    await this.prisma.repository.upsert({
      where: { githubId: repo.id },
      update: data,
      create: { ...data, githubId: repo.id, organizationId: org.id },
    });
  }

  // ───────────────────────── merged pull requests ─────────────────────────

  private async onPullRequest(payload: any): Promise<string> {
    const pr = payload.pull_request;
    if (payload.action !== 'closed' || !pr?.merged) return 'ignored: not a merge';

    const repo = await this.prisma.repository.findUnique({
      where: { githubId: payload.repository.id },
      include: { organization: true },
    });
    if (!repo) return 'ignored: unknown repository';

    // Only merges into the default branch count as the maintainer accepting the work.
    if (pr.base?.ref !== payload.repository.default_branch) return 'ignored: not the default branch';

    // Verified contribution + XP (listed projects only). Never blocks the bounty flow below.
    const contribution = await this.recordContribution(pr, repo, payload.repository.default_branch).catch((e) => {
      this.logger.warn(`Recording contribution for PR ${pr.html_url} failed: ${e?.message}`);
      return 'contribution: error';
    });
    const bountyResult = await this.matchBountySubmissions(pr, repo, payload);
    return `${contribution}; ${bountyResult}`;
  }

  private async recordContribution(pr: any, repo: TrackedRepo, defaultBranch: string): Promise<string> {
    if (!ContributionIngestService.isTracked(repo)) return 'contribution: repo not tracked';
    const result = await this.ingest.ingest(
      {
        githubPrId: pr.id,
        number: pr.number,
        url: pr.html_url,
        title: pr.title ?? '',
        mergedAt: new Date(pr.merged_at ?? Date.now()),
        updatedAt: new Date(pr.updated_at ?? Date.now()),
        additions: pr.additions ?? 0,
        deletions: pr.deletions ?? 0,
        baseRef: pr.base?.ref,
        mergeCommitSha: pr.merge_commit_sha ?? null,
        authorId: pr.user?.id ?? null,
        authorLogin: pr.user?.login ?? null,
        authorIsBot: pr.user?.type === 'Bot',
        mergedById: pr.merged_by?.id ?? null,
      },
      {
        repo,
        source: ContributionSource.WEBHOOK,
        defaultBranch,
        loadFiles: async () =>
          this.github.prFiles(repo.fullName, pr.number, await this.github.readToken(repo.installationId)),
      },
    );
    return result.recorded ? `contribution: +${result.xp} XP` : `contribution: ${result.reason}`;
  }

  private async matchBountySubmissions(pr: any, repo: TrackedRepo, payload: any): Promise<string> {
    const [owner, name] = (payload.repository.full_name as string).toLowerCase().split('/');
    const candidates = await this.prisma.submission.findMany({
      where: {
        bounty: { repositoryId: repo.id },
        status: { in: [SubmissionStatus.PENDING, SubmissionStatus.REJECTED] },
        mergedAt: null,
        prUrl: { contains: `/pull/${pr.number}` },
      },
      include: { bounty: true, user: { select: { githubId: true } } },
      orderBy: { createdAt: 'asc' },
    });
    const matching = candidates.filter((s) => {
      const ref = GitHubService.parsePrUrl(s.prUrl);
      return ref && ref.owner === owner && ref.repo === name && ref.number === pr.number;
    });
    if (!matching.length) return 'ignored: no submission for this PR';

    const results: string[] = [];
    for (const submission of matching) {
      results.push(await this.onSubmissionMerged(submission, pr));
    }
    return results.join('; ');
  }

  private async onSubmissionMerged(
    submission: Awaited<ReturnType<typeof this.prisma.submission.findMany>>[number] & {
      bounty: any;
      user: { githubId: number | null };
    },
    pr: any,
  ): Promise<string> {
    const { bounty } = submission;
    const prLink = `PR #${pr.number}`;

    if (bounty.status === BountyStatus.COMPLETED || bounty.status === BountyStatus.CANCELLED) {
      return `${submission.id}: bounty already settled`;
    }

    // The PR must be authored by the GitHub account the submitter linked.
    if (!submission.user.githubId || submission.user.githubId !== pr.user?.id) {
      await this.notifyCreator(
        bounty,
        'Merged PR Needs Review',
        `${prLink} was merged, but its author doesn't match the GitHub account of the contributor who submitted it. Review it manually.`,
        submission.id,
      );
      return `${submission.id}: author mismatch`;
    }

    // A contributor with write access must not be able to pay themselves by merging their own PR.
    if (pr.merged_by?.id === pr.user.id) {
      await this.notifyCreator(
        bounty,
        'Self-merged PR Needs Review',
        `${prLink} was merged by its own author, so it was not treated as maintainer approval. Review it manually.`,
        submission.id,
      );
      return `${submission.id}: self-merged`;
    }

    const { count } = await this.prisma.submission.updateMany({
      where: { id: submission.id, mergedAt: null },
      data: { mergedAt: new Date(pr.merged_at ?? Date.now()), mergeCommitSha: pr.merge_commit_sha ?? null },
    });
    if (count === 0) return `${submission.id}: already recorded`; // webhook redelivery

    await this.notifications.create({
      userId: submission.userId,
      type: NotificationType.PR_MERGED,
      title: 'PR Merged',
      message: `Your ${prLink} for "${bounty.title}" was merged.`,
      entityId: submission.id,
      entityType: 'SUBMISSION',
    });

    if (Number(bounty.amount) === 0) {
      await this.submissions.approveUnpaid(submission.id, bounty);
      return `${submission.id}: approved (unpaid bounty)`;
    }

    if (bounty.escrowId && bounty.autoRelease) {
      try {
        await this.autoRelease.queue(submission.id);
        return `${submission.id}: payout queued`;
      } catch (err: any) {
        // Retried by AutoReleaseService's timer.
        this.logger.warn(`Queueing payout for ${submission.id} failed, will retry: ${err?.message}`);
        return `${submission.id}: queue failed, will retry`;
      }
    }

    await this.notifyCreator(
      bounty,
      'PR Merged — Release Payment',
      `${prLink} for "${bounty.title}" was merged. Release the payment from the bounty page.`,
      submission.id,
    );
    return `${submission.id}: merged, manual release`;
  }

  private async notifyCreator(bounty: { creatorId: string | null }, title: string, message: string, submissionId: string) {
    if (!bounty.creatorId) return;
    await this.notifications.create({
      userId: bounty.creatorId,
      type: NotificationType.PR_MERGED,
      title,
      message,
      entityId: submissionId,
      entityType: 'SUBMISSION',
    });
  }
}
