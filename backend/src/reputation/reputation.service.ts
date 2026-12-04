import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { BADGES, tierFor } from '../xp/xp.constants';

/** Read side of reputation. Writes go through XpService, which keeps this cache in sync with the ledger. */
@Injectable()
export class ReputationService {
  constructor(private prisma: PrismaService) {}

  async getReputation(userId: string) {
    const reputation = await this.prisma.reputation.findUnique({
      where: { userId },
      include: {
        user: { select: { id: true, name: true, walletAddress: true, avatar: true } },
      },
    });

    if (!reputation) throw new NotFoundException('Reputation not found');
    return { ...reputation, tier: tierFor(reputation.level) };
  }

  async getLeaderboard(limit = 20) {
    return this.prisma.reputation.findMany({
      take: Math.min(Math.max(limit || 20, 1), 100),
      orderBy: { points: 'desc' },
      include: {
        user: { select: { id: true, name: true, walletAddress: true, avatar: true } },
      },
    });
  }

  getBadgeDefinitions() {
    return BADGES.map(({ id, name, description, icon }) => ({ id, name, description, icon }));
  }
}
