import React from 'react';
import { motion } from 'framer-motion';
import { Menu, X, Bell } from 'lucide-react';
import { BrandMark, Wordmark } from './Brand';
import { Button } from './UIComponents';
import { useLocation, useNavigate } from 'react-router';
import { handleOf, paths } from '../lib/paths';
import { useWallet } from '../contexts/WalletContext';
import { useNotifications } from '../hooks/useNotifications';
import { formatDistanceToNow } from 'date-fns';

const MotionDiv = motion.div as any;

export const Navbar: React.FC = () => {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const onChangeView = (to: string) => navigate(to);
  const { isConnected, isAuthenticated, user } = useWallet();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = React.useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = React.useState(false);

  const { notifications, unreadCount, fetchNotifications, markAsRead, markAllAsRead } =
    useNotifications();

  React.useEffect(() => {
    if (isNotificationsOpen) fetchNotifications();
  }, [isNotificationsOpen, fetchNotifications]);

  const handleNotificationClick = async (
    id: string,
    _entityId?: string,
    entityType?: string
  ) => {
    await markAsRead(id);
    setIsNotificationsOpen(false);
    if (entityType === 'BOUNTY' || entityType === 'SUBMISSION' || entityType === 'PAYMENT') onChangeView(paths.dashboard);
  };

  const role = user.user?.role;
  const isAdmin = role === 'ADMIN' || role === 'MODERATOR';
  const navLinks: { id: string; label: string }[] = [
    { id: paths.projects, label: 'Projects' },
    { id: paths.leaderboard, label: 'Leaderboard' },
    { id: paths.bounties, label: 'Bounties' },
    ...(isConnected && isAuthenticated ? [{ id: paths.dashboard, label: 'Dashboard' }] : []),
    { id: paths.faq, label: 'FAQ' },
    ...(isAdmin ? [{ id: paths.adminProjects, label: 'Admin' }] : []),
  ];
  /** Active for the section, e.g. /projects/foo highlights Projects; /admin/* highlights Admin. */
  const isActive = (to: string) =>
    to === paths.adminProjects ? pathname.startsWith('/admin') : pathname === to || pathname.startsWith(`${to}/`);

  // Primary action: your passport once GitHub is linked; otherwise, get verified.
  const githubLogin = user.user?.githubLogin;
  const cta =
    isAuthenticated && githubLogin
      ? { label: 'My passport', to: paths.user(handleOf(user.user)) }
      : { label: 'Get verified', to: paths.welcome };

  return (
    <nav
      className="sticky top-0 left-0 right-0 z-50"
      style={{
        background: 'rgba(13,12,10,0.8)',
        backdropFilter: 'blur(20px) saturate(160%)',
        WebkitBackdropFilter: 'blur(20px) saturate(160%)',
        borderBottom: '1px solid rgb(var(--line-rgb) / 0.07)',
        boxShadow: '0 1px 0 0 rgb(var(--line-rgb) / 0.03) inset',
      }}
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex justify-between items-center h-16">

          {/* Logo */}
          <button
            onClick={() => onChangeView(paths.home)}
            className="flex items-center gap-2.5 group"
          >
            <BrandMark size={30} className="transition-transform duration-300 group-hover:rotate-[-12deg]" />
            <Wordmark />
            <span
              className="hidden sm:inline-flex items-center px-1.5 py-[3px] rounded text-[9px] font-mono font-semibold tracking-[0.14em] uppercase"
              style={{ border: '1px solid rgb(var(--accent-rgb) / 0.3)', color: 'var(--accent)' }}
            >
              Beta
            </span>
          </button>

          {/* Desktop Nav Links */}
          <div className="hidden lg:flex items-center gap-1">
            {navLinks.map((link) => (
              <button
                key={link.id}
                onClick={() => onChangeView(link.id)}
                className={[
                  'relative px-3.5 py-2 text-[0.875rem] font-medium transition-colors duration-150',
                  isActive(link.id) ? 'text-white' : 'text-slate-400 hover:text-slate-200',
                ].join(' ')}
              >
                {link.label}
                {isActive(link.id) && (
                  <MotionDiv
                    layoutId="nav-indicator"
                    className="absolute left-1/2 -bottom-[7px] w-[5px] h-[5px] -translate-x-1/2 rotate-45"
                    style={{ background: 'var(--accent)' }}
                  />
                )}
              </button>
            ))}
          </div>

          {/* Desktop Actions */}
          <div className="hidden lg:flex items-center gap-3">
            {/* Notifications */}
            {isConnected && isAuthenticated && (
              <div className="relative">
                <button
                  onClick={() => setIsNotificationsOpen(!isNotificationsOpen)}
                  className="relative p-1.5 rounded-lg text-slate-500 hover:text-slate-300 hover:bg-white/5 transition-all duration-150"
                >
                  <Bell className="w-4 h-4" />
                  {unreadCount > 0 && (
                    <span
                      className="absolute top-0.5 right-0.5 w-1.5 h-1.5 rounded-full"
                      style={{ background: 'var(--accent)', boxShadow: '0 0 6px rgb(var(--accent-rgb) / 0.7)' }}
                    />
                  )}
                </button>

                {isNotificationsOpen && (
                  <>
                    <div
                      className="fixed inset-0 z-40"
                      onClick={() => setIsNotificationsOpen(false)}
                    />
                    <MotionDiv
                      initial={{ opacity: 0, y: 8, scale: 0.97 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 8, scale: 0.97 }}
                      transition={{ duration: 0.15, ease: [0.16, 1, 0.3, 1] }}
                      className="absolute right-0 mt-2 w-80 rounded-2xl overflow-hidden z-50"
                      style={{
                        background: 'rgba(21,19,16,0.95)',
                        backdropFilter: 'blur(20px)',
                        border: '1px solid rgb(var(--line-rgb) / 0.1)',
                        boxShadow: '0 20px 60px -10px rgb(var(--shadow-rgb) / 0.8)',
                      }}
                    >
                      <div
                        className="flex justify-between items-center px-4 py-3"
                        style={{ borderBottom: '1px solid rgb(var(--line-rgb) / 0.07)' }}
                      >
                        <span className="text-sm font-semibold text-white">Notifications</span>
                        {unreadCount > 0 && (
                          <button
                            onClick={() => markAllAsRead()}
                            className="text-[11px] text-violet-400 hover:text-violet-300 font-medium"
                          >
                            Mark all read
                          </button>
                        )}
                      </div>

                      <div className="max-h-80 overflow-y-auto">
                        {notifications.length === 0 ? (
                          <div className="py-10 text-center text-slate-500 text-sm">
                            No notifications
                          </div>
                        ) : (
                          notifications.map((n) => (
                            <button
                              key={n.id}
                              onClick={() => handleNotificationClick(n.id, n.entityId, n.entityType)}
                              className={[
                                'w-full text-left px-4 py-3 transition-colors',
                                'hover:bg-white/4',
                                !n.isRead ? 'bg-white/[0.02]' : '',
                              ].join(' ')}
                              style={{ borderBottom: '1px solid rgb(var(--line-rgb) / 0.05)' }}
                            >
                              <div className="flex items-start gap-3">
                                <div
                                  className={`mt-1.5 w-1.5 h-1.5 rounded-full flex-shrink-0 ${
                                    !n.isRead ? 'bg-violet-500' : 'bg-transparent'
                                  }`}
                                />
                                <div className="min-w-0">
                                  <p className={`text-sm ${!n.isRead ? 'text-white font-medium' : 'text-slate-300'}`}>
                                    {n.title}
                                  </p>
                                  <p className="text-xs text-slate-500 mt-0.5 line-clamp-2">{n.message}</p>
                                  <p className="text-[10px] text-slate-600 mt-1">
                                    {formatDistanceToNow(new Date(n.createdAt), { addSuffix: true })}
                                  </p>
                                </div>
                              </div>
                            </button>
                          ))
                        )}
                      </div>
                    </MotionDiv>
                  </>
                )}
              </div>
            )}

            <Button variant="primary" size="sm" onClick={() => onChangeView(cta.to)}>
              {cta.label}
            </Button>

            {/* Wallet Connect */}
            <appkit-button />
          </div>

          {/* Mobile controls */}
          <div className="lg:hidden flex items-center gap-2">
            {isConnected && isAuthenticated && (
              <button
                onClick={() => setIsNotificationsOpen(!isNotificationsOpen)}
                className="relative p-2 text-slate-500 hover:text-white"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-violet-500" />
                )}
              </button>
            )}
            <appkit-button />
            <button
              onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
              className="p-2 text-slate-400 hover:text-white transition-colors"
            >
              {isMobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </div>

      {/* Mobile Menu */}
      {isMobileMenuOpen && (
        <MotionDiv
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: 'auto' }}
          exit={{ opacity: 0, height: 0 }}
          style={{ borderTop: '1px solid rgb(var(--line-rgb) / 0.07)' }}
        >
          <div className="px-4 py-3 space-y-1">
            {navLinks.map((link) => (
              <button
                key={link.id}
                onClick={() => { onChangeView(link.id); setIsMobileMenuOpen(false); }}
                className={[
                  'block w-full text-left px-3 py-2.5 rounded-lg text-sm font-medium transition-colors',
                  isActive(link.id)
                    ? 'text-white bg-white/6'
                    : 'text-slate-400 hover:text-white hover:bg-white/4',
                ].join(' ')}
              >
                {link.label}
              </button>
            ))}
            <div className="pt-2">
              <Button
                variant="primary"
                size="sm"
                className="w-full"
                onClick={() => { onChangeView(cta.to); setIsMobileMenuOpen(false); }}
              >
                {cta.label}
              </Button>
            </div>
          </div>
        </MotionDiv>
      )}
    </nav>
  );
};