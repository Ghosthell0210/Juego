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

export type DoorState = 'closed' | 'ajar' | 'open' | 'breached';
export type OpticKind = 'holo' | 'acog' | 'scope' | 'iron';
export type TacticalActionKind =
  | 'none'
  | 'kick_door'
  | 'peek_door'
  | 'pie_corner'
  | 'shield_advance';

export interface ArenaDoor {
  id: number;
  x: number;
  y: number;
  length: number;
  baseAngle: number;
  swingDir: 1 | -1;
  openAngle: number;
  targetAngle: number;
  state: DoorState;
  material: 'wood' | 'steel';
  hp: number;
  maxHp: number;
  elevation: number;
}

export interface DoorSnapshot {
  id: number;
  openAngle: number;
  state: DoorState;
  hp: number;
}

export interface RoofZone {
  id: number;
  x: number;
  y: number;
  w: number;
  h: number;
  height: number;
  material: 'concrete' | 'metal' | 'cyber' | 'stone';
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
  doors?: ArenaDoor[];
  roofZones?: RoofZone[];
  teamSpawns: Vec2[][];
  teamCount?: number;
}

export interface SquadMeta {
  index: number;
  code: string;
  name: string;
  color: string;
  accent: string;
  shape: 'diamond' | 'triangle' | 'hexagon' | 'square' | 'star' | 'pentagon';
}

export type GrenadeKind = 'frag' | 'emp' | 'smoke' | 'flashbang';
export type DroneKind = 'recon' | 'hunter' | 'kamikaze' | 'swarm';
export type DeployableKind =
  | 'sentry_turret'
  | 'supply_drop'
  | 'emp_jammer'
  | 'trophy_system'
  | 'claymore_mine'
  | 'field_medic';
export type AirstrikeKind = 'he' | 'smoke' | 'napalm';
export type StreakKind =
  | 'recon_drone'
  | 'sentry_turret'
  | 'supply_drop'
  | 'hunter_drone'
  | 'emp_jammer'
  | 'airstrike'
  | 'smoke_mortar'
  | 'napalm_mortar'
  | 'trophy_system'
  | 'kamikaze_drone'
  | 'drone_swarm'
  | 'field_medic'
  | 'claymore_mine'
  | 'juggernaut'
  | 'reinforcement';

export type WeaponClass =
  | 'carbine'
  | 'rifle'
  | 'battle_rifle'
  | 'lmg'
  | 'dmr'
  | 'sniper'
  | 'shotgun'
  | 'smg'
  | 'pistol'
  | 'launcher';

export const WEAPON_CLASS_LABELS: Record<WeaponClass, string> = {
  carbine: 'Carabina',
  rifle: 'Fusil de asalto',
  battle_rifle: 'Fusil de combate',
  lmg: 'Ametralladora ligera',
  dmr: 'Tirador DMR',
  sniper: 'Francotirador',
  shotgun: 'Escopeta',
  smg: 'Subfusil',
  pistol: 'Pistola',
  launcher: 'Lanzagranadas',
};

export type WeaponId =
  | 'mk18'
  | 'scar_h'
  | 'ak103'
  | 'm24'
  | 'mk14'
  | 'awm'
  | 'm870'
  | 'mpx'
  | 'p90'
  | 'mp5'
  | 'vector'
  | 'usp45'
  | 'm4a1'
  | 'hk416'
  | 'g36c'
  | 'famas'
  | 'fal'
  | 'm249'
  | 'pkm'
  | 'sr25'
  | 'vss'
  | 'barrett'
  | 'saiga12'
  | 'aa12'
  | 'ump45'
  | 'mp7'
  | 'deagle'
  | 'm32';

export type AmmoType = 'fmj' | 'ap' | 'jhp';

export interface WeaponSpec {
  id: WeaponId;
  name: string;
  shortName: string;
  role: SoldierRole;
  weaponClass: WeaponClass;
  fireCd: number;
  damage: number;
  pellets: number;
  bulletSpeed: number;
  range: number;
  spread: number;
  recoilStep: number;
  penetration: number;
  bleedChance: number;
  maxAmmo: number;
  reloadTime: number;
  aimSpreadMult: number;
  aimRangeMult: number;
  aimSpeedMult: number;
  preferredDist: number;
  blastRadius?: number;
  suppressionBonus?: number;
}

export interface AmmoSpec {
  id: AmmoType;
  label: string;
  damageMult: number;
  armorPen: number;
  coverPenMult: number;
  bleedMult: number;
  ricochetBonus: number;
}

export interface SoldierWounds {
  head: boolean;
  torso: boolean;
  arms: boolean;
  legs: boolean;
}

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

export interface DeployableSnapshot {
  id: number;
  ownerId: number;
  team: number;
  kind: DeployableKind;
  x: number;
  y: number;
  z: number;
  angle: number;
  hp: number;
  maxHp: number;
  ttl: number;
  active: boolean;
  usesLeft: number;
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
  kind?: AirstrikeKind;
}

export interface FireZoneSnapshot {
  id: number;
  x: number;
  y: number;
  radius: number;
  ttl: number;
  team: number;
}

export type SoldierAIState =
  | 'advance'
  | 'flank'
  | 'take_cover'
  | 'retreat'
  | 'heal_ally'
  | 'revive_ally'
  | 'bandage'
  | 'reload_cover'
  | 'evade_hazard'
  | 'engage'
  | 'breach'
  | 'hold_angle';

