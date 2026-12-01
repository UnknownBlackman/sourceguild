import React from 'react';
import { motion } from 'framer-motion';
import { Clock, Users, ArrowRight } from 'lucide-react';
import { Bounty } from '../types';
import { Badge } from './UIComponents';

const MotionDiv = motion.div as any;

interface BountyCardProps {
  bounty: Bounty;
  onClick: (bounty: Bounty) => void;
}

function getDifficultyBadgeType(difficulty: string): 'purple' | 'warning' | 'blue' | 'red' {
  const d = (difficulty || '').toUpperCase();
  if (d === 'EASY' || d === 'BEGINNER') return 'blue';
  if (d === 'HARD' || d === 'EXPERT' || d === 'ADVANCED') return 'red';
  return 'purple';
}

export const BountyCard: React.FC<BountyCardProps> = ({ bounty, onClick }) => {
  const protocol = bounty.protocol || bounty.repository?.organization?.name || 'Unknown';
  const rewardAmount = bounty.rewardAmount || bounty.amount?.toString() || '0';
  const rewardToken = bounty.rewardToken || bounty.currency || 'USDC';
  const difficulty = bounty.difficulty || 'Intermediate';
  const daysLeft = bounty.daysLeft ?? 7;
  const applicants = bounty.applicants ?? 0;

  // Protocol avatar letter
  const avatarLetter = protocol.charAt(0).toUpperCase();

  // Generate a stable hue from the protocol name for the avatar gradient
  const hue = protocol.split('').reduce((acc, c) => acc + c.charCodeAt(0), 0) % 360;

  return (
    <MotionDiv
      layoutId={`bounty-${bounty.id}`}
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      whileHover={{ y: -3 }}
      transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
      className="group relative rounded-2xl border border-white/8 bg-[#0e0e14] cursor-pointer overflow-hidden"
      style={{
        boxShadow: '0 1px 0 0 rgba(255,255,255,0.04) inset, 0 4px 20px -8px rgba(0,0,0,0.5)',
        transition: 'border-color 0.2s, box-shadow 0.2s, transform 0.2s',
      }}
      onClick={() => onClick(bounty)}
      onMouseEnter={(e: any) => {
        e.currentTarget.style.borderColor = 'rgba(255,255,255,0.12)';
        e.currentTarget.style.boxShadow =
          '0 1px 0 0 rgba(255,255,255,0.04) inset, 0 12px 40px -8px rgba(124,58,237,0.15), 0 4px 20px -8px rgba(0,0,0,0.5)';
      }}
      onMouseLeave={(e: any) => {
        e.currentTarget.style.borderColor = 'rgba(255,255,255,0.08)';
        e.currentTarget.style.boxShadow =
          '0 1px 0 0 rgba(255,255,255,0.04) inset, 0 4px 20px -8px rgba(0,0,0,0.5)';
      }}
    >
      {/* Top gradient shimmer on hover */}
      <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/10 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-500" />
      {/* Subtle card inner gradient */}
      <div className="absolute inset-0 bg-gradient-to-br from-white/[0.025] to-transparent pointer-events-none" />

      <div className="relative z-10 p-5">
        {/* Header row */}
        <div className="flex items-start justify-between mb-4">
          <div className="flex items-center gap-3">
            {/* Protocol avatar */}
            <div
              className="w-10 h-10 rounded-xl flex items-center justify-center text-sm font-bold text-white flex-shrink-0 border border-white/10"
              style={{
                background: `linear-gradient(135deg, hsl(${hue}, 60%, 25%) 0%, hsl(${hue + 40}, 50%, 15%) 100%)`,
              }}
            >
              {avatarLetter}
            </div>
            <div className="min-w-0">
              <p className="text-[10px] font-semibold text-slate-500 uppercase tracking-widest mb-0.5 truncate">
                {protocol}
              </p>
              <h3 className="text-sm font-semibold text-slate-100 leading-snug line-clamp-2 group-hover:text-white transition-colors">
                {bounty.title}
              </h3>
            </div>
          </div>
          <Badge type={getDifficultyBadgeType(difficulty)}>{difficulty}</Badge>
        </div>

        {/* Description */}
        <p className="text-slate-500 text-xs leading-relaxed line-clamp-2 mb-4">
          {bounty.description}
        </p>

        {/* Tags */}
        {bounty.tags && bounty.tags.length > 0 && (
          <div className="flex flex-wrap gap-1.5 mb-4">
            {bounty.tags.slice(0, 4).map((tag) => (
              <span
                key={tag}
                className="text-[10px] text-slate-500 bg-white/4 border border-white/6 px-2 py-0.5 rounded-md"
              >
                {tag}
              </span>
            ))}
            {bounty.tags.length > 4 && (
              <span className="text-[10px] text-slate-600 px-2 py-0.5">
                +{bounty.tags.length - 4}
              </span>
            )}
          </div>
        )}

        {/* Footer */}
        <div className="flex items-center justify-between pt-3.5 border-t border-white/6">
          {/* Reward */}
          <div className="flex items-baseline gap-1">
            <span className="text-base font-bold text-white font-mono tracking-tight">
              ${rewardAmount}
            </span>
            <span className="text-xs text-slate-500 font-medium">{rewardToken}</span>
          </div>

          {/* Meta + CTA */}
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-3 text-[11px] text-slate-600">
              <span className="flex items-center gap-1">
                <Clock className="w-3 h-3" />
                {daysLeft}d
              </span>
              <span className="flex items-center gap-1">
                <Users className="w-3 h-3" />
                {applicants}
              </span>
            </div>
            <div className="w-6 h-6 rounded-full bg-white/4 border border-white/8 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-all duration-200 group-hover:border-primary/30 group-hover:bg-primary/10">
              <ArrowRight className="w-3 h-3 text-primary" />
            </div>
          </div>
        </div>
      </div>
    </MotionDiv>
  );
};