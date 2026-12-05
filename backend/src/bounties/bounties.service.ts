import { Injectable, NotFoundException, BadRequestException, ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Bounty, BountyStatus } from '@prisma/client';
import { BlockchainService, EscrowStatus } from '../blockchain/blockchain.service';
import { GitHubService } from '../github/github.service';
import { IssueBountyService } from '../github/issue-bounty.service';
import { CreateBountyDto } from './dto/create-bounty.dto';
import { FilterBountiesDto } from './dto/filter-bounties.dto';

@Injectable()
export class BountiesService {
  constructor(
    private prisma: PrismaService,
    private blockchain: BlockchainService,
    private github: GitHubService,
    private issueBounties: IssueBountyService,
  ) {}

  /**
   * On a repo with the GitHub App installed, merges trigger payouts from the creator's
   * escrow, so the creator must be able to merge there themselves.
   */
  private async assertCanPostOnRepo(repositoryId: string, userId: string) {
    const repo = await this.prisma.repository.findUnique({ where: { id: repositoryId } });
    if (!repo) throw new NotFoundException('Repository not found');
    if (!repo.installationId) return;

    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { githubLogin: true } });
    if (!user?.githubLogin) {
      throw new ForbiddenException(`Link your GitHub account to post bounties on ${repo.fullName}`);
    }
    const permission = await this.github.repoPermission(repo.installationId, repo.fullName, user.githubLogin);
    if (!GitHubService.canMerge(permission)) {
      throw new ForbiddenException(`You need write access to ${repo.fullName} to post bounties on it`);
    }
  }

  /** Loads a bounty and ensures `userId` created it. */
  private async getOwnedBounty(id: string, userId: string): Promise<Bounty> {
    const bounty = await this.prisma.bounty.findUnique({ where: { id } });
    if (!bounty) {
      throw new NotFoundException('Bounty not found');
    }
    if (bounty.creatorId !== userId) {
      throw new ForbiddenException('Only the bounty creator can do this');
    }
    return bounty;
  }

  async create(data: CreateBountyDto, userId: string) {
    // Calculate expiresAt if duration is provided
    const expiresAt = data.duration 
      ? new Date(Date.now() + data.duration * 24 * 60 * 60 * 1000)
      : null;

    // Get or create default repository if not provided
    let repositoryId = data.repositoryId;
    if (!repositoryId) {
      // Find or create a default "General" repository
      let defaultRepo = await this.prisma.repository.findFirst({
        where: { name: 'General' },
      });

      if (!defaultRepo) {
        // Create default organization and repository
        const defaultOrg = await this.prisma.organization.upsert({
          where: { slug: 'sourceguild' },
          update: {},
          create: {
            name: 'SourceGuild',
            slug: 'sourceguild',
            description: 'Default organization for bounties',
          },
        });

        defaultRepo = await this.prisma.repository.create({
          data: {
            organizationId: defaultOrg.id,
            githubId: 0,
            name: 'General',
            fullName: 'sourceguild/general',
            description: 'Default repository for bounties',
            url: 'https://github.com/sourceguild',
          },
        });
      }

      repositoryId = defaultRepo.id;
    } else {
      await this.assertCanPostOnRepo(repositoryId, userId);
    }

    // Link a GitHub issue: looked up server-side so the id/url can't be spoofed.
    const { githubIssueNumber, ...fields } = data;
    let issueFields = {};
    if (githubIssueNumber) {
      const repo = await this.prisma.repository.findUniqueOrThrow({ where: { id: repositoryId } });
      issueFields = await this.issueBounties.issueFieldsFor(repo, githubIssueNumber);
    }

    return this.prisma.bounty.create({
      data: {
        ...fields,
        ...issueFields,
        repositoryId,
        creatorId: userId,
        status: BountyStatus.OPEN,
        expiresAt,
      },
      include: {
        repository: {
          include: {
            organization: true,
          },
        },
      },
    });
  }

  async findAll(filters: FilterBountiesDto) {
    const { tags, skills, difficulty, isGoodFirst, status, kind, page = 1, limit = 20 } = filters;
    // review: If page is set to 1, then will skip not always be 0?
    const skip = (page - 1) * limit;

    const where: any = {};

    if (tags && tags.length > 0) {
      where.tags = { hasSome: tags };
    }

    if (skills && skills.length > 0) {
      where.skills = { hasSome: skills };
    }

    if (difficulty) {
      where.difficulty = difficulty;
    }

    if (kind?.length) {
      where.kind = { in: kind };
    }

    if (isGoodFirst !== undefined) {
      where.isGoodFirst = isGoodFirst;
    }

    if (status) {
      where.status = status;
    } else {
      // Default to open bounties that haven't passed their deadline
      where.status = BountyStatus.OPEN;
      where.OR = [{ expiresAt: null }, { expiresAt: { gt: new Date() } }];
    }

    const [bounties, total] = await Promise.all([
      this.prisma.bounty.findMany({
        where,
        skip,
        take: limit,
        include: {
          repository: {
            include: {
              organization: {
                select: {
                  id: true,
                  name: true,
                  logo: true,
                },
              },
            },
          },
          _count: {
            select: { submissions: true },
          },
        },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.bounty.count({ where }),
    ]);

    return {
      data: bounties,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async findOne(id: string) {
    const bounty = await this.prisma.bounty.findUnique({
      where: { id },
      include: {
        repository: {
          include: {
            organization: true,
          },
        },
        submissions: {
          include: {
            user: {
              select: {
                id: true,
                name: true,
                walletAddress: true,
                avatar: true,
              },
            },
          },
        },
        claimedBy: {
          select: {
            id: true,
            name: true,
            walletAddress: true,
            avatar: true,
          },
        },
      },
    });

    if (!bounty) {
      throw new NotFoundException('Bounty not found');
    }

    return bounty;
  }

  // review: Remove this completely. Claim and unclaim is not necessary.
  async claim(bountyId: string, userId: string) {
    const bounty = await this.prisma.bounty.findUnique({
      where: { id: bountyId },
    });

    if (!bounty) {
      throw new NotFoundException('Bounty not found');
    }

    if (bounty.status !== BountyStatus.OPEN) {
      throw new BadRequestException('Bounty is not available for claiming');
    }

    return this.prisma.bounty.update({
      where: { id: bountyId },
      data: {
        claimedById: userId,
        claimedAt: new Date(),
      },
      include: {
        repository: {
          include: { organization: true },
        },
      },
    });
  }

  async unclaim(bountyId: string, userId: string) {
    const bounty = await this.prisma.bounty.findUnique({
      where: { id: bountyId },
    });

    if (!bounty) {
      throw new NotFoundException('Bounty not found');
    }

    if (bounty.claimedById !== userId) {
      throw new BadRequestException('You did not claim this bounty');
    }

    return this.prisma.bounty.update({
      where: { id: bountyId },
      data: {
        claimedById: null,
        claimedAt: null,
      },
    });
  }

  async update(id: string, data: Partial<CreateBountyDto>, userId: string) {
    const bounty = await this.getOwnedBounty(id, userId);

    // Once funded, the reward is fixed by the escrow.
    if (bounty.escrowId && (data.amount !== undefined || data.currency !== undefined)) {
      throw new BadRequestException('Cannot change the reward of a funded bounty');
    }
    // The linked issue is verified at creation and can't be swapped afterwards.
    const { githubIssueNumber: _issue, repositoryId: _repo, ...data_ } = data;
    data = data_;

    return this.prisma.bounty.update({
      where: { id },
      data,
      include: {
        repository: {
          include: { organization: true },
        },
      },
    });
  }

  /**
   * Records that a bounty was funded, after checking the escrow on-chain:
   * it must be locked by the creator's wallet, in the bounty's token, for the full amount.
   */
  async updateEscrowTxHash(id: string, escrowTxHash: string, userId: string) {
    const bounty = await this.getOwnedBounty(id, userId);

    if (bounty.escrowId) {
      throw new BadRequestException('Bounty is already funded');
    }

    const creator = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { walletAddress: true },
    });
    if (!creator?.walletAddress) {
      throw new BadRequestException('Creator wallet not found');
    }

    const escrowId = BlockchainService.escrowId(creator.walletAddress, bounty.id);
    const escrow = await this.blockchain.getEscrow(escrowId);
    if (!escrow || escrow.status !== EscrowStatus.Locked) {
      throw new BadRequestException('No locked escrow found for this bounty on-chain');
    }

    const expectedToken = this.blockchain.tokenAddress(bounty.currency);
    if (!expectedToken || escrow.token.toLowerCase() !== expectedToken.toLowerCase()) {
      throw new BadRequestException(`Escrow is not funded in ${bounty.currency}`);
    }
    if (escrow.amount < BlockchainService.toTokenUnits(bounty.amount)) {
      throw new BadRequestException('Escrow holds less than the bounty amount');
    }

    // Conditional on escrowId still being empty: the chain sync may link it concurrently,
    // and only whichever path wins announces it on the GitHub issue.
    const { count } = await this.prisma.bounty.updateMany({
      where: { id, escrowId: null },
      data: {
        escrowTxHash,
        escrowId,
        // The chain is the source of truth for the deadline.
        expiresAt: new Date(Number(escrow.expiresAt) * 1000),
        autoRelease: escrow.autoRelease,
        // A draft (e.g. from a GitHub /bounty comment) goes live once funded.
        ...(bounty.status === BountyStatus.DRAFT && { status: BountyStatus.OPEN }),
      },
    });
    const updated = await this.prisma.bounty.findUniqueOrThrow({
      where: { id },
      include: { repository: { include: { organization: true } } },
    });
    if (count > 0) await this.issueBounties.announceFunded(updated);
    return updated;
  }

  async delete(id: string, userId: string) {
    const bounty = await this.prisma.bounty.findUnique({
      where: { id },
      include: {
        _count: {
          select: { submissions: true },
        },
      },
    });

    if (!bounty) {
      throw new NotFoundException('Bounty not found');
    }

    // Check if user is the creator
    if (bounty.creatorId !== userId) {
      throw new ForbiddenException('Only the bounty creator can delete this bounty');
    }

    // Funds are on-chain; deleting would orphan them. The creator must refund after expiry instead.
    if (bounty.escrowId) {
      throw new ForbiddenException('Cannot delete a funded bounty');
    }

    // review: Should be pending submissions and not rejected submissions for example
    // Prevent deletion if there are any submissions
    if (bounty._count.submissions > 0) {
      throw new ForbiddenException('Cannot delete a bounty that has submissions');
    }

    return this.prisma.bounty.delete({
      where: { id },
    });
  }

  async extendBounty(id: string, additionalDays: number, userId: string) {
    const bounty = await this.getOwnedBounty(id, userId);

    if (!bounty.expiresAt) {
      throw new BadRequestException('Bounty does not have an expiration date');
    }
    if (bounty.status !== BountyStatus.OPEN && bounty.status !== BountyStatus.EXPIRED) {
      throw new BadRequestException('Only open or expired bounties can be extended');
    }

    let newExpiresAt: Date;
    if (bounty.escrowId) {
      // Funded: the frontend extends on-chain first; mirror the chain's deadline.
      const escrow = await this.blockchain.getEscrow(bounty.escrowId as `0x${string}`);
      if (!escrow || escrow.status !== EscrowStatus.Locked) {
        throw new BadRequestException('Escrow is no longer active');
      }
      newExpiresAt = new Date(Number(escrow.expiresAt) * 1000);
      if (newExpiresAt <= bounty.expiresAt) {
        throw new BadRequestException('Extend the escrow on-chain first');
      }
    } else {
      if (!Number.isFinite(additionalDays) || additionalDays <= 0) {
        throw new BadRequestException('additionalDays must be positive');
      }
      newExpiresAt = new Date(bounty.expiresAt.getTime() + additionalDays * 24 * 60 * 60 * 1000);
    }

    return this.prisma.bounty.update({
      where: { id },
      data: {
        expiresAt: newExpiresAt,
        status: newExpiresAt > new Date() ? BountyStatus.OPEN : bounty.status,
      },
      include: {
        repository: {
          include: { organization: true },
        },
      },
    });
  }
}
