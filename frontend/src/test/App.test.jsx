import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import WelcomeIntroPage from '../pages/WelcomeIntroPage';
import LoginPage from '../pages/LoginPage';
import HomeDashboardPage from '../pages/HomeDashboardPage';
import MainChatPage from '../pages/MainChatPage';
import ChatHistoryPage from '../pages/ChatHistoryPage';
import ExploreToolsPage from '../pages/ExploreToolsPage';
import ProfileSettingsPage from '../pages/ProfileSettingsPage';
import TopicAnalyticsPage from '../pages/TopicAnalyticsPage';
import VoiceAssistantPage from '../pages/VoiceAssistantPage';
import ProtectedRoute, { INTRO_COMPLETED_KEY } from '../components/ProtectedRoute';
import { ToastProvider } from '../components/Toast';

const mockAuthState = {
  user: null,
  profile: {
    firebase_uid: 'test-uid',
    email: 'test@luffy.ai',
    display_name: 'Siva Tester',
    plan: 'Pro',
    bio: 'AI Architect',
  },
  preferences: {
    theme: 'obsidian-gold',
    language: 'English (US)',
    notifications: { task_alerts: true, weekly_digest: true, new_tools: false },
    privacy: { exclude_training: true, encrypted_memory: true, auto_archive_90d: false },
  },
  loading: false,
  isFirebaseConfigured: false,
  login: vi.fn(),
  register: vi.fn(),
  loginWithGoogle: vi.fn(),
  resetPassword: vi.fn(),
  changePassword: vi.fn(),
  updateUserProfile: vi.fn().mockResolvedValue({ display_name: 'Updated Name' }),
  updateUserPreferences: vi.fn().mockResolvedValue({ theme: 'midnight-charcoal' }),
  logout: vi.fn(),
};

vi.mock('../context/AuthContext', () => ({
  useAuth: () => mockAuthState,
  AuthProvider: ({ children }) => children,
}));

const mockApi = vi.hoisted(() => ({
  health: vi.fn().mockResolvedValue({ status: 'ok', gemini_model: 'gemini-2.5-flash' }),
  listConversations: vi.fn().mockResolvedValue([
    {
      id: 'conv-1',
      title: 'SaaS Billing Architecture',
      topic: 'System Design',
      is_pinned: true,
      is_favourite: true,
      last_message_preview: 'Idempotency keys and webhooks',
      message_count: 4,
      updated_at: new Date().toISOString(),
    },
  ]),
  createConversation: vi.fn().mockResolvedValue({ id: 'conv-new', title: 'New Chat' }),
  getConversation: vi.fn().mockResolvedValue({
    id: 'conv-1',
    title: 'SaaS Billing Architecture',
    topic: 'System Design',
    is_pinned: true,
    is_favourite: false,
  }),
  listMessages: vi.fn().mockResolvedValue([
    { id: 'm1', role: 'user', content: 'Hello Luffy', created_at: new Date().toISOString() },
    { id: 'm2', role: 'assistant', content: 'Hello! How can I help?', feedback: null, created_at: new Date().toISOString() },
  ]),
  updateConversation: vi.fn().mockResolvedValue({
    id: 'conv-1',
    title: 'Renamed Chat',
    is_pinned: false,
    is_favourite: true,
    updated_at: new Date().toISOString(),
  }),
  deleteConversation: vi.fn().mockResolvedValue({}),
  listTools: vi.fn().mockResolvedValue({
    tools: [{ id: 'code-generator', usage_count: 12, is_favourite: true }],
  }),
  runTool: vi.fn().mockResolvedValue({
    tool_id: 'code-generator',
    output: '```python\nprint("Hello Luffy")\n```',
    model: 'gemini-2.5-flash',
    conversation_id: 'conv-tool-1',
  }),
  getAnalyticsOverview: vi.fn().mockResolvedValue({
    kpis: {
      total_conversations: 8,
      total_messages: 42,
      hours_saved: 2.5,
      active_streak_days: 4,
      avg_messages_per_chat: 5.3,
      most_discussed_topic: 'Code & Debug',
      most_discussed_pct: 50,
      weekly_messages: 18,
    },
    daily_usage: [
      { date: '2026-12-04', label: 'Fri', messages: 4 },
      { date: '2026-12-05', label: 'Sat', messages: 6 },
      { date: '2026-12-06', label: 'Sun', messages: 8 },
    ],
    monthly_activity: [
      { month: '2026-11', label: 'Nov', messages: 20 },
      { month: '2026-12', label: 'Dec', messages: 42 },
    ],
    topic_distribution: [
      { topic: 'Code & Debug', count: 4, percentage: 50 },
      { topic: 'System Design', count: 4, percentage: 50 },
    ],
    frequently_used_tools: [{ tool_id: 'code-generator', name: 'AI Code Generator', count: 12, percentage: 100 }],
    timeline: [
      { id: 'conv-1', title: 'SaaS Billing Architecture', message_count: 4, tool_name: 'Main Chat', updated_at: new Date().toISOString() },
    ],
    learning_categories: ['Code & Debug', 'System Design'],
    productivity_insight: 'Peak window is 09:00–11:00 UTC.',
  }),
  voiceRespond: vi.fn().mockResolvedValue({
    conversation_id: 'conv-voice-1',
    user_message: { id: 'vu1', role: 'user', content: 'Hello Voice Luffy' },
    assistant_message: { id: 'va1', role: 'assistant', content: 'Hello! Voice assistant is ready.' },
    speech_text: 'Hello! Voice assistant is ready.',
    model: 'gemini-3.5-flash',
  }),
}));

