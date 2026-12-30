import {
  AMMO_CATALOG,
  AmmoType,
  AirstrikeKind,
  AirstrikeSnapshot,
  AiBlackboardEntry,
  AiTelemetryOverlay,
  ArenaDoor,
  ArenaEventKind,
  ArenaEventSnapshot,
  ArenaMapData,
  ArenaObstacle,
  ArenaSubMode,
  ArenaWeaponKind,
  clampTeamCount,
  DEFAULT_TEAM_COUNT,
  DeployableKind,
  DeployableSnapshot,
  DoorSnapshot,
  DroneKind,
  DroneSnapshot,
  FireZoneSnapshot,
  GrenadeKind,
  MatchMode,
  MatchObjectiveState,
  OpticKind,
  ProjectileSnapshot,
  ROLE_WEAPONS,
  SmokeCloudSnapshot,
  SoldierAIState,
  SoldierRole,
  SoldierSnapshot,
  SoldierWounds,
  SQUAD_ROLE_PATTERN,
  SQUAD_ROSTER,
  SquadCustomProfile,
  StreakKind,
  TacticalActionKind,
  Vec2,
  WEAPON_CATALOG,
  WeaponId,
  WeaponSpec,
  WeatherMode,
} from '../shared/types.ts';
import { ARENA_NN_INPUTS, ArenaBrain } from './arenaNeural.ts';
import { ArenaNavGrid } from './arenaNav.ts';
import { getMapElevationAt } from './arenaMaps.ts';
import {
  BOMB_DEFUSE_SECONDS,
  BOMB_FUSE_SECONDS,
  createInitialObjectives,
  DOMINATION_TARGET_SCORE,
} from './matchObjectives.ts';

/**
 * EvoArena — Motor Táctico Headless (60 Hz) estilo Ready or Not
 * - 3 Escuadrones x 5 Operadores con armas reales, munición FMJ/AP/JHP, blindaje (casco + placa),
 *   heridas localizadas, sangrado, supresión, rebote/penetración balística, flashbangs y 6 rachas tácticas.
 * - Anillo de cierre progresivo tras 32 s para evitar empates pasivos.
 */

const DT = 1 / 60;
const SQUAD_RADIO_RANGE = 520;
const SQUAD_RADIO_DELAY = 0.25;
const RECON_SCAN_RADIUS = 420;
const EMP_JAMMER_RADIUS = 220;
const SOLDIER_RADIUS = 13;
const WALL_RAY_ANGLES = [-1.0472, -0.349066, 0.349066, 1.0472]; // -60°, -20°, +20°, +60°
const MAX_RAY_RANGE = 220;
const RING_START_SEC = 32;
const RING_MIN_RADIUS = 0;
const GRENADE_G = 540;

interface RoleStats {
  maxHp: number;
  maxArmor: number;
  maxHelmet: number;
  speed: number;
  meleeDmg: number;
  grenadeLoadout: GrenadeKind[];
}

const ROLE_CONFIG: Record<SoldierRole, RoleStats> = {
  assault: {
    maxHp: 115,
    maxArmor: 65,
    maxHelmet: 40,
    speed: 162,
    meleeDmg: 22,
    grenadeLoadout: ['frag', 'flashbang', 'smoke'],
  },
  sniper: {
    maxHp: 85,
    maxArmor: 35,
    maxHelmet: 28,
    speed: 142,
    meleeDmg: 16,
    grenadeLoadout: ['smoke', 'emp'],
  },
  medic: {
    maxHp: 105,
    maxArmor: 45,
    maxHelmet: 32,
    speed: 170,
    meleeDmg: 18,
    grenadeLoadout: ['smoke', 'flashbang'],
  },
  cqb: {
    maxHp: 138,
    maxArmor: 75,
    maxHelmet: 45,
    speed: 192,
    meleeDmg: 32,
    grenadeLoadout: ['flashbang', 'frag', 'emp'],
  },
};

const STREAK_TIER_1: StreakKind[] = [
  'recon_drone',
  'claymore_mine',
  'smoke_mortar',
  'supply_drop',
];

const STREAK_TIER_2: StreakKind[] = [
  'hunter_drone',
  'trophy_system',
  'kamikaze_drone',
  'field_medic',
  'sentry_turret',
  'emp_jammer',
];

const STREAK_TIER_3: StreakKind[] = [
  'airstrike',
  'napalm_mortar',
  'drone_swarm',
  'juggernaut',
  'reinforcement',
];

export interface PhysicsSoldier {
  id: number;
  team: number;
  role: SoldierRole;
  weaponId: WeaponId;
  ammoType: AmmoType;
  x: number;
  y: number;
  z: number;
  groundZ: number;
  vx: number;
  vy: number;
  angle: number;
  hp: number;
  maxHp: number;
  armor: number;
  maxArmor: number;
  helmet: number;
  maxHelmet: number;
  stamina: number;
  suppression: number;
  flinchTimer: number;
  flashedTimer: number;
  bleedRate: number;
  bandageTimer: number;
  downed: boolean;
  downedTimer: number;
  reviveProgress: number;
  downedById: number;
  downedWeapon: ArenaWeaponKind;
  braced: boolean;
  wounds: SoldierWounds;
  alive: boolean;
  fireCd: number;
  meleeCd: number;
  specialCd: number; // curación (medic)
  grenadeCd: number;
  firingTimer: number;
  meleeTimer: number;
  healTimer: number;
  throwTimer: number;
  reloadTimer: number;
  jumpTimer: number;
  jumpCd: number;
  stunTimer: number;
  ammo: number;
  maxAmmo: number;
  grenadeQueue: GrenadeKind[];
  inCover: boolean;
  aiming: boolean;
  crouching: boolean;
  jumping: boolean;
  reloading: boolean;
  kills: number;
  streak: number;
  damageDealt: number;
  healingDone: number;
  shotsFired: number;
  shotsHit: number;
  stallTicks: number;
  fitness: number;
  brain: ArenaBrain;
  rays: [number, number, number, number];
  inputsBuffer: Float64Array;
  aiState: SoldierAIState;
  aiPath: Vec2[];
  aiGoalX: number;
  aiGoalY: number;
  repathTimer: number;
  recoilBloom: number;
  hasShield: boolean;
  shieldHp: number;
  maxShieldHp: number;
  lightOn: boolean;
  tacticalAction: TacticalActionKind;
  opticKind: OpticKind;
  kickTimer: number;
  juggernautTimer: number;
  lastStreakKind?: StreakKind;
  lastEnemyId: number;
  lastEnemyX: number;
  lastEnemyY: number;
  lastEnemyTime: number;
  pendingGrenade?: {
    targetX: number;
    targetY: number;
    kind: GrenadeKind;
    timer: number;
  };
}

type ContactSource = 'direct' | 'squad_radio' | 'recon_drone';

interface ContactMemoryEntry {
  enemyId: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  seenAt: number;
  deliveredAt: number;
  team: number;
  source: ContactSource;
  reportedById: number;
  lastKnownHpRatio?: number;
  lastKnownRole?: SoldierRole;
}

interface SquadBlackboard {
  focusEnemyId: number;
  focusX: number;
  focusY: number;
  woundedAlly: PhysicsSoldier | null;
  downedAlly: PhysicsSoldier | null;
  hasRecon: boolean;
  contacts: Map<number, ContactMemoryEntry>;
  suppressorId: number;
  flankerId: number;
  breacherId: number;
  breachDoorId: number;
}

interface ActiveProjectile {
  id: number;
  ownerId: number;
  team: number;
  kind: 'bullet' | 'sniper' | 'grenade' | 'drone' | 'rocket';
  grenadeType?: GrenadeKind;
  ammoType?: AmmoType;
  weaponId?: WeaponId;
  weapon: ArenaWeaponKind;
  penetration?: number;
  bleedChance?: number;
  ricocheted?: boolean;
  penetrated?: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  damage: number;
  distLeft: number;
  fuse: number;
}

interface ActiveSmokeCloud {
  id: number;
  x: number;
  y: number;
  radius: number;
  ttl: number;
  team: number;
}

interface ActiveDrone {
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
  ttl: number;
  fireCd: number;
  firingTimer: number;
  stunTimer: number;
  orbitPhase: number;
}

interface ActiveDeployable {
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
  fireCd: number;
  activeTimer: number;
  stunTimer: number;
  usesLeft: number;
}

interface ActiveAirstrike {
  id: number;
  ownerId: number;
  team: number;
  kind: AirstrikeKind;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  radius: number;
  phase: 'warning' | 'striking';
  timer: number;
  duration: number;
  bombsDropped: number;
}

interface ActiveFireZone {
  id: number;
  ownerId: number;
  team: number;
  x: number;
  y: number;
  radius: number;
  ttl: number;
  tickCd: number;
}

export interface ArenaTickResult {
  winnerTeam: number | null;
  finishTimeMs: number;
  aliveTeams: number;
  mvpName: string;
}

const JUMP_DURATION = 0.48;
const JUMP_COOLDOWN = 1.65;

function normalizeAngle(a: number): number {
  let res = a;
  while (res > Math.PI) res -= Math.PI * 2;
  while (res < -Math.PI) res += Math.PI * 2;
  return res;
}

interface RayRectHit {
  tEnter: number;
  tExit: number;
  nx: number;
  ny: number;
}

function segmentRectHitDetail(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  ob: ArenaObstacle
): RayRectHit | null {
  const dx = x2 - x1;
  const dy = y2 - y1;
  let tmin = 0;
  let tmax = 1;
  let nx = 0;
  let ny = 0;

  if (Math.abs(dx) < 1e-8) {
    if (x1 < ob.x || x1 > ob.x + ob.w) return null;
  } else {
    const invD = 1 / dx;
    let t1 = (ob.x - x1) * invD;
    let t2 = (ob.x + ob.w - x1) * invD;
    let edgeNx = -1;
    if (t1 > t2) {
      [t1, t2] = [t2, t1];
      edgeNx = 1;
    }
    if (t1 > tmin) {
      tmin = t1;
      nx = edgeNx;
      ny = 0;
    }
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }

  if (Math.abs(dy) < 1e-8) {
    if (y1 < ob.y || y1 > ob.y + ob.h) return null;
  } else {
    const invD = 1 / dy;
    let t1 = (ob.y - y1) * invD;
    let t2 = (ob.y + ob.h - y1) * invD;
    let edgeNy = -1;
    if (t1 > t2) {
      [t1, t2] = [t2, t1];
      edgeNy = 1;
    }
    if (t1 > tmin) {
      tmin = t1;
      nx = 0;
      ny = edgeNy;
    }
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }

  if (nx === 0 && ny === 0) {
    nx = Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? -1 : 1) : 0;
    ny = nx === 0 ? (dy > 0 ? -1 : 1) : 0;
  }
  return { tEnter: tmin, tExit: tmax, nx, ny };
}

function segmentIntersectsRect(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  ob: ArenaObstacle
): number | null {
  const hit = segmentRectHitDetail(x1, y1, x2, y2, ob);
  return hit ? hit.tEnter : null;
}

function segmentIntersectsCircle(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  cx: number,
  cy: number,
  radius: number
): boolean {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((cx - x1) * dx + (cy - y1) * dy) / lenSq));
  const closestX = x1 + dx * t;
  const closestY = y1 + dy * t;
  return Math.hypot(cx - closestX, cy - closestY) <= radius;
}

function getDoorSegment(d: ArenaDoor): { x1: number; y1: number; x2: number; y2: number; nx: number; ny: number } {
  const ang = d.baseAngle + d.swingDir * d.openAngle * (Math.PI * 0.56);
  const cos = Math.cos(ang);
  const sin = Math.sin(ang);
  return {
    x1: d.x,
    y1: d.y,
    x2: d.x + cos * d.length,
    y2: d.y + sin * d.length,
    nx: -sin,
    ny: cos,
  };
}

function segmentsIntersectT(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  x3: number,
  y3: number,
  x4: number,
  y4: number
): number | null {
  const rdx = x2 - x1;
  const rdy = y2 - y1;
  const sdx = x4 - x3;
  const sdy = y4 - y3;
  const denom = rdx * sdy - rdy * sdx;
  if (Math.abs(denom) < 1e-6) return null;
  const qpx = x3 - x1;
  const qpy = y3 - y1;
  const t = (qpx * sdy - qpy * sdx) / denom;
  const u = (qpx * rdy - qpy * rdx) / denom;
  if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return t;
  return null;
}

function getOpticKindForWeapon(weaponId: WeaponId): OpticKind {
  const spec = WEAPON_CATALOG[weaponId];
  if (!spec) return 'holo';
  if (spec.weaponClass === 'sniper') return 'scope';
  if (spec.weaponClass === 'dmr') return weaponId === 'vss' ? 'holo' : 'scope';
  if (
    spec.weaponClass === 'battle_rifle' ||
    spec.weaponClass === 'lmg' ||
    weaponId === 'mk18' ||
    weaponId === 'm4a1' ||
    weaponId === 'ak103'
  ) {
    return 'acog';
  }
  if (spec.weaponClass === 'pistol' || weaponId === 'm870' || spec.weaponClass === 'launcher') {
    return 'iron';
  }
  return 'holo';
}

export function hasLineOfSight(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  obstacles: ArenaObstacle[],
  smokeClouds: ActiveSmokeCloud[] = [],
  doors: ArenaDoor[] = []
): boolean {
  for (let i = 0; i < obstacles.length; i++) {
    if (obstacles[i].destroyed) continue;
    if (segmentIntersectsRect(x1, y1, x2, y2, obstacles[i]) !== null) {
      return false;
    }
  }
  for (let i = 0; i < doors.length; i++) {
    const d = doors[i];
    if (d.state === 'open' || d.state === 'breached' || d.openAngle >= 0.45) continue;
    const seg = getDoorSegment(d);
    if (segmentsIntersectT(x1, y1, x2, y2, seg.x1, seg.y1, seg.x2, seg.y2) !== null) {
      return false;
    }
  }
  for (let i = 0; i < smokeClouds.length; i++) {
    const sm = smokeClouds[i];
    if (segmentIntersectsCircle(x1, y1, x2, y2, sm.x, sm.y, sm.radius * 0.88)) {
      return false;
    }
  }
  return true;
}

function hasTallObstacleBlocking(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  obstacles: ArenaObstacle[]
): boolean {
  for (let i = 0; i < obstacles.length; i++) {
    const ob = obstacles[i];
    if (ob.destroyed || (ob.kind !== 'wall' && ob.kind !== 'pillar')) continue;
    if (segmentIntersectsRect(x1, y1, x2, y2, ob) !== null) {
      return true;
    }
  }
  return false;
}

function isInSmoke(x: number, y: number, smokeClouds: ActiveSmokeCloud[]): boolean {
  for (let i = 0; i < smokeClouds.length; i++) {
    const sm = smokeClouds[i];
    if (Math.hypot(x - sm.x, y - sm.y) <= sm.radius) {
      return true;
    }
  }
  return false;
}

function castObstacleRay(
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  map: ArenaMapData
): number {
  const ex = ox + dx * MAX_RAY_RANGE;
  const ey = oy + dy * MAX_RAY_RANGE;
  let bestT = 1.0;

  if (dx < -1e-6) bestT = Math.min(bestT, (20 - ox) / (dx * MAX_RAY_RANGE));
  if (dx > 1e-6) bestT = Math.min(bestT, (map.width - 20 - ox) / (dx * MAX_RAY_RANGE));
  if (dy < -1e-6) bestT = Math.min(bestT, (20 - oy) / (dy * MAX_RAY_RANGE));
  if (dy > 1e-6) bestT = Math.min(bestT, (map.height - 20 - oy) / (dy * MAX_RAY_RANGE));

  for (let i = 0; i < map.obstacles.length; i++) {
    const ob = map.obstacles[i];
    if (ob.destroyed) continue;
    const t = segmentIntersectsRect(ox, oy, ex, ey, ob);
    if (t !== null && t < bestT) {
      bestT = t;
    }
  }

  return Math.max(0, Math.min(1, bestT));
}

function resolveCircleRect(
  s: { x: number; y: number; z?: number; groundZ?: number },
  r: number,
  ob: ArenaObstacle
): void {
  if (ob.destroyed) return;
  // Al saltar sobre el suelo actual, los soldados pueden sortear barricadas bajas y cajas
  const relZ = (s.z ?? 0) - (s.groundZ ?? 0);
  if (relZ > 6 && (ob.kind === 'cover' || ob.kind === 'crate')) return;
  const closestX = Math.max(ob.x, Math.min(s.x, ob.x + ob.w));
  const closestY = Math.max(ob.y, Math.min(s.y, ob.y + ob.h));
  const dx = s.x - closestX;
  const dy = s.y - closestY;
  const dSq = dx * dx + dy * dy;
  if (dSq >= r * r) return;

  if (dSq > 1e-6) {
    const d = Math.sqrt(dSq);
    const push = r - d;
    s.x += (dx / d) * push;
    s.y += (dy / d) * push;
  } else {
    const left = s.x - ob.x;
    const right = ob.x + ob.w - s.x;
    const top = s.y - ob.y;
    const bottom = ob.y + ob.h - s.y;
    const minSide = Math.min(left, right, top, bottom);
    if (minSide === left) s.x = ob.x - r;
    else if (minSide === right) s.x = ob.x + ob.w + r;
    else if (minSide === top) s.y = ob.y - r;
    else s.y = ob.y + ob.h + r;
  }
}

export class ArenaPhysicsEngine {
  public readonly soldiers: PhysicsSoldier[] = [];
  public projectiles: ActiveProjectile[] = [];
  public smokeClouds: ActiveSmokeCloud[] = [];
  public drones: ActiveDrone[] = [];
  public deployables: ActiveDeployable[] = [];
  public airstrikes: ActiveAirstrike[] = [];
  public fireZones: ActiveFireZone[] = [];
  public doors: ArenaDoor[] = [];
  public pendingEvents: ArenaEventSnapshot[] = [];
  public map: ArenaMapData;
  public weather: WeatherMode;
  public teamCount = DEFAULT_TEAM_COUNT;
  public elapsedTime = 0;
  public zoneRadius = 960;
  public navGrid: ArenaNavGrid;
  private squadBlackboards: SquadBlackboard[] = [];
  private navDirty = false;
  private doorNavDirty = false;
  private nextProjId = 1;
  private nextSmokeId = 1;
  private nextDroneId = 1;
  private nextDeployableId = 1;
  private nextAirstrikeId = 1;
  private nextFireZoneId = 1;
  private nextEventSeq = 1;
  private reinforcedTeams = new Set<number>();
  public matchMode: MatchMode = 'elimination';
  public objectives: MatchObjectiveState | null = null;
  public squadProfiles: SquadCustomProfile[] = [];
  private dominationScoreAccum: number[] = [];

  constructor(
    map: ArenaMapData,
    weather: WeatherMode,
    brains?: ArenaBrain[],
    arenaSubMode: ArenaSubMode = 'rookie'
  ) {
    this.map = map;
    this.weather = weather;
    this.navGrid = new ArenaNavGrid(map);
    this.reset(map, weather, brains, arenaSubMode);
  }

  private getWeaponSpec(s: PhysicsSoldier): WeaponSpec {
    return WEAPON_CATALOG[s.weaponId];
  }

  private weaponClassToEventWeapon(spec: WeaponSpec): ArenaWeaponKind {
    if (spec.weaponClass === 'shotgun') return 'shotgun';
    if (spec.weaponClass === 'pistol') return 'pistol';
    return spec.weaponClass;
  }

  private pushEvent(
    kind: ArenaEventKind,
    x: number,
    y: number,
    team: number,
    radius: number,
    actorId: number,
    targetId: number,
    weapon?: ArenaWeaponKind
  ): void {
    this.pendingEvents.push({
      seq: this.nextEventSeq++,
      timeMs: Math.round(this.elapsedTime * 1000),
      kind,
      x,
      y,
      team,
      radius,
      actorId,
      targetId,
      weapon,
    });
  }

  public startReload(s: PhysicsSoldier): boolean {
    if (!s.alive || s.downed || s.reloading || s.stunTimer > 0 || s.flashedTimer > 0 || s.ammo >= s.maxAmmo) {
      return false;
    }
    const spec = this.getWeaponSpec(s);
    s.reloading = true;
    s.aiming = false;
    s.reloadTimer = spec.reloadTime * (s.wounds.arms ? 1.35 : 1.0);
    this.pushEvent('reload', s.x, s.y, s.team, 18, s.id, -1, this.weaponClassToEventWeapon(spec));
    return true;
  }

  public triggerJump(s: PhysicsSoldier): boolean {
    if (!s.alive || s.downed || s.jumping || s.jumpCd > 0 || s.stunTimer > 0 || s.wounds.legs || s.stamina < 16) {
      return false;
    }
    s.jumping = true;
    s.crouching = false;
    s.aiming = false;
    s.braced = false;
    s.stamina = Math.max(0, s.stamina - 16);
    s.jumpTimer = JUMP_DURATION;
    s.jumpCd = JUMP_COOLDOWN;
    return true;
  }

  public startGrenadeWindup(
    s: PhysicsSoldier,
    targetX: number,
    targetY: number,
    kind: GrenadeKind
  ): boolean {
    if (!s.alive || s.downed || s.stunTimer > 0 || s.flashedTimer > 0 || s.pendingGrenade || s.reloading) {
      return false;
    }
    if (!s.grenadeQueue.includes(kind) && s.grenadeQueue.length === 0) return false;
    s.aiming = false;
    s.throwTimer = 0.42;
    s.pendingGrenade = {
      targetX: Math.max(28, Math.min(this.map.width - 28, targetX)),
      targetY: Math.max(28, Math.min(this.map.height - 28, targetY)),
      kind,
      timer: 0.14,
    };
    return true;
  }

  public throwGrenade(
    s: PhysicsSoldier,
    targetX: number,
    targetY: number,
    forcedType?: GrenadeKind
  ): GrenadeKind | null {
    if (!s.alive || s.downed || s.stunTimer > 0) return null;
    let gIdx = forcedType ? s.grenadeQueue.indexOf(forcedType) : 0;
    if (gIdx < 0) gIdx = 0;
    if (s.grenadeQueue.length === 0 && !forcedType) return null;

    const grenadeType: GrenadeKind =
      s.grenadeQueue.length > 0 ? s.grenadeQueue.splice(gIdx, 1)[0] : (forcedType as GrenadeKind);
    const clampedTx = Math.max(28, Math.min(this.map.width - 28, targetX));
    const clampedTy = Math.max(28, Math.min(this.map.height - 28, targetY));
    const dist = Math.hypot(clampedTx - s.x, clampedTy - s.y);
    const gAng = Math.atan2(clampedTy - s.y, clampedTx - s.x);

    const startZ = s.z + 25;
    const targetGroundZ = getMapElevationAt(this.map, clampedTx, clampedTy) + 3;
    const flightTime = Math.max(0.46, Math.min(1.05, dist / 285));
    const deltaZ = targetGroundZ - startZ;
    const initVz = (deltaZ + 0.5 * GRENADE_G * flightTime * flightTime) / flightTime;
    const horizSpd = Math.min(340, Math.max(85, dist / flightTime));

    const baseFuse =
      grenadeType === 'flashbang'
        ? 0.78
        : grenadeType === 'smoke'
          ? 0.95
          : grenadeType === 'emp'
            ? 1.05
            : 1.25;
    const fuse =
      grenadeType === 'flashbang'
        ? Math.max(baseFuse, Math.min(1.18, flightTime + 0.14))
        : Math.max(baseFuse, Math.min(1.5, flightTime + 0.24));

    s.throwTimer = Math.max(s.throwTimer, 0.28);
    s.aiming = false;

    this.projectiles.push({
      id: this.nextProjId++,
      ownerId: s.id,
      team: s.team,
      kind: 'grenade',
      grenadeType,
      ammoType: 'fmj',
      weapon: grenadeType,
      penetration: 0,
      bleedChance: 0,
      ricocheted: false,
      penetrated: false,
      x: s.x + Math.cos(gAng) * 14,
      y: s.y + Math.sin(gAng) * 14,
      z: startZ,
      vx: Math.cos(gAng) * horizSpd,
      vy: Math.sin(gAng) * horizSpd,
      vz: initVz,
      damage: grenadeType === 'frag' ? 135 : grenadeType === 'emp' ? 18 : 0,
      distLeft: 999,
      fuse,
    });
    this.pushEvent('grenade', s.x, s.y, s.team, 22, s.id, -1, grenadeType);
    return grenadeType;
  }

  private hasStandingTeammate(s: PhysicsSoldier): boolean {
    for (let i = 0; i < this.soldiers.length; i++) {
      const ally = this.soldiers[i];
      if (ally.id !== s.id && ally.team === s.team && ally.alive && !ally.downed) {
        return true;
      }
    }
    return false;
  }

  private markSoldierDead(victim: PhysicsSoldier): void {
    victim.hp = 0;
    victim.alive = false;
    victim.downed = false;
    victim.downedTimer = 0;
    victim.reviveProgress = 0;
    victim.bleedRate = 0;
    victim.bandageTimer = 0;
    victim.reloading = false;
    victim.reloadTimer = 0;
    victim.aiming = false;
    victim.braced = false;
    victim.jumping = false;
    victim.jumpTimer = 0;
    victim.firingTimer = 0;
    victim.healTimer = 0;
    victim.meleeTimer = 0;
    victim.stunTimer = 0;
    victim.flashedTimer = 0;
    victim.flinchTimer = 0;
    victim.throwTimer = 0;
    victim.pendingGrenade = undefined;
    victim.recoilBloom = 0;
  }

