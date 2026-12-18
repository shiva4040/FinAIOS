import { saveFileDownload } from '../utils/download';

const CLOUD_BACKEND_ORIGIN = 'https://finaios.onrender.com';
const DEFAULT_API_BASE_URL =
  import.meta.env.VITE_API_URL || `${CLOUD_BACKEND_ORIGIN}/api/v1`;
const SERVER_URL_STORAGE_KEY = 'finaios_cloud_server_url';

function resolveApiBaseUrl() {
  try {
    const custom = (localStorage.getItem(SERVER_URL_STORAGE_KEY) || '').trim().replace(/\/+$/, '');
    if (custom && /^https?:\/\//i.test(custom)) {
      return custom.endsWith('/api/v1') ? custom : `${custom}/api/v1`;
    }
  } catch {
    // ignore storage read error
  }
  return DEFAULT_API_BASE_URL;
}

class ApiClient {
  constructor() {
    this.defaultBaseUrl = DEFAULT_API_BASE_URL;
    this._warmedAt = 0;
  }

  /**
   * Fire-and-forget health ping to wake up Render Free Tier before login/OAuth.
   */
  warmUp() {
    const now = Date.now();
    if (now - this._warmedAt < 45000) return;
    this._warmedAt = now;
    const origin = this.getServerOrigin();
    fetch(`${origin}/health`, { method: 'GET', mode: 'cors', keepalive: true }).catch(() => {});
  }

  get baseUrl() {
    return resolveApiBaseUrl();
  }

  getServerOrigin() {
    try {
      const saved = (localStorage.getItem(SERVER_URL_STORAGE_KEY) || '').trim();
      return saved || CLOUD_BACKEND_ORIGIN;
    } catch {
      return CLOUD_BACKEND_ORIGIN;
    }
  }

  setServerOrigin(url) {
    try {
      const cleaned = (url || '').trim().replace(/\/+$/, '');
      if (cleaned) {
        localStorage.setItem(SERVER_URL_STORAGE_KEY, cleaned);
      } else {
        localStorage.removeItem(SERVER_URL_STORAGE_KEY);
      }
    } catch {
      // ignore storage errors
    }
  }

  getToken() {
    try {
      return localStorage.getItem('finai_token') || sessionStorage.getItem('finai_token');
    } catch {
      return null;
    }
  }

  getRefreshToken() {
    try {
      return (
        localStorage.getItem('finai_refresh_token') ||
        sessionStorage.getItem('finai_refresh_token')
      );
    } catch {
      return null;
    }
  }

  isPersistentSession() {
    try {
      if (sessionStorage.getItem('finai_token') || sessionStorage.getItem('finai_refresh_token')) {
        return false;
      }
      return true;
    } catch {
      return true;
    }
  }

  setTokens(accessToken, refreshToken, rememberMe = true) {
    try {
      const target = rememberMe ? localStorage : sessionStorage;
      const other = rememberMe ? sessionStorage : localStorage;
      other.removeItem('finai_token');
      other.removeItem('finai_refresh_token');
      if (accessToken) target.setItem('finai_token', accessToken);
      if (refreshToken) target.setItem('finai_refresh_token', refreshToken);
      if (rememberMe && typeof window !== 'undefined' && window.FinaiosNative?.saveAuthSession && accessToken) {
        window.FinaiosNative.saveAuthSession(accessToken, refreshToken || '');
      }
    } catch (e) {
      console.error('Error saving tokens', e);
    }
  }

  clearTokens() {
    try {
      localStorage.removeItem('finai_token');
      localStorage.removeItem('finai_refresh_token');
      localStorage.removeItem('finai_auth_user');
      sessionStorage.removeItem('finai_token');
      sessionStorage.removeItem('finai_refresh_token');
      sessionStorage.removeItem('finai_auth_user');
      if (typeof window !== 'undefined' && window.FinaiosNative?.clearAuthSession) {
        window.FinaiosNative.clearAuthSession();
      }
    } catch (e) {
      console.error('Error clearing tokens', e);
    }
  }

