import {
  AirstrikeSnapshot,
  ArenaEventKind,
  ArenaEventSnapshot,
  ArenaMapData,
  ArenaObstacle,
  ArenaSubMode,
  ArenaWeaponKind,
  DroneKind,
  DroneSnapshot,
  GrenadeKind,
  ProjectileSnapshot,
  SmokeCloudSnapshot,
  SoldierAIState,
  SoldierRole,
  SoldierSnapshot,
  SQUAD_ROLE_PATTERN,
  StreakKind,
  Vec2,
  WeatherMode,
} from '../shared/types.ts';
import { ARENA_NN_INPUTS, ArenaBrain } from './arenaNeural.ts';
import { ArenaNavGrid } from './arenaNav.ts';
import { getMapElevationAt } from './arenaMaps.ts';

/**
 * EvoArena — Motor Táctico 2D Headless (60 Hz)
 * - 3 Escuadrones x 5 Soldados (2 Asalto, 1 Francotirador, 1 Médico, 1 Vanguardia CQB).
 * - Miras ópticas (ADS), cargador y recarga táctica, agacharse, saltar sobre cobertura baja y 3 tipos de granadas (Fragmentación, PEM y Humo).
 * - Anillo de cierre progresivo tras 32 s para evitar empates pasivos.
 */

const DT = 1 / 60;
const SOLDIER_RADIUS = 13;
const WALL_RAY_ANGLES = [-1.0472, -0.349066, 0.349066, 1.0472]; // -60°, -20°, +20°, +60°
const MAX_RAY_RANGE = 220;
const RING_START_SEC = 32;
const RING_MIN_RADIUS = 0;
const GRENADE_G = 540;

interface RoleStats {
  maxHp: number;
  speed: number;
  fireCd: number;
  damage: number;
  bulletSpeed: number;
  range: number;
  spread: number;
  meleeDmg: number;
  preferredDist: number;
  maxAmmo: number;
  reloadTime: number;
  aimSpreadMult: number;
  aimRangeMult: number;
  aimSpeedMult: number;
  grenadeLoadout: GrenadeKind[];
}

const ROLE_CONFIG: Record<SoldierRole, RoleStats> = {
  assault: {
    maxHp: 115,
    speed: 162,
    fireCd: 0.34,
    damage: 16,
    bulletSpeed: 760,
    range: 540,
    spread: 0.075,
    meleeDmg: 22,
    preferredDist: 230,
    maxAmmo: 24,
    reloadTime: 1.55,
    aimSpreadMult: 0.36,
    aimRangeMult: 1.22,
    aimSpeedMult: 0.68,
    grenadeLoadout: ['frag', 'smoke'],
  },
  sniper: {
    maxHp: 85,
    speed: 142,
    fireCd: 1.12,
    damage: 44,
    bulletSpeed: 1180,
    range: 860,
    spread: 0.022,
    meleeDmg: 16,
    preferredDist: 420,
    maxAmmo: 5,
    reloadTime: 2.1,
    aimSpreadMult: 0.16,
    aimRangeMult: 1.28,
    aimSpeedMult: 0.48,
    grenadeLoadout: ['smoke', 'emp'],
  },
  medic: {
    maxHp: 105,
    speed: 170,
    fireCd: 0.42,
    damage: 12,
    bulletSpeed: 700,
    range: 430,
    spread: 0.095,
    meleeDmg: 18,
    preferredDist: 250,
    maxAmmo: 20,
    reloadTime: 1.45,
    aimSpreadMult: 0.44,
    aimRangeMult: 1.18,
    aimSpeedMult: 0.74,
    grenadeLoadout: ['smoke', 'emp'],
  },
  cqb: {
    maxHp: 138,
    speed: 192,
    fireCd: 0.22,
    damage: 11,
    bulletSpeed: 660,
    range: 340,
    spread: 0.135,
    meleeDmg: 32,
    preferredDist: 105,
    maxAmmo: 32,
    reloadTime: 1.35,
    aimSpreadMult: 0.55,
    aimRangeMult: 1.15,
    aimSpeedMult: 0.8,
    grenadeLoadout: ['frag', 'emp', 'frag'],
  },
};

export interface PhysicsSoldier {
  id: number;
  team: number;
  role: SoldierRole;
  x: number;
  y: number;
  z: number;
  groundZ: number;
  vx: number;
  vy: number;
  angle: number;
  hp: number;
  maxHp: number;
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
  pendingGrenade?: {
    targetX: number;
    targetY: number;
    kind: GrenadeKind;
    timer: number;
  };
}

