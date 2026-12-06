import { BadRequestException, ConflictException, ServiceUnavailableException } from '@nestjs/common';
import { GuildPassService } from './guild-pass.service';
import { cardSvg, renderPng, shareHtml } from './share-card';

const PASS = '0x00000000000000000000000000000000000000aa';
const USER = { id: 'u1', walletAddress: '0x00000000000000000000000000000000000000c0', githubId: 11, githubLogin: 'alice' };

function setup(opts: { user?: any; onchain?: { byGithub?: bigint; byWallet?: bigint }; passes?: any[]; canIssue?: boolean; canSync?: boolean; syncFails?: boolean } = {}) {
  const passes: any[] = opts.passes ?? [];
  const prisma: any = {
    user: {
      findUnique: jest.fn().mockImplementation(({ where }) =>
        Promise.resolve(where.id ? (opts.user === undefined ? { ...USER, reputation: { points: 1240, level: 5 }, guildPass: null } : opts.user) : null),
      ),
      findFirst: jest.fn().mockResolvedValue({ id: 'u1' }),
    },
    guildPass: {
      upsert: jest.fn(({ create }) => {
        passes.push(create);
        return Promise.resolve(create);
      }),
      updateMany: jest.fn(),
      deleteMany: jest.fn(),
      findMany: jest.fn().mockImplementation(() => Promise.resolve(passes)),
      findUnique: jest.fn().mockImplementation(() => Promise.resolve(passes[0] ?? null)),
      update: jest.fn(),
    },
    sponsorDonation: { upsert: jest.fn() },
  };
  prisma.$transaction = jest.fn((ops: any) => Promise.all(ops));
  const chain: any = {
    pass: PASS,
    chainId: 84532,
    canIssue: opts.canIssue ?? true,
    canSync: opts.canSync ?? true,
    passOfGithub: jest.fn().mockResolvedValue(opts.onchain?.byGithub ?? 0n),
    balanceOf: jest.fn().mockResolvedValue(opts.onchain?.byWallet ?? 0n),
    signVoucher: jest.fn().mockResolvedValue('0xsig'),
    syncBatch: opts.syncFails ? jest.fn().mockRejectedValue(new Error('insufficient funds')) : jest.fn().mockResolvedValue('0xsync'),
    eventsInTx: jest.fn(),
    explorer: () => null,
  };
  const values: Record<string, number> = { 'pass.syncIntervalHours': 24, 'pass.xpStaleDays': 30 };
  const settings: any = { get: jest.fn((k: string) => Promise.resolve(values[k])) };
  const config: any = { get: jest.fn() };
  return { service: new GuildPassService(config, prisma, settings, chain), prisma, chain };
}

describe('GuildPassService vouchers', () => {
  it('signs a voucher for the user wallet with their current XP, level and tier', async () => {
    const { service, chain } = setup();
    const r = await service.voucherFor('u1');
    const v = chain.signVoucher.mock.calls[0][0];
    expect(v).toMatchObject({ to: USER.walletAddress, githubId: 11n, login: 'alice', xp: 1240, level: 5, tier: 2 });
    expect(Number(v.deadline)).toBeGreaterThan(Date.now() / 1000);
    expect(r).toMatchObject({ contract: PASS, chainId: 84532, signature: '0xsig', voucher: { githubId: '11' } });
  });

  it('requires a linked GitHub account', async () => {
    const { service } = setup({ user: { ...USER, githubId: null, githubLogin: null, reputation: null, guildPass: null } });
    await expect(service.voucherFor('u1')).rejects.toThrow(BadRequestException);
  });

  it('refuses a second pass (database or chain)', async () => {
    await expect(setup({ user: { ...USER, reputation: null, guildPass: { id: 'p' } } }).service.voucherFor('u1')).rejects.toThrow(ConflictException);
    await expect(setup({ onchain: { byGithub: 3n } }).service.voucherFor('u1')).rejects.toThrow(ConflictException);
    await expect(setup({ onchain: { byWallet: 1n } }).service.voucherFor('u1')).rejects.toThrow(ConflictException);
  });

  it('is unavailable until the issuer is configured', async () => {
    await expect(setup({ canIssue: false }).service.voucherFor('u1')).rejects.toThrow(ServiceUnavailableException);
  });
});

