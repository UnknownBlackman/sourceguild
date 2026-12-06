import { StandardMerkleTree } from '@openzeppelin/merkle-tree';

/**
 * Leaf encoding shared with ContributionRegistry.leafOf (contracts/sourceguild-identity).
 * Changing it breaks every existing proof, so treat it as a versioned format.
 */
export const LEAF_TYPES = ['uint256', 'uint256', 'uint256', 'bytes20', 'uint256', 'uint64', 'uint32'] as const;
export const LEAF_FIELDS = [
  'githubPrId',
  'repoGithubId',
  'prNumber',
  'mergeCommit',
  'authorGithubId',
  'mergedAt',
  'xp',
] as const;

export type LeafValues = [string, string, string, string, string, string, string];

export interface LeafSource {
  githubPrId: bigint | number | string;
  repoGithubId: number;
  prNumber: number;
  mergeCommitSha: string | null;
  authorGithubId: number;
  mergedAt: Date;
  xp: number;
}

const ZERO_BYTES20 = '0x' + '00'.repeat(20);

export function leafValues(c: LeafSource): LeafValues {
  const sha = (c.mergeCommitSha ?? '').toLowerCase();
  return [
    BigInt(c.githubPrId).toString(),
    String(c.repoGithubId),
    String(c.prNumber),
    /^[0-9a-f]{40}$/.test(sha) ? `0x${sha}` : ZERO_BYTES20,
    String(c.authorGithubId),
    String(Math.floor(c.mergedAt.getTime() / 1000)),
    String(c.xp),
  ];
}

/** Values keyed by field name, for display and independent verification. */
export function namedLeaf(values: LeafValues) {
  return Object.fromEntries(LEAF_FIELDS.map((f, i) => [f, values[i]])) as Record<(typeof LEAF_FIELDS)[number], string>;
}

export function buildTree(values: LeafValues[]) {
  return StandardMerkleTree.of(values, [...LEAF_TYPES]);
}
