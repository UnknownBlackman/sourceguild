import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { BountyStatus, ContributionStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { GitHubService } from '../github/github.service';
import { normalizeTags, upsertProject } from './project-upsert';
import { ImportProjectDto, UpdateProjectDto } from './dto/project.dto';

const MAX_BULK = 100;

@Injectable()
export class ProjectsService {
  constructor(
    private prisma: PrismaService,
    private github: GitHubService,
  ) {}

  // ───────────────────────── admin: import ─────────────────────────

  /** Adds a project from a GitHub org/user or a single repo. It starts unlisted unless `listed` is set. */
  async import(dto: ImportProjectDto, adminId: string) {
    const target = GitHubService.parseRepoTarget(dto.target);
    if (!target) throw new BadRequestException(`Not a GitHub org, user or repo: ${dto.target}`);

    const token = await this.github.readToken();
    const owner = await this.github.getOwner(target.owner, token);
    if (!owner) throw new NotFoundException(`GitHub account ${target.owner} not found`);

    let repos = owner.repos;
    let trackOnly: Set<number> | undefined;
    if (target.repo) {
      const repo = await this.github.getRepo(`${owner.login}/${target.repo}`, token);
      if (!repo) throw new NotFoundException(`Repository ${owner.login}/${target.repo} not found`);
      repos = [repo];
      trackOnly = new Set([repo.githubId]);
    }

    const { organization, created, isNew } = await upsertProject(this.prisma, owner, repos, {
      tier: dto.tier,
      ecosystems: dto.ecosystems,
      chains: dto.chains,
      onboardedById: adminId,
      trackOnly,
    });
    if (dto.listed) await this.update(organization.id, { listed: true });
    return { project: await this.adminGet(organization.id), reposAdded: created, isNew };
  }

  async bulkImport(lines: string[], opts: Omit<ImportProjectDto, 'target'>, adminId: string) {
    const targets = [...new Set(lines.map((l) => l.trim()).filter((l) => l && !l.startsWith('#')))];
    if (targets.length > MAX_BULK) throw new BadRequestException(`At most ${MAX_BULK} lines per import`);

    const results: { target: string; ok: boolean; project?: string; reposAdded?: number; error?: string }[] = [];
    for (const target of targets) {
      try {
        const r = await this.import({ ...opts, target }, adminId);
        results.push({ target, ok: true, project: r.project.slug, reposAdded: r.reposAdded });
      } catch (e: any) {
        results.push({ target, ok: false, error: e?.message ?? 'failed' });
      }
    }
    return { imported: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length, results };
  }

  /** Re-reads the account from GitHub: updates metadata and adds new repos (untracked choices kept). */
  async refresh(id: string, adminId: string) {
    const org = await this.prisma.organization.findUnique({ where: { id } });
    if (!org?.githubOrg) throw new NotFoundException('Project has no GitHub account');
    const owner = await this.github.getOwner(org.githubOrg, await this.github.readToken());
    if (!owner) throw new NotFoundException(`GitHub account ${org.githubOrg} not found`);
    const { created } = await upsertProject(this.prisma, owner, owner.repos, { onboardedById: adminId });
    return { project: await this.adminGet(id), reposAdded: created };
  }

  // ───────────────────────── admin: manage ─────────────────────────

  async adminList(params: { listed?: boolean; search?: string; page?: number; limit?: number }) {
    const take = Math.min(Math.max(params.limit ?? 50, 1), 200);
    const page = Math.max(params.page ?? 1, 1);
    const where: Prisma.OrganizationWhereInput = {};
    if (params.listed !== undefined) where.listed = params.listed;
    if (params.search?.trim()) {
      const q = params.search.trim();
      where.OR = [
        { name: { contains: q, mode: 'insensitive' } },
        { slug: { contains: q, mode: 'insensitive' } },
        { ecosystems: { has: q.toLowerCase() } },
      ];
    }
    const [orgs, total] = await Promise.all([
      this.prisma.organization.findMany({
        where,
        orderBy: [{ listed: 'desc' }, { updatedAt: 'desc' }],
        skip: (page - 1) * take,
        take,
        include: {
          repositories: {
            select: { id: true, tracked: true, stars: true, installationId: true, listedCheckAt: true, syncCursor: true, lastSyncError: true },
          },
        },
      }),
      this.prisma.organization.count({ where }),
    ]);
    const stats = await this.contributionStats(orgs.flatMap((o) => o.repositories.map((r) => r.id)));

    const data = orgs.map(({ repositories, ...org }) => {
      const tracked = repositories.filter((r) => r.tracked);
      const s = sumStats(stats, repositories.map((r) => r.id));
      return {
        ...org,
        repos: repositories.length,
        trackedRepos: tracked.length,
        stars: repositories.reduce((n, r) => n + r.stars, 0),
        appConnected: repositories.some((r) => r.installationId),
        pendingChecks: org.listed ? tracked.filter((r) => !r.listedCheckAt).length : 0,
        lastSyncedAt: maxDate(tracked.map((r) => r.syncCursor)),
        syncErrors: tracked.filter((r) => r.lastSyncError).length,
        contributions: s.contributions,
      };
    });
    return { data, total, page, limit: take };
  }

  async adminGet(id: string) {
    const org = await this.prisma.organization.findUnique({
      where: { id },
      include: { repositories: { orderBy: [{ tracked: 'desc' }, { stars: 'desc' }] } },
    });
    if (!org) throw new NotFoundException('Project not found');
    const stats = await this.contributionStats(org.repositories.map((r) => r.id));
    return {
      ...org,
      repositories: org.repositories.map((r) => ({ ...r, contributions: stats.get(r.id)?.contributions ?? 0 })),
    };
  }

  async update(id: string, dto: UpdateProjectDto) {
    const exists = await this.prisma.organization.findUnique({ where: { id }, select: { id: true } });
    if (!exists) throw new NotFoundException('Project not found');
    const { ecosystems, chains, ...rest } = dto;
    await this.prisma.organization.update({
      where: { id },
      data: {
        ...rest,
        ...(ecosystems ? { ecosystems: normalizeTags(ecosystems) } : {}),
        ...(chains ? { chains: normalizeTags(chains) } : {}),
      },
    });
    // Listing a project queues the one-time check of each tracked repo (ContributionSyncService).
    return this.adminGet(id);
  }

  async setRepoTracked(projectId: string, repoId: string, tracked: boolean) {
    const { count } = await this.prisma.repository.updateMany({
      where: { id: repoId, organizationId: projectId },
      data: { tracked },
    });
    if (!count) throw new NotFoundException('Repository not found in this project');
    return this.adminGet(projectId);
  }

  /** Clears sync errors so the worker retries this project's repos on its next pass. */
  async resync(id: string) {
    await this.prisma.repository.updateMany({ where: { organizationId: id }, data: { lastSyncError: null } });
    return this.adminGet(id);
  }

  // ───────────────────────── public ─────────────────────────

  async listPublic(params: { search?: string; ecosystem?: string; page?: number; limit?: number }) {
    const take = Math.min(Math.max(params.limit ?? 24, 1), 100);
    const page = Math.max(params.page ?? 1, 1);
    const where: Prisma.OrganizationWhereInput = { listed: true };
    if (params.ecosystem) where.ecosystems = { has: params.ecosystem.toLowerCase() };
    if (params.search?.trim()) {
      const q = params.search.trim();
      where.OR = [
        { name: { contains: q, mode: 'insensitive' } },
        { description: { contains: q, mode: 'insensitive' } },
      ];
    }
    const [orgs, total] = await Promise.all([
      this.prisma.organization.findMany({
        where,
        orderBy: [{ featured: 'desc' }, { tier: 'asc' }, { name: 'asc' }],
        skip: (page - 1) * take,
        take,
        select: {
          ...PUBLIC_PROJECT,
          repositories: { where: { tracked: true, isActive: true }, select: { id: true, stars: true, language: true } },
        },
      }),
      this.prisma.organization.count({ where }),
    ]);
    const stats = await this.contributionStats(orgs.flatMap((o) => o.repositories.map((r) => r.id)));
    const contributors = await this.contributorCounts(orgs.map((o) => o.id));

    const data = orgs.map(({ repositories, ...o }) => ({
      ...o,
      repos: repositories.length,
      stars: repositories.reduce((n, r) => n + r.stars, 0),
      languages: topLanguages(repositories.map((r) => r.language)),
      contributions: sumStats(stats, repositories.map((r) => r.id)).contributions,
      contributors: contributors.get(o.id) ?? 0,
    }));
    return { data, total, page, limit: take };
  }

  async getPublic(slug: string) {
    const org = await this.prisma.organization.findFirst({
      where: { slug: slug.toLowerCase(), listed: true },
      select: {
        ...PUBLIC_PROJECT,
        repositories: {
          where: { tracked: true, isActive: true },
          orderBy: { stars: 'desc' },
          select: { id: true, name: true, fullName: true, url: true, description: true, language: true, stars: true, forks: true },
        },
      },
    });
    if (!org) throw new NotFoundException('Project not found');
    const repoIds = org.repositories.map((r) => r.id);
    const valid = { repositoryId: { in: repoIds }, status: ContributionStatus.VALID };

    const [top, recent, openBounties, contributors, contributions] = await Promise.all([
      this.prisma.contribution.groupBy({
        by: ['userId'],
        where: valid,
        _sum: { xp: true },
        _count: { _all: true },
        orderBy: { _sum: { xp: 'desc' } },
        take: 10,
      }),
      this.prisma.contribution.findMany({
        where: valid,
        orderBy: { mergedAt: 'desc' },
        take: 20,
        select: {
          id: true, prUrl: true, prNumber: true, title: true, mergedAt: true, kind: true, xp: true, leafHash: true,
          repository: { select: { fullName: true } },
          user: { select: { id: true, name: true, githubLogin: true, avatar: true } },
        },
      }),
      this.prisma.bounty.count({ where: { repositoryId: { in: repoIds }, status: BountyStatus.OPEN } }),
      this.contributorCounts([org.id]),
      this.prisma.contribution.count({ where: valid }),
    ]);
    const users = await this.prisma.user.findMany({
      where: { id: { in: top.map((t) => t.userId) } },
      select: { id: true, name: true, githubLogin: true, avatar: true },
    });
    const byId = new Map(users.map((u) => [u.id, u]));

    return {
      ...org,
      contributors: contributors.get(org.id) ?? 0,
      contributions,
      openBounties,
      topContributors: top.map((t) => ({ user: byId.get(t.userId), xp: t._sum.xp ?? 0, contributions: t._count._all })),
      recentContributions: recent,
    };
  }

  /** Distinct ecosystems across listed projects, for filters. */
  async ecosystems() {
    const rows = await this.prisma.organization.findMany({ where: { listed: true }, select: { ecosystems: true } });
    const counts = new Map<string, number>();
    rows.flatMap((r) => r.ecosystems).forEach((e) => counts.set(e, (counts.get(e) ?? 0) + 1));
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([name, projects]) => ({ name, projects }));
  }

  // ───────────────────────── helpers ─────────────────────────

  private async contributionStats(repoIds: string[]) {
    if (!repoIds.length) return new Map<string, { contributions: number }>();
    const rows = await this.prisma.contribution.groupBy({
      by: ['repositoryId'],
      where: { repositoryId: { in: repoIds }, status: ContributionStatus.VALID },
      _count: { _all: true },
    });
    return new Map(rows.map((r) => [r.repositoryId, { contributions: r._count._all }]));
  }

  /** Distinct contributors per project. */
  private async contributorCounts(orgIds: string[]) {
    if (!orgIds.length) return new Map<string, number>();
    const rows = await this.prisma.$queryRaw<{ organizationId: string; n: bigint }[]>`
      SELECT r."organizationId", COUNT(DISTINCT c."userId") AS n
      FROM contributions c JOIN repositories r ON r.id = c."repositoryId"
      WHERE c.status = 'VALID' AND r."organizationId" IN (${Prisma.join(orgIds)})
      GROUP BY r."organizationId"`;
    return new Map(rows.map((r) => [r.organizationId, Number(r.n)]));
  }
}

const PUBLIC_PROJECT = {
  id: true,
  name: true,
  slug: true,
  description: true,
  website: true,
  logo: true,
  githubOrg: true,
  tier: true,
  ecosystems: true,
  chains: true,
  featured: true,
} satisfies Prisma.OrganizationSelect;

function sumStats(stats: Map<string, { contributions: number }>, ids: string[]) {
  return { contributions: ids.reduce((n, id) => n + (stats.get(id)?.contributions ?? 0), 0) };
}

function maxDate(dates: (Date | null)[]) {
  const ts = dates.filter((d): d is Date => !!d).map((d) => d.getTime());
  return ts.length ? new Date(Math.max(...ts)) : null;
}

function topLanguages(langs: (string | null)[]) {
  const counts = new Map<string, number>();
  langs.filter((l): l is string => !!l).forEach((l) => counts.set(l, (counts.get(l) ?? 0) + 1));
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([l]) => l);
}
