import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router';
import { Loader2 } from 'lucide-react';
import { Navbar } from './components/Navbar';
import { Footer } from './components/Footer';
import { Landing } from './pages/Landing';
import { Marketplace } from './pages/Marketplace';
import { Dashboard } from './pages/Dashboard';
import { BountyDetail } from './pages/BountyDetail';
import { FAQ } from './pages/FAQ';
import { PostBounty } from './pages/PostBounty';
import { Profile } from './pages/Profile';
import { AdminDisputes } from './pages/AdminDisputes';
import { AdminProjects } from './pages/AdminProjects';
import { Projects } from './pages/Projects';
import { ProjectDetail } from './pages/ProjectDetail';
import { Leaderboard } from './pages/Leaderboard';
import { Passport } from './pages/Passport';
import { Welcome } from './pages/Welcome';
import { Sponsor } from './pages/Sponsor';
import { Bounty } from './types';
import { WalletProvider, useWallet } from './contexts/WalletContext';
import { AdminNav } from './components/AdminNav';
import { EmptyState } from './components/UIComponents';
import { completeGitHubLinkFromUrl } from './services/github';
import { GITHUB_LINK_RESULT_KEY } from './components/GitHubConnection';
import api from './services/api';
import { legacyRedirect, paths } from './lib/paths';

const MotionDiv = motion.div as any;

/** Fade between pages and start each one at the top. */
const Page: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);
  return (
    <MotionDiv
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
      className="w-full"
    >
      {children}
    </MotionDiv>
  );
};

/** /bounties/:id: uses the bounty passed in navigation state, or loads it (deep links, refresh). */
const BountyRoute: React.FC = () => {
  const { id } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const passed = (location.state as { bounty?: Bounty } | null)?.bounty;
  const [bounty, setBounty] = useState<Bounty | null | undefined>(passed?.id === id ? passed : undefined);

  useEffect(() => {
    if (bounty?.id === id) return;
    setBounty(undefined);
    api.bounties
      .getById(id!)
      .then((res) => setBounty(res.data))
      .catch(() => setBounty(null));
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (bounty === undefined) {
    return (
      <div className="flex justify-center py-32">
        <Loader2 className="w-7 h-7 animate-spin text-[var(--accent)]" />
      </div>
    );
  }
  if (bounty === null) {
    return <EmptyState icon={<span>?</span>} title="Bounty not found" description="It may have been removed." />;
  }
  return <BountyDetail bounty={bounty} onBack={() => navigate(paths.bounties)} />;
};

function AppRoutes() {
  const location = useLocation();
  const navigate = useNavigate();
  const { user } = useWallet();
  const role = (user.user as { role?: string } | null)?.role;
  const isAdmin = role === 'ADMIN' || role === 'MODERATOR';
  const openBounty = (b: Bounty) => navigate(paths.bounty(b.id), { state: { bounty: b } });

  useEffect(() => {
    // Returning from GitHub's OAuth redirect: link the account, then reload so the session refetches.
    completeGitHubLinkFromUrl().then((result) => {
      if (!result) return;
      if ('error' in result) {
        sessionStorage.setItem(GITHUB_LINK_RESULT_KEY, JSON.stringify(result));
        window.location.replace(paths.settings);
      } else {
        // First link: show the one-time check of past contributions.
        window.location.replace(paths.welcome);
      }
    });
    const legacy = legacyRedirect(location.search);
    if (legacy && location.pathname === '/') navigate(legacy, { replace: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <AnimatePresence mode="wait">
      <Routes location={location} key={location.pathname}>
        <Route
          path="/"
          element={
            <Page>
              <Landing />
            </Page>
          }
        />
        <Route path="/projects" element={<Page><Projects /></Page>} />
        <Route path="/projects/:slug" element={<Page><ProjectDetail /></Page>} />
        <Route path="/leaderboard" element={<Page><Leaderboard /></Page>} />
        <Route path="/u/:handle" element={<Page><Passport /></Page>} />
        <Route path="/welcome" element={<Page><Welcome /></Page>} />
        <Route
          path="/bounties"
          element={<Page><Marketplace onSelectBounty={openBounty} onPostBounty={() => navigate(paths.newBounty)} /></Page>}
        />
        <Route
          path="/bounties/new"
          element={<Page><PostBounty onBack={() => navigate(paths.bounties)} onSuccess={() => navigate(paths.bounties)} /></Page>}
        />
        <Route path="/bounties/:id" element={<Page><BountyRoute /></Page>} />
        <Route path="/dashboard" element={<Page><Dashboard onChangeViewToProfile={() => navigate(paths.settings)} /></Page>} />
        <Route path="/settings" element={<Page><Profile onBack={() => navigate(-1)} /></Page>} />
        <Route path="/faq" element={<Page><FAQ /></Page>} />
        <Route path="/sponsor" element={<Page><Sponsor /></Page>} />
        <Route path="/admin" element={<Navigate to={paths.adminProjects} replace />} />
        <Route path="/admin/projects" element={<Page><AdminNav show={isAdmin} /><AdminProjects /></Page>} />
        <Route path="/admin/disputes" element={<Page><AdminNav show={isAdmin} /><AdminDisputes /></Page>} />
        <Route path="*" element={<Navigate to={paths.home} replace />} />
      </Routes>
    </AnimatePresence>
  );
}

export default function App() {
  return (
    <WalletProvider>
      <BrowserRouter>
        <div className="min-h-screen flex flex-col bg-background text-slate-200 font-sans selection:bg-primary/30">
          <Navbar />
          <main className="flex-grow">
            <AppRoutes />
          </main>
          <Footer />
        </div>
      </BrowserRouter>
    </WalletProvider>
  );
}
