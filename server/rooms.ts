import crypto from 'node:crypto';
import { WebSocket } from 'ws';
import {
  buildTrainingReport,
  computeRoleAverageFitness,
} from '../shared/evolutionStats.ts';
import {
  ArenaMapData,
  ArenaMapKey,
  ArenaSubMode,
  FitnessHistoryPoint,
  GameMode,
  MapOrTrackKey,
  PublicMatchSummary,
  PublicTrackRecordSummary,
  RaceFinishPayload,
  RoomBetSummary,
  RoomParticipant,
  RoomPhase,
  RoomSnapshot,
  SimSpeed,
  SoldierRole,
  SQUAD_ROLE_PATTERN,
  SQUAD_ROSTER,
  TrainingBatchState,
  TrainingReportPayload,
  WeatherMode,
} from '../shared/types.ts';
import { generateArenaMap } from './arenaMaps.ts';
import { ArenaBrain, evolveArenaSquads } from './arenaNeural.ts';
import { ArenaPhysicsEngine } from './arenaPhysics.ts';
import {
  deserializeArenaBrains,
  loadEvolutionState,
  PersistedEvolutionState,
  saveEvolutionState,
  serializeArenaBrains,
} from './evolutionStore.ts';

export interface ClientSession {
  clientId: string;
  ws: WebSocket;
  uid: string | null;
  displayName: string;
  photoURL?: string;
  isGuest: boolean;
  roomCode: string;
  authenticated: boolean;
}

interface UserLedger {
  credits: number;
  lastDailyBonusAt: number;
}

interface TrainingTracker {
  active: boolean;
  targetRounds: number;
  completedRounds: number;
  startGeneration: number;
  startedAtMs: number;
  initialAvgFitness: number | null;
  initialBestFitness: number | null;
  initialMutationRate: number;
  lastAvgFitness: number;
  lastBestFitness: number;
  roleStartAvg: Record<SoldierRole, number> | null;
  roleLastAvg: Record<SoldierRole, number>;
  roleTotalKills: Record<SoldierRole, number>;
  roleTotalDamage: Record<SoldierRole, number>;
  squadWins: [number, number, number];
  batchHistory: FitnessHistoryPoint[];
}

interface RoomState {
  roomCode: string;
  isGlobal: boolean;
  gameMode: GameMode;
  arenaSubMode: ArenaSubMode;
  phase: RoomPhase;
  arenaMapKey: ArenaMapKey;
  arenaSeed: number;
  weather: WeatherMode;
  simSpeed: SimSpeed;
  showSensorsRoom: boolean;
  arenaGeneration: number;
  arenaMutationRate: number;
  arenaBestFitnessRecord: number;
  arenaRollingAvg: number;
  rolloverPot: number;
  autoResetAt: number;
  hostClientId: string | null;
  arenaMap: ArenaMapData;
  arenaEngine: ArenaPhysicsEngine;
  arenaBrains: ArenaBrain[];
  bets: Map<string, { carIndex: number; amount: number; uid: string | null; displayName: string; isGuest: boolean }>;
  clients: Set<string>;
  lastFinish: RaceFinishPayload | null;
  arenaFitnessHistory: FitnessHistoryPoint[];
  training: TrainingTracker;
  lastTrainingReport: TrainingReportPayload | null;
  lastActivityAt: number;
  tickCounter: number;
}

const ROLE_TO_IDX = { assault: 0, sniper: 1, medic: 2, cqb: 3 } as const;
const PROJ_TO_IDX = { bullet: 0, sniper: 1, grenade: 2, drone: 3 } as const;
const GRENADE_TO_IDX = { frag: 0, emp: 1, smoke: 2 } as const;
const DRONE_TO_IDX = { recon: 0, hunter: 1 } as const;
const EV_TO_IDX = {
  kill: 0,
  grenade: 1,
  explosion: 2,
  heal: 3,
  melee: 4,
  hit: 5,
  destroy: 6,
  reload: 7,
  emp: 8,
  smoke: 9,
  streak_drone: 10,
  streak_airstrike: 11,
} as const;
const WEAPON_TO_IDX = {
  rifle: 0,
  sniper: 1,
  smg: 2,
  grenade: 3,
  frag: 4,
  emp: 5,
  smoke: 6,
  melee: 7,
  zone: 8,
  drone: 9,
  airstrike: 10,
  barrel: 11,
} as const;

const GLOBAL_ROOM_CODE = 'GLOBAL';
const MAX_ROOMS = 48; // Protección de capacidad para 16 GB RAM / 6 CPU
const EMPTY_ROOM_TTL_MS = 10 * 60 * 1000;

export class RoomManager {
  private readonly clients = new Map<string, ClientSession>();
  private readonly rooms = new Map<string, RoomState>();
  private readonly googleLedgers = new Map<string, UserLedger>();
  private readonly guestLedgers = new Map<string, UserLedger>();
  private readonly publicMatches: PublicMatchSummary[] = [];
  private readonly publicTrackRecords = new Map<string, PublicTrackRecordSummary>();
  private persistedEvolution: PersistedEvolutionState | null = null;
  private readonly evolutionStorePath?: string;

  private tickHandle: ReturnType<typeof setInterval> | null = null;
  private cleanupHandle: ReturnType<typeof setInterval> | null = null;

  constructor(evolutionStorePath?: string) {
    this.evolutionStorePath = evolutionStorePath;
    this.persistedEvolution = loadEvolutionState(this.evolutionStorePath);
    this.createRoomInternal(GLOBAL_ROOM_CODE, true);
    this.startLoop();
  }

