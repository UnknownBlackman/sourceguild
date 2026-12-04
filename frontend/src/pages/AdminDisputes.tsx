import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, Clock, Copy, ExternalLink, Scale, ShieldAlert, X } from 'lucide-react';
import type { Address, Hex } from 'viem';
import { Badge, Button, EmptyState, Skeleton } from '../components/UIComponents';
import { useWallet, wagmiConfig } from '../contexts/WalletContext';
import api from '../services/api';
import {
  BOUNTY_ESCROW_ADDRESS,
  EscrowStatus,
  formatTokenUnits,
  openDisputeCalldata,
  openDisputeOnChain,
  readEscrow,
  readEscrowOwner,
  resolveDisputeCalldata,
  resolveDisputeOnChain,
  splitFee,
  toTokenUnits,
  type EscrowState,
} from '../services/escrow';

type DisputeStatus = 'REQUESTED' | 'OPEN' | 'RESOLVED' | 'DISMISSED';

interface AdminDispute {
  id: string;
  status: DisputeStatus;
  reason: string;
  resolution?: string | null;
  createdAt: string;
  openDeadline: string | null;
  bounty: {
    id: string;
    title: string;
    amount: string;
    currency: string;
    escrowId: string | null;
    expiresAt: string | null;
    disputedAt: string | null;
    status: string;
    creator?: { id: string; name?: string | null; walletAddress: string } | null;
  };
  submission: {
    id: string;
    prUrl?: string | null;
    description: string;
    status: string;
    rejectionReason?: string | null;
    walletAddress: string;
    mergedAt?: string | null;
  };
  openedBy: { id: string; name?: string | null; walletAddress: string };
}

const TABS: { id: 'active' | DisputeStatus; label: string }[] = [
  { id: 'active', label: 'Needs action' },
  { id: 'RESOLVED', label: 'Resolved' },
  { id: 'DISMISSED', label: 'Dismissed' },
];

/** Must match BountyEscrow.DISPUTE_TIMEOUT. */
const DISPUTE_TIMEOUT_MS = 30 * 24 * 60 * 60 * 1000;

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

function timeLeft(deadline: number): { text: string; urgent: boolean; passed: boolean } {
  const ms = deadline - Date.now();
  if (ms <= 0) return { text: 'passed', urgent: true, passed: true };
  const h = Math.floor(ms / 3_600_000);
  const text = h >= 48 ? `${Math.floor(h / 24)}d ${h % 24}h left` : h >= 1 ? `${h}h left` : `${Math.ceil(ms / 60_000)}m left`;
  return { text, urgent: ms < 24 * 3_600_000, passed: false };
}

