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
}

export interface SquadMeta {
  index: number;
  code: string;
  name: string;
  color: string;
  accent: string;
  shape: 'diamond' | 'triangle' | 'hexagon';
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
  | 'usp45';

export type AmmoType = 'fmj' | 'ap' | 'jhp';

export interface WeaponSpec {
  id: WeaponId;
  name: string;
  shortName: string;
  role: SoldierRole;
  weaponClass: 'rifle' | 'sniper' | 'smg' | 'shotgun' | 'pistol';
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
  team: number; // 0 | 1 | 2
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
  kind: 'bullet' | 'sniper' | 'grenade' | 'drone';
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
  | 'rifle'
  | 'sniper'
  | 'smg'
  | 'shotgun'
  | 'pistol'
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
    weaponClass: 'rifle',
    fireCd: 0.28,
    damage: 20,
    pellets: 1,
    bulletSpeed: 790,
    range: 530,
    spread: 0.068,
    recoilStep: 0.16,
    penetration: 0.72,
    bleedChance: 0.34,
    maxAmmo: 28,
    reloadTime: 1.45,
    aimSpreadMult: 0.34,
    aimRangeMult: 1.22,
    aimSpeedMult: 0.7,
    preferredDist: 225,
  },
  scar_h: {
    id: 'scar_h',
    name: 'SCAR-H 7.62',
    shortName: 'SCAR-H',
    role: 'assault',
    weaponClass: 'rifle',
    fireCd: 0.39,
    damage: 28,
    pellets: 1,
    bulletSpeed: 850,
    range: 590,
    spread: 0.072,
    recoilStep: 0.23,
    penetration: 1.05,
    bleedChance: 0.48,
    maxAmmo: 20,
    reloadTime: 1.65,
    aimSpreadMult: 0.3,
    aimRangeMult: 1.25,
    aimSpeedMult: 0.64,
    preferredDist: 255,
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
    range: 510,
    spread: 0.088,
    recoilStep: 0.2,
    penetration: 0.88,
    bleedChance: 0.42,
    maxAmmo: 30,
    reloadTime: 1.6,
    aimSpreadMult: 0.38,
    aimRangeMult: 1.18,
    aimSpeedMult: 0.68,
    preferredDist: 210,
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
  mk14: {
    id: 'mk14',
    name: 'MK14 EBR',
    shortName: 'MK14',
    role: 'sniper',
    weaponClass: 'sniper',
    fireCd: 0.62,
    damage: 36,
    pellets: 1,
    bulletSpeed: 1020,
    range: 760,
    spread: 0.032,
    recoilStep: 0.26,
    penetration: 1.05,
    bleedChance: 0.52,
    maxAmmo: 10,
    reloadTime: 1.85,
    aimSpreadMult: 0.2,
    aimRangeMult: 1.25,
    aimSpeedMult: 0.55,
    preferredDist: 360,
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
};

export const ROLE_WEAPONS: Record<SoldierRole, WeaponId[]> = {
  assault: ['mk18', 'scar_h', 'ak103'],
  sniper: ['m24', 'mk14', 'awm'],
  cqb: ['m870', 'mpx', 'p90'],
  medic: ['mp5', 'vector', 'usp45'],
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