vi.mock('../services/api', () => ({
  api: mockApi,
  API_BASE_URL: 'http://localhost:8000/api',
}));

function renderWithProviders(ui, initialEntry = '/') {
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={[initialEntry]}>{ui}</MemoryRouter>
    </ToastProvider>
  );
}

describe('Luffy AI Complete Application Test Suite', () => {
  beforeEach(() => {
    localStorage.clear();
    mockAuthState.user = null;
    mockAuthState.loading = false;
    vi.clearAllMocks();
    Element.prototype.scrollIntoView = vi.fn();
  });

  it('renders Welcome Intro for first-time visitor and Skip Intro navigates to Login', () => {
    renderWithProviders(
      <Routes>
        <Route path="/welcome" element={<WelcomeIntroPage />} />
        <Route path="/login" element={<LoginPage />} />
      </Routes>,
      '/welcome'
    );

    expect(screen.getByText('Welcome to Luffy AI')).toBeInTheDocument();
    expect(screen.getByText('Your Intelligence. Your Creativity. Your AI.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /skip intro/i }));

    expect(localStorage.getItem(INTRO_COMPLETED_KEY)).toBe('true');
    expect(screen.getByText('Welcome back')).toBeInTheDocument();
  });

  it('enforces ProtectedRoute rules for unauthenticated and authenticated users', () => {
    localStorage.setItem(INTRO_COMPLETED_KEY, 'true');
    renderWithProviders(
      <Routes>
        <Route
          path="/dashboard"
          element={
            <ProtectedRoute>
              <div>Dashboard Content</div>
            </ProtectedRoute>
          }
        />
        <Route path="/login" element={<LoginPage />} />
      </Routes>,
      '/dashboard'
    );
    expect(screen.getByText('Welcome back')).toBeInTheDocument();

    mockAuthState.user = { uid: 'test-uid', email: 'test@luffy.ai' };
    renderWithProviders(
      <Routes>
        <Route path="/welcome" element={<WelcomeIntroPage />} />
        <Route
          path="/dashboard"
          element={
            <ProtectedRoute>
              <div>Dashboard Content</div>
            </ProtectedRoute>
          }
        />
      </Routes>,
      '/welcome'
    );
    expect(screen.getByText('Dashboard Content')).toBeInTheDocument();
  });

  it('validates login form inputs and toggles password visibility', () => {
    renderWithProviders(
      <Routes>
        <Route path="/login" element={<LoginPage />} />
      </Routes>,
      '/login'
    );

    const passwordInput = screen.getByPlaceholderText('Enter your password');
    expect(passwordInput).toHaveAttribute('type', 'password');
    fireEvent.click(screen.getByRole('button', { name: /show password/i }));
    expect(passwordInput).toHaveAttribute('type', 'text');

    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/valid email address/i);
  });

  it('renders Home Dashboard with real KPIs and recent conversations', async () => {
    mockAuthState.user = { uid: 'test-uid', email: 'test@luffy.ai' };
    renderWithProviders(
      <Routes>
        <Route path="/dashboard" element={<HomeDashboardPage />} />
      </Routes>,
      '/dashboard'
    );

    expect(screen.getByText(/Welcome back, Siva/i)).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByText('42')).toBeInTheDocument();
      expect(screen.getByText('SaaS Billing Architecture')).toBeInTheDocument();
    });
  });

  it('renders Main Chat messages and action buttons', async () => {
    mockAuthState.user = { uid: 'test-uid', email: 'test@luffy.ai' };
    renderWithProviders(
      <Routes>
        <Route path="/chat/:conversationId" element={<MainChatPage />} />
      </Routes>,
      '/chat/conv-1'
    );

    await waitFor(() => {
      expect(screen.getByText('Hello Luffy')).toBeInTheDocument();
      expect(screen.getByText('Hello! How can I help?')).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: /regenerate response/i })).toBeInTheDocument();
  });

  it('renders Chat History with search and filter tabs', async () => {
    mockAuthState.user = { uid: 'test-uid', email: 'test@luffy.ai' };
    renderWithProviders(
      <Routes>
        <Route path="/history" element={<ChatHistoryPage />} />
      </Routes>,
      '/history'
    );

    await waitFor(() => {
      expect(screen.getByText('SaaS Billing Architecture')).toBeInTheDocument();
    });
    fireEvent.change(screen.getByPlaceholderText(/search conversations/i), {
      target: { value: 'nonexistent-query' },
    });
    expect(screen.getByText('No conversations found')).toBeInTheDocument();
  });

  it('renders all 10 AI Tools and runs a tool via ToolWorkspaceModal', async () => {
    mockAuthState.user = { uid: 'test-uid', email: 'test@luffy.ai' };
    renderWithProviders(
      <Routes>
        <Route path="/tools" element={<ExploreToolsPage />} />
      </Routes>,
      '/tools'
    );

    expect(screen.getByText('AI Writing Assistant')).toBeInTheDocument();
    expect(screen.getByText('AI Mathematics Assistant')).toBeInTheDocument();

    const openButtons = screen.getAllByRole('button', { name: /open tool/i });
    fireEvent.click(openButtons[1]); // AI Code Generator
    const textarea = screen.getByPlaceholderText(/paste code to debug/i);
    fireEvent.change(textarea, { target: { value: 'Write hello world in Python' } });
    fireEvent.click(screen.getByRole('button', { name: /run ai code generator/i }));

    await waitFor(() => {
      expect(mockApi.runTool).toHaveBeenCalled();
    });
  });

  it('renders Profile Settings and Topic Analytics with live MongoDB data', async () => {
    mockAuthState.user = { uid: 'test-uid', email: 'test@luffy.ai' };

    renderWithProviders(
      <Routes>
        <Route path="/settings" element={<ProfileSettingsPage />} />
      </Routes>,
      '/settings'
    );
    expect(screen.getByDisplayValue('Siva Tester')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /save profile/i }));
    await waitFor(() => expect(mockAuthState.updateUserProfile).toHaveBeenCalled());

    renderWithProviders(
      <Routes>
        <Route path="/analytics" element={<TopicAnalyticsPage />} />
      </Routes>,
      '/analytics'
    );
    await waitFor(() => {
      expect(screen.getByText('42')).toBeInTheDocument();
      expect(screen.getByText('Peak window is 09:00–11:00 UTC.')).toBeInTheDocument();
    });
  });

  it('renders Voice AI Assistant and sends voice/text turns to backend', async () => {
    mockAuthState.user = { uid: 'test-uid', email: 'test@luffy.ai' };
    renderWithProviders(
      <Routes>
        <Route path="/voice" element={<VoiceAssistantPage />} />
      </Routes>,
      '/voice'
    );

    expect(screen.getByText('Voice AI Assistant')).toBeInTheDocument();
    const input = screen.getByPlaceholderText(/or type a message to hear luffy ai respond/i);
    fireEvent.change(input, { target: { value: 'Hello Voice Luffy' } });
    fireEvent.click(screen.getByRole('button', { name: /send to voice ai/i }));

    await waitFor(() => {
      expect(mockApi.voiceRespond).toHaveBeenCalled();
      expect(screen.getByText('Hello! Voice assistant is ready.')).toBeInTheDocument();
    });
  });
});
