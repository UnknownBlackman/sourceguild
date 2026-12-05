import React, { useEffect, useState } from 'react';
import { BadgeCheck, ExternalLink, Loader2 } from 'lucide-react';
import { Button } from './UIComponents';
import { wagmiConfig } from '../contexts/WalletContext';
import { mintGuildPass, passConfig, passImage, type PassConfig, type PassInfo } from '../services/guildPass';
import { CHAIN_NAME } from '../lib/chains';
import { formatXp } from './Verified';

const STEP_TEXT = {
  voucher: 'Getting your voucher…',
  wallet: 'Confirm the mint in your wallet…',
  confirming: 'Waiting for the transaction…',
  recording: 'Adding it to your profile…',
};

/** The pass's on-chain artwork, or a placeholder while it loads. */
export const PassArt: React.FC<{ pass: PassInfo; size?: number }> = ({ pass, size = 220 }) => {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    passImage(pass).then(setSrc).catch(() => setSrc(null));
  }, [pass.contract, pass.tokenId, pass.chainId, pass.lastSyncedAt]); // eslint-disable-line react-hooks/exhaustive-deps
  return src ? (
    <img src={src} alt={`Guild Pass #${pass.tokenId}`} width={size} height={size} className="rounded-2xl border border-white/10" />
  ) : (
    <div className="rounded-2xl border border-white/10 skeleton" style={{ width: size, height: size }} />
  );
};

/**
 * Shows a pass, or (for the owner, when minting is live) offers to mint one.
 * `extraActions` renders beside the mint button, e.g. "Skip for now" during onboarding.
 */
export const GuildPassPanel: React.FC<{
  pass: PassInfo | null;
  mine: boolean;
  onMinted?: (pass: PassInfo) => void;
  extraActions?: React.ReactNode;
  compact?: boolean;
}> = ({ pass, mine, onMinted, extraActions, compact }) => {
  const [config, setConfig] = useState<PassConfig | null>(null);
  const [step, setStep] = useState<keyof typeof STEP_TEXT | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    passConfig().then(setConfig).catch(() => setConfig({ enabled: false, contract: null, chainId: 0, pool: null }));
  }, []);

  const mint = async () => {
    setError(null);
    try {
      const p = await mintGuildPass(wagmiConfig, setStep);
      onMinted?.(p);
    } catch (e: any) {
      const msg = e?.response?.data?.message || e?.shortMessage || e?.message || 'Minting failed';
      setError(/rejected|denied/i.test(msg) ? 'You cancelled the transaction.' : msg);
    } finally {
      setStep(null);
    }
  };

  if (pass) {
    return (
      <div className={`flex ${compact ? 'flex-col' : 'flex-col sm:flex-row'} gap-5 items-start`}>
        <PassArt pass={pass} size={compact ? 200 : 180} />
        <div className="min-w-0">
          <p className="t-card-title flex items-center gap-2"><BadgeCheck className="w-4 h-4 text-[var(--accent)]" /> Guild Pass #{pass.tokenId}</p>
          <p className="t-body-sm mt-1">
            Soulbound on {CHAIN_NAME[pass.chainId] ?? `chain ${pass.chainId}`}. On-chain: level {pass.level}, {formatXp(pass.xp)} XP.
          </p>
          <p className="t-meta mt-2">It updates automatically when your tier or level changes; the platform pays for that.</p>
          {pass.url && (
            <a href={pass.url} target="_blank" rel="noreferrer" className="t-meta mt-3 inline-flex items-center gap-1 hover:text-white">
              View on the explorer <ExternalLink className="w-3 h-3" />
            </a>
          )}
        </div>
      </div>
    );
  }

  if (!mine) return null;

  return (
    <div className="flex items-start gap-4">
      <span className="w-11 h-11 rounded-full border border-[var(--accent)]/40 flex items-center justify-center flex-shrink-0">
        <BadgeCheck className="w-5 h-5 text-[var(--accent)]" />
      </span>
      <div className="flex-1 min-w-0">
        <p className="t-section-title">Guild Pass</p>
        <p className="t-body-sm mt-1">
          A soulbound NFT in your wallet that shows your tier and updates as your XP grows. It's optional, you mint it
          once, and you pay the gas
          {config?.chainId ? ` on ${CHAIN_NAME[config.chainId] ?? `chain ${config.chainId}`}` : ''}.
        </p>
        {config && !config.enabled && <p className="t-meta mt-3">Minting isn't open yet. You'll be able to do it here when it is.</p>}
        {step && (
          <p className="t-meta mt-3 inline-flex items-center gap-2"><Loader2 className="w-3.5 h-3.5 animate-spin" /> {STEP_TEXT[step]}</p>
        )}
        {error && <p className="t-meta mt-3" style={{ color: 'var(--danger)' }}>{error}</p>}
        <div className="mt-4 flex flex-wrap gap-3">
          <Button onClick={mint} isLoading={!!step} disabled={!config?.enabled}>
            Mint now
          </Button>
          {extraActions}
        </div>
      </div>
    </div>
  );
};
