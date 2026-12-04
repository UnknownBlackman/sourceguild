import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Link, useNavigate } from 'react-router';
import { ArrowRight, ArrowUpRight, BadgeCheck, Coins, GitMerge, Github, Link2, ShieldCheck, Sparkles, Trophy } from 'lucide-react';
import { Button } from '../components/UIComponents';
import { BrandMark } from '../components/Brand';
import { formatAmount } from '../components/BountyCard';
import { Avatar, ContributionItem, ProjectCard, TierSeal, UserLink, displayName, formatXp } from '../components/Verified';
import api from '../services/api';
import { paths } from '../lib/paths';
import type { Bounty, Contribution, LeaderboardRow, PlatformOverview, ProjectSummary } from '../types';

const MotionDiv = motion.div as any;

const rise = {
  hidden: { opacity: 0, y: 22 },
  show: { opacity: 1, y: 0, transition: { duration: 0.7, ease: [0.16, 1, 0.3, 1] } },
};
const stagger = { hidden: {}, show: { transition: { staggerChildren: 0.09 } } };

// Everything here describes how the product actually works.

const STEPS = [
  { numeral: 'I', title: 'Link', body: 'Connect your wallet and GitHub. We check the projects we track for your merged PRs from the last two years.' },
  { numeral: 'II', title: 'Contribute', body: 'Keep shipping to listed web3 projects. Code, docs and tests all count once a maintainer merges them.' },
  { numeral: 'III', title: 'Verify', body: 'Each merge is checked: default branch, merged by someone else, not a bot, not trivial. Then it earns XP.' },
  { numeral: 'IV', title: 'Prove', body: 'Your record is public, anchored on-chain and portable: a profile, a README badge and, soon, a soulbound pass.' },
];

const RULES = [
  { title: 'Merged into the default branch', body: 'Drafts, forks and side branches never count.' },
  { title: 'Merged by someone else', body: "You can't approve your own work, unless a project has a single maintainer." },
  { title: 'By a person, not a bot', body: 'Dependency bots and automation are filtered out.' },
  { title: 'More than a typo', body: 'Lockfiles and build output are ignored, and docs-only PRs need real substance.' },
  { title: 'In a project we list', body: 'Projects are reviewed and onboarded by the guild, so XP means the same thing everywhere.' },
];

const SHOWCASE = [
  { icon: Link2, title: 'A public profile', body: 'One link with your XP, tier, projects and every verified PR, each with a link to the merge.' },
  { icon: Github, title: 'A README badge', body: 'Drop one line of markdown into your GitHub profile. It updates as your XP grows.' },
  { icon: BadgeCheck, title: 'A soulbound Guild Pass', body: "An NFT in your wallet whose tier follows your XP. Optional, and you mint it once. It's coming next." },
];

const Stat: React.FC<{ value: number | undefined; label: string }> = ({ value, label }) => (
  <div className="px-6 py-6">
    <p className="t-stat">{value === undefined ? '—' : formatXp(value)}</p>
    <p className="t-label mt-2">{label}</p>
  </div>
);

/** Hero side panel: the latest verified PRs. */
const LiveLedger: React.FC<{ items: Contribution[] | null }> = ({ items }) => (
  <div className="relative">
    <div className="absolute -top-16 -right-14 opacity-[0.06] rotate-[18deg] pointer-events-none select-none">
      <BrandMark size={300} />
    </div>
    <div className="relative rounded-[18px] border border-white/[0.09] bg-[var(--surface)] shadow-[0_40px_80px_-40px_rgb(0_0_0_/_0.9)] overflow-hidden">
      <div className="flex items-center justify-between px-5 py-4 border-b border-white/[0.07]">
        <div className="flex items-center gap-2">
          <span className="relative flex w-2 h-2">
            <span className="absolute inline-flex w-full h-full rounded-full bg-emerald-400 opacity-60 animate-ping" />
            <span className="relative inline-flex w-2 h-2 rounded-full bg-emerald-400" />
          </span>
          <span className="font-mono text-[11px] uppercase tracking-[0.16em] text-slate-400">Just verified</span>
        </div>
        <ShieldCheck className="w-4 h-4 text-emerald-400" />
      </div>
      {items === null ? (
        <div className="p-5 space-y-3">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-12" />)}</div>
      ) : items.length === 0 ? (
        <div className="px-6 py-12 text-center">
          <p className="font-display text-xl text-white">The ledger is open.</p>
          <p className="t-body-sm mt-2">Link your GitHub and your merged PRs in listed projects will appear here.</p>
        </div>
      ) : (
        <ul className="px-5 divide-y divide-white/[0.06]">
          {items.slice(0, 5).map((c) => <ContributionItem key={c.id} c={c} />)}
        </ul>
      )}
      <Link
        to={paths.leaderboard}
        className="w-full flex items-center justify-between px-5 py-3.5 border-t border-white/[0.07] text-[13px] font-medium text-[var(--accent)] hover:bg-[var(--accent)]/[0.05] transition-colors"
      >
        See the leaderboard
        <ArrowRight className="w-4 h-4" />
      </Link>
    </div>
  </div>
);

