import React, { Suspense, useEffect, useRef, useState } from 'react';
import { Outlet, Navigate, useLocation } from 'react-router-dom';
import { Sidebar } from './Sidebar';
import { Navbar } from './Navbar';
import { BottomNav } from './BottomNav';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { preloadAllAppRoutes } from '../../utils/routePrefetch';
import { ErrorBoundary } from '../common/ErrorBoundary';

function ContentFallback() {
  return (
    <div className="flex items-center justify-center py-20 text-slate-400">
      <div className="w-6 h-6 rounded-full border-2 border-indigo-500 border-t-transparent animate-spin" />
    </div>
  );
}

export const AppLayout = () => {
  const [mobileOpen, setMobileOpen] = useState(false);
  const { isAuthenticated, isLoading } = useAuth();
  const { isFullscreen, systemPrefs } = useTheme();
  const location = useLocation();
  const scrollContainerRef = useRef(null);

  useEffect(() => {
    if (isAuthenticated) {
      preloadAllAppRoutes();
    }
  }, [isAuthenticated]);

  useEffect(() => {
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTo({ top: 0, behavior: 'instant' });
    }
  }, [location.pathname]);

  if (isLoading) {
    return (
      <div className="h-[100dvh] flex items-center justify-center bg-fin-bg-light dark:bg-fin-bg-dark text-slate-300">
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
    <div className="relative h-[100dvh] w-full flex bg-fin-bg-light dark:bg-fin-bg-dark text-slate-800 dark:text-slate-100 overflow-hidden">
      {/* Background Ambient Glows */}
      <div className="ambient-glow" aria-hidden="true">
        <div className="ambient-circle-1" />
        <div className="ambient-circle-2" />
      </div>

      {/* Persistent / Responsive Sidebar */}
      <Sidebar mobileOpen={mobileOpen} setMobileOpen={setMobileOpen} />

      {/* Main Content Area: pinned Navbar + internally scrollable/swipeable viewport */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0 h-full z-10">
        <Navbar onToggleMobile={() => setMobileOpen(true)} />
        <div
          ref={scrollContainerRef}
          className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain touch-pan-y"
          style={{ WebkitOverflowScrolling: 'touch' }}
        >
          <main
            className={`w-full mx-auto ${
              isFullscreen ? 'max-w-[1600px]' : 'max-w-7xl'
            } ${
              systemPrefs.density === 'compact'
                ? 'p-3 sm:p-4 lg:p-5'
                : systemPrefs.density === 'spacious'
                  ? 'p-5 sm:p-8 lg:p-10'
                  : 'p-4 sm:p-6 lg:p-8'
            }`}
          >
            <ErrorBoundary resetKey={location.pathname}>
              <Suspense fallback={<ContentFallback />}>
                <Outlet />
              </Suspense>
            </ErrorBoundary>
          </main>
        </div>
        <BottomNav onOpenMore={() => setMobileOpen(true)} />
      </div>
    </div>
  );
};
