export type GameMode = 'arena';
export type ArenaSubMode = 'rookie' | 'training';
export type ArenaMapKey = 'bunker' | 'ruins' | 'compound' | 'nexus' | 'arena_proc';
export type MapOrTrackKey = ArenaMapKey | string;
export type WeatherMode = 'dry' | 'wet';
export type RoomPhase = 'LOBBY' | 'RACING' | 'FINISHED';
export type SimSpeed = 1 | 2 | 4 | 25 | 50 | 100;
export type SoldierRole = 'assault' | 'sniper' | 'medic' | 'cqb';
export type GraphicsQualityTier = 'low' | 'medium' | 'high';
export type GraphicsQualitySetting = 'auto' | GraphicsQualityTier;

export interface Vec2 {
  x: number;
  y: number;
}

export interface ArenaObstacle {
  id: number;
  x: number;
  y: number;
  w: number;
  h: number;
  kind: 'wall' | 'cover' | 'pillar' | 'barrel' | 'crate';
  hp: number;
  maxHp: number;
  destroyed: boolean;
  material?: 'concrete' | 'stone' | 'metal' | 'cyber' | 'sandbag';
  elevation?: number;
}

export interface ElevationZone {
  id: number;
  x: number;
  y: number;
  w: number;
  h: number;
  elevation: number; // world units height (e.g. 24..44)
  rampSides: ('n' | 's' | 'e' | 'w')[];
  kind: 'platform' | 'bunker_roof' | 'catwalk' | 'ruin_ledge' | 'core_dais';
  label?: string;
}

export interface MapProp {
  id: number;
  x: number;
  y: number;
  w: number;
  h: number;
  z?: number;
  kind: 'antenna' | 'vent' | 'rubble' | 'foliage' | 'conduit' | 'banner' | 'lamp';
}

export interface ArenaMapData {
  key: ArenaMapKey;
  name: string;
  seed: number;
  width: number;
  height: number;
  obstacles: ArenaObstacle[];
  elevationZones?: ElevationZone[];
  props?: MapProp[];
  teamSpawns: Vec2[][];
}

export interface SquadMeta {
  index: number;
  code: string;
  name: string;
  color: string;
  accent: string;
  shape: 'diamond' | 'triangle' | 'hexagon';
}

export type GrenadeKind = 'frag' | 'emp' | 'smoke';
export type DroneKind = 'recon' | 'hunter';
export type StreakKind = 'recon_drone' | 'hunter_drone' | 'airstrike';

export interface SmokeCloudSnapshot {
  id: number;
  x: number;
  y: number;
  radius: number;
  ttl: number;
  team: number;
}

export interface DroneSnapshot {
  id: number;
  ownerId: number;
  team: number;
  kind: DroneKind;
  x: number;
  y: number;
  z: number;
  angle: number;
  hp: number;
  maxHp: number;
  stunned: boolean;
  firing: boolean;
}

export interface AirstrikeSnapshot {
  id: number;
  ownerId: number;
  team: number;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  radius: number;
  phase: 'warning' | 'striking';
  progress: number;
}

export type SoldierAIState =
  | 'advance'
  | 'flank'
  | 'take_cover'
  | 'retreat'
  | 'heal_ally'
  | 'reload_cover'
  | 'evade_hazard'
  | 'engage'
  | 'hold_angle';

export interface SoldierSnapshot {
  id: number;
  team: number; // 0 | 1 | 2
  role: SoldierRole;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  angle: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  firing: boolean;
  meleeing: boolean;
  healing: boolean;
  inCover: boolean;
  aiming: boolean;
  crouching: boolean;
  jumping: boolean;
  reloading: boolean;
  throwing: boolean;
  stunned: boolean;
  ammo: number;
  maxAmmo: number;
  grenadesLeft: number;
  kills: number;
  streak: number;
  damageDealt: number;
  fitness: number;
  rays: [number, number, number, number];
  aiState?: SoldierAIState;
  aiPath?: Vec2[];
}

export interface ProjectileSnapshot {
  id: number;
  team: number;
  kind: 'bullet' | 'sniper' | 'grenade' | 'drone';
  grenadeType?: GrenadeKind;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  fuse?: number;
}

export type ArenaWeaponKind =
  | 'rifle'
  | 'sniper'
  | 'smg'
  | 'grenade'
  | 'frag'
  | 'emp'
  | 'smoke'
  | 'melee'
  | 'zone'
  | 'drone'
  | 'airstrike'
  | 'barrel';
export type ArenaEventKind =
  | 'kill'
  | 'grenade'
  | 'explosion'
  | 'heal'
  | 'melee'
  | 'hit'
  | 'destroy'
  | 'reload'
  | 'emp'
  | 'smoke'
  | 'streak_drone'
  | 'streak_airstrike';

export interface ArenaEventSnapshot {
  seq: number;
  timeMs: number;
  kind: ArenaEventKind;
  x: number;
  y: number;
  team: number;
  radius: number;
  actorId: number; // 0..14 or -1 for zone
  targetId: number; // 0..14 or -1
  weapon?: ArenaWeaponKind;
}

