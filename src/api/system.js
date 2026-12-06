import { apiClient } from './client';
import { saveFileDownload } from '../utils/download';

export const systemApi = {
  checkUpdates: (force = false) => apiClient.get(`/system/updates?force=${force ? 'true' : 'false'}`),
  getUpdateStatus: () => apiClient.get('/system/updates/status'),
  installUpdate: () => apiClient.post('/system/updates/install', {}),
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
  getAdminOverview: (adminKey = '') =>
    apiClient.get('/admin/overview', adminKey ? { headers: { 'X-Admin-Key': adminKey } } : {}),
};
