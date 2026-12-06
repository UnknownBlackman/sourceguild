import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid
} from 'recharts';
import { Card, Button, Badge, Skeleton } from '../components/UIComponents';
import { Wallet, CheckCircle2, Clock, Star, Loader2, Edit2, User, AlertCircle } from 'lucide-react';
import { useWallet } from '../contexts/WalletContext';
import api from '../services/api';

const MotionDiv = motion.div as any;

const fadeUp = {
  hidden: { opacity: 0, y: 20 },
  show: { opacity: 1, y: 0, transition: { duration: 0.5, ease: [0.16, 1, 0.3, 1] } },
};

const stagger = {
  hidden: {},
  show: { transition: { staggerChildren: 0.1 } },
};

interface DashboardData {
  totalEarned: string;
  activeBounties: number;
  reputationScore: number;
  reputationLevel: number;
  completedBounties: number;
  inReviewCount: number;
}

interface EarningsData {
  name: string;
  value: number;
}

interface ActiveBounty {
  id: string;
  title: string;
  amount: string;
  status: string;
  expiresAt?: string;
  repository?: {
    organization?: { name: string };
  };
}

interface DashboardProps {
  onChangeViewToProfile?: () => void;
}

// ── Shared gate screen ─────────────────────────────────────
const GateScreen: React.FC<{
  icon: React.ReactNode;
  title: string;
  body: string;
  action: React.ReactNode;
}> = ({ icon, title, body, action }) => (
  <div className="flex flex-col items-center justify-center min-h-[60vh] text-center px-4">
    <div
      className="w-16 h-16 rounded-2xl flex items-center justify-center mb-6"
      style={{ background: 'rgb(var(--accent-rgb) / 0.08)', border: '1px solid rgb(var(--accent-rgb) / 0.18)' }}
    >
      {icon}
    </div>
    <h2 className="t-page-title mb-3">{title}</h2>
    <p className="t-body max-w-sm mb-8">{body}</p>
    {action}
  </div>
);

// ── Stat card ──────────────────────────────────────────────
const StatCard: React.FC<{
  icon: React.ReactNode;
  iconColor: string;
  iconBg: string;
  label: string;
  value: string | number;
  sub: string;
  subColor?: string;
}> = ({ icon, iconColor, iconBg, label, value, sub, subColor }) => (
  <div className="panel">
    <div className="flex items-center gap-3 mb-4">
      <div
        className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0"
        style={{ background: iconBg, color: iconColor }}
      >
        {icon}
      </div>
      <span className="t-label">{label}</span>
    </div>
    <div className="t-stat mb-1">{value}</div>
    <div className="t-meta" style={subColor ? { color: subColor } : {}}>{sub}</div>
  </div>
);

