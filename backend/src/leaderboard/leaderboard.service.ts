import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { tierFor } from '../xp/xp.constants';

export type LeaderboardWindow = 'all' | '30d';

export interface LeaderboardQuery {
  window?: LeaderboardWindow;
  /** Project slug: only XP from that project's contributions. */
  project?: string;
  /** Ecosystem tag: only XP from contributions to projects in it. */
  ecosystem?: string;
  page?: number;
  limit?: number;
}

interface ScoreRow {
  userId: string;
  xp: number;
  contributions: number;
  projects: number;
  rank: number;
}

const CACHE_MS = 60_000;
const WINDOW_DAYS = 30;

/**
 * Rankings. All-time and unfiltered reads the Reputation cache (all XP sources). A time window,
 * project or ecosystem ranks by XP from verified contributions in scope; bounty XP also counts in
 * the unfiltered 30-day board. Windows use when the work was merged, so history found by
 * the one-time checks doesn't flood the 30-day board.
 */
@Injectable()
export class LeaderboardService {
  private cache = new Map<string, { at: number; value: unknown }>();

  constructor(private prisma: PrismaService) {}

  async get(q: LeaderboardQuery) {
    const limit = Math.min(Math.max(q.limit || 50, 1), 100);
    const page = Math.max(q.page || 1, 1);
    const key = JSON.stringify({ ...this.scope(q), limit, page });
    return this.cached(key, async () => {
      const { rows, total } = await this.scores(q, limit, (page - 1) * limit);
      return { ...this.scope(q), page, limit, total, data: await this.withUsers(rows) };
    });
  }

  /** One user's row in a scope; null if they have no XP there. */
  async rankOf(userId: string, q: LeaderboardQuery) {
    const [row] = await this.withUsers(await this.scoreFor(userId, q));
    return row ?? null;
  }

  private scope(q: LeaderboardQuery) {
    return {
      window: (q.window === '30d' ? '30d' : 'all') as LeaderboardWindow,
      project: q.project?.toLowerCase() || null,
      ecosystem: q.ecosystem?.toLowerCase() || null,
    };
  }

  private allTimeGlobal(q: LeaderboardQuery) {
    const s = this.scope(q);
    return s.window === 'all' && !s.project && !s.ecosystem;
  }