export interface SoldierSnapshot {
  id: number;
  team: number; // 0..5
  role: SoldierRole;
  weaponId?: WeaponId;
  ammoType?: AmmoType;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  angle: number;
  hp: number;
  maxHp: number;
  armor?: number;
  maxArmor?: number;
  helmet?: number;
  maxHelmet?: number;
  stamina?: number;
  suppression?: number;
  bleedRate?: number;
  downed?: boolean;
  downedTimer?: number;
  flashed?: boolean;
  braced?: boolean;
  wounds?: SoldierWounds;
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
  hasShield?: boolean;
  shieldHp?: number;
  maxShieldHp?: number;
  lightOn?: boolean;
  tacticalAction?: TacticalActionKind;
  opticKind?: OpticKind;
  juggernaut?: boolean;
}

export interface ProjectileSnapshot {
  id: number;
  team: number;
  kind: 'bullet' | 'sniper' | 'grenade' | 'drone' | 'rocket';
  grenadeType?: GrenadeKind;
  ammoType?: AmmoType;
  weaponId?: WeaponId;
  ricocheted?: boolean;
  penetrated?: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  fuse?: number;
}

export type ArenaWeaponKind =
  | 'carbine'
  | 'rifle'
  | 'battle_rifle'
  | 'lmg'
  | 'dmr'
  | 'sniper'
  | 'smg'
  | 'shotgun'
  | 'pistol'
  | 'launcher'
  | 'grenade'
  | 'frag'
  | 'emp'
  | 'smoke'
  | 'flashbang'
  | 'melee'
  | 'zone'
  | 'drone'
  | 'sentry'
  | 'jammer'
  | 'airstrike'
  | 'barrel'
  | 'bleed'
  | 'shield'
  | 'claymore'
  | 'napalm';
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
  | 'flash'
  | 'ricochet'
  | 'penetration'
  | 'downed'
  | 'revive'
  | 'bandage'
  | 'streak_drone'
  | 'streak_sentry'
  | 'streak_supply'
  | 'streak_jammer'
  | 'streak_airstrike'
  | 'door_peek'
  | 'door_open'
  | 'door_breach'
  | 'shield_block'
  | 'streak_smoke_mortar'
  | 'streak_napalm'
  | 'streak_trophy'
  | 'streak_kamikaze'
  | 'streak_swarm'
  | 'streak_medic'
  | 'streak_claymore'
  | 'streak_juggernaut'
  | 'streak_reinforce'
  | 'trophy_intercept'
  | 'claymore_trip';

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
  squadWins: number[];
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
  teamCount: number;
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
  matchMode?: MatchMode;
  objectives?: MatchObjectiveState;
  tournament?: TournamentBracket | null;
  liveOdds?: LiveOddsSnapshot;
  sideBets?: SideBetSummary[];
  squadProfiles?: SquadCustomProfile[];
  duelConfig?: DuelConfig | null;
  lastDuelResult?: DuelResultPayload | null;
  generationVault?: GenerationSnapshotSummary[];
  aiOverlaySubscribers?: number;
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

export const MIN_TEAM_COUNT = 2;
export const MAX_TEAM_COUNT = 6;
export const DEFAULT_TEAM_COUNT = 3;

export function clampTeamCount(value: unknown, fallback = DEFAULT_TEAM_COUNT): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(MIN_TEAM_COUNT, Math.min(MAX_TEAM_COUNT, Math.round(num)));
}

export const SQUAD_ROSTER: SquadMeta[] = [
  { index: 0, code: 'A', name: 'Escuadrón Cian', color: '#06B6D4', accent: '#67E8F9', shape: 'diamond' },
  { index: 1, code: 'B', name: 'Escuadrón Ámbar', color: '#F59E0B', accent: '#FDE68A', shape: 'triangle' },
  { index: 2, code: 'C', name: 'Escuadrón Carmesí', color: '#F43F5E', accent: '#FDA4AF', shape: 'hexagon' },
  { index: 3, code: 'D', name: 'Escuadrón Esmeralda', color: '#10B981', accent: '#6EE7B7', shape: 'square' },
  { index: 4, code: 'E', name: 'Escuadrón Cobalto', color: '#3B82F6', accent: '#93C5FD', shape: 'star' },
  { index: 5, code: 'F', name: 'Escuadrón Naranja', color: '#FB923C', accent: '#FDBA74', shape: 'pentagon' },
];

export function getSquadsMeta(teamCount = DEFAULT_TEAM_COUNT): SquadMeta[] {
  return SQUAD_ROSTER.slice(0, clampTeamCount(teamCount));
}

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
  revive_ally: 'Reanimando',
  bandage: 'Vendaje',
  reload_cover: 'Recarga',
  evade_hazard: 'Evadir',
  engage: 'Combate',
  breach: 'Asalto Flash',
  hold_angle: 'Ángulo',
};

