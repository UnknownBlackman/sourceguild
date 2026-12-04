import { ContributionSource, Prisma, XpSource } from '@prisma/client';
import type { MergedPr } from '../github/github.service';
import { ContributionIngestService, TrackedRepo } from './contribution-ingest.service';

const AUTHOR = 1;
const USER = 'user-1';

function pr(over: Partial<MergedPr> = {}): MergedPr {
  return {
    githubPrId: 500,
    number: 9,
    url: 'https://github.com/acme/vault/pull/9',
    title: 'Add vault fees',
    mergedAt: new Date(Date.now() - 24 * 3_600_000),
    updatedAt: new Date(),
    additions: 8,
    deletions: 2,
    baseRef: 'main',
    mergeCommitSha: 'sha',
    authorId: AUTHOR,
    authorLogin: 'alice',
    authorIsBot: false,
    mergedById: 2,
    ...over,
  };
}

function repo(over: any = {}, org: any = {}): TrackedRepo {
  return {
    id: 'repo-1',
    fullName: 'acme/vault',
    tracked: true,
    isActive: true,
    defaultBranch: 'main',
    organization: { id: 'org-1', listed: true, tier: 2, soloMaintainer: false, ...org },
    ...over,
  } as TrackedRepo;
}

function setup(opts: { user?: any; existing?: any; sameDay?: number; historicalXp?: number; submissions?: any[] } = {}) {
  const prisma: any = {
    user: { findUnique: jest.fn().mockResolvedValue(opts.user === undefined ? { id: USER } : opts.user) },
    contribution: {
      findUnique: jest.fn().mockResolvedValue(opts.existing ?? null),
      count: jest.fn().mockResolvedValue(opts.sameDay ?? 0),
      aggregate: jest.fn().mockResolvedValue({ _sum: { xp: opts.historicalXp ?? null } }),
      create: jest.fn(({ data }) => Promise.resolve({ id: 'c-1', ...data })),
    },
    submission: { findMany: jest.fn().mockResolvedValue(opts.submissions ?? []) },
    xpEvent: { create: jest.fn() },
  };
  prisma.$transaction = jest.fn((fn: any) => fn(prisma));
  const xp: any = { refresh: jest.fn() };
  const values: Record<string, number> = { 'xp.historyYears': 2, 'xp.historicalCapPerRepo': 500 };
  const settings: any = { get: jest.fn((k: string) => Promise.resolve(values[k])) };
  return { service: new ContributionIngestService(prisma, xp, settings), prisma, xp };
}

describe('ContributionIngestService', () => {
  it('records a contribution, writes the XP event and refreshes the cache', async () => {
    const { service, prisma, xp } = setup();
    const result = await service.ingest(pr(), { repo: repo(), source: ContributionSource.WEBHOOK });

    expect(result).toEqual({ recorded: true, contributionId: 'c-1', xp: 20 });
    expect(prisma.contribution.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: USER,
        repositoryId: 'repo-1',
        githubPrId: BigInt(500),
        kind: 'CODE',
        xp: 20,
        source: 'WEBHOOK',
        bountyId: null,
      }),
    });
    expect(prisma.xpEvent.create).toHaveBeenCalledWith({
      data: { userId: USER, source: XpSource.CONTRIBUTION, amount: 20, contributionId: 'c-1' },
    });
    expect(xp.refresh).toHaveBeenCalledWith(USER, prisma);
  });

  it.each([
    ['repository not tracked', {}, repo({ tracked: false })],
    ['repository not tracked', {}, repo({}, { listed: false })],
    ['author is not a SourceGuild user', { user: null }, repo()],
    ['already recorded', { existing: { id: 'c-0' } }, repo()],
    ['daily limit for this repository', { sameDay: 5 }, repo()],
  ])('skips: %s', async (reason, opts, r) => {
    const { service, prisma } = setup(opts);
    expect(await service.ingest(pr(), { repo: r, source: ContributionSource.POLL })).toEqual({ recorded: false, reason, xp: 0 });
    expect(prisma.contribution.create).not.toHaveBeenCalled();
  });

  it('skips PRs older than the history window', async () => {
    const { service } = setup();
    const old = pr({ mergedAt: new Date(Date.now() - 3 * 365 * 24 * 3_600_000) });
    expect(await service.ingest(old, { repo: repo(), source: ContributionSource.ONBOARDING_CHECK })).toMatchObject({
      recorded: false,
      reason: 'older than the history window',
    });
  });

  it('applies verification rules (self-merge)', async () => {
    const { service } = setup();
    expect(await service.ingest(pr({ mergedById: AUTHOR }), { repo: repo(), source: ContributionSource.POLL })).toMatchObject({
      recorded: false,
      reason: 'self-merged',
    });
  });

  it('caps historical XP per repo but still records the contribution', async () => {
    const { service, prisma } = setup({ historicalXp: 490 });
    const r1 = await service.ingest(pr(), { repo: repo(), source: ContributionSource.REPO_LISTED_CHECK });
    expect(r1).toMatchObject({ recorded: true, xp: 10 });

    const capped = setup({ historicalXp: 500 });
    const r2 = await capped.service.ingest(pr(), { repo: repo(), source: ContributionSource.ONBOARDING_CHECK });
    expect(r2).toMatchObject({ recorded: true, xp: 0 });
    expect(capped.prisma.xpEvent.create).not.toHaveBeenCalled();
    expect(prisma.contribution.aggregate).toHaveBeenCalled();
  });

  it('does not cap live (webhook/poll) contributions', async () => {
    const { service, prisma } = setup({ historicalXp: 10_000 });
    expect(await service.ingest(pr(), { repo: repo(), source: ContributionSource.POLL })).toMatchObject({ xp: 20 });
    expect(prisma.contribution.aggregate).not.toHaveBeenCalled();
  });

  it('loads files lazily, only after the cheap checks pass', async () => {
    const loadFiles = jest.fn().mockResolvedValue([{ path: 'docs/intro.md', additions: 30, deletions: 0 }]);
    const notUser = setup({ user: null });
    await notUser.service.ingest(pr(), { repo: repo(), source: ContributionSource.WEBHOOK, loadFiles });
    expect(loadFiles).not.toHaveBeenCalled();

    const { service, prisma } = setup();
    const r = await service.ingest(pr(), { repo: repo(), source: ContributionSource.WEBHOOK, loadFiles });
    expect(loadFiles).toHaveBeenCalledTimes(1);
    expect(r.xp).toBe(12); // DOCS base 10 × size factor for 30 lines (≈1.24)
    expect(prisma.contribution.create.mock.calls[0][0].data.kind).toBe('DOCS');
  });

  it('links the bounty when the user submitted this PR for one', async () => {
    const { service, prisma } = setup({
      submissions: [
        { bountyId: 'b-other', prUrl: 'https://github.com/acme/vault/pull/90' },
        { bountyId: 'b-1', prUrl: 'https://github.com/acme/vault/pull/9/files' },
      ],
    });
    await service.ingest(pr(), { repo: repo(), source: ContributionSource.WEBHOOK });
    expect(prisma.contribution.create.mock.calls[0][0].data.bountyId).toBe('b-1');
  });

  it('treats a unique-constraint race as already recorded', async () => {
    const { service, prisma } = setup();
    prisma.contribution.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'x' }),
    );
    expect(await service.ingest(pr(), { repo: repo(), source: ContributionSource.POLL })).toMatchObject({
      recorded: false,
      reason: 'already recorded',
    });
  });
});
