export type BountyKind = 'CODE' | 'DOCS' | 'DESIGN' | 'CONTENT' | 'AUDIT' | 'OTHER';

export const KIND_LABEL: Record<BountyKind, string> = {
  CODE: 'Code',
  DOCS: 'Docs',
  DESIGN: 'Design',
  CONTENT: 'Content',
  AUDIT: 'Audit',
  OTHER: 'Other',
};

/** Placeholder for the "link to your work" field, by kind. */
export const DELIVERABLE_HINT: Record<BountyKind, string> = {
  CODE: 'https://github.com/org/repo/pull/123',
  DOCS: 'https://github.com/org/repo/pull/123 or a link to the published page',
  DESIGN: 'https://www.figma.com/file/…',
  CONTENT: 'https://mirror.xyz/… or a Google Doc',
  AUDIT: 'Link to your report (PDF, Gist, Notion…)',
  OTHER: 'https://…',
};

// Backend API Types
export interface Bounty {
  id: string;
  title: string;
  description: string;
  creatorId?: string;
  repositoryId: string;
  repository?: {
    id: string;
    fullName: string;
    language?: string;
    stars: number;
    url?: string;
    organization?: {
      id: string;
      name: string;
      logo?: string;
    };
  };
  amount: number;
  currency: 'USDC' | 'USDT';
  status: 'DRAFT' | 'OPEN' | 'COMPLETED' | 'CANCELLED' | 'EXPIRED';
  kind?: BountyKind;
  githubIssueNumber?: number;
  durationDays?: number;
  // review: How is this difficulty enum even used?
  difficulty?: 'EASY' | 'MEDIUM' | 'HARD' | 'Beginner' | 'Intermediate' | 'Advanced' | 'Expert';
  tags: string[];
  skills: string[];
  requirements?: string[];
  isGoodFirst: boolean;
  githubIssueId?: number;
  githubIssueUrl?: string;
  protocolUrl?: string;
  claimedBy?: string;
  claimedAt?: string;
  expiresAt?: string;
  escrowTxHash?: string;
  escrowId?: string;
  autoRelease?: boolean;
  protocol?: string;
  createdAt: string;
  updatedAt: string;
  // Optional UI-specific fields (populated by transform functions)
  rewardAmount?: string;
  rewardToken?: string;
  daysLeft?: number;
  applicants?: number;
}

export interface Submission {
  id: string;
  bountyId: string;
  userId: string;
  prUrl: string;
  deliverableUrl?: string | null;
  commitHash?: string;
  walletAddress: string;
  description: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN';
  rejectionReason?: string;
  reviewedAt?: string;
  createdAt: string;
  updatedAt: string;
  dispute?: { id: string; status: 'REQUESTED' | 'OPEN' | 'RESOLVED' | 'DISMISSED'; resolution?: string } | null;
  // review: Is this necessary?
  user?: {
    id: string;
    name?: string;
    walletAddress: string;
    avatar?: string;
  };
}

export interface User {
  id: string;
  email?: string;
  name?: string;
  githubUsername?: string;
  githubAvatar?: string;
  walletAddress?: string;
  role?: 'CONTRIBUTOR' | 'BOUNTY_CREATOR' | 'DAO_ADMIN' | 'MODERATOR' | 'ADMIN';
  githubId?: number | null;
  githubLogin?: string | null;
  createdAt: string;
}

export interface Company {
  id: string;
  name: string;
  slug: string;
  description?: string;
  logo?: string;
  website?: string;
  githubOrg?: string;
  createdAt: string;
}

export interface Repository {
  id: string;
  companyId: string;
  fullName: string;
  description?: string;
  language?: string;
  stars: number;
  url: string;
}

export interface Reputation {
  userId: string;
  points: number;
  level: number;
  badges: string[];
}

// UI Types

export interface UserState {
  isConnected: boolean;
  address: string | null;
  balance: string;
  user?: User;
}

export enum FilterType {
  ALL = 'All',
  DEV = 'Development',
  DESIGN = 'Design',
  CONTENT = 'Content',
  AUDIT = 'Audit',
}

