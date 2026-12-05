import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ContributionStatus, Prisma, XpSource } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { XpService } from '../xp/xp.service';

const PUBLIC_SELECT = {
  id: true,
  prNumber: true,
  prUrl: true,
  title: true,
  mergedAt: true,
  additions: true,
  deletions: true,
  kind: true,
  xp: true,
  status: true,
  source: true,
  leafHash: true,
  proofBatchId: true,
  bountyId: true,
  repository: { select: { id: true, fullName: true, url: true, organization: { select: { id: true, name: true, slug: true, logo: true } } } },
} satisfies Prisma.ContributionSelect;

/** BigInt ids don't serialise to JSON. */
function serialize<T extends { githubPrId?: bigint }>(c: T) {
  return c.githubPrId === undefined ? c : { ...c, githubPrId: c.githubPrId.toString() };
}

@Injectable()
export class ContributionsService {
  constructor(
    private prisma: PrismaService,
    private xp: XpService,
  ) {}

  async forUser(userId: string, page = 1, limit = 30) {
    const take = Math.min(Math.max(limit, 1), 100);
    const where = { userId, status: ContributionStatus.VALID };
    const [data, total] = await Promise.all([
      this.prisma.contribution.findMany({
        where,
        orderBy: { mergedAt: 'desc' },
        skip: (Math.max(page, 1) - 1) * take,
        take,
        select: PUBLIC_SELECT,
      }),
      this.prisma.contribution.count({ where }),
    ]);
    return { data, total, page: Math.max(page, 1), limit: take };
  }

  /** Latest verified contributions across listed projects, for the landing page feed. */
  async recent(limit = 12) {
    return this.prisma.contribution.findMany({
      where: { status: ContributionStatus.VALID, repository: { organization: { listed: true } } },
      orderBy: { mergedAt: 'desc' },
      take: Math.min(Math.max(limit, 1), 50),
      select: {
        ...PUBLIC_SELECT,
        user: { select: { id: true, name: true, githubLogin: true, avatar: true } },
      },
    });
  }

  /** Progress of the one-time check of tracked repos, shown after linking GitHub. */
  async onboardingStatus(userId: string) {
    const [user, found, rep] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: userId },
        select: { githubLogin: true, onboardingCheckStatus: true, onboardingCheckAt: true },
      }),
      this.prisma.contribution.count({ where: { userId, status: ContributionStatus.VALID } }),
      this.prisma.reputation.findUnique({ where: { userId }, select: { points: true, level: true, projectsCount: true } }),
    ]);
    if (!user) throw new NotFoundException('User not found');
    return {
      githubLogin: user.githubLogin,
      status: user.onboardingCheckStatus,
      checkedAt: user.onboardingCheckAt,
      contributions: found,
      projects: rep?.projectsCount ?? 0,
      xp: rep?.points ?? 0,
      level: rep?.level ?? 1,
    };
  }

  // ───────────────────────── admin ─────────────────────────

  async adminList(params: { search?: string; status?: ContributionStatus; page?: number; limit?: number }) {
    const take = Math.min(Math.max(params.limit ?? 50, 1), 100);
    const page = Math.max(params.page ?? 1, 1);
    const where: Prisma.ContributionWhereInput = {};
    if (params.status) where.status = params.status;
    if (params.search?.trim()) {
      const q = params.search.trim();
      where.OR = [
        { title: { contains: q, mode: 'insensitive' } },
        { prUrl: { contains: q, mode: 'insensitive' } },
        { repository: { fullName: { contains: q, mode: 'insensitive' } } },
        { user: { githubLogin: { contains: q, mode: 'insensitive' } } },
        { user: { walletAddress: { equals: q.toLowerCase() } } },
      ];
    }
    const [data, total] = await Promise.all([
      this.prisma.contribution.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * take,
        take,
        select: {
          ...PUBLIC_SELECT,
          githubPrId: true,
          voidReason: true,
          createdAt: true,
          user: { select: { id: true, githubLogin: true, walletAddress: true } },
        },
      }),
      this.prisma.contribution.count({ where }),
    ]);
    return { data: data.map(serialize), total, page, limit: take };
  }

  /** Voids a contribution. The ledger stays append-only: its XP is reversed with a MANUAL event. */
  async void(id: string, reason: string, adminId: string) {
    return this.setStatus(id, ContributionStatus.VALID, ContributionStatus.VOIDED, reason, adminId);
  }

  async restore(id: string, adminId: string) {
    return this.setStatus(id, ContributionStatus.VOIDED, ContributionStatus.VALID, null, adminId);
  }

  private async setStatus(
    id: string,
    from: ContributionStatus,
    to: ContributionStatus,
    reason: string | null,
    adminId: string,
  ) {
    const c = await this.prisma.contribution.findUnique({
      where: { id },
      select: { id: true, userId: true, xp: true, prUrl: true },
    });
    if (!c) throw new NotFoundException('Contribution not found');

    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.contribution.updateMany({
        where: { id, status: from },
        data: { status: to, voidReason: reason },
      });
      if (count === 0) throw new BadRequestException(`Contribution is not ${from.toLowerCase()}`);

      if (c.xp > 0) {
        await tx.xpEvent.create({
          data: {
            userId: c.userId,
            source: XpSource.MANUAL,
            amount: to === ContributionStatus.VOIDED ? -c.xp : c.xp,
            note: to === ContributionStatus.VOIDED ? `Voided ${c.prUrl}: ${reason}` : `Restored ${c.prUrl}`,
            createdById: adminId,
          },
        });
      }
      await this.xp.refresh(c.userId, tx);
      return serialize(await tx.contribution.findUniqueOrThrow({ where: { id } }));
    });
  }
}
