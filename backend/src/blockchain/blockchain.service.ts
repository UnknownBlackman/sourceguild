import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  decodeFunctionResult,
  encodeAbiParameters,
  encodeFunctionData,
  keccak256,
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
        ],
      },
    ],
  },
] as const;

/** Mirrors BountyEscrow.Status */
export enum EscrowStatus {
  None = 0,
  Locked = 1,
  Disputed = 2,
  Released = 3,
  Refunded = 4,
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

    let json: any;
    try {
      const response = await fetch(this.rpcUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          method: 'eth_call',
          params: [{ to: escrowAddress, data }, 'latest'],
          id: 1,
        }),
      });
      json = await response.json();
    } catch (error) {
      throw new ServiceUnavailableException('Could not reach the blockchain RPC');
    }

    if (json.error || !json.result || json.result === '0x') {
      throw new ServiceUnavailableException('Escrow lookup failed');
    }

    const e = decodeFunctionResult({ abi: ESCROW_ABI, functionName: 'getEscrow', data: json.result });
    if (e.status === EscrowStatus.None) return null;

    return { ...e, status: e.status as EscrowStatus };
  }

  getChainInfo() {
    return {
      id: this.chainId,
      name: this.chainId === 8453 ? 'Base' : 'Base Sepolia',
      rpcUrl: this.rpcUrl,
    };
  }
}
