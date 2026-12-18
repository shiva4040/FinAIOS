import { apiClient } from './client';
import { saveFileDownload } from '../utils/download';

function getDesktopBridge() {
  if (typeof window !== 'undefined' && window.pywebview?.api) {
    return window.pywebview.api;
  }
  return null;
}

function detectClientOS() {
  if (typeof navigator === 'undefined') return '';
  const ua = `${navigator.userAgent || ''} ${navigator.platform || ''}`.toLowerCase();
  if (ua.includes('android')) return 'android';
  if (ua.includes('iphone') || ua.includes('ipad')) return 'ios';
  if (ua.includes('win')) return 'windows';
  if (ua.includes('mac')) return 'macos';
  if (ua.includes('linux')) return 'linux';
  return '';
}

export function resolveClientUpdateInfo(res) {
  if (!res || typeof window === 'undefined') return res;
  const nativeBridge = window.FinaiosNative;
  if (!nativeBridge) return res;

  const latestVer = String(res.latest_version || '2.2.10').replace(/^[vV]/, '').trim();
  const fallbackApkUrl = `https://github.com/shiva4040/finAI/releases/download/v${latestVer}/FinAIOS-Android.apk`;
  const resolvedDownloadUrl =
    res.download_url && String(res.download_url).endsWith('.apk') ? res.download_url : fallbackApkUrl;

  const nativeVer =
    typeof nativeBridge.getAppVersion === 'function' ? nativeBridge.getAppVersion() : '';
  if (nativeVer && typeof nativeVer === 'string') {
    const cleanNative = nativeVer.replace(/^[vV]/, '').trim();
    const verParts = (v) => String(v || '0').split('.').map((n) => parseInt(n, 10) || 0);
    const a = verParts(latestVer);
    const b = verParts(cleanNative);
    return {
      ...res,
      latest_version: latestVer,
      current_version: cleanNative,
      asset_name: 'FinAIOS-Android.apk',
      download_url: resolvedDownloadUrl,
      update_available: a[0] > b[0] || (a[0] === b[0] && (a[1] > b[1] || (a[1] === b[1] && a[2] > b[2]))),
    };
  }

  return {
    ...res,
    latest_version: latestVer,
    current_version: '2.1.0 (Legacy APK)',
    asset_name: 'FinAIOS-Android.apk',
    download_url: resolvedDownloadUrl,
    update_available: true,
  };
}

export const systemApi = {
  checkUpdates: async (force = false) => {
    const bridge = getDesktopBridge();
    if (bridge?.check_for_updates) {
      return await bridge.check_for_updates(Boolean(force));
    }
    const clientOs = detectClientOS();
    const qs = new URLSearchParams({ force: force ? 'true' : 'false' });
    if (clientOs) qs.set('client_os', clientOs);
    return apiClient.get(`/system/updates?${qs.toString()}`);
  },
  getUpdateStatus: async () => {
    const bridge = getDesktopBridge();
    if (bridge?.get_update_status) {
      return await bridge.get_update_status();
    }
    return apiClient.get('/system/updates/status');
  },
  installUpdate: async () => {
    const bridge = getDesktopBridge();
    if (bridge?.install_update) {
      return await bridge.install_update();
    }
    return apiClient.post('/system/updates/install', {});
  },
  getBackupStatus: () => apiClient.get('/system/backup/status'),
  downloadBackup: async () => {
    const blob = await apiClient.get('/system/backup/download');
    const filename = `FinAIOS-Database-Backup-${new Date().toISOString().slice(0, 10)}.db`;
    return await saveFileDownload(blob, filename, 'application/x-sqlite3');
  },
  restoreBackup: (file) => {
    const formData = new FormData();
    formData.append('file', file);
    return apiClient.post('/system/backup/restore', formData);
  },
  exportCloudSnapshot: () => apiClient.get('/system/cloud-sync/export'),
  importCloudSnapshot: (snapshot) => apiClient.post('/system/cloud-sync/import', snapshot),
  emailStatementBackup: (toEmail = '') =>
    apiClient.post('/system/statement/email-backup', toEmail ? { to_email: toEmail } : {}),
  getAdminOverview: (adminKey = '') =>
    apiClient.get('/admin/overview', adminKey ? { headers: { 'X-Admin-Key': adminKey } } : {}),
  verifyAdminPassword: (password) =>
    apiClient.post('/admin/verify', { password }, password ? { headers: { 'X-Admin-Key': password } } : {}),
  updateAdminUserSubscription: (userId, payload, adminKey = '') =>
    apiClient.post(
      `/admin/users/${userId}/subscription`,
      payload,
      adminKey ? { headers: { 'X-Admin-Key': adminKey } } : {}
    ),
};
