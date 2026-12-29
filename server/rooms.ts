import crypto from 'node:crypto';
import { WebSocket } from 'ws';
import {
  buildTrainingReport,
  computeRoleAverageFitness,
} from '../shared/evolutionStats.ts';
import {
  AchievementId,
  applySquadProfiles,
  ArenaMapData,
  ArenaMapKey,
  ArenaSubMode,
  BetMarketType,
  clampTeamCount,
  DEFAULT_TEAM_COUNT,
  DuelConfig,
  DuelResultPayload,
  FitnessHistoryPoint,
  GameMode,
  getSquadsMeta,
  LiveOddsSnapshot,
  MapOrTrackKey,
  MatchMode,
  MissionId,
  RaceFinishPayload,
  RoomBetSummary,
  RoomParticipant,
  RoomPhase,
  RoomSnapshot,
  sanitizeSquadCustomProfile,
  SideBetSummary,
  SimSpeed,
  SoldierRole,
  SQUAD_ROLE_PATTERN,
  SQUAD_ROSTER,
  SquadCustomProfile,
  TournamentBracket,
  TrainingBatchState,
  TrainingReportPayload,
  WEAPON_CATALOG,
  WEAPON_CLASS_SHORT_ES,
  WeaponClass,
  WeatherMode,
} from '../shared/types.ts';
import { generateArenaMap } from './arenaMaps.ts';
import { ArenaBrain, evolveArenaSquads, fitBrainsToTeamCount } from './arenaNeural.ts';
import { ArenaPhysicsEngine } from './arenaPhysics.ts';
import {
  deserializeArenaBrains,
  loadEvolutionState,
  PersistedEvolutionState,
  saveEvolutionState,
  serializeArenaBrains,
} from './evolutionStore.ts';
import { EconomyStore } from './economyStore.ts';
import { GenerationVaultStore } from './generationVault.ts';
import {
  advanceTournamentBracket,
  buildTournamentBracket,
  computeLiveOdds,
} from './matchObjectives.ts';

export interface ClientSession {
  clientId: string;
  ws: WebSocket;
  uid: string | null;
  guestSessionId: string | null;
  participantKey: string;
  displayName: string;
  photoURL?: string;
  isGuest: boolean;
  roomCode: string;
  authenticated: boolean;
}

interface ActiveRoomBet {
  participantKey: string;
  clientId: string;
  uid: string | null;
  guestSessionId: string | null;
  displayName: string;
  isGuest: boolean;
  carIndex: number;
  amount: number;
}

interface ActiveSideBet extends SideBetSummary {
  guestSessionId: string | null;
  participantKey: string;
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
  squadWins: number[];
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
  teamCount: number;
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
  hostUid: string | null;
  creatorParticipantKey: string | null;
  creatorUid: string | null;
  arenaMap: ArenaMapData;
  arenaEngine: ArenaPhysicsEngine;
  arenaBrains: ArenaBrain[];
  bets: Map<string, ActiveRoomBet>;
  clients: Set<string>;
  lastFinish: RaceFinishPayload | null;
  arenaFitnessHistory: FitnessHistoryPoint[];
  training: TrainingTracker;
  lastTrainingReport: TrainingReportPayload | null;
  matchMode: MatchMode;
  tournament: TournamentBracket | null;
  liveOdds: LiveOddsSnapshot | null;
  sideBets: Map<string, ActiveSideBet>;
  firstBloodSettled: boolean;
  squadProfiles: SquadCustomProfile[];
  duelConfig: DuelConfig | null;
  preDuelTeamCount: number | null;
  lastDuelResult: DuelResultPayload | null;
  aiOverlaySubscribers: Set<string>;
  lastActivityAt: number;
  tickCounter: number;
}

const ROLE_TO_IDX = { assault: 0, sniper: 1, medic: 2, cqb: 3 } as const;
const PROJ_TO_IDX = { bullet: 0, sniper: 1, grenade: 2, drone: 3, rocket: 4 } as const;
const GRENADE_TO_IDX = { frag: 0, emp: 1, smoke: 2, flashbang: 3 } as const;
const DRONE_TO_IDX = { recon: 0, hunter: 1, kamikaze: 2, swarm: 3 } as const;
const DEPLOYABLE_TO_IDX = {
  sentry_turret: 0,
  supply_drop: 1,
  emp_jammer: 2,
  trophy_system: 3,
  claymore_mine: 4,
  field_medic: 5,
} as const;
const AIRSTRIKE_KIND_TO_IDX = { he: 0, smoke: 1, napalm: 2 } as const;
const AMMO_TO_IDX = { fmj: 0, ap: 1, jhp: 2 } as const;
const WEAPON_ID_TO_IDX = {
  mk18: 0,
  scar_h: 1,
  ak103: 2,
  m24: 3,
  mk14: 4,
  awm: 5,
  m870: 6,
  mpx: 7,
  p90: 8,
  mp5: 9,
  vector: 10,
  usp45: 11,
  m4a1: 12,
  hk416: 13,
  g36c: 14,
  famas: 15,
  fal: 16,
  m249: 17,
  pkm: 18,
  sr25: 19,
  vss: 20,
  barrett: 21,
  saiga12: 22,
  aa12: 23,
  ump45: 24,
  mp7: 25,
  deagle: 26,
  m32: 27,
} as const;
const DOOR_STATE_TO_IDX = {
  closed: 0,
  ajar: 1,
  open: 2,
  breached: 3,
} as const;
const OPTIC_TO_IDX = {
  holo: 0,
  acog: 1,
  scope: 2,
  iron: 3,
} as const;
const TACTICAL_ACTION_TO_IDX = {
  none: 0,
  kick_door: 1,
  peek_door: 2,
  pie_corner: 3,
  shield_advance: 4,
} as const;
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
  flash: 12,
  ricochet: 13,
  penetration: 14,
  downed: 15,
  revive: 16,
  bandage: 17,
  streak_sentry: 18,
  streak_supply: 19,
  streak_jammer: 20,
  door_peek: 21,
  door_open: 22,
  door_breach: 23,
  shield_block: 24,
  streak_smoke_mortar: 25,
  streak_napalm: 26,
  streak_trophy: 27,
  streak_kamikaze: 28,
  streak_swarm: 29,
  streak_medic: 30,
  streak_claymore: 31,
  streak_juggernaut: 32,
  streak_reinforce: 33,
  trophy_intercept: 34,
  claymore_trip: 35,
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
  shotgun: 12,
  pistol: 13,
  flashbang: 14,
  sentry: 15,
  jammer: 16,
  bleed: 17,
  shield: 18,
  claymore: 19,
  napalm: 20,
  carbine: 21,
  battle_rifle: 22,
  lmg: 23,
  dmr: 24,
  launcher: 25,
} as const;

const GLOBAL_ROOM_CODE = 'GLOBAL';
const MAX_ROOMS = 48; // Protección de capacidad para 16 GB RAM / 6 CPU
const EMPTY_ROOM_TTL_MS = 10 * 60 * 1000;

export class RoomManager {
  private readonly clients = new Map<string, ClientSession>();
  private readonly rooms = new Map<string, RoomState>();
  private readonly economyStore: EconomyStore;
  private readonly generationVault: GenerationVaultStore;
  private persistedEvolution: PersistedEvolutionState | null = null;
  private readonly evolutionStorePath?: string;

  private tickHandle: ReturnType<typeof setInterval> | null = null;
  private cleanupHandle: ReturnType<typeof setInterval> | null = null;

  constructor(evolutionStorePath?: string, economyStorePath?: string, vaultStorePath?: string) {
    this.evolutionStorePath = evolutionStorePath;
    this.economyStore = new EconomyStore(economyStorePath);
    this.generationVault = new GenerationVaultStore(vaultStorePath);
    this.persistedEvolution = loadEvolutionState(this.evolutionStorePath);
    this.createRoomInternal(GLOBAL_ROOM_CODE, true);
    this.startLoop();
  }

  private persistRoomEvolution(room: RoomState, force = false): void {
    // Las salas privadas evolucionan de forma aislada y nunca sobrescriben el estado global en disco
    if (!room.isGlobal) return;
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
    if (room.arenaGeneration > 1 && (room.arenaGeneration % 10 === 0 || force)) {
      this.generationVault.recordSnapshot({
        generation: room.arenaGeneration,
        bestFitness: room.arenaBestFitnessRecord,
        avgFitness: room.arenaRollingAvg,
        mutationRatePct: room.arenaMutationRate,
        brains: room.arenaBrains,
        source: room.arenaGeneration % 10 === 0 ? 'milestone' : 'record',
      });
    }
  }

