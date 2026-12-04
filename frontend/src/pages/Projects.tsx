import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { FolderGit2, Search } from 'lucide-react';
import { EmptyState, SkeletonCard } from '../components/UIComponents';
import { ProjectCard } from '../components/Verified';
import api from '../services/api';
import type { ProjectSummary } from '../types';

const PAGE = 24;

export const Projects: React.FC = () => {
  const [params, setParams] = useSearchParams();
  const ecosystem = params.get('ecosystem') ?? '';
  const query = params.get('q') ?? '';
  const [search, setSearch] = useState(query);
  const [ecosystems, setEcosystems] = useState<{ name: string; projects: number }[]>([]);
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [error, setError] = useState(false);

  useEffect(() => {
    api.projects.ecosystems().then((r) => setEcosystems(r.data)).catch(() => undefined);
  }, []);

  useEffect(() => {
    setProjects(null);
    setPage(1);
    setError(false);
    api.projects
      .list({ ecosystem: ecosystem || undefined, search: query || undefined, limit: PAGE })
      .then((r) => {
        setProjects(r.data.data);
        setTotal(r.data.total);
      })
      .catch(() => {
        setError(true);
        setProjects([]);
      });
  }, [ecosystem, query]);

  const loadMore = async () => {
    const next = page + 1;
    const r = await api.projects.list({ ecosystem: ecosystem || undefined, search: query || undefined, limit: PAGE, page: next });
    setProjects((p) => [...(p ?? []), ...r.data.data]);
    setPage(next);
  };

  const setFilter = (key: 'ecosystem' | 'q', value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };

  return (
    <div className="page-wrapper" style={{ paddingTop: '4rem' }}>
      <div className="page-header max-w-2xl">
        <span className="t-kicker">Onboarded by the guild</span>
        <h1 className="t-page-title mt-4">Projects</h1>
        <p className="t-body mt-2">
          Web3 open-source projects we track. Merged PRs in their repos become verified contributions and earn XP.
        </p>
      </div>

      <div className="flex flex-col md:flex-row md:items-center gap-4 mb-8">
        <form
          className="relative w-full md:max-w-sm"
          onSubmit={(e) => {
            e.preventDefault();
            setFilter('q', search.trim());
          }}
        >
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
          <input className="input-base pl-9" placeholder="Search projects" value={search} onChange={(e) => setSearch(e.target.value)} />
        </form>
        <div className="flex flex-wrap gap-1.5">
          <button
            onClick={() => setFilter('ecosystem', '')}
            className={`px-3 py-1.5 rounded-full text-[12px] font-medium border transition-colors ${
              !ecosystem ? 'text-white border-white/20 bg-white/6' : 'text-slate-400 border-white/8 hover:text-slate-200'
            }`}
          >
            All
          </button>
          {ecosystems.slice(0, 12).map((e) => (
            <button
              key={e.name}
              onClick={() => setFilter('ecosystem', ecosystem === e.name ? '' : e.name)}
              className={`px-3 py-1.5 rounded-full text-[12px] font-medium border capitalize transition-colors ${
                ecosystem === e.name ? 'text-white border-[var(--accent)]/50 bg-[var(--accent)]/10' : 'text-slate-400 border-white/8 hover:text-slate-200'
              }`}
            >
              {e.name} <span className="text-slate-500 ml-0.5">{e.projects}</span>
            </button>
          ))}
        </div>
      </div>

      {projects === null ? (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {Array.from({ length: 6 }, (_, i) => <SkeletonCard key={i} />)}
        </div>
      ) : projects.length === 0 ? (
        <EmptyState
          icon={<FolderGit2 className="w-6 h-6" />}
          title={error ? "Couldn't load projects" : 'No projects found'}
          description={error ? 'Please try again in a moment.' : query || ecosystem ? 'Try a different search or ecosystem.' : 'Projects are being onboarded.'}
        />
      ) : (
        <>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {projects.map((p) => <ProjectCard key={p.id} p={p} />)}
          </div>
          {projects.length < total && (
            <div className="flex justify-center mt-10">
              <button onClick={loadMore} className="t-body-sm text-[var(--accent)] hover:underline">
                Show more ({total - projects.length} left)
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
};
