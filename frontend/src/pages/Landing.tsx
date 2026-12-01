import React from 'react';
import { motion } from 'framer-motion';
import {
  ArrowRight, Code2, Cpu, ShieldCheck,
  Zap, TrendingUp, Users, Star,
} from 'lucide-react';

// Framer Motion typed workarounds
const MotionDiv = motion.div as any;
const MotionSection = motion.section as any;

// ── Shared scroll-reveal preset ─────────────────────────────
const fadeUp = {
  hidden: { opacity: 0, y: 32 },
  show: { opacity: 1, y: 0, transition: { duration: 0.65, ease: [0.16, 1, 0.3, 1] } },
};

const stagger = {
  hidden: {},
  show: { transition: { staggerChildren: 0.12 } },
};

const fadeUpChild = {
  hidden: { opacity: 0, y: 24 },
  show: { opacity: 1, y: 0, transition: { duration: 0.55, ease: [0.16, 1, 0.3, 1] } },
};

// ── Data ────────────────────────────────────────────────────
const stats = [
  { label: 'Total Value Locked', value: '$12.4M+', icon: TrendingUp },
  { label: 'Active Bounties',    value: '850+',    icon: Zap         },
  { label: 'Contributors',       value: '42k+',    icon: Users       },
  { label: 'Protocols',          value: '120+',    icon: Code2       },
];

const features = [
  {
    icon: <Code2 className="w-5 h-5" />,
    color: '#8b5cf6',
    bg: 'rgba(139,92,246,0.1)',
    border: 'rgba(139,92,246,0.22)',
    title: 'Developer First',
    desc: 'Built for builders. Integration, auditing, and frontend tasks tailored for your stack.',
  },
  {
    icon: <ShieldCheck className="w-5 h-5" />,
    color: '#06b6d4',
    bg: 'rgba(6,182,212,0.1)',
    border: 'rgba(6,182,212,0.22)',
    title: 'Trustless Payments',
    desc: 'Rewards are held in smart contract escrow. Get paid instantly upon work approval — no intermediaries.',
  },
  {
    icon: <Cpu className="w-5 h-5" />,
    color: '#10b981',
    bg: 'rgba(16,185,129,0.1)',
    border: 'rgba(16,185,129,0.22)',
    title: 'DAO Governance',
    desc: 'Earn reputation tokens. Vote on platform upgrades and dispute resolutions on-chain.',
  },
];

const howItWorks = [
  {
    step: '01',
    title: 'Connect Your Wallet',
    desc: 'Link any EVM-compatible wallet — MetaMask, Rainbow, Coinbase, or WalletConnect.',
  },
  {
    step: '02',
    title: 'Find a Bounty',
    desc: 'Browse open tasks across DeFi, gaming, tooling, and infrastructure protocols.',
  },
  {
    step: '03',
    title: 'Submit Your Work',
    desc: 'Complete the task and submit a pull request or proof of work for review.',
  },
  {
    step: '04',
    title: 'Get Paid Instantly',
    desc: 'Smart contract releases your reward directly to your wallet upon approval.',
  },
];

const testimonials = [
  {
    name: 'Alex K.',
    role: 'Solidity Dev',
    body: 'Earned $4,200 in my first month. The escrow system means I never have to chase payments.',
    rating: 5,
  },
  {
    name: 'Priya M.',
    role: 'Protocol Eng.',
    body: 'We shipped our dashboard in two weeks using sourceguild contributors. Quality was outstanding.',
    rating: 5,
  },
  {
    name: 'Jordan W.',
    role: 'Security Auditor',
    body: 'The audit bounties are well-scoped and the payouts are instant. Best platform in the space.',
    rating: 5,
  },
];

// ── Components ──────────────────────────────────────────────
const SectionEyebrow: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <p className="t-label mb-4" style={{ color: '#7c3aed', letterSpacing: '0.1em' }}>{children}</p>
);

interface LandingProps {
  onGetStarted: () => void;
  onPostBounty?: () => void;
}

