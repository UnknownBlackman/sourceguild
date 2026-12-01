import { BountyKind, BountyStatus } from '@prisma/client';
import { IssueBountyService } from './issue-bounty.service';

const config: any = { get: (k: string) => (k === 'FRONTEND_URL' ? 'https://app.example/' : undefined) };

function comment(body: string, over: any = {}) {
  return {
    action: 'created',
    repository: { id: 55 },
    issue: { id: 9001, number: 7, title: 'Add dark mode', body: 'Details…', html_url: 'https://github.com/acme/vault/issues/7', state: 'open', labels: [] },
    comment: { body, user: { id: 2002, login: 'maint', type: 'User' } },
    ...over,
  };
}

function setup({ user = { id: 'u1' } as any, permission = 'write', existing = null as any } = {}) {
  const prisma: any = {
    repository: { findUnique: jest.fn().mockResolvedValue({ id: 'repo-1', fullName: 'acme/vault', installationId: 777 }) },
    user: { findUnique: jest.fn().mockResolvedValue(user) },
    bounty: { findFirst: jest.fn().mockResolvedValue(existing), create: jest.fn().mockResolvedValue({ id: 'b-new' }) },
  };
  const github: any = {
    repoPermission: jest.fn().mockResolvedValue(permission),
    commentOnIssue: jest.fn(),
  };
  return { service: new IssueBountyService(config, prisma, github), prisma, github };
}

describe('IssueBountyService.onIssueComment', () => {
  it('creates a DRAFT bounty from /bounty and replies with a funding link', async () => {
    const { service, prisma, github } = setup();
    expect(await service.onIssueComment(comment('/bounty 250 USDT 21d'))).toBe('draft b-new');
    expect(prisma.bounty.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        status: BountyStatus.DRAFT, amount: 250, currency: 'USDT', durationDays: 21, creatorId: 'u1',
        githubIssueNumber: 7, githubIssueId: 9001, title: 'Add dark mode', kind: BountyKind.CODE,
      }),
    });
    expect(github.commentOnIssue).toHaveBeenCalledWith(777, 'acme/vault', 7, expect.stringContaining('https://app.example/?bounty=b-new'));
  });

  it('marks docs-labelled issues as DOCS bounties', async () => {
    const { service, prisma } = setup();
    const c = comment('/bounty 50');
    c.issue.labels = [{ name: 'Documentation' }] as any;
    await service.onIssueComment(c);
    expect(prisma.bounty.create).toHaveBeenCalledWith({ data: expect.objectContaining({ kind: BountyKind.DOCS }) });
  });

  it('requires write access', async () => {
    const { service, prisma, github } = setup({ permission: 'read' });
    expect(await service.onIssueComment(comment('/bounty 250'))).toContain('no write access');
    expect(prisma.bounty.create).not.toHaveBeenCalled();
    expect(github.commentOnIssue).toHaveBeenCalledWith(777, 'acme/vault', 7, expect.stringContaining('only maintainers'));
  });

  it('asks unlinked commenters to link their account', async () => {
    const { service, prisma, github } = setup({ user: null });
    expect(await service.onIssueComment(comment('/bounty 250'))).toContain('not linked');
    expect(prisma.bounty.create).not.toHaveBeenCalled();
    expect(github.commentOnIssue).toHaveBeenCalledWith(777, 'acme/vault', 7, expect.stringContaining('?view=profile'));
  });

  it('refuses a second bounty on the same issue', async () => {
    const { service, prisma } = setup({ existing: { id: 'b-old' } });
    expect(await service.onIssueComment(comment('/bounty 250'))).toContain('already has a bounty');
    expect(prisma.bounty.create).not.toHaveBeenCalled();
  });

  it('ignores PR comments, bots, edits and comments without a command', async () => {
    const { service, prisma, github } = setup();
    await service.onIssueComment(comment('/bounty 250', { issue: { ...comment('').issue, pull_request: {} } }));
    await service.onIssueComment(comment('/bounty 250', { comment: { body: '/bounty 250', user: { id: 1, login: 'b[bot]', type: 'Bot' } } }));
    await service.onIssueComment({ ...comment('/bounty 250'), action: 'edited' });
    await service.onIssueComment(comment('looks good to me'));
    expect(prisma.bounty.create).not.toHaveBeenCalled();
    expect(github.commentOnIssue).not.toHaveBeenCalled();
  });

  it('a failing GitHub comment does not break bounty creation', async () => {
    const { service, github } = setup();
    github.commentOnIssue.mockRejectedValueOnce(new Error('403'));
    expect(await service.onIssueComment(comment('/bounty 250'))).toBe('draft b-new');
  });
});
