import { generateArenaMap } from '../../server/arenaMaps.ts';
import { ArenaBrain, evolveArenaSquads, fitBrainsToTeamCount } from '../../server/arenaNeural.ts';
import { ArenaPhysicsEngine } from '../../server/arenaPhysics.ts';
import {
  advanceTournamentBracket,
  buildTournamentBracket,
  computeLiveOdds,
} from '../../server/matchObjectives.ts';
import {
  AiTelemetryOverlay,
  applySquadProfiles,
  ArenaEventSnapshot,
  ArenaMapKey,
  ArenaSubMode,
  AirstrikeSnapshot,
  clampTeamCount,
  DEFAULT_TEAM_COUNT,
  DeployableSnapshot,
  DoorSnapshot,
  DroneSnapshot,
  FireZoneSnapshot,
  FitnessHistoryPoint,
  getSquadsMeta,
  MatchMode,
  MatchObjectiveState,
  ProjectileSnapshot,
  RaceFinishPayload,
  RoomBetSummary,
  RoomPhase,
  RoomSnapshot,
  sanitizeSquadCustomProfile,
  SQUAD_ROSTER,
  SimSpeed,
  SmokeCloudSnapshot,
  SoldierSnapshot,
  SquadCustomProfile,
  TournamentBracket,
  WeatherMode,
} from '../../shared/types.ts';

const OFFLINE_STORAGE_KEY = 'evorace_offline_v1';
const OFFLINE_CLIENT_ID = 'offline-local';
const OFFLINE_PARTICIPANT_KEY = 'offline:local';
const DEFAULT_OFFLINE_CREDITS = 1000;

interface OfflinePersistedState {
  credits: number;
  generation: number;
  mutationRate: number;
  bestFitness: number;
  rollingAvg: number;
  mapKey: ArenaMapKey;
  teamCount: number;
  weather: WeatherMode;
  arenaSubMode: ArenaSubMode;
  matchMode?: MatchMode;
  squadProfiles?: SquadCustomProfile[];
  history: FitnessHistoryPoint[];
}

export interface OfflineFramePayload {
  soldiers: SoldierSnapshot[];
  projectiles: ProjectileSnapshot[];
  smokeClouds: SmokeCloudSnapshot[];
  drones: DroneSnapshot[];
  deployables: DeployableSnapshot[];
  doors: DoorSnapshot[];
  airstrikes: AirstrikeSnapshot[];
  fireZones: FireZoneSnapshot[];
  destroyedObstacleIds: number[];
  events: ArenaEventSnapshot[];
  zoneRadius: number;
  objectives?: MatchObjectiveState | null;
}

export interface OfflineCallbacks {
  onRoomState: (state: RoomSnapshot) => void;
  onArenaInit: (frame: OfflineFramePayload) => void;
  onArenaFrame: (frame: OfflineFramePayload) => void;
  onCredits: (credits: number) => void;
  onFinish: (payload: RaceFinishPayload) => void;
  onAiOverlay?: (overlay: AiTelemetryOverlay) => void;
  onToast?: (msg: string) => void;
}

function loadOfflineState(): OfflinePersistedState {
  const fallback: OfflinePersistedState = {
    credits: DEFAULT_OFFLINE_CREDITS,
    generation: 1,
    mutationRate: 0.14,
    bestFitness: 0,
    rollingAvg: 0,
    mapKey: 'bunker',
    teamCount: DEFAULT_TEAM_COUNT,
    weather: 'dry',
    arenaSubMode: 'rookie',
    history: [],
  };
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(OFFLINE_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<OfflinePersistedState>;
    return {
      credits: typeof parsed.credits === 'number' && Number.isFinite(parsed.credits) ? Math.max(0, Math.round(parsed.credits)) : fallback.credits,
      generation: typeof parsed.generation === 'number' && parsed.generation >= 1 ? Math.round(parsed.generation) : fallback.generation,
      mutationRate: typeof parsed.mutationRate === 'number' ? Math.max(0.06, Math.min(0.24, parsed.mutationRate)) : fallback.mutationRate,
      bestFitness: typeof parsed.bestFitness === 'number' ? parsed.bestFitness : 0,
      rollingAvg: typeof parsed.rollingAvg === 'number' ? parsed.rollingAvg : 0,
      mapKey: parsed.mapKey ?? fallback.mapKey,
      teamCount: clampTeamCount(parsed.teamCount, fallback.teamCount),
      weather: parsed.weather ?? fallback.weather,
      arenaSubMode: parsed.arenaSubMode ?? fallback.arenaSubMode,
      matchMode: parsed.matchMode ?? 'elimination',
      squadProfiles: Array.isArray(parsed.squadProfiles) ? parsed.squadProfiles : [],
      history: Array.isArray(parsed.history) ? parsed.history.slice(-120) : [],
    };
  } catch {
    return fallback;
  }
}