  private persistRoomEvolution(room: RoomState, force = false): void {
    const prev = this.persistedEvolution;
    if (!force && prev && room.arenaGeneration < prev.arena.generation) {
      return;
    }
    const state: PersistedEvolutionState = {
      version: 1,
      updatedAt: new Date().toISOString(),
      arena: {
        generation: room.arenaGeneration,
        mutationRate: room.arenaMutationRate,
        bestFitnessRecord: room.arenaBestFitnessRecord,
        rollingAvgFitness: room.arenaRollingAvg,
        brains: serializeArenaBrains(room.arenaBrains),
        history: room.arenaFitnessHistory.slice(-250),
      },
    };
    this.persistedEvolution = state;
    saveEvolutionState(state, this.evolutionStorePath);
  }

  private createRoomInternal(roomCode: string, isGlobal: boolean): RoomState {
    const saved = this.persistedEvolution;
    const arenaMapKey: ArenaMapKey = 'bunker';
    const arenaSeed = 4201;
    const weather: WeatherMode = 'dry';

    const arenaMap = generateArenaMap(arenaMapKey, arenaSeed);
    const arenaBrains = saved
      ? deserializeArenaBrains(saved.arena.brains)
      : Array.from(
          { length: 15 },
          (_, idx) => new ArenaBrain(SQUAD_ROLE_PATTERN[idx % 5], undefined, true)
        );
    const arenaEngine = new ArenaPhysicsEngine(arenaMap, weather, arenaBrains, 'rookie');

    const room: RoomState = {
      roomCode,
      isGlobal,
      gameMode: 'arena',
      arenaSubMode: 'rookie',
      phase: 'LOBBY',
      arenaMapKey,
      arenaSeed,
      weather,
      simSpeed: 1,
      showSensorsRoom: true,
      arenaGeneration: saved ? saved.arena.generation : 1,
      arenaMutationRate: saved ? saved.arena.mutationRate : 0.14,
      arenaBestFitnessRecord: saved ? saved.arena.bestFitnessRecord : 0,
      arenaRollingAvg: saved ? saved.arena.rollingAvgFitness : 0,
      rolloverPot: 0,
      autoResetAt: 0,
      hostClientId: null,
      arenaMap,
      arenaEngine,
      arenaBrains,
      bets: new Map(),
      clients: new Set(),
      lastFinish: null,
      arenaFitnessHistory: saved ? [...saved.arena.history] : [],
      training: {
        active: false,
        targetRounds: 109,
        completedRounds: 0,
        startGeneration: saved ? saved.arena.generation : 1,
        startedAtMs: 0,
        initialAvgFitness: null,
        initialBestFitness: null,
        initialMutationRate: saved ? Math.round(saved.arena.mutationRate * 100) : 14,
        lastAvgFitness: 0,
        lastBestFitness: 0,
        roleStartAvg: null,
        roleLastAvg: { assault: 0, sniper: 0, medic: 0, cqb: 0 },
        roleTotalKills: { assault: 0, sniper: 0, medic: 0, cqb: 0 },
        roleTotalDamage: { assault: 0, sniper: 0, medic: 0, cqb: 0 },
        squadWins: [0, 0, 0],
        batchHistory: [],
      },
      lastTrainingReport: null,
      lastActivityAt: Date.now(),
      tickCounter: 0,
    };

    this.rooms.set(roomCode, room);
    return room;
  }

  private recordArenaFitnessPoint(room: RoomState): FitnessHistoryPoint {
    const soldiers = room.arenaEngine.soldiers;
    let sum = 0;
    let best = 0;
    for (let i = 0; i < soldiers.length; i++) {
      const f = soldiers[i].fitness;
      sum += f;
      if (f > best) best = f;
    }
    const point: FitnessHistoryPoint = {
      generation: room.arenaGeneration,
      avgFitness: Math.round(sum / Math.max(1, soldiers.length)),
      bestFitness: Math.round(best),
      mutationRate: Math.round(room.arenaMutationRate * 100),
    };
    const hist = room.arenaFitnessHistory;
    if (hist.length > 0 && hist[hist.length - 1].generation === point.generation) {
      hist[hist.length - 1] = point;
    } else {
      hist.push(point);
      if (hist.length > 250) hist.shift();
    }
    return point;
  }

  private completeTrainingBatch(room: RoomState, stoppedEarly: boolean): void {
    const tr = room.training;
    tr.active = false;
    room.phase = 'LOBBY';
    room.autoResetAt = 0;
    room.arenaEngine.reset(room.arenaMap, room.weather, room.arenaBrains, room.arenaSubMode);

    if (tr.completedRounds > 0) {
      const report = buildTrainingReport({
        roundsCompleted: tr.completedRounds,
        targetRounds: tr.targetRounds,
        stoppedEarly,
        startGeneration: tr.startGeneration,
        endGeneration: Math.max(tr.startGeneration, room.arenaGeneration),
        initialAvgFitness: tr.initialAvgFitness ?? 0,
        finalAvgFitness: tr.lastAvgFitness,
        initialBestFitness: tr.initialBestFitness ?? 0,
        finalBestFitness: tr.lastBestFitness,
        initialMutationRate: tr.initialMutationRate,
        finalMutationRate: Math.round(room.arenaMutationRate * 100),
        durationMs: Date.now() - tr.startedAtMs,
        squadWins: tr.squadWins,
        roleStartAvg: tr.roleStartAvg ?? { assault: 0, sniper: 0, medic: 0, cqb: 0 },
        roleEndAvg: tr.roleLastAvg,
        roleTotalKills: tr.roleTotalKills,
        roleTotalDamage: tr.roleTotalDamage,
        history: tr.batchHistory,
      });
      room.lastTrainingReport = report;
      this.broadcastToRoom(room, { type: 'arena:training_completed', report });
    }
    this.persistRoomEvolution(room);
    room.lastActivityAt = Date.now();
    this.broadcastRoomState(room);
  }

