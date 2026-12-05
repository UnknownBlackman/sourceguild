import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FolderGit2,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Settings2,
  ShieldAlert,
  Star,
  Upload,
  GitPullRequest,
} from 'lucide-react';
import { Badge, Button, EmptyState, Skeleton } from '../components/UIComponents';
import { useWallet } from '../contexts/WalletContext';
import api from '../services/api';
import { fundSyncerCalldata } from '../services/guildPass';

// ───────────────────────── types ─────────────────────────

interface ProjectRow {
  id: string;
  name: string;
  slug: string;
  logo: string | null;
  description: string | null;
  githubOrg: string | null;
  listed: boolean;
  featured: boolean;
  soloMaintainer: boolean;
  tier: number;
  ecosystems: string[];
  chains: string[];
  repos: number;
  trackedRepos: number;
  stars: number;
  appConnected: boolean;
  pendingChecks: number;
  lastSyncedAt: string | null;
  syncErrors: number;
  contributions: number;
}

interface RepoRow {
  id: string;
  name: string;
  fullName: string;
  url: string;
  language: string | null;
  stars: number;
  tracked: boolean;
  isActive: boolean;
  installationId: number | null;
  listedCheckAt: string | null;
  syncCursor: string | null;
  lastSyncError: string | null;
  contributions: number;
}

interface ContributionRow {
  id: string;
  prUrl: string;
  title: string;
  mergedAt: string;
  kind: string;
  xp: number;
  status: 'VALID' | 'VOIDED';
  source: string;
  voidReason: string | null;
  repository: { fullName: string };
  user: { id: string; githubLogin: string | null; walletAddress: string };
}

interface SettingRow {
  key: string;
  description: string;
  value: number;
  default: number;
  min: number;
  max: number;
  isDefault: boolean;
  updatedAt: string | null;
}

type Tab = 'listed' | 'queue' | 'contributions' | 'users' | 'proofs' | 'pass' | 'settings';

const TABS: { id: Tab; label: string }[] = [
  { id: 'listed', label: 'Listed' },
  { id: 'queue', label: 'Import queue' },
  { id: 'contributions', label: 'Contributions' },
  { id: 'users', label: 'Users' },
  { id: 'proofs', label: 'Proofs' },
  { id: 'pass', label: 'Guild Pass' },
  { id: 'settings', label: 'Settings' },
];

const TIERS = [
  { value: 1, label: 'Tier 1 · 1.5× XP' },
  { value: 2, label: 'Tier 2 · 1× XP' },
  { value: 3, label: 'Tier 3 · 0.7× XP' },
];

const inputCls = 'input-base text-sm';

const ProjectLogo: React.FC<{ name: string; logo: string | null }> = ({ name, logo }) =>
  logo ? (
    <img src={logo} alt="" width={40} height={40} className="w-10 h-10 rounded-full object-cover border border-white/10 flex-shrink-0" />
  ) : (
    <div className="w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0 border border-white/10 bg-white/5 text-sm font-semibold text-slate-300">
      {name.slice(0, 1).toUpperCase()}
    </div>
  );
const errMsg = (e: any, fallback: string) => {
  const m = e?.response?.data?.message;
  return Array.isArray(m) ? m.join(', ') : m || fallback;
};
const splitTags = (s: string) => s.split(',').map((t) => t.trim()).filter(Boolean);
const ago = (iso: string | null) => {
  if (!iso) return 'never';
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (mins < 60) return `${Math.max(mins, 0)}m ago`;
  if (mins < 48 * 60) return `${Math.round(mins / 60)}h ago`;
  return `${Math.round(mins / 1440)}d ago`;
};

// ───────────────────────── add projects ─────────────────────────

