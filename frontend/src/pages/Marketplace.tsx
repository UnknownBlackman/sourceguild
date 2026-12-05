import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { Search, SlidersHorizontal, X } from 'lucide-react';
import { Bounty, FilterType } from '../types';
import { BountyCard, formatAmount } from '../components/BountyCard';
import { Button, SkeletonCard, EmptyState } from '../components/UIComponents';
import api from '../services/api';

const MotionDiv = motion.div as any;

const fadeUpChild = {
  hidden: { opacity: 0, y: 20 },
  show: { opacity: 1, y: 0, transition: { duration: 0.45, ease: [0.16, 1, 0.3, 1] } },
};

const gridStagger = {
  hidden: {},
  show: { transition: { staggerChildren: 0.07 } },
};

interface MarketplaceProps {
  onSelectBounty: (bounty: Bounty) => void;
  onPostBounty?: () => void;
}

function transformBountyForUI(apiBounty: any): Bounty {
  return {
    id: apiBounty.id,
    title: apiBounty.title,
    description: apiBounty.description,
    creatorId: apiBounty.creatorId,
    repositoryId: apiBounty.repositoryId,
    repository: apiBounty.repository,
    amount: apiBounty.amount,
    currency: apiBounty.currency,
    tags: apiBounty.tags || [],
    skills: apiBounty.skills || [],
    isGoodFirst: apiBounty.isGoodFirst || false,
    createdAt: apiBounty.createdAt,
    updatedAt: apiBounty.updatedAt,
    protocolUrl: apiBounty.protocolUrl,
    githubIssueUrl: apiBounty.githubIssueUrl,
    requirements: apiBounty.requirements,
    // Escrow state: the detail page needs these to pay out, refund and extend.
    expiresAt: apiBounty.expiresAt,
    escrowTxHash: apiBounty.escrowTxHash,
    escrowId: apiBounty.escrowId,
    autoRelease: apiBounty.autoRelease,
    kind: apiBounty.kind,
    githubIssueNumber: apiBounty.githubIssueNumber,
    durationDays: apiBounty.durationDays,
    protocol: apiBounty.repository?.organization?.name || 'Unknown',
    rewardAmount: apiBounty.amount?.toString() || '0',
    rewardToken: apiBounty.currency || 'USDC',
    difficulty: apiBounty.difficulty,
    daysLeft: Math.max(1, Math.ceil(
      (new Date(apiBounty.expiresAt || Date.now() + 7 * 86400000).getTime() - Date.now()) / 86400000
    )),
    applicants: apiBounty._count?.submissions || 0,
    status: apiBounty.status,
  };
}

const STATUS_OPTIONS = ['ALL', 'OPEN', 'COMPLETED', 'EXPIRED', 'CANCELLED'] as const;
type StatusFilter = typeof STATUS_OPTIONS[number];

