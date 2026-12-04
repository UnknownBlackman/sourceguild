import React from 'react';
import { motion } from 'framer-motion';
import { Loader2 } from 'lucide-react';

// Workaround for TypeScript errors with framer-motion props
const MotionButton = motion.button as any;
const MotionDiv = motion.div as any;

// ─────────────────────────────────────────────
// BUTTON
// ─────────────────────────────────────────────
interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'outline' | 'danger';
  isLoading?: boolean;
  icon?: React.ReactNode;
  size?: 'sm' | 'md' | 'lg';
}

export const Button: React.FC<ButtonProps> = ({
  children,
  variant = 'primary',
  isLoading,
  icon,
  className = '',
  size = 'md',
  ...props
}) => {
  const sizes = {
    sm: 'px-3 py-1.5 text-xs',
    md: 'px-4 py-2 text-sm',
    lg: 'px-6 py-3 text-[0.95rem]',
  };

  const baseStyles = [
    'inline-flex items-center justify-center rounded-[9px] font-semibold tracking-[-0.005em]',
    'transition-all duration-200 focus:outline-none focus-visible:ring-2',
    'focus-visible:ring-primary/40 focus-visible:ring-offset-1 focus-visible:ring-offset-transparent',
    'disabled:opacity-40 disabled:pointer-events-none select-none',
    sizes[size],
  ].join(' ');

  const variants: Record<string, string> = {
    // Brass with dark ink: the one loud element on a page.
    primary: [
      'text-[var(--on-accent)] border border-[#f2cb78]/40',
      'bg-[linear-gradient(180deg,#ecc061_0%,#e2b04a_55%,#cf9a35_100%)]',
      'shadow-[0_1px_0_0_rgb(255_240_200_/_0.45)_inset,0_-1px_0_0_rgb(0_0_0_/_0.18)_inset,0_8px_22px_-10px_rgb(var(--accent-rgb)_/_0.7)]',
      'hover:brightness-[1.06] hover:shadow-[0_1px_0_0_rgb(255_240_200_/_0.5)_inset,0_10px_28px_-10px_rgb(var(--accent-rgb)_/_0.85)]',
    ].join(' '),
    secondary: [
      'bg-white/[0.05] text-slate-200 border border-white/10',
      'hover:bg-white/[0.08] hover:border-white/20 hover:text-white',
    ].join(' '),
    ghost: [
      'text-slate-400 border border-transparent',
      'hover:text-white hover:bg-white/[0.05]',
    ].join(' '),
    outline: [
      'border border-white/[0.14] text-slate-200 bg-transparent',
      'hover:border-[var(--accent)]/50 hover:text-white hover:bg-[var(--accent)]/[0.06]',
    ].join(' '),
    danger: [
      'border border-red-500/25 text-red-400 bg-red-500/[0.06]',
      'hover:bg-red-500/[0.12] hover:border-red-500/45 hover:text-red-300',
    ].join(' '),
  };

  return (
    <MotionButton
      whileHover={{ scale: props.disabled || isLoading ? 1 : 1.01 }}
      whileTap={{ scale: props.disabled || isLoading ? 1 : 0.98 }}
      className={`${baseStyles} ${variants[variant]} ${className}`}
      disabled={isLoading || props.disabled}
      {...props}
    >
      {isLoading && <Loader2 className="w-3.5 h-3.5 mr-2 animate-spin" />}
      {!isLoading && icon && <span className="mr-1.5 flex-shrink-0">{icon}</span>}
      {children}
    </MotionButton>
  );
};

// ─────────────────────────────────────────────
// BADGE
// ─────────────────────────────────────────────
type BadgeType = 'default' | 'success' | 'warning' | 'purple' | 'blue' | 'red';

export const Badge: React.FC<{ children: React.ReactNode; type?: BadgeType }> = ({
  children,
  type = 'default',
}) => {
  const styles: Record<BadgeType, string> = {
    default: 'text-slate-400 border-white/[0.14]',
    success: 'text-emerald-400 border-emerald-500/35 bg-emerald-500/[0.07]',
    warning: 'text-amber-400 border-amber-500/35 bg-amber-500/[0.07]',
    purple: 'text-violet-300 border-violet-400/35 bg-violet-400/[0.07]',
    blue: 'text-blue-300 border-blue-400/30 bg-blue-400/[0.06]',
    red: 'text-red-400 border-red-500/35 bg-red-500/[0.07]',
  };

  // Ledger-style tag: monospaced small caps in a hairline frame.
  return (
    <span
      className={`inline-flex items-center px-[7px] py-[3px] font-mono text-[9.5px] font-semibold uppercase tracking-[0.12em] leading-none rounded-[5px] border ${styles[type]}`}
    >
      {children}
    </span>
  );
};

// ─────────────────────────────────────────────
// MONOGRAM: an organisation's seal
// ─────────────────────────────────────────────
// Earth tones that sit with brass: ochre, rust, olive, verdigris, slate-blue, plum, clay.
const SEAL_TONES = ['#c08a3e', '#b4593d', '#7f8a4a', '#4f8f80', '#5d7b98', '#8a5a7a', '#a36f52'];