  private startLoop(): void {
    // Tick fijo a 60 Hz (16.667 ms)
    this.tickHandle = setInterval(() => {
      for (const room of this.rooms.values()) {
        if (room.phase === 'FINISHED' && room.autoResetAt > 0 && Date.now() >= room.autoResetAt) {
          room.autoResetAt = 0;
          this.executeNextRound(room);
        }

        if (room.phase !== 'RACING') continue;
        if (room.clients.size === 0 && !room.isGlobal) continue;

        room.tickCounter += 1;
        const substeps = room.simSpeed;

        if (room.training.active) {
          if (room.training.completedRounds >= room.training.targetRounds) {
            this.completeTrainingBatch(room, false);
            continue;
          }
          const maxSubsteps = room.simSpeed >= 100 ? 600 : room.simSpeed >= 50 ? 250 : room.simSpeed;
          const tickStartMs = performance.now();
          const newPoints: FitnessHistoryPoint[] = [];
          let batchCompleted = false;

          for (let s = 0; s < maxSubsteps; s++) {
            if (s > 0 && (s & 15) === 0 && performance.now() - tickStartMs > 10) {
              break;
            }
            const res = room.arenaEngine.step();
            if (res.winnerTeam !== null) {
              const point = this.recordArenaFitnessPoint(room);
              newPoints.push(point);

              const tr = room.training;
              const roleAvgs = computeRoleAverageFitness(room.arenaEngine.soldiers);
              if (tr.initialAvgFitness === null) {
                tr.initialAvgFitness = point.avgFitness;
                tr.initialBestFitness = point.bestFitness;
                tr.roleStartAvg = roleAvgs;
              }
              tr.lastAvgFitness = point.avgFitness;
              tr.lastBestFitness = point.bestFitness;
              tr.roleLastAvg = roleAvgs;
              tr.squadWins[res.winnerTeam] = (tr.squadWins[res.winnerTeam] || 0) + 1;
              tr.batchHistory.push(point);
              if (tr.batchHistory.length > 250) tr.batchHistory.shift();

              for (const sol of room.arenaEngine.soldiers) {
                tr.roleTotalKills[sol.role] += sol.kills;
                tr.roleTotalDamage[sol.role] += sol.damageDealt;
              }

              const evoInput = room.arenaEngine.soldiers.map((sol) => ({
                team: sol.team,
                role: sol.role,
                brain: sol.brain,
                fitness: sol.fitness,
              }));
              const evolved = evolveArenaSquads(
                evoInput,
                room.arenaBestFitnessRecord,
                room.arenaMutationRate,
                room.arenaRollingAvg
              );
              room.arenaBrains = evolved.nextBrains;
              room.arenaMutationRate = evolved.nextMutationRate;
              room.arenaBestFitnessRecord = evolved.bestFitness;
              room.arenaRollingAvg = evolved.nextRollingAvg;
              room.arenaGeneration += 1;
              tr.completedRounds += 1;

              if (tr.completedRounds % 10 === 0) {
                this.persistRoomEvolution(room);
              }

              if (tr.completedRounds >= tr.targetRounds) {
                this.completeTrainingBatch(room, false);
                batchCompleted = true;
                break;
              }

              room.arenaEngine.reset(
                room.arenaMap,
                room.weather,
                room.arenaBrains,
                room.arenaSubMode
              );
            }
          }

          if (batchCompleted) {
            continue;
          }

          if (newPoints.length > 0) {
            room.lastActivityAt = Date.now();
            this.broadcastToRoom(room, {
              type: 'arena:training_progress',
              trainingBatch: {
                active: room.training.active,
                targetRounds: room.training.targetRounds,
                completedRounds: room.training.completedRounds,
                startGeneration: room.training.startGeneration,
              },
              arenaGeneration: room.arenaGeneration,
              arenaMutationRate: Math.round(room.arenaMutationRate * 100),
              arenaBestFitnessRecord: Math.round(room.arenaBestFitnessRecord),
              historyPoints: newPoints,
            });
          }
        } else {
          let winnerTeam: number | null = null;
          let finishTimeMs = 0;
          let mvpName = 'Soldado';

          for (let s = 0; s < substeps; s++) {
            const res = room.arenaEngine.step();
            if (res.winnerTeam !== null) {
              winnerTeam = res.winnerTeam;
              finishTimeMs = res.finishTimeMs;
              mvpName = res.mvpName;
              break;
            }
          }

          if (winnerTeam !== null) {
            // Combate único siempre finaliza al concluir la ronda (sin bucle infinito oculto)
            this.recordArenaFitnessPoint(room);
            this.persistRoomEvolution(room);
            this.handleMatchFinish(room, winnerTeam, finishTimeMs, mvpName);
            room.autoResetAt = Date.now() + 12000;
            continue;
          }
        }

        if (room.tickCounter % 2 === 0) {
          if (room.clients.size === 0) {
            room.arenaEngine.pendingEvents.length = 0;
          } else {
            const compactSoldiers = room.arenaEngine.soldiers.map((s) => {
              const flags =
                (s.alive ? 1 : 0) |
                (s.firingTimer > 0 ? 2 : 0) |
                (s.meleeTimer > 0 ? 4 : 0) |
                (s.healTimer > 0 ? 8 : 0) |
                (s.inCover ? 16 : 0) |
                (s.aiming ? 32 : 0) |
                (s.crouching ? 64 : 0) |
                (s.jumping ? 128 : 0) |
                (s.reloading ? 256 : 0) |
                (s.stunTimer > 0 ? 512 : 0);
              return [
                s.id,
                s.team,
                ROLE_TO_IDX[s.role],
                Math.round(s.x * 10) / 10,
                Math.round(s.y * 10) / 10,
                Math.round(s.angle * 1000) / 1000,
                Math.max(0, Math.round(s.hp)),
                s.maxHp,
                flags,
                s.kills,
                Math.round(s.damageDealt),
                Math.round(s.rays[0] * 100) / 100,
                Math.round(s.rays[1] * 100) / 100,
                Math.round(s.rays[2] * 100) / 100,
                Math.round(s.rays[3] * 100) / 100,
                s.ammo,
                s.maxAmmo,
                s.grenadeQueue.length,
                Math.round(s.z * 10) / 10,
                s.streak,
                Math.round(s.fitness),
                s.aiState,
                s.aiPath && s.aiPath.length > 0
                  ? s.aiPath.slice(0, 5).flatMap((pt) => [Math.round(pt.x), Math.round(pt.y)])
                  : [],
              ];
            });

            const compactProj = room.arenaEngine.projectiles.map((p) => [
              p.id,
              p.team,
              PROJ_TO_IDX[p.kind],
              Math.round(p.x * 10) / 10,
              Math.round(p.y * 10) / 10,
              Math.round(p.vx),
              Math.round(p.vy),
              p.kind === 'grenade' ? Math.round(p.fuse * 100) / 100 : 0,
              p.grenadeType ? GRENADE_TO_IDX[p.grenadeType] : 0,
            ]);

            const compactSmoke = room.arenaEngine.smokeClouds.map((sm) => [
              sm.id,
              Math.round(sm.x),
              Math.round(sm.y),
              Math.round(sm.radius),
              Math.round(sm.ttl * 10) / 10,
              sm.team,
            ]);

            const compactDrones = room.arenaEngine.drones.map((dr) => [
              dr.id,
              dr.ownerId,
              dr.team,
              DRONE_TO_IDX[dr.kind],
              Math.round(dr.x * 10) / 10,
              Math.round(dr.y * 10) / 10,
              Math.round(dr.z),
              Math.round(dr.angle * 1000) / 1000,
              Math.max(0, Math.round(dr.hp)),
              dr.maxHp,
              (dr.stunTimer > 0 ? 1 : 0) | (dr.firingTimer > 0 ? 2 : 0),
            ]);

            const compactAirstrikes = room.arenaEngine.airstrikes.map((as) => [
              as.id,
              as.ownerId,
              as.team,
              Math.round(as.startX),
              Math.round(as.startY),
              Math.round(as.endX),
              Math.round(as.endY),
              Math.round(as.radius),
              as.phase === 'warning' ? 0 : 1,
              Math.round(Math.max(0, Math.min(1, 1 - as.timer / Math.max(0.01, as.duration))) * 100) / 100,
            ]);

            const destroyedObstacles = room.arenaEngine.getDestroyedObstacleIds();

            const drainedEvents = room.arenaEngine.drainEvents().map((e) => [
              e.seq,
              e.timeMs,
              EV_TO_IDX[e.kind],
              Math.round(e.x),
              Math.round(e.y),
              e.team,
              Math.round(e.radius),
              e.actorId,
              e.targetId,
              e.weapon ? WEAPON_TO_IDX[e.weapon] : 0,
            ]);

            this.broadcastToRoom(room, {
              type: 'arena:frame',
              gen: room.arenaGeneration,
              t: Math.round(room.arenaEngine.elapsedTime * 1000),
              mut: Math.round(room.arenaMutationRate * 100),
              zr: Math.round(room.arenaEngine.zoneRadius),
              s: compactSoldiers,
              p: compactProj,
              sm: compactSmoke,
              dr: compactDrones,
              as: compactAirstrikes,
              do: destroyedObstacles,
              ev: drainedEvents,
            });
          }
        }
      }
    }, 1000 / 60);

    // Limpieza periódica de salas privadas inactivas
    this.cleanupHandle = setInterval(() => {
      const now = Date.now();
      for (const [code, room] of this.rooms.entries()) {
        if (!room.isGlobal && room.clients.size === 0 && now - room.lastActivityAt > EMPTY_ROOM_TTL_MS) {
          this.rooms.delete(code);
        }
      }
    }, 60 * 1000);
  }

