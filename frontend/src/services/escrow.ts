import { writeContract, waitForTransactionReceipt, readContract, getAccount } from '@wagmi/core';
import { encodeAbiParameters, encodeFunctionData, formatUnits, keccak256, parseUnits, type Address, type Hex } from 'viem';

// Defaults are the Base Sepolia deployment; override per environment in .env.
export const BOUNTY_ESCROW_ADDRESS = (import.meta.env.VITE_ESCROW_CONTRACT ||
  '0x0000000000000000000000000000000000000000') as Address;

export const TOKEN_ADDRESSES: Record<'USDC' | 'USDT', Address> = {
  USDC: (import.meta.env.VITE_USDC_CONTRACT || '0x036CbD53842c5426634e7929541eC2318f3dCF7e') as Address,
  USDT: (import.meta.env.VITE_USDT_CONTRACT || '0x0000000000000000000000000000000000000000') as Address,
};

/** USDC and USDT on Base both use 6 decimals. */
export const TOKEN_DECIMALS = 6;

export type Currency = keyof typeof TOKEN_ADDRESSES;

/** Mirrors BountyEscrow.Status */
export enum EscrowStatus {
  None = 0,
  Locked = 1,
  Disputed = 2,
  Released = 3,
  Refunded = 4,
  Queued = 5, // auto-release queued after a PR merge; executable after releaseAt
}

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

export const BOUNTY_ESCROW_ABI = [
  {
    name: 'lockFunds',
    type: 'function',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'token', type: 'address' },
      { name: 'amount', type: 'uint256' },
      { name: 'ref', type: 'bytes32' },
      { name: 'duration', type: 'uint256' },
      { name: 'autoRelease', type: 'bool' },
    ],
    outputs: [{ name: 'id', type: 'bytes32' }],
  },
  {
    name: 'release',
    type: 'function',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'id', type: 'bytes32' },
      { name: 'contributor', type: 'address' },
    ],
    outputs: [],
  },
  {
    name: 'refund',
    type: 'function',
    stateMutability: 'nonpayable',
    inputs: [{ name: 'id', type: 'bytes32' }],
    outputs: [],
  },
  {
    name: 'extend',
    type: 'function',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'id', type: 'bytes32' },
      { name: 'extraTime', type: 'uint256' },
    ],
    outputs: [],
  },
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
  {
    name: 'cancelQueuedRelease',
    type: 'function',
    stateMutability: 'nonpayable',
    inputs: [{ name: 'id', type: 'bytes32' }],
    outputs: [],
  },
  {
    name: 'executeRelease',
    type: 'function',
    stateMutability: 'nonpayable',
    inputs: [{ name: 'id', type: 'bytes32' }],
    outputs: [],
  },
  {
    name: 'openDispute',
    type: 'function',
    stateMutability: 'nonpayable',
    inputs: [{ name: 'id', type: 'bytes32' }],
    outputs: [],
  },
  {
    name: 'resolveDispute',
    type: 'function',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'id', type: 'bytes32' },
      { name: 'contributor', type: 'address' },
      { name: 'contributorAmount', type: 'uint256' },
    ],
    outputs: [],
  },
  {
    name: 'owner',
    type: 'function',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ type: 'address' }],
  },
  {
    name: 'DISPUTE_WINDOW',
    type: 'function',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ type: 'uint256' }],
  },
] as const;

export function toTokenUnits(amount: number): bigint {
  return parseUnits(amount.toString(), TOKEN_DECIMALS);
}

/** Bounty UUID → bytes32 ref passed to lockFunds. Must match the backend's BlockchainService.bountyRef. */
export function bountyRef(bountyId: string): Hex {
  const hex = bountyId.replace(/-/g, '').toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(hex)) throw new Error(`Invalid bounty id: ${bountyId}`);
  return `0x${hex.padStart(64, '0')}`;
}

/** Same derivation as BountyEscrow.escrowId(company, ref). */
export function escrowId(company: Address, bountyId: string): Hex {
  return keccak256(
    encodeAbiParameters([{ type: 'address' }, { type: 'bytes32' }], [company, bountyRef(bountyId)]),
  );
}

/** Escrow id for a bounty funded by the currently connected wallet. */
function connectedEscrowId(config: any, bountyId: string): Hex {
  const { address } = getAccount(config);
  if (!address) throw new Error('Connect the wallet that funded this bounty');
  return escrowId(address, bountyId);
}

async function send(config: any, request: Parameters<typeof writeContract>[1]): Promise<Hex> {
  const hash = await writeContract(config, request);
  const receipt = await waitForTransactionReceipt(config, { hash });
  if (receipt.status !== 'success') throw new Error('Transaction reverted');
  return hash;
}

export async function checkAllowance(config: any, currency: Currency, owner: Address): Promise<bigint> {
  return readContract(config, {
    address: TOKEN_ADDRESSES[currency],
    abi: ERC20_ABI,
    functionName: 'allowance',
    args: [owner, BOUNTY_ESCROW_ADDRESS],
  });
}

export async function checkBalance(config: any, currency: Currency, address: Address): Promise<bigint> {
  return readContract(config, {
    address: TOKEN_ADDRESSES[currency],
    abi: ERC20_ABI,
    functionName: 'balanceOf',
    args: [address],
  });
}

/**
 * Fund a bounty: approve the token (if needed), then lock it in escrow.
 */