// Helper function to map difficulty
export function mapDifficulty(difficulty?: string): 'Beginner' | 'Intermediate' | 'Advanced' | 'Expert' {
  switch (difficulty) {
    case 'EASY':
      return 'Beginner';
    case 'MEDIUM':
      return 'Intermediate';
    case 'HARD':
      return 'Advanced';
    default:
      return 'Intermediate';
  }
}

// Helper to format bounty for UI
export function formatBountyForUI(bounty: Bounty) {
  // Derive display status from bounty state
  let statusDisplay = 'Open';
  if (bounty.status === 'COMPLETED') {
    statusDisplay = 'Completed';
  } else if (bounty.status === 'CANCELLED') {
    statusDisplay = 'Cancelled';
  } else if (bounty.status === 'EXPIRED') {
    statusDisplay = 'Expired';
  }

  return {
    id: bounty.id,
    title: bounty.title,
    description: bounty.description,
    protocol: bounty.repository?.organization?.name || bounty.protocol || 'Unknown',
    protocolLogo: bounty.repository?.organization?.logo,
    rewardAmount: bounty.amount.toString(),
    rewardToken: bounty.currency,
    usdValue: bounty.amount,
    difficulty: mapDifficulty(bounty.difficulty),
    tags: bounty.tags,
    daysLeft: bounty.expiresAt 
      ? Math.max(0, Math.ceil((new Date(bounty.expiresAt).getTime() - Date.now()) / (1000 * 60 * 60 * 24)))
      : 30,
    applicants: 0,
    status: statusDisplay,
  };
}
// ───────────────────────── verified contributions ─────────────────────────

export interface Tier {
  tier: number;
  label: string;
  minLevel: number;
}

export interface PublicUser {
  id: string;
  name?: string | null;
  avatar?: string | null;
  githubLogin?: string | null;
  walletAddress: string;
  bio?: string | null;
  createdAt?: string;
}

export interface ProjectSummary {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  website: string | null;
  logo: string | null;
  githubOrg: string | null;
  tier: number;
  ecosystems: string[];
  chains: string[];
  featured: boolean;
  repos: number;
  stars: number;
  languages: string[];
  contributions: number;
  contributors: number;
}

export type ContributionKind = 'CODE' | 'DOCS' | 'TESTS';

export interface Contribution {
  id: string;
  prNumber: number;
  prUrl: string;
  title: string;
  mergedAt: string;
  additions?: number;
  deletions?: number;
  kind: ContributionKind;
  xp: number;
  leafHash?: string | null;
  proofBatchId?: string | null;
  bountyId?: string | null;
  repository: {
    id?: string;
    fullName: string;
    url?: string;
    organization?: { id: string; name: string; slug: string; logo: string | null };
  };
  user?: Pick<PublicUser, 'id' | 'name' | 'githubLogin' | 'avatar'>;
}

export interface ProjectDetailData extends Omit<ProjectSummary, 'repos' | 'stars' | 'languages'> {
  repositories: {
    id: string;
    name: string;
    fullName: string;
    url: string;
    description: string | null;
    language: string | null;
    stars: number;
    forks: number;
  }[];
  contributions: number;
  openBounties: number;
  topContributors: { user: Pick<PublicUser, 'id' | 'name' | 'githubLogin' | 'avatar'>; xp: number; contributions: number }[];
  recentContributions: Contribution[];
}

export interface LeaderboardRow {
  rank: number;
  user: PublicUser;
  xp: number;
  contributions: number;
  projects: number;
  level: number;
  tier: Tier;
}

export interface PassportData {
  user: PublicUser;
  xp: number;
  level: number;
  tier: Tier;
  levelFloor: number;
  nextLevelAt: number | null;
  rank: number | null;
  contributions: number;
  projectsCount: number;
  completedBounties: number;
  badges: string[];
  projects: { id: string; slug: string; name: string; logo: string | null; xp: number; contributions: number }[];
  activity: { date: string; count: number }[];
  pass: import('./services/guildPass').PassInfo | null;
}

export interface PlatformOverview {
  projects: number;
  repos: number;
  verifiedContributions: number;
  contributors: number;
  xpAwarded: number;
  openBounties: number;
  openBountyValue: number;
}