const CopyButton: React.FC<{ value: string; label: string }> = ({ value, label }) => {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      size="sm"
      variant="outline"
      icon={copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
      onClick={async () => {
        await navigator.clipboard.writeText(value);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
    >
      {copied ? 'Copied' : label}
    </Button>
  );
};

const Field: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div>
    <p className="t-meta mb-1">{label}</p>
    <div className="t-body-sm" style={{ color: 'var(--ink-2)' }}>{children}</div>
  </div>
);

/** On-chain step for a dispute: open it, or resolve it with a split. */
const ArbiterActions: React.FC<{
  dispute: AdminDispute;
  isOwnerWallet: boolean;
  onChanged: () => void;
}> = ({ dispute, isOwnerWallet, onChanged }) => {
  const escrowId = dispute.bounty.escrowId as Hex;
  const [escrow, setEscrow] = useState<EscrowState | null>(null);
  const [escrowError, setEscrowError] = useState<string | null>(null);
  const [payout, setPayout] = useState(dispute.bounty.amount);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    readEscrow(wagmiConfig, escrowId)
      .then(setEscrow)
      .catch((e) => setEscrowError(e?.shortMessage || e?.message || 'Could not read escrow'));
  }, [escrowId]);

  const contributor = dispute.submission.walletAddress as Address;

  const split = useMemo(() => {
    if (!escrow) return null;
    let gross: bigint;
    try {
      gross = toTokenUnits(Number(payout || '0'));
    } catch {
      return { error: 'Enter a valid amount' };
    }
    if (gross < 0n || gross > escrow.amount) {
      return { error: `Must be between 0 and ${formatTokenUnits(escrow.amount)}` };
    }
    const { payout: net, fee } = splitFee(gross, escrow.feeBps);
    return { gross, net, fee, refund: escrow.amount - gross };
  }, [escrow, payout]);

  const run = async (fn: () => Promise<Hex>, done: string) => {
    setBusy(true);
    setMessage(null);
    try {
      const hash = await fn();
      setMessage(`${done} (tx ${short(hash)}). The list updates once the backend syncs the block.`);
      setTimeout(onChanged, 20_000);
    } catch (e: any) {
      setMessage(e?.shortMessage || e?.message || 'Transaction failed');
    } finally {
      setBusy(false);
    }
  };

  if (escrowError) return <p className="t-meta" style={{ color: 'var(--danger)' }}>{escrowError}</p>;
  if (!escrow) return <Skeleton className="h-16 w-full" />;

  // The chain is the source of truth; the DB may lag a few blocks behind.
  const onChainStatus = EscrowStatus[escrow.status];
  const settled = escrow.status === EscrowStatus.Released || escrow.status === EscrowStatus.Refunded;

  const howTo = isOwnerWallet
    ? 'Your connected wallet owns the escrow, so you can send this directly.'
    : `In your multisig, create a transaction to ${short(BOUNTY_ESCROW_ADDRESS)} with value 0 and this calldata.`;

  return (
    <div className="rounded-xl p-4 space-y-3" style={{ background: 'var(--surface)', border: '1px solid rgb(var(--line-rgb) / 0.07)' }}>
      <div className="flex items-center justify-between flex-wrap gap-2">
        <span className="t-meta">
          On-chain: <span style={{ color: 'var(--ink-2)' }}>{onChainStatus}</span> · holds{' '}
          <span style={{ color: 'var(--ink-2)' }}>{formatTokenUnits(escrow.amount)} {dispute.bounty.currency}</span> · fee{' '}
          {escrow.feeBps / 100}%
        </span>
        <CopyButton value={BOUNTY_ESCROW_ADDRESS} label="Copy contract" />
      </div>

      {settled && <p className="t-meta">Already settled on-chain; waiting for the backend to sync.</p>}

      {!settled && dispute.status === 'REQUESTED' && escrow.status === EscrowStatus.Locked && (
        <>
          <p className="t-body-sm">
            Step 1: open the dispute on-chain. This pauses the creator's refund for up to 30 days. {howTo}
          </p>
          <div className="flex gap-2 flex-wrap">
            {isOwnerWallet ? (
              <Button size="sm" isLoading={busy} onClick={() => run(() => openDisputeOnChain(wagmiConfig, escrowId), 'Dispute opened')}>
                Open dispute on-chain
              </Button>
            ) : (
              <CopyButton value={openDisputeCalldata(escrowId)} label="Copy openDispute calldata" />
            )}
          </div>
        </>
      )}

      {!settled && escrow.status === EscrowStatus.Disputed && (
        <>
          <p className="t-body-sm">
            Step 2: decide how much of the escrow goes to the contributor. The rest is returned to the bounty creator.
            If nobody resolves it, the creator can refund after{' '}
            {new Date(Number(escrow.disputedAt) * 1000 + DISPUTE_TIMEOUT_MS).toLocaleDateString()}.
          </p>
          <div className="flex items-end gap-3 flex-wrap">
            <label className="block">
              <span className="t-meta">To contributor (before fee)</span>
              <input
                type="number"
                min="0"
                step="0.000001"
                value={payout}
                onChange={(e) => setPayout(e.target.value)}
                className="block mt-1 w-40 bg-[var(--surface-2)] border border-white/10 rounded-lg px-3 py-1.5 text-sm text-slate-200 outline-none focus:border-violet-500/50"
              />
            </label>
            <Button size="sm" variant="ghost" onClick={() => setPayout(formatTokenUnits(escrow.amount))}>All</Button>
            <Button size="sm" variant="ghost" onClick={() => setPayout('0')}>None</Button>
          </div>
          {split && 'error' in split ? (
            <p className="t-meta" style={{ color: 'var(--danger)' }}>{split.error}</p>
          ) : split && (
            <p className="t-meta">
              Contributor receives <span style={{ color: 'var(--ok)' }}>{formatTokenUnits(split.net)}</span> · platform fee{' '}
              {formatTokenUnits(split.fee)} · creator refunded <span style={{ color: 'var(--ink-2)' }}>{formatTokenUnits(split.refund)}</span>
            </p>
          )}
          {split && !('error' in split) && (
            <div className="flex gap-2 flex-wrap">
              {isOwnerWallet ? (
                <Button
                  size="sm"
                  isLoading={busy}
                  onClick={() => {
                    if (!window.confirm('Send resolveDispute? This moves the funds and cannot be undone.')) return;
                    run(() => resolveDisputeOnChain(wagmiConfig, escrowId, contributor, split.gross), 'Dispute resolved');
                  }}
                >
                  Resolve on-chain
                </Button>
              ) : (
                <CopyButton value={resolveDisputeCalldata(escrowId, contributor, split.gross)} label="Copy resolveDispute calldata" />
              )}
            </div>
          )}
        </>
      )}

      {message && <p className="t-meta" style={{ color: 'var(--accent-hi)' }}>{message}</p>}
    </div>
  );
};

