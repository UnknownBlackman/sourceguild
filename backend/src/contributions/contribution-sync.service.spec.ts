import { ContributionSource, OnboardingCheckStatus } from '@prisma/client';
import type { MergedPr } from '../github/github.service';
import { ContributionSyncService } from './contribution-sync.service';

const day = 24 * 3_600_000;

function pr(over: Partial<MergedPr> = {}): MergedPr {
  return {
    githubPrId: 1,
    number: 1,
    url: 'u',
    title: 't',
    mergedAt: new Date(Date.now() - day),
    updatedAt: new Date(Date.now() - day),
    additions: 10,
    deletions: 0,
    baseRef: 'main',
    mergeCommitSha: 's',
    authorId: 11,
    authorLogin: 'alice',
    authorIsBot: false,
    mergedById: 22,
    ...over,
  };
}

const repo = {
  id: 'repo-1',
  githubId: 900,
  fullName: 'Acme/vault',
  installationId: null,
  defaultBranch: 'main',
  listedCheckAt: null,
  syncCursor: null,
  organization: { listed: true },
};

function setup(over: { github?: any; prisma?: any } = {}) {
  const prisma: any = {
    user: {
      findMany: jest.fn().mockResolvedValue([{ id: 'user-1', githubId: 11 }]),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      update: jest.fn(),
      findUniqueOrThrow: jest.fn().mockResolvedValue({ id: 'user-1', githubId: 11, githubLogin: 'alice' }),
    },
    repository: {
      findMany: jest.fn().mockResolvedValue([repo]),
      update: jest.fn().mockResolvedValue({}),
    },
    ...over.prisma,
  };
  const github: any = {
    hasServerToken: true,
    readToken: jest.fn().mockResolvedValue('tok'),
    mergedPrsPage: jest.fn(),
    searchPrsPage: jest.fn(),
    ...over.github,
  };
  const ingest: any = { ingest: jest.fn().mockResolvedValue({ recorded: true, xp: 20 }) };
  const settings: any = { get: jest.fn().mockResolvedValue(2) };
  const config: any = { get: jest.fn() };
  return { service: new ContributionSyncService(config, prisma, settings, github, ingest), prisma, github, ingest };
}

describe('ContributionSyncService.chunkQueries', () => {
  it('packs qualifiers under the length limit', () => {
    const base = 'is:pr is:merged author:alice merged:>=2024-12-04';
    const owners = Array.from({ length: 30 }, (_, i) => `user:owner-number-${i}`);
    const queries = ContributionSyncService.chunkQueries(base, owners);
    expect(queries.length).toBeGreaterThan(1);
    for (const q of queries) {
      expect(q.length).toBeLessThanOrEqual(256);
      expect(q.startsWith(base)).toBe(true);
    }
    expect(queries.join(' ').match(/user:/g)).toHaveLength(30);
  });

  it('returns nothing when there are no qualifiers', () => {
    expect(ContributionSyncService.chunkQueries('base', [])).toEqual([]);
  });
});

describe('ContributionSyncService.repoListedCheck', () => {
  it('ingests PRs by linked users until the history window, then marks the repo checked', async () => {
    const old = pr({ githubPrId: 3, updatedAt: new Date(Date.now() - 3 * 365 * day), mergedAt: new Date(Date.now() - 3 * 365 * day) });
    const { service, github, ingest, prisma } = setup({
      github: {
        mergedPrsPage: jest
          .fn()
          .mockResolvedValueOnce({ defaultBranch: 'main', prs: [pr({ githubPrId: 1 }), pr({ githubPrId: 2, authorId: 99 })], next: 'c1' })
          .mockResolvedValueOnce({ defaultBranch: 'main', prs: [old, pr({ githubPrId: 4 })], next: 'c2' }),
      },
    });

    await service.repoListedCheck(repo as any);

    expect(github.mergedPrsPage).toHaveBeenCalledTimes(2); // stopped at the old PR
    expect(ingest.ingest).toHaveBeenCalledTimes(1); // author 99 isn't a SourceGuild user
    expect(ingest.ingest).toHaveBeenCalledWith(
      expect.objectContaining({ githubPrId: 1 }),
      expect.objectContaining({ source: ContributionSource.REPO_LISTED_CHECK, userId: 'user-1', defaultBranch: 'main' }),
    );
    expect(prisma.repository.update).toHaveBeenCalledWith({
      where: { id: 'repo-1' },
      data: expect.objectContaining({ listedCheckAt: expect.any(Date), syncCursor: expect.any(Date), lastSyncError: null }),
    });
  });

  it('records the error and leaves the repo unchecked when GitHub fails', async () => {
    const { service, prisma } = setup({ github: { mergedPrsPage: jest.fn().mockRejectedValue(new Error('rate limited')) } });
    await service.repoListedCheck(repo as any);
    expect(prisma.repository.update).toHaveBeenCalledWith({ where: { id: 'repo-1' }, data: { lastSyncError: 'rate limited' } });
  });
});