export const WEAPON_CATALOG: Record<WeaponId, WeaponSpec> = {
  mk18: {
    id: 'mk18',
    name: 'MK18 5.56',
    shortName: 'MK18',
    role: 'assault',
    weaponClass: 'carbine',
    fireCd: 0.27,
    damage: 19,
    pellets: 1,
    bulletSpeed: 790,
    range: 520,
    spread: 0.066,
    recoilStep: 0.15,
    penetration: 0.72,
    bleedChance: 0.34,
    maxAmmo: 30,
    reloadTime: 1.42,
    aimSpreadMult: 0.34,
    aimRangeMult: 1.22,
    aimSpeedMult: 0.72,
    preferredDist: 215,
  },
  m4a1: {
    id: 'm4a1',
    name: 'M4A1 SOPMOD',
    shortName: 'M4A1',
    role: 'assault',
    weaponClass: 'carbine',
    fireCd: 0.29,
    damage: 21,
    pellets: 1,
    bulletSpeed: 810,
    range: 545,
    spread: 0.062,
    recoilStep: 0.15,
    penetration: 0.76,
    bleedChance: 0.35,
    maxAmmo: 30,
    reloadTime: 1.45,
    aimSpreadMult: 0.32,
    aimRangeMult: 1.24,
    aimSpeedMult: 0.7,
    preferredDist: 230,
  },
  hk416: {
    id: 'hk416',
    name: 'HK416D 5.56',
    shortName: 'HK416',
    role: 'assault',
    weaponClass: 'carbine',
    fireCd: 0.26,
    damage: 20,
    pellets: 1,
    bulletSpeed: 820,
    range: 540,
    spread: 0.06,
    recoilStep: 0.14,
    penetration: 0.78,
    bleedChance: 0.36,
    maxAmmo: 30,
    reloadTime: 1.4,
    aimSpreadMult: 0.31,
    aimRangeMult: 1.22,
    aimSpeedMult: 0.71,
    preferredDist: 220,
  },
  g36c: {
    id: 'g36c',
    name: 'G36C Compact',
    shortName: 'G36C',
    role: 'medic',
    weaponClass: 'carbine',
    fireCd: 0.26,
    damage: 18,
    pellets: 1,
    bulletSpeed: 760,
    range: 480,
    spread: 0.07,
    recoilStep: 0.14,
    penetration: 0.66,
    bleedChance: 0.3,
    maxAmmo: 30,
    reloadTime: 1.38,
    aimSpreadMult: 0.36,
    aimRangeMult: 1.2,
    aimSpeedMult: 0.76,
    preferredDist: 215,
  },
  scar_h: {
    id: 'scar_h',
    name: 'SCAR-H 7.62',
    shortName: 'SCAR-H',
    role: 'assault',
    weaponClass: 'battle_rifle',
    fireCd: 0.39,
    damage: 28,
    pellets: 1,
    bulletSpeed: 850,
    range: 590,
    spread: 0.072,
    recoilStep: 0.23,
    penetration: 1.06,
    bleedChance: 0.48,
    maxAmmo: 20,
    reloadTime: 1.65,
    aimSpreadMult: 0.3,
    aimRangeMult: 1.25,
    aimSpeedMult: 0.64,
    preferredDist: 255,
  },
  fal: {
    id: 'fal',
    name: 'FN FAL 7.62',
    shortName: 'FN FAL',
    role: 'assault',
    weaponClass: 'battle_rifle',
    fireCd: 0.42,
    damage: 31,
    pellets: 1,
    bulletSpeed: 870,
    range: 615,
    spread: 0.076,
    recoilStep: 0.25,
    penetration: 1.12,
    bleedChance: 0.52,
    maxAmmo: 20,
    reloadTime: 1.72,
    aimSpreadMult: 0.28,
    aimRangeMult: 1.26,
    aimSpeedMult: 0.62,
    preferredDist: 265,
  },
  ak103: {
    id: 'ak103',
    name: 'AK-103 7.62',
    shortName: 'AK-103',
    role: 'assault',
    weaponClass: 'rifle',
    fireCd: 0.33,
    damage: 24,
    pellets: 1,
    bulletSpeed: 740,
    range: 515,
    spread: 0.086,
    recoilStep: 0.2,
    penetration: 0.88,
    bleedChance: 0.42,
    maxAmmo: 30,
    reloadTime: 1.6,
    aimSpreadMult: 0.38,
    aimRangeMult: 1.18,
    aimSpeedMult: 0.68,
    preferredDist: 215,
  },
  famas: {
    id: 'famas',
    name: 'FAMAS F1 5.56',
    shortName: 'FAMAS',
    role: 'assault',
    weaponClass: 'rifle',
    fireCd: 0.21,
    damage: 17,
    pellets: 1,
    bulletSpeed: 785,
    range: 495,
    spread: 0.082,
    recoilStep: 0.14,
    penetration: 0.68,
    bleedChance: 0.32,
    maxAmmo: 25,
    reloadTime: 1.48,
    aimSpreadMult: 0.36,
    aimRangeMult: 1.18,
    aimSpeedMult: 0.72,
    preferredDist: 195,
  },
  m249: {
    id: 'm249',
    name: 'M249 SAW 5.56',
    shortName: 'M249',
    role: 'assault',
    weaponClass: 'lmg',
    fireCd: 0.21,
    damage: 17,
    pellets: 1,
    bulletSpeed: 790,
    range: 560,
    spread: 0.105,
    recoilStep: 0.12,
    penetration: 0.84,
    bleedChance: 0.35,
    maxAmmo: 80,
    reloadTime: 2.55,
    aimSpreadMult: 0.4,
    aimRangeMult: 1.2,
    aimSpeedMult: 0.54,
    preferredDist: 245,
    suppressionBonus: 12,
  },
  pkm: {
    id: 'pkm',
    name: 'PKM 7.62x54R',
    shortName: 'PKM',
    role: 'assault',
    weaponClass: 'lmg',
    fireCd: 0.26,
    damage: 23,
    pellets: 1,
    bulletSpeed: 820,
    range: 590,
    spread: 0.112,
    recoilStep: 0.15,
    penetration: 1.08,
    bleedChance: 0.46,
    maxAmmo: 75,
    reloadTime: 2.7,
    aimSpreadMult: 0.38,
    aimRangeMult: 1.22,
    aimSpeedMult: 0.5,
    preferredDist: 260,
    suppressionBonus: 16,
  },
  mk14: {
    id: 'mk14',
    name: 'MK14 EBR',
    shortName: 'MK14',
    role: 'sniper',
    weaponClass: 'dmr',
    fireCd: 0.56,
    damage: 34,
    pellets: 1,
    bulletSpeed: 1020,
    range: 760,
    spread: 0.032,
    recoilStep: 0.24,
    penetration: 1.05,
    bleedChance: 0.52,
    maxAmmo: 12,
    reloadTime: 1.8,
    aimSpreadMult: 0.2,
    aimRangeMult: 1.25,
    aimSpeedMult: 0.56,
    preferredDist: 350,
  },
  sr25: {
    id: 'sr25',
    name: 'SR-25 ECC 7.62',
    shortName: 'SR-25',
    role: 'sniper',
    weaponClass: 'dmr',
    fireCd: 0.62,
    damage: 38,
    pellets: 1,
    bulletSpeed: 1060,
    range: 790,
    spread: 0.026,
    recoilStep: 0.25,
    penetration: 1.12,
    bleedChance: 0.54,
    maxAmmo: 10,
    reloadTime: 1.85,
    aimSpreadMult: 0.18,
    aimRangeMult: 1.26,
    aimSpeedMult: 0.54,
    preferredDist: 375,
  },
  vss: {
    id: 'vss',
    name: 'VSS Vintorez 9x39',
    shortName: 'VSS',
    role: 'sniper',
    weaponClass: 'dmr',
    fireCd: 0.44,
    damage: 29,
    pellets: 1,
    bulletSpeed: 900,
    range: 670,
    spread: 0.036,
    recoilStep: 0.18,
    penetration: 1.16,
    bleedChance: 0.58,
    maxAmmo: 15,
    reloadTime: 1.65,
    aimSpreadMult: 0.22,
    aimRangeMult: 1.22,
    aimSpeedMult: 0.62,
    preferredDist: 320,
  },
  m24: {
    id: 'm24',
    name: 'M24 Cerrojo',
    shortName: 'M24',
    role: 'sniper',
    weaponClass: 'sniper',
    fireCd: 1.08,
    damage: 54,
    pellets: 1,
    bulletSpeed: 1180,
    range: 860,
    spread: 0.018,
    recoilStep: 0.34,
    penetration: 1.15,
    bleedChance: 0.68,
    maxAmmo: 5,
    reloadTime: 2.0,
    aimSpreadMult: 0.14,
    aimRangeMult: 1.28,
    aimSpeedMult: 0.48,
    preferredDist: 420,
  },
  awm: {
    id: 'awm',
    name: 'AWM .338',
    shortName: 'AWM',
    role: 'sniper',
    weaponClass: 'sniper',
    fireCd: 1.32,
    damage: 68,
    pellets: 1,
    bulletSpeed: 1290,
    range: 920,
    spread: 0.015,
    recoilStep: 0.42,
    penetration: 1.48,
    bleedChance: 0.78,
    maxAmmo: 5,
    reloadTime: 2.25,
    aimSpreadMult: 0.12,
    aimRangeMult: 1.32,
    aimSpeedMult: 0.44,
    preferredDist: 450,
  },
  barrett: {
    id: 'barrett',
    name: 'M82 Barrett .50',
    shortName: 'M82 .50',
    role: 'sniper',
    weaponClass: 'sniper',
    fireCd: 1.56,
    damage: 82,
    pellets: 1,
    bulletSpeed: 1380,
    range: 960,
    spread: 0.016,
    recoilStep: 0.52,
    penetration: 1.85,
    bleedChance: 0.85,
    maxAmmo: 4,
    reloadTime: 2.45,
    aimSpreadMult: 0.12,
    aimRangeMult: 1.35,
    aimSpeedMult: 0.4,
    preferredDist: 470,
    suppressionBonus: 18,
  },
  m870: {
    id: 'm870',
    name: 'M870 12G',
    shortName: 'M870',
    role: 'cqb',
    weaponClass: 'shotgun',
    fireCd: 0.68,
    damage: 11,
    pellets: 6,
    bulletSpeed: 640,
    range: 255,
    spread: 0.22,
    recoilStep: 0.28,
    penetration: 0.32,
    bleedChance: 0.26,
    maxAmmo: 8,
    reloadTime: 1.85,
    aimSpreadMult: 0.68,
    aimRangeMult: 1.12,
    aimSpeedMult: 0.78,
    preferredDist: 85,
  },
  saiga12: {
    id: 'saiga12',
    name: 'Saiga-12 12G',
    shortName: 'SAIGA-12',
    role: 'cqb',
    weaponClass: 'shotgun',
    fireCd: 0.46,
    damage: 9,
    pellets: 5,
    bulletSpeed: 630,
    range: 245,
    spread: 0.24,
    recoilStep: 0.24,
    penetration: 0.3,
    bleedChance: 0.24,
    maxAmmo: 10,
    reloadTime: 1.7,
    aimSpreadMult: 0.72,
    aimRangeMult: 1.1,
    aimSpeedMult: 0.78,
    preferredDist: 80,
  },
  aa12: {
    id: 'aa12',
    name: 'AA-12 Auto 12G',
    shortName: 'AA-12',
    role: 'cqb',
    weaponClass: 'shotgun',
    fireCd: 0.35,
    damage: 8,
    pellets: 5,
    bulletSpeed: 615,
    range: 235,
    spread: 0.26,
    recoilStep: 0.22,
    penetration: 0.28,
    bleedChance: 0.22,
    maxAmmo: 14,
    reloadTime: 1.95,
    aimSpreadMult: 0.74,
    aimRangeMult: 1.08,
    aimSpeedMult: 0.75,
    preferredDist: 76,
  },
  mpx: {
    id: 'mpx',
    name: 'MPX 9mm',
    shortName: 'MPX',
    role: 'cqb',
    weaponClass: 'smg',
    fireCd: 0.19,
    damage: 13,
    pellets: 1,
    bulletSpeed: 670,
    range: 340,
    spread: 0.11,
    recoilStep: 0.12,
    penetration: 0.42,
    bleedChance: 0.24,
    maxAmmo: 30,
    reloadTime: 1.3,
    aimSpreadMult: 0.48,
    aimRangeMult: 1.14,
    aimSpeedMult: 0.82,
    preferredDist: 115,
  },
  p90: {
    id: 'p90',
    name: 'P90 5.7',
    shortName: 'P90',
    role: 'cqb',
    weaponClass: 'smg',
    fireCd: 0.17,
    damage: 12,
    pellets: 1,
    bulletSpeed: 740,
    range: 370,
    spread: 0.105,
    recoilStep: 0.11,
    penetration: 0.68,
    bleedChance: 0.22,
    maxAmmo: 45,
    reloadTime: 1.55,
    aimSpreadMult: 0.46,
    aimRangeMult: 1.16,
    aimSpeedMult: 0.84,
    preferredDist: 125,
  },
  mp5: {
    id: 'mp5',
    name: 'MP5A3 9mm',
    shortName: 'MP5',
    role: 'medic',
    weaponClass: 'smg',
    fireCd: 0.26,
    damage: 14,
    pellets: 1,
    bulletSpeed: 690,
    range: 410,
    spread: 0.082,
    recoilStep: 0.12,
    penetration: 0.44,
    bleedChance: 0.24,
    maxAmmo: 26,
    reloadTime: 1.35,
    aimSpreadMult: 0.4,
    aimRangeMult: 1.18,
    aimSpeedMult: 0.76,
    preferredDist: 235,
  },
  vector: {
    id: 'vector',
    name: 'Vector .45',
    shortName: 'Vector',
    role: 'medic',
    weaponClass: 'smg',
    fireCd: 0.18,
    damage: 13,
    pellets: 1,
    bulletSpeed: 650,
    range: 350,
    spread: 0.095,
    recoilStep: 0.1,
    penetration: 0.38,
    bleedChance: 0.32,
    maxAmmo: 25,
    reloadTime: 1.3,
    aimSpreadMult: 0.44,
    aimRangeMult: 1.14,
    aimSpeedMult: 0.78,
    preferredDist: 210,
  },
  ump45: {
    id: 'ump45',
    name: 'UMP-45 .45 ACP',
    shortName: 'UMP-45',
    role: 'medic',
    weaponClass: 'smg',
    fireCd: 0.29,
    damage: 18,
    pellets: 1,
    bulletSpeed: 660,
    range: 390,
    spread: 0.085,
    recoilStep: 0.14,
    penetration: 0.5,
    bleedChance: 0.34,
    maxAmmo: 25,
    reloadTime: 1.4,
    aimSpreadMult: 0.42,
    aimRangeMult: 1.16,
    aimSpeedMult: 0.76,
    preferredDist: 225,
  },
  mp7: {
    id: 'mp7',
    name: 'MP7A2 4.6 PDW',
    shortName: 'MP7',
    role: 'medic',
    weaponClass: 'smg',
    fireCd: 0.17,
    damage: 12,
    pellets: 1,
    bulletSpeed: 745,
    range: 395,
    spread: 0.088,
    recoilStep: 0.1,
    penetration: 0.74,
    bleedChance: 0.22,
    maxAmmo: 32,
    reloadTime: 1.32,
    aimSpreadMult: 0.42,
    aimRangeMult: 1.18,
    aimSpeedMult: 0.82,
    preferredDist: 215,
  },
  usp45: {
    id: 'usp45',
    name: 'USP .45 Táct.',
    shortName: 'USP .45',
    role: 'medic',
    weaponClass: 'pistol',
    fireCd: 0.34,
    damage: 21,
    pellets: 1,
    bulletSpeed: 660,
    range: 380,
    spread: 0.07,
    recoilStep: 0.14,
    penetration: 0.48,
    bleedChance: 0.38,
    maxAmmo: 12,
    reloadTime: 1.15,
    aimSpreadMult: 0.36,
    aimRangeMult: 1.16,
    aimSpeedMult: 0.86,
    preferredDist: 225,
  },
  deagle: {
    id: 'deagle',
    name: 'Desert Eagle .50 AE',
    shortName: 'DEAGLE .50',
    role: 'medic',
    weaponClass: 'pistol',
    fireCd: 0.52,
    damage: 36,
    pellets: 1,
    bulletSpeed: 760,
    range: 425,
    spread: 0.068,
    recoilStep: 0.28,
    penetration: 0.86,
    bleedChance: 0.55,
    maxAmmo: 7,
    reloadTime: 1.35,
    aimSpreadMult: 0.32,
    aimRangeMult: 1.2,
    aimSpeedMult: 0.82,
    preferredDist: 245,
  },
  m32: {
    id: 'm32',
    name: 'M32 MGL 40mm',
    shortName: 'M32 40mm',
    role: 'cqb',
    weaponClass: 'launcher',
    fireCd: 1.22,
    damage: 44,
    pellets: 1,
    bulletSpeed: 540,
    range: 430,
    spread: 0.075,
    recoilStep: 0.35,
    penetration: 0.4,
    bleedChance: 0.35,
    maxAmmo: 6,
    reloadTime: 2.35,
    aimSpreadMult: 0.55,
    aimRangeMult: 1.12,
    aimSpeedMult: 0.66,
    preferredDist: 175,
    blastRadius: 68,
    suppressionBonus: 20,
  },
};

