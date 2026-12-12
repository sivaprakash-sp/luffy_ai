import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export const INTRO_COMPLETED_KEY = 'luffy_intro_completed';

export function hasCompletedIntro() {
  try {
    return localStorage.getItem(INTRO_COMPLETED_KEY) === 'true';
  } catch {
    return false;
  }
}

export function markIntroCompleted() {
  try {
    localStorage.setItem(INTRO_COMPLETED_KEY, 'true');
  } catch {
    // ignore storage restriction
  }
}

export default function ProtectedRoute({ children }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center gap-4">
        <img
          src="/assets/luffy-logo.jpg"
          alt="Luffy AI Logo"
          className="w-14 h-14 rounded-lg object-cover border border-primary/40 animate-pulse"
        />
        <p className="font-label text-label-md text-on-surface-variant">Loading your Luffy AI workspace...</p>
      </div>
    );
  }

  if (!user) {
    if (!hasCompletedIntro()) {
      return <Navigate to="/welcome" replace state={{ from: location }} />;
    }
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  return children;
}
