import React, { useState, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useFinance } from '../context/FinanceContext';
import { useToast } from '../context/ToastContext';
import { settingsApi } from '../api/settings';
import { billingApi } from '../api/billing';
import { systemApi, resolveClientUpdateInfo } from '../api/system';
import { apiClient } from '../api/client';
import { saveFileDownload } from '../utils/download';
import { AIConfigPanel } from '../components/ai/AIConfigPanel';
import { GlassCard } from '../components/common/GlassCard';
import { Button } from '../components/common/Button';
import { Input, Select } from '../components/common/Input';
import { Badge } from '../components/common/Badge';
import { MarkdownRenderer } from '../components/common/MarkdownRenderer';
import {
  User,
  Shield,
  Sliders,
  Palette,
  Bell,
  Check,
  Moon,
  Sun,
  Monitor,
  Sparkles,
  Maximize2,
  Minimize2,
  Laptop,
  Crown,
  RefreshCw,
  DownloadCloud,
  ExternalLink,
  Lock,
  CheckCircle2,
  XCircle,
  Camera,
  Trash2,
  Phone,
  Mail,
  QrCode,
  Copy,
  Building2,
  UploadCloud,
  Cloud,
  Mic,
  Calculator,
  Headphones,
  Globe,
  Eye,
} from 'lucide-react';

