import { BadRequestException, ConflictException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Bounty, BountyKind, BountyStatus, Currency, Repository } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { GitHubIssue, GitHubService } from './github.service';

const ACTIVE = [BountyStatus.DRAFT, BountyStatus.OPEN];

/**
 * Bounties that live on GitHub issues:
 *  - a maintainer comments `/bounty 250 USDC 14d` on an issue → a DRAFT bounty is created
 *    and the bot replies with a link to fund it (funding needs the maintainer's wallet);
 *  - the bot announces on the issue when the bounty is funded and when it is paid.
 */
@Injectable()
export class IssueBountyService {
  private readonly logger = new Logger(IssueBountyService.name);

  constructor(
    private config: ConfigService,
    private prisma: PrismaService,
    private github: GitHubService,
  ) {}

  /** Env FRONTEND_URL (falls back to the first CORS_ORIGIN). */
  private frontendUrl(query: string) {
    const base = (this.config.get<string>('FRONTEND_URL') || this.config.get<string>('CORS_ORIGIN') || 'http://localhost:3000')
      .split(',')[0]
      .trim()
      .replace(/\/$/, '');
    return `${base}/?${query}`;
  }

  private bountyLink(bountyId: string) {
    return this.frontendUrl(`bounty=${bountyId}`);
  }

  /** Docs-labelled issues become DOCS bounties; everything else on a repo is CODE. */
  static kindFromIssue(issue: Pick<GitHubIssue, 'labels'>): BountyKind {
    const labels = (issue.labels ?? []).map((l) => l.name.toLowerCase());
    return labels.some((l) => ['documentation', 'docs'].includes(l)) ? BountyKind.DOCS : BountyKind.CODE;
  }

  /** Resolves an issue on a connected repo for a bounty created in the app. */
  async issueFieldsFor(repo: Repository, issueNumber: number) {
    if (!repo.installationId) throw new BadRequestException('Issues can only be linked on GitHub-connected repositories');
    const issue = await this.github.getIssue(repo.installationId, repo.fullName, issueNumber).catch((e) => {
      if (e?.githubStatus === 404) throw new BadRequestException(`Issue #${issueNumber} not found in ${repo.fullName}`);
      throw e;
    });
    if (issue.pull_request) throw new BadRequestException(`#${issueNumber} is a pull request, not an issue`);
    if (issue.state !== 'open') throw new BadRequestException(`Issue #${issueNumber} is closed`);
    await this.assertNoActiveBounty(repo.id, issue.number);
    return { githubIssueId: issue.id, githubIssueNumber: issue.number, githubIssueUrl: issue.html_url };
  }

  private async assertNoActiveBounty(repositoryId: string, issueNumber: number) {
    const existing = await this.prisma.bounty.findFirst({
      where: { repositoryId, githubIssueNumber: issueNumber, status: { in: ACTIVE } },
      select: { id: true },
    });
    if (existing) throw new ConflictException(`Issue #${issueNumber} already has a bounty (${existing.id})`);
  }

  /** Webhook: issue_comment.created. */
  async onIssueComment(payload: any): Promise<string> {
    if (payload.action !== 'created' || payload.issue?.pull_request) return 'ignored';
    const command = GitHubService.parseBountyCommand(payload.comment?.body);
    if (!command) return 'ignored: no /bounty command';
    if (payload.comment.user?.type === 'Bot') return 'ignored: bot';

    const repo = await this.prisma.repository.findUnique({ where: { githubId: payload.repository.id } });
    if (!repo?.installationId) return 'ignored: repository not connected';

    const issue: GitHubIssue = payload.issue;
    const commenter = payload.comment.user as { id: number; login: string };
    const reply = (body: string) => this.comment(repo, issue.number, body);

    if (issue.state !== 'open') {
      await reply(`@${commenter.login} this issue is closed, so it can't get a bounty.`);
      return 'rejected: closed issue';
    }

    const user = await this.prisma.user.findUnique({ where: { githubId: commenter.id } });
    if (!user) {
      await reply(
        `@${commenter.login} link your GitHub account on SourceGuild first, then comment \`/bounty\` again: ` +
          this.frontendUrl('view=profile'),
      );
      return 'rejected: account not linked';
    }

    const permission = await this.github.repoPermission(repo.installationId, repo.fullName, commenter.login);
    if (!GitHubService.canMerge(permission)) {
      await reply(`@${commenter.login} only maintainers with write access to ${repo.fullName} can create bounties here.`);
      return 'rejected: no write access';
    }

    const existing = await this.prisma.bounty.findFirst({
      where: { repositoryId: repo.id, githubIssueNumber: issue.number, status: { in: ACTIVE } },
    });
    if (existing) {
      await reply(`This issue already has a bounty: ${this.bountyLink(existing.id)}`);
      return 'rejected: already has a bounty';
    }

    const bounty = await this.prisma.bounty.create({
      data: {
        repositoryId: repo.id,
        creatorId: user.id,
        title: issue.title.slice(0, 200),
        description: issue.body?.trim() || issue.title,
        amount: command.amount,
        currency: command.currency as Currency,
        kind: IssueBountyService.kindFromIssue(issue),
        status: BountyStatus.DRAFT,
        durationDays: command.days ?? 14,
        githubIssueId: issue.id,
        githubIssueNumber: issue.number,
        githubIssueUrl: issue.html_url,
      },
    });

    await reply(
      `💰 @${commenter.login} drafted a **${command.amount} ${command.currency}** bounty for this issue.\n\n` +
        `It goes live once funded: ${this.bountyLink(bounty.id)}`,
    );
    return `draft ${bounty.id}`;
  }

  /** Called once when a bounty's escrow is first funded. */
  async announceFunded(bounty: Bounty) {
    await this.commentForBounty(
      bounty,
      `✅ This issue has a funded bounty of **${bounty.amount} ${bounty.currency}**, held in escrow.\n\n` +
        `Open a pull request that fixes it and submit it here: ${this.bountyLink(bounty.id)}` +
        (bounty.autoRelease ? '\n\nPayment is released automatically when a maintainer merges the PR.' : ''),
    );
  }

  /** Called once when a bounty is paid out. */
  async announcePaid(bounty: Bounty, contributorWallet: string) {
    const winner = await this.prisma.user.findFirst({
      where: { walletAddress: { equals: contributorWallet, mode: 'insensitive' } },
      select: { githubLogin: true },
    });
    const who = winner?.githubLogin ? `@${winner.githubLogin}` : 'the contributor';
    await this.commentForBounty(bounty, `🎉 The **${bounty.amount} ${bounty.currency}** bounty was paid to ${who}. Thanks!`);
  }

  private async commentForBounty(bounty: Bounty, body: string) {
    if (!bounty.githubIssueNumber) return;
    const repo = await this.prisma.repository.findUnique({ where: { id: bounty.repositoryId } });
    if (repo) await this.comment(repo, bounty.githubIssueNumber, body);
  }

  /** Best effort: a failed comment never breaks the flow that triggered it. */
  private async comment(repo: Repository, issueNumber: number, body: string) {
    if (!repo.installationId) return;
    try {
      await this.github.commentOnIssue(repo.installationId, repo.fullName, issueNumber, body);
    } catch (err: any) {
      this.logger.warn(`Could not comment on ${repo.fullName}#${issueNumber}: ${err?.message}`);
    }
  }
}
