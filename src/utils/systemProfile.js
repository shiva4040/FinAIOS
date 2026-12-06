const PREFS_KEY = 'finaios_system_prefs';

export const DEFAULT_SYSTEM_PREFS = {
  launch_mode: 'fullscreen',
  frameless: false,
  ui_skin: 'auto',
  density: 'comfortable',
};

export const OS_PROFILES = {
  windows: {
    id: 'windows',
    label: 'Windows',
    skinName: 'Windows Fluent',
    controlsSide: 'right',
    fullscreenShortcut: 'F11',
    subtitle: 'Windows 11 Fluent borderless frame & snap controls',
  },
  macos: {
    id: 'macos',
    label: 'macOS',
    skinName: 'macOS Vibrancy',
    controlsSide: 'left',
    fullscreenShortcut: '⌃⌘F',
    subtitle: 'Apple Aqua frosted vibrancy & traffic-light controls',
  },
  linux: {
    id: 'linux',
    label: 'Linux',
    skinName: 'Linux GTK Adwaita',
    controlsSide: 'right',
    fullscreenShortcut: 'F11',
    subtitle: 'GTK headerbar chrome integrated with desktop theme',
  },
  android: {
    id: 'android',
    label: 'Android',
    skinName: 'Android Material 3',
    controlsSide: 'none',
    fullscreenShortcut: 'Edge-to-Edge',
    subtitle: 'Kotlin native WebView & Material DayNight adaptation',
  },
  ios: {
    id: 'ios',
    label: 'iOS',
    skinName: 'iOS Native Sheet',
    controlsSide: 'none',
    fullscreenShortcut: 'Safe Area',
    subtitle: 'Swift WKWebView & iOS automatic Light/Dark integration',
  },
};

export function detectClientOS() {
  if (typeof navigator === 'undefined') return 'windows';
  const ua = `${navigator.userAgent} ${navigator.platform || ''}`.toLowerCase();
  if (ua.includes('android')) return 'android';
  if (ua.includes('iphone') || ua.includes('ipad') || ua.includes('ipod')) return 'ios';
  if (ua.includes('mac')) return 'macos';
  if (ua.includes('win')) return 'windows';
  if (ua.includes('linux') || ua.includes('x11')) return 'linux';
  return 'windows';
}

export function isDesktopShellEnvironment() {
  if (typeof window === 'undefined') return false;
  try {
    if (window.pywebview) return true;
    if (window.location.search.includes('desktop=1')) return true;
    return sessionStorage.getItem('finaios_desktop') === '1';
  } catch {
    return false;
  }
}

export function loadSystemPrefs() {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return { ...DEFAULT_SYSTEM_PREFS };
    const parsed = JSON.parse(raw);
    return {
      launch_mode: ['fullscreen', 'maximized', 'windowed'].includes(parsed.launch_mode)
        ? parsed.launch_mode
        : DEFAULT_SYSTEM_PREFS.launch_mode,
      frameless:
        typeof parsed.frameless === 'boolean'
          ? parsed.frameless
          : DEFAULT_SYSTEM_PREFS.frameless,
      ui_skin: ['auto', 'windows', 'macos', 'linux'].includes(parsed.ui_skin)
        ? parsed.ui_skin
        : DEFAULT_SYSTEM_PREFS.ui_skin,
      density: ['compact', 'comfortable', 'spacious'].includes(parsed.density)
        ? parsed.density
        : DEFAULT_SYSTEM_PREFS.density,
    };
  } catch {
    return { ...DEFAULT_SYSTEM_PREFS };
  }
}

export function saveSystemPrefs(nextPrefs) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(nextPrefs));
  } catch {
    // ignore storage quota errors
  }
}

export function resolveEffectiveSkin(hostOs, uiSkin) {
  if (uiSkin && uiSkin !== 'auto' && OS_PROFILES[uiSkin]) {
    return uiSkin;
  }
  if (hostOs === 'macos' || hostOs === 'linux' || hostOs === 'windows') {
    return hostOs;
  }
  return hostOs === 'ios' ? 'macos' : 'linux';
}
