import fs from 'node:fs';
import path from 'node:path';
import {
  ACHIEVEMENTS_CATALOG,
  AchievementId,
  AchievementState,
  GameMode,
  MapOrTrackKey,
  MISSIONS_CATALOG,
  MissionId,
  MissionProgress,
  ProgressionSnapshot,
  PublicMatchSummary,
  PublicTrackRecordSummary,
  RaceFinishPayload,
  SQUAD_ROSTER,
  WeatherMode,
} from '../shared/types.ts';

interface StoredProgression {
  dayKey: string;
  missionProgress: Record<string, number>;
  missionClaimed: Record<string, boolean>;
  achProgress: Record<string, number>;
  achClaimed: Record<string, boolean>;
}

export type ProgressionEventKind =
  | 'bet_placed'
  | 'bet_won'
  | 'side_bet_won'
  | 'duel_started'
  | 'duel_completed'
  | 'mode_special_played'
  | 'custom_squad_saved'
  | 'tournament_final'
  | 'high_roller_bet';

function getTodayDayKey(nowMs = Date.now()): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

export interface ServerUserAccount {
  uid: string;
  displayName: string;
  photoURL?: string;
  credits: number;
  matchesPlayed: number;
  betsWon: number;
  netProfit: number;
  lastDailyBonusAt: number; // epoch ms
  createdAt: string;
  updatedAt: string;
}

export interface ServerGuestAccount {
  sessionId: string;
  displayName: string;
  credits: number;
  lastDailyBonusAt: number;
  updatedAt: number;
}

export interface ServerBetRecord {
  betId: string;
  matchId: string;
  userId: string;
  gameMode: GameMode;
  carIndex: number;
  carName: string;
  amount: number;
  payout: number;
  status: 'won' | 'lost' | 'rolled_over';
  trackKey: MapOrTrackKey;
  weather: WeatherMode;
  createdAt: string;
}

export interface PersistedEconomyState {
  version: 1;
  updatedAt: string;
  users: Record<string, ServerUserAccount>;
  guests?: Record<string, ServerGuestAccount>;
  settledMatchIds: string[];
  matches: PublicMatchSummary[];
  bets: ServerBetRecord[];
  trackRecords: Record<string, PublicTrackRecordSummary>;
  progression?: Record<string, StoredProgression>;
}

const STARTING_CREDITS = 1000;
const DAILY_BONUS_AMOUNT = 500;
const DAILY_BONUS_COOLDOWN_MS = 24 * 60 * 60 * 1000;
const GUEST_BONUS_COOLDOWN_MS = 60 * 60 * 1000;
const GUEST_SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_STORED_MATCHES = 100;
const MAX_STORED_BETS = 400;
const MAX_SETTLED_IDS = 1200;
const MAX_GUEST_SESSIONS = 800;

export function getDefaultEconomyStorePath(): string {
  return path.resolve(process.cwd(), '.data', 'economy-state.json');
}

export class EconomyStore {
  private readonly storePath: string;
  private users = new Map<string, ServerUserAccount>();
  private guests = new Map<string, ServerGuestAccount>();
  private settledMatchIds: string[] = [];
  private settledMatchSet = new Set<string>();
  private matches: PublicMatchSummary[] = [];
  private bets: ServerBetRecord[] = [];
  private trackRecords = new Map<string, PublicTrackRecordSummary>();
  private progression = new Map<string, StoredProgression>();

  constructor(storePath = getDefaultEconomyStorePath()) {
    this.storePath = storePath;
    this.load();
  }

