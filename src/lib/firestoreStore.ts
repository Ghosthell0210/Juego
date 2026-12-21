import { User } from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { PublicMatchSummary, PublicTrackRecordSummary } from '../../shared/types.ts';
import { db, handleFirestoreError, OperationType } from './firebase.ts';
import { getApiUrl } from './serverEndpoint.ts';

export interface PersistentUserProfile {
  uid: string;
  displayName: string;
  photoURL: string;
  credits: number;
  matchesPlayed: number;
  betsWon: number;
  netProfit: number;
  lastDailyBonusAt: string;
}

export interface PersistentBetItem {
  betId: string;
  matchId: string;
  carIndex: number;
  carName: string;
  amount: number;
  payout: number;
  status: 'won' | 'lost' | 'rolled_over';
  trackKey: string;
  weather: string;
  createdAt: string;
}

export interface PersistentLeaderboardItem {
  uid: string;
  displayName: string;
  photoURL?: string;
  credits: number;
  matchesPlayed: number;
  betsWon: number;
  netProfit: number;
}

/**
 * Sincroniza únicamente la identidad en Firestore (PII aislada) y obtiene el saldo,
 * apuestas, estadísticas y clasificación verificados exclusivamente desde el servidor.
 */
export async function syncOrCreateUserProfile(user: User): Promise<PersistentUserProfile> {
  const userPath = `users/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);
  const displayName = (user.displayName || user.email?.split('@')[0] || 'Piloto').slice(0, 64);
  const photoURL = (user.photoURL || '').slice(0, 512);

  try {
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      await setDoc(userRef, {
        uid: user.uid,
        displayName,
        photoURL,
        credits: 1000,
        matchesPlayed: 0,
        betsWon: 0,
        netProfit: 0,
        lastDailyBonusAt: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (user.email) {
        await setDoc(doc(db, 'users', user.uid, 'private', 'info'), {
          uid: user.uid,
          email: user.email.slice(0, 256),
          updatedAt: serverTimestamp(),
        });
      }
    } else {
      const existing = snap.data();
      if (existing.displayName !== displayName || existing.photoURL !== photoURL) {
        await updateDoc(userRef, {
          displayName,
          photoURL,
          updatedAt: serverTimestamp(),
        });
      }
    }
  } catch (err) {
    // No bloquear el login si Firestore aún está inicializándose o las reglas bloquean campos antiguos
    console.warn('Sincronización de metadatos Firestore:', err);
    if ((err as { code?: string })?.code === 'permission-denied') {
      handleFirestoreError(err, OperationType.WRITE, userPath);
    }
  }

  // Obtener economía y estadísticas verificadas desde el servidor (never client-side!)
  const idToken = await user.getIdToken();
  const res = await fetch(getApiUrl('/api/economy/me'), {
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });

  if (!res.ok) {
    throw new Error('No se pudo verificar el perfil económico en el servidor.');
  }

  const data = (await res.json()) as {
    profile: {
      uid: string;
      displayName: string;
      photoURL?: string;
      credits: number;
      matchesPlayed: number;
      betsWon: number;
      netProfit: number;
      lastDailyBonusAt: number;
    };
  };

  return {
    uid: data.profile.uid,
    displayName: data.profile.displayName || displayName,
    photoURL: data.profile.photoURL || photoURL,
    credits: data.profile.credits,
    matchesPlayed: data.profile.matchesPlayed,
    betsWon: data.profile.betsWon,
    netProfit: data.profile.netProfit,
    lastDailyBonusAt:
      data.profile.lastDailyBonusAt > 0
        ? new Date(data.profile.lastDailyBonusAt).toISOString()
        : '',
  };
}

export async function fetchVerifiedHistory(user: User | null): Promise<{
  matches: PublicMatchSummary[];
  bets: PersistentBetItem[];
  leaderboard: PersistentLeaderboardItem[];
  trackRecords: PublicTrackRecordSummary[];
}> {
  if (user) {
    const idToken = await user.getIdToken();
    const res = await fetch(getApiUrl('/api/economy/me'), {
      headers: {
        Authorization: `Bearer ${idToken}`,
      },
    });
    if (res.ok) {
      const json = await res.json();
      return {
        matches: json.matches || [],
        bets: json.bets || [],
        leaderboard: json.leaderboard || [],
        trackRecords: json.trackRecords || [],
      };
    }
  }

  const pubRes = await fetch(getApiUrl('/api/public/summary'));
  if (!pubRes.ok) {
    return { matches: [], bets: [], leaderboard: [], trackRecords: [] };
  }
  const pubJson = await pubRes.json();
  return {
    matches: pubJson.matches || [],
    bets: [],
    leaderboard: pubJson.leaderboard || [],
    trackRecords: pubJson.trackRecords || [],
  };
}
