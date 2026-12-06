import React from 'react';
import { motion } from 'framer-motion';
import { Clock, GitMerge, Sprout, Users } from 'lucide-react';
import { Bounty, KIND_LABEL } from '../types';
import { Monogram } from './UIComponents';

const MotionDiv = motion.div as any;

interface BountyCardProps {
  bounty: Bounty;
  onClick: (bounty: Bounty) => void;
}

/** 1–3 pips, so difficulty reads at a glance without another coloured badge. */
function difficultyLevel(difficulty?: string): { level: number; label: string } {
  const d = (difficulty || '').toUpperCase();
  if (d === 'EASY' || d === 'BEGINNER') return { level: 1, label: 'Easy' };
  if (d === 'HARD' || d === 'EXPERT' || d === 'ADVANCED') return { level: 3, label: 'Hard' };
  return { level: 2, label: 'Medium' };
}

export const formatAmount = (value: string | number) =>
  Number(value).toLocaleString('en-US', { maximumFractionDigits: 2 });

export const BountyCard: React.FC<BountyCardProps> = ({ bounty, onClick }) => {
  const protocol = bounty.protocol || bounty.repository?.organization?.name || 'Independent';
  const reward = bounty.rewardAmount || bounty.amount?.toString() || '0';
  const token = bounty.rewardToken || bounty.currency || 'USDC';
  const { level, label } = difficultyLevel(bounty.difficulty);
  const daysLeft = bounty.daysLeft ?? 0;
  const applicants = bounty.applicants ?? 0;

  return (
    <MotionDiv
      layoutId={`bounty-${bounty.id}`}
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      whileHover={{ y: -4 }}
      transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
      onClick={() => onClick(bounty)}
      role="button"
      tabIndex={0}
      onKeyDown={(e: React.KeyboardEvent) => (e.key === 'Enter' || e.key === ' ') && onClick(bounty)}
      className="group relative flex flex-col rounded-[14px] cursor-pointer border border-white/[0.08] hover:border-[var(--accent)]/35 transition-[border-color,box-shadow] duration-300 shadow-[0_20px_40px_-30px_rgb(0_0_0_/_0.9)] hover:shadow-[0_28px_50px_-28px_rgb(0_0_0_/_0.95),0_0_0_1px_rgb(var(--accent-rgb)_/_0.08)]"
      style={{ background: 'linear-gradient(180deg, rgb(var(--line-rgb) / 0.03), transparent 50%), var(--surface)' }}
    >
      {/* Notice body */}
      <div className="p-5 pb-4 flex-1">
        <div className="flex items-center gap-3 mb-4">
          <Monogram name={protocol} size={34} logo={bounty.repository?.organization?.logo} />
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-medium text-slate-300 truncate">{protocol}</p>
            <p className="font-mono text-[10px] tracking-[0.14em] uppercase text-slate-500 mt-0.5">
              {bounty.kind ? KIND_LABEL[bounty.kind] : 'Bounty'}
              {bounty.githubIssueNumber ? ` · #${bounty.githubIssueNumber}` : ''}
            </p>
          </div>
        </div>

        <h3
          className="font-display text-[1.22rem] leading-[1.25] text-white mb-2.5 line-clamp-2 group-hover:text-[var(--accent-hi)] transition-colors"
          style={{ fontVariationSettings: '"opsz" 36, "SOFT" 40', fontWeight: 500 }}
        >
          {bounty.title}
        </h3>
        <p className="text-[13px] leading-relaxed text-slate-400 line-clamp-2">{bounty.description}</p>

        {(bounty.autoRelease || bounty.isGoodFirst || bounty.tags?.length > 0) && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 mt-4">
            {bounty.autoRelease && (
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400">
                <GitMerge className="w-3 h-3" /> Pays on merge
              </span>
            )}
            {bounty.isGoodFirst && (
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-300">
                <Sprout className="w-3 h-3" /> Good first issue
              </span>
            )}
            {bounty.tags?.slice(0, 3).map((tag) => (
              <span key={tag} className="font-mono text-[10.5px] text-slate-500">#{tag.toLowerCase().replace(/\s+/g, '-')}</span>
            ))}
          </div>
        )}
      </div>

      {/* Tear-off reward stub */}
      <div className="perforation mx-0" />
      <div className="px-5 py-4 flex items-end justify-between gap-4 rounded-b-[14px] transition-colors duration-300 group-hover:bg-[var(--accent)]/[0.035]">
        <div>
          <p className="t-label mb-1">Reward</p>
          <p className="font-mono leading-none">
            <span className="text-[1.45rem] font-semibold text-white tracking-tight">{formatAmount(reward)}</span>
            <span className="ml-1.5 text-[11px] font-semibold tracking-wider text-[var(--accent)]">{token}</span>
          </p>
        </div>
        <div className="text-right">
          <div className="flex items-center justify-end gap-1 mb-2" title={`Difficulty: ${label}`}>
            {[1, 2, 3].map((i) => (
              <span
                key={i}
                className="w-[7px] h-[7px] rotate-45 rounded-[1px]"
                style={{ background: i <= level ? 'var(--accent)' : 'rgb(var(--line-rgb) / 0.14)' }}
              />
            ))}
            <span className="ml-1.5 font-mono text-[10px] uppercase tracking-[0.12em] text-slate-500">{label}</span>
          </div>
          <div className="flex items-center justify-end gap-3 font-mono text-[11px] text-slate-500">
            <span className="flex items-center gap-1"><Clock className="w-3 h-3" />{daysLeft}d</span>
            <span className="flex items-center gap-1"><Users className="w-3 h-3" />{applicants}</span>
          </div>
        </div>
      </div>
    </MotionDiv>
  );
};