  private load(): void {
    try {
      if (!fs.existsSync(this.storePath)) return;
      const raw = fs.readFileSync(this.storePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedEconomyState> | null;
      if (!parsed || parsed.version !== 1) return;

      if (parsed.users && typeof parsed.users === 'object') {
        for (const [uid, u] of Object.entries(parsed.users)) {
          if (!u || typeof u !== 'object' || typeof u.credits !== 'number') continue;
          this.users.set(uid, {
            uid,
            displayName: String(u.displayName || 'Piloto').slice(0, 64),
            photoURL: typeof u.photoURL === 'string' ? u.photoURL.slice(0, 512) : undefined,
            credits: Math.max(0, Math.min(100000000, Math.round(u.credits))),
            matchesPlayed: Math.max(0, Math.round(Number(u.matchesPlayed) || 0)),
            betsWon: Math.max(0, Math.round(Number(u.betsWon) || 0)),
            netProfit: Math.round(Number(u.netProfit) || 0),
            lastDailyBonusAt: Math.max(0, Number(u.lastDailyBonusAt) || 0),
            createdAt: typeof u.createdAt === 'string' ? u.createdAt : new Date().toISOString(),
            updatedAt: typeof u.updatedAt === 'string' ? u.updatedAt : new Date().toISOString(),
          });
        }
      }

      if (parsed.guests && typeof parsed.guests === 'object') {
        const nowMs = Date.now();
        for (const [sessionId, g] of Object.entries(parsed.guests)) {
          if (!g || typeof g !== 'object' || typeof g.credits !== 'number') continue;
          const updatedAt = Math.max(0, Number(g.updatedAt) || 0);
          if (updatedAt > 0 && nowMs - updatedAt > GUEST_SESSION_TTL_MS) continue;
          this.guests.set(sessionId, {
            sessionId,
            displayName: String(g.displayName || 'Invitado').slice(0, 24),
            credits: Math.max(0, Math.min(100000000, Math.round(g.credits))),
            lastDailyBonusAt: Math.max(0, Number(g.lastDailyBonusAt) || 0),
            updatedAt: updatedAt || nowMs,
          });
        }
        this.pruneExpiredGuests(nowMs);
      }

      if (Array.isArray(parsed.settledMatchIds)) {
        this.settledMatchIds = parsed.settledMatchIds
          .filter((id): id is string => typeof id === 'string' && id.length > 0)
          .slice(-MAX_SETTLED_IDS);
        this.settledMatchSet = new Set(this.settledMatchIds);
      }

      if (Array.isArray(parsed.matches)) {
        this.matches = parsed.matches.slice(0, MAX_STORED_MATCHES);
      }

      if (Array.isArray(parsed.bets)) {
        this.bets = parsed.bets.slice(0, MAX_STORED_BETS);
      }

      if (parsed.trackRecords && typeof parsed.trackRecords === 'object') {
        for (const [k, rec] of Object.entries(parsed.trackRecords)) {
          if (rec && typeof rec === 'object' && typeof rec.bestTimeMs === 'number') {
            this.trackRecords.set(k, rec);
          }
        }
      }

      if (parsed.progression && typeof parsed.progression === 'object') {
        for (const [k, p] of Object.entries(parsed.progression)) {
          if (!p || typeof p !== 'object') continue;
          this.progression.set(k, {
            dayKey: typeof p.dayKey === 'string' ? p.dayKey : getTodayDayKey(),
            missionProgress: p.missionProgress && typeof p.missionProgress === 'object' ? { ...p.missionProgress } : {},
            missionClaimed: p.missionClaimed && typeof p.missionClaimed === 'object' ? { ...p.missionClaimed } : {},
            achProgress: p.achProgress && typeof p.achProgress === 'object' ? { ...p.achProgress } : {},
            achClaimed: p.achClaimed && typeof p.achClaimed === 'object' ? { ...p.achClaimed } : {},
          });
        }
      }
    } catch (err) {
      console.warn('Advertencia al cargar economía persistente:', err);
    }
  }

  private pruneExpiredGuests(nowMs = Date.now()): void {
    for (const [sessionId, g] of this.guests.entries()) {
      if (nowMs - g.updatedAt > GUEST_SESSION_TTL_MS) {
        this.guests.delete(sessionId);
      }
    }
    while (this.guests.size > MAX_GUEST_SESSIONS) {
      let oldestKey: string | null = null;
      let oldestTs = Infinity;
      for (const [k, g] of this.guests.entries()) {
        if (g.updatedAt < oldestTs) {
          oldestTs = g.updatedAt;
          oldestKey = k;
        }
      }
      if (!oldestKey) break;
      this.guests.delete(oldestKey);
    }
  }

  private save(): void {
    try {
      this.pruneExpiredGuests();
      const dir = path.dirname(this.storePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const state: PersistedEconomyState = {
        version: 1,
        updatedAt: new Date().toISOString(),
        users: Object.fromEntries(this.users.entries()),
        guests: Object.fromEntries(this.guests.entries()),
        settledMatchIds: this.settledMatchIds.slice(-MAX_SETTLED_IDS),
        matches: this.matches.slice(0, MAX_STORED_MATCHES),
        bets: this.bets.slice(0, MAX_STORED_BETS),
        trackRecords: Object.fromEntries(this.trackRecords.entries()),
        progression: Object.fromEntries(this.progression.entries()),
      };
      const tmpPath = `${this.storePath}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(state), 'utf8');
      fs.renameSync(tmpPath, this.storePath);
    } catch (err) {
      console.error('Error guardando economía persistente:', err);
    }
  }

  public getOrCreateGoogleUser(
    uid: string,
    displayName: string,
    photoURL?: string
  ): ServerUserAccount {
    const cleanName = (displayName || 'Piloto').trim().slice(0, 64) || 'Piloto';
    const cleanPhoto = photoURL ? photoURL.slice(0, 512) : undefined;
    const nowIso = new Date().toISOString();
    const existing = this.users.get(uid);
    if (existing) {
      let dirty = false;
      if (existing.displayName !== cleanName) {
        existing.displayName = cleanName;
        dirty = true;
      }
      if (cleanPhoto && existing.photoURL !== cleanPhoto) {
        existing.photoURL = cleanPhoto;
        dirty = true;
      }
      if (dirty) {
        existing.updatedAt = nowIso;
        this.save();
      }
      return { ...existing };
    }

    const created: ServerUserAccount = {
      uid,
      displayName: cleanName,
      photoURL: cleanPhoto,
      credits: STARTING_CREDITS,
      matchesPlayed: 0,
      betsWon: 0,
      netProfit: 0,
      lastDailyBonusAt: 0,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    this.users.set(uid, created);
    this.save();
    return { ...created };
  }

  public getOrCreateGuest(sessionId: string, displayName: string): ServerGuestAccount {
    const cleanName = displayName.slice(0, 24) || 'Invitado';
    const existing = this.guests.get(sessionId);
    if (existing) {
      const nameChanged = existing.displayName !== cleanName;
      existing.displayName = cleanName;
      existing.updatedAt = Date.now();
      if (nameChanged) this.save();
      return { ...existing };
    }

    this.pruneExpiredGuests();
    const created: ServerGuestAccount = {
      sessionId,
      displayName: cleanName,
      credits: STARTING_CREDITS,
      lastDailyBonusAt: 0,
      updatedAt: Date.now(),
    };
    this.guests.set(sessionId, created);
    this.save();
    return { ...created };
  }

  public deleteGuest(sessionId: string): void {
    if (this.guests.delete(sessionId)) {
      this.save();
    }
  }

  public getCredits(isGuest: boolean, accountId: string): number {
    if (!isGuest) {
      return this.users.get(accountId)?.credits ?? STARTING_CREDITS;
    }
    return this.guests.get(accountId)?.credits ?? STARTING_CREDITS;
  }

  public getGoogleAccount(uid: string): ServerUserAccount | null {
    const u = this.users.get(uid);
    return u ? { ...u } : null;
  }

  public adjustCredits(isGuest: boolean, accountId: string, delta: number, persist = true): number {
    const cleanDelta = Math.round(delta);
    if (!isGuest) {
      const user = this.users.get(accountId);
      if (!user) return 0;
      user.credits = Math.max(0, Math.min(100000000, user.credits + cleanDelta));
      user.updatedAt = new Date().toISOString();
      if (persist) this.save();
      return user.credits;
    }
    const guest = this.guests.get(accountId);
    if (!guest) return 0;
    guest.credits = Math.max(0, Math.min(100000000, guest.credits + cleanDelta));
    guest.updatedAt = Date.now();
    if (persist) this.save();
    return guest.credits;
  }

  public claimDailyBonus(
    isGuest: boolean,
    accountId: string,
    nowMs = Date.now()
  ): { ok: true; credits: number; claimedAtIso: string } | { ok: false; error: string } {
    if (!isGuest) {
      const user = this.users.get(accountId);
      if (!user) return { ok: false, error: 'Cuenta no encontrada.' };
      if (user.credits > 0) {
        return {
          ok: false,
          error: 'El bono diario solo está disponible cuando tu saldo llega a 0.',
        };
      }
      if (user.lastDailyBonusAt > 0 && nowMs - user.lastDailyBonusAt < DAILY_BONUS_COOLDOWN_MS) {
        return { ok: false, error: 'Ya reclamaste tu bono diario en las últimas 24 horas.' };
      }
      user.credits = DAILY_BONUS_AMOUNT;
      user.lastDailyBonusAt = nowMs;
      user.updatedAt = new Date(nowMs).toISOString();
      this.save();
      return { ok: true, credits: user.credits, claimedAtIso: user.updatedAt };
    }

    const guest = this.guests.get(accountId);
    if (!guest) return { ok: false, error: 'Sesión de invitado no encontrada.' };
    if (guest.credits > 0) {
      return {
        ok: false,
        error: 'El bono diario solo está disponible cuando tu saldo llega a 0.',
      };
    }
    if (guest.lastDailyBonusAt > 0 && nowMs - guest.lastDailyBonusAt < GUEST_BONUS_COOLDOWN_MS) {
      return { ok: false, error: 'Espera 1 hora entre bonos de invitado o inicia sesión con Google.' };
    }
    guest.credits = DAILY_BONUS_AMOUNT;
    guest.lastDailyBonusAt = nowMs;
    guest.updatedAt = nowMs;
    this.save();
    return { ok: true, credits: guest.credits, claimedAtIso: new Date(nowMs).toISOString() };
  }

  public settleMatchIdempotent(params: {
    matchId: string;
    roomCode: string;
    gameMode: GameMode;
    trackKey: MapOrTrackKey;
    trackSeed: number;
    weather: WeatherMode;
    winnerCarIndex: number;
    winnerCarName: string;
    mvpName?: string;
    generationReached: number;
    finishTimeMs: number;
    rolloverIn: number;
    bets: Array<{
      participantKey: string;
      clientId: string;
      uid: string | null;
      guestSessionId: string | null;
      displayName: string;
      isGuest: boolean;
      carIndex: number;
      amount: number;
    }>;
  }): { payload: RaceFinishPayload; rolloverOut: number } | null {
    if (this.settledMatchSet.has(params.matchId)) {
      return null;
    }

    this.settledMatchSet.add(params.matchId);
    this.settledMatchIds.push(params.matchId);
    if (this.settledMatchIds.length > MAX_SETTLED_IDS) {
      const removed = this.settledMatchIds.shift();
      if (removed) this.settledMatchSet.delete(removed);
    }

    let racePool = 0;
    let winningStakeTotal = 0;
    for (const bet of params.bets) {
      racePool += bet.amount;
      if (bet.carIndex === params.winnerCarIndex) {
        winningStakeTotal += bet.amount;
      }
    }

    const effectivePool = racePool + params.rolloverIn;
    let rolloverOut = 0;
    const nowIso = new Date().toISOString();
    const settlements: RaceFinishPayload['settlements'] = [];

    if (winningStakeTotal > 0) {
      rolloverOut = 0;
      for (const bet of params.bets) {
        const won = bet.carIndex === params.winnerCarIndex;
        const payout = won ? Math.floor((bet.amount / winningStakeTotal) * effectivePool) : 0;
        const status: 'won' | 'lost' = won ? 'won' : 'lost';
        const accountId = bet.isGuest ? bet.guestSessionId : bet.uid;
        let newCredits = 0;
        if (accountId) {
          newCredits = this.adjustCredits(bet.isGuest, accountId, payout, false);
        }

        if (!bet.isGuest && bet.uid) {
          const acc = this.users.get(bet.uid);
          if (acc) {
            acc.matchesPlayed += 1;
            if (won) acc.betsWon += 1;
            acc.netProfit += payout - bet.amount;
            acc.updatedAt = nowIso;
          }
          this.bets.unshift({
            betId: `${params.matchId}_${bet.uid}`.slice(0, 128),
            matchId: params.matchId,
            userId: bet.uid,
            gameMode: params.gameMode,
            carIndex: bet.carIndex,
            carName: SQUAD_ROSTER[bet.carIndex]?.name ?? 'Escuadrón',
            amount: bet.amount,
            payout,
            status,
            trackKey: params.trackKey,
            weather: params.weather,
            createdAt: nowIso,
          });
        }

        settlements.push({
          clientId: bet.clientId,
          participantKey: bet.participantKey,
          uid: bet.uid,
          displayName: bet.displayName,
          isGuest: bet.isGuest,
          carIndex: bet.carIndex,
          amount: bet.amount,
          payout,
          status,
          newCredits,
        });
      }
    } else {
      rolloverOut = effectivePool;
      for (const bet of params.bets) {
        const accountId = bet.isGuest ? bet.guestSessionId : bet.uid;
        const newCredits = accountId ? this.getCredits(bet.isGuest, accountId) : 0;

        if (!bet.isGuest && bet.uid) {
          const acc = this.users.get(bet.uid);
          if (acc) {
            acc.matchesPlayed += 1;
            acc.netProfit -= bet.amount;
            acc.updatedAt = nowIso;
          }
          this.bets.unshift({
            betId: `${params.matchId}_${bet.uid}`.slice(0, 128),
            matchId: params.matchId,
            userId: bet.uid,
            gameMode: params.gameMode,
            carIndex: bet.carIndex,
            carName: SQUAD_ROSTER[bet.carIndex]?.name ?? 'Escuadrón',
            amount: bet.amount,
            payout: 0,
            status: 'rolled_over',
            trackKey: params.trackKey,
            weather: params.weather,
            createdAt: nowIso,
          });
        }

        settlements.push({
          clientId: bet.clientId,
          participantKey: bet.participantKey,
          uid: bet.uid,
          displayName: bet.displayName,
          isGuest: bet.isGuest,
          carIndex: bet.carIndex,
          amount: bet.amount,
          payout: 0,
          status: 'rolled_over',
          newCredits,
        });
      }
    }

    if (this.bets.length > MAX_STORED_BETS) {
      this.bets.length = MAX_STORED_BETS;
    }

    const recKey = `${params.trackKey}_${params.weather}`;
    const existingRec = this.trackRecords.get(recKey);
    let isNewRecord = false;
    if (!existingRec || params.finishTimeMs < existingRec.bestTimeMs) {
      isNewRecord = true;
      this.trackRecords.set(recKey, {
        recordId: recKey,
        gameMode: params.gameMode,
        trackKey: params.trackKey,
        weather: params.weather,
        bestTimeMs: params.finishTimeMs,
        bestGeneration: params.generationReached,
        bestCarName: params.winnerCarName,
        achievedAt: nowIso,
      });
    }

    this.matches.unshift({
      matchId: params.matchId,
      roomCode: params.roomCode,
      gameMode: params.gameMode,
      trackKey: params.trackKey,
      weather: params.weather,
      winnerCarIndex: params.winnerCarIndex,
      winnerCarName: params.winnerCarName,
      generationReached: params.generationReached,
      finishTimeMs: params.finishTimeMs,
      totalPool: effectivePool,
      jackpotRolloverOut: rolloverOut,
      createdAt: nowIso,
    });
    if (this.matches.length > MAX_STORED_MATCHES) {
      this.matches.length = MAX_STORED_MATCHES;
    }

    this.save();

    return {
      rolloverOut,
      payload: {
        matchId: params.matchId,
        roomCode: params.roomCode,
        gameMode: params.gameMode,
        trackKey: params.trackKey,
        trackSeed: params.trackSeed,
        weather: params.weather,
        winnerCarIndex: params.winnerCarIndex,
        winnerCarName: params.winnerCarName,
        mvpName: params.mvpName,
        generationReached: params.generationReached,
        finishTimeMs: params.finishTimeMs,
        totalPool: effectivePool,
        jackpotRolloverIn: params.rolloverIn,
        jackpotRolloverOut: rolloverOut,
        isNewRecord,
        settlements,
      },
    };
  }

  public getPublicMatches(limitCount = 25): PublicMatchSummary[] {
    return this.matches.slice(0, limitCount);
  }

  public getTrackRecords(): PublicTrackRecordSummary[] {
    return Array.from(this.trackRecords.values());
  }

  public getLeaderboard(limitCount = 15) {
    return Array.from(this.users.values())
      .sort((a, b) => b.netProfit - a.netProfit || b.credits - a.credits)
      .slice(0, limitCount)
      .map((u) => ({
        uid: u.uid,
        displayName: u.displayName,
        photoURL: u.photoURL,
        credits: u.credits,
        matchesPlayed: u.matchesPlayed,
        betsWon: u.betsWon,
        netProfit: u.netProfit,
      }));
  }

  public getUserBets(uid: string, limitCount = 25): ServerBetRecord[] {
    return this.bets.filter((b) => b.userId === uid).slice(0, limitCount);
  }

  private getProgressionKey(isGuest: boolean, accountId: string): string {
    return `${isGuest ? 'g' : 'u'}:${accountId}`;
  }

  private ensureProgression(isGuest: boolean, accountId: string, nowMs = Date.now()): StoredProgression {
    const key = this.getProgressionKey(isGuest, accountId);
    const today = getTodayDayKey(nowMs);
    let rec = this.progression.get(key);
    if (!rec) {
      rec = {
        dayKey: today,
        missionProgress: {},
        missionClaimed: {},
        achProgress: {},
        achClaimed: {},
      };
      this.progression.set(key, rec);
    } else if (rec.dayKey !== today) {
      rec.dayKey = today;
      rec.missionProgress = {};
      rec.missionClaimed = {};
    }
    return rec;
  }

  private buildProgressionSnapshot(rec: StoredProgression): ProgressionSnapshot {
    const missions: MissionProgress[] = MISSIONS_CATALOG.map((m) => {
      const progress = Math.min(m.target, Math.max(0, Math.floor(rec.missionProgress[m.id] ?? 0)));
      const claimed = Boolean(rec.missionClaimed[m.id]);
      const status: MissionProgress['status'] = claimed
        ? 'claimed'
        : progress >= m.target
          ? 'claimable'
          : 'active';
      return { ...m, progress, status };
    });
    const achievements: AchievementState[] = ACHIEVEMENTS_CATALOG.map((a) => {
      const progress = Math.min(a.target, Math.max(0, Math.floor(rec.achProgress[a.id] ?? 0)));
      const unlocked = progress >= a.target;
      const claimed = Boolean(rec.achClaimed[a.id]);
      return { ...a, progress, unlocked, claimed };
    });
    return { dayKey: rec.dayKey, missions, achievements };
  }

  public getProgression(isGuest: boolean, accountId: string, nowMs = Date.now()): ProgressionSnapshot {
    const rec = this.ensureProgression(isGuest, accountId, nowMs);
    return this.buildProgressionSnapshot(rec);
  }

  public recordProgressionEvent(
    isGuest: boolean,
    accountId: string,
    event: ProgressionEventKind,
    amount = 1,
    nowMs = Date.now()
  ): ProgressionSnapshot {
    const rec = this.ensureProgression(isGuest, accountId, nowMs);
    const inc = Math.max(1, Math.floor(amount));
    const bumpMission = (id: MissionId) => {
      rec.missionProgress[id] = (rec.missionProgress[id] ?? 0) + inc;
    };
    const bumpAch = (id: AchievementId) => {
      rec.achProgress[id] = (rec.achProgress[id] ?? 0) + inc;
    };
    switch (event) {
      case 'bet_placed':
        bumpMission('daily_bets_2');
        break;
      case 'bet_won':
        bumpMission('daily_win_1');
        bumpAch('ach_first_win');
        break;
      case 'side_bet_won':
        bumpMission('daily_win_1');
        bumpAch('ach_side_bet_win');
        break;
      case 'duel_started':
        bumpMission('daily_duel_1');
        break;
      case 'duel_completed':
        bumpAch('ach_gen_duel_3');
        break;
      case 'mode_special_played':
        bumpMission('daily_mode_special');
        break;
      case 'custom_squad_saved':
        bumpMission('daily_custom_squad');
        bumpAch('ach_customizer');
        break;
      case 'tournament_final':
        bumpAch('ach_tournament_champ');
        break;
      case 'high_roller_bet':
        bumpAch('ach_high_roller');
        break;
    }
    this.save();
    return this.buildProgressionSnapshot(rec);
  }

  public claimMission(
    isGuest: boolean,
    accountId: string,
    missionId: MissionId,
    nowMs = Date.now()
  ): { ok: true; credits: number; reward: number; progression: ProgressionSnapshot } | { ok: false; error: string } {
    const def = MISSIONS_CATALOG.find((m) => m.id === missionId);
    if (!def) return { ok: false, error: 'Misión no encontrada.' };
    const rec = this.ensureProgression(isGuest, accountId, nowMs);
    if (rec.missionClaimed[missionId]) return { ok: false, error: 'Recompensa ya reclamada.' };
    if ((rec.missionProgress[missionId] ?? 0) < def.target) {
      return { ok: false, error: 'Misión aún incompleta.' };
    }
    rec.missionClaimed[missionId] = true;
    const credits = this.adjustCredits(isGuest, accountId, def.rewardCredits, false);
    this.save();
    return {
      ok: true,
      credits,
      reward: def.rewardCredits,
      progression: this.buildProgressionSnapshot(rec),
    };
  }

  public claimAchievement(
    isGuest: boolean,
    accountId: string,
    achievementId: AchievementId,
    nowMs = Date.now()
  ): { ok: true; credits: number; reward: number; progression: ProgressionSnapshot } | { ok: false; error: string } {
    const def = ACHIEVEMENTS_CATALOG.find((a) => a.id === achievementId);
    if (!def) return { ok: false, error: 'Logro no encontrado.' };
    const rec = this.ensureProgression(isGuest, accountId, nowMs);
    if (rec.achClaimed[achievementId]) return { ok: false, error: 'Logro ya reclamado.' };
    if ((rec.achProgress[achievementId] ?? 0) < def.target) {
      return { ok: false, error: 'Logro aún bloqueado.' };
    }
    rec.achClaimed[achievementId] = true;
    const credits = this.adjustCredits(isGuest, accountId, def.rewardCredits, false);
    this.save();
    return {
      ok: true,
      credits,
      reward: def.rewardCredits,
      progression: this.buildProgressionSnapshot(rec),
    };
  }
}