/** Slow-scrolling strip of open bounties. */
const Ticker: React.FC<{ bounties: Bounty[]; onOpen: (b: Bounty) => void }> = ({ bounties, onOpen }) => {
  const items = bounties.filter((b) => b.status === 'OPEN');
  if (items.length < 3) return null;
  const row = [...items, ...items];
  return (
    <div className="relative overflow-hidden rounded-[14px] border border-white/[0.07] bg-[var(--surface)]/60 py-3.5 [mask-image:linear-gradient(90deg,transparent,#000_8%,#000_92%,transparent)]">
      <div className="flex w-max gap-10 animate-[ticker_60s_linear_infinite] hover:[animation-play-state:paused]">
        {row.map((b, i) => (
          <button key={`${b.id}-${i}`} onClick={() => onOpen(b)} className="flex items-center gap-3 font-mono text-[12px] whitespace-nowrap hover:opacity-80">
            <span className="w-[5px] h-[5px] rotate-45 bg-[var(--accent)]" />
            <span className="uppercase tracking-[0.12em] text-slate-500">{b.repository?.organization?.name || 'Independent'}</span>
            <span className="text-slate-300">{b.title}</span>
            <span className="text-white font-semibold">{formatAmount(b.amount)} {b.currency}</span>
          </button>
        ))}
      </div>
    </div>
  );
};

