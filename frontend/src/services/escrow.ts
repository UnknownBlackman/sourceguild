import { writeContract, waitForTransactionReceipt, readContract } from '@wagmi/core';
import { parseUnits, type Address } from 'viem';

// review: Use .env addresses, and do not hardcode
// Contract addresses on Base Sepolia
export const BOUNTY_ESCROW_ADDRESS = '0x9f070843e9a64cce293acde7c3fd4ad4ff704e8a' as Address;

// Mock USDC - We'll deploy this or use an existing testnet USDC
// For now, using a placeholder - will be updated after deploying MockUSDC
export const USDC_ADDRESS = '0x036CbD53842c5426634e7929541eC2318f3dCF7e' as Address; // Base Sepolia USDC

// USDC has 6 decimals
export const USDC_DECIMALS = 6;

// ERC20 ABI (minimal for approve and allowance)
export const ERC20_ABI = [
  {
    name: 'approve',
    type: 'function',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'spender', type: 'address' },
      { name: 'amount', type: 'uint256' },
    ],
    outputs: [{ type: 'bool' }],
  },
  {
    name: 'allowance',
    type: 'function',
    stateMutability: 'view',
    inputs: [
      { name: 'owner', type: 'address' },
      { name: 'spender', type: 'address' },
    ],
    outputs: [{ type: 'uint256' }],
  },
  {
    name: 'balanceOf',
    type: 'function',
    stateMutability: 'view',
    inputs: [{ name: 'account', type: 'address' }],
    outputs: [{ type: 'uint256' }],
  },
] as const;

// BountyEscrow ABI (minimal for lockFunds)
export const BOUNTY_ESCROW_ABI = [
  {
    name: 'lockFunds',
    type: 'function',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'token', type: 'address' },
      { name: 'amount', type: 'uint256' },
      { name: 'bountyId', type: 'uint256' },
      { name: 'duration', type: 'uint256' },
    ],
    outputs: [],
  },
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
  {
    name: 'refund',
    type: 'function',
    stateMutability: 'nonpayable',
    inputs: [{ name: 'bountyId', type: 'uint256' }],
    outputs: [],
  },
  {
    name: 'extendBounty',
    type: 'function',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'bountyId', type: 'uint256' },
      { name: 'extraTime', type: 'uint256' },
    ],
    outputs: [],
  },
] as const;

/**
 * Convert a human-readable amount to USDC's 6-decimal format
 */
export function toUSDCAmount(amount: number): bigint {
  return parseUnits(amount.toString(), USDC_DECIMALS);
}

/**
 * Approve BountyEscrow to spend USDC
 */
export async function approveUSDC(
  config: any,
  amount: bigint
): Promise<`0x${string}`> {
  const hash = await writeContract(config, {
    address: USDC_ADDRESS,
    abi: ERC20_ABI,
    functionName: 'approve',
    args: [BOUNTY_ESCROW_ADDRESS, amount],
  });

  // Wait for confirmation
  await waitForTransactionReceipt(config, { hash });

  return hash;
}

/**
 * Check current allowance for BountyEscrow
 */
export async function checkAllowance(
  config: any,
  ownerAddress: Address
): Promise<bigint> {
  return readContract(config, {
    address: USDC_ADDRESS,
    abi: ERC20_ABI,
    functionName: 'allowance',
    args: [ownerAddress, BOUNTY_ESCROW_ADDRESS],
  });
}

/**
 * Check USDC balance of an address
 */
export async function checkBalance(
  config: any,
  address: Address
): Promise<bigint> {
  return readContract(config, {
    address: USDC_ADDRESS,
    abi: ERC20_ABI,
    functionName: 'balanceOf',
    args: [address],
  });
}

/**
 * Helper to convert UUID or number string to BigInt
 */
function uuidToUint256(bountyId: string | bigint): bigint {
  if (typeof bountyId === 'bigint') return bountyId;
  // If it's a UUID (contains dashes), treat as hex
  if (bountyId.includes('-')) {
    return BigInt('0x' + bountyId.replace(/-/g, ''));
  }
  // Otherwise treat as decimal number string
  return BigInt(bountyId);
}

/**
 * Lock funds in BountyEscrow for a bounty
 */
export async function lockFunds(
  config: any,
  amount: bigint,
  bountyId: string | bigint,
  durationInSeconds: number
): Promise<`0x${string}`> {
  const hash = await writeContract(config, {
    address: BOUNTY_ESCROW_ADDRESS,
    abi: BOUNTY_ESCROW_ABI,
    functionName: 'lockFunds',
    args: [USDC_ADDRESS, amount, uuidToUint256(bountyId), BigInt(durationInSeconds)],
  });

  // Wait for confirmation
  await waitForTransactionReceipt(config, { hash });

  return hash;
}

/**
 * Full escrow flow: approve + lock in one operation
 */
export async function approveAndLockFunds(
  config: any,
  amount: number,
  bountyId: string | bigint,
  durationInDays: number,
  onApprovalStart?: () => void,
  onApprovalComplete?: (hash: `0x${string}`) => void,
  onLockStart?: () => void,
  onLockComplete?: (hash: `0x${string}`) => void
): Promise<{ approvalHash: `0x${string}`; lockHash: `0x${string}` }> {
  const amountInWei = toUSDCAmount(amount);
  const durationInSeconds = durationInDays * 24 * 60 * 60;

  // Step 1: Approve
  onApprovalStart?.();
  const approvalHash = await approveUSDC(config, amountInWei);
  onApprovalComplete?.(approvalHash);

  // Step 2: Lock funds
  onLockStart?.();
  const lockHash = await lockFunds(config, amountInWei, bountyId, durationInSeconds);
  onLockComplete?.(lockHash);

  return { approvalHash, lockHash };
}

/**
 * Refund locked funds from escrow (only after expiration)
 */
export async function refundFunds(
  config: any,
  bountyId: string | bigint
): Promise<`0x${string}`> {
  const hash = await writeContract(config, {
    address: BOUNTY_ESCROW_ADDRESS,
    abi: BOUNTY_ESCROW_ABI,
    functionName: 'refund',
    args: [uuidToUint256(bountyId)],
  });

  // Wait for confirmation
  await waitForTransactionReceipt(config, { hash });

  return hash;
}

/**
 * Extend bounty expiration time on chain
 */
export async function extendBountyOnChain(
  config: any,
  bountyId: string | bigint,
  additionalDays: number
): Promise<`0x${string}`> {
  const additionalSeconds = additionalDays * 24 * 60 * 60;
  const hash = await writeContract(config, {
    address: BOUNTY_ESCROW_ADDRESS,
    abi: BOUNTY_ESCROW_ABI,
    functionName: 'extendBounty',
    args: [uuidToUint256(bountyId), BigInt(additionalSeconds)],
  });

  // Wait for confirmation
  await waitForTransactionReceipt(config, { hash });

  return hash;
}