export const ROLE_WEAPONS: Record<SoldierRole, WeaponId[]> = {
  assault: ['mk18', 'm4a1', 'hk416', 'scar_h', 'fal', 'ak103', 'famas', 'm249', 'pkm'],
  sniper: ['m24', 'mk14', 'sr25', 'vss', 'awm', 'barrett'],
  cqb: ['m870', 'saiga12', 'aa12', 'mpx', 'p90', 'm32'],
  medic: ['mp5', 'vector', 'ump45', 'mp7', 'g36c', 'usp45', 'deagle'],
};

export const AMMO_CATALOG: Record<AmmoType, AmmoSpec> = {
  fmj: {
    id: 'fmj',
    label: 'FMJ',
    damageMult: 1.0,
    armorPen: 0.28,
    coverPenMult: 1.0,
    bleedMult: 1.0,
    ricochetBonus: 0,
  },
  ap: {
    id: 'ap',
    label: 'AP',
    damageMult: 0.92,
    armorPen: 0.64,
    coverPenMult: 1.45,
    bleedMult: 0.75,
    ricochetBonus: 0.08,
  },
  jhp: {
    id: 'jhp',
    label: 'JHP',
    damageMult: 1.24,
    armorPen: 0.12,
    coverPenMult: 0.55,
    bleedMult: 1.65,
    ricochetBonus: -0.05,
  },
};

