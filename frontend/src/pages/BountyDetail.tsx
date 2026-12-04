import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { ArrowLeft, ExternalLink, Calendar, Target, Shield, Send, CheckCircle2, Trash2, Lock } from 'lucide-react';
import { Bounty, Submission } from '../types';
import { Button, Badge } from '../components/UIComponents';
import { SubmitWorkModal } from '../components/SubmitWorkModal';
import { SubmissionsPanel } from '../components/SubmissionsPanel';
import { useWallet, wagmiConfig } from '../contexts/WalletContext';
import api from '../services/api';
import { refundFunds, extendBountyOnChain, approveAndLockFunds, type Currency } from '../services/escrow';
import { KIND_LABEL } from '../types';
import { Monogram } from '../components/UIComponents';
import { formatAmount } from '../components/BountyCard';

const MotionDiv = motion.div as any;

interface BountyDetailProps {
  bounty: Bounty;
  onBack: () => void;
}

const fieldCls =
  'w-full bg-[var(--surface-2)] border border-white/8 rounded-xl px-4 py-2.5 text-sm text-slate-200 ' +
  'placeholder-slate-600 outline-none transition-all focus:border-violet-500/50 focus:ring-2 focus:ring-violet-500/12';

const MetaRow: React.FC<{ icon: React.ReactNode; label: string; value: React.ReactNode }> = ({ icon, label, value }) => (
  <div className="flex items-center justify-between py-3" style={{ borderBottom: '1px solid rgb(var(--line-rgb) / 0.06)' }}>
    <span className="t-meta flex items-center gap-2">{icon}{label}</span>
    <span>{value}</span>
  </div>
);

