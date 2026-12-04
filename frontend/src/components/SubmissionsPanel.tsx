import React, { useState } from 'react';
import { ExternalLink, Check, X, Clock, User, GitCommit, AlertTriangle, Scale, GitMerge } from 'lucide-react';
import { Button, Badge } from './UIComponents';
import api from '../services/api';
import { wagmiConfig } from '../contexts/WalletContext';
import { cancelQueuedRelease, executeQueuedRelease, releaseFunds } from '../services/escrow';

interface Submission {
  id: string;
  prUrl?: string;
  commitHash?: string;
  description: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN';
  walletAddress: string;
  createdAt: string;
  reviewedAt?: string;
  rejectionReason?: string;
  userId?: string;
  user: { id: string; name?: string; walletAddress: string; avatar?: string };
  dispute?: { id: string; status: 'REQUESTED' | 'OPEN' | 'RESOLVED' | 'DISMISSED'; resolution?: string } | null;
  mergedAt?: string | null;
  releaseAt?: string | null;
  deliverableUrl?: string | null;
}

/** Must match BountyEscrow.DISPUTE_WINDOW. */
const DISPUTE_WINDOW_MS = 3 * 24 * 60 * 60 * 1000;

const DISPUTE_LABEL: Record<string, string> = {
  REQUESTED: 'Dispute requested — awaiting arbiter',
  OPEN: 'Dispute open — refunds paused',
  RESOLVED: 'Dispute resolved',
  DISMISSED: 'Dispute dismissed',
};

interface SubmissionsPanelProps {
  bountyId: string;
  /** Bounty has funds locked in escrow: accepting pays out on-chain. */
  isFunded: boolean;
  bountyStatus: string;
  expiresAt?: string;
  escrowId?: string;
  currentUserId?: string;
  submissions: Submission[];
  onSubmissionUpdated: () => void;
  isOwner: boolean;
}

