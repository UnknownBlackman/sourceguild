import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { BountyStatus, SubmissionStatus } from '@prisma/client';
import { SubmissionsService } from './submissions.service';
import { EscrowStatus } from '../blockchain/blockchain.service';

const CREATOR = 'creator-id';
const CONTRIBUTOR = 'contributor-id';
const WALLET = '0x00000000000000000000000000000000000000c0';
const TX = '0x' + 'ab'.repeat(32);

function makeSubmission(overrides: { amount?: number; escrowId?: string | null } = {}) {
  return {
    id: 'sub-1',
    userId: CONTRIBUTOR,
    walletAddress: WALLET,
    status: SubmissionStatus.PENDING,
    bounty: {
      id: 'bounty-1',
      title: 'Fix it',
      creatorId: CREATOR,
      status: BountyStatus.OPEN,
      amount: overrides.amount ?? 100,
      currency: 'USDC',
      escrowId: overrides.escrowId === undefined ? '0xescrow' : overrides.escrowId,
    },
  };
}

function setup(submission = makeSubmission(), escrow: any = null) {
  const prisma: any = {
    submission: {
      findUnique: jest.fn().mockResolvedValue(submission),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      update: jest.fn().mockResolvedValue({ ...submission, status: SubmissionStatus.REJECTED }),
      findUniqueOrThrow: jest.fn().mockResolvedValue({ ...submission, status: SubmissionStatus.APPROVED }),
    },
    bounty: { update: jest.fn() },
    payment: { upsert: jest.fn() },
    dispute: { updateMany: jest.fn() },
  };
  prisma.$transaction = jest.fn((fn: any) => fn(prisma));

  const reputation: any = { addPointsForCompletion: jest.fn() };
  const notifications: any = { create: jest.fn() };
  const blockchain: any = { getEscrow: jest.fn().mockResolvedValue(escrow) };

  const service = new SubmissionsService(prisma, reputation, notifications, blockchain);
  return { service, prisma, reputation, blockchain };
}

// 100 USDC escrow with a 2.5% fee
const released = { status: EscrowStatus.Released, contributor: WALLET, amount: 100_000_000n, feeBps: 250 };

describe('SubmissionsService.approve', () => {
  it('rejects anyone but the bounty creator', async () => {
    const { service, prisma } = setup(makeSubmission(), released);
    await expect(service.approve('sub-1', CONTRIBUTOR, TX)).rejects.toThrow(ForbiddenException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('requires a release tx for a funded bounty', async () => {
    const { service } = setup(makeSubmission(), released);
    await expect(service.approve('sub-1', CREATOR)).rejects.toThrow(BadRequestException);
  });

  it('refuses a paid bounty that was never funded', async () => {
    const { service } = setup(makeSubmission({ escrowId: null }), released);
    await expect(service.approve('sub-1', CREATOR, TX)).rejects.toThrow(/never funded/);
  });

  it('refuses when the escrow is still locked on-chain', async () => {
    const { service, prisma } = setup(makeSubmission(), { status: EscrowStatus.Locked, contributor: WALLET });
    await expect(service.approve('sub-1', CREATOR, TX)).rejects.toThrow(/not been released/);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('refuses when funds went to a different wallet', async () => {
    const other = '0x00000000000000000000000000000000000000ff';
    const { service } = setup(makeSubmission(), { status: EscrowStatus.Released, contributor: other });
    await expect(service.approve('sub-1', CREATOR, TX)).rejects.toThrow(/not been released/);
  });

  it('approves, completes the bounty, and records the net payout and fee', async () => {
    const { service, prisma, reputation } = setup(makeSubmission(), {
      ...released,
      contributor: WALLET.toUpperCase().replace('0X', '0x'),
    });
    await service.approve('sub-1', CREATOR, TX);

    expect(prisma.bounty.update).toHaveBeenCalledWith({
      where: { id: 'bounty-1' },
      data: { status: BountyStatus.COMPLETED, disputedAt: null },
    });
    expect(prisma.payment.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          status: 'COMPLETED', txHash: TX, recipientWallet: WALLET, amount: '97.5', fee: '2.5',
        }),
      }),
    );
    expect(reputation.addPointsForCompletion).toHaveBeenCalledWith(CONTRIBUTOR, 97.5, prisma);
  });

  it('approves an unpaid bounty without touching the chain', async () => {
    const { service, prisma, blockchain } = setup(makeSubmission({ amount: 0, escrowId: null }));
    await service.approve('sub-1', CREATOR);
    expect(blockchain.getEscrow).not.toHaveBeenCalled();
    expect(prisma.payment.upsert).not.toHaveBeenCalled();
  });

  it('does not double-award reputation if the chain sync approved first', async () => {
    const { service, prisma, reputation } = setup(makeSubmission(), released);
    prisma.submission.updateMany.mockResolvedValueOnce({ count: 0 });
    await service.approve('sub-1', CREATOR, TX);
    expect(reputation.addPointsForCompletion).not.toHaveBeenCalled();
  });

  it('returns an already-approved submission without touching the chain', async () => {
    const approved = { ...makeSubmission(), status: SubmissionStatus.APPROVED };
    const { service, blockchain } = setup(approved as any, released);
    await expect(service.approve('sub-1', CREATOR, TX)).resolves.toBe(approved);
    expect(blockchain.getEscrow).not.toHaveBeenCalled();
  });
});

describe('SubmissionsService.recordRelease', () => {
  const bounty: any = makeSubmission().bounty;
  const release = { payout: 97_500_000n, fee: 2_500_000n, txHash: TX };

  it('approves the pending submission from the paid wallet', async () => {
    const { service, prisma } = setup();
    prisma.submission.findMany = jest.fn().mockResolvedValue([
      { id: 'old', status: SubmissionStatus.WITHDRAWN },
      { id: 'sub-1', status: SubmissionStatus.PENDING },
    ]);
    await service.recordRelease(bounty, WALLET.toUpperCase(), release);
    expect(prisma.submission.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ id: 'sub-1' }) }),
    );
    expect(prisma.payment.upsert).toHaveBeenCalled();
  });

  it('completes the bounty even if the recipient never submitted', async () => {
    const { service, prisma } = setup();
    prisma.submission.findMany = jest.fn().mockResolvedValue([]);
    prisma.$transaction = jest.fn().mockResolvedValue([]);
    await expect(service.recordRelease(bounty, WALLET, release)).resolves.toBeNull();
    expect(prisma.bounty.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: BountyStatus.COMPLETED }) }),
    );
    expect(prisma.payment.upsert).not.toHaveBeenCalled();
  });
});

describe('SubmissionsService.reject', () => {
  it('rejects anyone but the bounty creator', async () => {
    const { service, prisma } = setup();
    await expect(service.reject('sub-1', CONTRIBUTOR, 'no')).rejects.toThrow(ForbiddenException);
    expect(prisma.submission.update).not.toHaveBeenCalled();
  });

  it('lets the creator reject', async () => {
    const { service, prisma } = setup();
    await service.reject('sub-1', CREATOR, 'needs tests');
    expect(prisma.submission.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: SubmissionStatus.REJECTED, rejectionReason: 'needs tests' }),
      }),
    );
  });
});