function saveOfflineState(st: OfflinePersistedState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(OFFLINE_STORAGE_KEY, JSON.stringify(st));
  } catch {
    // Ignore storage quota errors
  }
}

export class OfflineArenaController {
  private engine: ArenaPhysicsEngine;
  private persisted: OfflinePersistedState;
  private brains: ArenaBrain[] | undefined = undefined;
  private phase: RoomPhase = 'LOBBY';
  private simSpeed: SimSpeed = 1;
  private showSensorsRoom = false;
  private arenaSeed = 4201;
  private bet: RoomBetSummary | null = null;
  private lastFinish: RaceFinishPayload | null = null;
  private tickHandle: number | null = null;
  private tickCount = 0;
  private autoResetAt = 0;
  private tournament: TournamentBracket | null = null;
  private aiOverlayEnabled = false;
  private readonly callbacks: OfflineCallbacks;

  constructor(callbacks: OfflineCallbacks) {
    this.callbacks = callbacks;
    this.persisted = loadOfflineState();
    const map = generateArenaMap(this.persisted.mapKey, this.arenaSeed, this.persisted.teamCount);
    this.engine = new ArenaPhysicsEngine(map, this.persisted.weather, undefined, this.persisted.arenaSubMode);
    this.engine.setMatchMode(this.persisted.matchMode ?? 'elimination');
    this.engine.setSquadProfiles(this.persisted.squadProfiles ?? []);
    this.engine.reset(map, this.persisted.weather, undefined, this.persisted.arenaSubMode);
    if (this.persisted.matchMode === 'tournament') {
      this.tournament = buildTournamentBracket(this.persisted.teamCount);
    }
    this.brains = this.engine.soldiers.map((s) => s.brain);
  }

  public startLoop(): void {
    this.callbacks.onCredits(this.persisted.credits);
    this.emitRoomState();
    this.emitInit();
    if (this.tickHandle !== null) return;
    this.tickHandle = window.setInterval(() => this.tick(), 1000 / 60);
  }

  public stop(): void {
    if (this.tickHandle !== null) {
      window.clearInterval(this.tickHandle);
      this.tickHandle = null;
    }
  }

