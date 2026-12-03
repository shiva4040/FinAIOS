import { apiClient } from './client';

export const systemApi = {
  checkUpdates: (force = false) => apiClient.get(`/system/updates?force=${force ? 'true' : 'false'}`),
  installUpdate: () => apiClient.post('/system/updates/install', {}),
  getBackupStatus: () => apiClient.get('/system/backup/status'),
  downloadBackup: async () => {
    const blob = await apiClient.get('/system/backup/download');
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `FinAIOS-Database-Backup-${new Date().toISOString().slice(0, 10)}.db`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.URL.revokeObjectURL(url);
  },
  restoreBackup: (file) => {
    const formData = new FormData();
    formData.append('file', file);
    return apiClient.post('/system/backup/restore', formData);
  },
};
