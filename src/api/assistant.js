import { apiClient } from './client';

export const assistantApi = {
  chat: (message, conversationId = null, currency = 'INR', inputChannel = 'text') =>
    apiClient.post(
      '/assistant/chat',
      {
        message,
        conversation_id: conversationId,
        currency,
        input_channel: inputChannel,
      },
      { timeoutMs: 60000 }
    ),
  voiceChat: (audioBlob, conversationId = null, currency = 'INR') => {
    const formData = new FormData();
    const mime = String(audioBlob?.type || '').toLowerCase();
    const ext = mime.includes('mp4') ? 'm4a' : mime.includes('ogg') ? 'ogg' : mime.includes('wav') ? 'wav' : 'webm';
    formData.append('audio', audioBlob, `voice.${ext}`);
    if (conversationId) formData.append('conversation_id', conversationId);
    formData.append('currency', currency || 'INR');
    return apiClient.post('/assistant/voice', formData, { timeoutMs: 60000 });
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
  speakTts: async (text, lang = 'hi-IN') => {
    const token = apiClient.getToken();
    const origin = apiClient.getServerOrigin();
    const resp = await fetch(`${origin}/api/v1/assistant/tts`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ text, lang }),
    });
    if (!resp.ok) throw new Error('TTS request failed');
    return await resp.blob();
  },
};
