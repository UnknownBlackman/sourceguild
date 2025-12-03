// User types
export interface User {
  id: string;
  email: string;
  githubId: number;
  githubHandle: string;
  walletAddress?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface AuthToken {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

// Company types
export interface Company {
  id: string;
  name: string;
  websiteUrl?: string;
  description?: string;
  logo?: string;
  userId: string;
  createdAt: Date;
  updatedAt: Date;
}

// Repository types
export interface Repository {
  id: string;
  companyId: string;
  githubFullName: string;
  url: string;
  description?: string;
  stars?: number;
  language?: string;
  topics?: string[];
  createdAt: Date;
  updatedAt: Date;
}

// Bounty types
export enum BountyStatus {
  OPEN = 'open',
  CLAIMED = 'claimed',
  APPROVED = 'approved',
  COMPLETED = 'completed',
  CANCELLED = 'cancelled',
}

export enum Difficulty {
  BEGINNER = 'beginner',
  INTERMEDIATE = 'intermediate',
  ADVANCED = 'advanced',
}

export interface Bounty {
  id: string;
  repositoryId: string;
  githubIssueNumber: number;
  title: string;
  description: string;
  priceInCents: number;
  difficulty: Difficulty;
  tags: string[];
  status: BountyStatus;
  createdAt: Date;
  updatedAt: Date;
}

// Claim types
export enum ClaimStatus {
  PENDING = 'pending',
  APPROVED = 'approved',
  REJECTED = 'rejected',
  PAID = 'paid',
}

export interface Claim {
  id: string;
  bountyId: string;
  userId: string;
  status: ClaimStatus;
  submissionLink: string;
  rejectionReason?: string;
  reviewedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

// Payout types
export enum PayoutStatus {
  PENDING = 'pending',
  PROCESSING = 'processing',
  COMPLETED = 'completed',
  FAILED = 'failed',
}

export interface Payout {
  id: string;
  claimId: string;
  userId: string;
  amountInCents: number;
  stripePaymentIntentId?: string;
  status: PayoutStatus;
  errorMessage?: string;
  createdAt: Date;
  updatedAt: Date;
}

// Reputation types
export interface Reputation {
  id: string;
  userId: string;
  points: number;
  badges: RepBadge[];
  createdAt: Date;
  updatedAt: Date;
}

export enum RepBadge {
  CONTRIBUTOR = 'contributor',
  TRUSTED_CONTRIBUTOR = 'trusted_contributor',
  MAINTAINER = 'maintainer',
  TOP_CONTRIBUTOR = 'top_contributor',
}

// API Response types
export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
  message?: string;
}

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  hasMore: boolean;
}