  public stop(): void {
    if (this.tickHandle) clearInterval(this.tickHandle);
    if (this.cleanupHandle) clearInterval(this.cleanupHandle);
  }

  public registerConnection(ws: WebSocket): ClientSession {
    const clientId = crypto.randomUUID();
    const session: ClientSession = {
      clientId,
      ws,
      uid: null,
      displayName: 'Espectador',
      isGuest: true,
      roomCode: GLOBAL_ROOM_CODE,
      authenticated: false,
    };
    this.clients.set(clientId, session);
    return session;
  }

  public removeConnection(clientId: string): void {
    const client = this.clients.get(clientId);
    if (!client) return;

    const room = this.rooms.get(client.roomCode);
    if (room) {
      room.clients.delete(clientId);
      // Si la carrera NO ha empezado, devolver apuesta al desconectarse
      if (room.phase === 'LOBBY' && room.bets.has(clientId)) {
        const bet = room.bets.get(clientId)!;
        this.creditUser(client, bet.amount);
        room.bets.delete(clientId);
      }
      if (room.hostClientId === clientId) {
        room.hostClientId = room.clients.values().next().value ?? null;
      }
      room.lastActivityAt = Date.now();
      this.broadcastRoomState(room);
    }

    this.clients.delete(clientId);
  }

  private getLedger(client: ClientSession): UserLedger {
    if (!client.isGuest && client.uid) {
      let entry = this.googleLedgers.get(client.uid);
      if (!entry) {
        entry = { credits: 1000, lastDailyBonusAt: 0 };
        this.googleLedgers.set(client.uid, entry);
      }
      return entry;
    }
    let gEntry = this.guestLedgers.get(client.clientId);
    if (!gEntry) {
      gEntry = { credits: 1000, lastDailyBonusAt: 0 };
      this.guestLedgers.set(client.clientId, gEntry);
    }
    return gEntry;
  }

  private creditUser(client: ClientSession, delta: number): number {
    const ledger = this.getLedger(client);
    ledger.credits = Math.max(0, Math.round(ledger.credits + delta));
    return ledger.credits;
  }

