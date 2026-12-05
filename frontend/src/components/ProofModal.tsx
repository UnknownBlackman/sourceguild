import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Check, Clock, ExternalLink, Loader2, ShieldCheck, X, XCircle } from 'lucide-react';
import api from '../services/api';
import { checkProof, type CheckResult, type ProofData } from '../services/proofs';

const MotionDiv = motion.div as any;

const LABEL: Record<string, string> = {
  githubPrId: 'GitHub PR id',
  repoGithubId: 'GitHub repo id',
  prNumber: 'PR number',
  mergeCommit: 'Merge commit',
  authorGithubId: 'Author GitHub id',
  mergedAt: 'Merged at (unix)',
  xp: 'XP',
};

const Hash: React.FC<{ value: string }> = ({ value }) => (
  <code className="block break-all font-mono text-[11px] text-slate-300">{value}</code>
);

const CheckRow: React.FC<{ ok: boolean | null; label: string; detail?: string }> = ({ ok, label, detail }) => (
  <li className="flex items-start gap-2.5">
    {ok === null ? (
      <Loader2 className="w-4 h-4 mt-0.5 animate-spin text-slate-500" />
    ) : ok ? (
      <Check className="w-4 h-4 mt-0.5 text-emerald-400" />
    ) : (
      <XCircle className="w-4 h-4 mt-0.5 text-red-400" />
    )}
    <div>
      <p className="t-body-sm" style={{ color: 'var(--ink-2)' }}>{label}</p>
      {detail && <p className="t-meta">{detail}</p>}
    </div>
  </li>
);

/** Shows a contribution's on-chain proof and checks it in the browser, independent of our API. */
export const ProofModal: React.FC<{ contributionId: string; title: string; onClose: () => void }> = ({
  contributionId,
  title,
  onClose,
}) => {
  const [data, setData] = useState<ProofData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [check, setCheck] = useState<CheckResult | null>(null);

  useEffect(() => {
    api.proofs
      .contribution(contributionId)
      .then((r) => {
        setData(r.data);
        if (r.data.status === 'anchored') checkProof(r.data).then(setCheck);
      })
      .catch((e) => setError(e?.response?.data?.message || 'Could not load the proof'));
  }, [contributionId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Contribution proof">
      <div className="absolute inset-0 bg-black/70" onClick={onClose} />
      <MotionDiv
        initial={{ opacity: 0, y: 12, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.2 }}
        className="relative w-full max-w-xl max-h-[88vh] overflow-y-auto rounded-2xl border border-white/10 bg-[var(--surface)] p-6 shadow-2xl"
      >
        <button onClick={onClose} className="absolute top-4 right-4 text-slate-500 hover:text-white" aria-label="Close">
          <X className="w-5 h-5" />
        </button>
        <h2 className="t-section-title flex items-center gap-2 pr-8">
          <ShieldCheck className="w-5 h-5 text-emerald-400" /> Proof of contribution
        </h2>
        <p className="t-body-sm mt-1 pr-8 truncate">{title}</p>

        {error && <p className="t-body-sm mt-6" style={{ color: 'var(--danger)' }}>{error}</p>}
        {!data && !error && <Loader2 className="w-6 h-6 animate-spin text-[var(--accent)] mx-auto my-10" />}

        {data && (
          <div className="mt-6 space-y-6">
            {data.contributionStatus === 'VOIDED' && (
              <p className="t-body-sm rounded-lg px-3 py-2" style={{ background: 'rgb(var(--danger-rgb) / 0.08)', color: 'var(--danger-hi)' }}>
                An admin voided this contribution after review; it no longer earns XP.
              </p>
            )}

            {data.status === 'queued' && (
              <div className="flex items-start gap-3">
                <Clock className="w-5 h-5 text-[var(--warn)] flex-shrink-0" />
                <p className="t-body-sm">
                  Verified, and waiting for the next on-chain batch
                  {data.nextBatchAt && ` (around ${new Date(data.nextBatchAt).toLocaleString()})`}. After that it can be
                  checked against the registry contract.
                </p>
              </div>
            )}
            {data.status === 'pending' && (
              <div className="flex items-start gap-3">
                <Loader2 className="w-5 h-5 animate-spin text-[var(--accent)] flex-shrink-0" />
                <p className="t-body-sm">Its batch is built and the anchoring transaction is on its way.</p>
              </div>
            )}

            {data.status === 'anchored' && (
              <section>
                <p className="t-label mb-3">Checked in your browser</p>
                <ul className="space-y-2.5">
                  <CheckRow ok={check ? check.leafMatches : null} label="Leaf matches the contribution's fields" />
                  <CheckRow ok={check ? check.rootMatches : null} label="Proof leads to the anchored root" />
                  <CheckRow
                    ok={check ? (check.onChain ? check.onChain.verified : false) : null}
                    label="Registry contract confirms it"
                    detail={
                      check?.onChain?.anchoredAt
                        ? `Anchored ${check.onChain.anchoredAt.toLocaleString()}`
                        : check && !check.onChain
                          ? `Couldn't reach the chain: ${check.onChainError}`
                          : undefined
                    }
                  />
                </ul>
                <div className="mt-4 flex flex-wrap gap-4 t-meta">
                  {data.batch?.txUrl && (
                    <a href={data.batch.txUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:text-white">
                      Anchoring transaction <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                  {data.registryUrl && (
                    <a href={data.registryUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:text-white">
                      Registry contract <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              </section>
            )}

            <section>
              <p className="t-label mb-2">Leaf fields</p>
              <div className="rounded-lg border border-white/8 divide-y divide-white/[0.06]">
                {data.fields.map((f, i) => (
                  <div key={f} className="grid grid-cols-[9rem_1fr] gap-3 px-3 py-2">
                    <span className="t-meta">{LABEL[f] ?? f} <span className="text-slate-600">{data.types[i]}</span></span>
                    <Hash value={data.values[f]} />
                  </div>
                ))}
              </div>
            </section>

            {data.leaf && (
              <section className="space-y-3">
                <div>
                  <p className="t-label mb-1">Leaf</p>
                  <Hash value={data.leaf} />
                </div>
                <div>
                  <p className="t-label mb-1">Root</p>
                  <Hash value={data.root!} />
                </div>
                <div>
                  <p className="t-label mb-1">Proof ({data.proof!.length} hashes, batch of {data.batch?.count})</p>
                  <div className="space-y-1">{data.proof!.map((h) => <Hash key={h} value={h} />)}</div>
                </div>
                <p className="t-meta">
                  Leaves use OpenZeppelin's StandardMerkleTree encoding. Anyone can call{' '}
                  <span className="font-mono">verify(proof, root, leaf)</span> on the registry to check this.
                </p>
              </section>
            )}
          </div>
        )}
      </MotionDiv>
    </div>
  );
};
