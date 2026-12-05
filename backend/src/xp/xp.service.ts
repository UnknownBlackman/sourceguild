import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ContributionStatus, Prisma, XpSource } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { badgesFor, bountyXp, levelFor } from './xp.constants';

type Db = Prisma.TransactionClient;

/**
 * The XP ledger. Every XP change is an XpEvent; the Reputation row is a cache recomputed
 * from the ledger after each change. Pass `db` to run inside a caller's transaction.
 */
@Injectable()
export class XpService {
  constructor(private prisma: PrismaService) {}

  /**
   * Awards XP for a completed bounty. Idempotent per bounty: a second call for the same
   * bounty returns null and changes nothing.
   */
  async awardBountyCompletion(userId: string, bountyId: string, earned: number, db: Db = this.prisma) {
    // Check first: a unique-violation inside a Postgres transaction would abort the caller's transaction.
    if (await db.xpEvent.findUnique({ where: { bountyId } })) return null;

    const amount = bountyXp(earned);
    await db.xpEvent.create({ data: { userId, source: XpSource.BOUNTY, amount, bountyId } });

    const rep = await this.ensureReputation(userId, db);
    const completedBounties = rep.completedBounties + 1;
    await db.reputation.update({
      where: { userId },
      data: {
        completedBounties,
        totalEarned: { increment: earned },
        badges: badgesFor(completedBounties, rep.badges),
      },
    });
    return this.refresh(userId, db);
  }

  /** Admin correction. Negative amounts remove XP. */
  async adjust(userId: string, amount: number, note: string, adminId: string) {
    if (!Number.isInteger(amount) || amount === 0) throw new BadRequestException('amount must be a non-zero integer');
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
    if (!user) throw new NotFoundException('User not found');

    return this.prisma.$transaction(async (tx) => {
      await tx.xpEvent.create({
        data: { userId, source: XpSource.MANUAL, amount, note, createdById: adminId },
      });
      return this.refresh(userId, tx);
    });
  }

  /** Recomputes the Reputation cache from the ledger and contributions. */
  async refresh(userId: string, db: Db = this.prisma) {
    await this.ensureReputation(userId, db);

    const [sum, contributions, repos] = await Promise.all([
      db.xpEvent.aggregate({ where: { userId }, _sum: { amount: true } }),
      db.contribution.count({ where: { userId, status: ContributionStatus.VALID } }),
      db.contribution.findMany({
        where: { userId, status: ContributionStatus.VALID },
        distinct: ['repositoryId'],
        select: { repository: { select: { organizationId: true } } },
      }),
    ]);

    // The ledger can't go below zero in practice, but a large manual correction shouldn't show negative XP.
    const points = Math.max(0, sum._sum.amount ?? 0);
    return db.reputation.update({
      where: { userId },
      data: {
        points,
        level: levelFor(points),
        contributions,
        projectsCount: new Set(repos.map((r) => r.repository.organizationId)).size,
      },
    });
  }

  async events(userId: string, page = 1, limit = 50) {
    const take = Math.min(Math.max(limit, 1), 100);
    const skip = (Math.max(page, 1) - 1) * take;
    const where = { userId };
    const [data, total] = await Promise.all([
      this.prisma.xpEvent.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take,
        select: {
          id: true,
          source: true,
          amount: true,
          note: true,
          createdAt: true,
          bounty: { select: { id: true, title: true } },
          contribution: { select: { id: true, prUrl: true, title: true } },
        },
      }),
      this.prisma.xpEvent.count({ where }),
    ]);
    return { data, total, page: Math.max(page, 1), limit: take };
  }

  /** Profiles that were never set up have no reputation row yet. */
  private async ensureReputation(userId: string, db: Db) {
    return (
      (await db.reputation.findUnique({ where: { userId } })) ?? (await db.reputation.create({ data: { userId } }))
    );
  }
}