export const SettingsPage = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, updateProfile } = useAuth();
  const {
    theme,
    setTheme,
    setAppLanguage,
    t,
    systemProfile,
    systemPrefs,
    effectiveSkin,
    isFullscreen,
    updateSystemPrefs,
    toggleFullscreen,
  } = useTheme();
  const { currency, setCurrency, userSettings, setUserSettings, fetchNotifications } = useFinance();
  const { showToast } = useToast();

  const pathParts = location.pathname.split('/');
  const subRoute = pathParts[2] || 'profile';
  const [activeTab, setActiveTab] = useState(subRoute);

  useEffect(() => {
    if (pathParts[2]) {
      setActiveTab(pathParts[2]);
    }
  }, [location.pathname]);

  const handleTabChange = (tabId) => {
    setActiveTab(tabId);
    navigate(`/settings/${tabId}`);
  };

  const [profileForm, setProfileForm] = useState({
    name: user?.name || '',
    email: user?.email || '',
    avatar_url: user?.avatar_url || '',
    upi_id: user?.upi_id || '',
    phone: user?.phone || '',
    company_name: user?.company_name || '',
    gst_number: user?.gst_number || '',
    address: user?.address || '',
    bio: user?.bio || '',
  });
  const [isSavingProfile, setIsSavingProfile] = useState(false);

  const [passwordForm, setPasswordForm] = useState({
    currentPassword: '',
    newPassword: '',
  });
  const [isUpdatingPassword, setIsUpdatingPassword] = useState(false);
  const [paymentTab, setPaymentTab] = useState('upi');

  const [dateFormat, setDateFormat] = useState(userSettings?.date_format || 'DD MMM YYYY');
  const [language, setLanguage] = useState(userSettings?.language || 'en');
  const [notificationsConfig, setNotificationsConfig] = useState({
    emailAlerts: true,
    invoiceAlerts: true,
    aiWeeklyBriefing: true,
    paymentReceipts: true,
    anomalyDetection: true,
  });

  const [billingStatus, setBillingStatus] = useState(null);
  const [loadingBilling, setLoadingBilling] = useState(false);
  const [upgradingTier, setUpgradingTier] = useState(null);
  const [selectedCompareTier, setSelectedCompareTier] = useState('gold');
  const [billingCycle, setBillingCycle] = useState('monthly');
  const [licenseKeyInput, setLicenseKeyInput] = useState('');
  const [upiRefInput, setUpiRefInput] = useState('');
  const [execPack, setExecPack] = useState(null);

  const [cloudServerUrl, setCloudServerUrl] = useState(() => apiClient.getServerOrigin());
  const [lockOnClose, setLockOnClose] = useState(() => {
    try {
      return localStorage.getItem('finaios_lock_on_close') === 'true';
    } catch {
      return false;
    }
  });
  const [lockOnScreenLock, setLockOnScreenLock] = useState(() => {
    try {
      return localStorage.getItem('finaios_lock_on_screen_lock') === 'true';
    } catch {
      return false;
    }
  });
  const [exportingCloud, setExportingCloud] = useState(false);
  const [importingCloud, setImportingCloud] = useState(false);

  const [updateInfo, setUpdateInfo] = useState(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const [updateProgress, setUpdateProgress] = useState(null);

  useEffect(() => {
    if (user) {
      setProfileForm({
        name: user.name || '',
        email: user.email || '',
        avatar_url: user.avatar_url || '',
        upi_id: user.upi_id || '',
        phone: user.phone || '',
        company_name: user.company_name || '',
        gst_number: user.gst_number || '',
        address: user.address || '',
        bio: user.bio || '',
      });
    }
  }, [user]);

  const handlePhotoUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      showToast({ title: 'Invalid Image', message: 'Select a PNG, JPG, or WebP photo.', type: 'warning' });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxSide = 256;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const compressed = canvas.toDataURL('image/jpeg', 0.85);
        setProfileForm((prev) => ({ ...prev, avatar_url: compressed }));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  };

  useEffect(() => {
    if (userSettings) {
      if (userSettings.date_format) setDateFormat(userSettings.date_format);
      if (userSettings.language) setLanguage(userSettings.language);
      if (userSettings.notification_preferences) {
        try {
          const parsed = JSON.parse(userSettings.notification_preferences);
          setNotificationsConfig((prev) => ({ ...prev, ...parsed }));
        } catch {
          // ignore invalid JSON string
        }
      }
    }
  }, [userSettings]);

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setIsSavingProfile(true);
    try {
      await updateProfile(profileForm);
      showToast({
        title: 'Profile Updated',
        message: 'Your account profile has been saved to the database.',
        type: 'success',
      });
    } catch (err) {
      showToast({
        title: 'Profile Update Failed',
        message: err?.message || 'Unable to update profile.',
        type: 'error',
      });
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    if (!passwordForm.currentPassword || !passwordForm.newPassword) {
      showToast({
        title: 'Validation Error',
        message: 'Enter both your current password and a new password.',
        type: 'error',
      });
      return;
    }
    setIsUpdatingPassword(true);
    try {
      await settingsApi.changePassword(
        passwordForm.currentPassword,
        passwordForm.newPassword
      );
      setPasswordForm({ currentPassword: '', newPassword: '' });
      showToast({
        title: 'Password Updated',
        message: 'Your login password was changed successfully.',
        type: 'success',
      });
    } catch (err) {
      showToast({
        title: 'Password Update Failed',
        message: err?.message || 'Unable to change password.',
        type: 'error',
      });
    } finally {
      setIsUpdatingPassword(false);
    }
  };

  const handleSavePreferences = async () => {
    setAppLanguage(language);
    try {
      const updated = await settingsApi.updateSettings({
        currency,
        date_format: dateFormat,
        language,
      });
      if (setUserSettings) setUserSettings(updated);
      showToast({
        title: language === 'hi' ? 'प्राथमिकताएं सहेजी गईं' : 'Preferences Saved',
        message:
          language === 'hi'
            ? 'भाषा और मुद्रा सेटिंग्स अपडेट कर दी गईं।'
            : 'Localization and formatting settings updated.',
        type: 'success',
      });
    } catch (err) {
      showToast({
        title: 'Save Failed',
        message: err?.message || 'Unable to update preferences.',
        type: 'error',
      });
    }
  };

  const handleSaveNotificationPrefs = async () => {
    try {
      const updated = await settingsApi.updateSettings({
        notification_preferences: JSON.stringify(notificationsConfig),
      });
      if (setUserSettings) setUserSettings(updated);
      showToast({
        title: 'Preferences Saved',
        message: 'Notification trigger rules updated successfully.',
        type: 'success',
      });
    } catch (err) {
      showToast({
        title: 'Save Failed',
        message: err?.message || 'Unable to save notification preferences.',
        type: 'error',
      });
    }
  };

  const handleThemeSelect = async (nextTheme) => {
    setTheme(nextTheme);
    try {
      const updated = await settingsApi.updateSettings({ theme: nextTheme });
      if (setUserSettings) setUserSettings(updated);
    } catch (e) {
      console.warn('Unable to sync theme setting to backend:', e);
    }
  };

  const loadBillingAndExecPack = async () => {
    setLoadingBilling(true);
    try {
      const data = await billingApi.getPlans();
      setBillingStatus(data);
      if (data.current_tier !== 'basic') {
        try {
          const pack = await billingApi.getExecutivePack();
          setExecPack(pack);
        } catch {
          setExecPack(null);
        }
      } else {
        setExecPack(null);
      }
    } catch (err) {
      showToast({
        title: 'Unable to load plans',
        message: err?.message || 'Could not fetch plan catalog.',
        type: 'error',
      });
    } finally {
      setLoadingBilling(false);
    }
  };

  const handleCheckUpdates = async (force = false) => {
    setCheckingUpdate(true);
    try {
      let res = null;
      const desktopBridge = window.pywebview?.api;
      if (force && desktopBridge?.check_for_updates) {
        try {
          const bridgeRes = await desktopBridge.check_for_updates(true);
          if (bridgeRes && !bridgeRes.error && !bridgeRes.checked_offline) {
            res = bridgeRes;
          }
        } catch {
          res = null;
        }
      }
      if (!res) {
        try {
          res = await systemApi.checkUpdates(force);
        } catch {
          res = null;
        }
      }
      if (!res || res.checked_offline) {
        const gh = await fetch('https://api.github.com/repos/shiva4040/finAI/releases/latest', {
          headers: { Accept: 'application/vnd.github+json' },
        });
        if (gh.ok) {
          const payload = await gh.json();
          const tag = String(payload.tag_name || '1.1.3').replace(/^[vV]/, '');
          const cur = res?.current_version || '1.1.3';
          const verParts = (v) => v.split('.').map((n) => parseInt(n, 10) || 0);
          const a = verParts(tag);
          const b = verParts(cur);
          const isNewer = a[0] > b[0] || (a[0] === b[0] && (a[1] > b[1] || (a[1] === b[1] && a[2] > b[2])));
          const winAsset = (payload.assets || []).find((x) => x.name === (res?.asset_name || 'FinAIOS-Windows-x64.exe'));
          res = {
            current_version: cur,
            latest_version: tag,
            update_available: isNewer,
            release_url: payload.html_url || 'https://github.com/shiva4040/finAI/releases/latest',
            release_notes: payload.body || 'FinAIOS latest release notes.',
            asset_name: res?.asset_name || 'FinAIOS-Windows-x64.exe',
            download_url: winAsset?.browser_download_url || null,
            can_auto_install: Boolean(res?.can_auto_install),
            checked_offline: false,
          };
        }
      }
      if (!res) throw new Error('Unable to reach GitHub release servers.');
      res = resolveClientUpdateInfo(res);
      setUpdateInfo(res);
      if (force) {
        showToast({
          title: res.update_available ? `Update v${res.latest_version} Ready` : 'Up to Date',
          message: res.update_available
            ? 'Click Update Automatically Now to apply without redownloading manually.'
            : `You are running FinAIOS v${res.current_version}.`,
          type: res.update_available ? 'info' : 'success',
        });
      }
    } catch (err) {
      if (force) {
        showToast({
          title: 'Update Check Failed',
          message: err?.message || 'Unable to contact release server.',
          type: 'error',
        });
      }
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleUpgradePlan = async (tier) => {
    setUpgradingTier(tier);
    try {
      const updated = await billingApi.upgradePlan(
        tier,
        licenseKeyInput.trim() || null,
        upiRefInput.trim() || null
      );
      setBillingStatus(updated);
      setSelectedCompareTier(tier === 'gold' ? 'gold' : 'pro');
      if (setUserSettings) {
        setUserSettings((prev) => ({
          ...(prev || {}),
          plan_tier: updated.current_tier,
        }));
      }
      fetchNotifications?.();
      if (updated.current_tier !== 'basic') {
        try {
          const pack = await billingApi.getExecutivePack();
          setExecPack(pack);
        } catch {
          setExecPack(null);
        }
      } else {
        setExecPack(null);
      }
      showToast({
        title: `${updated.current_label} Plan Active`,
        message: `Your AI token allocation is now ${updated.free_tokens_limit.toLocaleString()} tokens.`,
        type: 'success',
      });
    } catch (err) {
      showToast({
        title: 'Plan Activation Failed',
        message: err?.message || 'Unable to switch plan tier.',
        type: 'error',
      });
    } finally {
      setUpgradingTier(null);
    }
  };

  const openDownloadLink = (url) => {
    if (!url) return;
    const desktopBridge = window.pywebview?.api;
    if (desktopBridge?.open_external_url) {
      desktopBridge.open_external_url(url);
      return;
    }
    const a = document.createElement('a');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => a.remove(), 500);
  };

  const handleInstallUpdate = async () => {
    const desktopBridge = window.pywebview?.api;
    const nativeApkUpdater = window.FinaiosNative;
    const isDesktopApp = Boolean(desktopBridge?.install_update) || Boolean(updateInfo?.can_auto_install);

    if (nativeApkUpdater?.downloadAndInstallApk && updateInfo?.download_url) {
      setInstallingUpdate(true);
      setUpdateProgress({
        status: 'downloading',
        progress: 0,
        downloaded_bytes: 0,
        total_bytes: 0,
        target_version: updateInfo.latest_version || '',
        message: `Downloading FinAIOS v${updateInfo.latest_version || ''} in-app...`,
        error: null,
      });
      try {
        nativeApkUpdater.downloadAndInstallApk(updateInfo.download_url);
        const poll = setInterval(() => {
          try {
            const raw = nativeApkUpdater.getApkUpdateStatus?.();
            const st = raw ? JSON.parse(raw) : null;
            if (!st) return;
            setUpdateProgress((prev) => ({
              ...(prev || {}),
              status: st.status === 'permission_required' ? 'failed' : st.status,
              progress: typeof st.progress === 'number' ? st.progress : 0,
              downloaded_bytes: st.downloaded_bytes || 0,
              total_bytes: st.total_bytes || 0,
              target_version: updateInfo.latest_version || '',
              message: st.message || '',
            }));
            if (st.status === 'failed' || st.status === 'permission_required' || st.status === 'installing') {
              clearInterval(poll);
              if (st.status !== 'installing') setInstallingUpdate(false);
            }
          } catch {}
        }, 500);
      } catch (err) {
        setInstallingUpdate(false);
        showToast({
          title: 'In-App Update Failed',
          message: err?.message || 'Could not start in-app APK download.',
          type: 'error',
        });
      }
      return;
    }

    if (!isDesktopApp && updateInfo?.download_url) {
      openDownloadLink(updateInfo.download_url);
      showToast({
        title: `Downloading v${updateInfo.latest_version}`,
        message: `Your browser is downloading ${updateInfo.asset_name} to your Downloads folder.`,
        type: 'info',
      });
      return;
    }

    setInstallingUpdate(true);
    setUpdateProgress({
      status: 'downloading',
      progress: 0,
      downloaded_bytes: 0,
      total_bytes: 0,
      target_version: updateInfo?.latest_version || '',
      message: `Starting download for FinAIOS v${updateInfo?.latest_version || ''}...`,
      error: null,
    });

    try {
      const res = desktopBridge?.install_update
        ? await desktopBridge.install_update()
        : await systemApi.installUpdate();
      setUpdateProgress((prev) => ({
        ...(prev || {}),
        status: res.status || (res.started ? 'downloading' : 'idle'),
        progress: typeof res.progress === 'number' ? res.progress : 0,
        target_version: res.target_version || updateInfo?.latest_version || '',
        message: res.message,
        error: res.error || null,
      }));
      if (!res.started) {
        setInstallingUpdate(false);
      }
      showToast({
        title: res.started ? 'Downloading Update...' : 'Update Status',
        message: res.message,
        type: res.started ? 'info' : 'warning',
      });
    } catch (err) {
      setInstallingUpdate(false);
      setUpdateProgress({
        status: 'failed',
        progress: 0,
        message: err?.message || 'Could not start automatic update.',
        error: err?.message || 'Could not start automatic update.',
      });
      showToast({
        title: 'Auto-Update Failed',
        message: err?.message || 'Could not apply automatic update.',
        type: 'error',
      });
    }
  };

  useEffect(() => {
    if (activeTab !== 'updates') return undefined;
    let cancelled = false;
    const pollStatus = async () => {
      try {
        const desktopBridge = window.pywebview?.api;
        const st = desktopBridge?.get_update_status
          ? await desktopBridge.get_update_status()
          : await systemApi.getUpdateStatus();
        if (cancelled || !st) return;
        if (st.status && st.status !== 'idle') {
          setUpdateProgress(st);
        }
        const active = st.status === 'downloading' || st.status === 'installing';
        setInstallingUpdate(active);
      } catch {
        // Ignore transient poll errors while installer closes/restarts the backend
      }
    };

    pollStatus();
    const shouldPoll =
      installingUpdate ||
      updateProgress?.status === 'downloading' ||
      updateProgress?.status === 'installing';
    if (!shouldPoll) return undefined;
    const timer = setInterval(pollStatus, 600);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [activeTab, installingUpdate, updateProgress?.status]);

  useEffect(() => {
    if (activeTab === 'plans') {
      loadBillingAndExecPack();
    } else if (activeTab === 'updates') {
      handleCheckUpdates(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab]);

  const handleDownloadCloudJson = async () => {
    setExportingCloud(true);
    try {
      const snapshot = await systemApi.exportCloudSnapshot();
      const jsonText = JSON.stringify(snapshot, null, 2);
      const filename = `FinAIOS-Cloud-Workspace-${new Date().toISOString().slice(0, 10)}.json`;
      const saved = await saveFileDownload(jsonText, filename, 'application/json;charset=utf-8');
      showToast({
        title: 'Cloud Snapshot Saved',
        message: `Exported account ledger to ${saved?.path || filename}. Upload this to Render anytime.`,
        type: 'success',
      });
    } catch (err) {
      showToast({
        title: 'Snapshot Export Failed',
        message: err?.message || 'Unable to export portable cloud snapshot.',
        type: 'error',
      });
    } finally {
      setExportingCloud(false);
    }
  };

  const handleUploadCloudJson = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportingCloud(true);
    try {
      const rawText = await file.text();
      const parsed = JSON.parse(rawText);
      const res = await systemApi.importCloudSnapshot(parsed);
      showToast({
        title: 'Cloud Workspace Restored',
        message: res?.message || 'Workspace imported into active database.',
        type: 'success',
      });
      setTimeout(() => window.location.reload(), 900);
    } catch (err) {
      showToast({
        title: 'Cloud Restore Failed',
        message: err?.message || 'Select a valid FinAIOS Cloud Snapshot (.json) file.',
        type: 'error',
      });
    } finally {
      setImportingCloud(false);
    }
  };

  const handleSaveCloudServer = () => {
    apiClient.setServerOrigin(cloudServerUrl);
    showToast({
      title: 'Cloud API Endpoint Updated',
      message: cloudServerUrl.trim()
        ? `App will connect to ${cloudServerUrl.trim()} after reload.`
        : 'Reverted to built-in local/default backend.',
      type: 'success',
    });
    setTimeout(() => window.location.reload(), 700);
  };

  const tabs = [
    { id: 'profile', label: t('tabProfile'), icon: User },
    { id: 'plans', label: t('tabPlans'), icon: Crown },
    { id: 'ai', label: t('tabAI'), icon: Sparkles },
    { id: 'updates', label: t('tabUpdates'), icon: RefreshCw },
    { id: 'security', label: t('tabSecurity'), icon: Shield },
    { id: 'preferences', label: t('tabPreferences'), icon: Sliders },
    { id: 'appearance', label: t('tabAppearance'), icon: Palette },
    { id: 'notifications', label: t('tabNotifications'), icon: Bell },
  ];

  return (
    <div className="space-y-6 sm:space-y-8 animate-fade-in max-w-5xl mx-auto w-full">
      <div className="text-center">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100 font-sans">
          {t('settingsTitle')}
        </h1>
        <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
          {t('settingsSubtitle')}
        </p>
      </div>

      <div className="flex items-center justify-start sm:justify-center gap-1.5 border-b border-slate-200 dark:border-white/10 pb-2 overflow-x-auto no-scrollbar">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => handleTabChange(tab.id)}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition-all ${
                isActive
                  ? 'bg-indigo-600/15 dark:bg-indigo-600/25 text-indigo-700 dark:text-white border border-indigo-500/30 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/5'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {activeTab === 'profile' && (
        <GlassCard>
          <form onSubmit={handleSaveProfile} className="space-y-6 max-w-3xl">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200/80 dark:border-white/10">
              <div className="flex items-center gap-4">
                {profileForm.avatar_url ? (
                  <img
                    src={profileForm.avatar_url}
                    alt={profileForm.name || 'Profile Photo'}
                    className="w-20 h-20 rounded-2xl object-cover ring-2 ring-indigo-500/40 shadow-md"
                  />
                ) : (
                  <div className="w-20 h-20 rounded-2xl bg-indigo-50 dark:bg-indigo-600/30 border border-indigo-200 dark:border-indigo-400/40 flex items-center justify-center text-2xl font-bold text-indigo-600 dark:text-indigo-200 uppercase">
                    {(profileForm.name || profileForm.email || 'U').slice(0, 2)}
                  </div>
                )}
                <div>
                  <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    {profileForm.name || 'Account Profile'}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{profileForm.email}</p>
                  {profileForm.upi_id && (
                    <p className="text-[11px] font-mono text-indigo-600 dark:text-indigo-400 mt-1">
                      UPI: {profileForm.upi_id}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-500/15 dark:hover:bg-indigo-500/25 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-500/30 transition-colors">
                  <Camera className="w-3.5 h-3.5" />
                  <span>{t('uploadPhoto')}</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handlePhotoUpload}
                    className="hidden"
                  />
                </label>
                {profileForm.avatar_url && (
                  <button
                    type="button"
                    onClick={() => setProfileForm((prev) => ({ ...prev, avatar_url: '' }))}
                    className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 border border-rose-200 dark:border-rose-500/25 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{t('removePhoto')}</span>
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                label={t('displayName')}
                value={profileForm.name}
                onChange={(e) => setProfileForm({ ...profileForm, name: e.target.value })}
                required
              />
              <Input
                label={t('accountEmail')}
                type="email"
                value={profileForm.email}
                onChange={(e) => setProfileForm({ ...profileForm, email: e.target.value })}
                required
              />
              <Input
                label={t('upiIdLabel')}
                placeholder="yourname@okaxis / business@upi"
                value={profileForm.upi_id}
                onChange={(e) => setProfileForm({ ...profileForm, upi_id: e.target.value })}
              />
              <Input
                label={t('phoneLabel')}
                placeholder="+91 98765 43210"
                value={profileForm.phone}
                onChange={(e) => setProfileForm({ ...profileForm, phone: e.target.value })}
              />
              <Input
                label={t('companyLabel')}
                placeholder="Your Enterprise / Studio"
                value={profileForm.company_name}
                onChange={(e) => setProfileForm({ ...profileForm, company_name: e.target.value })}
              />
              <Input
                label={t('gstLabel')}
                placeholder="27ABCDE1234F1Z5"
                value={profileForm.gst_number}
                onChange={(e) => setProfileForm({ ...profileForm, gst_number: e.target.value })}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                  {t('addressLabel')}
                </label>
                <textarea
                  rows={3}
                  placeholder="Street, City, State, PIN Code"
                  value={profileForm.address}
                  onChange={(e) => setProfileForm({ ...profileForm, address: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl glass-input text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-indigo-500/60"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                  {t('bioLabel')}
                </label>
                <textarea
                  rows={3}
                  placeholder="Founder, Finance Lead, Freelancer notes..."
                  value={profileForm.bio}
                  onChange={(e) => setProfileForm({ ...profileForm, bio: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl glass-input text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-indigo-500/60"
                />
              </div>
            </div>

            <div className="flex justify-end pt-3">
              <Button type="submit" variant="primary" icon={Check} isLoading={isSavingProfile}>
                {t('saveProfileChanges')}
              </Button>
            </div>
          </form>
        </GlassCard>
      )}

      {activeTab === 'ai' && (
        <GlassCard>
          <AIConfigPanel />
        </GlassCard>
      )}

      {activeTab === 'security' && (
        <div className="space-y-6 max-w-3xl">
          <GlassCard>
            <form onSubmit={handleChangePassword} className="space-y-4">
              <h3 className="text-base font-semibold text-slate-100">Change Account Password</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Input
                  label="Current Password"
                  type="password"
                  placeholder="••••••••••••"
                  value={passwordForm.currentPassword}
                  onChange={(e) =>
                    setPasswordForm({ ...passwordForm, currentPassword: e.target.value })
                  }
                />
                <Input
                  label="New Password"
                  type="password"
                  placeholder="Min 8 chars, upper, lower, symbol"
                  value={passwordForm.newPassword}
                  onChange={(e) =>
                    setPasswordForm({ ...passwordForm, newPassword: e.target.value })
                  }
                />
              </div>
              <div className="flex justify-end pt-2">
                <Button type="submit" variant="secondary" size="md" isLoading={isUpdatingPassword}>
                  Update Password
                </Button>
              </div>
            </form>
          </GlassCard>

          <GlassCard className="space-y-4">
            <div className="border-b border-slate-200/70 dark:border-white/10 pb-3">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                App &amp; Screen Lock Re-Authentication
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Control when FinAIOS requires you to sign in again for extra security.
              </p>
            </div>

            <div className="space-y-3">
              <label className="flex items-center justify-between gap-4 p-3 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.02] cursor-pointer">
                <div>
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Require Login after Screen Lock / Background
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    When your phone/PC screen locks and unlocks, FinAIOS asks for login again.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={lockOnScreenLock}
                  onChange={(e) => {
                    const val = e.target.checked;
                    setLockOnScreenLock(val);
                    try {
                      localStorage.setItem('finaios_lock_on_screen_lock', String(val));
                      sessionStorage.removeItem('finaios_locked_pending');
                    } catch {}
                    showToast({
                      title: val ? 'Screen Lock Auth Enabled' : 'Screen Lock Auth Disabled',
                      message: val
                        ? 'FinAIOS will ask for login after screen lock.'
                        : 'FinAIOS will stay signed in after screen lock.',
                      type: 'success',
                    });
                  }}
                  className="w-4 h-4 accent-indigo-600"
                />
              </label>

              <label className="flex items-center justify-between gap-4 p-3 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.02] cursor-pointer">
                <div>
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Require Login when App is Closed
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Swiping away or closing FinAIOS clears the active session until next sign-in.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={lockOnClose}
                  onChange={(e) => {
                    const val = e.target.checked;
                    setLockOnClose(val);
                    try {
                      localStorage.setItem('finaios_lock_on_close', String(val));
                      if (val) sessionStorage.setItem('finaios_session_alive', '1');
                    } catch {}
                    showToast({
                      title: val ? 'App-Close Auth Enabled' : 'App-Close Auth Disabled',
                      message: val
                        ? 'FinAIOS will ask for login whenever reopened after closing.'
                        : 'FinAIOS will remember your session across restarts.',
                      type: 'success',
                    });
                  }}
                  className="w-4 h-4 accent-indigo-600"
                />
              </label>
            </div>
          </GlassCard>

          <GlassCard className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200/70 dark:border-white/10 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/30 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
                  <Cloud className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    Online Render Cloud Database &amp; Email Portability
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    All traffic &amp; accounts sync directly with your live Render PostgreSQL backend (https://finaios.onrender.com). Export or restore portable snapshots anytime.
                  </p>
                </div>
              </div>
              <Badge variant="purple" size="sm">Render Cloud Live</Badge>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-3">
              <div className="flex-1">
                <Input
                  label="Online Render Backend URL"
                  placeholder="https://finaios.onrender.com"
                  icon={Globe}
                  value={cloudServerUrl}
                  onChange={(e) => setCloudServerUrl(e.target.value)}
                />
              </div>
              <Button type="button" variant="secondary" onClick={handleSaveCloudServer}>
                Connect Render Server
              </Button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <Button
                type="button"
                variant="secondary"
                icon={DownloadCloud}
                isLoading={exportingCloud}
                onClick={handleDownloadCloudJson}
              >
                Export Account Snapshot (.json)
              </Button>

              <label
                className={`cursor-pointer inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white shadow-sm transition-all ${
                  importingCloud ? 'opacity-60 pointer-events-none' : ''
                }`}
              >
                <UploadCloud className="w-4 h-4" />
                <span>{importingCloud ? 'Uploading Snapshot...' : 'Upload to Render / Restore (.json)'}</span>
                <input
                  type="file"
                  accept=".json,application/json"
                  onChange={handleUploadCloudJson}
                  className="hidden"
                />
              </label>
            </div>
          </GlassCard>
        </div>
      )}

      {activeTab === 'preferences' && (
        <GlassCard className="space-y-6 max-w-2xl">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {t('preferencesTitle')}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Configure base ledger currency display, date format, and live English / Hindi UI
            </p>
          </div>

          <div className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-2">
                {t('primaryCurrency')}
              </label>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setCurrency('INR');
                    showToast({ title: 'Currency Changed', message: 'Set to Indian Rupee (₹)', type: 'info' });
                  }}
                  className={`p-3.5 rounded-xl border text-left transition-all ${
                    currency === 'INR'
                      ? 'bg-indigo-600/15 dark:bg-indigo-600/20 border-indigo-500/50 text-indigo-700 dark:text-white font-semibold'
                      : 'glass-subtle text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <span className="text-base font-bold font-mono">₹ INR</span>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">Indian Rupee (₹)</p>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setCurrency('USD');
                    showToast({ title: 'Currency Changed', message: 'Set to US Dollar ($)', type: 'info' });
                  }}
                  className={`p-3.5 rounded-xl border text-left transition-all ${
                    currency === 'USD'
                      ? 'bg-indigo-600/15 dark:bg-indigo-600/20 border-indigo-500/50 text-indigo-700 dark:text-white font-semibold'
                      : 'glass-subtle text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <span className="text-base font-bold font-mono">$ USD</span>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">US Dollar ($)</p>
                </button>
              </div>
            </div>

            <Select
              label={t('dateFormatLabel')}
              value={dateFormat}
              onChange={(e) => setDateFormat(e.target.value)}
              options={[
                { value: 'DD MMM YYYY', label: 'DD MMM YYYY' },
                { value: 'MM/DD/YYYY', label: 'MM/DD/YYYY' },
                { value: 'YYYY-MM-DD', label: 'YYYY-MM-DD (ISO 8601)' },
              ]}
            />

            <Select
              label={t('appLanguageLabel')}
              value={language}
              onChange={(e) => {
                const nextLang = e.target.value;
                setLanguage(nextLang);
                setAppLanguage(nextLang);
              }}
              options={[
                { value: 'en', label: 'English' },
                { value: 'hi', label: 'हिन्दी (Hindi)' },
                { value: 'hinglish', label: 'Hindi + English (Hinglish Mix)' },
              ]}
            />
          </div>

          {/* Dedicated Language Mode Selector */}
          <div className="pt-3 border-t border-slate-200/70 dark:border-white/10 space-y-2">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Quick Language Mode
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {[
                { id: 'en', title: 'English', desc: 'Pure English interface (default)' },
                { id: 'hi', title: 'हिन्दी (Hindi)', desc: 'पूरी तरह हिंदी इंटरफ़ेस' },
                { id: 'hinglish', title: 'Hinglish (Eng + हिन्दी)', desc: 'Easy English + Hindi combination' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setLanguage(opt.id);
                    setAppLanguage(opt.id);
                  }}
                  className={`p-3 rounded-xl border text-left transition-all ${
                    language === opt.id
                      ? 'border-indigo-500 bg-indigo-500/10 ring-1 ring-indigo-500'
                      : 'border-slate-200 dark:border-white/10 hover:border-indigo-500/40'
                  }`}
                >
                  <p className="text-xs font-bold text-slate-900 dark:text-slate-100">{opt.title}</p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{opt.desc}</p>
                </button>
              ))}
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <Button variant="primary" onClick={handleSavePreferences}>
              {t('savePreferences')}
            </Button>
          </div>

          {/* Account Statement & History Download Box */}
          <div className="pt-4 border-t border-slate-200/80 dark:border-white/10 space-y-3">
            <div>
              <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Statement &amp; History Export
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                View your full chronological ledger or export your statement anytime.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <Button variant="secondary" size="sm" onClick={() => navigate('/history')}>
                Check History &amp; Statement
              </Button>
              <Button
                variant="primary"
                size="sm"
                icon={Download}
                onClick={() => navigate('/history')}
              >
                Download Statement
              </Button>
            </div>
          </div>
        </GlassCard>
      )}

      {activeTab === 'appearance' && (
        <GlassCard className="space-y-6 max-w-2xl">
          <div>
            <h3 className="text-base font-semibold text-slate-100">Interface Theme System</h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Sync automatically with your Windows / Linux system theme or lock Light / Dark mode
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div
              onClick={() => handleThemeSelect('system')}
              className={`p-5 rounded-2xl border cursor-pointer transition-all ${
                theme === 'system'
                  ? 'border-indigo-500 bg-indigo-500/10 shadow-glass-glow ring-1 ring-indigo-500'
                  : 'glass-subtle hover:border-white/20'
              }`}
            >
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <Monitor className="w-5 h-5 text-emerald-500" />
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    System Sync
                  </h4>
                </div>
                {theme === 'system' && <Badge variant="purple" size="sm">Active</Badge>}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Matches your OS Light or Pure Obsidian mode automatically.
              </p>
            </div>

            <div
              onClick={() => handleThemeSelect('light')}
              className={`p-5 rounded-2xl border cursor-pointer transition-all ${
                theme === 'light'
                  ? 'border-indigo-500 bg-white/90 shadow-glass-glow ring-1 ring-indigo-500 text-slate-900'
                  : 'glass-subtle hover:border-white/20'
              }`}
            >
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <Sun className="w-5 h-5 text-amber-500" />
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Opal Swiss Light
                  </h4>
                </div>
                {theme === 'light' && <Badge variant="purple" size="sm">Active</Badge>}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Clean white translucency with crisp panels and high readability (default).
              </p>
            </div>

            <div
              onClick={() => handleThemeSelect('dark')}
              className={`p-5 rounded-2xl border cursor-pointer transition-all ${
                theme === 'dark'
                  ? 'border-zinc-400 bg-zinc-800/80 shadow-glass-glow ring-1 ring-zinc-400'
                  : 'glass-subtle hover:border-white/20'
              }`}
            >
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <Moon className="w-5 h-5 text-zinc-200" />
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Obsidian Graphite
                  </h4>
                </div>
                {theme === 'dark' && <Badge variant="purple" size="sm">Active</Badge>}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Rich charcoal-gray obsidian surface with balanced contrast and zero blue glare.
              </p>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200/70 dark:border-white/10 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <Laptop className="w-4 h-4 text-indigo-400" />
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Adaptive Machine &amp; Borderless Window
                  </h4>
                  <Badge variant="emerald" size="sm">
                    {systemProfile.platform_label}
                  </Badge>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Adapts window chrome, fullscreen behavior, and layout styling to your host OS ({systemProfile.desktop_env || systemProfile.platform_label}).
                </p>
              </div>
              <Button variant="secondary" size="sm" onClick={toggleFullscreen}>
                {isFullscreen ? (
                  <>
                    <Minimize2 className="w-3.5 h-3.5 mr-1.5" />
                    Exit Fullscreen
                  </>
                ) : (
                  <>
                    <Maximize2 className="w-3.5 h-3.5 mr-1.5" />
                    Enter Fullscreen
                  </>
                )}
              </Button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-2">
                  Window Launch Mode
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: 'fullscreen', label: 'Fullscreen' },
                    { id: 'maximized', label: 'Maximized' },
                    { id: 'windowed', label: 'Windowed' },
                  ].map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => {
                        updateSystemPrefs({ launch_mode: mode.id });
                        showToast({
                          title: 'Window Mode Updated',
                          message: `Set desktop screen mode to ${mode.label}.`,
                          type: 'success',
                        });
                      }}
                      className={`px-2.5 py-2 rounded-xl text-xs font-medium border transition-all ${
                        systemPrefs.launch_mode === mode.id
                          ? 'bg-indigo-600/20 border-indigo-500 text-indigo-600 dark:text-white'
                          : 'glass-subtle text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-2">
                  Window Chrome Mode
                </label>
                <div className="w-full p-2.5 rounded-xl glass-subtle flex items-center justify-between text-xs border">
                  <span className="font-medium text-slate-800 dark:text-slate-200">
                    Unified Single Native System Bar
                  </span>
                  <Badge variant="emerald" size="sm">
                    Active
                  </Badge>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-2">
                  OS UI Skin ({effectiveSkin})
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { id: 'auto', label: `Auto (${systemProfile.platform_label})` },
                    { id: 'windows', label: 'Windows Fluent' },
                    { id: 'macos', label: 'macOS Vibrancy' },
                    { id: 'linux', label: 'Linux GTK' },
                  ].map((skin) => (
                    <button
                      key={skin.id}
                      type="button"
                      onClick={() => {
                        updateSystemPrefs({ ui_skin: skin.id });
                        showToast({
                          title: 'OS Skin Applied',
                          message: `Interface adapted to ${skin.label}.`,
                          type: 'success',
                        });
                      }}
                      className={`px-3 py-2 rounded-xl text-xs font-medium border text-left transition-all ${
                        systemPrefs.ui_skin === skin.id
                          ? 'bg-indigo-600/20 border-indigo-500 text-indigo-600 dark:text-white'
                          : 'glass-subtle text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      {skin.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-2">
                  Screen Layout Density
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: 'compact', label: 'Compact' },
                    { id: 'comfortable', label: 'Balanced' },
                    { id: 'spacious', label: 'Spacious' },
                  ].map((dens) => (
                    <button
                      key={dens.id}
                      type="button"
                      onClick={() => {
                        updateSystemPrefs({ density: dens.id });
                        showToast({
                          title: 'Density Updated',
                          message: `Layout scaled to ${dens.label}.`,
                          type: 'success',
                        });
                      }}
                      className={`px-2.5 py-2 rounded-xl text-xs font-medium border transition-all ${
                        systemPrefs.density === dens.id
                          ? 'bg-indigo-600/20 border-indigo-500 text-indigo-600 dark:text-white'
                          : 'glass-subtle text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      {dens.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </GlassCard>
      )}

      {activeTab === 'notifications' && (
        <GlassCard className="space-y-6 max-w-2xl">
          <div>
            <h3 className="text-base font-semibold text-slate-100">Notification Alerts & Digest</h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Control automated triggers for overdue invoices, bank credits, and AI alerts
            </p>
          </div>

          <div className="space-y-4">
            {[
              {
                key: 'emailAlerts',
                title: 'Critical Email Dispatch',
                desc: 'Receive security and treasury notices by email',
              },
              {
                key: 'invoiceAlerts',
                title: 'Invoice Overdue Automated Warnings',
                desc: 'Alert when client invoices remain unpaid after scheduled due dates',
              },
              {
                key: 'aiWeeklyBriefing',
                title: 'FinAIOS Weekly Intelligence Briefing',
                desc: 'Summary of cash flow velocity',
              },
              {
                key: 'paymentReceipts',
                title: 'Bank Credit Reconciliations',
                desc: 'Instant notifications when incoming client payments are recorded',
              },
              {
                key: 'anomalyDetection',
                title: 'Autonomous Spend Anomaly Alerts',
                desc: 'Real-time alert when operational spend spikes unexpectedly',
              },
            ].map((item) => (
              <div
                key={item.key}
                className="p-3.5 rounded-xl glass-subtle flex items-center justify-between text-xs"
              >
                <div>
                  <span className="font-semibold text-slate-900 dark:text-slate-200 block">
                    {item.title}
                  </span>
                  <p className="text-slate-500 dark:text-slate-400 mt-0.5 text-[11px]">{item.desc}</p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setNotificationsConfig((prev) => ({
                      ...prev,
                      [item.key]: !prev[item.key],
                    }))
                  }
                  className={`w-11 h-6 rounded-full transition-colors relative p-0.5 shrink-0 ${
                    notificationsConfig[item.key]
                      ? 'bg-indigo-600'
                      : 'bg-slate-300 dark:bg-slate-700'
                  }`}
                >
                  <div
                    className={`w-5 h-5 rounded-full bg-white transition-transform shadow-sm ${
                      notificationsConfig[item.key] ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            ))}
          </div>

          <div className="flex justify-end pt-2">
            <Button variant="primary" onClick={handleSaveNotificationPrefs}>
              Update Triggers
            </Button>
          </div>
        </GlassCard>
      )}

      {/* Plans & Subscriptions (Visual Silver vs Gold Comparison) */}
      {activeTab === 'plans' && (
        <div className="space-y-6">
          <GlassCard className="p-6 sm:p-8 space-y-7">
            {/* Centered Header & Monthly / Yearly Toggle */}
            <div className="text-center space-y-3 max-w-xl mx-auto">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-500/10 text-indigo-600 dark:text-indigo-300 text-[11px] font-bold uppercase tracking-wider border border-indigo-500/20">
                <Sparkles className="w-3.5 h-3.5" />
                <span>{t('plansHeading')}</span>
              </div>
              <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">
                The Best of FinAIOS Copilot
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                Choose Silver for smart AI chat bookkeeping or Gold for hands-free Voice-to-Ledger automation—just speak what you earned or spent.
              </p>

              {/* Billing Cycle Switcher */}
              <div className="inline-flex items-center p-1 rounded-full bg-indigo-50 dark:bg-slate-800/90 border border-indigo-200/80 dark:border-white/10 shadow-xs">
                {[
                  { id: 'monthly', label: 'Monthly' },
                  { id: 'yearly', label: 'Yearly · Save 17%' },
                ].map((cyc) => (
                  <button
                    key={cyc.id}
                    type="button"
                    onClick={() => setBillingCycle(cyc.id)}
                    className={`px-4 py-1.5 rounded-full text-xs font-bold transition-all ${
                      billingCycle === cyc.id
                        ? 'bg-indigo-600 text-white shadow-sm'
                        : 'text-indigo-700 dark:text-slate-300 hover:text-indigo-900 dark:hover:text-white'
                    }`}
                  >
                    {cyc.label}
                  </button>
                ))}
              </div>

              {billingStatus && (
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <Badge
                    variant={
                      billingStatus.current_tier === 'gold'
                        ? 'warning'
                        : billingStatus.current_tier === 'pro'
                          ? 'purple'
                          : 'neutral'
                    }
                    size="sm"
                  >
                    Current: {billingStatus.current_label}
                  </Badge>
                  <Badge variant="income" size="sm">
                    {billingStatus.free_tokens_remaining.toLocaleString()} /{' '}
                    {billingStatus.free_tokens_limit.toLocaleString()} tokens left
                  </Badge>
                </div>
              )}
            </div>

            {/* Side-by-Side Interactive Silver vs Gold Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-2xl mx-auto">
              {(billingStatus?.plans || [])
                .filter((p) => p.id === 'pro' || p.id === 'gold')
                .map((plan) => {
                  const isGold = plan.id === 'gold';
                  const isSelected = selectedCompareTier === plan.id;
                  const isCurrent = billingStatus?.current_tier === plan.id;
                  const shownPrice =
                    billingCycle === 'yearly' && plan.price_yearly
                      ? plan.price_yearly
                      : plan.price_monthly;

                  return (
                    <button
                      key={plan.id}
                      type="button"
                      onClick={() => setSelectedCompareTier(plan.id)}
                      className={`relative rounded-3xl p-5 text-center transition-all border-2 flex flex-col items-center justify-between gap-3 ${
                        isSelected
                          ? isGold
                            ? 'border-indigo-600 dark:border-amber-400 bg-white dark:bg-slate-900/90 shadow-xl shadow-indigo-500/15 scale-[1.01]'
                            : 'border-indigo-600 dark:border-indigo-400 bg-white dark:bg-slate-900/90 shadow-xl shadow-indigo-500/15 scale-[1.01]'
                          : 'border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.02] hover:border-indigo-300 dark:hover:border-white/25'
                      }`}
                    >
                      <div
                        className={`w-14 h-9 rounded-xl flex items-center justify-center text-white font-bold shadow-md ${
                          isGold
                            ? 'bg-gradient-to-br from-amber-400 via-orange-500 to-amber-600'
                            : 'bg-gradient-to-br from-sky-400 via-indigo-500 to-violet-600'
                        }`}
                      >
                        <Crown className="w-5 h-5" />
                      </div>

                      <div>
                        <div className="flex items-center justify-center gap-1.5">
                          <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">
                            {plan.name}
                          </h3>
                          {isCurrent && (
                            <Badge variant="income" size="sm">Active</Badge>
                          )}
                        </div>
                        <p className="text-base font-bold font-mono text-indigo-700 dark:text-indigo-300 mt-0.5">
                          {shownPrice}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                          {plan.description}
                        </p>
                      </div>
                    </button>
                  );
                })}
            </div>

            {/* Selected Tier Deep Benefit Spotlight */}
            {(() => {
              const spotlight = (billingStatus?.plans || []).find((p) => p.id === selectedCompareTier);
              if (!spotlight) return null;
              return (
                <div className="max-w-3xl mx-auto grid grid-cols-1 md:grid-cols-2 gap-4 p-4 sm:p-5 rounded-2xl border border-indigo-200/80 dark:border-indigo-500/25 bg-indigo-50/50 dark:bg-indigo-500/[0.05]">
                  <div className="space-y-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-emerald-700 dark:text-emerald-300 uppercase tracking-wider">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Unlocked with {spotlight.name}</span>
                    </div>
                    <ul className="space-y-1.5">
                      {spotlight.features.map((f) => (
                        <li key={f} className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-200">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
                          <span>{f}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-amber-700 dark:text-amber-300 uppercase tracking-wider">
                      <Sparkles className="w-4 h-4" />
                      <span>
                        {spotlight.id === 'gold'
                          ? 'Zero Limits — Voice-to-Ledger Included'
                          : 'Upgrade to Gold For'}
                      </span>
                    </div>
                    {spotlight.not_included?.length ? (
                      <ul className="space-y-1.5">
                        {spotlight.not_included.map((nf) => (
                          <li key={nf} className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-400">
                            <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />
                            <span>{nf}</span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-xs text-emerald-700 dark:text-emerald-300 leading-relaxed">
                        Just tap the Microphone and say <em>&quot;Spent ₹450 on client lunch today&quot;</em> or <em>&quot;Maine aaj 12,000 consulting kamaya&quot;</em> — Gold automatically logs it into your live ledger &amp; updates graphs!
                      </p>
                    )}
                  </div>
                </div>
              );
            })()}

            {/* Feature Comparison Matrix Table (with Gold Column Highlighted) */}
            {(billingStatus?.comparison_rows || []).length > 0 && (
              <div className="max-w-3xl mx-auto overflow-x-auto rounded-2xl border border-slate-200 dark:border-white/10">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-400">
                      <th className="py-3 px-4 font-semibold">Feature / Capability</th>
                      <th className="py-3 px-3 text-center font-semibold">Free</th>
                      <th
                        onClick={() => setSelectedCompareTier('pro')}
                        className={`py-3 px-4 text-center font-bold cursor-pointer transition-colors ${
                          selectedCompareTier === 'pro'
                            ? 'text-indigo-700 dark:text-indigo-200 bg-indigo-50/90 dark:bg-indigo-500/20'
                            : 'text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/5'
                        }`}
                      >
                        Silver
                      </th>
                      <th
                        onClick={() => setSelectedCompareTier('gold')}
                        className={`py-3 px-4 text-center font-extrabold cursor-pointer transition-colors ${
                          selectedCompareTier === 'gold'
                            ? 'text-indigo-700 dark:text-amber-300 bg-indigo-50/90 dark:bg-indigo-500/20'
                            : 'text-slate-800 dark:text-amber-200/80 hover:bg-slate-100 dark:hover:bg-white/5'
                        }`}
                      >
                        Gold
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/70 dark:divide-white/10">
                    {billingStatus.comparison_rows.map((row, idx) => {
                      const RowIcon =
                        idx === 0
                          ? Sparkles
                          : idx <= 3
                            ? Mic
                            : idx === 5
                              ? Calculator
                              : idx === 6
                                ? Cloud
                                : Headphones;
                      const renderCell = (val, isSelectedCol = false) => {
                        if (val === '—' || val === 'Not Included') {
                          return <span className="text-slate-400 dark:text-slate-500 font-semibold">—</span>;
                        }
                        if (val === 'Included' || val === 'Full Auto-Add' || val === 'Unlimited') {
                          return (
                            <span className="inline-flex items-center gap-1 font-semibold text-emerald-600 dark:text-emerald-300">
                              <CheckCircle2 className="w-4 h-4 shrink-0" />
                              <span className="hidden sm:inline">{val}</span>
                            </span>
                          );
                        }
                        return (
                          <span
                            className={
                              isSelectedCol
                                ? 'font-bold text-indigo-800 dark:text-amber-200'
                                : 'font-medium text-slate-700 dark:text-slate-300'
                            }
                          >
                            {val}
                          </span>
                        );
                      };

                      return (
                        <tr key={row.feature} className="hover:bg-slate-50/70 dark:hover:bg-white/[0.02]">
                          <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-200">
                            <div className="flex items-center gap-2.5">
                              <RowIcon className="w-4 h-4 text-slate-400 dark:text-slate-500 shrink-0" />
                              <span>{row.feature}</span>
                            </div>
                          </td>
                          <td className="py-3 px-3 text-center text-slate-500 dark:text-slate-400">
                            {row.basic}
                          </td>
                          <td
                            onClick={() => setSelectedCompareTier('pro')}
                            className={`py-3 px-4 text-center cursor-pointer transition-colors ${
                              selectedCompareTier === 'pro' ? 'bg-indigo-50/80 dark:bg-indigo-500/15' : ''
                            }`}
                          >
                            {renderCell(row.silver, selectedCompareTier === 'pro')}
                          </td>
                          <td
                            onClick={() => setSelectedCompareTier('gold')}
                            className={`py-3 px-4 text-center cursor-pointer transition-colors ${
                              selectedCompareTier === 'gold' ? 'bg-indigo-50/80 dark:bg-indigo-500/15' : ''
                            }`}
                          >
                            {renderCell(row.gold, selectedCompareTier === 'gold')}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* Clean SaaS Checkout Panel (UPI QR / Cards & Net Banking / License Key) */}
            {billingStatus?.current_tier === selectedCompareTier ? (
              <div className="max-w-xl mx-auto p-4 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 text-center space-y-2">
                <div className="inline-flex items-center gap-2 text-xs font-bold text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{selectedCompareTier === 'gold' ? 'Gold' : 'Silver'} Plan is Active</span>
                </div>
                {billingStatus?.current_tier !== 'basic' && (
                  <div>
                    <button
                      type="button"
                      onClick={() => handleUpgradePlan('basic')}
                      className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 underline"
                    >
                      Switch back to Starter Free
                    </button>
                  </div>
                )}
              </div>
            ) : (
              (() => {
                const planAmount =
                  billingCycle === 'yearly'
                    ? selectedCompareTier === 'gold'
                      ? '12990'
                      : '4990'
                    : selectedCompareTier === 'gold'
                      ? '1299'
                      : '499';
                const planAmountDisplay =
                  billingCycle === 'yearly'
                    ? selectedCompareTier === 'gold'
                      ? '₹12,990/yr'
                      : '₹4,990/yr'
                    : selectedCompareTier === 'gold'
                      ? '₹1,299/mo'
                      : '₹499/mo';
                const upiId = billingStatus?.payment_contact?.upi_id || 'finaios@upi';
                const payeeName = billingStatus?.payment_contact?.payee_name || 'FinAIOS';
                const upiUri = `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(payeeName)}&am=${planAmount}&cu=INR&tn=${encodeURIComponent(`FinAIOS ${selectedCompareTier.toUpperCase()} Plan`)}`;
                const qrSrc = `https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(upiUri)}`;

                return (
                  <div className="max-w-2xl mx-auto rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-zinc-900/70 p-5 space-y-4 shadow-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-white/10 pb-3">
                      <div>
                        <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                          Checkout · {selectedCompareTier === 'gold' ? 'Gold' : 'Silver'} ({planAmountDisplay})
                        </h4>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Complete payment to unlock {selectedCompareTier === 'gold' ? 'Gold' : 'Silver'} features.
                        </p>
                      </div>
                      <div className="flex items-center gap-1 bg-slate-100 dark:bg-white/5 p-1 rounded-xl text-[11px] font-semibold">
                        {[
                          { id: 'upi', label: 'UPI / QR Code' },
                          { id: 'card', label: 'Cards & NetBanking' },
                          { id: 'license', label: 'License Key' },
                        ].map((tabItem) => (
                          <button
                            key={tabItem.id}
                            type="button"
                            onClick={() => setPaymentTab(tabItem.id)}
                            className={`px-3 py-1.5 rounded-lg transition-colors ${
                              paymentTab === tabItem.id
                                ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-white shadow-sm'
                                : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                            }`}
                          >
                            {tabItem.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {paymentTab === 'upi' && (
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-5 items-center">
                        <div className="sm:col-span-5 flex flex-col items-center gap-2 p-3 rounded-xl bg-white border border-slate-200">
                          <img
                            src={qrSrc}
                            alt="FinAIOS UPI QR Code"
                            className="w-40 h-40 rounded-lg object-contain"
                          />
                          <span className="text-[10px] font-mono text-slate-600">
                            Scan with GPay, PhonePe, Paytm
                          </span>
                        </div>
                        <div className="sm:col-span-7 space-y-3">
                          <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200/80 dark:border-white/10 text-xs">
                            <div className="min-w-0">
                              <span className="text-[10px] text-slate-500 block">Payee UPI ID ({payeeName})</span>
                              <code className="font-mono font-bold text-indigo-600 dark:text-indigo-300 truncate block">
                                {upiId}
                              </code>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  navigator.clipboard.writeText(upiId);
                                  showToast({ title: 'UPI ID Copied', message: `${upiId} copied.`, type: 'success' });
                                }}
                                className="px-2.5 py-1.5 rounded-lg bg-slate-200/70 dark:bg-white/10 text-slate-700 dark:text-slate-200 text-[11px] font-semibold"
                              >
                                Copy
                              </button>
                              <a
                                href={upiUri}
                                className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold"
                              >
                                Open UPI App
                              </a>
                            </div>
                          </div>

                          <Input
                            label="12-Digit UPI UTR / Reference Number"
                            placeholder="e.g. 432198765432"
                            value={upiRefInput}
                            onChange={(e) => setUpiRefInput(e.target.value)}
                          />

                          <Button
                            type="button"
                            variant="primary"
                            size="md"
                            className="w-full"
                            isLoading={upgradingTier === selectedCompareTier}
                            disabled={upgradingTier !== null || loadingBilling}
                            onClick={() => handleUpgradePlan(selectedCompareTier)}
                          >
                            Verify Payment &amp; Activate {selectedCompareTier === 'gold' ? 'Gold' : 'Silver'}
                          </Button>
                        </div>
                      </div>
                    )}

                    {paymentTab === 'card' && (
                      <div className="p-4 rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200/80 dark:border-white/10 space-y-2 text-xs text-slate-600 dark:text-slate-300">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          Cards &amp; Net Banking Gateway (Razorpay)
                        </div>
                        <p className="leading-relaxed">
                          Instant Cards &amp; Net Banking checkout activates automatically once your Razorpay Merchant keys
                          (<code className="font-mono">RAZORPAY_KEY_ID</code> and <code className="font-mono">RAZORPAY_KEY_SECRET</code>) are connected on Render.
                          Meanwhile, use the <strong>UPI / QR Code</strong> tab for instant payment.
                        </p>
                      </div>
                    )}

                    {paymentTab === 'license' && (
                      <div className="space-y-3">
                        <Input
                          label="Commercial License Key"
                          placeholder="FINAI-GOLD-XXXX-XXXX"
                          value={licenseKeyInput}
                          onChange={(e) => setLicenseKeyInput(e.target.value)}
                        />
                        <Button
                          type="button"
                          variant="primary"
                          size="md"
                          className="w-full"
                          isLoading={upgradingTier === selectedCompareTier}
                          disabled={upgradingTier !== null || loadingBilling}
                          onClick={() => handleUpgradePlan(selectedCompareTier)}
                        >
                          Activate with License Key
                        </Button>
                      </div>
                    )}
                  </div>
                );
              })()
            )}
          </GlassCard>

          <GlassCard className="p-6 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                {execPack ? (
                  <Crown className="w-4 h-4 text-amber-500" />
                ) : (
                  <Lock className="w-4 h-4 text-slate-400" />
                )}
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Executive Intelligence Pack
                </h3>
              </div>
              <Badge variant={execPack ? 'income' : 'neutral'} size="sm">
                {execPack ? `Unlocked (${execPack.plan_label || execPack.tier.toUpperCase()})` : 'Requires Silver or Gold'}
              </Badge>
            </div>
            {execPack ? (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="p-3 rounded-xl glass-subtle">
                  <span className="text-slate-500 dark:text-slate-400 block">Advisory Status</span>
                  <span className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5 block">
                    {execPack.executive_summary}
                  </span>
                </div>
                <div className="p-3 rounded-xl glass-subtle">
                  <span className="text-slate-500 dark:text-slate-400 block">
                    Recommended Tax Reserve
                  </span>
                  <span className="font-semibold text-emerald-600 dark:text-emerald-400 mt-0.5 block">
                    {execPack.recommended_tax_reserve_pct}% of net margin
                  </span>
                </div>
                <div className="p-3 rounded-xl glass-subtle">
                  <span className="text-slate-500 dark:text-slate-400 block">
                    Unlocked Features
                  </span>
                  <span className="font-semibold text-indigo-600 dark:text-indigo-400 mt-0.5 block">
                    {execPack.features_unlocked?.join(' • ')}
                  </span>
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Activate <strong>Silver</strong> or <strong>Gold</strong> above to unlock real-time executive margin advisories and tax reserve forecasting.
              </p>
            )}
          </GlassCard>
        </div>
      )}

      {/* Automatic Software Updates */}
      {activeTab === 'updates' && (
        <GlassCard className="p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200/70 dark:border-white/10 pb-4">
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <DownloadCloud className="w-5 h-5 text-indigo-500" />
                <span>{t('updaterTitle')}</span>
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Automatically checks FinAIOS releases and applies updates without manual re-downloading
              </p>
            </div>
            <Badge variant={updateInfo?.update_available ? 'warning' : 'income'} size="sm">
              {updateInfo?.update_available
                ? `v${updateInfo.latest_version} Available`
                : `v${updateInfo?.current_version || '2.2.4'} Latest`}
            </Badge>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
            <div className="p-4 rounded-xl glass-subtle">
              <span className="text-slate-500 dark:text-slate-400 block">Installed Build</span>
              <span className="text-base font-bold font-mono text-slate-900 dark:text-slate-100 mt-1 block">
                v{updateInfo?.current_version || '2.2.4'}
              </span>
            </div>
            <div className="p-4 rounded-xl glass-subtle">
              <span className="text-slate-500 dark:text-slate-400 block">Latest Channel Version</span>
              <span className="text-base font-bold font-mono text-indigo-600 dark:text-indigo-400 mt-1 block">
                v{updateInfo?.latest_version || '2.2.4'}
              </span>
            </div>
            <div className="p-4 rounded-xl glass-subtle">
              <span className="text-slate-500 dark:text-slate-400 block">Target Package</span>
              <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-1 block truncate">
                {updateInfo?.asset_name || 'FinAIOS Desktop Package'}
              </span>
            </div>
          </div>

          {updateInfo?.release_notes && (
            <div className="p-4 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.02] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 dark:border-white/10 pb-2.5">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                    Release Notes
                  </span>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 border border-indigo-500/25">
                    v{updateInfo?.latest_version || '2.2.4'}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                  {updateInfo?.created_at && (
                    <span>Built: {new Date(updateInfo.created_at).toLocaleString()}</span>
                  )}
                  {updateInfo?.published_at && (
                    <span>Updated: {new Date(updateInfo.published_at).toLocaleString()}</span>
                  )}
                </div>
              </div>
              <MarkdownRenderer
                content={(() => {
                  const raw = String(updateInfo.release_notes || '');
                  const target = String(updateInfo.asset_name || '').toLowerCase();
                  const osPrefixes = [
                    { key: 'windows', match: /-\s*\*\*windows/i },
                    { key: 'linux', match: /-\s*\*\*linux/i },
                    { key: 'macos', match: /-\s*\*\*macos/i },
                    { key: 'android', match: /-\s*\*\*android/i },
                    { key: 'ios', match: /-\s*\*\*ios/i },
                  ];
                  const activeKey = target.endsWith('.exe')
                    ? 'windows'
                    : target.endsWith('.dmg')
                      ? 'macos'
                      : target.endsWith('.apk')
                        ? 'android'
                        : target.endsWith('.ipa')
                          ? 'ios'
                          : 'linux';
                  const filteredLines = raw
                    .split('\n')
                    .filter((line) => {
                      const hit = osPrefixes.find((p) => p.match.test(line));
                      return !hit || hit.key === activeKey;
                    });
                  return filteredLines.join('\n').trim() || raw;
                })()}
              />
            </div>
          )}

          {updateProgress && updateProgress.status !== 'idle' && (
            <div
              className={`p-4 rounded-xl border space-y-2 ${
                updateProgress.status === 'failed'
                  ? 'border-rose-500/30 bg-rose-500/10'
                  : 'border-indigo-500/30 bg-indigo-500/10'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  {updateProgress.status === 'installing'
                    ? 'Launching Installer...'
                    : updateProgress.status === 'completed'
                      ? 'Installer Ready'
                      : updateProgress.status === 'failed'
                        ? 'Download Interrupted'
                        : `Downloading FinAIOS v${updateProgress.target_version || updateInfo?.latest_version || ''}...`}
                </span>
                <span className="font-mono font-bold text-indigo-600 dark:text-indigo-300">
                  {updateProgress.total_bytes > 0
                    ? `${(updateProgress.downloaded_bytes / (1024 * 1024)).toFixed(1)} MB / ${(updateProgress.total_bytes / (1024 * 1024)).toFixed(1)} MB (${updateProgress.progress || 0}%)`
                    : updateProgress.downloaded_bytes > 0
                      ? `${(updateProgress.downloaded_bytes / (1024 * 1024)).toFixed(1)} MB`
                      : `${updateProgress.progress || 0}%`}
                </span>
              </div>
              <div className="w-full h-2.5 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    updateProgress.status === 'failed'
                      ? 'bg-rose-500'
                      : updateProgress.status === 'installing' || updateProgress.status === 'completed'
                        ? 'bg-emerald-500'
                        : 'bg-indigo-500 animate-pulse'
                  }`}
                  style={{
                    width: `${Math.max(
                      updateProgress.status === 'downloading' && !updateProgress.progress ? 12 : 0,
                      Math.min(100, updateProgress.progress || 0)
                    )}%`,
                  }}
                />
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                {updateProgress.message}
              </p>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <Button
              type="button"
              variant="secondary"
              icon={RefreshCw}
              isLoading={checkingUpdate}
              onClick={() => handleCheckUpdates(true)}
            >
              {t('checkForUpdates')}
            </Button>

            <div className="flex flex-wrap items-center gap-2">
              {updateInfo?.release_url && (
                <button
                  type="button"
                  onClick={() => openDownloadLink('https://finaios.vercel.app/download#downloads')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5 border border-slate-200 dark:border-white/10 transition-colors"
                >
                  <span>View Release</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </button>
              )}
              {updateInfo?.download_url && (
                <button
                  type="button"
                  onClick={() => {
                    openDownloadLink(updateInfo.download_url);
                    showToast({
                      title: 'Browser Download Started',
                      message: `Downloading ${updateInfo.asset_name} in your default browser.`,
                      type: 'info',
                    });
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium text-indigo-700 dark:text-indigo-300 bg-indigo-500/10 hover:bg-indigo-500/20 border border-indigo-500/25 transition-colors"
                >
                  <DownloadCloud className="w-3.5 h-3.5" />
                  <span>Direct Download</span>
                </button>
              )}
              <Button
                type="button"
                variant="primary"
                icon={DownloadCloud}
                disabled={!updateInfo?.update_available || !updateInfo?.download_url || installingUpdate}
                isLoading={installingUpdate}
                onClick={handleInstallUpdate}
              >
                {installingUpdate
                  ? updateProgress?.status === 'installing'
                    ? 'Installing...'
                    : `Downloading ${updateProgress?.progress || 0}%`
                  : t('updateAutomaticallyNow')}
              </Button>
            </div>
          </div>
        </GlassCard>
      )}

      {/* Built-in User Guide */}
      <GlassCard>
        <div className="space-y-3">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            FinAIOS Quick User Guide
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-slate-600 dark:text-slate-300">
            <div className="p-3.5 rounded-xl border border-slate-200/80 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.02]">
              <p className="font-semibold text-slate-900 dark:text-slate-100 mb-1">1. Payment Profile &amp; QR</p>
              <p>Open <strong>Payment Profile</strong> to save your own UPI ID (Google Pay / PhonePe), Gmail, Bank Accounts, and Cards. Your UPI QR appears automatically on Udhaar receipts.</p>
            </div>
            <div className="p-3.5 rounded-xl border border-slate-200/80 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.02]">
              <p className="font-semibold text-slate-900 dark:text-slate-100 mb-1">2. Udhaar Khata &amp; Receipts</p>
              <p>Open <strong>Udhaar Khata</strong> to add customer credit with itemized rates, taxes, deposits, due dates, 1-click WhatsApp reminders, and downloadable PDF receipts.</p>
            </div>
            <div className="p-3.5 rounded-xl border border-slate-200/80 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.02]">
              <p className="font-semibold text-slate-900 dark:text-slate-100 mb-1">3. History &amp; 29-Day Auto Backup</p>
              <p>Your ledger &amp; account statement syncs automatically every 29 days to your connected Gmail, and can be exported anytime as CSV or Vault JSON.</p>
            </div>
            <div className="p-3.5 rounded-xl border border-slate-200/80 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.02]">
              <p className="font-semibold text-slate-900 dark:text-slate-100 mb-1">4. Mobile &amp; Desktop Modes</p>
              <p>On Desktop, use the full sidebar. On Mobile, tap the bottom bar (<strong>More</strong> opens a compact module grid including Settings).</p>
            </div>
          </div>
        </div>
      </GlassCard>
    </div>
  );
};
