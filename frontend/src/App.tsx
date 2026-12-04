import { useState, useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Navbar } from './components/Navbar';
import { Landing } from './pages/Landing';
import { Marketplace } from './pages/Marketplace';
import { Dashboard } from './pages/Dashboard';
import { BountyDetail } from './pages/BountyDetail';
import { FAQ } from './pages/FAQ';
import { PostBounty } from './pages/PostBounty';
import { Profile } from './pages/Profile';
import { AdminDisputes } from './pages/AdminDisputes';
import { AdminProjects } from './pages/AdminProjects';
import { Bounty, ViewState } from './types';
import { WalletProvider } from './contexts/WalletContext';
import { BrandMark, Wordmark } from './components/Brand';
import { completeGitHubLinkFromUrl } from './services/github';
import api from './services/api';
import { GITHUB_LINK_RESULT_KEY } from './components/GitHubConnection';

// Workaround for TypeScript errors with framer-motion props
const MotionDiv = motion.div as any;

export default function App() {
  const [view, setView] = useState<ViewState>('landing');
  const [selectedBounty, setSelectedBounty] = useState<Bounty | null>(null);

  // Handle view changes with history
  const handleViewChange = (newView: ViewState, bountyData?: Bounty) => {
    setView(newView);
    const state: any = { view: newView };
    if (bountyData) {
      state.bounty = bountyData;
      setSelectedBounty(bountyData);
    }
    window.history.pushState(state, '', `?view=${newView}`);
  };

  const handleBountySelect = (bounty: Bounty) => {
    handleViewChange('detail', bounty);
    window.scrollTo(0, 0);
  };

  // Sync with history on mount and back button
  useEffect(() => {
    const handlePopState = (event: PopStateEvent) => {
      if (event.state?.view) {
        setView(event.state.view);
        if (event.state.bounty) {
          setSelectedBounty(event.state.bounty);
        }
      } else {
        // Fallback or default
        setView('landing');
      }
    };

    window.addEventListener('popstate', handlePopState);

    // Returning from GitHub's OAuth redirect: link the account, then reload so the profile refetches.
    completeGitHubLinkFromUrl().then((result) => {
      if (!result) return;
      sessionStorage.setItem(GITHUB_LINK_RESULT_KEY, JSON.stringify(result));
      window.location.reload();
    });

    // Deep link to a bounty (e.g. from the GitHub bot): ?bounty=<id>
    const params = new URLSearchParams(window.location.search);
    const bountyParam = params.get('bounty');
    if (bountyParam) {
      api.bounties.getById(bountyParam)
        .then((res) => {
          setSelectedBounty(res.data);
          setView('detail');
          window.history.replaceState({ view: 'detail', bounty: res.data }, '', `?bounty=${bountyParam}`);
        })
        .catch(() => handleViewChange('marketplace'));
      return () => window.removeEventListener('popstate', handlePopState);
    }

    // Initial load
    const viewParam = params.get('view') as ViewState;
    if (viewParam && ['landing', 'marketplace', 'dashboard', 'detail', 'faq', 'post-bounty', 'profile', 'admin', 'admin-projects'].includes(viewParam)) {
      // If detail view but no bounty selected (e.g. refresh), fallback to marketplace
      if (viewParam === 'detail') {
        setView('marketplace');
        window.history.replaceState({ view: 'marketplace' }, '', '?view=marketplace');
      } else {
        setView(viewParam);
      }
    }

    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Scroll to top on view change
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [view]);

  return (
    <WalletProvider>

      <div className="min-h-screen flex flex-col bg-background text-slate-200 font-sans selection:bg-primary/30">

        <Navbar
          currentView={view}
          onChangeView={handleViewChange}
        />

        <main className="flex-grow">
          <AnimatePresence mode="wait">
            {view === 'landing' && (
              <MotionDiv
                key="landing"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.3 }}
                className="w-full"
              >
                <Landing
                  onGetStarted={() => handleViewChange('marketplace')}
                  onPostBounty={() => handleViewChange('post-bounty')}
                  onSelectBounty={handleBountySelect}
                />
              </MotionDiv>
            )}

            {view === 'marketplace' && (
              <MotionDiv
                key="marketplace"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.3 }}
                className="w-full"
              >
                <Marketplace
                  onSelectBounty={handleBountySelect}
                  onPostBounty={() => handleViewChange('post-bounty')}
                />
              </MotionDiv>
            )}

            {view === 'dashboard' && (
              <MotionDiv
                key="dashboard"
                initial={{ opacity: 0, scale: 0.98 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.98 }}
                transition={{ duration: 0.3 }}
                className="w-full"
              >
                <Dashboard onChangeViewToProfile={() => handleViewChange('profile')} />
              </MotionDiv>
            )}

            {view === 'detail' && selectedBounty && (
              <MotionDiv
                key="detail"
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -20 }}
                transition={{ duration: 0.3 }}
                className="w-full"
              >
                <BountyDetail
                  bounty={selectedBounty}
                  onBack={() => handleViewChange('marketplace')}
                />
              </MotionDiv>
            )}

            {view === 'faq' && (
              <MotionDiv
                key="faq"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.3 }}
                className="w-full"
              >
                <FAQ />
              </MotionDiv>
            )}

            {view === 'post-bounty' && (
              <MotionDiv
                key="post-bounty"
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                transition={{ duration: 0.3 }}
                className="w-full"
              >
                <PostBounty
                  onBack={() => handleViewChange('marketplace')}
                  onSuccess={() => handleViewChange('marketplace')}
                />
              </MotionDiv>
            )}

            {view === 'profile' && (
              <MotionDiv
                key="profile"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.3 }}
                className="w-full"
              >
                <Profile onBack={() => handleViewChange('dashboard')} />
              </MotionDiv>
            )}

            {view === 'admin' && (
              <MotionDiv
                key="admin"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.3 }}
                className="w-full"
              >
                <AdminDisputes />
              </MotionDiv>
            )}

            {view === 'admin-projects' && (
              <MotionDiv
                key="admin-projects"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.3 }}
                className="w-full"
              >
                <AdminProjects />
              </MotionDiv>
            )}
          </AnimatePresence>
        </main>

        {/* Footer */}
        <footer className="mt-auto border-t border-white/[0.07]" style={{ background: 'var(--bg)' }}>
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 grid gap-10 md:grid-cols-[1.4fr_1fr_1fr]">
            <div>
              <button onClick={() => handleViewChange('landing')} className="flex items-center gap-2.5">
                <BrandMark size={28} />
                <Wordmark />
              </button>
              <p className="t-body-sm mt-4 max-w-xs">
                Escrowed bounties for open-source work. Merge to approve, get paid on-chain.
              </p>
              <p className="mt-6 font-mono text-[10.5px] uppercase tracking-[0.16em] text-slate-500">
                Settled on Base · USDC &amp; USDT
              </p>
            </div>
            <div>
              <p className="t-label mb-4">Guild</p>
              <ul className="space-y-2.5 text-sm">
                {([['marketplace', 'Open bounties'], ['post-bounty', 'Post a bounty'], ['dashboard', 'Dashboard'], ['faq', 'FAQ']] as const).map(([v, label]) => (
                  <li key={v}>
                    <button onClick={() => handleViewChange(v)} className="text-slate-400 hover:text-white transition-colors">{label}</button>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <p className="t-label mb-4">Elsewhere</p>
              <ul className="space-y-2.5 text-sm">
                {['GitHub', 'Discord', 'Terms', 'Privacy'].map((link) => (
                  <li key={link}><a href="#" className="text-slate-400 hover:text-white transition-colors">{link}</a></li>
                ))}
              </ul>
            </div>
          </div>
          <div className="border-t border-white/[0.06]">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 flex flex-wrap items-center justify-between gap-2">
              <p className="t-meta">© {new Date().getFullYear()} SourceGuild</p>
              <p className="t-meta font-mono">Merge · Settle · Repeat</p>
            </div>
          </div>
        </footer>
      </div>
    </WalletProvider >
  );
}