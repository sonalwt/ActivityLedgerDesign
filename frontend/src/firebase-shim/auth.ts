/**
 * Firebase Auth compatibility shim.
 * Backed by the FastAPI /api/auth endpoints + JWT.
 */
import { api, setToken, getToken } from './api';
import { realtime } from './realtime';

export interface FirebaseUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  emailVerified: boolean;
  isAnonymous: boolean;
  tenantId: string | null;
  providerData: { providerId: string; email: string | null }[];
}

type AuthListener = (user: FirebaseUser | null) => void;

class AuthInstance {
  currentUser: FirebaseUser | null = null;
  private listeners = new Set<AuthListener>();

  _setUser(profile: any | null) {
    if (!profile) {
      this.currentUser = null;
    } else {
      this.currentUser = {
        uid: profile.id,
        email: profile.email || null,
        displayName: profile.fullName || null,
        emailVerified: true,
        isAnonymous: false,
        tenantId: null,
        providerData: [{ providerId: 'password', email: profile.email || null }],
      };
    }
    this.listeners.forEach((l) => {
      try {
        l(this.currentUser);
      } catch {
        /* ignore */
      }
    });
  }

  _addListener(l: AuthListener): () => void {
    this.listeners.add(l);
    // Fire immediately with current state
    queueMicrotask(() => l(this.currentUser));
    return () => this.listeners.delete(l);
  }
}

export const _auth = new AuthInstance();

export function getAuth(_app?: any): AuthInstance {
  return _auth;
}

export function onAuthStateChanged(auth: AuthInstance, cb: AuthListener): () => void {
  return auth._addListener(cb);
}

export async function signInWithEmailAndPassword(_auth: AuthInstance, email: string, password: string) {
  try {
    const { data } = await api.post('/api/auth/login-json', { email, password });
    setToken(data.access_token);
    _auth._setUser(data.user);
    realtime.ensure();
    return { user: _auth.currentUser! };
  } catch (e: any) {
    const detail = e?.response?.data?.detail || '';
    const err: any = new Error(detail || 'Login failed');
    err.code = detail.startsWith('auth/') ? detail : 'auth/invalid-credential';
    throw err;
  }
}

export async function createUserWithEmailAndPassword(_auth: AuthInstance, email: string, password: string) {
  // Delegate to /api/auth/register; role and fullName must be set by the caller via setDoc afterwards.
  // To preserve firebase semantics, we need to defer profile creation: the caller in Auth.tsx
  // calls createUserWithEmailAndPassword first and then setDoc with full profile. We don't yet
  // know the role/name here. We register a placeholder user that will be overwritten by setDoc.
  try {
    const placeholderName = email.split('@')[0];
    const { data } = await api.post('/api/auth/register', {
      email,
      password,
      fullName: placeholderName,
      role: 'Designer',
    });
    setToken(data.access_token);
    _auth._setUser(data.user);
    realtime.ensure();
    return { user: _auth.currentUser! };
  } catch (e: any) {
    const detail = e?.response?.data?.detail || '';
    const err: any = new Error(detail || 'Registration failed');
    err.code = detail.startsWith('auth/') ? detail : 'auth/internal-error';
    throw err;
  }
}

export async function signOut(_auth: AuthInstance) {
  try {
    if (getToken()) {
      await api.post('/api/auth/logout');
    }
  } catch {
    /* ignore */
  }
  setToken(null);
  realtime.close();
  _auth._setUser(null);
}

export async function sendPasswordResetEmail(_auth: AuthInstance, email: string) {
  const form = new FormData();
  form.append('email', email);
  await api.post('/api/auth/password-reset', form);
}

export class GoogleAuthProvider {
  static PROVIDER_ID = 'google.com';
  providerId = 'google.com';
}

/**
 * signInWithPopup uses Google Identity Services in the browser to obtain an ID token,
 * then exchanges it with the backend.
 */
export async function signInWithPopup(_auth: AuthInstance, _provider: GoogleAuthProvider) {
  const clientId = (import.meta as any).env?.VITE_GOOGLE_CLIENT_ID;
  if (!clientId) {
    const err: any = new Error('Google Client ID not configured. Set VITE_GOOGLE_CLIENT_ID.');
    err.code = 'auth/operation-not-allowed';
    throw err;
  }

  const idToken = await new Promise<string>((resolve, reject) => {
    const w = window as any;
    const finish = () => {
      const initGsi = () => {
        try {
          w.google.accounts.id.initialize({
            client_id: clientId,
            callback: (resp: any) => {
              if (resp?.credential) resolve(resp.credential);
              else reject(new Error('No credential returned'));
            },
          });
          w.google.accounts.id.prompt();
        } catch (e) {
          reject(e);
        }
      };
      if (w.google?.accounts?.id) {
        initGsi();
      } else {
        const script = document.createElement('script');
        script.src = 'https://accounts.google.com/gsi/client';
        script.async = true;
        script.defer = true;
        script.onload = initGsi;
        script.onerror = () => reject(new Error('Failed to load Google Identity Services'));
        document.head.appendChild(script);
      }
    };
    finish();
  });

  const role = localStorage.getItem('auth_role') || undefined;
  try {
    const { data } = await api.post('/api/auth/google', { idToken, role });
    setToken(data.access_token);
    _auth._setUser(data.user);
    realtime.ensure();
    return { user: _auth.currentUser! };
  } catch (e: any) {
    const detail = e?.response?.data?.detail || '';
    const err: any = new Error(detail || 'Google sign-in failed');
    err.code = detail.startsWith('auth/') ? detail : 'auth/internal-error';
    throw err;
  }
}

// Boot: try restoring user from existing token
(async function restoreSession() {
  if (!getToken()) {
    queueMicrotask(() => _auth._setUser(null));
    return;
  }
  try {
    const { data } = await api.get('/api/auth/me');
    _auth._setUser(data);
    realtime.ensure();
  } catch {
    setToken(null);
    _auth._setUser(null);
  }
})();
