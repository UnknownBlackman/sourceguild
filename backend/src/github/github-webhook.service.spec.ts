import { BountyStatus, SubmissionStatus } from '@prisma/client';
import { GitHubWebhookService } from './github-webhook.service';

const AUTHOR = 1001;
const MAINTAINER = 2002;

function mergedPr(over: any = {}) {
  return {
    action: 'closed',
    repository: { id: 55, full_name: 'Acme/Vault', default_branch: 'main' },
    pull_request: {
      number: 42,
      merged: true,
      merged_at: '2026-12-01T10:00:00Z',
      merge_commit_sha: 'abc123',
      base: { ref: 'main' },
      user: { id: AUTHOR },
      merged_by: { id: MAINTAINER },
      ...over,
    },
  };
}

function submission(over: any = {}) {
  return {
    id: 'sub-1',
    userId: 'contributor',
    walletAddress: '0xc0',
    status: SubmissionStatus.PENDING,
    prUrl: 'https://github.com/acme/vault/pull/42',
    user: { githubId: AUTHOR },
    bounty: {
      id: 'b1', title: 'Fix', creatorId: 'creator', status: BountyStatus.OPEN,
      amount: 100, escrowId: '0xescrow', autoRelease: true,
    },
    ...over,
  };
}

function setup(subs: any[], repo: any = { id: 'repo-1', tracked: true, isActive: true, organization: { listed: false } }) {
  const prisma: any = {
    repository: { findUnique: jest.fn().mockResolvedValue(repo) },
    submission: {
      findMany: jest.fn().mockResolvedValue(subs),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
  };
  const notifications: any = { create: jest.fn() };
  const submissions: any = { approveUnpaid: jest.fn() };
  const autoRelease: any = { queue: jest.fn() };
  const issueBounties: any = { onIssueComment: jest.fn() };
  const ingest: any = { ingest: jest.fn().mockResolvedValue({ recorded: true, contributionId: 'c1', xp: 25 }) };
  const github: any = { prFiles: jest.fn(), readToken: jest.fn() };
  return {
    service: new GitHubWebhookService(prisma, notifications, submissions, autoRelease, issueBounties, ingest, github),
    prisma, notifications, submissions, autoRelease, ingest,
  };
}

describe('GitHubWebhookService pull_request', () => {
  it('records the merge and queues the payout', async () => {
    const { service, prisma, autoRelease } = setup([submission()]);
    const result = await service.handle('pull_request', mergedPr());
    expect(result).toContain('payout queued');
    expect(prisma.submission.updateMany).toHaveBeenCalledWith({
      where: { id: 'sub-1', mergedAt: null },
      data: { mergedAt: new Date('2026-12-01T10:00:00Z'), mergeCommitSha: 'abc123' },
    });
    expect(autoRelease.queue).toHaveBeenCalledWith('sub-1');
  });

  it('ignores PRs that were closed without merging', async () => {
    const { service, autoRelease } = setup([submission()]);
    await service.handle('pull_request', { ...mergedPr({ merged: false }) });
    expect(autoRelease.queue).not.toHaveBeenCalled();
  });

  it('ignores merges into a non-default branch', async () => {
    const { service, autoRelease } = setup([submission()]);
    expect(await service.handle('pull_request', mergedPr({ base: { ref: 'dev' } }))).toContain('default branch');
    expect(autoRelease.queue).not.toHaveBeenCalled();
  });

  it('does not pay when the PR author is not the submitter', async () => {
    const { service, autoRelease, notifications } = setup([submission({ user: { githubId: 9999 } })]);
    expect(await service.handle('pull_request', mergedPr())).toContain('author mismatch');
    expect(autoRelease.queue).not.toHaveBeenCalled();
    expect(notifications.create).toHaveBeenCalledWith(expect.objectContaining({ userId: 'creator' }));
  });

  it('does not pay when the submitter never linked GitHub', async () => {
    const { service, autoRelease } = setup([submission({ user: { githubId: null } })]);
    expect(await service.handle('pull_request', mergedPr())).toContain('author mismatch');
    expect(autoRelease.queue).not.toHaveBeenCalled();
  });

  it('does not pay for a self-merged PR', async () => {
    const { service, autoRelease } = setup([submission()]);
    expect(await service.handle('pull_request', mergedPr({ merged_by: { id: AUTHOR } }))).toContain('self-merged');
    expect(autoRelease.queue).not.toHaveBeenCalled();
  });

  it('only matches the exact PR, not one sharing a number prefix', async () => {
    const { service, autoRelease } = setup([submission({ prUrl: 'https://github.com/acme/vault/pull/421' })]);
    expect(await service.handle('pull_request', mergedPr())).toContain('no submission');
    expect(autoRelease.queue).not.toHaveBeenCalled();
  });

  it('only matches PRs in the same repo', async () => {
    const { service, autoRelease } = setup([submission({ prUrl: 'https://github.com/other/vault/pull/42' })]);
    expect(await service.handle('pull_request', mergedPr())).toContain('no submission');
    expect(autoRelease.queue).not.toHaveBeenCalled();
  });

  it('is idempotent on webhook redelivery', async () => {
    const { service, prisma, autoRelease } = setup([submission()]);
    prisma.submission.updateMany.mockResolvedValueOnce({ count: 0 });
    expect(await service.handle('pull_request', mergedPr())).toContain('already recorded');
    expect(autoRelease.queue).not.toHaveBeenCalled();
  });

  it('approves directly when the bounty has no reward', async () => {
    const sub = submission();
    sub.bounty.amount = 0;
    const { service, submissions, autoRelease } = setup([sub]);
    await service.handle('pull_request', mergedPr());
    expect(submissions.approveUnpaid).toHaveBeenCalledWith('sub-1', sub.bounty);
    expect(autoRelease.queue).not.toHaveBeenCalled();
  });

  it('asks the creator to pay when auto-release is off', async () => {
    const sub = submission();
    sub.bounty.autoRelease = false;
    const { service, autoRelease, notifications } = setup([sub]);
    expect(await service.handle('pull_request', mergedPr())).toContain('manual release');
    expect(autoRelease.queue).not.toHaveBeenCalled();
    expect(notifications.create).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'creator', title: 'PR Merged — Release Payment' }),
    );
  });

  it('keeps the merge recorded when queueing fails (timer retries)', async () => {
    const { service, autoRelease } = setup([submission()]);
    autoRelease.queue.mockRejectedValueOnce(new Error('rpc down'));
    expect(await service.handle('pull_request', mergedPr())).toContain('will retry');
  });
});