  private markSoldierDowned(
    victim: PhysicsSoldier,
    attacker: PhysicsSoldier | null,
    weapon: ArenaWeaponKind
  ): void {
    victim.hp = 0;
    victim.alive = true;
    victim.downed = true;
    victim.downedTimer = 11.0;
    victim.reviveProgress = 0;
    victim.downedById = attacker && attacker.team !== victim.team ? attacker.id : -1;
    victim.downedWeapon = weapon;
    victim.bleedRate = 0;
    victim.bandageTimer = 0;
    victim.reloading = false;
    victim.reloadTimer = 0;
    victim.aiming = false;
    victim.braced = false;
    victim.crouching = true;
    victim.jumping = false;
    victim.jumpTimer = 0;
    victim.firingTimer = 0;
    victim.healTimer = 0;
    victim.meleeTimer = 0;
    victim.throwTimer = 0;
    victim.pendingGrenade = undefined;
    victim.recoilBloom = 0;
    this.pushEvent('downed', victim.x, victim.y, victim.team, 22, attacker ? attacker.id : -1, victim.id, weapon);
  }

  private handleDefeatOrDowned(
    attacker: PhysicsSoldier | null,
    victim: PhysicsSoldier,
    weapon: ArenaWeaponKind,
    eventTeam: number,
    forceLethal: boolean
  ): void {
    if (victim.hp > 0) return;
    const overkill = victim.hp <= -12;
    if (forceLethal || victim.downed || overkill || !this.hasStandingTeammate(victim)) {
      this.registerKill(attacker, victim, weapon, eventTeam);
    } else {
      this.markSoldierDowned(victim, attacker, weapon);
    }
  }

  private registerKill(
    killer: PhysicsSoldier | null,
    victim: PhysicsSoldier,
    weapon: ArenaWeaponKind,
    eventTeam: number
  ): void {
    this.markSoldierDead(victim);
    this.navGrid.stampInfluence(victim.x, victim.y, 145, 2.8);
    const validKill = Boolean(killer && killer.team !== victim.team);
    const actorId = validKill && killer ? killer.id : -1;
    if (validKill && killer) {
      killer.kills += 1;
      killer.streak += 1;
      if (this.objectives && this.objectives.firstBloodTeam < 0) {
        this.objectives.firstBloodTeam = killer.team;
        this.objectives.firstBloodSoldierId = killer.id;
      }
    }
    this.pushEvent('kill', victim.x, victim.y, eventTeam, 24, actorId, victim.id, weapon);
    if (validKill && killer) {
      this.maybeTriggerKillstreak(killer);
    }
  }

  public maybeTriggerKillstreak(s: PhysicsSoldier): StreakKind | null {
    if (s.streak < 2) return null;
    const kind = this.pickKillstreakForSoldier(s);
    s.lastStreakKind = kind;
    this.triggerKillstreak(s, kind);
    return kind;
  }

  public pickKillstreakForSoldier(s: PhysicsSoldier): StreakKind {
    const basePool =
      s.streak <= 3 ? STREAK_TIER_1 : s.streak <= 5 ? STREAK_TIER_2 : STREAK_TIER_3;

    // Context metrics for light tactical weighting
    let woundedAllies = 0;
    let deadAllies = 0;
    let enemyCount = 0;
    let closeEnemies = 0;
    for (let i = 0; i < this.soldiers.length; i++) {
      const o = this.soldiers[i];
      if (o.team === s.team) {
        if (!o.alive) deadAllies++;
        else if (o.downed || o.hp < o.maxHp * 0.65 || o.bleedRate > 0) woundedAllies++;
      } else if (o.alive) {
        enemyCount++;
        if (Math.hypot(o.x - s.x, o.y - s.y) < 340) closeEnemies++;
      }
    }

    const activeTrophies = this.deployables.filter(
      (d) => d.team === s.team && d.kind === 'trophy_system'
    ).length;
    const activeClaymores = this.deployables.filter(
      (d) => d.team === s.team && d.kind === 'claymore_mine'
    ).length;

    const candidates: Array<{ kind: StreakKind; weight: number }> = [];
    for (const kind of basePool) {
      if (basePool.length > 1 && kind === s.lastStreakKind) continue;
      if (kind === 'trophy_system' && activeTrophies >= 1) continue;
      if (kind === 'claymore_mine' && activeClaymores >= 2) continue;
      if (kind === 'reinforcement' && (this.reinforcedTeams.has(s.team) || deadAllies === 0)) continue;

      let w = 1.0;
      if (kind === 'field_medic' || kind === 'supply_drop') {
        w += woundedAllies * 0.35;
      } else if (kind === 'reinforcement') {
        w += deadAllies * 0.45;
      } else if (kind === 'napalm_mortar' || kind === 'airstrike' || kind === 'drone_swarm') {
        w += enemyCount >= 3 ? 0.4 : 0;
      } else if (kind === 'kamikaze_drone' || kind === 'claymore_mine') {
        w += closeEnemies >= 1 ? 0.35 : 0;
      } else if (kind === 'juggernaut' && s.hp < s.maxHp * 0.7) {
        w += 0.45;
      }
      candidates.push({ kind, weight: w });
    }

    if (candidates.length === 0) {
      return basePool.find((k) => k !== s.lastStreakKind) ?? basePool[0];
    }

    let totalWeight = 0;
    for (const c of candidates) totalWeight += c.weight;
    let roll = Math.random() * totalWeight;
    for (const c of candidates) {
      roll -= c.weight;
      if (roll <= 0) return c.kind;
    }
    return candidates[candidates.length - 1].kind;
  }

  public triggerKillstreak(s: PhysicsSoldier, kind: StreakKind): void {
    if (kind === 'recon_drone' || kind === 'hunter_drone' || kind === 'kamikaze_drone') {
      const dKind: DroneKind =
        kind === 'recon_drone' ? 'recon' : kind === 'hunter_drone' ? 'hunter' : 'kamikaze';
      const maxHp = dKind === 'recon' ? 70 : dKind === 'hunter' ? 55 : 40;
      const offsetAng = Math.random() * Math.PI * 2;
      const dx = Math.max(40, Math.min(this.map.width - 40, s.x + Math.cos(offsetAng) * 28));
      const dy = Math.max(40, Math.min(this.map.height - 40, s.y + Math.sin(offsetAng) * 28));

      this.drones.push({
        id: this.nextDroneId++,
        ownerId: s.id,
        team: s.team,
        kind: dKind,
        x: dx,
        y: dy,
        z: dKind === 'kamikaze' ? 30 : 38,
        angle: s.angle,
        hp: maxHp,
        maxHp,
        ttl: dKind === 'recon' ? 13.0 : dKind === 'hunter' ? 10.0 : 8.5,
        fireCd: 0.35,
        firingTimer: 0,
        stunTimer: 0,
        orbitPhase: Math.random() * Math.PI * 2,
      });

      if (dKind === 'kamikaze') {
        this.pushEvent('streak_kamikaze', dx, dy, s.team, 98, s.id, -1, 'drone');
      } else {
        this.pushEvent(
          'streak_drone',
          dx,
          dy,
          s.team,
          dKind === 'hunter' ? 2 : 1,
          s.id,
          -1,
          'drone'
        );
      }
      return;
    }

    if (kind === 'drone_swarm') {
      for (let k = 0; k < 3; k++) {
        const ang = s.angle + (k - 1) * 1.15;
        const dx = Math.max(40, Math.min(this.map.width - 40, s.x + Math.cos(ang) * 34));
        const dy = Math.max(40, Math.min(this.map.height - 40, s.y + Math.sin(ang) * 34));
        this.drones.push({
          id: this.nextDroneId++,
          ownerId: s.id,
          team: s.team,
          kind: 'swarm',
          x: dx,
          y: dy,
          z: 36 + k * 4,
          angle: s.angle,
          hp: 34,
          maxHp: 34,
          ttl: 11.0,
          fireCd: 0.25 + k * 0.1,
          firingTimer: 0,
          stunTimer: 0,
          orbitPhase: (k * Math.PI * 2) / 3,
        });
      }
      this.pushEvent('streak_swarm', s.x, s.y, s.team, 3, s.id, -1, 'drone');
      return;
    }

    if (kind === 'juggernaut') {
      s.juggernautTimer = 16.0;
      s.hp = Math.min(s.maxHp, s.hp + 45);
      s.armor = s.maxArmor;
      s.helmet = s.maxHelmet;
      s.bleedRate = 0;
      s.wounds.head = false;
      s.wounds.torso = false;
      s.wounds.arms = false;
      s.wounds.legs = false;
      s.ammo = s.maxAmmo;
      s.suppression = 0;
      this.pushEvent('streak_juggernaut', s.x, s.y, s.team, 64, s.id, s.id);
      return;
    }

    if (kind === 'reinforcement') {
      const deadAlly = this.soldiers.find((o) => o.team === s.team && !o.alive);
      if (deadAlly) {
        this.reinforcedTeams.add(s.team);
        const rx = Math.max(44, Math.min(this.map.width - 44, s.x - Math.cos(s.angle) * 34));
        const ry = Math.max(44, Math.min(this.map.height - 44, s.y - Math.sin(s.angle) * 34));
        deadAlly.alive = true;
        deadAlly.downed = false;
        deadAlly.downedTimer = 0;
        deadAlly.reviveProgress = 0;
        deadAlly.x = rx;
        deadAlly.y = ry;
        deadAlly.z = getMapElevationAt(this.map, rx, ry);
        deadAlly.groundZ = deadAlly.z;
        deadAlly.vx = 0;
        deadAlly.vy = 0;
        deadAlly.hp = Math.round(deadAlly.maxHp * 0.85);
        deadAlly.armor = deadAlly.maxArmor;
        deadAlly.helmet = deadAlly.maxHelmet;
        deadAlly.bleedRate = 0;
        deadAlly.stunTimer = 0;
        deadAlly.flashedTimer = 0;
        deadAlly.suppression = 0;
        deadAlly.wounds = { head: false, torso: false, arms: false, legs: false };
        deadAlly.ammo = deadAlly.maxAmmo;
        deadAlly.streak = 0;
        deadAlly.aiPath = [];
        deadAlly.aiState = 'advance';
        this.pushEvent('streak_reinforce', rx, ry, s.team, 56, s.id, deadAlly.id);
        return;
      }
      // Fallback if everyone in squad is alive: grant tactical supply drop
      this.triggerKillstreak(s, 'supply_drop');
      return;
    }

    if (
      kind === 'sentry_turret' ||
      kind === 'supply_drop' ||
      kind === 'emp_jammer' ||
      kind === 'trophy_system' ||
      kind === 'claymore_mine' ||
      kind === 'field_medic'
    ) {
      const offsetDist = kind === 'sentry_turret' || kind === 'claymore_mine' ? 26 : 22;
      const offsetAng =
        kind === 'sentry_turret' || kind === 'claymore_mine' ? s.angle : s.angle + Math.PI * 0.5;
      const tx = Math.max(36, Math.min(this.map.width - 36, s.x + Math.cos(offsetAng) * offsetDist));
      const ty = Math.max(36, Math.min(this.map.height - 36, s.y + Math.sin(offsetAng) * offsetDist));
      const tz = getMapElevationAt(this.map, tx, ty);
      const maxHp =
        kind === 'supply_drop'
          ? 130
          : kind === 'sentry_turret'
            ? 110
            : kind === 'claymore_mine'
              ? 45
              : kind === 'trophy_system'
                ? 85
                : kind === 'field_medic'
                  ? 95
                  : 90;
      const ttl =
        kind === 'supply_drop'
          ? 22
          : kind === 'claymore_mine'
            ? 45
            : kind === 'sentry_turret' || kind === 'trophy_system' || kind === 'field_medic'
              ? 18
              : 14;
      const usesLeft =
        kind === 'supply_drop'
          ? 4
          : kind === 'trophy_system'
            ? 4
            : kind === 'field_medic'
              ? 6
              : kind === 'claymore_mine'
                ? 1
                : 0;
      this.deployables.push({
        id: this.nextDeployableId++,
        ownerId: s.id,
        team: s.team,
        kind,
        x: tx,
        y: ty,
        z: tz,
        angle: s.angle,
        hp: maxHp,
        maxHp,
        ttl,
        fireCd: kind === 'claymore_mine' ? 0.6 : 0.35,
        activeTimer: kind === 'emp_jammer' ? 14 : kind === 'trophy_system' ? 18 : 0,
        stunTimer: 0,
        usesLeft,
      });
      if (kind === 'sentry_turret') {
        this.pushEvent('streak_sentry', tx, ty, s.team, 360, s.id, -1, 'sentry');
      } else if (kind === 'supply_drop') {
        this.pushEvent('streak_supply', tx, ty, s.team, 48, s.id, -1);
      } else if (kind === 'emp_jammer') {
        this.pushEvent('streak_jammer', tx, ty, s.team, 220, s.id, -1, 'jammer');
      } else if (kind === 'trophy_system') {
        this.pushEvent('streak_trophy', tx, ty, s.team, 165, s.id, -1);
      } else if (kind === 'claymore_mine') {
        this.pushEvent('streak_claymore', tx, ty, s.team, 95, s.id, -1, 'claymore');
      } else if (kind === 'field_medic') {
        this.pushEvent('streak_medic', tx, ty, s.team, 105, s.id, -1);
      }
      return;
    }

    // Bombardeo / Mortero táctico (HE clásico, humo o napalm)
    const strikeKind: AirstrikeKind =
      kind === 'smoke_mortar' ? 'smoke' : kind === 'napalm_mortar' ? 'napalm' : 'he';
    let targetX = this.map.width * 0.5;
    let targetY = this.map.height * 0.5;
    let sweepAngle = Math.atan2(targetY - s.y, targetX - s.x);

    let bestCluster: PhysicsSoldier | null = null;
    let bestScore = -Infinity;
    for (let i = 0; i < this.soldiers.length; i++) {
      const cand = this.soldiers[i];
      if (!cand.alive || cand.team === s.team) continue;
      let score = 0.5;
      for (let j = 0; j < this.soldiers.length; j++) {
        const other = this.soldiers[j];
        if (!other.alive) continue;
        const d = Math.hypot(other.x - cand.x, other.y - cand.y);
        if (other.team !== s.team) {
          if (d < 240) score += 1.0 - d / 260;
        } else if (d < 160 && strikeKind === 'he') {
          score -= 1.2 * (1 - d / 170);
        }
      }
      if (score > bestScore) {
        bestScore = score;
        bestCluster = cand;
      }
    }

    if (bestCluster) {
      let sumX = 0;
      let sumY = 0;
      let count = 0;
      let sxx = 0;
      let syy = 0;
      let sxy = 0;
      for (let j = 0; j < this.soldiers.length; j++) {
        const other = this.soldiers[j];
        if (!other.alive || other.team === s.team) continue;
        if (Math.hypot(other.x - bestCluster.x, other.y - bestCluster.y) <= 240) {
          sumX += other.x;
          sumY += other.y;
          count++;
        }
      }
      if (count > 0) {
        targetX = sumX / count;
        targetY = sumY / count;
        if (count >= 2) {
          for (let j = 0; j < this.soldiers.length; j++) {
            const other = this.soldiers[j];
            if (!other.alive || other.team === s.team) continue;
            if (Math.hypot(other.x - bestCluster.x, other.y - bestCluster.y) <= 240) {
              const dx = other.x - targetX;
              const dy = other.y - targetY;
              sxx += dx * dx;
              syy += dy * dy;
              sxy += dx * dy;
            }
          }
          if (sxx + syy > 25) {
            sweepAngle = 0.5 * Math.atan2(2 * sxy, sxx - syy);
          } else {
            sweepAngle = Math.atan2(targetY - s.y, targetX - s.x);
          }
        } else {
          sweepAngle = Math.atan2(targetY - s.y, targetX - s.x);
        }
      }
    }

    const halfLen = strikeKind === 'smoke' ? 125 : 155;
    const clampX = (x: number) => Math.max(48, Math.min(this.map.width - 48, x));
    const clampY = (y: number) => Math.max(48, Math.min(this.map.height - 48, y));
    const startX = clampX(targetX - Math.cos(sweepAngle) * halfLen);
    const startY = clampY(targetY - Math.sin(sweepAngle) * halfLen);
    const endX = clampX(targetX + Math.cos(sweepAngle) * halfLen);
    const endY = clampY(targetY + Math.sin(sweepAngle) * halfLen);
    const radius = strikeKind === 'smoke' ? 115 : strikeKind === 'napalm' ? 92 : 108;

    this.airstrikes.push({
      id: this.nextAirstrikeId++,
      ownerId: s.id,
      team: s.team,
      kind: strikeKind,
      startX,
      startY,
      endX,
      endY,
      radius,
      phase: 'warning',
      timer: strikeKind === 'smoke' ? 1.0 : 1.35,
      duration: strikeKind === 'smoke' ? 1.0 : 1.35,
      bombsDropped: 0,
    });

    if (strikeKind === 'smoke') {
      this.pushEvent('streak_smoke_mortar', targetX, targetY, s.team, radius, s.id, -1, 'smoke');
    } else if (strikeKind === 'napalm') {
      this.pushEvent('streak_napalm', targetX, targetY, s.team, radius, s.id, -1, 'napalm');
    } else {
      this.pushEvent('streak_airstrike', targetX, targetY, s.team, radius, s.id, -1, 'airstrike');
    }
  }

  private detonateGrenade(p: ActiveProjectile): void {
    const gType: GrenadeKind = p.grenadeType ?? 'frag';
    if (gType === 'smoke') {
      const radius = 122;
      this.smokeClouds.push({
        id: this.nextSmokeId++,
        x: p.x,
        y: p.y,
        radius,
        ttl: 6.5,
        team: p.team,
      });
      this.pushEvent('smoke', p.x, p.y, p.team, radius, p.ownerId, -1, 'smoke');
      return;
    }

    if (gType === 'flashbang') {
      const radius = 155;
      this.pushEvent('flash', p.x, p.y, p.team, radius, p.ownerId, -1, 'flashbang');
      const owner = p.ownerId >= 0 ? this.soldiers[p.ownerId] : null;
      for (let sIdx = 0; sIdx < this.soldiers.length; sIdx++) {
        const target = this.soldiers[sIdx];
        if (!target.alive || target.downed || target.team === p.team) continue;
        const d = Math.hypot(target.x - p.x, target.y - p.y);
        if (d <= radius && !hasTallObstacleBlocking(p.x, p.y, target.x, target.y, this.map.obstacles)) {
          const toFlashX = (p.x - target.x) / Math.max(1, d);
          const toFlashY = (p.y - target.y) / Math.max(1, d);
          const facingDot = Math.cos(target.angle) * toFlashX + Math.sin(target.angle) * toFlashY;
          const dur = facingDot > 0 ? 2.4 : 1.15;
          target.flashedTimer = Math.max(target.flashedTimer, dur);
          target.suppression = 100;
          target.aiming = false;
          target.braced = false;
          target.reloading = false;
          target.reloadTimer = 0;
          target.pendingGrenade = undefined;
          if (owner) owner.damageDealt += 12;
        }
      }
      return;
    }

    if (gType === 'emp') {
      const radius = 135;
      this.pushEvent('emp', p.x, p.y, p.team, radius, p.ownerId, -1, 'emp');
      const owner = p.ownerId >= 0 ? this.soldiers[p.ownerId] : null;
      for (let sIdx = 0; sIdx < this.soldiers.length; sIdx++) {
        const target = this.soldiers[sIdx];
        if (!target.alive || target.team === p.team) continue;
        const d = Math.hypot(target.x - p.x, target.y - p.y);
        if (d <= radius) {
          const dmg = Math.round(p.damage * Math.max(0.4, 1 - d / (radius + 15)));
          target.hp -= dmg;
          target.stunTimer = Math.max(target.stunTimer, 2.4);
          target.suppression = Math.min(100, target.suppression + 40);
          target.aiming = false;
          target.braced = false;
          target.reloading = false;
          target.reloadTimer = 0;
          if (owner) owner.damageDealt += dmg + 12;
          if (target.hp <= 0) {
            this.handleDefeatOrDowned(owner, target, 'emp', p.team, false);
          }
        }
      }
      // PEM también inutiliza o destruye drones y dispositivos enemigos en el radio
      for (let dIdx = this.drones.length - 1; dIdx >= 0; dIdx--) {
        const dr = this.drones[dIdx];
        if (dr.team === p.team) continue;
        if (Math.hypot(dr.x - p.x, dr.y - p.y) <= radius) {
          dr.hp -= 55;
          dr.stunTimer = Math.max(dr.stunTimer, 3.0);
          if (owner) owner.damageDealt += 35;
          if (dr.hp <= 0) {
            this.pushEvent('destroy', dr.x, dr.y, p.team, 26, p.ownerId, -1, 'emp');
            this.drones.splice(dIdx, 1);
          }
        }
      }
      for (let dpIdx = this.deployables.length - 1; dpIdx >= 0; dpIdx--) {
        const dp = this.deployables[dpIdx];
        if (dp.team === p.team || dp.kind === 'supply_drop') continue;
        if (Math.hypot(dp.x - p.x, dp.y - p.y) <= radius) {
          dp.hp -= 60;
          dp.stunTimer = Math.max(dp.stunTimer, 3.5);
          if (dp.hp <= 0) {
            this.pushEvent('destroy', dp.x, dp.y, p.team, 26, p.ownerId, -1, 'emp');
            this.deployables.splice(dpIdx, 1);
          }
        }
      }
      return;
    }

    this.triggerExplosion(p.x, p.y, p.team, 122, p.damage, p.ownerId, 'frag');
  }

  private triggerExplosion(
    ex: number,
    ey: number,
    team: number,
    radius: number,
    damage: number,
    ownerId: number,
    weapon: ArenaWeaponKind = 'frag'
  ): void {
    this.pushEvent('explosion', ex, ey, team, radius, ownerId, -1, weapon);
    this.navGrid.stampInfluence(ex, ey, radius + 35, 3.2);
    const owner = ownerId >= 0 ? this.soldiers[ownerId] : null;
    const isEnvironmentalBarrel = weapon === 'barrel';
    const isFrag = weapon === 'frag';
    const allowsFriendlyFire = isEnvironmentalBarrel || isFrag;

    for (let sIdx = 0; sIdx < this.soldiers.length; sIdx++) {
      const target = this.soldiers[sIdx];
      if (!target.alive) continue;
      // Las granadas frag y barriles aplican fuego amigo realista; drones, PEM y ataques aéreos no
      if (!allowsFriendlyFire && target.team === team) continue;
      const d = Math.hypot(target.x - ex, target.y - ey);
      if (d <= radius) {
        // Muros y pilares altos intactos protegen de la onda frag; la cobertura baja no la detiene
        if (isFrag && hasTallObstacleBlocking(ex, ey, target.x, target.y, this.map.obstacles)) {
          continue;
        }
        const falloff = isFrag
          ? d <= 52
            ? 1.0
            : Math.max(0.3, 1 - ((d - 52) / Math.max(1, radius - 52)) * 0.7)
          : Math.max(0.25, 1 - d / (radius + 10));
        const airMitigation = isFrag ? 1.0 : (target.z - target.groundZ) > 8 ? 0.65 : 1.0;
        const dmg = Math.round(damage * falloff * airMitigation);
        const armorAbsorbFactor = isFrag ? 0.16 : 0.35;
        const armorAbsorb =
          target.armor > 0 ? Math.min(target.armor * 0.4, Math.round(dmg * armorAbsorbFactor)) : 0;
        target.armor = Math.max(0, target.armor - armorAbsorb);
        const armorReductionMult = isFrag ? 0.4 : 0.6;
        const juggMult = target.juggernautTimer > 0 ? 0.6 : 1.0;
        const netDmg = Math.max(3, Math.round((dmg - Math.round(armorAbsorb * armorReductionMult)) * juggMult));
        target.hp -= netDmg;
        target.suppression = Math.min(100, target.suppression + (isFrag ? 75 : 55) * falloff);
        target.flinchTimer = Math.max(target.flinchTimer, isFrag ? 0.35 : 0.25);
        if (falloff > (isFrag ? 0.42 : 0.55)) {
          target.bleedRate = Math.min(6, target.bleedRate + (isFrag ? 2.2 : 1.4));
          target.wounds.torso = true;
        }
        // Onda expansiva física radial
        const bx = target.x - ex;
        const by = target.y - ey;
        const bLen = Math.hypot(bx, by);
        const nx = bLen > 0.001 ? bx / bLen : Math.cos(target.angle + Math.PI);
        const ny = bLen > 0.001 ? by / bLen : Math.sin(target.angle + Math.PI);
        const blastImpulse = (weapon === 'airstrike' ? 240 : isFrag ? 235 : 195) * falloff * (target.crouching ? 0.72 : 1.0);
        target.vx += nx * blastImpulse;
        target.vy += ny * blastImpulse;
        if (owner && target.team !== owner.team) owner.damageDealt += netDmg;
        if (target.hp <= 0) {
          const forceLethal =
            weapon === 'airstrike' || weapon === 'barrel' || (isFrag && d <= 52) || falloff > 0.72;
          this.handleDefeatOrDowned(owner, target, weapon, team, forceLethal);
        }
      }
    }

    for (let dpIdx = this.deployables.length - 1; dpIdx >= 0; dpIdx--) {
      const dp = this.deployables[dpIdx];
      if (!isEnvironmentalBarrel && dp.team === team) continue;
      if (Math.hypot(dp.x - ex, dp.y - ey) <= radius) {
        dp.hp -= Math.round(damage * 1.1);
        if (dp.hp <= 0) {
          this.pushEvent('destroy', dp.x, dp.y, team, 26, ownerId, -1, weapon);
          this.deployables.splice(dpIdx, 1);
        }
      }
    }

    for (let oIdx = 0; oIdx < this.map.obstacles.length; oIdx++) {
      const ob = this.map.obstacles[oIdx];
      if (ob.destroyed) continue;
      const obCenterX = ob.x + ob.w * 0.5;
      const obCenterY = ob.y + ob.h * 0.5;
      const d = Math.hypot(obCenterX - ex, obCenterY - ey);
      if (d <= radius + Math.max(ob.w, ob.h) * 0.5) {
        ob.hp -= Math.round(damage * 1.2);
        if (ob.hp <= 0 && !ob.destroyed) {
          ob.destroyed = true;
          this.navDirty = true;
          this.pushEvent(
            'destroy',
            obCenterX,
            obCenterY,
            team,
            Math.max(ob.w, ob.h),
            ownerId,
            -1,
            weapon
          );
          if (ob.kind === 'barrel') {
            this.triggerExplosion(obCenterX, obCenterY, team, 102, 62, ownerId, 'barrel');
          }
        }
      }
    }

    for (let dIdx = 0; dIdx < this.doors.length; dIdx++) {
      const d = this.doors[dIdx];
      if (d.state === 'breached') continue;
      const seg = getDoorSegment(d);
      const mx = (seg.x1 + seg.x2) * 0.5;
      const my = (seg.y1 + seg.y2) * 0.5;
      if (Math.hypot(mx - ex, my - ey) <= radius + d.length * 0.5) {
        d.hp = Math.max(0, d.hp - Math.round(damage * 1.45));
        if (d.hp <= 0) {
          d.state = 'breached';
          d.openAngle = 0.92;
          d.targetAngle = 0.92;
          this.doorNavDirty = true;
          this.pushEvent('door_breach', mx, my, team, d.length, ownerId, -1, weapon);
        }
      }
    }
  }