describe('GuildPassService events', () => {
  it('records mints, syncs, burns and donations', async () => {
    const { service, prisma } = setup();
    await service.apply([
      { kind: 'minted', tokenId: 7n, owner: '0xABC0000000000000000000000000000000000000' as any, githubId: 11n, xp: 100, level: 2, tier: 1, tx: '0xm' },
      { kind: 'synced', tokenId: 7n, xp: 700, level: 4, tier: 2, tx: '0xs' },
      { kind: 'burned', tokenId: 7n, githubId: 11n, tx: '0xb' },
      { kind: 'donated', donor: '0xD00000000000000000000000000000000000000D' as any, amount: 10n ** 16n, tx: '0xd', logIndex: 3 },
    ]);
    expect(prisma.guildPass.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 'u1' },
        create: expect.objectContaining({ tokenId: '7', contract: PASS, owner: '0xabc0000000000000000000000000000000000000', onchainTier: 1 }),
      }),
    );
    expect(prisma.guildPass.updateMany).toHaveBeenCalledWith({
      where: { chainId: 84532, contract: PASS, tokenId: '7' },
      data: { onchainXp: 700, onchainLevel: 4, onchainTier: 2, lastSyncTx: '0xs' },
    });
    expect(prisma.guildPass.deleteMany).toHaveBeenCalledWith({ where: { chainId: 84532, contract: PASS, tokenId: '7' } });
    expect(prisma.sponsorDonation.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { chainId_txHash_logIndex: { chainId: 84532, txHash: '0xd', logIndex: 3 } },
        create: expect.objectContaining({ donor: '0xd00000000000000000000000000000000000000d', amountWei: '10000000000000000' }),
      }),
    );
  });

  it('rejects a confirm for a transaction that minted nothing', async () => {
    const { service, chain } = setup();
    chain.eventsInTx.mockResolvedValue([]);
    await expect(service.confirmMint('u1', `0x${'ab'.repeat(32)}`)).rejects.toThrow('No Guild Pass was minted');
  });
});

describe('GuildPassService syncing', () => {
  const old = new Date(Date.now() - 60 * 24 * 3_600_000);
  const fresh = new Date();
  const pass = (id: string, onchain: { xp: number; level: number; tier: number }, rep: { points: number; level: number }, lastSyncedAt: Date) => ({
    id,
    tokenId: id,
    onchainXp: onchain.xp,
    onchainLevel: onchain.level,
    onchainTier: onchain.tier,
    lastSyncedAt,
    user: { reputation: rep },
  });

  it('syncs tier or level changes right away, and XP-only changes once stale', async () => {
    const passes = [
      pass('1', { xp: 100, level: 2, tier: 1 }, { points: 700, level: 4 }, fresh), // tier changed → sync
      pass('2', { xp: 100, level: 2, tier: 1 }, { points: 150, level: 2 }, fresh), // xp only, fresh → skip
      pass('3', { xp: 100, level: 2, tier: 1 }, { points: 150, level: 2 }, old), // xp only, stale → sync
      pass('4', { xp: 150, level: 2, tier: 1 }, { points: 150, level: 2 }, old), // in sync → skip
      pass('5', { xp: 300, level: 2, tier: 1 }, { points: 310, level: 3 }, fresh), // level changed, same tier → sync
    ];
    const { service, chain, prisma } = setup({ passes });
    expect((await service.dueForSync()).map((d) => d.pass.id)).toEqual(['1', '3', '5']);

    const r = await service.syncDue();
    expect(r).toEqual({ synced: 3, txs: ['0xsync'] });
    expect(chain.syncBatch).toHaveBeenCalledWith([
      { tokenId: 1n, xp: 700, level: 4, tier: 2 },
      { tokenId: 3n, xp: 150, level: 2, tier: 1 },
      { tokenId: 5n, xp: 310, level: 3, tier: 1 },
    ]);
    expect(prisma.guildPass.update).toHaveBeenCalledTimes(3);
  });

  it('stops quietly when the syncer is out of gas', async () => {
    const passes = [pass('1', { xp: 100, level: 2, tier: 1 }, { points: 700, level: 4 }, fresh)];
    const { service, prisma } = setup({ passes, syncFails: true });
    expect(await service.syncDue()).toEqual({ synced: 0, txs: [] });
    expect(prisma.guildPass.update).not.toHaveBeenCalled();
  });
});

describe('share card', () => {
  const data = {
    name: 'Alice <script>',
    handle: 'github.com/alice',
    tierLabel: 'Tier II',
    tier: 2,
    level: 5,
    xp: 1240,
    contributions: 37,
    projects: 4,
    rank: 12,
    topProjects: ['Acme', 'Beta'],
  };

  it('escapes user text in the SVG', () => {
    const svg = cardSvg(data);
    expect(svg).toContain('Alice &lt;script&gt;');
    expect(svg).toContain('1,240');
    expect(svg).toContain('#12');
  });

  it('renders a 1200×630 PNG', () => {
    const png = renderPng(cardSvg(data));
    expect(png.subarray(1, 4).toString()).toBe('PNG');
    expect(png.readUInt32BE(16)).toBe(1200);
    expect(png.readUInt32BE(20)).toBe(630);
  });

  it('builds a crawler page with Open Graph tags and a redirect', () => {
    const html = shareHtml({ title: 'A "quote"', description: 'd', image: 'https://api/x.png', url: 'https://app/u/alice' });
    expect(html).toContain('<meta property="og:image" content="https://api/x.png">');
    expect(html).toContain('A &quot;quote&quot;');
    expect(html).toContain('<meta http-equiv="refresh" content="0;url=https://app/u/alice">');
    expect(html).not.toContain('<script');
  });
});
