import type { PrismaClient } from '@prisma/client';
import type { GitHubOwnerInfo, GitHubRepoInfo } from '../github/github.service';

export interface ProjectImportOptions {
  tier?: number;
  ecosystems?: string[];
  chains?: string[];
  onboardedById?: string | null;
  /** Only these repo ids start tracked (e.g. the repos a taxonomy lists). Default: active repos. */
  trackOnly?: Set<number>;
}

const ACTIVE_WITHIN_MS = 365 * 24 * 3_600_000;

export const normalizeTags = (tags: string[] = []) =>
  [...new Set(tags.map((t) => t.trim().toLowerCase()).filter(Boolean))].slice(0, 20);

/** New repos start tracked if they aren't forks/archived and were pushed to within a year. */
export function defaultTracked(repo: GitHubRepoInfo, now = Date.now()): boolean {
  return !repo.isFork && !repo.isArchived && !!repo.pushedAt && now - repo.pushedAt.getTime() < ACTIVE_WITHIN_MS;
}

/**
 * Creates or refreshes a project (Organization) and its repos from GitHub data. New projects
 * start unlisted, so they wait in the admin import queue. Existing admin choices (listed, tier,
 * tracked) are kept; ecosystems are merged. Used by the admin API and the seed script.
 */
export async function upsertProject(
  prisma: Pick<PrismaClient, 'organization' | 'repository'>,
  owner: GitHubOwnerInfo,
  repos: GitHubRepoInfo[],
  opts: ProjectImportOptions = {},
) {
  const slug = owner.login.toLowerCase();
  const existing = await prisma.organization.findUnique({ where: { slug } });
  const ecosystems = normalizeTags([...(existing?.ecosystems ?? []), ...(opts.ecosystems ?? [])]);
  const chains = normalizeTags([...(existing?.chains ?? []), ...(opts.chains ?? [])]);
  const meta = {
    githubOrg: owner.login,
    logo: owner.avatarUrl ?? undefined,
    description: owner.description ?? undefined,
    website: owner.website ?? undefined,
  };

  const org = existing
    ? await prisma.organization.update({ where: { id: existing.id }, data: { ...meta, ecosystems, chains } })
    : await prisma.organization.create({
        data: {
          ...meta,
          name: owner.name || owner.login,
          slug,
          ecosystems,
          chains,
          tier: opts.tier ?? 2,
          listed: false,
          onboardedById: opts.onboardedById ?? null,
        },
      });

  let created = 0;
  for (const repo of repos) {
    const data = {
      name: repo.name,
      fullName: repo.fullName,
      url: repo.url,
      description: repo.description,
      language: repo.language,
      stars: repo.stars,
      forks: repo.forks,
      defaultBranch: repo.defaultBranch,
    };
    const found = await prisma.repository.findUnique({ where: { githubId: repo.githubId }, select: { id: true } });
    if (found) {
      await prisma.repository.update({ where: { id: found.id }, data: { ...data, organizationId: org.id } });
    } else {
      const tracked = opts.trackOnly ? opts.trackOnly.has(repo.githubId) && !repo.isArchived : defaultTracked(repo);
      await prisma.repository.create({ data: { ...data, githubId: repo.githubId, organizationId: org.id, tracked } });
      created++;
    }
  }
  return { organization: org, created, isNew: !existing };
}