export interface RoomParticipant {
  clientId: string;
  uid: string | null;
  displayName: string;
  photoURL?: string;
  isGuest: boolean;
  isHost: boolean;
  credits: number;
}

export interface RoomBetSummary {
  clientId: string;
  participantKey?: string;
  uid: string | null;
  displayName: string;
  isGuest: boolean;
  carIndex: number; // 0..2 in arena
  amount: number;
}

export interface RaceFinishPayload {
  matchId: string;
  roomCode: string;
  gameMode: GameMode;
  trackKey: MapOrTrackKey;
  trackSeed: number;
  weather: WeatherMode;
  winnerCarIndex: number; // car index (0..9) or squad index (0..2)
  winnerCarName: string;
  mvpName?: string;
  generationReached: number;
  finishTimeMs: number;
  totalPool: number;
  jackpotRolloverIn: number;
  jackpotRolloverOut: number;
  isNewRecord: boolean;
  settlements: {
    clientId: string;
    participantKey?: string;
    uid: string | null;
    displayName: string;
    isGuest: boolean;
    carIndex: number;
    amount: number;
    payout: number;
    status: 'won' | 'lost' | 'rolled_over';
    newCredits: number;
  }[];
}

export interface FitnessHistoryPoint {
  generation: number;
  avgFitness: number;
  bestFitness: number;
  mutationRate: number;
}

export interface RoleEvolutionStat {
  role: SoldierRole;
  label: string;
  startAvgFitness: number;
  endAvgFitness: number;
  improvementPct: number;
  totalKills: number;
  totalDamage: number;
}

export interface TrainingBatchState {
  active: boolean;
  targetRounds: number;
  completedRounds: number;
  startGeneration: number;
}

export interface TrainingReportPayload {
  roundsCompleted: number;
  targetRounds: number;
  stoppedEarly: boolean;
  startGeneration: number;
  endGeneration: number;
  initialAvgFitness: number;
  finalAvgFitness: number;
  avgImprovementPct: number;
  initialBestFitness: number;
  finalBestFitness: number;
  bestImprovementPct: number;
  initialMutationRate: number;
  finalMutationRate: number;
  durationMs: number;
  squadWins: [number, number, number];
  roleStats: RoleEvolutionStat[];
  history: FitnessHistoryPoint[];
  verdict: string;
}

export interface RoomSnapshot {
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
  elapsedMs: number;
  zoneRadius: number;
  rolloverPot: number;
  autoResetAt: number;
  hostClientId: string | null;
  hostUid?: string | null;
  participants: RoomParticipant[];
  bets: RoomBetSummary[];
  carPools: number[];
  squadsMeta: SquadMeta[];
  arenaMap: ArenaMapData;
  lastFinish: RaceFinishPayload | null;
  arenaFitnessHistory: FitnessHistoryPoint[];
  trainingBatch: TrainingBatchState;
  lastTrainingReport: TrainingReportPayload | null;
}

export interface PublicMatchSummary {
  matchId: string;
  roomCode: string;
  gameMode?: GameMode;
  trackKey: MapOrTrackKey;
  weather: WeatherMode;
  winnerCarIndex: number;
  winnerCarName: string;
  generationReached: number;
  finishTimeMs: number;
  totalPool: number;
  jackpotRolloverOut: number;
  createdAt: string;
}

export interface PublicTrackRecordSummary {
  recordId: string;
  gameMode?: GameMode;
  trackKey: MapOrTrackKey;
  weather: WeatherMode;
  bestTimeMs: number;
  bestGeneration: number;
  bestCarName: string;
  achievedAt: string;
}

export const SQUAD_ROSTER: SquadMeta[] = [
  { index: 0, code: 'A', name: 'Escuadrón Cian', color: '#06B6D4', accent: '#67E8F9', shape: 'diamond' },
  { index: 1, code: 'B', name: 'Escuadrón Ámbar', color: '#F59E0B', accent: '#FDE68A', shape: 'triangle' },
  { index: 2, code: 'C', name: 'Escuadrón Carmesí', color: '#F43F5E', accent: '#FDA4AF', shape: 'hexagon' },
];

export const SQUAD_ROLE_PATTERN: SoldierRole[] = ['assault', 'assault', 'sniper', 'medic', 'cqb'];

export const ROLE_LABELS: Record<SoldierRole, { short: string; name: string }> = {
  assault: { short: 'AS', name: 'Asalto' },
  sniper: { short: 'SN', name: 'Francotirador' },
  medic: { short: 'MD', name: 'Médico' },
  cqb: { short: 'CQ', name: 'Vanguardia CQB' },
};

export const AI_STATE_LABELS: Record<SoldierAIState, string> = {
  advance: 'Avance',
  flank: 'Flanqueo',
  take_cover: 'Cubrirse',
  retreat: 'Retirada',
  heal_ally: 'Curando',
  reload_cover: 'Recarga',
  evade_hazard: 'Evadir',
  engage: 'Combate',
  hold_angle: 'Ángulo',
};