export const SubmissionsPanel: React.FC<SubmissionsPanelProps> = ({
  bountyId, isFunded, bountyStatus, expiresAt, escrowId, currentUserId, submissions, onSubmissionUpdated, isOwner,
}) => {
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [confirmAccept, setConfirmAccept] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleApprove = async (sub: Submission) => {
    if (confirmAccept !== sub.id) { setConfirmAccept(sub.id); return; }
    setError(null);
    // If the on-chain release went through but the API call failed, reuse that tx on retry
    // instead of trying to release twice.
    const storageKey = `release-tx:${sub.id}`;
    try {
      setProcessingId(sub.id);
      let releaseTxHash: string | undefined;
      if (isFunded) {
        releaseTxHash = localStorage.getItem(storageKey) ?? undefined;
        if (!releaseTxHash) {
          releaseTxHash = await releaseFunds(wagmiConfig, bountyId, sub.walletAddress as `0x${string}`);
          localStorage.setItem(storageKey, releaseTxHash);
        }
      }
      await api.submissions.approve(sub.id, releaseTxHash);
      localStorage.removeItem(storageKey);
      onSubmissionUpdated();
    } catch (e: any) {
      console.error(e);
      const msg = e?.response?.data?.message || e?.shortMessage || e?.message || 'Failed to accept submission';
      setError(localStorage.getItem(storageKey)
        ? `Payment was sent on-chain, but recording it failed: ${msg}. Click Accept again to retry.`
        : msg);
    }
    finally { setProcessingId(null); setConfirmAccept(null); }
  };

  const canDispute = (sub: Submission) => {
    if (!isFunded || sub.dispute || (sub.userId ?? sub.user?.id) !== currentUserId) return false;
    if (bountyStatus === 'COMPLETED' || bountyStatus === 'CANCELLED') return false;
    const now = Date.now();
    const deadline = expiresAt ? new Date(expiresAt).getTime() : Infinity;
    if (now >= deadline + DISPUTE_WINDOW_MS) return false;
    return sub.status === 'REJECTED' || (sub.status === 'PENDING' && now >= deadline);
  };

  const handleDispute = async (sub: Submission) => {
    const reason = window.prompt(
      'Explain why this submission should be paid (at least 20 characters). ' +
      'An arbiter will review it; refunds are paused once they open the dispute.',
    );
    if (!reason) return;
    setError(null);
    try {
      setProcessingId(sub.id);
      await api.disputes.create(sub.id, reason.trim());
      onSubmissionUpdated();
    } catch (e: any) {
      const msg = e?.response?.data?.message;
      setError(Array.isArray(msg) ? msg.join(', ') : msg || 'Failed to request a dispute');
    } finally { setProcessingId(null); }
  };

  const handleCancelPayout = async (sub: Submission) => {
    if (!window.confirm(
      'Cancel this automatic payout? The merged PR goes to an arbiter, who decides how the escrow is split. ' +
      'Only do this if the merge should not have counted as approval.',
    )) return;
    setError(null);
    try {
      setProcessingId(sub.id);
      await cancelQueuedRelease(wagmiConfig, bountyId);
      setTimeout(onSubmissionUpdated, 15_000); // let the backend sync the event
    } catch (e: any) {
      setError(e?.shortMessage || e?.message || 'Failed to cancel payout');
    } finally { setProcessingId(null); }
  };

  const handleExecutePayout = async (sub: Submission) => {
    if (!escrowId) return;
    setError(null);
    try {
      setProcessingId(sub.id);
      await executeQueuedRelease(wagmiConfig, escrowId as `0x${string}`);
      setTimeout(onSubmissionUpdated, 15_000);
    } catch (e: any) {
      setError(e?.shortMessage || e?.message || 'Failed to release payout');
    } finally { setProcessingId(null); }
  };

  const handleReject = async (id: string) => {
    const reason = window.prompt('Rejection reason (optional):');
    try {
      setProcessingId(id);
      await api.submissions.reject(id, reason || 'Submission rejected by reviewer');
      onSubmissionUpdated();
    } catch (e) { console.error(e); }
    finally { setProcessingId(null); }
  };

  const fmt = (d: string) => new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  const truncate = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

  const submissionBg = (status: string) => {
    if (status === 'APPROVED') return { background: 'rgb(var(--ok-rgb) / 0.05)', border: '1px solid rgb(var(--ok-rgb) / 0.18)' };
    if (status === 'REJECTED') return { background: 'rgb(var(--danger-rgb) / 0.05)', border: '1px solid rgb(var(--danger-rgb) / 0.18)' };
    return { background: 'var(--surface-2)', border: '1px solid rgb(var(--line-rgb) / 0.07)' };
  };

  return (
    <div className="panel">
      <div className="section-header">
        <h2 className="t-section-title">
          Submissions
          {submissions.length > 0 && (
            <span className="ml-2 t-meta px-2 py-0.5 rounded-full inline-flex"
              style={{ background: 'rgb(var(--accent-rgb) / 0.1)', color: 'var(--accent-hi)' }}>
              {submissions.length}
            </span>
          )}
        </h2>
      </div>

      {error && (
        <p className="t-body-sm mb-4" style={{ color: 'var(--danger)' }}>{error}</p>
      )}

      {submissions.length === 0 ? (
        <p className="t-body-sm" style={{ color: 'var(--ink-4)' }}>No submissions yet.</p>
      ) : (
        <div className="space-y-4">
          {submissions.map((sub) => (
            <div key={sub.id} className="rounded-xl p-5" style={submissionBg(sub.status)}>

              {/* Row: avatar + name + date + badge */}
              <div className="flex items-start justify-between mb-4">
                <div className="flex items-center gap-3">
                  <div
                    className="w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0"
                    style={{ background: 'var(--surface-3)', border: '1px solid rgb(var(--line-rgb) / 0.08)' }}
                  >
                    {sub.user.avatar
                      ? <img src={sub.user.avatar} alt="" className="w-8 h-8 rounded-full object-cover" />
                      : <User className="w-4 h-4 text-slate-500" />
                    }
                  </div>
                  <div>
                    <p className="t-body-sm font-semibold" style={{ color: 'var(--ink-1)' }}>
                      {sub.user.name || truncate(sub.walletAddress)}
                    </p>
                    <p className="t-meta flex items-center gap-1 mt-0.5">
                      <Clock className="w-3 h-3" />
                      {fmt(sub.createdAt)}
                    </p>
                  </div>
                </div>
                <Badge type={
                  sub.status === 'APPROVED' ? 'success'
                  : sub.status === 'REJECTED' ? 'red'
                  : sub.status === 'WITHDRAWN' ? 'default'
                  : 'purple'
                }>
                  {sub.status === 'APPROVED' ? 'ACCEPTED' : sub.status}
                </Badge>
              </div>

              {/* Content */}
              <div className="space-y-2">
                {sub.prUrl && (
                  <a href={sub.prUrl} target="_blank" rel="noopener noreferrer"
                    className="t-body-sm flex items-center gap-1.5 hover:text-violet-300 transition-colors"
                    style={{ color: 'var(--accent)' }}>
                    <ExternalLink className="w-3.5 h-3.5 flex-shrink-0" />
                    <span className="truncate">{sub.prUrl}</span>
                  </a>
                )}
                {sub.deliverableUrl && (
                  <a href={sub.deliverableUrl} target="_blank" rel="noopener noreferrer"
                    className="t-body-sm flex items-center gap-1.5 hover:text-violet-300 transition-colors"
                    style={{ color: 'var(--accent)' }}>
                    <ExternalLink className="w-3.5 h-3.5 flex-shrink-0" />
                    <span className="truncate">{sub.deliverableUrl}</span>
                  </a>
                )}
                {sub.commitHash && (
                  <p className="t-mono flex items-center gap-1.5" style={{ color: 'var(--ink-4)' }}>
                    <GitCommit className="w-3.5 h-3.5 flex-shrink-0" />
                    {sub.commitHash}
                  </p>
                )}
                {sub.description && (
                  <p className="t-body-sm">{sub.description}</p>
                )}
                {sub.rejectionReason && (
                  <p className="t-meta italic" style={{ color: 'var(--danger)' }}>
                    Reason: {sub.rejectionReason}
                  </p>
                )}
                {sub.mergedAt && (
                  <p className="t-meta flex items-center gap-1.5" style={{ color: 'var(--ok)' }}>
                    <GitMerge className="w-3.5 h-3.5 flex-shrink-0" />
                    PR merged {fmt(sub.mergedAt)}
                    {sub.releaseAt && sub.status !== 'APPROVED' && (
                      new Date(sub.releaseAt).getTime() > Date.now()
                        ? <> · payout releases automatically {fmt(sub.releaseAt)}</>
                        : <> · payout ready to release</>
                    )}
                  </p>
                )}
                {sub.dispute && (
                  <p className="t-meta flex items-center gap-1.5" style={{ color: 'var(--warn)' }}>
                    <Scale className="w-3.5 h-3.5 flex-shrink-0" />
                    {DISPUTE_LABEL[sub.dispute.status]}
                    {sub.dispute.resolution && `: ${sub.dispute.resolution}`}
                  </p>
                )}
              </div>

              {/* Queued auto-release: creator can veto during the window; anyone can execute after */}
              {sub.releaseAt && sub.status !== 'APPROVED' && (
                <div className="flex gap-2 pt-4 mt-4 flex-wrap" style={{ borderTop: '1px solid rgb(var(--line-rgb) / 0.07)' }}>
                  {new Date(sub.releaseAt).getTime() > Date.now() ? (
                    isOwner && (
                      <Button size="sm" variant="outline" onClick={() => handleCancelPayout(sub)}
                        isLoading={processingId === sub.id} disabled={processingId !== null}
                        icon={<X className="w-3.5 h-3.5" />}>
                        Cancel payout (send to arbiter)
                      </Button>
                    )
                  ) : (
                    (isOwner || (sub.userId ?? sub.user?.id) === currentUserId) && (
                      <Button size="sm" onClick={() => handleExecutePayout(sub)}
                        isLoading={processingId === sub.id} disabled={processingId !== null}
                        icon={<Check className="w-3.5 h-3.5" />}>
                        Release payout now
                      </Button>
                    )
                  )}
                </div>
              )}

              {/* Contributor action: escalate to the arbiter */}
              {canDispute(sub) && (
                <div className="flex pt-4 mt-4" style={{ borderTop: '1px solid rgb(var(--line-rgb) / 0.07)' }}>
                  <Button size="sm" variant="outline" onClick={() => handleDispute(sub)}
                    isLoading={processingId === sub.id} disabled={processingId !== null}
                    icon={<Scale className="w-3.5 h-3.5" />}>
                    Raise dispute
                  </Button>
                </div>
              )}

              {/* Owner actions */}
              {isOwner && sub.status === 'PENDING' && (
                <div className="flex gap-2 pt-4 mt-4" style={{ borderTop: '1px solid rgb(var(--line-rgb) / 0.07)' }}>
                  {confirmAccept === sub.id ? (
                    <div className="flex-1 flex items-center gap-3 flex-wrap">
                      <div className="flex items-center gap-2">
                        <AlertTriangle className="w-4 h-4 text-amber-400 flex-shrink-0" />
                        <span className="t-meta" style={{ color: 'var(--warn)' }}>
                          {isFunded ? 'Your wallet will send the payout to this contributor.' : 'This will accept the submission.'}
                        </span>
                      </div>
                      <div className="flex gap-2 ml-auto">
                        <Button size="sm" onClick={() => handleApprove(sub)}
                          isLoading={processingId === sub.id} disabled={processingId !== null}>
                          Confirm
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setConfirmAccept(null)}
                          disabled={processingId !== null}>
                          Cancel
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <Button size="sm" onClick={() => handleApprove(sub)}
                        disabled={processingId !== null} icon={<Check className="w-3.5 h-3.5" />}>
                        Accept
                      </Button>
                      {/* A queued payout is vetoed on-chain (Cancel payout); a DB-only reject wouldn't stop it. */}
                      {!sub.releaseAt && (
                        <Button size="sm" variant="outline" onClick={() => handleReject(sub.id)}
                          disabled={processingId !== null} icon={<X className="w-3.5 h-3.5" />}>
                          Reject
                        </Button>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
