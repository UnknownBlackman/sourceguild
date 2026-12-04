import React from 'react';

/** Scalloped wax-seal outline, generated so the edge stays even at any size. */
function sealPath(cx: number, cy: number, r: number, bumps: number, depth: number): string {
  const steps = bumps * 16;
  let d = '';
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * Math.PI * 2;
    const rr = r - depth * (1 - Math.abs(Math.cos((t * bumps) / 2)));
    const x = cx + rr * Math.cos(t);
    const y = cy + rr * Math.sin(t);
    d += `${i === 0 ? 'M' : 'L'}${x.toFixed(2)} ${y.toFixed(2)}`;
  }
  return d + 'Z';
}

const SEAL = sealPath(16, 16, 15.5, 14, 1.6);

/**
 * The SourceGuild seal: a brass wax seal pressed with a pair of code brackets
 * around a lozenge. Brackets for source, the seal for the guild's word.
 */
export const BrandMark: React.FC<{ size?: number; className?: string }> = ({ size = 28, className }) => {
  const id = React.useId().replace(/:/g, '');
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" className={className} aria-hidden="true">
      <defs>
        <radialGradient id={`seal-${id}`} cx="35%" cy="30%" r="75%">
          <stop offset="0%" stopColor="#f6d68c" />
          <stop offset="55%" stopColor="#e2b04a" />
          <stop offset="100%" stopColor="#9c6f22" />
        </radialGradient>
      </defs>
      <path d={SEAL} fill={`url(#seal-${id})`} />
      <circle cx="16" cy="16" r="10.2" fill="none" stroke="#1a1408" strokeOpacity="0.35" strokeWidth="0.8" />
      <g fill="none" stroke="#1a1408" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12.2 11.5 L8.6 16 L12.2 20.5" />
        <path d="M19.8 11.5 L23.4 16 L19.8 20.5" />
      </g>
      <path d="M16 12.6 L18.6 16 L16 19.4 L13.4 16 Z" fill="#1a1408" />
    </svg>
  );
};

export const Wordmark: React.FC<{ className?: string }> = ({ className = '' }) => (
  <span
    className={`font-display text-[1.2rem] leading-none tracking-tight ${className}`}
    style={{ fontVariationSettings: '"opsz" 72, "SOFT" 50', fontWeight: 560, color: 'var(--ink-1)' }}
  >
    source
    <span style={{ fontStyle: 'italic', color: 'var(--accent)', fontWeight: 480, fontVariationSettings: '"opsz" 72, "SOFT" 100' }}>
      guild
    </span>
  </span>
);
