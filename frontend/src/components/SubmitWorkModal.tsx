import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Send, CheckCircle2, AlertCircle, ExternalLink, GitCommit } from 'lucide-react';
import { Button } from './UIComponents';
import api from '../services/api';
import { useWallet } from '../contexts/WalletContext';
import { Submission } from '../types';
import { startGitHubLink } from '../services/github';
import { DELIVERABLE_HINT, type BountyKind } from '../types';

const MotionDiv = motion.div as any;

interface SubmitWorkModalProps {
  bountyId: string;
  bountyTitle: string;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  /** Set when the bounty's repo has the GitHub App installed: PRs must come from it and from your linked account. */
  githubRepo?: string;
  kind?: BountyKind;
}

const fieldCls =
  'w-full bg-[var(--surface)] border border-white/8 rounded-xl px-4 py-2.5 text-sm text-slate-200 ' +
  'placeholder-slate-600 outline-none transition-all ' +
  'focus:border-violet-500/50 focus:ring-2 focus:ring-violet-500/12 disabled:opacity-40';

const FieldLabel: React.FC<{ icon?: React.ReactNode; children: React.ReactNode }> = ({ icon, children }) => (
  <label className="t-label flex items-center gap-1.5 mb-1.5">
    {icon}{children}
  </label>
);

