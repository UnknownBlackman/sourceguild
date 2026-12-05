import { BadRequestException, NotFoundException } from '@nestjs/common';
import { XpSource } from '@prisma/client';
import { XpService } from './xp.service';
import { badgesFor, bountyXp, levelFor, tierFor } from './xp.constants';

const USER = 'user-1';

/** In-memory stand-in for the tables XpService touches. */
function setup(opts: { events?: any[]; reputation?: any; contributions?: any[]; userExists?: boolean } = {}) {
  const events: any[] = [...(opts.events ?? [])];
  let reputation: any = opts.reputation ?? null;
  const contributions: any[] = opts.contributions ?? [];

  const prisma: any = {
    user: { findUnique: jest.fn().mockResolvedValue(opts.userExists === false ? null : { id: USER }) },
    xpEvent: {
      findUnique: jest.fn(({ where }) => Promise.resolve(events.find((e) => e.bountyId === where.bountyId) ?? null)),
      create: jest.fn(({ data }) => {
        events.push(data);
        return Promise.resolve(data);
      }),
      aggregate: jest.fn(() =>
        Promise.resolve({ _sum: { amount: events.length ? events.reduce((s, e) => s + e.amount, 0) : null } }),
      ),
    },
    reputation: {
      findUnique: jest.fn(() => Promise.resolve(reputation)),
      create: jest.fn(({ data }) => {
        reputation = { userId: data.userId, points: 0, level: 1, badges: [], completedBounties: 0, totalEarned: 0 };
        return Promise.resolve(reputation);
      }),
      update: jest.fn(({ data }) => {
        const { totalEarned, ...rest } = data;
        reputation = { ...reputation, ...rest };
        if (totalEarned?.increment !== undefined) reputation.totalEarned += totalEarned.increment;
        return Promise.resolve(reputation);
      }),
    },
    contribution: {
      count: jest.fn(() => Promise.resolve(contributions.length)),
      findMany: jest.fn(() => Promise.resolve(contributions)),
    },
  };
  prisma.$transaction = jest.fn((fn: any) => fn(prisma));

  return { service: new XpService(prisma), prisma, events, rep: () => reputation };
}

describe('xp constants', () => {
  it('maps XP to levels on the existing curve', () => {
    expect(levelFor(0)).toBe(1);
    expect(levelFor(99)).toBe(1);
    expect(levelFor(100)).toBe(2);
    expect(levelFor(2500)).toBe(7);
    expect(levelFor(1_000_000)).toBe(10);
  });

  it('maps levels to the five tier bands', () => {
    expect([1, 3, 4, 5, 6, 7, 8, 9, 10].map((l) => tierFor(l).tier)).toEqual([1, 1, 2, 2, 3, 3, 4, 4, 5]);
  });

  it('keeps the bounty XP formula: 100 + 10 per full $100', () => {
    expect(bountyXp(0)).toBe(100);
    expect(bountyXp(97.5)).toBe(100);
    expect(bountyXp(250)).toBe(120);
    expect(bountyXp(-5)).toBe(100);
  });

  it('adds badges at bounty thresholds without dropping held ones', () => {
    expect(badgesFor(1, [])).toEqual(['first_bounty']);
    expect(badgesFor(5, ['first_bounty'])).toEqual(['first_bounty', 'contributor']);
    expect(badgesFor(0, ['special'])).toEqual(['special']);
  });
});

describe('XpService.awardBountyCompletion', () => {
  it('writes a BOUNTY event and rebuilds the cache from the ledger', async () => {
    const { service, events, rep } = setup({
      events: [{ userId: USER, source: XpSource.MIGRATION, amount: 250 }],
      reputation: { userId: USER, points: 250, level: 2, badges: [], completedBounties: 0, totalEarned: 0 },
    });

    await service.awardBountyCompletion(USER, 'bounty-1', 350);

    expect(events).toContainEqual({ userId: USER, source: XpSource.BOUNTY, amount: 130, bountyId: 'bounty-1' });
    expect(rep()).toMatchObject({
      points: 380,
      level: 3,
      completedBounties: 1,
      totalEarned: 350,
      badges: ['first_bounty'],
    });
  });

  it('creates the reputation row for users who never had one', async () => {
    const { service, rep } = setup();
    await service.awardBountyCompletion(USER, 'bounty-1', 0);
    expect(rep()).toMatchObject({ points: 100, level: 2, completedBounties: 1 });
  });

  it('does nothing the second time for the same bounty', async () => {
    const { service, events, rep } = setup();
    await service.awardBountyCompletion(USER, 'bounty-1', 100);
    const result = await service.awardBountyCompletion(USER, 'bounty-1', 100);

    expect(result).toBeNull();
    expect(events).toHaveLength(1);
    expect(rep()).toMatchObject({ points: 110, completedBounties: 1 });
  });

  it('counts contributions and distinct projects in the cache', async () => {
    const { service, rep } = setup({
      contributions: [
        { repository: { organizationId: 'org-a' } },
        { repository: { organizationId: 'org-a' } },
        { repository: { organizationId: 'org-b' } },
      ],
    });
    await service.refresh(USER);
    expect(rep()).toMatchObject({ contributions: 3, projectsCount: 2, points: 0 });
  });
});

describe('XpService.adjust', () => {
  it('records a MANUAL event with the admin and reason', async () => {
    const { service, events, rep } = setup({ events: [{ userId: USER, source: XpSource.MIGRATION, amount: 500 }] });

    await service.adjust(USER, -200, 'Voided spam PRs', 'admin-1');

    expect(events).toContainEqual({
      userId: USER,
      source: XpSource.MANUAL,
      amount: -200,
      note: 'Voided spam PRs',
      createdById: 'admin-1',
    });
    expect(rep()).toMatchObject({ points: 300, level: 3 });
  });

  it('never shows negative XP', async () => {
    const { service, rep } = setup();
    await service.adjust(USER, -50, 'Correction', 'admin-1');
    expect(rep()).toMatchObject({ points: 0, level: 1 });
  });

  it('rejects zero or fractional amounts and unknown users', async () => {
    await expect(setup().service.adjust(USER, 0, 'nothing', 'a')).rejects.toThrow(BadRequestException);
    await expect(setup().service.adjust(USER, 1.5, 'fraction', 'a')).rejects.toThrow(BadRequestException);
    await expect(setup({ userExists: false }).service.adjust(USER, 10, 'who', 'a')).rejects.toThrow(
      NotFoundException,
    );
  });
});
