import { Injectable, NotFoundException, BadRequestException, ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ReputationService } from '../reputation/reputation.service';
import { BountyStatus, SubmissionStatus, NotificationType, PaymentStatus } from '@prisma/client';
import { BlockchainService, EscrowStatus } from '../blockchain/blockchain.service';
import { CreateSubmissionDto } from './dto/create-submission.dto';
import { NotificationsService } from '../notifications/notifications.service';

@Injectable()
export class SubmissionsService {
  constructor(
    private prisma: PrismaService,
    private reputationService: ReputationService,
    private notificationsService: NotificationsService,
    private blockchain: BlockchainService,
  ) {}

  /** Loads a submission with its bounty and ensures `userId` created the bounty. */
  private async getReviewableSubmission(submissionId: string, userId: string) {
    const submission = await this.prisma.submission.findUnique({
      where: { id: submissionId },
      include: { bounty: true },
    });

    if (!submission) {
      throw new NotFoundException('Submission not found');
    }
    if (submission.bounty.creatorId !== userId) {
      throw new ForbiddenException('Only the bounty creator can review submissions');
    }
    if (submission.status !== SubmissionStatus.PENDING) {
      throw new BadRequestException('Submission already reviewed');
    }
    return submission;
  }

  async create(userId: string, dto: CreateSubmissionDto) {
    const bounty = await this.prisma.bounty.findUnique({
      where: { id: dto.bountyId },
    });

    if (!bounty) {
      throw new NotFoundException('Bounty not found');
    }

    if (bounty.status !== BountyStatus.OPEN) {
      throw new BadRequestException('This bounty is not accepting submissions');
    }

    if (bounty.creatorId === userId) {
      throw new BadRequestException('You cannot submit to your own bounty');
    }

    // Check if bounty has expired
    if (bounty.expiresAt && new Date() > new Date(bounty.expiresAt)) {
      await this.prisma.bounty.updateMany({
        where: { id: dto.bountyId, status: BountyStatus.OPEN },
        data: { status: BountyStatus.EXPIRED },
      });
      throw new BadRequestException('This bounty has expired');
    }

    // Get user's wallet address
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { walletAddress: true },
    });

    if (!user?.walletAddress) {
      throw new BadRequestException('User not found or wallet address missing');
    }

    // Check for existing PENDING submission
    const existingSubmission = await this.prisma.submission.findFirst({
      where: {
        bountyId: dto.bountyId,
        userId,
        status: SubmissionStatus.PENDING,
      },
    });

    if (existingSubmission) {
      throw new BadRequestException('You already have a pending submission. Please withdraw it to submit again.');
    }

    // Check withdrawal limit (max 5 withdrawn submissions)
    const withdrawnCount = await this.prisma.submission.count({
      where: {
        bountyId: dto.bountyId,
        userId,
        status: SubmissionStatus.WITHDRAWN,
      },
    });

    if (withdrawnCount >= 5) {
      throw new BadRequestException('Submission limit reached. You cannot submit again to this bounty (max 5 resubmissions).');
    }

    const submission = await this.prisma.submission.create({
      data: {
        bountyId: dto.bountyId,
        userId,
        prUrl: dto.prUrl,
        commitHash: dto.commitHash,
        walletAddress: user.walletAddress,
        description: dto.description,
        status: SubmissionStatus.PENDING,
      },
      include: {
        bounty: {
          include: { repository: true },
        },
        user: {
          select: { id: true, name: true, walletAddress: true, avatar: true },
        },
      },
    });

    // Notify bounty creator
    if (bounty.creatorId) {
      await this.notificationsService.create({
        userId: bounty.creatorId,
        type: NotificationType.SUBMISSION_RECEIVED,
        title: 'New Submission Received',
        message: `A new submission has been received for "${bounty.title}"`,
        entityId: submission.id,
        entityType: 'SUBMISSION',
      });
    }

    return submission;
  }

  async findByBounty(bountyId: string) {
    return this.prisma.submission.findMany({
      where: { bountyId },
      include: {
        user: {
          select: { id: true, name: true, walletAddress: true, avatar: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findOne(id: string) {
    const submission = await this.prisma.submission.findUnique({
      where: { id },
      include: {
        bounty: {
          include: { repository: { include: { organization: true } } },
        },
        user: true,
      },
    });

    if (!submission) {
      throw new NotFoundException('Submission not found');
    }

    return submission;
  }

  async withdraw(submissionId: string, userId: string) {
    const submission = await this.prisma.submission.findUnique({
      where: { id: submissionId },
    });

    if (!submission) {
      throw new NotFoundException('Submission not found');
    }

    if (submission.userId !== userId) {
      throw new BadRequestException('You can only withdraw your own submissions');
    }

    if (submission.status !== SubmissionStatus.PENDING) {
      throw new BadRequestException('Only pending submissions can be withdrawn');
    }

    return this.prisma.submission.update({
      where: { id: submissionId },
      data: { status: SubmissionStatus.WITHDRAWN },
    });
  }

  /**
   * Accept a submission. For a funded bounty, the creator must first call
   * BountyEscrow.release(escrowId, submission.walletAddress) from their wallet;
   * this verifies that on-chain and records the payment as completed.
   */
  async approve(submissionId: string, userId: string, releaseTxHash?: string) {
    const submission = await this.getReviewableSubmission(submissionId, userId);
    const { bounty } = submission;

    if (bounty.status === BountyStatus.COMPLETED || bounty.status === BountyStatus.CANCELLED) {
      throw new BadRequestException('Bounty is already completed or cancelled');
    }

    const isPaid = Number(bounty.amount) > 0;
    if (isPaid) {
      if (!bounty.escrowId) {
        throw new BadRequestException('This bounty was never funded, so it cannot pay out');
      }
      if (!releaseTxHash) {
        throw new BadRequestException('releaseTxHash is required for a funded bounty');
      }
      const escrow = await this.blockchain.getEscrow(bounty.escrowId as `0x${string}`);
      if (
        !escrow ||
        escrow.status !== EscrowStatus.Released ||
        escrow.contributor.toLowerCase() !== submission.walletAddress.toLowerCase()
      ) {
        throw new BadRequestException(
          "Escrow has not been released to this submission's wallet on-chain",
        );
      }
    }

    const reviewedAt = new Date();
    const updated = await this.prisma.$transaction(async (tx) => {
      // Conditional update guards against two concurrent approvals.
      const { count } = await tx.submission.updateMany({
        where: { id: submissionId, status: SubmissionStatus.PENDING },
        data: { status: SubmissionStatus.APPROVED, reviewedAt },
      });
      if (count === 0) {
        throw new BadRequestException('Submission already reviewed');
      }

      await tx.submission.updateMany({
        where: {
          bountyId: bounty.id,
          id: { not: submissionId },
          status: SubmissionStatus.PENDING,
        },
        data: {
          status: SubmissionStatus.REJECTED,
          rejectionReason: 'Another submission was accepted',
          reviewedAt,
        },
      });

      await tx.bounty.update({
        where: { id: bounty.id },
        data: { status: BountyStatus.COMPLETED },
      });

      await this.reputationService.addPointsForCompletion(
        submission.userId,
        Number(bounty.amount),
        tx,
      );

      if (isPaid) {
        await tx.payment.create({
          data: {
            bountyId: bounty.id,
            submissionId: submission.id,
            amount: bounty.amount,
            currency: bounty.currency,
            recipientWallet: submission.walletAddress,
            txHash: releaseTxHash,
            status: PaymentStatus.COMPLETED,
            completedAt: reviewedAt,
          },
        });
      }

      return tx.submission.findUniqueOrThrow({ where: { id: submissionId } });
    });

    await this.notificationsService.create({
      userId: submission.userId,
      type: isPaid ? NotificationType.PAYMENT_COMPLETED : NotificationType.SUBMISSION_APPROVED,
      title: isPaid ? 'Submission Approved & Paid' : 'Submission Approved',
      message: isPaid
        ? `Your submission for "${bounty.title}" was approved and ${bounty.amount} ${bounty.currency} was sent to your wallet.`
        : `Your submission for "${bounty.title}" has been approved!`,
      entityId: submission.id,
      entityType: 'SUBMISSION',
    });

    return updated;
  }

  async reject(submissionId: string, userId: string, reason: string) {
    const submission = await this.getReviewableSubmission(submissionId, userId);

    // Update submission
    const updated = await this.prisma.submission.update({
      where: { id: submissionId },
      data: {
        status: SubmissionStatus.REJECTED,
        rejectionReason: reason,
        reviewedAt: new Date(),
      },
    });

    // Notify the user
    await this.notificationsService.create({
      userId: submission.userId,
      type: NotificationType.SUBMISSION_REJECTED,
      title: 'Submission Rejected',
      message: `Your submission for "${submission.bounty.title}" has been rejected.`,
      entityId: submission.id,
      entityType: 'SUBMISSION',
    });

    // Rejected submissions don't affect bounty status
    return updated;
  }
}
