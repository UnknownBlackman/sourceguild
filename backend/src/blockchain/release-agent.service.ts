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
import { BlockchainService } from './blockchain.service';

const AGENT_ABI = parseAbi([
  'function queueRelease(bytes32 id, address contributor)',
  'function executeRelease(bytes32 id)',
]);

/**
 * The backend's hot wallet. It is the escrow's `releaseAgent`, which can only:
 *  - queue a payout for escrows whose company opted into auto-release (company can veto for 24h), and
 *  - execute queued payouts once the veto window has passed (anyone can do this).
 * It cannot release, refund, or redirect funds otherwise. Fund it with a little ETH for gas only.
 *
 * Env: RELEASE_AGENT_PRIVATE_KEY (unset = auto-release disabled).
 */
@Injectable()
export class ReleaseAgentService {
  private readonly logger = new Logger(ReleaseAgentService.name);
  private account?: PrivateKeyAccount;
  private wallet?: WalletClient;
  private publicClient?: PublicClient;

  constructor(
    config: ConfigService,
    private blockchain: BlockchainService,
  ) {
    const key = config.get<string>('RELEASE_AGENT_PRIVATE_KEY');
    if (!key) return;

    const { id, name, rpcUrl } = blockchain.getChainInfo();
    const chain = defineChain({
      id,
      name,
      nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
      rpcUrls: { default: { http: [rpcUrl] } },
    });
    this.account = privateKeyToAccount(key as Hex);
    this.wallet = createWalletClient({ account: this.account, chain, transport: http(rpcUrl) });
    this.publicClient = createPublicClient({ chain, transport: http(rpcUrl) }) as PublicClient;
    this.logger.log(`Release agent ${this.account.address} ready`);
  }

  get enabled(): boolean {
    return !!this.wallet && !!this.blockchain.escrowAddress;
  }

  get address(): Address | undefined {
    return this.account?.address;
  }

  queueRelease(escrowId: Hex, contributor: Address): Promise<Hex> {
    return this.send('queueRelease', [escrowId, contributor]);
  }

  executeRelease(escrowId: Hex): Promise<Hex> {
    return this.send('executeRelease', [escrowId]);
  }

  private async send(functionName: 'queueRelease' | 'executeRelease', args: readonly unknown[]): Promise<Hex> {
    if (!this.enabled) throw new Error('Release agent is not configured');
    const hash = await this.wallet!.writeContract({
      address: this.blockchain.escrowAddress as Address,
      abi: AGENT_ABI,
      functionName,
      args: args as any,
      account: this.account!,
      chain: this.wallet!.chain,
    });
    const receipt = await this.publicClient!.waitForTransactionReceipt({ hash });
    if (receipt.status !== 'success') throw new Error(`${functionName} reverted (tx ${hash})`);
    return hash;
  }
}
