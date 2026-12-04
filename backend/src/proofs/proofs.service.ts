import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationBootstrap,
  OnModuleDestroy,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { BatchStatus, ContributionStatus, ProofBatch } from '@prisma/client';
import type { Hex } from 'viem';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { LEAF_FIELDS, LEAF_TYPES, LeafValues, buildTree, leafValues, namedLeaf } from './leaf';
import { RegistryClientService } from './registry-client.service';

const MAX_BATCH = 5000;
const FAILED_RETRY_MS = 60 * 60_000;
const TREE_CACHE = 50;

type TreeT = ReturnType<typeof buildTree>;

/**
 * Anchors verified contributions on-chain in batches:
 *  1. on the admin-set interval (`proofs.batchIntervalHours`), take every valid contribution not
 *     yet in a batch, build a Merkle tree, and record the root and each contribution's leaf;
 *  2. send the root to ContributionRegistry from the recorder wallet.
 * A batch is written to the database before its transaction is sent, so a crash never loses one:
 * the next tick re-checks the chain and finishes or resends it (the registry rejects duplicates).
 *
 * Env: PROOF_BATCH_TICK_MS (default 300000), PROOF_BATCH_DISABLED=true to turn the worker off.
 */
@Injectable()
export class ProofsService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(ProofsService.name);
  private timer?: NodeJS.Timeout;
  private running: Promise<unknown> | null = null;
  private trees = new Map<string, TreeT>();

  constructor(
    private config: ConfigService,
    private prisma: PrismaService,
    private settings: SettingsService,
    private registry: RegistryClientService,
  ) {}

  onApplicationBootstrap() {
    if (this.config.get('PROOF_BATCH_DISABLED') === 'true') return;
    if (!this.registry.enabled) {
      this.logger.log('Proof anchoring disabled (CONTRIBUTION_REGISTRY_ADDRESS or RECORDER_PRIVATE_KEY not set)');
      return;
    }
    const every = Number(this.config.get('PROOF_BATCH_TICK_MS')) || 5 * 60_000;
    this.timer = setInterval(() => this.exclusive(() => this.tick()).catch((e) => this.logger.warn(`tick failed: ${e?.message}`)), every);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** Runs one job at a time (timer and "Anchor now" share this). */
  private async exclusive<T>(job: () => Promise<T>): Promise<T> {
    while (this.running) await this.running.catch(() => undefined);
    const p = job();
    this.running = p;
    try {
      return await p;
    } finally {
      this.running = null;
    }
  }

  async tick() {
    await this.resumeUnfinished();
    if (await this.isDue()) await this.createAndAnchor();
  }

  // ───────────────────────── scheduling ─────────────────────────

  async schedule() {
    const [hours, last, unanchored] = await Promise.all([
      this.settings.get('proofs.batchIntervalHours'),
      this.prisma.proofBatch.findFirst({ orderBy: { createdAt: 'desc' }, select: { createdAt: true } }),
      this.prisma.contribution.count({ where: { proofBatchId: null, status: ContributionStatus.VALID } }),
    ]);
    const nextAt = last ? new Date(last.createdAt.getTime() + hours * 3_600_000) : new Date();
    return { intervalHours: hours, lastBatchAt: last?.createdAt ?? null, nextBatchAt: nextAt, unanchored };
  }

  private async isDue() {
    const s = await this.schedule();
    return s.unanchored > 0 && s.nextBatchAt.getTime() <= Date.now();
  }

  // ───────────────────────── batching ─────────────────────────

  /** Admin "Anchor now": batch whatever is waiting, ignoring the interval. */
  anchorNow() {
    if (!this.registry.enabled) throw new ServiceUnavailableException('Proof anchoring is not configured');
    return this.exclusive(async () => {
      await this.resumeUnfinished();
      const batch = await this.createAndAnchor();
      if (!batch) throw new BadRequestException('No contributions are waiting to be anchored');
      return batch;
    });
  }

  retry(id: string) {
    return this.exclusive(async () => {
      const batch = await this.prisma.proofBatch.findUnique({ where: { id } });
      if (!batch) throw new NotFoundException('Batch not found');
      if (batch.status === BatchStatus.ANCHORED) return batch;
      return this.send(batch);
    });
  }

  private async createAndAnchor(): Promise<ProofBatch | null> {
    const batch = await this.createBatch();
    return batch ? this.send(batch) : null;
  }

  /** Builds the tree for waiting contributions and stores the batch and leaves. Returns null if none wait. */
  async createBatch(): Promise<ProofBatch | null> {
    const rows = await this.prisma.contribution.findMany({
      where: { proofBatchId: null, status: ContributionStatus.VALID },
      orderBy: { createdAt: 'asc' },
      take: MAX_BATCH,
      select: {
        id: true, githubPrId: true, prNumber: true, mergeCommitSha: true, authorGithubId: true, mergedAt: true, xp: true,
        repository: { select: { githubId: true } },
      },
    });
    if (!rows.length) return null;

    const values = rows.map((r) => leafValues({ ...r, repoGithubId: r.repository.githubId }));
    const tree = buildTree(values);
    const leaves = values.map((v) => tree.leafHash(v));

    const batch = await this.prisma.$transaction(async (tx) => {
      const b = await tx.proofBatch.create({
        data: {
          merkleRoot: tree.root,
          count: rows.length,
          chainId: this.registry.chainId,
          registry: this.registry.address,
          status: BatchStatus.PENDING,
        },
      });
      const { count } = await tx.contribution.updateMany({
        where: { id: { in: rows.map((r) => r.id) }, proofBatchId: null },
        data: { proofBatchId: b.id },
      });
      if (count !== rows.length) throw new Error('Contributions changed while batching; will retry');
      await tx.$executeRaw`
        UPDATE contributions c SET "leafHash" = v.leaf
        FROM unnest(${rows.map((r) => r.id)}::text[], ${leaves}::text[]) AS v(id, leaf)
        WHERE c.id = v.id`;
      return b;
    });
    this.trees.set(batch.id, tree);
    this.logger.log(`Batch ${batch.id}: ${rows.length} contributions, root ${tree.root}`);
    return batch;
  }

  /** Sends (or finishes) a batch's anchor transaction. */
  private async send(batch: ProofBatch): Promise<ProofBatch> {
    const root = batch.merkleRoot as Hex;
    try {
      // Already on-chain (e.g. we crashed after sending): just record it.
      if (await this.registry.isAnchored(root)) {
        return this.prisma.proofBatch.update({
          where: { id: batch.id },
          data: { status: BatchStatus.ANCHORED, error: null, anchoredAt: batch.anchoredAt ?? new Date() },
        });
      }
      let hash = batch.txHash as Hex | null;
      if (!hash || batch.status === BatchStatus.FAILED) {
        hash = await this.registry.sendAnchor(root, batch.count);
        await this.prisma.proofBatch.update({
          where: { id: batch.id },
          data: { txHash: hash, status: BatchStatus.PENDING, error: null, registry: this.registry.address },
        });
      }
      const anchoredAt = await this.registry.confirm(hash);
      this.logger.log(`Batch ${batch.id} anchored in ${hash}`);
      return this.prisma.proofBatch.update({
        where: { id: batch.id },
        data: { status: BatchStatus.ANCHORED, anchoredAt, error: null },
      });
    } catch (e: any) {
      const error = String(e?.shortMessage ?? e?.message ?? e).slice(0, 500);
      this.logger.warn(`Anchoring batch ${batch.id} failed: ${error}`);
      return this.prisma.proofBatch.update({ where: { id: batch.id }, data: { status: BatchStatus.FAILED, error } });
    }
  }

  /** PENDING batches (crash mid-send) right away; FAILED ones at most hourly. */
  private async resumeUnfinished() {
    const batches = await this.prisma.proofBatch.findMany({
      where: {
        OR: [
          { status: BatchStatus.PENDING },
          { status: BatchStatus.FAILED, updatedAt: { lt: new Date(Date.now() - FAILED_RETRY_MS) } },
        ],
      },
      orderBy: { createdAt: 'asc' },
    });
    for (const b of batches) await this.send(b);
  }

  // ───────────────────────── reads ─────────────────────────

  /** Everything needed to check a contribution independently: leaf values, proof, root, transaction. */
  async proofFor(contributionId: string) {
    const c = await this.prisma.contribution.findUnique({
      where: { id: contributionId },
      select: {
        id: true, githubPrId: true, prNumber: true, mergeCommitSha: true, authorGithubId: true, mergedAt: true, xp: true,
        status: true, leafHash: true, proofBatch: true, repository: { select: { githubId: true, fullName: true } },
      },
    });
    if (!c) throw new NotFoundException('Contribution not found');

    const values = leafValues({ ...c, repoGithubId: c.repository.githubId });
    const base = {
      contributionId: c.id,
      contributionStatus: c.status,
      types: LEAF_TYPES,
      fields: LEAF_FIELDS,
      values: namedLeaf(values),
      registry: this.registry.address ?? null,
      chainId: this.registry.chainId,
      registryUrl: this.registry.address ? this.registry.explorerAddress(this.registry.address) : null,
    };

    const batch = c.proofBatch;
    if (!batch) {
      const s = await this.schedule();
      return { ...base, status: 'queued' as const, nextBatchAt: s.nextBatchAt };
    }

    const tree = await this.treeFor(batch);
    const leaf = tree.leafHash(values);
    if (c.leafHash && leaf !== c.leafHash) throw new ServiceUnavailableException('Stored leaf does not match; contact support');
    return {
      ...base,
      status: batch.status === BatchStatus.ANCHORED ? ('anchored' as const) : ('pending' as const),
      leaf,
      proof: tree.getProof(values),
      root: batch.merkleRoot,
      batch: {
        id: batch.id,
        count: batch.count,
        txHash: batch.txHash,
        txUrl: batch.txHash ? this.registry.explorerTx(batch.txHash) : null,
        anchoredAt: batch.anchoredAt,
        chainId: batch.chainId,
        registry: batch.registry,
      },
    };
  }

  /** Rebuilds a batch's tree from its contributions (deterministic: leaves are sorted by hash). */
  private async treeFor(batch: ProofBatch): Promise<TreeT> {
    const cached = this.trees.get(batch.id);
    if (cached) return cached;
    const rows = await this.prisma.contribution.findMany({
      where: { proofBatchId: batch.id },
      select: {
        githubPrId: true, prNumber: true, mergeCommitSha: true, authorGithubId: true, mergedAt: true, xp: true,
        repository: { select: { githubId: true } },
      },
    });
    const tree = buildTree(rows.map((r) => leafValues({ ...r, repoGithubId: r.repository.githubId })) as LeafValues[]);
    if (tree.root !== batch.merkleRoot) {
      throw new ServiceUnavailableException(`Batch ${batch.id} no longer matches its anchored root`);
    }
    if (this.trees.size >= TREE_CACHE) this.trees.delete(this.trees.keys().next().value!);
    this.trees.set(batch.id, tree);
    return tree;
  }

  async adminOverview() {
    const [schedule, batches, balance] = await Promise.all([
      this.schedule(),
      this.prisma.proofBatch.findMany({ orderBy: { createdAt: 'desc' }, take: 30 }),
      this.registry.recorderBalance().catch(() => null),
    ]);
    return {
      configured: this.registry.enabled,
      registry: this.registry.address ?? null,
      registryUrl: this.registry.address ? this.registry.explorerAddress(this.registry.address) : null,
      chainId: this.registry.chainId,
      recorder: this.registry.recorder ?? null,
      recorderBalanceWei: balance?.toString() ?? null,
      ...schedule,
      batches: batches.map((b) => ({ ...b, txUrl: b.txHash ? this.registry.explorerTx(b.txHash) : null })),
    };
  }
}