// ── Landing ─────────────────────────────────────────────────
export const Landing: React.FC<LandingProps> = ({ onGetStarted, onPostBounty }) => {
  return (
    <div className="relative overflow-x-hidden">

      {/* ════════════════════════════════════════════════════════
          SECTION 1 — HERO
          Full-viewport height so it's the only thing visible
          on first load.
          ════════════════════════════════════════════════════════ */}
      <section
        style={{
          minHeight: '100vh',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          position: 'relative',
        }}
      >
        {/* Ambient blobs — fixed to hero only */}
        <div
          style={{
            position: 'absolute', inset: 0, pointerEvents: 'none', overflow: 'hidden',
          }}
        >
          <div style={{
            position: 'absolute', top: '-20%', left: '-10%',
            width: 800, height: 800, borderRadius: '50%',
            background: 'radial-gradient(circle, rgba(124,58,237,0.1) 0%, transparent 70%)',
            filter: 'blur(60px)',
          }} />
          <div style={{
            position: 'absolute', top: '10%', right: '-15%',
            width: 700, height: 700, borderRadius: '50%',
            background: 'radial-gradient(circle, rgba(79,70,229,0.07) 0%, transparent 70%)',
            filter: 'blur(80px)',
          }} />
        </div>

        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10 py-24">
          <div className="text-center max-w-4xl mx-auto">

            <MotionDiv
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
            >
              {/* Eyebrow */}
              <div
                className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full mb-10"
                style={{ background: 'rgba(124,58,237,0.08)', border: '1px solid rgba(124,58,237,0.22)' }}
              >
                <span
                  className="w-1.5 h-1.5 rounded-full"
                  style={{ background: '#8b5cf6', boxShadow: '0 0 8px rgba(139,92,246,0.9)' }}
                />
                <span className="text-xs font-semibold text-violet-300 tracking-wide uppercase">
                  The Future of Decentralized Work
                </span>
              </div>

              {/* Headline */}
              <h1 className="font-display font-bold tracking-tight mb-7"
                style={{ fontSize: 'clamp(2.75rem, 7vw, 5rem)', lineHeight: 1.1 }}>
                <span className="text-white">Build the Future.</span>
                <br />
                <span style={{
                  background: 'linear-gradient(135deg, #a78bfa 0%, #818cf8 40%, #38bdf8 100%)',
                  WebkitBackgroundClip: 'text',
                  WebkitTextFillColor: 'transparent',
                  backgroundClip: 'text',
                }}>
                  Get Paid On-Chain.
                </span>
              </h1>

              {/* Sub-headline */}
              <p className="t-body mb-12 max-w-2xl mx-auto" style={{ fontSize: '1.125rem', lineHeight: 1.75 }}>
                Connect with top Web3 protocols, solve complex challenges, and earn crypto instantly.
                The open-source bounty marketplace for the decentralized economy.
              </p>

              {/* CTAs */}
              <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
                <button
                  onClick={onGetStarted}
                  className="group inline-flex items-center justify-center h-12 px-8 rounded-xl text-white font-semibold text-sm transition-all duration-200"
                  style={{
                    background: 'linear-gradient(135deg, #7c3aed 0%, #4f46e5 100%)',
                    border: '1px solid rgba(167,139,250,0.3)',
                    boxShadow: '0 0 24px rgba(124,58,237,0.35), 0 1px 0 rgba(255,255,255,0.1) inset',
                  }}
                  onMouseEnter={e => {
                    (e.currentTarget as HTMLElement).style.boxShadow =
                      '0 0 40px rgba(124,58,237,0.55), 0 1px 0 rgba(255,255,255,0.1) inset';
                  }}
                  onMouseLeave={e => {
                    (e.currentTarget as HTMLElement).style.boxShadow =
                      '0 0 24px rgba(124,58,237,0.35), 0 1px 0 rgba(255,255,255,0.1) inset';
                  }}
                >
                  <ArrowRight className="w-4 h-4 mr-2 group-hover:translate-x-1 transition-transform" />
                  Find Bounties
                </button>

                <button
                  onClick={onPostBounty}
                  className="inline-flex items-center justify-center h-12 px-8 rounded-xl font-semibold text-sm transition-all duration-200"
                  style={{
                    border: '1px solid rgba(255,255,255,0.12)',
                    background: 'rgba(255,255,255,0.04)',
                    color: '#b8b8cc',
                  }}
                  onMouseEnter={e => {
                    (e.currentTarget as HTMLElement).style.color = '#f0f0f8';
                    (e.currentTarget as HTMLElement).style.background = 'rgba(255,255,255,0.07)';
                    (e.currentTarget as HTMLElement).style.borderColor = 'rgba(255,255,255,0.2)';
                  }}
                  onMouseLeave={e => {
                    (e.currentTarget as HTMLElement).style.color = '#b8b8cc';
                    (e.currentTarget as HTMLElement).style.background = 'rgba(255,255,255,0.04)';
                    (e.currentTarget as HTMLElement).style.borderColor = 'rgba(255,255,255,0.12)';
                  }}
                >
                  Post a Bounty
                </button>
              </div>
            </MotionDiv>

            {/* Stats row — appears 0.6s after hero text */}
            <MotionDiv
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.7, duration: 0.7 }}
              className="grid grid-cols-2 md:grid-cols-4 gap-8 mt-20 pt-12"
              style={{ borderTop: '1px solid rgba(255,255,255,0.08)' }}
            >
              {stats.map((stat, i) => (
                <div key={i} className="text-center">
                  <div className="font-display font-bold text-white mb-1"
                    style={{ fontSize: 'clamp(1.5rem, 3vw, 2rem)', letterSpacing: '-0.03em' }}>
                    {stat.value}
                  </div>
                  <div className="t-label">{stat.label}</div>
                </div>
              ))}
            </MotionDiv>
          </div>
        </div>

        {/* Scroll hint */}
        <MotionDiv
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 1.2, duration: 0.5 }}
          className="absolute bottom-8 left-1/2 -translate-x-1/2 flex flex-col items-center gap-2"
        >
          <span className="t-meta" style={{ color: '#606078' }}>Scroll to explore</span>
          <MotionDiv
            animate={{ y: [0, 6, 0] }}
            transition={{ repeat: Infinity, duration: 1.4, ease: 'easeInOut' }}
            className="w-px h-8"
            style={{ background: 'linear-gradient(to bottom, rgba(124,58,237,0.5), transparent)' }}
          />
        </MotionDiv>
      </section>

      {/* ════════════════════════════════════════════════════════
          SECTION 2 — FEATURES
          Gets its own full-height breathing room with visible
          top/bottom padding so it stands apart from hero.
          ════════════════════════════════════════════════════════ */}
      <MotionSection
        variants={stagger}
        initial="hidden"
        whileInView="show"
        viewport={{ once: true, amount: 0.2 }}
        style={{
          paddingTop: '8rem',
          paddingBottom: '8rem',
          borderTop: '1px solid rgba(255,255,255,0.06)',
          background: 'linear-gradient(180deg, rgba(14,14,20,0.6) 0%, rgba(6,6,10,0) 100%)',
        }}
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">

          {/* Section label + heading */}
          <MotionDiv variants={fadeUp} className="text-center mb-16">
            <SectionEyebrow>Platform Advantages</SectionEyebrow>
            <h2 className="font-display font-bold text-white"
              style={{ fontSize: 'clamp(1.75rem, 3.5vw, 2.5rem)', letterSpacing: '-0.025em' }}>
              Why builders choose sourceguild
            </h2>
            <p className="t-body mt-4 max-w-xl mx-auto">
              Everything you need to ship fast, earn reliably, and grow your on-chain reputation.
            </p>
          </MotionDiv>

          {/* Feature cards */}
          <div className="grid md:grid-cols-3 gap-6">
            {features.map((f, i) => (
              <MotionDiv
                key={i}
                variants={fadeUpChild}
                whileHover={{ y: -6 }}
                transition={{ duration: 0.25 }}
                className="relative rounded-2xl overflow-hidden"
                style={{
                  padding: '2rem',
                  background: '#0e0e14',
                  border: '1px solid rgba(255,255,255,0.07)',
                  boxShadow: '0 1px 0 rgba(255,255,255,0.04) inset',
                  cursor: 'default',
                  transition: 'border-color 0.2s',
                }}
                onMouseEnter={(e: any) => {
                  e.currentTarget.style.borderColor = f.border;
                }}
                onMouseLeave={(e: any) => {
                  e.currentTarget.style.borderColor = 'rgba(255,255,255,0.07)';
                }}
              >
                {/* Top gradient line */}
                <div
                  className="absolute inset-x-0 top-0 h-px"
                  style={{ background: `linear-gradient(90deg, transparent, ${f.color}60, transparent)` }}
                />

                {/* Icon */}
                <div
                  className="w-11 h-11 rounded-xl flex items-center justify-center mb-6"
                  style={{ background: f.bg, border: `1px solid ${f.border}`, color: f.color }}
                >
                  {f.icon}
                </div>

                <h3 className="t-card-title mb-3">{f.title}</h3>
                <p className="t-body-sm" style={{ lineHeight: 1.75 }}>{f.desc}</p>
              </MotionDiv>
            ))}
          </div>
        </div>
      </MotionSection>

      {/* ════════════════════════════════════════════════════════
          SECTION 3 — HOW IT WORKS
          Step-by-step flow, each card reveals on scroll.
          ════════════════════════════════════════════════════════ */}
      <MotionSection
        variants={stagger}
        initial="hidden"
        whileInView="show"
        viewport={{ once: true, amount: 0.2 }}
        style={{ paddingTop: '8rem', paddingBottom: '8rem' }}
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">

          <MotionDiv variants={fadeUp} className="text-center mb-16">
            <SectionEyebrow>Simple Process</SectionEyebrow>
            <h2 className="font-display font-bold text-white"
              style={{ fontSize: 'clamp(1.75rem, 3.5vw, 2.5rem)', letterSpacing: '-0.025em' }}>
              Up and earning in 4 steps
            </h2>
          </MotionDiv>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {howItWorks.map((step, i) => (
              <MotionDiv
                key={i}
                variants={fadeUpChild}
                className="relative rounded-2xl"
                style={{
                  padding: '1.75rem',
                  background: '#0e0e14',
                  border: '1px solid rgba(255,255,255,0.07)',
                }}
              >
                {/* Step number */}
                <div
                  className="font-display font-bold mb-5"
                  style={{
                    fontSize: '2.5rem',
                    lineHeight: 1,
                    letterSpacing: '-0.04em',
                    background: 'linear-gradient(135deg, rgba(167,139,250,0.3), rgba(167,139,250,0.06))',
                    WebkitBackgroundClip: 'text',
                    WebkitTextFillColor: 'transparent',
                    backgroundClip: 'text',
                  }}
                >
                  {step.step}
                </div>
                <h3 className="t-card-title mb-2">{step.title}</h3>
                <p className="t-body-sm" style={{ lineHeight: 1.75 }}>{step.desc}</p>

                {/* Connector arrow for non-last items (desktop only) */}
                {i < howItWorks.length - 1 && (
                  <div
                    className="hidden lg:block absolute top-1/2 -right-3 -translate-y-1/2 text-slate-700 z-10"
                    style={{ fontSize: '1.25rem' }}
                  >
                    →
                  </div>
                )}
              </MotionDiv>
            ))}
          </div>
        </div>
      </MotionSection>

      {/* ════════════════════════════════════════════════════════
          SECTION 4 — TESTIMONIALS
          ════════════════════════════════════════════════════════ */}
      <MotionSection
        variants={stagger}
        initial="hidden"
        whileInView="show"
        viewport={{ once: true, amount: 0.2 }}
        style={{
          paddingTop: '8rem',
          paddingBottom: '8rem',
          borderTop: '1px solid rgba(255,255,255,0.06)',
          background: 'linear-gradient(180deg, rgba(14,14,20,0.5) 0%, rgba(6,6,10,0) 100%)',
        }}
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">

          <MotionDiv variants={fadeUp} className="text-center mb-16">
            <SectionEyebrow>Community</SectionEyebrow>
            <h2 className="font-display font-bold text-white"
              style={{ fontSize: 'clamp(1.75rem, 3.5vw, 2.5rem)', letterSpacing: '-0.025em' }}>
              Trusted by builders worldwide
            </h2>
          </MotionDiv>

          <div className="grid md:grid-cols-3 gap-6">
            {testimonials.map((t, i) => (
              <MotionDiv
                key={i}
                variants={fadeUpChild}
                className="rounded-2xl"
                style={{
                  padding: '2rem',
                  background: '#0e0e14',
                  border: '1px solid rgba(255,255,255,0.07)',
                }}
              >
                {/* Stars */}
                <div className="flex gap-1 mb-5">
                  {Array.from({ length: t.rating }).map((_, j) => (
                    <Star key={j} className="w-4 h-4 fill-current" style={{ color: '#f59e0b' }} />
                  ))}
                </div>

                <p className="t-body mb-6" style={{ lineHeight: 1.75 }}>"{t.body}"</p>

                <div className="flex items-center gap-3">
                  <div
                    className="w-9 h-9 rounded-full flex items-center justify-center text-sm font-bold"
                    style={{
                      background: 'linear-gradient(135deg, rgba(124,58,237,0.3), rgba(79,70,229,0.2))',
                      color: '#a78bfa',
                      border: '1px solid rgba(124,58,237,0.2)',
                    }}
                  >
                    {t.name.charAt(0)}
                  </div>
                  <div>
                    <p className="t-body-sm font-semibold" style={{ color: '#f0f0f8' }}>{t.name}</p>
                    <p className="t-meta">{t.role}</p>
                  </div>
                </div>
              </MotionDiv>
            ))}
          </div>
        </div>
      </MotionSection>

      {/* ════════════════════════════════════════════════════════
          SECTION 5 — CTA BANNER
          ════════════════════════════════════════════════════════ */}
      <MotionSection
        variants={fadeUp}
        initial="hidden"
        whileInView="show"
        viewport={{ once: true, amount: 0.3 }}
        style={{ paddingTop: '8rem', paddingBottom: '10rem' }}
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div
            className="relative rounded-3xl text-center overflow-hidden"
            style={{
              padding: 'clamp(3rem, 6vw, 6rem) 2rem',
              background: 'linear-gradient(135deg, rgba(124,58,237,0.14) 0%, rgba(79,70,229,0.08) 100%)',
              border: '1px solid rgba(124,58,237,0.22)',
            }}
          >
            {/* Radial glow inside card */}
            <div
              style={{
                position: 'absolute', inset: 0, pointerEvents: 'none',
                background: 'radial-gradient(ellipse 70% 50% at 50% 0%, rgba(124,58,237,0.18), transparent)',
              }}
            />

            <div className="relative z-10 max-w-2xl mx-auto">
              <h2 className="font-display font-bold text-white mb-5"
                style={{ fontSize: 'clamp(2rem, 4vw, 3rem)', letterSpacing: '-0.03em' }}>
                Ready to start building?
              </h2>
              <p className="t-body mb-10" style={{ fontSize: '1.0625rem' }}>
                Join thousands of developers already earning crypto for open-source contributions.
                Your next bounty is waiting.
              </p>
              <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
                <button
                  onClick={onGetStarted}
                  className="inline-flex items-center justify-center h-12 px-8 rounded-xl text-white font-semibold text-sm transition-all duration-200"
                  style={{
                    background: 'linear-gradient(135deg, #7c3aed 0%, #4f46e5 100%)',
                    border: '1px solid rgba(167,139,250,0.3)',
                    boxShadow: '0 0 24px rgba(124,58,237,0.35)',
                  }}
                >
                  Browse Bounties
                  <ArrowRight className="w-4 h-4 ml-2" />
                </button>
                <button
                  onClick={onPostBounty}
                  className="inline-flex items-center justify-center h-12 px-8 rounded-xl font-semibold text-sm transition-all"
                  style={{
                    background: 'rgba(255,255,255,0.06)',
                    border: '1px solid rgba(255,255,255,0.12)',
                    color: '#b8b8cc',
                  }}
                >
                  Post a Bounty
                </button>
              </div>
            </div>
          </div>
        </div>
      </MotionSection>

    </div>
  );
};