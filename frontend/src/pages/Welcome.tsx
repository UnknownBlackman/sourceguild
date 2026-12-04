import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { useNavigate } from 'react-router';
import { AlertTriangle, BadgeCheck, Check, Github, Loader2, ShieldCheck, Wallet } from 'lucide-react';
import { Button } from '../components/UIComponents';
import { BrandMark } from '../components/Brand';
import { TIER_TONE, formatXp } from '../components/Verified';
import { useWallet } from '../contexts/WalletContext';
import { isGitHubLoginConfigured, startGitHubLink } from '../services/github';
import api from '../services/api';
import { handleOf, paths } from '../lib/paths';

const MotionDiv = motion.div as any;

interface OnboardingStatus {
  githubLogin: string | null;
  status: 'PENDING' | 'RUNNING' | 'DONE' | 'FAILED' | null;
  checkedAt: string | null;
  contributions: number;
  projects: number;
  xp: number;
  level: number;
}

/** Must match backend TIERS (xp.constants.ts). Labels are placeholders. */
const tierForLevel = (level: number) => (level >= 10 ? 5 : level >= 8 ? 4 : level >= 6 ? 3 : level >= 4 ? 2 : 1);
const TIER_LABEL = ['', 'Tier I', 'Tier II', 'Tier III', 'Tier IV', 'Tier V'];

const Step: React.FC<{ n: number; title: string; state: 'done' | 'active' | 'todo'; children?: React.ReactNode }> = ({
  n,
  title,
  state,
  children,
}) => (
  <div className="grid grid-cols-[2.25rem_1fr] gap-4">
    <span
      className="w-9 h-9 rounded-full flex items-center justify-center font-mono text-[13px] border"
      style={
        state === 'done'
          ? { borderColor: 'rgb(var(--ok-rgb) / 0.5)', color: 'var(--ok)', background: 'rgb(var(--ok-rgb) / 0.08)' }
          : state === 'active'
            ? { borderColor: 'rgb(var(--accent-rgb) / 0.6)', color: 'var(--accent)' }
            : { borderColor: 'rgb(var(--line-rgb) / 0.12)', color: 'var(--ink-4)' }
      }
    >
      {state === 'done' ? <Check className="w-4 h-4" /> : n}
    </span>
    <div className="pb-8">
      <p className={`t-card-title mt-2 ${state === 'todo' ? 'opacity-50' : ''}`}>{title}</p>
      {state === 'active' && <div className="mt-3">{children}</div>}
    </div>
  </div>
);

/**
 * Onboarding: wallet → GitHub → one-time check of past PRs → reveal → optional Guild Pass.
 * GitHub's OAuth redirect returns here after linking (see App).
 */
