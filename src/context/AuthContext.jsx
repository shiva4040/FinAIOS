import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { authApi } from '../api/auth';
import { settingsApi } from '../api/settings';
import { apiClient } from '../api/client';

const AuthContext = createContext();

const CACHED_USER_KEY = 'finaios_cached_user';
const OFFLINE_VAULT_KEY = 'finaios_offline_auth_vault';

async function hashCredential(email, password) {
  const input = `${String(email || '').trim().toLowerCase()}::${String(password || '')}`;
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
    return Array.from(new Uint8Array(buf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return btoa(unescape(encodeURIComponent(input)));
}

function readOfflineVault() {
  try {
    const raw = localStorage.getItem(OFFLINE_VAULT_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

async function saveOfflineCredential(email, password, userObj, tokens) {
  try {
    const norm = String(email || '').trim().toLowerCase();
    if (!norm || !password || !userObj) return;
    const vault = readOfflineVault();
    vault[norm] = {
      hash: await hashCredential(norm, password),
      user: userObj,
      access_token: tokens?.access_token || null,
      refresh_token: tokens?.refresh_token || null,
      savedAt: new Date().toISOString(),
    };
    localStorage.setItem(OFFLINE_VAULT_KEY, JSON.stringify(vault));
  } catch {
    // ignore storage errors
  }
}

function readCachedUser() {
  try {
    const token = apiClient.getToken();
    if (!token || token === 'null' || token === 'mock_jwt_token_finai_2026') return null;
    const raw = localStorage.getItem(CACHED_USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeCachedUser(userObj) {
  try {
    if (userObj) {
      localStorage.setItem(CACHED_USER_KEY, JSON.stringify(userObj));
    } else {
      localStorage.removeItem(CACHED_USER_KEY);
    }
  } catch {
    // ignore storage quota errors
  }
}

const LEGACY_STORAGE_KEYS = [
  'finai_transactions',
  'finai_invoices',
  'finai_customers',
  'finai_vendors',
  'finai_notifications',
  'finai_auth_user',
  'finai_currency',
];

function purgeLegacyLocalStorage() {
  try {
    LEGACY_STORAGE_KEYS.forEach((key) => localStorage.removeItem(key));
  } catch (e) {
    console.warn('Unable to purge legacy localStorage keys:', e);
  }
}

export const AuthProvider = ({ children }) => {
  const initialCached = readCachedUser();
  const [user, setUser] = useState(initialCached);
  const [isAuthenticated, setIsAuthenticated] = useState(Boolean(initialCached));
  const [isLoading, setIsLoading] = useState(!initialCached);

  const loadCurrentUser = useCallback(async () => {
    purgeLegacyLocalStorage();
    try {
      const lockOnClose = localStorage.getItem('finaios_lock_on_close') === 'true';
      const lockPending = sessionStorage.getItem('finaios_locked_pending') === '1';
      const sessionAlive = sessionStorage.getItem('finaios_session_alive') === '1';
      if (lockPending || (lockOnClose && !sessionAlive)) {
        sessionStorage.removeItem('finaios_locked_pending');
        apiClient.clearTokens();
        writeCachedUser(null);
        setUser(null);
        setIsAuthenticated(false);
        setIsLoading(false);
        return;
      }
      sessionStorage.setItem('finaios_session_alive', '1');
    } catch {}
    let token = apiClient.getToken();
    if ((!token || token === 'null' || token === 'mock_jwt_token_finai_2026') && typeof window !== 'undefined' && window.FinaiosNative?.getAuthSession) {
      try {
        const rawNative = window.FinaiosNative.getAuthSession();
        if (rawNative) {
          const parsed = JSON.parse(rawNative);
          if (parsed?.access_token) {
            apiClient.setTokens(parsed.access_token, parsed.refresh_token || null, true);
            token = parsed.access_token;
          }
        }
      } catch {}
    }
    if (!token || token === 'null' || token === 'mock_jwt_token_finai_2026') {
      apiClient.clearTokens();
      writeCachedUser(null);
      setUser(null);
      setIsAuthenticated(false);
      setIsLoading(false);
      return;
    }

    try {
      const me = await authApi.getMe();
      writeCachedUser(me);
      setUser(me);
      setIsAuthenticated(true);
    } catch (err) {
      const status = err?.status;
      // Only log out on explicit auth rejection; keep cached session if temporarily offline
      if (status === 401 || status === 403 || !readCachedUser()) {
        apiClient.clearTokens();
        writeCachedUser(null);
        setUser(null);
        setIsAuthenticated(false);
      }
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCurrentUser();
  }, [loadCurrentUser]);

  useEffect(() => {
    const immediateLockLogout = () => {
      try {
        const lockOnScreen = localStorage.getItem('finaios_lock_on_screen_lock') === 'true';
        if (!lockOnScreen) return;
        sessionStorage.removeItem('finaios_locked_pending');
        sessionStorage.removeItem('finaios_session_alive');
        apiClient.clearTokens();
        writeCachedUser(null);
        setUser(null);
        setIsAuthenticated(false);
      } catch {}
    };

    window.__finaiosImmediateLockLogout = immediateLockLogout;

    const onVisibility = () => {
      try {
        // Android APK uses native ACTION_SCREEN_OFF -> __finaiosImmediateLockLogout so app-switching isn't broken.
        if (window.FinaiosNative) return;
        const lockOnScreen = localStorage.getItem('finaios_lock_on_screen_lock') === 'true';
        if (!lockOnScreen) return;
        if (document.visibilityState === 'hidden' && apiClient.getToken()) {
          immediateLockLogout();
        }
      } catch {}
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      if (window.__finaiosImmediateLockLogout === immediateLockLogout) {
        delete window.__finaiosImmediateLockLogout;
      }
    };
  }, []);

  const login = async (email, password, rememberMe = true) => {
    if (!email || !password) {
      throw new Error('Please enter both email and password');
    }

    const normEmail = email.trim().toLowerCase();
    const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;

    if (!isOffline) {
      try {
        const res = await authApi.login(email.trim(), password, rememberMe);
        if (!res?.tokens?.access_token) {
          throw new Error('Authentication failed: no access token returned');
        }
        apiClient.setTokens(res.tokens.access_token, res.tokens.refresh_token, rememberMe);
        writeCachedUser(res.user);
        await saveOfflineCredential(normEmail, password, res.user, res.tokens);
        setUser(res.user);
        setIsAuthenticated(true);
        return res.user;
      } catch (err) {
        // Only reject immediately on real server auth failure (401/403/400)
        if (err?.status && err.status >= 400 && err.status < 500) {
          throw err;
        }
        // Otherwise fall through to offline credential verification
      }
    }

    // Offline Login: verify against locally cached credential hash
    const vault = readOfflineVault();
    const record = vault[normEmail];
    if (record) {
      const digest = await hashCredential(normEmail, password);
      if (digest !== record.hash) {
        throw new Error('Incorrect password for offline login.');
      }
      if (record.access_token) {
        apiClient.setTokens(record.access_token, record.refresh_token, rememberMe);
      }
      writeCachedUser(record.user);
      setUser(record.user);
      setIsAuthenticated(true);
      return record.user;
    }

    throw new Error('First-time login requires internet once. After signing in once, you can log in offline anytime.');
  };

  const loginWithGoogle = async ({ idToken = null, accessToken = null, rememberMe = true }) => {
    const res = await authApi.googleLogin({ idToken, accessToken, rememberMe });
    if (!res?.tokens?.access_token) {
      throw new Error('Google authentication failed: no access token returned');
    }
    apiClient.setTokens(res.tokens.access_token, res.tokens.refresh_token, rememberMe);
    writeCachedUser(res.user);
    setUser(res.user);
    setIsAuthenticated(true);
    return res.user;
  };

  const completeOAuthTokens = async ({ accessToken, refreshToken, rememberMe = true }) => {
    if (!accessToken) return null;
    apiClient.setTokens(accessToken, refreshToken || null, rememberMe);

    // Decode JWT payload optimistically so mobile/slow-network OAuth redirects open Dashboard immediately
    let optimisticUser = readCachedUser();
    try {
      const part = String(accessToken).split('.')[1];
      if (part) {
        const b64 = part.replace(/-/g, '+').replace(/_/g, '/');
        const payload = JSON.parse(atob(b64));
        if (payload?.sub || payload?.email) {
          optimisticUser = {
            ...(optimisticUser || {}),
            id: payload.sub || optimisticUser?.id,
            email: payload.email || optimisticUser?.email || '',
            name: payload.name || optimisticUser?.name || (payload.email ? payload.email.split('@')[0] : 'FinAIOS User'),
          };
          writeCachedUser(optimisticUser);
        }
      }
    } catch {
      // ignore JWT decode issues
    }

    if (optimisticUser) {
      setUser(optimisticUser);
      setIsAuthenticated(true);
      // Hydrate full profile in background
      authApi
        .getMe({ timeoutMs: 8000, retries: 1 })
        .then((me) => {
          if (me) {
            writeCachedUser(me);
            setUser(me);
          }
        })
        .catch(() => {});
      return optimisticUser;
    }

    const me = await authApi.getMe({ timeoutMs: 10000, retries: 1 });
    writeCachedUser(me);
    setUser(me);
    setIsAuthenticated(true);
    return me;
  };

  const signup = async ({ name, email, password }) => {
    if (!name || !email || !password) {
      throw new Error('All fields are required');
    }

    const res = await authApi.register(name, email, password);
    if (!res?.tokens?.access_token) {
      throw new Error('Registration failed: no access token returned');
    }

    apiClient.setTokens(res.tokens.access_token, res.tokens.refresh_token, true);
    writeCachedUser(res.user);
    setUser(res.user);
    setIsAuthenticated(true);
    return res.user;
  };

  const updateProfile = async (updatedFields) => {
    const payload = {};
    const nextName = (updatedFields.name || updatedFields.fullName || '').trim();
    if (nextName) payload.name = nextName;
    if (updatedFields.email) payload.email = updatedFields.email.trim();
    for (const key of ['avatar_url', 'upi_id', 'phone', 'company_name', 'gst_number', 'address', 'bio']) {
      if (updatedFields[key] !== undefined) {
        payload[key] = updatedFields[key] ?? '';
      }
    }

    const updatedUser = await settingsApi.updateProfile(payload);
    writeCachedUser(updatedUser);
    setUser(updatedUser);
    return updatedUser;
  };

  const logout = async () => {
    const refreshToken = apiClient.getRefreshToken();
    apiClient.clearTokens();
    writeCachedUser(null);
    purgeLegacyLocalStorage();
    setUser(null);
    setIsAuthenticated(false);
    if (refreshToken) {
      authApi.logout(refreshToken).catch((e) => {
        console.warn('Backend logout failed:', e);
      });
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated,
        isLoading,
        login,
        loginWithGoogle,
        completeOAuthTokens,
        signup,
        updateProfile,
        logout,
        refreshUser: loadCurrentUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
