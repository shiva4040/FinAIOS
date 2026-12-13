import { apiClient } from './client';

export const udhaarApi = {
  getPaymentProfile: () => apiClient.get('/payment-profile'),
  savePaymentProfile: (payload) => apiClient.put('/payment-profile', payload),

  listUdhaar: () => apiClient.get('/udhaar'),
  createUdhaar: (payload) => apiClient.post('/udhaar', payload),
  recordPayment: (id, payload) => apiClient.post(`/udhaar/${id}/payments`, payload),
  deleteUdhaar: (id) => apiClient.delete(`/udhaar/${id}`),
  downloadReceiptPdf: (id, customerName = 'customer') => {
    const safe = String(customerName || 'customer').replace(/[^a-zA-Z0-9_-]+/g, '_');
    return apiClient.download(`/udhaar/${id}/receipt-pdf`, `udhaar_receipt_${safe}.pdf`);
  },
};
