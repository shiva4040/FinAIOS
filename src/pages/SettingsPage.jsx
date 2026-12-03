import React, { useState, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useFinance } from '../context/FinanceContext';
import { useToast } from '../context/ToastContext';
import { settingsApi } from '../api/settings';
import { billingApi } from '../api/billing';
import { systemApi } from '../api/system';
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
  Database,
  UploadCloud,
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
  const [selectedCompareTier, setSelectedCompareTier] = useState('pro');
  const [licenseKeyInput, setLicenseKeyInput] = useState('');
  const [upiRefInput, setUpiRefInput] = useState('');
  const [execPack, setExecPack] = useState(null);

  const [updateInfo, setUpdateInfo] = useState(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [installingUpdate, setInstallingUpdate] = useState(false);

  const [backupStatus, setBackupStatus] = useState(null);
  const [restoringBackup, setRestoringBackup] = useState(false);
  const [downloadingBackup, setDownloadingBackup] = useState(false);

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

  const handleInstallUpdate = async () => {
    setInstallingUpdate(true);
    try {
      const desktopBridge = window.pywebview?.api;
      const res = desktopBridge?.install_update
        ? await desktopBridge.install_update()
        : await systemApi.installUpdate();
      showToast({
        title: res.started ? 'Installing Update Automatically' : 'Update Status',
        message: res.message,
        type: res.started ? 'success' : 'info',
      });
    } catch (err) {
      showToast({
        title: 'Auto-Update Failed',
        message: err?.message || 'Could not apply automatic update.',
        type: 'error',
      });
    } finally {
      setInstallingUpdate(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'plans') {
      loadBillingAndExecPack();
    } else if (activeTab === 'updates') {
      handleCheckUpdates(false);
    } else if (activeTab === 'security') {
      systemApi
        .getBackupStatus()
        .then(setBackupStatus)
        .catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab]);

  const handleDownloadBackup = async () => {
    setDownloadingBackup(true);
    try {
      await systemApi.downloadBackup();
      const next = await systemApi.getBackupStatus().catch(() => null);
      if (next) setBackupStatus(next);
      showToast({
        title: 'Database Backup Saved',
        message: 'Saved a copy of your FinAIOS SQLite database cleanly.',
        type: 'success',
      });
    } catch (err) {
      showToast({
        title: 'Backup Failed',
        message: err?.message || 'Unable to export database backup.',
        type: 'error',
      });
    } finally {
      setDownloadingBackup(false);
    }
  };

  const handleRestoreBackupFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setRestoringBackup(true);
    try {
      const res = await systemApi.restoreBackup(file);
      const next = await systemApi.getBackupStatus().catch(() => null);
      if (next) setBackupStatus(next);
      showToast({
        title: 'Database Restored',
        message: res.message || 'Database restored cleanly. Reloading workspace...',
        type: 'success',
      });
      setTimeout(() => window.location.reload(), 1100);
    } catch (err) {
      showToast({
        title: 'Restore Failed',
        message: err?.message || 'Select a valid FinAIOS (.db) backup file.',
        type: 'error',
      });
    } finally {
      setRestoringBackup(false);
    }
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
    <div className="space-y-6 sm:space-y-8 animate-fade-in max-w-5xl mx-auto">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100 font-sans">
          {t('settingsTitle')}
        </h1>
        <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
          {t('settingsSubtitle')}
        </p>
      </div>

      <div className="flex items-center gap-1.5 border-b border-slate-200 dark:border-white/10 pb-2 overflow-x-auto no-scrollbar">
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
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200/70 dark:border-white/10 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-500/15 border border-indigo-200 dark:border-indigo-500/30 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
                  <Database className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    Persistent Database Auto-Backup &amp; Restore
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Automatically preserves your database on device storage across app uninstalls and lets you upload &amp; restore anytime.
                  </p>
                </div>
              </div>
              <Badge variant="income" size="sm">
                Auto-Save Active
              </Badge>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="p-3 rounded-xl glass-subtle">
                <span className="text-slate-500 dark:text-slate-400 block">Stored Records</span>
                <span className="font-mono font-bold text-slate-900 dark:text-slate-100 mt-0.5 block">
                  {backupStatus?.users_count ?? 1} account(s) • {backupStatus?.transactions_count ?? 0} tx
                </span>
              </div>
              <div className="p-3 rounded-xl glass-subtle">
                <span className="text-slate-500 dark:text-slate-400 block">Database Size</span>
                <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400 mt-0.5 block">
                  {backupStatus?.db_size_bytes
                    ? `${Math.max(1, Math.round(backupStatus.db_size_bytes / 1024))} KB`
                    : 'Active'}
                </span>
              </div>
              <div className="p-3 rounded-xl glass-subtle">
                <span className="text-slate-500 dark:text-slate-400 block">Persistent Vault Location</span>
                <span
                  className="font-mono text-[11px] text-slate-700 dark:text-slate-300 mt-0.5 block truncate"
                  title={backupStatus?.backup_path || 'Documents / FinAIOS Backups'}
                >
                  {backupStatus?.backup_path || 'Documents/FinAIOS Backups'}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <Button
                type="button"
                variant="secondary"
                icon={DownloadCloud}
                isLoading={downloadingBackup}
                onClick={handleDownloadBackup}
              >
                Download Backup (.db)
              </Button>

              <label
                className={`cursor-pointer inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white shadow-sm transition-all ${
                  restoringBackup ? 'opacity-60 pointer-events-none' : ''
                }`}
              >
                <UploadCloud className="w-4 h-4" />
                <span>{restoringBackup ? 'Restoring Database...' : 'Upload & Restore Database (.db)'}</span>
                <input
                  type="file"
                  accept=".db,.sqlite,.sqlite3"
                  onChange={handleRestoreBackupFile}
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
                { value: 'en-GB', label: 'English (UK)' },
                { value: 'hi', label: 'हिंदी (Hindi)' },
              ]}
            />
          </div>

          <div className="flex justify-end pt-2">
            <Button variant="primary" onClick={handleSavePreferences}>
              {t('savePreferences')}
            </Button>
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

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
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
                Automatically follows your operating system Light or Dark appearance in real time.
              </p>
            </div>

            <div
              onClick={() => handleThemeSelect('dark')}
              className={`p-5 rounded-2xl border cursor-pointer transition-all ${
                theme === 'dark'
                  ? 'border-indigo-500 bg-indigo-950/20 shadow-glass-glow ring-1 ring-indigo-500'
                  : 'glass-subtle hover:border-white/20'
              }`}
            >
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <Moon className="w-5 h-5 text-indigo-400" />
                  <h4 className="text-sm font-semibold text-slate-100">Deep Obsidian Glass</h4>
                </div>
                {theme === 'dark' && <Badge variant="purple" size="sm">Active</Badge>}
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                Charcoal obsidian glass with emerald and indigo high-contrast financial accents.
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
                Clean off-white translucency with frosted glass panels and high readability.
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
                  Window Border Style
                </label>
                <button
                  type="button"
                  onClick={() => {
                    const next = !systemPrefs.frameless;
                    updateSystemPrefs({ frameless: next });
                    showToast({
                      title: 'Frame Mode Saved',
                      message: next
                        ? 'Borderless software mode enabled (applies cleanly on next launch).'
                        : 'Standard OS window titlebar selected (applies cleanly on next launch).',
                      type: 'info',
                    });
                  }}
                  className="w-full p-2.5 rounded-xl glass-subtle flex items-center justify-between text-xs border hover:border-indigo-500/40 transition-all"
                >
                  <span className="font-medium text-slate-800 dark:text-slate-200">
                    {systemPrefs.frameless ? 'Borderless Software (No OS Bar)' : 'Standard OS Frame'}
                  </span>
                  <Badge variant={systemPrefs.frameless ? 'emerald' : 'neutral'} size="sm">
                    {systemPrefs.frameless ? 'Borderless' : 'Framed'}
                  </Badge>
                </button>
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

      {/* Plans & Subscriptions (Starter / Silver / Gold) */}
      {activeTab === 'plans' && (
        <div className="space-y-6">
          <GlassCard className="p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200/70 dark:border-white/10 pb-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <Crown className="w-5 h-5 text-amber-500" />
                  <span>{t('plansHeading')}</span>
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {t('plansSubtitle')}
                </p>
              </div>

              {billingStatus && (
                <div className="flex flex-wrap items-center gap-2">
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
                    Active: {billingStatus.current_label}
                  </Badge>
                  <Badge variant="income" size="sm">
                    {billingStatus.free_tokens_remaining.toLocaleString()} /{' '}
                    {billingStatus.free_tokens_limit.toLocaleString()} tokens left
                  </Badge>
                </div>
              )}
            </div>

            {/* Interactive Silver vs Gold Switcher Tabs */}
            <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-2xl bg-slate-100/80 dark:bg-white/[0.03] border border-slate-200/80 dark:border-white/10">
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Click Silver or Gold to inspect what each tier includes:
              </div>
              <div className="flex items-center gap-2">
                {[
                  { id: 'pro', label: 'Silver (₹499/mo)' },
                  { id: 'gold', label: 'Gold (₹1,299/mo)' },
                ].map((tierBtn) => (
                  <button
                    key={tierBtn.id}
                    type="button"
                    onClick={() => setSelectedCompareTier(tierBtn.id)}
                    className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all border ${
                      selectedCompareTier === tierBtn.id
                        ? tierBtn.id === 'gold'
                          ? 'bg-amber-500 text-slate-950 border-amber-400 shadow-sm'
                          : 'bg-indigo-600 text-white border-indigo-500 shadow-sm'
                        : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-white/10 hover:border-indigo-400'
                    }`}
                  >
                    {tierBtn.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Selected Tier Properties & Silver vs Gold Exclusion Breakdown */}
            {(() => {
              const spotlight = (billingStatus?.plans || []).find((p) => p.id === selectedCompareTier);
              if (!spotlight) return null;
              return (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4 rounded-2xl border border-indigo-200/80 dark:border-indigo-500/25 bg-indigo-50/40 dark:bg-indigo-500/[0.04]">
                  <div className="space-y-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-emerald-700 dark:text-emerald-300 uppercase tracking-wider">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Provided in {spotlight.name}</span>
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
                      <XCircle className="w-4 h-4" />
                      <span>
                        {spotlight.id === 'gold'
                          ? 'Zero Restrictions — Full Suite Unlocked'
                          : 'Exclusive to Gold (Not in Silver)'}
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
                      <p className="text-xs text-emerald-700 dark:text-emerald-300">
                        Gold includes 100% of Silver capabilities plus 1,000,000 AI tokens, automated Tax Reserve Advisories, and priority UPI/support SLA.
                      </p>
                    )}
                  </div>
                </div>
              );
            })()}

            {/* 3 Tier Cards with Dual Pricing & Included/Excluded Summary */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {(billingStatus?.plans || []).map((plan) => {
                const isActive = billingStatus?.current_tier === plan.id;
                return (
                  <div
                    key={plan.id}
                    onClick={() => plan.id !== 'basic' && setSelectedCompareTier(plan.id)}
                    className={`rounded-2xl p-5 border flex flex-col justify-between transition-all cursor-pointer ${
                      plan.id === 'gold'
                        ? 'border-amber-500/45 bg-amber-500/5 hover:border-amber-400'
                        : plan.highlighted
                          ? 'border-indigo-500/45 bg-indigo-500/5 hover:border-indigo-400'
                          : 'border-slate-200 dark:border-white/10 bg-white/40 dark:bg-white/[0.02]'
                    }`}
                  >
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                          {plan.name}
                        </span>
                        <Badge
                          variant={
                            plan.id === 'gold'
                              ? 'warning'
                              : plan.id === 'pro'
                                ? 'purple'
                                : 'neutral'
                          }
                          size="sm"
                        >
                          {plan.badge}
                        </Badge>
                      </div>
                      <div>
                        <div className="text-2xl font-bold font-mono text-slate-900 dark:text-white">
                          {plan.price_monthly}
                        </div>
                        {plan.price_secondary && (
                          <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                            {plan.price_secondary}
                          </p>
                        )}
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-400">
                        {plan.description}
                      </p>
                      <ul className="space-y-1.5 pt-2 border-t border-slate-200/70 dark:border-white/10">
                        {plan.features.map((feat) => (
                          <li
                            key={feat}
                            className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-300"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
                            <span>{feat}</span>
                          </li>
                        ))}
                        {(plan.not_included || []).map((excl) => (
                          <li
                            key={excl}
                            className="flex items-start gap-2 text-xs text-slate-400 dark:text-slate-500 line-through"
                          >
                            <XCircle className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                            <span>{excl}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="pt-5">
                      <Button
                        type="button"
                        variant={isActive ? 'secondary' : 'primary'}
                        className="w-full"
                        disabled={isActive || upgradingTier !== null || loadingBilling}
                        isLoading={upgradingTier === plan.id}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleUpgradePlan(plan.id);
                        }}
                      >
                        {isActive ? 'Current Active Plan' : `Activate ${plan.name}`}
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Side-by-Side Comparison Table */}
            {(billingStatus?.comparison_rows || []).length > 0 && (
              <div className="pt-4 border-t border-slate-200/70 dark:border-white/10 space-y-3">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  {t('silverVsGoldCompare')}
                </h3>
                <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-white/10">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-slate-100 dark:bg-white/[0.04] text-slate-700 dark:text-slate-300">
                      <tr>
                        <th className="py-2.5 px-3 font-semibold">Feature / Capability</th>
                        <th className="py-2.5 px-3 font-semibold">Starter Free</th>
                        <th className="py-2.5 px-3 font-semibold text-indigo-600 dark:text-indigo-300">
                          Silver (₹499/mo)
                        </th>
                        <th className="py-2.5 px-3 font-semibold text-amber-600 dark:text-amber-300">
                          Gold (₹1,299/mo)
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/70 dark:divide-white/10">
                      {billingStatus.comparison_rows.map((row) => (
                        <tr key={row.feature} className="hover:bg-slate-50 dark:hover:bg-white/[0.02]">
                          <td className="py-2.5 px-3 font-medium text-slate-900 dark:text-slate-200">
                            {row.feature}
                          </td>
                          <td className="py-2.5 px-3 text-slate-500 dark:text-slate-400">{row.basic}</td>
                          <td className="py-2.5 px-3 text-indigo-700 dark:text-indigo-300 font-medium">
                            {row.silver}
                          </td>
                          <td className="py-2.5 px-3 text-amber-700 dark:text-amber-300 font-semibold">
                            {row.gold}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Billing Contact List & UPI Transaction Section */}
            <div className="pt-4 border-t border-slate-200/70 dark:border-white/10 grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="p-4 rounded-2xl glass-subtle border border-slate-200/80 dark:border-white/10 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <QrCode className="w-4 h-4 text-indigo-500" />
                    <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100 uppercase tracking-wider">
                      {t('upiContactHeading')}
                    </h4>
                  </div>
                  <Badge variant="purple" size="sm">UPI Instant</Badge>
                </div>

                <div className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300">
                  <div className="flex items-center justify-between gap-2 p-2 rounded-xl bg-white/70 dark:bg-white/[0.03] border border-slate-200/60 dark:border-white/10">
                    <div>
                      <span className="text-[10px] text-slate-500 block">Official FinAIOS UPI Handle</span>
                      <code className="font-mono font-bold text-indigo-600 dark:text-indigo-300">
                        {billingStatus?.payment_contact?.upi_id || 'finaios@upi'}
                      </code>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(billingStatus?.payment_contact?.upi_id || 'finaios@upi');
                          showToast({ title: 'UPI ID Copied', message: 'finaios@upi copied to clipboard.', type: 'success' });
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 text-[11px] font-semibold hover:bg-indigo-100"
                      >
                        <Copy className="w-3 h-3" />
                        <span>Copy</span>
                      </button>
                      <a
                        href={`upi://pay?pa=${billingStatus?.payment_contact?.upi_id || 'finaios@upi'}&pn=FinAIOS&am=${selectedCompareTier === 'gold' ? '1299' : '499'}&cu=INR`}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-semibold hover:bg-emerald-500"
                      >
                        Pay ₹{selectedCompareTier === 'gold' ? '1,299' : '499'}
                      </a>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-[11px]">
                    <div className="flex items-center gap-1.5">
                      <Mail className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                      <span>{billingStatus?.payment_contact?.support_email || 'billing@finaios.in'}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Phone className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                      <span>{billingStatus?.payment_contact?.helpline || '+91 8000-404-404'}</span>
                    </div>
                    <div className="flex items-center gap-1.5 sm:col-span-2 text-slate-500 dark:text-slate-400">
                      <Building2 className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        Supported UPI Apps:{' '}
                        {(billingStatus?.payment_contact?.supported_apps || ['GPay', 'PhonePe', 'Paytm', 'BHIM']).join(' · ')}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="p-4 rounded-2xl glass-subtle border border-slate-200/80 dark:border-white/10 space-y-3 flex flex-col justify-between">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Input
                    label="UPI Transaction ID / UTR Ref"
                    placeholder="e.g. 432198765432"
                    value={upiRefInput}
                    onChange={(e) => setUpiRefInput(e.target.value)}
                  />
                  <Input
                    label="Or Commercial License Key"
                    placeholder="FAI-GOLD-... (optional)"
                    value={licenseKeyInput}
                    onChange={(e) => setLicenseKeyInput(e.target.value)}
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                  {billingStatus?.license_key_masked ? (
                    <span>
                      Saved Ref / Key:{' '}
                      <code className="font-mono font-semibold text-indigo-600 dark:text-indigo-400">
                        {billingStatus.license_key_masked}
                      </code>
                    </span>
                  ) : (
                    <span>Enter your UPI UTR after paying to activate Silver or Gold immediately.</span>
                  )}
                </div>
              </div>
            </div>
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
                : `v${updateInfo?.current_version || '1.1.4'} Latest`}
            </Badge>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
            <div className="p-4 rounded-xl glass-subtle">
              <span className="text-slate-500 dark:text-slate-400 block">Installed Build</span>
              <span className="text-base font-bold font-mono text-slate-900 dark:text-slate-100 mt-1 block">
                v{updateInfo?.current_version || '1.1.4'}
              </span>
            </div>
            <div className="p-4 rounded-xl glass-subtle">
              <span className="text-slate-500 dark:text-slate-400 block">Latest Channel Version</span>
              <span className="text-base font-bold font-mono text-indigo-600 dark:text-indigo-400 mt-1 block">
                v{updateInfo?.latest_version || '1.1.4'}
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
            <div className="p-4 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.02] space-y-1.5">
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Release Notes
              </div>
              <MarkdownRenderer content={updateInfo.release_notes} />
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

            <div className="flex items-center gap-2">
              {updateInfo?.release_url && (
                <a
                  href={updateInfo.release_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5 border border-slate-200 dark:border-white/10 transition-colors"
                >
                  <span>View Release</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
              <Button
                type="button"
                variant="primary"
                icon={DownloadCloud}
                disabled={!updateInfo?.update_available || !updateInfo?.download_url}
                isLoading={installingUpdate}
                onClick={handleInstallUpdate}
              >
                {t('updateAutomaticallyNow')}
              </Button>
            </div>
          </div>
        </GlassCard>
      )}
    </div>
  );
};
