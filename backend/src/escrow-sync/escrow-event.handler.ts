import { Injectable, Logger } from '@nestjs/common';
import { Bounty, BountyStatus, DisputeStatus, NotificationType, SubmissionStatus, UserRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { BlockchainService, EscrowEvent } from '../blockchain/blockchain.service';
import { SubmissionsService } from '../submissions/submissions.service';
import { NotificationsService } from '../notifications/notifications.service';
import { IssueBountyService } from '../github/issue-bounty.service';

/**
 * Applies BountyEscrow events to the database. Every handler is idempotent, so
 * replaying a block range (after a restart, or from two backend instances) is safe.
 * Events that don't match a known bounty are ignored rather than thrown, so one
 * stray log can never stall the sync.
 */
@Injectable()
export class EscrowEventHandler {
  private readonly logger = new Logger(EscrowEventHandler.name);

  constructor(
    private prisma: PrismaService,
    private blockchain: BlockchainService,
    private submissions: SubmissionsService,
    private notifications: NotificationsService,
    private issueBounties: IssueBountyService,
  ) {}

  async handle(event: EscrowEvent): Promise<void> {
    switch (event.eventName) {
      case 'FundsLocked':
        return this.onLocked(event);
      case 'FundsReleased':
        return this.withBounty(event.args.id, async (b) => {
          await this.submissions.recordRelease(b, event.args.contributor, {
            payout: event.args.payout,
            fee: event.args.fee,
            txHash: event.txHash,
          });
          await this.announceIfNewlyPaid(b, event.args.contributor);
        });
      case 'FundsRefunded':
        return this.withBounty(event.args.id, (b) =>
          this.submissions.recordRefund(b, 'Bounty was closed and funds returned to the creator'),
        );
      case 'BountyExtended':
        return this.withBounty(event.args.id, (b) => this.onExtended(b, event.args.newExpiresAt));
      case 'DisputeOpened':
        return this.withBounty(event.args.id, (b) => this.onDisputeOpened(b));
      case 'DisputeResolved':
        return this.withBounty(event.args.id, (b) => this.onDisputeResolved(b, event));
      case 'ReleaseQueued':
        return this.withBounty(event.args.id, (b) =>
          this.onReleaseQueued(b, event.args.contributor, event.args.releaseAt),
        );
      case 'ReleaseCancelled':
        return this.withBounty(event.args.id, (b) => this.onReleaseCancelled(b, event.args.contributor));
    }
  }

  private async withBounty(escrowId: string, fn: (b: Bounty) => Promise<unknown>) {
    const bounty = await this.prisma.bounty.findUnique({ where: { escrowId } });
    if (!bounty) {
      this.logger.debug(`Ignoring event for unknown escrow ${escrowId}`);
      return;
    }
    await fn(bounty);
  }

  /**
   * Links a lock to its bounty even if the frontend never called PATCH /escrow
   * (closed tab, failed request). Applies the same checks as that endpoint.
   */
  private async onLocked(event: Extract<EscrowEvent, { eventName: 'FundsLocked' }>) {
    const { id, ref, company, token, amount, expiresAt, autoRelease } = event.args;
    const bountyId = BlockchainService.refToUuid(ref);
    if (!bountyId) return;

    const bounty = await this.prisma.bounty.findUnique({
      where: { id: bountyId },
      include: { creator: { select: { walletAddress: true } } },
    });
    if (!bounty || (bounty.escrowId && bounty.escrowId !== id)) return;

    // Anyone can lock funds under any ref; only the creator's own lock counts.
    if (bounty.creator?.walletAddress.toLowerCase() !== company.toLowerCase()) return;
    const expectedToken = this.blockchain.tokenAddress(bounty.currency);
    if (!expectedToken || expectedToken.toLowerCase() !== token.toLowerCase()) return;
    if (amount < BlockchainService.toTokenUnits(bounty.amount)) return;

    const data = {
      escrowTxHash: bounty.escrowTxHash ?? event.txHash,
      expiresAt: new Date(Number(expiresAt) * 1000),
      autoRelease,
    };
    // Conditional on escrowId still being empty, so exactly one path (this sync or the
    // PATCH /escrow endpoint) links the funding and announces it.
    const { count } = await this.prisma.bounty.updateMany({
      where: { id: bounty.id, escrowId: null },
      data: { ...data, escrowId: id, ...(bounty.status === BountyStatus.DRAFT && { status: BountyStatus.OPEN }) },
    });
    if (count === 0) {
      await this.prisma.bounty.update({ where: { id: bounty.id }, data });
      return;
    }
    await this.issueBounties.announceFunded({ ...bounty, ...data, escrowId: id });
  }

  /** Comment on the GitHub issue the first time a bounty becomes COMPLETED (replays don't repeat it). */
  private async announceIfNewlyPaid(before: Bounty, contributor: string) {
    if (before.status === BountyStatus.COMPLETED) return;
    const after = await this.prisma.bounty.findUnique({ where: { id: before.id } });
    if (after?.status === BountyStatus.COMPLETED) await this.issueBounties.announcePaid(after, contributor);
  }

  private async onExtended(bounty: Bounty, newExpiresAt: bigint) {
    const expiresAt = new Date(Number(newExpiresAt) * 1000);
    const reopen = bounty.status === BountyStatus.EXPIRED && expiresAt > new Date();
    await this.prisma.bounty.update({
      where: { id: bounty.id },
      data: { expiresAt, ...(reopen && { status: BountyStatus.OPEN }) },
    });
  }

  private async onDisputeOpened(bounty: Bounty) {
    await this.prisma.$transaction([
      this.prisma.bounty.update({
        where: { id: bounty.id },
        data: { disputedAt: bounty.disputedAt ?? new Date() },
      }),
      this.prisma.dispute.updateMany({
        where: { bountyId: bounty.id, status: DisputeStatus.REQUESTED },
        data: { status: DisputeStatus.OPEN },
      }),
    ]);

    await this.notifyDisputeParties(
      bounty,
      'Dispute Opened',
      `A dispute on "${bounty.title}" is now open. Refunds are paused while it is reviewed.`,
    );
  }

  private async onDisputeResolved(
    bounty: Bounty,
    event: Extract<EscrowEvent, { eventName: 'DisputeResolved' }>,
  ) {
    const { contributor, contributorPayout, fee } = event.args;
    await this.notifyDisputeParties(bounty, 'Dispute Resolved', `The dispute on "${bounty.title}" was resolved.`);

    if (contributorPayout > 0n || fee > 0n) {
      await this.submissions.recordRelease(bounty, contributor, {
        payout: contributorPayout,
        fee,
        txHash: event.txHash,
      });
      await this.announceIfNewlyPaid(bounty, contributor);
    } else {
      await this.submissions.recordRefund(bounty, 'Dispute resolved in favour of the bounty creator');
    }
  }

  /** The submission from `wallet` that the queued/cancelled release refers to. */
  private findQueuedSubmission(bountyId: string, wallet: string) {
    return this.prisma.submission.findFirst({
      where: {
        bountyId,
        walletAddress: { equals: wallet, mode: 'insensitive' },
        status: { in: [SubmissionStatus.PENDING, SubmissionStatus.REJECTED] },
      },
      orderBy: [{ mergedAt: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }],
    });
  }

  private async onReleaseQueued(bounty: Bounty, contributor: string, releaseAt: bigint) {
    const submission = await this.findQueuedSubmission(bounty.id, contributor);
    if (!submission) return;
    const at = new Date(Number(releaseAt) * 1000);
    if (submission.releaseAt?.getTime() === at.getTime()) return; // already applied

    await this.prisma.submission.update({ where: { id: submission.id }, data: { releaseAt: at } });

    await this.notifications.create({
      userId: submission.userId,
      type: NotificationType.PAYOUT_QUEUED,
      title: 'Payout Queued',
      message: `Your merged work on "${bounty.title}" will be paid automatically after ${at.toUTCString()}.`,
      entityId: submission.id,
      entityType: 'SUBMISSION',
    });
    if (bounty.creatorId) {
      await this.notifications.create({
        userId: bounty.creatorId,
        type: NotificationType.PAYOUT_QUEUED,
        title: 'Automatic Payout Queued',
        message:
          `A PR for "${bounty.title}" was merged, so its payout releases automatically after ${at.toUTCString()}. ` +
          'If this merge should not be paid, cancel from the bounty page before then; an arbiter will review it.',
        entityId: submission.id,
        entityType: 'SUBMISSION',
      });
    }
  }

  /** Company vetoed an auto-release: the escrow is now disputed, so record a dispute for the arbiter. */
  private async onReleaseCancelled(bounty: Bounty, contributor: string) {
    const submission = await this.findQueuedSubmission(bounty.id, contributor);
    if (!submission) return;

    await this.prisma.submission.update({ where: { id: submission.id }, data: { releaseAt: null } });
    const existing = await this.prisma.dispute.findUnique({ where: { submissionId: submission.id } });
    if (existing) return;

    const dispute = await this.prisma.dispute.create({
      data: {
        bountyId: bounty.id,
        submissionId: submission.id,
        openedById: submission.userId,
        status: DisputeStatus.OPEN,
        reason:
          'Opened automatically: the PR was merged and its payout queued, but the bounty creator cancelled the payout.',
      },
    });

    const admins = await this.prisma.user.findMany({
      where: { role: { in: [UserRole.ADMIN, UserRole.MODERATOR] } },
      select: { id: true },
    });
    for (const userId of [submission.userId, ...admins.map((a) => a.id)]) {
      await this.notifications.create({
        userId,
        type: NotificationType.PAYOUT_CANCELLED,
        title: 'Automatic Payout Cancelled',
        message: `The creator of "${bounty.title}" cancelled the payout for a merged PR. An arbiter will review it.`,
        entityId: dispute.id,
        entityType: 'DISPUTE',
      });
    }
  }

  private async notifyDisputeParties(bounty: Bounty, title: string, message: string) {
    const disputes = await this.prisma.dispute.findMany({
      where: { bountyId: bounty.id },
      select: { id: true, openedById: true },
    });
    const recipients = new Set(disputes.map((d) => d.openedById));
    if (bounty.creatorId) recipients.add(bounty.creatorId);

    for (const userId of recipients) {
      await this.notifications.create({
        userId,
        type: NotificationType.DISPUTE_UPDATED,
        title,
        message,
        entityId: bounty.id,
        entityType: 'BOUNTY',
      });
    }
  }
}
