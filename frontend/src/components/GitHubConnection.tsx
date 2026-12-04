import React, { useEffect, useState } from 'react';
import { Github, Check } from 'lucide-react';
import { Button } from './UIComponents';
import { useWallet } from '../contexts/WalletContext';
import api from '../services/api';
import { isGitHubLoginConfigured, startGitHubLink } from '../services/github';

export const GITHUB_LINK_RESULT_KEY = 'github-link-result';

/** Link/unlink the GitHub account used to verify PR authorship for auto-paid bounties. */
export const GitHubConnection: React.FC = () => {
  const { user } = useWallet();
  const login = user.user?.githubLogin;
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  // Result of a GitHub redirect handled in App before the page reloaded.
  useEffect(() => {
    const raw = sessionStorage.getItem(GITHUB_LINK_RESULT_KEY);
    if (!raw) return;
    sessionStorage.removeItem(GITHUB_LINK_RESULT_KEY);
    const result = JSON.parse(raw);
    setMessage(result.error ? { ok: false, text: result.error } : { ok: true, text: `Linked @${result.login}` });
  }, []);

  const unlink = async () => {
    if (!window.confirm(`Unlink @${login}? Bounties on GitHub-connected repos will not accept your submissions until you link again.`)) return;
    setBusy(true);
    try {
      await api.github.unlink();
      window.location.reload();
    } catch (e: any) {
      setMessage({ ok: false, text: e?.response?.data?.message || 'Could not unlink' });
      setBusy(false);
    }
  };

  return (
    <div className="panel mt-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h2 className="t-section-title flex items-center gap-2">
            <Github className="w-5 h-5" /> GitHub
          </h2>
          <p className="t-body-sm mt-1 max-w-md">
            {login
              ? <>Connected as <span style={{ color: 'var(--ink-1)' }}>@{login}</span>. When a maintainer merges your PR on a connected repo, your payout is queued automatically.</>
              : 'Link your GitHub account so merged pull requests can be verified as yours and paid automatically.'}
          </p>
        </div>
        {login ? (
          <Button size="sm" variant="outline" isLoading={busy} onClick={unlink}>Unlink</Button>
        ) : (
          <Button
            size="sm"
            icon={<Github className="w-4 h-4" />}
            disabled={!isGitHubLoginConfigured()}
            onClick={() => startGitHubLink()}
          >
            Connect GitHub
          </Button>
        )}
      </div>
      {message && (
        <p className="t-meta mt-3 flex items-center gap-1.5" style={{ color: message.ok ? 'var(--ok)' : 'var(--danger)' }}>
          {message.ok && <Check className="w-3.5 h-3.5" />} {message.text}
        </p>
      )}
      {!isGitHubLoginConfigured() && !login && (
        <p className="t-meta mt-3">GitHub login isn't configured on this deployment (VITE_GITHUB_CLIENT_ID).</p>
      )}
    </div>
  );
};
