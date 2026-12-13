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
