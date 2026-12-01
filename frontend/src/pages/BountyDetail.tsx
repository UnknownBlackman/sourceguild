import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { ArrowLeft, ExternalLink, Calendar, Target, Shield, Send, CheckCircle2, Trash2 } from 'lucide-react';
import { Bounty, Submission } from '../types';
import { Button, Badge } from '../components/UIComponents';
import { SubmitWorkModal } from '../components/SubmitWorkModal';
import { SubmissionsPanel } from '../components/SubmissionsPanel';
import { useWallet, wagmiConfig } from '../contexts/WalletContext';
import api from '../services/api';
import { refundFunds, extendBountyOnChain } from '../services/escrow';

const MotionDiv = motion.div as any;

interface BountyDetailProps {
  bounty: Bounty;
  onBack: () => void;
}

const fieldCls =
  'w-full bg-[#13131a] border border-white/8 rounded-xl px-4 py-2.5 text-sm text-slate-200 ' +
  'placeholder-slate-600 outline-none transition-all focus:border-violet-500/50 focus:ring-2 focus:ring-violet-500/12';

const MetaRow: React.FC<{ icon: React.ReactNode; label: string; value: React.ReactNode }> = ({ icon, label, value }) => (
  <div className="flex items-center justify-between py-3" style={{ borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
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
  const protocol = (bounty as any).protocol || bounty.repository?.company?.name || 'Unknown';
  const rewardAmount = (bounty as any).rewardAmount || bounty.amount?.toString() || '0';
  const rewardToken = (bounty as any).rewardToken || bounty.currency || 'USDC';
  const usdValue = (bounty as any).usdValue || bounty.amount || 0;
  const difficulty = bounty.difficulty || 'Intermediate';
  const daysLeft = (bounty as any).daysLeft ?? 7;
  const hasLockedFunds = !!bounty.escrowId;
  // The contract keeps funds claimable for DISPUTE_WINDOW (3 days) after expiry before refunds open.
  const refundOpensAt = bounty.expiresAt ? new Date(bounty.expiresAt).getTime() + 3 * 24 * 60 * 60 * 1000 : Infinity;
  const canRefund = isOwner && hasLockedFunds && !isCompleted && bounty.status !== 'CANCELLED' && Date.now() >= refundOpensAt;
  const canExtend = isOwner && hasLockedFunds && !isCompleted && bounty.status !== 'CANCELLED';
  const hue = protocol.split('').reduce((a: number, c: string) => a + c.charCodeAt(0), 0) % 360;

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
        style={{ color: '#606078', fontSize: '0.8125rem' }}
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
              <div
                className="w-12 h-12 rounded-xl flex items-center justify-center text-base font-bold text-white flex-shrink-0"
                style={{
                  background: `linear-gradient(135deg,hsl(${hue},55%,22%),hsl(${hue + 40},45%,14%))`,
                  border: '1px solid rgba(255,255,255,0.1)',
                }}
              >
                {protocol.charAt(0).toUpperCase()}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2 mb-1.5">
                  <h1 className="t-page-title">{bounty.title}</h1>
                  {isCompleted && <Badge type="success">Completed</Badge>}
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="t-meta">{protocol}</span>
                  {((bounty as any).protocolUrl || bounty.repository?.url) && (
                    <>
                      <span className="t-meta">·</span>
                      <a
                        href={(bounty as any).protocolUrl || bounty.repository?.url}
                        target="_blank" rel="noopener noreferrer"
                        className="t-meta flex items-center gap-1 hover:text-violet-400 transition-colors"
                        style={{ color: '#7c3aed' }}
                      >
                        View Protocol <ExternalLink className="w-3 h-3" />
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
                  <p className="t-body italic" style={{ color: '#606078' }}>No specific requirements listed.</p>
                )}
              </section>

              <hr className="sg-divider" style={{ margin: 0 }} />

              <section>
                <h2 className="t-section-title mb-3">Acceptance Criteria</h2>
                <ul className="space-y-2">
                  {['Pull Request merged into main branch', 'Passing CI/CD pipeline', 'Sign-off from protocol engineering lead'].map((c, i) => (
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
            {/* Reward */}
            <div className="mb-5 pb-5" style={{ borderBottom: '1px solid rgba(255,255,255,0.07)' }}>
              <p className="t-label mb-2">Total Reward</p>
              <div className="flex items-baseline gap-2">
                <span className="t-stat">${rewardAmount}</span>
                <span className="t-body-sm font-medium">{rewardToken}</span>
              </div>
              <p className="t-meta mt-1">≈ ${usdValue} USD</p>
            </div>

            {/* Actions */}
            <div className="space-y-2 mb-5">
              {isCompleted ? (
                <div className="flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl"
                  style={{ background: 'rgba(16,185,129,0.08)', border: '1px solid rgba(16,185,129,0.18)' }}>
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
              value={<span className="t-body-sm font-medium" style={{ color: '#f0f0f8' }}>{daysLeft} days left</span>} />
            <MetaRow icon={<Shield className="w-3.5 h-3.5" />} label="Type"
              value={<span className="t-body-sm font-medium" style={{ color: '#f0f0f8' }}>Contest</span>} />
          </MotionDiv>
        </div>
      </div>

      <SubmitWorkModal bountyId={bounty.id} bountyTitle={bounty.title}
        githubRepo={(bounty.repository as any)?.installationId ? bounty.repository?.fullName : undefined}
        isOpen={showSubmitModal} onClose={() => setShowSubmitModal(false)} onSuccess={fetchSubmissions} />
    </div>
  );
};