export const STREAK_LABELS: Record<StreakKind, string> = {
  recon_drone: 'Dron Recon',
  sentry_turret: 'Torreta Autónoma',
  supply_drop: 'Caja Táctica',
  hunter_drone: 'Dron Cazador',
  emp_jammer: 'Inhibidor PEM',
  airstrike: 'Ataque Aéreo',
  smoke_mortar: 'Mortero de Humo',
  napalm_mortar: 'Mortero de Napalm',
  trophy_system: 'Sistema Trophy',
  kamikaze_drone: 'Dron Kamikaze',
  drone_swarm: 'Enjambre de Drones',
  field_medic: 'Médico de Campo',
  claymore_mine: 'Mina Claymore',
  juggernaut: 'Blindaje Juggernaut',
  reinforcement: 'Escuadrón de Refuerzo',
};

// ===== Nuevos modos de juego: Dominación, Demolición, Torneo =====
export type MatchMode = 'elimination' | 'domination' | 'demolition' | 'tournament';

export const MATCH_MODE_LABELS: Record<MatchMode, { label: string; short: string; desc: string }> = {
  elimination: {
    label: 'Eliminación',
    short: 'Elim',
    desc: 'Último escuadrón en pie con anillo de cierre progresivo.',
  },
  domination: {
    label: 'Dominación',
    short: 'Dom',
    desc: '3 zonas de captura (A/B/C). Gana el primero en llegar a 100 pts.',
  },
  demolition: {
    label: 'Demolición',
    short: 'Demo',
    desc: '2 escuadrones: Atacantes plantan la bomba y Defensores la desactivan.',
  },
  tournament: {
    label: 'Torneo',
    short: 'Torn',
    desc: 'Cuadro eliminatorio automático de 2 a 6 escuadrones hasta la final.',
  },
};