  private selectWeaponAndAmmo(
    role: SoldierRole,
    team: number,
    slot: number,
    seed: number
  ): { weaponId: WeaponId; ammoType: AmmoType } {
    const options = ROLE_WEAPONS[role];
    const weaponId = options[(team * 3 + slot * 5 + Math.abs(seed)) % options.length];
    const wClass = WEAPON_CATALOG[weaponId]?.weaponClass ?? 'rifle';
    let ammoType: AmmoType = 'fmj';
    const roll = (team * 5 + slot * 3 + Math.abs(seed)) % 3;
    if (wClass === 'sniper' || wClass === 'dmr' || wClass === 'battle_rifle' || wClass === 'lmg') {
      ammoType = roll === 1 ? 'fmj' : 'ap';
    } else if (weaponId === 'p90' || weaponId === 'mp7' || weaponId === 'deagle') {
      ammoType = roll === 2 ? 'fmj' : 'ap';
    } else if (
      wClass === 'shotgun' ||
      weaponId === 'vector' ||
      weaponId === 'ump45' ||
      weaponId === 'usp45' ||
      weaponId === 'famas'
    ) {
      ammoType = roll === 0 ? 'jhp' : 'fmj';
    } else {
      ammoType = roll === 0 ? 'fmj' : roll === 1 ? 'ap' : 'jhp';
    }
    return { weaponId, ammoType };
  }

  public reset(
    map: ArenaMapData,
    weather: WeatherMode,
    brains?: ArenaBrain[],
    arenaSubMode: ArenaSubMode = 'rookie'
  ): void {
    this.map = map;
    this.weather = weather;
    this.teamCount = clampTeamCount(map.teamCount ?? map.teamSpawns.length);
    this.elapsedTime = 0;
    this.zoneRadius = 960;
    this.soldiers.length = 0;
    this.projectiles = [];
    this.smokeClouds = [];
    this.drones = [];
    this.deployables = [];
    this.airstrikes = [];
    this.fireZones = [];
    this.pendingEvents = [];
    this.reinforcedTeams.clear();
    this.squadBlackboards = Array.from({ length: this.teamCount }, () => ({
      focusEnemyId: -1,
      focusX: 0,
      focusY: 0,
      woundedAlly: null,
      downedAlly: null,
      hasRecon: false,
      contacts: new Map<number, ContactMemoryEntry>(),
      suppressorId: -1,
      flankerId: -1,
      breacherId: -1,
      breachDoorId: -1,
    }));
    this.nextProjId = 1;
    this.nextSmokeId = 1;
    this.nextDroneId = 1;
    this.nextDeployableId = 1;
    this.nextAirstrikeId = 1;
    this.nextFireZoneId = 1;
    this.nextEventSeq = 1;

    for (const ob of map.obstacles) {
      ob.hp = ob.maxHp;
      ob.destroyed = false;
    }
    this.doors = (map.doors ?? []).map((d) => ({ ...d }));
    this.navGrid = new ArenaNavGrid(map);
    this.navGrid.clearInfluence();
    this.navGrid.updateDoors(this.doors);
    this.navDirty = false;
    this.doorNavDirty = false;
    this.objectives = createInitialObjectives(this.matchMode, map, this.teamCount, this.navGrid);
    this.dominationScoreAccum = new Array(this.teamCount).fill(0);

    const cx = map.width * 0.5;
    const cy = map.height * 0.5;

    let idCounter = 0;
    for (let team = 0; team < this.teamCount; team++) {
      const spawns = map.teamSpawns[team] ?? map.teamSpawns[0];
      const profile = this.squadProfiles.find((p) => p.index === team);
      for (let slot = 0; slot < 5; slot++) {
        const role = SQUAD_ROLE_PATTERN[slot];
        const cfg = ROLE_CONFIG[role];
        const selected = this.selectWeaponAndAmmo(role, team, slot, map.seed);
        const slotOverride = profile?.slots?.[slot];
        const weaponId =
          slotOverride?.weaponId && Object.prototype.hasOwnProperty.call(WEAPON_CATALOG, slotOverride.weaponId)
            ? slotOverride.weaponId
            : selected.weaponId;
        const ammoType = slotOverride?.ammoType ?? selected.ammoType;
        const wSpec = WEAPON_CATALOG[weaponId];
        const pos = spawns[slot];
        const lookCenter = Math.atan2(cy - pos.y, cx - pos.x);
        const brain =
          brains && brains[idCounter]
            ? brains[idCounter].clone()
            : new ArenaBrain(role, undefined, arenaSubMode === 'rookie');

        const initGroundZ = getMapElevationAt(map, pos.x, pos.y);
        this.soldiers.push({
          id: idCounter,
          team,
          role,
          weaponId,
          ammoType,
          x: pos.x,
          y: pos.y,
          z: initGroundZ,
          groundZ: initGroundZ,
          vx: 0,
          vy: 0,
          angle: lookCenter,
          hp: cfg.maxHp,
          maxHp: cfg.maxHp,
          armor: cfg.maxArmor,
          maxArmor: cfg.maxArmor,
          helmet: cfg.maxHelmet,
          maxHelmet: cfg.maxHelmet,
          stamina: 100,
          suppression: 0,
          flinchTimer: 0,
          flashedTimer: 0,
          bleedRate: 0,
          bandageTimer: 0,
          downed: false,
          downedTimer: 0,
          reviveProgress: 0,
          downedById: -1,
          downedWeapon: 'rifle',
          braced: false,
          wounds: { head: false, torso: false, arms: false, legs: false },
          alive: true,
          fireCd: 0.25 + Math.random() * 0.25,
          meleeCd: 0,
          specialCd: role === 'medic' ? 1.5 : 0,
          grenadeCd: 2.0 + Math.random() * 1.2,
          firingTimer: 0,
          meleeTimer: 0,
          healTimer: 0,
          throwTimer: 0,
          reloadTimer: 0,
          jumpTimer: 0,
          jumpCd: 0.4,
          stunTimer: 0,
          ammo: wSpec.maxAmmo,
          maxAmmo: wSpec.maxAmmo,
          grenadeQueue: [...cfg.grenadeLoadout],
          inCover: false,
          aiming: false,
          crouching: false,
          jumping: false,
          reloading: false,
          kills: 0,
          streak: 0,
          damageDealt: 0,
          healingDone: 0,
          shotsFired: 0,
          shotsHit: 0,
          stallTicks: 0,
          fitness: 0,
          brain,
          rays: [1, 1, 1, 1],
          inputsBuffer: new Float64Array(ARENA_NN_INPUTS),
          aiState: 'advance',
          aiPath: [],
          aiGoalX: cx,
          aiGoalY: cy,
          repathTimer: 0.04 + (slot % 5) * 0.045,
          recoilBloom: 0,
          hasShield: role === 'cqb',
          shieldHp: role === 'cqb' ? 180 : 0,
          maxShieldHp: role === 'cqb' ? 180 : 0,
          lightOn: this.weather === 'wet' || this.isInsideRoofZone(pos.x, pos.y),
          tacticalAction: role === 'cqb' ? 'shield_advance' : 'none',
          opticKind: getOpticKindForWeapon(weaponId),
          kickTimer: 0,
          juggernautTimer: 0,
          lastStreakKind: undefined,
          lastEnemyId: -1,
          lastEnemyX: cx,
          lastEnemyY: cy,
          lastEnemyTime: -99,
          pendingGrenade: undefined,
        });
        idCounter++;
      }
    }
  }

  public drainEvents(): ArenaEventSnapshot[] {
    if (this.pendingEvents.length === 0) return [];
    const copy = this.pendingEvents;
    this.pendingEvents = [];
    return copy;
  }

