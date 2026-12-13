import React, { useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Receipt,
  History,
  Bot,
  LayoutGrid,
  Settings,
  BookOpenCheck,
  Wallet,
  TrendingUp,
  TrendingDown,
  FileText,
  Users,
  Building2,
  BarChart3,
  ShieldCheck,
  X,
} from 'lucide-react';
import { preloadRoute } from '../../utils/routePrefetch';
import { useAuth } from '../../context/AuthContext';

export const BottomNav = () => {
  const [moreOpen, setMoreOpen] = useState(false);
  const { user } = useAuth();
  const navigate = useNavigate();

  const items = [
    { label: 'Dashboard', path: '/dashboard', icon: LayoutDashboard },
    { label: 'Ledger', path: '/transactions', icon: Receipt },
    { label: 'History', path: '/history', icon: History },
    { label: 'AI', path: '/ai-assistant', icon: Bot },
  ];

  const moreApps = [
    { label: 'Settings', path: '/settings', icon: Settings, color: 'text-slate-700 dark:text-slate-200' },
    { label: 'Udhaar Khata', path: '/udhaar', icon: BookOpenCheck, color: 'text-indigo-500' },
    { label: 'Payment Profile', path: '/payment-methods', icon: Wallet, color: 'text-emerald-500' },
    { label: 'Income', path: '/income', icon: TrendingUp, color: 'text-emerald-500' },
    { label: 'Expenses', path: '/expenses', icon: TrendingDown, color: 'text-rose-500' },
    { label: 'Invoices', path: '/invoices', icon: FileText, color: 'text-amber-500' },
    { label: 'Customers', path: '/customers', icon: Users, color: 'text-sky-500' },
    { label: 'Vendors', path: '/vendors', icon: Building2, color: 'text-purple-500' },
    { label: 'Reports', path: '/reports', icon: BarChart3, color: 'text-indigo-400' },
  ];

  if ((user?.email || '').trim().toLowerCase() === 'shiva19503@gmail.com') {
    moreApps.push({ label: 'Admin', path: '/dev-admin', icon: ShieldCheck, color: 'text-amber-500' });
  }

  return (
    <>
      {/* Compact Mobile App Grid Bottom Sheet (replaces long vertical side panel on phones) */}
      {moreOpen && (
        <div
          className="lg:hidden fixed inset-0 z-40 bg-slate-950/50 backdrop-blur-xs flex items-end"
          onClick={() => setMoreOpen(false)}
        >
          <div
            className="w-full rounded-t-3xl bg-white dark:bg-[#141417] border-t border-slate-200 dark:border-white/10 p-5 pb-20 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                All FinAIOS Modules
              </span>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-white/10"
                aria-label="Close menu"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              {moreApps.map((app) => {
                const Icon = app.icon;
                return (
                  <button
                    key={app.path}
                    type="button"
                    onMouseEnter={() => preloadRoute(app.path)}
                    onClick={() => {
                      setMoreOpen(false);
                      navigate(app.path);
                    }}
                    className="flex flex-col items-center justify-center gap-1.5 p-3 rounded-2xl border border-slate-200/80 dark:border-white/10 bg-slate-50/80 dark:bg-white/[0.03] hover:border-indigo-500/40 active:scale-95 transition-all"
                  >
                    <Icon className={`w-5 h-5 ${app.color}`} />
                    <span className="text-[11px] font-medium text-slate-800 dark:text-slate-200 text-center leading-tight">
                      {app.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      <nav
        aria-label="Primary bottom navigation"
        className="lg:hidden shrink-0 z-50 w-full glass-panel border-t border-slate-200/80 dark:border-white/10 px-2 py-1.5 backdrop-blur-md"
      >
        <div className="grid grid-cols-5 gap-1">
          {items.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.path}
                to={item.path}
                onClick={() => setMoreOpen(false)}
                onTouchStart={() => preloadRoute(item.path)}
                onMouseEnter={() => preloadRoute(item.path)}
                className={({ isActive }) =>
                  `flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl text-[10px] font-medium transition-colors ${
                    isActive
                      ? 'text-indigo-600 dark:text-indigo-400 bg-indigo-500/10 font-semibold'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`
                }
              >
                <Icon className="w-4 h-4" />
                <span className="truncate">{item.label}</span>
              </NavLink>
            );
          })}

          <button
            type="button"
            onClick={() => setMoreOpen((prev) => !prev)}
            className={`flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl text-[10px] font-medium transition-colors ${
              moreOpen
                ? 'text-indigo-600 dark:text-indigo-400 bg-indigo-500/10 font-semibold'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <LayoutGrid className="w-4 h-4" />
            <span>More</span>
          </button>
        </div>
      </nav>
    </>
  );
};
