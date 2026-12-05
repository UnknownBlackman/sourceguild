import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  createPublicClient,
  createWalletClient,
  decodeEventLog,
  defineChain,
  http,
  parseAbi,
  type Address,
  type Hex,
  type Log,
  type PublicClient,
  type WalletClient,
} from 'viem';
import { privateKeyToAccount, type PrivateKeyAccount } from 'viem/accounts';
import { BlockchainService } from '../blockchain/blockchain.service';

export const PASS_ABI = parseAbi([
  'function mint((address to, uint256 githubId, string login, uint32 xp, uint8 level, uint8 tier, uint256 deadline) v, bytes signature) returns (uint256)',
  'function syncBatch(uint256[] tokenIds, uint32[] xps, uint8[] levels, uint8[] tiers)',
  'function passOfGithub(uint256 githubId) view returns (uint256)',
  'function balanceOf(address owner) view returns (uint256)',
  'function tokenURI(uint256 tokenId) view returns (string)',
  'event PassMinted(uint256 indexed tokenId, address indexed owner, uint256 indexed githubId, uint32 xp, uint8 level, uint8 tier)',
  'event PassSynced(uint256 indexed tokenId, uint32 xp, uint8 level, uint8 tier)',
  'event PassBurned(uint256 indexed tokenId, uint256 indexed githubId)',
]);

export const POOL_ABI = parseAbi([
  'function donate() payable',
  'function fundSyncer(uint256 amount)',
  'function totalDonated() view returns (uint256)',
  'event Donated(address indexed donor, uint256 amount, uint256 totalDonated)',
]);

/** Must match GuildPass's EIP712 constructor arguments. */
export const PASS_DOMAIN = { name: 'SourceGuild Guild Pass', version: '1' } as const;

export const VOUCHER_TYPES = {
  MintVoucher: [
    { name: 'to', type: 'address' },
    { name: 'githubId', type: 'uint256' },
    { name: 'login', type: 'string' },
    { name: 'xp', type: 'uint32' },
    { name: 'level', type: 'uint8' },
    { name: 'tier', type: 'uint8' },
    { name: 'deadline', type: 'uint256' },
  ],
} as const;

export interface MintVoucher {
  to: Address;
  githubId: bigint;
  login: string;
  xp: number;
  level: number;
  tier: number;
  deadline: bigint;
}

export type PassEvent =
  | { kind: 'minted'; tokenId: bigint; owner: Address; githubId: bigint; xp: number; level: number; tier: number; tx: Hex }
  | { kind: 'synced'; tokenId: bigint; xp: number; level: number; tier: number; tx: Hex }
  | { kind: 'burned'; tokenId: bigint; githubId: bigint; tx: Hex }
  | { kind: 'donated'; donor: Address; amount: bigint; tx: Hex; logIndex: number };

/**
 * GuildPass and SponsorPool on-chain access.
 *
 * Env: GUILD_PASS_ADDRESS, SPONSOR_POOL_ADDRESS,
 *      PASS_ISSUER_PRIVATE_KEY (signs mint vouchers; never sends transactions),
 *      PASS_SYNCER_PRIVATE_KEY (sends syncBatch; topped up from SponsorPool).
 */
@Injectable()
export class PassChainService {
  private readonly logger = new Logger(PassChainService.name);
  readonly client: PublicClient;
  readonly chainId: number;
  readonly pass?: Address;
  readonly pool?: Address;
  private issuer?: PrivateKeyAccount;
  private syncerAccount?: PrivateKeyAccount;
  private syncerWallet?: WalletClient;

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

    const addr = (k: string) => {
      const v = config.get<string>(k);
      return v && /^0x[0-9a-fA-F]{40}$/.test(v) ? (v as Address) : undefined;
    };
    this.pass = addr('GUILD_PASS_ADDRESS');
    this.pool = addr('SPONSOR_POOL_ADDRESS');

