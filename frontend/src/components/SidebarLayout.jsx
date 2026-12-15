import { useEffect, useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import {
  AudioLines,
  BarChart3,
  ChevronRight,
  Compass,
  History,
  Home,
  Menu,
  MessageSquare,
  Plus,
  Settings,
  Users,
  Wand2,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { api } from '../services/api';

const NAV_ITEMS = [
  { to: '/dashboard', label: 'Home', mobileLabel: 'Home', icon: Home },
  { to: '/chat', label: 'Main Chat', mobileLabel: 'Chat', icon: MessageSquare },
  { to: '/collaborators', label: 'Collaborators', mobileLabel: 'Team', icon: Users },
  { to: '/prompt-improver', label: 'Smart Prompt Improver', mobileLabel: 'Improver', icon: Wand2 },
  { to: '/history', label: 'Chat History', mobileLabel: 'History', icon: History },
  { to: '/voice', label: 'Voice AI Assistant', mobileLabel: 'Voice', icon: AudioLines },
  { to: '/tools', label: 'Explore AI Tools', mobileLabel: 'Tools', icon: Compass },
  { to: '/analytics', label: 'Topic Analytics & Insights', mobileLabel: 'Insights', icon: BarChart3 },
  { to: '/settings', label: 'Profile & Settings', mobileLabel: 'Settings', icon: Settings },
];

export default function SidebarLayout({ children }) {
  const { user, profile, syncError, refreshBackendUser } = useAuth();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [backendStatus, setBackendStatus] = useState(null);

  useEffect(() => {
    let cancelled = false;
    let timerId = null;

    const checkHealth = () => {
      api
        .health()
        .then((h) => {
          if (cancelled) return;
          setBackendStatus(h);
          if (h?.status === 'ok' && syncError && refreshBackendUser) {
            refreshBackendUser();
          }
          if (h?.status !== 'ok' || !h?.mongodb_connected || syncError) {
            timerId = window.setTimeout(checkHealth, 4000);
          }
        })
        .catch(() => {
          if (cancelled) return;
          setBackendStatus({ status: 'offline' });
          timerId = window.setTimeout(checkHealth, 4000);
        });
    };

    checkHealth();
    return () => {
      cancelled = true;
      if (timerId) window.clearTimeout(timerId);
    };
  }, [syncError]);

  const displayName = profile?.display_name || user?.displayName || user?.email?.split('@')[0] || 'Luffy User';
  const email = profile?.email || user?.email || '';
  const avatarSrc = profile?.photo_url || user?.photoURL || '/assets/default-avatar.jpg';

  const handleNewChat = () => {
    setMobileOpen(false);
    navigate('/chat');
  };

  return (
    <div className="bg-background text-on-background font-body min-h-screen flex flex-col lg:flex-row">
      {/* Mobile Top Header */}
      <header className="lg:hidden sticky top-0 z-30 flex items-center justify-between px-gutter-md py-3 bg-surface/95 backdrop-blur-md border-b border-outline-variant">
        <Link to="/dashboard" className="flex items-center gap-gutter-sm">
          <img
            src="/assets/luffy-logo.jpg"
            alt="Luffy AI Logo"
            className="w-8 h-8 rounded-md object-cover bg-on-background border border-primary/30"
          />
          <span className="font-headline text-headline-sm text-on-surface">Luffy AI</span>
        </Link>
        <button
          type="button"
          onClick={() => setMobileOpen((prev) => !prev)}
          aria-label={mobileOpen ? 'Close navigation' : 'Open navigation'}
          className="w-10 h-10 rounded-full bg-surface-container flex items-center justify-center text-on-surface border border-outline-variant"
        >
          {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </header>

      {/* Mobile backdrop */}
      {mobileOpen && (
        <div
          className="lg:hidden fixed inset-0 z-30 bg-black/60 backdrop-blur-sm"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* Global Sidebar Navigation */}
      <aside
        className={`${
          mobileOpen ? 'flex fixed inset-y-0 left-0 z-40' : 'hidden'
        } lg:flex flex-col justify-between w-64 shrink-0 bg-surface border-r border-outline-variant min-h-screen p-gutter-md lg:sticky lg:top-0 lg:h-screen overflow-y-auto`}
      >
        <div className="flex flex-col gap-gutter-lg">
          {/* Brand */}
          <div className="flex items-center justify-between px-gutter-xs pt-1">
            <Link to="/dashboard" onClick={() => setMobileOpen(false)} className="flex items-center gap-gutter-sm">
              <img
                src="/assets/luffy-logo.jpg"
                alt="Luffy AI Logo"
                className="w-9 h-9 rounded-md object-cover bg-on-background border border-primary/30 shrink-0"
              />
              <span className="font-headline text-headline-sm text-on-surface">Luffy AI</span>
            </Link>
            <span className="px-2 py-0.5 rounded-full bg-primary-container text-on-primary-container font-label text-label-sm">
              {profile?.plan?.toUpperCase() || 'PRO'}
            </span>
          </div>

          {/* New Chat CTA */}
          <button
            type="button"
            onClick={handleNewChat}
            className="w-full inline-flex items-center justify-center gap-gutter-sm px-gutter-md py-2.5 rounded-md bg-gradient-to-r from-primary to-secondary text-on-primary font-label hover:opacity-90 active:scale-95 transition-transform duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
          >
            <Plus className="w-4 h-4" />
            <span className="text-label-lg">New Chat</span>
          </button>

          {/* Primary Nav */}
          <nav aria-label="Primary Navigation" className="flex flex-col gap-gutter-xs">
            {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                onClick={() => setMobileOpen(false)}
                className={({ isActive }) =>
                  `flex items-center gap-gutter-sm px-3 py-2.5 rounded-md font-label transition-colors duration-state-change ${
                    isActive
                      ? 'bg-primary-container text-on-primary-container'
                      : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high'
                  }`
                }
              >
                <Icon className="w-[18px] h-[18px] shrink-0" />
                <span className="text-label-lg truncate">{label}</span>
              </NavLink>
            ))}
          </nav>
        </div>

        {/* Backend Connection Status + User Profile Footer */}
        <div className="flex flex-col gap-2 mt-gutter-lg">
          {syncError && (
            <div className="px-2.5 py-1.5 rounded-md bg-error/15 border border-error/50 text-label-sm text-error">
              Auth Sync: {syncError}
            </div>
          )}
          <div className="flex items-center justify-between px-2.5 py-1.5 rounded-md bg-surface-container-low border border-outline-variant/60 text-label-sm">
            <span className="flex items-center gap-1.5 text-on-surface-variant">
              <span
                className={`w-2 h-2 rounded-full ${
                  backendStatus?.status === 'ok' && backendStatus?.gemini_configured && backendStatus?.mongodb_connected
                    ? 'bg-success'
                    : backendStatus?.status === 'ok'
                    ? 'bg-warning'
                    : 'bg-error'
                }`}
              />
              <span>
                {backendStatus?.status === 'ok'
                  ? backendStatus.mongodb_connected
                    ? backendStatus.gemini_model || 'API Connected'
                    : backendStatus.mongodb_error?.includes('Environment Variables') || !backendStatus.mongodb_configured
                    ? 'DB Env Not Set'
                    : 'Atlas DB Blocked'
                  : backendStatus
                  ? 'Backend Offline'
                  : 'Checking API...'}
              </span>
            </span>
            {backendStatus?.mongodb_connected ? (
              <span className="text-primary font-label">
                {backendStatus.mongodb_mode === 'local' ? 'Local DB' : 'Atlas Live'}
              </span>
            ) : backendStatus?.mongodb_error ? (
              <span className="text-error font-label" title={backendStatus.mongodb_error}>
                {backendStatus.mongodb_error.includes('Environment Variables') ? 'Check Env' : 'Check IP'}
              </span>
            ) : null}
          </div>

          <Link
            to="/settings"
            onClick={() => setMobileOpen(false)}
            className="flex items-center gap-gutter-sm p-2.5 rounded-lg bg-surface-container border border-outline-variant hover:border-primary transition-colors duration-state-change"
          >
            <img
              src={avatarSrc}
              alt={displayName}
              onError={(e) => {
                e.currentTarget.src = '/assets/default-avatar.jpg';
              }}
              className="w-9 h-9 rounded-full object-cover shrink-0 border border-outline-variant"
            />
            <div className="flex flex-col min-w-0 flex-1">
              <span className="font-label text-label-md text-on-surface truncate">{displayName}</span>
              <span className="text-body-sm text-on-surface-variant truncate">{email}</span>
            </div>
            <ChevronRight className="w-4 h-4 text-on-surface-variant shrink-0" />
          </Link>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col min-h-screen">{children}</div>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile Navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-surface/95 backdrop-blur-md border-t border-outline-variant flex items-center justify-around py-2 px-1"
      >
        {NAV_ITEMS.slice(0, 5).map(({ to, mobileLabel, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            className={({ isActive }) =>
              `flex flex-col items-center gap-0.5 px-2 py-1 ${
                isActive ? 'text-primary' : 'text-on-surface-variant'
              }`
            }
          >
            <Icon className="w-[18px] h-[18px]" />
            <span className="text-label-sm">{mobileLabel}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
