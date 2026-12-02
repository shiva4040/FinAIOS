import React, { useState, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useFinance } from '../context/FinanceContext';
import { useToast } from '../context/ToastContext';
import { settingsApi } from '../api/settings';
import { AIConfigPanel } from '../components/ai/AIConfigPanel';
import { GlassCard } from '../components/common/GlassCard';
import { Button } from '../components/common/Button';
import { Input, Select } from '../components/common/Input';
import { Badge } from '../components/common/Badge';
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
} from 'lucide-react';

export const SettingsPage = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, updateProfile } = useAuth();
  const { theme, setTheme } = useTheme();
  const { currency, setCurrency, userSettings, setUserSettings } = useFinance();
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

  useEffect(() => {
    if (user) {
      setProfileForm({
        name: user.name || '',
        email: user.email || '',
      });
    }
  }, [user]);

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
    try {
      const updated = await settingsApi.updateSettings({
        currency,
        date_format: dateFormat,
        language,
      });
      if (setUserSettings) setUserSettings(updated);
      showToast({
        title: 'Preferences Saved',
        message: 'Localization and formatting settings updated.',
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

  const tabs = [
    { id: 'profile', label: 'Profile', icon: User },
    { id: 'ai', label: 'AI Chatbot API', icon: Sparkles },
    { id: 'security', label: 'Security', icon: Shield },
    { id: 'preferences', label: 'Preferences', icon: Sliders },
    { id: 'appearance', label: 'Appearance', icon: Palette },
    { id: 'notifications', label: 'Notifications', icon: Bell },
  ];

  return (
    <div className="space-y-6 sm:space-y-8 animate-fade-in max-w-5xl mx-auto">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-100 font-sans">
          Workspace Settings & Configuration
        </h1>
        <p className="text-xs sm:text-sm text-slate-400 mt-1">
          Manage your account credentials, security, localization, and appearance
        </p>
      </div>

      <div className="flex items-center gap-1.5 border-b border-white/10 pb-2 overflow-x-auto no-scrollbar">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => handleTabChange(tab.id)}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition-all ${
                isActive
                  ? 'bg-indigo-600/20 text-white border border-indigo-500/30 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'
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
          <form onSubmit={handleSaveProfile} className="space-y-6 max-w-2xl">
            <div className="flex items-center gap-4 pb-4 border-b border-white/10">
              <div className="w-16 h-16 rounded-2xl bg-indigo-600/30 border border-indigo-400/40 flex items-center justify-center text-xl font-bold text-indigo-200 uppercase">
                {(profileForm.name || profileForm.email || 'U').slice(0, 2)}
              </div>
              <div>
                <h3 className="text-base font-semibold text-slate-100">
                  {profileForm.name || 'Account Profile'}
                </h3>
                <p className="text-xs text-slate-400">{profileForm.email}</p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                label="Display Name"
                value={profileForm.name}
                onChange={(e) =>
                  setProfileForm({ ...profileForm, name: e.target.value })
                }
                required
              />
              <Input
                label="Account Email"
                type="email"
                value={profileForm.email}
                onChange={(e) =>
                  setProfileForm({ ...profileForm, email: e.target.value })
                }
                required
              />
            </div>

            <div className="flex justify-end pt-3">
              <Button type="submit" variant="primary" icon={Check} isLoading={isSavingProfile}>
                Save Profile Changes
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
        </div>
      )}

      {activeTab === 'preferences' && (
        <GlassCard className="space-y-6 max-w-2xl">
          <div>
            <h3 className="text-base font-semibold text-slate-100">Regional & Financial Formatting</h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Configure base ledger currency display and date serialization
            </p>
          </div>

          <div className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">
                Primary Financial Currency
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
                      ? 'bg-indigo-600/20 border-indigo-500/50 text-white font-semibold'
                      : 'glass-subtle text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <span className="text-base font-bold font-mono">₹ INR</span>
                  <p className="text-[11px] text-slate-400 mt-0.5">Indian Rupee (₹)</p>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setCurrency('USD');
                    showToast({ title: 'Currency Changed', message: 'Set to US Dollar ($)', type: 'info' });
                  }}
                  className={`p-3.5 rounded-xl border text-left transition-all ${
                    currency === 'USD'
                      ? 'bg-indigo-600/20 border-indigo-500/50 text-white font-semibold'
                      : 'glass-subtle text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <span className="text-base font-bold font-mono">$ USD</span>
                  <p className="text-[11px] text-slate-400 mt-0.5">US Dollar ($)</p>
                </button>
              </div>
            </div>

            <Select
              label="Date Display Format"
              value={dateFormat}
              onChange={(e) => setDateFormat(e.target.value)}
              options={[
                { value: 'DD MMM YYYY', label: 'DD MMM YYYY' },
                { value: 'MM/DD/YYYY', label: 'MM/DD/YYYY' },
                { value: 'YYYY-MM-DD', label: 'YYYY-MM-DD (ISO 8601)' },
              ]}
            />

            <Select
              label="Application Language"
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              options={[
                { value: 'en', label: 'English' },
                { value: 'en-GB', label: 'English (UK)' },
                { value: 'hi', label: 'हिंदी (Hindi)' },
              ]}
            />
          </div>

          <div className="flex justify-end pt-2">
            <Button variant="primary" onClick={handleSavePreferences}>
              Save Preferences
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
                  <span className="font-semibold text-slate-200 block">{item.title}</span>
                  <p className="text-slate-400 mt-0.5 text-[11px]">{item.desc}</p>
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
                    notificationsConfig[item.key] ? 'bg-indigo-600' : 'bg-slate-700'
                  }`}
                >
                  <div
                    className={`w-5 h-5 rounded-full bg-white transition-transform ${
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
    </div>
  );
};