export const Landing: React.FC = () => {
  const navigate = useNavigate();
  const [overview, setOverview] = useState<PlatformOverview | null>(null);
  const [recent, setRecent] = useState<Contribution[] | null>(null);
  const [leaders, setLeaders] = useState<LeaderboardRow[]>([]);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [bounties, setBounties] = useState<Bounty[]>([]);

  useEffect(() => {
    api.stats.overview().then((r) => setOverview(r.data)).catch(() => undefined);
    api.contributions.recent(8).then((r) => setRecent(r.data)).catch(() => setRecent([]));
    api.leaderboard.get({ limit: 6 }).then((r) => setLeaders(r.data.data)).catch(() => undefined);
    api.projects.list({ limit: 6 }).then((r) => setProjects(r.data.data)).catch(() => undefined);
    api.bounties.getAll({ limit: 20 }).then((r) => setBounties(r.data?.data ?? [])).catch(() => undefined);
  }, []);

  const openBounty = (b: Bounty) => navigate(paths.bounty(b.id), { state: { bounty: b } });

  return (
    <div className="w-full">
      {/* ── Hero ───────────────────────────────────────────── */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-16 pb-16 lg:pt-28 lg:pb-24 overflow-x-clip">
        <div className="grid lg:grid-cols-[1.15fr_1fr] gap-16 lg:gap-20 items-center">
          <MotionDiv variants={stagger} initial="hidden" animate="show" className="min-w-0">
            <MotionDiv variants={rise}>
              <span className="t-kicker">Proof of open-source work, on&#8209;chain</span>
            </MotionDiv>
            <MotionDiv variants={rise}>
              <h1
                className="mt-7 text-white"
                style={{ fontSize: 'clamp(3rem, 6.2vw, 5.4rem)', lineHeight: 0.98, letterSpacing: '-0.035em', fontWeight: 420, fontVariationSettings: '"opsz" 144, "SOFT" 30' }}
              >
                Your open-source
                <br />
                work, <span className="t-flourish">verified.</span>
              </h1>
            </MotionDiv>
            <MotionDiv variants={rise}>
              <p className="mt-8 max-w-lg text-[1.075rem] leading-relaxed text-slate-400">
                SourceGuild checks every merged PR in the web3 projects it tracks, turns it into XP, and gives you a
                public, portable record of the work you've shipped.
              </p>
            </MotionDiv>
            <MotionDiv variants={rise} className="mt-10 flex flex-wrap items-center gap-3">
              <Button size="lg" onClick={() => navigate(paths.welcome)} icon={<ShieldCheck className="w-4 h-4" />}>
                Get verified
              </Button>
              <Button size="lg" variant="outline" onClick={() => navigate(paths.projects)}>
                Explore projects
              </Button>
            </MotionDiv>
            <MotionDiv variants={rise} className="mt-10 flex flex-wrap gap-x-6 gap-y-2 font-mono text-[11px] uppercase tracking-[0.13em] text-slate-500">
              <span className="flex items-center gap-2"><GitMerge className="w-3.5 h-3.5 text-emerald-400" /> Merge-verified</span>
              <span className="flex items-center gap-2"><Trophy className="w-3.5 h-3.5 text-[var(--accent)]" /> XP &amp; tiers</span>
              <span className="flex items-center gap-2"><ShieldCheck className="w-3.5 h-3.5 text-slate-400" /> Anchored on Base</span>
            </MotionDiv>
          </MotionDiv>

          <MotionDiv className="min-w-0" initial={{ opacity: 0, y: 30, rotate: 1.5 }} animate={{ opacity: 1, y: 0, rotate: 0 }} transition={{ duration: 0.9, delay: 0.25, ease: [0.16, 1, 0.3, 1] }}>
            <LiveLedger items={recent} />
          </MotionDiv>
        </div>
      </section>

      {/* ── Totals ─────────────────────────────────────────── */}
      <section className="border-y border-white/[0.07] bg-[var(--surface)]/50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid grid-cols-2 md:grid-cols-4 divide-x divide-white/[0.07]">
          <Stat value={overview?.projects} label="Projects tracked" />
          <Stat value={overview?.verifiedContributions} label="Verified PRs" />
          <Stat value={overview?.contributors} label="Contributors" />
          <Stat value={overview?.xpAwarded} label="XP awarded" />
        </div>
      </section>

      {/* ── How it works ───────────────────────────────────── */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-28">
        <MotionDiv variants={stagger} initial="hidden" whileInView="show" viewport={{ once: true, amount: 0.25 }}>
          <MotionDiv variants={rise} className="max-w-2xl">
            <span className="t-kicker">The process</span>
            <h2 className="mt-5 text-white" style={{ fontSize: 'clamp(2.1rem, 3.6vw, 3rem)', letterSpacing: '-0.03em' }}>
              From merge to <span className="t-flourish">proof</span>
            </h2>
          </MotionDiv>
          <div className="mt-16 grid md:grid-cols-4 gap-px rounded-[16px] overflow-hidden border border-white/[0.08] bg-white/[0.08]">
            {STEPS.map((step) => (
              <MotionDiv key={step.numeral} variants={rise} className="relative bg-[var(--surface)] p-7 pt-8 group">
                <span
                  className="block font-display text-[3.4rem] leading-none text-[var(--accent)]/90 transition-transform duration-500 group-hover:-translate-y-1"
                  style={{ fontVariationSettings: '"opsz" 144, "SOFT" 100', fontStyle: 'italic', fontWeight: 380 }}
                >
                  {step.numeral}
                </span>
                <h3 className="mt-6 text-[1.05rem] font-semibold text-white">{step.title}</h3>
                <p className="mt-2.5 text-[13.5px] leading-relaxed text-slate-400">{step.body}</p>
              </MotionDiv>
            ))}
          </div>
        </MotionDiv>
      </section>

      {/* ── Leaders & projects ─────────────────────────────── */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-28 grid lg:grid-cols-[0.9fr_1.4fr] gap-10">
        <div>
          <div className="flex items-end justify-between mb-5">
            <h2 className="t-section-title">Top contributors</h2>
            <Link to={paths.leaderboard} className="t-meta hover:text-white inline-flex items-center gap-1">
              Leaderboard <ArrowUpRight className="w-3.5 h-3.5" />
            </Link>
          </div>
          <div className="panel p-0">
            {leaders.length === 0 ? (
              <p className="t-body-sm px-5 py-10 text-center">No one on the board yet. Be the first.</p>
            ) : (
              <ol className="divide-y divide-white/[0.06]">
                {leaders.map((r) => (
                  <li key={r.user.id} className="flex items-center gap-3.5 px-5 py-3">
                    <span className="w-6 font-mono text-[12px] text-slate-500">{r.rank}</span>
                    <Avatar user={r.user} size={30} />
                    <UserLink user={r.user} className="flex-1 min-w-0 truncate text-[13.5px] text-slate-200">{displayName(r.user)}</UserLink>
                    <TierSeal tier={r.tier} />
                    <span className="w-20 text-right font-mono text-[12.5px] text-white">{formatXp(r.xp)} XP</span>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>
        <div>
          <div className="flex items-end justify-between mb-5">
            <h2 className="t-section-title">Projects we track</h2>
            <Link to={paths.projects} className="t-meta hover:text-white inline-flex items-center gap-1">
              All projects <ArrowUpRight className="w-3.5 h-3.5" />
            </Link>
          </div>
          {projects.length === 0 ? (
            <div className="panel t-body-sm text-center py-10">Projects are being onboarded.</div>
          ) : (
            <div className="grid sm:grid-cols-2 gap-4">
              {projects.slice(0, 4).map((p) => <ProjectCard key={p.id} p={p} />)}
            </div>
          )}
        </div>
      </section>

      {/* ── What counts ────────────────────────────────────── */}
      <section className="relative border-y border-white/[0.07] bg-[var(--surface)]/50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-28">
          <div className="grid lg:grid-cols-[0.8fr_1.2fr] gap-16">
            <MotionDiv initial={{ opacity: 0, y: 20 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ duration: 0.7 }}>
              <span className="t-kicker">Proof, not claims</span>
              <h2 className="mt-5 text-white" style={{ fontSize: 'clamp(2.1rem, 3.6vw, 3rem)', letterSpacing: '-0.03em' }}>
                What <span className="t-flourish">counts</span>
              </h2>
              <p className="mt-5 text-slate-400 leading-relaxed max-w-md">
                XP is only worth something if it's hard to fake. Every contribution passes the same checks, and each one
                links back to the merge on GitHub.
              </p>
              <div className="mt-10 hidden lg:block">
                <BrandMark size={96} className="opacity-90" />
              </div>
            </MotionDiv>
            <MotionDiv variants={stagger} initial="hidden" whileInView="show" viewport={{ once: true, amount: 0.2 }} className="divide-y divide-white/[0.07]">
              {RULES.map(({ title, body }, i) => (
                <MotionDiv key={title} variants={rise} className="grid grid-cols-[auto_1fr] gap-x-6 py-6 first:pt-0 last:pb-0">
                  <span className="mt-0.5 w-9 h-9 rounded-full border border-[var(--accent)]/30 flex items-center justify-center font-mono text-[12px] text-[var(--accent)]">
                    {i + 1}
                  </span>
                  <div>
                    <h3 className="font-display text-[1.35rem] text-white" style={{ fontWeight: 480, letterSpacing: '-0.015em', fontVariationSettings: '"opsz" 72, "SOFT" 40' }}>
                      {title}
                    </h3>
                    <p className="mt-1.5 text-[14.5px] leading-relaxed text-slate-400 max-w-xl">{body}</p>
                  </div>
                </MotionDiv>
              ))}
            </MotionDiv>
          </div>
        </div>
      </section>

      {/* ── Take it anywhere ───────────────────────────────── */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-28">
        <div className="max-w-2xl">
          <span className="t-kicker">Portable</span>
          <h2 className="mt-5 text-white" style={{ fontSize: 'clamp(2.1rem, 3.6vw, 3rem)', letterSpacing: '-0.03em' }}>
            Take your proof <span className="t-flourish">anywhere</span>
          </h2>
        </div>
        <div className="mt-14 grid md:grid-cols-3 gap-6">
          {SHOWCASE.map(({ icon: Icon, title, body }) => (
            <div key={title} className="panel">
              <span className="w-10 h-10 rounded-full border border-white/10 flex items-center justify-center">
                <Icon className="w-[18px] h-[18px] text-[var(--accent)]" />
              </span>
              <h3 className="mt-5 t-card-title text-[1.05rem]">{title}</h3>
              <p className="mt-2 t-body-sm">{body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ── Bounties (secondary) ───────────────────────────── */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-28">
        <div className="rounded-[18px] border border-white/[0.08] p-8 lg:p-10" style={{ background: 'radial-gradient(120% 90% at 100% 0%, rgb(var(--ok-rgb) / 0.07), transparent 55%), var(--surface)' }}>
          <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-6">
            <div className="max-w-xl">
              <div className="flex items-center gap-3">
                <span className="w-9 h-9 rounded-full border border-white/10 flex items-center justify-center">
                  <Coins className="w-4 h-4 text-[var(--ok)]" />
                </span>
                <span className="font-mono text-[11px] uppercase tracking-[0.16em] text-slate-400">Paid bounties</span>
              </div>
              <h3 className="mt-5 font-display text-white" style={{ fontSize: '1.8rem', lineHeight: 1.15, letterSpacing: '-0.02em', fontWeight: 460 }}>
                Some issues come with a reward
              </h3>
              <p className="mt-3 t-body">
                Maintainers can escrow USDC or USDT on an issue. It's paid on-chain when the PR is merged, and counts
                toward your XP like any other verified contribution.
              </p>
            </div>
            <div className="flex gap-3">
              <Button variant="outline" onClick={() => navigate(paths.bounties)} icon={<ArrowRight className="w-4 h-4" />}>
                Browse bounties
              </Button>
              <Button variant="ghost" onClick={() => navigate(paths.newBounty)}>Post one</Button>
            </div>
          </div>
          {bounties.length > 0 && (
            <div className="mt-8">
              <Ticker bounties={bounties} onOpen={openBounty} />
            </div>
          )}
        </div>
      </section>

      {/* ── Closing ────────────────────────────────────────── */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-28">
        <MotionDiv
          initial={{ opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.4 }}
          transition={{ duration: 0.8, ease: [0.16, 1, 0.3, 1] }}
          className="relative rounded-[22px] border border-[var(--accent)]/25 px-8 py-20 text-center overflow-hidden"
          style={{ background: 'radial-gradient(80% 120% at 50% 0%, rgb(var(--accent-rgb) / 0.13), transparent 60%), var(--surface)' }}
        >
          <div className="absolute top-8 right-10 hidden md:block">
            <span className="seal-stamp text-emerald-400"><Sparkles className="w-3 h-3" /> Verified on merge</span>
          </div>
          <h2 className="text-white mx-auto max-w-3xl" style={{ fontSize: 'clamp(2.3rem, 4.6vw, 3.9rem)', letterSpacing: '-0.035em', lineHeight: 1.02, fontWeight: 430 }}>
            You've already done the work. <span className="t-flourish">Prove it.</span>
          </h2>
          <p className="mt-6 text-slate-400 max-w-xl mx-auto leading-relaxed">
            Link GitHub and we'll credit your merged PRs from the last two years in every project we track.
          </p>
          <div className="mt-10 flex flex-wrap justify-center gap-3">
            <Button size="lg" onClick={() => navigate(paths.welcome)} icon={<ShieldCheck className="w-4 h-4" />}>Get verified</Button>
            <Button size="lg" variant="outline" onClick={() => navigate(paths.leaderboard)}>See the leaderboard</Button>
          </div>
        </MotionDiv>
      </section>
    </div>
  );
};