  public step(): ArenaTickResult {
    this.elapsedTime += DT;
    const cx = this.map.width * 0.5;
    const cy = this.map.height * 0.5;

    // Capa 1: Decaimiento del mapa de influencia espacial y registro de zonas de napalm activas
    this.navGrid.decayInfluence(DT);
    for (let fzIdx = 0; fzIdx < this.fireZones.length; fzIdx++) {
      const fz = this.fireZones[fzIdx];
      this.navGrid.stampInfluence(fz.x, fz.y, fz.radius + 18, 0.32 * DT * 10);
    }

    // Anillo de cierre en muerte súbita después de 32s (se extiende en Dominación/Demolición)
    const ringDelay = this.matchMode === 'domination' ? 95 : this.matchMode === 'demolition' ? 75 : RING_START_SEC;
    if (this.elapsedTime > ringDelay) {
      this.zoneRadius = Math.max(RING_MIN_RADIUS, 960 - (this.elapsedTime - ringDelay) * 30);
    }

    // Actualizar nubes de humo activas
    for (let i = this.smokeClouds.length - 1; i >= 0; i--) {
      this.smokeClouds[i].ttl -= DT;
      if (this.smokeClouds[i].ttl <= 0) {
        this.smokeClouds.splice(i, 1);
      }
    }

    // Actualizar drones, desplegables, ataques aéreos/morteros y parches de napalm
    this.stepDrones();
    this.stepDeployables();
    this.stepAirstrikes();
    this.stepFireZones();

    // Reconstruir malla A* si se destruyó algún muro/cobertura o cambió una puerta
    if (this.navDirty) {
      this.navGrid.rebuild(this.map);
      this.navGrid.updateDoors(this.doors);
      this.navDirty = false;
      this.doorNavDirty = false;
    } else if (this.doorNavDirty) {
      this.navGrid.updateDoors(this.doors);
      this.doorNavDirty = false;
    }
    this.stepDoors();

    // Mapa dinámico de zonas de peligro (granadas + ataques aéreos + calor de influencia táctica)
    this.navGrid.clearHazards();
    for (let pIdx = 0; pIdx < this.projectiles.length; pIdx++) {
      const pr = this.projectiles[pIdx];
      if (pr.kind === 'grenade') {
        this.navGrid.addHazard({ x: pr.x, y: pr.y, radius: 135, weight: pr.grenadeType === 'frag' ? 7.5 : 3.2 });
      }
    }
    for (let aIdx = 0; aIdx < this.airstrikes.length; aIdx++) {
      const as = this.airstrikes[aIdx];
      const steps = 4;
      for (let k = 0; k <= steps; k++) {
        const f = k / steps;
        this.navGrid.addHazard({
          x: as.startX + (as.endX - as.startX) * f,
          y: as.startY + (as.endY - as.startY) * f,
          radius: as.radius + 32,
          weight: 9.0,
        });
      }
    }
    this.navGrid.applyInfluenceToHazards(0.45);

    // Capa 2: Pizarra de escuadrón (Blackboard) + memoria de contactos + roles de Fuego de Supresión / Flanqueo / Brecha
    const teamHasRecon: boolean[] = new Array(this.teamCount).fill(false);
    for (let dIdx = 0; dIdx < this.drones.length; dIdx++) {
      const dr = this.drones[dIdx];
      if (dr.kind === 'recon' && dr.stunTimer <= 0 && dr.team >= 0 && dr.team < this.teamCount) {
        teamHasRecon[dr.team] = true;
      }
    }
    const teamWoundedAlly: (PhysicsSoldier | null)[] = new Array(this.teamCount).fill(null);
    const teamDownedAlly: (PhysicsSoldier | null)[] = new Array(this.teamCount).fill(null);

    for (let t = 0; t < this.teamCount; t++) {
      const bb = this.squadBlackboards[t];
      bb.hasRecon = teamHasRecon[t];
      bb.focusEnemyId = -1;
      bb.focusX = 0;
      bb.focusY = 0;
      bb.woundedAlly = null;
      bb.downedAlly = null;
      bb.suppressorId = -1;
      bb.flankerId = -1;
      bb.breacherId = -1;
      bb.breachDoorId = -1;

      for (const [eid, entry] of bb.contacts) {
        const en = this.soldiers[eid];
        if (!en || !en.alive || en.downed || this.elapsedTime - entry.seenAt > 6.5) {
          bb.contacts.delete(eid);
        }
      }

      let lowestHpRatio = 0.85;
      let lowestDownedTimer = Infinity;
      let squadCx = 0;
      let squadCy = 0;
      let aliveMembers = 0;
      for (let m = 0; m < this.soldiers.length; m++) {
        const sol = this.soldiers[m];
        if (!sol.alive || sol.team !== t) continue;
        if (sol.downed) {
          if (sol.downedTimer < lowestDownedTimer) {
            lowestDownedTimer = sol.downedTimer;
            teamDownedAlly[t] = sol;
          }
          continue;
        }
        squadCx += sol.x;
        squadCy += sol.y;
        aliveMembers++;
        const ratio = sol.bleedRate > 0 ? Math.min(0.6, sol.hp / sol.maxHp) : sol.hp / sol.maxHp;
        if (ratio < lowestHpRatio) {
          lowestHpRatio = ratio;
          teamWoundedAlly[t] = sol;
        }
      }
      bb.woundedAlly = teamWoundedAlly[t];
      bb.downedAlly = teamDownedAlly[t];

      if (aliveMembers > 0) {
        squadCx /= aliveMembers;
        squadCy /= aliveMembers;
        // Seleccionar foco exclusivamente desde contactos válidos entregables al menos a un operador vivo del equipo
        let bestEnemyScore = -Infinity;
        let bestContact: ContactMemoryEntry | null = null;
        const eligibleForContact = (mem: ContactMemoryEntry): boolean => {
          for (let m = 0; m < this.soldiers.length; m++) {
            const sol = this.soldiers[m];
            if (!sol.alive || sol.downed || sol.team !== t) continue;
            if (this.canSoldierReceiveContact(sol, mem, this.isPositionEmpJammed(sol.x, sol.y, t))) {
              return true;
            }
          }
          return false;
        };
        for (const mem of bb.contacts.values()) {
          if (!eligibleForContact(mem)) continue;
          const d = Math.hypot(mem.x - squadCx, mem.y - squadCy);
          const hpRatioKnown = mem.lastKnownHpRatio ?? 1.0;
          const hpBonus = (1 - hpRatioKnown) * 110;
          const roleBonus = mem.lastKnownRole === 'medic' ? 32 : mem.lastKnownRole === 'sniper' ? 24 : 0;
          const age = Math.max(0, this.elapsedTime - mem.seenAt);
          const freshnessBonus = (1 - Math.min(1, age / 6.5)) * 20;
          const sc = hpBonus + roleBonus + freshnessBonus - d * 0.55;
          if (sc > bestEnemyScore) {
            bestEnemyScore = sc;
            bestContact = mem;
          }
        }
        if (bestContact) {
          bb.focusEnemyId = bestContact.enemyId;
          bb.focusX = bestContact.x;
          bb.focusY = bestContact.y;
        }

        // Asignar pareja táctica solo entre operadores que YA recibieron el contacto (alcance, retardo y PEM)
        if (bestContact) {
          const focusX = bestContact.x;
          const focusY = bestContact.y;
          const receivedSolIds = new Set<number>();
          for (let m = 0; m < this.soldiers.length; m++) {
            const sol = this.soldiers[m];
            if (!sol.alive || sol.downed || sol.team !== t) continue;
            if (this.canSoldierReceiveContact(sol, bestContact, this.isPositionEmpJammed(sol.x, sol.y, t))) {
              receivedSolIds.add(sol.id);
            }
          }
          let bestSupScore = -Infinity;
          let bestFlankScore = -Infinity;
          for (let m = 0; m < this.soldiers.length; m++) {
            const sol = this.soldiers[m];
            if (!receivedSolIds.has(sol.id)) continue;
            const wClass = WEAPON_CATALOG[sol.weaponId]?.weaponClass;
            const hasLoS = hasLineOfSight(sol.x, sol.y, focusX, focusY, this.map.obstacles, this.smokeClouds);
            const supScore =
              (wClass === 'lmg' ? 95 : wClass === 'battle_rifle' ? 60 : sol.role === 'sniper' ? 55 : sol.role === 'assault' ? 35 : 0) +
              (hasLoS ? 45 : 0) +
              (sol.inCover ? 22 : 0) +
              (sol.ammo > sol.maxAmmo * 0.25 ? 18 : -40);
            if (supScore > bestSupScore) {
              bestSupScore = supScore;
              bb.suppressorId = sol.id;
            }
          }
          for (let m = 0; m < this.soldiers.length; m++) {
            const sol = this.soldiers[m];
            if (!receivedSolIds.has(sol.id) || sol.id === bb.suppressorId) continue;
            const dFocus = Math.hypot(sol.x - focusX, sol.y - focusY);
            const flankScore =
              (sol.role === 'cqb' ? 85 : sol.role === 'assault' ? 50 : sol.role === 'medic' ? (bb.woundedAlly ? -30 : 10) : -40) +
              (sol.hp / sol.maxHp) * 45 -
              dFocus * 0.08;
            if (flankScore > bestFlankScore) {
              bestFlankScore = flankScore;
              bb.flankerId = sol.id;
            }
          }

          // Detectar puerta cerrada cercana solo para operadores que recibieron el contacto
          let bestDoorScore = -Infinity;
          for (let dIdx = 0; dIdx < this.doors.length; dIdx++) {
            const dr = this.doors[dIdx];
            if (dr.state !== 'closed') continue;
            const seg = getDoorSegment(dr);
            const dmx = (seg.x1 + seg.x2) * 0.5;
            const dmy = (seg.y1 + seg.y2) * 0.5;
            for (let m = 0; m < this.soldiers.length; m++) {
              const sol = this.soldiers[m];
              if (!receivedSolIds.has(sol.id)) continue;
              const dSolDoor = Math.hypot(sol.x - dmx, sol.y - dmy);
              if (dSolDoor > 205) continue;
              const cross = segmentsIntersectT(sol.x, sol.y, focusX, focusY, seg.x1, seg.y1, seg.x2, seg.y2);
              if (cross === null && (dSolDoor > 135 || !hasLineOfSight(sol.x, sol.y, dmx, dmy, this.map.obstacles, []))) {
                continue;
              }
              const doorScore = (cross !== null ? 110 : 20) - dSolDoor * 0.4 + (sol.role === 'cqb' ? 35 : 0);
              if (doorScore > bestDoorScore) {
                bestDoorScore = doorScore;
                bb.breacherId = sol.id;
                bb.breachDoorId = dr.id;
              }
            }
          }
        }
      }
    }

    const visionRange = this.weather === 'wet' ? 480 : 680;
    const weatherSpeedMult = this.weather === 'wet' ? 0.91 : 1.0;

    // 1. Decisiones híbridas (A* + pizarra táctica + red neuronal), postura y combate
    for (let i = 0; i < this.soldiers.length; i++) {
      const s = this.soldiers[i];
      if (!s.alive) continue;

      if (s.downed) {
        s.vx *= 0.85;
        s.vy *= 0.85;
        s.aiming = false;
        s.braced = false;
        s.reloading = false;
        s.firingTimer = 0;
        s.aiPath = [];
        s.aiState = 'retreat';
        const distCenterDowned = Math.hypot(s.x - cx, s.y - cy);
        const bleedMult = distCenterDowned > this.zoneRadius ? 2.5 : 1.0;
        s.downedTimer -= DT * bleedMult;
        if (s.downedTimer <= 0 || !this.hasStandingTeammate(s)) {
          const killer = s.downedById >= 0 ? this.soldiers[s.downedById] : null;
          this.registerKill(killer, s, s.downedWeapon, s.team);
        }
        continue;
      }

      const cfg = ROLE_CONFIG[s.role];
      const wSpec = this.getWeaponSpec(s);
      const aSpec = AMMO_CATALOG[s.ammoType];
      s.fireCd = Math.max(0, s.fireCd - DT);
      s.kickTimer = Math.max(0, s.kickTimer - DT);
      s.lightOn = this.weather === 'wet' || this.isInsideRoofZone(s.x, s.y);
      if (s.kickTimer > 0) {
        s.tacticalAction = 'kick_door';
      } else if (s.hasShield && s.shieldHp > 0) {
        s.tacticalAction = 'shield_advance';
      } else if (s.aiState === 'hold_angle' || s.aiming) {
        s.tacticalAction = 'pie_corner';
      } else {
        s.tacticalAction = 'none';
      }
      s.meleeCd = Math.max(0, s.meleeCd - DT);
      s.specialCd = Math.max(0, s.specialCd - DT);
      s.grenadeCd = Math.max(0, s.grenadeCd - DT);
      s.firingTimer = Math.max(0, s.firingTimer - DT);
      s.meleeTimer = Math.max(0, s.meleeTimer - DT);
      s.healTimer = Math.max(0, s.healTimer - DT);
      s.throwTimer = Math.max(0, s.throwTimer - DT);
      s.jumpCd = Math.max(0, s.jumpCd - DT);
      s.stunTimer = Math.max(0, s.stunTimer - DT);
      s.flinchTimer = Math.max(0, s.flinchTimer - DT);
      s.flashedTimer = Math.max(0, s.flashedTimer - DT);
      s.juggernautTimer = Math.max(0, s.juggernautTimer - DT);
      s.suppression = Math.max(0, s.suppression - (s.inCover ? 24 : 16) * DT);

      const bloomDecay =
        (s.aiming ? 2.4 : 1.75) *
        (s.crouching ? 1.25 : 1.0) *
        (s.braced ? 1.45 : 1.0);
      s.recoilBloom = Math.max(0, s.recoilBloom - bloomDecay * DT);

      s.groundZ = getMapElevationAt(this.map, s.x, s.y);

      // Hemorragia activa por heridas sin vendaje
      if (s.bleedRate > 0) {
        s.hp -= s.bleedRate * DT;
        if (s.hp <= 0) {
          const attacker = s.downedById >= 0 ? this.soldiers[s.downedById] : null;
          this.handleDefeatOrDowned(attacker, s, 'bleed', s.team, false);
          if (!s.alive || s.downed) continue;
        }
      }

      // Interferencia electrónica de inhibidores PEM enemigos cercanos
      let teamJammed = false;
      for (let dpIdx = 0; dpIdx < this.deployables.length; dpIdx++) {
        const dp = this.deployables[dpIdx];
        if (dp.kind === 'emp_jammer' && dp.team !== s.team && dp.stunTimer <= 0) {
          if (Math.hypot(dp.x - s.x, dp.y - s.y) <= 220) {
            teamJammed = true;
            s.suppression = Math.max(s.suppression, 28);
            break;
          }
        }
      }

      // Progreso de recarga
      if (s.reloading) {
        if (s.stunTimer > 0 || s.flashedTimer > 0) {
          s.reloading = false;
          s.reloadTimer = 0;
        } else {
          s.reloadTimer = Math.max(0, s.reloadTimer - DT);
          if (s.reloadTimer <= 0) {
            s.reloading = false;
            s.ammo = s.maxAmmo;
          }
        }
      }

      // Progreso de salto parabólico sincronizado con elevación del terreno
      if (s.jumpTimer > 0) {
        s.jumpTimer = Math.max(0, s.jumpTimer - DT);
        const prog = 1 - s.jumpTimer / JUMP_DURATION;
        s.z = s.groundZ + Math.sin(prog * Math.PI) * 26;
        if (s.jumpTimer <= 0) {
          s.jumping = false;
          s.z = s.groundZ;
        }
      } else {
        s.jumping = false;
        s.z = s.groundZ;
      }

      // Liberación sincronizada de granada tras la fase de preparación de brazo
      if (s.pendingGrenade) {
        if (s.stunTimer > 0 || s.flashedTimer > 0) {
          s.pendingGrenade = undefined;
          s.throwTimer = 0;
        } else {
          s.pendingGrenade.timer -= DT;
          if (s.pendingGrenade.timer <= 0) {
            const pending = s.pendingGrenade;
            s.pendingGrenade = undefined;
            this.throwGrenade(s, pending.targetX, pending.targetY, pending.kind);
          }
        }
      }

      // Daño fuera de zona segura
      const distCenter = Math.hypot(s.x - cx, s.y - cy);
      if (distCenter > this.zoneRadius) {
        s.hp -= 16 * DT;
        if (s.hp <= 0) {
          this.markSoldierDead(s);
          this.pushEvent('kill', s.x, s.y, s.team, 18, -1, s.id, 'zone');
          continue;
        }
      }

      // 4 Raycasts de obstáculos
      for (let r = 0; r < 4; r++) {
        const ra = s.angle + WALL_RAY_ANGLES[r];
        s.rays[r] = castObstacleRay(s.x, s.y, Math.cos(ra), Math.sin(ra), this.map);
      }

      // Buscar enemigo en pie más cercano (priorizando línea de tiro visible sin humo) y registrar memoria de contactos
      let bestEnemy: PhysicsSoldier | null = null;
      let bestEnemyDist = Infinity;
      let bestEnemyVisible = false;
      const bb = this.squadBlackboards[s.team];

      for (let j = 0; j < this.soldiers.length; j++) {
        const o = this.soldiers[j];
        if (!o.alive || o.downed || o.team === s.team) continue;
        const d = Math.hypot(o.x - s.x, o.y - s.y);
        const vis =
          d <= visionRange &&
          hasLineOfSight(s.x, s.y, o.x, o.y, this.map.obstacles, this.smokeClouds);
        if (vis) {
          if (bb) {
            const prev = bb.contacts.get(o.id);
            const keepRelayTime =
              prev && prev.source === 'direct' && prev.reportedById === s.id
                ? prev.deliveredAt
                : this.elapsedTime + SQUAD_RADIO_DELAY;
            bb.contacts.set(o.id, {
              enemyId: o.id,
              x: o.x,
              y: o.y,
              vx: o.vx,
              vy: o.vy,
              seenAt: this.elapsedTime,
              deliveredAt: keepRelayTime,
              team: o.team,
              source: 'direct',
              reportedById: s.id,
              lastKnownHpRatio: o.hp / Math.max(1, o.maxHp),
              lastKnownRole: o.role,
            });
          }
          if (d < bestEnemyDist) {
            bestEnemy = o;
            bestEnemyDist = d;
            bestEnemyVisible = true;
          }
        }
      }
      if (bestEnemy && bestEnemyVisible) {
        s.lastEnemyId = bestEnemy.id;
        s.lastEnemyX = bestEnemy.x;
        s.lastEnemyY = bestEnemy.y;
        s.lastEnemyTime = this.elapsedTime;
      } else if (bb && bb.contacts.size > 0) {
        let closestMemDist = Infinity;
        for (const mem of bb.contacts.values()) {
          if (!this.canSoldierReceiveContact(s, mem, teamJammed)) continue;
          const md = Math.hypot(mem.x - s.x, mem.y - s.y);
          if (md < closestMemDist) {
            closestMemDist = md;
            s.lastEnemyId = mem.enemyId;
            s.lastEnemyX = mem.x;
            s.lastEnemyY = mem.y;
            s.lastEnemyTime = mem.seenAt;
          }
        }
        if (closestMemDist === Infinity) {
          s.lastEnemyId = -1;
          s.lastEnemyTime = -99;
        }
      } else {
        s.lastEnemyId = -1;
        s.lastEnemyTime = -99;
      }

      // Cobertura más cercana y chequeo de estar cubierto
      let nearCoverDist = 9999;
      let nearCoverAngle = 0;
      let touchingCover = false;
      for (let c = 0; c < this.map.obstacles.length; c++) {
        const ob = this.map.obstacles[c];
        if (ob.destroyed) continue;
        const ox = ob.x + ob.w * 0.5;
        const oy = ob.y + ob.h * 0.5;
        const closestX = Math.max(ob.x, Math.min(s.x, ob.x + ob.w));
        const closestY = Math.max(ob.y, Math.min(s.y, ob.y + ob.h));
        const edgeDist = Math.hypot(s.x - closestX, s.y - closestY);
        if ((ob.kind === 'cover' || ob.kind === 'crate') && edgeDist < 28) touchingCover = true;
        if (edgeDist < nearCoverDist) {
          nearCoverDist = edgeDist;
          nearCoverAngle = normalizeAngle(Math.atan2(oy - s.y, ox - s.x) - s.angle) / Math.PI;
        }
      }
      s.inCover = touchingCover;

      // Aliado herido más cercano (para Médico y soporte en escuadrón)
      let injuredAllyDist = 1.0;
      let injuredAllyAngle = 0;
      for (let j = 0; j < this.soldiers.length; j++) {
        const a = this.soldiers[j];
        if (j === i || !a.alive || a.team !== s.team || (!a.downed && a.hp >= a.maxHp * 0.92)) continue;
        const d = Math.min(1, Math.hypot(a.x - s.x, a.y - s.y) / 600);
        if (d < injuredAllyDist) {
          injuredAllyDist = d;
          injuredAllyAngle = normalizeAngle(Math.atan2(a.y - s.y, a.x - s.x) - s.angle) / Math.PI;
        }
      }

      // Detectar amenaza de granada enemiga cercana (para agacharse/saltar/evadir)
      let incomingGrenadeThreat = 0;
      for (let pIdx = 0; pIdx < this.projectiles.length; pIdx++) {
        const pr = this.projectiles[pIdx];
        if (pr.kind !== 'grenade' || pr.team === s.team) continue;
        const gd = Math.hypot(pr.x - s.x, pr.y - s.y);
        if (gd < 155) {
          incomingGrenadeThreat = Math.max(incomingGrenadeThreat, 1 - gd / 155);
        }
      }

      // Detectar peligro de ataque aéreo entrante y drones enemigos cercanos
      let incomingAirstrikeThreat = 0;
      let evadeStrikeX = 0;
      let evadeStrikeY = 0;
      for (let aIdx = 0; aIdx < this.airstrikes.length; aIdx++) {
        const as = this.airstrikes[aIdx];
        if (as.team === s.team) continue;
        const segDx = as.endX - as.startX;
        const segDy = as.endY - as.startY;
        const segLenSq = segDx * segDx + segDy * segDy || 1;
        const proj = Math.max(0, Math.min(1, ((s.x - as.startX) * segDx + (s.y - as.startY) * segDy) / segLenSq));
        const cxPt = as.startX + segDx * proj;
        const cyPt = as.startY + segDy * proj;
        const distToLine = Math.hypot(s.x - cxPt, s.y - cyPt);
        if (distToLine < as.radius + 45) {
          const danger = 1 - distToLine / (as.radius + 45);
          if (danger > incomingAirstrikeThreat) {
            incomingAirstrikeThreat = danger;
            const len = distToLine || 1;
            evadeStrikeX = (s.x - cxPt) / len;
            evadeStrikeY = (s.y - cyPt) / len;
          }
        }
      }

      let nearbyDroneThreat = 0;
      for (let dIdx = 0; dIdx < this.drones.length; dIdx++) {
        const dr = this.drones[dIdx];
        if (dr.team === s.team) continue;
        const dd = Math.hypot(dr.x - s.x, dr.y - s.y);
        if (dd < 340) {
          nearbyDroneThreat = Math.max(nearbyDroneThreat, 1 - dd / 340);
        }
      }

      const targetLeadX = bestEnemy ? bestEnemy.x + bestEnemy.vx * 0.18 : s.x;
      const targetLeadY = bestEnemy ? bestEnemy.y + bestEnemy.vy * 0.18 : s.y;
      const enemyAngleNorm = bestEnemy
        ? normalizeAngle(Math.atan2(targetLeadY - s.y, targetLeadX - s.x) - s.angle) / Math.PI
        : 0;
      const enemyDistNorm = bestEnemy ? Math.min(1, bestEnemyDist / 750) : 1.0;

      // Cargar las 20 entradas normalizadas
      const inp = s.inputsBuffer;
      inp[0] = s.rays[0];
      inp[1] = s.rays[1];
      inp[2] = s.rays[2];
      inp[3] = s.rays[3];
      inp[4] = enemyDistNorm;
      inp[5] = enemyAngleNorm;
      inp[6] = bestEnemyVisible ? 1.0 : -1.0;
      inp[7] = Math.min(1, nearCoverDist / 350);
      inp[8] = nearCoverAngle;
      inp[9] = s.hp / s.maxHp;
      inp[10] =
        s.role === 'medic'
          ? injuredAllyAngle
          : normalizeAngle(Math.atan2(cy - s.y, cx - s.x) - s.angle) / Math.PI;
      inp[11] = Math.min(1, distCenter / Math.max(120, this.zoneRadius));
      inp[12] = s.ammo / Math.max(1, s.maxAmmo);
      inp[13] = s.reloading ? 1.0 : 0.0;
      inp[14] = s.crouching ? 1.0 : 0.0;
      inp[15] = s.grenadeQueue.length > 0 && s.grenadeCd <= 0 ? 1.0 : 0.0;
      inp[16] = incomingGrenadeThreat;
      inp[17] = bestEnemy && (bestEnemy.crouching || bestEnemy.inCover) ? 1.0 : 0.0;
      inp[18] = incomingAirstrikeThreat;
      inp[19] = nearbyDroneThreat;

      const out = s.brain.forward(inp);
      const fwdCmd = out[0];
      const strafeCmd = out[1];
      const turnCmd = out[2];
      const actCmd = out[3];
      const aimCmd = out[4];
      const crouchCmd = out[5];
      const utilityCmd = out[7];

      const isStunned = s.stunTimer > 0;
      const isFlashed = s.flashedTimer > 0;

      // Control táctico de salto disciplinado (solo para sortear barricadas o esquivar granadas/ataques aéreos)
      if (
        !isStunned &&
        !isFlashed &&
        !s.jumping &&
        s.jumpCd <= 0 &&
        (incomingGrenadeThreat > 0.45 || incomingAirstrikeThreat > 0.3 || (s.rays[1] < 0.16 && fwdCmd > 0.5 && nearCoverDist < 32))
      ) {
        this.triggerJump(s);
      }

      // Agacharse para reducir silueta, recuperar aire y mitigar supresión
      s.crouching =
        !s.jumping &&
        !isStunned &&
        (crouchCmd > 0.18 || (s.inCover && (s.hp < s.maxHp * 0.55 || s.suppression > 42)) || s.suppression > 72);

      // Uso de miras ópticas (ADS) inteligente (deshabilitado bajo inhibidor PEM o ceguera flash)
      const wantsAim =
        !isStunned &&
        !isFlashed &&
        !teamJammed &&
        !s.reloading &&
        !s.jumping &&
        !s.pendingGrenade &&
        s.ammo > 0 &&
        Boolean(bestEnemy) &&
        (aimCmd > 0.05 || (s.role === 'sniper' && bestEnemyVisible && bestEnemyDist > 140));
      s.aiming = wantsAim;

      // Recarga automática al vaciar cargador o recarga táctica temprana tras cobertura
      if (!s.reloading && !isStunned && !isFlashed && !s.pendingGrenade) {
        if (s.ammo <= 0) {
          this.startReload(s);
        } else if (
          utilityCmd < -0.45 &&
          s.ammo <= Math.floor(s.maxAmmo * 0.5) &&
          (!bestEnemyVisible || s.inCover)
        ) {
          this.startReload(s);
        }
      }

      // Capa 3 & 4: Utility AI con memoria de contactos + Planificador GOAP (puertas, cobertura, terreno elevado)
      s.repathTimer = Math.max(0, s.repathTimer - DT);
      const rawFocusContact = bb && bb.focusEnemyId >= 0 ? bb.contacts.get(bb.focusEnemyId) ?? null : null;
      const focusContact =
        rawFocusContact && this.canSoldierReceiveContact(s, rawFocusContact, teamJammed)
          ? rawFocusContact
          : null;
      const woundedAlly = teamWoundedAlly[s.team];
      const downedAlly = teamDownedAlly[s.team];
      const slot = s.id % 5;
      const flankSide = slot === 1 || slot === 4 ? 1 : -1;
      const hasRecentMemory =
        focusContact !== null || (s.lastEnemyId >= 0 && this.elapsedTime - s.lastEnemyTime <= 5.5);
      const hasKnownThreat = Boolean(bestEnemy && bestEnemyVisible) || hasRecentMemory;
      const memTargetX =
        bestEnemy && bestEnemyVisible
          ? bestEnemy.x
          : focusContact
            ? focusContact.x
            : hasRecentMemory
              ? s.lastEnemyX
              : cx;
      const memTargetY =
        bestEnemy && bestEnemyVisible
          ? bestEnemy.y
          : focusContact
            ? focusContact.y
            : hasRecentMemory
              ? s.lastEnemyY
              : cy;

      // Determinar si este operador es quien debe acudir a reanimar al compañero caído
      let shouldReviveDowned = false;
      if (downedAlly && s.hp > 28 && !isStunned && !isFlashed) {
        if (s.role === 'medic') {
          shouldReviveDowned = true;
        } else {
          let medicAvailable = false;
          let closerStandingAlly = false;
          const myDist = Math.hypot(downedAlly.x - s.x, downedAlly.y - s.y);
          for (let m = 0; m < this.soldiers.length; m++) {
            const ally = this.soldiers[m];
            if (!ally.alive || ally.downed || ally.team !== s.team || ally.id === s.id) continue;
            if (ally.role === 'medic') medicAvailable = true;
            if (Math.hypot(downedAlly.x - ally.x, downedAlly.y - ally.y) + 12 < myDist) {
              closerStandingAlly = true;
            }
          }
          shouldReviveDowned = !medicAvailable && !closerStandingAlly;
        }
      }

      // Buscar caja de suministros aliada cercana si necesita blindaje, vida o munición
      let nearbySupply: ActiveDeployable | null = null;
      const needsResupply = s.armor < s.maxArmor * 0.55 || s.hp < s.maxHp * 0.65 || s.bleedRate > 0;
      if (needsResupply) {
        for (let dpIdx = 0; dpIdx < this.deployables.length; dpIdx++) {
          const dp = this.deployables[dpIdx];
          if (dp.kind === 'supply_drop' && dp.team === s.team && dp.usesLeft > 0) {
            if (Math.hypot(dp.x - s.x, dp.y - s.y) < 230) {
              nearbySupply = dp;
              break;
            }
          }
        }
      }

      // Planificador GOAP: detectar puerta cerrada para brecha/apertura táctica
      let goapDoorTarget: { door: ArenaDoor; mx: number; my: number; dist: number } | null = null;
      if (focusContact !== null && bb && bb.breacherId === s.id && bb.breachDoorId >= 0) {
        let door: ArenaDoor | undefined;
        for (let dIdx = 0; dIdx < this.doors.length; dIdx++) {
          const dr = this.doors[dIdx];
          if (dr.id === bb.breachDoorId && dr.state === 'closed') {
            door = dr;
            break;
          }
        }
        if (door) {
          const seg = getDoorSegment(door);
          const mx = (seg.x1 + seg.x2) * 0.5;
          const my = (seg.y1 + seg.y2) * 0.5;
          const dist = Math.hypot(s.x - mx, s.y - my);
          goapDoorTarget = { door, mx, my, dist };
          if (dist < 48 && !isStunned && !isFlashed) {
            if (s.role === 'cqb' || s.role === 'assault') {
              door.state = 'open';
              door.targetAngle = 0.94;
              door.openAngle = Math.max(door.openAngle, 0.55);
              s.kickTimer = 0.35;
              s.tacticalAction = 'kick_door';
              this.doorNavDirty = true;
              this.pushEvent('door_breach', mx, my, s.team, door.length, s.id, -1);
            } else {
              door.state = 'ajar';
              door.targetAngle = 0.85;
              s.tacticalAction = 'peek_door';
              this.pushEvent('door_open', mx, my, s.team, door.length, s.id, -1);
            }
          }
        }
      }

      // Umbral adaptativo de retirada modulado por la red neuronal (más cauteloso o agresivo según evolución)
      const retreatHpRatio = Math.max(0.28, Math.min(0.55, 0.40 - fwdCmd * 0.12));
      const hpRatio = s.hp / Math.max(1, s.maxHp);
      const localHeat = this.navGrid.getInfluenceAt(s.x, s.y);
      const isSuppressor = Boolean(focusContact !== null && bb && bb.suppressorId === s.id);
      const isFlanker = Boolean(focusContact !== null && bb && bb.flankerId === s.id);
      let standingOnFire = false;
      for (let fzIdx = 0; fzIdx < this.fireZones.length; fzIdx++) {
        const fz = this.fireZones[fzIdx];
        const r = fz.radius + 14;
        const dx = s.x - fz.x;
        const dy = s.y - fz.y;
        if (dx * dx + dy * dy <= r * r) {
          standingOnFire = true;
          break;
        }
      }

      // Puntuación Utility AI (0..1) por intención táctica combinando estado, entorno, influencia y salida neuronal
      const uEvade =
        incomingAirstrikeThreat > 0.22 || incomingGrenadeThreat > 0.45 || standingOnFire ? 1.0 : 0.0;
      const uRingReturn = distCenter > this.zoneRadius * 0.88 ? 0.96 : 0.0;
      const uRevive = shouldReviveDowned && downedAlly ? 0.93 : 0.0;
      const uBandage =
        s.bleedRate > 0 && (s.inCover || !bestEnemyVisible) && !s.reloading && !s.pendingGrenade ? 0.89 : 0.0;
      const uReloadCover =
        s.reloading && hasKnownThreat && (bestEnemyVisible || s.suppression > 45 || nearCoverDist < 110) ? 0.85 : 0.0;
      const uReloadHold = s.reloading && !bestEnemyVisible && uReloadCover === 0 ? 0.84 : 0.0;
      const uResupply = nearbySupply ? 0.81 : 0.0;
      const uRetreatCover =
        (hpRatio < retreatHpRatio || s.suppression > 62) && hasKnownThreat && !s.inCover ? 0.78 : 0.0;
      const uMedicHeal = s.role === 'medic' && woundedAlly && woundedAlly.id !== s.id && s.hp > 32 ? 0.83 : 0.0;
      const uDoorBreach = goapDoorTarget && goapDoorTarget.dist < 175 && !bestEnemyVisible ? 0.69 : 0.0;
      const uHighGround =
        (s.role === 'sniper' || (s.role === 'assault' && isSuppressor && bestEnemyVisible)) &&
        s.groundZ < 10 &&
        (!bestEnemy || bestEnemyDist > 230) &&
        crouchCmd > -0.2
          ? 0.56 + Math.max(0, crouchCmd) * 0.12
          : 0.0;
      const uFlankScore =
        !bestEnemyVisible && hasKnownThreat
          ? 0.54 + (isFlanker ? 0.16 : 0) + Math.max(0, fwdCmd) * 0.1
          : bestEnemy && bestEnemyVisible && (s.role === 'cqb' || isFlanker) && bestEnemyDist > 125
            ? 0.58 + (isFlanker ? 0.14 : 0) + Math.max(0, fwdCmd) * 0.08
            : 0.0;
      const uHoldSniper = s.role === 'sniper' && bestEnemy && bestEnemyVisible ? 0.67 : 0.0;
      const uEngage = bestEnemy && bestEnemyVisible ? 0.55 + (1 - Math.min(1, localHeat / 6)) * 0.1 : 0.0;

      let nextState: SoldierAIState = 'advance';
      let goalX = memTargetX;
      let goalY = memTargetY;
      const preferElevation = s.role === 'sniper' || s.role === 'assault';

      const maxUtil = Math.max(
        uEvade,
        uRingReturn,
        uRevive,
        uBandage,
        uReloadCover,
        uReloadHold,
        uResupply,
        uRetreatCover,
        uMedicHeal,
        uDoorBreach,
        uHoldSniper,
        uHighGround,
        uFlankScore,
        uEngage
      );

      if (uEvade >= maxUtil && uEvade > 0) {
        nextState = 'evade_hazard';
        s.bandageTimer = Math.max(0, s.bandageTimer - DT);
        if (incomingAirstrikeThreat > 0.22) {
          goalX = Math.max(40, Math.min(this.map.width - 40, s.x + evadeStrikeX * 190));
          goalY = Math.max(40, Math.min(this.map.height - 40, s.y + evadeStrikeY * 190));
        } else if (standingOnFire) {
          let fxSum = 0;
          let fySum = 0;
          for (let fzIdx = 0; fzIdx < this.fireZones.length; fzIdx++) {
            const fz = this.fireZones[fzIdx];
            const d = Math.hypot(s.x - fz.x, s.y - fz.y) || 1;
            if (d <= fz.radius + 32) {
              fxSum += (s.x - fz.x) / d;
              fySum += (s.y - fz.y) / d;
            }
          }
          const fl = Math.hypot(fxSum, fySum) || 1;
          goalX = Math.max(40, Math.min(this.map.width - 40, s.x + (fxSum / fl) * 140));
          goalY = Math.max(40, Math.min(this.map.height - 40, s.y + (fySum / fl) * 140));
        } else {
          let gxSum = 0;
          let gySum = 0;
          for (let pIdx = 0; pIdx < this.projectiles.length; pIdx++) {
            const pr = this.projectiles[pIdx];
            if (pr.kind !== 'grenade' || pr.team === s.team) continue;
            const gd = Math.hypot(s.x - pr.x, s.y - pr.y);
            if (gd < 165 && gd > 0.1) {
              gxSum += (s.x - pr.x) / gd;
              gySum += (s.y - pr.y) / gd;
            }
          }
          const gl = Math.hypot(gxSum, gySum) || 1;
          goalX = Math.max(40, Math.min(this.map.width - 40, s.x + (gxSum / gl) * 160));
          goalY = Math.max(40, Math.min(this.map.height - 40, s.y + (gySum / gl) * 160));
        }
      } else if (uRingReturn >= maxUtil && uRingReturn > 0) {
        nextState = 'advance';
        goalX = cx + flankSide * 48;
        goalY = cy;
      } else if (uRevive >= maxUtil && downedAlly) {
        nextState = 'revive_ally';
        goalX = downedAlly.x;
        goalY = downedAlly.y;
        const distDown = Math.hypot(downedAlly.x - s.x, downedAlly.y - s.y);
        if (distDown <= 46) {
          const reviveSpeed = s.role === 'medic' ? 1.0 : 0.65;
          downedAlly.reviveProgress += DT * reviveSpeed;
          s.healTimer = Math.max(s.healTimer, 0.22);
          s.crouching = true;
          if (downedAlly.reviveProgress >= 1.35) {
            downedAlly.downed = false;
            downedAlly.downedTimer = 0;
            downedAlly.reviveProgress = 0;
            downedAlly.hp = Math.round(downedAlly.maxHp * 0.44);
            downedAlly.bleedRate = 0;
            downedAlly.wounds.torso = false;
            downedAlly.wounds.head = false;
            s.healingDone += 55;
            this.pushEvent('revive', downedAlly.x, downedAlly.y, s.team, 26, s.id, downedAlly.id);
          }
        }
      } else if (uBandage >= maxUtil && uBandage > 0) {
        nextState = 'bandage';
        goalX = s.x;
        goalY = s.y;
        s.crouching = true;
        s.bandageTimer += DT;
        if (s.bandageTimer >= 1.35) {
          s.bleedRate = 0;
          s.bandageTimer = 0;
          s.wounds.torso = false;
          s.hp = Math.min(s.maxHp, s.hp + 10);
          s.healTimer = 0.25;
          this.pushEvent('bandage', s.x, s.y, s.team, 22, s.id, s.id);
        }
      } else if (uReloadCover >= maxUtil && hasKnownThreat) {
        nextState = 'reload_cover';
        const cover = this.navGrid.findCoverPoint(
          s.x,
          s.y,
          memTargetX,
          memTargetY,
          240,
          false
        );
        if (cover) {
          goalX = cover.x;
          goalY = cover.y;
        }
      } else if (uReloadHold >= maxUtil && uReloadHold > 0) {
        nextState = 'hold_angle';
        goalX = s.x;
        goalY = s.y;
        s.crouching = true;
      } else if (uResupply >= maxUtil && nearbySupply) {
        nextState = 'take_cover';
        goalX = nearbySupply.x;
        goalY = nearbySupply.y;
      } else if (uRetreatCover >= maxUtil && hasKnownThreat) {
        nextState = s.suppression > 62 && hpRatio >= retreatHpRatio ? 'take_cover' : 'retreat';
        const cover = this.navGrid.findCoverPoint(
          s.x,
          s.y,
          memTargetX,
          memTargetY,
          300,
          preferElevation
        );
        if (cover) {
          goalX = cover.x;
          goalY = cover.y;
        } else {
          const ax = s.x - memTargetX;
          const ay = s.y - memTargetY;
          const al = Math.hypot(ax, ay) || 1;
          goalX = Math.max(45, Math.min(this.map.width - 45, s.x + (ax / al) * 180));
          goalY = Math.max(45, Math.min(this.map.height - 45, s.y + (ay / al) * 180));
        }
      } else if (uMedicHeal >= maxUtil && woundedAlly) {
        nextState = 'heal_ally';
        const distToWounded = Math.hypot(woundedAlly.x - s.x, woundedAlly.y - s.y);
        if (distToWounded > 125 && bestEnemy && bestEnemyVisible) {
          const coverNearAlly = this.navGrid.findCoverPoint(
            woundedAlly.x,
            woundedAlly.y,
            bestEnemy.x,
            bestEnemy.y,
            125,
            false
          );
          if (coverNearAlly && Math.hypot(coverNearAlly.x - woundedAlly.x, coverNearAlly.y - woundedAlly.y) <= 125) {
            goalX = coverNearAlly.x;
            goalY = coverNearAlly.y;
          } else {
            goalX = woundedAlly.x;
            goalY = woundedAlly.y;
          }
        } else {
          goalX = woundedAlly.x;
          goalY = woundedAlly.y;
        }
      } else if (uDoorBreach >= maxUtil && goapDoorTarget) {
        nextState = 'breach';
        goalX = goapDoorTarget.mx;
        goalY = goapDoorTarget.my;
      } else if (uHoldSniper >= maxUtil && bestEnemy) {
        if (bestEnemyDist < 260) {
          nextState = 'retreat';
          const cover = this.navGrid.findCoverPoint(
            s.x,
            s.y,
            bestEnemy.x,
            bestEnemy.y,
            320,
            true
          );
          if (cover) {
            goalX = cover.x;
            goalY = cover.y;
          } else {
            const ax = s.x - bestEnemy.x;
            const ay = s.y - bestEnemy.y;
            const al = Math.hypot(ax, ay) || 1;
            goalX = Math.max(45, Math.min(this.map.width - 45, s.x + (ax / al) * 180));
            goalY = Math.max(45, Math.min(this.map.height - 45, s.y + (ay / al) * 180));
          }
        } else {
          nextState = 'hold_angle';
          goalX = s.x;
          goalY = s.y;
        }
      } else if (uHighGround >= maxUtil && uHighGround > 0) {
        const highPt = this.navGrid.findBestHighGround(s.x, s.y, memTargetX, memTargetY, 340);
        if (highPt && Math.hypot(highPt.x - s.x, highPt.y - s.y) > 42) {
          nextState = 'advance';
          goalX = highPt.x;
          goalY = highPt.y;
        } else {
          nextState = 'hold_angle';
          goalX = s.x;
          goalY = s.y;
        }
      } else if (bestEnemy && bestEnemyVisible) {
        if (bestEnemy.flashedTimer > 0 && (s.role === 'cqb' || s.role === 'assault')) {
          nextState = 'breach';
          goalX = bestEnemy.x;
          goalY = bestEnemy.y;
        } else if (uFlankScore >= maxUtil && bestEnemyDist > 125) {
          nextState = 'flank';
          const fp = this.navGrid.findFlankPoint(s.x, s.y, bestEnemy.x, bestEnemy.y, flankSide, 85);
          goalX = fp.x;
          goalY = fp.y;
        } else if (s.hp < s.maxHp * 0.72 && nearCoverDist > 40 && nearCoverDist < 210 && aimCmd < 0.2) {
          nextState = 'take_cover';
          const cover = this.navGrid.findCoverPoint(
            s.x,
            s.y,
            bestEnemy.x,
            bestEnemy.y,
            220,
            preferElevation
          );
          if (cover) {
            goalX = cover.x;
            goalY = cover.y;
          }
        } else {
          nextState = 'engage';
          goalX = bestEnemy.x;
          goalY = bestEnemy.y;
        }
      } else if (hasKnownThreat) {
        nextState = 'flank';
        const baseDesiredDist = s.role === 'sniper' ? 380 : s.role === 'cqb' ? 95 : 210;
        const desiredDist = baseDesiredDist + ((slot % 3) - 1) * 32;
        const activeFlank = s.stallTicks >= 10 ? -flankSide : flankSide;
        const fp = this.navGrid.findFlankPoint(s.x, s.y, memTargetX, memTargetY, activeFlank, desiredDist);
        goalX = fp.x;
        goalY = fp.y;
      }

      if (nextState !== 'bandage') {
        s.bandageTimer = Math.max(0, s.bandageTimer - DT * 0.5);
      }

      // Guía táctica hacia objetivos en modos Dominación y Demolición
      if (
        this.objectives &&
        nextState !== 'evade_hazard' &&
        nextState !== 'revive_ally' &&
        nextState !== 'bandage' &&
        nextState !== 'reload_cover' &&
        !bestEnemyVisible
      ) {
        if (this.matchMode === 'domination' && this.objectives.zones.length > 0 && (nextState === 'advance' || nextState === 'flank' || nextState === 'hold_angle')) {
          const priorityZones = this.objectives.zones.filter((z) => z.ownerTeam !== s.team || z.contested);
          const pool = priorityZones.length > 0 ? priorityZones : this.objectives.zones;
          let targetZone = pool[0];
          let bestDist = Infinity;
          for (const z of pool) {
            const d = Math.hypot(z.x - s.x, z.y - s.y) + (z.id === slot % pool.length ? -120 : 0);
            if (d < bestDist) {
              bestDist = d;
              targetZone = z;
            }
          }
          nextState = 'advance';
          goalX = targetZone.x;
          goalY = targetZone.y;
        } else if (this.matchMode === 'demolition' && this.objectives.bomb && (nextState === 'advance' || nextState === 'flank' || nextState === 'hold_angle')) {
          const bomb = this.objectives.bomb;
          if (bomb.phase === 'idle' && s.team === bomb.attackerTeam) {
            nextState = 'advance';
            goalX = bomb.x;
            goalY = bomb.y;
          } else if (bomb.phase === 'carried') {
            if (s.team === bomb.attackerTeam) {
              const targetSite = bomb.sites[(s.team + 0) % bomb.sites.length];
              if (s.id === bomb.carrierId || slot % 2 === 0) {
                nextState = 'advance';
                goalX = targetSite.x;
                goalY = targetSite.y;
              }
            } else {
              const guardSite = bomb.sites[slot % bomb.sites.length];
              nextState = 'advance';
              goalX = guardSite.x;
              goalY = guardSite.y;
            }
          } else if (bomb.phase === 'planted') {
            nextState = 'advance';
            goalX = bomb.x;
            goalY = bomb.y;
          }
        }
      }

      // Desbloqueo anti-atasco: forzar replanificación si lleva varios ticks trabado
      if (s.stallTicks >= 10) {
        s.repathTimer = 0;
        if (nextState === 'engage') {
          nextState = 'flank';
        }
      }

      const stateChanged = s.aiState !== nextState;
      s.aiState = nextState;

      // Recalcular ruta A* de forma escalonada o cuando cambia el estado/objetivo
      const directVisibleBreach = nextState === 'breach' && Boolean(bestEnemy && bestEnemyVisible);
      const goalMoved = Math.hypot(goalX - s.aiGoalX, goalY - s.aiGoalY);
      if (
        nextState !== 'hold_angle' &&
        nextState !== 'engage' &&
        !directVisibleBreach &&
        nextState !== 'bandage' &&
        (stateChanged || s.repathTimer <= 0 || goalMoved > 68 || s.aiPath.length === 0)
      ) {
        s.aiGoalX = goalX;
        s.aiGoalY = goalY;
        s.aiPath = this.navGrid.findPath(s.x, s.y, goalX, goalY, 6, nextState !== 'evade_hazard');
        s.repathTimer = nextState === 'evade_hazard' ? 0.14 : 0.22 + (s.id % 5) * 0.03;
      } else if (nextState === 'engage' || nextState === 'hold_angle' || directVisibleBreach || nextState === 'bandage') {
        s.aiPath = [];
      }

      // Consumir waypoint A* alcanzado
      while (s.aiPath.length > 0 && Math.hypot(s.aiPath[0].x - s.x, s.aiPath[0].y - s.y) < 28) {
        s.aiPath.shift();
      }

      // Context-Steering: evaluación de pasillos frontales y flancos con los 4 rayos (-60°, -20°, +20°, +60°)
      const frontClear = Math.min(s.rays[1], s.rays[2]);
      const leftClear = s.rays[0] * 0.55 + s.rays[1];
      const rightClear = s.rays[3] * 0.55 + s.rays[2];
      const corridorTurnBias = leftClear >= rightClear ? -1 : 1;
      const obstacleAhead = frontClear < 0.34 || s.rays[0] < 0.2 || s.rays[3] < 0.2;

      const activeWp = s.aiPath.length > 0 ? s.aiPath[0] : null;
      const navAngleNorm = activeWp
        ? normalizeAngle(Math.atan2(activeWp.y - s.y, activeWp.x - s.x) - s.angle) / Math.PI
        : 0;

      // Asistencia de puntería, orientación de lanzamiento o seguimiento de waypoint A*
      const throwAngleNorm = s.pendingGrenade
        ? normalizeAngle(Math.atan2(s.pendingGrenade.targetY - s.y, s.pendingGrenade.targetX - s.x) - s.angle) / Math.PI
        : 0;
      const desiredAimTurn = s.pendingGrenade
        ? Math.max(-1, Math.min(1, throwAngleNorm * 4.2))
        : bestEnemy && bestEnemyVisible && !isFlashed
          ? Math.max(-1, Math.min(1, enemyAngleNorm * (s.aiming ? 3.8 : 3.2)))
          : activeWp
            ? Math.max(-1, Math.min(1, navAngleNorm * 3.1))
            : bestEnemy && !isFlashed
              ? Math.max(-1, Math.min(1, enemyAngleNorm * 2.2))
              : 0;
      const aimMix = s.pendingGrenade
        ? 0.92
        : bestEnemyVisible && !isFlashed
          ? s.aiming
            ? 0.85
            : 0.7
          : activeWp
            ? 0.76
            : 0.25;
      let finalTurn = turnCmd * (1 - aimMix) + desiredAimTurn * aimMix;
      if (obstacleAhead && !bestEnemyVisible && !activeWp && !s.pendingGrenade) {
        const avoidWeight = frontClear < 0.2 ? 0.72 : 0.48;
        finalTurn = finalTurn * (1 - avoidWeight) + corridorTurnBias * avoidWeight;
      }
      const turnRate = (s.aiming ? 4.8 : 5.6) * (isFlashed ? 0.45 : 1.0);
      s.angle = normalizeAngle(s.angle + finalTurn * turnRate * DT);

      const fx = Math.cos(s.angle);
      const fy = Math.sin(s.angle);
      const lx = -fy;
      const ly = fx;

      // Cálculo de velocidad combinando ruta A*, separación de aliados y modulación neuronal
      let desiredMoveX = 0;
      let desiredMoveY = 0;
      const useNavPath = Boolean(activeWp) && nextState !== 'engage' && nextState !== 'hold_angle' && !directVisibleBreach && nextState !== 'bandage';

      if (nextState === 'bandage') {
        desiredMoveX = 0;
        desiredMoveY = 0;
      } else if (directVisibleBreach && bestEnemy) {
        const bdx = bestEnemy.x - s.x;
        const bdy = bestEnemy.y - s.y;
        const bl = Math.hypot(bdx, bdy) || 1;
        desiredMoveX = bdx / bl;
        desiredMoveY = bdy / bl;
      } else if (useNavPath && activeWp) {
        const dx = activeWp.x - s.x;
        const dy = activeWp.y - s.y;
        const dl = Math.hypot(dx, dy) || 1;
        const dirX = dx / dl;
        const dirY = dy / dl;
        const strafeBias = nextState === 'flank' ? strafeCmd * 0.22 : strafeCmd * 0.14;
        desiredMoveX = dirX - dirY * strafeBias;
        desiredMoveY = dirY + dirX * strafeBias;
      } else if (nextState === 'hold_angle') {
        if (s.reloading) {
          desiredMoveX = 0;
          desiredMoveY = 0;
        } else {
          desiredMoveX = lx * strafeCmd * 0.18;
          desiredMoveY = ly * strafeCmd * 0.18;
        }
      } else {
        let moveFwd = fwdCmd;
        let moveStrafe = strafeCmd;
        if (bestEnemy && bestEnemyVisible) {
          if (bestEnemyDist < wSpec.preferredDist * 0.78 && s.role !== 'cqb') {
            moveFwd = Math.min(moveFwd, -0.35);
          } else if (bestEnemyDist > wSpec.preferredDist * 1.25 && s.role !== 'sniper') {
            moveFwd = Math.max(moveFwd, 0.45);
          }
          if (Math.abs(moveStrafe) < 0.25) {
            moveStrafe = (s.id % 2 === 0 ? 1 : -1) * 0.48;
          }
        }
        desiredMoveX = fx * moveFwd + lx * moveStrafe * 0.78;
        desiredMoveY = fy * moveFwd + ly * moveStrafe * 0.78;
      }

      // Evitar agruparse o bloquear pasillos entre compañeros del mismo equipo
      for (let j = 0; j < this.soldiers.length; j++) {
        if (j === i) continue;
        const ally = this.soldiers[j];
        if (!ally.alive || ally.downed || ally.team !== s.team) continue;
        const adx = s.x - ally.x;
        const ady = s.y - ally.y;
        const ad = Math.hypot(adx, ady);
        if (ad > 0.1 && ad < 58) {
          const push = (1 - ad / 58) * 0.65;
          desiredMoveX += (adx / ad) * push;
          desiredMoveY += (ady / ad) * push;
          if (ad < 42) {
            const dot = (-adx * desiredMoveX - ady * desiredMoveY) / ad;
            if (dot > 0.55) {
              const side = s.id % 2 === 0 ? 1 : -1;
              desiredMoveX += (-ady / ad) * 0.42 * side;
              desiredMoveY += (adx / ad) * 0.42 * side;
            }
          }
        }
      }

      // Deslizamiento de respaldo y salto dinámico sobre cobertura baja si está en flanqueo/evasión o atascado
      if (frontClear < 0.16 && nextState !== 'hold_angle' && nextState !== 'bandage') {
        desiredMoveX += lx * corridorTurnBias * 0.85 - fx * 0.22;
        desiredMoveY += ly * corridorTurnBias * 0.85 - fy * 0.22;
      }
      if (s.stallTicks >= 10 && nextState !== 'bandage') {
        desiredMoveX += lx * corridorTurnBias * 0.9;
        desiredMoveY += ly * corridorTurnBias * 0.9;
      }

      if (
        !isStunned &&
        !isFlashed &&
        !s.jumping &&
        s.jumpCd <= 0 &&
        nearCoverDist < 30 &&
        (frontClear < 0.18 || s.stallTicks >= 8) &&
        (nextState === 'flank' || nextState === 'advance' || nextState === 'evade_hazard' || nextState === 'heal_ally' || nextState === 'revive_ally')
      ) {
        let lowCoverAhead = false;
        let tallObstacleAhead = false;
        const probeX = s.x + desiredMoveX * 26;
        const probeY = s.y + desiredMoveY * 26;
        for (let o = 0; o < this.map.obstacles.length; o++) {
          const ob = this.map.obstacles[o];
          if (ob.destroyed) continue;
          if (segmentIntersectsRect(s.x, s.y, probeX, probeY, ob) !== null) {
            if (ob.kind === 'cover' || ob.kind === 'crate') lowCoverAhead = true;
            else tallObstacleAhead = true;
          }
        }
        if (lowCoverAhead && !tallObstacleAhead) {
          this.triggerJump(s);
        }
      }

      const dLen = Math.hypot(desiredMoveX, desiredMoveY);
      if (dLen > 1) {
        desiredMoveX /= dLen;
        desiredMoveY /= dLen;
      }

      // Modificadores de velocidad por postura, mira, heridas en piernas, flash y fatiga
      let postureSpeedMult = 1.0;
      if (s.jumping) postureSpeedMult = 1.24;
      else if (s.crouching) postureSpeedMult = 0.64;
      if (s.aiming && nextState !== 'evade_hazard' && nextState !== 'retreat') {
        postureSpeedMult *= wSpec.aimSpeedMult;
      }
      if (s.wounds.legs) postureSpeedMult *= 0.68;
      if (isStunned) postureSpeedMult *= 0.48;
      if (isFlashed) postureSpeedMult *= 0.54;
      if (s.stamina < 20) postureSpeedMult *= 0.86;
      if (nextState === 'breach') postureSpeedMult = Math.max(postureSpeedMult, 1.08);
      if (nextState === 'evade_hazard') postureSpeedMult = Math.max(postureSpeedMult, 1.12);

      let targetVx = desiredMoveX * cfg.speed * weatherSpeedMult * postureSpeedMult;
      let targetVy = desiredMoveY * cfg.speed * weatherSpeedMult * postureSpeedMult;

      // Evasión de emergencia si está dentro de un corredor rojo de ataque aéreo
      if (incomingAirstrikeThreat > 0.2 && !isStunned) {
        const evadeWeight = Math.min(0.88, incomingAirstrikeThreat + 0.18);
        targetVx = targetVx * (1 - evadeWeight) + evadeStrikeX * cfg.speed * 1.2 * evadeWeight;
        targetVy = targetVy * (1 - evadeWeight) + evadeStrikeY * cfg.speed * 1.2 * evadeWeight;
      }

      const prevX = s.x;
      const prevY = s.y;
      const curSpdSq = s.vx * s.vx + s.vy * s.vy;
      const tgtSpdSq = targetVx * targetVx + targetVy * targetVy;
      const dotAlign = s.vx * targetVx + s.vy * targetVy;
      const braking = tgtSpdSq < curSpdSq * 0.85 || dotAlign < 0;
      const weatherTraction = this.weather === 'wet' ? 0.72 : 1.0;
      const baseRate = s.jumping ? 3.2 : braking ? 18.5 : 13.5;
      const blend = 1 - Math.exp(-baseRate * weatherTraction * DT);
      s.vx += (targetVx - s.vx) * blend;
      s.vy += (targetVy - s.vy) * blend;
      s.x += s.vx * DT;
      s.y += s.vy * DT;

      // Límites de arena y colisión con coberturas/muros
      s.x = Math.max(24, Math.min(this.map.width - 24, s.x));
      s.y = Math.max(24, Math.min(this.map.height - 24, s.y));
      for (let o = 0; o < this.map.obstacles.length; o++) {
        resolveCircleRect(s, SOLDIER_RADIUS, this.map.obstacles[o]);
      }

      // Consumo y recuperación de estamina (carrera vs reposo/cobertura)
      const actualSpeed = Math.hypot(s.vx, s.vy);
      if (actualSpeed > 112) {
        const drainRate = s.wounds.legs ? 11.5 : 7.5;
        s.stamina = Math.max(0, s.stamina - drainRate * DT);
      } else {
        const recRate = s.crouching || s.inCover ? 16.5 : 11.5;
        s.stamina = Math.min(100, s.stamina + recRate * DT);
      }

      // Apoyo firme en cobertura (braced cover): estabilidad balística adicional
      s.braced =
        s.inCover &&
        !s.jumping &&
        !s.reloading &&
        !isFlashed &&
        !teamJammed &&
        (s.aiming || nextState === 'hold_angle') &&
        actualSpeed < 48;

      // Detectar atasco contra muro sin línea de visión
      const movedStep = Math.hypot(s.x - prevX, s.y - prevY);
      if (movedStep < 0.35 && !bestEnemyVisible && !s.aiming && nextState !== 'bandage' && nextState !== 'revive_ally') {
        s.stallTicks += 1;
      } else {
        s.stallTicks = Math.max(0, s.stallTicks - 2);
      }

      // Combate Cuerpo a Cuerpo (CQB automático/táctico si está a <= 31 px)
      if (!isStunned && !isFlashed && bestEnemy && bestEnemyDist <= 31 && s.meleeCd <= 0) {
        s.meleeCd = 0.65;
        s.meleeTimer = 0.22;
        const mDmg = cfg.meleeDmg;
        bestEnemy.hp -= mDmg;
        bestEnemy.flinchTimer = Math.max(bestEnemy.flinchTimer, 0.25);
        bestEnemy.suppression = Math.min(100, bestEnemy.suppression + 35);
        s.damageDealt += mDmg;

        const kx = (bestEnemy.x - s.x) / Math.max(1, bestEnemyDist);
        const ky = (bestEnemy.y - s.y) / Math.max(1, bestEnemyDist);
        bestEnemy.vx += kx * 180;
        bestEnemy.vy += ky * 180;

        this.pushEvent(
          'melee',
          (s.x + bestEnemy.x) * 0.5,
          (s.y + bestEnemy.y) * 0.5,
          s.team,
          26,
          s.id,
          bestEnemy.id,
          'melee'
        );

        if (bestEnemy.hp <= 0) {
          this.handleDefeatOrDowned(s, bestEnemy, 'melee', s.team, true);
        }
      }

      // Habilidad Especial de Médico: Pulso de curación en área (145 px) + hemostasia
      if (
        !isStunned &&
        !isFlashed &&
        s.role === 'medic' &&
        s.specialCd <= 0 &&
        (injuredAllyDist < 0.24 || s.hp < s.maxHp * 0.75 || s.bleedRate > 0)
      ) {
        let healedSomeone = false;
        for (let j = 0; j < this.soldiers.length; j++) {
          const ally = this.soldiers[j];
          if (!ally.alive || ally.downed || ally.team !== s.team) continue;
          if (ally.hp >= ally.maxHp && ally.bleedRate <= 0) continue;
          if (Math.hypot(ally.x - s.x, ally.y - s.y) <= 145) {
            const healAmt = Math.min(ally.maxHp - ally.hp, 24);
            ally.hp += healAmt;
            if (ally.bleedRate > 0) {
              ally.bleedRate = Math.max(0, ally.bleedRate - 2.5);
              if (ally.bleedRate === 0) ally.wounds.torso = false;
            }
            s.healingDone += Math.max(8, healAmt);
            healedSomeone = true;
          }
        }
        if (healedSomeone) {
          s.specialCd = 2.4;
          s.healTimer = 0.35;
          this.pushEvent('heal', s.x, s.y, s.team, 145, s.id, -1);
        }
      }

      // Lanzamiento táctico estricto + GOAP de granadas (solo usando enemigo visible o última posición conocida de contacto reciente)
      const grenadeFromVisible = bestEnemy && bestEnemyVisible ? bestEnemy : null;
      const grenadeFromContact =
        !grenadeFromVisible && focusContact && this.elapsedTime - focusContact.seenAt < 2.8
          ? focusContact
          : null;
      const hasGrenadeTarget = Boolean(grenadeFromVisible || grenadeFromContact);
      const goapTx = grenadeFromVisible ? grenadeFromVisible.x : grenadeFromContact ? grenadeFromContact.x : 0;
      const goapTy = grenadeFromVisible ? grenadeFromVisible.y : grenadeFromContact ? grenadeFromContact.y : 0;
      const goapVx = grenadeFromVisible ? grenadeFromVisible.vx : grenadeFromContact ? grenadeFromContact.vx : 0;
      const goapVy = grenadeFromVisible ? grenadeFromVisible.vy : grenadeFromContact ? grenadeFromContact.vy : 0;
      const goapRole = grenadeFromVisible ? grenadeFromVisible.role : grenadeFromContact?.lastKnownRole;
      const goapDist = hasGrenadeTarget ? Math.hypot(goapTx - s.x, goapTy - s.y) : Infinity;
      const goapFlushUrgency =
        hasGrenadeTarget &&
        (!grenadeFromVisible || grenadeFromVisible.inCover || grenadeFromVisible.braced || grenadeFromVisible.crouching)
          ? 0.82
          : localHeat > 1.75
            ? 0.78
            : 0.0;
      if (
        !isStunned &&
        !isFlashed &&
        !s.pendingGrenade &&
        !s.reloading &&
        s.grenadeCd <= 0 &&
        s.grenadeQueue.length > 0 &&
        hasGrenadeTarget &&
        goapDist >= 105 &&
        goapDist < 345 &&
        (utilityCmd > 0.32 || (goapFlushUrgency >= 0.78 && utilityCmd > -0.15))
      ) {
        const leadTx = Math.max(30, Math.min(this.map.width - 30, goapTx + goapVx * 0.38));
        const leadTy = Math.max(30, Math.min(this.map.height - 30, goapTy + goapVy * 0.38));
        const gDist = Math.hypot(leadTx - s.x, leadTy - s.y) || 1;
        const gDirX = (leadTx - s.x) / gDist;
        const gDirY = (leadTy - s.y) / gDist;
        const checkReach = Math.min(gDist, 95);
        const tallBlockAhead = hasTallObstacleBlocking(
          s.x + gDirX * 14,
          s.y + gDirY * 14,
          s.x + gDirX * checkReach,
          s.y + gDirY * checkReach,
          this.map.obstacles
        );
        if (!tallBlockAhead && (!bestEnemyVisible || hasLineOfSight(s.x, s.y, leadTx, leadTy, this.map.obstacles, []))) {
          let allyTooClose = false;
          let fragAllyTooClose = false;
          for (let j = 0; j < this.soldiers.length; j++) {
            const ally = this.soldiers[j];
            if (!ally.alive || ally.team !== s.team) continue;
            const allyDist = Math.hypot(ally.x - leadTx, ally.y - leadTy);
            if (allyDist < 130) {
              fragAllyTooClose = true;
            }
            if (allyDist < 88) {
              allyTooClose = true;
            }
          }
          let preferredType: GrenadeKind | undefined;
          let throwTx = leadTx;
          let throwTy = leadTy;
          if (
            (s.hp < s.maxHp * 0.52 || goapRole === 'sniper' || localHeat > 1.75 || allyTooClose) &&
            s.grenadeQueue.includes('smoke')
          ) {
            preferredType = 'smoke';
            if (localHeat > 1.75) {
              throwTx = Math.max(35, Math.min(this.map.width - 35, s.x + (leadTx - s.x) * 0.42));
              throwTy = Math.max(35, Math.min(this.map.height - 35, s.y + (leadTy - s.y) * 0.42));
            }
          } else if (
            !allyTooClose &&
            (!grenadeFromVisible || grenadeFromVisible.inCover || grenadeFromVisible.braced || goapDist < 240) &&
            (!grenadeFromVisible || grenadeFromVisible.flashedTimer <= 0) &&
            s.grenadeQueue.includes('flashbang')
          ) {
            preferredType = 'flashbang';
          } else if (
            !allyTooClose &&
            grenadeFromVisible &&
            (grenadeFromVisible.aiming || grenadeFromVisible.reloading || grenadeFromVisible.crouching) &&
            s.grenadeQueue.includes('emp')
          ) {
            preferredType = 'emp';
          } else if (!fragAllyTooClose && s.grenadeQueue.includes('frag')) {
            preferredType = 'frag';
          }
          if (preferredType && this.startGrenadeWindup(s, throwTx, throwTy, preferredType)) {
            s.grenadeCd = s.role === 'cqb' ? 3.8 : 4.8;
          }
        }
      }

      // Disparo con arma de fuego + Fuego de Supresión coordinado desde el Suppressor de la pizarra
      const highGround = bestEnemy ? s.groundZ > bestEnemy.groundZ + 10 : false;
      const effectiveRange =
        (s.aiming ? wSpec.range * wSpec.aimRangeMult : wSpec.range) * (highGround ? 1.08 : 1.0);
      const isLauncher = wSpec.weaponClass === 'launcher';
      let launcherUnsafe = false;
      if (isLauncher && bestEnemy) {
        if (bestEnemyDist < 68) {
          launcherUnsafe = true;
        } else {
          for (let j = 0; j < this.soldiers.length; j++) {
            const ally = this.soldiers[j];
            if (!ally.alive || ally.team !== s.team) continue;
            if (Math.hypot(ally.x - bestEnemy.x, ally.y - bestEnemy.y) < 64) {
              launcherUnsafe = true;
              break;
            }
          }
        }
      }
      const canSuppressLastKnown =
        !bestEnemyVisible &&
        !isLauncher &&
        isSuppressor &&
        s.lastEnemyId >= 0 &&
        s.ammo > s.maxAmmo * 0.35 &&
        this.elapsedTime - s.lastEnemyTime <= 1.75 &&
        Math.hypot(s.lastEnemyX - s.x, s.lastEnemyY - s.y) <= effectiveRange * 0.9 &&
        !hasTallObstacleBlocking(s.x, s.y, s.lastEnemyX, s.lastEnemyY, this.map.obstacles);

      const fireTargetX = bestEnemy && bestEnemyVisible ? bestEnemy.x : s.lastEnemyX;
      const fireTargetY = bestEnemy && bestEnemyVisible ? bestEnemy.y : s.lastEnemyY;
      const fireTargetDist = bestEnemy && bestEnemyVisible ? bestEnemyDist : Math.hypot(fireTargetX - s.x, fireTargetY - s.y);
      const fireAngleErr =
        bestEnemy && bestEnemyVisible
          ? enemyAngleNorm
          : normalizeAngle(Math.atan2(fireTargetY - s.y, fireTargetX - s.x) - s.angle) / Math.PI;

      if (
        !isStunned &&
        !launcherUnsafe &&
        s.flashedTimer < 0.7 &&
        !s.reloading &&
        !s.pendingGrenade &&
        s.ammo > 0 &&
        ((bestEnemy && bestEnemyVisible && bestEnemyDist <= effectiveRange) || canSuppressLastKnown) &&
        s.fireCd <= 0 &&
        Math.abs(fireAngleErr) < (s.aiming ? 0.2 : 0.16) &&
        actCmd > -0.35
      ) {
        s.ammo -= 1;
        s.shotsFired += 1;
        s.fireCd = wSpec.fireCd * (s.suppression > 70 ? 1.25 : 1.0) * (canSuppressLastKnown ? 1.15 : 1.0);
        s.firingTimer = 0.14;
        this.navGrid.stampInfluence(s.x, s.y, 125, wSpec.weaponClass === 'lmg' ? 1.15 : 0.6);

        let spread = wSpec.spread * (1 + s.recoilBloom * 1.15);
        if (s.aiming) spread *= wSpec.aimSpreadMult;
        if (s.crouching) spread *= 0.65;
        if (s.braced) spread *= 0.58;
        if (s.jumping) spread *= 1.65;
        if (highGround) spread *= 0.88;
        if (actualSpeed > 40) spread *= 1 + Math.min(0.6, (actualSpeed / 180) * 0.48);
        spread += (1 - s.stamina / 100) * 0.045;
        if (s.wounds.arms) spread += 0.055;
        if (s.wounds.head) spread += 0.035;
        spread += (s.suppression / 100) * 0.075;
        if (s.flinchTimer > 0) spread += 0.14;
        if (s.flashedTimer > 0) spread += 0.34;
        if (
          isInSmoke(s.x, s.y, this.smokeClouds) ||
          isInSmoke(fireTargetX, fireTargetY, this.smokeClouds)
        ) {
          spread *= 2.4;
        }
        const targetContact = bestEnemy ? bb?.contacts.get(bestEnemy.id) : focusContact;
        if (teamHasRecon[s.team] && targetContact?.source === 'recon_drone') {
          spread *= 0.9;
        }

        const bloomStep =
          wSpec.recoilStep *
          (s.wounds.arms ? 1.45 : 1.0) *
          (s.braced ? 0.65 : 1.0);
        s.recoilBloom = Math.min(1.0, s.recoilBloom + bloomStep);

        const breathSway =
          ((1 - s.stamina / 100) * 0.038 + (s.wounds.arms ? 0.032 : 0)) *
          Math.sin(this.elapsedTime * 5.2 + s.id * 1.7);
        const baseAimAng = Math.atan2(fireTargetY - s.y, fireTargetX - s.x) + breathSway;
        const weaponKind = this.weaponClassToEventWeapon(wSpec);
        const projKind: ActiveProjectile['kind'] =
          isLauncher ? 'rocket' : wSpec.weaponClass === 'sniper' ? 'sniper' : 'bullet';
        const shotDmg = Math.max(
          3,
          Math.round(wSpec.damage * aSpec.damageMult * (s.aiming ? 1.1 : 1.0))
        );

        for (let pellet = 0; pellet < wSpec.pellets; pellet++) {
          const shotAng = baseAimAng + (Math.random() - 0.5) * spread;
          const speedJitter = wSpec.pellets > 1 ? 0.9 + Math.random() * 0.2 : 1.0;
          this.projectiles.push({
            id: this.nextProjId++,
            ownerId: s.id,
            team: s.team,
            kind: projKind,
            ammoType: s.ammoType,
            weaponId: s.weaponId,
            weapon: weaponKind,
            penetration: wSpec.penetration,
            bleedChance: wSpec.bleedChance,
            ricocheted: false,
            penetrated: false,
            x: s.x + Math.cos(shotAng) * 16,
            y: s.y + Math.sin(shotAng) * 16,
            z: s.z + 18,
            vx: Math.cos(shotAng) * wSpec.bulletSpeed * speedJitter,
            vy: Math.sin(shotAng) * wSpec.bulletSpeed * speedJitter,
            vz: isLauncher ? 26 : 0,
            damage: shotDmg,
            distLeft: isLauncher ? Math.min(effectiveRange, Math.max(24, fireTargetDist - 16)) : effectiveRange,
            fuse: 0,
          });
        }

        if (s.ammo <= 0) {
          this.startReload(s);
        }
      }
    }

    // 2. Separación física soldado-a-soldado + revalidación contra obstáculos
    for (let i = 0; i < this.soldiers.length; i++) {
      const a = this.soldiers[i];
      if (!a.alive) continue;
      for (let j = i + 1; j < this.soldiers.length; j++) {
        const b = this.soldiers[j];
        if (!b.alive) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const minDist = SOLDIER_RADIUS * 2;
        const dSq = dx * dx + dy * dy;
        if (dSq < minDist * minDist && dSq > 1e-6) {
          const d = Math.sqrt(dSq);
          const overlap = (minDist - d) * 0.5;
          const nx = dx / d;
          const ny = dy / d;
          a.x -= nx * overlap;
          a.y -= ny * overlap;
          b.x += nx * overlap;
          b.y += ny * overlap;
        }
      }
    }
    for (let i = 0; i < this.soldiers.length; i++) {
      const s = this.soldiers[i];
      if (!s.alive) continue;
      s.x = Math.max(24, Math.min(this.map.width - 24, s.x));
      s.y = Math.max(24, Math.min(this.map.height - 24, s.y));
      for (let o = 0; o < this.map.obstacles.length; o++) {
        resolveCircleRect(s, SOLDIER_RADIUS, this.map.obstacles[o]);
      }
    }

    // 3. Simulación de balas y granadas
    const survivingProjectiles: ActiveProjectile[] = [];
    for (let i = 0; i < this.projectiles.length; i++) {
      const p = this.projectiles[i];

      if (p.kind === 'grenade') {
        p.fuse -= DT;
        p.vz -= GRENADE_G * DT;
        p.z += p.vz * DT;

        const approxFloorZ = getMapElevationAt(this.map, p.x, p.y) + 3;
        const onGround = p.z <= approxFloorZ + 1.5;
        // Arrastre aéreo ligero en vuelo; mayor fricción al rodar por el suelo
        const drag = Math.exp((onGround ? -2.8 : -0.32) * DT);
        p.vx *= drag;
        p.vy *= drag;
        const nx = p.x + p.vx * DT;
        const ny = p.y + p.vy * DT;
        const gRad = 5;
        const restitution = 0.56;
        const wallFriction = 0.78;

        let nextX = nx;
        let nextY = ny;

        // Rebote físico por normal contra perímetro de la arena
        if (nextX < 22) {
          nextX = 22;
          p.vx = Math.abs(p.vx) * restitution;
          p.vy *= wallFriction;
        } else if (nextX > this.map.width - 22) {
          nextX = this.map.width - 22;
          p.vx = -Math.abs(p.vx) * restitution;
          p.vy *= wallFriction;
        }
        if (nextY < 22) {
          nextY = 22;
          p.vy = Math.abs(p.vy) * restitution;
          p.vx *= wallFriction;
        } else if (nextY > this.map.height - 22) {
          nextY = this.map.height - 22;
          p.vy = -Math.abs(p.vy) * restitution;
          p.vx *= wallFriction;
        }

        // Rebote contra bordes verticales (acantilados sin rampa) de plataformas elevadas
        const zones = this.map.elevationZones;
        if (zones && zones.length > 0) {
          for (let zi = 0; zi < zones.length; zi++) {
            const z = zones[zi];
            const zoneRoofZ = z.elevation + 2;
            if (p.z >= zoneRoofZ) continue;
            const prevInside = p.x >= z.x && p.x <= z.x + z.w && p.y >= z.y && p.y <= z.y + z.h;
            const nextInside =
              nextX >= z.x - gRad &&
              nextX <= z.x + z.w + gRad &&
              nextY >= z.y - gRad &&
              nextY <= z.y + z.h + gRad;
            if (!prevInside && nextInside) {
              const sampleX = Math.max(z.x + 1, Math.min(z.x + z.w - 1, nextX));
              const sampleY = Math.max(z.y + 1, Math.min(z.y + z.h - 1, nextY));
              const targetZ = getMapElevationAt(this.map, sampleX, sampleY) + 3;
              const prevZ = approxFloorZ;
              if (targetZ - prevZ > 8 && p.z < targetZ - 1.5) {
                const penL = Math.abs(nextX - z.x);
                const penR = Math.abs(z.x + z.w - nextX);
                const penT = Math.abs(nextY - z.y);
                const penB = Math.abs(z.y + z.h - nextY);
                const minEdge = Math.min(penL, penR, penT, penB);
                if (minEdge === penL && !z.rampSides.includes('w')) {
                  nextX = z.x - gRad;
                  p.vx = -Math.abs(p.vx) * restitution;
                  p.vy *= wallFriction;
                } else if (minEdge === penR && !z.rampSides.includes('e')) {
                  nextX = z.x + z.w + gRad;
                  p.vx = Math.abs(p.vx) * restitution;
                  p.vy *= wallFriction;
                } else if (minEdge === penT && !z.rampSides.includes('n')) {
                  nextY = z.y - gRad;
                  p.vy = -Math.abs(p.vy) * restitution;
                  p.vx *= wallFriction;
                } else if (minEdge === penB && !z.rampSides.includes('s')) {
                  nextY = z.y + z.h + gRad;
                  p.vy = Math.abs(p.vy) * restitution;
                  p.vx *= wallFriction;
                }
              }
            }
          }
        }

        const floorZ = getMapElevationAt(this.map, nextX, nextY) + 3;
        if (p.z <= floorZ) {
          p.z = floorZ;
          if (p.vz < -35) {
            p.vz = -p.vz * 0.48;
            p.vx *= 0.72;
            p.vy *= 0.72;
          } else {
            p.vz = 0;
          }
        }

        // Rebote físico por normal contra obstáculos activos respetando su elevación real; granadas altas cruzan por encima
        for (let o = 0; o < this.map.obstacles.length; o++) {
          const ob = this.map.obstacles[o];
          if (ob.destroyed) continue;
          const isLowObstacle = ob.kind === 'cover' || ob.kind === 'crate' || ob.kind === 'barrel';
          const obTopZ = (ob.elevation ?? 0) + (isLowObstacle ? 22 : 56);
          if (p.z > obTopZ) continue;

          const closestX = Math.max(ob.x, Math.min(nextX, ob.x + ob.w));
          const closestY = Math.max(ob.y, Math.min(nextY, ob.y + ob.h));
          const dx = nextX - closestX;
          const dy = nextY - closestY;
          const distSq = dx * dx + dy * dy;
          if (distSq < gRad * gRad) {
            if (distSq > 1e-6) {
              const dist = Math.sqrt(distSq);
              const normX = dx / dist;
              const normY = dy / dist;
              const pen = gRad - dist;
              nextX += normX * pen;
              nextY += normY * pen;
              const vn = p.vx * normX + p.vy * normY;
              if (vn < 0) {
                const tx = -normY;
                const ty = normX;
                const vt = p.vx * tx + p.vy * ty;
                const newVn = -vn * restitution;
                const newVt = vt * wallFriction;
                p.vx = normX * newVn + tx * newVt;
                p.vy = normY * newVn + ty * newVt;
              }
            } else {
              // Centro dentro del rectángulo: expulsar por eje de menor penetración
              const penLeft = Math.abs(nextX - ob.x);
              const penRight = Math.abs(ob.x + ob.w - nextX);
              const penTop = Math.abs(nextY - ob.y);
              const penBot = Math.abs(ob.y + ob.h - nextY);
              const minPen = Math.min(penLeft, penRight, penTop, penBot);
              if (minPen === penLeft) {
                nextX = ob.x - gRad;
                p.vx = -Math.abs(p.vx) * restitution;
                p.vy *= wallFriction;
              } else if (minPen === penRight) {
                nextX = ob.x + ob.w + gRad;
                p.vx = Math.abs(p.vx) * restitution;
                p.vy *= wallFriction;
              } else if (minPen === penTop) {
                nextY = ob.y - gRad;
                p.vy = -Math.abs(p.vy) * restitution;
                p.vx *= wallFriction;
              } else {
                nextY = ob.y + ob.h + gRad;
                p.vy = Math.abs(p.vy) * restitution;
                p.vx *= wallFriction;
              }
            }
          }
        }

        p.x = nextX;
        p.y = nextY;

        if (p.fuse <= 0) {
          this.detonateGrenade(p);
          continue;
        }
        survivingProjectiles.push(p);
        continue;
      }

      // Granada de 40mm lanzada desde M32: impacto explosivo directo contra puertas, muros, soldados o suelo
      if (p.kind === 'rocket') {
        p.vz -= 120 * DT;
        p.z = Math.max(getMapElevationAt(this.map, p.x, p.y) + 2, p.z + p.vz * DT);
        const stepX = p.vx * DT;
        const stepY = p.vy * DT;
        const nextPx = p.x + stepX;
        const nextPy = p.y + stepY;
        p.distLeft -= Math.hypot(stepX, stepY);

        const blastRad = (p.weaponId ? WEAPON_CATALOG[p.weaponId]?.blastRadius : undefined) ?? 68;
        let detonateX: number | null = null;
        let detonateY: number | null = null;

        if (nextPx < 20 || nextPx > this.map.width - 20 || nextPy < 20 || nextPy > this.map.height - 20) {
          detonateX = Math.max(20, Math.min(this.map.width - 20, nextPx));
          detonateY = Math.max(20, Math.min(this.map.height - 20, nextPy));
        }

        if (detonateX === null) {
          for (let dIdx = 0; dIdx < this.doors.length; dIdx++) {
            const d = this.doors[dIdx];
            if (d.state === 'open' || d.state === 'breached' || d.openAngle >= 0.45) continue;
            const seg = getDoorSegment(d);
            const dtHit = segmentsIntersectT(p.x, p.y, nextPx, nextPy, seg.x1, seg.y1, seg.x2, seg.y2);
            if (dtHit !== null) {
              detonateX = p.x + stepX * dtHit;
              detonateY = p.y + stepY * dtHit;
              break;
            }
          }
        }

        if (detonateX === null) {
          let bestT = 2;
          for (let o = 0; o < this.map.obstacles.length; o++) {
            const ob = this.map.obstacles[o];
            if (ob.destroyed) continue;
            const t = segmentIntersectsRect(p.x, p.y, nextPx, nextPy, ob);
            if (t !== null && t < bestT) {
              bestT = t;
            }
          }
          if (bestT <= 1) {
            detonateX = p.x + stepX * bestT;
            detonateY = p.y + stepY * bestT;
          }
        }

        if (detonateX === null) {
          const segDx = nextPx - p.x;
          const segDy = nextPy - p.y;
          const segLenSq = segDx * segDx + segDy * segDy || 1;
          for (let sIdx = 0; sIdx < this.soldiers.length; sIdx++) {
            const target = this.soldiers[sIdx];
            if (!target.alive || target.team === p.team) continue;
            const t = Math.max(0, Math.min(1, ((target.x - p.x) * segDx + (target.y - p.y) * segDy) / segLenSq));
            const cx = p.x + segDx * t;
            const cy = p.y + segDy * t;
            if (Math.hypot(target.x - cx, target.y - cy) <= SOLDIER_RADIUS + 4) {
              detonateX = cx;
              detonateY = cy;
              break;
            }
          }
        }

        if (detonateX === null && p.distLeft <= 0) {
          detonateX = nextPx;
          detonateY = nextPy;
        }

        if (detonateX !== null && detonateY !== null) {
          const owner = p.ownerId >= 0 ? this.soldiers[p.ownerId] : null;
          if (owner) owner.shotsHit += 1;
          this.triggerExplosion(detonateX, detonateY, p.team, blastRad, p.damage, p.ownerId, 'launcher');
          continue;
        }

        p.x = nextPx;
        p.y = nextPy;
        survivingProjectiles.push(p);
        continue;
      }

      // Bala o tiro de francotirador con arrastre aerodinámico, supresión, penetración, rebote y blindaje por zona
      const airDrag = Math.exp((p.kind === 'sniper' ? -0.14 : -0.26) * DT);
      p.vx *= airDrag;
      p.vy *= airDrag;
      const stepX = p.vx * DT;
      const stepY = p.vy * DT;
      let nextPx = p.x + stepX;
      let nextPy = p.y + stepY;
      p.distLeft -= Math.hypot(stepX, stepY);

      if (p.distLeft <= 0 || nextPx < 16 || nextPx > this.map.width - 16 || nextPy < 16 || nextPy > this.map.height - 16) {
        continue;
      }

      const aSpec = AMMO_CATALOG[p.ammoType ?? 'fmj'] ?? AMMO_CATALOG.fmj;
      const basePen = p.penetration ?? (p.kind === 'sniper' ? 0.85 : 0.5);
      const baseBleed = p.bleedChance ?? 0.25;
      const pSpeed = Math.hypot(p.vx, p.vy) || 1;
      const dirX = p.vx / pSpeed;
      const dirY = p.vy / pSpeed;

      // Comprobar impacto contra puertas CQB cerradas o entreabiertas
      let hitDoorBlocked = false;
      for (let dIdx = 0; dIdx < this.doors.length; dIdx++) {
        const d = this.doors[dIdx];
        if (d.state === 'open' || d.state === 'breached' || d.openAngle >= 0.45) continue;
        const seg = getDoorSegment(d);
        const dtHit = segmentsIntersectT(p.x, p.y, nextPx, nextPy, seg.x1, seg.y1, seg.x2, seg.y2);
        if (dtHit === null) continue;
        const dHx = p.x + (nextPx - p.x) * dtHit;
        const dHy = p.y + (nextPy - p.y) * dtHit;
        const effDoorPen = basePen * aSpec.coverPenMult;
        d.hp = Math.max(0, d.hp - Math.round(p.damage * (d.material === 'wood' ? 1.0 : 0.72)));
        if (d.hp <= 0) {
          d.state = 'breached';
          d.openAngle = 0.92;
          d.targetAngle = 0.92;
          this.navGrid.updateDoors(this.doors);
          this.doorNavDirty = false;
          this.pushEvent('door_breach', dHx, dHy, p.team, d.length, p.ownerId, -1, p.weapon);
        } else if (d.material === 'wood' && !p.penetrated && effDoorPen > 0.62) {
          p.penetrated = true;
          p.vx *= 0.72;
          p.vy *= 0.72;
          p.damage = Math.max(4, Math.round(p.damage * 0.68));
          this.pushEvent('penetration', dHx, dHy, p.team, 14, p.ownerId, -1, p.weapon);
        } else {
          hitDoorBlocked = true;
          break;
        }
      }
      if (hitDoorBlocked) continue;

      // Comprobar impacto contra obstáculos: rebote superficial o penetración balística
      let hitWall = false;
      let hitObstacle: ArenaObstacle | null = null;
      let hitDetail: RayRectHit | null = null;
      for (let o = 0; o < this.map.obstacles.length; o++) {
        const ob = this.map.obstacles[o];
        if (ob.destroyed) continue;
        const det = segmentRectHitDetail(p.x, p.y, nextPx, nextPy, ob);
        if (det !== null && (!hitDetail || det.tEnter < hitDetail.tEnter)) {
          hitWall = true;
          hitObstacle = ob;
          hitDetail = det;
        }
      }
      if (hitWall && hitObstacle && hitDetail) {
        const hitX = p.x + stepX * hitDetail.tEnter;
        const hitY = p.y + stepY * hitDetail.tEnter;
        const mat =
          hitObstacle.material ??
          (hitObstacle.kind === 'cover' ? 'sandbag' : hitObstacle.kind === 'crate' ? 'sandbag' : 'concrete');
        const absDot = Math.abs(dirX * hitDetail.nx + dirY * hitDetail.ny);

        // 1) Rebote balístico en ángulos rasantes contra metal/hormigón/piedra
        const isHardSurface = mat === 'metal' || mat === 'concrete' || mat === 'stone' || mat === 'cyber';
        const ricochetChance = Math.max(0.1, (mat === 'metal' ? 0.68 : 0.54) + aSpec.ricochetBonus);
        if (
          !p.ricocheted &&
          p.kind !== 'drone' &&
          isHardSurface &&
          absDot < 0.34 &&
          Math.random() < ricochetChance
        ) {
          const vn = p.vx * hitDetail.nx + p.vy * hitDetail.ny;
          const jitter = (Math.random() - 0.5) * 0.08;
          const rvx = (p.vx - 2 * vn * hitDetail.nx) * 0.72;
          const rvy = (p.vy - 2 * vn * hitDetail.ny) * 0.72;
          const cosJ = Math.cos(jitter);
          const sinJ = Math.sin(jitter);
          p.vx = rvx * cosJ - rvy * sinJ;
          p.vy = rvx * sinJ + rvy * cosJ;
          p.x = hitX + hitDetail.nx * 2.5;
          p.y = hitY + hitDetail.ny * 2.5;
          p.damage = Math.max(3, Math.round(p.damage * 0.64));
          p.ricocheted = true;
          hitObstacle.hp -= Math.round(p.damage * 0.4);
          this.pushEvent('ricochet', hitX, hitY, p.team, 16, p.ownerId, -1, p.weapon);
          survivingProjectiles.push(p);
          continue;
        }

        // 2) Penetración balística a través de cobertura ligera o esquinas finas
        const probeThrough = segmentRectHitDetail(
          hitX + dirX * 0.2,
          hitY + dirY * 0.2,
          hitX + dirX * 220,
          hitY + dirY * 220,
          hitObstacle
        );
        const chordPx = probeThrough ? probeThrough.tExit * 220 : Math.min(hitObstacle.w, hitObstacle.h);
        const matResist = mat === 'sandbag' ? 0.42 : mat === 'metal' ? 0.96 : 1.24;
        const effPen = basePen * aSpec.coverPenMult;
        const canPenetrate =
          !p.penetrated &&
          !p.ricocheted &&
          hitObstacle.kind !== 'barrel' &&
          chordPx <= 54 &&
          effPen > matResist * (0.52 + chordPx / 68);

        if (canPenetrate) {
          hitObstacle.hp -= Math.round(p.damage * 0.75);
          p.penetrated = true;
          p.vx *= 0.68;
          p.vy *= 0.68;
          p.damage = Math.max(4, Math.round(p.damage * 0.62));
          nextPx = hitX + dirX * (chordPx + 3.5);
          nextPy = hitY + dirY * (chordPx + 3.5);
          this.pushEvent('penetration', hitX, hitY, p.team, 16, p.ownerId, -1, p.weapon);
          if (hitObstacle.hp <= 0 && !hitObstacle.destroyed) {
            hitObstacle.destroyed = true;
            this.navDirty = true;
            this.pushEvent(
              'destroy',
              hitObstacle.x + hitObstacle.w * 0.5,
              hitObstacle.y + hitObstacle.h * 0.5,
              p.team,
              Math.max(hitObstacle.w, hitObstacle.h),
              p.ownerId,
              -1,
              p.weapon
            );
          }
          p.x = nextPx;
          p.y = nextPy;
          survivingProjectiles.push(p);
          continue;
        }

        // Detenido por el obstáculo
        hitObstacle.hp -= p.damage;
        if (hitObstacle.hp <= 0 && !hitObstacle.destroyed) {
          hitObstacle.destroyed = true;
          this.navDirty = true;
          this.pushEvent(
            'destroy',
            hitObstacle.x + hitObstacle.w * 0.5,
            hitObstacle.y + hitObstacle.h * 0.5,
            p.team,
            Math.max(hitObstacle.w, hitObstacle.h),
            p.ownerId,
            -1,
            p.weapon
          );
          if (hitObstacle.kind === 'barrel') {
            this.triggerExplosion(
              hitObstacle.x + hitObstacle.w * 0.5,
              hitObstacle.y + hitObstacle.h * 0.5,
              p.team,
              102,
              62,
              p.ownerId,
              'barrel'
            );
          }
        }
        continue;
      }

      // Impacto contra soldados y supresión por balas cercanas
      let hitSoldier: PhysicsSoldier | null = null;
      let hitDistFromCenter = 0;
      let hitRadiusUsed = SOLDIER_RADIUS;
      for (let sIdx = 0; sIdx < this.soldiers.length; sIdx++) {
        const target = this.soldiers[sIdx];
        if (!target.alive || target.team === p.team) continue;

        const segDx = nextPx - p.x;
        const segDy = nextPy - p.y;
        const segLenSq = segDx * segDx + segDy * segDy || 1;
        const t = Math.max(0, Math.min(1, ((target.x - p.x) * segDx + (target.y - p.y) * segDy) / segLenSq));
        const closestX = p.x + segDx * t;
        const closestY = p.y + segDy * t;
        const distToRay = Math.hypot(target.x - closestX, target.y - closestY);

        const hitRadius = target.crouching ? SOLDIER_RADIUS - 2.5 : target.z > 12 ? SOLDIER_RADIUS - 3.5 : SOLDIER_RADIUS + 2;
        if (!hitSoldier && distToRay <= hitRadius) {
          hitSoldier = target;
          hitDistFromCenter = distToRay;
          hitRadiusUsed = hitRadius;
        } else if (!target.downed && distToRay <= 36) {
          // Supresión táctica por bala rasante cercana (ametralladoras ligeras y rifles de calibre pesado suprimen más)
          const extraSup = (p.weaponId ? WEAPON_CATALOG[p.weaponId]?.suppressionBonus : undefined) ?? (p.weapon === 'lmg' ? 12 : 0);
          target.suppression = Math.min(100, target.suppression + (p.kind === 'sniper' ? 24 : 12) + extraSup);
        }
      }

      if (hitSoldier) {
        const lateralRatio = Math.min(1, hitDistFromCenter / Math.max(1, hitRadiusUsed));
        const owner = p.ownerId >= 0 ? this.soldiers[p.ownerId] : null;
        const headshotChance =
          lateralRatio < 0.24 ? (p.kind === 'sniper' ? 0.36 : owner?.aiming ? 0.22 : 0.11) : 0.04;
        const roll = Math.random();
        let zone: 'head' | 'torso' | 'arms' | 'legs' = 'torso';
        if (roll < headshotChance) {
          zone = 'head';
        } else if (lateralRatio >= 0.64) {
          zone = hitSoldier.crouching ? 'arms' : Math.random() < 0.52 ? 'arms' : 'legs';
        } else {
          zone = 'torso';
        }

        let rawDmg = p.damage;
        if (hitSoldier.inCover && p.kind === 'bullet' && zone !== 'head') {
          rawDmg = Math.round(rawDmg * (hitSoldier.crouching ? 0.66 : 0.8));
        }

        const effArmorPen = basePen * aSpec.armorPen * (p.penetrated ? 0.68 : 1.0) * (p.ricocheted ? 0.58 : 1.0);

        // Escudo balístico frontal CQB: absorbe proyectiles frontales ligeros; AP/francotirador filtra daño parcial
        if (hitSoldier.hasShield && hitSoldier.shieldHp > 0 && !hitSoldier.downed) {
          const pvShield = Math.hypot(p.vx, p.vy) || 1;
          const incomingX = -p.vx / pvShield;
          const incomingY = -p.vy / pvShield;
          const faceX = Math.cos(hitSoldier.angle);
          const faceY = Math.sin(hitSoldier.angle);
          const shieldDot = incomingX * faceX + incomingY * faceY;
          if (shieldDot > 0.55) {
            const shieldDmg = Math.max(4, Math.round(p.damage * (0.65 + effArmorPen * 0.55)));
            hitSoldier.shieldHp = Math.max(0, hitSoldier.shieldHp - shieldDmg);
            hitSoldier.suppression = Math.min(100, hitSoldier.suppression + (p.kind === 'sniper' ? 22 : 10));
            hitSoldier.vx += (p.vx / pvShield) * (p.kind === 'sniper' ? 46 : 16);
            hitSoldier.vy += (p.vy / pvShield) * (p.kind === 'sniper' ? 46 : 16);
            this.pushEvent('shield_block', hitSoldier.x + faceX * 14, hitSoldier.y + faceY * 14, p.team, 14, p.ownerId, hitSoldier.id, 'shield');
            if (effArmorPen < 0.45 && p.kind !== 'sniper') {
              continue;
            }
            const bleedDmg = Math.max(4, Math.round(p.damage * Math.min(0.45, Math.max(0.18, effArmorPen * 0.55))));
            hitSoldier.hp -= bleedDmg;
            hitSoldier.flinchTimer = Math.max(hitSoldier.flinchTimer, 0.22);
            if (owner && owner.team !== hitSoldier.team) {
              owner.damageDealt += bleedDmg;
              if (p.kind !== 'drone') owner.shotsHit += 1;
              hitSoldier.downedById = owner.id;
              hitSoldier.downedWeapon = p.weapon;
            }
            if (hitSoldier.hp <= 0) {
              this.handleDefeatOrDowned(owner ?? null, hitSoldier, p.weapon, p.team, false);
            }
            continue;
          }
        }

        let hpDmg = rawDmg;
        let lethalHeadshot = false;

        if (zone === 'head') {
          if (hitSoldier.helmet > 0) {
            const penRatio = Math.min(0.85, effArmorPen * 0.72);
            const helmetDmg = Math.round(rawDmg * (0.85 + effArmorPen * 0.4));
            hitSoldier.helmet = Math.max(0, hitSoldier.helmet - helmetDmg);
            hpDmg = Math.max(6, Math.round(rawDmg * (0.35 + penRatio * 0.65)));
            hitSoldier.wounds.head = true;
            hitSoldier.suppression = Math.min(100, hitSoldier.suppression + 48);
          } else {
            hpDmg = Math.round(rawDmg * 1.95);
            hitSoldier.wounds.head = true;
            lethalHeadshot = true;
          }
        } else if (zone === 'torso') {
          if (hitSoldier.armor > 0) {
            const armorMitigation = Math.max(0.18, 0.72 - effArmorPen * 0.55);
            const plateDmg = Math.round(rawDmg * (0.7 + effArmorPen * 0.45));
            hitSoldier.armor = Math.max(0, hitSoldier.armor - plateDmg);
            hpDmg = Math.max(3, Math.round(rawDmg * (1 - armorMitigation)));
            if (hitSoldier.armor <= 0 || effArmorPen > 0.48) {
              hitSoldier.wounds.torso = true;
              hitSoldier.bleedRate = Math.min(6.5, hitSoldier.bleedRate + 1.8 * aSpec.bleedMult);
            }
          } else {
            hpDmg = Math.round(rawDmg * (p.ammoType === 'jhp' ? 1.28 : 1.15));
            hitSoldier.wounds.torso = true;
            hitSoldier.bleedRate = Math.min(6.5, hitSoldier.bleedRate + 2.4 * aSpec.bleedMult);
          }
        } else if (zone === 'arms') {
          hpDmg = Math.max(3, Math.round(rawDmg * 0.82));
          hitSoldier.wounds.arms = true;
          if (Math.random() < baseBleed * aSpec.bleedMult) {
            hitSoldier.bleedRate = Math.min(6.5, hitSoldier.bleedRate + 1.5 * aSpec.bleedMult);
          }
        } else {
          hpDmg = Math.max(3, Math.round(rawDmg * 0.82));
          hitSoldier.wounds.legs = true;
          if (Math.random() < baseBleed * aSpec.bleedMult) {
            hitSoldier.bleedRate = Math.min(6.5, hitSoldier.bleedRate + 1.5 * aSpec.bleedMult);
          }
        }

        const finalHpDmg = hitSoldier.juggernautTimer > 0 ? Math.max(2, Math.round(hpDmg * 0.6)) : hpDmg;
        hitSoldier.hp -= finalHpDmg;
        hitSoldier.flinchTimer = Math.max(hitSoldier.flinchTimer, 0.22);
        const hitSupBonus = (p.weaponId ? WEAPON_CATALOG[p.weaponId]?.suppressionBonus : undefined) ?? (p.weapon === 'lmg' ? 12 : 0);
        hitSoldier.suppression = Math.min(100, hitSoldier.suppression + 26 + hitSupBonus);
        if (owner && owner.team !== hitSoldier.team) {
          hitSoldier.downedById = owner.id;
          hitSoldier.downedWeapon = p.weapon;
        }

        // Retroceso cinético proporcional al calibre
        const pv = Math.hypot(p.vx, p.vy) || 1;
        const kick = p.kind === 'sniper' ? 92 : p.kind === 'drone' ? 28 : 38;
        hitSoldier.vx += (p.vx / pv) * kick * (hitSoldier.crouching ? 0.65 : 1.0);
        hitSoldier.vy += (p.vy / pv) * kick * (hitSoldier.crouching ? 0.65 : 1.0);
        if (owner) {
          owner.damageDealt += hpDmg;
          if (p.kind !== 'drone') owner.shotsHit += 1;
        }

        this.pushEvent('hit', hitSoldier.x, hitSoldier.y, p.team, 14, p.ownerId, hitSoldier.id, p.weapon);

        if (hitSoldier.hp <= 0) {
          this.handleDefeatOrDowned(owner ?? null, hitSoldier, p.weapon, p.team, lethalHeadshot);
        }
        continue;
      }

      // Los disparos de soldados (no de drones) pueden derribar drones o dispositivos desplegables enemigos
      if (p.kind !== 'drone') {
        let hitDroneIdx = -1;
        for (let dIdx = 0; dIdx < this.drones.length; dIdx++) {
          const dr = this.drones[dIdx];
          if (dr.team === p.team) continue;
          if (segmentIntersectsCircle(p.x, p.y, nextPx, nextPy, dr.x, dr.y, 14)) {
            hitDroneIdx = dIdx;
            break;
          }
        }
        if (hitDroneIdx >= 0) {
          const dr = this.drones[hitDroneIdx];
          dr.hp -= p.damage;
          const owner = this.soldiers[p.ownerId];
          if (owner) owner.damageDealt += Math.round(p.damage * 0.5);
          this.pushEvent('hit', dr.x, dr.y, p.team, 12, p.ownerId, -1, p.weapon);
          if (dr.hp <= 0) {
            this.pushEvent('destroy', dr.x, dr.y, p.team, 24, p.ownerId, -1, p.weapon);
            this.drones.splice(hitDroneIdx, 1);
          }
          continue;
        }

        let hitDepIdx = -1;
        for (let dpIdx = 0; dpIdx < this.deployables.length; dpIdx++) {
          const dp = this.deployables[dpIdx];
          if (dp.team === p.team || dp.kind === 'supply_drop') continue;
          if (segmentIntersectsCircle(p.x, p.y, nextPx, nextPy, dp.x, dp.y, 15)) {
            hitDepIdx = dpIdx;
            break;
          }
        }
        if (hitDepIdx >= 0) {
          const dp = this.deployables[hitDepIdx];
          dp.hp -= p.damage;
          const owner = this.soldiers[p.ownerId];
          if (owner) owner.damageDealt += Math.round(p.damage * 0.5);
          this.pushEvent('hit', dp.x, dp.y, p.team, 12, p.ownerId, -1, p.weapon);
          if (dp.hp <= 0) {
            this.pushEvent('destroy', dp.x, dp.y, p.team, 24, p.ownerId, -1, p.weapon);
            this.deployables.splice(hitDepIdx, 1);
          }
          continue;
        }
      }

      p.x = nextPx;
      p.y = nextPy;
      survivingProjectiles.push(p);
    }
    this.projectiles = survivingProjectiles;

    // 4. Actualizar fitness evolutivo y comprobar victoria de escuadrón (2..6 equipos)
    const teamStanding = new Array<number>(this.teamCount).fill(0);
    const teamScore = new Array<number>(this.teamCount).fill(0);

    for (let i = 0; i < this.soldiers.length; i++) {
      const s = this.soldiers[i];
      const accuracyBonus =
        s.shotsFired >= 4 ? (s.shotsHit / s.shotsFired) * 85 : 0;
      const stallPenalty = Math.min(90, s.stallTicks * 0.35);
      s.fitness = Math.max(
        0,
        s.damageDealt * 3 +
          s.kills * 420 +
          s.healingDone * 4.5 +
          accuracyBonus +
          (s.alive && !s.downed ? 300 + s.hp * 2 : s.alive ? 120 : 0) +
          (s.inCover ? 35 : 0) +
          (s.braced ? 20 : 0) +
          (s.crouching && s.inCover ? 15 : 0) -
          stallPenalty
      );

      if (s.team >= 0 && s.team < this.teamCount) {
        if (s.alive && !s.downed) {
          teamStanding[s.team] += 1;
        }
        teamScore[s.team] += s.fitness;
      }
    }

    const objectiveWinner = this.stepObjectives();

    const aliveTeamsList: number[] = [];
    for (let t = 0; t < this.teamCount; t++) {
      if (teamStanding[t] > 0) aliveTeamsList.push(t);
    }

    let winnerTeam: number | null = objectiveWinner;
    if (winnerTeam === null) {
      if (this.matchMode === 'demolition' && this.objectives?.bomb?.phase === 'planted') {
        // Si la bomba ya está plantada y los defensores mueren, ganan atacantes.
        // Si los atacantes mueren, la bomba sigue activa hasta desactivarse o detonar.
        if (teamStanding[this.objectives.bomb.defenderTeam] === 0) {
          winnerTeam = this.objectives.bomb.attackerTeam;
        }
      } else if (aliveTeamsList.length === 1) {
        winnerTeam = aliveTeamsList[0];
      } else if (aliveTeamsList.length === 0) {
        winnerTeam = 0;
        for (let t = 1; t < this.teamCount; t++) {
          if (teamScore[t] > teamScore[winnerTeam]) winnerTeam = t;
        }
      }
    }

    let mvpName = 'Soldado';
    if (winnerTeam !== null) {
      const mvp = [...this.soldiers].sort((a, b) => b.fitness - a.fitness)[0];
      if (mvp) {
        const sqMeta = SQUAD_ROSTER[mvp.team];
        const profile = this.squadProfiles.find((p) => p.index === mvp.team);
        const rawName = profile?.name || sqMeta?.name || `Eq.${mvp.team + 1}`;
        const teamTag = rawName.replace('Escuadrón ', '');
        mvpName = `${teamTag} #${(mvp.id % 5) + 1} (${mvp.kills} bajas)`;
      }
    }

    return {
      winnerTeam,
      finishTimeMs: Math.round(this.elapsedTime * 1000),
      aliveTeams: aliveTeamsList.length,
      mvpName,
    };
  }

