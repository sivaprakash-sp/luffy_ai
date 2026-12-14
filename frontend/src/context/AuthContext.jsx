import { createContext, useContext, useEffect, useRef, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  getRedirectResult,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updateProfile as firebaseUpdateProfile,
  EmailAuthProvider,
  reauthenticateWithCredential,
  updatePassword,
} from 'firebase/auth';
import { applyAuthPersistence, auth, googleProvider, isFirebaseConfigured } from '../config/firebase';
import { api } from '../services/api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [firebaseUser, setFirebaseUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [preferences, setPreferences] = useState(null);
  const [loading, setLoading] = useState(true);
  const [syncError, setSyncError] = useState(null);
  const inFlightSyncRef = useRef(null);

  const applyTheme = (themeName) => {
    const root = document.documentElement;
    if (!themeName || themeName === 'obsidian-gold') {
      root.removeAttribute('data-theme');
    } else {
      root.setAttribute('data-theme', themeName);
    }
  };

  const refreshBackendUser = async () => {
    if (inFlightSyncRef.current) {
      return inFlightSyncRef.current;
    }
    inFlightSyncRef.current = (async () => {
      try {
        const syncedProfile = await api.syncUser();
        const prefs = await api.getPreferences();
        setProfile(syncedProfile);
        setPreferences(prefs);
        applyTheme(prefs?.theme);
        setSyncError(null);
      } catch (err) {
        setSyncError(err?.response?.data?.detail || err.message || 'Backend sync failed');
      } finally {
        inFlightSyncRef.current = null;
      }
    })();
    return inFlightSyncRef.current;
  };

  useEffect(() => {
    if (!isFirebaseConfigured || !auth) {
      setLoading(false);
      return;
    }

    getRedirectResult(auth).catch(() => {});

    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (user) {
        await refreshBackendUser();
      } else {
        setProfile(null);
        setPreferences(null);
        applyTheme('obsidian-gold');
      }
      setLoading(false);
    });

    return () => unsubscribe();
  }, []);

  const login = async ({ email, password, rememberMe = true }) => {
    if (!isFirebaseConfigured || !auth) {
      throw new Error('Firebase Authentication is not configured. Check frontend/.env.');
    }
    await applyAuthPersistence(rememberMe);
    const cred = await signInWithEmailAndPassword(auth, email, password);
    await refreshBackendUser();
    return cred.user;
  };

  const register = async ({ fullName, email, password, rememberMe = true }) => {
    if (!isFirebaseConfigured || !auth) {
      throw new Error('Firebase Authentication is not configured. Check frontend/.env.');
    }
    await applyAuthPersistence(rememberMe);
    const cred = await createUserWithEmailAndPassword(auth, email, password);
    if (fullName) {
      await firebaseUpdateProfile(cred.user, { displayName: fullName.trim() });
    }
    await refreshBackendUser();
    return cred.user;
  };

  const loginWithGoogle = async (rememberMe = true) => {
    if (!isFirebaseConfigured || !auth || !googleProvider) {
      throw new Error('Firebase Google Sign-In is not configured. Check frontend/.env.');
    }
    await applyAuthPersistence(rememberMe);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      await refreshBackendUser();
      return cred.user;
    } catch (err) {
      if (err?.code === 'auth/popup-blocked' || err?.code === 'auth/operation-not-supported-in-this-environment') {
        await signInWithRedirect(auth, googleProvider);
        return null;
      }
      throw err;
    }
  };

  const resetPassword = async (email) => {
    if (!isFirebaseConfigured || !auth) {
      throw new Error('Firebase Authentication is not configured.');
    }
    await sendPasswordResetEmail(auth, email);
  };

  const changePassword = async ({ currentPassword, newPassword }) => {
    if (!auth?.currentUser || !auth.currentUser.email) {
      throw new Error('No active email/password session found.');
    }
    const credential = EmailAuthProvider.credential(auth.currentUser.email, currentPassword);
    await reauthenticateWithCredential(auth.currentUser, credential);
    await updatePassword(auth.currentUser, newPassword);
  };

  const updateUserProfile = async (payload) => {
    if (auth?.currentUser && payload.display_name) {
      await firebaseUpdateProfile(auth.currentUser, { displayName: payload.display_name });
    }
    const updated = await api.updateProfile(payload);
    setProfile(updated);
    return updated;
  };

  const updateUserPreferences = async (payload) => {
    const updated = await api.updatePreferences(payload);
    setPreferences(updated);
    if (updated?.theme) applyTheme(updated.theme);
    return updated;
  };

  const logout = async () => {
    if (auth) {
      await signOut(auth);
    }
    setFirebaseUser(null);
    setProfile(null);
    setPreferences(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user: firebaseUser,
        profile,
        preferences,
        loading,
        syncError,
        isFirebaseConfigured,
        login,
        register,
        loginWithGoogle,
        resetPassword,
        changePassword,
        updateUserProfile,
        updateUserPreferences,
        refreshBackendUser,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
