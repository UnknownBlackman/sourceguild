import { Injectable, Logger, NotFoundException, BadRequestException, ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ReputationService } from '../reputation/reputation.service';
import { Bounty, BountyStatus, DisputeStatus, SubmissionStatus, NotificationType, PaymentStatus } from '@prisma/client';
import { BlockchainService, EscrowStatus } from '../blockchain/blockchain.service';
import { GitHubService } from '../github/github.service';
import { CreateSubmissionDto } from './dto/create-submission.dto';
import { NotificationsService } from '../notifications/notifications.service';

/** A payout already made on-chain, in token base units. */
export interface ReleaseInfo {
  payout: bigint;
  fee: bigint;
  txHash: string;
}

@Injectable()
export class SubmissionsService {
  private readonly logger = new Logger(SubmissionsService.name);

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
      include: { repository: { select: { fullName: true, installationId: true } } },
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
      select: { walletAddress: true, githubId: true },
    });

    if (!user?.walletAddress) {
      throw new BadRequestException('User not found or wallet address missing');
    }

    // Repos with the GitHub App installed are verified on merge, which needs the PR
    // to be in that repo and authored by the submitter's linked GitHub account.
    if (bounty.repository.installationId) {
      if (!user.githubId) {
        throw new BadRequestException('Link your GitHub account before submitting to this bounty');
      }
      const ref = GitHubService.parsePrUrl(dto.prUrl);
      if (!ref || `${ref.owner}/${ref.repo}` !== bounty.repository.fullName.toLowerCase()) {
        throw new BadRequestException(`Submit a pull request URL from ${bounty.repository.fullName}`);
      }
    } else if (!dto.prUrl && !dto.deliverableUrl) {
      // Design, content, docs outside a repo…: the creator reviews whatever this links to.
      throw new BadRequestException('Add a link to your work (a pull request or the deliverable itself)');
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
        deliverableUrl: dto.deliverableUrl,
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
        dispute: { select: { id: true, status: true, resolution: true, createdAt: true } },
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
   * this verifies that on-chain and records the payment. Idempotent: if the chain
   * sync already recorded the approval, the existing submission is returned.
   */
  async approve(submissionId: string, userId: string, releaseTxHash?: string) {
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
    if (submission.status === SubmissionStatus.APPROVED) {
      return submission;
    }
    if (submission.status !== SubmissionStatus.PENDING) {
      throw new BadRequestException('Submission already reviewed');
    }

    const { bounty } = submission;
    if (bounty.status === BountyStatus.COMPLETED || bounty.status === BountyStatus.CANCELLED) {
      throw new BadRequestException('Bounty is already completed or cancelled');
    }

    let release: ReleaseInfo | undefined;
    if (Number(bounty.amount) > 0) {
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
      release = { ...BlockchainService.splitFee(escrow.amount, escrow.feeBps), txHash: releaseTxHash };
    }

    return this.finalizeApproval(submission.id, bounty, release);
  }

  /**
   * Called by the chain sync when escrow funds reach `contributor` (via release or a dispute
   * resolution). Approves that contributor's submission; the money has already moved.
   */
  async recordRelease(bounty: Bounty, contributor: string, release: ReleaseInfo) {
    const candidates = await this.prisma.submission.findMany({
      where: { bountyId: bounty.id, walletAddress: { equals: contributor, mode: 'insensitive' } },
      orderBy: { createdAt: 'desc' },
    });
    const submission =
      candidates.find((s) => s.status === SubmissionStatus.APPROVED) ??
      candidates.find((s) => s.status === SubmissionStatus.PENDING) ??
      candidates[0];

    if (!submission) {
      // Paid to someone who never submitted here; the bounty is done either way.
      this.logger.warn(`Bounty ${bounty.id} paid to ${contributor}, who has no submission`);
      await this.prisma.$transaction([
        this.prisma.bounty.update({
          where: { id: bounty.id },
          data: { status: BountyStatus.COMPLETED, disputedAt: null },
        }),
        this.rejectPendingSubmissions(bounty.id, 'Bounty was paid out to another contributor'),
        this.closeDisputes(bounty.id, 'Funds were paid out on-chain'),
      ]);
      return null;
    }

    return this.finalizeApproval(submission.id, bounty, release);
  }

  /**
   * Marks a submission approved and its bounty completed, and records the payment.
   * Safe to call more than once for the same submission (API and chain sync may race).
   */
  private async finalizeApproval(submissionId: string, bounty: Bounty, release?: ReleaseInfo) {
    const reviewedAt = new Date();
    const { updated, firstApproval, submission } = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.submission.updateMany({
        where: { id: submissionId, status: { not: SubmissionStatus.APPROVED } },
        data: { status: SubmissionStatus.APPROVED, reviewedAt, rejectionReason: null },
      });
      const submission = await tx.submission.findUniqueOrThrow({ where: { id: submissionId } });

      await tx.submission.updateMany({
        where: { bountyId: bounty.id, id: { not: submissionId }, status: SubmissionStatus.PENDING },
        data: {
          status: SubmissionStatus.REJECTED,
          rejectionReason: 'Another submission was accepted',
          reviewedAt,
        },
      });
      await tx.bounty.update({
        where: { id: bounty.id },
        data: { status: BountyStatus.COMPLETED, disputedAt: null },
      });
      await tx.dispute.updateMany({
        where: { bountyId: bounty.id, status: { in: [DisputeStatus.REQUESTED, DisputeStatus.OPEN] } },
        data: { status: DisputeStatus.RESOLVED, resolution: 'Funds were paid out on-chain' },
      });

      const earned = release ? Number(BlockchainService.fromTokenUnits(release.payout)) : 0;
      if (count > 0) {
        await this.reputationService.addPointsForCompletion(submission.userId, earned, tx);
      }

      if (release) {
        const paymentData = {
          amount: BlockchainService.fromTokenUnits(release.payout),
          fee: BlockchainService.fromTokenUnits(release.fee),
          txHash: release.txHash,
          status: PaymentStatus.COMPLETED,
          completedAt: reviewedAt,
        };
        await tx.payment.upsert({
          where: { submissionId },
          update: paymentData,
          create: {
            ...paymentData,
            bountyId: bounty.id,
            submissionId,
            currency: bounty.currency,
            recipientWallet: submission.walletAddress,
          },
        });
      }

      return { updated: submission, firstApproval: count > 0, submission };
    });

    if (firstApproval) {
      const paid = release ? BlockchainService.fromTokenUnits(release.payout) : null;
      await this.notificationsService.create({
        userId: submission.userId,
        type: paid ? NotificationType.PAYMENT_COMPLETED : NotificationType.SUBMISSION_APPROVED,
        title: paid ? 'Submission Approved & Paid' : 'Submission Approved',
        message: paid
          ? `Your submission for "${bounty.title}" was approved and ${paid} ${bounty.currency} was sent to your wallet.`
          : `Your submission for "${bounty.title}" has been approved!`,
        entityId: submission.id,
        entityType: 'SUBMISSION',
      });
    }

    return updated;
  }

  /** A merged PR on a bounty with no reward: approve it directly (nothing to pay). */
  async approveUnpaid(submissionId: string, bounty: Bounty) {
    if (Number(bounty.amount) > 0) throw new BadRequestException('Paid bounties are approved by payout');
    return this.finalizeApproval(submissionId, bounty);
  }

  /** Called by the chain sync when escrow funds go back to the company. */
  async recordRefund(bounty: Bounty, reason: string) {
    const pending = await this.prisma.submission.findMany({
      where: { bountyId: bounty.id, status: SubmissionStatus.PENDING },
      select: { id: true, userId: true },
    });

    await this.prisma.$transaction([
      this.prisma.bounty.update({
        where: { id: bounty.id },
        // A completed bounty stays completed (e.g. an unpaid approval before refund).
        data: {
          status: bounty.status === BountyStatus.COMPLETED ? BountyStatus.COMPLETED : BountyStatus.CANCELLED,
          disputedAt: null,
        },
      }),
      this.rejectPendingSubmissions(bounty.id, reason),
      this.closeDisputes(bounty.id, reason),
    ]);

    for (const s of pending) {
      await this.notificationsService.create({
        userId: s.userId,
        type: NotificationType.BOUNTY_REFUNDED,
        title: 'Bounty Closed',
        message: `"${bounty.title}" was closed and its funds returned to the creator.`,
        entityId: s.id,
        entityType: 'SUBMISSION',
      });
    }
  }

  private rejectPendingSubmissions(bountyId: string, reason: string) {
    return this.prisma.submission.updateMany({
      where: { bountyId, status: SubmissionStatus.PENDING },
      data: { status: SubmissionStatus.REJECTED, rejectionReason: reason, reviewedAt: new Date() },
    });
  }

  private closeDisputes(bountyId: string, resolution: string) {
    return this.prisma.dispute.updateMany({
      where: { bountyId, status: { in: [DisputeStatus.REQUESTED, DisputeStatus.OPEN] } },
      data: { status: DisputeStatus.RESOLVED, resolution },
    });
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