export interface CaptureZoneSnapshot {
  id: number;
  label: string;
  x: number;
  y: number;
  radius: number;
  ownerTeam: number; // -1 neutral
  progress: number; // -100..100
  capturingTeam: number; // -1 none/contested
  contested: boolean;
}

export type BombPhase = 'idle' | 'carried' | 'planted' | 'defused' | 'detonated';

export interface BombObjectiveSnapshot {
  phase: BombPhase;
  attackerTeam: number;
  defenderTeam: number;
  carrierId: number; // -1 if dropped/planted
  x: number;
  y: number;
  siteLabel: string; // 'A' | 'B' | ''
  timer: number; // seconds left to detonate or disarm
  maxTimer: number;
  defuseProgress: number; // 0..1
  sites: { label: string; x: number; y: number; radius: number }[];
}

export interface MatchObjectiveState {
  mode: MatchMode;
  targetScore: number;
  teamScores: number[];
  zones: CaptureZoneSnapshot[];
  bomb: BombObjectiveSnapshot | null;
  firstBloodTeam: number; // -1 if none yet
  firstBloodSoldierId: number;
}

export interface TournamentMatch {
  matchId: string;
  round: number; // 1 = cuartos/semis, etc.
  slot: number;
  teamA: number; // -1 si aún TBD
  teamB: number; // -1 si BYE o TBD
  winnerTeam: number; // -1 pendiente
  status: 'pending' | 'active' | 'done' | 'bye';
}

