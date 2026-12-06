import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { BountyStatus, DisputeStatus, NotificationType, SubmissionStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { AdminGuard } from '../auth/guards/admin.guard';

/** Must match BountyEscrow.DISPUTE_WINDOW: the arbiter can only open a dispute before this passes. */
export const DISPUTE_WINDOW_MS = 3 * 24 * 60 * 60 * 1000;

@Injectable()
export class DisputesService {
  constructor(
    private prisma: PrismaService,
    private notifications: NotificationsService,
  ) {}

  /** Latest moment the arbiter can still call openDispute() on-chain. */
  static deadline(expiresAt: Date | null): Date | null {
    return expiresAt ? new Date(expiresAt.getTime() + DISPUTE_WINDOW_MS) : null;
  }

  /**
   * A contributor asks for arbitration. Allowed for a funded, unsettled bounty when the
   * submission was rejected, or is still pending after the deadline (creator never reviewed it).
   */
  async create(userId: string, submissionId: string, reason: string) {
    const submission = await this.prisma.submission.findUnique({
      where: { id: submissionId },
      include: { bounty: true, dispute: true },
    });
    if (!submission) throw new NotFoundException('Submission not found');
    if (submission.userId !== userId) {
      throw new ForbiddenException('You can only dispute your own submission');
    }
    if (submission.dispute) throw new BadRequestException('This submission already has a dispute');

    const { bounty } = submission;
    if (!bounty.escrowId) throw new BadRequestException('Only funded bounties can be disputed');
    if (bounty.status === BountyStatus.COMPLETED || bounty.status === BountyStatus.CANCELLED) {
      throw new BadRequestException('This bounty is already settled');
    }

    const now = new Date();
    const expired = !!bounty.expiresAt && bounty.expiresAt <= now;
    const eligible =
      submission.status === SubmissionStatus.REJECTED ||
      (submission.status === SubmissionStatus.PENDING && expired);
    if (!eligible) {
      throw new BadRequestException(
        'You can dispute a rejected submission, or a pending one after the bounty deadline',
      );
    }

    const deadline = DisputesService.deadline(bounty.expiresAt);
    if (deadline && now >= deadline) {
      throw new BadRequestException('The dispute window for this bounty has closed');
    }

    const dispute = await this.prisma.dispute.create({
      data: { bountyId: bounty.id, submissionId, openedById: userId, reason },
    });

    const admins = await this.prisma.user.findMany({
      where: { role: { in: AdminGuard.ROLES } },
      select: { id: true },
    });
    const by = deadline ? ` Open it on-chain before ${deadline.toISOString()}.` : '';
    for (const admin of admins) {
      await this.notifications.create({
        userId: admin.id,
        type: NotificationType.DISPUTE_REQUESTED,
        title: 'Dispute Requested',
        message: `A contributor disputed a decision on "${bounty.title}".${by}`,
        entityId: dispute.id,
        entityType: 'DISPUTE',
      });
    }
    if (bounty.creatorId) {
      await this.notifications.create({
        userId: bounty.creatorId,
        type: NotificationType.DISPUTE_REQUESTED,
        title: 'Submission Disputed',
        message: `A contributor asked for arbitration on "${bounty.title}". Refunds may be paused while it is reviewed.`,
        entityId: dispute.id,
        entityType: 'DISPUTE',
      });
    }

    return dispute;
  }

  findMine(userId: string) {
    return this.prisma.dispute.findMany({
      where: { openedById: userId },
      include: { bounty: { select: { id: true, title: true, status: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  /** Arbiter queue, most urgent (closest on-chain deadline) first. */
  async findForAdmin(status?: DisputeStatus) {
    const disputes = await this.prisma.dispute.findMany({
      where: status ? { status } : { status: { in: [DisputeStatus.REQUESTED, DisputeStatus.OPEN] } },
      include: {
        bounty: {
          select: {
            id: true, title: true, amount: true, currency: true, escrowId: true,
            expiresAt: true, disputedAt: true, status: true,
            creator: { select: { id: true, name: true, walletAddress: true } },
          },
        },
        submission: { select: { id: true, prUrl: true, description: true, status: true, rejectionReason: true, walletAddress: true, mergedAt: true } },
        openedBy: { select: { id: true, name: true, walletAddress: true } },
      },
    });

    return disputes
      .map((d) => ({ ...d, openDeadline: DisputesService.deadline(d.bounty.expiresAt) }))
      .sort((a, b) => (a.openDeadline?.getTime() ?? Infinity) - (b.openDeadline?.getTime() ?? Infinity));
  }

  /** Arbiter declines a request that was never opened on-chain. */
  async dismiss(id: string, resolution: string) {
    const dispute = await this.prisma.dispute.findUnique({ where: { id }, include: { bounty: true } });
    if (!dispute) throw new NotFoundException('Dispute not found');
    if (dispute.status !== DisputeStatus.REQUESTED) {
      throw new BadRequestException('Only requested disputes can be dismissed; open ones are settled on-chain');
    }

    const updated = await this.prisma.dispute.update({
      where: { id },
      data: { status: DisputeStatus.DISMISSED, resolution },
    });
    await this.notifications.create({
      userId: dispute.openedById,
      type: NotificationType.DISPUTE_UPDATED,
      title: 'Dispute Dismissed',
      message: `Your dispute on "${dispute.bounty.title}" was dismissed: ${resolution}`,
      entityId: dispute.id,
      entityType: 'DISPUTE',
    });
    return updated;
  }
}
