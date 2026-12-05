import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  decodeEventLog,
  decodeFunctionResult,
  encodeAbiParameters,
  encodeFunctionData,
  formatUnits,
  keccak256,
  parseAbi,
  parseUnits,
  type Address,
  type Hex,
} from 'viem';
import { Currency } from '@prisma/client';

const ESCROW_ABI = [
  {
    name: 'getEscrow',
    type: 'function',
    stateMutability: 'view',
    inputs: [{ name: 'id', type: 'bytes32' }],
    outputs: [
      {
        name: '',
        type: 'tuple',
        components: [
          { name: 'token', type: 'address' },
          { name: 'feeBps', type: 'uint16' },
          { name: 'status', type: 'uint8' },
          { name: 'company', type: 'address' },
          { name: 'expiresAt', type: 'uint64' },
          { name: 'contributor', type: 'address' },
          { name: 'disputedAt', type: 'uint64' },
          { name: 'amount', type: 'uint256' },
          { name: 'autoRelease', type: 'bool' },
          { name: 'releaseAt', type: 'uint64' },
        ],
      },
    ],
  },
] as const;

export const ESCROW_EVENTS_ABI = parseAbi([
  'event FundsLocked(bytes32 indexed id, bytes32 indexed ref, address indexed company, address token, uint256 amount, uint256 expiresAt, bool autoRelease)',
  'event FundsReleased(bytes32 indexed id, address indexed contributor, uint256 payout, uint256 fee)',
  'event FundsRefunded(bytes32 indexed id, address indexed company, uint256 amount)',
  'event BountyExtended(bytes32 indexed id, uint256 newExpiresAt)',
  'event DisputeOpened(bytes32 indexed id)',
  'event DisputeResolved(bytes32 indexed id, address indexed contributor, uint256 contributorPayout, uint256 companyRefund, uint256 fee)',
  'event ReleaseQueued(bytes32 indexed id, address indexed contributor, uint256 releaseAt)',
  'event ReleaseCancelled(bytes32 indexed id, address indexed contributor)',
]);

interface EscrowEventArgs {
  FundsLocked: {
    id: Hex;
    ref: Hex;
    company: Address;
    token: Address;
    amount: bigint;
    expiresAt: bigint;
    autoRelease: boolean;
  };
  FundsReleased: { id: Hex; contributor: Address; payout: bigint; fee: bigint };
  FundsRefunded: { id: Hex; company: Address; amount: bigint };
  BountyExtended: { id: Hex; newExpiresAt: bigint };
  DisputeOpened: { id: Hex };
  DisputeResolved: {
    id: Hex;
    contributor: Address;
    contributorPayout: bigint;
    companyRefund: bigint;
    fee: bigint;
  };
  ReleaseQueued: { id: Hex; contributor: Address; releaseAt: bigint };
  ReleaseCancelled: { id: Hex; contributor: Address };
}

/** A decoded escrow event plus where it happened. */
export type EscrowEvent = {
  [N in keyof EscrowEventArgs]: {
    eventName: N;
    args: EscrowEventArgs[N];
    blockNumber: bigint;
    logIndex: number;
    txHash: Hex;
  };
}[keyof EscrowEventArgs];

/** Mirrors BountyEscrow.Status */
export enum EscrowStatus {
  None = 0,
  Locked = 1,
  Disputed = 2,
  Released = 3,
  Refunded = 4,
  Queued = 5,
}

export interface EscrowDetails {
  token: Address;
  feeBps: number;
  status: EscrowStatus;
  company: Address;
  expiresAt: bigint;
  contributor: Address;
  disputedAt: bigint;
  amount: bigint;
  autoRelease: boolean;
  releaseAt: bigint;
}

/** USDC and USDT on Base both use 6 decimals. */
const TOKEN_DECIMALS = 6;

@Injectable()
export class BlockchainService {
  private rpcUrl: string;
  private chainId: number;

  constructor(private configService: ConfigService) {
    this.chainId = parseInt(configService.get<string>('CHAIN_ID') || '8453');
    this.rpcUrl =
      this.chainId === 8453
        ? configService.get<string>('BASE_RPC_URL') || 'https://mainnet.base.org'
        : configService.get<string>('BASE_TESTNET_RPC_URL') || 'https://sepolia.base.org';
  }

  /** The bytes32 ref the frontend passes to lockFunds for a bounty UUID. */
  static bountyRef(bountyUuid: string): Hex {
    const hex = bountyUuid.replace(/-/g, '').toLowerCase();
    if (!/^[0-9a-f]{32}$/.test(hex)) throw new Error(`Invalid bounty id: ${bountyUuid}`);
    return `0x${hex.padStart(64, '0')}`;
  }

