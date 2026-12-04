import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, ArrowUpRight, GitMerge, Lock, Scale, ShieldCheck, Sparkles, Coins, Github, Timer } from 'lucide-react';
import { Button, Monogram } from '../components/UIComponents';
import { BrandMark } from '../components/Brand';
import { formatAmount } from '../components/BountyCard';
import api from '../services/api';
import { Bounty, KIND_LABEL } from '../types';

const MotionDiv = motion.div as any;

const rise = {
  hidden: { opacity: 0, y: 22 },
  show: { opacity: 1, y: 0, transition: { duration: 0.7, ease: [0.16, 1, 0.3, 1] } },
};
const stagger = { hidden: {}, show: { transition: { staggerChildren: 0.09 } } };

interface LandingProps {
  onGetStarted: () => void;
  onPostBounty: () => void;
  onSelectBounty?: (bounty: Bounty) => void;
}

// ─────────────────────────────────────────────────────────────
// Content. Everything here describes how the product actually works.
// ─────────────────────────────────────────────────────────────

const STEPS = [
  {
    numeral: 'I',
    title: 'Fund',
    body: 'A maintainer posts a bounty, or comments /bounty on a GitHub issue, and locks the reward in escrow on Base.',
  },
  {
    numeral: 'II',
    title: 'Build',
    body: 'A contributor links their GitHub account, opens a pull request, and submits it to the bounty.',
  },
  {
    numeral: 'III',
    title: 'Merge',
    body: "The maintainer merges it. We check it landed on the default branch, from the submitter's account, merged by someone else.",
  },
  {
    numeral: 'IV',
    title: 'Settle',
    body: 'The payout is queued on-chain and released 24 hours later. Reputation is recorded with it.',
  },
];

const CHARTER = [
  {
    icon: Lock,
    article: 'Article I',
    title: 'Escrow before effort',
    body: 'Rewards are locked in a smart contract before anyone starts. The money is never a promise.',
  },
  {
    icon: GitMerge,
    article: 'Article II',
    title: 'A merge is a signature',
    body: 'Merging the PR is the approval. It must come from the linked author, into the default branch, and nobody can merge their own.',
  },
  {
    icon: Timer,
    article: 'Article III',
    title: 'A day to object',
    body: 'Automatic payouts wait 24 hours. A maintainer can cancel in that window, which sends the case to an arbiter rather than back to them.',
  },
  {
    icon: Scale,
    article: 'Article IV',
    title: 'Disputes end',
    body: 'If a contributor is ignored or unfairly rejected, an arbiter can split the escrow. Unresolved disputes time out, so funds are never trapped.',
  },
];

const AUDIENCES = [
  {
    icon: Coins,
    eyebrow: 'For contributors',
    title: 'Get paid for the work that ships',
    points: [
      'Code, docs, design, content and audits',
      'Payment released automatically on merge, in USDC or USDT',
      'A reputation built from paid, merged work',
      'Fair recourse when a review goes wrong',
    ],
    cta: 'Find a bounty',
  },
  {
    icon: Github,
    eyebrow: 'For maintainers',
    title: 'Turn your issue tracker into a workforce',
    points: [
      'Install the GitHub App and post from any issue',
      '/bounty 250 USDC in a comment drafts the bounty',
      'Pay by merging; no invoices, no chasing',
      'Cancel within a day if a merge was a mistake',
    ],
    cta: 'Post a bounty',
  },
];

// ─────────────────────────────────────────────────────────────
// Hero side panel: what is actually on the board right now
// ─────────────────────────────────────────────────────────────