  async request(endpoint, options = {}) {
    const url = endpoint.startsWith('http') ? endpoint : `${this.baseUrl}${endpoint}`;
    const headers = { ...options.headers };

    if (!(options.body instanceof FormData) && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }

    const token = this.getToken();
    if (token && !headers['Authorization']) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    const timeoutMs = options.timeoutMs || 45000;
    const maxAttempts = options.retries ?? 2;
    let response;
    let lastErr;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
      try {
        response = await fetch(url, {
          ...options,
          headers,
          signal: options.signal || controller?.signal,
        });
        if (timer) clearTimeout(timer);
        if ((response.status === 502 || response.status === 503 || response.status === 504) && attempt < maxAttempts) {
          await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
          continue;
        }
        break;
      } catch (networkErr) {
        if (timer) clearTimeout(timer);
        lastErr = networkErr;
        if (attempt < maxAttempts) {
          await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
          continue;
        }
        throw new Error(
          networkErr?.name === 'AbortError'
            ? 'Server took too long to respond on slow network. Please retry.'
            : networkErr?.message && networkErr.message !== 'Failed to fetch'
            ? networkErr.message
            : 'Unable to reach FinAIOS cloud server (https://finaios.onrender.com). Please check your internet connection and retry.'
        );
      }
    }

    if (!response) {
      throw lastErr || new Error('Network request failed');
    }

    // Auto token refresh if 401 and refresh token exists
    if (response.status === 401 && this.getRefreshToken() && !endpoint.includes('/auth/')) {
      const refreshed = await this.refreshToken();
      if (refreshed) {
        headers['Authorization'] = `Bearer ${this.getToken()}`;
        response = await fetch(url, { ...options, headers });
      }
    }

    if (!response.ok) {
      let errData = {};
      try {
        errData = await response.json();
      } catch {
        errData = { message: response.statusText };
      }
      console.error('API Request Failed:', response.status, url, JSON.stringify(errData));
      const error = new Error(errData?.error?.message || errData?.detail || 'API request failed');
      error.status = response.status;
      error.details = errData?.error?.details || {};
      throw error;
    }

    // Return blob + metadata when downloading PDF, CSV, or SQLite backup
    const contentType = response.headers.get('content-type');
    if (
      contentType &&
      (contentType.includes('application/pdf') ||
        contentType.includes('text/csv') ||
        contentType.includes('application/x-sqlite3') ||
        contentType.includes('application/octet-stream'))
    ) {
      return await response.blob();
    }

    return await response.json();
  }

  async refreshToken() {
    try {
      const refresh = this.getRefreshToken();
      if (!refresh) return false;
      const res = await fetch(`${this.baseUrl}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: refresh }),
      });
      if (res.ok) {
        const data = await res.json();
        this.setTokens(data.access_token, data.refresh_token, this.isPersistentSession());
        return true;
      }
      if (res.status === 401 || res.status === 403) {
        return false;
      }
      return false;
    } catch {
      return false;
    }
  }

  _requestWithBody(method, endpoint, body, options = {}) {
    const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;
    return this.request(endpoint, {
      ...options,
      method,
      body: isFormData ? body : (body !== undefined ? JSON.stringify(body) : undefined),
    });
  }

  get(endpoint, options = {}) {
    return this.request(endpoint, { ...options, method: 'GET' });
  }

  post(endpoint, body, options = {}) {
    return this._requestWithBody('POST', endpoint, body, options);
  }

  put(endpoint, body, options = {}) {
    return this._requestWithBody('PUT', endpoint, body, options);
  }

  patch(endpoint, body, options = {}) {
    return this._requestWithBody('PATCH', endpoint, body, options);
  }

  delete(endpoint, options = {}) {
    return this.request(endpoint, { ...options, method: 'DELETE' });
  }

  async download(endpoint, defaultFilename = 'download') {
    const blob = await this.get(endpoint);
    return await saveFileDownload(blob, defaultFilename, blob?.type || 'application/octet-stream');
  }
}

export const apiClient = new ApiClient();
