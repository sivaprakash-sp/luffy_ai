import { initializeApp, getApps } from 'firebase/app';
import { getAnalytics, isSupported as isAnalyticsSupported } from 'firebase/analytics';
import {
  getAuth,
  GoogleAuthProvider,
  setPersistence,
  browserLocalPersistence,
  browserSessionPersistence,
} from 'firebase/auth';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || 'AIzaSyA6jxPAhLIxjiUW0uSk8qzjU9GE7aVaK9c',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || 'luffy-ai-6c5d3.firebaseapp.com',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || 'luffy-ai-6c5d3',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || 'luffy-ai-6c5d3.firebasestorage.app',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '246674075223',
  appId: import.meta.env.VITE_FIREBASE_APP_ID || '1:246674075223:web:ff6ee3d7c5adf13efd7d12',
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID || 'G-B1X9MWE15W',
};

export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey &&
    !firebaseConfig.apiKey.startsWith('your_') &&
    firebaseConfig.authDomain &&
    firebaseConfig.projectId
);

let appInstance = null;
let authInstance = null;
let googleProvider = null;

if (isFirebaseConfigured) {
  appInstance = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
  authInstance = getAuth(appInstance);
  googleProvider = new GoogleAuthProvider();
  googleProvider.setCustomParameters({ prompt: 'select_account' });

  if (typeof window !== 'undefined' && firebaseConfig.measurementId) {
    isAnalyticsSupported()
      .then((supported) => {
        if (supported && appInstance) {
          getAnalytics(appInstance);
        }
      })
      .catch(() => {});
  }
}

export async function applyAuthPersistence(rememberMe) {
  if (!authInstance) return;
  await setPersistence(
    authInstance,
    rememberMe ? browserLocalPersistence : browserSessionPersistence
  );
}

export { appInstance as firebaseApp, authInstance as auth, googleProvider };
