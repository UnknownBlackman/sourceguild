import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowLeft, Upload, Calendar, Tag, Layers,
  CheckCircle2, AlertCircle, Loader2,
} from 'lucide-react';
import { Button } from '../components/UIComponents';
import { useWallet, wagmiConfig } from '../contexts/WalletContext';
import api from '../services/api';
import { approveAndLockFunds, type Currency } from '../services/escrow';
import { KIND_LABEL, type BountyKind } from '../types';

const MotionDiv = motion.div as any;

const fadeUp = {
  hidden: { opacity: 0, y: 24 },
  show: { opacity: 1, y: 0, transition: { duration: 0.55, ease: [0.16, 1, 0.3, 1] } },
};

interface PostBountyProps {
  onBack: () => void;
  onSuccess: () => void;
}

type SubmitStep = 'idle' | 'creating' | 'approving' | 'locking' | 'updating' | 'success' | 'error';

const DEFAULT_REPOSITORY_ID = 'demo-repo-id';

// Shared input/select style
const fieldCls =
  'w-full bg-[var(--surface-2)] border border-white/8 rounded-xl px-4 py-2.5 text-sm text-slate-200 ' +
  'placeholder-slate-600 outline-none transition-all appearance-none ' +
  'focus:border-violet-500/50 focus:ring-2 focus:ring-violet-500/12 disabled:opacity-40';

// Reusable form field wrapper
const FormField: React.FC<{
  label: string;
  hint?: string;
  children: React.ReactNode;
  required?: boolean;
}> = ({ label, hint, children, required }) => (
  <div className="space-y-1.5">
    <label className="t-label">
      {label}{required && <span style={{ color: 'var(--accent)', marginLeft: 3 }}>*</span>}
    </label>
    {children}
    {hint && <p className="t-meta">{hint}</p>}
  </div>
);