export const Marketplace: React.FC<MarketplaceProps> = ({ onSelectBounty, onPostBounty }) => {
  const [filter, setFilter] = useState<FilterType>(FilterType.ALL);
  const [searchQuery, setSearchQuery] = useState('');
  const [bounties, setBounties] = useState<Bounty[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [showStatusDropdown, setShowStatusDropdown] = useState(false);

  useEffect(() => {
    const fetchBounties = async () => {
      setIsLoading(true);
      setError(null);
      try {
        const response = await api.bounties.getAll({ limit: 50 });
        const apiBounties = response.data.data || [];
        setBounties(apiBounties.map(transformBountyForUI));
      } catch (err) {
        console.error('Failed to fetch bounties:', err);
        setError('Could not connect to server. Showing cached data.');
      } finally {
        setIsLoading(false);
      }
    };
    fetchBounties();
  }, []);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      if (showStatusDropdown && !target.closest('.status-filter-dropdown')) {
        setShowStatusDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showStatusDropdown]);

  // Category tabs → bounty kinds. Older bounties without a kind fall back to tag matching.
  const KINDS_FOR: Partial<Record<FilterType, string[]>> = {
    [FilterType.DEV]: ['CODE'],
    [FilterType.DESIGN]: ['DESIGN'],
    [FilterType.CONTENT]: ['DOCS', 'CONTENT'],
    [FilterType.AUDIT]: ['AUDIT'],
  };

  const filteredBounties = bounties.filter((bounty) => {
    const kindMatch = bounty.kind && filter !== FilterType.ALL
      ? KINDS_FOR[filter]?.includes(bounty.kind) ?? false
      : null;
    const matchesFilter = kindMatch ?? (
      filter === FilterType.ALL ||
      (filter === FilterType.DEV &&
        bounty.tags.some((t) => ['Frontend', 'Backend', 'Fullstack', 'Solidity', 'React', 'Integration', 'SDK'].includes(t))) ||
      (filter === FilterType.DESIGN &&
        bounty.tags.some((t) => ['Design', 'UI/UX', 'Figma', 'Motion', 'Video'].includes(t))) ||
      (filter === FilterType.CONTENT &&
        bounty.tags.some((t) => ['Content', 'Docs', 'Technical Writing'].includes(t))) ||
      (filter === FilterType.AUDIT &&
        bounty.tags.some((t) => ['Audit', 'Security', 'Solidity'].includes(t))));

    const matchesSearch =
      searchQuery === '' ||
      bounty.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (bounty.protocol || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
      bounty.tags.some((tag) => tag.toLowerCase().includes(searchQuery.toLowerCase()));

    const matchesStatus = statusFilter === 'ALL' || bounty.status === statusFilter;

    return matchesFilter && matchesSearch && matchesStatus;
  });

  const openBounties = bounties.filter((b) => b.status === 'OPEN');
  const openCount = openBounties.length;
  const openTotal = openBounties.reduce((sum, b) => sum + Number(b.amount || 0), 0);

  return (
    <div className="pb-24 min-h-screen" style={{ paddingTop: '4.5rem' }}>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">

        {/* ── Page Header ── */}
        <div className="flex flex-col lg:flex-row justify-between items-start lg:items-end gap-8" style={{ marginBottom: '3rem' }}>
          <div className="max-w-xl">
            <span className="t-kicker mb-4">The board</span>
            <h1 className="t-page-title" style={{ fontSize: 'clamp(2.4rem, 4vw, 3.4rem)' }}>
              Open <span className="t-flourish">bounties</span>
            </h1>
            <p className="t-body mt-3">
              Real tasks from real projects. Paid bounties are locked in escrow on-chain, so the reward is there when the work is.
            </p>
          </div>
          <div className="flex flex-wrap items-stretch gap-3">
            {/* Ledger summary: computed from what's actually listed */}
            <div className="flex rounded-[12px] border border-white/[0.08] bg-[var(--surface)] divide-x divide-white/[0.08]">
              <div className="px-5 py-3">
                <p className="t-label">Open</p>
                <p className="font-mono text-xl font-semibold text-white mt-1">{isLoading ? '—' : openCount}</p>
              </div>
              <div className="px-5 py-3">
                <p className="t-label">On the board</p>
                <p className="font-mono text-xl font-semibold text-white mt-1">
                  {isLoading ? '—' : formatAmount(openTotal)}
                  <span className="ml-1.5 text-[11px] tracking-wider text-[var(--accent)]">USD</span>
                </p>
              </div>
            </div>
            <Button variant="primary" onClick={onPostBounty} className="self-center">
              Post a bounty
            </Button>
          </div>
        </div>

        {/* ── Error notice ── */}
        {error && (
          <div
            className="mb-6 px-4 py-3 rounded-xl text-amber-400 text-sm flex items-center gap-2"
            style={{ background: 'rgb(var(--warn-rgb) / 0.08)', border: '1px solid rgb(var(--warn-rgb) / 0.15)' }}
          >
            <span>{error}</span>
          </div>
        )}

        {/* ── Sticky Filter Bar ── */}
        <div
          className="sticky top-16 z-30 py-3.5 -mx-4 px-4 mb-10"
          style={{
            background: 'rgba(13,12,10,0.85)',
            backdropFilter: 'blur(20px)',
            borderBottom: '1px solid rgb(var(--line-rgb) / 0.06)',
          }}
        >
          <div className="flex flex-col md:flex-row gap-3 justify-between items-start md:items-center">

            {/* Search */}
            <div className="relative flex-1 max-w-sm">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-600 w-3.5 h-3.5" />
              <input
                type="text"
                placeholder="Search bounties, protocols, skills..."
                className="w-full text-sm text-slate-200 pl-9 pr-8 py-2 rounded-xl outline-none transition-all"
                style={{
                  background: 'rgba(21,19,16,0.9)',
                  border: '1px solid rgb(var(--line-rgb) / 0.08)',
                  color: 'var(--ink-2)',
                }}
                onFocus={(e) => {
                  e.currentTarget.style.borderColor = 'rgb(var(--accent-rgb) / 0.4)';
                  e.currentTarget.style.boxShadow = '0 0 0 3px rgb(var(--accent-rgb) / 0.08)';
                }}
                onBlur={(e) => {
                  e.currentTarget.style.borderColor = 'rgb(var(--line-rgb) / 0.08)';
                  e.currentTarget.style.boxShadow = 'none';
                }}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              {searchQuery && (
                <button
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-600 hover:text-slate-400"
                  onClick={() => setSearchQuery('')}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Category Filters + Status */}
            <div className="flex items-center gap-2 min-w-0 max-w-full">
              <div className="flex items-center gap-0.5 overflow-x-auto min-w-0 p-1 rounded-[11px] border border-white/[0.08] bg-[var(--surface)] scrollbar-hide">
                {Object.values(FilterType).map((type) => (
                  <button
                    key={type}
                    onClick={() => setFilter(type)}
                    className="whitespace-nowrap px-3.5 py-1.5 rounded-[8px] text-[13px] font-medium transition-all duration-150"
                    style={{
                      background: filter === type ? 'rgb(var(--accent-rgb) / 0.13)' : 'transparent',
                      border: '1px solid transparent',
                      color: filter === type ? 'var(--accent-hi)' : 'var(--ink-3)',
                    }}
                    onMouseEnter={(e) => {
                      if (filter !== type) {
                        (e.currentTarget as HTMLElement).style.color = 'var(--ink-2)';
                        (e.currentTarget as HTMLElement).style.background = 'rgb(var(--line-rgb) / 0.04)';
                      }
                    }}
                    onMouseLeave={(e) => {
                      if (filter !== type) {
                        (e.currentTarget as HTMLElement).style.color = 'var(--ink-3)';
                        (e.currentTarget as HTMLElement).style.background = 'transparent';
                      }
                    }}
                  >
                    {type}
                  </button>
                ))}
              </div>

              {/* Status dropdown */}
              <div className="relative status-filter-dropdown">
                <button
                  onClick={(e) => { e.stopPropagation(); setShowStatusDropdown(!showStatusDropdown); }}
                  className="p-2 rounded-lg transition-all duration-150"
                  style={{
                    background: showStatusDropdown || statusFilter !== 'ALL'
                      ? 'rgb(var(--accent-rgb) / 0.15)'
                      : 'transparent',
                    border: showStatusDropdown || statusFilter !== 'ALL'
                      ? '1px solid rgb(var(--accent-rgb) / 0.3)'
                      : '1px solid rgb(var(--line-rgb) / 0.08)',
                    color: showStatusDropdown || statusFilter !== 'ALL' ? 'var(--accent-hi)' : 'var(--ink-3)',
                  }}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                </button>

                {showStatusDropdown && (
                  <div
                    className="absolute right-0 mt-2 w-44 rounded-xl overflow-hidden z-50"
                    style={{
                      background: 'rgba(21,19,16,0.98)',
                      backdropFilter: 'blur(20px)',
                      border: '1px solid rgb(var(--line-rgb) / 0.1)',
                      boxShadow: '0 16px 48px -8px rgb(var(--shadow-rgb) / 0.8)',
                    }}
                  >
                    <div
                      className="px-3 py-2 text-[10px] font-semibold text-slate-600 uppercase tracking-widest"
                      style={{ borderBottom: '1px solid rgb(var(--line-rgb) / 0.06)' }}
                    >
                      Filter by Status
                    </div>
                    {STATUS_OPTIONS.map((status) => (
                      <button
                        key={status}
                        onClick={() => { setStatusFilter(status); setShowStatusDropdown(false); }}
                        className="w-full text-left px-3 py-2.5 text-sm transition-colors"
                        style={{
                          color: statusFilter === status ? 'var(--accent-hi)' : 'var(--ink-3)',
                          background: statusFilter === status ? 'rgb(var(--accent-rgb) / 0.1)' : 'transparent',
                        }}
                        onMouseEnter={(e) => {
                          if (statusFilter !== status) {
                            (e.currentTarget as HTMLElement).style.background = 'rgb(var(--line-rgb) / 0.04)';
                            (e.currentTarget as HTMLElement).style.color = 'var(--ink-2)';
                          }
                        }}
                        onMouseLeave={(e) => {
                          if (statusFilter !== status) {
                            (e.currentTarget as HTMLElement).style.background = 'transparent';
                            (e.currentTarget as HTMLElement).style.color = 'var(--ink-3)';
                          }
                        }}
                      >
                        {status === 'ALL' ? 'All Statuses' : status.charAt(0) + status.slice(1).toLowerCase()}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* ── Skeleton Loading ── */}
        {isLoading && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {Array.from({ length: 6 }).map((_, i) => (
              <SkeletonCard key={i} />
            ))}
          </div>
        )}

        {/* ── Bounty Grid ── */}
        {!isLoading && filteredBounties.length > 0 && (
          <MotionDiv
            variants={gridStagger}
            initial="hidden"
            whileInView="show"
            viewport={{ once: true, amount: 0.05 }}
            className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6"
          >
            {filteredBounties.map((bounty) => (
              <MotionDiv key={bounty.id} variants={fadeUpChild} className="h-full [&>*]:h-full">
                <BountyCard bounty={bounty} onClick={onSelectBounty} />
              </MotionDiv>
            ))}
          </MotionDiv>
        )}

        {/* ── Empty State ── */}
        {!isLoading && filteredBounties.length === 0 && (
          <EmptyState
            icon={<Search className="w-6 h-6" />}
            title="No bounties found"
            description="Try adjusting your filters or search terms. New bounties are posted daily."
            action={
              <Button variant="secondary" onClick={() => { setSearchQuery(''); setFilter(FilterType.ALL); setStatusFilter('ALL'); }}>
                Clear Filters
              </Button>
            }
          />
        )}
      </div>
    </div>
  );
};