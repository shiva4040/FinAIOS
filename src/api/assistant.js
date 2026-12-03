import { apiClient } from './client';

export const assistantApi = {
  chat: (message, conversationId = null, currency = 'INR') =>
    apiClient.post('/assistant/chat', {
      message,
      conversation_id: conversationId,
      currency,
    }),
  voiceChat: (audioBlob, conversationId = null, currency = 'INR') => {
    const formData = new FormData();
    formData.append('audio', audioBlob, 'voice.webm');
    if (conversationId) formData.append('conversation_id', conversationId);
    formData.append('currency', currency || 'INR');
    return apiClient.post('/assistant/voice', formData);
  },
  getConversations: (limit = 20) => apiClient.get(`/assistant/conversations?limit=${limit}`),
  getMessages: (conversationId, limit = 50) =>
    apiClient.get(`/assistant/conversations/${conversationId}/messages?limit=${limit}`),
  updateConversation: (conversationId, title) =>
    apiClient.patch(`/assistant/conversations/${conversationId}`, { title }),
  deleteConversation: (conversationId) =>
    apiClient.delete(`/assistant/conversations/${conversationId}`),
  getConfig: () => apiClient.get('/assistant/config'),
  updateConfig: (payload) => apiClient.put('/assistant/config', payload),
  testConfig: (payload = {}) => apiClient.post('/assistant/config/test', payload),
  clearConfig: () => apiClient.delete('/assistant/config'),
};