// ─────────────────────────────────────────────────────────
export const Dashboard: React.FC<DashboardProps> = ({ onChangeViewToProfile }) => {
  const { user, connectWallet, isConnecting, isAuthenticated, authenticate } = useWallet();
  const [dashboardData, setDashboardData] = useState<DashboardData | null>(null);
  const [earningsHistory, setEarningsHistory] = useState<EarningsData[]>([]);
  const [activeBounties, setActiveBounties] = useState<ActiveBounty[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [profile, setProfile] = useState<any>(null);

  useEffect(() => {
    const fetchDashboardData = async () => {
      if (!user.isConnected || !isAuthenticated) {
        setIsLoading(false);
        return;
      }
      try {
        setIsLoading(true);
        setError(null);
        const [dashboardRes, earningsRes, bountiesRes, profileRes] = await Promise.all([
          api.stats.getDashboard(),
          api.stats.getEarningsHistory(),
          api.stats.getActiveBounties(),
          api.users.getMe(),
        ]);
        setDashboardData(dashboardRes.data);
        setEarningsHistory(earningsRes.data);
        setActiveBounties(bountiesRes.data);
        setProfile(profileRes.data);
      } catch (err: any) {
        console.error('Failed to fetch dashboard data:', err);
        setError('Failed to load dashboard data. Please try again.');
      } finally {
        setIsLoading(false);
      }
    };
    fetchDashboardData();
  }, [user.isConnected, isAuthenticated]);

  const getDaysLeft = (bounty: ActiveBounty) => {
    if (bounty.expiresAt) {
      const days = Math.ceil((new Date(bounty.expiresAt).getTime() - Date.now()) / 86400000);
      return days > 0 ? days : 0;
    }
    return 7;
  };

  // ── Gate states ────────────────────────────
  if (!user.isConnected) {
    return (
      <GateScreen
        icon={<Wallet className="w-7 h-7 text-violet-400" />}
        title="Connect Your Wallet"
        body="Connect your wallet to view your active bounties, earnings history, and reputation score."
        action={
          <Button variant="primary" onClick={connectWallet} isLoading={isConnecting}>
            Connect Wallet
          </Button>
        }
      />
    );
  }

  if (!isAuthenticated) {
    return (
      <GateScreen
        icon={<Wallet className="w-7 h-7 text-violet-400" />}
        title="Sign to Continue"
        body="Sign a message with your wallet to authenticate and unlock your personalized dashboard."
        action={<Button variant="primary" onClick={authenticate}>Sign Message</Button>}
      />
    );
  }

  if (isLoading) {
    return (
      <div className="page-wrapper">
        {/* skeleton header */}
        <div className="page-header">
          <Skeleton className="h-8 w-40 mb-2" />
          <Skeleton className="h-4 w-56" />
        </div>
        {/* skeleton profile */}
        <div className="panel mb-6 flex items-center gap-4">
          <Skeleton className="w-16 h-16 rounded-full" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-5 w-36" />
            <Skeleton className="h-3.5 w-64" />
          </div>
        </div>
        {/* skeleton stats */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5 mb-6">
          {[0, 1, 2].map((i) => (
            <div key={i} className="panel space-y-3">
              <Skeleton className="h-9 w-9 rounded-xl" />
              <Skeleton className="h-8 w-24" />
              <Skeleton className="h-3.5 w-32" />
            </div>
          ))}
        </div>
        <div className="flex items-center justify-center py-16 gap-3">
          <Loader2 className="w-5 h-5 text-violet-400 animate-spin" />
          <span className="t-body-sm">Loading dashboard…</span>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <GateScreen
        icon={<AlertCircle className="w-7 h-7 text-red-400" />}
        title="Error Loading Dashboard"
        body={error}
        action={
          <Button variant="primary" onClick={() => window.location.reload()}>Retry</Button>
        }
      />
    );
  }

  const totalEarned = dashboardData?.totalEarned ? parseFloat(dashboardData.totalEarned) : 0;
  const formattedEarnings = totalEarned.toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  });

  return (
    <div className="page-wrapper" style={{ paddingTop: '4rem' }}>

      {/* ── Page Header ── */}
      <div className="page-header flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div>
          <h1 className="t-page-title">Dashboard</h1>
          <p className="t-body mt-1">
            Welcome back, <span className="text-slate-200 font-medium">{profile?.name || 'contributor'}</span>.
          </p>
        </div>
      </div>

      {/* ── Profile Card ── */}
      {profile && (
        <MotionDiv
          initial="hidden"
          whileInView="show"
          viewport={{ once: true, amount: 0.3 }}
          variants={fadeUp}
          className="panel"
          style={{ marginBottom: '2.5rem' }}
        >
          <div className="flex items-center gap-4">
            {/* Avatar */}
            <div
              className="w-14 h-14 rounded-2xl overflow-hidden flex-shrink-0 flex items-center justify-center"
              style={{ background: 'var(--surface-3)', border: '1px solid rgb(var(--line-rgb) / 0.08)' }}
            >
              {profile.avatar ? (
                <img
                  src={profile.avatar}
                  alt={profile.name || 'Avatar'}
                  className="w-full h-full object-cover"
                  onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
                />
              ) : (
                <User className="w-7 h-7 text-slate-600" />
              )}
            </div>

            {/* Info */}
            <div className="flex-1 min-w-0">
              <p className="t-card-title truncate">
                {profile.name || `${user.address?.slice(0, 6)}…${user.address?.slice(-4)}`}
              </p>
              {profile.bio && (
                <p className="t-body-sm mt-0.5 truncate">{profile.bio}</p>
              )}
              {user.address && !profile.name && (
                <p className="t-meta mt-0.5 font-mono truncate">{user.address}</p>
              )}
            </div>

            {/* Edit button */}
            <button
              onClick={onChangeViewToProfile}
              className="flex-shrink-0 p-2 rounded-lg transition-all duration-150 text-slate-500 hover:text-white"
              style={{ border: '1px solid rgb(var(--line-rgb) / 0.08)', background: 'transparent' }}
              onMouseEnter={(e) => {
                (e.currentTarget as HTMLElement).style.borderColor = 'rgb(var(--line-rgb) / 0.16)';
                (e.currentTarget as HTMLElement).style.background = 'rgb(var(--line-rgb) / 0.04)';
              }}
              onMouseLeave={(e) => {
                (e.currentTarget as HTMLElement).style.borderColor = 'rgb(var(--line-rgb) / 0.08)';
                (e.currentTarget as HTMLElement).style.background = 'transparent';
              }}
              title="Edit profile"
            >
              <Edit2 className="w-4 h-4" />
            </button>
          </div>
        </MotionDiv>
      )}

      {/* ── Stat Cards ── */}
      <MotionDiv
        variants={stagger}
        initial="hidden"
        whileInView="show"
        viewport={{ once: true, amount: 0.2 }}
        className="grid grid-cols-1 md:grid-cols-3 gap-6"
        style={{ marginBottom: '2.5rem' }}
      >
        <MotionDiv variants={fadeUp}>
          <StatCard
            icon={<CheckCircle2 className="w-4.5 h-4.5" />}
            iconColor="var(--ok)"
            iconBg="rgb(var(--ok-rgb) / 0.1)"
            label="Total Earnings"
            value={formattedEarnings}
            sub={`${dashboardData?.completedBounties || 0} bounties completed`}
          />
        </MotionDiv>
        <MotionDiv variants={fadeUp}>
          <StatCard
            icon={<Clock className="w-4.5 h-4.5" />}
            iconColor="var(--accent)"
            iconBg="rgb(var(--accent-rgb) / 0.1)"
            label="Active Bounties"
            value={dashboardData?.activeBounties || 0}
            sub={`${dashboardData?.inReviewCount || 0} in review`}
          />
        </MotionDiv>
        <MotionDiv variants={fadeUp}>
          <StatCard
            icon={<Star className="w-4.5 h-4.5" />}
            iconColor="var(--accent-lo)"
            iconBg="rgb(var(--accent-rgb) / 0.1)"
            label="Reputation Score"
            value={dashboardData?.reputationScore || 0}
            sub={`Level ${dashboardData?.reputationLevel || 1}`}
            subColor="var(--accent)"
          />
        </MotionDiv>
      </MotionDiv>

      {/* ── Main Grid: Chart + Active Tasks ── */}
      <MotionDiv
        variants={fadeUp}
        initial="hidden"
        whileInView="show"
        viewport={{ once: true, amount: 0.1 }}
        className="grid grid-cols-1 lg:grid-cols-3 gap-6"
      >

        {/* Earnings Chart */}
        <div className="lg:col-span-2 panel">
          <div className="section-header">
            <h2 className="t-section-title">Earnings History</h2>
          </div>
          <div className="h-72">
            {earningsHistory.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={earningsHistory} barCategoryGap="35%">
                  <CartesianGrid strokeDasharray="2 4" stroke="rgb(var(--line-rgb) / 0.05)" vertical={false} />
                  <XAxis
                    dataKey="name"
                    stroke="var(--ink-4)"
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                    tick={{ fill: 'var(--ink-4)', fontFamily: 'Inter' }}
                  />
                  <YAxis
                    stroke="var(--ink-4)"
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(v) => `$${v}`}
                    tick={{ fill: 'var(--ink-4)', fontFamily: 'Inter' }}
                  />
                  <Tooltip
                    cursor={{ fill: 'rgb(var(--accent-rgb) / 0.06)', radius: 6 }}
                    contentStyle={{
                      backgroundColor: 'var(--surface-2)',
                      borderColor: 'rgb(var(--line-rgb) / 0.1)',
                      borderRadius: 10,
                      color: 'var(--ink-1)',
                      fontSize: 12,
                      boxShadow: '0 8px 32px rgb(var(--shadow-rgb) / 0.5)',
                    }}
                    formatter={(value) =>
                      value ? [`$${Number(value).toLocaleString()}`, 'Earnings'] : ['$0', 'Earnings']
                    }
                  />
                  <Bar
                    dataKey="value"
                    fill="url(#barGrad)"
                    radius={[6, 6, 0, 0]}
                    maxBarSize={36}
                  />
                  <defs>
                    <linearGradient id="barGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--accent)" />
                      <stop offset="100%" stopColor="var(--accent-lo)" />
                    </linearGradient>
                  </defs>
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex flex-col items-center justify-center h-full gap-2">
                <p className="t-body-sm text-center">No earnings data yet.</p>
                <p className="t-meta">Complete bounties to see your history here.</p>
              </div>
            )}
          </div>
        </div>

        {/* Active Tasks */}
        <div className="lg:col-span-1 panel flex flex-col">
          <div className="section-header">
            <h2 className="t-section-title">Active Tasks</h2>
            {activeBounties.length > 0 && (
              <span
                className="t-meta px-2 py-0.5 rounded-full"
                style={{ background: 'rgb(var(--accent-rgb) / 0.1)', color: 'var(--accent-hi)' }}
              >
                {activeBounties.length}
              </span>
            )}
          </div>

          <div className="flex-1 space-y-3 min-h-0">
            {activeBounties.length > 0 ? (
              activeBounties.map((bounty) => (
                <div
                  key={bounty.id}
                  className="rounded-xl p-4 cursor-pointer transition-all duration-150"
                  style={{
                    background: 'var(--surface-2)',
                    border: '1px solid rgb(var(--line-rgb) / 0.07)',
                  }}
                  onMouseEnter={(e) => {
                    (e.currentTarget as HTMLElement).style.borderColor = 'rgb(var(--line-rgb) / 0.12)';
                  }}
                  onMouseLeave={(e) => {
                    (e.currentTarget as HTMLElement).style.borderColor = 'rgb(var(--line-rgb) / 0.07)';
                  }}
                >
                  <div className="flex items-start justify-between mb-2">
                    <span className="t-label">
                      {bounty.repository?.organization?.name || 'Unknown'}
                    </span>
                    <Badge type={bounty.status === 'IN_REVIEW' ? 'blue' : 'warning'}>
                      {bounty.status === 'IN_REVIEW' ? 'In Review' : 'In Progress'}
                    </Badge>
                  </div>
                  <p className="t-body-sm text-slate-200 font-medium mb-3 leading-snug line-clamp-2">
                    {bounty.title}
                  </p>
                  <div className="flex justify-between items-center">
                    <span className="t-meta">Due in {getDaysLeft(bounty)} days</span>
                    <span className="t-mono">${bounty.amount}</span>
                  </div>
                </div>
              ))
            ) : (
              <div className="flex flex-col items-center justify-center py-10 gap-1.5">
                <p className="t-body-sm">No active bounties.</p>
                <p className="t-meta">Claim a bounty to get started!</p>
              </div>
            )}
          </div>

          <div className="mt-4 pt-4" style={{ borderTop: '1px solid rgb(var(--line-rgb) / 0.07)' }}>
            <Button variant="ghost" className="w-full text-sm">
              View All History
            </Button>
          </div>
        </div>
      </MotionDiv>
    </div>
  );
};