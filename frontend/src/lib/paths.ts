/** Every app URL in one place. Paths are shareable deep links. */
export const paths = {
  home: '/',
  projects: '/projects',
  project: (slug: string) => `/projects/${encodeURIComponent(slug)}`,
  leaderboard: '/leaderboard',
  /** Public contributor profile, by GitHub login or wallet address. */
  user: (handle: string) => `/u/${encodeURIComponent(handle)}`,
  welcome: '/welcome',
  bounties: '/bounties',
  newBounty: '/bounties/new',
  bounty: (id: string) => `/bounties/${encodeURIComponent(id)}`,
  dashboard: '/dashboard',
  settings: '/settings',
  faq: '/faq',
  sponsor: '/sponsor',
  adminProjects: '/admin/projects',
  adminDisputes: '/admin/disputes',
};

/** Public handle for a user: GitHub login when linked, otherwise the wallet address. */
export const handleOf = (u: { githubLogin?: string | null; walletAddress?: string | null } | null | undefined) =>
  u?.githubLogin || u?.walletAddress || '';

/** Old `?view=` URLs (and `?bounty=<id>` links posted by the GitHub bot) → new paths. */
export function legacyRedirect(search: string): string | null {
  const params = new URLSearchParams(search);
  const bounty = params.get('bounty');
  if (bounty) return paths.bounty(bounty);
  const view = params.get('view');
  if (!view || view === 'github-callback') return null;
  const map: Record<string, string> = {
    landing: paths.home,
    marketplace: paths.bounties,
    detail: paths.bounties,
    'post-bounty': paths.newBounty,
    dashboard: paths.dashboard,
    profile: paths.settings,
    faq: paths.faq,
    admin: paths.adminDisputes,
    'admin-projects': paths.adminProjects,
  };
  return map[view] ?? paths.home;
}
