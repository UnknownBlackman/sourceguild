import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ContributionStatus, OnboardingCheckStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ContributionsService } from '../contributions/contributions.service';

/** Moderation for contributor accounts. XP corrections go through POST /xp/adjust. */
@Injectable()
export class AdminUsersService {
  constructor(
    private prisma: PrismaService,
    private contributions: ContributionsService,
  ) {}

  async search(q: string | undefined, page = 1, limit = 50) {
    const take = Math.min(Math.max(limit, 1), 100);
    const where: Prisma.UserWhereInput = {};
    const term = q?.trim();
    if (term) {
      where.OR = [
        { githubLogin: { contains: term, mode: 'insensitive' } },
        { name: { contains: term, mode: 'insensitive' } },
        { walletAddress: { startsWith: term.toLowerCase() } },
      ];
    }
    const [users, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        orderBy: [{ reputation: { points: 'desc' } }, { createdAt: 'desc' }],
        skip: (Math.max(page, 1) - 1) * take,
        take,
        select: {
          id: true, name: true, avatar: true, githubLogin: true, walletAddress: true, role: true, createdAt: true,
          onboardingCheckStatus: true, onboardingCheckAt: true,
          reputation: { select: { points: true, level: true, contributions: true, projectsCount: true } },
          guildPass: { select: { tokenId: true } },
          _count: { select: { contributions: { where: { status: ContributionStatus.VOIDED } } } },
        },
      }),
      this.prisma.user.count({ where }),
    ]);
    return {
      data: users.map(({ _count, ...u }) => ({ ...u, voidedContributions: _count.contributions })),
      total,
      page: Math.max(page, 1),
      limit: take,
    };
  }

  /** Queues the one-time check of past PRs again (e.g. after it failed, or a project was missed). */
  async recheck(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { githubId: true, onboardingCheckStatus: true } });
    if (!user) throw new NotFoundException('User not found');
    if (!user.githubId) throw new BadRequestException('This user has not linked GitHub');
    if (user.onboardingCheckStatus === OnboardingCheckStatus.RUNNING) throw new BadRequestException('A check is already running');
    return this.prisma.user.update({
      where: { id: userId },
      data: { onboardingCheckStatus: OnboardingCheckStatus.PENDING },
      select: { id: true, onboardingCheckStatus: true },
    });
  }

  /** Voids every valid contribution of a user (e.g. a farming account). Each one's XP is reversed in the ledger. */
  async voidAll(userId: string, reason: string, adminId: string) {
    const ids = await this.prisma.contribution.findMany({
      where: { userId, status: ContributionStatus.VALID },
      select: { id: true },
    });
    for (const { id } of ids) await this.contributions.void(id, reason, adminId);
    return { voided: ids.length };
  }
}