export const Monogram: React.FC<{ name: string; size?: number; logo?: string | null }> = ({ name, size = 40, logo }) => {
  const tone = SEAL_TONES[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % SEAL_TONES.length];
  if (logo) {
    return <img src={logo} alt="" width={size} height={size} className="rounded-full object-cover border border-white/10 flex-shrink-0" />;
  }
  return (
    <div
      className="rounded-full flex items-center justify-center flex-shrink-0 font-display"
      style={{
        width: size,
        height: size,
        fontSize: size * 0.44,
        fontWeight: 600,
        fontVariationSettings: '"opsz" 48, "SOFT" 100',
        color: '#f7f1e5',
        background: `radial-gradient(circle at 32% 28%, ${tone}, color-mix(in srgb, ${tone} 45%, #0d0c0a))`,
        boxShadow: `0 0 0 1px color-mix(in srgb, ${tone} 60%, transparent), inset 0 0 0 3px rgb(13 12 10 / 0.25), inset 0 0 0 4px color-mix(in srgb, ${tone} 50%, #f7f1e5 10%)`,
      }}
      aria-hidden="true"
    >
      {name.trim().charAt(0).toUpperCase() || '?'}
    </div>
  );
};

// ─────────────────────────────────────────────
// CARD
// ─────────────────────────────────────────────
export const Card: React.FC<{
  children: React.ReactNode;
  className?: string;
  onClick?: () => void;
  glow?: boolean;
}> = ({ children, className = '', onClick, glow }) => {
  return (
    <MotionDiv
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
      className={[
        'relative rounded-2xl border border-white/8',
        'bg-[var(--surface)]',
        'overflow-hidden',
        'transition-all duration-300',
        glow ? 'shadow-[0_0_30px_-8px_rgb(var(--accent-rgb)_/_0.25)]' : '',
        onClick ? 'cursor-pointer hover:border-white/14' : '',
        className,
      ].join(' ')}
      onClick={onClick}
      style={{
        boxShadow: '0 1px 0 0 rgb(var(--line-rgb) / 0.04) inset, 0 8px 32px -8px rgb(var(--shadow-rgb) / 0.5)',
      }}
    >
      {/* Subtle gradient overlay */}
      <div className="absolute inset-0 bg-gradient-to-br from-white/[0.02] to-transparent pointer-events-none" />
      <div className="relative z-10 p-6">{children}</div>
    </MotionDiv>
  );
};

// ─────────────────────────────────────────────
// SKELETON
// ─────────────────────────────────────────────
export const Skeleton: React.FC<{ className?: string }> = ({ className = '' }) => (
  <div className={`skeleton rounded-lg ${className}`} />
);

export const SkeletonCard: React.FC = () => (
  <div className="rounded-2xl border border-white/8 bg-[var(--surface)] p-5 space-y-4">
    <div className="flex items-center gap-3">
      <Skeleton className="w-10 h-10 rounded-lg" />
      <div className="flex-1 space-y-2">
        <Skeleton className="h-3 w-20" />
        <Skeleton className="h-4 w-48" />
      </div>
      <Skeleton className="h-5 w-16 rounded-md" />
    </div>
    <Skeleton className="h-3 w-full" />
    <Skeleton className="h-3 w-3/4" />
    <div className="flex gap-2">
      <Skeleton className="h-6 w-16 rounded-md" />
      <Skeleton className="h-6 w-20 rounded-md" />
      <Skeleton className="h-6 w-14 rounded-md" />
    </div>
    <div className="pt-3 border-t border-white/6 flex justify-between">
      <Skeleton className="h-5 w-20" />
      <div className="flex gap-3">
        <Skeleton className="h-4 w-12" />
        <Skeleton className="h-4 w-10" />
      </div>
    </div>
  </div>
);

// ─────────────────────────────────────────────
// INPUT
// ─────────────────────────────────────────────
interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  hint?: string;
  error?: string;
  leftIcon?: React.ReactNode;
}

export const Input: React.FC<InputProps> = ({
  label,
  hint,
  error,
  leftIcon,
  className = '',
  ...props
}) => (
  <div className="space-y-1.5">
    {label && (
      <label className="block text-xs font-medium text-slate-400 tracking-wide uppercase">
        {label}
      </label>
    )}
    <div className="relative">
      {leftIcon && (
        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500">
          {leftIcon}
        </span>
      )}
      <input
        className={[
          'w-full bg-[var(--surface-2)] border rounded-xl text-slate-200 placeholder-slate-600',
          'text-sm transition-all duration-150 outline-none',
          leftIcon ? 'pl-10 pr-4 py-2.5' : 'px-4 py-2.5',
          error
            ? 'border-red-500/40 focus:border-red-500/60 focus:ring-2 focus:ring-red-500/10'
            : 'border-white/8 focus:border-primary/50 focus:ring-2 focus:ring-primary/12',
          'disabled:opacity-40 disabled:cursor-not-allowed',
          className,
        ].join(' ')}
        {...props}
      />
    </div>
    {error && <p className="text-xs text-red-400">{error}</p>}
    {hint && !error && <p className="text-xs text-slate-500">{hint}</p>}
  </div>
);

// ─────────────────────────────────────────────
// EMPTY STATE
// ─────────────────────────────────────────────
export const EmptyState: React.FC<{
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}> = ({ icon, title, description, action }) => (
  <div className="flex flex-col items-center justify-center py-20 px-4 text-center">
    <div className="w-14 h-14 rounded-2xl bg-white/4 border border-white/8 flex items-center justify-center mb-4 text-slate-500">
      {icon}
    </div>
    <h3 className="font-display text-xl text-white mb-2">{title}</h3>
    <p className="text-slate-500 text-sm max-w-xs leading-relaxed mb-6">{description}</p>
    {action}
  </div>
);