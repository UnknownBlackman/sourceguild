import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class RepositoriesService {
  constructor(private prisma: PrismaService) {}

  // review: Is finding repositories all we need this organization module for?
  async findAll(params: { search?: string; language?: string; page?: number; limit?: number }) {
    const { search, language, page = 1, limit = 20 } = params;
    const skip = (page - 1) * limit;

    const where: any = { isActive: true };

    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { fullName: { contains: search, mode: 'insensitive' } },
        { description: { contains: search, mode: 'insensitive' } },
      ];
    }

    if (language) {
      where.language = language;
    }

    const [repositories, total] = await Promise.all([
      this.prisma.repository.findMany({
        where,
        skip,
        take: limit,
        include: {
          organization: { select: { id: true, name: true, logo: true } },
          _count: { select: { bounties: true } },
        },
        orderBy: { stars: 'desc' },
      }),
      this.prisma.repository.count({ where }),
    ]);

    return {
      data: repositories,
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }
}
