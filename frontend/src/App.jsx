import { Component } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { ToastProvider } from './components/Toast';
import ProtectedRoute, { hasCompletedIntro } from './components/ProtectedRoute';
import SidebarLayout from './components/SidebarLayout';
import WelcomeIntroPage from './pages/WelcomeIntroPage';
import LoginPage from './pages/LoginPage';
import HomeDashboardPage from './pages/HomeDashboardPage';
import MainChatPage from './pages/MainChatPage';
import ChatHistoryPage from './pages/ChatHistoryPage';
import ExploreToolsPage from './pages/ExploreToolsPage';
import ProfileSettingsPage from './pages/ProfileSettingsPage';
import TopicAnalyticsPage from './pages/TopicAnalyticsPage';
import VoiceAssistantPage from './pages/VoiceAssistantPage';
import CollaboratorsPage from './pages/CollaboratorsPage';
import SmartPromptImproverPage from './pages/SmartPromptImproverPage';

class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="min-h-screen bg-[#101010] text-[#F5F5F5] flex flex-col items-center justify-center p-6 text-center gap-4">
          <h1 className="text-2xl font-semibold text-[#D4AF37]">Luffy AI encountered a rendering error</h1>
          <p className="text-sm text-[#A1A1AA] max-w-lg">{this.state.error.message}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="px-4 py-2 rounded-md bg-[#D4AF37] text-[#1C1B1B] font-semibold text-sm"
          >
            Reload Page
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

function RootRedirect() {
  if (!hasCompletedIntro()) {
    return <Navigate to="/welcome" replace />;
  }
  return <Navigate to="/dashboard" replace />;
}

function ProtectedShell({ children }) {
  return (
    <ProtectedRoute>
      <SidebarLayout>{children}</SidebarLayout>
    </ProtectedRoute>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ToastProvider>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<RootRedirect />} />
            <Route path="/welcome" element={<WelcomeIntroPage />} />
            <Route path="/login" element={<LoginPage />} />

            <Route
              path="/dashboard"
              element={
                <ProtectedShell>
                  <HomeDashboardPage />
                </ProtectedShell>
              }
            />
            <Route
              path="/chat"
              element={
                <ProtectedShell>
                  <MainChatPage />
                </ProtectedShell>
              }
            />
            <Route
              path="/chat/:conversationId"
              element={
                <ProtectedShell>
                  <MainChatPage />
                </ProtectedShell>
              }
            />
            <Route
              path="/history"
              element={
                <ProtectedShell>
                  <ChatHistoryPage />
                </ProtectedShell>
              }
            />
            <Route
              path="/tools"
              element={
                <ProtectedShell>
                  <ExploreToolsPage />
                </ProtectedShell>
              }
            />
            <Route
              path="/settings"
              element={
                <ProtectedShell>
                  <ProfileSettingsPage />
                </ProtectedShell>
              }
            />
            <Route
              path="/analytics"
              element={
                <ProtectedShell>
                  <TopicAnalyticsPage />
                </ProtectedShell>
              }
            />
            <Route
              path="/voice"
              element={
                <ProtectedShell>
                  <VoiceAssistantPage />
                </ProtectedShell>
              }
            />
            <Route
              path="/collaborators"
              element={
                <ProtectedShell>
                  <CollaboratorsPage />
                </ProtectedShell>
              }
            />
            <Route
              path="/prompt-improver"
              element={
                <ProtectedShell>
                  <SmartPromptImproverPage />
                </ProtectedShell>
              }
            />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </ToastProvider>
    </ErrorBoundary>
  );
}
