import api from './api';

const STATE_KEY = 'github-oauth-state';
const CLIENT_ID = import.meta.env.VITE_GITHUB_CLIENT_ID as string | undefined;

/** Where GitHub sends the user back. Add this URL to the GitHub App's callback URLs. */
export const githubCallbackUrl = () => `${window.location.origin}/?view=github-callback`;

export const isGitHubLoginConfigured = () => !!CLIENT_ID;

/** Sends the user to GitHub to authorize the SourceGuild App, which identifies their account. */
export function startGitHubLink() {
  if (!CLIENT_ID) throw new Error('GitHub login is not configured (VITE_GITHUB_CLIENT_ID)');
  const state = crypto.randomUUID();
  sessionStorage.setItem(STATE_KEY, state);
  const params = new URLSearchParams({ client_id: CLIENT_ID, redirect_uri: githubCallbackUrl(), state });
  window.location.assign(`https://github.com/login/oauth/authorize?${params}`);
}

/**
 * If the current URL is GitHub's redirect, finish linking and clean the URL.
 * Returns null when this isn't a GitHub callback.
 */
export async function completeGitHubLinkFromUrl(): Promise<{ login: string } | { error: string } | null> {
  const params = new URLSearchParams(window.location.search);
  if (params.get('view') !== 'github-callback') return null;

  const code = params.get('code');
  const state = params.get('state');
  const expected = sessionStorage.getItem(STATE_KEY);
  sessionStorage.removeItem(STATE_KEY);
  window.history.replaceState({ view: 'profile' }, '', '?view=profile');

  if (params.get('error')) return { error: params.get('error_description') || 'GitHub authorization was cancelled' };
  // The state check stops another site from linking its GitHub account to this wallet.
  if (!code || !state || state !== expected) return { error: 'GitHub link expired or was tampered with. Try again.' };

  try {
    const res = await api.github.link(code);
    return { login: res.data.githubLogin };
  } catch (e: any) {
    return { error: e?.response?.data?.message || 'Could not link GitHub account' };
  }
}
