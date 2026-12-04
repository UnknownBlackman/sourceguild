import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Address, Hex } from 'viem';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { tierFor } from '../xp/xp.constants';
import { PassChainService, PassEvent } from './pass-chain.service';

const SYNC_BATCH_SIZE = 100;
const VOUCHER_TTL_S = 30 * 60;
const MAX_XP = 2 ** 32 - 1;

/**
 * Guild Pass lifecycle off-chain:
 *  - issues mint vouchers (the user mints and pays gas),
 *  - indexes PassMinted / PassBurned / Donated events into the database,
 *  - syncs passes whose tier or level changed (or whose XP is stale) with batched syncBatch calls.
 *
 * Env: PASS_INDEX_INTERVAL_MS (default 30000), PASS_START_BLOCK (block GuildPass was deployed at),
 *      PASS_CONFIRMATIONS (default 2), PASS_LOG_RANGE (default 2000), PASS_WORKER_DISABLED=true.
 */
@Injectable()
export class GuildPassService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(GuildPassService.name);
  private timer?: NodeJS.Timeout;
  private busy = false;
  private lastSyncRun = 0;

  constructor(
    private config: ConfigService,
    private prisma: PrismaService,
    private settings: SettingsService,
    private chain: PassChainService,
  ) {}

  onApplicationBootstrap() {
    if (this.config.get('PASS_WORKER_DISABLED') === 'true' || !this.chain.pass) {
      if (!this.chain.pass) this.logger.log('Guild Pass disabled (GUILD_PASS_ADDRESS not set)');
      return;
    }
    const every = Number(this.config.get('PASS_INDEX_INTERVAL_MS')) || 30_000;
    this.timer = setInterval(() => this.tick().catch((e) => this.logger.warn(`tick failed: ${e?.message}`)), every);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async tick() {
    if (this.busy) return;
    this.busy = true;
    try {
      await this.index();
      const hours = await this.settings.get('pass.syncIntervalHours');
      if (Date.now() - this.lastSyncRun >= hours * 3_600_000) {
        this.lastSyncRun = Date.now();
        await this.syncDue();
      }
    } finally {
      this.busy = false;
    }
  }

  // ───────────────────────── vouchers ─────────────────────────

  async voucherFor(userId: string) {
    if (!this.chain.canIssue) throw new ServiceUnavailableException('Guild Pass minting is not available yet');
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { walletAddress: true, githubId: true, githubLogin: true, reputation: true, guildPass: true },
    });
    if (!user?.githubId || !user.githubLogin) throw new BadRequestException('Link your GitHub account first');
    if (user.guildPass) throw new ConflictException('You already have a Guild Pass');
    if (!/^[A-Za-z0-9-]{1,39}$/.test(user.githubLogin)) throw new BadRequestException('Unsupported GitHub login');

    const wallet = user.walletAddress as Address;
    const [byGithub, byWallet] = await Promise.all([this.chain.passOfGithub(user.githubId), this.chain.balanceOf(wallet)]);
    if (byGithub > 0n || byWallet > 0n) throw new ConflictException('A Guild Pass already exists for this GitHub account or wallet');

    const level = Math.min(Math.max(user.reputation?.level ?? 1, 1), 10);
    const voucher = {
      to: wallet,
      githubId: BigInt(user.githubId),
      login: user.githubLogin,
      xp: Math.min(Math.max(user.reputation?.points ?? 0, 0), MAX_XP),
      level,
      tier: tierFor(level).tier,
      deadline: BigInt(Math.floor(Date.now() / 1000) + VOUCHER_TTL_S),
    };
    const signature = await this.chain.signVoucher(voucher);
    return {
      contract: this.chain.pass,
      chainId: this.chain.chainId,
      voucher: { ...voucher, githubId: voucher.githubId.toString(), deadline: voucher.deadline.toString() },
      signature,
    };
  }

  /** Called by the client after its mint confirms, so the profile updates without waiting for the indexer. */
  async confirmMint(userId: string, txHash: Hex) {
    if (!/^0x[0-9a-fA-F]{64}$/.test(txHash)) throw new BadRequestException('Invalid transaction hash');
    const events = await this.chain.eventsInTx(txHash);
    const minted = events.find((e) => e.kind === 'minted');
    if (!minted) throw new BadRequestException('No Guild Pass was minted in that transaction');
    await this.apply(events);
    const pass = await this.prisma.guildPass.findUnique({ where: { userId } });
    if (!pass) throw new BadRequestException('That pass belongs to another account');
    return this.serialize(pass);
  }

  // ───────────────────────── indexing ─────────────────────────

  private get cursorId() {
    return `guildpass:${this.chain.chainId}:${this.chain.pass!.toLowerCase()}`;
  }

  async index() {
    const confirmations = BigInt(Number(this.config.get('PASS_CONFIRMATIONS') ?? 2));
    const range = BigInt(Number(this.config.get('PASS_LOG_RANGE')) || 2000);
    const head = (await this.chain.latestBlock()) - confirmations;
    if (head < 0n) return;

    const cursor = await this.prisma.chainCursor.findUnique({ where: { id: this.cursorId } });
    let from: bigint;
    if (cursor) from = cursor.blockNumber + 1n;
    else {
      const start = this.config.get<string>('PASS_START_BLOCK');
      from = start ? BigInt(start) : head;
      if (!start) this.logger.warn('PASS_START_BLOCK not set; indexing Guild Pass events from the current block');
    }

    while (from <= head) {
      const to = from + range - 1n < head ? from + range - 1n : head;
      await this.apply(await this.chain.events(from, to));
      await this.prisma.chainCursor.upsert({
        where: { id: this.cursorId },
        update: { blockNumber: to },
        create: { id: this.cursorId, blockNumber: to },
      });
      from = to + 1n;
    }
  }

  /** Applies events in order. Idempotent, so the indexer and confirmMint can see the same events. */
  async apply(events: PassEvent[]) {
    const contract = this.chain.pass!.toLowerCase();
    const chainId = this.chain.chainId;
    for (const e of events) {
      if (e.kind === 'minted') {
        const user = await this.prisma.user.findFirst({
          where: { OR: [{ githubId: Number(e.githubId) }, { walletAddress: e.owner.toLowerCase() }] },
          select: { id: true },
        });
        if (!user) {
          this.logger.warn(`Pass #${e.tokenId} minted for unknown GitHub id ${e.githubId}`);
          continue;
        }
        const data = {
          chainId,
          contract,
          tokenId: e.tokenId.toString(),
          owner: e.owner.toLowerCase(),
          onchainXp: e.xp,
          onchainLevel: e.level,
          onchainTier: e.tier,
          mintTx: e.tx,
          lastSyncedAt: new Date(),
        };
        await this.prisma.guildPass.upsert({ where: { userId: user.id }, update: data, create: { userId: user.id, ...data } });
      } else if (e.kind === 'synced') {
        await this.prisma.guildPass.updateMany({
          where: { chainId, contract, tokenId: e.tokenId.toString() },
          data: { onchainXp: e.xp, onchainLevel: e.level, onchainTier: e.tier, lastSyncTx: e.tx },
        });
      } else if (e.kind === 'burned') {
        await this.prisma.guildPass.deleteMany({ where: { chainId, contract, tokenId: e.tokenId.toString() } });
      } else if (e.kind === 'donated') {
        const donor = e.donor.toLowerCase();
        const user = await this.prisma.user.findUnique({ where: { walletAddress: donor }, select: { id: true } });
        await this.prisma.sponsorDonation.upsert({
          where: { chainId_txHash_logIndex: { chainId, txHash: e.tx, logIndex: e.logIndex } },
          update: {},
          create: { chainId, txHash: e.tx, logIndex: e.logIndex, donor, amountWei: e.amount.toString(), userId: user?.id ?? null },
        });
      }
    }
  }

  // ───────────────────────── syncing ─────────────────────────

  /** Passes whose on-chain state is out of date: tier or level changed, or XP differs and is stale. */
  async dueForSync() {
    const staleDays = await this.settings.get('pass.xpStaleDays');
    const staleBefore = new Date(Date.now() - staleDays * 24 * 3_600_000);
    const passes = await this.prisma.guildPass.findMany({
      where: { contract: this.chain.pass?.toLowerCase(), chainId: this.chain.chainId },
      include: { user: { select: { reputation: { select: { points: true, level: true } } } } },
    });
    return passes
      .map((p) => {
        const xp = Math.min(Math.max(p.user.reputation?.points ?? 0, 0), MAX_XP);
        const level = Math.min(Math.max(p.user.reputation?.level ?? 1, 1), 10);
        return { pass: p, xp, level, tier: tierFor(level).tier };
      })
      .filter(
        ({ pass, xp, level, tier }) =>
          tier !== pass.onchainTier ||
          level !== pass.onchainLevel ||
          (xp !== pass.onchainXp && (!pass.lastSyncedAt || pass.lastSyncedAt < staleBefore)),
      );
  }

  async syncDue() {
    if (!this.chain.canSync) return { synced: 0, txs: [] as string[] };
    const due = await this.dueForSync();
    const txs: string[] = [];
    for (let i = 0; i < due.length; i += SYNC_BATCH_SIZE) {
      const chunk = due.slice(i, i + SYNC_BATCH_SIZE);
      try {
        const hash = await this.chain.syncBatch(
          chunk.map((d) => ({ tokenId: BigInt(d.pass.tokenId), xp: d.xp, level: d.level, tier: d.tier })),
        );
        txs.push(hash);
        await this.prisma.$transaction(
          chunk.map((d) =>
            this.prisma.guildPass.update({
              where: { id: d.pass.id },
              data: { onchainXp: d.xp, onchainLevel: d.level, onchainTier: d.tier, lastSyncTx: hash, lastSyncedAt: new Date() },
            }),
          ),
        );
      } catch (e: any) {
        this.logger.warn(`Guild Pass sync failed: ${e?.shortMessage ?? e?.message}`);
        break; // most likely out of gas; retry next run
      }
    }
    if (txs.length) this.logger.log(`Synced ${due.length} Guild Passes in ${txs.length} tx`);
    return { synced: txs.length ? Math.min(due.length, txs.length * SYNC_BATCH_SIZE) : 0, txs };
  }

  async syncNow() {
    if (!this.chain.canSync) throw new ServiceUnavailableException('Guild Pass syncing is not configured');
    while (this.busy) await new Promise((r) => setTimeout(r, 200));
    this.busy = true;
    try {
      this.lastSyncRun = Date.now();
      return await this.syncDue();
    } finally {
      this.busy = false;
    }
  }

  // ───────────────────────── reads ─────────────────────────

  serialize(p: { tokenId: string; chainId: number; contract: string; owner: string; onchainXp: number; onchainLevel: number; onchainTier: number; mintTx: string | null; lastSyncedAt: Date | null; createdAt: Date }) {
    return {
      tokenId: p.tokenId,
      chainId: p.chainId,
      contract: p.contract,
      owner: p.owner,
      xp: p.onchainXp,
      level: p.onchainLevel,
      tier: p.onchainTier,
      mintTx: p.mintTx,
      mintedAt: p.createdAt,
      lastSyncedAt: p.lastSyncedAt,
      url: this.chain.explorer('token', p.contract, p.tokenId),
    };
  }

  async passOfUser(userId: string) {
    const p = await this.prisma.guildPass.findUnique({ where: { userId } });
    return p ? this.serialize(p) : null;
  }

  publicConfig() {
    return {
      enabled: this.chain.canIssue,
      contract: this.chain.pass ?? null,
      chainId: this.chain.chainId,
      pool: this.chain.pool ?? null,
    };
  }

  async sponsors() {
    const [poolBalance, syncerBalance, top, recent, total] = await Promise.all([
      this.chain.balance(this.chain.pool).catch(() => null),
      this.chain.balance(this.chain.syncerAddress).catch(() => null),
      this.prisma.sponsorDonation.groupBy({
        by: ['donor'],
        _sum: { amountWei: true },
        _count: { _all: true },
        orderBy: { _sum: { amountWei: 'desc' } },
        take: 20,
      }),
      this.prisma.sponsorDonation.findMany({
        orderBy: { createdAt: 'desc' },
        take: 20,
        include: { user: { select: { id: true, name: true, githubLogin: true, avatar: true } } },
      }),
      this.prisma.sponsorDonation.aggregate({ _sum: { amountWei: true }, _count: { _all: true } }),
    ]);
    const users = await this.prisma.user.findMany({
      where: { walletAddress: { in: top.map((t) => t.donor) } },
      select: { id: true, name: true, githubLogin: true, avatar: true, walletAddress: true },
    });
    const byWallet = new Map(users.map((u) => [u.walletAddress, u]));
    return {
      pool: this.chain.pool ?? null,
      poolUrl: this.chain.pool ? this.chain.explorer('address', this.chain.pool) : null,
      chainId: this.chain.chainId,
      poolBalanceWei: poolBalance?.toString() ?? null,
      syncer: this.chain.syncerAddress ?? null,
      syncerBalanceWei: syncerBalance?.toString() ?? null,
      totalDonatedWei: total._sum.amountWei?.toFixed(0) ?? '0',
      donations: total._count._all,
      topDonors: top.map((t) => ({
        donor: t.donor,
        user: byWallet.get(t.donor) ?? null,
        amountWei: t._sum.amountWei?.toFixed(0) ?? '0',
        count: t._count._all,
      })),
      recent: recent.map((d) => ({
        donor: d.donor,
        user: d.user,
        amountWei: d.amountWei.toFixed(0),
        txHash: d.txHash,
        txUrl: this.chain.explorer('tx', d.txHash),
        at: d.createdAt,
      })),
    };
  }

  async adminOverview() {
    const [minted, due, syncerBalance, poolBalance, hours, staleDays, lastSync] = await Promise.all([
      this.prisma.guildPass.count({ where: { contract: this.chain.pass?.toLowerCase() ?? '' } }),
      this.chain.pass ? this.dueForSync() : Promise.resolve([]),
      this.chain.balance(this.chain.syncerAddress).catch(() => null),
      this.chain.balance(this.chain.pool).catch(() => null),
      this.settings.get('pass.syncIntervalHours'),
      this.settings.get('pass.xpStaleDays'),
      this.prisma.guildPass.findFirst({ where: { lastSyncTx: { not: null } }, orderBy: { lastSyncedAt: 'desc' }, select: { lastSyncTx: true, lastSyncedAt: true } }),
    ]);
    return {
      contract: this.chain.pass ?? null,
      contractUrl: this.chain.pass ? this.chain.explorer('address', this.chain.pass) : null,
      chainId: this.chain.chainId,
      canIssue: this.chain.canIssue,
      canSync: this.chain.canSync,
      issuer: this.chain.issuerAddress ?? null,
      syncer: this.chain.syncerAddress ?? null,
      syncerBalanceWei: syncerBalance?.toString() ?? null,
      pool: this.chain.pool ?? null,
      poolBalanceWei: poolBalance?.toString() ?? null,
      minted,
      dueForSync: due.length,
      syncIntervalHours: hours,
      xpStaleDays: staleDays,
      lastSyncTx: lastSync?.lastSyncTx ?? null,
      lastSyncTxUrl: lastSync?.lastSyncTx ? this.chain.explorer('tx', lastSync.lastSyncTx) : null,
      lastSyncedAt: lastSync?.lastSyncedAt ?? null,
    };
  }
}
