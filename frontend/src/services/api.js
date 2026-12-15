import axios from 'axios';
import { auth } from '../config/firebase';

export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api';

const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 60000,
});

export async function getAuthToken() {
  if (!auth?.currentUser) return null;
  try {
    return await auth.currentUser.getIdToken();
  } catch (err) {
    await new Promise((r) => setTimeout(r, 600));
    try {
      return await auth.currentUser.getIdToken();
    } catch {
      if (auth.currentUser?.accessToken) {
        return auth.currentUser.accessToken;
      }
      throw err;
    }
  }
}

apiClient.interceptors.request.use(async (config) => {
  if (config.url === '/health') {
    return config;
  }
  const token = await getAuthToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

apiClient.interceptors.response.use((response) => {
  const contentType = response.headers?.['content-type'] || '';
  if (
    typeof response.data === 'string' &&
    (contentType.includes('text/html') || response.data.trimStart().startsWith('<!'))
  ) {
    return Promise.reject(
      new Error('Backend API is not connected on this domain. Configure VITE_API_BASE_URL or use the full-stack URL.')
    );
  }
  return response;
});

const asArray = (data) => (Array.isArray(data) ? data : []);

export async function getAuthHeaders() {
  const token = await getAuthToken();
  if (token) {
    return { Authorization: `Bearer ${token}` };
  }
  return {};
}

export function buildWorkspaceWsUrl(workspaceId, token) {
  const base = API_BASE_URL.replace(/\/$/, '');
  if (base.startsWith('http://') || base.startsWith('https://')) {
    const wsBase = base.replace(/^http/, 'ws');
    return `${wsBase}/ws/workspaces/${workspaceId}?token=${encodeURIComponent(token || '')}`;
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}${base}/ws/workspaces/${workspaceId}?token=${encodeURIComponent(token || '')}`;
}

export const api = {
  // Health & Auth
  health: () => apiClient.get('/health').then((r) => r.data),
  syncUser: () => apiClient.post('/auth/sync').then((r) => r.data),

  // Conversations
  listConversations: (params = {}) => apiClient.get('/conversations', { params }).then((r) => asArray(r.data)),
  createConversation: (payload) => apiClient.post('/conversations', payload).then((r) => r.data),
  getConversation: (id) => apiClient.get(`/conversations/${id}`).then((r) => r.data),
  updateConversation: (id, payload) => apiClient.patch(`/conversations/${id}`, payload).then((r) => r.data),
  deleteConversation: (id) => apiClient.delete(`/conversations/${id}`).then((r) => r.data),
  listMessages: (id) => apiClient.get(`/conversations/${id}/messages`).then((r) => asArray(r.data)),

  // Chat actions
  sendMessage: (id, payload) => apiClient.post(`/chat/${id}/message`, payload).then((r) => r.data),
  regenerateLast: (id) => apiClient.post(`/chat/${id}/regenerate`).then((r) => r.data),
  updateFeedback: (messageId, feedback) =>
    apiClient.patch(`/chat/messages/${messageId}/feedback`, { feedback }).then((r) => r.data),

  streamChatMessage: async ({ conversationId, content, toolId, files = [], onEvent }) => {
    const formData = new FormData();
    formData.append('content', content);
    if (toolId) formData.append('tool_id', toolId);
    files.forEach((f) => formData.append('files', f));

    const headers = await getAuthHeaders();
    const res = await fetch(`${API_BASE_URL}/chat/${conversationId}/stream`, {
      method: 'POST',
      headers,
      body: formData,
    });

    if (!res.ok) {
      let detail = `Streaming failed (${res.status})`;
      try {
        const errJson = await res.json();
        if (errJson?.detail) detail = errJson.detail;
      } catch {
        // ignore JSON parse error
      }
      throw new Error(detail);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n\n');
      buffer = lines.pop() || '';
      for (const block of lines) {
        const line = block.split('\n').find((l) => l.startsWith('data: '));
        if (!line) continue;
        try {
          const parsed = JSON.parse(line.slice(6));
          onEvent(parsed);
        } catch {
          // ignore partial event
        }
      }
    }
  },

  // AI Tools
  listTools: () => apiClient.get('/tools').then((r) => r.data),
  toggleFavouriteTool: (toolId, isFavourite) =>
    apiClient.put(`/tools/${toolId}/favourite`, { is_favourite: isFavourite }).then((r) => r.data),
  runTool: ({ toolId, prompt, options = {}, saveToHistory = true, file = null }) => {
    const formData = new FormData();
    formData.append('prompt', prompt);
    formData.append('options_json', JSON.stringify(options));
    formData.append('save_to_history', String(saveToHistory));
    if (file) formData.append('file', file);
    return apiClient.post(`/tools/${toolId}/run`, formData).then((r) => r.data);
  },

  // Settings & Profile
  getProfile: () => apiClient.get('/settings/profile').then((r) => r.data),
  updateProfile: (payload) => apiClient.patch('/settings/profile', payload).then((r) => r.data),
  getPreferences: () => apiClient.get('/settings/preferences').then((r) => r.data),
  updatePreferences: (payload) => apiClient.patch('/settings/preferences', payload).then((r) => r.data),

  // Analytics
  getAnalyticsOverview: (period = 'weekly') =>
    apiClient.get('/analytics/overview', { params: { period } }).then((r) => r.data),

  // Voice AI Assistant
  voiceRespond: ({ transcript = '', conversationId = null, language = 'English (US)', responseStyle = 'concise', audioBlob = null }) => {
    const formData = new FormData();
    formData.append('transcript', transcript);
    if (conversationId) formData.append('conversation_id', conversationId);
    formData.append('language', language);
    formData.append('response_style', responseStyle);
    if (audioBlob) {
      const ext = audioBlob.type?.includes('ogg') ? 'ogg' : audioBlob.type?.includes('mp4') ? 'm4a' : 'webm';
      formData.append('audio', audioBlob, `voice-input.${ext}`);
    }
    return apiClient.post('/voice/respond', formData).then((r) => r.data);
  },

  // Collaborators & Shared Workspaces
  listWorkspaces: () => apiClient.get('/workspaces').then((r) => asArray(r.data)),
  createWorkspace: (payload) => apiClient.post('/workspaces', payload).then((r) => r.data),
  inviteWorkspaceMember: (workspaceId, email) =>
    apiClient.post(`/workspaces/${workspaceId}/invite`, { email }).then((r) => r.data),
  listInvitations: () => apiClient.get('/invitations').then((r) => asArray(r.data)),
  acceptInvitation: (invitationId) =>
    apiClient.post(`/invitations/${invitationId}/accept`).then((r) => r.data),
  rejectInvitation: (invitationId) =>
    apiClient.post(`/invitations/${invitationId}/reject`).then((r) => r.data),
  listWorkspaceMembers: (workspaceId) =>
    apiClient.get(`/workspaces/${workspaceId}/members`).then((r) => asArray(r.data)),
  removeWorkspaceMember: (workspaceId, userId) =>
    apiClient.delete(`/workspaces/${workspaceId}/members/${userId}`).then((r) => r.data),
  listWorkspaceMessages: (workspaceId) =>
    apiClient.get(`/workspaces/${workspaceId}/messages`).then((r) => asArray(r.data)),
  sendWorkspaceMessage: (workspaceId, payload) =>
    apiClient.post(`/workspaces/${workspaceId}/messages`, payload).then((r) => r.data),
  listWorkspaceActivity: (workspaceId) =>
    apiClient.get(`/workspaces/${workspaceId}/activity`).then((r) => asArray(r.data)),

  // Smart Prompt Improver
  improvePrompt: (payload) => apiClient.post('/prompts/improve', payload).then((r) => r.data),
  regeneratePrompt: (payload) => apiClient.post('/prompts/regenerate', payload).then((r) => r.data),
  listPromptHistory: () => apiClient.get('/prompts/history').then((r) => asArray(r.data)),
  updatePrompt: (promptId, payload) => apiClient.put(`/prompts/${promptId}`, payload).then((r) => r.data),
  deletePrompt: (promptId) => apiClient.delete(`/prompts/${promptId}`).then((r) => r.data),
};

export default apiClient;
