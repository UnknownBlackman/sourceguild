import { getAccount, sendTransaction, switchChain, waitForTransactionReceipt, writeContract } from '@wagmi/core';
import { encodeFunctionData, parseAbi, parseEther, type Address, type Hex } from 'viem';
import api from './api';
import { readClient } from '../lib/chains';

export const PASS_ABI = parseAbi([
  'function mint((address to, uint256 githubId, string login, uint32 xp, uint8 level, uint8 tier, uint256 deadline) v, bytes signature) returns (uint256)',
  'function tokenURI(uint256 tokenId) view returns (string)',
]);

export const POOL_ABI = parseAbi(['function donate() payable', 'function fundSyncer(uint256 amount)']);

export interface PassInfo {
  tokenId: string;
  chainId: number;
  contract: string;
  owner: string;
  xp: number;
  level: number;
  tier: number;
  mintTx: string | null;
  mintedAt: string;
  lastSyncedAt: string | null;
  url: string | null;
}

export interface PassConfig {
  enabled: boolean;
  contract: string | null;
  chainId: number;
  pool: string | null;
}

let configCache: Promise<PassConfig> | null = null;
export const passConfig = () => (configCache ??= api.pass.config().then((r) => r.data as PassConfig));

async function onChain(config: any, chainId: number) {
  if (getAccount(config).chainId !== chainId) await switchChain(config, { chainId });
}

/**
 * Mints the connected user's Guild Pass: gets a signed voucher from the API, sends the mint
 * transaction from the user's wallet (they pay gas), then records it.
 */
export async function mintGuildPass(config: any, onStep?: (step: 'voucher' | 'wallet' | 'confirming' | 'recording') => void): Promise<PassInfo> {
  onStep?.('voucher');
  const { data } = await api.passport.voucher();
  const v = data.voucher;
  await onChain(config, data.chainId);

  onStep?.('wallet');
  const hash = await writeContract(config, {
    address: data.contract as Address,
    abi: PASS_ABI,
    functionName: 'mint',
    args: [
      {
        to: v.to as Address,
        githubId: BigInt(v.githubId),
        login: v.login,
        xp: v.xp,
        level: v.level,
        tier: v.tier,
        deadline: BigInt(v.deadline),
      },
      data.signature as Hex,
    ],
    chainId: data.chainId,
  } as any);

  onStep?.('confirming');
  const receipt = await waitForTransactionReceipt(config, { hash, chainId: data.chainId });
  if (receipt.status !== 'success') throw new Error('The mint transaction reverted');

  onStep?.('recording');
  const res = await api.passport.minted(hash);
  return res.data as PassInfo;
}

/** The pass's on-chain artwork (data URI), read straight from tokenURI. */
export async function passImage(pass: Pick<PassInfo, 'contract' | 'tokenId' | 'chainId'>): Promise<string | null> {
  const client = readClient(pass.chainId);
  if (!client) return null;
  const uri = (await client.readContract({
    address: pass.contract as Address,
    abi: PASS_ABI,
    functionName: 'tokenURI',
    args: [BigInt(pass.tokenId)],
  })) as string;
  const json = JSON.parse(atob(uri.replace(/^data:application\/json;base64,/, '')));
  return json.image ?? null;
}

export async function donate(config: any, pool: string, chainId: number, eth: string): Promise<Hex> {
  await onChain(config, chainId);
  const hash = await sendTransaction(config, {
    to: pool as Address,
    value: parseEther(eth),
    data: encodeFunctionData({ abi: POOL_ABI, functionName: 'donate' }),
    chainId,
  } as any);
  const receipt = await waitForTransactionReceipt(config, { hash, chainId });
  if (receipt.status !== 'success') throw new Error('The donation reverted');
  return hash;
}

/** For the multisig: calldata to send `eth` from the pool to the syncer. */
export const fundSyncerCalldata = (eth: string) =>
  encodeFunctionData({ abi: POOL_ABI, functionName: 'fundSyncer', args: [parseEther(eth)] });