export const BountyDetail: React.FC<BountyDetailProps> = ({ bounty, onBack }) => {
  const { user } = useWallet();
  const [showSubmitModal, setShowSubmitModal] = useState(false);
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [userHasSubmitted, setUserHasSubmitted] = useState(false);
  const [, setLoading] = useState(true);
  const [isRefunding, setIsRefunding] = useState(false);
  const [isExtending, setIsExtending] = useState(false);
  const [extendDays, setExtendDays] = useState('7');
  const [isDeleting, setIsDeleting] = useState(false);
  const [fundDays, setFundDays] = useState(String(bounty.durationDays ?? 14));
  const [fundAutoRelease, setFundAutoRelease] = useState(true);
  const [isFunding, setIsFunding] = useState(false);
  const [fundError, setFundError] = useState<string | null>(null);

  const fetchSubmissions = async () => {
    try {
      const response = await api.submissions.getForBounty(bounty.id);
      setSubmissions(response.data);
      if (user?.user?.id) {
        setUserHasSubmitted(response.data.some((s: Submission) => s.userId === user.user?.id));
      }
    } catch (e) { console.error(e); } finally { setLoading(false); }
  };

  useEffect(() => { fetchSubmissions(); }, [bounty.id, user]);

  const isOwner = !!user.user?.id && user.user.id === bounty.creatorId;
  const isCompleted = bounty.status === 'COMPLETED';
  const isOpen = bounty.status === 'OPEN' || bounty.status === 'IN_REVIEW';
  const protocol = (bounty as any).protocol || bounty.repository?.organization?.name || 'Independent';
  const rewardAmount = (bounty as any).rewardAmount || bounty.amount?.toString() || '0';
  const rewardToken = (bounty as any).rewardToken || bounty.currency || 'USDC';
  const difficulty = bounty.difficulty || 'Intermediate';
  const daysLeft = bounty.expiresAt
    ? Math.max(0, Math.ceil((new Date(bounty.expiresAt).getTime() - Date.now()) / 86_400_000))
    : (bounty as any).daysLeft ?? 0;
  const hasLockedFunds = !!bounty.escrowId;
  // The contract keeps funds claimable for DISPUTE_WINDOW (3 days) after expiry before refunds open.
  const refundOpensAt = bounty.expiresAt ? new Date(bounty.expiresAt).getTime() + 3 * 24 * 60 * 60 * 1000 : Infinity;
  const canRefund = isOwner && hasLockedFunds && !isCompleted && bounty.status !== 'CANCELLED' && Date.now() >= refundOpensAt;
  const canExtend = isOwner && hasLockedFunds && !isCompleted && bounty.status !== 'CANCELLED';

  const isDraft = bounty.status === 'DRAFT';
  const repoConnected = !!(bounty.repository as any)?.installationId;

  // How this bounty is actually verified and paid, so contributors know what "done" means.
  const acceptanceCriteria = repoConnected
    ? [
        `Pull request to ${bounty.repository?.fullName} merged into the default branch by a maintainer`,
        'The PR is opened from your linked GitHub account',
        bounty.autoRelease
          ? 'Payment is released automatically 24 hours after the merge'
          : 'The bounty creator releases payment after the merge',
      ]
    : bounty.kind && !['CODE', 'DOCS'].includes(bounty.kind)
      ? ['Submit a link the bounty creator can open', 'The creator reviews the deliverable against the requirements', 'Payment is released when the creator approves it']
      : ['Submit a pull request link', 'The bounty creator reviews it against the requirements', 'Payment is released when the creator approves it'];

  // Drafts (e.g. from a /bounty comment on GitHub) go live once the creator funds them.
  const handleFund = async () => {
    const days = parseInt(fundDays);
    if (!days || days < 1 || days > 365) { setFundError('Duration must be 1–365 days'); return; }
    setIsFunding(true);
    setFundError(null);
    try {
      const { lockHash } = await approveAndLockFunds(
        wagmiConfig, Number(bounty.amount), bounty.currency as Currency, bounty.id, days,
        repoConnected && fundAutoRelease,
      );
      // The chain sync links the funding too, so a failure here is retried by the backend.
      await api.bounties.updateEscrow(bounty.id, lockHash).catch(() => {});
      window.location.assign(`?bounty=${bounty.id}`);
    } catch (e: any) {
      setFundError(e?.shortMessage || e?.message || 'Funding failed');
    } finally { setIsFunding(false); }
  };

  const handleRefund = async () => {
    if (!bounty.id) return;
    setIsRefunding(true);
    try { await refundFunds(wagmiConfig, bounty.id); alert('Funds refunded!'); onBack(); }
    catch (e: any) { alert(e.message || 'Failed to refund'); }
    finally { setIsRefunding(false); }
  };

  const handleExtend = async () => {
    const days = parseInt(extendDays);
    if (!bounty.id || isNaN(days) || days <= 0) return;
    setIsExtending(true);
    try {
      await extendBountyOnChain(wagmiConfig, bounty.id, days);
      await api.bounties.extendBounty(bounty.id, days);
      alert(`Extended by ${days} days!`);
      window.location.reload();
    } catch (e: any) { alert(e.message || 'Failed to extend'); }
    finally { setIsExtending(false); }
  };

  const handleDelete = async () => {
    if (!bounty.id || !window.confirm('Delete this bounty? This cannot be undone.')) return;
    setIsDeleting(true);
    try { await api.bounties.delete(bounty.id); alert('Bounty deleted'); onBack(); }
    catch (e: any) { alert(e.message || 'Failed to delete'); }
    finally { setIsDeleting(false); }
  };

  return (
    <div className="page-wrapper" style={{ maxWidth: '72rem', paddingTop: '4rem' }}>

      <button
        onClick={onBack}
        className="inline-flex items-center gap-2 mb-10 transition-colors hover:text-slate-200"
        style={{ color: 'var(--ink-4)', fontSize: '0.8125rem' }}
      >
        <ArrowLeft className="w-4 h-4" />
        Back to Marketplace
      </button>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">

        {/* Main column */}
        <div className="lg:col-span-2 space-y-5">
          <MotionDiv initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="panel">

            {/* Header */}
            <div className="flex items-start gap-4 mb-6">
              <Monogram name={protocol} size={48} logo={bounty.repository?.organization?.logo} />
              <div className="flex-1 min-w-0">
                <p className="font-mono text-[10.5px] uppercase tracking-[0.16em] text-slate-500 mb-2 flex items-center gap-2 flex-wrap">
                  <span className="text-slate-300">{protocol}</span>
                  {bounty.kind && <><span>·</span><span>{KIND_LABEL[bounty.kind]}</span></>}
                  {isCompleted && <Badge type="success">Completed</Badge>}
                  {isDraft && <Badge type="warning">Draft · not funded</Badge>}
                </p>
                <h1 className="t-page-title mb-3" style={{ fontSize: 'clamp(1.9rem, 3vw, 2.5rem)' }}>{bounty.title}</h1>
                <div className="flex items-center gap-2 flex-wrap">
                  {((bounty as any).protocolUrl || bounty.repository?.url) && (
                    <>
                      <a
                        href={(bounty as any).protocolUrl || bounty.repository?.url}
                        target="_blank" rel="noopener noreferrer"
                        className="t-meta flex items-center gap-1 hover:text-violet-400 transition-colors"
                        style={{ color: 'var(--accent)' }}
                      >
                        View Protocol <ExternalLink className="w-3 h-3" />
                      </a>
                    </>
                  )}
                  {bounty.githubIssueUrl && (
                    <>
                      <span className="t-meta">·</span>
                      <a href={bounty.githubIssueUrl} target="_blank" rel="noopener noreferrer"
                        className="t-meta flex items-center gap-1 hover:text-violet-400 transition-colors"
                        style={{ color: 'var(--accent)' }}>
                        GitHub issue #{bounty.githubIssueNumber} <ExternalLink className="w-3 h-3" />
                      </a>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Body sections */}
            <div className="space-y-6">
              <section>
                <h2 className="t-section-title mb-3">Description</h2>
                <p className="t-body">{bounty.description}</p>
              </section>

              <hr className="sg-divider" style={{ margin: 0 }} />

              <section>
                <h2 className="t-section-title mb-3">Requirements</h2>
                {bounty.requirements && bounty.requirements.length > 0 ? (
                  <ul className="space-y-2">
                    {bounty.requirements.map((req, i) => (
                      <li key={i} className="flex items-start gap-3">
                        <span className="mt-2 w-1.5 h-1.5 rounded-full flex-shrink-0 bg-violet-500" />
                        <span className="t-body">{req}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="t-body italic" style={{ color: 'var(--ink-4)' }}>No specific requirements listed.</p>
                )}
              </section>

              <hr className="sg-divider" style={{ margin: 0 }} />

              <section>
                <h2 className="t-section-title mb-3">Acceptance Criteria</h2>
                <ul className="space-y-2">
                  {acceptanceCriteria.map((c, i) => (
                    <li key={i} className="flex items-start gap-3">
                      <span className="mt-2 w-1.5 h-1.5 rounded-full flex-shrink-0 bg-emerald-500" />
                      <span className="t-body">{c}</span>
                    </li>
                  ))}
                </ul>
              </section>
            </div>
          </MotionDiv>

          {submissions.length > 0 && (
            <MotionDiv initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }}>
              <SubmissionsPanel
                bountyId={bounty.id}
                isFunded={hasLockedFunds}
                bountyStatus={bounty.status}
                escrowId={bounty.escrowId}
                expiresAt={bounty.expiresAt}
                currentUserId={user.user?.id}
                submissions={submissions}
                onSubmissionUpdated={fetchSubmissions}
                isOwner={isOwner}
              />
            </MotionDiv>
          )}
        </div>

        {/* Sidebar */}
        <div>
          <MotionDiv
            initial={{ opacity: 0, x: 16 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: 0.15 }}
            className="panel sticky top-20"
          >
            {/* Reward, written like a cheque */}
            <div className="mb-5">
              <div className="flex items-center justify-between mb-3">
                <p className="t-label">Reward</p>
                {hasLockedFunds ? (
                  <span className="inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-[0.14em] text-emerald-400">
                    <Lock className="w-3 h-3" /> In escrow
                  </span>
                ) : Number(bounty.amount) > 0 ? (
                  <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-amber-400">Not funded</span>
                ) : null}
              </div>
              <p className="font-mono leading-none">
                <span className="text-[2.6rem] font-semibold tracking-tight text-white">{formatAmount(rewardAmount)}</span>
                <span className="ml-2 text-sm font-semibold tracking-wider text-[var(--accent)]">{rewardToken}</span>
              </p>
            </div>
            <div className="perforation -mx-6 mb-6" />

            {/* Actions */}
            <div className="space-y-2 mb-5">
              {isDraft ? (
                isOwner ? (
                  <div className="space-y-3">
                    <p className="t-body-sm">Fund this bounty to publish it. The reward is locked in escrow until you approve work.</p>
                    <label className="block">
                      <span className="t-meta">Duration (days)</span>
                      <input type="number" min="1" max="365" value={fundDays} onChange={(e) => setFundDays(e.target.value)}
                        className={fieldCls + ' mt-1'} />
                    </label>
                    {repoConnected && (
                      <label className="flex items-start gap-2 cursor-pointer">
                        <input type="checkbox" checked={fundAutoRelease} onChange={(e) => setFundAutoRelease(e.target.checked)}
                          className="mt-1 accent-violet-500" />
                        <span className="t-meta">Pay automatically when the PR is merged (24h window to cancel)</span>
                      </label>
                    )}
                    <Button className="w-full" onClick={handleFund} isLoading={isFunding}>
                      Fund {rewardAmount} {rewardToken}
                    </Button>
                    {fundError && <p className="t-meta" style={{ color: 'var(--danger)' }}>{fundError}</p>}
                  </div>
                ) : (
                  <p className="t-body-sm text-center py-2">Waiting for the maintainer to fund this bounty.</p>
                )
              ) : isCompleted ? (
                <div className="flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl"
                  style={{ background: 'rgb(var(--ok-rgb) / 0.08)', border: '1px solid rgb(var(--ok-rgb) / 0.18)' }}>
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  <span className="t-body-sm font-medium text-emerald-400">Bounty Completed</span>
                </div>
              ) : (userHasSubmitted && !isOwner) ? (
                <Button className="w-full" variant="secondary" icon={<CheckCircle2 className="w-4 h-4" />} onClick={() => setShowSubmitModal(true)}>
                  Manage Submission
                </Button>
              ) : (isOpen && !isOwner) ? (
                <Button className="w-full" icon={<Send className="w-4 h-4" />} onClick={() => setShowSubmitModal(true)}>
                  Submit Work
                </Button>
              ) : null}

              {canRefund && (
                <Button variant="outline" className="w-full" onClick={handleRefund} isLoading={isRefunding}>
                  Refund Locked Funds
                </Button>
              )}

              {canExtend && (
                <div>
                  <div className="flex gap-2">
                    <input type="number" min="1" value={extendDays} onChange={e => setExtendDays(e.target.value)}
                      placeholder="Days" className={fieldCls} style={{ flex: 1 }} />
                    <Button variant="outline" onClick={handleExtend} isLoading={isExtending}>Extend</Button>
                  </div>
                  <p className="t-meta mt-1.5">Extend the bounty duration</p>
                </div>
              )}

              <Button variant="outline" className="w-full">Share Bounty</Button>

              {isOwner && (
                <Button variant="danger" className="w-full" icon={<Trash2 className="w-4 h-4" />}
                  onClick={handleDelete} isLoading={isDeleting}>
                  Delete Bounty
                </Button>
              )}
            </div>

            {/* Meta */}
            <MetaRow icon={<Target className="w-3.5 h-3.5" />} label="Difficulty"
              value={<Badge type={difficulty === 'Expert' || difficulty === 'HARD' ? 'warning' : 'default'}>{difficulty}</Badge>} />
            <MetaRow icon={<Calendar className="w-3.5 h-3.5" />} label="Deadline"
              value={<span className="t-body-sm font-medium" style={{ color: 'var(--ink-1)' }}>
                {isDraft ? 'Starts when funded' : bounty.expiresAt ? `${daysLeft} days left` : 'None'}
              </span>} />
            <MetaRow icon={<Shield className="w-3.5 h-3.5" />} label="Payout"
              value={<span className="t-body-sm font-medium" style={{ color: 'var(--ink-1)' }}>
                {bounty.autoRelease ? 'Automatic on merge' : repoConnected ? 'Creator releases after merge' : 'On creator approval'}
              </span>} />
          </MotionDiv>
        </div>
      </div>

      <SubmitWorkModal bountyId={bounty.id} bountyTitle={bounty.title}
        githubRepo={(bounty.repository as any)?.installationId ? bounty.repository?.fullName : undefined}
        kind={bounty.kind}
        isOpen={showSubmitModal} onClose={() => setShowSubmitModal(false)} onSuccess={fetchSubmissions} />
    </div>
  );
};