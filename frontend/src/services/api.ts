import axios, { AxiosInstance } from 'axios';

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:3001/api';

class ApiClient {
  private client: AxiosInstance;

  constructor() {
    this.client = axios.create({
      baseURL: API_BASE,
      headers: { 'Content-Type': 'application/json' },
    });

    // Add auth token to requests
    this.client.interceptors.request.use((config) => {
      const token = localStorage.getItem('auth_token');
      if (token && token !== 'undefined') {
        config.headers.Authorization = `Bearer ${token}`;
      }
      return config;
    });
  }

  // Auth endpoints
  auth = {
    requestNonce: (address: string) =>
      this.client.get('/auth/nonce', { params: { address } }),
    
    verifyGithub: (code: string) =>
      this.client.post('/auth/github/callback', { code }),
    
    verifyWallet: (address: string, signature: string, message: string) =>
      this.client.post('/auth/wallet/verify', { address, signature, message }),
    
    linkWallet: (address: string, signature: string, message: string) =>
      this.client.post('/auth/wallet/link', { address, signature, message }),
    
    getProfile: () => this.client.get('/auth/profile'),
  };

  // Bounties endpoints
  bounties = {
    getAll: (params?: {
      tags?: string[];
      skills?: string[];
      difficulty?: string;
      isGoodFirst?: boolean;
      status?: string;
      page?: number;
      limit?: number;
    }) => this.client.get('/bounties', { params }),
    
    getById: (id: string) => this.client.get(`/bounties/${id}`),
    
    create: (data: {
      repositoryId: string;
      title: string;
      description: string;
      amount: number;
      currency: string;
      tags?: string[];
      skills?: string[];
      requirements?: string[];
      difficulty?: string;
      kind?: string;
      githubIssueNumber?: number;
      protocolUrl?: string;
      duration?: number;
    }) => this.client.post('/bounties', data),
    // review: I think this claim/unclaim should be removed since we don't use claim flow
    claim: (id: string) => this.client.post(`/bounties/${id}/claim`),
    
    unclaim: (id: string) => this.client.delete(`/bounties/${id}/claim`),
    
    update: (id: string, data: any) => this.client.put(`/bounties/${id}`, data),
    
    importIssues: (repositoryId: string) =>
      this.client.post('/bounties/import-issues', { repositoryId }),
    
    updateEscrow: (id: string, escrowTxHash: string) =>
      this.client.patch(`/bounties/${id}/escrow`, { escrowTxHash }),
    
    extendBounty: (id: string, additionalDays: number) =>
      this.client.patch(`/bounties/${id}/extend`, { additionalDays }),
    
    delete: (id: string) => this.client.delete(`/bounties/${id}`),
  };

  // Submissions endpoints
  submissions = {
    create: (data: {
      bountyId: string;
      prUrl?: string;
      deliverableUrl?: string;
      commitHash?: string;
      description: string;
    }) => this.client.post('/submissions', data),
    
    getForBounty: (bountyId: string) =>
      this.client.get('/submissions', { params: { bountyId } }),
    
    getById: (id: string) => this.client.get(`/submissions/${id}`),
    
    approve: (id: string, releaseTxHash?: string) =>
      this.client.post(`/submissions/${id}/approve`, { releaseTxHash }),
    
    reject: (id: string, reason: string) =>
      this.client.post(`/submissions/${id}/reject`, { reason }),
    
    withdraw: (id: string) => this.client.post(`/submissions/${id}/withdraw`),
  };

  // GitHub endpoints
  github = {
    link: (code: string) => this.client.post('/github/link', { code }),

    unlink: () => this.client.delete('/github/link'),

    repositories: () => this.client.get('/github/repositories'),

    issues: (repositoryId: string) => this.client.get(`/github/repositories/${repositoryId}/issues`),
  };

  // Disputes endpoints
  disputes = {
    create: (submissionId: string, reason: string) =>
      this.client.post('/disputes', { submissionId, reason }),

    mine: () => this.client.get('/disputes/mine'),

    adminQueue: (status?: 'REQUESTED' | 'OPEN' | 'RESOLVED' | 'DISMISSED') =>
      this.client.get('/disputes', { params: status ? { status } : {} }),

    dismiss: (id: string, resolution: string) =>
      this.client.patch(`/disputes/${id}/dismiss`, { resolution }),
  };

  // Companies endpoints
  companies = {
    getAll: (page = 1, limit = 20) =>
      this.client.get('/companies', { params: { page, limit } }),
    
    getById: (id: string) => this.client.get(`/companies/${id}`),
    
    create: (data: { name: string; description?: string; website?: string }) =>
      this.client.post('/companies', data),
    
    importRepositories: (id: string, githubOrg: string) =>
      this.client.post(`/companies/${id}/repositories/import`, { githubOrg }),
  };

  // Listed projects (public)
  projects = {
    list: (params?: { search?: string; ecosystem?: string; page?: number; limit?: number }) =>
      this.client.get('/projects', { params }),
    ecosystems: () => this.client.get('/projects/ecosystems'),
    get: (slug: string) => this.client.get(`/projects/${encodeURIComponent(slug)}`),
  };

  // Verified contributions
  contributions = {
    forUser: (userId: string, page = 1, limit = 30) =>
      this.client.get(`/contributions/user/${userId}`, { params: { page, limit } }),
    recent: (limit = 12) => this.client.get('/contributions/recent', { params: { limit } }),
    onboarding: () => this.client.get('/contributions/me/onboarding'),
  };

  proofs = {
    contribution: (id: string) => this.client.get(`/proofs/contribution/${id}`),
  };