  private isPositionEmpJammed(x: number, y: number, team: number): boolean {
    for (let dpIdx = 0; dpIdx < this.deployables.length; dpIdx++) {
      const dp = this.deployables[dpIdx];
      if (dp.kind === 'emp_jammer' && dp.team !== team && dp.stunTimer <= 0) {
        if (Math.hypot(dp.x - x, dp.y - y) <= EMP_JAMMER_RADIUS) {
          return true;
        }
      }
    }
    return false;
  }

  private canSoldierReceiveContact(
    receiver: PhysicsSoldier,
    mem: ContactMemoryEntry,
    receiverJammed: boolean
  ): boolean {
    if (mem.source === 'direct' && mem.reportedById === receiver.id) {
      return true;
    }
    if (receiverJammed) {
      return false;
    }
    if (this.elapsedTime < mem.deliveredAt) {
      return false;
    }
    if (mem.source === 'recon_drone') {
      const drone = this.drones.find(
        (d) => d.id === mem.reportedById && d.team === receiver.team && d.kind === 'recon'
      );
      if (!drone || drone.stunTimer > 0 || this.isPositionEmpJammed(drone.x, drone.y, receiver.team)) {
        return false;
      }
      return Math.hypot(drone.x - receiver.x, drone.y - receiver.y) <= SQUAD_RADIO_RANGE;
    }
    const reporter = this.soldiers[mem.reportedById];
    if (!reporter || !reporter.alive || reporter.team !== receiver.team) {
      return false;
    }
    if (this.isPositionEmpJammed(reporter.x, reporter.y, receiver.team)) {
      return false;
    }
    return Math.hypot(reporter.x - receiver.x, reporter.y - receiver.y) <= SQUAD_RADIO_RANGE;
  }