export async function approveAndLockFunds(
  config: any,
  amount: number,
  currency: Currency,
  bountyId: string,
  durationInDays: number,
  autoRelease: boolean,
  onApprovalStart?: () => void,
  onApprovalComplete?: (hash: Hex | null) => void,
  onLockStart?: () => void,
  onLockComplete?: (hash: Hex) => void,
): Promise<{ approvalHash: Hex | null; lockHash: Hex }> {
  const { address } = getAccount(config);
  if (!address) throw new Error('Wallet not connected');

  const token = TOKEN_ADDRESSES[currency];
  const units = toTokenUnits(amount);
  const durationInSeconds = BigInt(durationInDays * 24 * 60 * 60);

  onApprovalStart?.();
  let approvalHash: Hex | null = null;
  if ((await checkAllowance(config, currency, address)) < units) {
    approvalHash = await send(config, {
      address: token,
      abi: ERC20_ABI,
      functionName: 'approve',
      args: [BOUNTY_ESCROW_ADDRESS, units],
    });
  }
  onApprovalComplete?.(approvalHash);

  onLockStart?.();
  const lockHash = await send(config, {
    address: BOUNTY_ESCROW_ADDRESS,
    abi: BOUNTY_ESCROW_ABI,
    functionName: 'lockFunds',
    args: [token, units, bountyRef(bountyId), durationInSeconds, autoRelease],
  });
  onLockComplete?.(lockHash);

  return { approvalHash, lockHash };
}

/** Approve a contributor and pay them. Must be sent from the wallet that funded the bounty. */
export async function releaseFunds(config: any, bountyId: string, contributor: Address): Promise<Hex> {
  return send(config, {
    address: BOUNTY_ESCROW_ADDRESS,
    abi: BOUNTY_ESCROW_ABI,
    functionName: 'release',
    args: [connectedEscrowId(config, bountyId), contributor],
  });
}

/** Reclaim funds. Allowed from expiry + DISPUTE_WINDOW (3 days) onward. */
export async function refundFunds(config: any, bountyId: string): Promise<Hex> {
  return send(config, {
    address: BOUNTY_ESCROW_ADDRESS,
    abi: BOUNTY_ESCROW_ABI,
    functionName: 'refund',
    args: [connectedEscrowId(config, bountyId)],
  });
}

/**
 * Veto a queued auto-release. The escrow goes to the platform arbiter, not back to you.
 * Must be sent from the wallet that funded the bounty.
 */
export async function cancelQueuedRelease(config: any, bountyId: string): Promise<Hex> {
  return send(config, {
    address: BOUNTY_ESCROW_ADDRESS,
    abi: BOUNTY_ESCROW_ABI,
    functionName: 'cancelQueuedRelease',
    args: [connectedEscrowId(config, bountyId)],
  });
}

/** Pay out a queued release whose veto window has passed. Anyone can send this. */
export async function executeQueuedRelease(config: any, escrowIdHex: Hex): Promise<Hex> {
  return send(config, {
    address: BOUNTY_ESCROW_ADDRESS,
    abi: BOUNTY_ESCROW_ABI,
    functionName: 'executeRelease',
    args: [escrowIdHex],
  });
}

export async function extendBountyOnChain(config: any, bountyId: string, additionalDays: number): Promise<Hex> {
  return send(config, {
    address: BOUNTY_ESCROW_ADDRESS,
    abi: BOUNTY_ESCROW_ABI,
    functionName: 'extend',
    args: [connectedEscrowId(config, bountyId), BigInt(additionalDays * 24 * 60 * 60)],
  });
}

// ───────────────────────── arbiter (escrow owner) ─────────────────────────

export interface EscrowState {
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

export async function readEscrow(config: any, id: Hex): Promise<EscrowState> {
  const e = await readContract(config, {
    address: BOUNTY_ESCROW_ADDRESS,
    abi: BOUNTY_ESCROW_ABI,
    functionName: 'getEscrow',
    args: [id],
  });
  return { ...e, status: e.status as EscrowStatus };
}

export async function readEscrowOwner(config: any): Promise<Address> {
  return readContract(config, { address: BOUNTY_ESCROW_ADDRESS, abi: BOUNTY_ESCROW_ABI, functionName: 'owner' });
}

export function formatTokenUnits(units: bigint): string {
  return formatUnits(units, TOKEN_DECIMALS);
}

/** Same split as BountyEscrow._split. */
export function splitFee(amount: bigint, feeBps: number) {
  const fee = (amount * BigInt(feeBps)) / 10_000n;
  return { payout: amount - fee, fee };
}

/** Calldata for a multisig (e.g. Safe Transaction Builder): to = BOUNTY_ESCROW_ADDRESS, value = 0. */
export function openDisputeCalldata(id: Hex): Hex {
  return encodeFunctionData({ abi: BOUNTY_ESCROW_ABI, functionName: 'openDispute', args: [id] });
}

export function resolveDisputeCalldata(id: Hex, contributor: Address, contributorAmount: bigint): Hex {
  return encodeFunctionData({
    abi: BOUNTY_ESCROW_ABI,
    functionName: 'resolveDispute',
    args: [id, contributor, contributorAmount],
  });
}

/** Direct send, for when the connected wallet is itself the owner (e.g. on testnet). */
export async function openDisputeOnChain(config: any, id: Hex): Promise<Hex> {
  return send(config, { address: BOUNTY_ESCROW_ADDRESS, abi: BOUNTY_ESCROW_ABI, functionName: 'openDispute', args: [id] });
}

export async function resolveDisputeOnChain(
  config: any,
  id: Hex,
  contributor: Address,
  contributorAmount: bigint,
): Promise<Hex> {
  return send(config, {
    address: BOUNTY_ESCROW_ADDRESS,
    abi: BOUNTY_ESCROW_ABI,
    functionName: 'resolveDispute',
    args: [id, contributor, contributorAmount],
  });
}