  public handleCommand(raw: unknown): boolean {
    if (!raw || typeof raw !== 'object') return false;
    const msg = raw as Record<string, unknown>;
    const type = String(msg.type || '');

    switch (type) {
      case 'race:start':
        if (this.phase === 'LOBBY') {
          this.phase = 'RACING';
          this.lastFinish = null;
          this.emitRoomState();
        }
        return true;

      case 'race:next_round':
        this.resetRound();
        return true;

      case 'race:controls':
        if (msg.simSpeed === 1 || msg.simSpeed === 2 || msg.simSpeed === 4) {
          this.simSpeed = msg.simSpeed;
        }
        if (typeof msg.showSensors === 'boolean') {
          this.showSensorsRoom = msg.showSensors;
        }
        this.emitRoomState();
        return true;

      case 'room:config': {
        let rebuild = false;
        if (typeof msg.arenaMapKey === 'string' && msg.arenaMapKey !== this.persisted.mapKey) {
          this.persisted.mapKey = msg.arenaMapKey as ArenaMapKey;
          rebuild = true;
        }
        if (msg.teamCount !== undefined) {
          const nextTeams = clampTeamCount(msg.teamCount, this.persisted.teamCount);
          if (nextTeams !== this.persisted.teamCount) {
            this.persisted.teamCount = nextTeams;
            if (this.phase === 'LOBBY' && this.bet && this.bet.carIndex >= nextTeams) {
              this.persisted.credits += this.bet.amount;
              this.bet = null;
              this.callbacks.onCredits(this.persisted.credits);
            }
            rebuild = true;
          }
        }
        if (typeof msg.weather === 'string' && msg.weather !== this.persisted.weather) {
          this.persisted.weather = msg.weather as WeatherMode;
          this.engine.weather = this.persisted.weather;
        }
        if (typeof msg.arenaSubMode === 'string' && msg.arenaSubMode !== this.persisted.arenaSubMode) {
          this.persisted.arenaSubMode = msg.arenaSubMode as ArenaSubMode;
          rebuild = true;
        }
        if (msg.newSeed === true) {
          rebuild = true;
        }
        saveOfflineState(this.persisted);
        if (rebuild) {
          this.resetRound(this.phase === 'LOBBY');
        } else {
          this.emitRoomState();
        }
        return true;
      }

      case 'bet:place': {
        if (this.phase !== 'LOBBY') {
          this.callbacks.onToast?.('Las apuestas solo están abiertas en el lobby offline.');
          return true;
        }
        const carIndex = Number(msg.carIndex);
        const amount = Math.round(Number(msg.amount));
        if (!(carIndex >= 0 && carIndex < this.persisted.teamCount) || !Number.isFinite(amount) || amount <= 0) return true;
        if (this.bet) {
          this.persisted.credits += this.bet.amount;
        }
        const clamped = Math.min(this.persisted.credits, amount);
        if (clamped <= 0) {
          this.callbacks.onToast?.('Sin créditos offline suficientes. Usa el bono diario local.');
          return true;
        }
        this.persisted.credits -= clamped;
        this.bet = {
          clientId: OFFLINE_CLIENT_ID,
          participantKey: OFFLINE_PARTICIPANT_KEY,
          uid: null,
          displayName: 'Modo Offline',
          isGuest: true,
          carIndex,
          amount: clamped,
        };
        saveOfflineState(this.persisted);
        this.callbacks.onCredits(this.persisted.credits);
        this.emitRoomState();
        return true;
      }

      case 'bet:cancel':
        if (this.phase === 'LOBBY' && this.bet) {
          this.persisted.credits += this.bet.amount;
          this.bet = null;
          saveOfflineState(this.persisted);
          this.callbacks.onCredits(this.persisted.credits);
          this.emitRoomState();
        }
        return true;

      case 'user:claim_bonus':
        if (this.persisted.credits < 200) {
          this.persisted.credits = DEFAULT_OFFLINE_CREDITS;
          saveOfflineState(this.persisted);
          this.callbacks.onCredits(this.persisted.credits);
          this.callbacks.onToast?.('Créditos offline recargados a 1000 CR.');
          this.emitRoomState();
        } else {
          this.callbacks.onToast?.('Recarga offline disponible al bajar de 200 CR.');
        }
        return true;

      case 'evo:reset':
        this.persisted.generation = 1;
        this.persisted.mutationRate = 0.14;
        this.persisted.bestFitness = 0;
        this.persisted.rollingAvg = 0;
        this.persisted.history = [];
        this.brains = undefined;
        saveOfflineState(this.persisted);
        this.resetRound(false);
        return true;

      case 'mode:set': {
        const m = msg.matchMode;
        if (m === 'elimination' || m === 'domination' || m === 'demolition' || m === 'tournament') {
          this.persisted.matchMode = m;
          if (m === 'demolition' && this.persisted.teamCount !== 2) {
            this.persisted.teamCount = 2;
          }
          this.tournament = m === 'tournament' ? buildTournamentBracket(this.persisted.teamCount) : null;
          saveOfflineState(this.persisted);
          this.resetRound(true);
        }
        return true;
      }

      case 'squad:update': {
        if (msg.profile && typeof msg.profile === 'object') {
          const raw = msg.profile as Partial<SquadCustomProfile>;
          const clean = sanitizeSquadCustomProfile(raw, typeof raw.index === 'number' ? raw.index : 0);
          const list = [...(this.persisted.squadProfiles ?? [])];
          const existingIdx = list.findIndex((p) => p.index === clean.index);
          if (existingIdx >= 0) list[existingIdx] = clean;
          else list.push(clean);
          this.persisted.squadProfiles = list;
          this.engine.setSquadProfiles(list);
          saveOfflineState(this.persisted);
          this.resetRound(this.phase === 'LOBBY');
        }
        return true;
      }

      case 'squad:reset': {
        this.persisted.squadProfiles = [];
        this.engine.setSquadProfiles([]);
        saveOfflineState(this.persisted);
        this.resetRound(this.phase === 'LOBBY');
        return true;
      }

      case 'ai:overlay': {
        this.aiOverlayEnabled = msg.enabled === true;
        if (this.aiOverlayEnabled) {
          this.callbacks.onAiOverlay?.(this.engine.getAiTelemetryOverlay());
        }
        return true;
      }

      default:
        return true;
    }
  }