interface ActiveProjectile {
  id: number;
  ownerId: number;
  team: number;
  kind: 'bullet' | 'sniper' | 'grenade' | 'drone';
  grenadeType?: GrenadeKind;
  weapon: ArenaWeaponKind;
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

interface ActiveAirstrike {
  id: number;
  ownerId: number;
  team: number;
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

function segmentIntersectsRect(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  ob: ArenaObstacle
): number | null {
  const dx = x2 - x1;
  const dy = y2 - y1;
  let tmin = 0;
  let tmax = 1;

  if (Math.abs(dx) < 1e-8) {
    if (x1 < ob.x || x1 > ob.x + ob.w) return null;
  } else {
    const invD = 1 / dx;
    let t1 = (ob.x - x1) * invD;
    let t2 = (ob.x + ob.w - x1) * invD;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }

  if (Math.abs(dy) < 1e-8) {
    if (y1 < ob.y || y1 > ob.y + ob.h) return null;
  } else {
    const invD = 1 / dy;
    let t1 = (ob.y - y1) * invD;
    let t2 = (ob.y + ob.h - y1) * invD;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }

  return tmin;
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

export function hasLineOfSight(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  obstacles: ArenaObstacle[],
  smokeClouds: ActiveSmokeCloud[] = []
): boolean {
  for (let i = 0; i < obstacles.length; i++) {
    if (obstacles[i].destroyed) continue;
    if (segmentIntersectsRect(x1, y1, x2, y2, obstacles[i]) !== null) {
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
  public airstrikes: ActiveAirstrike[] = [];
  public pendingEvents: ArenaEventSnapshot[] = [];
  public map: ArenaMapData;
  public weather: WeatherMode;
  public elapsedTime = 0;
  public zoneRadius = 960;
  public navGrid: ArenaNavGrid;
  private navDirty = false;
  private nextProjId = 1;
  private nextSmokeId = 1;
  private nextDroneId = 1;
  private nextAirstrikeId = 1;
  private nextEventSeq = 1;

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
    if (!s.alive || s.reloading || s.stunTimer > 0 || s.ammo >= s.maxAmmo) return false;
    const cfg = ROLE_CONFIG[s.role];
    s.reloading = true;
    s.aiming = false;
    s.reloadTimer = cfg.reloadTime;
    this.pushEvent('reload', s.x, s.y, s.team, 18, s.id, -1);
    return true;
  }

  public triggerJump(s: PhysicsSoldier): boolean {
    if (!s.alive || s.jumping || s.jumpCd > 0 || s.stunTimer > 0) return false;
    s.jumping = true;
    s.crouching = false;
    s.aiming = false;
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
    if (!s.alive || s.stunTimer > 0 || s.pendingGrenade || s.reloading) return false;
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
    if (!s.alive || s.stunTimer > 0) return null;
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

    const baseFuse = grenadeType === 'smoke' ? 0.95 : grenadeType === 'emp' ? 1.05 : 1.25;
    const fuse = Math.max(baseFuse, Math.min(1.5, flightTime + 0.24));

    s.throwTimer = Math.max(s.throwTimer, 0.28);
    s.aiming = false;

    this.projectiles.push({
      id: this.nextProjId++,
      ownerId: s.id,
      team: s.team,
      kind: 'grenade',
      grenadeType,
      weapon: grenadeType,
      x: s.x + Math.cos(gAng) * 14,
      y: s.y + Math.sin(gAng) * 14,
      z: startZ,
      vx: Math.cos(gAng) * horizSpd,
      vy: Math.sin(gAng) * horizSpd,
      vz: initVz,
      damage: grenadeType === 'frag' ? 56 : grenadeType === 'emp' ? 18 : 0,
      distLeft: 999,
      fuse,
    });
    this.pushEvent('grenade', s.x, s.y, s.team, 22, s.id, -1, grenadeType);
    return grenadeType;
  }

  private registerKill(
    killer: PhysicsSoldier | null,
    victim: PhysicsSoldier,
    weapon: ArenaWeaponKind,
    eventTeam: number
  ): void {
    victim.hp = 0;
    victim.alive = false;
    victim.reloading = false;
    victim.reloadTimer = 0;
    victim.aiming = false;
    victim.jumping = false;
    victim.jumpTimer = 0;
    victim.firingTimer = 0;
    victim.healTimer = 0;
    victim.throwTimer = 0;
    victim.pendingGrenade = undefined;
    victim.recoilBloom = 0;
    const validKill = Boolean(killer && killer.team !== victim.team);
    const actorId = validKill && killer ? killer.id : -1;
    if (validKill && killer) {
      killer.kills += 1;
      killer.streak += 1;
    }
    this.pushEvent('kill', victim.x, victim.y, eventTeam, 24, actorId, victim.id, weapon);
    if (validKill && killer) {
      this.maybeTriggerKillstreak(killer);
    }
  }

  public maybeTriggerKillstreak(s: PhysicsSoldier): StreakKind | null {
    if (s.streak < 2) return null;
    const mod = s.streak % 4;
    if (mod === 2) {
      this.triggerKillstreak(s, 'recon_drone');
      return 'recon_drone';
    }
    if (mod === 3) {
      this.triggerKillstreak(s, 'hunter_drone');
      return 'hunter_drone';
    }
    if (mod === 0) {
      this.triggerKillstreak(s, 'airstrike');
      return 'airstrike';
    }
    return null;
  }

  public triggerKillstreak(s: PhysicsSoldier, kind: StreakKind): void {
    if (kind === 'recon_drone' || kind === 'hunter_drone') {
      const dKind: DroneKind = kind === 'recon_drone' ? 'recon' : 'hunter';
      const maxHp = dKind === 'recon' ? 70 : 55;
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
        z: 38,
        angle: s.angle,
        hp: maxHp,
        maxHp,
        ttl: dKind === 'recon' ? 13.0 : 10.0,
        fireCd: 0.35,
        firingTimer: 0,
        stunTimer: 0,
        orbitPhase: Math.random() * Math.PI * 2,
      });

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
      return;
    }

    // Ataque aéreo táctico: calcular centroide del mejor clúster enemigo y alinear corredor de bombardeo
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
        } else if (d < 160) {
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

    const halfLen = 155;
    const clampX = (x: number) => Math.max(48, Math.min(this.map.width - 48, x));
    const clampY = (y: number) => Math.max(48, Math.min(this.map.height - 48, y));
    const startX = clampX(targetX - Math.cos(sweepAngle) * halfLen);
    const startY = clampY(targetY - Math.sin(sweepAngle) * halfLen);
    const endX = clampX(targetX + Math.cos(sweepAngle) * halfLen);
    const endY = clampY(targetY + Math.sin(sweepAngle) * halfLen);

    this.airstrikes.push({
      id: this.nextAirstrikeId++,
      ownerId: s.id,
      team: s.team,
      startX,
      startY,
      endX,
      endY,
      radius: 108,
      phase: 'warning',
      timer: 1.35,
      duration: 1.35,
      bombsDropped: 0,
    });

    this.pushEvent('streak_airstrike', targetX, targetY, s.team, 108, s.id, -1, 'airstrike');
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
          target.aiming = false;
          target.reloading = false;
          target.reloadTimer = 0;
          if (owner) owner.damageDealt += dmg + 12;
          if (target.hp <= 0) {
            this.registerKill(owner, target, 'emp', p.team);
          }
        }
      }
      // PEM también inutiliza o destruye drones enemigos en el radio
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
      return;
    }

