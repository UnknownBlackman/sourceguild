import { BountyStatus, DisputeStatus } from '@prisma/client';
import { EscrowEventHandler } from './escrow-event.handler';
import { BlockchainService, EscrowEvent } from '../blockchain/blockchain.service';

const BOUNTY_UUID = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';
const REF = BlockchainService.bountyRef(BOUNTY_UUID);
const COMPANY = '0x00000000000000000000000000000000000000c0';
const USDC = '0x00000000000000000000000000000000000000aa';
const ID = BlockchainService.escrowId(COMPANY, BOUNTY_UUID);
const TX = ('0x' + '11'.repeat(32)) as `0x${string}`;

function ev<E extends EscrowEvent['eventName']>(eventName: E, args: any): EscrowEvent {
  return { eventName, args, blockNumber: 1n, logIndex: 0, txHash: TX } as EscrowEvent;
}

function setup(bounty: any) {
  const prisma: any = {
    bounty: {
      findUnique: jest.fn().mockResolvedValue(bounty),
      update: jest.fn(),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    dispute: { updateMany: jest.fn(), findMany: jest.fn().mockResolvedValue([]) },
  };
  prisma.$transaction = jest.fn((ops: any) => Promise.all(ops));
  const blockchain: any = { tokenAddress: jest.fn().mockReturnValue(USDC) };
  const submissions: any = { recordRelease: jest.fn(), recordRefund: jest.fn() };
  const notifications: any = { create: jest.fn() };
  const issueBounties: any = { announceFunded: jest.fn(), announcePaid: jest.fn() };
  return {
    handler: new EscrowEventHandler(prisma, blockchain, submissions, notifications, issueBounties),
    prisma,
    submissions,
    notifications,
    issueBounties,
  };
}

const baseBounty = {
  id: BOUNTY_UUID,
  title: 'Fix it',
  creatorId: 'creator',
  status: BountyStatus.OPEN,
  amount: 100,
  currency: 'USDC',
  escrowId: null,
  escrowTxHash: null,
  creator: { walletAddress: COMPANY },
};

const locked = (over: any = {}) =>
  ev('FundsLocked', {
    id: ID, ref: REF, company: COMPANY, token: USDC, amount: 100_000_000n, expiresAt: 1_900_000_000n, ...over,
  });

describe('EscrowEventHandler', () => {
  describe('FundsLocked', () => {
    it("links the creator's lock to the bounty and announces it once", async () => {
      const { handler, prisma, issueBounties } = setup(baseBounty);
      await handler.handle(locked());
      expect(prisma.bounty.updateMany).toHaveBeenCalledWith({
        where: { id: BOUNTY_UUID, escrowId: null },
        data: { escrowId: ID, escrowTxHash: TX, expiresAt: new Date(1_900_000_000_000), autoRelease: undefined },
      });
      expect(issueBounties.announceFunded).toHaveBeenCalledTimes(1);
    });

    it('publishes a DRAFT bounty when it is funded', async () => {
      const { handler, prisma } = setup({ ...baseBounty, status: BountyStatus.DRAFT });
      await handler.handle(locked({ autoRelease: true }));
      expect(prisma.bounty.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ status: BountyStatus.OPEN, autoRelease: true }) }),
      );
    });

    it('does not re-announce when the funding was already linked', async () => {
      const { handler, prisma, issueBounties } = setup({ ...baseBounty, escrowId: ID });
      prisma.bounty.updateMany.mockResolvedValueOnce({ count: 0 });
      await handler.handle(locked());
      expect(issueBounties.announceFunded).not.toHaveBeenCalled();
    });

    it('ignores a lock by someone other than the creator', async () => {
      const { handler, prisma } = setup(baseBounty);
      await handler.handle(locked({ company: '0x00000000000000000000000000000000000000ee' }));
      expect(prisma.bounty.updateMany).not.toHaveBeenCalled();
    });

    it('ignores the wrong token or too little money', async () => {
      const { handler, prisma } = setup(baseBounty);
      await handler.handle(locked({ token: '0x00000000000000000000000000000000000000bb' }));
      await handler.handle(locked({ amount: 99_999_999n }));
      expect(prisma.bounty.updateMany).not.toHaveBeenCalled();
    });

    it('ignores refs that are not bounty ids', async () => {
      const { handler, prisma } = setup(baseBounty);
      await handler.handle(locked({ ref: '0x' + 'ff'.repeat(32) }));
      expect(prisma.bounty.findUnique).not.toHaveBeenCalled();
    });
  });

  it('FundsReleased records the payout and announces it on the issue once', async () => {
    const funded = { ...baseBounty, escrowId: ID };
    const { handler, prisma, submissions, issueBounties } = setup(funded);
    prisma.bounty.findUnique
      .mockResolvedValueOnce(funded)
      .mockResolvedValueOnce({ ...funded, status: BountyStatus.COMPLETED });
    await handler.handle(ev('FundsReleased', { id: ID, contributor: COMPANY, payout: 97n, fee: 3n }));
    expect(submissions.recordRelease).toHaveBeenCalledWith(funded, COMPANY, { payout: 97n, fee: 3n, txHash: TX });
    expect(issueBounties.announcePaid).toHaveBeenCalledTimes(1);

    // Replay: bounty already COMPLETED before the event → no second comment.
    prisma.bounty.findUnique.mockResolvedValue({ ...funded, status: BountyStatus.COMPLETED });
    await handler.handle(ev('FundsReleased', { id: ID, contributor: COMPANY, payout: 97n, fee: 3n }));
    expect(issueBounties.announcePaid).toHaveBeenCalledTimes(1);
  });

  it('FundsRefunded closes the bounty', async () => {
    const funded = { ...baseBounty, escrowId: ID };
    const { handler, submissions } = setup(funded);
    await handler.handle(ev('FundsRefunded', { id: ID, company: COMPANY, amount: 100n }));
    expect(submissions.recordRefund).toHaveBeenCalledWith(funded, expect.any(String));
  });

  it('ignores events for escrows it does not know', async () => {
    const { handler, submissions } = setup(null);
    await handler.handle(ev('FundsRefunded', { id: ID, company: COMPANY, amount: 100n }));
    expect(submissions.recordRefund).not.toHaveBeenCalled();
  });

  it('BountyExtended reopens an expired bounty', async () => {
    const { handler, prisma } = setup({ ...baseBounty, escrowId: ID, status: BountyStatus.EXPIRED });
    const future = BigInt(Math.floor(Date.now() / 1000) + 86_400);
    await handler.handle(ev('BountyExtended', { id: ID, newExpiresAt: future }));
    expect(prisma.bounty.update).toHaveBeenCalledWith({
      where: { id: BOUNTY_UUID },
      data: { expiresAt: new Date(Number(future) * 1000), status: BountyStatus.OPEN },
    });
  });

  it('DisputeOpened marks requested disputes open', async () => {
    const { handler, prisma } = setup({ ...baseBounty, escrowId: ID });
    await handler.handle(ev('DisputeOpened', { id: ID }));
    expect(prisma.dispute.updateMany).toHaveBeenCalledWith({
      where: { bountyId: BOUNTY_UUID, status: DisputeStatus.REQUESTED },
      data: { status: DisputeStatus.OPEN },
    });
  });

  it('DisputeResolved pays the contributor or refunds the company', async () => {
    const funded = { ...baseBounty, escrowId: ID };
    const { handler, submissions } = setup(funded);
    await handler.handle(
      ev('DisputeResolved', { id: ID, contributor: COMPANY, contributorPayout: 50n, companyRefund: 48n, fee: 2n }),
    );
    expect(submissions.recordRelease).toHaveBeenCalledWith(funded, COMPANY, { payout: 50n, fee: 2n, txHash: TX });

    await handler.handle(
      ev('DisputeResolved', { id: ID, contributor: '0x' + '00'.repeat(20), contributorPayout: 0n, companyRefund: 100n, fee: 0n }),
    );
    expect(submissions.recordRefund).toHaveBeenCalled();
  });
});
