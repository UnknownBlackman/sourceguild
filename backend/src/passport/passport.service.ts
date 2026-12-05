import { Injectable, NotFoundException } from '@nestjs/common';
import { ContributionStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { LEVELS, tierFor } from '../xp/xp.constants';
import { badgeSvg } from './badge-svg';
import { GuildPassService } from './guild-pass.service';
import { cardSvg, renderPng } from './share-card';

const PUBLIC_USER = {
  id: true,
  name: true,
  bio: true,
  avatar: true,
  githubLogin: true,
  walletAddress: true,
  createdAt: true,
} satisfies Prisma.UserSelect;

/**
 * A contributor's public record ("passport"): XP, tier, verified contributions and projects.
 * Addressed by GitHub login or wallet address. The Guild Pass NFT mirrors it on-chain.
 */
@Injectable()
export class PassportService {
  private cards = new Map<string, { at: number; png: Buffer }>();

  constructor(
    private prisma: PrismaService,
    private guildPass: GuildPassService,
  ) {}

  /** Resolves a handle: a 0x wallet address or a GitHub login (case-insensitive). */
  async findUser(handle: string) {
    const h = handle.trim();
    if (/^0x[0-9a-fA-F]{40}$/.test(h)) {
      return this.prisma.user.findUnique({ where: { walletAddress: h.toLowerCase() }, select: PUBLIC_USER });
    }
    if (!/^[A-Za-z0-9-]{1,39}$/.test(h)) return null;
    return this.prisma.user.findFirst({
      where: { githubLogin: { equals: h, mode: 'insensitive' } },
      select: PUBLIC_USER,
    });
  }

  async get(handle: string) {
    const user = await this.findUser(handle);
    if (!user) throw new NotFoundException('Contributor not found');

    const rep = await this.prisma.reputation.findUnique({ where: { userId: user.id } });
    const xp = rep?.points ?? 0;
    const level = rep?.level ?? 1;

    const [rank, projects, activity, pass] = await Promise.all([
      xp > 0 ? this.prisma.reputation.count({ where: { points: { gt: xp } } }).then((n) => n + 1) : Promise.resolve(null),
      this.projects(user.id),
      this.activity(user.id),
      this.guildPass.passOfUser(user.id),
    ]);

    return {
      user,
      xp,
      level,
      tier: tierFor(level),
      levelFloor: LEVELS[level - 1] ?? 0,
      nextLevelAt: LEVELS[level] ?? null,
      rank,
      contributions: rep?.contributions ?? 0,
      projectsCount: rep?.projectsCount ?? 0,
      completedBounties: rep?.completedBounties ?? 0,
      badges: rep?.badges ?? [],
      projects,
      activity,
      pass,
    };
  }

  /** PNG share card, cached briefly per handle and XP. */
  async card(handle: string): Promise<Buffer> {
    const p = await this.get(handle);
    const key = `${p.user.id}:${p.xp}:${p.rank}`;
    const hit = this.cards.get(key);
    if (hit && Date.now() - hit.at < 10 * 60_000) return hit.png;
    const png = renderPng(
      cardSvg({
        name: p.user.name || (p.user.githubLogin ? `@${p.user.githubLogin}` : `${p.user.walletAddress.slice(0, 6)}…${p.user.walletAddress.slice(-4)}`),
        handle: p.user.githubLogin ? `github.com/${p.user.githubLogin}` : p.user.walletAddress,
        tierLabel: p.tier.label,
        tier: p.tier.tier,
        level: p.level,
        xp: p.xp,
        contributions: p.contributions,
        projects: p.projectsCount,
        rank: p.rank,
        topProjects: p.projects.map((x) => x.name),
      }),
    );
    if (this.cards.size > 500) this.cards.clear();
    this.cards.set(key, { at: Date.now(), png });
    return png;
  }

  async badge(handle: string): Promise<string> {
    const user = await this.findUser(handle);
    if (!user) return badgeSvg('sourceguild', 'not found', { muted: true });
    const rep = await this.prisma.reputation.findUnique({ where: { userId: user.id }, select: { points: true, level: true } });
    const xp = rep?.points ?? 0;
    return badgeSvg('sourceguild', `${tierFor(rep?.level ?? 1).label} · ${xp.toLocaleString('en-US')} XP`);
  }

  /** Projects the user has verified contributions in, most XP first. */
  private async projects(userId: string) {
    const rows = await this.prisma.$queryRaw<
      { id: string; slug: string; name: string; logo: string | null; xp: bigint; contributions: bigint }[]
    >`
      SELECT o.id, o.slug, o.name, o.logo, SUM(c.xp) AS xp, COUNT(*) AS contributions
      FROM contributions c
      JOIN repositories r ON r.id = c."repositoryId"
      JOIN organizations o ON o.id = r."organizationId"
      WHERE c."userId" = ${userId} AND c.status = 'VALID'
      GROUP BY o.id
      ORDER BY xp DESC
      LIMIT 24`;
    return rows.map((r) => ({ ...r, xp: Number(r.xp), contributions: Number(r.contributions) }));
  }

  /** Verified contributions per day over the last year, for the activity heatmap. */
  private async activity(userId: string) {
    const since = new Date(Date.now() - 365 * 24 * 3_600_000);
    const rows = await this.prisma.$queryRaw<{ day: Date; n: bigint }[]>`
      SELECT date_trunc('day', c."mergedAt") AS day, COUNT(*) AS n
      FROM contributions c
      WHERE c."userId" = ${userId} AND c.status = ${ContributionStatus.VALID}::"ContributionStatus" AND c."mergedAt" >= ${since}
      GROUP BY day
      ORDER BY day`;
    return rows.map((r) => ({ date: r.day.toISOString().slice(0, 10), count: Number(r.n) }));
  }
}