export const Welcome: React.FC = () => {
  const navigate = useNavigate();
  const { isConnected, isAuthenticated, authenticate, connectWallet, user, authError } = useWallet();
  const githubLogin = user.user?.githubLogin as string | undefined;
  const [status, setStatus] = useState<OnboardingStatus | null>(null);
  const [signing, setSigning] = useState(false);
  const [passChoice, setPassChoice] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // Poll the one-time check while it runs.
  useEffect(() => {
    if (!isAuthenticated || !githubLogin) return;
    let stop = false;
    const poll = async () => {
      try {
        const r = await api.contributions.onboarding();
        if (stop) return;
        setStatus(r.data);
        if (r.data.status === 'PENDING' || r.data.status === 'RUNNING') timer.current = setTimeout(poll, 3000);
      } catch {
        if (!stop) timer.current = setTimeout(poll, 6000);
      }
    };
    poll();
    return () => {
      stop = true;
      clearTimeout(timer.current);
    };
  }, [isAuthenticated, githubLogin]);

  const signIn = async () => {
    setSigning(true);
    await authenticate();
    setSigning(false);
  };

  const step = !isConnected || !isAuthenticated ? 1 : !githubLogin ? 2 : !status || status.status === 'PENDING' || status.status === 'RUNNING' ? 3 : 4;
  const state = (n: number) => (n < step ? 'done' : n === step ? 'active' : 'todo') as 'done' | 'active' | 'todo';
  const profile = paths.user(handleOf(user.user));

  return (
    <div className="page-wrapper" style={{ paddingTop: '4rem', maxWidth: '44rem' }}>
      <div className="flex items-center gap-3 mb-6">
        <BrandMark size={36} />
        <span className="t-kicker">Get verified</span>
      </div>
      <h1 className="t-page-title">Prove the work you've shipped</h1>
      <p className="t-body mt-2 mb-10">
        Link your wallet and GitHub. We'll look for your merged PRs from the last two years in every project we track, and
        credit them once.
      </p>

      <div className="panel" style={{ padding: '2rem 2rem 0.5rem' }}>
        <Step n={1} title="Connect and sign in with your wallet" state={state(1)}>
          {!isConnected ? (
            <Button icon={<Wallet className="w-4 h-4" />} onClick={connectWallet}>Connect wallet</Button>
          ) : (
            <div className="space-y-2">
              <p className="t-body-sm">Sign a message to prove you own this wallet. It's free and sends no transaction.</p>
              <Button isLoading={signing} onClick={signIn}>Sign in</Button>
              {authError && <p className="t-meta" style={{ color: 'var(--danger)' }}>{authError}</p>}
            </div>
          )}
        </Step>

        <Step n={2} title="Link your GitHub account" state={state(2)}>
          <p className="t-body-sm mb-3">This proves which pull requests are yours. We only read your public identity.</p>
          <Button icon={<Github className="w-4 h-4" />} disabled={!isGitHubLoginConfigured()} onClick={() => startGitHubLink()}>
            Connect GitHub
          </Button>
          {!isGitHubLoginConfigured() && (
            <p className="t-meta mt-2">GitHub login isn't configured on this deployment (VITE_GITHUB_CLIENT_ID).</p>
          )}
        </Step>

        <Step n={3} title="Check your past contributions" state={state(3)}>
          <div className="flex items-center gap-3">
            <Loader2 className="w-5 h-5 animate-spin text-[var(--accent)]" />
            <p className="t-body-sm">
              Searching tracked projects for PRs by <span className="text-white">@{githubLogin}</span>…
              {status?.contributions ? ` ${status.contributions} found so far.` : ''}
            </p>
          </div>
          <p className="t-meta mt-3">This usually takes under a minute. You can leave this page; it carries on without you.</p>
        </Step>

        <Step n={4} title="Your record" state={state(4)}>
          {status?.status === 'FAILED' ? (
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-[var(--warn)] flex-shrink-0" />
              <p className="t-body-sm">
                We couldn't finish checking your past PRs. New merges still count, and an admin can re-run the check.
              </p>
            </div>
          ) : (
            status && <Reveal status={status} />
          )}
        </Step>
      </div>

      {step === 4 && (
        <MotionDiv initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.4 }} className="panel mt-6">
          <div className="flex items-start gap-4">
            <span className="w-11 h-11 rounded-full border border-[var(--accent)]/40 flex items-center justify-center flex-shrink-0">
              <BadgeCheck className="w-5 h-5 text-[var(--accent)]" />
            </span>
            <div className="flex-1">
              <h2 className="t-section-title">Mint your Guild Pass?</h2>
              <p className="t-body-sm mt-1">
                A soulbound NFT in your wallet that shows your tier and updates as your XP grows. It's optional and you
                mint it once. You can always do it later from your profile.
              </p>
              {passChoice ? (
                <p className="t-meta mt-3">Minting opens soon. We'll offer it on your profile when it does.</p>
              ) : null}
              <div className="mt-4 flex flex-wrap gap-3">
                <Button onClick={() => setPassChoice(true)} disabled={passChoice}>
                  Mint now
                </Button>
                <Button variant="outline" onClick={() => navigate(profile)}>Skip for now</Button>
              </div>
            </div>
          </div>
        </MotionDiv>
      )}

      {step === 4 && (
        <div className="mt-6 flex justify-end">
          <Button variant="ghost" onClick={() => navigate(profile)} icon={<ShieldCheck className="w-4 h-4" />}>
            Go to my profile
          </Button>
        </div>
      )}
    </div>
  );
};

const Reveal: React.FC<{ status: OnboardingStatus }> = ({ status }) => {
  const tier = tierForLevel(status.level);
  const tone = TIER_TONE[tier];
  return (
    <MotionDiv
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
      className="rounded-2xl border p-6"
      style={{ borderColor: `${tone}55`, background: `radial-gradient(100% 140% at 100% 0%, ${tone}1c, transparent 60%), var(--surface-2)` }}
    >
      {status.contributions > 0 ? (
        <p className="t-body-sm">
          We found <span className="text-white font-semibold">{status.contributions}</span> verified PR
          {status.contributions === 1 ? '' : 's'} across <span className="text-white font-semibold">{status.projects}</span> project
          {status.projects === 1 ? '' : 's'}.
        </p>
      ) : (
        <p className="t-body-sm">
          No merged PRs in tracked projects yet. Every one you land from now on will count.
        </p>
      )}
      <div className="mt-5 flex items-end gap-6 flex-wrap">
        <div>
          <p className="t-label">XP</p>
          <p className="t-stat mt-1">{formatXp(status.xp)}</p>
        </div>
        <div>
          <p className="t-label">Level</p>
          <p className="t-stat mt-1">{status.level}</p>
        </div>
        <span className="seal-stamp" style={{ color: tone }}>{TIER_LABEL[tier]}</span>
      </div>
    </MotionDiv>
  );
};
