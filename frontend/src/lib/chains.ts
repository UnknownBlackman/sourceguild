import { createPublicClient, http, type PublicClient } from 'viem';

/** Read-only RPC per chain, for checks that shouldn't need a connected wallet. */
const RPC: Record<number, string | undefined> = {
  8453: import.meta.env.VITE_BASE_RPC_URL || 'https://mainnet.base.org',
  84532: import.meta.env.VITE_BASE_SEPOLIA_RPC_URL || 'https://sepolia.base.org',
};

export const CHAIN_NAME: Record<number, string> = { 8453: 'Base', 84532: 'Base Sepolia', 31337: 'Local' };

/** VITE_PROOF_RPC_URL covers any other chain (e.g. a local Anvil). */
export function rpcFor(chainId: number): string | undefined {
  return RPC[chainId] ?? (import.meta.env.VITE_PROOF_RPC_URL as string | undefined);
}

const clients = new Map<number, PublicClient>();

export function readClient(chainId: number): PublicClient | null {
  const rpc = rpcFor(chainId);
  if (!rpc) return null;
  if (!clients.has(chainId)) clients.set(chainId, createPublicClient({ transport: http(rpc) }) as PublicClient);
  return clients.get(chainId)!;
}

export const formatEth = (wei: string | bigint | null | undefined, digits = 4) =>
  wei === null || wei === undefined ? '—' : `${(Number(BigInt(wei)) / 1e18).toFixed(digits)} ETH`;
