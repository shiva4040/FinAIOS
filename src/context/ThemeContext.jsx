import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import {
  detectClientOS,
  isDesktopShellEnvironment,
  loadSystemPrefs,
  OS_PROFILES,
  resolveEffectiveSkin,
  saveSystemPrefs,
} from '../utils/systemProfile';
import { translateKey } from '../i18n/translations';

const ThemeContext = createContext();

function getSystemDarkPreference() {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export const ThemeProvider = ({ children }) => {
  const isDesktopApp = isDesktopShellEnvironment();

  const [language, setLanguageState] = useState(() => {
    try {
      const saved = localStorage.getItem('finai_lang');
      return saved && saved.toLowerCase().startsWith('hi') ? 'hi' : saved || 'en';
    } catch {
      return 'en';
    }
  });

  const setAppLanguage = useCallback((nextLang) => {
    const clean = nextLang || 'en';
    setLanguageState(clean);
    try {
      localStorage.setItem('finai_lang', clean);
      document.documentElement.lang = clean.startsWith('hi') ? 'hi' : 'en';
    } catch {
      // ignore storage failure
    }
  }, []);

  const t = useCallback((key) => translateKey(language, key), [language]);

  const [theme, setTheme] = useState(() => {
    try {
      const stored = localStorage.getItem('finai_theme');
      if (stored === 'light' || stored === 'dark' || stored === 'night' || stored === 'system') {
        return stored;
      }
      return 'light';
    } catch {
      return 'light';
    }
  });

  const [nightWarmth, setNightWarmthState] = useState(() => {
    try {
      const saved = Number(localStorage.getItem('finai_night_warmth'));
      return Number.isFinite(saved) && saved >= 10 && saved <= 100 ? saved : 45;
    } catch {
      return 45;
    }
  });

  const setNightWarmth = useCallback((val) => {
    const clamped = Math.max(10, Math.min(100, Number(val) || 45));
    setNightWarmthState(clamped);
    try {
      localStorage.setItem('finai_night_warmth', String(clamped));
    } catch {
      // ignore storage error
    }
  }, []);

  const [systemDark, setSystemDark] = useState(() => getSystemDarkPreference());
  const [systemPrefs, setSystemPrefs] = useState(() => loadSystemPrefs());
  const [isFullscreen, setIsFullscreen] = useState(() => loadSystemPrefs().launch_mode === 'fullscreen');
  const [systemProfile, setSystemProfile] = useState(() => {
    const detectedOs = detectClientOS();
    const meta = OS_PROFILES[detectedOs] || OS_PROFILES.windows;
    return {
      os: detectedOs,
      platform_label: meta.label,
      desktop_env: meta.subtitle,
      is_native_shell: false,
    };
  });

  useEffect(() => {
    let active = true;
    const hydrateFromNativeBridge = async () => {
      try {
        const api = window.pywebview?.api;
        if (!api?.get_system_profile) return;
        const prof = await api.get_system_profile();
        if (!active || !prof) return;
        setSystemProfile((prev) => ({ ...prev, ...prof, is_native_shell: true }));
        if (typeof prof.is_fullscreen === 'boolean') {
          setIsFullscreen(prof.is_fullscreen);
        }
        setSystemPrefs((prev) => {
          const merged = {
            ...prev,
            ...(prof.launch_mode ? { launch_mode: prof.launch_mode } : {}),
            ...(typeof prof.frameless === 'boolean' ? { frameless: prof.frameless } : {}),
            ...(prof.ui_skin ? { ui_skin: prof.ui_skin } : {}),
            ...(prof.density ? { density: prof.density } : {}),
          };
          saveSystemPrefs(merged);
          return merged;
        });
      } catch {
        // Ignore bridge timing errors
      }
    };

    hydrateFromNativeBridge();
    window.addEventListener('pywebviewready', hydrateFromNativeBridge);
    return () => {
      active = false;
      window.removeEventListener('pywebviewready', hydrateFromNativeBridge);
    };
  }, []);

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

  useEffect(() => {
    const syncDocFullscreen = () => {
      if (!window.pywebview?.api) {
        setIsFullscreen(Boolean(document.fullscreenElement));
      }
    };
    const onLangEvent = (ev) => {
      if (ev?.detail) setAppLanguage(ev.detail);
    };
    document.addEventListener('fullscreenchange', syncDocFullscreen);
    window.addEventListener('finai:lang', onLangEvent);
    return () => {
      document.removeEventListener('fullscreenchange', syncDocFullscreen);
      window.removeEventListener('finai:lang', onLangEvent);
    };
  }, [setAppLanguage]);

  const resolvedTheme = theme === 'system' ? (systemDark ? 'dark' : 'light') : theme;
  const effectiveSkin = resolveEffectiveSkin(systemProfile.os, systemPrefs.ui_skin);

  useEffect(() => {
    try {
      localStorage.setItem('finai_theme', theme);
      const root = document.documentElement;
      root.classList.remove('dark', 'light', 'night');
      if (resolvedTheme === 'night') {
        root.classList.add('dark', 'night');
      } else if (resolvedTheme === 'dark') {
        root.classList.add('dark');
      } else {
        root.classList.add('light');
      }
      root.dataset.os = systemProfile.os;
      root.dataset.skin = effectiveSkin;
      root.dataset.density = systemPrefs.density;
      root.dataset.borderless = String(Boolean(systemPrefs.frameless));
      root.dataset.fullscreen = String(Boolean(isFullscreen));
      root.style.setProperty('--night-warmth-alpha', ((nightWarmth / 100) * 0.26).toFixed(3));
    } catch (e) {
      console.error(e);
    }
  }, [theme, resolvedTheme, nightWarmth, systemProfile.os, effectiveSkin, systemPrefs.density, systemPrefs.frameless, isFullscreen]);

  const toggleFullscreen = useCallback(async () => {
    try {
      const api = window.pywebview?.api;
      if (api?.toggle_fullscreen) {
        const res = await api.toggle_fullscreen();
        if (typeof res?.is_fullscreen === 'boolean') {
          setIsFullscreen(res.is_fullscreen);
        } else {
          setIsFullscreen((v) => !v);
        }
        return;
      }
      if (document.fullscreenElement) {
        await document.exitFullscreen();
        setIsFullscreen(false);
      } else if (document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
        setIsFullscreen(true);
      }
    } catch {
      setIsFullscreen((v) => !v);
    }
  }, []);

  useEffect(() => {
    const onKeyDown = (e) => {
      const isMacFs = (e.metaKey && e.ctrlKey && e.key.toLowerCase() === 'f');
      if (e.key === 'F11' || isMacFs) {
        e.preventDefault();
        toggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [toggleFullscreen]);

  const updateSystemPrefs = useCallback(async (patch) => {
    let updated = null;
    setSystemPrefs((prev) => {
      updated = { ...prev, ...patch };
      saveSystemPrefs(updated);
      return updated;
    });
    if (patch?.launch_mode === 'fullscreen') setIsFullscreen(true);
    if (patch?.launch_mode && patch.launch_mode !== 'fullscreen') setIsFullscreen(false);
    try {
      const api = window.pywebview?.api;
      if (api?.update_window_preferences && updated) {
        const res = await api.update_window_preferences(updated);
        if (typeof res?.is_fullscreen === 'boolean') {
          setIsFullscreen(res.is_fullscreen);
        }
      }
    } catch {
      // ignore if outside pywebview
    }
  }, []);

  const minimizeWindow = useCallback(() => {
    window.pywebview?.api?.minimize?.();
  }, []);

  const toggleMaximizeWindow = useCallback(async () => {
    const res = await window.pywebview?.api?.toggle_maximize?.();
    if (typeof res?.is_fullscreen === 'boolean') {
      setIsFullscreen(res.is_fullscreen);
    }
  }, []);

  const closeWindow = useCallback(() => {
    if (window.pywebview?.api?.close) {
      window.pywebview.api.close();
    } else {
      window.close();
    }
  }, []);

  const toggleTheme = () => {
    const order = ['light', 'dark', 'night'];
    const idx = order.indexOf(resolvedTheme);
    setTheme(order[(idx + 1) % order.length]);
  };

  return (
    <ThemeContext.Provider
      value={{
        theme,
        resolvedTheme,
        setTheme,
        toggleTheme,
        isDark: resolvedTheme === 'dark' || resolvedTheme === 'night',
        isNightVision: resolvedTheme === 'night',
        nightWarmth,
        setNightWarmth,
        language,
        setAppLanguage,
        t,
        isDesktopApp,
        systemProfile,
        systemPrefs,
        effectiveSkin,
        isFullscreen,
        updateSystemPrefs,
        toggleFullscreen,
        minimizeWindow,
        toggleMaximizeWindow,
        closeWindow,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
};

export const useTheme = () => useContext(ThemeContext);