    const issuerKey = config.get<string>('PASS_ISSUER_PRIVATE_KEY');
    if (issuerKey) this.issuer = privateKeyToAccount(issuerKey as Hex);
    const syncerKey = config.get<string>('PASS_SYNCER_PRIVATE_KEY');
    if (syncerKey) {
      this.syncerAccount = privateKeyToAccount(syncerKey as Hex);
      this.syncerWallet = createWalletClient({ account: this.syncerAccount, chain, transport: http(rpcUrl) });
    }
    if (this.pass) this.logger.log(`Guild Pass ${this.pass} (issuer ${this.issuer?.address ?? 'none'}, syncer ${this.syncerAccount?.address ?? 'none'})`);
  }

  get canIssue() {
    return !!this.pass && !!this.issuer;
  }

  get canSync() {
    return !!this.pass && !!this.syncerWallet;
  }

  get issuerAddress() {
    return this.issuer?.address;
  }

  get syncerAddress() {
    return this.syncerAccount?.address;
  }

  async signVoucher(v: MintVoucher): Promise<Hex> {
    if (!this.canIssue) throw new Error('Guild Pass minting is not configured');
    return this.issuer!.signTypedData({
      domain: { ...PASS_DOMAIN, chainId: this.chainId, verifyingContract: this.pass! },
      types: VOUCHER_TYPES,
      primaryType: 'MintVoucher',
      message: v,
    });
  }

  // Casts: viem's parameter types need strictNullChecks, which this project has off.
  async passOfGithub(githubId: number): Promise<bigint> {
    return (await this.client.readContract({ address: this.pass!, abi: PASS_ABI, functionName: 'passOfGithub', args: [BigInt(githubId)] } as any)) as bigint;
  }

  async balanceOf(owner: Address): Promise<bigint> {
    return (await this.client.readContract({ address: this.pass!, abi: PASS_ABI, functionName: 'balanceOf', args: [owner] } as any)) as bigint;
  }

  async balance(address: Address | undefined): Promise<bigint | null> {
    return address ? this.client.getBalance({ address }) : null;
  }

  /** Sends one syncBatch and waits for it. Returns the tx hash. */
  async syncBatch(rows: { tokenId: bigint; xp: number; level: number; tier: number }[]): Promise<Hex> {
    if (!this.canSync) throw new Error('Guild Pass syncing is not configured');
    const hash = await this.syncerWallet!.writeContract({
      address: this.pass!,
      abi: PASS_ABI,
      functionName: 'syncBatch',
      args: [rows.map((r) => r.tokenId), rows.map((r) => r.xp), rows.map((r) => r.level), rows.map((r) => r.tier)],
      account: this.syncerAccount!,
      chain: this.syncerWallet!.chain,
    } as any);
    const receipt = await this.client.waitForTransactionReceipt({ hash, timeout: 180_000 });
    if (receipt.status !== 'success') throw new Error(`syncBatch reverted (tx ${hash})`);
    return hash;
  }

  async latestBlock(): Promise<bigint> {
    return this.client.getBlockNumber();
  }

  /** Pass and pool events in [from, to]. */
  async events(from: bigint, to: bigint): Promise<PassEvent[]> {
    const addresses = [this.pass, this.pool].filter(Boolean) as Address[];
    if (!addresses.length) return [];
    const logs = await this.client.getLogs({ address: addresses, fromBlock: from, toBlock: to });
    return logs.map((l) => this.decode(l as any)).filter((e): e is PassEvent => !!e);
  }

  /** Events from one transaction, e.g. right after a user's mint. */
  async eventsInTx(hash: Hex): Promise<PassEvent[]> {
    const receipt = await this.client.getTransactionReceipt({ hash });
    return receipt.logs.map((l) => this.decode(l as any)).filter((e): e is PassEvent => !!e);
  }

  private decode(log: Log & { topics: [Hex, ...Hex[]] | [] }): PassEvent | null {
    const address = log.address.toLowerCase();
    const tx = log.transactionHash as Hex;
    try {
      if (this.pass && address === this.pass.toLowerCase()) {
        const e: any = decodeEventLog({ abi: PASS_ABI, data: log.data, topics: log.topics });
        if (e.eventName === 'PassMinted') return { kind: 'minted', tx, ...e.args };
        if (e.eventName === 'PassSynced') return { kind: 'synced', tx, ...e.args };
        if (e.eventName === 'PassBurned') return { kind: 'burned', tx, ...e.args };
      }
      if (this.pool && address === this.pool.toLowerCase()) {
        const e: any = decodeEventLog({ abi: POOL_ABI, data: log.data, topics: log.topics });
        if (e.eventName === 'Donated') return { kind: 'donated', tx, logIndex: Number(log.logIndex), donor: e.args.donor, amount: e.args.amount };
      }
    } catch {
      // Not one of ours (Transfer, Locked, MetadataUpdate, role events…).
    }
    return null;
  }

  explorer(kind: 'tx' | 'address' | 'token', value: string, tokenId?: string): string | null {
    const base = { 8453: 'https://basescan.org', 84532: 'https://sepolia.basescan.org' }[this.chainId];
    if (!base) return null;
    return kind === 'token' ? `${base}/nft/${value}/${tokenId}` : `${base}/${kind}/${value}`;
  }
}
