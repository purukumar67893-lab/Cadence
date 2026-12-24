import { initializeApp, getApp, getApps } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Firestore,
  type Unsubscribe,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import type { UsageStatusPayload } from './types/studio';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);

export const auth = getAuth(app);

let firestoreInstance: Firestore;
try {
  firestoreInstance = initializeFirestore(
    app,
    { experimentalForceLongPolling: true },
    firebaseConfig.firestoreDatabaseId
  );
} catch {
  firestoreInstance = getFirestore(app, firebaseConfig.firestoreDatabaseId);
}
export const db = firestoreInstance;

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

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

export async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.includes('the client is offline')
    ) {
      return false;
    }
    return true;
  }
}

export async function signInWithGoogle() {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  return signInWithPopup(auth, provider);
}

export async function signOutUser() {
  return signOut(auth);
}

function sanitizeSafeString(value: string, maxLen: number, fallback: string) {
  const clean = value.trim().slice(0, maxLen);
  return clean.length > 0 ? clean : fallback;
}

export async function syncUserToFirestore(
  user: User,
  usage: UsageStatusPayload
): Promise<void> {
  if (!user.uid || user.emailVerified === false) return;

  const userPath = `users/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);
  const safeEmail = sanitizeSafeString(
    user.email || usage.email || `${user.uid}@verified.user`,
    254,
    `${user.uid}@verified.user`
  );
  const safeName = sanitizeSafeString(
    user.displayName || usage.displayName || safeEmail.split('@')[0] || 'Studio User',
    120,
    'Studio User'
  );
  const safeTz = sanitizeSafeString(usage.timezone, 64, 'UTC');

  let userSnap;
  try {
    userSnap = await getDoc(userRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, userPath);
  }

  if (!userSnap.exists()) {
    try {
      await setDoc(userRef, {
        uid: user.uid,
        email: safeEmail,
        displayName: safeName,
        timezone: safeTz,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, userPath);
    }
  } else {
    try {
      await updateDoc(userRef, {
        timezone: safeTz,
        displayName: safeName,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, userPath);
    }
  }

  const usagePath = `users/${user.uid}/usage/daily`;
  const usageRef = doc(db, 'users', user.uid, 'usage', 'daily');

  let usageSnap;
  try {
    usageSnap = await getDoc(usageRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, usagePath);
  }

  const dailyLimit = Math.trunc(usage.dailyLimit);
  const usedCredits = Math.max(0, Math.min(dailyLimit, Math.trunc(usage.usedCredits)));
  const remainingCredits = Math.max(0, dailyLimit - usedCredits);

  if (!usageSnap.exists()) {
    try {
      await setDoc(usageRef, {
        uid: user.uid,
        dailyLimit,
        usedCredits,
        remainingCredits,
        dateKey: usage.dateKey,
        timezone: safeTz,
        nextResetAtMs: Math.trunc(usage.nextResetAtMs),
        lastResetAtMs: Math.trunc(usage.lastResetAtMs),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, usagePath);
    }
  } else {
    try {
      await updateDoc(usageRef, {
        usedCredits,
        remainingCredits,
        dateKey: usage.dateKey,
        timezone: safeTz,
        nextResetAtMs: Math.trunc(usage.nextResetAtMs),
        lastResetAtMs: Math.trunc(usage.lastResetAtMs),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, usagePath);
    }
  }
}

export interface FirestoreUserProfile {
  uid: string;
  email: string;
  displayName: string;
  timezone: string;
}

export function subscribeToUserProfile(
  uid: string,
  onData: (profile: FirestoreUserProfile | null) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = `users/${uid}`;
  return onSnapshot(
    doc(db, 'users', uid),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      const data = snap.data();
      onData({
        uid: String(data.uid ?? uid),
        email: String(data.email ?? ''),
        displayName: String(data.displayName ?? ''),
        timezone: String(data.timezone ?? ''),
      });
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped);
        }
      }
    }
  );
}
