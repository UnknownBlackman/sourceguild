import { BatchStatus } from '@prisma/client';
import { encodeAbiParameters, keccak256 } from 'viem';
import { LEAF_TYPES, buildTree, leafValues } from './leaf';
import { ProofsService } from './proofs.service';

const SHA = 'a'.repeat(40);
const MERGED = new Date('2026-11-01T12:00:00.500Z');

function contribution(i: number, over: any = {}) {
  return {
    id: `c${i}`,
    githubPrId: BigInt(5_000_000_000 + i),
    prNumber: i,
    mergeCommitSha: SHA,
    authorGithubId: 11,
    mergedAt: MERGED,
    xp: 20 + i,
    repository: { githubId: 900 },
    ...over,
  };
}

describe('leaf encoding', () => {
  it('encodes fields in contract order, with unix seconds and a bytes20 commit', () => {
    expect(leafValues({ ...contribution(1), repoGithubId: 900 })).toEqual([
      '5000000001', '900', '1', `0x${SHA}`, '11', String(Math.floor(MERGED.getTime() / 1000)), '21',
    ]);
  });

  it('uses a zero commit when the sha is missing or malformed', () => {
    expect(leafValues({ ...contribution(1), repoGithubId: 900, mergeCommitSha: '' })[3]).toBe('0x' + '00'.repeat(20));
    expect(leafValues({ ...contribution(1), repoGithubId: 900, mergeCommitSha: 'nope' })[3]).toBe('0x' + '00'.repeat(20));
  });

  it("hashes like ContributionRegistry.leafOf: keccak256(keccak256(abi.encode(...)))", () => {
    const values = leafValues({ ...contribution(1), repoGithubId: 900 });
    const tree = buildTree([values, leafValues({ ...contribution(2), repoGithubId: 900 })]);
    const expected = keccak256(
      keccak256(
        encodeAbiParameters(
          LEAF_TYPES.map((type) => ({ type })),
          values.map((v, i) => (LEAF_TYPES[i].startsWith('uint') ? BigInt(v) : v)) as any,
        ),
      ),
    );
    expect(tree.leafHash(values)).toBe(expected);
  });

  it('builds the same root regardless of input order', () => {
    const vs = [1, 2, 3, 4, 5].map((i) => leafValues({ ...contribution(i), repoGithubId: 900 }));
    expect(buildTree(vs).root).toBe(buildTree([...vs].reverse()).root);
  });
});

function setup(opts: { waiting?: any[]; anchored?: boolean; sendError?: Error; batch?: any; batchRows?: any[]; contribution?: any } = {}) {
  const prisma: any = {
    contribution: {
      findMany: jest.fn().mockImplementation(({ where }) =>
        Promise.resolve(where.proofBatchId === null ? (opts.waiting ?? []) : (opts.batchRows ?? [])),
      ),
      count: jest.fn().mockResolvedValue((opts.waiting ?? []).length),
      updateMany: jest.fn().mockImplementation(({ where }) => Promise.resolve({ count: where.id.in.length })),
      findUnique: jest.fn().mockResolvedValue(opts.contribution ?? null),
    },
    proofBatch: {
      create: jest.fn(({ data }) => Promise.resolve({ id: 'b1', txHash: null, anchoredAt: null, ...data })),
      update: jest.fn(({ data }) => Promise.resolve({ id: 'b1', ...opts.batch, ...data })),
      findFirst: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
      findUnique: jest.fn().mockResolvedValue(opts.batch ?? null),
    },
    $executeRaw: jest.fn().mockResolvedValue(0),
  };
  prisma.$transaction = jest.fn((fn: any) => fn(prisma));
  const registry: any = {
    enabled: true,
    readable: true,
    chainId: 84532,
    address: '0x00000000000000000000000000000000000000aa',
    isAnchored: jest.fn().mockResolvedValue(!!opts.anchored),
    sendAnchor: opts.sendError ? jest.fn().mockRejectedValue(opts.sendError) : jest.fn().mockResolvedValue('0xtx'),
    confirm: jest.fn().mockResolvedValue(new Date('2026-12-04T00:00:00Z')),
    explorerTx: (h: string) => `https://sepolia.basescan.org/tx/${h}`,
    explorerAddress: (a: string) => `https://sepolia.basescan.org/address/${a}`,
    recorderBalance: jest.fn().mockResolvedValue(10n ** 16n),
  };
  const settings: any = { get: jest.fn().mockResolvedValue(168) };
  const config: any = { get: jest.fn() };
  return { service: new ProofsService(config, prisma, settings, registry), prisma, registry };
}