  public authenticateGoogle(
    client: ClientSession,
    uid: string,
    displayName: string,
    photoURL: string | undefined,
    initialFirestoreCredits?: number
  ): void {
    client.uid = uid;
    client.displayName = displayName.slice(0, 32) || 'Piloto';
    client.photoURL = photoURL;
    client.isGuest = false;
    client.authenticated = true;

    const existing = this.googleLedgers.get(uid);
    if (!existing) {
      const safeCredits =
        typeof initialFirestoreCredits === 'number' &&
        Number.isFinite(initialFirestoreCredits) &&
        initialFirestoreCredits >= 0 &&
        initialFirestoreCredits <= 100000000
          ? Math.round(initialFirestoreCredits)
          : 1000;
      this.googleLedgers.set(uid, { credits: safeCredits, lastDailyBonusAt: 0 });
    }

    this.joinRoom(client, client.roomCode || GLOBAL_ROOM_CODE);
  }

  public authenticateGuest(client: ClientSession, nickname: string): void {
    const clean = nickname.replace(/[^\w\sáéíóúñÁÉÍÓÚÑ-]/g, '').trim().slice(0, 24);
    client.uid = null;
    client.displayName = clean || `Invitado-${client.clientId.slice(0, 4).toUpperCase()}`;
    client.photoURL = undefined;
    client.isGuest = true;
    client.authenticated = true;
    this.getLedger(client);
    this.joinRoom(client, client.roomCode || GLOBAL_ROOM_CODE);
  }

  public logout(client: ClientSession): void {
    const room = this.rooms.get(client.roomCode);
    if (room) {
      room.clients.delete(client.clientId);
      if (room.phase === 'LOBBY' && room.bets.has(client.clientId)) {
        const bet = room.bets.get(client.clientId)!;
        this.creditUser(client, bet.amount);
        room.bets.delete(client.clientId);
      }
      if (room.hostClientId === client.clientId) {
        room.hostClientId = room.clients.values().next().value ?? null;
      }
      room.lastActivityAt = Date.now();
      this.broadcastRoomState(room);
    }
    this.guestLedgers.delete(client.clientId);
    client.authenticated = false;
    client.uid = null;
    client.isGuest = true;
    client.displayName = 'Espectador';
    client.photoURL = undefined;
    client.roomCode = GLOBAL_ROOM_CODE;
  }

  public createPrivateRoom(client: ClientSession): void {
    if (!client.authenticated) return;
    if (this.rooms.size >= MAX_ROOMS) {
      this.send(client.ws, { type: 'error', message: 'Límite máximo de salas activas alcanzado.' });
      return;
    }

    let code = '';
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    for (let attempt = 0; attempt < 10; attempt++) {
      let candidate = '';
      for (let i = 0; i < 6; i++) {
        candidate += chars[Math.floor(Math.random() * chars.length)];
      }
      if (!this.rooms.has(candidate)) {
        code = candidate;
        break;
      }
    }
    if (!code) return;

    this.createRoomInternal(code, false);
    this.joinRoom(client, code);
  }

  public joinRoom(client: ClientSession, targetCode: string): void {
    const cleanCode = targetCode.trim().toUpperCase();
    const targetRoom = this.rooms.get(cleanCode);
    if (!targetRoom) {
      this.send(client.ws, { type: 'error', message: `La sala ${cleanCode} no existe.` });
      return;
    }

    // Salir de la sala anterior si cambia
    const prevRoom = this.rooms.get(client.roomCode);
    if (prevRoom && prevRoom.roomCode !== cleanCode) {
      prevRoom.clients.delete(client.clientId);
      if (prevRoom.phase === 'LOBBY' && prevRoom.bets.has(client.clientId)) {
        const prevBet = prevRoom.bets.get(client.clientId)!;
        const refundedCredits = this.creditUser(client, prevBet.amount);
        prevRoom.bets.delete(client.clientId);
        this.send(client.ws, { type: 'user:credits', credits: refundedCredits });
      }
      if (prevRoom.hostClientId === client.clientId) {
        prevRoom.hostClientId = prevRoom.clients.values().next().value ?? null;
      }
      this.broadcastRoomState(prevRoom);
    }

    client.roomCode = cleanCode;
    targetRoom.clients.add(client.clientId);
    targetRoom.lastActivityAt = Date.now();
    if (!targetRoom.hostClientId || !targetRoom.clients.has(targetRoom.hostClientId)) {
      targetRoom.hostClientId = client.clientId;
    }

    this.broadcastRoomState(targetRoom);
  }

  public configureRoom(
    client: ClientSession,
    payload: {
      gameMode?: GameMode;
      arenaSubMode?: ArenaSubMode;
      arenaMapKey?: ArenaMapKey;
      weather?: WeatherMode;
      newSeed?: boolean;
    }
  ): void {
    const room = this.rooms.get(client.roomCode);
    if (!room || room.phase !== 'LOBBY') return;
    if (!room.isGlobal && room.hostClientId !== client.clientId) return;

    let arenaChanged = false;

    if (
      payload.arenaSubMode &&
      (payload.arenaSubMode === 'rookie' || payload.arenaSubMode === 'training')
    ) {
      if (room.arenaSubMode !== payload.arenaSubMode) {
        room.arenaSubMode = payload.arenaSubMode;
        arenaChanged = true;
      }
    }

    if (
      payload.arenaMapKey &&
      ['bunker', 'ruins', 'compound', 'nexus', 'arena_proc'].includes(payload.arenaMapKey)
    ) {
      if (room.arenaMapKey !== payload.arenaMapKey) {
        room.arenaMapKey = payload.arenaMapKey;
        arenaChanged = true;
      }
    }

    if (payload.newSeed) {
      room.arenaSeed = Math.floor(1000 + Math.random() * 90000);
      arenaChanged = true;
    }

    if (payload.weather && (payload.weather === 'dry' || payload.weather === 'wet')) {
      room.weather = payload.weather;
    }

    if (arenaChanged) {
      room.arenaMap = generateArenaMap(room.arenaMapKey, room.arenaSeed);
      // Solo inicializar cerebros vírgenes si aún estamos en Generación 1 sin historial guardado
      if (room.arenaGeneration === 1 && room.arenaFitnessHistory.length === 0) {
        room.arenaBrains = Array.from(
          { length: 15 },
          (_, idx) => new ArenaBrain(SQUAD_ROLE_PATTERN[idx % 5], undefined, room.arenaSubMode === 'rookie')
        );
      }
      room.training.active = false;
    }

    room.arenaEngine.reset(room.arenaMap, room.weather, room.arenaBrains, room.arenaSubMode);
    room.lastActivityAt = Date.now();
    this.broadcastRoomState(room);
  }

