import { Injectable, NotFoundException, BadRequestException, ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { BountyStatus  } from '@prisma/client';
import { CreateBountyDto } from './dto/create-bounty.dto';
import { FilterBountiesDto } from './dto/filter-bounties.dto';

@Injectable()
export class BountiesService {
  constructor(private prisma: PrismaService) {}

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
    }

    return this.prisma.bounty.create({
      data: {
        ...data,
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
    const { tags, skills, difficulty, isGoodFirst, status, page = 1, limit = 20 } = filters;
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

    if (isGoodFirst !== undefined) {
      where.isGoodFirst = isGoodFirst;
    }

    if (status) {
      where.status = status;
    } else {
      // Default to show only open bounties
      where.status = BountyStatus.OPEN;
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

  async update(id: string, data: Partial<CreateBountyDto>) {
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

  async updateEscrowTxHash(id: string, escrowTxHash: string) {
    const bounty = await this.prisma.bounty.findUnique({
      where: { id },
    });

    if (!bounty) {
      throw new NotFoundException('Bounty not found');
    }

    return this.prisma.bounty.update({
      where: { id },
      data: { escrowTxHash },
      include: {
        repository: {
          include: { organization: true },
        },
      },
    });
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

    // review: Should be pending submissions and not rejected submissions for example
    // Prevent deletion if there are any submissions
    if (bounty._count.submissions > 0) {
      throw new ForbiddenException('Cannot delete a bounty that has submissions');
    }

    return this.prisma.bounty.delete({
      where: { id },
    });
  }

  async extendBounty(id: string, additionalDays: number) {
    const bounty = await this.prisma.bounty.findUnique({
      where: { id },
    });

    if (!bounty) {
      throw new NotFoundException('Bounty not found');
    }

    if (!bounty.expiresAt) {
      throw new BadRequestException('Bounty does not have an expiration date');
    }

    const newExpiresAt = new Date(bounty.expiresAt.getTime() + additionalDays * 24 * 60 * 60 * 1000);

    return this.prisma.bounty.update({
      where: { id },
      data: { expiresAt: newExpiresAt },
      include: {
        repository: {
          include: { organization: true },
        },
      },
    });
  }
}