const DisputeCard: React.FC<{ dispute: AdminDispute; isOwnerWallet: boolean; onChanged: () => void }> = ({
  dispute, isOwnerWallet, onChanged,
}) => {
  const [dismissing, setDismissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const deadline = dispute.openDeadline ? new Date(dispute.openDeadline).getTime() : null;
  const left = deadline !== null ? timeLeft(deadline) : null;
  const active = dispute.status === 'REQUESTED' || dispute.status === 'OPEN';

  const dismiss = async () => {
    const resolution = window.prompt('Why is this dispute being dismissed? The contributor will see this.');
    if (!resolution?.trim()) return;
    setDismissing(true);
    setError(null);
    try {
      await api.disputes.dismiss(dispute.id, resolution.trim());
      onChanged();
    } catch (e: any) {
      const msg = e?.response?.data?.message;
      setError(Array.isArray(msg) ? msg.join(', ') : msg || 'Failed to dismiss');
    } finally {
      setDismissing(false);
    }
  };

  return (
    <div className="panel space-y-4">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h3 className="t-section-title">{dispute.bounty.title}</h3>
          <p className="t-meta mt-1">
            {dispute.bounty.amount} {dispute.bounty.currency} · requested {new Date(dispute.createdAt).toLocaleString()}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {dispute.status === 'REQUESTED' && left && (
            <span className="t-meta flex items-center gap-1" style={{ color: left.urgent ? 'var(--danger)' : 'var(--warn)' }}>
              <Clock className="w-3.5 h-3.5" />
              {left.passed ? 'Window to open has passed' : `Open on-chain: ${left.text}`}
            </span>
          )}
          <Badge type={
            dispute.status === 'REQUESTED' ? 'warning'
            : dispute.status === 'OPEN' ? 'purple'
            : dispute.status === 'RESOLVED' ? 'success' : 'default'
          }>
            {dispute.status}
          </Badge>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Field label="Contributor's case">
          <p className="whitespace-pre-wrap">{dispute.reason}</p>
        </Field>
        <Field label={`Submission (${dispute.submission.status.toLowerCase()})`}>
          {dispute.submission.prUrl && (
            <a href={dispute.submission.prUrl} target="_blank" rel="noopener noreferrer"
              className="flex items-center gap-1.5 mb-1 hover:text-violet-300" style={{ color: 'var(--accent)' }}>
              <ExternalLink className="w-3.5 h-3.5 flex-shrink-0" />
              <span className="truncate">{dispute.submission.prUrl}</span>
            </a>
          )}
          {dispute.submission.mergedAt && (
            <p className="t-meta mb-1" style={{ color: 'var(--ok)' }}>
              ✓ PR merged into the default branch {new Date(dispute.submission.mergedAt).toLocaleString()}
            </p>
          )}
          <p className="whitespace-pre-wrap">{dispute.submission.description}</p>
          {dispute.submission.rejectionReason && (
            <p className="t-meta italic mt-1" style={{ color: 'var(--danger)' }}>
              Creator's rejection: {dispute.submission.rejectionReason}
            </p>
          )}
        </Field>
        <Field label="Contributor">
          {dispute.openedBy.name || 'Unnamed'} · <span className="t-mono">{short(dispute.submission.walletAddress)}</span>
        </Field>
        <Field label="Bounty creator">
          {dispute.bounty.creator
            ? <>{dispute.bounty.creator.name || 'Unnamed'} · <span className="t-mono">{short(dispute.bounty.creator.walletAddress)}</span></>
            : 'Unknown'}
        </Field>
      </div>

      {dispute.resolution && (
        <Field label="Resolution"><p>{dispute.resolution}</p></Field>
      )}

      {active && dispute.bounty.escrowId && (
        <ArbiterActions dispute={dispute} isOwnerWallet={isOwnerWallet} onChanged={onChanged} />
      )}

      {dispute.status === 'REQUESTED' && (
        <div className="flex items-center gap-3">
          <Button size="sm" variant="ghost" icon={<X className="w-3.5 h-3.5" />} isLoading={dismissing} onClick={dismiss}>
            Dismiss request
          </Button>
          {error && <span className="t-meta" style={{ color: 'var(--danger)' }}>{error}</span>}
        </div>
      )}
    </div>
  );
};

export const AdminDisputes: React.FC = () => {
  const { user, address } = useWallet();
  const role = (user.user as any)?.role as string | undefined;
  const isAdmin = role === 'ADMIN' || role === 'MODERATOR';

  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('active');
  const [disputes, setDisputes] = useState<AdminDispute[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [owner, setOwner] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await api.disputes.adminQueue(tab === 'active' ? undefined : tab);
      setDisputes(res.data);
    } catch (e: any) {
      setError(e?.response?.data?.message || 'Failed to load disputes');
      setDisputes([]);
    }
  }, [tab]);

  useEffect(() => {
    if (!isAdmin) return;
    setDisputes(null);
    load();
  }, [isAdmin, load]);

  useEffect(() => {
    readEscrowOwner(wagmiConfig).then(setOwner).catch(() => setOwner(null));
  }, []);

  const isOwnerWallet = !!owner && !!address && owner.toLowerCase() === address.toLowerCase();

  if (!isAdmin) {
    return (
      <div className="page-wrapper" style={{ paddingTop: '4rem' }}>
        <EmptyState
          icon={<ShieldAlert className="w-6 h-6" />}
          title="Admins only"
          description="This page is for dispute arbiters. Sign in with an admin or moderator account."
        />
      </div>
    );
  }

  const urgent = (disputes ?? []).filter(
    (d) => d.status === 'REQUESTED' && d.openDeadline && timeLeft(new Date(d.openDeadline).getTime()).urgent,
  ).length;

  return (
    <div className="page-wrapper" style={{ paddingTop: '4rem' }}>
      <div className="page-header flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div>
          <h1 className="t-page-title flex items-center gap-3">
            <Scale className="w-7 h-7 text-violet-400" /> Disputes
          </h1>
          <p className="t-body mt-1">
            Requests must be opened on-chain within 3 days of the bounty deadline, or the creator can refund.
          </p>
        </div>
        <p className="t-meta">
          Escrow owner: <span className="t-mono">{owner ? short(owner) : '…'}</span>
          {isOwnerWallet ? ' (your wallet)' : ' (use the multisig)'}
        </p>
      </div>

      <div className="flex gap-1 mb-6">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={[
              'px-3 py-1.5 rounded-lg text-sm font-medium transition-colors',
              tab === t.id ? 'text-white bg-white/6' : 'text-slate-400 hover:text-slate-200 hover:bg-white/4',
            ].join(' ')}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'active' && urgent > 0 && (
        <div className="panel mb-6 flex items-center gap-2" style={{ borderColor: 'rgb(var(--danger-rgb) / 0.3)' }}>
          <AlertTriangle className="w-4 h-4 text-red-400 flex-shrink-0" />
          <span className="t-body-sm" style={{ color: 'var(--danger-hi)' }}>
            {urgent} request{urgent > 1 ? 's' : ''} must be opened on-chain within 24 hours.
          </span>
        </div>
      )}

      {error && <p className="t-body-sm mb-4" style={{ color: 'var(--danger)' }}>{error}</p>}

      {disputes === null ? (
        <div className="space-y-4">
          <Skeleton className="h-48 w-full" />
          <Skeleton className="h-48 w-full" />
        </div>
      ) : disputes.length === 0 ? (
        <EmptyState
          icon={<Scale className="w-6 h-6" />}
          title={tab === 'active' ? 'Nothing to arbitrate' : 'No disputes here'}
          description={tab === 'active' ? 'New dispute requests will show up here, most urgent first.' : 'Disputes will appear here once settled.'}
        />
      ) : (
        <div className="space-y-5">
          {disputes.map((d) => (
            <DisputeCard key={d.id} dispute={d} isOwnerWallet={isOwnerWallet} onChanged={load} />
          ))}
        </div>
      )}
    </div>
  );
};
