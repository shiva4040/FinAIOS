import React, { useEffect, useState } from 'react';
import { DownloadCloud, X } from 'lucide-react';
import { systemApi } from '../../api/system';

const SESSION_DISMISS_KEY = 'finaios_update_popup_dismissed';

export const StartupUpdateModal = () => {
  const [updateInfo, setUpdateInfo] = useState(null);
  const [visible, setVisible] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [progress, setProgress] = useState(0);
  const [statusMsg, setStatusMsg] = useState('');

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      if (sessionStorage.getItem(SESSION_DISMISS_KEY) === '1') return;
    } catch {}

    let active = true;
    const timer = setTimeout(() => {
      systemApi
        .checkUpdates(true)
        .then((res) => {
          if (!active || !res) return;
          let finalRes = res;
          const nativeVer = typeof window !== 'undefined' ? window.FinaiosNative?.getAppVersion?.() : '';
          if (nativeVer && typeof nativeVer === 'string') {
            const cleanNative = nativeVer.replace(/^[vV]/, '').trim();
            const verParts = (v) => String(v || '0').split('.').map((n) => parseInt(n, 10) || 0);
            const a = verParts(res.latest_version);
            const b = verParts(cleanNative);
            finalRes = {
              ...res,
              current_version: cleanNative,
              update_available: a[0] > b[0] || (a[0] === b[0] && (a[1] > b[1] || (a[1] === b[1] && a[2] > b[2]))),
            };
          }
          if (!finalRes.update_available) return;
          setUpdateInfo(finalRes);
          setVisible(true);
        })
        .catch(() => {});
    }, 1200);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, []);

  if (!visible || !updateInfo) return null;

  const handleLater = () => {
    try {
      sessionStorage.setItem(SESSION_DISMISS_KEY, '1');
    } catch {}
    setVisible(false);
  };

  const handleInstall = async () => {
    const isDesktopBridge = Boolean(window.pywebview?.api?.install_update);
    const isAndroid = /Android/i.test(navigator.userAgent || '');
    const latestVer = updateInfo.latest_version || '';

    if (isDesktopBridge) {
      setInstalling(true);
      setStatusMsg(`Downloading FinAIOS v${latestVer}...`);
      try {
        await systemApi.installUpdate();
        const poll = setInterval(async () => {
          try {
            const st = await systemApi.getUpdateStatus();
            if (typeof st?.progress === 'number') setProgress(st.progress);
            if (st?.message) setStatusMsg(st.message);
            if (st?.status === 'error' || st?.status === 'installed') {
              clearInterval(poll);
              if (st?.status === 'error') setInstalling(false);
            }
          } catch {}
        }, 700);
      } catch {
        setInstalling(false);
        if (updateInfo.download_url) {
          window.open(updateInfo.download_url, '_blank', 'noopener,noreferrer');
        }
      }
      return;
    }

    const targetUrl =
      isAndroid && latestVer
        ? `https://github.com/shiva4040/FinAIOS/releases/download/v${latestVer}/FinAIOS-Android-v${latestVer}.apk`
        : updateInfo.download_url || `https://github.com/shiva4040/FinAIOS/releases/tag/v${latestVer}`;
    window.location.href = targetUrl;
    setVisible(false);
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs">
      <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#141417] border border-slate-200 dark:border-white/10 p-6 shadow-2xl space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-600 dark:text-indigo-400 shrink-0">
              <DownloadCloud className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                New Update Available (v{updateInfo.latest_version})
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Installed: v{updateInfo.current_version} → Latest: v{updateInfo.latest_version}
              </p>
            </div>
          </div>
          {!installing && (
            <button
              type="button"
              onClick={handleLater}
              className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
          {statusMsg || 'A newer version of FinAIOS is ready with the latest fixes and performance improvements.'}
        </p>

        {installing && (
          <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
            <div
              className="h-full bg-indigo-600 transition-all duration-300"
              style={{ width: `${Math.max(8, progress)}%` }}
            />
          </div>
        )}

        <div className="flex items-center justify-end gap-2.5 pt-1">
          <button
            type="button"
            disabled={installing}
            onClick={handleLater}
            className="px-4 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5 disabled:opacity-50"
          >
            Later
          </button>
          <button
            type="button"
            disabled={installing}
            onClick={handleInstall}
            className="px-4 py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white shadow-sm disabled:opacity-60"
          >
            {installing ? `Installing ${progress}%...` : 'Install'}
          </button>
        </div>
      </div>
    </div>
  );
};