describe('ContributionSyncService rate limits', () => {
  it('skips the whole tick while the GitHub budget is paused', async () => {
    const { service, prisma } = setup({ github: { serverTokenPausedUntil: new Date(Date.now() + 60_000) } });
    await service.tick();
    expect(prisma.user.findMany).not.toHaveBeenCalled();
    expect(prisma.repository.findMany).not.toHaveBeenCalled();
  });

  it('puts a rate-limited onboarding check back in the queue without counting a failure', async () => {
    const { GitHubRateLimitError } = jest.requireActual('../github/github.service');
    const limited = new GitHubRateLimitError(new Date(Date.now() + 600_000));
    const { service, prisma } = setup({ github: { searchPrsPage: jest.fn().mockRejectedValue(limited) } });
    for (let i = 0; i < 6; i++) {
      prisma.user.updateMany.mockResolvedValue({ count: 1 });
      await service.onboardingCheck('user-1');
    }
    // Never FAILED, however many times it was rate-limited.
    const statuses = prisma.user.update.mock.calls.map((c: any) => c[0].data.onboardingCheckStatus);
    expect(statuses.every((s: string) => s === 'PENDING')).toBe(true);
  });
});

describe('ContributionSyncService.onboardingCheck', () => {
  it('searches the tracked owners and only ingests PRs whose author id matches', async () => {
    const { service, github, ingest, prisma } = setup({
      github: {
        searchPrsPage: jest.fn().mockResolvedValue({
          prs: [
            pr({ githubPrId: 1, repo: { githubId: 900, fullName: 'Acme/vault', defaultBranch: 'main' } }),
            pr({ githubPrId: 2, authorId: 12, repo: { githubId: 900, fullName: 'Acme/vault', defaultBranch: 'main' } }),
            pr({ githubPrId: 3, repo: { githubId: 777, fullName: 'Other/x', defaultBranch: 'main' } }),
          ],
          next: null,
        }),
      },
    });

    const result = await service.onboardingCheck('user-1');

    expect(result).toEqual({ recorded: 1, xp: 20 });
    expect(github.searchPrsPage.mock.calls[0][0]).toMatch(/^is:pr is:merged author:alice merged:>=\d{4}-\d{2}-\d{2} user:acme$/);
    expect(ingest.ingest).toHaveBeenCalledTimes(1);
    expect(ingest.ingest.mock.calls[0][1]).toMatchObject({ source: ContributionSource.ONBOARDING_CHECK, userId: 'user-1' });
    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      data: { onboardingCheckStatus: OnboardingCheckStatus.DONE, onboardingCheckAt: expect.any(Date) },
    });
  });

  it('does nothing if another run already claimed the user', async () => {
    const { service, prisma, github } = setup();
    prisma.user.updateMany.mockResolvedValue({ count: 0 });
    expect(await service.onboardingCheck('user-1')).toBeNull();
    expect(github.searchPrsPage).not.toHaveBeenCalled();
  });

  it('puts the user back in the queue after a failure', async () => {
    const { service, prisma } = setup({ github: { searchPrsPage: jest.fn().mockRejectedValue(new Error('boom')) } });
    expect(await service.onboardingCheck('user-1')).toBeNull();
    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      data: { onboardingCheckStatus: OnboardingCheckStatus.PENDING },
    });
  });
});
