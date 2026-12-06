import { BadRequestException, NotFoundException } from '@nestjs/common';
import { AdminUsersService } from './admin-users.service';

function setup(user: any = { githubId: 11, onboardingCheckStatus: 'DONE' }, valid: string[] = []) {
  const prisma: any = {
    user: {
      findUnique: jest.fn().mockResolvedValue(user),
      update: jest.fn(({ data }) => Promise.resolve({ id: 'u1', ...data })),
    },
    contribution: { findMany: jest.fn().mockResolvedValue(valid.map((id) => ({ id }))) },
  };
  const contributions: any = { void: jest.fn().mockResolvedValue({}) };
  return { service: new AdminUsersService(prisma, contributions), prisma, contributions };
}

describe('AdminUsersService', () => {
  it('re-queues the history check', async () => {
    const { service, prisma } = setup();
    expect(await service.recheck('u1')).toMatchObject({ onboardingCheckStatus: 'PENDING' });
    expect(prisma.user.update).toHaveBeenCalledWith(expect.objectContaining({ data: { onboardingCheckStatus: 'PENDING' } }));
  });

  it("won't re-check users without GitHub, unknown users, or a running check", async () => {
    await expect(setup({ githubId: null }).service.recheck('u1')).rejects.toThrow(BadRequestException);
    await expect(setup(null).service.recheck('u1')).rejects.toThrow(NotFoundException);
    await expect(setup({ githubId: 11, onboardingCheckStatus: 'RUNNING' }).service.recheck('u1')).rejects.toThrow(BadRequestException);
  });

  it('voids every valid contribution through the ledger', async () => {
    const { service, contributions } = setup(undefined, ['c1', 'c2', 'c3']);
    expect(await service.voidAll('u1', 'farming account', 'admin-1')).toEqual({ voided: 3 });
    expect(contributions.void).toHaveBeenCalledTimes(3);
    expect(contributions.void).toHaveBeenCalledWith('c2', 'farming account', 'admin-1');
  });
});
