import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { BlockchainService } from '../blockchain/blockchain.service';
import { EscrowEventHandler } from './escrow-event.handler';

/**
 * Polls the BountyEscrow contract for events and applies them to the database,
 * so on-chain state (funding, payouts, refunds, extensions, disputes) is reflected
 * even when the frontend never reports it.
 *
 * Env:
 *   ESCROW_SYNC_ENABLED      "false" to disable (default: on when ESCROW_CONTRACT_ADDRESS is set)
 *   ESCROW_START_BLOCK       block the contract was deployed at (first run only; default: current head)
 *   ESCROW_CONFIRMATIONS     blocks to wait before trusting a log (default 5; guards against reorgs)
 *   ESCROW_SYNC_INTERVAL_MS  poll interval (default 15000)
 *   ESCROW_LOG_RANGE         max blocks per eth_getLogs call (default 1000; public RPCs cap this)
 */
@Injectable()
export class EscrowSyncService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(EscrowSyncService.name);
  private timer?: NodeJS.Timeout;
  private running = false;
  private stopped = false;

  constructor(
    private config: ConfigService,
    private prisma: PrismaService,
    private blockchain: BlockchainService,
    private handler: EscrowEventHandler,
  ) {}

  private get cursorId() {
    return `escrow:${this.blockchain.getChainInfo().id}:${this.blockchain.escrowAddress?.toLowerCase()}`;
  }

  private num(key: string, fallback: number, min = 1) {
    const raw = this.config.get<string>(key);
    const v = raw === undefined || raw === '' ? NaN : Number(raw);
    return Number.isInteger(v) && v >= min ? v : fallback;
  }

  onApplicationBootstrap() {
    if (!this.blockchain.escrowAddress || this.config.get('ESCROW_SYNC_ENABLED') === 'false') {
      this.logger.log('Escrow sync disabled');
      return;
    }
    this.schedule(0);
  }

  onModuleDestroy() {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
  }

  private schedule(delay: number) {
    if (this.stopped) return;
    this.timer = setTimeout(async () => {
      let caughtUp = true;
      try {
        caughtUp = await this.syncOnce();
      } catch (err: any) {
        this.logger.warn(`Escrow sync failed, will retry: ${err?.message ?? err}`);
      }
      // Keep going immediately while backfilling; otherwise wait for new blocks.
      this.schedule(caughtUp ? this.num('ESCROW_SYNC_INTERVAL_MS', 15_000) : 0);
    }, delay);
  }

  /**
   * Processes one batch of blocks. Returns true once caught up with the chain head.
   * Public for tests and manual triggering.
   */
  async syncOnce(): Promise<boolean> {
    if (this.running) return true;
    this.running = true;
    try {
      const confirmations = BigInt(this.num('ESCROW_CONFIRMATIONS', 5, 0));
      const range = BigInt(this.num('ESCROW_LOG_RANGE', 1000));
      const head = (await this.blockchain.getBlockNumber()) - confirmations;

      const cursor = await this.prisma.chainCursor.findUnique({ where: { id: this.cursorId } });
      let last: bigint;
      if (cursor) {
        last = cursor.blockNumber;
      } else {
        const start = this.config.get<string>('ESCROW_START_BLOCK');
        last = start ? BigInt(start) - 1n : head;
        if (!start) {
          this.logger.warn('ESCROW_START_BLOCK not set; syncing from the current block only');
        }
        await this.prisma.chainCursor.create({ data: { id: this.cursorId, blockNumber: last } });
      }

      if (last >= head) return true;
      const from = last + 1n;
      const to = from + range - 1n < head ? from + range - 1n : head;

      const events = await this.blockchain.getEscrowEvents(from, to);
      for (const event of events) {
        // A DB error here throws and the batch is retried; handlers are idempotent.
        await this.handler.handle(event);
      }

      // Compare-and-set, so a second instance processing the same range can't move the cursor back.
      await this.prisma.chainCursor.updateMany({
        where: { id: this.cursorId, blockNumber: last },
        data: { blockNumber: to },
      });
      if (events.length) {
        this.logger.log(`Applied ${events.length} escrow event(s) from blocks ${from}-${to}`);
      }
      return to >= head;
    } finally {
      this.running = false;
    }
  }
}