  public resetEvolution(client: ClientSession): void {
    const room = this.rooms.get(client.roomCode);
    if (!room || room.phase === 'RACING') return;
    if (!room.isGlobal && room.hostClientId !== client.clientId) return;

    room.arenaBrains = Array.from(
      { length: 15 },
      (_, idx) => new ArenaBrain(SQUAD_ROLE_PATTERN[idx % 5], undefined, room.arenaSubMode === 'rookie')
    );
    room.arenaGeneration = 1;
    room.arenaMutationRate = 0.14;
    room.arenaBestFitnessRecord = 0;
    room.arenaRollingAvg = 0;
    room.arenaFitnessHistory = [];
    room.lastTrainingReport = null;
    room.arenaEngine.reset(room.arenaMap, room.weather, room.arenaBrains, room.arenaSubMode);
    this.persistRoomEvolution(room, true);
    room.lastActivityAt = Date.now();
    this.broadcastRoomState(room);
  }

  public placeBet(client: ClientSession, carIndex: number, amount: number): void {
    const room = this.rooms.get(client.roomCode);
    if (!room || !client.authenticated) return;
    if (room.phase !== 'LOBBY') {
      this.send(client.ws, { type: 'error', message: 'Las apuestas están cerradas durante la partida.' });
      return;
    }
    if (!Number.isInteger(carIndex) || carIndex < 0 || carIndex > 2) return;
    const cleanAmount = Math.floor(amount);
    if (!Number.isFinite(cleanAmount) || cleanAmount < 10) {
      this.send(client.ws, { type: 'error', message: 'La apuesta mínima es de 10 créditos.' });
      return;
    }

    const ledger = this.getLedger(client);
    const existingBet = room.bets.get(client.clientId);
    const refund = existingBet ? existingBet.amount : 0;

    if (ledger.credits + refund < cleanAmount) {
      this.send(client.ws, { type: 'error', message: 'Saldo insuficiente para esa apuesta.' });
      return;
    }

    ledger.credits = ledger.credits + refund - cleanAmount;
    room.bets.set(client.clientId, {
      carIndex,
      amount: cleanAmount,
      uid: client.uid,
      displayName: client.displayName,
      isGuest: client.isGuest,
    });
    room.lastActivityAt = Date.now();

    this.send(client.ws, { type: 'user:credits', credits: ledger.credits });
    this.broadcastRoomState(room);
  }

  public cancelBet(client: ClientSession): void {
    const room = this.rooms.get(client.roomCode);
    if (!room || room.phase !== 'LOBBY') return;
    const existing = room.bets.get(client.clientId);
    if (!existing) return;

    const newCredits = this.creditUser(client, existing.amount);
    room.bets.delete(client.clientId);
    this.send(client.ws, { type: 'user:credits', credits: newCredits });
    this.broadcastRoomState(room);
  }

  public claimDailyBonus(client: ClientSession): void {
    if (!client.authenticated) return;
    const ledger = this.getLedger(client);
    if (ledger.credits > 0) {
      this.send(client.ws, { type: 'error', message: 'El bono diario solo está disponible cuando tu saldo llega a 0.' });
      return;
    }

    const now = Date.now();
    if (!client.isGuest && now - ledger.lastDailyBonusAt < 24 * 60 * 60 * 1000 && ledger.lastDailyBonusAt > 0) {
      this.send(client.ws, { type: 'error', message: 'Ya reclamaste tu bono diario en las últimas 24 horas.' });
      return;
    }

    ledger.credits = 500;
    ledger.lastDailyBonusAt = now;
    this.send(client.ws, {
      type: 'user:bonus_claimed',
      credits: ledger.credits,
      claimedAtIso: new Date(now).toISOString(),
    });

    const room = this.rooms.get(client.roomCode);
    if (room) this.broadcastRoomState(room);
  }

  public startRace(client: ClientSession): void {
    const room = this.rooms.get(client.roomCode);
    if (!room || room.phase !== 'LOBBY') return;
    if (!room.isGlobal && room.hostClientId !== client.clientId) {
      this.send(client.ws, { type: 'error', message: 'Solo el anfitrión de la sala privada puede iniciar la partida.' });
      return;
    }

    room.phase = 'RACING';
    room.tickCounter = 0;
    room.lastFinish = null;
    room.autoResetAt = 0;
    room.arenaEngine.reset(room.arenaMap, room.weather, room.arenaBrains, room.arenaSubMode);
    room.lastActivityAt = Date.now();
    this.broadcastRoomState(room);
  }

