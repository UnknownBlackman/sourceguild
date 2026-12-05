import React, { useCallback, useEffect, useState } from 'react';
import { ExternalLink, Fuel, Heart, Wallet } from 'lucide-react';
import { Button, EmptyState, Skeleton } from '../components/UIComponents';
import { Avatar, UserLink, displayName, shortAddress, timeAgo } from '../components/Verified';
import { useWallet, wagmiConfig } from '../contexts/WalletContext';
import { donate } from '../services/guildPass';
import { CHAIN_NAME, formatEth } from '../lib/chains';
import api from '../services/api';
import type { PublicUser } from '../types';

interface SponsorsData {
  pool: string | null;
  poolUrl: string | null;
  chainId: number;
  poolBalanceWei: string | null;
  syncer: string | null;
  syncerBalanceWei: string | null;
  totalDonatedWei: string;
  donations: number;
  topDonors: { donor: string; user: PublicUser | null; amountWei: string; count: number }[];
  recent: { donor: string; user: PublicUser | null; amountWei: string; txHash: string; txUrl: string | null; at: string }[];
}

const PRESETS = ['0.005', '0.01', '0.05'];

const Donor: React.FC<{ donor: string; user: PublicUser | null }> = ({ donor, user }) =>
  user ? (
    <span className="flex items-center gap-2.5 min-w-0">
      <Avatar user={user} size={26} />
      <UserLink user={user} className="truncate text-[13.5px] text-slate-200">{displayName(user)}</UserLink>
    </span>
  ) : (
    <span className="font-mono text-[12.5px] text-slate-300">{shortAddress(donor)}</span>
  );

/** Donations to SponsorPool pay the gas for keeping everyone's Guild Pass in sync. */
export const Sponsor: React.FC = () => {
  const { isConnected, connectWallet } = useWallet();
  const [data, setData] = useState<SponsorsData | null>(null);
  const [amount, setAmount] = useState('0.01');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(() => {
    api.pass.sponsors().then((r) => setData(r.data)).catch(() => setData(null));
  }, []);
  useEffect(load, [load]);

  const send = async () => {
    if (!data?.pool) return;
    setBusy(true);
    setMessage(null);
    try {
      await donate(wagmiConfig, data.pool, data.chainId, amount);
      setMessage({ ok: true, text: `Thank you! ${amount} ETH is in the pool. It appears in the list within a minute.` });
      setTimeout(load, 30_000);
    } catch (e: any) {
      const msg = e?.shortMessage || e?.message || 'The donation failed';
      setMessage({ ok: false, text: /rejected|denied/i.test(msg) ? 'You cancelled the transaction.' : msg });
    } finally {
      setBusy(false);
    }
  };

  const valid = /^\d*\.?\d+$/.test(amount) && Number(amount) > 0;

  return (
    <div className="page-wrapper" style={{ paddingTop: '4rem', maxWidth: '62rem' }}>
      <div className="page-header max-w-2xl">
        <span className="t-kicker">Keep the guild in sync</span>
        <h1 className="t-page-title mt-4">Sponsor Guild Pass syncs</h1>
        <p className="t-body mt-2">
          Contributors pay to mint their pass once. After that, SourceGuild updates every pass on-chain when its tier or
          level changes, and that costs gas. Donations to the sponsor pool cover it. Every donation is public on-chain.
        </p>
      </div>

      {data === null ? (
        <Skeleton className="h-40 w-full" />
      ) : !data.pool ? (
        <EmptyState icon={<Heart className="w-6 h-6" />} title="Sponsorship opens soon" description="The sponsor pool isn't deployed on this network yet." />
      ) : (
        <div className="grid lg:grid-cols-[1fr_1.1fr] gap-8">
          <section className="panel space-y-5">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <p className="t-label">In the pool</p>
                <p className="t-stat mt-1 text-[1.6rem]">{formatEth(data.poolBalanceWei)}</p>
              </div>
              <div>
                <p className="t-label">Donated so far</p>
                <p className="t-stat mt-1 text-[1.6rem]">{formatEth(data.totalDonatedWei)}</p>
                <p className="t-meta">{data.donations} donation{data.donations === 1 ? '' : 's'}</p>
              </div>
            </div>
            <p className="t-meta flex items-center gap-1.5">
              <Fuel className="w-3.5 h-3.5" /> Sync wallet holds {formatEth(data.syncerBalanceWei)} for upcoming syncs.
            </p>

            <div className="pt-4 border-t border-white/[0.07]">
              <p className="t-label mb-2">Donate on {CHAIN_NAME[data.chainId] ?? `chain ${data.chainId}`}</p>
              <div className="flex flex-wrap gap-2 mb-3">
                {PRESETS.map((p) => (
                  <button
                    key={p}
                    onClick={() => setAmount(p)}
                    className={`px-3 py-1.5 rounded-lg text-[13px] font-mono border transition-colors ${
                      amount === p ? 'border-[var(--accent)]/60 text-white bg-[var(--accent)]/10' : 'border-white/10 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {p} ETH
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-3">
                <input
                  className="input-base w-36 font-mono"
                  inputMode="decimal"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value.trim())}
                  aria-label="Amount in ETH"
                />
                {isConnected ? (
                  <Button onClick={send} isLoading={busy} disabled={!valid} icon={<Heart className="w-4 h-4" />}>
                    Donate
                  </Button>
                ) : (
                  <Button onClick={connectWallet} icon={<Wallet className="w-4 h-4" />}>Connect wallet</Button>
                )}
              </div>
              {message && (
                <p className="t-meta mt-3" style={{ color: message.ok ? 'var(--ok)' : 'var(--danger)' }}>{message.text}</p>
              )}
              {data.poolUrl && (
                <a href={data.poolUrl} target="_blank" rel="noreferrer" className="t-meta mt-4 inline-flex items-center gap-1 hover:text-white">
                  Sponsor pool contract <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          </section>

          <div className="space-y-8">
            <section>
              <h2 className="t-section-title mb-4">Top sponsors</h2>
              <div className="panel p-0">
                {data.topDonors.length === 0 ? (
                  <p className="t-body-sm px-5 py-8 text-center">Be the first.</p>
                ) : (
                  <ol className="divide-y divide-white/[0.06]">
                    {data.topDonors.map((d, i) => (
                      <li key={d.donor} className="flex items-center gap-3 px-5 py-3">
                        <span className="w-5 font-mono text-[12px] text-slate-500">{i + 1}</span>
                        <span className="flex-1 min-w-0"><Donor donor={d.donor} user={d.user} /></span>
                        <span className="font-mono text-[12.5px] text-white">{formatEth(d.amountWei)}</span>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            </section>
            {data.recent.length > 0 && (
              <section>
                <h2 className="t-section-title mb-4">Recent</h2>
                <div className="panel p-0">
                  <ul className="divide-y divide-white/[0.06]">
                    {data.recent.map((d) => (
                      <li key={d.txHash + d.donor} className="flex items-center gap-3 px-5 py-3">
                        <span className="flex-1 min-w-0"><Donor donor={d.donor} user={d.user} /></span>
                        <span className="t-meta">{timeAgo(d.at)}</span>
                        {d.txUrl ? (
                          <a href={d.txUrl} target="_blank" rel="noreferrer" className="font-mono text-[12.5px] text-white hover:underline">
                            {formatEth(d.amountWei)}
                          </a>
                        ) : (
                          <span className="font-mono text-[12.5px] text-white">{formatEth(d.amountWei)}</span>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              </section>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
