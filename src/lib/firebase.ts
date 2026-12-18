import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithCredential,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  sendEmailVerification,
  signOut as firebaseSignOut,
  onAuthStateChanged,
  User,
} from 'firebase/auth';
import { getFirestore, doc, getDocFromServer } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { FirestoreErrorInfo, OperationType } from '../types';

export const BOOTSTRAPPED_ADMIN_EMAIL = 'najaruddinmansoor785@gmail.com';
export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

export const SHEETS_SCOPE = 'https://www.googleapis.com/auth/spreadsheets';

const googleProvider = new GoogleAuthProvider();
googleProvider.addScope(SHEETS_SCOPE);
googleProvider.setCustomParameters({ prompt: 'select_account' });

// In-memory OAuth access token cache only (never stored in localStorage/sessionStorage)
let cachedAccessToken: string | null = null;
let tokenListeners: Array<(token: string | null) => void> = [];

function notifyTokenListeners(token: string | null) {
  for (const cb of tokenListeners) {
    cb(token);
  }
}

export function subscribeAccessToken(cb: (token: string | null) => void): () => void {
  tokenListeners.push(cb);
  cb(cachedAccessToken);
  return () => {
    tokenListeners = tokenListeners.filter((item) => item !== cb);
  };
}

export function getAccessToken(): string | null {
  return cachedAccessToken;
}

export function clearAccessToken(): void {
  cachedAccessToken = null;
  notifyTokenListeners(null);
}

// Startup Firestore connection check
async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration. Firestore client is offline.');
    }
  }
}
void testConnection();

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function subscribeAuth(callback: (user: User | null) => void): () => void {
  return onAuthStateChanged(auth, (user) => {
    if (!user) {
      cachedAccessToken = null;
      notifyTokenListeners(null);
    }
    callback(user);
  });
}

interface GoogleOAuthTokenResponse {
  access_token?: string;
  error?: string;
  error_description?: string;
}

interface GoogleAccountsOAuth2 {
  initTokenClient: (config: {
    client_id: string;
    scope: string;
    callback: (response: GoogleOAuthTokenResponse) => void;
    error_callback?: (err: { type?: string; message?: string }) => void;
  }) => {
    requestAccessToken: (overrideConfig?: { prompt?: string }) => void;
  };
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: GoogleAccountsOAuth2;
      };
    };
  }
}

let cachedDomainAuthorized: boolean | null = null;

function hostnameMatchesAuthorizedDomain(hostname: string, domain: string): boolean {
  const host = hostname.toLowerCase();
  const allowed = domain.toLowerCase();
  return host === allowed || host.endsWith(`.${allowed}`);
}

async function checkDomainAuthorization(): Promise<boolean | null> {
  if (typeof window === 'undefined' || !firebaseConfig.apiKey) return null;
  try {
    const res = await fetch(
      `https://www.googleapis.com/identitytoolkit/v3/relyingparty/getProjectConfig?key=${encodeURIComponent(firebaseConfig.apiKey)}`
    );
    if (!res.ok) return null;
    const data = (await res.json()) as { authorizedDomains?: string[] };
    if (!Array.isArray(data.authorizedDomains)) return null;
    const hostname = window.location.hostname;
    const ok = data.authorizedDomains.some((d) => hostnameMatchesAuthorizedDomain(hostname, d));
    cachedDomainAuthorized = ok;
    return ok;
  } catch {
    return null;
  }
}
void checkDomainAuthorization();

function signInWithGoogleIdentityServices(): Promise<{
  user: User;
  accessToken: string | null;
}> {
  return new Promise((resolve, reject) => {
    const oauth2 = window.google?.accounts?.oauth2;
    const clientId = (firebaseConfig as { oAuthClientId?: string }).oAuthClientId;
    if (!oauth2 || !clientId) {
      const err = new Error('auth/unauthorized-domain') as Error & { code?: string };
      err.code = 'auth/unauthorized-domain';
      reject(err);
      return;
    }

    const tokenClient = oauth2.initTokenClient({
      client_id: clientId,
      scope: `openid email profile ${SHEETS_SCOPE}`,
      callback: async (resp) => {
        if (resp.error || !resp.access_token) {
          reject(new Error(resp.error_description || resp.error || 'Google sign-in was cancelled.'));
          return;
        }
        try {
          const credential = GoogleAuthProvider.credential(null, resp.access_token);
          const userCred = await signInWithCredential(auth, credential);
          cachedAccessToken = resp.access_token;
          notifyTokenListeners(resp.access_token);
          resolve({ user: userCred.user, accessToken: resp.access_token });
        } catch (err) {
          reject(err);
        }
      },
      error_callback: (err) => {
        reject(new Error(err?.message || err?.type || 'Google sign-in popup could not be opened.'));
      },
    });

    tokenClient.requestAccessToken({ prompt: 'select_account' });
  });
}

export async function signInWithGooglePopup(): Promise<{
  user: User;
  accessToken: string | null;
}> {
  const oauth2Available = Boolean(
    window.google?.accounts?.oauth2 && (firebaseConfig as { oAuthClientId?: string }).oAuthClientId
  );

  // If preflight detected this domain is missing from Firebase Auth authorizedDomains,
  // use GIS + signInWithCredential synchronously inside the click gesture to bypass auth/unauthorized-domain.
  if (cachedDomainAuthorized === false && oauth2Available) {
    return signInWithGoogleIdentityServices();
  }

  try {
    const result = await signInWithPopup(auth, googleProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    const token = credential?.accessToken ?? null;
    if (token) {
      cachedAccessToken = token;
      notifyTokenListeners(token);
    }
    return { user: result.user, accessToken: token };
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code || '';
    const msg = err instanceof Error ? err.message : '';
    if (
      (code === 'auth/unauthorized-domain' || msg.includes('auth/unauthorized-domain')) &&
      oauth2Available
    ) {
      try {
        return await signInWithGoogleIdentityServices();
      } catch {
        throw err;
      }
    }
    throw err;
  }
}

export async function signInWithEmail(email: string, password: string): Promise<User> {
  const result = await signInWithEmailAndPassword(auth, email.trim(), password);
  return result.user;
}

export async function registerWithEmail(email: string, password: string): Promise<User> {
  const result = await createUserWithEmailAndPassword(auth, email.trim(), password);
  await sendEmailVerification(result.user);
  return result.user;
}

export async function sendPasswordReset(email: string): Promise<void> {
  await sendPasswordResetEmail(auth, email.trim());
}

export async function resendVerificationEmail(user: User): Promise<void> {
  await sendEmailVerification(user);
}

export async function logout(): Promise<void> {
  cachedAccessToken = null;
  notifyTokenListeners(null);
  await firebaseSignOut(auth);
}