  public startTrainingBatch(client: ClientSession, targetRoundsRaw: number): void {
    const room = this.rooms.get(client.roomCode);
    if (!room || room.phase !== 'LOBBY') return;
    if (!room.isGlobal && room.hostClientId !== client.clientId) {
      this.send(client.ws, {
        type: 'error',
        message: 'Solo el anfitrión de la sala privada puede iniciar el entrenamiento automático.',
      });
      return;
    }

    const cleanTarget = Number.isFinite(targetRoundsRaw)
      ? Math.max(1, Math.min(1000, Math.round(targetRoundsRaw)))
      : 109;

    // Devolver apuestas pendientes en lobby antes del lote de entrenamiento
    for (const [cid, bet] of room.bets.entries()) {
      const betClient = this.clients.get(cid);
      if (betClient) {
        const refunded = this.creditUser(betClient, bet.amount);
        this.send(betClient.ws, { type: 'user:credits', credits: refunded });
      } else if (!bet.isGuest && bet.uid) {
        const ledger = this.googleLedgers.get(bet.uid);
        if (ledger) ledger.credits += bet.amount;
      }
    }
    room.bets.clear();

    room.gameMode = 'arena';
    room.arenaSubMode = 'training';
    if (room.simSpeed < 50) {
      room.simSpeed = 100;
    }
    room.phase = 'RACING';
    room.tickCounter = 0;
    room.lastFinish = null;
    room.autoResetAt = 0;
    room.lastTrainingReport = null;
    room.training = {
      active: true,
      targetRounds: cleanTarget,
      completedRounds: 0,
      startGeneration: room.arenaGeneration,
      startedAtMs: Date.now(),
      initialAvgFitness: null,
      initialBestFitness: null,
      initialMutationRate: Math.round(room.arenaMutationRate * 100),
      lastAvgFitness: 0,
      lastBestFitness: 0,
      roleStartAvg: null,
      roleLastAvg: { assault: 0, sniper: 0, medic: 0, cqb: 0 },
      roleTotalKills: { assault: 0, sniper: 0, medic: 0, cqb: 0 },
      roleTotalDamage: { assault: 0, sniper: 0, medic: 0, cqb: 0 },
      squadWins: [0, 0, 0],
      batchHistory: [],
    };

    room.arenaEngine.reset(room.arenaMap, room.weather, room.arenaBrains, 'training');
    room.lastActivityAt = Date.now();
    this.broadcastRoomState(room);
  }

  public stopTrainingBatch(client: ClientSession): void {
    const room = this.rooms.get(client.roomCode);
    if (!room || !room.training.active) return;
    if (!room.isGlobal && room.hostClientId !== client.clientId) return;
    this.completeTrainingBatch(room, true);
  }

  public setSimControls(
    client: ClientSession,
    payload: { simSpeed?: SimSpeed; showSensorsRoom?: boolean }
  ): void {
    const room = this.rooms.get(client.roomCode);
    if (!room) return;
    if (!room.isGlobal && room.hostClientId !== client.clientId) return;

    if (payload.simSpeed && [1, 2, 4, 25, 50, 100].includes(payload.simSpeed)) {
      room.simSpeed = payload.simSpeed;
    }
    if (typeof payload.showSensorsRoom === 'boolean') {
      room.showSensorsRoom = payload.showSensorsRoom;
    }
    this.broadcastRoomState(room);
  }

  public nextRoundLobby(client: ClientSession): void {
    const room = this.rooms.get(client.roomCode);
    if (!room || room.phase !== 'FINISHED') return;
    if (!room.isGlobal && room.hostClientId !== client.clientId) return;
    this.executeNextRound(room);
  }

  private executeNextRound(room: RoomState): void {
    this.recordArenaFitnessPoint(room);
    const evoInput = room.arenaEngine.soldiers.map((s) => ({
      team: s.team,
      role: s.role,
      brain: s.brain,
      fitness: s.fitness,
    }));
    const evolved = evolveArenaSquads(
      evoInput,
      room.arenaBestFitnessRecord,
      room.arenaMutationRate,
      room.arenaRollingAvg
    );
    room.arenaBrains = evolved.nextBrains;
    room.arenaMutationRate = evolved.nextMutationRate;
    room.arenaBestFitnessRecord = evolved.bestFitness;
    room.arenaRollingAvg = evolved.nextRollingAvg;
    room.arenaGeneration += 1;
    room.phase = 'LOBBY';
    room.lastFinish = null;
    room.autoResetAt = 0;
    room.arenaEngine.reset(room.arenaMap, room.weather, room.arenaBrains, room.arenaSubMode);

    this.persistRoomEvolution(room);
    room.lastActivityAt = Date.now();
    this.broadcastRoomState(room);
  }

