import React from 'react';
import { NavLink } from 'react-router-dom';
import { LayoutDashboard, Receipt, History, Bot, Menu } from 'lucide-react';
import { preloadRoute } from '../../utils/routePrefetch';

export const BottomNav = ({ onOpenMore }) => {
  const items = [
    { label: 'Dashboard', path: '/dashboard', icon: LayoutDashboard },
    { label: 'Ledger', path: '/transactions', icon: Receipt },
    { label: 'History', path: '/history', icon: History },
    { label: 'AI', path: '/ai-assistant', icon: Bot },
  ];

  return (
    <nav
      aria-label="Primary bottom navigation"
      className="lg:hidden shrink-0 z-30 w-full glass-panel border-t border-slate-200/80 dark:border-white/10 px-2 py-1.5 backdrop-blur-md"
    >
      <div className="grid grid-cols-5 gap-1">
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.path}
              to={item.path}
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
          onClick={onOpenMore}
          className="flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl text-[10px] font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 transition-colors"
        >
          <Menu className="w-4 h-4" />
          <span>More</span>
        </button>
      </div>
    </nav>
  );
};
