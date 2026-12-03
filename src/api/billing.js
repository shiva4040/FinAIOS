import { apiClient } from './client';

export const billingApi = {
  getPlans: () => apiClient.get('/billing/plans'),
  upgradePlan: (tier, licenseKey = null, upiReference = null) =>
    apiClient.post('/billing/upgrade', {
      tier,
      license_key: licenseKey || null,
      upi_reference: upiReference || null,
    }),
  getExecutivePack: () => apiClient.get('/billing/executive-pack'),
};
