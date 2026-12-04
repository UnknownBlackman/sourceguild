import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { Check, Copy, ExternalLink, Github, Link2, Pencil, ShieldCheck, UserX } from 'lucide-react';
import { GuildPassPanel } from '../components/GuildPassPanel';
import { Button, EmptyState, Monogram, Skeleton } from '../components/UIComponents';
import {
  ActivityHeatmap,
  Avatar,
  ContributionItem,
  TIER_TONE,
  TierSeal,
  XpBar,
  displayName,
  formatXp,
  prCount,
  shortAddress,
} from '../components/Verified';
import { useWallet } from '../contexts/WalletContext';
import api from '../services/api';
import { handleOf, paths } from '../lib/paths';
import type { Contribution, PassportData } from '../types';

const CopyField: React.FC<{ label: string; value: string }> = ({ label, value }) => {
  const [copied, setCopied] = useState(false);
  return (
    <div>
      <p className="t-label mb-1.5">{label}</p>
      <div className="flex items-center gap-2">
        <code className="flex-1 min-w-0 truncate rounded-lg bg-[var(--surface-2)] border border-white/8 px-3 py-2 font-mono text-[11.5px] text-slate-300">
          {value}
        </code>
        <Button
          size="sm"
          variant="outline"
          icon={copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
          onClick={async () => {
            await navigator.clipboard.writeText(value);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>
    </div>
  );
};

/** Profile link and README badge, shown to the profile's owner. */
const SharePanel: React.FC<{ handle: string; tierLabel: string; xp: number }> = ({ handle, tierLabel, xp }) => {
  const profileUrl = `${window.location.origin}${paths.user(handle)}`;
  const shareUrl = api.passport.shareUrl(handle);
  const badgeUrl = api.passport.badgeUrl(handle);
  const markdown = `[![SourceGuild](${badgeUrl})](${profileUrl})`;
  const tweet = `https://x.com/intent/post?text=${encodeURIComponent(
    `My open-source work, verified on-chain: ${tierLabel}, ${xp.toLocaleString('en-US')} XP on @sourceguild`,
  )}&url=${encodeURIComponent(shareUrl)}`;
  return (
    <section className="panel space-y-5">
      <div>
        <h2 className="t-section-title flex items-center gap-2"><Link2 className="w-4 h-4" /> Share your proof</h2>
        <p className="t-body-sm mt-1">Put your verified record where people look: your GitHub profile, your bio, your CV.</p>
      </div>
      <CopyField label="Profile link" value={profileUrl} />
      <div>
        <CopyField label="Link with preview card (for social posts)" value={shareUrl} />
        <div className="mt-2 flex items-center gap-4">
          <a href={tweet} target="_blank" rel="noreferrer" className="t-meta inline-flex items-center gap-1 hover:text-white">
            Post on X <ExternalLink className="w-3 h-3" />
          </a>
          <a href={api.passport.cardUrl(handle)} target="_blank" rel="noreferrer" className="t-meta inline-flex items-center gap-1 hover:text-white">
            See the card <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      </div>
      <div>
        <div className="flex items-center gap-3 mb-2">
          <p className="t-label">README badge</p>
          <img src={badgeUrl} alt="Your SourceGuild badge" height={20} />
        </div>
        <CopyField label="Markdown" value={markdown} />
        <p className="t-meta mt-2">Paste it into your GitHub profile README. It updates as your XP grows.</p>
      </div>
    </section>
  );
};

export const Passport: React.FC = () => {
  const { handle = '' } = useParams();
  const { user: me, isAuthenticated } = useWallet();
  const [data, setData] = useState<PassportData | null | undefined>(undefined);
  const [items, setItems] = useState<Contribution[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);

  useEffect(() => {
    setData(undefined);
    setItems([]);
    setPage(1);
    api.passport
      .get(handle)
      .then((r) => {
        setData(r.data);
        return api.contributions.forUser(r.data.user.id, 1, 20);
      })
      .then((r) => {
        setItems(r.data.data);
        setTotal(r.data.total);
      })
      .catch(() => setData((d) => (d === undefined ? null : d)));
  }, [handle]);

  if (data === undefined) {
    return (
      <div className="page-wrapper space-y-5" style={{ paddingTop: '4rem' }}>
        <Skeleton className="h-48 w-full" />
        <Skeleton className="h-32 w-full" />
      </div>
    );
  }
  if (data === null) {
    return (
      <div className="page-wrapper" style={{ paddingTop: '4rem' }}>
        <EmptyState icon={<UserX className="w-6 h-6" />} title="Contributor not found" description={`No one on SourceGuild goes by “${handle}”.`} />
      </div>
    );
  }

  const { user } = data;
  const mine = isAuthenticated && (me.user as { id?: string } | undefined)?.id === user.id;
  const tone = TIER_TONE[data.tier.tier];
  const loadMore = async () => {
    const r = await api.contributions.forUser(user.id, page + 1, 20);
    setItems((x) => [...x, ...r.data.data]);
    setPage(page + 1);
  };

  return (
    <div className="page-wrapper" style={{ paddingTop: '3rem' }}>
      {/* Passport card */}
      <section
        className="relative rounded-[20px] border overflow-hidden mb-8"
        style={{
          borderColor: `${tone}40`,
          background: `radial-gradient(90% 140% at 100% 0%, ${tone}18, transparent 55%), var(--surface)`,
        }}
      >
        <div className="p-6 md:p-8 grid md:grid-cols-[1fr_auto] gap-8">
          <div className="flex items-start gap-5 min-w-0">
            <Avatar user={user} size={84} />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-3">
                <h1 className="t-page-title truncate">{displayName(user)}</h1>
                <TierSeal tier={data.tier} size="md" />
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 t-meta">
                {user.githubLogin && (
                  <a href={`https://github.com/${user.githubLogin}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 hover:text-white">
                    <Github className="w-3.5 h-3.5" /> {user.githubLogin}
                  </a>
                )}
                <span className="font-mono">{shortAddress(user.walletAddress)}</span>
                {user.createdAt && <span>Joined {new Date(user.createdAt).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })}</span>}
              </div>
              {user.bio && <p className="t-body-sm mt-3 max-w-xl">{user.bio}</p>}
              {mine && (
                <Link to={paths.settings} className="mt-3 inline-flex items-center gap-1.5 t-meta hover:text-white">
                  <Pencil className="w-3 h-3" /> Edit profile
                </Link>
              )}
            </div>
          </div>
          <div className="md:w-64">
            <p className="t-label">Level {data.level}</p>
            <p className="t-stat mt-1">
              {formatXp(data.xp)} <span className="text-[1rem] text-slate-400 font-sans">XP</span>
            </p>
            <div className="mt-3">
              <XpBar xp={data.xp} floor={data.levelFloor} next={data.nextLevelAt} tier={data.tier.tier} />
            </div>
          </div>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 border-t border-white/[0.07] divide-x divide-white/[0.07]">
          {[
            ['Rank', data.rank ? `#${formatXp(data.rank)}` : '—'],
            ['Verified PRs', formatXp(data.contributions)],
            ['Projects', formatXp(data.projectsCount)],
            ['Bounties completed', formatXp(data.completedBounties)],
          ].map(([label, value]) => (
            <div key={label} className="px-6 py-4">
              <p className="font-mono text-[1.05rem] text-white">{value}</p>
              <p className="t-label mt-1">{label}</p>
            </div>
          ))}
        </div>
      </section>

      <div className="grid lg:grid-cols-[1.5fr_1fr] gap-8">
        <div className="space-y-8 min-w-0">
          <section className="panel">
            <h2 className="t-section-title mb-4">Activity</h2>
            <ActivityHeatmap activity={data.activity} />
          </section>

          <section>
            <h2 className="t-section-title mb-4 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400" /> Verified contributions
            </h2>
            <div className="panel py-1">
              {items.length === 0 ? (
                <p className="t-body-sm py-8 text-center">
                  {mine
                    ? 'Nothing verified yet. Merged PRs in listed projects will show up here.'
                    : 'No verified contributions yet.'}
                </p>
              ) : (
                <ul className="divide-y divide-white/[0.06]">
                  {items.map((c) => <ContributionItem key={c.id} c={c} hideUser />)}
                </ul>
              )}
              {items.length < total && (
                <button onClick={loadMore} className="w-full py-3 border-t border-white/[0.07] t-body-sm text-[var(--accent)] hover:bg-white/[0.02]">
                  Show more ({total - items.length})
                </button>
              )}
            </div>
          </section>
        </div>

        <div className="space-y-8">
          {(mine || data.pass) && (
            <section className="panel">
              <GuildPassPanel pass={data.pass} mine={mine} compact onMinted={(pass) => setData({ ...data, pass })} />
            </section>
          )}

          {mine && <SharePanel handle={handleOf(user)} tierLabel={data.tier.label} xp={data.xp} />}

          <section>
            <h2 className="t-section-title mb-4">Projects</h2>
            <div className="panel p-0">
              {data.projects.length === 0 ? (
                <p className="t-body-sm px-5 py-8 text-center">None yet.</p>
              ) : (
                <ul className="divide-y divide-white/[0.06]">
                  {data.projects.map((p) => (
                    <li key={p.id}>
                      <Link to={paths.project(p.slug)} className="flex items-center gap-3 px-5 py-3 hover:bg-white/[0.02]">
                        <Monogram name={p.name} logo={p.logo} size={30} />
                        <span className="flex-1 min-w-0 truncate text-[13.5px] text-slate-200">{p.name}</span>
                        <span className="t-meta">{prCount(p.contributions)}</span>
                        <span className="w-20 text-right font-mono text-[12.5px] text-white">{formatXp(p.xp)} XP</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          {!mine && user.githubLogin && (
            <a
              href={`https://github.com/${user.githubLogin}`}
              target="_blank"
              rel="noreferrer"
              className="panel flex items-center justify-between hover:border-white/15"
            >
              <span className="t-body-sm">See {user.githubLogin} on GitHub</span>
              <ExternalLink className="w-4 h-4 text-slate-500" />
            </a>
          )}
        </div>
      </div>
    </div>
  );
};
