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
    lg: 'px-5 py-2.5 text-base',
  };

  const baseStyles = [
    'inline-flex items-center justify-center rounded-lg font-medium',
    'transition-all duration-200 focus:outline-none focus-visible:ring-2',
    'focus-visible:ring-primary/40 focus-visible:ring-offset-1 focus-visible:ring-offset-transparent',
    'disabled:opacity-40 disabled:pointer-events-none select-none',
    sizes[size],
  ].join(' ');

  const variants: Record<string, string> = {
    primary: [
      'bg-primary text-white border border-primary/60',
      'shadow-[0_1px_0_0_rgba(255,255,255,0.1)_inset,0_4px_16px_-4px_rgba(124,58,237,0.5)]',
      'hover:bg-primary-hover hover:shadow-[0_4px_24px_-4px_rgba(124,58,237,0.7)]',
      'active:scale-[0.98]',
    ].join(' '),
    secondary: [
      'bg-white/5 text-slate-200 border border-white/10',
      'hover:bg-white/8 hover:border-white/16 hover:text-white',
      'backdrop-blur-sm active:scale-[0.98]',
    ].join(' '),
    ghost: [
      'text-slate-400 border border-transparent',
      'hover:text-white hover:bg-white/5',
    ].join(' '),
    outline: [
      'border border-white/12 text-slate-300 bg-transparent',
      'hover:border-white/20 hover:text-white hover:bg-white/4',
    ].join(' '),
    danger: [
      'border border-red-500/20 text-red-400 bg-red-500/5',
      'hover:bg-red-500/10 hover:border-red-500/40 hover:text-red-300',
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
    default: 'bg-white/5 text-slate-400 border-white/10',
    success: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20',
    warning: 'bg-amber-500/10 text-amber-400 border-amber-500/20',
    purple: 'bg-violet-500/10 text-violet-400 border-violet-500/20',
    blue: 'bg-blue-500/10 text-blue-400 border-blue-500/20',
    red: 'bg-red-500/10 text-red-400 border-red-500/20',
  };

  return (
    <span
      className={`
        inline-flex items-center px-2 py-0.5
        text-[10px] font-semibold uppercase tracking-wider
        rounded-md border ${styles[type]}
        backdrop-blur-sm
      `}
    >
      {children}
    </span>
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
        'bg-[#0e0e14]',
        'overflow-hidden',
        'transition-all duration-300',
        glow ? 'shadow-[0_0_30px_-8px_rgba(124,58,237,0.25)]' : '',
        onClick ? 'cursor-pointer hover:border-white/14' : '',
        className,
      ].join(' ')}
      onClick={onClick}
      style={{
        boxShadow: '0 1px 0 0 rgba(255,255,255,0.04) inset, 0 8px 32px -8px rgba(0,0,0,0.5)',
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
  <div className="rounded-2xl border border-white/8 bg-[#0e0e14] p-5 space-y-4">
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
          'w-full bg-[#13131a] border rounded-xl text-slate-200 placeholder-slate-600',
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
    <h3 className="font-display text-lg font-semibold text-white mb-2">{title}</h3>
    <p className="text-slate-500 text-sm max-w-xs leading-relaxed mb-6">{description}</p>
    {action}
  </div>
);