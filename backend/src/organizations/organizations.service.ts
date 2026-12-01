import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateOrganizationDto } from './dto/create-organization.dto';

@Injectable()
export class OrganizationsService {
  constructor(private prisma: PrismaService) {}

  async create(userId: string, dto: CreateOrganizationDto) {
    const slug = dto.name.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');

    return this.prisma.organization.create({
      data: {
        ...dto,
        slug,
        members: {
          create: {
            userId,
            role: 'OWNER',
          },
        },
      },
      include: {
        members: {
          include: { user: { select: { id: true, name: true, walletAddress: true } } },
        },
      },
    });
  }

  async findAll(page = 1, limit = 20) {
    const skip = (page - 1) * limit;

    const [organizations, total] = await Promise.all([
      this.prisma.organization.findMany({
        skip,
        take: limit,
        include: {
          _count: { select: { repositories: true, members: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.organization.count(),
    ]);

    return {
      data: organizations,
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  async findOne(id: string) {
    const org = await this.prisma.organization.findUnique({
      where: { id },
      include: {
        members: {
          include: { user: { select: { id: true, name: true, walletAddress: true, avatar: true } } },
        },
        repositories: true,
      },
    });

    if (!org) throw new NotFoundException('Organization not found');
    return org;
  }

  // review: This should only be doable by an admin of the organization, or an sourceguild moderator
  async addMember(orgId: string, userId: string, role: 'MEMBER' | 'ADMIN' = 'MEMBER') {
    return this.prisma.organizationMember.create({
      data: { organizationId: orgId, userId, role },
      include: { user: { select: { id: true, name: true, walletAddress: true } } },
    });
  }

  async removeMember(orgId: string, userId: string) {
    return this.prisma.organizationMember.delete({
      where: { organizationId_userId: { organizationId: orgId, userId } },
    });
  }
}
