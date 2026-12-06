import React from 'react';
import { Link } from 'react-router';
import { BookOpen, Code2, FlaskConical, GitMerge, ShieldCheck, Star, Users } from 'lucide-react';
import { Monogram } from './UIComponents';
import { ProofModal } from './ProofModal';
import { handleOf, paths } from '../lib/paths';
import type { Contribution, ContributionKind, ProjectSummary, PublicUser, Tier } from '../types';

// Building blocks for verified-contribution pages: people, tiers, XP and PRs.

/** Tier colours, low to high: clay, steel, verdigris, brass, parchment. Names are placeholders (Tier I–V). */
export const TIER_TONE: Record<number, string> = {
  1: '#b4785a',
  2: '#7ba7c9',
  3: '#5fb49c',
  4: '#e2b04a',
  5: '#f2ecdf',
};

export const shortAddress = (a: string) => (a?.startsWith('0x') ? `${a.slice(0, 6)}…${a.slice(-4)}` : a);

export const displayName = (u: Pick<PublicUser, 'name' | 'githubLogin' | 'walletAddress'> | undefined | null) =>
  u?.name || (u?.githubLogin ? `@${u.githubLogin}` : shortAddress(u?.walletAddress ?? ''));

export const formatXp = (n: number) => n.toLocaleString('en-US');

export const prCount = (n: number) => `${n.toLocaleString('en-US')} PR${n === 1 ? '' : 's'}`;

export const timeAgo = (iso: string) => {
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  if (days < 1) return 'today';
  if (days < 2) return 'yesterday';
  if (days < 30) return `${days}d ago`;
  if (days < 365) return `${Math.floor(days / 30)}mo ago`;
  return `${Math.floor(days / 365)}y ago`;
};

export const Avatar: React.FC<{ user: Partial<PublicUser> | undefined; size?: number }> = ({ user, size = 36 }) => {
  const src = user?.avatar || (user?.githubLogin ? `https://github.com/${user.githubLogin}.png?size=${size * 2}` : null);
  return <Monogram name={user?.name || user?.githubLogin || user?.walletAddress || '?'} logo={src} size={size} />;
};

/** Links a person to their public profile. */
export const UserLink: React.FC<{ user: Partial<PublicUser> | undefined; className?: string; children?: React.ReactNode }> = ({
  user,
  className = '',
  children,
}) => {
  const handle = handleOf(user as PublicUser);
  if (!handle) return <span className={className}>{children ?? displayName(user as PublicUser)}</span>;
  return (
    <Link to={paths.user(handle)} className={`hover:text-white transition-colors ${className}`}>
      {children ?? displayName(user as PublicUser)}
    </Link>
  );
};

