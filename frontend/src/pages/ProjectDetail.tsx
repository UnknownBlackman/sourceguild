import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { ArrowLeft, Coins, ExternalLink, FolderGit2, GitMerge, Github, Globe, Star, Users } from 'lucide-react';
import { EmptyState, Monogram, Skeleton } from '../components/UIComponents';
import { Avatar, ContributionItem, UserLink, displayName, formatXp, prCount } from '../components/Verified';
import api from '../services/api';
import { paths } from '../lib/paths';
import type { ProjectDetailData } from '../types';

const TIER_LABEL: Record<number, string> = { 1: 'Tier 1 · 1.5× XP', 2: 'Tier 2 · 1× XP', 3: 'Tier 3 · 0.7× XP' };

export const ProjectDetail: React.FC = () => {
  const { slug } = useParams();
  const [project, setProject] = useState<ProjectDetailData | null | undefined>(undefined);

  useEffect(() => {
    setProject(undefined);
    api.projects
      .get(slug!)
      .then((r) => setProject(r.data))
      .catch(() => setProject(null));
  }, [slug]);

  if (project === undefined) {
    return (
      <div className="page-wrapper space-y-4" style={{ paddingTop: '4rem' }}>
        <Skeleton className="h-20 w-2/3" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }
  if (project === null) {
    return (
      <div className="page-wrapper" style={{ paddingTop: '4rem' }}>
        <EmptyState icon={<FolderGit2 className="w-6 h-6" />} title="Project not found" description="It may not be listed yet." />
      </div>
    );
  }

  const stars = project.repositories.reduce((n, r) => n + r.stars, 0);

  return (
    <div className="page-wrapper" style={{ paddingTop: '3rem' }}>
      <Link to={paths.projects} className="inline-flex items-center gap-2 mb-8 t-meta hover:text-slate-200">
        <ArrowLeft className="w-4 h-4" /> All projects
      </Link>

      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-start gap-6 mb-10">
        <Monogram name={project.name} logo={project.logo} size={72} />
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="t-page-title">{project.name}</h1>
            <span className="px-2 py-[3px] rounded-md text-[10px] font-mono uppercase tracking-[0.12em] text-[var(--accent)] border border-[var(--accent)]/30">
              {TIER_LABEL[project.tier] ?? `Tier ${project.tier}`}
            </span>
          </div>
          {project.description && <p className="t-body mt-2 max-w-2xl">{project.description}</p>}
          <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 t-meta">
            {project.githubOrg && (
              <a href={`https://github.com/${project.githubOrg}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 hover:text-white">
                <Github className="w-3.5 h-3.5" /> {project.githubOrg}
              </a>
            )}
            {project.website && (
              <a href={project.website} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 hover:text-white">
                <Globe className="w-3.5 h-3.5" /> {project.website.replace(/^https?:\/\//, '').replace(/\/$/, '')}
              </a>
            )}
            {project.ecosystems.map((e) => (
              <Link key={e} to={`${paths.projects}?ecosystem=${encodeURIComponent(e)}`} className="capitalize hover:text-white">
                #{e}
              </Link>
            ))}
          </div>
        </div>
      </div>

      {/* Totals */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-px rounded-[14px] overflow-hidden border border-white/[0.08] bg-white/[0.08] mb-10">
        {[
          { icon: Users, value: project.contributors, label: 'Contributors' },
          { icon: GitMerge, value: project.contributions, label: 'Verified PRs' },
          { icon: Star, value: stars, label: 'Stars' },
          { icon: Coins, value: project.openBounties, label: 'Open bounties' },
        ].map(({ icon: Icon, value, label }) => (
          <div key={label} className="bg-[var(--surface)] px-5 py-5">
            <Icon className="w-4 h-4 text-slate-500" />
            <p className="t-stat mt-3 text-[1.75rem]">{formatXp(value)}</p>
            <p className="t-label mt-1.5">{label}</p>
          </div>
        ))}
      </div>

      <div className="grid lg:grid-cols-[1.4fr_1fr] gap-8">
        {/* Recent verified PRs */}
        <section>
          <h2 className="t-section-title mb-4">Recently verified</h2>
          <div className="panel py-1">
            {project.recentContributions.length === 0 ? (
              <p className="t-body-sm py-8 text-center">No verified contributions yet. Merged PRs by SourceGuild members appear here.</p>
            ) : (
              <ul className="divide-y divide-white/[0.06]">
                {project.recentContributions.map((c) => <ContributionItem key={c.id} c={c} hideProject />)}
              </ul>
            )}
          </div>
        </section>

        <div className="space-y-8">
          {/* Top contributors */}
          <section>
            <div className="flex items-end justify-between mb-4">
              <h2 className="t-section-title">Top contributors</h2>
              <Link to={`${paths.leaderboard}?project=${encodeURIComponent(project.slug)}`} className="t-meta hover:text-white">
                Full ranking
              </Link>
            </div>
            <div className="panel p-0">
              {project.topContributors.length === 0 ? (
                <p className="t-body-sm px-5 py-8 text-center">Nobody yet.</p>
              ) : (
                <ol className="divide-y divide-white/[0.06]">
                  {project.topContributors.map((t, i) => (
                    <li key={t.user?.id ?? i} className="flex items-center gap-3 px-5 py-3">
                      <span className="w-5 font-mono text-[12px] text-slate-500">{i + 1}</span>
                      <Avatar user={t.user} size={28} />
                      <UserLink user={t.user} className="flex-1 min-w-0 truncate text-[13.5px] text-slate-200">
                        {displayName(t.user as any)}
                      </UserLink>
                      <span className="t-meta">{prCount(t.contributions)}</span>
                      <span className="w-20 text-right font-mono text-[12.5px] text-white">{formatXp(t.xp)} XP</span>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </section>

          {/* Repos */}
          <section>
            <h2 className="t-section-title mb-4">Tracked repositories</h2>
            <div className="panel p-0">
              <ul className="divide-y divide-white/[0.06]">
                {project.repositories.map((r) => (
                  <li key={r.id} className="px-5 py-3">
                    <a href={r.url} target="_blank" rel="noreferrer" className="flex items-center gap-2 text-[13.5px] text-slate-200 hover:text-white">
                      {r.fullName} <ExternalLink className="w-3 h-3 text-slate-500" />
                    </a>
                    {r.description && <p className="t-meta mt-0.5 line-clamp-1">{r.description}</p>}
                    <p className="font-mono text-[10.5px] text-slate-500 mt-1 flex gap-3">
                      {r.language && <span>{r.language}</span>}
                      <span className="inline-flex items-center gap-1"><Star className="w-3 h-3" />{r.stars.toLocaleString()}</span>
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          </section>

          {project.openBounties > 0 && (
            <Link to={paths.bounties} className="panel flex items-center justify-between hover:border-white/15">
              <span className="t-body-sm">
                <span className="text-white font-semibold">{project.openBounties}</span> paid bounties open on this project
              </span>
              <Coins className="w-4 h-4 text-[var(--ok)]" />
            </Link>
          )}
        </div>
      </div>
    </div>
  );
};