export interface TournamentBracket {
  active: boolean;
  totalTeams: number;
  currentRound: number;
  activeMatchId: string | null;
  championTeam: number; // -1 pendiente
  matches: TournamentMatch[];
}

// ===== Apuestas en vivo y mercados secundarios =====
export type BetMarketType = 'winner' | 'first_blood' | 'mvp' | 'winning_weapon_class';

export interface SideBetSummary {
  betId: string;
  clientId: string;
  participantKey?: string;
  uid: string | null;
  displayName: string;
  isGuest: boolean;
  market: Exclude<BetMarketType, 'winner'>;
  selection: string; // teamIndex ('0'..'5'), soldierId ('0'..'29'), or weaponClass ('carbine', 'sniper', etc.)
  selectionLabel: string;
  amount: number;
  odds: number; // locked multiplier at bet time
  status: 'open' | 'won' | 'lost' | 'refunded';
  payout: number;
}

export interface TeamLiveOdds {
  team: number;
  probability: number; // 0.02..0.98
  odds: number; // decimal multiplier e.g. 2.15
  trend: 'up' | 'down' | 'flat';
}

export interface LiveOddsSnapshot {
  locked: boolean;
  lockReason?: string;
  teams: TeamLiveOdds[];
  firstBloodOpen: boolean;
  weaponClassOdds: Record<string, number>;
  updatedAt: number;
}

// ===== Misiones diarias y logros =====
export type MissionId =
  | 'daily_bets_2'
  | 'daily_win_1'
  | 'daily_duel_1'
  | 'daily_mode_special'
  | 'daily_custom_squad';

export type AchievementId =
  | 'ach_first_win'
  | 'ach_side_bet_win'
  | 'ach_tournament_champ'
  | 'ach_gen_duel_3'
  | 'ach_customizer'
  | 'ach_high_roller';

export interface MissionProgress {
  id: MissionId;
  title: string;
  description: string;
  progress: number;
  target: number;
  rewardCredits: number;
  status: 'active' | 'claimable' | 'claimed';
}

export interface AchievementState {
  id: AchievementId;
  title: string;
  description: string;
  progress: number;
  target: number;
  rewardCredits: number;
  unlocked: boolean;
  claimed: boolean;
}

export interface ProgressionSnapshot {
  dayKey: string;
  missions: MissionProgress[];
  achievements: AchievementState[];
}

export const MISSIONS_CATALOG: ReadonlyArray<Omit<MissionProgress, 'progress' | 'status'>> = [
  { id: 'daily_bets_2', title: 'Estratega Activo', description: 'Realiza 2 apuestas hoy (principal o secundaria).', target: 2, rewardCredits: 180 },
  { id: 'daily_win_1', title: 'Lectura Precisa', description: 'Acierta 1 pronóstico en cualquier mercado.', target: 1, rewardCredits: 250 },
  { id: 'daily_duel_1', title: 'Laboratorio IA', description: 'Lanza 1 duelo entre generaciones.', target: 1, rewardCredits: 220 },
  { id: 'daily_mode_special', title: 'Operaciones Especiales', description: 'Juega 1 partida en Dominación, Demolición o Torneo.', target: 1, rewardCredits: 200 },
  { id: 'daily_custom_squad', title: 'Arsenal Propio', description: 'Personaliza un escuadrón con nombre, color o arma.', target: 1, rewardCredits: 150 },
];

export const ACHIEVEMENTS_CATALOG: ReadonlyArray<Omit<AchievementState, 'progress' | 'unlocked' | 'claimed'>> = [
  { id: 'ach_first_win', title: 'Primera Victoria', description: 'Gana tu primera apuesta principal.', target: 1, rewardCredits: 300 },
  { id: 'ach_side_bet_win', title: 'Ojo Clínico', description: 'Gana una apuesta secundaria (Primera Baja, MVP o Arma).', target: 1, rewardCredits: 350 },
  { id: 'ach_tournament_champ', title: 'Campeón de Torneo', description: 'Presencia o apuesta en la final de un Torneo.', target: 1, rewardCredits: 450 },
  { id: 'ach_gen_duel_3', title: 'Científico Táctico', description: 'Completa 3 duelos comparativos entre generaciones.', target: 3, rewardCredits: 500 },
  { id: 'ach_customizer', title: 'Armero Jefe', description: 'Guarda 2 configuraciones personalizadas de escuadrón.', target: 2, rewardCredits: 250 },
  { id: 'ach_high_roller', title: 'Alto Riesgo', description: 'Realiza una apuesta de 500 pts o más.', target: 1, rewardCredits: 400 },
];

// ===== Bóveda y duelos entre generaciones =====
export interface GenerationSnapshotSummary {
  id: string;
  label: string;
  generation: number;
  bestFitness: number;
  avgFitness: number;
  mutationRate: number;
  savedAt: string;
  source: 'rookie' | 'milestone' | 'record' | 'manual';
}

