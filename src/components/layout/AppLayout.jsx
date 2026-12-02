import React, { useState } from 'react';
import { Outlet, Navigate } from 'react-router-dom';
import { Sidebar } from './Sidebar';
import { Navbar } from './Navbar';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';

export const AppLayout = () => {
  const [mobileOpen, setMobileOpen] = useState(false);
  const { isAuthenticated, isLoading } = useAuth();
  const { isFullscreen, systemPrefs } = useTheme();

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-fin-bg-light dark:bg-fin-bg-dark text-slate-300">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 rounded-full border-2 border-indigo-500 border-t-transparent animate-spin" />
          <span className="text-xs font-medium tracking-wide text-slate-400">
            Loading workspace...
          </span>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  return (
    <div className="relative min-h-screen flex bg-fin-bg-light dark:bg-fin-bg-dark text-slate-800 dark:text-slate-100 overflow-x-hidden">
      {/* Background Ambient Glows */}
      <div className="ambient-glow" aria-hidden="true">
        <div className="ambient-circle-1" />
        <div className="ambient-circle-2" />
      </div>

      {/* Persistent / Responsive Sidebar */}
      <Sidebar mobileOpen={mobileOpen} setMobileOpen={setMobileOpen} />

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 z-10">
        <Navbar onToggleMobile={() => setMobileOpen(true)} />
        <main
          className={`flex-1 w-full mx-auto animate-fade-in ${
            isFullscreen ? 'max-w-[1600px]' : 'max-w-7xl'
          } ${
            systemPrefs.density === 'compact'
              ? 'p-3 sm:p-4 lg:p-5'
              : systemPrefs.density === 'spacious'
                ? 'p-5 sm:p-8 lg:p-10'
                : 'p-4 sm:p-6 lg:p-8'
          }`}
        >
          <Outlet />
        </main>
      </div>
    </div>
  );
};