    this.triggerExplosion(p.x, p.y, p.team, 108, p.damage, p.ownerId, 'frag');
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
    const owner = ownerId >= 0 ? this.soldiers[ownerId] : null;
    const isEnvironmentalBarrel = weapon === 'barrel';

    for (let sIdx = 0; sIdx < this.soldiers.length; sIdx++) {
      const target = this.soldiers[sIdx];
      if (!target.alive) continue;
      // Las granadas tácticas, drones y ataques aéreos no causan fuego amigo ni autobajas
      if (!isEnvironmentalBarrel && target.team === team) continue;
      const d = Math.hypot(target.x - ex, target.y - ey);
      if (d <= radius) {
        const falloff = Math.max(0.25, 1 - d / (radius + 10));
        const airMitigation = (target.z - target.groundZ) > 8 ? 0.65 : 1.0;
        const dmg = Math.round(damage * falloff * airMitigation);
        target.hp -= dmg;
        // Onda expansiva física radial
        const bx = target.x - ex;
        const by = target.y - ey;
        const bLen = Math.hypot(bx, by);
        const nx = bLen > 0.001 ? bx / bLen : Math.cos(target.angle + Math.PI);
        const ny = bLen > 0.001 ? by / bLen : Math.sin(target.angle + Math.PI);
        const blastImpulse = (weapon === 'airstrike' ? 240 : 195) * falloff * (target.crouching ? 0.72 : 1.0);
        target.vx += nx * blastImpulse;
        target.vy += ny * blastImpulse;
        if (owner && target.team !== owner.team) owner.damageDealt += dmg;
        if (target.hp <= 0) {
          this.registerKill(owner, target, weapon, team);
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
  }

  public reset(
    map: ArenaMapData,
    weather: WeatherMode,
    brains?: ArenaBrain[],
    arenaSubMode: ArenaSubMode = 'rookie'
  ): void {
    this.map = map;
    this.weather = weather;
    this.elapsedTime = 0;
    this.zoneRadius = 960;
    this.soldiers.length = 0;
    this.projectiles = [];
    this.smokeClouds = [];
    this.drones = [];
    this.airstrikes = [];
    this.pendingEvents = [];
    this.nextProjId = 1;
    this.nextSmokeId = 1;
    this.nextDroneId = 1;
    this.nextAirstrikeId = 1;
    this.nextEventSeq = 1;

    for (const ob of map.obstacles) {
      ob.hp = ob.maxHp;
      ob.destroyed = false;
    }
    this.navGrid = new ArenaNavGrid(map);
    this.navDirty = false;

    const cx = map.width * 0.5;
    const cy = map.height * 0.5;

    let idCounter = 0;
    for (let team = 0; team < 3; team++) {
      const spawns = map.teamSpawns[team];
      for (let slot = 0; slot < 5; slot++) {
        const role = SQUAD_ROLE_PATTERN[slot];
        const cfg = ROLE_CONFIG[role];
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
          x: pos.x,
          y: pos.y,
          z: initGroundZ,
          groundZ: initGroundZ,
          vx: 0,
          vy: 0,
          angle: lookCenter,
          hp: cfg.maxHp,
          maxHp: cfg.maxHp,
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
          ammo: cfg.maxAmmo,
          maxAmmo: cfg.maxAmmo,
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

    // Anillo de cierre en muerte súbita después de 32s
    if (this.elapsedTime > RING_START_SEC) {
      this.zoneRadius = Math.max(RING_MIN_RADIUS, 960 - (this.elapsedTime - RING_START_SEC) * 30);
    }

    // Actualizar nubes de humo activas
    for (let i = this.smokeClouds.length - 1; i >= 0; i--) {
      this.smokeClouds[i].ttl -= DT;
      if (this.smokeClouds[i].ttl <= 0) {
        this.smokeClouds.splice(i, 1);
      }
    }

    // Actualizar drones de racha y ataques aéreos tácticos
    this.stepDrones();
    this.stepAirstrikes();

    // Reconstruir malla A* si se destruyó algún muro/cobertura
    if (this.navDirty) {
      this.navGrid.rebuild(this.map);
      this.navDirty = false;
    }

    // Mapa dinámico de zonas de peligro (granadas + corredores de ataque aéreo)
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

    // Pizarra táctica de escuadrón: drones recon comparten visión y priorizan un objetivo de fuego concentrado
    const teamHasRecon: boolean[] = [false, false, false];
    for (let dIdx = 0; dIdx < this.drones.length; dIdx++) {
      const dr = this.drones[dIdx];
      if (dr.kind === 'recon' && dr.stunTimer <= 0) {
        teamHasRecon[dr.team] = true;
      }
    }
    const teamFocusTarget: (PhysicsSoldier | null)[] = [null, null, null];
    const teamWoundedAlly: (PhysicsSoldier | null)[] = [null, null, null];
    for (let t = 0; t < 3; t++) {
      let lowestHpRatio = 0.85;
      let squadCx = 0;
      let squadCy = 0;
      let aliveMembers = 0;
      for (let m = 0; m < this.soldiers.length; m++) {
        const sol = this.soldiers[m];
        if (!sol.alive || sol.team !== t) continue;
        squadCx += sol.x;
        squadCy += sol.y;
        aliveMembers++;
        const ratio = sol.hp / sol.maxHp;
        if (ratio < lowestHpRatio) {
          lowestHpRatio = ratio;
          teamWoundedAlly[t] = sol;
        }
      }
      if (aliveMembers > 0) {
        squadCx /= aliveMembers;
        squadCy /= aliveMembers;
        let bestEnemyScore = -Infinity;
        for (let e = 0; e < this.soldiers.length; e++) {
          const en = this.soldiers[e];
          if (!en.alive || en.team === t) continue;
          const d = Math.hypot(en.x - squadCx, en.y - squadCy);
          const hpBonus = (1 - en.hp / en.maxHp) * 140;
          const roleBonus = en.role === 'medic' ? 65 : en.role === 'sniper' ? 50 : 0;
          const reconBonus = teamHasRecon[t] ? 40 : 0;
          const sc = hpBonus + roleBonus + reconBonus - d * 0.45;
          if (sc > bestEnemyScore) {
            bestEnemyScore = sc;
            teamFocusTarget[t] = en;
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

      const cfg = ROLE_CONFIG[s.role];
      s.fireCd = Math.max(0, s.fireCd - DT);
      s.meleeCd = Math.max(0, s.meleeCd - DT);
      s.specialCd = Math.max(0, s.specialCd - DT);
      s.grenadeCd = Math.max(0, s.grenadeCd - DT);
      s.firingTimer = Math.max(0, s.firingTimer - DT);
      s.meleeTimer = Math.max(0, s.meleeTimer - DT);
      s.healTimer = Math.max(0, s.healTimer - DT);
      s.throwTimer = Math.max(0, s.throwTimer - DT);
      s.jumpCd = Math.max(0, s.jumpCd - DT);
      s.stunTimer = Math.max(0, s.stunTimer - DT);
      const bloomDecay = (s.aiming ? 2.4 : 1.75) * (s.crouching ? 1.25 : 1.0);
      s.recoilBloom = Math.max(0, s.recoilBloom - bloomDecay * DT);

      s.groundZ = getMapElevationAt(this.map, s.x, s.y);

      // Progreso de recarga
      if (s.reloading) {
        if (s.stunTimer > 0) {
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
        if (s.stunTimer > 0) {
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
          s.hp = 0;
          s.alive = false;
          s.reloading = false;
          s.reloadTimer = 0;
          s.aiming = false;
          s.jumping = false;
          s.jumpTimer = 0;
          s.firingTimer = 0;
          s.healTimer = 0;
          s.throwTimer = 0;
          s.pendingGrenade = undefined;
          s.recoilBloom = 0;
          this.pushEvent('kill', s.x, s.y, s.team, 18, -1, s.id, 'zone');
          continue;
        }
      }

      // 4 Raycasts de obstáculos
      for (let r = 0; r < 4; r++) {
        const ra = s.angle + WALL_RAY_ANGLES[r];
        s.rays[r] = castObstacleRay(s.x, s.y, Math.cos(ra), Math.sin(ra), this.map);
      }

      // Buscar enemigo más cercano (priorizando línea de tiro visible sin humo)
      let bestEnemy: PhysicsSoldier | null = null;
      let bestEnemyDist = Infinity;
      let bestEnemyVisible = false;

      for (let j = 0; j < this.soldiers.length; j++) {
        const o = this.soldiers[j];
        if (!o.alive || o.team === s.team) continue;
        const d = Math.hypot(o.x - s.x, o.y - s.y);
        const vis =
          d <= visionRange &&
          hasLineOfSight(s.x, s.y, o.x, o.y, this.map.obstacles, this.smokeClouds);
        if ((vis && !bestEnemyVisible) || (vis === bestEnemyVisible && d < bestEnemyDist)) {
          bestEnemy = o;
          bestEnemyDist = d;
          bestEnemyVisible = vis;
        }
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
        if (j === i || !a.alive || a.team !== s.team || a.hp >= a.maxHp * 0.92) continue;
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
      const jumpCmd = out[6];
      const utilityCmd = out[7];

      const isStunned = s.stunTimer > 0;

      // Control táctico de salto disciplinado (solo para sortear barricadas o esquivar granadas/ataques aéreos)
      if (
        !isStunned &&
        !s.jumping &&
        s.jumpCd <= 0 &&
        (incomingGrenadeThreat > 0.45 || incomingAirstrikeThreat > 0.3 || (s.rays[1] < 0.16 && fwdCmd > 0.5 && nearCoverDist < 32))
      ) {
        this.triggerJump(s);
      }

      // Agacharse para reducir silueta y mejorar precisión
      s.crouching = !s.jumping && !isStunned && (crouchCmd > 0.18 || (s.inCover && s.hp < s.maxHp * 0.55));

      // Uso de miras ópticas (ADS) inteligente
      const wantsAim =
        !isStunned &&
        !s.reloading &&
        !s.jumping &&
        !s.pendingGrenade &&
        s.ammo > 0 &&
        Boolean(bestEnemy) &&
        (aimCmd > 0.05 || (s.role === 'sniper' && bestEnemyVisible && bestEnemyDist > 140));
      s.aiming = wantsAim;

      // Recarga automática al vaciar cargador o recarga táctica temprana tras cobertura
      if (!s.reloading && !isStunned && !s.pendingGrenade) {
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

      // Pizarra táctica: decidir estado de IA híbrida (reglas tácticas + sesgos evolutivos de red neuronal)
      s.repathTimer = Math.max(0, s.repathTimer - DT);
      const squadFocus = teamFocusTarget[s.team];
      const woundedAlly = teamWoundedAlly[s.team];
      const primaryEnemy = bestEnemy ?? squadFocus;
      const slot = s.id % 5;
      const flankSide = slot === 1 || slot === 4 ? 1 : -1;

      // Umbral adaptativo de retirada modulado por la red neuronal (más cauteloso o agresivo según evolución)
      const retreatHpRatio = Math.max(0.28, Math.min(0.55, 0.40 - fwdCmd * 0.12));

      let nextState: SoldierAIState = 'advance';
      let goalX = primaryEnemy ? primaryEnemy.x : cx;
      let goalY = primaryEnemy ? primaryEnemy.y : cy;

      const preferElevation = s.role === 'sniper' || s.role === 'assault';

      if (incomingAirstrikeThreat > 0.22 || incomingGrenadeThreat > 0.45) {
        nextState = 'evade_hazard';
        if (incomingAirstrikeThreat > 0.22) {
          goalX = Math.max(40, Math.min(this.map.width - 40, s.x + evadeStrikeX * 190));
          goalY = Math.max(40, Math.min(this.map.height - 40, s.y + evadeStrikeY * 190));
        } else {
          // Escapar en dirección opuesta a la granada más cercana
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
      } else if (distCenter > this.zoneRadius * 0.88) {
        nextState = 'advance';
        goalX = cx + (flankSide * 48);
        goalY = cy;
      } else if (s.reloading && primaryEnemy) {
        nextState = 'reload_cover';
        const cover = this.navGrid.findCoverPoint(
          s.x,
          s.y,
          primaryEnemy.x,
          primaryEnemy.y,
          240,
          preferElevation
        );
        if (cover) {
          goalX = cover.x;
          goalY = cover.y;
        }
      } else if (s.hp < s.maxHp * retreatHpRatio && primaryEnemy) {
        nextState = 'retreat';
        const cover = this.navGrid.findCoverPoint(
          s.x,
          s.y,
          primaryEnemy.x,
          primaryEnemy.y,
          300,
          preferElevation
        );
        if (cover) {
          goalX = cover.x;
          goalY = cover.y;
        } else {
          const ax = s.x - primaryEnemy.x;
          const ay = s.y - primaryEnemy.y;
          const al = Math.hypot(ax, ay) || 1;
          goalX = Math.max(45, Math.min(this.map.width - 45, s.x + (ax / al) * 180));
          goalY = Math.max(45, Math.min(this.map.height - 45, s.y + (ay / al) * 180));
        }
      } else if (s.role === 'medic' && woundedAlly && woundedAlly.id !== s.id && s.hp > 32) {
        nextState = 'heal_ally';
        const distToWounded = Math.hypot(woundedAlly.x - s.x, woundedAlly.y - s.y);
        if (distToWounded > 125 && bestEnemy && bestEnemyVisible) {
          // Buscar cobertura cercana al aliado herido dentro del rango de curación (145 px)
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
      } else if (s.role === 'sniper' && bestEnemy && bestEnemyVisible) {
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
      } else if (bestEnemy && bestEnemyVisible) {
        if (s.role === 'cqb' && bestEnemyDist > 125) {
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
      } else if (primaryEnemy) {
        // Sin línea de visión: usar flanqueo táctico con A* para rodear muros, edificios o rampas
        nextState = 'flank';
        const baseDesiredDist = s.role === 'sniper' ? 380 : s.role === 'cqb' ? 95 : 210;
        const desiredDist = baseDesiredDist + ((slot % 3) - 1) * 32;
        const activeFlank = s.stallTicks >= 10 ? -flankSide : flankSide;
        const fp = this.navGrid.findFlankPoint(s.x, s.y, primaryEnemy.x, primaryEnemy.y, activeFlank, desiredDist);
        goalX = fp.x;
        goalY = fp.y;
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
      const goalMoved = Math.hypot(goalX - s.aiGoalX, goalY - s.aiGoalY);
      if (
        nextState !== 'hold_angle' &&
        nextState !== 'engage' &&
        (stateChanged || s.repathTimer <= 0 || goalMoved > 68 || s.aiPath.length === 0)
      ) {
        s.aiGoalX = goalX;
        s.aiGoalY = goalY;
        s.aiPath = this.navGrid.findPath(s.x, s.y, goalX, goalY, 6, nextState !== 'evade_hazard');
        s.repathTimer = nextState === 'evade_hazard' ? 0.14 : 0.22 + (s.id % 5) * 0.03;
      } else if (nextState === 'engage' || nextState === 'hold_angle') {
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
      const corridorTurnBias = leftClear >= rightClear ? -1 : 1; // -1 gira izq, +1 gira der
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
        : bestEnemy && bestEnemyVisible
          ? Math.max(-1, Math.min(1, enemyAngleNorm * (s.aiming ? 3.8 : 3.2)))
          : activeWp
            ? Math.max(-1, Math.min(1, navAngleNorm * 3.1))
            : bestEnemy
              ? Math.max(-1, Math.min(1, enemyAngleNorm * 2.2))
              : 0;
      const aimMix = s.pendingGrenade ? 0.92 : bestEnemyVisible ? (s.aiming ? 0.85 : 0.7) : activeWp ? 0.76 : 0.25;
      let finalTurn = turnCmd * (1 - aimMix) + desiredAimTurn * aimMix;
      if (obstacleAhead && !bestEnemyVisible && !activeWp && !s.pendingGrenade) {
        const avoidWeight = frontClear < 0.2 ? 0.72 : 0.48;
        finalTurn = finalTurn * (1 - avoidWeight) + corridorTurnBias * avoidWeight;
      }
      const turnRate = s.aiming ? 4.8 : 5.6;
      s.angle = normalizeAngle(s.angle + finalTurn * turnRate * DT);

      const fx = Math.cos(s.angle);
      const fy = Math.sin(s.angle);
      const lx = -fy;
      const ly = fx;

      // Cálculo de velocidad combinando ruta A*, separación de aliados y modulación neuronal
      let desiredMoveX = 0;
      let desiredMoveY = 0;
      const useNavPath = Boolean(activeWp) && nextState !== 'engage' && nextState !== 'hold_angle';

      if (useNavPath && activeWp) {
        const dx = activeWp.x - s.x;
        const dy = activeWp.y - s.y;
        const dl = Math.hypot(dx, dy) || 1;
        desiredMoveX = dx / dl;
        desiredMoveY = dy / dl;
        // Leve strafe adaptativo aprendido por la red para esquivar tiros en avance
        const strafeBias = nextState === 'flank' ? strafeCmd * 0.22 : strafeCmd * 0.14;
        desiredMoveX += -desiredMoveY * strafeBias;
        desiredMoveY += desiredMoveX * strafeBias;
      } else if (nextState === 'hold_angle') {
        desiredMoveX = lx * strafeCmd * 0.18;
        desiredMoveY = ly * strafeCmd * 0.18;
      } else {
        let moveFwd = fwdCmd;
        let moveStrafe = strafeCmd;
        if (bestEnemy && bestEnemyVisible) {
          if (bestEnemyDist < cfg.preferredDist * 0.78 && s.role !== 'cqb') {
            moveFwd = Math.min(moveFwd, -0.35);
          } else if (bestEnemyDist > cfg.preferredDist * 1.25 && s.role !== 'sniper') {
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
        if (!ally.alive || ally.team !== s.team) continue;
        const adx = s.x - ally.x;
        const ady = s.y - ally.y;
        const ad = Math.hypot(adx, ady);
        if (ad > 0.1 && ad < 58) {
          const push = (1 - ad / 58) * 0.65;
          desiredMoveX += (adx / ad) * push;
          desiredMoveY += (ady / ad) * push;
          // Ceder paso lateralmente si un compañero bloquea la dirección deseada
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
      if (frontClear < 0.16 && nextState !== 'hold_angle') {
        desiredMoveX += lx * corridorTurnBias * 0.85 - fx * 0.22;
        desiredMoveY += ly * corridorTurnBias * 0.85 - fy * 0.22;
      }
      if (s.stallTicks >= 10) {
        desiredMoveX += lx * corridorTurnBias * 0.9;
        desiredMoveY += ly * corridorTurnBias * 0.9;
      }

      if (
        !isStunned &&
        !s.jumping &&
        s.jumpCd <= 0 &&
        nearCoverDist < 30 &&
        (frontClear < 0.18 || s.stallTicks >= 8) &&
        (nextState === 'flank' || nextState === 'advance' || nextState === 'evade_hazard' || nextState === 'heal_ally')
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

      // Modificadores de velocidad por postura, mira y aturdimiento PEM
      let postureSpeedMult = 1.0;
      if (s.jumping) postureSpeedMult = 1.24;
      else if (s.crouching) postureSpeedMult = 0.64;
      if (s.aiming && nextState !== 'evade_hazard' && nextState !== 'retreat') {
        postureSpeedMult *= cfg.aimSpeedMult;
      }
      if (isStunned) postureSpeedMult *= 0.48;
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
      // Inercia asimétrica realista: aceleración, frenado, menor tracción en lluvia y control aéreo reducido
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

      // Detectar atasco contra muro sin línea de visión
      const movedStep = Math.hypot(s.x - prevX, s.y - prevY);
      if (movedStep < 0.35 && !bestEnemyVisible && !s.aiming) {
        s.stallTicks += 1;
      } else {
        s.stallTicks = Math.max(0, s.stallTicks - 2);
      }

      // Combate Cuerpo a Cuerpo (CQB automático/táctico si está a <= 31 px)
      if (!isStunned && bestEnemy && bestEnemyDist <= 31 && s.meleeCd <= 0) {
        s.meleeCd = 0.65;
        s.meleeTimer = 0.22;
        const mDmg = cfg.meleeDmg;
        bestEnemy.hp -= mDmg;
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
          this.registerKill(s, bestEnemy, 'melee', s.team);
        }
      }

      // Habilidad Especial de Médico: Pulso de curación en área (145 px)
      if (
        !isStunned &&
        s.role === 'medic' &&
        s.specialCd <= 0 &&
        (injuredAllyDist < 0.24 || s.hp < s.maxHp * 0.75)
      ) {
        let healedSomeone = false;
        for (let j = 0; j < this.soldiers.length; j++) {
          const ally = this.soldiers[j];
          if (!ally.alive || ally.team !== s.team || ally.hp >= ally.maxHp) continue;
          if (Math.hypot(ally.x - s.x, ally.y - s.y) <= 145) {
            const healAmt = Math.min(ally.maxHp - ally.hp, 24);
            ally.hp += healAmt;
            s.healingDone += healAmt;
            healedSomeone = true;
          }
        }
        if (healedSomeone) {
          s.specialCd = 2.4;
          s.healTimer = 0.35;
          this.pushEvent('heal', s.x, s.y, s.team, 145, s.id, -1);
        }
      }

      // Lanzamiento táctico estricto de granadas con fase previa de armado/preparación y seguridad aliada
      if (
        !isStunned &&
        !s.pendingGrenade &&
        !s.reloading &&
        s.grenadeCd <= 0 &&
        s.grenadeQueue.length > 0 &&
        bestEnemy &&
        bestEnemyVisible &&
        bestEnemyDist >= 110 &&
        bestEnemyDist < 345 &&
        utilityCmd > 0.32
      ) {
        const leadTx = Math.max(30, Math.min(this.map.width - 30, bestEnemy.x + bestEnemy.vx * 0.38));
        const leadTy = Math.max(30, Math.min(this.map.height - 30, bestEnemy.y + bestEnemy.vy * 0.38));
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
        if (!tallBlockAhead && hasLineOfSight(s.x, s.y, leadTx, leadTy, this.map.obstacles, [])) {
          let allyTooClose = false;
          for (let j = 0; j < this.soldiers.length; j++) {
            const ally = this.soldiers[j];
            if (!ally.alive || ally.team !== s.team) continue;
            if (Math.hypot(ally.x - leadTx, ally.y - leadTy) < 88) {
              allyTooClose = true;
              break;
            }
          }
          let preferredType: GrenadeKind | undefined;
          if (
            (s.hp < s.maxHp * 0.52 || bestEnemy.role === 'sniper' || allyTooClose) &&
            s.grenadeQueue.includes('smoke')
          ) {
            preferredType = 'smoke';
          } else if (
            !allyTooClose &&
            (bestEnemy.aiming || bestEnemy.reloading || bestEnemy.crouching) &&
            s.grenadeQueue.includes('emp')
          ) {
            preferredType = 'emp';
          } else if (!allyTooClose && s.grenadeQueue.includes('frag')) {
            preferredType = 'frag';
          }
          if (preferredType && this.startGrenadeWindup(s, leadTx, leadTy, preferredType)) {
            s.grenadeCd = s.role === 'cqb' ? 3.8 : 4.8;
          }
        }
      }

      // Disparo con arma de fuego si tiene munición, no recarga, no prepara granada ni está aturdido
      const highGround = bestEnemy ? s.groundZ > bestEnemy.groundZ + 10 : false;
      const effectiveRange =
        (s.aiming ? cfg.range * cfg.aimRangeMult : cfg.range) * (highGround ? 1.08 : 1.0);
      if (
        !isStunned &&
        !s.reloading &&
        !s.pendingGrenade &&
        s.ammo > 0 &&
        bestEnemy &&
        bestEnemyVisible &&
        bestEnemyDist <= effectiveRange &&
        s.fireCd <= 0 &&
        Math.abs(enemyAngleNorm) < (s.aiming ? 0.2 : 0.16) &&
        actCmd > -0.35
      ) {
        s.ammo -= 1;
        s.shotsFired += 1;
        s.fireCd = cfg.fireCd;
        s.firingTimer = 0.14;

        let spread = cfg.spread * (1 + s.recoilBloom * 1.15);
        if (s.aiming) spread *= cfg.aimSpreadMult;
        if (s.crouching) spread *= 0.65;
        if (s.jumping) spread *= 1.65;
        if (highGround) spread *= 0.88;
        if (isInSmoke(s.x, s.y, this.smokeClouds) || isInSmoke(bestEnemy.x, bestEnemy.y, this.smokeClouds)) {
          spread *= 2.4;
        }
        const bloomStep = s.role === 'sniper' ? 0.32 : s.role === 'cqb' ? 0.14 : 0.18;
        s.recoilBloom = Math.min(1.0, s.recoilBloom + bloomStep);

        const shotAng =
          Math.atan2(bestEnemy.y - s.y, bestEnemy.x - s.x) + (Math.random() - 0.5) * spread;
        const weaponKind: ArenaWeaponKind =
          s.role === 'sniper' ? 'sniper' : s.role === 'cqb' ? 'smg' : 'rifle';
        const shotDmg = s.aiming ? Math.round(cfg.damage * 1.12) : cfg.damage;

        this.projectiles.push({
          id: this.nextProjId++,
          ownerId: s.id,
          team: s.team,
          kind: s.role === 'sniper' ? 'sniper' : 'bullet',
          weapon: weaponKind,
          x: s.x + Math.cos(shotAng) * 16,
          y: s.y + Math.sin(shotAng) * 16,
          z: s.z + 18,
          vx: Math.cos(shotAng) * cfg.bulletSpeed,
          vy: Math.sin(shotAng) * cfg.bulletSpeed,
          vz: 0,
          damage: shotDmg,
          distLeft: effectiveRange,
          fuse: 0,
        });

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
            break;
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

      // Bala o tiro de francotirador con arrastre aerodinámico sutil
      const airDrag = Math.exp((p.kind === 'sniper' ? -0.14 : -0.26) * DT);
      p.vx *= airDrag;
      p.vy *= airDrag;
      const stepX = p.vx * DT;
      const stepY = p.vy * DT;
      const nx = p.x + stepX;
      const ny = p.y + stepY;
      p.distLeft -= Math.hypot(stepX, stepY);

      if (p.distLeft <= 0 || nx < 16 || nx > this.map.width - 16 || ny < 16 || ny > this.map.height - 16) {
        continue;
      }

      let hitWall = false;
      let hitObstacle: ArenaObstacle | null = null;
      for (let o = 0; o < this.map.obstacles.length; o++) {
        const ob = this.map.obstacles[o];
        if (ob.destroyed) continue;
        if (segmentIntersectsRect(p.x, p.y, nx, ny, ob) !== null) {
          hitWall = true;
          hitObstacle = ob;
          break;
        }
      }
      if (hitWall) {
        if (hitObstacle) {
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
        }
        continue;
      }

      let hitSoldier: PhysicsSoldier | null = null;
      for (let sIdx = 0; sIdx < this.soldiers.length; sIdx++) {
        const target = this.soldiers[sIdx];
        if (!target.alive || target.team === p.team) continue;

        const segDx = nx - p.x;
        const segDy = ny - p.y;
        const segLenSq = segDx * segDx + segDy * segDy || 1;
        const t = Math.max(0, Math.min(1, ((target.x - p.x) * segDx + (target.y - p.y) * segDy) / segLenSq));
        const closestX = p.x + segDx * t;
        const closestY = p.y + segDy * t;

        // Agachado reduce la silueta impactable; saltar reduce la probabilidad de impacto bajo
        const hitRadius = target.crouching ? SOLDIER_RADIUS - 2.5 : target.z > 12 ? SOLDIER_RADIUS - 3.5 : SOLDIER_RADIUS + 2;
        if (Math.hypot(target.x - closestX, target.y - closestY) <= hitRadius) {
          hitSoldier = target;
          break;
        }
      }

      if (hitSoldier) {
        let dmg = p.damage;
        if (hitSoldier.inCover && p.kind === 'bullet') {
          dmg = Math.round(dmg * (hitSoldier.crouching ? 0.62 : 0.78));
        }
        hitSoldier.hp -= dmg;
        // Retroceso cinético proporcional al calibre
        const pv = Math.hypot(p.vx, p.vy) || 1;
        const kick = p.kind === 'sniper' ? 92 : p.kind === 'drone' ? 28 : 38;
        hitSoldier.vx += (p.vx / pv) * kick * (hitSoldier.crouching ? 0.65 : 1.0);
        hitSoldier.vy += (p.vy / pv) * kick * (hitSoldier.crouching ? 0.65 : 1.0);
        const owner = this.soldiers[p.ownerId];
        if (owner) {
          owner.damageDealt += dmg;
          if (p.kind !== 'drone') owner.shotsHit += 1;
        }

        this.pushEvent('hit', hitSoldier.x, hitSoldier.y, p.team, 14, p.ownerId, hitSoldier.id, p.weapon);

        if (hitSoldier.hp <= 0) {
          this.registerKill(owner ?? null, hitSoldier, p.weapon, p.team);
        }
        continue;
      }

      // Los disparos de soldados (no de drones) también pueden derribar drones enemigos
      if (p.kind !== 'drone') {
        let hitDroneIdx = -1;
        for (let dIdx = 0; dIdx < this.drones.length; dIdx++) {
          const dr = this.drones[dIdx];
          if (dr.team === p.team) continue;
          if (segmentIntersectsCircle(p.x, p.y, nx, ny, dr.x, dr.y, 14)) {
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
      }

      p.x = nx;
      p.y = ny;
      survivingProjectiles.push(p);
    }
    this.projectiles = survivingProjectiles;

    // 4. Actualizar fitness evolutivo y comprobar victoria de escuadrón
    const teamAlive = [0, 0, 0];
    const teamScore = [0, 0, 0];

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
          (s.alive ? 300 + s.hp * 2 : 0) +
          (s.inCover ? 35 : 0) +
          (s.crouching && s.inCover ? 15 : 0) -
          stallPenalty
      );

      if (s.alive) {
        teamAlive[s.team] += 1;
      }
      teamScore[s.team] += s.fitness;
    }

    const aliveTeamsList: number[] = [];
    for (let t = 0; t < 3; t++) {
      if (teamAlive[t] > 0) aliveTeamsList.push(t);
    }

    let winnerTeam: number | null = null;
    if (aliveTeamsList.length === 1) {
      winnerTeam = aliveTeamsList[0];
    } else if (aliveTeamsList.length === 0) {
      winnerTeam = 0;
      if (teamScore[1] > teamScore[winnerTeam]) winnerTeam = 1;
      if (teamScore[2] > teamScore[winnerTeam]) winnerTeam = 2;
    }

    let mvpName = 'Soldado';
    if (winnerTeam !== null) {
      const mvp = [...this.soldiers].sort((a, b) => b.fitness - a.fitness)[0];
      if (mvp) {
        const teamTag = mvp.team === 0 ? 'Cian' : mvp.team === 1 ? 'Ámbar' : 'Carmesí';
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

  private stepDrones(): void {
    for (let i = this.drones.length - 1; i >= 0; i--) {
      const dr = this.drones[i];
      dr.ttl -= DT;
      dr.fireCd = Math.max(0, dr.fireCd - DT);
      dr.firingTimer = Math.max(0, dr.firingTimer - DT);
      dr.stunTimer = Math.max(0, dr.stunTimer - DT);

      if (dr.ttl <= 0 || dr.hp <= 0) {
        if (dr.kind === 'hunter') {
          this.triggerExplosion(dr.x, dr.y, dr.team, 78, 42, dr.ownerId, 'drone');
        }
        this.drones.splice(i, 1);
        continue;
      }

      if (dr.stunTimer > 0) continue;

      dr.orbitPhase += DT * (dr.kind === 'recon' ? 2.4 : 3.2);
      const owner = this.soldiers[dr.ownerId];

      // Buscar enemigo más cercano (el dron escanea incluso sobre cobertura baja o humo)
      let target: PhysicsSoldier | null = null;
      let targetDist = Infinity;
      for (let j = 0; j < this.soldiers.length; j++) {
        const cand = this.soldiers[j];
        if (!cand.alive || cand.team === dr.team) continue;
        const d = Math.hypot(cand.x - dr.x, cand.y - dr.y);
        if (d < targetDist) {
          targetDist = d;
          target = cand;
        }
      }

      let goalX = dr.x;
      let goalY = dr.y;
      const moveSpeed = dr.kind === 'hunter' ? 278 : 205;

      if (dr.kind === 'hunter' && target) {
        goalX = target.x;
        goalY = target.y;
      } else if (owner && owner.alive) {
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

        // Dron cazador detona carga explosiva al alcanzar al enemigo
        if (dr.kind === 'hunter' && curDist <= 34) {
          this.triggerExplosion(dr.x, dr.y, dr.team, 82, 46, dr.ownerId, 'drone');
          this.drones.splice(i, 1);
          continue;
        }

        // Disparo aéreo desde el dron (el dron sobrevuela cobertura baja; muros/pilares bloquean)
        const range = dr.kind === 'recon' ? 370 : 300;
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
            dr.fireCd = dr.kind === 'recon' ? 0.44 : 0.34;
            dr.firingTimer = 0.14;
            const shotAng = dr.angle + (Math.random() - 0.5) * 0.06;
            const spd = 820;
            this.projectiles.push({
              id: this.nextProjId++,
              ownerId: dr.ownerId,
              team: dr.team,
              kind: 'drone',
              weapon: 'drone',
              x: dr.x + Math.cos(shotAng) * 14,
              y: dr.y + Math.sin(shotAng) * 14,
              z: dr.z,
              vx: Math.cos(shotAng) * spd,
              vy: Math.sin(shotAng) * spd,
              vz: 0,
              damage: dr.kind === 'recon' ? 9 : 11,
              distLeft: range,
              fuse: 0,
            });
          }
        }
      }
    }
  }

  private stepAirstrikes(): void {
    const bombFractions = [0.14, 0.38, 0.62, 0.86];
    for (let i = this.airstrikes.length - 1; i >= 0; i--) {
      const as = this.airstrikes[i];
      as.timer -= DT;

      if (as.phase === 'warning') {
        if (as.timer <= 0) {
          as.phase = 'striking';
          as.duration = 0.9;
          as.timer = 0.9;
        }
        continue;
      }

      const progress = Math.max(0, Math.min(1, 1 - as.timer / Math.max(0.01, as.duration)));
      while (as.bombsDropped < bombFractions.length && progress >= bombFractions[as.bombsDropped]) {
        const f = bombFractions[as.bombsDropped];
        const bx = as.startX + (as.endX - as.startX) * f;
        const by = as.startY + (as.endY - as.startY) * f;
        this.triggerExplosion(bx, by, as.team, as.radius, 54, as.ownerId, 'airstrike');
        as.bombsDropped += 1;
      }

      if (as.timer <= 0) {
        this.airstrikes.splice(i, 1);
      }
    }
  }

  public getSoldierSnapshots(): SoldierSnapshot[] {
    return this.soldiers.map((s) => ({
      id: s.id,
      team: s.team,
      role: s.role,
      x: Math.round(s.x * 10) / 10,
      y: Math.round(s.y * 10) / 10,
      z: Math.round(s.z * 10) / 10,
      vx: Math.round(s.vx * 10) / 10,
      vy: Math.round(s.vy * 10) / 10,
      angle: Math.round(s.angle * 1000) / 1000,
      hp: Math.max(0, Math.round(s.hp)),
      maxHp: s.maxHp,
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
    }));
  }

  public getProjectileSnapshots(): ProjectileSnapshot[] {
    return this.projectiles.map((p) => ({
      id: p.id,
      team: p.team,
      kind: p.kind,
      grenadeType: p.grenadeType,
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
}