describe('GitHubWebhookService contributions', () => {
  const listedRepo = { id: 'repo-1', tracked: true, isActive: true, fullName: 'Acme/Vault', organization: { listed: true } };

  it('records a contribution for merged PRs on listed projects', async () => {
    const { service, ingest } = setup([], listedRepo);
    const result = await service.handle(
      'pull_request',
      mergedPr({ id: 777, html_url: 'https://github.com/Acme/Vault/pull/42', title: 'Fix', additions: 10, deletions: 2 }),
    );
    expect(result).toContain('+25 XP');
    expect(ingest.ingest).toHaveBeenCalledWith(
      expect.objectContaining({ githubPrId: 777, number: 42, authorId: AUTHOR, mergedById: MAINTAINER, baseRef: 'main' }),
      expect.objectContaining({ repo: listedRepo, source: 'WEBHOOK', defaultBranch: 'main' }),
    );
  });

  it('skips repos whose project is not listed', async () => {
    const { service, ingest } = setup([]);
    expect(await service.handle('pull_request', mergedPr())).toContain('repo not tracked');
    expect(ingest.ingest).not.toHaveBeenCalled();
  });

  it('still runs the bounty flow when recording the contribution fails', async () => {
    const { service, ingest, autoRelease } = setup([submission()], listedRepo);
    ingest.ingest.mockRejectedValue(new Error('db down'));
    const result = await service.handle('pull_request', mergedPr());
    expect(result).toContain('contribution: error');
    expect(autoRelease.queue).toHaveBeenCalledWith('sub-1');
  });
});