export interface DuelConfig {
  active: boolean;
  snapshotAId: string;
  snapshotALabel: string;
  snapshotBId: string;
  snapshotBLabel: string;
}

export interface DuelTeamStats {
  team: number;
  label: string;
  kills: number;
  damage: number;
  survivors: number;
  fitnessAvg: number;
}

export interface DuelResultPayload {
  snapshotAId: string;
  snapshotALabel: string;
  snapshotBId: string;
  snapshotBLabel: string;
  winnerSide: 'A' | 'B' | 'draw';
  durationMs: number;
  statsA: DuelTeamStats;
  statsB: DuelTeamStats;
  finishedAt: string;
}

// ===== Vista IA en vivo (Mapa de calor + Pizarra de escuadrón) =====
export interface AiBlackboardEntry {
  team: number;
  focusTargetId: number;
  suppressorId: number;
  flankerId: number;
  breacherId: number;
  breachDoorId: number;
  woundedAllyId: number;
  downedAllyId: number;
  hasRecon: boolean;
  contactCount: number;
}

export interface AiTelemetryOverlay {
  cols: number;
  rows: number;
  /** Valores cuantizados 0..100 de calor de influencia (longitud = cols * rows). */
  heat: number[];
  blackboards: AiBlackboardEntry[];
  updatedAt: number;
}

// ===== Personalización de escuadrones (colores, nombres, loadouts) =====
export interface SquadColorOption {
  id: string;
  label: string;
  color: string;
  accent: string;
}

export const SQUAD_COLOR_PALETTE: SquadColorOption[] = [
  { id: 'cyan', label: 'Cian', color: '#06B6D4', accent: '#67E8F9' },
  { id: 'amber', label: 'Ámbar', color: '#F59E0B', accent: '#FDE68A' },
  { id: 'crimson', label: 'Carmesí', color: '#F43F5E', accent: '#FDA4AF' },
  { id: 'emerald', label: 'Esmeralda', color: '#10B981', accent: '#6EE7B7' },
  { id: 'cobalt', label: 'Cobalto', color: '#3B82F6', accent: '#93C5FD' },
  { id: 'orange', label: 'Naranja', color: '#FB923C', accent: '#FDBA74' },
  { id: 'lime', label: 'Lima', color: '#84CC16', accent: '#D9F99D' },
  { id: 'gold', label: 'Oro', color: '#EAB308', accent: '#FEF08A' },
];

export interface SquadSlotLoadout {
  weaponId?: WeaponId;
  ammoType?: AmmoType;
}

export interface SquadCustomProfile {
  index: number;
  name?: string;
  color?: string;
  accent?: string;
  slots?: SquadSlotLoadout[]; // length up to 5
}

export function sanitizeSquadCustomProfile(
  raw: Partial<SquadCustomProfile>,
  index: number
): SquadCustomProfile {
  const safeIndex = Math.max(0, Math.min(MAX_TEAM_COUNT - 1, Math.floor(index)));
  const cleanName =
    typeof raw.name === 'string'
      ? raw.name.replace(/[^\w\sáéíóúñÁÉÍÓÚÑ-]/g, '').trim().slice(0, 18)
      : undefined;
  const paletteMatch = SQUAD_COLOR_PALETTE.find((c) => c.color.toLowerCase() === String(raw.color || '').toLowerCase());
  const slots: SquadSlotLoadout[] = [];
  if (Array.isArray(raw.slots)) {
    for (let i = 0; i < Math.min(5, raw.slots.length); i++) {
      const slot = raw.slots[i];
      if (!slot || typeof slot !== 'object') {
        slots.push({});
        continue;
      }
      const wId = typeof slot.weaponId === 'string' && Object.prototype.hasOwnProperty.call(WEAPON_CATALOG, slot.weaponId)
        ? (slot.weaponId as WeaponId)
        : undefined;
      const ammo = slot.ammoType === 'fmj' || slot.ammoType === 'ap' || slot.ammoType === 'jhp'
        ? slot.ammoType
        : undefined;
      slots.push({ weaponId: wId, ammoType: ammo });
    }
  }
  return {
    index: safeIndex,
    ...(cleanName ? { name: cleanName } : {}),
    ...(paletteMatch ? { color: paletteMatch.color, accent: paletteMatch.accent } : {}),
    ...(slots.length > 0 ? { slots } : {}),
  };
}

export function applySquadProfiles(
  baseSquads: SquadMeta[],
  profiles?: SquadCustomProfile[]
): SquadMeta[] {
  if (!profiles || profiles.length === 0) return baseSquads;
  return baseSquads.map((sq) => {
    const p = profiles.find((pr) => pr.index === sq.index);
    if (!p) return sq;
    return {
      ...sq,
      name: p.name || sq.name,
      color: p.color || sq.color,
      accent: p.accent || sq.accent,
    };
  });
}

export const WEAPON_CLASS_SHORT_ES: Record<WeaponClass, string> = {
  carbine: 'Carabina',
  rifle: 'Fusil',
  battle_rifle: 'F. Batalla',
  smg: 'Subfusil',
  shotgun: 'Escopeta',
  dmr: 'DMR',
  sniper: 'Francotirador',
  lmg: 'Ametralladora',
  pistol: 'Pistola',
  launcher: 'Lanzagranadas',
};


