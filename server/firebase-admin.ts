import { getApps, initializeApp } from 'firebase-admin/app';
import { DecodedIdToken, getAuth } from 'firebase-admin/auth';
import firebaseConfig from '../firebase-applet-config.json' with { type: 'json' };

if (!getApps().length) {
  try {
    initializeApp({
      projectId: firebaseConfig.projectId,
    });
  } catch {
    try {
      initializeApp();
    } catch (e) {
      console.warn('Firebase Admin init warning:', e);
    }
  }
}

const adminAuth = getAuth();

export async function verifyFirebaseToken(token: string): Promise<DecodedIdToken | null> {
  if (!token || typeof token !== 'string') return null;
  try {
    // verifyIdToken without checkRevoked requires no IAM permissions
    return await adminAuth.verifyIdToken(token);
  } catch (err) {
    console.error('Firebase token verification failed:', err);
    return null;
  }
}
