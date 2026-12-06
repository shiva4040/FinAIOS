import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { authApi } from '../api/auth';
import { settingsApi } from '../api/settings';
import { apiClient } from '../api/client';

const AuthContext = createContext();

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
  const [user, setUser] = useState(null);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  const loadCurrentUser = useCallback(async () => {
    purgeLegacyLocalStorage();
    const token = apiClient.getToken();
    if (!token || token === 'null' || token === 'mock_jwt_token_finai_2026') {
      apiClient.clearTokens();
      setUser(null);
      setIsAuthenticated(false);
      setIsLoading(false);
      return;
    }

    try {
      const me = await authApi.getMe();
      setUser(me);
      setIsAuthenticated(true);
    } catch {
      apiClient.clearTokens();
      setUser(null);
      setIsAuthenticated(false);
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
    setUser(res.user);
    setIsAuthenticated(true);
    return res.user;
  };

  const completeOAuthTokens = async ({ accessToken, refreshToken, rememberMe = true }) => {
    if (!accessToken) return null;
    apiClient.setTokens(accessToken, refreshToken || null, rememberMe);
    const me = await authApi.getMe();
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