const AddProjects: React.FC<{ onDone: () => void }> = ({ onDone }) => {
  const [mode, setMode] = useState<'single' | 'bulk'>('single');
  const [target, setTarget] = useState('');
  const [lines, setLines] = useState('');
  const [tier, setTier] = useState(2);
  const [ecosystems, setEcosystems] = useState('');
  const [chains, setChains] = useState('');
  const [listNow, setListNow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    const tags = { tier, ecosystems: splitTags(ecosystems), chains: splitTags(chains) };
    try {
      if (mode === 'single') {
        const res = await api.admin.projects.import({ target: target.trim(), listed: listNow, ...tags });
        const p = res.data.project;
        setMessage({
          ok: true,
          text: `${res.data.isNew ? 'Added' : 'Updated'} ${p.name}: ${res.data.reposAdded} new repos${listNow ? ', listed' : ', in the import queue'}.`,
        });
        setTarget('');
      } else {
        const res = await api.admin.projects.bulk({ lines: lines.split('\n'), ...tags });
        const failed = res.data.results.filter((r: any) => !r.ok);
        setMessage({
          ok: failed.length === 0,
          text:
            `Imported ${res.data.imported} into the import queue.` +
            (failed.length ? ` Failed: ${failed.map((f: any) => `${f.target} (${f.error})`).join('; ')}` : ''),
        });
        if (!failed.length) setLines('');
      }
      onDone();
    } catch (err) {
      setMessage({ ok: false, text: errMsg(err, 'Import failed') });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="panel mb-6 space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <h2 className="t-card-title flex items-center gap-2">
          <Plus className="w-4 h-4" /> Add projects
        </h2>
        <div className="flex gap-1">
          {(['single', 'bulk'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              className={`px-2.5 py-1 rounded-md text-xs font-medium ${mode === m ? 'text-white bg-white/6' : 'text-slate-400 hover:text-slate-200'}`}
            >
              {m === 'single' ? 'One' : 'Bulk'}
            </button>
          ))}
        </div>
      </div>

      {mode === 'single' ? (
        <label className="block">
          <span className="t-meta">GitHub org, user or repo</span>
          <input
            className={`${inputCls} mt-1 w-full`}
            placeholder="https://github.com/foundry-rs  or  OpenZeppelin/openzeppelin-contracts"
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            required
          />
        </label>
      ) : (
        <label className="block">
          <span className="t-meta">One per line (max 100). Lines starting with # are ignored. Bulk imports go to the import queue.</span>
          <textarea
            className={`${inputCls} mt-1 w-full font-mono`}
            rows={6}
            placeholder={'ethereum\nfoundry-rs\nuniswap/v4-core'}
            value={lines}
            onChange={(e) => setLines(e.target.value)}
            required
          />
        </label>
      )}

      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block">
          <span className="t-meta">Tier</span>
          <select className={`${inputCls} mt-1 w-full`} value={tier} onChange={(e) => setTier(Number(e.target.value))}>
            {TIERS.map((t) => (
              <option key={t.value} value={t.value}>{t.label}</option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="t-meta">Ecosystems (comma-separated)</span>
          <input className={`${inputCls} mt-1 w-full`} placeholder="ethereum, defi" value={ecosystems} onChange={(e) => setEcosystems(e.target.value)} />
        </label>
        <label className="block">
          <span className="t-meta">Chains (comma-separated)</span>
          <input className={`${inputCls} mt-1 w-full`} placeholder="base, optimism" value={chains} onChange={(e) => setChains(e.target.value)} />
        </label>
      </div>

      <div className="flex items-center gap-4 flex-wrap">
        {mode === 'single' && (
          <label className="flex items-center gap-2 t-body-sm cursor-pointer">
            <input type="checkbox" checked={listNow} onChange={(e) => setListNow(e.target.checked)} />
            List now (skip the import queue)
          </label>
        )}
        <Button type="submit" size="sm" isLoading={busy} icon={mode === 'single' ? <Plus className="w-3.5 h-3.5" /> : <Upload className="w-3.5 h-3.5" />}>
          {mode === 'single' ? 'Import' : 'Import all'}
        </Button>
        {message && (
          <span className="t-meta" style={{ color: message.ok ? 'var(--ok)' : 'var(--danger)' }}>
            {message.text}
          </span>
        )}
      </div>
      <p className="t-meta">
        New repos start tracked if they aren't forks or archived and were pushed to in the last year. Nothing earns XP until the project is listed.
      </p>
    </form>
  );
};

// ───────────────────────── project row ─────────────────────────

const ProjectCard: React.FC<{ project: ProjectRow; onChanged: () => void }> = ({ project, onChanged }) => {
  const [open, setOpen] = useState(false);
  const [repos, setRepos] = useState<RepoRow[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ecosystems, setEcosystems] = useState(project.ecosystems.join(', '));

  const loadRepos = useCallback(async () => {
    const res = await api.admin.projects.get(project.id);
    setRepos(res.data.repositories);
  }, [project.id]);

  useEffect(() => {
    if (open && !repos) loadRepos().catch((e) => setError(errMsg(e, 'Failed to load repos')));
  }, [open, repos, loadRepos]);

  const run = async (label: string, fn: () => Promise<unknown>, reloadRepos = false) => {
    setBusy(label);
    setError(null);
    try {
      await fn();
      if (reloadRepos || open) await loadRepos();
      onChanged();
    } catch (e) {
      setError(errMsg(e, 'Action failed'));
    } finally {
      setBusy(null);
    }
  };

  const update = (data: Parameters<typeof api.admin.projects.update>[1]) =>
    run('update', () => api.admin.projects.update(project.id, data));

  return (
    <div className="panel space-y-3">
      <div className="flex items-start gap-3 flex-wrap">
        <button onClick={() => setOpen(!open)} className="mt-2 text-slate-500 hover:text-slate-200" aria-label="Show repositories">
          {open ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
        </button>
        <ProjectLogo name={project.name} logo={project.logo} />
        <div className="flex-1 min-w-[14rem]">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="t-card-title">{project.name}</span>
            {project.githubOrg && (
              <a href={`https://github.com/${project.githubOrg}`} target="_blank" rel="noreferrer" className="t-meta hover:text-slate-200 inline-flex items-center gap-1">
                {project.githubOrg} <ExternalLink className="w-3 h-3" />
              </a>
            )}
            {project.listed ? <Badge type="success">Listed</Badge> : <Badge>Queued</Badge>}
            {project.featured && <Badge type="purple">Featured</Badge>}
            {project.appConnected ? <Badge type="blue">App</Badge> : <Badge>Polling</Badge>}
          </div>
          {project.description && <p className="t-body-sm mt-1 line-clamp-2">{project.description}</p>}
          <p className="t-meta mt-1 flex items-center gap-3 flex-wrap">
            <span>{project.trackedRepos}/{project.repos} repos tracked</span>
            <span className="inline-flex items-center gap-1"><Star className="w-3 h-3" />{project.stars.toLocaleString()}</span>
            <span className="inline-flex items-center gap-1"><GitPullRequest className="w-3 h-3" />{project.contributions} verified</span>
            {project.listed && <span>synced {ago(project.lastSyncedAt)}</span>}
            {project.pendingChecks > 0 && <span style={{ color: 'var(--warn, #f59e0b)' }}>{project.pendingChecks} repo checks pending</span>}
            {project.syncErrors > 0 && (
              <span className="inline-flex items-center gap-1" style={{ color: 'var(--danger)' }}>
                <AlertTriangle className="w-3 h-3" /> {project.syncErrors} sync errors
              </span>
            )}
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <select
            className={inputCls}
            value={project.tier}
            onChange={(e) => update({ tier: Number(e.target.value) })}
            disabled={busy !== null}
            aria-label="Tier"
          >
            {TIERS.map((t) => (
              <option key={t.value} value={t.value}>{t.label}</option>
            ))}
          </select>
          <Button
            size="sm"
            variant={project.listed ? 'outline' : 'primary'}
            isLoading={busy === 'update'}
            onClick={() => update({ listed: !project.listed })}
          >
            {project.listed ? 'Unlist' : 'List'}
          </Button>
        </div>
      </div>

      {error && <p className="t-meta" style={{ color: 'var(--danger)' }}>{error}</p>}

      {open && (
        <div className="space-y-4 pl-7">
          <div className="flex items-end gap-3 flex-wrap">
            <label className="block flex-1 min-w-[14rem]">
              <span className="t-meta">Ecosystems</span>
              <input className={`${inputCls} mt-1 w-full`} value={ecosystems} onChange={(e) => setEcosystems(e.target.value)} />
            </label>
            <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => update({ ecosystems: splitTags(ecosystems) })}>
              Save
            </Button>
            <label className="flex items-center gap-2 t-body-sm cursor-pointer">
              <input type="checkbox" checked={project.featured} onChange={(e) => update({ featured: e.target.checked })} />
              Featured
            </label>
            <label className="flex items-center gap-2 t-body-sm cursor-pointer" title="Count PRs merged by their own author (projects with a single maintainer)">
              <input type="checkbox" checked={project.soloMaintainer} onChange={(e) => update({ soloMaintainer: e.target.checked })} />
              Solo maintainer
            </label>
            <Button size="sm" variant="ghost" icon={<RefreshCw className="w-3.5 h-3.5" />} isLoading={busy === 'refresh'}
              onClick={() => run('refresh', () => api.admin.projects.refresh(project.id), true)}>
              Refresh from GitHub
            </Button>
            {project.syncErrors > 0 && (
              <Button size="sm" variant="ghost" icon={<RotateCcw className="w-3.5 h-3.5" />} isLoading={busy === 'resync'}
                onClick={() => run('resync', () => api.admin.projects.resync(project.id), true)}>
                Retry sync
              </Button>
            )}
          </div>

          {repos === null ? (
            <Skeleton className="h-24 w-full" />
          ) : (
            <div className="divide-y divide-white/5 rounded-lg border border-white/5">
              {repos.map((r) => (
                <div key={r.id} className="flex items-center gap-3 px-3 py-2 flex-wrap">
                  <input
                    type="checkbox"
                    checked={r.tracked}
                    disabled={busy !== null}
                    onChange={(e) => run(`repo:${r.id}`, () => api.admin.projects.setRepoTracked(project.id, r.id, e.target.checked), true)}
                    aria-label={`Track ${r.fullName}`}
                  />
                  <a href={r.url} target="_blank" rel="noreferrer" className="t-body-sm hover:text-white flex-1 min-w-[12rem]">
                    {r.fullName}
                  </a>
                  <span className="t-meta w-24">{r.language ?? '—'}</span>
                  <span className="t-meta w-16 inline-flex items-center gap-1"><Star className="w-3 h-3" />{r.stars}</span>
                  <span className="t-meta w-20">{r.contributions} PRs</span>
                  <span className="t-meta w-40">
                    {!r.tracked ? 'not tracked'
                      : !project.listed ? 'waits for listing'
                      : !r.listedCheckAt ? 'history check pending'
                      : r.installationId ? 'webhooks'
                      : `polled ${ago(r.syncCursor)}`}
                  </span>
                  {r.lastSyncError && (
                    <span className="t-meta w-full" style={{ color: 'var(--danger)' }}>{r.lastSyncError}</span>
                  )}
                </div>
              ))}
              {repos.length === 0 && <p className="t-meta px-3 py-3">No public repositories.</p>}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

const ProjectsTab: React.FC<{ listed: boolean }> = ({ listed }) => {
  const [projects, setProjects] = useState<ProjectRow[] | null>(null);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await api.admin.projects.list({ listed, search: query || undefined, limit: 100 });
      setProjects(res.data.data);
      setTotal(res.data.total);
    } catch (e) {
      setError(errMsg(e, 'Failed to load projects'));
      setProjects([]);
    }
  }, [listed, query]);

  useEffect(() => {
    setProjects(null);
    load();
  }, [load]);

  return (
    <>
      <AddProjects onDone={load} />
      <form
        className="flex items-center gap-2 mb-4"
        onSubmit={(e) => {
          e.preventDefault();
          setQuery(search.trim());
        }}
      >
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
          <input className={`${inputCls} w-full pl-9`} placeholder="Search name, slug or ecosystem" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <span className="t-meta">{total} {listed ? 'listed' : 'queued'}</span>
      </form>
      {error && <p className="t-body-sm mb-4" style={{ color: 'var(--danger)' }}>{error}</p>}
      {projects === null ? (
        <div className="space-y-3">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : projects.length === 0 ? (
        <EmptyState
          icon={<FolderGit2 className="w-6 h-6" />}
          title={listed ? 'No listed projects' : 'Import queue is empty'}
          description={
            listed
              ? 'List projects from the import queue. Only listed projects earn contributors XP.'
              : 'Add projects above, or seed the queue with `npm run seed:projects` in the backend.'
          }
        />
      ) : (
        <div className="space-y-3">
          {projects.map((p) => (
            <ProjectCard key={p.id} project={p} onChanged={load} />
          ))}
        </div>
      )}
    </>
  );
};

// ───────────────────────── contributions ─────────────────────────

const ContributionsTab: React.FC = () => {
  const [rows, setRows] = useState<ContributionRow[] | null>(null);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<'' | 'VALID' | 'VOIDED'>('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await api.admin.contributions.list({ search: query || undefined, status: status || undefined, limit: 100 });
      setRows(res.data.data);
    } catch (e) {
      setError(errMsg(e, 'Failed to load contributions'));
      setRows([]);
    }
  }, [query, status]);

  useEffect(() => {
    setRows(null);
    load();
  }, [load]);

  const act = async (row: ContributionRow) => {
    setError(null);
    let fn: () => Promise<unknown>;
    if (row.status === 'VALID') {
      const reason = window.prompt(`Void ${row.repository.fullName}#${row.prUrl.split('/').pop()}? Its ${row.xp} XP is reversed. Reason:`);
      if (!reason || reason.trim().length < 5) return;
      fn = () => api.admin.contributions.void(row.id, reason.trim());
    } else {
      fn = () => api.admin.contributions.restore(row.id);
    }
    setBusy(row.id);
    try {
      await fn();
      await load();
    } catch (e) {
      setError(errMsg(e, 'Action failed'));
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <form
        className="flex items-center gap-2 mb-4 flex-wrap"
        onSubmit={(e) => {
          e.preventDefault();
          setQuery(search.trim());
        }}
      >
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
          <input className={`${inputCls} w-full pl-9`} placeholder="GitHub login, wallet, repo or PR" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <select className={inputCls} value={status} onChange={(e) => setStatus(e.target.value as any)}>
          <option value="">All</option>
          <option value="VALID">Valid</option>
          <option value="VOIDED">Voided</option>
        </select>
      </form>
      {error && <p className="t-body-sm mb-4" style={{ color: 'var(--danger)' }}>{error}</p>}
      {rows === null ? (
        <Skeleton className="h-48 w-full" />
      ) : rows.length === 0 ? (
        <EmptyState icon={<GitPullRequest className="w-6 h-6" />} title="No contributions" description="Verified PRs from SourceGuild users on listed projects show up here." />
      ) : (
        <div className="panel divide-y divide-white/5 p-0">
          {rows.map((c) => (
            <div key={c.id} className="flex items-center gap-3 px-4 py-2.5 flex-wrap">
              <div className="flex-1 min-w-[16rem]">
                <a href={c.prUrl} target="_blank" rel="noreferrer" className="t-body-sm hover:text-white">
                  {c.title}
                </a>
                <p className="t-meta">
                  {c.repository.fullName} · {c.user.githubLogin ?? c.user.walletAddress.slice(0, 8)} · merged{' '}
                  {new Date(c.mergedAt).toLocaleDateString()} · {c.source.toLowerCase().replace(/_/g, ' ')}
                  {c.voidReason && <span style={{ color: 'var(--danger)' }}> · voided: {c.voidReason}</span>}
                </p>
              </div>
              <Badge type={c.kind === 'CODE' ? 'blue' : c.kind === 'TESTS' ? 'purple' : 'default'}>{c.kind}</Badge>
              <span className="t-mono w-16 text-right">{c.xp} XP</span>
              <Button size="sm" variant={c.status === 'VALID' ? 'danger' : 'outline'} isLoading={busy === c.id} onClick={() => act(c)}>
                {c.status === 'VALID' ? 'Void' : 'Restore'}
              </Button>
            </div>
          ))}
        </div>
      )}
    </>
  );
};

// ───────────────────────── users ─────────────────────────

interface AdminUserRow {
  id: string;
  name: string | null;
  githubLogin: string | null;
  walletAddress: string;
  role: string;
  createdAt: string;
  onboardingCheckStatus: 'PENDING' | 'RUNNING' | 'DONE' | 'FAILED' | null;
  onboardingCheckAt: string | null;
  reputation: { points: number; level: number; contributions: number; projectsCount: number } | null;
  guildPass: { tokenId: string } | null;
  voidedContributions: number;
}

const CHECK_BADGE: Record<string, 'success' | 'warning' | 'red' | 'default'> = {
  DONE: 'success',
  PENDING: 'warning',
  RUNNING: 'warning',
  FAILED: 'red',
};

const UserRow: React.FC<{ u: AdminUserRow; onChanged: () => void }> = ({ u, onChanged }) => {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const handle = u.githubLogin || u.walletAddress;

  const run = async (key: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(key);
    setMessage(null);
    try {
      await fn();
      setMessage({ ok: true, text: ok });
      onChanged();
    } catch (e) {
      setMessage({ ok: false, text: errMsg(e, 'Action failed') });
    } finally {
      setBusy(null);
    }
  };

  const adjust = () => {
    const n = Number(amount);
    if (!Number.isInteger(n) || n === 0 || note.trim().length < 5) {
      setMessage({ ok: false, text: 'Enter a whole, non-zero amount and a reason of at least 5 characters.' });
      return;
    }
    run('adjust', () => api.admin.xp.adjust(u.id, n, note.trim()), `${n > 0 ? 'Added' : 'Removed'} ${Math.abs(n)} XP.`).then(() => {
      setAmount('');
      setNote('');
    });
  };

  const voidAll = () => {
    const reason = window.prompt(`Void all ${u.reputation?.contributions ?? 0} verified contributions of ${handle}? Their XP is reversed. Reason:`);
    if (!reason || reason.trim().length < 5) return;
    run('void', () => api.admin.users.voidAll(u.id, reason.trim()), 'Contributions voided.');
  };

  return (
    <div className="px-4 py-3">
      <div className="flex items-center gap-3 flex-wrap">
        <button onClick={() => setOpen(!open)} className="text-slate-500 hover:text-slate-200" aria-label="Show actions">
          {open ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
        </button>
        <a href={`/u/${encodeURIComponent(handle)}`} target="_blank" rel="noreferrer" className="t-body-sm hover:text-white min-w-[10rem]">
          {u.githubLogin ? `@${u.githubLogin}` : u.name || short(u.walletAddress)}
        </a>
        <span className="t-mono text-[11px]">{short(u.walletAddress)}</span>
        {u.role !== 'CONTRIBUTOR' && <Badge type="purple">{u.role}</Badge>}
        {u.onboardingCheckStatus && <Badge type={CHECK_BADGE[u.onboardingCheckStatus]}>check {u.onboardingCheckStatus.toLowerCase()}</Badge>}
        {u.guildPass && <Badge type="blue">pass #{u.guildPass.tokenId}</Badge>}
        <span className="flex-1" />
        <span className="t-meta">{u.reputation?.contributions ?? 0} PRs{u.voidedContributions ? ` · ${u.voidedContributions} voided` : ''}</span>
        <span className="t-mono w-24 text-right">{(u.reputation?.points ?? 0).toLocaleString()} XP</span>
      </div>
      {open && (
        <div className="mt-3 pl-7 space-y-3">
          <div className="flex items-center gap-2 flex-wrap">
            <input className={`${inputCls} w-28 font-mono`} placeholder="±XP" value={amount} onChange={(e) => setAmount(e.target.value.trim())} aria-label="XP to add or remove" />
            <input className={`${inputCls} flex-1 min-w-[14rem]`} placeholder="Reason (kept in the ledger)" value={note} onChange={(e) => setNote(e.target.value)} />
            <Button size="sm" variant="outline" isLoading={busy === 'adjust'} onClick={adjust}>Adjust XP</Button>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <Button
              size="sm"
              variant="outline"
              disabled={!u.githubLogin || u.onboardingCheckStatus === 'RUNNING'}
              isLoading={busy === 'recheck'}
              onClick={() => run('recheck', () => api.admin.users.recheck(u.id), 'Check queued. It runs within a minute.')}
            >
              Re-run history check
            </Button>
            <Button size="sm" variant="danger" disabled={!u.reputation?.contributions} isLoading={busy === 'void'} onClick={voidAll}>
              Void all contributions
            </Button>
            <span className="t-meta">Joined {new Date(u.createdAt).toLocaleDateString()}</span>
          </div>
          {message && <p className="t-meta" style={{ color: message.ok ? 'var(--ok)' : 'var(--danger)' }}>{message.text}</p>}
        </div>
      )}
    </div>
  );
};

const UsersTab: React.FC = () => {
  const [rows, setRows] = useState<AdminUserRow[] | null>(null);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
    api.admin.users
      .search(query || undefined)
      .then((r) => setRows(r.data.data))
      .catch((e) => {
        setError(errMsg(e, 'Failed to load users'));
        setRows([]);
      });
  }, [query]);
  useEffect(load, [load]);

  return (
    <>
      <form
        className="flex items-center gap-2 mb-4"
        onSubmit={(e) => {
          e.preventDefault();
          setQuery(search.trim());
        }}
      >
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
          <input className={`${inputCls} w-full pl-9`} placeholder="GitHub login, name or wallet" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
      </form>
      {error && <p className="t-body-sm mb-4" style={{ color: 'var(--danger)' }}>{error}</p>}
      {rows === null ? (
        <Skeleton className="h-48 w-full" />
      ) : rows.length === 0 ? (
        <EmptyState icon={<Search className="w-6 h-6" />} title="No users found" description="Try a GitHub login, a name or the start of a wallet address." />
      ) : (
        <div className="panel divide-y divide-white/5 p-0">
          {rows.map((u) => <UserRow key={u.id} u={u} onChanged={load} />)}
        </div>
      )}
    </>
  );
};

// ───────────────────────── settings ─────────────────────────

const SettingField: React.FC<{ setting: SettingRow; onSaved: (s: SettingRow) => void }> = ({ setting, onSaved }) => {
  const [value, setValue] = useState(String(setting.value));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setValue(String(setting.value));
  }, [setting.value]);

  const save = async (reset = false) => {
    setBusy(true);
    setError(null);
    try {
      const res = reset ? await api.admin.settings.reset(setting.key) : await api.admin.settings.set(setting.key, Number(value));
      onSaved(res.data);
    } catch (e) {
      setError(errMsg(e, 'Save failed'));
    } finally {
      setBusy(false);
    }
  };

  const dirty = value !== String(setting.value);
  return (
    <div className="flex items-start gap-4 px-4 py-3 flex-wrap">
      <div className="flex-1 min-w-[16rem]">
        <p className="t-body-sm" style={{ color: 'var(--ink-2)' }}>{setting.description}</p>
        <p className="t-meta t-mono">
          {setting.key} · default {setting.default} · {setting.min}–{setting.max}
          {!setting.isDefault && setting.updatedAt && ` · changed ${ago(setting.updatedAt)}`}
        </p>
        {error && <p className="t-meta" style={{ color: 'var(--danger)' }}>{error}</p>}
      </div>
      <input
        type="number"
        className={`${inputCls} w-28`}
        min={setting.min}
        max={setting.max}
        step={1}
        value={value}
        onChange={(e) => setValue(e.target.value)}
      />
      <Button size="sm" disabled={!dirty} isLoading={busy} onClick={() => save()}>Save</Button>
      <Button size="sm" variant="ghost" disabled={setting.isDefault || busy} onClick={() => save(true)}>Reset</Button>
    </div>
  );
};

const SettingsTab: React.FC = () => {
  const [settings, setSettings] = useState<SettingRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.admin.settings
      .list()
      .then((res) => setSettings(res.data))
      .catch((e) => {
        setError(errMsg(e, 'Failed to load settings'));
        setSettings([]);
      });
  }, []);

  return (
    <>
      <p className="t-body-sm mb-4">Changes apply to the background jobs within a minute, without a restart.</p>
      {error && <p className="t-body-sm mb-4" style={{ color: 'var(--danger)' }}>{error}</p>}
      {settings === null ? (
        <Skeleton className="h-48 w-full" />
      ) : (
        <div className="panel divide-y divide-white/5 p-0">
          {settings.map((s) => (
            <SettingField key={s.key} setting={s} onSaved={(n) => setSettings((all) => all!.map((x) => (x.key === n.key ? n : x)))} />
          ))}
        </div>
      )}
    </>
  );
};

// ───────────────────────── proofs ─────────────────────────

interface ProofBatchRow {
  id: string;
  merkleRoot: string;
  count: number;
  status: 'PENDING' | 'ANCHORED' | 'FAILED';
  txHash: string | null;
  txUrl: string | null;
  error: string | null;
  createdAt: string;
  anchoredAt: string | null;
}

interface ProofsOverview {
  configured: boolean;
  registry: string | null;
  registryUrl: string | null;
  chainId: number;
  recorder: string | null;
  recorderBalanceWei: string | null;
  intervalHours: number;
  lastBatchAt: string | null;
  nextBatchAt: string;
  unanchored: number;
  batches: ProofBatchRow[];
}

const short = (h: string) => `${h.slice(0, 10)}…${h.slice(-6)}`;

const ProofsTab: React.FC = () => {
  const [data, setData] = useState<ProofsOverview | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(() => {
    api.admin.proofs
      .overview()
      .then((r) => setData(r.data))
      .catch((e) => setMessage({ ok: false, text: errMsg(e, 'Failed to load proofs') }));
  }, []);
  useEffect(load, [load]);

  const run = async (key: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(key);
    setMessage(null);
    try {
      await fn();
      setMessage({ ok: true, text: ok });
    } catch (e) {
      setMessage({ ok: false, text: errMsg(e, 'Action failed') });
    } finally {
      setBusy(null);
      load();
    }
  };

  if (!data) return <Skeleton className="h-48 w-full" />;
  const eth = data.recorderBalanceWei ? Number(BigInt(data.recorderBalanceWei)) / 1e18 : null;

  return (
    <div className="space-y-6">
      <div className="panel grid sm:grid-cols-2 lg:grid-cols-4 gap-5">
        <div>
          <p className="t-label">Waiting</p>
          <p className="t-stat mt-1 text-[1.75rem]">{data.unanchored}</p>
          <p className="t-meta">contributions not yet anchored</p>
        </div>
        <div>
          <p className="t-label">Next batch</p>
          <p className="t-body-sm mt-2" style={{ color: 'var(--ink-1)' }}>
            {new Date(data.nextBatchAt).getTime() <= Date.now() ? 'Due now' : new Date(data.nextBatchAt).toLocaleString()}
          </p>
          <p className="t-meta">every {data.intervalHours}h (change in Settings)</p>
        </div>
        <div>
          <p className="t-label">Recorder</p>
          <p className="t-mono mt-2">{data.recorder ? short(data.recorder) : 'not set'}</p>
          <p className="t-meta" style={eth !== null && eth < 0.001 ? { color: 'var(--danger)' } : undefined}>
            {eth === null ? '—' : `${eth.toFixed(5)} ETH${eth < 0.001 ? ' · top up' : ''}`}
          </p>
        </div>
        <div>
          <p className="t-label">Registry</p>
          {data.registry ? (
            data.registryUrl ? (
              <a href={data.registryUrl} target="_blank" rel="noreferrer" className="t-mono mt-2 inline-flex items-center gap-1 hover:text-white">
                {short(data.registry)} <ExternalLink className="w-3 h-3" />
              </a>
            ) : (
              <p className="t-mono mt-2">{short(data.registry)}</p>
            )
          ) : (
            <p className="t-mono mt-2">not set</p>
          )}
          <p className="t-meta">chain {data.chainId}</p>
        </div>
      </div>

      {!data.configured && (
        <p className="t-body-sm panel" style={{ color: 'var(--warn)' }}>
          Anchoring is off. Set CONTRIBUTION_REGISTRY_ADDRESS and RECORDER_PRIVATE_KEY on the backend (see docs/proofs.md).
        </p>
      )}

      <div className="flex items-center gap-3 flex-wrap">
        <Button
          size="sm"
          disabled={!data.configured || data.unanchored === 0}
          isLoading={busy === 'now'}
          onClick={() => run('now', () => api.admin.proofs.anchorNow(), 'Batch anchored.')}
        >
          Anchor now
        </Button>
        {message && <span className="t-meta" style={{ color: message.ok ? 'var(--ok)' : 'var(--danger)' }}>{message.text}</span>}
      </div>

      {data.batches.length === 0 ? (
        <EmptyState icon={<FolderGit2 className="w-6 h-6" />} title="No batches yet" description="The first batch is created when contributions are waiting and the interval is due." />
      ) : (
        <div className="panel divide-y divide-white/5 p-0">
          {data.batches.map((b) => (
            <div key={b.id} className="flex items-center gap-3 px-4 py-3 flex-wrap">
              <Badge type={b.status === 'ANCHORED' ? 'success' : b.status === 'FAILED' ? 'red' : 'warning'}>{b.status}</Badge>
              <span className="t-mono">{short(b.merkleRoot)}</span>
              <span className="t-meta">{b.count} contributions</span>
              <span className="t-meta flex-1">{new Date(b.anchoredAt ?? b.createdAt).toLocaleString()}</span>
              {b.txHash &&
                (b.txUrl ? (
                  <a href={b.txUrl} target="_blank" rel="noreferrer" className="t-meta inline-flex items-center gap-1 hover:text-white">
                    tx {short(b.txHash)} <ExternalLink className="w-3 h-3" />
                  </a>
                ) : (
                  <span className="t-meta">tx {short(b.txHash)}</span>
                ))}
              {b.status === 'FAILED' && (
                <Button size="sm" variant="outline" isLoading={busy === b.id} onClick={() => run(b.id, () => api.admin.proofs.retry(b.id), 'Retried.')}>
                  Retry
                </Button>
              )}
              {b.error && <p className="t-meta w-full" style={{ color: 'var(--danger)' }}>{b.error}</p>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

// ───────────────────────── guild pass ─────────────────────────

interface PassOverview {
  contract: string | null;
  contractUrl: string | null;
  chainId: number;
  canIssue: boolean;
  canSync: boolean;
  issuer: string | null;
  syncer: string | null;
  syncerBalanceWei: string | null;
  pool: string | null;
  poolBalanceWei: string | null;
  minted: number;
  dueForSync: number;
  syncIntervalHours: number;
  xpStaleDays: number;
  lastSyncTx: string | null;
  lastSyncTxUrl: string | null;
  lastSyncedAt: string | null;
}

const PassTab: React.FC = () => {
  const [data, setData] = useState<PassOverview | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [fundEth, setFundEth] = useState('0.01');
  const [copied, setCopied] = useState(false);

  const load = useCallback(() => {
    api.admin.pass
      .overview()
      .then((r) => setData(r.data))
      .catch((e) => setMessage({ ok: false, text: errMsg(e, 'Failed to load') }));
  }, []);
  useEffect(load, [load]);

  if (!data) return <Skeleton className="h-48 w-full" />;
  const syncerEth = data.syncerBalanceWei ? Number(BigInt(data.syncerBalanceWei)) / 1e18 : null;

  const syncNow = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const r = await api.admin.pass.syncNow();
      setMessage({ ok: true, text: r.data.synced ? `Synced ${r.data.synced} passes.` : 'Everything is already in sync.' });
    } catch (e) {
      setMessage({ ok: false, text: errMsg(e, 'Sync failed') });
    } finally {
      setBusy(false);
      load();
    }
  };

  const copyCalldata = async () => {
    await navigator.clipboard.writeText(fundSyncerCalldata(fundEth));
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="space-y-6">
      <div className="panel grid sm:grid-cols-2 lg:grid-cols-4 gap-5">
        <div>
          <p className="t-label">Minted</p>
          <p className="t-stat mt-1 text-[1.75rem]">{data.minted}</p>
        </div>
        <div>
          <p className="t-label">Waiting to sync</p>
          <p className="t-stat mt-1 text-[1.75rem]">{data.dueForSync}</p>
          <p className="t-meta">every {data.syncIntervalHours}h; XP-only changes after {data.xpStaleDays}d</p>
        </div>
        <div>
          <p className="t-label">Syncer</p>
          <p className="t-mono mt-2">{data.syncer ? short(data.syncer) : 'not set'}</p>
          <p className="t-meta" style={syncerEth !== null && syncerEth < 0.001 ? { color: 'var(--danger)' } : undefined}>
            {syncerEth === null ? '—' : `${syncerEth.toFixed(5)} ETH${syncerEth < 0.001 ? ' · fund from the pool' : ''}`}
          </p>
        </div>
        <div>
          <p className="t-label">Sponsor pool</p>
          <p className="t-mono mt-2">{data.pool ? short(data.pool) : 'not set'}</p>
          <p className="t-meta">{data.poolBalanceWei ? `${(Number(BigInt(data.poolBalanceWei)) / 1e18).toFixed(5)} ETH` : '—'}</p>
        </div>
      </div>

      {(!data.canIssue || !data.canSync) && (
        <p className="t-body-sm panel" style={{ color: 'var(--warn)' }}>
          {!data.contract
            ? 'Guild Pass is off. Set GUILD_PASS_ADDRESS, PASS_ISSUER_PRIVATE_KEY and PASS_SYNCER_PRIVATE_KEY on the backend (see docs/guild-pass.md).'
            : !data.canIssue
              ? 'Minting is off: PASS_ISSUER_PRIVATE_KEY is not set.'
              : 'Syncing is off: PASS_SYNCER_PRIVATE_KEY is not set.'}
        </p>
      )}

      <div className="flex items-center gap-3 flex-wrap">
        <Button size="sm" disabled={!data.canSync || data.dueForSync === 0} isLoading={busy} onClick={syncNow}>
          Sync now
        </Button>
        {data.lastSyncedAt && (
          <span className="t-meta">
            Last sync {new Date(data.lastSyncedAt).toLocaleString()}
            {data.lastSyncTxUrl && (
              <a href={data.lastSyncTxUrl} target="_blank" rel="noreferrer" className="ml-2 inline-flex items-center gap-1 hover:text-white">
                tx <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </span>
        )}
        {message && <span className="t-meta" style={{ color: message.ok ? 'var(--ok)' : 'var(--danger)' }}>{message.text}</span>}
      </div>

      {data.pool && (
        <div className="panel space-y-3">
          <p className="t-card-title">Top up the syncer from the pool</p>
          <p className="t-body-sm">
            The pool's owner (the multisig) calls <span className="font-mono">fundSyncer</span>. Create a transaction to{' '}
            <span className="t-mono">{short(data.pool)}</span> with value 0 and this calldata:
          </p>
          <div className="flex items-center gap-3 flex-wrap">
            <input className={`${inputCls} w-28 font-mono`} value={fundEth} onChange={(e) => setFundEth(e.target.value.trim())} aria-label="ETH to send" />
            <span className="t-meta">ETH</span>
            <Button size="sm" variant="outline" disabled={!/^\d*\.?\d+$/.test(fundEth)} onClick={copyCalldata}>
              {copied ? 'Copied' : 'Copy fundSyncer calldata'}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

// ───────────────────────── page ─────────────────────────

export const AdminProjects: React.FC = () => {
  const { user } = useWallet();
  const role = (user.user as any)?.role as string | undefined;
  const isAdmin = role === 'ADMIN' || role === 'MODERATOR';
  const [tab, setTab] = useState<Tab>('listed');

  if (!isAdmin) {
    return (
      <div className="page-wrapper" style={{ paddingTop: '4rem' }}>
        <EmptyState
          icon={<ShieldAlert className="w-6 h-6" />}
          title="Admins only"
          description="This page is for platform admins. Sign in with an admin or moderator account."
        />
      </div>
    );
  }

  return (
    <div className="page-wrapper" style={{ paddingTop: '4rem' }}>
      <div className="page-header">
        <h1 className="t-page-title flex items-center gap-3">
          {tab === 'settings' ? <Settings2 className="w-7 h-7 text-violet-400" /> : <FolderGit2 className="w-7 h-7 text-violet-400" />}
          Projects
        </h1>
        <p className="t-body mt-1">
          Onboard open-source projects. Merged PRs by SourceGuild users in listed projects become verified contributions and earn XP.
        </p>
      </div>

      <div className="flex gap-1 mb-6 flex-wrap">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={[
              'px-3 py-1.5 rounded-lg text-sm font-medium transition-colors',
              tab === t.id ? 'text-white bg-white/6' : 'text-slate-400 hover:text-slate-200 hover:bg-white/4',
            ].join(' ')}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'listed' && <ProjectsTab key="listed" listed />}
      {tab === 'queue' && <ProjectsTab key="queue" listed={false} />}
      {tab === 'contributions' && <ContributionsTab />}
      {tab === 'users' && <UsersTab />}
      {tab === 'proofs' && <ProofsTab />}
      {tab === 'pass' && <PassTab />}
      {tab === 'settings' && <SettingsTab />}
    </div>
  );
};
