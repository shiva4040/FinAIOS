import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { authApi } from '../api/auth';
import { settingsApi } from '../api/settings';
import { apiClient } from '../api/client';

const AuthContext = createContext();

const CACHED_USER_KEY = 'finaios_cached_user';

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
    const token = apiClient.getToken();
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

  const login = async (email, password, rememberMe = true) => {
    if (!email || !password) {
      throw new Error('Please enter both email and password');
    }

    const res = await authApi.login(email, password, rememberMe);
    if (!res?.tokens?.access_token) {
      throw new Error('Authentication failed: no access token returned');
    }

    apiClient.setTokens(res.tokens.access_token, res.tokens.refresh_token, rememberMe);
    writeCachedUser(res.user);
    setUser(res.user);
    setIsAuthenticated(true);
    return res.user;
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
    try {
      const refreshToken = apiClient.getRefreshToken();
      if (refreshToken) {
        await authApi.logout(refreshToken);
      }
    } catch (e) {
      console.warn('Backend logout failed:', e);
    } finally {
      apiClient.clearTokens();
      writeCachedUser(null);
      purgeLegacyLocalStorage();
      setUser(null);
      setIsAuthenticated(false);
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
