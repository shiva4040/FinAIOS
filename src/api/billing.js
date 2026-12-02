import { apiClient } from './client';

export const billingApi = {
  getPlans: () => apiClient.get('/billing/plans'),
  upgradePlan: (tier, licenseKey = null) =>
    apiClient.post('/billing/upgrade', {
      tier,
      license_key: licenseKey || null,
    }),
  getExecutivePack: () => apiClient.get('/billing/executive-pack'),
};
