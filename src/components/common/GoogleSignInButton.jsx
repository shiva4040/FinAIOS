import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { authApi } from '../../api/auth';
import { apiClient } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';

function GoogleLogo() {
  return (
    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
      />
    </svg>
  );
}

export const GoogleSignInButton = ({ rememberMe = true, label = 'Continue with Google' }) => {
  const { loginWithGoogle, completeOAuthTokens } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [providers, setProviders] = useState({ google_enabled: false, google_client_id: null, google_oauth_redirect_enabled: false });
  const [loading, setLoading] = useState(false);
  const gsiContainerRef = useRef(null);

  useEffect(() => {
    let mounted = true;

    // 1. Complete Google OAuth redirect callback tokens if returned in URL hash or query
    const processUrlTokens = () => {
      const hash = (window.location.hash || '').replace(/^#/, '');
      const searchParams = new URLSearchParams(window.location.search || '');
      const hashParams = new URLSearchParams(hash);
      const access = hashParams.get('google_access_token') || searchParams.get('google_access_token');
      const refresh = hashParams.get('google_refresh_token') || searchParams.get('google_refresh_token');
      const oauthErr = hashParams.get('google_error') || searchParams.get('google_error');

      // If opened inside a Chrome OAuth popup, hand tokens directly to the opener window and close popup
      if ((access || oauthErr) && window.opener && !window.opener.closed) {
        try {
          window.opener.postMessage(
            { type: 'finaios_google_oauth', accessToken: access, refreshToken: refresh, error: oauthErr },
            window.location.origin
          );
          window.close();
          return;
        } catch {
          // fall through to normal in-tab completion if cross-window postMessage fails
        }
      }

      if (access) {
        setLoading(true);
        completeOAuthTokens({ accessToken: access, refreshToken: refresh, rememberMe })
          .then(() => {
            window.history.replaceState({}, document.title, window.location.pathname);
            showToast({
              title: 'Signed in with Google',
              message: 'Your Google account is now linked to FinAIOS.',
              type: 'success',
            });
            navigate('/dashboard', { replace: true });
          })
          .catch((err) => {
            showToast({
              title: 'Google Sign-In Failed',
              message: err?.message || 'Unable to complete Google login.',
              type: 'error',
            });
          })
          .finally(() => {
            if (mounted) setLoading(false);
          });
      }

      if (oauthErr) {
        showToast({
          title: 'Google Authentication Notice',
          message: `Google sign-in returned: ${oauthErr}.`,
          type: 'warning',
        });
      }
    };

    processUrlTokens();
    window.addEventListener('hashchange', processUrlTokens);

    // 2. Discover configured Google OAuth Client ID from backend / env
    const envClientId = (import.meta.env.VITE_GOOGLE_CLIENT_ID || '').trim();
    authApi
      .getProviders()
      .then((res) => {
        if (!mounted) return;
        const cid = res?.google_client_id || envClientId || null;
        setProviders({
          google_enabled: Boolean(cid),
          google_client_id: cid,
          google_oauth_redirect_enabled: Boolean(res?.google_oauth_redirect_enabled),
        });
      })
      .catch(() => {
        if (!mounted) return;
        if (envClientId) {
          setProviders({ google_enabled: true, google_client_id: envClientId, google_oauth_redirect_enabled: false });
        }
      });

    return () => {
      mounted = false;
      window.removeEventListener('hashchange', processUrlTokens);
    };
  }, [completeOAuthTokens, navigate, rememberMe, showToast]);

  // Load official Google Identity Services One-Tap / Credential SDK when client_id is configured
  useEffect(() => {
    const cid = providers.google_client_id;
    if (!cid || typeof window === 'undefined') return;

    const initGsi = () => {
      if (!window.google?.accounts?.id) return;
      window.google.accounts.id.initialize({
        client_id: cid,
        callback: async (response) => {
          if (!response?.credential) return;
          setLoading(true);
          try {
            await loginWithGoogle({ idToken: response.credential, rememberMe });
            showToast({
              title: 'Google Account Connected',
              message: 'Signed in cleanly with your Google Account.',
              type: 'success',
            });
            navigate('/dashboard');
          } catch (err) {
            showToast({
              title: 'Google Login Failed',
              message: err?.message || 'Google verification failed.',
              type: 'error',
            });
          } finally {
            setLoading(false);
          }
        },
      });
      if (gsiContainerRef.current) {
        try {
          gsiContainerRef.current.innerHTML = '';
          window.google.accounts.id.renderButton(gsiContainerRef.current, {
            theme: 'outline',
            size: 'large',
            shape: 'pill',
            width: 320,
          });
        } catch {}
      }
    };

    if (window.google?.accounts?.id) {
      initGsi();
      return;
    }

    const existing = document.querySelector('script[src="https://accounts.google.com/gsi/client"]');
    if (existing) {
      existing.addEventListener('load', initGsi, { once: true });
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = initGsi;
    document.head.appendChild(script);
  }, [providers.google_client_id, loginWithGoogle, rememberMe, navigate, showToast]);

  const oauthPollRef = useRef(null);

  useEffect(() => {
    return () => {
      if (oauthPollRef.current) {
        clearInterval(oauthPollRef.current);
      }
    };
  }, []);

  const handleGoogleClick = async () => {
    const desktopBridge = window.pywebview?.api;
    const isDesktopApp = Boolean(desktopBridge?.start_google_oauth);
    const isMobileShell =
      typeof window !== 'undefined' &&
      (Boolean(window.FinaiosNative) ||
        Boolean(window.webkit?.messageHandlers?.finaiosDownload) ||
        window.location.search.includes('mobile='));
    const redirectTarget =
      isMobileShell || isDesktopApp
        ? 'finaios://login'
        : `${window.location.origin}/login`;

    let activeProviders = providers;
    let providerFetchFailed = false;
    if (!activeProviders.google_oauth_redirect_enabled && !activeProviders.google_client_id) {
      setLoading(true);
      try {
        const fresh = await authApi.getProviders();
        if (fresh) {
          activeProviders = {
            google_enabled: Boolean(fresh.google_client_id || fresh.google_enabled),
            google_client_id: fresh.google_client_id || null,
            google_oauth_redirect_enabled: Boolean(fresh.google_oauth_redirect_enabled),
          };
          setProviders(activeProviders);
        }
      } catch {
        providerFetchFailed = true;
      } finally {
        setLoading(false);
      }
    }

    if (activeProviders.google_oauth_redirect_enabled || providerFetchFailed) {
      const authUrl = `${apiClient.baseUrl}/auth/google/login?redirect_to=${encodeURIComponent(redirectTarget)}`;
      if (isDesktopApp) {
        setLoading(true);
        try {
          const launched = await desktopBridge.start_google_oauth(authUrl);
          if (!launched) {
            throw new Error('Could not open default browser for Google Sign-In.');
          }
        } catch (err) {
          setLoading(false);
          showToast({
            title: 'Google Sign-In Launch Failed',
            message: err?.message || 'Unable to open browser. Please click Continue with Google again.',
            type: 'error',
          });
          return;
        }
        showToast({
          title: 'Opened Google Sign-In in Browser',
          message: 'Complete Google sign-in in your browser to return automatically.',
          type: 'info',
        });
        if (oauthPollRef.current) clearInterval(oauthPollRef.current);
        let ticks = 0;
        const pollOnce = async () => {
          ticks += 1;
          if (ticks > 150) {
            clearInterval(oauthPollRef.current);
            setLoading(false);
            showToast({
              title: 'Google Sign-In Timed Out',
              message: 'Please click Continue with Google to retry.',
              type: 'warning',
            });
            return;
          }
          try {
            const payload = await desktopBridge.consume_oauth_tokens();
            if (!payload) return;
            clearInterval(oauthPollRef.current);
            if (payload.access_token) {
              await completeOAuthTokens({
                accessToken: payload.access_token,
                refreshToken: payload.refresh_token,
                rememberMe,
              });
              showToast({
                title: 'Signed in with Google',
                message: 'Your Google account is now connected to FinAIOS.',
                type: 'success',
              });
              navigate('/dashboard', { replace: true });
            } else {
              showToast({
                title: 'Google Sign-In Cancelled',
                message: `Google sign-in returned: ${payload.error || 'cancelled'}.`,
                type: 'warning',
              });
            }
            setLoading(false);
          } catch {
            // keep polling
          }
        };
        oauthPollRef.current = setInterval(pollOnce, 600);
        return;
      }

      // Desktop Chrome Browser: open Google account picker in a centered popup over LoginPage
      // Mobile browsers / Android WebView: use reliable direct in-tab redirect (avoids popup blockers & null opener)
      const isMobileBrowser =
        isMobileShell ||
        (typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)) ||
        (typeof window !== 'undefined' && window.innerWidth < 768);
      if (!isMobileBrowser) {
        const w = 500;
        const h = 640;
        const left = Math.max(0, Math.round((window.screen?.width || 1200) / 2 - w / 2));
        const top = Math.max(0, Math.round((window.screen?.height || 800) / 2 - h / 2));
        const popup = window.open(
          authUrl,
          'finaios_google_oauth',
          `width=${w},height=${h},left=${left},top=${top},resizable=yes,scrollbars=yes`
        );
        if (popup) {
          setLoading(true);
          let handled = false;
          const onMsg = async (ev) => {
            if (ev.origin !== window.location.origin || ev.data?.type !== 'finaios_google_oauth') return;
            handled = true;
            window.removeEventListener('message', onMsg);
            clearInterval(closeTimer);
            if (ev.data.accessToken) {
              try {
                await completeOAuthTokens({
                  accessToken: ev.data.accessToken,
                  refreshToken: ev.data.refreshToken,
                  rememberMe,
                });
                showToast({
                  title: 'Signed in with Google',
                  message: 'Your Google account is now connected to FinAIOS.',
                  type: 'success',
                });
                navigate('/dashboard', { replace: true });
              } catch (err) {
                showToast({
                  title: 'Google Sign-In Failed',
                  message: err?.message || 'Unable to complete Google login.',
                  type: 'error',
                });
              }
            } else if (ev.data.error) {
              showToast({
                title: 'Google Sign-In Cancelled',
                message: `Google sign-in returned: ${ev.data.error}.`,
                type: 'warning',
              });
            }
            setLoading(false);
          };
          window.addEventListener('message', onMsg);
          const closeTimer = setInterval(() => {
            if (popup.closed) {
              clearInterval(closeTimer);
              window.removeEventListener('message', onMsg);
              if (!handled) setLoading(false);
            }
          }, 400);
          return;
        }
      }

      window.location.href = authUrl;
      return;
    }
    if (activeProviders.google_client_id && window.google?.accounts?.id) {
      window.google.accounts.id.prompt();
      return;
    }
    showToast({
      title: 'Connect Google OAuth Client ID',
      message: 'Set GOOGLE_CLIENT_ID & GOOGLE_CLIENT_SECRET in Render (https://finaios.onrender.com) to activate Google Sign-In.',
      type: 'info',
      duration: 5000,
    });
  };

  return (
    <div className="space-y-2">
      {providers.google_client_id && !providers.google_oauth_redirect_enabled ? (
        <div ref={gsiContainerRef} className="w-full flex justify-center min-h-[42px]" />
      ) : (
        <button
          type="button"
          disabled={loading}
          onClick={handleGoogleClick}
          className="w-full h-[42px] px-4 rounded-xl bg-white hover:bg-slate-50 text-slate-800 border border-slate-200 dark:border-white/15 font-semibold text-xs flex items-center justify-center gap-2.5 shadow-sm transition-all disabled:opacity-50"
        >
          <GoogleLogo />
          <span>{loading ? 'Connecting Google Account...' : label}</span>
        </button>
      )}
    </div>
  );
};