export const PostBounty: React.FC<PostBountyProps> = ({ onBack, onSuccess }) => {
  const { user, connectWallet, isAuthenticated, authenticate } = useWallet();
  const [submitStep, setSubmitStep] = useState<SubmitStep>('idle');
  const [error, setError] = useState<string | null>(null);

  // Repos with the SourceGuild GitHub App installed: merges there can trigger payouts.
  const [repos, setRepos] = useState<{ id: string; fullName: string }[]>([]);
  const [repositoryId, setRepositoryId] = useState(DEFAULT_REPOSITORY_ID);
  const [autoRelease, setAutoRelease] = useState(true);
  useEffect(() => {
    api.github.repositories().then((r) => setRepos(r.data)).catch(() => setRepos([]));
  }, []);
  const [kind, setKind] = useState<BountyKind>('CODE');
  // Code and docs are pull requests; other work is reviewed from a link, so it isn't tied to a repo.
  const usesRepo = kind === 'CODE' || kind === 'DOCS';
  const isGitHubRepo = usesRepo && repositoryId !== DEFAULT_REPOSITORY_ID;

  const [issues, setIssues] = useState<{ number: number; title: string; body: string | null; hasBounty: boolean }[] | null>([]);
  const [issueNumber, setIssueNumber] = useState<number | null>(null);
  useEffect(() => {
    setIssueNumber(null);
    if (!isGitHubRepo) { setIssues([]); return; }
    setIssues(null);
    api.github.issues(repositoryId).then((r) => setIssues(r.data)).catch(() => setIssues([]));
  }, [repositoryId, isGitHubRepo]);

  const pickIssue = (n: number | null) => {
    setIssueNumber(n);
    const issue = issues?.find((i) => i.number === n);
    if (issue) {
      setFormData((f) => ({ ...f, title: issue.title, description: issue.body?.trim() || issue.title }));
    }
  };

  const [formData, setFormData] = useState({
    title: '',
    protocol: '',
    protocolUrl: '',
    description: '',
    requirements: '',
    rewardAmount: '',
    rewardToken: 'USDC',
    difficulty: 'MEDIUM',
    tags: '',
    duration: '7',
  });

  const getStepMessage = () => {
    switch (submitStep) {
      case 'creating': return 'Creating bounty…';
      case 'approving': return 'Please approve USDC spending in your wallet…';
      case 'locking': return 'Please confirm the escrow transaction…';
      case 'updating': return 'Finalizing…';
      default: return '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user.isConnected) { connectWallet(); return; }
    setError(null);
    const amount = parseFloat(formData.rewardAmount) || 0;
    let bountyId: string | null = null;

    try {
      if (!isAuthenticated) {
        setSubmitStep('creating');
        const ok = await authenticate();
        if (!ok) throw new Error('Please sign the message to authenticate your wallet');
      }
      setSubmitStep('creating');

      const difficultyMap: Record<string, 'EASY' | 'MEDIUM' | 'HARD'> = {
        Beginner: 'EASY', Intermediate: 'MEDIUM', Advanced: 'HARD', Expert: 'HARD',
      };

      const createResponse = await api.bounties.create({
        repositoryId: isGitHubRepo ? repositoryId : DEFAULT_REPOSITORY_ID,
        kind,
        githubIssueNumber: isGitHubRepo && issueNumber ? issueNumber : undefined,
        title: formData.title,
        description: formData.description,
        requirements: formData.requirements.split('\n').map(r => r.trim()).filter(Boolean),
        amount,
        currency: formData.rewardToken as 'USDC' | 'USDT',
        difficulty: difficultyMap[formData.difficulty] || 'MEDIUM',
        tags: formData.tags.split(',').map(t => t.trim()).filter(Boolean),
        skills: [],
        protocolUrl: formData.protocolUrl.trim() || undefined,
      });

      bountyId = createResponse.data.id;

      if (amount > 0) {
        let lockHash: `0x${string}`;
        try {
          ({ lockHash } = await approveAndLockFunds(
            wagmiConfig, amount, formData.rewardToken as Currency, bountyId!,
            parseInt(formData.duration) || 7,
            // Auto-release needs a GitHub-connected repo so merges can be verified.
            isGitHubRepo && autoRelease,
            () => setSubmitStep('approving'),
            () => {},
            () => setSubmitStep('locking'),
            () => {},
          ));
        } catch (escrowErr: any) {
          // Nothing was locked on-chain, so it's safe to roll the bounty back.
          if (bountyId) {
            try { await api.bounties.delete(bountyId); } catch {}
          }
          throw new Error(
            escrowErr.message?.includes('User rejected') || escrowErr.message?.includes('denied')
              ? 'Transaction cancelled. Please try again.'
              : 'Failed to lock funds in escrow. Please try again.'
          );
        }

        // Funds are locked now: never delete the bounty from here on. The backend verifies the
        // escrow on-chain, so retry a few times in case its RPC node is a block behind.
        setSubmitStep('updating');
        let recorded = false;
        for (let attempt = 0; attempt < 4 && !recorded; attempt++) {
          try {
            await api.bounties.updateEscrow(bountyId!, lockHash);
            recorded = true;
          } catch {
            await new Promise(r => setTimeout(r, 2000 * (attempt + 1)));
          }
        }
        if (!recorded) {
          throw new Error(
            `Funds were locked (tx ${lockHash}) but the server could not confirm it yet. ` +
            'Do not post again — contact support with this transaction hash.'
          );
        }
      }

      setSubmitStep('success');
    } catch (err: any) {
      setError(err.message || 'Failed to create bounty. Please try again.');
      setSubmitStep('error');
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };

  const isSubmitting = submitStep !== 'idle' && submitStep !== 'success' && submitStep !== 'error';

  // ── Success Screen ──
  if (submitStep === 'success') {
    return (
      <div className="page-wrapper flex items-center justify-center" style={{ minHeight: '70vh', paddingTop: '4rem' }}>
        <MotionDiv
          initial={{ opacity: 0, scale: 0.92 }}
          animate={{ opacity: 1, scale: 1 }}
          className="panel text-center w-full max-w-md"
          style={{ padding: '3rem 2rem' }}
        >
          <div className="w-16 h-16 rounded-2xl flex items-center justify-center mx-auto mb-6"
            style={{ background: 'rgb(var(--ok-rgb) / 0.1)', border: '1px solid rgb(var(--ok-rgb) / 0.2)' }}>
            <CheckCircle2 className="w-8 h-8 text-emerald-400" />
          </div>
          <h2 className="t-page-title mb-3">Bounty Posted!</h2>
          <p className="t-body mb-8">
            Your bounty has been created{parseFloat(formData.rewardAmount) > 0 ? ' and funds locked in escrow' : ''}.
            It is now visible on the marketplace.
          </p>
          <div className="space-y-2">
            <Button className="w-full" onClick={onSuccess}>View Marketplace</Button>
            <Button variant="ghost" className="w-full" onClick={() => {
              setSubmitStep('idle');
              setFormData({ title: '', protocol: '', protocolUrl: '', description: '', requirements: '', rewardAmount: '', rewardToken: 'USDC', difficulty: 'MEDIUM', tags: '', duration: '7' });
            }}>
              Post Another
            </Button>
          </div>
        </MotionDiv>
      </div>
    );
  }

  // ── Form ──
  return (
    <div className="page-wrapper" style={{ maxWidth: '48rem', paddingTop: '4rem' }}>

      <button
        onClick={onBack}
        className="inline-flex items-center gap-2 mb-10 transition-colors hover:text-slate-200"
        style={{ color: 'var(--ink-4)', fontSize: '0.8125rem' }}
      >
        <ArrowLeft className="w-4 h-4" />
        Back to Marketplace
      </button>

      <div style={{ marginBottom: '2.5rem' }}>
        <h1 className="t-page-title">Post a Bounty</h1>
        <p className="t-body mt-1.5">Create a task, set a reward, and find the perfect contributor.</p>
      </div>

      <MotionDiv
        initial="hidden"
        whileInView="show"
        viewport={{ once: true, amount: 0.05 }}
        variants={fadeUp}
        className="panel"
      >
        {/* Notices */}
        {!user.isConnected && (
          <div className="mb-6 p-4 rounded-xl flex items-start gap-3"
            style={{ background: 'rgb(var(--accent-rgb) / 0.08)', border: '1px solid rgb(var(--accent-rgb) / 0.18)' }}>
            <AlertCircle className="w-4 h-4 text-violet-400 flex-shrink-0 mt-0.5" />
            <div>
              <p className="t-body-sm font-semibold" style={{ color: 'var(--ink-1)' }}>Wallet Connection Required</p>
              <p className="t-body-sm mt-0.5">
                You need to connect your wallet to post a bounty. You can fill out the form now.
              </p>
            </div>
          </div>
        )}

        {error && (
          <div className="mb-6 p-4 rounded-xl flex items-start gap-3"
            style={{ background: 'rgb(var(--danger-rgb) / 0.08)', border: '1px solid rgb(var(--danger-rgb) / 0.18)' }}>
            <AlertCircle className="w-4 h-4 text-red-400 flex-shrink-0 mt-0.5" />
            <div>
              <p className="t-body-sm font-semibold" style={{ color: 'var(--ink-1)' }}>Error</p>
              <p className="t-body-sm mt-0.5">{error}</p>
            </div>
          </div>
        )}

        {isSubmitting && (
          <div className="mb-6 p-4 rounded-xl flex items-center gap-3"
            style={{ background: 'rgb(var(--accent-rgb) / 0.08)', border: '1px solid rgb(var(--accent-rgb) / 0.18)' }}>
            <Loader2 className="w-4 h-4 text-violet-400 animate-spin flex-shrink-0" />
            <span className="t-body-sm" style={{ color: 'var(--ink-1)' }}>{getStepMessage()}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-8">

          {/* Section: Type of work + repository */}
          <section>
            <h2 className="t-section-title mb-5">Type of work</h2>
            <div className="space-y-4">
              <div className="flex flex-wrap gap-2">
                {(Object.keys(KIND_LABEL) as BountyKind[]).map((k) => (
                  <button key={k} type="button" disabled={isSubmitting}
                    onClick={() => setKind(k)}
                    className={[
                      'px-3 py-1.5 rounded-lg text-sm font-medium border transition-colors',
                      kind === k ? 'text-white bg-violet-500/15 border-violet-500/40' : 'text-slate-400 border-white/10 hover:text-slate-200',
                    ].join(' ')}>
                    {KIND_LABEL[k]}
                  </button>
                ))}
              </div>
              <p className="t-meta">
                {usesRepo
                  ? 'Contributors submit a pull request. On a GitHub-connected repo, merging it verifies the work.'
                  : 'Contributors submit a link to their work (Figma, docs page, article, report…) and you review it before paying.'}
              </p>

              {usesRepo && (<>
              <FormField
                label="GitHub repository"
                hint={repos.length
                  ? 'Only repositories with the SourceGuild GitHub App installed are listed. You need write access to the one you pick.'
                  : 'Install the SourceGuild GitHub App on a repository to have merged PRs verified and paid automatically.'}
              >
                <select value={repositoryId} onChange={(e) => setRepositoryId(e.target.value)}
                  disabled={isSubmitting} className={fieldCls}>
                  <option value={DEFAULT_REPOSITORY_ID}>Not linked to a repository</option>
                  {repos.map((r) => <option key={r.id} value={r.id}>{r.fullName}</option>)}
                </select>
              </FormField>

              {isGitHubRepo && (
                <FormField label="From an issue (optional)"
                  hint={issues === null ? 'Loading open issues…' : 'Picking an issue fills in the title and description, and the bounty is announced on the issue once funded.'}>
                  <select value={issueNumber ?? ''} disabled={isSubmitting || !issues}
                    onChange={(e) => pickIssue(e.target.value ? Number(e.target.value) : null)} className={fieldCls}>
                    <option value="">No issue</option>
                    {(issues ?? []).map((i) => (
                      <option key={i.number} value={i.number} disabled={i.hasBounty}>
                        #{i.number} {i.title}{i.hasBounty ? ' (already has a bounty)' : ''}
                      </option>
                    ))}
                  </select>
                </FormField>
              )}

              {isGitHubRepo && (
                <label className="flex items-start gap-3 cursor-pointer">
                  <input type="checkbox" checked={autoRelease} disabled={isSubmitting}
                    onChange={(e) => setAutoRelease(e.target.checked)}
                    className="mt-1 accent-violet-500" />
                  <span>
                    <span className="t-body-sm block" style={{ color: 'var(--ink-1)' }}>Pay automatically when the PR is merged</span>
                    <span className="t-meta block mt-0.5">
                      Merging the contributor's PR into the default branch counts as your approval. The payout is queued and
                      released 24 hours later; you can cancel within that window, which sends the case to an arbiter.
                      This is recorded in the escrow contract when you fund the bounty.
                    </span>
                  </span>
                </label>
              )}
              </>)}
            </div>
          </section>

          <hr className="sg-divider" />

          {/* Section: Bounty Details */}
          <section>
            <div className="flex items-center gap-2 mb-5">
              <Layers className="w-4 h-4 text-violet-400" />
              <h2 className="t-section-title">Bounty Details</h2>
            </div>
            <div className="space-y-5">
              <div className="grid md:grid-cols-2 gap-5">
                <FormField label="Bounty Title" required>
                  <input type="text" name="title" required disabled={isSubmitting}
                    value={formData.title} onChange={handleChange}
                    placeholder="e.g. Build a Staking Dashboard"
                    className={fieldCls} />
                </FormField>
                <FormField label="Protocol / Organization" required>
                  <input type="text" name="protocol" required disabled={isSubmitting}
                    value={formData.protocol} onChange={handleChange}
                    placeholder="e.g. DeFi Protocol V2"
                    className={fieldCls} />
                </FormField>
              </div>

              <FormField label="Protocol / Repo URL" hint="Users can click to view your protocol's repository">
                <input type="url" name="protocolUrl" disabled={isSubmitting}
                  value={formData.protocolUrl} onChange={handleChange}
                  placeholder="https://github.com/protocol/repo"
                  className={fieldCls} />
              </FormField>

              <FormField label="Description" required>
                <textarea name="description" required rows={5} disabled={isSubmitting}
                  value={formData.description} onChange={handleChange}
                  placeholder="Describe the task in detail. Include deliverables, requirements, and any resources…"
                  className={`${fieldCls} resize-y`} />
              </FormField>

              <FormField label="Requirements" hint="Enter each requirement on a new line">
                <textarea name="requirements" rows={4} disabled={isSubmitting}
                  value={formData.requirements} onChange={handleChange}
                  placeholder={'Experience with React\nClean, documented code\nUnit tests for critical functions'}
                  className={`${fieldCls} resize-y`} />
              </FormField>
            </div>
          </section>

          <hr className="sg-divider" />

          {/* Section: Reward */}
          <section>
            <h2 className="t-section-title mb-5">Reward &amp; Settings</h2>
            <div className="space-y-5">
              <div className="grid md:grid-cols-2 gap-5">
                <FormField label="Reward Amount (USDC)" required hint="Enter 0 to create without upfront funding">
                  <div className="relative">
                    <input type="number" name="rewardAmount" required min="0" step="0.01"
                      disabled={isSubmitting} value={formData.rewardAmount} onChange={handleChange}
                      placeholder="0.00"
                      className={fieldCls}
                      style={{ paddingRight: '5.5rem' }} />
                    <div className="absolute right-2 top-1/2 -translate-y-1/2">
                      <select name="rewardToken" value={formData.rewardToken} onChange={handleChange}
                        disabled={isSubmitting}
                        className="bg-[var(--surface-3)] border border-white/10 text-slate-300 text-xs rounded-lg px-2 py-1.5 outline-none cursor-pointer disabled:opacity-40">
                        <option value="USDC">USDC</option>
                      </select>
                    </div>
                  </div>
                </FormField>

                <FormField label="Difficulty" required>
                  <select name="difficulty" value={formData.difficulty} onChange={handleChange}
                    disabled={isSubmitting} className={fieldCls}>
                    <option value="Beginner">Beginner</option>
                    <option value="Intermediate">Intermediate</option>
                    <option value="Advanced">Advanced</option>
                    <option value="Expert">Expert</option>
                  </select>
                </FormField>
              </div>

              <div className="grid md:grid-cols-2 gap-5">
                <FormField label="Tags" hint="Comma-separated">
                  <div className="relative">
                    <Tag className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-600 w-3.5 h-3.5" />
                    <input type="text" name="tags" disabled={isSubmitting}
                      value={formData.tags} onChange={handleChange}
                      placeholder="React, Solidity, Design…"
                      className={fieldCls} style={{ paddingLeft: '2.25rem' }} />
                  </div>
                </FormField>

                <FormField label="Duration (Days)" required>
                  <div className="relative">
                    <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-600 w-3.5 h-3.5" />
                    <input type="number" name="duration" min="1" disabled={isSubmitting}
                      value={formData.duration} onChange={handleChange}
                      className={fieldCls} style={{ paddingLeft: '2.25rem' }} />
                  </div>
                </FormField>
              </div>
            </div>
          </section>

          <hr className="sg-divider" />

          {/* Submit */}
          <div>
            <Button type="submit" className="w-full" size="lg"
              isLoading={isSubmitting} disabled={isSubmitting}
              icon={user.isConnected ? <Upload className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}>
              {user.isConnected
                ? (parseFloat(formData.rewardAmount) > 0 ? 'Post Bounty & Lock Funds' : 'Post Bounty')
                : 'Connect Wallet to Post'}
            </Button>
            <p className="t-meta text-center mt-4">
              {parseFloat(formData.rewardAmount) > 0
                ? 'By posting, you agree to escrow the reward amount into the sourceguild smart contract.'
                : 'You can add funds to this bounty later.'}
            </p>
          </div>

        </form>
      </MotionDiv>
    </div>
  );
};