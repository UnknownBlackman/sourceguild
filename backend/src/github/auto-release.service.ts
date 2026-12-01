import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { BountyStatus, SubmissionStatus } from '@prisma/client';
import type { Address, Hex } from 'viem';
import { PrismaService } from '../prisma/prisma.service';
import { BlockchainService, EscrowStatus } from '../blockchain/blockchain.service';
import { ReleaseAgentService } from '../blockchain/release-agent.service';

/**
 * Drives auto-release for merged PRs:
 *  - queue: asks the escrow to queue a payout to the merged submission's wallet
 *    (company then has RELEASE_DELAY to veto),
 *  - execute: once the veto window passes, executes the payout.
 * A timer retries both, so a failed RPC call or a restart never loses a payout.
 * The resulting FundsReleased event is picked up by the escrow sync, which approves
 * the submission, records the payment and awards reputation.
 *
 * Env: AUTO_RELEASE_INTERVAL_MS (default 60000)
 */
@Injectable()
export class AutoReleaseService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(AutoReleaseService.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private config: ConfigService,
    private prisma: PrismaService,
    private blockchain: BlockchainService,
    private agent: ReleaseAgentService,
  ) {}

  onApplicationBootstrap() {
    if (!this.agent.enabled) {
      this.logger.log('Auto-release disabled (RELEASE_AGENT_PRIVATE_KEY or ESCROW_CONTRACT_ADDRESS not set)');
      return;
    }
    const interval = Number(this.config.get('AUTO_RELEASE_INTERVAL_MS')) || 60_000;
    this.timer = setInterval(() => this.tick().catch((e) => this.logger.warn(`tick failed: ${e?.message}`)), interval);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** Queue the payout for a merged submission. Safe to call repeatedly. */
  async queue(submissionId: string): Promise<void> {
    const sub = await this.prisma.submission.findUniqueOrThrow({
      where: { id: submissionId },
      include: { bounty: true },
    });
    if (!sub.mergedAt || !sub.bounty.escrowId || !sub.bounty.autoRelease) return;

    const id = sub.bounty.escrowId as Hex;
    let escrow = await this.blockchain.getEscrow(id);
    if (!escrow) return;

    if (escrow.status === EscrowStatus.Locked) {
      await this.agent.queueRelease(id, sub.walletAddress as Address);
      escrow = (await this.blockchain.getEscrow(id))!;
    }
    // Mirror the chain (the sync also does this from the ReleaseQueued event).
    if (
      escrow.status === EscrowStatus.Queued &&
      escrow.contributor.toLowerCase() === sub.walletAddress.toLowerCase()
    ) {
      await this.prisma.submission.update({
        where: { id: sub.id },
        data: { releaseAt: new Date(Number(escrow.releaseAt) * 1000) },
      });
    }
  }

  /** One pass: retry missed queues, then execute payouts whose veto window has passed. */
  async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const unsettled = { notIn: [BountyStatus.COMPLETED, BountyStatus.CANCELLED] };
      const reviewable = { in: [SubmissionStatus.PENDING, SubmissionStatus.REJECTED] };

      const toQueue = await this.prisma.submission.findMany({
        where: {
          mergedAt: { not: null },
          releaseAt: null,
          status: reviewable,
          bounty: { autoRelease: true, escrowId: { not: null }, status: unsettled, disputedAt: null },
        },
        select: { id: true },
        take: 20,
      });
      for (const { id } of toQueue) {
        await this.queue(id).catch((e) => this.logger.warn(`queue ${id} failed: ${e?.message}`));
      }

      const due = await this.prisma.submission.findMany({
        where: { releaseAt: { lte: new Date() }, status: reviewable, bounty: { status: unsettled } },
        include: { bounty: true },
        take: 20,
      });
      for (const sub of due) {
        const id = sub.bounty.escrowId as Hex;
        try {
          const escrow = await this.blockchain.getEscrow(id);
          if (escrow?.status !== EscrowStatus.Queued) {
            // Cancelled, paid early, or already executed; the sync reconciles the rest.
            await this.prisma.submission.update({ where: { id: sub.id }, data: { releaseAt: null } });
            continue;
          }
          await this.agent.executeRelease(id);
          this.logger.log(`Executed auto-release for submission ${sub.id}`);
        } catch (e: any) {
          this.logger.warn(`execute ${sub.id} failed, will retry: ${e?.message}`);
        }
      }
    } finally {
      this.running = false;
    }
  }
}
