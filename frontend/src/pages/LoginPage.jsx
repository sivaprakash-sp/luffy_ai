import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Eye, EyeOff, Loader2, Lock, Mail, User } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/Toast';
import { markIntroCompleted } from '../components/ProtectedRoute';

export default function LoginPage() {
  const { user, loading, isFirebaseConfigured, login, register, loginWithGoogle, resetPassword } = useAuth();
  const { addToast } = useToast();
  const navigate = useNavigate();

  const [mode, setMode] = useState('login'); // 'login' | 'register' | 'reset'
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!loading && user) {
      markIntroCompleted();
      navigate('/dashboard', { replace: true });
    }
  }, [user, loading, navigate]);

  const validate = () => {
    const cleanEmail = email.trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return 'Please enter a valid email address.';
    }
    if (mode === 'reset') return '';
    if (!password || password.length < 6) {
      return 'Password must be at least 6 characters long.';
    }
    if (mode === 'register') {
      if (!fullName.trim()) return 'Please enter your full name.';
      if (password !== confirmPassword) return 'Passwords do not match.';
    }
    return '';
  };

  const formatFirebaseError = (err) => {
    const code = err?.code || '';
    if (code === 'auth/operation-not-allowed') {
      return 'This sign-in method is not enabled in Firebase Console (luffy-ai-6c5d3 -> Authentication -> Sign-in method). Enable Email/Password and Google.';
    }
    if (code === 'auth/unauthorized-domain') {
      return `Domain "${window.location.hostname}" is not authorized in Firebase Console -> Authentication -> Settings -> Authorized domains. Open http://localhost:5173/ or add this domain.`;
    }
    if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
      return 'Invalid email or password. Please check your credentials or create a new account.';
    }
    if (code === 'auth/email-already-in-use') {
      return 'An account with this email already exists. Try signing in instead.';
    }
    if (code === 'auth/weak-password') {
      return 'Password is too weak. Use at least 6 characters.';
    }
    if (code === 'auth/popup-closed-by-user') {
      return 'Google sign-in popup was closed before completing sign-in.';
    }
    if (code === 'auth/network-request-failed') {
      return 'Network error contacting Firebase. Check your internet connection or browser shields.';
    }
    return err?.message?.replace('Firebase: ', '') || 'Authentication failed.';
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const validationErr = validate();
    if (validationErr) {
      setErrorMsg(validationErr);
      return;
    }

    setErrorMsg('');
    setSubmitting(true);
    try {
      if (mode === 'reset') {
        await resetPassword(email.trim());
        addToast('Password reset email sent. Check your inbox.', 'success');
        setMode('login');
      } else if (mode === 'register') {
        await register({ fullName, email: email.trim(), password, rememberMe });
        markIntroCompleted();
        addToast('Welcome to Luffy AI! Account created.', 'success');
        navigate('/dashboard', { replace: true });
      } else {
        await login({ email: email.trim(), password, rememberMe });
        markIntroCompleted();
        addToast('Signed in successfully.', 'success');
        navigate('/dashboard', { replace: true });
      }
    } catch (err) {
      const msg = formatFirebaseError(err);
      setErrorMsg(msg);
      addToast(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setErrorMsg('');
    setSubmitting(true);
    try {
      const signedInUser = await loginWithGoogle(rememberMe);
      if (signedInUser) {
        markIntroCompleted();
        addToast('Signed in with Google.', 'success');
        navigate('/dashboard', { replace: true });
      }
    } catch (err) {
      const msg = formatFirebaseError(err);
      setErrorMsg(msg);
      addToast(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="bg-background text-on-background font-body min-h-screen relative overflow-x-hidden flex items-center justify-center p-gutter-md md:p-gutter-xl">
      {/* Abstract AI-Inspired Background */}
      <div className="fixed inset-0 z-0 pointer-events-none">
        <img src="/assets/login-bg.jpg" alt="" className="w-full h-full object-cover opacity-35" />
        <div className="absolute inset-0 bg-gradient-to-b from-background/80 via-background/60 to-background" />
        <div className="gold-particle absolute top-1/4 left-1/4 w-2 h-2 rounded-full bg-primary opacity-40" />
        <div className="gold-particle-delay absolute top-1/3 right-1/4 w-3 h-3 rounded-full bg-secondary opacity-30" />
        <div className="gold-particle-slow absolute bottom-1/4 left-1/3 w-1.5 h-1.5 rounded-full bg-primary opacity-50" />
        <div className="gold-particle absolute bottom-1/3 right-1/3 w-2 h-2 rounded-full bg-secondary opacity-40" />
      </div>

      {/* Auth Container */}
      <main className="relative z-10 w-full max-w-md">
        <div className="bg-surface/90 backdrop-blur-xl border border-outline-variant rounded-xl p-gutter-lg md:p-gutter-xl shadow-2xl flex flex-col gap-gutter-lg">
          {/* Brand Header */}
          <header className="flex flex-col items-center text-center gap-gutter-sm">
            <div className="flex items-center gap-gutter-sm">
              <img
                src="/assets/luffy-logo.jpg"
                alt="Luffy AI Logo"
                className="w-12 h-12 rounded-lg object-cover bg-on-background border border-primary/40"
              />
              <span className="font-headline text-headline-md text-on-surface tracking-tight">Luffy AI</span>
            </div>
            <div className="flex flex-col gap-gutter-xs mt-2">
              <h1 className="font-headline text-headline-lg-mobile md:text-headline-lg text-on-surface">
                {mode === 'login'
                  ? 'Welcome back'
                  : mode === 'register'
                  ? 'Create your account'
                  : 'Reset your password'}
              </h1>
              <p className="text-body-md text-on-surface-variant">
                {mode === 'login'
                  ? 'Sign in to continue your AI workspace and conversations.'
                  : mode === 'register'
                  ? 'Start exploring Luffy AI with Firebase security & persistent history.'
                  : 'Enter your email and we will send you a Firebase password reset link.'}
              </p>
            </div>
          </header>

          {!isFirebaseConfigured && (
            <div className="rounded-md bg-primary-container/60 border border-primary/40 px-3.5 py-2.5 text-body-sm text-on-primary-container">
              Firebase Web config is not set in <code>frontend/.env</code>. Add your <code>VITE_FIREBASE_*</code> keys to enable live sign-in.
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="rounded-md bg-error/15 border border-error/50 px-3.5 py-2.5 text-body-sm text-error"
            >
              {errorMsg}
            </div>
          )}

          {/* Auth Form */}
          <form className="flex flex-col gap-gutter-md" onSubmit={handleSubmit} noValidate>
            {mode === 'register' && (
              <label className="flex flex-col gap-gutter-xs w-full">
                <span className="font-label text-label-md text-on-surface">Full name</span>
                <div className="relative flex items-center">
                  <User className="w-4 h-4 absolute left-3.5 text-on-surface-variant pointer-events-none" />
                  <input
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Enter your full name"
                    required
                    className="w-full rounded-md bg-surface-container-low border border-outline-variant pl-11 pr-gutter-md py-3 text-body-md text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:ring-1 focus:ring-primary focus:outline-none transition-colors"
                  />
                </div>
              </label>
            )}

            <label className="flex flex-col gap-gutter-xs w-full">
              <span className="font-label text-label-md text-on-surface">Email address</span>
              <div className="relative flex items-center">
                <Mail className="w-4 h-4 absolute left-3.5 text-on-surface-variant pointer-events-none" />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  inputMode="email"
                  autoComplete="email"
                  required
                  className="w-full rounded-md bg-surface-container-low border border-outline-variant pl-11 pr-gutter-md py-3 text-body-md text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:ring-1 focus:ring-primary focus:outline-none transition-colors"
                />
              </div>
            </label>

            {mode !== 'reset' && (
              <label className="flex flex-col gap-gutter-xs w-full">
                <span className="font-label text-label-md text-on-surface">Password</span>
                <div className="relative flex items-center">
                  <Lock className="w-4 h-4 absolute left-3.5 text-on-surface-variant pointer-events-none" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    required
                    className="w-full rounded-md bg-surface-container-low border border-outline-variant pl-11 pr-11 py-3 text-body-md text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:ring-1 focus:ring-primary focus:outline-none transition-colors"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-3 text-on-surface-variant hover:text-primary transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-full p-1"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </label>
            )}

            {mode === 'register' && (
              <label className="flex flex-col gap-gutter-xs w-full">
                <span className="font-label text-label-md text-on-surface">Confirm password</span>
                <div className="relative flex items-center">
                  <Lock className="w-4 h-4 absolute left-3.5 text-on-surface-variant pointer-events-none" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter your password"
                    autoComplete="new-password"
                    required
                    className="w-full rounded-md bg-surface-container-low border border-outline-variant pl-11 pr-gutter-md py-3 text-body-md text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:ring-1 focus:ring-primary focus:outline-none transition-colors"
                  />
                </div>
              </label>
            )}

            {mode === 'login' && (
              <div className="flex items-center justify-between gap-gutter-sm">
                <label className="inline-flex items-center gap-gutter-sm cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="w-4 h-4 rounded-sm bg-surface-container-low border-outline text-primary focus:ring-primary focus:ring-offset-0"
                  />
                  <span className="text-body-sm text-on-surface-variant">Remember me</span>
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg('');
                    setMode('reset');
                  }}
                  className="text-label-md text-primary hover:text-secondary transition-colors"
                >
                  Forgot password?
                </button>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full inline-flex items-center justify-center gap-gutter-sm px-gutter-lg py-3 rounded-md bg-gradient-to-r from-primary to-secondary text-on-primary font-label hover:opacity-90 active:scale-95 transition-transform disabled:opacity-60 mt-1"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span className="text-label-lg">Please wait...</span>
                </>
              ) : (
                <>
                  <span className="text-label-lg">
                    {mode === 'login'
                      ? 'Sign In'
                      : mode === 'register'
                      ? 'Create Account'
                      : 'Send Reset Link'}
                  </span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>

          {mode !== 'reset' && (
            <>
              <div className="relative flex items-center py-1">
                <div className="flex-grow border-t border-outline-variant" />
                <span className="shrink mx-gutter-sm text-label-sm text-on-surface-variant">OR CONTINUE WITH</span>
                <div className="flex-grow border-t border-outline-variant" />
              </div>

              <button
                type="button"
                disabled={submitting}
                onClick={handleGoogleSignIn}
                className="w-full inline-flex items-center justify-center gap-gutter-sm px-gutter-lg py-3 rounded-md bg-surface-container-high border border-outline-variant text-on-surface font-label hover:border-primary hover:text-primary transition-colors disabled:opacity-60"
              >
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="currentColor"
                    d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27c3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10c5.35 0 9.25-3.67 9.25-9.09c0-1.15-.15-1.81-.15-1.81Z"
                  />
                </svg>
                <span className="text-label-lg">Continue with Google</span>
              </button>
            </>
          )}

          <footer className="text-center pt-1">
            {mode === 'login' ? (
              <p className="text-body-sm text-on-surface-variant">
                Don&apos;t have an account?
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg('');
                    setMode('register');
                  }}
                  className="font-label text-label-md text-primary hover:text-secondary transition-colors ml-1"
                >
                  Create new account
                </button>
              </p>
            ) : (
              <p className="text-body-sm text-on-surface-variant">
                Already have an account?
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg('');
                    setMode('login');
                  }}
                  className="font-label text-label-md text-primary hover:text-secondary transition-colors ml-1"
                >
                  Sign in
                </button>
              </p>
            )}
          </footer>
        </div>
      </main>
    </div>
  );
}
