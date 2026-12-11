import React, { useState, useEffect, useCallback } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useFinance } from '../../context/FinanceContext';
import { NotificationsDropdown } from './NotificationsDropdown';
import { GlobalSearchModal } from '../common/GlobalSearchModal';
import { billingApi } from '../../api/billing';
import { systemApi } from '../../api/system';
import { apiClient } from '../../api/client';
import {
  Search,
  Bell,
  Sun,
  Moon,
  Menu,
  Plus,
  Sparkles,
  Receipt,
  FileText,
  UserPlus,
  Crown,
  Download,
  ChevronLeft,
  ChevronRight,
  Eye,
} from 'lucide-react';

export const Navbar = ({ onToggleMobile }) => {
  const { user } = useAuth();
  const { resolvedTheme, toggleTheme, t } = useTheme();
  const { notifications, userSettings } = useFinance();
  const navigate = useNavigate();

  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isNotifOpen, setIsNotifOpen] = useState(false);
  const [isNewMenuOpen, setIsNewMenuOpen] = useState(false);
  const [planInfo, setPlanInfo] = useState(null);
  const [updateInfo, setUpdateInfo] = useState(null);

  const closeNotifications = useCallback(() => {
    setIsNotifOpen(false);
  }, []);

  const unreadCount = notifications.filter((n) => !n.is_read && !n.read).length;

  useEffect(() => {
    if (!apiClient.getToken()) return;
    let active = true;
    billingApi
      .getPlans()
      .then((res) => {
        if (active) setPlanInfo(res);
      })
      .catch(() => {});
    systemApi
      .checkUpdates(false)
      .then((res) => {
        if (active) setUpdateInfo(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [user?.id, userSettings?.plan_tier]);

  // Keyboard shortcut Cmd/Ctrl + K for search
  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsSearchOpen(true);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  return (
    <>
      <header className="shrink-0 z-30 w-full glass-panel border-b border-slate-200/80 dark:border-white/10 px-4 sm:px-6 lg:px-8 py-3.5 backdrop-blur-md">
        <div className="flex items-center justify-between gap-3 sm:gap-4">
          {/* Left: Mobile hamburger, Back/Forward navigation & Global Search Trigger */}
          <div className="flex items-center gap-2 sm:gap-3 flex-1 min-w-0 max-w-xl">
            <button
              onClick={onToggleMobile}
              className="lg:hidden p-2 rounded-xl text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/5 transition-colors shrink-0"
              aria-label="Open sidebar"
            >
              <Menu className="w-5 h-5" />
            </button>

            {/* Back / Forward Corner Navigation Buttons */}
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => navigate(-1)}
                title="Back"
                aria-label="Go back"
                className="p-2 rounded-xl text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/5 border border-transparent hover:border-slate-200/70 dark:hover:border-white/10 transition-colors"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => navigate(1)}
                title="Forward"
                aria-label="Go forward"
                className="p-2 rounded-xl text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/5 border border-transparent hover:border-slate-200/70 dark:hover:border-white/10 transition-colors"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {/* Omnisearch trigger button */}
            <button
              onClick={() => setIsSearchOpen(true)}
              className="w-full max-w-md flex items-center justify-between px-3 sm:px-3.5 py-2 rounded-xl glass-input text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 hover:border-indigo-500/40 transition-all text-xs group min-w-0"
            >
              <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 truncate">
                <Search className="w-4 h-4 text-slate-400 group-hover:text-indigo-500 transition-colors shrink-0" />
                <span className="hidden sm:inline truncate">{t('searchPlaceholder')}</span>
                <span className="sm:hidden truncate">{t('searchPlaceholder')}</span>
              </div>
              <div className="hidden sm:flex items-center gap-1 font-mono text-[10px] text-slate-500 dark:text-slate-400 bg-slate-200/50 dark:bg-white/5 px-2 py-0.5 rounded border border-slate-300/60 dark:border-white/10 shrink-0 ml-2">
                <span>⌘</span>K
              </div>
            </button>
          </div>

          {/* Right: Quick actions, notifications, theme toggle, profile */}
          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            {/* Quick "+ New" Dropdown */}
            <div className="relative">
              <button
                onClick={() => setIsNewMenuOpen(!isNewMenuOpen)}
                className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white shadow-sm shadow-indigo-600/30 transition-all"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{t('quickAdd')}</span>
              </button>

              {isNewMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setIsNewMenuOpen(false)}
                  />
                  <div className="absolute right-0 mt-2 w-48 glass-panel rounded-xl border border-slate-200 dark:border-white/10 shadow-2xl p-1.5 z-50 animate-fade-in text-xs bg-white dark:bg-slate-900">
                    <button
                      onClick={() => {
                        navigate('/transactions', { state: { openAddModal: true } });
                        setIsNewMenuOpen(false);
                      }}
                      className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-slate-700 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-white hover:bg-indigo-50 dark:hover:bg-white/5 transition-colors text-left"
                    >
                      <Receipt className="w-4 h-4 text-emerald-500" />
                      <span>Add Transaction</span>
                    </button>
                    <button
                      onClick={() => {
                        navigate('/invoices/create');
                        setIsNewMenuOpen(false);
                      }}
                      className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-slate-700 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-white hover:bg-indigo-50 dark:hover:bg-white/5 transition-colors text-left"
                    >
                      <FileText className="w-4 h-4 text-sky-500" />
                      <span>Create Invoice</span>
                    </button>
                    <button
                      onClick={() => {
                        navigate('/customers', { state: { openAddModal: true } });
                        setIsNewMenuOpen(false);
                      }}
                      className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-slate-700 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-white hover:bg-indigo-50 dark:hover:bg-white/5 transition-colors text-left"
                    >
                      <UserPlus className="w-4 h-4 text-indigo-500" />
                      <span>Add Customer</span>
                    </button>
                  </div>
                </>
              )}
            </div>

            {/* Auto-Update Available Pill */}
            {updateInfo?.update_available && (
              <button
                type="button"
                onClick={() => navigate('/settings/updates')}
                className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 transition-all"
                title={`Install FinAIOS v${updateInfo.latest_version}`}
              >
                <Download className="w-3.5 h-3.5" />
                <span>Update v{updateInfo.latest_version}</span>
              </button>
            )}

            {/* Plan Tier Pill */}
            <NavLink
              to="/settings/plans"
              className={`hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-semibold border transition-all ${
                (planInfo?.current_tier || 'basic') === 'gold'
                  ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/35 hover:bg-amber-500/25'
                  : (planInfo?.current_tier || 'basic') === 'pro'
                    ? 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/35 hover:bg-indigo-500/25'
                    : 'bg-slate-100 dark:bg-white/5 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-white/10 hover:border-indigo-400/50'
              }`}
              title="Manage Plan & Pro Tokens"
            >
              <Crown className="w-3.5 h-3.5" />
              <span>{planInfo?.current_label || 'Basic'}</span>
            </NavLink>

            {/* AI Assistant Quick Pill (visible on xl screens to prevent 1024px collision) */}
            <NavLink
              to="/ai-assistant"
              className="hidden xl:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold glass-subtle hover:bg-indigo-50 dark:hover:bg-indigo-500/10 text-indigo-600 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-500/30 transition-all hover:scale-[1.02]"
            >
              <Sparkles className="w-3.5 h-3.5 text-indigo-500 dark:text-indigo-400 animate-pulse" />
              <span>{t('copilotPill')}</span>
            </NavLink>

            {/* Triple-State Theme Switch: Light -> Pure Obsidian -> Night Vision */}
            <button
              onClick={toggleTheme}
              className="p-2 rounded-xl text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/5 transition-colors"
              title={`Theme: ${
                resolvedTheme === 'night'
                  ? 'Night Vision (click for Light)'
                  : resolvedTheme === 'dark'
                    ? 'Pure Obsidian (click for Night Vision)'
                    : 'Light Mode (click for Pure Obsidian)'
              }`}
              aria-label="Toggle theme"
            >
              {resolvedTheme === 'night' ? (
                <Eye className="w-4 h-4 text-emerald-400" />
              ) : resolvedTheme === 'dark' ? (
                <Moon className="w-4 h-4 text-zinc-200" />
              ) : (
                <Sun className="w-4 h-4 text-amber-500" />
              )}
            </button>

            {/* Notifications Menu Trigger */}
            <div className="relative">
              <button
                onClick={() => setIsNotifOpen(!isNotifOpen)}
                className="relative p-2 rounded-xl text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/5 transition-colors"
                aria-label="View notifications"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-rose-500 ring-2 ring-white dark:ring-slate-900 animate-pulse" />
                )}
              </button>

              <NotificationsDropdown
                isOpen={isNotifOpen}
                onClose={closeNotifications}
              />
            </div>

            {/* User Profile Avatar */}
            <NavLink
              to="/settings/profile"
              className="flex items-center gap-2 pl-2 border-l border-slate-200 dark:border-white/10 group"
            >
              {user?.avatar_url || user?.avatar ? (
                <img
                  src={user.avatar_url || user.avatar}
                  alt={user?.name || 'User'}
                  className="w-8 h-8 rounded-xl object-cover ring-1 ring-slate-200 dark:ring-white/10 group-hover:ring-indigo-400 transition-all"
                />
              ) : (
                <div className="w-8 h-8 rounded-xl bg-indigo-50 dark:bg-indigo-600/20 border border-indigo-200 dark:border-indigo-500/30 flex items-center justify-center text-xs font-bold text-indigo-700 dark:text-indigo-400 uppercase group-hover:border-indigo-400 transition-all">
                  {(user?.name || user?.email || 'U').slice(0, 2)}
                </div>
              )}
            </NavLink>
          </div>
        </div>
      </header>

      {/* Global Omnisearch Modal */}
      <GlobalSearchModal
        isOpen={isSearchOpen}
        onClose={() => setIsSearchOpen(false)}
      />
    </>
  );
};