  private tick(): void {
    this.tickCount += 1;
    if (this.phase === 'FINISHED') {
      if (this.autoResetAt > 0 && Date.now() >= this.autoResetAt) {
        this.autoResetAt = 0;
        this.resetRound(true);
      }
      return;
    }
    if (this.phase !== 'RACING') return;

    const steps = this.simSpeed;
    for (let i = 0; i < steps; i++) {
      const res = this.engine.step();
      if (res.winnerTeam !== null) {
        this.handleRoundFinished(res.winnerTeam, res.finishTimeMs, res.mvpName);
        break;
      }
    }

    if (this.tickCount % 2 === 0) {
      this.callbacks.onArenaFrame(this.buildFrame(this.engine.drainEvents()));
    }
    if (this.tickCount % 8 === 0 && this.aiOverlayEnabled) {
      this.callbacks.onAiOverlay?.(this.engine.getAiTelemetryOverlay());
    }
    if (this.tickCount % 20 === 0) {
      this.emitRoomState();
    }
  }

  private handleRoundFinished(winnerTeam: number, finishTimeMs: number, mvpName: string): void {
    this.phase = 'FINISHED';
    this.callbacks.onArenaFrame(this.buildFrame(this.engine.drainEvents()));

    const evo = evolveArenaSquads(
      this.engine.soldiers,
      this.persisted.bestFitness,
      this.persisted.mutationRate,
      this.persisted.rollingAvg
    );
    this.brains = evo.nextBrains;
    const prevBest = this.persisted.bestFitness;
    this.persisted.generation += 1;
    this.persisted.mutationRate = evo.nextMutationRate;
    this.persisted.bestFitness = Math.max(this.persisted.bestFitness, evo.bestFitness);
    this.persisted.rollingAvg = evo.nextRollingAvg;
    const avgFitness =
      this.engine.soldiers.length > 0
        ? this.engine.soldiers.reduce((acc, s) => acc + s.fitness, 0) / this.engine.soldiers.length
        : 0;
    this.persisted.history.push({
      generation: this.persisted.generation,
      avgFitness: Math.round(avgFitness),
      bestFitness: Math.round(evo.bestFitness),
      mutationRate: Math.round(evo.nextMutationRate * 100) / 100,
    });
    if (this.persisted.history.length > 120) {
      this.persisted.history.splice(0, this.persisted.history.length - 120);
    }

    const settlements: RaceFinishPayload['settlements'] = [];
    let totalPool = 0;
    if (this.bet) {
      totalPool = this.bet.amount;
      const won = this.bet.carIndex === winnerTeam;
      const payout = won ? Math.round(this.bet.amount * 2.5) : 0;
      if (won) {
        this.persisted.credits += payout;
      }
      settlements.push({
        clientId: OFFLINE_CLIENT_ID,
        participantKey: OFFLINE_PARTICIPANT_KEY,
        uid: null,
        displayName: 'Modo Offline',
        isGuest: true,
        carIndex: this.bet.carIndex,
        amount: this.bet.amount,
        payout,
        status: won ? 'won' : 'lost',
        newCredits: this.persisted.credits,
      });
      this.bet = null;
    }

    saveOfflineState(this.persisted);
    this.callbacks.onCredits(this.persisted.credits);

    const winnerMeta = SQUAD_ROSTER[winnerTeam] ?? SQUAD_ROSTER[0];
    const finishPayload: RaceFinishPayload = {
      matchId: `offline-${Date.now()}`,
      roomCode: 'OFFLINE',
      gameMode: 'arena',
      trackKey: this.persisted.mapKey,
      trackSeed: this.arenaSeed,
      weather: this.persisted.weather,
      winnerCarIndex: winnerTeam,
      winnerCarName: winnerMeta.name,
      mvpName,
      generationReached: this.persisted.generation,
      finishTimeMs: Math.round(finishTimeMs),
      totalPool,
      jackpotRolloverIn: 0,
      jackpotRolloverOut: 0,
      isNewRecord: evo.bestFitness > prevBest + 25,
      settlements,
    };
    this.lastFinish = finishPayload;
    if (this.persisted.matchMode === 'tournament' && this.tournament) {
      this.tournament = advanceTournamentBracket(this.tournament, winnerTeam);
    }
    this.autoResetAt = Date.now() + 8500;
    this.callbacks.onFinish(finishPayload);
    this.emitRoomState();
  }

