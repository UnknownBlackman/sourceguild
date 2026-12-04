import { concatHex, createPublicClient, encodeAbiParameters, http, keccak256, parseAbi, type Hex } from 'viem';

/** What /proofs/contribution/:id returns. */
export interface ProofData {
  contributionId: string;
  contributionStatus: 'VALID' | 'VOIDED';
  status: 'queued' | 'pending' | 'anchored';
  types: string[];
  fields: string[];
  values: Record<string, string>;
  registry: string | null;
  registryUrl: string | null;
  chainId: number;
  nextBatchAt?: string;
  leaf?: Hex;
  proof?: Hex[];
  root?: Hex;
  batch?: {
    id: string;
    count: number;
    txHash: string | null;
    txUrl: string | null;
    anchoredAt: string | null;
    chainId: number;
    registry: string | null;
  };
}

const REGISTRY_ABI = parseAbi([
  'function verify(bytes32[] proof, bytes32 root, bytes32 leaf) view returns (bool)',
  'function batches(bytes32 root) view returns ((uint64 anchoredAt, uint32 count, uint32 index))',
]);

const RPC: Record<number, string | undefined> = {
  8453: import.meta.env.VITE_BASE_RPC_URL || 'https://mainnet.base.org',
  84532: import.meta.env.VITE_BASE_SEPOLIA_RPC_URL || 'https://sepolia.base.org',
};

/** OpenZeppelin StandardMerkleTree leaf: keccak256(keccak256(abi.encode(values))). */
export function computeLeaf(types: string[], fields: string[], values: Record<string, string>): Hex {
  const params = types.map((type) => ({ type }));
  const args = fields.map((f, i) => (types[i].startsWith('uint') ? BigInt(values[f]) : values[f]));
  return keccak256(keccak256(encodeAbiParameters(params as any, args as any)));
}

/** Folds a proof with sorted-pair hashing (OpenZeppelin MerkleProof) to get the root. */
export function computeRoot(leaf: Hex, proof: Hex[]): Hex {
  return proof.reduce<Hex>(
    (acc, sibling) => (BigInt(acc) < BigInt(sibling) ? keccak256(concatHex([acc, sibling])) : keccak256(concatHex([sibling, acc]))),
    leaf,
  );
}

export interface CheckResult {
  leafMatches: boolean;
  rootMatches: boolean;
  /** null when the chain can't be reached from the browser. */
  onChain: { verified: boolean; anchoredAt: Date | null } | null;
  onChainError?: string;
}

/**
 * Checks a proof without trusting the API: recomputes the leaf from the contribution's fields,
 * folds the proof up to the root, then asks the registry contract itself.
 */
export async function checkProof(p: ProofData): Promise<CheckResult> {
  const leaf = computeLeaf(p.types, p.fields, p.values);
  const leafMatches = !!p.leaf && leaf === p.leaf;
  const rootMatches = !!p.root && !!p.proof && computeRoot(leaf, p.proof) === p.root;

  const registry = (p.batch?.registry || p.registry) as Hex | null;
  const chainId = p.batch?.chainId ?? p.chainId;
  const rpc = RPC[chainId] ?? (import.meta.env.VITE_PROOF_RPC_URL as string | undefined);
  if (!registry || !rpc || !p.root || !p.proof) return { leafMatches, rootMatches, onChain: null, onChainError: 'No RPC for this chain' };

  try {
    const client = createPublicClient({ transport: http(rpc) });
    const [verified, batch] = await Promise.all([
      client.readContract({ address: registry, abi: REGISTRY_ABI, functionName: 'verify', args: [p.proof, p.root, leaf] }),
      client.readContract({ address: registry, abi: REGISTRY_ABI, functionName: 'batches', args: [p.root] }),
    ]);
    const at = Number((batch as { anchoredAt: bigint }).anchoredAt);
    return { leafMatches, rootMatches, onChain: { verified: verified as boolean, anchoredAt: at ? new Date(at * 1000) : null } };
  } catch (e: any) {
    return { leafMatches, rootMatches, onChain: null, onChainError: e?.shortMessage || e?.message || 'RPC error' };
  }
}