  private handleMatchFinish(
    room: RoomState,
    winnerIndex: number,
    finishTimeMs: number,
    mvpName?: string
  ): void {
    const gameMode: GameMode = 'arena';
    room.phase = 'FINISHED';
    const winnerName = SQUAD_ROSTER[winnerIndex]?.name ?? `Escuadrón #${winnerIndex + 1}`;
    const mapOrTrackKey: MapOrTrackKey = room.arenaMapKey;
    const seedUsed = room.arenaSeed;
    const genUsed = room.arenaGeneration;
    const matchId = `m_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;

    const rolloverIn = room.rolloverPot;
    let racePool = 0;
    let winningStakeTotal = 0;

    for (const bet of room.bets.values()) {
      racePool += bet.amount;
      if (bet.carIndex === winnerIndex) {
        winningStakeTotal += bet.amount;
      }
    }

    const effectivePool = racePool + rolloverIn;
    let rolloverOut = 0;
    const settlements: RaceFinishPayload['settlements'] = [];

    if (winningStakeTotal > 0) {
      room.rolloverPot = 0;
      for (const [cid, bet] of room.bets.entries()) {
        const client = this.clients.get(cid);
        let payout = 0;
        let status: 'won' | 'lost' = 'lost';

        if (bet.carIndex === winnerIndex) {
          payout = Math.floor((bet.amount / winningStakeTotal) * effectivePool);
          status = 'won';
        }

        let newCredits = 0;
        if (client) {
          newCredits = this.creditUser(client, payout);
        } else if (!bet.isGuest && bet.uid) {
          const l = this.googleLedgers.get(bet.uid);
          if (l) {
            l.credits += payout;
            newCredits = l.credits;
          }
        }

        settlements.push({
          clientId: cid,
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
      room.rolloverPot = effectivePool;

      for (const [cid, bet] of room.bets.entries()) {
        const client = this.clients.get(cid);
        const newCredits = client ? this.getLedger(client).credits : 0;
        settlements.push({
          clientId: cid,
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

    const recKey = `${mapOrTrackKey}_${room.weather}`;
    const existingRec = this.publicTrackRecords.get(recKey);
    let isNewRecord = false;
    if (!existingRec || finishTimeMs < existingRec.bestTimeMs) {
      isNewRecord = true;
      this.publicTrackRecords.set(recKey, {
        recordId: recKey,
        gameMode,
        trackKey: mapOrTrackKey,
        weather: room.weather,
        bestTimeMs: finishTimeMs,
        bestGeneration: genUsed,
        bestCarName: winnerName,
        achievedAt: new Date().toISOString(),
      });
    }

    this.publicMatches.unshift({
      matchId,
      roomCode: room.roomCode,
      gameMode,
      trackKey: mapOrTrackKey,
      weather: room.weather,
      winnerCarIndex: winnerIndex,
      winnerCarName: winnerName,
      generationReached: genUsed,
      finishTimeMs,
      totalPool: effectivePool,
      jackpotRolloverOut: rolloverOut,
      createdAt: new Date().toISOString(),
    });
    if (this.publicMatches.length > 50) {
      this.publicMatches.length = 50;
    }

    const finishPayload: RaceFinishPayload = {
      matchId,
      roomCode: room.roomCode,
      gameMode,
      trackKey: mapOrTrackKey,
      trackSeed: seedUsed,
      weather: room.weather,
      winnerCarIndex: winnerIndex,
      winnerCarName: winnerName,
      mvpName,
      generationReached: genUsed,
      finishTimeMs,
      totalPool: effectivePool,
      jackpotRolloverIn: rolloverIn,
      jackpotRolloverOut: rolloverOut,
      isNewRecord,
      settlements,
    };

    room.lastFinish = finishPayload;
    room.bets.clear();
    room.lastActivityAt = Date.now();

    this.broadcastToRoom(room, { type: 'race:finished', payload: finishPayload });
    this.broadcastRoomState(room);
  }

  public getPublicSummary() {
    return {
      matches: this.publicMatches.slice(0, 25),
      trackRecords: Array.from(this.publicTrackRecords.values()),
      activeRoomsCount: this.rooms.size,
    };
  }

  private buildRoomSnapshot(room: RoomState): RoomSnapshot {
    const participants: RoomParticipant[] = [];
    for (const cid of room.clients) {
      const c = this.clients.get(cid);
      if (!c) continue;
      participants.push({
        clientId: c.clientId,
        uid: c.uid,
        displayName: c.displayName,
        photoURL: c.photoURL,
        isGuest: c.isGuest,
        isHost: room.hostClientId === c.clientId,
        credits: this.getLedger(c).credits,
      });
    }

    const bets: RoomBetSummary[] = [];
    const carPools = [0, 0, 0];
    for (const [cid, b] of room.bets.entries()) {
      if (b.carIndex >= 0 && b.carIndex < 3) {
        carPools[b.carIndex] += b.amount;
      }
      bets.push({
        clientId: cid,
        uid: b.uid,
        displayName: b.displayName,
        isGuest: b.isGuest,
        carIndex: b.carIndex,
        amount: b.amount,
      });
    }

    return {
      roomCode: room.roomCode,
      isGlobal: room.isGlobal,
      gameMode: 'arena',
      arenaSubMode: room.arenaSubMode,
      phase: room.phase,
      arenaMapKey: room.arenaMapKey,
      arenaSeed: room.arenaSeed,
      weather: room.weather,
      simSpeed: room.simSpeed,
      showSensorsRoom: room.showSensorsRoom,
      arenaGeneration: room.arenaGeneration,
      arenaMutationRate: Math.round(room.arenaMutationRate * 100),
      arenaBestFitnessRecord: Math.round(room.arenaBestFitnessRecord),
      elapsedMs: Math.round(room.arenaEngine.elapsedTime * 1000),
      zoneRadius: Math.round(room.arenaEngine.zoneRadius),
      rolloverPot: room.rolloverPot,
      autoResetAt: room.autoResetAt,
      hostClientId: room.hostClientId,
      participants,
      bets,
      carPools,
      squadsMeta: SQUAD_ROSTER,
      arenaMap: room.arenaMap,
      lastFinish: room.lastFinish,
      arenaFitnessHistory: room.arenaFitnessHistory,
      trainingBatch: {
        active: room.training.active,
        targetRounds: room.training.targetRounds,
        completedRounds: room.training.completedRounds,
        startGeneration: room.training.startGeneration,
      } as TrainingBatchState,
      lastTrainingReport: room.lastTrainingReport,
    };
  }

  private broadcastRoomState(room: RoomState): void {
    const snapshot = this.buildRoomSnapshot(room);
    this.broadcastToRoom(room, { type: 'room:state', state: snapshot });
    this.broadcastToRoom(room, {
      type: 'arena:soldiers_init',
      soldiers: room.arenaEngine.getSoldierSnapshots(),
      projectiles: room.arenaEngine.getProjectileSnapshots(),
      smokeClouds: room.arenaEngine.getSmokeSnapshots(),
      drones: room.arenaEngine.getDroneSnapshots(),
      airstrikes: room.arenaEngine.getAirstrikeSnapshots(),
      destroyedObstacleIds: room.arenaEngine.getDestroyedObstacleIds(),
      zoneRadius: Math.round(room.arenaEngine.zoneRadius),
    });
  }

  private broadcastToRoom(room: RoomState, message: unknown): void {
    const encoded = JSON.stringify(message);
    for (const cid of room.clients) {
      const c = this.clients.get(cid);
      if (c && c.ws.readyState === WebSocket.OPEN) {
        // Protección de backpressure para sockets lentos
        if (c.ws.bufferedAmount < 512 * 1024) {
          c.ws.send(encoded);
        }
      }
    }
  }

  private send(ws: WebSocket, message: unknown): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(message));
    }
  }
}
