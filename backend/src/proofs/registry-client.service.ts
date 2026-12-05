import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  createPublicClient,
  createWalletClient,
  defineChain,
  http,
  parseAbi,
  type Address,
  type Hex,
  type PublicClient,
  type WalletClient,
} from 'viem';
import { privateKeyToAccount, type PrivateKeyAccount } from 'viem/accounts';
import { BlockchainService } from '../blockchain/blockchain.service';

export const REGISTRY_ABI = parseAbi([
  'function anchor(bytes32 root, uint32 count)',
  'function isAnchored(bytes32 root) view returns (bool)',
  'function batches(bytes32 root) view returns ((uint64 anchoredAt, uint32 count, uint32 index))',
  'function verify(bytes32[] proof, bytes32 root, bytes32 leaf) view returns (bool)',
]);

/**
 * Talks to ContributionRegistry. Reads need only the address; anchoring needs the recorder key,
 * a hot wallet holding a little ETH for gas that can do nothing but anchor roots.
 *
 * Env: CONTRIBUTION_REGISTRY_ADDRESS, RECORDER_PRIVATE_KEY. Chain and RPC come from BlockchainService.
 */
@Injectable()
export class RegistryClientService {
  private readonly logger = new Logger(RegistryClientService.name);
  private account?: PrivateKeyAccount;
  private wallet?: WalletClient;
  private client: PublicClient;
  readonly address?: Address;
  readonly chainId: number;

  constructor(config: ConfigService, blockchain: BlockchainService) {
    const { id, name, rpcUrl } = blockchain.getChainInfo();
    this.chainId = id;
    const chain = defineChain({
      id,
      name,
      nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
      rpcUrls: { default: { http: [rpcUrl] } },
    });
    this.client = createPublicClient({ chain, transport: http(rpcUrl) }) as PublicClient;

    const address = config.get<string>('CONTRIBUTION_REGISTRY_ADDRESS');
    if (address && /^0x[0-9a-fA-F]{40}$/.test(address)) this.address = address as Address;

    const key = config.get<string>('RECORDER_PRIVATE_KEY');
    if (key) {
      this.account = privateKeyToAccount(key as Hex);
      this.wallet = createWalletClient({ account: this.account, chain, transport: http(rpcUrl) });
      this.logger.log(`Proof recorder ${this.account.address} ready`);
    }
  }

  /** Can read proofs from chain. */
  get readable(): boolean {
    return !!this.address;
  }

  /** Can anchor new batches. */
  get enabled(): boolean {
    return !!this.address && !!this.wallet;
  }

  get recorder(): Address | undefined {
    return this.account?.address;
  }

  async recorderBalance(): Promise<bigint | null> {
    if (!this.account) return null;
    return this.client.getBalance({ address: this.account.address });
  }

  async isAnchored(root: Hex): Promise<boolean> {
    // Cast: viem's parameter types need strictNullChecks, which this project has off.
    const anchored = await this.client.readContract({
      address: this.address!,
      abi: REGISTRY_ABI,
      functionName: 'isAnchored',
      args: [root],
    } as any);
    return anchored as boolean;
  }

  /** Sends the anchor transaction and returns its hash without waiting. */
  async sendAnchor(root: Hex, count: number): Promise<Hex> {
    if (!this.enabled) throw new Error('Proof recorder is not configured');
    return this.wallet!.writeContract({
      address: this.address!,
      abi: REGISTRY_ABI,
      functionName: 'anchor',
      args: [root, count],
      account: this.account!,
      chain: this.wallet!.chain,
    });
  }

  /** Waits for a sent anchor transaction; returns the block time, or throws if it reverted. */
  async confirm(hash: Hex): Promise<Date> {
    const receipt = await this.client.waitForTransactionReceipt({ hash, timeout: 180_000 });
    if (receipt.status !== 'success') throw new Error(`anchor reverted (tx ${hash})`);
    const block = await this.client.getBlock({ blockNumber: receipt.blockNumber });
    return new Date(Number(block.timestamp) * 1000);
  }

  explorerTx(hash: string): string | null {
    const base = EXPLORERS[this.chainId];
    return base ? `${base}/tx/${hash}` : null;
  }

  explorerAddress(address: string): string | null {
    const base = EXPLORERS[this.chainId];
    return base ? `${base}/address/${address}` : null;
  }
}

const EXPLORERS: Record<number, string> = {
  8453: 'https://basescan.org',
  84532: 'https://sepolia.basescan.org',
};
