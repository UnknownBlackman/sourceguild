import { Injectable, Logger } from '@nestjs/common';
import { Bounty, BountyStatus, DisputeStatus, NotificationType } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { BlockchainService, EscrowEvent } from '../blockchain/blockchain.service';
import { SubmissionsService } from '../submissions/submissions.service';
import { NotificationsService } from '../notifications/notifications.service';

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
  ) {}

  async handle(event: EscrowEvent): Promise<void> {
    switch (event.eventName) {
      case 'FundsLocked':
        return this.onLocked(event);
      case 'FundsReleased':
        return this.withBounty(event.args.id, (b) =>
          this.submissions.recordRelease(b, event.args.contributor, {
            payout: event.args.payout,
            fee: event.args.fee,
            txHash: event.txHash,
          }),
        );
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
    const { id, ref, company, token, amount, expiresAt } = event.args;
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

    await this.prisma.bounty.update({
      where: { id: bounty.id },
      data: {
        escrowId: id,
        escrowTxHash: bounty.escrowTxHash ?? event.txHash,
        expiresAt: new Date(Number(expiresAt) * 1000),
      },
    });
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
    } else {
      await this.submissions.recordRefund(bounty, 'Dispute resolved in favour of the bounty creator');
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
