import { apiClient } from './client';

export const systemApi = {
  checkUpdates: (force = false) => apiClient.get(`/system/updates?force=${force ? 'true' : 'false'}`),
  installUpdate: () => apiClient.post('/system/updates/install', {}),
};
