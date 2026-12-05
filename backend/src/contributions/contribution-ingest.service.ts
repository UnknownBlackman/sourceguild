import { Injectable, Logger } from '@nestjs/common';
import { ContributionSource, ContributionStatus, Organization, Prisma, Repository, XpSource } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { XpService } from '../xp/xp.service';
import type { MergedPr, PrFile } from '../github/github.service';
import { SCORING, changedLines, classify, score, verify } from './scoring';

export type TrackedRepo = Repository & { organization: Organization };

export interface IngestContext {
  repo: TrackedRepo;
  source: ContributionSource;
  /** The repo's default branch, if known; falls back to the stored one. */
  defaultBranch?: string | null;
  /** Fetches the PR's changed files when the PR doesn't carry them (webhooks). Called only if needed. */
  loadFiles?: () => Promise<PrFile[]>;
  /** SourceGuild user id for the PR author, if the caller already looked it up. */
  userId?: string;
}

export interface IngestResult {
  recorded: boolean;
  /** Why it wasn't recorded. */
  reason?: string;
  contributionId?: string;
  /** XP awarded (0 when not recorded or past the historical cap). */
  xp: number;
}

const HISTORICAL: ContributionSource[] = [ContributionSource.ONBOARDING_CHECK, ContributionSource.REPO_LISTED_CHECK];

/**
 * Turns a merged PR into a verified Contribution (+ XP) for a SourceGuild user.
 * Idempotent per PR, so webhooks, polling and the one-time checks can overlap safely.
 */
@Injectable()
export class ContributionIngestService {
  private readonly logger = new Logger(ContributionIngestService.name);

  constructor(
    private prisma: PrismaService,
    private xp: XpService,
    private settings: SettingsService,
  ) {}

  /** Tracked = repo is tracked and active, and its project is admin-listed. */
  static isTracked(repo: TrackedRepo): boolean {
    return repo.tracked && repo.isActive && repo.organization.listed;
  }

  async ingest(pr: MergedPr, ctx: IngestContext): Promise<IngestResult> {
    const { repo } = ctx;
    if (!ContributionIngestService.isTracked(repo)) return skip('repository not tracked');
    if (!pr.authorId) return skip('unknown author');

    // Only SourceGuild users' contributions are stored.
    const userId =
      ctx.userId ??
      (await this.prisma.user.findUnique({ where: { githubId: pr.authorId }, select: { id: true } }))?.id;
    if (!userId) return skip('author is not a SourceGuild user');

    if (await this.prisma.contribution.findUnique({ where: { githubPrId: BigInt(pr.githubPrId) }, select: { id: true } })) {
      return skip('already recorded');
    }

    const historyYears = await this.settings.get('xp.historyYears');
    const horizon = new Date(Date.now());
    horizon.setUTCFullYear(horizon.getUTCFullYear() - historyYears);
    if (pr.mergedAt < horizon) return skip('older than the history window');

    const files = pr.files ?? (ctx.loadFiles ? await ctx.loadFiles().catch(() => undefined) : undefined);
    const verdict = verify(pr, {
      defaultBranch: ctx.defaultBranch ?? repo.defaultBranch,
      soloMaintainer: repo.organization.soloMaintainer,
      files,
    });
    if (!verdict.ok) return skip(verdict.reason);

    if ((await this.countSameDay(userId, repo.id, pr.mergedAt)) >= SCORING.DAILY_CAP_PER_REPO) {
      return skip('daily limit for this repository');
    }

    const kind = classify(files);
    let xp = score(kind, repo.organization.tier, changedLines(pr, files));
    if (HISTORICAL.includes(ctx.source)) {
      xp = Math.min(xp, await this.historicalRemaining(userId, repo.id));
    }

    const bountyId = await this.matchBounty(userId, repo.id, pr.number);

    try {
      const contribution = await this.prisma.$transaction(async (tx) => {
        const c = await tx.contribution.create({
          data: {
            userId,
            repositoryId: repo.id,
            githubPrId: BigInt(pr.githubPrId),
            prNumber: pr.number,
            prUrl: pr.url,
            title: pr.title.slice(0, 500),
            authorGithubId: pr.authorId!,
            mergedById: pr.mergedById,
            mergedAt: pr.mergedAt,
            mergeCommitSha: pr.mergeCommitSha ?? '',
            additions: pr.additions,
            deletions: pr.deletions,
            kind,
            xp,
            source: ctx.source,
            bountyId,
          },
        });
        // Contributions past the historical cap are still recorded (and provable) but earn no XP.
        if (xp > 0) {
          await tx.xpEvent.create({
            data: { userId, source: XpSource.CONTRIBUTION, amount: xp, contributionId: c.id },
          });
        }
        await this.xp.refresh(userId, tx);
        return c;
      });
      return { recorded: true, contributionId: contribution.id, xp };
    } catch (e) {
      // Another path (webhook vs poller) recorded the same PR first.
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return skip('already recorded');
      throw e;
    }
  }

  private async countSameDay(userId: string, repositoryId: string, mergedAt: Date) {
    const start = new Date(Date.UTC(mergedAt.getUTCFullYear(), mergedAt.getUTCMonth(), mergedAt.getUTCDate()));
    const end = new Date(start.getTime() + 24 * 3_600_000);
    return this.prisma.contribution.count({
      where: { userId, repositoryId, status: ContributionStatus.VALID, mergedAt: { gte: start, lt: end } },
    });
  }

  private async historicalRemaining(userId: string, repositoryId: string) {
    const cap = await this.settings.get('xp.historicalCapPerRepo');
    const used = await this.prisma.contribution.aggregate({
      where: { userId, repositoryId, source: { in: HISTORICAL }, status: ContributionStatus.VALID },
      _sum: { xp: true },
    });
    return Math.max(0, cap - (used._sum.xp ?? 0));
  }

  /** Links the contribution to a bounty when the same user submitted this PR for one. */
  private async matchBounty(userId: string, repositoryId: string, prNumber: number) {
    const submissions = await this.prisma.submission.findMany({
      where: { userId, bounty: { repositoryId }, prUrl: { contains: `/pull/${prNumber}` } },
      select: { bountyId: true, prUrl: true },
    });
    const match = submissions.find((s) => new RegExp(`/pull/${prNumber}(?:[/?#]|$)`).test(s.prUrl ?? ''));
    return match?.bountyId ?? null;
  }
}

function skip(reason: string): IngestResult {
  return { recorded: false, reason, xp: 0 };
}