/** A small wax-seal chip for a tier. */
export const TierSeal: React.FC<{ tier: Tier; size?: 'sm' | 'md' }> = ({ tier, size = 'sm' }) => {
  const tone = TIER_TONE[tier.tier] ?? TIER_TONE[1];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full font-mono font-semibold uppercase tracking-[0.12em] whitespace-nowrap ${
        size === 'sm' ? 'px-2 py-[3px] text-[9.5px]' : 'px-3 py-1 text-[11px]'
      }`}
      style={{ color: tone, border: `1px solid ${tone}55`, background: `${tone}12` }}
    >
      <span className="w-[5px] h-[5px] rotate-45" style={{ background: tone }} />
      {tier.label}
    </span>
  );
};

/** Progress from the current level's floor to the next level. */
export const XpBar: React.FC<{ xp: number; floor: number; next: number | null; tier: number }> = ({ xp, floor, next, tier }) => {
  const pct = next ? Math.min(100, Math.max(0, ((xp - floor) / (next - floor)) * 100)) : 100;
  const tone = TIER_TONE[tier] ?? TIER_TONE[1];
  return (
    <div>
      <div className="h-[6px] rounded-full overflow-hidden" style={{ background: 'rgb(var(--line-rgb) / 0.08)' }}>
        <div
          className="h-full rounded-full transition-[width] duration-700"
          style={{ width: `${pct}%`, background: `linear-gradient(90deg, ${tone}99, ${tone})` }}
        />
      </div>
      <p className="t-meta mt-1.5 font-mono">
        {next ? `${formatXp(next - xp)} XP to level up` : 'Top level reached'}
      </p>
    </div>
  );
};

const KIND: Record<ContributionKind, { icon: React.ElementType; label: string }> = {
  CODE: { icon: Code2, label: 'Code' },
  DOCS: { icon: BookOpen, label: 'Docs' },
  TESTS: { icon: FlaskConical, label: 'Tests' },
};

/** One verified PR. Shows the author unless `hideUser`. */
export const ContributionItem: React.FC<{ c: Contribution; hideUser?: boolean; hideProject?: boolean }> = ({
  c,
  hideUser,
  hideProject,
}) => {
  const Kind = KIND[c.kind]?.icon ?? GitMerge;
  const [showProof, setShowProof] = React.useState(false);
  return (
    <li className="flex items-start gap-3.5 py-3.5">
      {hideUser ? (
        <span className="mt-0.5 w-8 h-8 rounded-full border border-white/10 flex items-center justify-center flex-shrink-0">
          <Kind className="w-3.5 h-3.5 text-slate-400" />
        </span>
      ) : (
        <Avatar user={c.user} size={32} />
      )}
      <div className="min-w-0 flex-1">
        <a href={c.prUrl} target="_blank" rel="noreferrer" className="block text-[13.5px] text-slate-200 hover:text-white truncate">
          {c.title}
        </a>
        <p className="font-mono text-[10.5px] uppercase tracking-[0.1em] text-slate-500 mt-1 truncate">
          {!hideUser && c.user && (
            <>
              <UserLink user={c.user} className="normal-case tracking-normal text-slate-400" /> ·{' '}
            </>
          )}
          {!hideProject && c.repository.organization ? (
            <Link to={paths.project(c.repository.organization.slug)} className="hover:text-slate-300">
              {c.repository.fullName}
            </Link>
          ) : (
            c.repository.fullName
          )}
          #{c.prNumber} · {KIND[c.kind]?.label ?? c.kind} · {timeAgo(c.mergedAt)}
        </p>
      </div>
      <div className="flex flex-col items-end gap-1">
        <span className="font-mono text-[13px] font-semibold text-[var(--accent)] whitespace-nowrap">+{c.xp} XP</span>
        <button
          onClick={() => setShowProof(true)}
          className="inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-[0.1em] hover:text-white transition-colors"
          style={{ color: c.leafHash ? 'var(--ok)' : 'var(--ink-4)' }}
          title={c.leafHash ? 'Anchored on-chain. Check the proof.' : 'Waiting for the next on-chain batch'}
        >
          <ShieldCheck className="w-3 h-3" /> {c.leafHash ? 'Verify' : 'Queued'}
        </button>
      </div>
      {showProof && <ProofModal contributionId={c.id} title={c.title} onClose={() => setShowProof(false)} />}
    </li>
  );
};

/** GitHub-style year of activity: one cell per day, darker for more verified PRs. */
export const ActivityHeatmap: React.FC<{ activity: { date: string; count: number }[] }> = ({ activity }) => {
  const counts = new Map(activity.map((a) => [a.date, a.count]));
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const start = new Date(today);
  start.setUTCDate(start.getUTCDate() - 364 - start.getUTCDay()); // align to Sunday, 53 weeks
  const weeks: { date: string; count: number }[][] = [];
  for (let d = new Date(start); d <= today; d.setUTCDate(d.getUTCDate() + 1)) {
    const key = d.toISOString().slice(0, 10);
    if (d.getUTCDay() === 0) weeks.push([]);
    weeks[weeks.length - 1].push({ date: key, count: counts.get(key) ?? 0 });
  }
  // Open on the most recent weeks; older ones scroll into view on the left.
  const scroller = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (scroller.current) scroller.current.scrollLeft = scroller.current.scrollWidth;
  }, [activity]);
  const shade = (n: number) =>
    n === 0 ? 'rgb(var(--line-rgb) / 0.06)' : `rgb(var(--accent-rgb) / ${n >= 4 ? 1 : n === 3 ? 0.75 : n === 2 ? 0.5 : 0.3})`;
  const total = activity.reduce((n, a) => n + a.count, 0);

  return (
    <div>
      <div ref={scroller} className="overflow-x-auto pb-1">
        <div className="flex gap-[3px] w-max">
          {weeks.map((w, i) => (
            <div key={i} className="flex flex-col gap-[3px]">
              {w.map((d) => (
                <span
                  key={d.date}
                  title={`${d.count} verified PR${d.count === 1 ? '' : 's'} on ${d.date}`}
                  className="block w-[10px] h-[10px] rounded-[2px]"
                  style={{ background: shade(d.count) }}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
      <p className="t-meta mt-2">
        {total} verified contribution{total === 1 ? '' : 's'} in the last year
      </p>
    </div>
  );
};

export const ProjectCard: React.FC<{ p: ProjectSummary }> = ({ p }) => (
  <Link
    to={paths.project(p.slug)}
    className="group panel flex flex-col gap-4 hover:border-white/15 transition-colors"
    style={{ padding: '1.25rem' }}
  >
    <div className="flex items-start gap-3">
      <Monogram name={p.name} logo={p.logo} size={44} />
      <div className="min-w-0 flex-1">
        <p className="t-card-title truncate group-hover:text-white">{p.name}</p>
        <p className="t-meta truncate">{p.githubOrg ? `github.com/${p.githubOrg}` : p.slug}</p>
      </div>
      {p.featured && <span className="seal-stamp text-[var(--accent)]" style={{ transform: 'rotate(-6deg)' }}>Featured</span>}
    </div>
    {p.description && <p className="t-body-sm line-clamp-2 -mt-1">{p.description}</p>}
    <div className="flex flex-wrap gap-1.5">
      {p.ecosystems.slice(0, 3).map((e) => (
        <span key={e} className="px-2 py-[3px] rounded-md text-[10.5px] font-mono uppercase tracking-[0.1em] text-slate-400 border border-white/10">
          {e}
        </span>
      ))}
      {p.languages.slice(0, 2).map((l) => (
        <span key={l} className="px-2 py-[3px] rounded-md text-[10.5px] font-mono text-slate-500">
          {l}
        </span>
      ))}
    </div>
    <div className="mt-auto pt-3 border-t border-white/[0.06] grid grid-cols-3 gap-2 font-mono text-[11.5px] text-slate-400">
      <span className="flex items-center gap-1.5" title="Verified contributions"><GitMerge className="w-3.5 h-3.5" />{p.contributions}</span>
      <span className="flex items-center gap-1.5" title="Contributors"><Users className="w-3.5 h-3.5" />{p.contributors}</span>
      <span className="flex items-center gap-1.5" title="Stars across tracked repos"><Star className="w-3.5 h-3.5" />{p.stars.toLocaleString()}</span>
    </div>
  </Link>
);