  private createRoomInternal(roomCode: string, isGlobal: boolean): RoomState {
    const saved = this.persistedEvolution;
    const arenaMapKey: ArenaMapKey = 'bunker';
    const arenaSeed = 4201;
    const teamCount = DEFAULT_TEAM_COUNT;
    const weather: WeatherMode = 'dry';

    const arenaMap = generateArenaMap(arenaMapKey, arenaSeed, teamCount);
    const rawBrains = saved
      ? deserializeArenaBrains(saved.arena.brains)
      : Array.from(
          { length: teamCount * 5 },
          (_, idx) => new ArenaBrain(SQUAD_ROLE_PATTERN[idx % 5], undefined, true)
        );
    const arenaBrains = fitBrainsToTeamCount(rawBrains, teamCount, true);
    const arenaEngine = new ArenaPhysicsEngine(arenaMap, weather, arenaBrains, 'rookie');

    const room: RoomState = {
      roomCode,
      isGlobal,
      gameMode: 'arena',
      arenaSubMode: 'rookie',
      phase: 'LOBBY',
      arenaMapKey,
      arenaSeed,
      teamCount,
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
      hostUid: null,
      creatorParticipantKey: null,
      creatorUid: null,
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
        squadWins: new Array(teamCount).fill(0),
        batchHistory: [],
      },
      lastTrainingReport: null,
      matchMode: 'elimination',
      tournament: null,
      liveOdds: null,
      sideBets: new Map(),
      firstBloodSettled: false,
      squadProfiles: [],
      duelConfig: null,
      preDuelTeamCount: null,
      lastDuelResult: null,
      aiOverlaySubscribers: new Set(),
      lastActivityAt: Date.now(),
      tickCounter: 0,
    };
    room.liveOdds = this.recomputeRoomLiveOdds(room);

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
    room.simSpeed = 1;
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
    this.broadcastRoomAndArenaInit(room);
  }

  private startLoop(): void {
    // Tick fijo a 60 Hz (16.667 ms)
    this.tickHandle = setInterval(() => {
      for (const room of this.rooms.values()) {
        try {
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
              if (room.duelConfig?.active) {
                this.finishGenerationDuel(room, winnerTeam, finishTimeMs);
                room.autoResetAt = 0;
                continue;
              }
              // Combate único siempre finaliza al concluir la ronda (sin bucle infinito oculto)
              this.recordArenaFitnessPoint(room);
              this.persistRoomEvolution(room);
              this.handleMatchFinish(room, winnerTeam, finishTimeMs, mvpName);
              room.autoResetAt = Date.now() + 12000;
              continue;
            }
            if (!room.firstBloodSettled && (room.arenaEngine.objectives?.firstBloodTeam ?? -1) >= 0) {
              room.firstBloodSettled = true;
              this.settleFirstBloodSideBets(room, room.arenaEngine.objectives!.firstBloodTeam);
            }
            if (room.tickCounter % 15 === 0) {
              room.liveOdds = this.recomputeRoomLiveOdds(room);
              this.broadcastToRoom(room, { type: 'room:live_odds', liveOdds: room.liveOdds });
            }
            if (room.tickCounter % 8 === 0 && room.aiOverlaySubscribers.size > 0) {
              const overlay = room.arenaEngine.getAiTelemetryOverlay();
              const encoded = JSON.stringify({ type: 'arena:ai_overlay', overlay });
              for (const cid of room.aiOverlaySubscribers) {
                const sub = this.clients.get(cid);
                if (sub && sub.roomCode === room.roomCode && sub.ws.readyState === WebSocket.OPEN && sub.ws.bufferedAmount < 512 * 1024) {
                  try {
                    sub.ws.send(encoded);
                  } catch {
                    // Socket cerrado
                  }
                }
              }
            }
          }

          if (room.tickCounter % 2 === 0) {
            if (room.clients.size === 0) {
              room.arenaEngine.pendingEvents.length = 0;
            } else {
              const compactSoldiers = room.arenaEngine.soldiers.map((s) => {
                const throwing = s.throwTimer > 0;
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
                  (s.stunTimer > 0 ? 512 : 0) |
                  (throwing ? 1024 : 0) |
                  (s.downed ? 2048 : 0) |
                  (s.flashedTimer > 0 ? 4096 : 0) |
                  (s.braced ? 8192 : 0) |
                  (s.wounds.head ? 16384 : 0) |
                  (s.wounds.torso ? 32768 : 0) |
                  (s.wounds.arms ? 65536 : 0) |
                  (s.wounds.legs ? 131072 : 0) |
                  (s.hasShield ? 262144 : 0) |
                  (s.lightOn ? 524288 : 0) |
                  (s.juggernautTimer > 0 ? 1048576 : 0);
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
                  Math.round(s.vx * 10) / 10,
                  Math.round(s.vy * 10) / 10,
                  WEAPON_ID_TO_IDX[s.weaponId],
                  AMMO_TO_IDX[s.ammoType],
                  Math.max(0, Math.round(s.armor)),
                  s.maxArmor,
                  Math.max(0, Math.round(s.helmet)),
                  s.maxHelmet,
                  Math.round(s.stamina),
                  Math.round(s.suppression),
                  Math.round(s.bleedRate * 10),
                  s.downed ? Math.max(0, Math.round(s.downedTimer * 10)) : 0,
                  Math.max(0, Math.round(s.shieldHp)),
                  s.maxShieldHp,
                  TACTICAL_ACTION_TO_IDX[s.tacticalAction],
                  OPTIC_TO_IDX[s.opticKind],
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
                Math.round(p.z * 10) / 10,
                Math.round(p.vz),
                p.ammoType ? AMMO_TO_IDX[p.ammoType] : 0,
                (p.ricocheted ? 1 : 0) | (p.penetrated ? 2 : 0),
                p.weaponId ? WEAPON_ID_TO_IDX[p.weaponId] : -1,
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

              const compactDeployables = room.arenaEngine.deployables.map((dp) => [
                dp.id,
                dp.ownerId,
                dp.team,
                DEPLOYABLE_TO_IDX[dp.kind],
                Math.round(dp.x * 10) / 10,
                Math.round(dp.y * 10) / 10,
                Math.round(dp.z),
                Math.round(dp.angle * 1000) / 1000,
                Math.max(0, Math.round(dp.hp)),
                dp.maxHp,
                Math.round(dp.ttl * 10) / 10,
                dp.activeTimer > 0 && dp.stunTimer <= 0 ? 1 : 0,
                dp.usesLeft,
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
                AIRSTRIKE_KIND_TO_IDX[as.kind],
              ]);

              const compactFireZones = room.arenaEngine.fireZones.map((fz) => [
                fz.id,
                Math.round(fz.x),
                Math.round(fz.y),
                Math.round(fz.radius),
                Math.round(fz.ttl * 10) / 10,
                fz.team,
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
                e.weapon ? WEAPON_TO_IDX[e.weapon] : -1,
              ]);

              const compactDoors = room.arenaEngine.doors.map((d) => [
                d.id,
                Math.round(d.openAngle * 100),
                DOOR_STATE_TO_IDX[d.state],
                Math.max(0, Math.round(d.hp)),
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
                dp: compactDeployables,
                as: compactAirstrikes,
                fz: compactFireZones,
                drs: compactDoors,
                do: destroyedObstacles,
                ev: drainedEvents,
                ...(room.matchMode !== 'elimination' ? { obj: room.arenaEngine.getObjectiveSnapshot() } : {}),
              });
            }
          }
        } catch (err) {
          console.error(`[RoomManager] Error en tick de sala ${room.roomCode}:`, err);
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
      guestSessionId: null,
      participantKey: `g:${clientId}`,
      displayName: 'Espectador',
      isGuest: true,
      roomCode: GLOBAL_ROOM_CODE,
      authenticated: false,
    };
    this.clients.set(clientId, session);
    return session;
  }

  private getParticipantKey(client: ClientSession): string {
    if (!client.isGuest && client.uid) return `u:${client.uid}`;
    return `g:${client.guestSessionId || client.clientId}`;
  }

  private getAccountId(client: ClientSession): string {
    if (!client.isGuest && client.uid) return client.uid;
    return client.guestSessionId || client.clientId;
  }

  private getClientCredits(client: ClientSession): number {
    if (!client.authenticated) return 0;
    return this.economyStore.getCredits(client.isGuest, this.getAccountId(client));
  }

  private adjustClientCredits(client: ClientSession, delta: number, persist = true): number {
    return this.economyStore.adjustCredits(client.isGuest, this.getAccountId(client), delta, persist);
  }

  private promoteNextHost(room: RoomState): void {
    if (room.isGlobal) {
      room.hostClientId = null;
      room.hostUid = null;
      return;
    }
    for (const cid of room.clients) {
      const candidate = this.clients.get(cid);
      if (candidate && candidate.authenticated) {
        if (
          (room.creatorUid && candidate.uid === room.creatorUid) ||
          (room.creatorParticipantKey && candidate.participantKey === room.creatorParticipantKey)
        ) {
          room.hostClientId = cid;
          room.hostUid = candidate.uid;
          return;
        }
      }
    }
    const nextCid = room.clients.values().next().value ?? null;
    const nextClient = nextCid ? this.clients.get(nextCid) : null;
    room.hostClientId = nextCid;
    room.hostUid = nextClient?.uid ?? null;
  }

  private assertRoomControl(
    room: RoomState,
    client: ClientSession,
    action: 'config' | 'start' | 'next_round' | 'controls' | 'evo_reset' | 'training_start' | 'training_stop',
    requestedSimSpeed?: SimSpeed
  ): string | null {
    if (!client.authenticated) {
      return 'Debes iniciar sesión para realizar esta acción.';
    }

    if (room.isGlobal) {
      if (action === 'evo_reset' || action === 'training_start' || action === 'training_stop') {
        return 'El entrenamiento automático y reinicio evolutivo solo están permitidos en salas privadas.';
      }
      if (action === 'controls' && requestedSimSpeed !== undefined && requestedSimSpeed > 4) {
        return 'Las velocidades Turbo (>4x) solo están disponibles en salas privadas.';
      }
      if (action === 'config' && room.bets.size > 0) {
        return 'No se puede cambiar el escenario global mientras haya apuestas activas.';
      }
      return null;
    }

    if (room.hostClientId !== client.clientId) {
      return 'Solo el anfitrión de la sala privada puede controlar esta acción.';
    }
    return null;
  }

  private findOtherConnectionForKey(
    room: RoomState,
    excludeClientId: string,
    participantKey: string
  ): ClientSession | null {
    for (const cid of room.clients) {
      if (cid === excludeClientId) continue;
      const other = this.clients.get(cid);
      if (other && other.authenticated && this.getParticipantKey(other) === participantKey) {
        return other;
      }
    }
    return null;
  }

  private hasActiveGuestReferences(guestSessionId: string, excludeClientId?: string): boolean {
    const pKey = `g:${guestSessionId}`;
    for (const c of this.clients.values()) {
      if (excludeClientId && c.clientId === excludeClientId) continue;
      if (c.authenticated && c.isGuest && c.guestSessionId === guestSessionId) {
        return true;
      }
    }
    for (const room of this.rooms.values()) {
      if (room.bets.has(pKey)) return true;
    }
    return false;
  }

  private notifyParticipantCredits(room: RoomState, participantKey: string, credits: number): void {
    for (const cid of room.clients) {
      const c = this.clients.get(cid);
      if (c && this.getParticipantKey(c) === participantKey) {
        this.send(c.ws, { type: 'user:credits', credits });
      }
    }
  }

  public removeConnection(clientId: string): void {
    const client = this.clients.get(clientId);
    if (!client) return;

    const room = this.rooms.get(client.roomCode);
    if (room) {
      room.clients.delete(clientId);
      room.aiOverlaySubscribers.delete(clientId);
      const pKey = this.getParticipantKey(client);
      const remainingSameAccount = this.findOtherConnectionForKey(room, clientId, pKey);
      // Si la partida NO ha empezado y no quedan otras pestañas de la misma cuenta en la sala, devolver apuesta
      if (room.phase === 'LOBBY' && room.bets.has(pKey)) {
        const bet = room.bets.get(pKey)!;
        if (remainingSameAccount) {
          bet.clientId = remainingSameAccount.clientId;
        } else {
          this.adjustClientCredits(client, bet.amount);
          room.bets.delete(pKey);
        }
      }
      if (room.hostClientId === clientId) {
        this.promoteNextHost(room);
      }
      room.lastActivityAt = Date.now();
      this.broadcastRoomState(room);
    }

    this.clients.delete(clientId);
  }

  public authenticateGoogle(
    client: ClientSession,
    uid: string,
    displayName: string,
    photoURL: string | undefined
  ): void {
    // Reasignar apuestas en lobby si existían bajo identidad previa en la misma sala sin otra pestaña activa
    const oldKey = this.getParticipantKey(client);
    const oldRoom = this.rooms.get(client.roomCode);
    if (oldRoom && oldRoom.phase === 'LOBBY' && oldRoom.bets.has(oldKey)) {
      const otherSameOld = this.findOtherConnectionForKey(oldRoom, client.clientId, oldKey);
      const prevBet = oldRoom.bets.get(oldKey)!;
      if (otherSameOld) {
        prevBet.clientId = otherSameOld.clientId;
      } else {
        this.adjustClientCredits(client, prevBet.amount);
        oldRoom.bets.delete(oldKey);
      }
    }

    client.uid = uid;
    client.guestSessionId = null;
    client.displayName = displayName.replace(/\s+/g, ' ').trim().slice(0, 32) || 'Piloto';
    client.photoURL = photoURL ? photoURL.slice(0, 512) : undefined;
    client.isGuest = false;
    client.authenticated = true;
    client.participantKey = `u:${uid}`;

    const account = this.economyStore.getOrCreateGoogleUser(uid, client.displayName, client.photoURL);
    this.send(client.ws, {
      type: 'user:session',
      guestSessionId: null,
      participantKey: client.participantKey,
      credits: account.credits,
    });
    this.send(client.ws, {
      type: 'user:credits',
      credits: account.credits,
    });

    this.joinRoom(client, client.roomCode || GLOBAL_ROOM_CODE);
  }

  public authenticateGuest(
    client: ClientSession,
    nickname: string,
    requestedSessionId?: string
  ): void {
    const clean = nickname.replace(/[^\w\sáéíóúñÁÉÍÓÚÑ-]/g, '').trim().slice(0, 24);
    const validSessionId =
      typeof requestedSessionId === 'string' && /^[a-zA-Z0-9_-]{8,64}$/.test(requestedSessionId)
        ? requestedSessionId
        : crypto.randomUUID();

    client.uid = null;
    client.guestSessionId = validSessionId;
    client.displayName = clean || `Invitado-${validSessionId.slice(0, 4).toUpperCase()}`;
    client.photoURL = undefined;
    client.isGuest = true;
    client.authenticated = true;
    client.participantKey = `g:${validSessionId}`;

    const account = this.economyStore.getOrCreateGuest(validSessionId, client.displayName);
    this.send(client.ws, {
      type: 'user:session',
      guestSessionId: validSessionId,
      participantKey: client.participantKey,
      credits: account.credits,
    });
    this.send(client.ws, { type: 'user:credits', credits: account.credits });
    this.joinRoom(client, client.roomCode || GLOBAL_ROOM_CODE);
  }

  public logout(client: ClientSession): void {
    const room = this.rooms.get(client.roomCode);
    const pKey = this.getParticipantKey(client);
    if (room) {
      room.clients.delete(client.clientId);
      if (room.phase === 'LOBBY' && room.bets.has(pKey)) {
        const otherSameAccount = this.findOtherConnectionForKey(room, client.clientId, pKey);
        const bet = room.bets.get(pKey)!;
        if (otherSameAccount) {
          bet.clientId = otherSameAccount.clientId;
        } else {
          this.adjustClientCredits(client, bet.amount);
          room.bets.delete(pKey);
        }
      }
      if (room.hostClientId === client.clientId) {
        this.promoteNextHost(room);
      }
      room.lastActivityAt = Date.now();
      this.broadcastRoomState(room);
    }
    if (
      client.isGuest &&
      client.guestSessionId &&
      !this.hasActiveGuestReferences(client.guestSessionId, client.clientId)
    ) {
      this.economyStore.deleteGuest(client.guestSessionId);
    }
    client.authenticated = false;
    client.uid = null;
    client.guestSessionId = null;
    client.participantKey = `g:${client.clientId}`;
    client.isGuest = true;
    client.displayName = 'Espectador';
    client.photoURL = undefined;
    client.roomCode = GLOBAL_ROOM_CODE;
  }

  public createPrivateRoom(
    client: ClientSession,
    options?: {
      arenaSubMode?: ArenaSubMode;
      arenaMapKey?: ArenaMapKey;
      weather?: WeatherMode;
      teamCount?: number;
      autoStartTraining?: boolean;
      targetRounds?: number;
    }
  ): void {
    if (!client.authenticated) {
      this.send(client.ws, { type: 'error', message: 'Inicia sesión para crear una sala privada.' });
      return;
    }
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

    const currentRoom = this.rooms.get(client.roomCode);
    const room = this.createRoomInternal(code, false);
    room.creatorParticipantKey = this.getParticipantKey(client);
    room.creatorUid = client.uid;
    room.hostClientId = client.clientId;
    room.hostUid = client.uid;

    const inheritedMap =
      options?.arenaMapKey && ['bunker', 'ruins', 'compound', 'nexus', 'arena_proc'].includes(options.arenaMapKey)
        ? options.arenaMapKey
        : currentRoom?.arenaMapKey;
    const inheritedWeather =
      options?.weather && (options.weather === 'dry' || options.weather === 'wet')
        ? options.weather
        : currentRoom?.weather;
    const inheritedTeams =
      options?.teamCount !== undefined
        ? clampTeamCount(options.teamCount, room.teamCount)
        : currentRoom?.teamCount;

    if (inheritedMap) room.arenaMapKey = inheritedMap;
    if (inheritedWeather) room.weather = inheritedWeather;
    if (inheritedTeams !== undefined) room.teamCount = clampTeamCount(inheritedTeams, room.teamCount);
    if (options?.arenaSubMode === 'training' || options?.arenaSubMode === 'rookie') {
      room.arenaSubMode = options.arenaSubMode;
    }
    if (room.arenaSubMode === 'training') {
      room.simSpeed = 100;
    }

    room.arenaBrains = fitBrainsToTeamCount(
      room.arenaBrains,
      room.teamCount,
      room.arenaSubMode === 'rookie'
    );
    room.training.squadWins = new Array(room.teamCount).fill(0);
    room.arenaMap = generateArenaMap(room.arenaMapKey, room.arenaSeed, room.teamCount);
    room.arenaEngine.reset(room.arenaMap, room.weather, room.arenaBrains, room.arenaSubMode);

    this.joinRoom(client, code);

    if (options?.autoStartTraining) {
      this.startTrainingBatch(client, options.targetRounds ?? 109);
    }
  }

  public joinRoom(client: ClientSession, targetCode: string): void {
    const cleanCode = targetCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 16);
    const targetRoom = this.rooms.get(cleanCode);
    if (!targetRoom) {
      this.send(client.ws, { type: 'error', message: `La sala ${cleanCode} no existe.` });
      return;
    }

    const pKey = this.getParticipantKey(client);

    // Salir de la sala anterior si cambia
    const prevRoom = this.rooms.get(client.roomCode);
    if (prevRoom && prevRoom.roomCode !== cleanCode) {
      prevRoom.clients.delete(client.clientId);
      if (prevRoom.phase === 'LOBBY' && prevRoom.bets.has(pKey)) {
        const otherSameAccount = this.findOtherConnectionForKey(prevRoom, client.clientId, pKey);
        const prevBet = prevRoom.bets.get(pKey)!;
        if (otherSameAccount) {
          prevBet.clientId = otherSameAccount.clientId;
        } else {
          const refundedCredits = this.adjustClientCredits(client, prevBet.amount);
          prevRoom.bets.delete(pKey);
          this.send(client.ws, { type: 'user:credits', credits: refundedCredits });
        }
      }
      if (prevRoom.hostClientId === client.clientId) {
        this.promoteNextHost(prevRoom);
      }
      this.broadcastRoomState(prevRoom);
    }

    client.roomCode = cleanCode;
    targetRoom.clients.add(client.clientId);
    targetRoom.lastActivityAt = Date.now();

    if (!targetRoom.isGlobal) {
      const isCreator =
        (targetRoom.creatorUid && client.uid === targetRoom.creatorUid) ||
        (targetRoom.creatorParticipantKey && targetRoom.creatorParticipantKey === pKey);
      if (
        isCreator ||
        !targetRoom.hostClientId ||
        !targetRoom.clients.has(targetRoom.hostClientId)
      ) {
        targetRoom.hostClientId = client.clientId;
        targetRoom.hostUid = client.uid;
      }
    } else {
      targetRoom.hostClientId = null;
      targetRoom.hostUid = null;
    }

    // Actualizar clientId si el jugador tenía una apuesta activa y reconectó
    const existingBet = targetRoom.bets.get(pKey);
    if (existingBet) {
      existingBet.clientId = client.clientId;
    }

    this.broadcastRoomState(targetRoom);
    // Enviar el estado inicial de la arena solo al cliente que entra para no reiniciar logs/audios de otros espectadores
    this.sendArenaInit(targetRoom, client);
  }

  public configureRoom(
    client: ClientSession,
    payload: {
      gameMode?: GameMode;
      arenaSubMode?: ArenaSubMode;
      arenaMapKey?: ArenaMapKey;
      weather?: WeatherMode;
      teamCount?: number;
      newSeed?: boolean;
    }
  ): void {
    const room = this.rooms.get(client.roomCode);
    if (!room) return;
    const denied = this.assertRoomControl(room, client, 'config');
    if (denied) {
      this.send(client.ws, { type: 'error', message: denied });
      return;
    }

    if (payload.arenaSubMode === 'rookie') {
      if (room.training.active) {
        this.completeTrainingBatch(room, true);
      } else if (room.arenaSubMode === 'training' && room.phase !== 'LOBBY' && room.bets.size === 0) {
        room.phase = 'LOBBY';
        room.autoResetAt = 0;
      } else if (room.phase === 'FINISHED' && room.bets.size === 0) {
        room.phase = 'LOBBY';
        room.autoResetAt = 0;
      }
    }

    if (room.phase !== 'LOBBY') {
      this.send(client.ws, { type: 'error', message: 'Solo puedes cambiar el escenario en la sala de espera.' });
      return;
    }

    if (room.isGlobal && payload.arenaSubMode === 'training') {
      this.send(client.ws, {
        type: 'error',
        message: 'El Entrenamiento Turbo requiere una sala privada. Usa "Crear Sala Privada" o el modo Entrenamiento.',
      });
      return;
    }

    let arenaChanged = false;

    if (
      payload.arenaSubMode &&
      (payload.arenaSubMode === 'rookie' || payload.arenaSubMode === 'training')
    ) {
      if (room.arenaSubMode !== payload.arenaSubMode) {
        room.arenaSubMode = payload.arenaSubMode;
        arenaChanged = true;
      }
      if (payload.arenaSubMode === 'rookie' && room.simSpeed !== 1) {
        room.simSpeed = 1;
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

    if (payload.teamCount !== undefined) {
      const nextTeams = clampTeamCount(payload.teamCount, room.teamCount);
      if (nextTeams !== room.teamCount) {
        room.teamCount = nextTeams;
        arenaChanged = true;
        // Reembolsar apuestas en LOBBY sobre escuadrones que ya no participan al reducir el número de equipos
        for (const [pKey, bet] of room.bets.entries()) {
          if (bet.carIndex >= nextTeams) {
            const bettor =
              this.clients.get(bet.clientId) ?? this.findOtherConnectionForKey(room, '', pKey);
            if (bettor) {
              const newCredits = this.adjustClientCredits(bettor, bet.amount);
              this.notifyParticipantCredits(room, pKey, newCredits);
            } else {
              const accountId = bet.isGuest ? bet.guestSessionId : bet.uid;
              if (accountId) {
                this.economyStore.adjustCredits(bet.isGuest, accountId, bet.amount);
              }
            }
            room.bets.delete(pKey);
          }
        }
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
      room.arenaMap = generateArenaMap(room.arenaMapKey, room.arenaSeed, room.teamCount);
      if (room.arenaGeneration === 1 && room.arenaFitnessHistory.length === 0) {
        room.arenaBrains = Array.from(
          { length: room.teamCount * 5 },
          (_, idx) => new ArenaBrain(SQUAD_ROLE_PATTERN[idx % 5], undefined, room.arenaSubMode === 'rookie')
        );
      } else {
        room.arenaBrains = fitBrainsToTeamCount(
          room.arenaBrains,
          room.teamCount,
          room.arenaSubMode === 'rookie'
        );
      }
      room.training.active = false;
      room.training.squadWins = new Array(room.teamCount).fill(0);
    }

    room.arenaEngine.reset(room.arenaMap, room.weather, room.arenaBrains, room.arenaSubMode);
    room.lastActivityAt = Date.now();
    this.broadcastRoomAndArenaInit(room);
  }

  public resetEvolution(client: ClientSession): void {
    const room = this.rooms.get(client.roomCode);
    if (!room || room.phase === 'RACING') return;
    const denied = this.assertRoomControl(room, client, 'evo_reset');
    if (denied) {
      this.send(client.ws, { type: 'error', message: denied });
      return;
    }

    room.arenaBrains = Array.from(
      { length: room.teamCount * 5 },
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
    this.broadcastRoomAndArenaInit(room);
  }

  public placeBet(client: ClientSession, carIndex: number, amount: number): void {
    const room = this.rooms.get(client.roomCode);
    if (!room || !client.authenticated) {
      this.send(client.ws, { type: 'error', message: 'Inicia sesión para apostar.' });
      return;
    }
    if (room.phase !== 'LOBBY') {
      this.send(client.ws, { type: 'error', message: 'Las apuestas están cerradas durante la partida.' });
      return;
    }
    if (!Number.isInteger(carIndex) || carIndex < 0 || carIndex >= room.teamCount) {
      this.send(client.ws, { type: 'error', message: 'Escuadrón inválido para esta sala.' });
      return;
    }
    const cleanAmount = Math.floor(amount);
    if (!Number.isFinite(cleanAmount) || cleanAmount < 10 || cleanAmount > 100000000) {
      this.send(client.ws, { type: 'error', message: 'La apuesta mínima es de 10 créditos.' });
      return;
    }

    const pKey = this.getParticipantKey(client);
    const currentCredits = this.getClientCredits(client);
    const existingBet = room.bets.get(pKey);
    const refund = existingBet ? existingBet.amount : 0;

    if (currentCredits + refund < cleanAmount) {
      this.send(client.ws, { type: 'error', message: 'Saldo insuficiente para esa apuesta.' });
      return;
    }

    const newBalance = this.adjustClientCredits(client, refund - cleanAmount);
    room.bets.set(pKey, {
      participantKey: pKey,
      clientId: client.clientId,
      uid: client.uid,
      guestSessionId: client.guestSessionId,
      displayName: client.displayName,
      isGuest: client.isGuest,
      carIndex,
      amount: cleanAmount,
    });
    room.liveOdds = this.recomputeRoomLiveOdds(room);
    room.lastActivityAt = Date.now();

    const accId = this.getAccountId(client);
    const prog = this.economyStore.recordProgressionEvent(client.isGuest, accId, 'bet_placed');
    if (cleanAmount >= 500) {
      this.economyStore.recordProgressionEvent(client.isGuest, accId, 'high_roller_bet');
    }
    this.send(client.ws, { type: 'user:progression', progression: prog });

    this.notifyParticipantCredits(room, pKey, newBalance);
    this.broadcastRoomState(room);
  }

  public cancelBet(client: ClientSession): void {
    const room = this.rooms.get(client.roomCode);
    if (!room || !client.authenticated || room.phase !== 'LOBBY') return;
    const pKey = this.getParticipantKey(client);
    const existing = room.bets.get(pKey);
    if (!existing) return;

    const newCredits = this.adjustClientCredits(client, existing.amount);
    room.bets.delete(pKey);
    this.notifyParticipantCredits(room, pKey, newCredits);
    this.broadcastRoomState(room);
  }

  public claimDailyBonus(client: ClientSession): void {
    if (!client.authenticated) return;
    const result = this.economyStore.claimDailyBonus(client.isGuest, this.getAccountId(client));
    if (!result.ok) {
      this.send(client.ws, { type: 'error', message: result.error });
      return;
    }

    this.send(client.ws, {
      type: 'user:bonus_claimed',
      credits: result.credits,
      claimedAtIso: result.claimedAtIso,
    });

    const room = this.rooms.get(client.roomCode);
    if (room) {
      this.notifyParticipantCredits(room, this.getParticipantKey(client), result.credits);
      this.broadcastRoomState(room);
    }
  }

  public startRace(client: ClientSession): void {
    const room = this.rooms.get(client.roomCode);
    if (!room || room.phase !== 'LOBBY') return;
    const denied = this.assertRoomControl(room, client, 'start');
    if (denied) {
      this.send(client.ws, { type: 'error', message: denied });
      return;
    }

    room.phase = 'RACING';
    room.tickCounter = 0;
    room.lastFinish = null;
    room.autoResetAt = 0;
    room.firstBloodSettled = false;
    room.arenaEngine.setMatchMode(room.matchMode);
    room.arenaEngine.setSquadProfiles(room.squadProfiles);
    room.arenaEngine.reset(room.arenaMap, room.weather, room.arenaBrains, room.arenaSubMode);
    room.liveOdds = this.recomputeRoomLiveOdds(room);
    room.lastActivityAt = Date.now();
    if (room.matchMode !== 'elimination') {
      for (const cid of room.clients) {
        const c = this.clients.get(cid);
        if (c && c.authenticated) {
          this.economyStore.recordProgressionEvent(c.isGuest, this.getAccountId(c), 'mode_special_played');
        }
      }
    }
    this.broadcastRoomAndArenaInit(room);
  }

  public startTrainingBatch(client: ClientSession, targetRoundsRaw: number): void {
    const room = this.rooms.get(client.roomCode);
    if (!room) return;
    const denied = this.assertRoomControl(room, client, 'training_start');
    if (denied) {
      this.send(client.ws, { type: 'error', message: denied });
      return;
    }
    if (room.training.active) {
      this.send(client.ws, {
        type: 'error',
        message: 'Ya hay un entrenamiento automático en ejecución en esta sala.',
      });
      return;
    }
    if (room.phase !== 'LOBBY') {
      if (room.phase === 'FINISHED') {
        this.executeNextRound(room);
      } else {
        this.send(client.ws, {
          type: 'error',
          message: 'Espera a que finalice el combate actual o detén el lote primero.',
        });
        return;
      }
    }

    const cleanTarget = Number.isFinite(targetRoundsRaw)
      ? Math.max(1, Math.min(1000, Math.round(targetRoundsRaw)))
      : 109;

    // Devolver apuestas pendientes en lobby antes del lote de entrenamiento
    for (const bet of room.bets.values()) {
      const accountId = bet.isGuest ? bet.guestSessionId : bet.uid;
      if (accountId) {
        const refunded = this.economyStore.adjustCredits(bet.isGuest, accountId, bet.amount);
        this.notifyParticipantCredits(room, bet.participantKey, refunded);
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
      squadWins: new Array(room.teamCount).fill(0),
      batchHistory: [],
    };

    room.arenaEngine.reset(room.arenaMap, room.weather, room.arenaBrains, 'training');
    room.lastActivityAt = Date.now();
    this.broadcastRoomAndArenaInit(room);
  }

  public stopTrainingBatch(client: ClientSession): void {
    const room = this.rooms.get(client.roomCode);
    if (!room || !room.training.active) return;
    const denied = this.assertRoomControl(room, client, 'training_stop');
    if (denied) {
      this.send(client.ws, { type: 'error', message: denied });
      return;
    }
    this.completeTrainingBatch(room, true);
  }

  public setSimControls(
    client: ClientSession,
    payload: { simSpeed?: SimSpeed; showSensorsRoom?: boolean }
  ): void {
    const room = this.rooms.get(client.roomCode);
    if (!room) return;
    const denied = this.assertRoomControl(room, client, 'controls', payload.simSpeed);
    if (denied) {
      this.send(client.ws, { type: 'error', message: denied });
      return;
    }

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
    const denied = this.assertRoomControl(room, client, 'next_round');
    if (denied) {
      this.send(client.ws, { type: 'error', message: denied });
      return;
    }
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
    room.firstBloodSettled = false;
    room.sideBets.clear();
    if (room.matchMode === 'tournament' && room.tournament && !room.tournament.active) {
      room.tournament = buildTournamentBracket(room.teamCount);
    }
    room.arenaEngine.setMatchMode(room.matchMode);
    room.arenaEngine.setSquadProfiles(room.squadProfiles);
    room.arenaEngine.reset(room.arenaMap, room.weather, room.arenaBrains, room.arenaSubMode);
    room.liveOdds = this.recomputeRoomLiveOdds(room);

    this.persistRoomEvolution(room);
    room.lastActivityAt = Date.now();
    this.broadcastRoomAndArenaInit(room);
  }

  private handleMatchFinish(
    room: RoomState,
    winnerIndex: number,
    finishTimeMs: number,
    mvpName?: string
  ): void {
    const gameMode: GameMode = 'arena';
    room.phase = 'FINISHED';
    const winnerProfile = room.squadProfiles.find((p) => p.index === winnerIndex);
    const winnerName = winnerProfile?.name || SQUAD_ROSTER[winnerIndex]?.name || `Escuadrón #${winnerIndex + 1}`;
    const mapOrTrackKey: MapOrTrackKey = room.arenaMapKey;
    const seedUsed = room.arenaSeed;
    const genUsed = room.arenaGeneration;
    const matchId = `m_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

    const rolloverIn = room.rolloverPot;
    const settled = this.economyStore.settleMatchIdempotent({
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
      rolloverIn,
      bets: Array.from(room.bets.values()),
    });

    if (!settled) return;

    room.rolloverPot = settled.rolloverOut;
    room.lastFinish = settled.payload;
    room.bets.clear();
    room.lastActivityAt = Date.now();

    // Liquidar apuestas secundarias (MVP y clase de arma ganadora)
    this.settleEndOfMatchSideBets(room);

    // Actualizar torneo si está activo
    if (room.matchMode === 'tournament' && room.tournament) {
      room.tournament = advanceTournamentBracket(room.tournament, winnerIndex);
      if (room.tournament.championTeam >= 0) {
        for (const cid of room.clients) {
          const c = this.clients.get(cid);
          if (c && c.authenticated) {
            const prog = this.economyStore.recordProgressionEvent(c.isGuest, this.getAccountId(c), 'tournament_final');
            this.send(c.ws, { type: 'user:progression', progression: prog });
          }
        }
      }
    }

    for (const s of settled.payload.settlements) {
      if (s.status === 'won') {
        const accountId = s.isGuest ? s.participantKey?.replace(/^g:/, '') : s.uid;
        if (accountId) {
          const prog = this.economyStore.recordProgressionEvent(s.isGuest, accountId, 'bet_won');
          const c = this.clients.get(s.clientId);
          if (c) this.send(c.ws, { type: 'user:progression', progression: prog });
        }
      }
      if (s.participantKey) {
        this.notifyParticipantCredits(room, s.participantKey, s.newCredits);
      }
    }

    room.liveOdds = this.recomputeRoomLiveOdds(room);
    this.broadcastToRoom(room, { type: 'race:finished', payload: settled.payload });
    this.broadcastRoomState(room);
  }

  public getEconomyStore(): EconomyStore {
    return this.economyStore;
  }

  public getPublicSummary() {
    return {
      matches: this.economyStore.getPublicMatches(25),
      trackRecords: this.economyStore.getTrackRecords(),
      leaderboard: this.economyStore.getLeaderboard(15),
      activeRoomsCount: this.rooms.size,
    };
  }

  public getAuthenticatedEconomyData(uid: string) {
    return {
      profile: this.economyStore.getGoogleAccount(uid),
      bets: this.economyStore.getUserBets(uid, 30),
      leaderboard: this.economyStore.getLeaderboard(15),
      matches: this.economyStore.getPublicMatches(25),
      trackRecords: this.economyStore.getTrackRecords(),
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
        isHost: !room.isGlobal && room.hostClientId === c.clientId,
        credits: this.getClientCredits(c),
      });
    }

    const bets: RoomBetSummary[] = [];
    const carPools = new Array<number>(room.teamCount).fill(0);
    for (const b of room.bets.values()) {
      if (b.carIndex >= 0 && b.carIndex < room.teamCount) {
        carPools[b.carIndex] += b.amount;
      }
      bets.push({
        clientId: b.clientId,
        participantKey: b.participantKey,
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
      teamCount: room.teamCount,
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
      hostUid: room.hostUid,
      participants,
      bets,
      carPools,
      squadsMeta: applySquadProfiles(getSquadsMeta(room.teamCount), room.squadProfiles),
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
      matchMode: room.matchMode,
      objectives: room.arenaEngine.getObjectiveSnapshot() ?? undefined,
      tournament: room.tournament,
      liveOdds: room.liveOdds ?? this.recomputeRoomLiveOdds(room),
      sideBets: Array.from(room.sideBets.values()).map(({ guestSessionId: _g, ...rest }) => rest),
      squadProfiles: room.squadProfiles,
      duelConfig: room.duelConfig,
      lastDuelResult: room.lastDuelResult,
      generationVault: this.generationVault.listSummaries(),
      aiOverlaySubscribers: room.aiOverlaySubscribers.size,
    };
  }

  private broadcastRoomState(room: RoomState): void {
    const snapshot = this.buildRoomSnapshot(room);
    this.broadcastToRoom(room, { type: 'room:state', state: snapshot });
  }

  private sendArenaInit(room: RoomState, targetClient?: ClientSession): void {
    const payload = {
      type: 'arena:soldiers_init',
      soldiers: room.arenaEngine.getSoldierSnapshots(),
      projectiles: room.arenaEngine.getProjectileSnapshots(),
      smokeClouds: room.arenaEngine.getSmokeSnapshots(),
      drones: room.arenaEngine.getDroneSnapshots(),
      deployables: room.arenaEngine.getDeployableSnapshots(),
      doors: room.arenaEngine.getDoorSnapshots(),
      airstrikes: room.arenaEngine.getAirstrikeSnapshots(),
      fireZones: room.arenaEngine.getFireZoneSnapshots(),
      destroyedObstacleIds: room.arenaEngine.getDestroyedObstacleIds(),
      zoneRadius: Math.round(room.arenaEngine.zoneRadius),
    };
    if (targetClient) {
      this.send(targetClient.ws, payload);
    } else {
      this.broadcastToRoom(room, payload);
    }
  }

  private broadcastRoomAndArenaInit(room: RoomState): void {
    this.broadcastRoomState(room);
    this.sendArenaInit(room);
  }

  private broadcastToRoom(room: RoomState, message: unknown): void {
    const encoded = JSON.stringify(message);
    for (const cid of room.clients) {
      const c = this.clients.get(cid);
      if (c && c.ws.readyState === WebSocket.OPEN) {
        if (c.ws.bufferedAmount < 512 * 1024) {
          try {
            c.ws.send(encoded);
          } catch {
            // Socket cerrado durante envío
          }
        }
      }
    }
  }

  private send(ws: WebSocket, message: unknown): void {
    if (ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(JSON.stringify(message));
      } catch {
        // Socket cerrado durante envío
      }
    }
  }

  private recomputeRoomLiveOdds(room: RoomState): LiveOddsSnapshot {
    const pools = new Array<number>(room.teamCount).fill(0);
    for (const b of room.bets.values()) {
      if (b.carIndex >= 0 && b.carIndex < room.teamCount) pools[b.carIndex] += b.amount;
    }
    return computeLiveOdds({
      soldiers: room.arenaEngine.soldiers.map((s) => ({
        team: s.team,
        alive: s.alive,
        downed: s.downed,
        hp: s.hp,
        maxHp: s.maxHp,
        armor: s.armor,
        weaponId: s.weaponId,
      })),
      teamCount: room.teamCount,
      pools,
      objectives: room.arenaEngine.objectives,
      previous: room.liveOdds,
      phase: room.phase,
    });
  }

  public setMatchMode(client: ClientSession, mode: MatchMode): void {
    const room = this.rooms.get(client.roomCode);
    if (!room) return;
    const denied = this.assertRoomControl(room, client, 'config');
    if (denied) {
      this.send(client.ws, { type: 'error', message: denied });
      return;
    }
    if (room.phase !== 'LOBBY') {
      this.send(client.ws, { type: 'error', message: 'Solo puedes cambiar el modo en la sala de espera.' });
      return;
    }
    room.matchMode = mode;
    if (mode === 'demolition' && room.teamCount !== 2) {
      room.teamCount = 2;
      for (const [pKey, bet] of room.bets.entries()) {
        if (bet.carIndex >= 2) {
          const bettor = this.clients.get(bet.clientId) ?? this.findOtherConnectionForKey(room, '', pKey);
          const accId = bet.isGuest ? bet.guestSessionId : bet.uid;
          if (accId) {
            const credits = this.economyStore.adjustCredits(bet.isGuest, accId, bet.amount);
            this.notifyParticipantCredits(room, pKey, credits);
          } else if (bettor) {
            const credits = this.adjustClientCredits(bettor, bet.amount);
            this.notifyParticipantCredits(room, pKey, credits);
          }
          room.bets.delete(pKey);
        }
      }
      room.arenaBrains = fitBrainsToTeamCount(room.arenaBrains, 2, room.arenaSubMode === 'rookie');
      room.arenaMap = generateArenaMap(room.arenaMapKey, room.arenaSeed, 2);
      room.training.squadWins = new Array(2).fill(0);
    }
    room.tournament = mode === 'tournament' ? buildTournamentBracket(room.teamCount) : null;
    room.arenaEngine.setMatchMode(mode);
    room.arenaEngine.reset(room.arenaMap, room.weather, room.arenaBrains, room.arenaSubMode);
    room.liveOdds = this.recomputeRoomLiveOdds(room);
    room.lastActivityAt = Date.now();
    this.broadcastRoomAndArenaInit(room);
  }

  public placeSideBet(
    client: ClientSession,
    market: Exclude<BetMarketType, 'winner'>,
    selection: string,
    amount: number
  ): void {
    const room = this.rooms.get(client.roomCode);
    if (!room || !client.authenticated) {
      this.send(client.ws, { type: 'error', message: 'Inicia sesión para realizar apuestas secundarias.' });
      return;
    }
    const cleanAmount = Math.floor(amount);
    if (!Number.isFinite(cleanAmount) || cleanAmount < 10 || cleanAmount > 50000) {
      this.send(client.ws, { type: 'error', message: 'Monto inválido (mínimo 10 pts).' });
      return;
    }
    const oddsSnap = room.liveOdds ?? this.recomputeRoomLiveOdds(room);
    if (oddsSnap.locked || room.phase === 'FINISHED') {
      this.send(client.ws, { type: 'error', message: oddsSnap.lockReason || 'Mercado bloqueado.' });
      return;
    }
    if (market === 'first_blood' && !oddsSnap.firstBloodOpen) {
      this.send(client.ws, { type: 'error', message: 'Primera Baja ya se decidió en esta ronda.' });
      return;
    }

    let lockedOdds = 2.0;
    let selectionLabel = selection;
    if (market === 'first_blood') {
      const teamIdx = Number(selection);
      if (!Number.isInteger(teamIdx) || teamIdx < 0 || teamIdx >= room.teamCount) {
        this.send(client.ws, { type: 'error', message: 'Escuadrón inválido para Primera Baja.' });
        return;
      }
      lockedOdds = oddsSnap.teams.find((t) => t.team === teamIdx)?.odds ?? room.teamCount * 0.92;
      const custom = room.squadProfiles.find((p) => p.index === teamIdx);
      selectionLabel = custom?.name || SQUAD_ROSTER[teamIdx]?.name || `Escuadrón ${teamIdx + 1}`;
    } else if (market === 'mvp') {
      const solId = Number(selection);
      const sol = room.arenaEngine.soldiers.find((s) => s.id === solId);
      if (!sol) {
        this.send(client.ws, { type: 'error', message: 'Operador inválido para MVP.' });
        return;
      }
      lockedOdds = Math.max(2.2, Math.min(16, Math.round(room.arenaEngine.soldiers.length * 0.35 * 100) / 100));
      const sq = room.squadProfiles.find((p) => p.index === sol.team)?.name || SQUAD_ROSTER[sol.team]?.name || `Eq.${sol.team + 1}`;
      selectionLabel = `${sq.replace('Escuadrón ', '')} #${(sol.id % 5) + 1}`;
    } else if (market === 'winning_weapon_class') {
      if (!Object.prototype.hasOwnProperty.call(WEAPON_CLASS_SHORT_ES, selection)) {
        this.send(client.ws, { type: 'error', message: 'Clase de arma inválida.' });
        return;
      }
      lockedOdds = oddsSnap.weaponClassOdds[selection] ?? 3.5;
      selectionLabel = WEAPON_CLASS_SHORT_ES[selection as WeaponClass];
    }

    const currentCredits = this.getClientCredits(client);
    if (currentCredits < cleanAmount) {
      this.send(client.ws, { type: 'error', message: 'Saldo insuficiente para la apuesta secundaria.' });
      return;
    }

    const betId = `sb_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    const pKey = this.getParticipantKey(client);
    const newCredits = this.adjustClientCredits(client, -cleanAmount);
    room.sideBets.set(betId, {
      betId,
      clientId: client.clientId,
      participantKey: pKey,
      uid: client.uid,
      guestSessionId: client.guestSessionId,
      displayName: client.displayName,
      isGuest: client.isGuest,
      market,
      selection,
      selectionLabel,
      amount: cleanAmount,
      odds: lockedOdds,
      status: 'open',
      payout: 0,
    });
    const accId = this.getAccountId(client);
    const prog = this.economyStore.recordProgressionEvent(client.isGuest, accId, 'bet_placed');
    if (cleanAmount >= 500) {
      this.economyStore.recordProgressionEvent(client.isGuest, accId, 'high_roller_bet');
    }
    this.send(client.ws, { type: 'user:progression', progression: prog });
    this.notifyParticipantCredits(room, pKey, newCredits);
    this.broadcastRoomState(room);
  }

  private settleFirstBloodSideBets(room: RoomState, team: number): void {
    let changed = false;
    for (const sb of room.sideBets.values()) {
      if (sb.market !== 'first_blood' || sb.status !== 'open') continue;
      changed = true;
      const won = Number(sb.selection) === team;
      sb.status = won ? 'won' : 'lost';
      if (won) {
        sb.payout = Math.floor(sb.amount * sb.odds);
        const accId = sb.isGuest ? sb.guestSessionId : sb.uid;
        if (accId) {
          const credits = this.economyStore.adjustCredits(sb.isGuest, accId, sb.payout);
          this.notifyParticipantCredits(room, sb.participantKey, credits);
          const prog = this.economyStore.recordProgressionEvent(sb.isGuest, accId, 'side_bet_won');
          const c = this.clients.get(sb.clientId);
          if (c) this.send(c.ws, { type: 'user:progression', progression: prog });
        }
      }
    }
    if (changed) this.broadcastRoomState(room);
  }

  private settleEndOfMatchSideBets(room: RoomState): void {
    const mvp = [...room.arenaEngine.soldiers].sort((a, b) => b.fitness - a.fitness)[0];
    const mvpId = mvp ? mvp.id : -1;
    const mvpWeaponClass = mvp ? WEAPON_CATALOG[mvp.weaponId]?.weaponClass : undefined;
    for (const sb of room.sideBets.values()) {
      if (sb.status !== 'open') continue;
      let won = false;
      if (sb.market === 'mvp') won = Number(sb.selection) === mvpId;
      else if (sb.market === 'winning_weapon_class') won = sb.selection === mvpWeaponClass;
      else if (sb.market === 'first_blood') {
        won = room.arenaEngine.objectives?.firstBloodTeam === Number(sb.selection);
      }
      sb.status = won ? 'won' : 'lost';
      if (won) {
        sb.payout = Math.floor(sb.amount * sb.odds);
        const accId = sb.isGuest ? sb.guestSessionId : sb.uid;
        if (accId) {
          const credits = this.economyStore.adjustCredits(sb.isGuest, accId, sb.payout);
          this.notifyParticipantCredits(room, sb.participantKey, credits);
          const prog = this.economyStore.recordProgressionEvent(sb.isGuest, accId, 'side_bet_won');
          const c = this.clients.get(sb.clientId);
          if (c) this.send(c.ws, { type: 'user:progression', progression: prog });
        }
      }
    }
  }

  public setSquadProfile(client: ClientSession, raw: Partial<SquadCustomProfile>): void {
    const room = this.rooms.get(client.roomCode);
    if (!room) return;
    const denied = this.assertRoomControl(room, client, 'config');
    if (denied) {
      this.send(client.ws, { type: 'error', message: denied });
      return;
    }
    const idx = typeof raw.index === 'number' ? raw.index : 0;
    const clean = sanitizeSquadCustomProfile(raw, idx);
    const existingIdx = room.squadProfiles.findIndex((p) => p.index === clean.index);
    if (existingIdx >= 0) room.squadProfiles[existingIdx] = clean;
    else room.squadProfiles.push(clean);
    room.arenaEngine.setSquadProfiles(room.squadProfiles);
    if (room.phase === 'LOBBY') {
      room.arenaEngine.reset(room.arenaMap, room.weather, room.arenaBrains, room.arenaSubMode);
    }
    const prog = this.economyStore.recordProgressionEvent(client.isGuest, this.getAccountId(client), 'custom_squad_saved');
    this.send(client.ws, { type: 'user:progression', progression: prog });
    this.broadcastRoomAndArenaInit(room);
  }

  public resetSquadProfiles(client: ClientSession): void {
    const room = this.rooms.get(client.roomCode);
    if (!room) return;
    const denied = this.assertRoomControl(room, client, 'config');
    if (denied) {
      this.send(client.ws, { type: 'error', message: denied });
      return;
    }
    room.squadProfiles = [];
    room.arenaEngine.setSquadProfiles([]);
    if (room.phase === 'LOBBY') {
      room.arenaEngine.reset(room.arenaMap, room.weather, room.arenaBrains, room.arenaSubMode);
    }
    this.broadcastRoomAndArenaInit(room);
  }

  public saveGenerationSnapshot(client: ClientSession, label?: string): void {
    const room = this.rooms.get(client.roomCode);
    if (!room || !client.authenticated) return;
    this.generationVault.recordSnapshot({
      customLabel: label,
      generation: room.arenaGeneration,
      bestFitness: room.arenaBestFitnessRecord,
      avgFitness: room.arenaRollingAvg,
      mutationRatePct: room.arenaMutationRate,
      brains: room.arenaBrains,
      source: 'manual',
    });
    this.broadcastRoomState(room);
  }

  public startGenerationDuel(client: ClientSession, snapshotAId: string, snapshotBId: string): void {
    const room = this.rooms.get(client.roomCode);
    if (!room) return;
    const denied = this.assertRoomControl(room, client, 'config');
    if (denied) {
      this.send(client.ws, { type: 'error', message: denied });
      return;
    }
    if (room.phase === 'RACING') {
      this.send(client.ws, { type: 'error', message: 'Espera a que termine la ronda actual.' });
      return;
    }
    const duel = this.generationVault.getDuelBrains(snapshotAId, snapshotBId);
    if (!duel) {
      this.send(client.ws, { type: 'error', message: 'Instantáneas de generación no encontradas.' });
      return;
    }
    const brains = duel.brains;
    room.duelConfig = {
      active: true,
      snapshotAId,
      snapshotALabel: duel.labelA,
      snapshotBId,
      snapshotBLabel: duel.labelB,
    };
    room.preDuelTeamCount = room.teamCount;
    room.lastDuelResult = null;
    room.teamCount = 2;
    room.arenaMap = generateArenaMap(room.arenaMapKey, room.arenaSeed, 2);
    room.phase = 'RACING';
    room.tickCounter = 0;
    room.arenaEngine.setMatchMode('elimination');
    room.arenaEngine.reset(room.arenaMap, room.weather, brains, 'training');
    const prog = this.economyStore.recordProgressionEvent(client.isGuest, this.getAccountId(client), 'duel_started');
    this.send(client.ws, { type: 'user:progression', progression: prog });
    this.broadcastRoomAndArenaInit(room);
  }

  public stopGenerationDuel(client: ClientSession): void {
    const room = this.rooms.get(client.roomCode);
    if (!room || !room.duelConfig?.active) return;
    room.duelConfig = null;
    if (room.preDuelTeamCount !== null && room.preDuelTeamCount !== room.teamCount) {
      room.teamCount = room.preDuelTeamCount;
      room.arenaMap = generateArenaMap(room.arenaMapKey, room.arenaSeed, room.teamCount);
    }
    room.preDuelTeamCount = null;
    room.phase = 'LOBBY';
    room.arenaEngine.setMatchMode(room.matchMode);
    room.arenaEngine.reset(room.arenaMap, room.weather, room.arenaBrains, room.arenaSubMode);
    this.broadcastRoomAndArenaInit(room);
  }

  private finishGenerationDuel(room: RoomState, winnerTeam: number, durationMs: number): void {
    const cfg = room.duelConfig;
    if (!cfg) return;
    const statsFor = (team: number, label: string) => {
      const teamSols = room.arenaEngine.soldiers.filter((s) => s.team === team);
      const kills = teamSols.reduce((a, s) => a + s.kills, 0);
      const damage = Math.round(teamSols.reduce((a, s) => a + s.damageDealt, 0));
      const survivors = teamSols.filter((s) => s.alive && !s.downed).length;
      const fitnessAvg = Math.round(teamSols.reduce((a, s) => a + s.fitness, 0) / Math.max(1, teamSols.length));
      return { team, label, kills, damage, survivors, fitnessAvg };
    };
    const result: DuelResultPayload = {
      snapshotAId: cfg.snapshotAId,
      snapshotALabel: cfg.snapshotALabel,
      snapshotBId: cfg.snapshotBId,
      snapshotBLabel: cfg.snapshotBLabel,
      winnerSide: winnerTeam === 0 ? 'A' : winnerTeam === 1 ? 'B' : 'draw',
      durationMs,
      statsA: statsFor(0, cfg.snapshotALabel),
      statsB: statsFor(1, cfg.snapshotBLabel),
      finishedAt: new Date().toISOString(),
    };
    room.lastDuelResult = result;
    room.duelConfig = null;
    if (room.preDuelTeamCount !== null && room.preDuelTeamCount !== room.teamCount) {
      room.teamCount = room.preDuelTeamCount;
      room.arenaMap = generateArenaMap(room.arenaMapKey, room.arenaSeed, room.teamCount);
    }
    room.preDuelTeamCount = null;
    room.phase = 'LOBBY';
    // Restaurar los cerebros principales sin sobrescribir la evolución
    room.arenaEngine.setMatchMode(room.matchMode);
    room.arenaEngine.reset(room.arenaMap, room.weather, room.arenaBrains, room.arenaSubMode);
    for (const cid of room.clients) {
      const c = this.clients.get(cid);
      if (c && c.authenticated) {
        const prog = this.economyStore.recordProgressionEvent(c.isGuest, this.getAccountId(c), 'duel_completed');
        this.send(c.ws, { type: 'user:progression', progression: prog });
      }
    }
    this.broadcastToRoom(room, { type: 'arena:duel_completed', result });
    this.broadcastRoomAndArenaInit(room);
  }

  public setAiOverlaySubscription(client: ClientSession, enabled: boolean): void {
    const room = this.rooms.get(client.roomCode);
    if (!room) return;
    if (enabled) {
      room.aiOverlaySubscribers.add(client.clientId);
      const overlay = room.arenaEngine.getAiTelemetryOverlay();
      this.send(client.ws, { type: 'arena:ai_overlay', overlay });
    } else {
      room.aiOverlaySubscribers.delete(client.clientId);
    }
  }

  public sendProgression(client: ClientSession): void {
    if (!client.authenticated) return;
    const progression = this.economyStore.getProgression(client.isGuest, this.getAccountId(client));
    this.send(client.ws, { type: 'user:progression', progression });
  }

  public claimMission(client: ClientSession, missionId: MissionId): void {
    if (!client.authenticated) return;
    const res = this.economyStore.claimMission(client.isGuest, this.getAccountId(client), missionId);
    if (!res.ok) {
      this.send(client.ws, { type: 'error', message: res.error });
      return;
    }
    this.send(client.ws, { type: 'user:credits', credits: res.credits });
    this.send(client.ws, { type: 'user:progression', progression: res.progression });
    const room = this.rooms.get(client.roomCode);
    if (room) this.broadcastRoomState(room);
  }

  public claimAchievement(client: ClientSession, achievementId: AchievementId): void {
    if (!client.authenticated) return;
    const res = this.economyStore.claimAchievement(client.isGuest, this.getAccountId(client), achievementId);
    if (!res.ok) {
      this.send(client.ws, { type: 'error', message: res.error });
      return;
    }
    this.send(client.ws, { type: 'user:credits', credits: res.credits });
    this.send(client.ws, { type: 'user:progression', progression: res.progression });
    const room = this.rooms.get(client.roomCode);
    if (room) this.broadcastRoomState(room);
  }

  public getGenerationVault(): GenerationVaultStore {
    return this.generationVault;
  }
}
