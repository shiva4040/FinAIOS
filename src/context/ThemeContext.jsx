import React, { createContext, useContext, useState, useEffect } from 'react';

const ThemeContext = createContext();

function getSystemDarkPreference() {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

function isRunningInDesktopShell() {
  if (typeof window === 'undefined') return false;
  try {
    if (window.pywebview) return true;
    if (window.location.search.includes('desktop=1')) return true;
    return sessionStorage.getItem('finaios_desktop') === '1';
  } catch {
    return false;
  }
}

export const ThemeProvider = ({ children }) => {
  const [theme, setTheme] = useState(() => {
    try {
      const stored = localStorage.getItem('finai_theme');
      if (stored === 'light' || stored === 'dark' || stored === 'system') {
        return stored;
      }
      return isRunningInDesktopShell() ? 'system' : 'light';
    } catch {
      return 'light';
    }
  });

  const [systemDark, setSystemDark] = useState(() => getSystemDarkPreference());

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e) => setSystemDark(e.matches);
    if (mq.addEventListener) {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    mq.addListener(onChange);
    return () => mq.removeListener(onChange);
  }, []);

  const resolvedTheme = theme === 'system' ? (systemDark ? 'dark' : 'light') : theme;

  useEffect(() => {
    try {
      localStorage.setItem('finai_theme', theme);
      if (resolvedTheme === 'dark') {
        document.documentElement.classList.add('dark');
        document.documentElement.classList.remove('light');
      } else {
        document.documentElement.classList.remove('dark');
        document.documentElement.classList.add('light');
      }
    } catch (e) {
      console.error(e);
    }
  }, [theme, resolvedTheme]);

  const toggleTheme = () => {
    setTheme(resolvedTheme === 'dark' ? 'light' : 'dark');
  };

  return (
    <ThemeContext.Provider
      value={{
        theme,
        resolvedTheme,
        setTheme,
        toggleTheme,
        isDark: resolvedTheme === 'dark',
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
};

export const useTheme = () => useContext(ThemeContext);
