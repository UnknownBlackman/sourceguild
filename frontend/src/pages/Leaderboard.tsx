import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Trophy, X } from 'lucide-react';
import { EmptyState, Skeleton } from '../components/UIComponents';
import { Avatar, TierSeal, UserLink, displayName, formatXp, prCount } from '../components/Verified';
import { useWallet } from '../contexts/WalletContext';
import api from '../services/api';
import { paths } from '../lib/paths';
import type { LeaderboardRow } from '../types';

type Range = 'all' | '30d';
const PAGE = 50;

const MEDAL: Record<number, string> = { 1: '#e2b04a', 2: '#c2baa9', 3: '#b4785a' };

const Row: React.FC<{ r: LeaderboardRow; highlight?: boolean }> = ({ r, highlight }) => (
  <li
    className="grid grid-cols-[2.5rem_1fr_auto] sm:grid-cols-[3rem_1fr_7rem_5rem_7rem] items-center gap-3 px-5 py-3"
    style={highlight ? { background: 'rgb(var(--accent-rgb) / 0.07)' } : undefined}
  >
    <span className="font-mono text-[13px] font-semibold" style={{ color: MEDAL[r.rank] ?? 'var(--ink-4)' }}>
      {r.rank}
    </span>
    <div className="flex items-center gap-3 min-w-0">
      <Avatar user={r.user} size={32} />
      <div className="min-w-0">
        <UserLink user={r.user} className="block truncate text-[14px] text-slate-200">
          {displayName(r.user)}
          {highlight && <span className="ml-2 t-meta">(you)</span>}
        </UserLink>
        <p className="t-meta sm:hidden">{prCount(r.contributions)} · {r.projects} project{r.projects === 1 ? '' : 's'}</p>
      </div>
    </div>
    <span className="hidden sm:block"><TierSeal tier={r.tier} /></span>
    <span className="hidden sm:block t-meta text-right">{prCount(r.contributions)}</span>
    <span className="text-right font-mono text-[13.5px] text-white">{formatXp(r.xp)} XP</span>
  </li>
);

export const Leaderboard: React.FC = () => {
  const [params, setParams] = useSearchParams();
  const range: Range = params.get('window') === '30d' ? '30d' : 'all';
  const project = params.get('project') ?? '';
  const ecosystem = params.get('ecosystem') ?? '';
  const { user, isAuthenticated } = useWallet();
  const myId = isAuthenticated ? (user.user as { id?: string } | null)?.id : undefined;

  const [rows, setRows] = useState<LeaderboardRow[] | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [me, setMe] = useState<LeaderboardRow | null>(null);
  const [ecosystems, setEcosystems] = useState<{ name: string }[]>([]);
  const [error, setError] = useState(false);

  const scope = { window: range, project: project || undefined, ecosystem: ecosystem || undefined };

  useEffect(() => {
    api.projects.ecosystems().then((r) => setEcosystems(r.data)).catch(() => undefined);
  }, []);

  useEffect(() => {
    setRows(null);
    setPage(1);
    setError(false);
    api.leaderboard
      .get({ ...scope, limit: PAGE })
      .then((r) => {
        setRows(r.data.data);
        setTotal(r.data.total);
      })
      .catch(() => {
        setError(true);
        setRows([]);
      });
    if (myId) api.leaderboard.rank(myId, scope).then((r) => setMe(r.data || null)).catch(() => setMe(null));
    else setMe(null);
  }, [range, project, ecosystem, myId]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };

  const loadMore = async () => {
    const next = page + 1;
    const r = await api.leaderboard.get({ ...scope, limit: PAGE, page: next });
    setRows((x) => [...(x ?? []), ...r.data.data]);
    setPage(next);
  };

  const meVisible = me && rows?.some((r) => r.user.id === me.user.id);

  return (
    <div className="page-wrapper" style={{ paddingTop: '4rem', maxWidth: '62rem' }}>
      <div className="page-header">
        <span className="t-kicker">Ranked by verified work</span>
        <h1 className="t-page-title mt-4">Leaderboard</h1>
        <p className="t-body mt-2 max-w-2xl">
          XP from merged PRs in listed projects and completed bounties. The 30-day board counts work merged in the last 30
          days, so past contributions found when someone joins don't crowd it.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3 mb-6">
        <div className="inline-flex rounded-lg border border-white/10 p-0.5">
          {(['all', '30d'] as const).map((w) => (
            <button
              key={w}
              onClick={() => set('window', w === 'all' ? '' : w)}
              className={`px-3.5 py-1.5 rounded-md text-[13px] font-medium transition-colors ${
                range === w ? 'bg-white/8 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {w === 'all' ? 'All time' : 'Last 30 days'}
            </button>
          ))}
        </div>
        <select
          className="input-base text-[13px] w-auto py-1.5"
          value={ecosystem}
          onChange={(e) => set('ecosystem', e.target.value)}
          aria-label="Ecosystem"
        >
          <option value="">All ecosystems</option>
          {ecosystems.map((e) => (
            <option key={e.name} value={e.name} className="capitalize">{e.name}</option>
          ))}
        </select>
        {project && (
          <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full border border-[var(--accent)]/40 text-[12.5px] text-[var(--accent)]">
            Project: <Link to={paths.project(project)} className="hover:underline">{project}</Link>
            <button onClick={() => set('project', '')} aria-label="Clear project filter"><X className="w-3.5 h-3.5" /></button>
          </span>
        )}
      </div>

      {me && !meVisible && (
        <div className="panel p-0 mb-4">
          <ul><Row r={me} highlight /></ul>
        </div>
      )}

      {rows === null ? (
        <div className="space-y-2">
          {Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-12 w-full" />)}
        </div>
      ) : rows.length === 0 ? (
        <EmptyState
          icon={<Trophy className="w-6 h-6" />}
          title={error ? "Couldn't load the leaderboard" : 'No one here yet'}
          description={error ? 'Please try again in a moment.' : 'Verified contributions in this scope will rank here.'}
        />
      ) : (
        <div className="panel p-0">
          <div className="hidden sm:grid grid-cols-[3rem_1fr_7rem_5rem_7rem] gap-3 px-5 py-3 border-b border-white/[0.07]">
            <span className="t-label">#</span>
            <span className="t-label">Contributor</span>
            <span className="t-label">Tier</span>
            <span className="t-label text-right">PRs</span>
            <span className="t-label text-right">XP</span>
          </div>
          <ol className="divide-y divide-white/[0.06]">
            {rows.map((r) => <Row key={r.user.id} r={r} highlight={r.user.id === me?.user.id} />)}
          </ol>
          {rows.length < total && (
            <button onClick={loadMore} className="w-full py-3.5 border-t border-white/[0.07] t-body-sm text-[var(--accent)] hover:bg-white/[0.02]">
              Show more
            </button>
          )}
        </div>
      )}
    </div>
  );
};
