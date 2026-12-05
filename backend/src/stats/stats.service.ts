import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { PaymentStatus, BountyStatus } from '@prisma/client';

@Injectable()
export class StatsService {
  constructor(private prisma: PrismaService) {}

  private overviewCache: { at: number; value: Awaited<ReturnType<StatsService['loadOverview']>> } | null = null;

  /** Public platform totals for the landing page (cached for a minute). */
  async getOverview() {
    if (this.overviewCache && Date.now() - this.overviewCache.at < 60_000) return this.overviewCache.value;
    const value = await this.loadOverview();
    this.overviewCache = { at: Date.now(), value };
    return value;
  }

  private async loadOverview() {
    const [projects, repos, contributions, contributors, xp, openBounties] = await Promise.all([
      this.prisma.organization.count({ where: { listed: true } }),
      this.prisma.repository.count({ where: { tracked: true, isActive: true, organization: { listed: true } } }),
      this.prisma.contribution.count({ where: { status: 'VALID' } }),
      this.prisma.contribution.groupBy({ by: ['userId'], where: { status: 'VALID' } }).then((r) => r.length),
      this.prisma.xpEvent.aggregate({ _sum: { amount: true } }),
      this.prisma.bounty.aggregate({ where: { status: 'OPEN' }, _count: { _all: true }, _sum: { amount: true } }),
    ]);
    return {
      projects,
      repos,
      verifiedContributions: contributions,
      contributors,
      xpAwarded: Math.max(0, xp._sum.amount ?? 0),
      openBounties: openBounties._count._all,
      openBountyValue: Number(openBounties._sum.amount ?? 0),
    };
  }

  async getDashboardSummary(userId: string) {
    // Get user with reputation
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { reputation: true },
    });

    if (!user) {
      return {
        totalEarned: 0,
        activeBounties: 0,
        reputationScore: 0,
        reputationLevel: 1,
        inReviewCount: 0,
      };
    }

    // Count active bounties (claimed by this user)
    const activeBountiesCount = await this.prisma.bounty.count({
      where: {
        claimedById: userId,
        status: BountyStatus.OPEN,
      },
    });

    // Count bounties with pending submissions
    const inReviewCount = await this.prisma.submission.count({
      where: {
        userId,
        status: 'PENDING',
      },
    });

    return {
      totalEarned: user.reputation?.totalEarned?.toString() || '0',
      activeBounties: activeBountiesCount,
      reputationScore: user.reputation?.points || 0,
      reputationLevel: user.reputation?.level || 1,
      completedBounties: user.reputation?.completedBounties || 0,
      inReviewCount,
    };
  }

  async getEarningsHistory(userId: string, months = 7) {
    // Get payments for this user over the last N months
    const startDate = new Date();
    startDate.setMonth(startDate.getMonth() - months + 1);
    startDate.setDate(1);
    startDate.setHours(0, 0, 0, 0);

    const payments = await this.prisma.payment.findMany({
      where: {
        submission: { userId },
        status: PaymentStatus.COMPLETED,
        completedAt: { gte: startDate },
      },
      select: {
        amount: true,
        completedAt: true,
      },
      orderBy: { completedAt: 'asc' },
    });

    // Group by month
    const monthlyEarnings: Record<string, number> = {};
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

    // Initialize all months with 0
    for (let i = 0; i < months; i++) {
      const date = new Date();
      date.setMonth(date.getMonth() - (months - 1 - i));
      const key = monthNames[date.getMonth()];
      monthlyEarnings[key] = 0;
    }

    // Aggregate payments
    for (const payment of payments) {
      if (payment.completedAt) {
        const monthKey = monthNames[payment.completedAt.getMonth()];
        monthlyEarnings[monthKey] = (monthlyEarnings[monthKey] || 0) + Number(payment.amount);
      }
    }

    // Convert to array format for chart
    return Object.entries(monthlyEarnings).map(([name, value]) => ({
      name,
      value: Math.round(value * 100) / 100,
    }));
  }

  async getActiveBounties(userId: string) {
    return this.prisma.bounty.findMany({
      where: {
        claimedById: userId,
        status: BountyStatus.OPEN,
      },
      include: {
        repository: {
          include: {
            organization: {
              select: { id: true, name: true, logo: true },
            },
          },
        },
      },
      orderBy: { claimedAt: 'desc' },
      take: 5,
    });
  }
}