  private async scores(q: LeaderboardQuery, limit: number, offset: number): Promise<{ rows: ScoreRow[]; total: number }> {
    if (this.allTimeGlobal(q)) {
      const where = { points: { gt: 0 } };
      const [reps, total] = await Promise.all([
        this.prisma.reputation.findMany({
          where,
          orderBy: [{ points: 'desc' }, { updatedAt: 'asc' }],
          skip: offset,
          take: limit,
          select: { userId: true, points: true, contributions: true, projectsCount: true },
        }),
        this.prisma.reputation.count({ where }),
      ]);
      // Ties share a rank.
      const ranks = await Promise.all(
        [...new Set(reps.map((r) => r.points))].map(
          async (p) => [p, (await this.prisma.reputation.count({ where: { points: { gt: p } } })) + 1] as const,
        ),
      );
      const rankOf = new Map(ranks);
      return {
        total,
        rows: reps.map((r) => ({
          userId: r.userId,
          xp: r.points,
          contributions: r.contributions,
          projects: r.projectsCount,
          rank: rankOf.get(r.points)!,
        })),
      };
    }

    const ranked = this.rankedSql(q);
    const [rows, count] = await Promise.all([
      this.prisma.$queryRaw<ScoreRow[]>`${ranked} ORDER BY rank, "userId" LIMIT ${limit} OFFSET ${offset}`,
      this.prisma.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*) AS n FROM (${ranked}) t`,
    ]);
    return { rows: rows.map(num), total: Number(count[0]?.n ?? 0) };
  }

  private async scoreFor(userId: string, q: LeaderboardQuery): Promise<ScoreRow[]> {
    if (this.allTimeGlobal(q)) {
      const rep = await this.prisma.reputation.findUnique({ where: { userId } });
      if (!rep || rep.points <= 0) return [];
      const above = await this.prisma.reputation.count({ where: { points: { gt: rep.points } } });
      return [{ userId, xp: rep.points, contributions: rep.contributions, projects: rep.projectsCount, rank: above + 1 }];
    }
    const rows = await this.prisma.$queryRaw<ScoreRow[]>`SELECT * FROM (${this.rankedSql(q)}) t WHERE "userId" = ${userId}`;
    return rows.map(num);
  }

  /** Per-user XP in scope with RANK(). */
  private rankedSql(q: LeaderboardQuery): Prisma.Sql {
    const s = this.scope(q);
    const since = s.window === '30d' ? new Date(Date.now() - WINDOW_DAYS * 24 * 3_600_000) : null;

    const conds: Prisma.Sql[] = [Prisma.sql`c.status = 'VALID'`];
    if (since) conds.push(Prisma.sql`c."mergedAt" >= ${since}`);
    if (s.project) conds.push(Prisma.sql`o.slug = ${s.project}`);
    if (s.ecosystem) conds.push(Prisma.sql`${s.ecosystem} = ANY(o.ecosystems)`);

    const contributionScores = Prisma.sql`
      SELECT c."userId", SUM(c.xp) AS xp, COUNT(*) AS contributions, COUNT(DISTINCT r."organizationId") AS projects
      FROM contributions c
      JOIN repositories r ON r.id = c."repositoryId"
      JOIN organizations o ON o.id = r."organizationId"
      WHERE ${Prisma.join(conds, ' AND ')}
      GROUP BY c."userId"`;

    // Bounties aren't tied to a listed project's scope, so they only count on unfiltered boards.
    const bountyScores =
      !s.project && !s.ecosystem
        ? Prisma.sql`
          UNION ALL
          SELECT e."userId", SUM(e.amount), 0, 0 FROM xp_events e
          WHERE e.source = 'BOUNTY' ${since ? Prisma.sql`AND e."createdAt" >= ${since}` : Prisma.empty}
          GROUP BY e."userId"`
        : Prisma.empty;

    return Prisma.sql`
      SELECT "userId", xp, contributions, projects, RANK() OVER (ORDER BY xp DESC) AS rank
      FROM (
        SELECT "userId", SUM(xp) AS xp, SUM(contributions) AS contributions, MAX(projects) AS projects
        FROM (${contributionScores} ${bountyScores}) s
        GROUP BY "userId"
        HAVING SUM(xp) > 0
      ) totals`;
  }

  private async withUsers(rows: ScoreRow[]) {
    if (!rows.length) return [];
    const [users, reps] = await Promise.all([
      this.prisma.user.findMany({
        where: { id: { in: rows.map((r) => r.userId) } },
        select: { id: true, name: true, avatar: true, githubLogin: true, walletAddress: true },
      }),
      this.prisma.reputation.findMany({
        where: { userId: { in: rows.map((r) => r.userId) } },
        select: { userId: true, level: true },
      }),
    ]);
    const userById = new Map(users.map((u) => [u.id, u]));
    const levelById = new Map(reps.map((r) => [r.userId, r.level]));
    return rows
      .filter((r) => userById.has(r.userId))
      .map((r) => {
        const level = levelById.get(r.userId) ?? 1;
        return {
          rank: r.rank,
          user: userById.get(r.userId)!,
          xp: r.xp,
          contributions: r.contributions,
          projects: r.projects,
          level,
          tier: tierFor(level),
        };
      });
  }

  private async cached<T>(key: string, load: () => Promise<T>): Promise<T> {
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.value as T;
    const value = await load();
    this.cache.set(key, { at: Date.now(), value });
    if (this.cache.size > 500) this.cache.delete(this.cache.keys().next().value!);
    return value;
  }
}

/** Postgres returns SUM/COUNT/RANK as bigint or numeric. */
function num(r: any): ScoreRow {
  return {
    userId: r.userId,
    xp: Number(r.xp),
    contributions: Number(r.contributions),
    projects: Number(r.projects),
    rank: Number(r.rank),
  };
}
