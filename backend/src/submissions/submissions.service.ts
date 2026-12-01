import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ReputationService } from '../reputation/reputation.service';
import { BountyStatus, SubmissionStatus, NotificationType } from '@prisma/client';
import { CreateSubmissionDto } from './dto/create-submission.dto';
import { NotificationsService } from '../notifications/notifications.service';

@Injectable()
export class SubmissionsService {
  constructor(
    private prisma: PrismaService,
    private reputationService: ReputationService,
    private notificationsService: NotificationsService,
  ) {}

  async create(userId: string, dto: CreateSubmissionDto) {
    const bounty = await this.prisma.bounty.findUnique({
      where: { id: dto.bountyId },
    });

    if (!bounty) {
      throw new NotFoundException('Bounty not found');
    }

    // Block submissions on completed, cancelled, or expired bounties
    if (bounty.status === BountyStatus.COMPLETED || bounty.status === BountyStatus.CANCELLED) {
      throw new BadRequestException('This bounty is not accepting submissions');
    }

    // Check if bounty has expired
    if (bounty.expiresAt && new Date() > new Date(bounty.expiresAt)) {
      // Auto-expire the bounty
      await this.prisma.bounty.update({
        where: { id: dto.bountyId },
        data: { status: BountyStatus.COMPLETED }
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

  async approve(submissionId: string) {
    const submission = await this.prisma.submission.findUnique({
      where: { id: submissionId },
      include: { bounty: true, user: true },
    });

    if (!submission) {
      throw new NotFoundException('Submission not found');
    }

    if (submission.status !== SubmissionStatus.PENDING) {
      throw new BadRequestException('Submission already reviewed');
    }
    
    // review: This may not be necessary since other submissions are auto-rejected once one is accepted.
    if (submission.bounty.status === BountyStatus.COMPLETED || submission.bounty.status === BountyStatus.CANCELLED) {
      throw new BadRequestException('Bounty is already completed or cancelled');
    }

    // Update submission
    const updated = await this.prisma.submission.update({
      where: { id: submissionId },
      data: {
        status: SubmissionStatus.APPROVED,
        reviewedAt: new Date(),
      },
    });

    // Auto-reject all other pending submissions for this bounty
    await this.prisma.submission.updateMany({
      where: {
        bountyId: submission.bountyId,
        id: { not: submissionId },
        status: SubmissionStatus.PENDING,
      },
      data: {
        status: SubmissionStatus.REJECTED,
        rejectionReason: 'Another submission was accepted',
        reviewedAt: new Date(),
      },
    });

    // Update bounty status
    await this.prisma.bounty.update({
      where: { id: submission.bountyId },
      data: { status: BountyStatus.COMPLETED },
    });

    // Update reputation
    await this.reputationService.addPointsForCompletion(
      submission.userId,
      Number(submission.bounty.amount),
    );

    // Create payment record using submission's walletAddress
    await this.prisma.payment.create({
      data: {
        bountyId: submission.bountyId,
        submissionId: submission.id,
        amount: submission.bounty.amount,
        currency: submission.bounty.currency,
        recipientWallet: submission.walletAddress,
        status: 'PENDING',
      },
    });


    // Notify the user
    await this.notificationsService.create({
      userId: submission.userId,
      type: NotificationType.SUBMISSION_APPROVED,
      title: 'Submission Approved',
      message: `Your submission for "${submission.bounty.title}" has been approved!`,
      entityId: submission.id,
      entityType: 'SUBMISSION',
    });

    return updated;
  }

  async reject(submissionId: string, reason: string) {
    // review: Confirm if this doesn't make use of the rejection dto
    const submission = await this.prisma.submission.findUnique({
      where: { id: submissionId },
      include: { bounty: true },
    });

    if (!submission) {
      throw new NotFoundException('Submission not found');
    }

    if (submission.status !== SubmissionStatus.PENDING) {
      throw new BadRequestException('Submission already reviewed');
    }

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
