import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  getAuth,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);

export interface AuthUserInfo {
  uid: string;
  displayName: string;
  email: string;
  photoURL: string | null;
}

function mapUser(user: User | null): AuthUserInfo | null {
  if (!user) return null;
  return {
    uid: user.uid,
    displayName: user.displayName || user.email?.split('@')[0] || 'Google User',
    email: user.email || '',
    photoURL: user.photoURL,
  };
}

export function subscribeToAuth(cb: (user: AuthUserInfo | null) => void): () => void {
  return onAuthStateChanged(auth, (u) => cb(mapUser(u)));
}

export async function signInWithGoogle(options?: {
  includeYouTubeScope?: boolean;
  selectAccount?: boolean;
}): Promise<{ user: AuthUserInfo; youtubeAccessToken?: string }> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({
    prompt: options?.selectAccount !== false ? 'select_account' : 'consent',
  });
  if (options?.includeYouTubeScope) {
    provider.addScope('https://www.googleapis.com/auth/youtube.readonly');
  }

  const cred = await signInWithPopup(auth, provider);
  const oauthCred = GoogleAuthProvider.credentialFromResult(cred);
  const mapped = mapUser(cred.user);
  if (!mapped) {
    throw new Error('Google sign-in did not return an account.');
  }
  return {
    user: mapped,
    youtubeAccessToken: oauthCred?.accessToken || undefined,
  };
}

export async function signOutUser(): Promise<void> {
  await signOut(auth);
}

export async function getCurrentIdToken(forceRefresh = false): Promise<string | null> {
  const user = auth.currentUser;
  if (!user) return null;
  try {
    return await user.getIdToken(forceRefresh);
  } catch {
    return null;
  }
}