  /** Same derivation as BountyEscrow.escrowId(company, ref). */
  static escrowId(company: string, bountyUuid: string): Hex {
    return keccak256(
      encodeAbiParameters(
        [{ type: 'address' }, { type: 'bytes32' }],
        [company as Address, BlockchainService.bountyRef(bountyUuid)],
      ),
    );
  }

  static toTokenUnits(amount: { toString(): string }): bigint {
    return parseUnits(amount.toString(), TOKEN_DECIMALS);
  }

  /** Token base units → decimal string suitable for a Prisma Decimal column. */
  static fromTokenUnits(units: bigint): string {
    return formatUnits(units, TOKEN_DECIMALS);
  }

  /** Inverse of bountyRef. Returns null for refs that aren't a padded UUID. */
  static refToUuid(ref: Hex): string | null {
    const hex = ref.slice(2).toLowerCase();
    if (hex.length !== 64 || !/^0{32}[0-9a-f]{32}$/.test(hex)) return null;
    const u = hex.slice(32);
    return `${u.slice(0, 8)}-${u.slice(8, 12)}-${u.slice(12, 16)}-${u.slice(16, 20)}-${u.slice(20)}`;
  }

  /** Same split as BountyEscrow._split. */
  static splitFee(amount: bigint, feeBps: number): { payout: bigint; fee: bigint } {
    const fee = (amount * BigInt(feeBps)) / 10_000n;
    return { payout: amount - fee, fee };
  }

  get rpcEndpoint(): string {
    return this.rpcUrl;
  }

  get escrowAddress(): string | undefined {
    return this.configService.get<string>('ESCROW_CONTRACT_ADDRESS');
  }

  tokenAddress(currency: Currency): string | undefined {
    return this.configService.get<string>(
      currency === Currency.USDT ? 'USDT_CONTRACT_ADDRESS' : 'USDC_CONTRACT_ADDRESS',
    );
  }

  /**
   * Reads an escrow from the chain. Returns null if it was never funded.
   * Throws if the contract is not configured or the RPC call fails, so callers
   * never mistake "can't tell" for "not funded".
   */
  async getEscrow(id: Hex): Promise<EscrowDetails | null> {
    const escrowAddress = this.configService.get<string>('ESCROW_CONTRACT_ADDRESS');
    if (!escrowAddress) {
      throw new ServiceUnavailableException('Escrow contract is not configured');
    }

    const data = encodeFunctionData({ abi: ESCROW_ABI, functionName: 'getEscrow', args: [id] });
    const result = await this.rpc<Hex>('eth_call', [{ to: escrowAddress, data }, 'latest']);
    if (!result || result === '0x') {
      throw new ServiceUnavailableException('Escrow lookup failed');
    }

    const e = decodeFunctionResult({ abi: ESCROW_ABI, functionName: 'getEscrow', data: result });
    if (e.status === EscrowStatus.None) return null;

    return { ...e, status: e.status as EscrowStatus };
  }

  async getBlockNumber(): Promise<bigint> {
    return BigInt(await this.rpc<Hex>('eth_blockNumber', []));
  }

  /** Decoded escrow events in [fromBlock, toBlock], in chain order. */
  async getEscrowEvents(fromBlock: bigint, toBlock: bigint): Promise<EscrowEvent[]> {
    const address = this.escrowAddress;
    if (!address) throw new ServiceUnavailableException('Escrow contract is not configured');

    const logs = await this.rpc<any[]>('eth_getLogs', [
      { address, fromBlock: `0x${fromBlock.toString(16)}`, toBlock: `0x${toBlock.toString(16)}` },
    ]);

    const events: EscrowEvent[] = [];
    for (const log of logs) {
      if (log.removed) continue;
      try {
        const decoded: any = decodeEventLog({ abi: ESCROW_EVENTS_ABI, data: log.data, topics: log.topics });
        events.push({
          ...decoded,
          blockNumber: BigInt(log.blockNumber),
          logIndex: Number(log.logIndex),
          txHash: log.transactionHash,
        } as EscrowEvent);
      } catch {
        // Not one of ours (e.g. Ownable events); ignore.
      }
    }
    return events.sort((a, b) =>
      a.blockNumber === b.blockNumber ? a.logIndex - b.logIndex : a.blockNumber < b.blockNumber ? -1 : 1,
    );
  }

  private async rpc<T>(method: string, params: unknown[]): Promise<T> {
    let json: any;
    try {
      const response = await fetch(this.rpcUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', method, params, id: 1 }),
      });
      json = await response.json();
    } catch {
      throw new ServiceUnavailableException('Could not reach the blockchain RPC');
    }
    if (json.error) {
      throw new ServiceUnavailableException(`RPC ${method} failed: ${json.error.message ?? 'unknown error'}`);
    }
    return json.result as T;
  }

  getChainInfo() {
    return {
      id: this.chainId,
      name: this.chainId === 8453 ? 'Base' : 'Base Sepolia',
      rpcUrl: this.rpcUrl,
    };
  }
}