  leaderboard = {
    get: (params: { window?: 'all' | '30d'; project?: string; ecosystem?: string; page?: number; limit?: number }) =>
      this.client.get('/leaderboard', { params }),
    rank: (userId: string, params: { window?: 'all' | '30d'; project?: string; ecosystem?: string }) =>
      this.client.get(`/leaderboard/rank/${userId}`, { params }),
  };

  /** Public contributor records, by GitHub login or wallet address. */
  passport = {
    get: (handle: string) => this.client.get(`/passport/${encodeURIComponent(handle)}`),
    badgeUrl: (handle: string) => `${API_BASE}/badge/${encodeURIComponent(handle)}.svg`,
    cardUrl: (handle: string) => `${API_BASE}/passport/${encodeURIComponent(handle)}/card.png`,
    /** Link with a preview card for social sites; redirects to the profile. */
    shareUrl: (handle: string) => `${API_BASE}/share/u/${encodeURIComponent(handle)}`,
    voucher: () => this.client.post('/passport/me/voucher'),
    minted: (txHash: string) => this.client.post('/passport/me/minted', { txHash }),
  };

  pass = {
    config: () => this.client.get('/pass/config'),
    sponsors: () => this.client.get('/sponsors'),
  };

  // Admin: projects, contributions, settings, XP
  admin = {
    projects: {
      list: (params: { listed?: boolean; search?: string; page?: number; limit?: number }) =>
        this.client.get('/admin/projects', { params }),
      get: (id: string) => this.client.get(`/admin/projects/${id}`),
      import: (data: { target: string; tier?: number; ecosystems?: string[]; chains?: string[]; listed?: boolean }) =>
        this.client.post('/admin/projects', data),
      bulk: (data: { lines: string[]; tier?: number; ecosystems?: string[]; chains?: string[] }) =>
        this.client.post('/admin/projects/bulk', data),
      update: (
        id: string,
        data: Partial<{
          listed: boolean;
          featured: boolean;
          soloMaintainer: boolean;
          tier: number;
          ecosystems: string[];
          chains: string[];
          name: string;
          description: string;
          website: string;
        }>,
      ) => this.client.patch(`/admin/projects/${id}`, data),
      setRepoTracked: (id: string, repoId: string, tracked: boolean) =>
        this.client.patch(`/admin/projects/${id}/repos/${repoId}`, { tracked }),
      refresh: (id: string) => this.client.post(`/admin/projects/${id}/refresh`),
      resync: (id: string) => this.client.post(`/admin/projects/${id}/resync`),
    },
    contributions: {
      list: (params: { search?: string; status?: 'VALID' | 'VOIDED'; page?: number; limit?: number }) =>
        this.client.get('/admin/contributions', { params }),
      void: (id: string, reason: string) => this.client.post(`/admin/contributions/${id}/void`, { reason }),
      restore: (id: string) => this.client.post(`/admin/contributions/${id}/restore`),
    },
    settings: {
      list: () => this.client.get('/admin/settings'),
      set: (key: string, value: number) => this.client.put(`/admin/settings/${encodeURIComponent(key)}`, { value }),
      reset: (key: string) => this.client.delete(`/admin/settings/${encodeURIComponent(key)}`),
    },
    pass: {
      overview: () => this.client.get('/admin/pass'),
      syncNow: () => this.client.post('/admin/pass/sync-now'),
    },
    proofs: {
      overview: () => this.client.get('/admin/proofs'),
      anchorNow: () => this.client.post('/admin/proofs/anchor-now'),
      retry: (id: string) => this.client.post(`/admin/proofs/${id}/retry`),
    },
    users: {
      search: (search?: string, page = 1) => this.client.get('/admin/users', { params: { search, page } }),
      recheck: (id: string) => this.client.post(`/admin/users/${id}/recheck`),
      voidAll: (id: string, reason: string) => this.client.post(`/admin/users/${id}/void-contributions`, { reason }),
    },
    xp: {
      adjust: (userId: string, amount: number, note: string) => this.client.post('/xp/adjust', { userId, amount, note }),
    },
  };

  // Repositories endpoints
  repositories = {
    getAll: (params?: {
      search?: string;
      language?: string;
      page?: number;
      limit?: number;
    }) => this.client.get('/repositories', { params }),
  };

  // Reputation endpoints
  reputation = {
    get: (userId: string) => this.client.get(`/reputation/${userId}`),
    
    leaderboard: () => this.client.get('/reputation/leaderboard'),
    
    badges: () => this.client.get('/reputation/badges'),
  };

  // Payments endpoints
  payments = {
    history: (userId?: string, page = 1, limit = 20) =>
      this.client.get('/payments/history', { params: { userId, page, limit } }),
    
    receipt: (paymentId: string) => this.client.get(`/payments/${paymentId}/receipt`),
  };

  // Stats endpoints (for Dashboard)
  stats = {
    overview: () => this.client.get('/stats/overview'),

    getDashboard: () => this.client.get('/stats/dashboard'),
    
    getEarningsHistory: (months = 7) => 
      this.client.get('/stats/earnings-history', { params: { months } }),
    
    getActiveBounties: () => this.client.get('/stats/active-bounties'),
  };

  // Users endpoints
  users = {
    getMe: () => this.client.get('/users/me'),
    
    updateProfile: (data: any) => {
      const isFormData = data instanceof FormData;
      return this.client.patch('/users/me', data, {
        headers: isFormData ? { 'Content-Type': 'multipart/form-data' } : undefined,
      });
    },
  };

  // Notifications endpoints
  notifications = {
    getAll: (page = 1, limit = 20) =>
      this.client.get('/notifications', { params: { page, limit } }),
    
    getUnreadCount: () => this.client.get('/notifications/unread-count'),
    
    markAsRead: (id: string) => this.client.patch(`/notifications/${id}/read`),
    
    markAllAsRead: () => this.client.patch('/notifications/read-all'),
  };
}

export default new ApiClient();