export const SubmitWorkModal: React.FC<SubmitWorkModalProps> = ({
  bountyId, bountyTitle, isOpen, onClose, onSuccess, githubRepo, kind = 'CODE',
}) => {
  const { isAuthenticated, authenticate, user } = useWallet();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isWithdrawing, setIsWithdrawing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [userSubmission, setUserSubmission] = useState<Submission | null>(null);
  const [formData, setFormData] = useState({ prUrl: '', commitHash: '', description: '' });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!isAuthenticated) {
      const ok = await authenticate();
      if (!ok) { setError('Please authenticate your wallet to submit work'); return; }
    }
    const link = formData.prUrl.trim();
    if (!link) { setError(githubRepo ? 'Pull Request URL is required' : 'A link to your work is required'); return; }
    if (!/^https:\/\//i.test(link)) { setError('The link must start with https://'); return; }
    // PRs go in prUrl (verifiable on merge); anything else is a deliverable the creator reviews.
    const isPr = /^https:\/\/(www\.)?github\.com\/[^/]+\/[^/]+\/pull\/\d+/i.test(link);

    try {
      setIsSubmitting(true);
      await api.submissions.create({
        bountyId,
        ...(githubRepo || isPr ? { prUrl: link } : { deliverableUrl: link }),
        commitHash: formData.commitHash.trim() || undefined,
        description: formData.description.trim(),
      });
      setSuccess(true);
      setTimeout(() => { onSuccess(); onClose(); }, 2000);
    } catch (err: any) {
      setError(err.response?.data?.message || 'Failed to submit work. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };

  const handleWithdraw = async () => {
    if (!userSubmission) return;
    if (!window.confirm('Withdraw your submission? You can resubmit up to 5 times.')) return;
    try {
      setIsWithdrawing(true);
      await api.submissions.withdraw(userSubmission.id);
      setUserSubmission(null);
      onSuccess();
    } catch (err: any) {
      setError(err.response?.data?.message || 'Failed to withdraw submission');
    } finally {
      setIsWithdrawing(false);
    }
  };

  useEffect(() => {
    if (!isOpen || !user.isConnected || !user.address) return;
    const fetch = async () => {
      try {
        const response = await api.submissions.getForBounty(bountyId);
        const subs = response.data || [];
        const mine = subs.find((s: Submission) => {
          if (s.status !== 'PENDING') return false;
          const walletMatch = (s.walletAddress || s.user?.walletAddress)?.toLowerCase() === user.address?.toLowerCase();
          if (walletMatch) return true;
          if (user.user?.id && s.userId === user.user.id) return true;
          return false;
        });
        setUserSubmission(mine || null);
      } catch (e) { console.error(e); }
    };
    fetch();
  }, [isOpen, bountyId, user.isConnected, user.address]);

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
        {/* Backdrop */}
        <MotionDiv
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
          className="absolute inset-0"
          style={{ background: 'rgb(var(--shadow-rgb) / 0.75)', backdropFilter: 'blur(8px)' }}
          onClick={onClose}
        />

        {/* Modal */}
        <MotionDiv
          initial={{ opacity: 0, scale: 0.96, y: 8 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 8 }}
          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          className="relative w-full max-w-lg rounded-2xl"
          style={{
            background: 'var(--surface)',
            border: '1px solid rgb(var(--line-rgb) / 0.1)',
            boxShadow: '0 24px 80px -12px rgb(var(--shadow-rgb) / 0.9)',
          }}
        >
          {/* Close button */}
          <button
            onClick={onClose}
            className="absolute top-4 right-4 p-1.5 rounded-lg transition-all"
            style={{ color: 'var(--ink-4)', background: 'transparent' }}
            onMouseEnter={e => { (e.currentTarget as HTMLElement).style.color = 'var(--ink-1)'; (e.currentTarget as HTMLElement).style.background = 'rgb(var(--line-rgb) / 0.06)'; }}
            onMouseLeave={e => { (e.currentTarget as HTMLElement).style.color = 'var(--ink-4)'; (e.currentTarget as HTMLElement).style.background = 'transparent'; }}
          >
            <X className="w-4 h-4" />
          </button>

          <div className="p-6">
            {/* ── Success ── */}
            {success ? (
              <div className="text-center py-8">
                <div className="w-14 h-14 rounded-2xl flex items-center justify-center mx-auto mb-5"
                  style={{ background: 'rgb(var(--ok-rgb) / 0.1)', border: '1px solid rgb(var(--ok-rgb) / 0.2)' }}>
                  <CheckCircle2 className="w-7 h-7 text-emerald-400" />
                </div>
                <h3 className="t-section-title mb-2">Submission Successful!</h3>
                <p className="t-body-sm">Your work has been submitted for review.</p>
              </div>

            ) : userSubmission ? (
              /* ── Withdraw ── */
              <>
                <h2 className="t-section-title mb-1.5">Withdraw Submission</h2>
                <p className="t-body-sm mb-6">
                  You already have a pending submission for{' '}
                  <span style={{ color: 'var(--ink-1)', fontWeight: 500 }}>{bountyTitle}</span>
                </p>

                <div className="rounded-xl p-4 mb-6"
                  style={{ background: 'rgb(var(--warn-rgb) / 0.06)', border: '1px solid rgb(var(--warn-rgb) / 0.18)' }}>
                  <p className="t-label mb-2" style={{ color: 'var(--warn)' }}>Current Submission</p>
                  {(userSubmission.prUrl || userSubmission.deliverableUrl) && (
                    <a href={userSubmission.prUrl || userSubmission.deliverableUrl!} target="_blank" rel="noopener noreferrer"
                      className="t-body-sm flex items-center gap-1.5 mb-2 hover:text-violet-300 transition-colors"
                      style={{ color: 'var(--accent)' }}>
                      <ExternalLink className="w-3.5 h-3.5 flex-shrink-0" />
                      <span className="truncate">{userSubmission.prUrl || userSubmission.deliverableUrl}</span>
                    </a>
                  )}
                  {userSubmission.description && (
                    <p className="t-body-sm">{userSubmission.description}</p>
                  )}
                </div>

                {error && (
                  <div className="mb-4 p-3 rounded-xl flex items-start gap-2"
                    style={{ background: 'rgb(var(--danger-rgb) / 0.08)', border: '1px solid rgb(var(--danger-rgb) / 0.18)' }}>
                    <AlertCircle className="w-4 h-4 text-red-400 flex-shrink-0 mt-0.5" />
                    <span className="t-body-sm text-red-400">{error}</span>
                  </div>
                )}

                <Button onClick={handleWithdraw} className="w-full mb-3" variant="secondary"
                  isLoading={isWithdrawing} disabled={isWithdrawing}>
                  Withdraw Submission
                </Button>
                <p className="t-meta text-center">Note: You can withdraw and resubmit up to 5 times per bounty.</p>
              </>

            ) : (
              /* ── Submit ── */
              <>
                <h2 className="t-section-title mb-1.5">Submit Work</h2>
                <p className="t-body-sm mb-6">
                  Submit your completed work for{' '}
                  <span style={{ color: 'var(--ink-1)', fontWeight: 500 }}>{bountyTitle}</span>
                </p>

                {error && (
                  <div className="mb-5 p-3 rounded-xl flex items-start gap-2"
                    style={{ background: 'rgb(var(--danger-rgb) / 0.08)', border: '1px solid rgb(var(--danger-rgb) / 0.18)' }}>
                    <AlertCircle className="w-4 h-4 text-red-400 flex-shrink-0 mt-0.5" />
                    <span className="t-body-sm text-red-400">{error}</span>
                  </div>
                )}

                {githubRepo && !user.user?.githubLogin && (
                  <div className="mb-5 p-3 rounded-xl flex items-start gap-3 flex-wrap"
                    style={{ background: 'rgb(var(--accent-rgb) / 0.08)', border: '1px solid rgb(var(--accent-rgb) / 0.2)' }}>
                    <span className="t-body-sm flex-1">
                      This bounty pays automatically when your PR to {githubRepo} is merged. Link your GitHub account
                      first so the merge can be verified as yours.
                    </span>
                    <Button size="sm" type="button" onClick={() => startGitHubLink()}>Connect GitHub</Button>
                  </div>
                )}

                <form onSubmit={handleSubmit} className="space-y-5">
                  <div>
                    <FieldLabel icon={<ExternalLink className="w-3.5 h-3.5" />}>
                      {githubRepo ? 'Pull Request URL' : 'Link to your work'} <span style={{ color: 'var(--accent)' }}>*</span>
                    </FieldLabel>
                    <input type="url" name="prUrl" required
                      value={formData.prUrl} onChange={handleChange}
                      placeholder={githubRepo ? `https://github.com/${githubRepo}/pull/123` : DELIVERABLE_HINT[kind]}
                      className={fieldCls} disabled={isSubmitting} />
                    {!githubRepo && kind !== 'CODE' && (
                      <p className="t-meta mt-1.5">
                        Make sure the bounty creator can open it (e.g. share the Figma file or doc with view access).
                      </p>
                    )}
                  </div>

                  {(kind === 'CODE' || kind === 'DOCS') && (
                  <div>
                    <FieldLabel icon={<GitCommit className="w-3.5 h-3.5" />}>
                      Commit Hash <span className="t-meta ml-1" style={{ textTransform: 'none', letterSpacing: 0 }}>(optional)</span>
                    </FieldLabel>
                    <input type="text" name="commitHash"
                      value={formData.commitHash} onChange={handleChange}
                      placeholder="abc123def456…"
                      className={`${fieldCls} font-mono`} disabled={isSubmitting} />
                  </div>
                  )}

                  <div>
                    <FieldLabel>Description / Notes</FieldLabel>
                    <textarea name="description" rows={3}
                      value={formData.description} onChange={handleChange}
                      placeholder="Briefly describe what you've implemented…"
                      className={`${fieldCls} resize-none`} disabled={isSubmitting} />
                  </div>

                  <div className="pt-1">
                    <Button type="submit" className="w-full" isLoading={isSubmitting}
                      disabled={isSubmitting} icon={<Send className="w-4 h-4" />}>
                      Submit Work
                    </Button>
                    <p className="t-meta text-center mt-3">
                      By submitting, you agree that your work meets the bounty requirements.
                    </p>
                  </div>
                </form>
              </>
            )}
          </div>
        </MotionDiv>
      </div>
    </AnimatePresence>
  );
};
