import { User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  PublicMatchSummary,
  PublicTrackRecordSummary,
  RaceFinishPayload,
  SQUAD_ROSTER,
} from '../../shared/types.ts';
import { db, handleFirestoreError, OperationType } from './firebase.ts';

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

export async function syncOrCreateUserProfile(user: User): Promise<PersistentUserProfile> {
  const userPath = `users/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);
  const displayName = (user.displayName || user.email?.split('@')[0] || 'Piloto').slice(0, 64);
  const photoURL = (user.photoURL || '').slice(0, 512);

  try {
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      const initialData = {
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
      };
      await setDoc(userRef, initialData);

      // Aislar email en subcolección privada (PII Isolation)
      if (user.email) {
        await setDoc(doc(db, 'users', user.uid, 'private', 'info'), {
          uid: user.uid,
          email: user.email.slice(0, 256),
          updatedAt: serverTimestamp(),
        });
      }

      // Publicar entrada en leaderboard sin PII
      await setDoc(doc(db, 'leaderboard', user.uid), {
        uid: user.uid,
        displayName,
        photoURL,
        credits: 1000,
        matchesPlayed: 0,
        betsWon: 0,
        netProfit: 0,
        isPublic: true,
        updatedAt: serverTimestamp(),
      });

      return {
        uid: user.uid,
        displayName,
        photoURL,
        credits: 1000,
        matchesPlayed: 0,
        betsWon: 0,
        netProfit: 0,
        lastDailyBonusAt: '',
      };
    }

    const d = snap.data();
    return {
      uid: user.uid,
      displayName: String(d.displayName || displayName),
      photoURL: String(d.photoURL || photoURL),
      credits: typeof d.credits === 'number' ? d.credits : 1000,
      matchesPlayed: typeof d.matchesPlayed === 'number' ? d.matchesPlayed : 0,
      betsWon: typeof d.betsWon === 'number' ? d.betsWon : 0,
      netProfit: typeof d.netProfit === 'number' ? d.netProfit : 0,
      lastDailyBonusAt: typeof d.lastDailyBonusAt === 'string' ? d.lastDailyBonusAt : '',
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, userPath);
  }
}

export async function persistDailyBonus(
  uid: string,
  newCredits: number,
  claimedAtIso: string
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      credits: newCredits,
      lastDailyBonusAt: claimedAtIso.slice(0, 64),
      updatedAt: serverTimestamp(),
    });
    const lbRef = doc(db, 'leaderboard', uid);
    const lbSnap = await getDoc(lbRef);
    if (lbSnap.exists()) {
      await updateDoc(lbRef, {
        credits: newCredits,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function persistRaceSettlement(
  user: User,
  profile: PersistentUserProfile,
  finish: RaceFinishPayload
): Promise<PersistentUserProfile> {
  // 1. Registrar partida (idempotente por matchId)
  const matchRef = doc(db, 'matches', finish.matchId);
  try {
    const existingMatch = await getDoc(matchRef);
    if (!existingMatch.exists()) {
      await setDoc(matchRef, {
        matchId: finish.matchId,
        roomCode: finish.roomCode,
        gameMode: finish.gameMode,
        trackKey: finish.trackKey,
        trackSeed: finish.trackSeed,
        weather: finish.weather,
        winnerCarIndex: finish.winnerCarIndex,
        winnerCarName: finish.winnerCarName.slice(0, 64),
        generationReached: finish.generationReached,
        finishTimeMs: finish.finishTimeMs,
        totalPool: finish.totalPool,
        jackpotRolloverIn: finish.jackpotRolloverIn,
        jackpotRolloverOut: finish.jackpotRolloverOut,
        reporterUid: user.uid,
        isPublic: true,
        createdAt: serverTimestamp(),
      });
    }
  } catch (err) {
    console.warn('Match record sync skipped or already exists:', err);
  }

  // 2. Actualizar récord de pista si corresponde
  if (finish.isNewRecord) {
    const recId = `${finish.trackKey}_${finish.weather}`;
    const recRef = doc(db, 'track_records', recId);
    try {
      const existingRec = await getDoc(recRef);
      if (!existingRec.exists()) {
        await setDoc(recRef, {
          recordId: recId,
          gameMode: finish.gameMode,
          trackKey: finish.trackKey,
          weather: finish.weather,
          bestTimeMs: finish.finishTimeMs,
          bestGeneration: finish.generationReached,
          bestCarName: finish.winnerCarName.slice(0, 64),
          matchId: finish.matchId,
          reporterUid: user.uid,
          isPublic: true,
          achievedAt: serverTimestamp(),
        });
      } else if (finish.finishTimeMs < existingRec.data().bestTimeMs) {
        await updateDoc(recRef, {
          gameMode: finish.gameMode,
          bestTimeMs: finish.finishTimeMs,
          bestGeneration: finish.generationReached,
          bestCarName: finish.winnerCarName.slice(0, 64),
          matchId: finish.matchId,
          reporterUid: user.uid,
          achievedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      console.warn('Track record sync skipped:', err);
    }
  }

  // 3. Registrar apuesta personal del usuario y actualizar saldo/estadísticas
  const mySettlement = finish.settlements.find((s) => !s.isGuest && s.uid === user.uid);
  if (!mySettlement) {
    return profile;
  }

  const betId = `${finish.matchId}_${user.uid}`.slice(0, 128);
  const betEntityName = SQUAD_ROSTER[mySettlement.carIndex]?.name ?? 'Escuadrón';
  try {
    const betRef = doc(db, 'bets', betId);
    const existingBet = await getDoc(betRef);
    if (!existingBet.exists()) {
      await setDoc(betRef, {
        betId,
        matchId: finish.matchId,
        userId: user.uid,
        gameMode: finish.gameMode,
        carIndex: mySettlement.carIndex,
        carName: betEntityName.slice(0, 64),
        amount: mySettlement.amount,
        payout: mySettlement.payout,
        status: mySettlement.status,
        trackKey: finish.trackKey,
        weather: finish.weather,
        createdAt: serverTimestamp(),
      });
    }

    const wonDelta = mySettlement.status === 'won' ? 1 : 0;
    const profitDelta = mySettlement.payout - mySettlement.amount;
    const updated: PersistentUserProfile = {
      ...profile,
      credits: mySettlement.newCredits,
      matchesPlayed: profile.matchesPlayed + 1,
      betsWon: profile.betsWon + wonDelta,
      netProfit: profile.netProfit + profitDelta,
    };

    await updateDoc(doc(db, 'users', user.uid), {
      credits: updated.credits,
      matchesPlayed: updated.matchesPlayed,
      betsWon: updated.betsWon,
      netProfit: updated.netProfit,
      updatedAt: serverTimestamp(),
    });

    await setDoc(doc(db, 'leaderboard', user.uid), {
      uid: user.uid,
      displayName: updated.displayName.slice(0, 64),
      photoURL: (updated.photoURL || '').slice(0, 512),
      credits: updated.credits,
      matchesPlayed: updated.matchesPlayed,
      betsWon: updated.betsWon,
      netProfit: updated.netProfit,
      isPublic: true,
      updatedAt: serverTimestamp(),
    });

    return updated;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `bets/${betId}`);
  }
}

export async function fetchPersistentHistory(uid: string): Promise<{
  matches: PublicMatchSummary[];
  bets: PersistentBetItem[];
  leaderboard: PersistentLeaderboardItem[];
  trackRecords: PublicTrackRecordSummary[];
}> {
  try {
    const [matchesSnap, betsSnap, lbSnap, recordsSnap] = await Promise.all([
      getDocs(
        query(
          collection(db, 'matches'),
          where('isPublic', '==', true),
          limit(50)
        )
      ),
      getDocs(
        query(
          collection(db, 'bets'),
          where('userId', '==', uid),
          limit(50)
        )
      ),
      getDocs(
        query(
          collection(db, 'leaderboard'),
          where('isPublic', '==', true),
          limit(50)
        )
      ),
      getDocs(
        query(collection(db, 'track_records'), where('isPublic', '==', true), limit(20))
      ),
    ]);

    const toIso = (val: any): string => {
      if (val && typeof val.toDate === 'function') return val.toDate().toISOString();
      return new Date().toISOString();
    };

    const matches: PublicMatchSummary[] = matchesSnap.docs
      .map((d) => {
        const x = d.data();
        return {
          matchId: x.matchId,
          roomCode: x.roomCode,
          gameMode: 'arena' as const,
          trackKey: x.trackKey,
          weather: x.weather,
          winnerCarIndex: x.winnerCarIndex,
          winnerCarName: x.winnerCarName,
          generationReached: x.generationReached,
          finishTimeMs: x.finishTimeMs,
          totalPool: x.totalPool,
          jackpotRolloverOut: x.jackpotRolloverOut,
          createdAt: toIso(x.createdAt),
        };
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 20);

    const bets = betsSnap.docs
      .map((d) => {
        const x = d.data();
        return {
          betId: x.betId,
          matchId: x.matchId,
          carIndex: x.carIndex,
          carName: x.carName,
          amount: x.amount,
          payout: x.payout,
          status: x.status,
          trackKey: x.trackKey,
          weather: x.weather,
          createdAt: toIso(x.createdAt),
        };
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 20);

    const leaderboard = lbSnap.docs
      .map((d) => {
        const x = d.data();
        return {
          uid: x.uid,
          displayName: x.displayName,
          photoURL: x.photoURL,
          credits: x.credits,
          matchesPlayed: x.matchesPlayed,
          betsWon: x.betsWon,
          netProfit: x.netProfit,
        };
      })
      .sort((a, b) => b.netProfit - a.netProfit)
      .slice(0, 15);

    const trackRecords: PublicTrackRecordSummary[] = recordsSnap.docs.map((d) => {
      const x = d.data();
      return {
        recordId: x.recordId,
        gameMode: 'arena',
        trackKey: x.trackKey,
        weather: x.weather,
        bestTimeMs: x.bestTimeMs,
        bestGeneration: x.bestGeneration,
        bestCarName: x.bestCarName,
        achievedAt: toIso(x.achievedAt),
      };
    });

    return {
      matches,
      bets,
      leaderboard,
      trackRecords,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'matches/bets/leaderboard');
  }
}