  private resetRound(keepLobby = false): void {
    this.arenaSeed = 1000 + Math.floor(Math.random() * 8999);
    const map = generateArenaMap(this.persisted.mapKey, this.arenaSeed, this.persisted.teamCount);
    const nextBrains = this.brains
      ? fitBrainsToTeamCount(
          this.brains,
          this.persisted.teamCount,
          this.persisted.arenaSubMode === 'rookie'
        )
      : undefined;
    this.engine.setMatchMode(this.persisted.matchMode ?? 'elimination');
    this.engine.setSquadProfiles(this.persisted.squadProfiles ?? []);
    this.engine.reset(map, this.persisted.weather, nextBrains, this.persisted.arenaSubMode);
    if (this.persisted.matchMode === 'tournament' && this.tournament && !this.tournament.active) {
      this.tournament = buildTournamentBracket(this.persisted.teamCount);
    }
    this.brains = this.engine.soldiers.map((s) => s.brain);
    this.phase = keepLobby ? 'LOBBY' : 'RACING';
    this.lastFinish = null;
    this.autoResetAt = 0;
    this.emitRoomState();
    this.emitInit();
  }

  private buildFrame(events: ArenaEventSnapshot[]): OfflineFramePayload {
    return {
      soldiers: this.engine.getSoldierSnapshots(),
      projectiles: this.engine.getProjectileSnapshots(),
      smokeClouds: this.engine.getSmokeSnapshots(),
      drones: this.engine.getDroneSnapshots(),
      deployables: this.engine.getDeployableSnapshots(),
      doors: this.engine.getDoorSnapshots(),
      airstrikes: this.engine.getAirstrikeSnapshots(),
      fireZones: this.engine.getFireZoneSnapshots(),
      destroyedObstacleIds: this.engine.getDestroyedObstacleIds(),
      events,
      zoneRadius: Math.round(this.engine.zoneRadius),
      objectives: this.engine.getObjectiveSnapshot(),
    };
  }

  private emitInit(): void {
    this.callbacks.onArenaInit(this.buildFrame([]));
  }

  private emitRoomState(): void {
    const teamCount = clampTeamCount(this.persisted.teamCount);
    const carPools: number[] = new Array(teamCount).fill(0);
    if (this.bet && this.bet.carIndex >= 0 && this.bet.carIndex < teamCount) {
      carPools[this.bet.carIndex] += this.bet.amount;
    }
    const snapshot: RoomSnapshot = {
      roomCode: 'OFFLINE',
      isGlobal: false,
      gameMode: 'arena',
      arenaSubMode: this.persisted.arenaSubMode,
      phase: this.phase,
      arenaMapKey: this.persisted.mapKey,
      arenaSeed: this.arenaSeed,
      teamCount,
      weather: this.persisted.weather,
      simSpeed: this.simSpeed,
      showSensorsRoom: this.showSensorsRoom,
      arenaGeneration: this.persisted.generation,
      arenaMutationRate: this.persisted.mutationRate,
      arenaBestFitnessRecord: Math.round(this.persisted.bestFitness),
      elapsedMs: Math.round(this.engine.elapsedTime * 1000),
      zoneRadius: Math.round(this.engine.zoneRadius),
      rolloverPot: 0,
      autoResetAt: this.autoResetAt,
      hostClientId: OFFLINE_CLIENT_ID,
      participants: [
        {
          clientId: OFFLINE_CLIENT_ID,
          uid: null,
          displayName: 'Modo Offline',
          isGuest: true,
          isHost: true,
          credits: this.persisted.credits,
        },
      ],
      bets: this.bet ? [this.bet] : [],
      carPools,
      squadsMeta: applySquadProfiles(getSquadsMeta(teamCount), this.persisted.squadProfiles),
      arenaMap: this.engine.map,
      lastFinish: this.lastFinish,
      arenaFitnessHistory: this.persisted.history,
      trainingBatch: {
        active: false,
        targetRounds: 0,
        completedRounds: 0,
        startGeneration: this.persisted.generation,
      },
      lastTrainingReport: null,
      matchMode: this.persisted.matchMode ?? 'elimination',
      objectives: this.engine.getObjectiveSnapshot() ?? undefined,
      tournament: this.tournament,
      liveOdds: computeLiveOdds({
        soldiers: this.engine.soldiers.map((s) => ({
          team: s.team,
          alive: s.alive,
          downed: s.downed,
          hp: s.hp,
          maxHp: s.maxHp,
          armor: s.armor,
          weaponId: s.weaponId,
        })),
        teamCount,
        pools: carPools,
        objectives: this.engine.objectives,
        phase: this.phase,
      }),
      squadProfiles: this.persisted.squadProfiles ?? [],
    };
    this.callbacks.onRoomState(snapshot);
  }
}