const LiveBoard: React.FC<{ bounties: Bounty[] | null; onOpen: (b: Bounty) => void; onBrowse: () => void }> = ({
  bounties, onOpen, onBrowse,
}) => {
  const open = (bounties ?? []).filter((b) => b.status === 'OPEN');
  const total = open.reduce((sum, b) => sum + Number(b.amount || 0), 0);

  return (
    <div className="relative">
      {/* Oversized seal watermark */}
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
            <span className="font-mono text-[11px] uppercase tracking-[0.16em] text-slate-400">On the board</span>
          </div>
          {open.length > 0 && (
            <span className="font-mono text-[12px] text-slate-400">
              <span className="text-white font-semibold">{formatAmount(total)}</span> USD escrowed
            </span>
          )}
        </div>

        {bounties === null ? (
          <div className="p-5 space-y-3">
            {[0, 1, 2].map((i) => <div key={i} className="skeleton h-14" />)}
          </div>
        ) : open.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="font-display text-xl text-white">The board is clear.</p>
            <p className="t-body-sm mt-2">Be the first to post a bounty.</p>
          </div>
        ) : (
          <ul>
            {open.slice(0, 4).map((b, i) => (
              <li key={b.id}>
                <button
                  onClick={() => onOpen(b)}
                  className="w-full flex items-center gap-3.5 px-5 py-3.5 text-left hover:bg-white/[0.03] transition-colors group"
                  style={{ borderTop: i ? '1px solid rgb(var(--line-rgb) / 0.06)' : undefined }}
                >
                  <Monogram name={b.repository?.organization?.name || 'Independent'} size={32} />
                  <div className="min-w-0 flex-1">
                    <p className="text-[13.5px] text-slate-200 truncate group-hover:text-white">{b.title}</p>
                    <p className="font-mono text-[10px] uppercase tracking-[0.13em] text-slate-500 mt-0.5">
                      {b.repository?.organization?.name || 'Independent'} · {b.kind ? KIND_LABEL[b.kind] : 'Bounty'}
                    </p>
                  </div>
                  <span className="font-mono text-[14px] font-semibold text-white whitespace-nowrap">
                    {formatAmount(b.amount)}
                    <span className="ml-1 text-[10px] text-[var(--accent)]">{b.currency}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}

        <button
          onClick={onBrowse}
          className="w-full flex items-center justify-between px-5 py-3.5 border-t border-white/[0.07] text-[13px] font-medium text-[var(--accent)] hover:bg-[var(--accent)]/[0.05] transition-colors"
        >
          {open.length > 4 ? `See all ${open.length} open bounties` : 'Browse the board'}
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};

/** Slow-scrolling strip of real open bounties. */
const Ticker: React.FC<{ bounties: Bounty[] }> = ({ bounties }) => {
  const items = bounties.filter((b) => b.status === 'OPEN');
  if (items.length < 3) return null;
  const row = [...items, ...items];
  return (
    <div className="relative overflow-hidden border-y border-white/[0.07] bg-[var(--surface)]/60 py-3.5 [mask-image:linear-gradient(90deg,transparent,#000_8%,#000_92%,transparent)]">
      <div className="flex w-max gap-10 animate-[ticker_60s_linear_infinite] hover:[animation-play-state:paused]">
        {row.map((b, i) => (
          <span key={`${b.id}-${i}`} className="flex items-center gap-3 font-mono text-[12px] whitespace-nowrap">
            <span className="w-[5px] h-[5px] rotate-45 bg-[var(--accent)]" />
            <span className="uppercase tracking-[0.12em] text-slate-500">{b.repository?.organization?.name || 'Independent'}</span>
            <span className="text-slate-300">{b.title}</span>
            <span className="text-white font-semibold">{formatAmount(b.amount)} {b.currency}</span>
          </span>
        ))}
      </div>
    </div>
  );
};

// ─────────────────────────────────────────────────────────────

export const Landing: React.FC<LandingProps> = ({ onGetStarted, onPostBounty, onSelectBounty }) => {
  const [bounties, setBounties] = useState<Bounty[] | null>(null);

  useEffect(() => {
    api.bounties
      .getAll({ limit: 20 })
      .then((res) => setBounties(res.data?.data ?? []))
      .catch(() => setBounties([]));
  }, []);

  const openBounty = (b: Bounty) => (onSelectBounty ? onSelectBounty(b) : onGetStarted());

  return (
    <div className="w-full">
      {/* ── Hero ───────────────────────────────────────────── */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-16 pb-20 lg:pt-28 lg:pb-32 overflow-x-clip">
        <div className="grid lg:grid-cols-[1.15fr_1fr] gap-16 lg:gap-20 items-center">
          <MotionDiv variants={stagger} initial="hidden" animate="show" className="min-w-0">
            <MotionDiv variants={rise}>
              <span className="t-kicker">Open-source bounties, settled on&#8209;chain</span>
            </MotionDiv>
            <MotionDiv variants={rise}>
              <h1
                className="mt-7 text-white"
                style={{ fontSize: 'clamp(3rem, 6.2vw, 5.4rem)', lineHeight: 0.98, letterSpacing: '-0.035em', fontWeight: 420, fontVariationSettings: '"opsz" 144, "SOFT" 30' }}
              >
                Do the work.
                <br />
                <span className="t-flourish">Get paid</span> when
                <br />
                it ships.
              </h1>
            </MotionDiv>
            <MotionDiv variants={rise}>
              <p className="mt-8 max-w-lg text-[1.075rem] leading-relaxed text-slate-400">
                SourceGuild puts rewards for open-source issues in escrow. Maintainers merge, contributors get paid in
                stablecoins on Base. No invoices, no chasing.
              </p>
            </MotionDiv>
            <MotionDiv variants={rise} className="mt-10 flex flex-wrap items-center gap-3">
              <Button size="lg" onClick={onGetStarted} icon={<ArrowRight className="w-4 h-4" />}>
                Find a bounty
              </Button>
              <Button size="lg" variant="outline" onClick={onPostBounty}>
                Post a bounty
              </Button>
            </MotionDiv>
            <MotionDiv variants={rise} className="mt-10 flex flex-wrap gap-x-6 gap-y-2 font-mono text-[11px] uppercase tracking-[0.13em] text-slate-500">
              <span className="flex items-center gap-2"><ShieldCheck className="w-3.5 h-3.5 text-emerald-400" /> Escrowed on Base</span>
              <span className="flex items-center gap-2"><Coins className="w-3.5 h-3.5 text-[var(--accent)]" /> USDC · USDT</span>
              <span className="flex items-center gap-2"><GitMerge className="w-3.5 h-3.5 text-slate-400" /> Pays on merge</span>
            </MotionDiv>
          </MotionDiv>

          <MotionDiv className="min-w-0" initial={{ opacity: 0, y: 30, rotate: 1.5 }} animate={{ opacity: 1, y: 0, rotate: 0 }} transition={{ duration: 0.9, delay: 0.25, ease: [0.16, 1, 0.3, 1] }}>
            <LiveBoard bounties={bounties} onOpen={openBounty} onBrowse={onGetStarted} />
          </MotionDiv>
        </div>
      </section>

      {bounties && <Ticker bounties={bounties} />}

      {/* ── How a bounty settles ───────────────────────────── */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-28">
        <MotionDiv variants={stagger} initial="hidden" whileInView="show" viewport={{ once: true, amount: 0.25 }}>
          <MotionDiv variants={rise} className="max-w-2xl">
            <span className="t-kicker">The process</span>
            <h2 className="mt-5 text-white" style={{ fontSize: 'clamp(2.1rem, 3.6vw, 3rem)', letterSpacing: '-0.03em' }}>
              How a bounty <span className="t-flourish">settles</span>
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

      {/* ── Two audiences ──────────────────────────────────── */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-28">
        <MotionDiv
          variants={stagger}
          initial="hidden"
          whileInView="show"
          viewport={{ once: true, amount: 0.2 }}
          className="grid md:grid-cols-2 gap-6"
        >
          {AUDIENCES.map(({ icon: Icon, eyebrow, title, points, cta }, i) => (
            <MotionDiv
              key={eyebrow}
              variants={rise}
              className="relative rounded-[18px] border border-white/[0.08] p-8 lg:p-10 overflow-hidden"
              style={{
                background: i === 0
                  ? 'radial-gradient(120% 90% at 0% 0%, rgb(var(--accent-rgb) / 0.09), transparent 55%), var(--surface)'
                  : 'radial-gradient(120% 90% at 100% 0%, rgb(var(--ok-rgb) / 0.08), transparent 55%), var(--surface)',
              }}
            >
              <div className="flex items-center gap-3">
                <span className="w-9 h-9 rounded-full border border-white/10 flex items-center justify-center">
                  <Icon className="w-4 h-4" style={{ color: i === 0 ? 'var(--accent)' : 'var(--ok)' }} />
                </span>
                <span className="font-mono text-[11px] uppercase tracking-[0.16em] text-slate-400">{eyebrow}</span>
              </div>
              <h3
                className="mt-6 font-display text-white"
                style={{ fontSize: '1.9rem', lineHeight: 1.12, letterSpacing: '-0.02em', fontWeight: 460, fontVariationSettings: '"opsz" 96, "SOFT" 40' }}
              >
                {title}
              </h3>
              <ul className="mt-7 space-y-3.5">
                {points.map((p) => (
                  <li key={p} className="flex items-start gap-3 text-[14.5px] text-slate-300">
                    <span className="mt-[9px] w-[5px] h-[5px] rotate-45 flex-shrink-0" style={{ background: i === 0 ? 'var(--accent)' : 'var(--ok)' }} />
                    {p}
                  </li>
                ))}
              </ul>
              <button
                onClick={i === 0 ? onGetStarted : onPostBounty}
                className="mt-9 inline-flex items-center gap-1.5 text-[14px] font-semibold group"
                style={{ color: i === 0 ? 'var(--accent)' : 'var(--ok)' }}
              >
                {cta}
                <ArrowUpRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
              </button>
            </MotionDiv>
          ))}
        </MotionDiv>
      </section>

      {/* ── The Guild Charter ──────────────────────────────── */}
      <section className="relative border-y border-white/[0.07] bg-[var(--surface)]/50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-28">
          <div className="grid lg:grid-cols-[0.8fr_1.2fr] gap-16">
            <MotionDiv initial={{ opacity: 0, y: 20 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ duration: 0.7 }}>
              <span className="t-kicker">Proof, not promises</span>
              <h2 className="mt-5 text-white" style={{ fontSize: 'clamp(2.1rem, 3.6vw, 3rem)', letterSpacing: '-0.03em' }}>
                The guild <span className="t-flourish">charter</span>
              </h2>
              <p className="mt-5 text-slate-400 leading-relaxed max-w-md">
                The rules aren't a terms page. They're enforced by the escrow contract, so neither side has to trust the
                other, or us.
              </p>
              <div className="mt-10 hidden lg:block">
                <BrandMark size={96} className="opacity-90" />
              </div>
            </MotionDiv>

            <MotionDiv variants={stagger} initial="hidden" whileInView="show" viewport={{ once: true, amount: 0.2 }} className="divide-y divide-white/[0.07]">
              {CHARTER.map(({ icon: Icon, article, title, body }) => (
                <MotionDiv key={article} variants={rise} className="grid grid-cols-[auto_1fr] gap-x-6 py-7 first:pt-0 last:pb-0">
                  <span className="mt-1 w-10 h-10 rounded-full border border-[var(--accent)]/30 flex items-center justify-center">
                    <Icon className="w-[18px] h-[18px] text-[var(--accent)]" />
                  </span>
                  <div>
                    <p className="font-mono text-[10.5px] uppercase tracking-[0.18em] text-slate-500">{article}</p>
                    <h3 className="mt-1.5 font-display text-[1.45rem] text-white" style={{ fontWeight: 480, letterSpacing: '-0.015em', fontVariationSettings: '"opsz" 72, "SOFT" 40' }}>
                      {title}
                    </h3>
                    <p className="mt-2 text-[14.5px] leading-relaxed text-slate-400 max-w-xl">{body}</p>
                  </div>
                </MotionDiv>
              ))}
            </MotionDiv>
          </div>
        </div>
      </section>

      {/* ── Closing ────────────────────────────────────────── */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-28">
        <MotionDiv
          initial={{ opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.4 }}
          transition={{ duration: 0.8, ease: [0.16, 1, 0.3, 1] }}
          className="relative rounded-[22px] border border-[var(--accent)]/25 px-8 py-20 text-center overflow-hidden"
          style={{ background: 'radial-gradient(80% 120% at 50% 0%, rgb(var(--accent-rgb) / 0.13), transparent 60%), var(--surface)' }}
        >
          <div className="absolute top-8 right-10 hidden md:block">
            <span className="seal-stamp text-emerald-400"><Sparkles className="w-3 h-3" /> Paid on merge</span>
          </div>
          <h2 className="text-white mx-auto max-w-3xl" style={{ fontSize: 'clamp(2.3rem, 4.6vw, 3.9rem)', letterSpacing: '-0.035em', lineHeight: 1.02, fontWeight: 430 }}>
            Your next merged PR <span className="t-flourish">could pay.</span>
          </h2>
          <p className="mt-6 text-slate-400 max-w-xl mx-auto leading-relaxed">
            Browse open bounties across code, docs, design and audits, or put a reward on the issue you've been waiting on.
          </p>
          <div className="mt-10 flex flex-wrap justify-center gap-3">
            <Button size="lg" onClick={onGetStarted} icon={<ArrowRight className="w-4 h-4" />}>Browse bounties</Button>
            <Button size="lg" variant="outline" onClick={onPostBounty}>Post a bounty</Button>
          </div>
        </MotionDiv>
      </section>
    </div>
  );
};