describe('ProofsService batching', () => {
  it('stores the batch and every leaf, then anchors the root', async () => {
    const waiting = [contribution(1), contribution(2), contribution(3)];
    const { service, prisma, registry } = setup({ waiting });

    const batch = await service.anchorNow();

    const created = prisma.proofBatch.create.mock.calls[0][0].data;
    expect(created).toMatchObject({ count: 3, chainId: 84532, status: BatchStatus.PENDING });
    expect(created.merkleRoot).toBe(buildTree(waiting.map((c) => leafValues({ ...c, repoGithubId: 900 }))).root);
    expect(prisma.contribution.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['c1', 'c2', 'c3'] }, proofBatchId: null },
      data: { proofBatchId: 'b1' },
    });
    expect(prisma.$executeRaw).toHaveBeenCalled();
    expect(registry.sendAnchor).toHaveBeenCalledWith(created.merkleRoot, 3);
    expect(batch).toMatchObject({ status: BatchStatus.ANCHORED });
  });

  it('refuses "Anchor now" when nothing is waiting', async () => {
    const { service } = setup();
    await expect(service.anchorNow()).rejects.toThrow('No contributions are waiting');
  });

  it('records a failed send and keeps the batch for retry', async () => {
    const { service, prisma } = setup({ waiting: [contribution(1)], sendError: new Error('insufficient funds') });
    const batch = await service.anchorNow();
    expect(batch.status).toBe(BatchStatus.FAILED);
    expect(prisma.proofBatch.update).toHaveBeenLastCalledWith({
      where: { id: 'b1' },
      data: { status: BatchStatus.FAILED, error: 'insufficient funds' },
    });
  });

  it('does not resend a root that is already on-chain', async () => {
    const batch = { id: 'b1', merkleRoot: '0xroot', count: 1, status: BatchStatus.FAILED, txHash: '0xold', anchoredAt: null };
    const { service, registry } = setup({ anchored: true, batch });
    const result = await service.retry('b1');
    expect(registry.sendAnchor).not.toHaveBeenCalled();
    expect(result.status).toBe(BatchStatus.ANCHORED);
  });
});

describe('ProofsService.proofFor', () => {
  it('reports queued contributions with the next batch time', async () => {
    const { service } = setup({ contribution: { ...contribution(1), status: 'VALID', leafHash: null, proofBatch: null, repository: { githubId: 900, fullName: 'a/b' } } });
    const p = await service.proofFor('c1');
    expect(p.status).toBe('queued');
    expect(p.values).toMatchObject({ prNumber: '1', xp: '21' });
  });

  it('returns a proof that leads to the batch root', async () => {
    const rows = [contribution(1), contribution(2), contribution(3)];
    const tree = buildTree(rows.map((c) => leafValues({ ...c, repoGithubId: 900 })));
    const batch = { id: 'b9', merkleRoot: tree.root, count: 3, status: BatchStatus.ANCHORED, txHash: '0xtx', chainId: 84532, registry: '0xreg', anchoredAt: new Date() };
    const target = leafValues({ ...rows[1], repoGithubId: 900 });
    const { service } = setup({
      batchRows: rows,
      contribution: { ...rows[1], status: 'VALID', leafHash: tree.leafHash(target), proofBatch: batch, repository: { githubId: 900, fullName: 'a/b' } },
    });

    const p: any = await service.proofFor('c2');
    expect(p).toMatchObject({ status: 'anchored', root: tree.root, leaf: tree.leafHash(target) });
    expect(p.proof).toEqual(tree.getProof(target));
    expect(p.batch.txUrl).toBe('https://sepolia.basescan.org/tx/0xtx');
  });

  it('refuses to serve a proof when the batch no longer matches its root', async () => {
    const rows = [contribution(1), contribution(2)];
    const batch = { id: 'b9', merkleRoot: '0x' + '11'.repeat(32), count: 2, status: BatchStatus.ANCHORED, txHash: null, chainId: 1, registry: null, anchoredAt: null };
    const { service } = setup({
      batchRows: rows,
      contribution: { ...rows[0], status: 'VALID', leafHash: null, proofBatch: batch, repository: { githubId: 900, fullName: 'a/b' } },
    });
    await expect(service.proofFor('c1')).rejects.toThrow('no longer matches');
  });
});