  private stepDrones(): void {
    // Detectar inhibidores PEM enemigos activos
    for (let i = this.drones.length - 1; i >= 0; i--) {
      const dr = this.drones[i];
      dr.ttl -= DT;
      dr.fireCd = Math.max(0, dr.fireCd - DT);
      dr.firingTimer = Math.max(0, dr.firingTimer - DT);
      dr.stunTimer = Math.max(0, dr.stunTimer - DT);

      for (let dpIdx = 0; dpIdx < this.deployables.length; dpIdx++) {
        const dp = this.deployables[dpIdx];
        if (dp.kind === 'emp_jammer' && dp.team !== dr.team && dp.stunTimer <= 0) {
          if (Math.hypot(dp.x - dr.x, dp.y - dr.y) <= 220) {
            dr.stunTimer = Math.max(dr.stunTimer, 0.35);
          }
        }
      }

      if (dr.ttl <= 0 || dr.hp <= 0) {
        if (dr.kind === 'hunter') {
          this.triggerExplosion(dr.x, dr.y, dr.team, 78, 42, dr.ownerId, 'drone');
        } else if (dr.kind === 'kamikaze') {
          this.triggerExplosion(dr.x, dr.y, dr.team, 98, 64, dr.ownerId, 'drone');
        }
        this.drones.splice(i, 1);
        continue;
      }

      if (dr.stunTimer > 0) continue;

      dr.orbitPhase += DT * (dr.kind === 'recon' ? 2.4 : dr.kind === 'swarm' ? 4.4 : 3.2);
      const owner = this.soldiers[dr.ownerId];

      // Buscar enemigo en pie más cercano (el dron escanea solo dentro de su radio y sin muros altos que bloqueen)
      let target: PhysicsSoldier | null = null;
      let targetDist = Infinity;
      const scanRange = dr.kind === 'recon' ? RECON_SCAN_RADIUS : Infinity;
      const droneBb = dr.team >= 0 && dr.team < this.squadBlackboards.length ? this.squadBlackboards[dr.team] : null;
      for (let j = 0; j < this.soldiers.length; j++) {
        const cand = this.soldiers[j];
        if (!cand.alive || cand.downed || cand.team === dr.team) continue;
        const d = Math.hypot(cand.x - dr.x, cand.y - dr.y);
        if (dr.kind === 'recon') {
          if (
            !this.isPositionEmpJammed(dr.x, dr.y, dr.team) &&
            d <= RECON_SCAN_RADIUS &&
            !hasTallObstacleBlocking(dr.x, dr.y, cand.x, cand.y, this.map.obstacles)
          ) {
            if (droneBb) {
              const prev = droneBb.contacts.get(cand.id);
              const keepRelayTime =
                prev && prev.source === 'recon_drone' && prev.reportedById === dr.id
                  ? prev.deliveredAt
                  : this.elapsedTime + SQUAD_RADIO_DELAY;
              droneBb.contacts.set(cand.id, {
                enemyId: cand.id,
                x: cand.x,
                y: cand.y,
                vx: cand.vx,
                vy: cand.vy,
                seenAt: this.elapsedTime,
                deliveredAt: keepRelayTime,
                team: cand.team,
                source: 'recon_drone',
                reportedById: dr.id,
                lastKnownHpRatio: cand.hp / Math.max(1, cand.maxHp),
                lastKnownRole: cand.role,
              });
            }
            if (d < targetDist) {
              targetDist = d;
              target = cand;
            }
          }
        } else if (d < targetDist && d <= scanRange) {
          targetDist = d;
          target = cand;
        }
      }

      let goalX = dr.x;
      let goalY = dr.y;
      const moveSpeed =
        dr.kind === 'kamikaze' ? 380 : dr.kind === 'hunter' ? 278 : dr.kind === 'swarm' ? 310 : 205;

      if ((dr.kind === 'hunter' || dr.kind === 'kamikaze') && target) {
        goalX = target.x;
        goalY = target.y;
      } else if (dr.kind === 'swarm' && target) {
        goalX = target.x + Math.cos(dr.orbitPhase) * 95;
        goalY = target.y + Math.sin(dr.orbitPhase) * 95;
      } else if (owner && owner.alive && !owner.downed) {
        goalX = owner.x + Math.cos(dr.orbitPhase) * 62;
        goalY = owner.y + Math.sin(dr.orbitPhase) * 62;
      } else if (target) {
        const angToTarget = Math.atan2(dr.y - target.y, dr.x - target.x) + dr.orbitPhase * 0.25;
        goalX = target.x + Math.cos(angToTarget) * 145;
        goalY = target.y + Math.sin(angToTarget) * 145;
      }

      const dx = goalX - dr.x;
      const dy = goalY - dr.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 4) {
        const step = Math.min(dist, moveSpeed * DT);
        dr.x += (dx / dist) * step;
        dr.y += (dy / dist) * step;
      }
      dr.x = Math.max(28, Math.min(this.map.width - 28, dr.x));
      dr.y = Math.max(28, Math.min(this.map.height - 28, dr.y));

      if (target) {
        dr.angle = Math.atan2(target.y - dr.y, target.x - dr.x);
        const curDist = Math.hypot(target.x - dr.x, target.y - dr.y);

        // Dron cazador o kamikaze detona carga explosiva al alcanzar al enemigo
        if (dr.kind === 'hunter' && curDist <= 34) {
          this.triggerExplosion(dr.x, dr.y, dr.team, 82, 46, dr.ownerId, 'drone');
          this.drones.splice(i, 1);
          continue;
        }
        if (dr.kind === 'kamikaze' && curDist <= 32) {
          this.triggerExplosion(dr.x, dr.y, dr.team, 98, 64, dr.ownerId, 'drone');
          this.drones.splice(i, 1);
          continue;
        }

        // Disparo aéreo (kamikaze solo embiste)
        if (dr.kind === 'kamikaze') continue;
        const range = dr.kind === 'recon' ? 370 : dr.kind === 'swarm' ? 280 : 300;
        if (curDist <= range && dr.fireCd <= 0) {
          let blocked = false;
          for (let o = 0; o < this.map.obstacles.length; o++) {
            const ob = this.map.obstacles[o];
            if (ob.destroyed || ob.kind === 'cover' || ob.kind === 'crate' || ob.kind === 'barrel') continue;
            if (segmentIntersectsRect(dr.x, dr.y, target.x, target.y, ob) !== null) {
              blocked = true;
              break;
            }
          }
          if (!blocked) {
            dr.fireCd = dr.kind === 'recon' ? 0.44 : dr.kind === 'swarm' ? 0.48 : 0.34;
            dr.firingTimer = 0.14;
            const shotAng = dr.angle + (Math.random() - 0.5) * 0.06;
            const spd = 820;
            this.projectiles.push({
              id: this.nextProjId++,
              ownerId: dr.ownerId,
              team: dr.team,
              kind: 'drone',
              ammoType: 'fmj',
              weapon: 'drone',
              penetration: 0.4,
              bleedChance: 0.18,
              ricocheted: false,
              penetrated: false,
              x: dr.x + Math.cos(shotAng) * 14,
              y: dr.y + Math.sin(shotAng) * 14,
              z: dr.z,
              vx: Math.cos(shotAng) * spd,
              vy: Math.sin(shotAng) * spd,
              vz: 0,
              damage: dr.kind === 'recon' ? 9 : dr.kind === 'swarm' ? 8 : 11,
              distLeft: range,
              fuse: 0,
            });
          }
        }
      }
    }
  }

  private stepDeployables(): void {
    for (let i = this.deployables.length - 1; i >= 0; i--) {
      const dp = this.deployables[i];
      dp.ttl -= DT;
      dp.fireCd = Math.max(0, dp.fireCd - DT);
      dp.activeTimer = Math.max(0, dp.activeTimer - DT);
      dp.stunTimer = Math.max(0, dp.stunTimer - DT);

      if (dp.ttl <= 0 || dp.hp <= 0) {
        this.deployables.splice(i, 1);
        continue;
      }

      if (dp.kind === 'supply_drop') {
        for (let sIdx = 0; sIdx < this.soldiers.length; sIdx++) {
          const ally = this.soldiers[sIdx];
          if (!ally.alive || ally.downed || ally.team !== dp.team) continue;
          const needs =
            ally.armor < ally.maxArmor * 0.85 ||
            ally.helmet < ally.maxHelmet * 0.85 ||
            ally.hp < ally.maxHp * 0.85 ||
            ally.ammo < ally.maxAmmo * 0.65 ||
            ally.bleedRate > 0;
          if (!needs) continue;
          if (Math.hypot(ally.x - dp.x, ally.y - dp.y) <= 48) {
            ally.armor = Math.min(ally.maxArmor, ally.armor + 45);
            ally.helmet = Math.min(ally.maxHelmet, ally.helmet + 35);
            ally.hp = Math.min(ally.maxHp, ally.hp + 32);
            ally.bleedRate = 0;
            ally.wounds.head = false;
            ally.wounds.torso = false;
            ally.wounds.arms = false;
            ally.wounds.legs = false;
            ally.ammo = ally.maxAmmo;
            if (ally.grenadeQueue.length < 2) {
              ally.grenadeQueue.push(ally.role === 'cqb' ? 'flashbang' : 'frag');
            }
            ally.healTimer = 0.35;
            dp.usesLeft -= 1;
            dp.activeTimer = 0.3;
            this.pushEvent('heal', dp.x, dp.y, dp.team, 48, dp.ownerId, ally.id);
            if (dp.usesLeft <= 0) {
              this.deployables.splice(i, 1);
              break;
            }
          }
        }
        continue;
      }

      if (dp.kind === 'emp_jammer') {
        dp.activeTimer = dp.stunTimer > 0 ? 0 : 0.25;
        continue;
      }

      // Desactivar dispositivos electrónicos afectados por un PEM enemigo
      if (dp.stunTimer > 0) continue;
      for (let otherIdx = 0; otherIdx < this.deployables.length; otherIdx++) {
        const jam = this.deployables[otherIdx];
        if (jam.kind === 'emp_jammer' && jam.team !== dp.team && jam.stunTimer <= 0) {
          if (Math.hypot(jam.x - dp.x, jam.y - dp.y) <= 220) {
            dp.stunTimer = Math.max(dp.stunTimer, 0.35);
            break;
          }
        }
      }
      if (dp.stunTimer > 0) continue;

      if (dp.kind === 'trophy_system') {
        dp.angle += DT * 3.4;
        dp.activeTimer = 0.25;
        for (let pIdx = this.projectiles.length - 1; pIdx >= 0; pIdx--) {
          const pr = this.projectiles[pIdx];
          if ((pr.kind !== 'grenade' && pr.kind !== 'rocket') || pr.team === dp.team) continue;
          if (Math.hypot(pr.x - dp.x, pr.y - dp.y) <= 165) {
            this.pushEvent('trophy_intercept', pr.x, pr.y, dp.team, 36, dp.ownerId, -1);
            this.projectiles.splice(pIdx, 1);
            dp.usesLeft -= 1;
            dp.activeTimer = 0.6;
            if (dp.usesLeft <= 0) {
              this.deployables.splice(i, 1);
              break;
            }
          }
        }
        continue;
      }

      if (dp.kind === 'claymore_mine') {
        dp.activeTimer = dp.fireCd <= 0 ? 0.25 : 0;
        if (dp.fireCd > 0) continue;
        const dirX = Math.cos(dp.angle);
        const dirY = Math.sin(dp.angle);
        let triggered = false;
        for (let sIdx = 0; sIdx < this.soldiers.length; sIdx++) {
          const cand = this.soldiers[sIdx];
          if (!cand.alive || cand.team === dp.team) continue;
          const dx = cand.x - dp.x;
          const dy = cand.y - dp.y;
          const dist = Math.hypot(dx, dy);
          if (dist <= 95 && dist > 0.1) {
            const dot = (dx * dirX + dy * dirY) / dist;
            if (dot >= 0.70) {
              triggered = true;
              break;
            }
          }
        }
        if (triggered) {
          this.pushEvent('claymore_trip', dp.x, dp.y, dp.team, 98, dp.ownerId, -1, 'claymore');
          const blastX = dp.x + dirX * 36;
          const blastY = dp.y + dirY * 36;
          this.triggerExplosion(blastX, blastY, dp.team, 98, 86, dp.ownerId, 'claymore');
          this.deployables.splice(i, 1);
        }
        continue;
      }

      if (dp.kind === 'field_medic') {
        dp.angle += DT * 1.4;
        if (dp.fireCd > 0) continue;
        let helped = false;
        for (let sIdx = 0; sIdx < this.soldiers.length; sIdx++) {
          const ally = this.soldiers[sIdx];
          if (!ally.alive || ally.team !== dp.team) continue;
          if (Math.hypot(ally.x - dp.x, ally.y - dp.y) > 105) continue;
          if (ally.downed) {
            ally.downed = false;
            ally.downedTimer = 0;
            ally.reviveProgress = 0;
            ally.hp = Math.round(ally.maxHp * 0.55);
            ally.bleedRate = 0;
            ally.healTimer = 0.45;
            this.pushEvent('revive', ally.x, ally.y, dp.team, 48, dp.ownerId, ally.id);
            helped = true;
          } else if (ally.hp < ally.maxHp * 0.9 || ally.bleedRate > 0) {
            ally.hp = Math.min(ally.maxHp, ally.hp + 28);
            ally.bleedRate = 0;
            ally.wounds.arms = false;
            ally.wounds.legs = false;
            ally.healTimer = 0.4;
            this.pushEvent('heal', ally.x, ally.y, dp.team, 48, dp.ownerId, ally.id);
            helped = true;
          }
          if (helped) {
            dp.fireCd = 1.1;
            dp.activeTimer = 0.45;
            dp.usesLeft -= 1;
            if (dp.usesLeft <= 0) {
              this.deployables.splice(i, 1);
            }
            break;
          }
        }
        continue;
      }

      // Torreta Autónoma (sentry_turret)
      let target: PhysicsSoldier | null = null;
      let bestDist = 360;
      for (let sIdx = 0; sIdx < this.soldiers.length; sIdx++) {
        const cand = this.soldiers[sIdx];
        if (!cand.alive || cand.downed || cand.team === dp.team) continue;
        const d = Math.hypot(cand.x - dp.x, cand.y - dp.y);
        if (d <= bestDist && hasLineOfSight(dp.x, dp.y, cand.x, cand.y, this.map.obstacles, this.smokeClouds)) {
          bestDist = d;
          target = cand;
        }
      }

      if (target) {
        dp.angle = Math.atan2(target.y - dp.y, target.x - dp.x);
        if (dp.fireCd <= 0) {
          dp.fireCd = 0.26;
          dp.activeTimer = 0.14;
          const shotAng = dp.angle + (Math.random() - 0.5) * 0.07;
          const spd = 840;
          this.projectiles.push({
            id: this.nextProjId++,
            ownerId: dp.ownerId,
            team: dp.team,
            kind: 'bullet',
            ammoType: 'fmj',
            weapon: 'sentry',
            penetration: 0.58,
            bleedChance: 0.24,
            ricocheted: false,
            penetrated: false,
            x: dp.x + Math.cos(shotAng) * 14,
            y: dp.y + Math.sin(shotAng) * 14,
            z: dp.z + 18,
            vx: Math.cos(shotAng) * spd,
            vy: Math.sin(shotAng) * spd,
            vz: 0,
            damage: 11,
            distLeft: 360,
            fuse: 0,
          });
        }
      }
    }
  }

  private stepAirstrikes(): void {
    const heFractions = [0.14, 0.38, 0.62, 0.86];
    const smokeFractions = [0.2, 0.5, 0.8];
    for (let i = this.airstrikes.length - 1; i >= 0; i--) {
      const as = this.airstrikes[i];
      as.timer -= DT;

      if (as.phase === 'warning') {
        if (as.timer <= 0) {
          as.phase = 'striking';
          as.duration = as.kind === 'smoke' ? 0.75 : 0.9;
          as.timer = as.duration;
        }
        continue;
      }

      const fractions = as.kind === 'smoke' ? smokeFractions : heFractions;
      const progress = Math.max(0, Math.min(1, 1 - as.timer / Math.max(0.01, as.duration)));
      while (as.bombsDropped < fractions.length && progress >= fractions[as.bombsDropped]) {
        const f = fractions[as.bombsDropped];
        const bx = as.startX + (as.endX - as.startX) * f;
        const by = as.startY + (as.endY - as.startY) * f;
        if (as.kind === 'smoke') {
          this.smokeClouds.push({
            id: this.nextSmokeId++,
            x: bx,
            y: by,
            radius: as.radius,
            ttl: 7.5,
            team: as.team,
          });
          this.pushEvent('smoke', bx, by, as.team, as.radius, as.ownerId, -1, 'smoke');
        } else if (as.kind === 'napalm') {
          this.fireZones.push({
            id: this.nextFireZoneId++,
            ownerId: as.ownerId,
            team: as.team,
            x: bx,
            y: by,
            radius: as.radius,
            ttl: 6.5,
            tickCd: 0.15,
          });
          this.triggerExplosion(bx, by, as.team, as.radius * 0.78, 28, as.ownerId, 'napalm');
        } else {
          this.triggerExplosion(bx, by, as.team, as.radius, 54, as.ownerId, 'airstrike');
        }
        as.bombsDropped += 1;
      }

      if (as.timer <= 0) {
        this.airstrikes.splice(i, 1);
      }
    }
  }

  private stepFireZones(): void {
    for (let i = this.fireZones.length - 1; i >= 0; i--) {
      const fz = this.fireZones[i];
      fz.ttl -= DT;
      fz.tickCd -= DT;
      if (fz.ttl <= 0) {
        this.fireZones.splice(i, 1);
        continue;
      }
      if (fz.tickCd <= 0) {
        fz.tickCd = 0.45;
        const owner = fz.ownerId >= 0 ? this.soldiers[fz.ownerId] : null;
        for (let sIdx = 0; sIdx < this.soldiers.length; sIdx++) {
          const target = this.soldiers[sIdx];
          if (!target.alive || target.team === fz.team) continue;
          if (Math.hypot(target.x - fz.x, target.y - fz.y) <= fz.radius) {
            const raw = target.juggernautTimer > 0 ? 5 : 9;
            target.hp -= raw;
            target.suppression = Math.min(100, target.suppression + 14);
            if (owner) owner.damageDealt += raw;
            if (target.hp <= 0) {
              this.handleDefeatOrDowned(owner, target, 'napalm', fz.team, false);
            }
          }
        }
      }
    }
  }

  public getSoldierSnapshots(): SoldierSnapshot[] {
    return this.soldiers.map((s) => ({
      id: s.id,
      team: s.team,
      role: s.role,
      weaponId: s.weaponId,
      ammoType: s.ammoType,
      x: Math.round(s.x * 10) / 10,
      y: Math.round(s.y * 10) / 10,
      z: Math.round(s.z * 10) / 10,
      vx: Math.round(s.vx * 10) / 10,
      vy: Math.round(s.vy * 10) / 10,
      angle: Math.round(s.angle * 1000) / 1000,
      hp: Math.max(0, Math.round(s.hp)),
      maxHp: s.maxHp,
      armor: Math.max(0, Math.round(s.armor)),
      maxArmor: s.maxArmor,
      helmet: Math.max(0, Math.round(s.helmet)),
      maxHelmet: s.maxHelmet,
      stamina: Math.round(s.stamina),
      suppression: Math.round(s.suppression),
      bleedRate: Math.round(s.bleedRate * 10) / 10,
      downed: s.downed,
      downedTimer: s.downed ? Math.max(0, Math.round(s.downedTimer * 10) / 10) : 0,
      flashed: s.flashedTimer > 0,
      braced: s.braced,
      wounds: { ...s.wounds },
      alive: s.alive,
      firing: s.firingTimer > 0,
      meleeing: s.meleeTimer > 0,
      healing: s.healTimer > 0,
      throwing: s.throwTimer > 0,
      inCover: s.inCover,
      aiming: s.aiming,
      crouching: s.crouching,
      jumping: s.jumping,
      reloading: s.reloading,
      stunned: s.stunTimer > 0,
      ammo: s.ammo,
      maxAmmo: s.maxAmmo,
      grenadesLeft: s.grenadeQueue.length,
      kills: s.kills,
      streak: s.streak,
      damageDealt: Math.round(s.damageDealt),
      fitness: Math.round(s.fitness),
      rays: [
        Math.round(s.rays[0] * 100) / 100,
        Math.round(s.rays[1] * 100) / 100,
        Math.round(s.rays[2] * 100) / 100,
        Math.round(s.rays[3] * 100) / 100,
      ],
      aiState: s.aiState,
      aiPath:
        s.aiPath.length > 0
          ? s.aiPath.slice(0, 5).map((pt) => ({ x: Math.round(pt.x), y: Math.round(pt.y) }))
          : undefined,
      hasShield: s.hasShield,
      shieldHp: Math.max(0, Math.round(s.shieldHp)),
      maxShieldHp: s.maxShieldHp,
      lightOn: s.lightOn,
      tacticalAction: s.tacticalAction,
      opticKind: s.opticKind,
      juggernaut: s.juggernautTimer > 0,
    }));
  }

  private isInsideRoofZone(x: number, y: number): boolean {
    const zones = this.map.roofZones;
    if (!zones || zones.length === 0) return false;
    for (let i = 0; i < zones.length; i++) {
      const rz = zones[i];
      if (x >= rz.x && x <= rz.x + rz.w && y >= rz.y && y <= rz.y + rz.h) {
        return true;
      }
    }
    return false;
  }

  private stepDoors(): void {
    for (let i = 0; i < this.doors.length; i++) {
      const d = this.doors[i];
      if (d.state === 'breached') continue;
      const prevBlocking = d.openAngle < 0.45;
      const diff = d.targetAngle - d.openAngle;
      if (Math.abs(diff) > 0.005) {
        d.openAngle += Math.sign(diff) * Math.min(Math.abs(diff), DT * 2.6);
        const nowBlocking = d.openAngle < 0.45;
        if (prevBlocking !== nowBlocking) {
          this.doorNavDirty = true;
        }
      }
      if (d.state === 'closed') {
        const seg = getDoorSegment(d);
        const mx = (seg.x1 + seg.x2) * 0.5;
        const my = (seg.y1 + seg.y2) * 0.5;
        for (let sIdx = 0; sIdx < this.soldiers.length; sIdx++) {
          const s = this.soldiers[sIdx];
          if (!s.alive || s.downed) continue;
          const dist = Math.hypot(s.x - mx, s.y - my);
          if (dist < 42) {
            if (s.role === 'cqb') {
              d.state = 'open';
              d.targetAngle = 0.94;
              d.openAngle = Math.max(d.openAngle, 0.55);
              s.kickTimer = 0.35;
              s.tacticalAction = 'kick_door';
              this.doorNavDirty = true;
              this.pushEvent('door_breach', mx, my, s.team, d.length, s.id, -1);
            } else {
              d.state = 'ajar';
              d.targetAngle = 0.85;
              s.tacticalAction = 'peek_door';
              this.pushEvent('door_open', mx, my, s.team, d.length, s.id, -1);
            }
            break;
          }
        }
      }
    }
  }

  public getDoorSnapshots(): DoorSnapshot[] {
    return this.doors.map((d) => ({
      id: d.id,
      openAngle: Math.round(d.openAngle * 100) / 100,
      state: d.state,
      hp: Math.max(0, Math.round(d.hp)),
    }));
  }

  public getProjectileSnapshots(): ProjectileSnapshot[] {
    return this.projectiles.map((p) => ({
      id: p.id,
      team: p.team,
      kind: p.kind,
      grenadeType: p.grenadeType,
      ammoType: p.ammoType,
      weaponId: p.weaponId,
      ricocheted: p.ricocheted || undefined,
      penetrated: p.penetrated || undefined,
      x: Math.round(p.x * 10) / 10,
      y: Math.round(p.y * 10) / 10,
      z: Math.round(p.z * 10) / 10,
      vx: Math.round(p.vx),
      vy: Math.round(p.vy),
      vz: Math.round(p.vz),
      fuse: p.kind === 'grenade' ? Math.round(p.fuse * 100) / 100 : undefined,
    }));
  }

  public getSmokeSnapshots(): SmokeCloudSnapshot[] {
    return this.smokeClouds.map((sm) => ({
      id: sm.id,
      x: Math.round(sm.x),
      y: Math.round(sm.y),
      radius: Math.round(sm.radius),
      ttl: Math.round(sm.ttl * 10) / 10,
      team: sm.team,
    }));
  }

  public getDroneSnapshots(): DroneSnapshot[] {
    return this.drones.map((dr) => ({
      id: dr.id,
      ownerId: dr.ownerId,
      team: dr.team,
      kind: dr.kind,
      x: Math.round(dr.x * 10) / 10,
      y: Math.round(dr.y * 10) / 10,
      z: Math.round(dr.z),
      angle: Math.round(dr.angle * 1000) / 1000,
      hp: Math.max(0, Math.round(dr.hp)),
      maxHp: dr.maxHp,
      stunned: dr.stunTimer > 0,
      firing: dr.firingTimer > 0,
    }));
  }

  public getDeployableSnapshots(): DeployableSnapshot[] {
    return this.deployables.map((dp) => ({
      id: dp.id,
      ownerId: dp.ownerId,
      team: dp.team,
      kind: dp.kind,
      x: Math.round(dp.x * 10) / 10,
      y: Math.round(dp.y * 10) / 10,
      z: Math.round(dp.z),
      angle: Math.round(dp.angle * 1000) / 1000,
      hp: Math.max(0, Math.round(dp.hp)),
      maxHp: dp.maxHp,
      ttl: Math.round(dp.ttl * 10) / 10,
      active: dp.activeTimer > 0 && dp.stunTimer <= 0,
      usesLeft: dp.usesLeft,
    }));
  }

  public getAirstrikeSnapshots(): AirstrikeSnapshot[] {
    return this.airstrikes.map((as) => ({
      id: as.id,
      ownerId: as.ownerId,
      team: as.team,
      startX: Math.round(as.startX),
      startY: Math.round(as.startY),
      endX: Math.round(as.endX),
      endY: Math.round(as.endY),
      radius: Math.round(as.radius),
      phase: as.phase,
      progress: Math.round(Math.max(0, Math.min(1, 1 - as.timer / Math.max(0.01, as.duration))) * 100) / 100,
      kind: as.kind,
    }));
  }

  public getFireZoneSnapshots(): FireZoneSnapshot[] {
    return this.fireZones.map((fz) => ({
      id: fz.id,
      x: Math.round(fz.x),
      y: Math.round(fz.y),
      radius: Math.round(fz.radius),
      ttl: Math.round(fz.ttl * 10) / 10,
      team: fz.team,
    }));
  }

  public getDestroyedObstacleIds(): number[] {
    const out: number[] = [];
    for (let i = 0; i < this.map.obstacles.length; i++) {
      if (this.map.obstacles[i].destroyed) {
        out.push(this.map.obstacles[i].id);
      }
    }
    return out;
  }

  public setMatchMode(mode: MatchMode): void {
    this.matchMode = mode;
    this.objectives = createInitialObjectives(mode, this.map, this.teamCount, this.navGrid);
    this.dominationScoreAccum = new Array(this.teamCount).fill(0);
  }

  public setSquadProfiles(profiles: SquadCustomProfile[]): void {
    this.squadProfiles = profiles.map((p) => ({
      ...p,
      ...(p.slots ? { slots: p.slots.map((sl) => ({ ...sl })) } : {}),
    }));
  }

  public getObjectiveSnapshot(): MatchObjectiveState | null {
    if (!this.objectives) return null;
    return {
      mode: this.objectives.mode,
      targetScore: this.objectives.targetScore,
      teamScores: this.objectives.teamScores.map((s) => Math.floor(s)),
      zones: this.objectives.zones.map((z) => ({ ...z, progress: Math.round(z.progress) })),
      bomb: this.objectives.bomb
        ? {
            ...this.objectives.bomb,
            timer: Math.round(this.objectives.bomb.timer * 10) / 10,
            defuseProgress: Math.round(this.objectives.bomb.defuseProgress * 100) / 100,
            sites: this.objectives.bomb.sites.map((st) => ({ ...st })),
          }
        : null,
      firstBloodTeam: this.objectives.firstBloodTeam,
      firstBloodSoldierId: this.objectives.firstBloodSoldierId,
    };
  }

  public getAiTelemetryOverlay(): AiTelemetryOverlay {
    const mapHeat = this.navGrid.getInfluenceHeatmap(20, 13);
    const blackboards: AiBlackboardEntry[] = this.squadBlackboards.map((bb, team) => ({
      team,
      focusTargetId: bb.focusEnemyId,
      suppressorId: bb.suppressorId,
      flankerId: bb.flankerId,
      breacherId: bb.breacherId,
      breachDoorId: bb.breachDoorId,
      woundedAllyId: bb.woundedAlly ? bb.woundedAlly.id : -1,
      downedAllyId: bb.downedAlly ? bb.downedAlly.id : -1,
      hasRecon: bb.hasRecon,
      contactCount: bb.contacts.size,
    }));
    return {
      cols: mapHeat.cols,
      rows: mapHeat.rows,
      heat: mapHeat.heat,
      blackboards,
      updatedAt: Date.now(),
    };
  }

  private stepObjectives(): number | null {
    if (!this.objectives) return null;
    if (this.matchMode === 'domination') {
      const target = this.objectives.targetScore || DOMINATION_TARGET_SCORE;
      for (let i = 0; i < this.objectives.zones.length; i++) {
        const z = this.objectives.zones[i];
        const present = new Array(this.teamCount).fill(0);
        for (let sIdx = 0; sIdx < this.soldiers.length; sIdx++) {
          const s = this.soldiers[sIdx];
          if (!s.alive || s.downed || s.team < 0 || s.team >= this.teamCount) continue;
          if (Math.hypot(s.x - z.x, s.y - z.y) <= z.radius) {
            present[s.team] += 1;
          }
        }
        const activeTeams: number[] = [];
        for (let t = 0; t < this.teamCount; t++) {
          if (present[t] > 0) activeTeams.push(t);
        }
        if (activeTeams.length > 1) {
          z.contested = true;
          z.capturingTeam = -1;
        } else if (activeTeams.length === 1) {
          const capTeam = activeTeams[0];
          const rate = 26 + Math.min(2, present[capTeam] - 1) * 12;
          z.contested = false;
          z.capturingTeam = capTeam;
          if (z.ownerTeam === capTeam) {
            z.progress = Math.min(100, z.progress + rate * DT);
          } else {
            z.progress -= rate * DT;
            if (z.progress <= 0) {
              z.ownerTeam = capTeam;
              z.progress = Math.min(100, Math.abs(z.progress));
            }
          }
        } else {
          z.contested = false;
          z.capturingTeam = -1;
        }

        if (z.ownerTeam >= 0 && z.ownerTeam < this.teamCount && !z.contested) {
          this.dominationScoreAccum[z.ownerTeam] = (this.dominationScoreAccum[z.ownerTeam] ?? 0) + 1.45 * DT;
          if (this.dominationScoreAccum[z.ownerTeam] >= 1) {
            const inc = Math.floor(this.dominationScoreAccum[z.ownerTeam]);
            this.dominationScoreAccum[z.ownerTeam] -= inc;
            this.objectives.teamScores[z.ownerTeam] = Math.min(
              target,
              (this.objectives.teamScores[z.ownerTeam] ?? 0) + inc
            );
          }
        }
      }
      for (let t = 0; t < this.teamCount; t++) {
        if ((this.objectives.teamScores[t] ?? 0) >= target) {
          return t;
        }
      }
      return null;
    }

    if (this.matchMode === 'demolition' && this.objectives.bomb) {
      const bomb = this.objectives.bomb;
      if (bomb.phase === 'idle') {
        const picker = this.soldiers.find(
          (s) => s.alive && !s.downed && s.team === bomb.attackerTeam && Math.hypot(s.x - bomb.x, s.y - bomb.y) <= 58
        );
        if (picker) {
          bomb.phase = 'carried';
          bomb.carrierId = picker.id;
        }
      } else if (bomb.phase === 'carried') {
        const carrier = this.soldiers.find((s) => s.id === bomb.carrierId);
        if (!carrier || !carrier.alive || carrier.downed) {
          bomb.phase = 'idle';
          bomb.carrierId = -1;
        } else {
          bomb.x = Math.round(carrier.x);
          bomb.y = Math.round(carrier.y);
          const site = bomb.sites.find((st) => Math.hypot(carrier.x - st.x, carrier.y - st.y) <= st.radius);
          if (site) {
            bomb.phase = 'planted';
            bomb.carrierId = -1;
            bomb.siteLabel = site.label;
            bomb.x = site.x;
            bomb.y = site.y;
            bomb.timer = BOMB_FUSE_SECONDS;
            bomb.maxTimer = BOMB_FUSE_SECONDS;
            bomb.defuseProgress = 0;
          }
        }
      } else if (bomb.phase === 'planted') {
        const defuser = this.soldiers.find(
          (s) => s.alive && !s.downed && s.team === bomb.defenderTeam && Math.hypot(s.x - bomb.x, s.y - bomb.y) <= 56
        );
        if (defuser) {
          bomb.defuseProgress = Math.min(1, bomb.defuseProgress + DT / BOMB_DEFUSE_SECONDS);
          if (bomb.defuseProgress >= 1) {
            bomb.phase = 'defused';
            this.objectives.teamScores[bomb.defenderTeam] = 1;
            return bomb.defenderTeam;
          }
        } else {
          bomb.defuseProgress = Math.max(0, bomb.defuseProgress - DT * 0.25);
        }
        bomb.timer = Math.max(0, bomb.timer - DT);
        if (bomb.timer <= 0) {
          bomb.phase = 'detonated';
          this.objectives.teamScores[bomb.attackerTeam] = 1;
          return bomb.attackerTeam;
        }
      }
    }
    return null;
  }
}
