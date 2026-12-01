import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class ReputationService {
  constructor(private prisma: PrismaService) {}

  // Points per action
  private readonly POINTS = {
    BOUNTY_COMPLETE: 100,
    BOUNTY_PER_100_USD: 10,
  };

  // Level thresholds
  private readonly LEVELS = [0, 100, 300, 600, 1000, 1500, 2500, 4000, 6000, 10000];

  async getReputation(userId: string) {
    const reputation = await this.prisma.reputation.findUnique({
      where: { userId },
      include: {
        user: { select: { id: true, name: true, walletAddress: true, avatar: true } },
      },
    });

    if (!reputation) throw new NotFoundException('Reputation not found');
    return reputation;
  }

  async getLeaderboard(limit = 20) {
    return this.prisma.reputation.findMany({
      take: limit,
      orderBy: { points: 'desc' },
      include: {
        user: { select: { id: true, name: true, walletAddress: true, avatar: true } },
      },
    });
  }

  /** Pass `db` to run inside a caller's transaction. */
  async addPointsForCompletion(
    userId: string,
    bountyAmount: number,
    db: Prisma.TransactionClient = this.prisma,
  ) {
    // Profiles that were never set up have no reputation row yet; start one.
    const reputation =
      (await db.reputation.findUnique({ where: { userId } })) ??
      (await db.reputation.create({ data: { userId } }));

    const basePoints = this.POINTS.BOUNTY_COMPLETE;
    const bonusPoints = Math.floor(bountyAmount / 100) * this.POINTS.BOUNTY_PER_100_USD;
    const totalPoints = basePoints + bonusPoints;

    const newPoints = reputation.points + totalPoints;
    const newLevel = this.calculateLevel(newPoints);
    const newBadges = this.checkForNewBadges(reputation.completedBounties + 1, reputation.badges);

    return db.reputation.update({
      where: { userId },
      data: {
        points: newPoints,
        level: newLevel,
        completedBounties: { increment: 1 },
        totalEarned: { increment: bountyAmount },
        badges: newBadges,
      },
    });
  }

  private calculateLevel(points: number): number {
    for (let i = this.LEVELS.length - 1; i >= 0; i--) {
      if (points >= this.LEVELS[i]) return i + 1;
    }
    return 1;
  }

  private checkForNewBadges(completedBounties: number, currentBadges: string[]): string[] {
    const badges = [...currentBadges];

    if (completedBounties >= 1 && !badges.includes('first_bounty')) {
      badges.push('first_bounty');
    }
    if (completedBounties >= 5 && !badges.includes('contributor')) {
      badges.push('contributor');
    }
    if (completedBounties >= 10 && !badges.includes('veteran')) {
      badges.push('veteran');
    }
    if (completedBounties >= 25 && !badges.includes('expert')) {
      badges.push('expert');
    }

    return badges;
  }

  getBadgeDefinitions() {
    return [
      { id: 'first_bounty', name: 'First Bounty', description: 'Complete your first bounty', icon: '🎉' },
      { id: 'contributor', name: 'Contributor', description: 'Complete 5 bounties', icon: '⭐' },
      { id: 'veteran', name: 'Veteran', description: 'Complete 10 bounties', icon: '🏆' },
      { id: 'expert', name: 'Expert', description: 'Complete 25 bounties', icon: '💎' },
    ];
  }
}
