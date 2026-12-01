import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { encodeFunctionData, decodeFunctionResult, type Address } from 'viem';

// Escrow ABI for getEscrow function
const ESCROW_ABI = [
  {
    name: 'getEscrow',
    type: 'function',
    stateMutability: 'view',
    inputs: [{ name: 'bountyId', type: 'uint256' }],
    outputs: [
      { name: 'token', type: 'address' },
      { name: 'amount', type: 'uint256' },
      { name: 'company', type: 'address' },
      { name: 'contributor', type: 'address' },
      { name: 'isLocked', type: 'bool' },
      { name: 'isReleased', type: 'bool' },
      { name: 'isRefunded', type: 'bool' },
      { name: 'expirationTime', type: 'uint256' },
    ],
  },
] as const;

// TypeScript interface for decoded escrow data
export interface EscrowDetails {
  token: Address;
  amount: bigint;
  company: Address;
  contributor: Address;
  isLocked: boolean;
  isReleased: boolean;
  isRefunded: boolean;
  expirationTime: bigint;
}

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

  async getEscrowDetails(bountyId: string): Promise<EscrowDetails | null> {
    const escrowAddress = this.configService.get<string>('ESCROW_CONTRACT_ADDRESS');
    if (!escrowAddress) {
      return null;
    }

    try {
      // Convert UUID or numeric string to BigInt
      const id = bountyId.includes('-')
        ? BigInt('0x' + bountyId.replace(/-/g, ''))
        : BigInt(bountyId);

      // Encode the function call using viem
      const data = encodeFunctionData({
        abi: ESCROW_ABI,
        functionName: 'getEscrow',
        args: [id],
      });

      // Use fetch for RPC call (avoiding PublicClient type issues)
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

      const json = await response.json();
      if (json.error || !json.result || json.result === '0x') {
        return null;
      }

      // Decode the result using viem
      const decoded = decodeFunctionResult({
        abi: ESCROW_ABI,
        functionName: 'getEscrow',
        data: json.result,
      });

      const [token, amount, company, contributor, isLocked, isReleased, isRefunded, expirationTime] = decoded;

      // Return null if escrow doesn't exist (not locked and zero amount)
      if (!isLocked && amount === 0n) {
        return null;
      }

      return {
        token,
        amount,
        company,
        contributor,
        isLocked,
        isReleased,
        isRefunded,
        expirationTime,
      };
    } catch (error) {
      console.error('Failed to read escrow:', error);
      return null;
    }
  }

  getChainInfo() {
    return {
      id: this.chainId,
      name: this.chainId === 8453 ? 'Base' : 'Base Sepolia',
      rpcUrl: this.rpcUrl,
    };
  }
}
